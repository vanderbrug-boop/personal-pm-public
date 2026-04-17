import { google } from "googleapis";
import db from "../db.js";
import { getTodayBoundsPT, getTodayPT } from "../timezone.js";

const SCOPES = ["https://www.googleapis.com/auth/calendar.readonly"];

function getOAuth2Client() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri =
    process.env.GOOGLE_REDIRECT_URI ||
    "http://localhost:3001/auth/google/callback";

  if (!clientId || !clientSecret) {
    throw new Error(
      "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set in .env"
    );
  }

  return new google.auth.OAuth2(clientId, clientSecret, redirectUri);
}

export function getAuthUrl(): string {
  const oauth2Client = getOAuth2Client();
  return oauth2Client.generateAuthUrl({
    access_type: "offline",
    scope: SCOPES,
    prompt: "consent",
  });
}

export async function handleCallback(code: string): Promise<void> {
  const oauth2Client = getOAuth2Client();
  const { tokens } = await oauth2Client.getToken(code);

  const now = new Date().toISOString();
  const existing = db
    .prepare("SELECT id FROM oauth_tokens WHERE provider = 'google'")
    .get() as { id: string } | undefined;

  if (existing) {
    db.prepare(
      `UPDATE oauth_tokens SET access_token = ?, refresh_token = COALESCE(?, refresh_token), expires_at = ?, scope = ?, updated_at = ? WHERE provider = 'google'`
    ).run(
      tokens.access_token,
      tokens.refresh_token || null,
      tokens.expiry_date
        ? new Date(tokens.expiry_date).toISOString()
        : null,
      tokens.scope || SCOPES.join(" "),
      now
    );
  } else {
    db.prepare(
      `INSERT INTO oauth_tokens (id, provider, access_token, refresh_token, expires_at, scope, created_at, updated_at) VALUES (?, 'google', ?, ?, ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      tokens.access_token,
      tokens.refresh_token || null,
      tokens.expiry_date
        ? new Date(tokens.expiry_date).toISOString()
        : null,
      tokens.scope || SCOPES.join(" "),
      now,
      now
    );
  }

  console.log("Google OAuth tokens stored successfully");
}

function getAuthenticatedClient() {
  const tokenRow = db
    .prepare("SELECT * FROM oauth_tokens WHERE provider = 'google'")
    .get() as
    | {
        access_token: string;
        refresh_token: string | null;
        expires_at: string | null;
      }
    | undefined;

  if (!tokenRow) {
    throw new Error("Google not connected — visit /auth/google to authorize");
  }

  const oauth2Client = getOAuth2Client();
  oauth2Client.setCredentials({
    access_token: tokenRow.access_token,
    refresh_token: tokenRow.refresh_token || undefined,
    expiry_date: tokenRow.expires_at
      ? new Date(tokenRow.expires_at).getTime()
      : undefined,
  });

  // Auto-refresh handler: update stored tokens when refreshed
  oauth2Client.on("tokens", (tokens) => {
    const now = new Date().toISOString();
    db.prepare(
      `UPDATE oauth_tokens SET access_token = ?, expires_at = ?, updated_at = ? WHERE provider = 'google'`
    ).run(
      tokens.access_token,
      tokens.expiry_date
        ? new Date(tokens.expiry_date).toISOString()
        : null,
      now
    );
    console.log("Google access token auto-refreshed");
  });

  return oauth2Client;
}

function categorizeEvent(
  title: string,
  calendarName: string
): "work" | "home" | "family" | "creative" {
  const calLower = calendarName.toLowerCase();
  const titleLower = title.toLowerCase();

  // Work calendars
  if (calLower.includes("acurastem") || calLower.includes("work")) {
    return "work";
  }

  // Family calendars
  if (
    calLower.includes("family") ||
    calLower.includes("kids") ||
    calLower.includes("charlotte")
  ) {
    return "family";
  }

  // Family keywords in title
  if (
    titleLower.includes("gymnastics") ||
    titleLower.includes("school") ||
    titleLower.includes("pickup") ||
    titleLower.includes("pick-up") ||
    titleLower.includes("drop-off") ||
    titleLower.includes("dropoff") ||
    titleLower.includes("charlotte") ||
    titleLower.includes("belinda")
  ) {
    return "family";
  }

  // Creative keywords
  if (
    titleLower.includes("animated") ||
    titleLower.includes("series") ||
    titleLower.includes("storyboard") ||
    titleLower.includes("creative")
  ) {
    return "creative";
  }

  // Default
  return "home";
}

export async function syncCalendar(): Promise<{
  synced: number;
  calendars: number;
}> {
  const oauth2Client = getAuthenticatedClient();
  const calendarApi = google.calendar({ version: "v3", auth: oauth2Client });

  // Get all calendars the user has access to
  const calendarList = await calendarApi.calendarList.list();
  const calendars = calendarList.data.items || [];

  // Use PT boundaries so we fetch the right "today" on UTC servers
  const { start: todayStartISO, end: todayEndISO } = getTodayBoundsPT();
  const startOfDay = new Date(todayStartISO);
  const endOfDay = new Date(todayEndISO);

  let totalSynced = 0;
  // Track every (calendar_id, google_event_id) we see this pass so we can
  // prune rows for events that were deleted in Google. Without this, stale
  // events linger in the dashboard forever.
  const seenByCalendar = new Map<string, Set<string>>();

  const upsertStmt = db.prepare(`
    INSERT INTO calendar_events (id, google_event_id, title, start_time, end_time, calendar_name, calendar_id, category, attendees, organizer, description, synced_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(google_event_id) DO UPDATE SET
      title = excluded.title,
      start_time = excluded.start_time,
      end_time = excluded.end_time,
      calendar_name = excluded.calendar_name,
      category = excluded.category,
      attendees = excluded.attendees,
      organizer = excluded.organizer,
      description = excluded.description,
      synced_at = excluded.synced_at
  `);

  // Register all calendars in preferences (upsert name, don't change visibility)
  const upsertPrefStmt = db.prepare(`
    INSERT INTO calendar_preferences (calendar_id, calendar_name, provider, visible)
    VALUES (?, ?, 'google', 1)
    ON CONFLICT(calendar_id) DO UPDATE SET calendar_name = excluded.calendar_name
  `);
  for (const cal of calendars) {
    if (cal.id && cal.summary) {
      upsertPrefStmt.run(cal.id, cal.summary);
    }
  }

  // Get hidden calendar IDs
  const hiddenCalendars = new Set(
    (db.prepare("SELECT calendar_id FROM calendar_preferences WHERE visible = 0 AND provider = 'google'").all() as Array<{ calendar_id: string }>)
      .map((r) => r.calendar_id)
  );

  for (const cal of calendars) {
    if (!cal.id) continue;

    // Skip calendars the user has hidden
    if (hiddenCalendars.has(cal.id)) continue;

    try {
      const events = await calendarApi.events.list({
        calendarId: cal.id,
        timeMin: startOfDay.toISOString(),
        timeMax: endOfDay.toISOString(),
        singleEvents: true,
        orderBy: "startTime",
      });

      // Initialize seen set for this calendar even if it has zero events
      // (empty set is important — lets us delete all stale rows).
      if (!seenByCalendar.has(cal.id)) seenByCalendar.set(cal.id, new Set());
      for (const event of events.data.items || []) {
        if (!event.id || !event.summary) continue;
        // Skip cancelled events (Google uses status = "cancelled")
        if (event.status === "cancelled") continue;
        seenByCalendar.get(cal.id)!.add(event.id);

        const isAllDay = !event.start?.dateTime;
        let startTimeStr: string;
        let endTimeStr: string;

        if (isAllDay) {
          // All-day events: use the event's own date, stored as PT midnight
          // Google all-day events have start.date like "2026-04-12"
          const eventDate = event.start!.date || getTodayPT();
          const [y, mo, d] = eventDate.split("-").map(Number);
          // Store as start/end of that day — use a fixed time so it sorts correctly
          startTimeStr = new Date(Date.UTC(y, mo - 1, d, 7, 0, 0)).toISOString(); // midnight PT ≈ 7am UTC
          endTimeStr = new Date(Date.UTC(y, mo - 1, d, 7, 59, 59)).toISOString();
        } else {
          startTimeStr = new Date(event.start!.dateTime!).toISOString();
          endTimeStr = new Date(event.end?.dateTime || event.start!.dateTime!).toISOString();
        }

        const calendarName = cal.summary || "Unknown";
        const category = categorizeEvent(event.summary, calendarName);

        // Extract attendees (exclude self), organizer, description
        const attendees = (event.attendees || [])
          .filter((a) => !a.self)
          .map((a) => a.displayName || a.email?.split("@")[0] || "")
          .filter(Boolean);
        const organizerName = event.organizer?.displayName || event.organizer?.email?.split("@")[0] || null;
        const eventDescription = event.description || null;

        upsertStmt.run(
          crypto.randomUUID(),
          event.id,
          isAllDay ? `[All day] ${event.summary}` : event.summary,
          startTimeStr,
          endTimeStr,
          calendarName,
          cal.id,
          category,
          attendees.length > 0 ? JSON.stringify(attendees) : null,
          organizerName,
          eventDescription,
          new Date().toISOString()
        );

        totalSynced++;
      }
    } catch (err) {
      console.error(`Failed to sync calendar "${cal.summary}":`, err);
    }
  }

  // Prune events deleted in Google. Scoped to today's window + only the
  // calendars we actually fetched this pass (so hidden-calendar rows and
  // out-of-window rows are untouched).
  let pruned = 0;
  const deleteStmt = db.prepare(
    `DELETE FROM calendar_events
     WHERE (provider = 'google' OR provider IS NULL)
       AND calendar_id = ?
       AND start_time >= ?
       AND start_time < ?
       AND google_event_id IS NOT NULL
       AND google_event_id NOT IN (SELECT value FROM json_each(?))`
  );
  for (const [calId, seen] of seenByCalendar.entries()) {
    const res = deleteStmt.run(
      calId,
      startOfDay.toISOString(),
      endOfDay.toISOString(),
      JSON.stringify(Array.from(seen))
    );
    if (res.changes > 0) {
      console.log(
        `[google-cal] pruned ${res.changes} deleted event(s) from "${calId}"`
      );
      pruned += res.changes;
    }
  }

  console.log(
    `Calendar sync complete: ${totalSynced} events from ${calendars.length} calendars (${pruned} pruned)`
  );
  return { synced: totalSynced, calendars: calendars.length };
}

export async function syncCalendarForDate(date: string): Promise<{ synced: number }> {
  const { ptToUTC } = await import("../timezone.js");
  const oauth2Client = getAuthenticatedClient();
  const calendarApi = google.calendar({ version: "v3", auth: oauth2Client });

  const calendarList = await calendarApi.calendarList.list();
  const calendars = calendarList.data.items || [];

  const dayStart = new Date(ptToUTC(`${date}T00:00:00`));
  const dayEnd = new Date(ptToUTC(`${date}T23:59:59`));

  // Check visibility preferences
  const hiddenCalendars = new Set(
    (db.prepare("SELECT calendar_id FROM calendar_preferences WHERE visible = 0").all() as Array<{ calendar_id: string }>)
      .map((r) => r.calendar_id)
  );

  const upsertStmt = db.prepare(`
    INSERT INTO calendar_events (id, google_event_id, title, start_time, end_time, calendar_name, calendar_id, category, provider, synced_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'google', datetime('now'))
    ON CONFLICT(google_event_id) DO UPDATE SET
      title = excluded.title, start_time = excluded.start_time, end_time = excluded.end_time,
      calendar_name = excluded.calendar_name, category = excluded.category, synced_at = excluded.synced_at
  `);

  let totalSynced = 0;
  for (const cal of calendars) {
    if (!cal.id || hiddenCalendars.has(cal.id)) continue;
    try {
      const events = await calendarApi.events.list({
        calendarId: cal.id,
        timeMin: dayStart.toISOString(),
        timeMax: dayEnd.toISOString(),
        singleEvents: true,
        orderBy: "startTime",
      });
      for (const event of events.data.items || []) {
        if (!event.summary || !event.id) continue;
        const isAllDay = !!event.start?.date;
        let startTimeStr: string;
        let endTimeStr: string;
        if (isAllDay) {
          const [y, mo, d] = (event.start!.date!).split("-").map(Number);
          startTimeStr = new Date(Date.UTC(y, mo - 1, d, 7, 0, 0)).toISOString();
          endTimeStr = new Date(Date.UTC(y, mo - 1, d, 7, 59, 59)).toISOString();
        } else {
          startTimeStr = new Date(event.start!.dateTime!).toISOString();
          endTimeStr = new Date(event.end?.dateTime || event.start!.dateTime!).toISOString();
        }
        const title = isAllDay ? `[All day] ${event.summary}` : event.summary;
        const category = categorizeEvent(event.summary, cal.summary || "");
        upsertStmt.run(crypto.randomUUID(), event.id, title, startTimeStr, endTimeStr, cal.summary || "Unknown", cal.id, category);
        totalSynced++;
      }
    } catch {}
  }
  console.log(`Google Calendar: synced ${totalSynced} events for ${date}`);
  return { synced: totalSynced };
}

export function isGoogleConnected(): boolean {
  const tokenRow = db
    .prepare("SELECT id FROM oauth_tokens WHERE provider = 'google'")
    .get();
  return !!tokenRow;
}
