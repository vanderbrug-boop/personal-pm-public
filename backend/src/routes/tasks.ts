import { Hono } from "hono";
import db from "../db.js";
import { extractTasks } from "../agent.js";

const tasks = new Hono();

// GET /api/tasks — list tasks with optional filters
tasks.get("/", (c) => {
  const category = c.req.query("category");
  const status = c.req.query("status");
  const priority = c.req.query("priority");

  let sql = "SELECT * FROM tasks WHERE status != 'archived'";
  const params: string[] = [];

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

// POST /api/tasks — create a task manually
tasks.post("/", async (c) => {
  const body = await c.req.json();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  const stmt = db.prepare(`
    INSERT INTO tasks (id, title, description, category, priority, status, source, source_url, due_date, waiting_on, created_at, updated_at, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
    body.notes || null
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

  const updated = db.prepare("SELECT * FROM tasks WHERE id = ?").get(id);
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

  return c.json({ success: true });
});

// POST /api/tasks/extract — send raw text to Claude for task extraction
tasks.post("/extract", async (c) => {
  const body = await c.req.json();
  const { text, source = "manual" } = body;

  if (!text || typeof text !== "string") {
    return c.json({ error: "text field is required" }, 400);
  }

  try {
    const extracted = await extractTasks(text, source);

    // Store extracted tasks in database
    const insertStmt = db.prepare(`
      INSERT INTO tasks (id, title, description, category, priority, status, source, due_date, waiting_on, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
        now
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

export default tasks;
