import { Hono } from "hono";
import db from "../db.js";

const calendar = new Hono();

// GET /api/calendar/today — today's calendar events
calendar.get("/today", (c) => {
  const now = new Date();

  // Use local date string (YYYY-MM-DD) to match against stored ISO timestamps
  // This catches both all-day events and timed events for today
  const localDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

  const events = db
    .prepare(
      `SELECT * FROM calendar_events
       WHERE start_time LIKE ? OR start_time BETWEEN ? AND ?
       ORDER BY start_time ASC`
    )
    .all(
      `${localDate}%`,
      new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString(),
      new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toISOString()
    );

  // Deduplicate by google_event_id or ms_event_id
  const seen = new Set<string>();
  const unique = [];
  for (const event of events as Array<{ google_event_id: string | null; ms_event_id: string | null; provider: string }>) {
    const key = event.provider === "microsoft"
      ? `ms:${event.ms_event_id}`
      : `g:${event.google_event_id}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(event);
    }
  }

  // Sort by start_time
  unique.sort((a: any, b: any) =>
    new Date(a.start_time).getTime() - new Date(b.start_time).getTime()
  );

  return c.json(unique);
});

export default calendar;
