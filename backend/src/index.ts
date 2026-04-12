import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { serve } from "@hono/node-server";
import { initDb } from "./db.js";
import db from "./db.js";
import taskRoutes from "./routes/tasks.js";
import calendarRoutes from "./routes/calendar.js";
import authRoutes from "./routes/auth.js";
import slackRoutes from "./routes/slack.js";
import chatRoutes from "./routes/chat.js";
import { startCronJobs } from "./cron.js";
import { curateFocusList } from "./services/focus-curator.js";

// Validate required environment variables
const required = ["ANTHROPIC_API_KEY"];
const missing = required.filter((k) => !process.env[k]);
if (missing.length > 0) {
  console.error(`Missing required environment variables: ${missing.join(", ")}`);
  process.exit(1);
}

const app = new Hono();

// Middleware — allow both localhost and production frontend
const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000";
const allowedOrigins = [frontendUrl, "http://localhost:3000"].filter(Boolean);

app.use(
  "*",
  cors({
    origin: (origin) => {
      if (!origin) return frontendUrl; // non-browser requests
      if (allowedOrigins.includes(origin)) return origin;
      return frontendUrl;
    },
    allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type"],
  })
);
app.use("*", logger());

// Health check
app.get("/api/health", (c) => {
  return c.json({ status: "ok", timestamp: new Date().toISOString() });
});

// Routes
app.route("/api/tasks", taskRoutes);
app.route("/api/calendar", calendarRoutes);
app.route("/auth", authRoutes);
app.route("/api/integrations/slack", slackRoutes);
app.route("/api/chat", chatRoutes);

// Briefings API
app.get("/api/briefings/latest", (c) => {
  const row = db
    .prepare(
      "SELECT id, content, generated_at, acknowledged FROM briefings ORDER BY generated_at DESC LIMIT 1"
    )
    .get() as
    | { id: string; content: string; generated_at: string; acknowledged: number }
    | undefined;

  if (!row) return c.json(null);

  try {
    const parsed = JSON.parse(row.content);
    return c.json({
      id: row.id,
      ...parsed,
      generated_at: row.generated_at,
      acknowledged: !!row.acknowledged,
    });
  } catch {
    return c.json({ id: row.id, content: row.content, generated_at: row.generated_at });
  }
});

// POST /api/briefings/refresh — trigger on-demand curation if stale (>30 min old)
app.post("/api/briefings/refresh", async (c) => {
  const latest = db
    .prepare("SELECT generated_at FROM briefings ORDER BY generated_at DESC LIMIT 1")
    .get() as { generated_at: string } | undefined;

  const thirtyMinAgo = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  if (latest && latest.generated_at > thirtyMinAgo) {
    return c.json({ refreshed: false, reason: "Recent curation exists" });
  }

  try {
    const result = await curateFocusList();
    return c.json({ refreshed: true, focus_ids: result?.focus_ids || [] });
  } catch (err) {
    console.error("On-demand curation failed:", err);
    return c.json({ refreshed: false, error: "Curation failed" }, 500);
  }
});

// Initialize database, start cron jobs, and start server
initDb();
startCronJobs();

const port = parseInt(process.env.PORT || "3001", 10);
console.log(`Server started on port ${port}`);
console.log(`CORS allowed origin: ${frontendUrl}`);

serve({ fetch: app.fetch, port });
