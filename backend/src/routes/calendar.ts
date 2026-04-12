import { Hono } from "hono";
import db from "../db.js";

const calendar = new Hono();

// GET /api/calendar/today — today's calendar events (filtered by preferences)
calendar.get("/today", (c) => {
  const now = new Date();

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

  // Get hidden calendar IDs
  const hiddenCalendars = new Set(
    (db.prepare("SELECT calendar_id FROM calendar_preferences WHERE visible = 0").all() as Array<{ calendar_id: string }>)
      .map((r) => r.calendar_id)
  );

  // Deduplicate and filter by preferences
  const seen = new Set<string>();
  const unique = [];
  for (const event of events as Array<{
    google_event_id: string | null;
    ms_event_id: string | null;
    provider: string;
    calendar_id: string | null;
  }>) {
    // Skip hidden calendars
    if (event.calendar_id && hiddenCalendars.has(event.calendar_id)) continue;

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

// GET /api/calendar/preferences — list all calendars with visibility
calendar.get("/preferences", (c) => {
  const prefs = db
    .prepare("SELECT calendar_id, calendar_name, provider, visible FROM calendar_preferences ORDER BY provider, calendar_name")
    .all() as Array<{
    calendar_id: string;
    calendar_name: string;
    provider: string;
    visible: number;
  }>;

  return c.json(
    prefs.map((p) => ({
      ...p,
      visible: !!p.visible,
    }))
  );
});

// PATCH /api/calendar/preferences/:calendarId — toggle visibility
calendar.patch("/preferences/:calendarId", async (c) => {
  const calendarId = c.req.param("calendarId");
  const body = await c.req.json<{ visible: boolean }>();

  const existing = db
    .prepare("SELECT calendar_id FROM calendar_preferences WHERE calendar_id = ?")
    .get(calendarId);

  if (!existing) {
    return c.json({ error: "Calendar not found" }, 404);
  }

  db.prepare(
    "UPDATE calendar_preferences SET visible = ?, updated_at = datetime('now') WHERE calendar_id = ?"
  ).run(body.visible ? 1 : 0, calendarId);

  return c.json({ success: true, calendar_id: calendarId, visible: body.visible });
});

export default calendar;
