import { Hono } from "hono";
import db from "../db.js";
import { getTodayBoundsPT } from "../timezone.js";

const calendar = new Hono();

// GET /api/calendar/today — today's calendar events (filtered by preferences)
calendar.get("/today", (c) => {
  const { start, end } = getTodayBoundsPT();

  const events = db
    .prepare(
      `SELECT * FROM calendar_events
       WHERE start_time >= ? AND start_time < ?
       ORDER BY start_time ASC`
    )
    .all(start, end);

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

// GET /api/calendar/debug — raw rows for today (diagnostic only)
calendar.get("/debug", (c) => {
  const { start, end } = getTodayBoundsPT();
  const rows = db
    .prepare(
      `SELECT id, provider, google_event_id, ms_event_id, title, start_time, end_time,
              calendar_name, calendar_id, category, synced_at
       FROM calendar_events
       WHERE start_time >= ? AND start_time < ?
       ORDER BY start_time ASC`
    )
    .all(start, end);

  const prefs = db
    .prepare("SELECT calendar_id, calendar_name, provider, visible FROM calendar_preferences")
    .all();

  const countByProvider = db
    .prepare(
      `SELECT provider, COUNT(*) as n
       FROM calendar_events
       WHERE start_time >= ? AND start_time < ?
       GROUP BY provider`
    )
    .all(start, end);

  return c.json({
    window: { start, end },
    countByProvider,
    rows,
    preferences: prefs,
  });
});

export default calendar;
