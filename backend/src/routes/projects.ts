import { Hono } from "hono";
import db from "../db.js";

const projects = new Hono();

export interface ProjectRow {
  id: string;
  name: string;
  description: string | null;
  category: string;
  status: string;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export interface ProjectWithCounts extends ProjectRow {
  task_count: number;
  completed_count: number;
}

// GET /api/projects — list projects with task counts
projects.get("/", (c) => {
  const status = c.req.query("status") || "active";
  const includeCounts = c.req.query("counts") !== "false";

  let rows: ProjectRow[];
  if (status === "all") {
    rows = db.prepare("SELECT * FROM projects ORDER BY updated_at DESC").all() as ProjectRow[];
  } else {
    rows = db
      .prepare("SELECT * FROM projects WHERE status = ? ORDER BY updated_at DESC")
      .all(status) as ProjectRow[];
  }

  if (!includeCounts) return c.json(rows);

  // Attach task counts
  const countStmt = db.prepare(
    "SELECT COUNT(*) as total, SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) as completed FROM tasks WHERE project_id = ? AND status != 'archived'"
  );

  const result: ProjectWithCounts[] = rows.map((p) => {
    const counts = countStmt.get(p.id) as { total: number; completed: number };
    return {
      ...p,
      task_count: counts.total,
      completed_count: counts.completed ?? 0,
    };
  });

  return c.json(result);
});

// GET /api/projects/:id — single project with its tasks
projects.get("/:id", (c) => {
  const id = c.req.param("id");
  const project = db.prepare("SELECT * FROM projects WHERE id = ?").get(id) as ProjectRow | undefined;
  if (!project) return c.json({ error: "Project not found" }, 404);

  const tasks = db
    .prepare(
      "SELECT * FROM tasks WHERE project_id = ? AND status != 'archived' ORDER BY CASE WHEN status = 'done' THEN 1 ELSE 0 END, created_at DESC"
    )
    .all(id);

  return c.json({ project, tasks });
});

// POST /api/projects — create a project
projects.post("/", async (c) => {
  const body = await c.req.json();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  if (!body.name) return c.json({ error: "name is required" }, 400);

  db.prepare(
    "INSERT INTO projects (id, name, description, category, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', ?, ?)"
  ).run(id, body.name, body.description || null, body.category || "work", now, now);

  const project = db.prepare("SELECT * FROM projects WHERE id = ?").get(id);
  console.log(`Project created: "${body.name}" [${body.category || "work"}]`);
  return c.json(project, 201);
});

// PATCH /api/projects/:id — update a project
projects.patch("/:id", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json();
  const now = new Date().toISOString();

  const existing = db.prepare("SELECT * FROM projects WHERE id = ?").get(id);
  if (!existing) return c.json({ error: "Project not found" }, 404);

  const fields: string[] = [];
  const values: unknown[] = [];
  const allowed = ["name", "description", "category", "status"];

  for (const field of allowed) {
    if (field in body) {
      fields.push(`${field} = ?`);
      values.push(body[field]);
    }
  }

  // Auto-set completed_at
  if (body.status === "completed") {
    fields.push("completed_at = ?");
    values.push(now);
  }

  fields.push("updated_at = ?");
  values.push(now);
  values.push(id);

  db.prepare(`UPDATE projects SET ${fields.join(", ")} WHERE id = ?`).run(...values);

  const updated = db.prepare("SELECT * FROM projects WHERE id = ?").get(id);
  return c.json(updated);
});

// DELETE /api/projects/:id — archive a project (unlinks tasks but doesn't delete them)
projects.delete("/:id", (c) => {
  const id = c.req.param("id");
  const now = new Date().toISOString();

  const existing = db.prepare("SELECT * FROM projects WHERE id = ?").get(id);
  if (!existing) return c.json({ error: "Project not found" }, 404);

  // Unlink tasks from this project
  db.prepare("UPDATE tasks SET project_id = NULL, updated_at = ? WHERE project_id = ?").run(now, id);
  // Archive the project
  db.prepare("UPDATE projects SET status = 'archived', updated_at = ? WHERE id = ?").run(now, id);

  return c.json({ success: true });
});

// POST /api/projects/:id/tasks/:taskId — assign a task to a project
projects.post("/:id/tasks/:taskId", (c) => {
  const projectId = c.req.param("id");
  const taskId = c.req.param("taskId");
  const now = new Date().toISOString();

  const project = db.prepare("SELECT * FROM projects WHERE id = ?").get(projectId);
  if (!project) return c.json({ error: "Project not found" }, 404);

  const task = db.prepare("SELECT * FROM tasks WHERE id = ?").get(taskId);
  if (!task) return c.json({ error: "Task not found" }, 404);

  db.prepare("UPDATE tasks SET project_id = ?, updated_at = ? WHERE id = ?").run(projectId, now, taskId);

  const updated = db.prepare("SELECT * FROM tasks WHERE id = ?").get(taskId);
  return c.json(updated);
});

// DELETE /api/projects/:id/tasks/:taskId — remove a task from a project
projects.delete("/:id/tasks/:taskId", (c) => {
  const taskId = c.req.param("taskId");
  const now = new Date().toISOString();

  db.prepare("UPDATE tasks SET project_id = NULL, updated_at = ? WHERE id = ?").run(now, taskId);

  const updated = db.prepare("SELECT * FROM tasks WHERE id = ?").get(taskId);
  return c.json(updated);
});

export default projects;
