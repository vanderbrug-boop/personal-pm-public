import { Hono } from "hono";
import db from "../db.js";
import { extractTasks } from "../agent.js";
import { sortTasksByFocusScore } from "../scoring.js";

const tasks = new Hono();

// GET /api/tasks — list tasks with optional filters, sorted by focus score
tasks.get("/", (c) => {
  const category = c.req.query("category");
  const status = c.req.query("status");
  const priority = c.req.query("priority");
  const includeSnoozed = c.req.query("include_snoozed") === "true";

  let sql = "SELECT * FROM tasks WHERE status != 'archived'";
  const params: string[] = [];

  // Filter out snoozed tasks by default
  if (!includeSnoozed) {
    sql += " AND (snoozed_until IS NULL OR snoozed_until <= datetime('now'))";
  }

  if (category) {
    sql += " AND category = ?";
    params.push(category);
  }
  if (status) {
    sql += " AND status = ?";
    params.push(status);
  }
  if (priority) {
    sql += " AND priority = ?";
    params.push(priority);
  }

  sql += " ORDER BY created_at DESC";

  const rows = db.prepare(sql).all(...params);

  // Sort by focus score instead of just created_at
  const sorted = sortTasksByFocusScore(rows as Parameters<typeof sortTasksByFocusScore>[0]);
  return c.json(sorted);
});

// GET /api/tasks/snoozed — get currently snoozed tasks
tasks.get("/snoozed", (c) => {
  const rows = db
    .prepare(
      "SELECT * FROM tasks WHERE status != 'archived' AND snoozed_until IS NOT NULL AND snoozed_until > datetime('now') ORDER BY snoozed_until ASC"
    )
    .all();
  return c.json(rows);
});

// GET /api/tasks/summary — status counts for dashboard
tasks.get("/summary", (c) => {
  const now = new Date().toISOString();
  const threeDaysFromNow = new Date(
    Date.now() + 3 * 24 * 60 * 60 * 1000
  ).toISOString();

  const activeTasks = db
    .prepare(
      "SELECT id, priority, status, due_date, created_at FROM tasks WHERE status NOT IN ('done', 'archived')"
    )
    .all() as Array<{
    id: string;
    priority: string;
    status: string;
    due_date: string | null;
    created_at: string;
  }>;

  let overdue = 0;
  let dueSoon = 0;
  let onTrack = 0;

  for (const task of activeTasks) {
    if (task.due_date && task.due_date < now) {
      overdue++;
    } else if (task.due_date && task.due_date < threeDaysFromNow) {
      dueSoon++;
    } else {
      // Check age for high-priority tasks without due dates
      const ageDays = Math.floor(
        (Date.now() - new Date(task.created_at).getTime()) /
          (1000 * 60 * 60 * 24)
      );
      if (ageDays >= 7 && task.priority === "high") {
        overdue++;
      } else if (ageDays >= 5 && task.priority === "high") {
        dueSoon++;
      } else {
        onTrack++;
      }
    }
  }

  return c.json({ overdue, dueSoon, onTrack });
});

// GET /api/tasks/:id/detail — full task detail with interaction history
tasks.get("/:id/detail", (c) => {
  const id = c.req.param("id");
  const task = db.prepare("SELECT * FROM tasks WHERE id = ?").get(id);
  if (!task) return c.json({ error: "Task not found" }, 404);

  const interactions = db
    .prepare(
      "SELECT id, action, details, created_at FROM task_interactions WHERE task_id = ? ORDER BY created_at DESC LIMIT 50"
    )
    .all(id) as Array<{
    id: string;
    action: string;
    details: string | null;
    created_at: string;
  }>;

  return c.json({ task, interactions });
});

// POST /api/tasks — create a task manually
tasks.post("/", async (c) => {
  const body = await c.req.json();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  const stmt = db.prepare(`
    INSERT INTO tasks (id, title, description, category, priority, status, source, source_url, due_date, waiting_on, created_at, updated_at, notes, source_context)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
    id,
    body.title,
    body.description || null,
    body.category || "work",
    body.priority || "medium",
    body.status || "open",
    body.source || "manual",
    body.source_url || null,
    body.due_date || null,
    body.waiting_on || null,
    now,
    now,
    body.notes || null,
    body.source_context ? JSON.stringify(body.source_context) : null
  );

  const task = db.prepare("SELECT * FROM tasks WHERE id = ?").get(id);
  console.log(`Task created: "${body.title}" [${body.category}/${body.priority}]`);
  return c.json(task, 201);
});

// PATCH /api/tasks/:id — update a task
tasks.patch("/:id", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json();
  const now = new Date().toISOString();

  const existing = db.prepare("SELECT * FROM tasks WHERE id = ?").get(id) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    return c.json({ error: "Task not found" }, 404);
  }

  const fields: string[] = [];
  const values: unknown[] = [];

  const allowedFields = [
    "title",
    "description",
    "category",
    "priority",
    "status",
    "due_date",
    "waiting_on",
    "notes",
    "snoozed_until",
    "source_context",
    "project_id",
  ];

  for (const field of allowedFields) {
    if (field in body) {
      fields.push(`${field} = ?`);
      values.push(body[field]);
    }
  }

  // Auto-set completed_at when marking done
  if (body.status === "done" && existing.status !== "done") {
    fields.push("completed_at = ?");
    values.push(now);
  }

  fields.push("updated_at = ?");
  values.push(now);
  values.push(id);

  db.prepare(`UPDATE tasks SET ${fields.join(", ")} WHERE id = ?`).run(
    ...values
  );

  // Log interaction for behavioral learning
  if (body.status === "done") {
    logInteraction(id, "completed", null);
  } else if (body.snoozed_until) {
    logInteraction(id, "snoozed", JSON.stringify({ until: body.snoozed_until }));
  } else if (body.priority && body.priority !== existing.priority) {
    logInteraction(
      id,
      "priority_changed",
      JSON.stringify({ from: existing.priority, to: body.priority })
    );
  }
  if (body.category && body.category !== existing.category) {
    logInteraction(
      id,
      "category_changed",
      JSON.stringify({
        from: existing.category,
        to: body.category,
        source: existing.source,
        title: existing.title,
      })
    );
  }
  if (body.due_date && body.due_date !== existing.due_date) {
    logInteraction(
      id,
      "due_date_changed",
      JSON.stringify({ from: existing.due_date, to: body.due_date })
    );
  }

  const updated = db.prepare("SELECT * FROM tasks WHERE id = ?").get(id);
  return c.json(updated);
});

// POST /api/tasks/:id/snooze — snooze a task
tasks.post("/:id/snooze", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json();
  const now = new Date().toISOString();

  const existing = db.prepare("SELECT * FROM tasks WHERE id = ?").get(id) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    return c.json({ error: "Task not found" }, 404);
  }

  let snoozedUntil: string;
  if (body.until) {
    snoozedUntil = body.until;
  } else if (body.hours) {
    snoozedUntil = new Date(
      Date.now() + body.hours * 60 * 60 * 1000
    ).toISOString();
  } else {
    // Default: snooze until tomorrow 9am
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(9, 0, 0, 0);
    snoozedUntil = tomorrow.toISOString();
  }

  db.prepare(
    "UPDATE tasks SET snoozed_until = ?, updated_at = ? WHERE id = ?"
  ).run(snoozedUntil, now, id);

  logInteraction(id, "snoozed", JSON.stringify({ until: snoozedUntil }));

  const updated = db.prepare("SELECT * FROM tasks WHERE id = ?").get(id);
  console.log(`Task snoozed: "${existing.title}" until ${snoozedUntil}`);
  return c.json(updated);
});

// POST /api/tasks/:id/defer — defer a task (someday/maybe)
tasks.post("/:id/defer", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json();
  const now = new Date().toISOString();

  const existing = db.prepare("SELECT * FROM tasks WHERE id = ?").get(id) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    return c.json({ error: "Task not found" }, 404);
  }

  // Defer = set priority to low + snooze far into the future
  let reviewDate: string;
  if (body.review_date) {
    reviewDate = body.review_date;
  } else {
    // Default: 30 days from now
    const future = new Date();
    future.setDate(future.getDate() + 30);
    future.setHours(9, 0, 0, 0);
    reviewDate = future.toISOString();
  }

  db.prepare(
    "UPDATE tasks SET priority = 'low', snoozed_until = ?, updated_at = ? WHERE id = ?"
  ).run(reviewDate, now, id);

  logInteraction(id, "deferred", JSON.stringify({ review_date: reviewDate }));

  const updated = db.prepare("SELECT * FROM tasks WHERE id = ?").get(id);
  console.log(`Task deferred: "${existing.title}" until ${reviewDate}`);
  return c.json(updated);
});

// DELETE /api/tasks/:id — soft-delete (archive)
tasks.delete("/:id", (c) => {
  const id = c.req.param("id");
  const now = new Date().toISOString();

  const existing = db.prepare("SELECT * FROM tasks WHERE id = ?").get(id);
  if (!existing) {
    return c.json({ error: "Task not found" }, 404);
  }

  db.prepare(
    "UPDATE tasks SET status = 'archived', updated_at = ? WHERE id = ?"
  ).run(now, id);

  logInteraction(id, "archived", null);

  return c.json({ success: true });
});

// POST /api/tasks/extract — send raw text to Claude for task extraction
tasks.post("/extract", async (c) => {
  const body = await c.req.json();
  const { text, source = "manual", source_context = null } = body;

  if (!text || typeof text !== "string") {
    return c.json({ error: "text field is required" }, 400);
  }

  try {
    const extracted = await extractTasks(text, source);

    // Store extracted tasks in database
    const insertStmt = db.prepare(`
      INSERT INTO tasks (id, title, description, category, priority, status, source, due_date, waiting_on, created_at, updated_at, source_context)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const now = new Date().toISOString();
    const created = [];

    for (const task of extracted) {
      const id = crypto.randomUUID();
      const status = task.waiting_on ? "waiting" : "open";
      insertStmt.run(
        id,
        task.title,
        task.description || null,
        task.category,
        task.priority,
        status,
        source,
        task.due_date || null,
        task.waiting_on || null,
        now,
        now,
        source_context ? JSON.stringify(source_context) : null
      );
      created.push({ id, ...task, status });
    }

    console.log(
      `Task extraction: ${created.length} tasks from ${source} text`
    );
    return c.json({ tasks: created, count: created.length });
  } catch (error) {
    console.error("Task extraction failed:", error);
    return c.json({ error: "Task extraction failed" }, 500);
  }
});

// Helper: log a task interaction for behavioral learning
function logInteraction(
  taskId: string,
  action: string,
  details: string | null
) {
  try {
    db.prepare(
      "INSERT INTO task_interactions (id, task_id, action, details, created_at) VALUES (?, ?, ?, ?, ?)"
    ).run(crypto.randomUUID(), taskId, action, details, new Date().toISOString());
  } catch (err) {
    console.error("Failed to log interaction:", err);
  }
}

export default tasks;
