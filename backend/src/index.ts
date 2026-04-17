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
import projectRoutes from "./routes/projects.js";
import { startCronJobs } from "./cron.js";
import { curateFocusList } from "./services/focus-curator.js";
import { generateMorningBriefing } from "./services/morning-briefing.js";
import { generateEveningBriefing } from "./services/evening-briefing.js";
import { generateWeeklyReview } from "./services/weekly-review.js";
import { initPush, getVapidPublicKey, saveSubscription, removeSubscription } from "./services/push.js";
import { getTodayPT, getTodayBoundsPT } from "./timezone.js";
import { isGoogleConnected, syncCalendar } from "./integrations/google-calendar.js";
import { isMicrosoftConnected, syncWorkCalendar, scanEmails, preferredMicrosoftProvider } from "./integrations/microsoft-graph.js";
import { isSlackConnected, scanSlackMessages } from "./integrations/slack.js";
import { isOneNoteConnected, scanOneNoteForTasks } from "./integrations/onenote.js";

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
app.route("/api/projects", projectRoutes);

// ---- Morning briefing self-heal ----
// The node-cron "30 6 * * *" schedule misses when the Railway container is
// recycled or asleep across 6:30 AM PT. This checks on every briefing fetch:
// if it's past 6:30 AM PT and today's morning briefing doesn't exist, kick
// one off in the background.

let morningBriefingInFlight = false;

function todayPTHasMorningBriefing(): boolean {
  const today = getTodayPT(); // YYYY-MM-DD in PT
  const row = db
    .prepare(
      `SELECT generated_at FROM briefings
       WHERE type = 'morning'
       ORDER BY generated_at DESC LIMIT 1`
    )
    .get() as { generated_at: string } | undefined;
  if (!row) return false;
  // Convert generated_at (UTC ISO) to PT date and compare
  const genDatePT = new Date(row.generated_at).toLocaleDateString("en-CA", {
    timeZone: "America/Los_Angeles",
  });
  return genDatePT === today;
}

function isPastMorningBriefingTimePT(): boolean {
  // Current hour in PT
  const hourStr = new Date().toLocaleString("en-US", {
    timeZone: "America/Los_Angeles",
    hour: "numeric",
    hour12: false,
  });
  const hour = parseInt(hourStr, 10);
  return hour >= 6; // any time after 6am PT is a valid window
}

function selfHealMorningBriefing() {
  if (morningBriefingInFlight) return;
  if (!isPastMorningBriefingTimePT()) return;
  if (todayPTHasMorningBriefing()) return;

  morningBriefingInFlight = true;
  console.log("[briefing self-heal] No morning briefing for today yet — generating");
  generateMorningBriefing()
    .then((result) => {
      if (result) {
        console.log("[briefing self-heal] Generated successfully");
      } else {
        console.log("[briefing self-heal] Generation returned null");
      }
    })
    .catch((err) => {
      console.error("[briefing self-heal] Failed:", err);
    })
    .finally(() => {
      morningBriefingInFlight = false;
    });
}

// Briefings API
app.get("/api/briefings/latest", (c) => {
  // Self-heal in the background if needed (doesn't block this response)
  if (c.req.query("type") === "morning") {
    selfHealMorningBriefing();
  }
  const type = c.req.query("type");
  const query = type
    ? "SELECT id, type, content, generated_at, acknowledged FROM briefings WHERE type = ? ORDER BY generated_at DESC LIMIT 1"
    : "SELECT id, type, content, generated_at, acknowledged FROM briefings ORDER BY generated_at DESC LIMIT 1";
  const row = (type ? db.prepare(query).get(type) : db.prepare(query).get()) as
    | { id: string; type: string; content: string; generated_at: string; acknowledged: number }
    | undefined;

  if (!row) return c.json(null);

  try {
    const parsed = JSON.parse(row.content);
    return c.json({
      id: row.id,
      type: row.type || "focus",
      ...parsed,
      generated_at: row.generated_at,
      acknowledged: !!row.acknowledged,
    });
  } catch {
    return c.json({ id: row.id, type: row.type, content: row.content, generated_at: row.generated_at });
  }
});

app.post("/api/briefings/:id/acknowledge", (c) => {
  const { id } = c.req.param();
  db.prepare("UPDATE briefings SET acknowledged = 1 WHERE id = ?").run(id);
  return c.json({ success: true });
});

// POST /api/briefings/refresh — trigger on-demand curation if stale (>30 min old)
app.post("/api/briefings/refresh", async (c) => {
  const force = c.req.query("force") === "true";
  const latest = db
    .prepare("SELECT generated_at FROM briefings WHERE type = 'focus' ORDER BY generated_at DESC LIMIT 1")
    .get() as { generated_at: string } | undefined;

  // Bypass cooldown if any task has been updated more recently than the
  // last curation — stale focus lists miss newly-arrived items.
  let newerTaskExists = false;
  if (latest) {
    const row = db
      .prepare(
        "SELECT 1 FROM tasks WHERE updated_at > ? AND status NOT IN ('done','archived') LIMIT 1"
      )
      .get(latest.generated_at) as { 1: number } | undefined;
    newerTaskExists = !!row;
  }

  const thirtyMinAgo = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  if (!force && !newerTaskExists && latest && latest.generated_at > thirtyMinAgo) {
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

// POST /api/briefings/regenerate — force regenerate morning or evening briefing
app.post("/api/briefings/regenerate", async (c) => {
  const type = c.req.query("type") || "morning";
  try {
    if (type === "evening") {
      const result = await generateEveningBriefing();
      if (result) return c.json({ success: true, type: "evening" });
      return c.json({ success: false, reason: "No tasks to brief on" });
    }
    const result = await generateMorningBriefing();
    if (result) return c.json({ success: true, type: "morning" });
    return c.json({ success: false, reason: "No tasks to brief on" });
  } catch (err) {
    console.error(`${type} briefing regeneration failed:`, err);
    return c.json({ success: false, error: String(err) }, 500);
  }
});

// POST /api/weekly-review — generate weekly review data
app.post("/api/weekly-review", async (c) => {
  try {
    const review = await generateWeeklyReview();
    return c.json(review);
  } catch (err) {
    console.error("Weekly review generation failed:", err);
    return c.json({ error: "Weekly review generation failed" }, 500);
  }
});

// Push notification API
app.get("/api/push/vapid-key", (c) => {
  return c.json({ key: getVapidPublicKey() });
});

app.post("/api/push/subscribe", async (c) => {
  const body = await c.req.json<{
    endpoint: string;
    keys: { p256dh: string; auth: string };
  }>();

  if (!body.endpoint || !body.keys?.p256dh || !body.keys?.auth) {
    return c.json({ error: "Missing subscription fields" }, 400);
  }

  saveSubscription(body.endpoint, body.keys.p256dh, body.keys.auth);
  console.log(`[push] New subscription: ${body.endpoint.slice(0, 50)}...`);
  return c.json({ success: true });
});

app.delete("/api/push/unsubscribe", async (c) => {
  const body = await c.req.json<{ endpoint: string }>();
  if (!body.endpoint) {
    return c.json({ error: "Missing endpoint" }, 400);
  }

  removeSubscription(body.endpoint);
  return c.json({ success: true });
});

// Integration status
app.get("/api/status", (c) => {
  const googleConnected = isGoogleConnected();
  const microsoftConnected = isMicrosoftConnected();
  const slackConnected = isSlackConnected();
  const onenoteConnected = isOneNoteConnected();

  // Last sync times
  const lastGoogleSync = db
    .prepare("SELECT synced_at FROM calendar_events WHERE provider = 'google' ORDER BY synced_at DESC LIMIT 1")
    .get() as { synced_at: string } | undefined;

  const lastMsCalSync = db
    .prepare("SELECT synced_at FROM calendar_events WHERE provider = 'microsoft' ORDER BY synced_at DESC LIMIT 1")
    .get() as { synced_at: string } | undefined;

  const lastEmailSync = db
    .prepare("SELECT synced_at FROM email_sync_log ORDER BY synced_at DESC LIMIT 1")
    .get() as { synced_at: string } | undefined;

  const lastSlackSync = db
    .prepare("SELECT synced_at FROM slack_sync_log ORDER BY synced_at DESC LIMIT 1")
    .get() as { synced_at: string } | undefined;

  const lastOnenoteSync = db
    .prepare("SELECT synced_at FROM onenote_sync_log ORDER BY synced_at DESC LIMIT 1")
    .get() as { synced_at: string } | undefined;

  // Push subscription count
  const pushCount = (db
    .prepare("SELECT COUNT(*) as count FROM push_subscriptions")
    .get() as { count: number }).count;

  return c.json({
    integrations: {
      google: { connected: googleConnected, lastSync: lastGoogleSync?.synced_at || null, label: "Google Calendar" },
      microsoft: { connected: microsoftConnected, lastCalSync: lastMsCalSync?.synced_at || null, lastEmailSync: lastEmailSync?.synced_at || null, label: "Microsoft (Outlook)" },
      slack: { connected: slackConnected, lastSync: lastSlackSync?.synced_at || null, label: "Slack" },
      onenote: { connected: onenoteConnected, lastSync: lastOnenoteSync?.synced_at || null, label: "OneNote" },
    },
    pushSubscriptions: pushCount,
  });
});

async function runSync(deep: boolean) {
  const results: Record<string, unknown> = {};
  let totalTasksCreated = 0;

  const tallyTasksCreated = (r: unknown) => {
    if (r && typeof r === "object" && "tasksCreated" in r) {
      const n = (r as { tasksCreated?: unknown }).tasksCreated;
      if (typeof n === "number") totalTasksCreated += n;
    }
  };

  if (isGoogleConnected()) {
    try {
      results.google = await syncCalendar();
    } catch (err) {
      results.google = { error: String(err) };
    }
  }

  const msProviderSync = preferredMicrosoftProvider();
  if (msProviderSync) {
    try {
      results.microsoftCal = await syncWorkCalendar(msProviderSync);
    } catch (err) {
      results.microsoftCal = { error: String(err) };
    }
    try {
      results.email = await scanEmails(msProviderSync, { deep });
      tallyTasksCreated(results.email);
    } catch (err) {
      results.email = { error: String(err) };
    }
  }

  if (isSlackConnected()) {
    try {
      results.slack = await scanSlackMessages();
      tallyTasksCreated(results.slack);
    } catch (err) {
      results.slack = { error: String(err) };
    }
  }

  if (isOneNoteConnected()) {
    try {
      results.onenote = await scanOneNoteForTasks();
      tallyTasksCreated(results.onenote);
    } catch (err) {
      results.onenote = { error: String(err) };
    }
  }

  // If any new tasks were captured, re-curate the focus list so they can
  // surface on the dashboard immediately (bypasses the 30-min cooldown
  // that /api/briefings/refresh enforces).
  if (totalTasksCreated > 0) {
    try {
      await curateFocusList();
      (results as Record<string, unknown>).focusRecurated = true;
    } catch (err) {
      console.error("[sync] Focus re-curation failed:", err);
    }
  }

  return { synced: true, tasksCreated: totalTasksCreated, results };
}

// Fire-and-forget: sync can take several minutes when Claude API is
// overloaded (529 retries) or the inbox is deep. Return immediately so the
// browser / PWA doesn't hang; progress is visible in Railway logs and
// subsequent calls to /api/status + /api/calendar/debug.
function kickoffSync(deep: boolean) {
  runSync(deep)
    .then((r) => {
      console.log(`[sync] Completed — tasksCreated=${r.tasksCreated}`);
    })
    .catch((err) => {
      console.error("[sync] Failed:", err);
    });
}

app.post("/api/sync", (c) => {
  const deep = c.req.query("deep") === "true";
  kickoffSync(deep);
  return c.json({ started: true, deep });
});

// Debug: show actual scopes carried by the current MS access tokens
// so we can tell whether re-auth is needed after adding new Graph scopes.
app.get("/api/debug/ms-scopes", async (c) => {
  const rows = db
    .prepare(
      `SELECT provider, scope, expires_at, updated_at, access_token
       FROM oauth_tokens
       WHERE provider = 'microsoft'`
    )
    .all() as Array<{
    provider: string;
    scope: string | null;
    expires_at: string | null;
    updated_at: string | null;
    access_token: string;
  }>;

  const decodeJwtScp = (jwt: string): string | null => {
    try {
      const parts = jwt.split(".");
      if (parts.length < 2) return null;
      const payload = JSON.parse(
        Buffer.from(parts[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf-8")
      );
      return payload.scp || payload.roles?.join(" ") || null;
    } catch {
      return null;
    }
  };

  return c.json({
    providers: rows.map((r) => ({
      provider: r.provider,
      stored_scope: r.scope,
      jwt_scp_claim: decodeJwtScp(r.access_token),
      expires_at: r.expires_at,
      updated_at: r.updated_at,
      has_mail_readwrite:
        (r.scope || "").toLowerCase().includes("mail.readwrite") ||
        (decodeJwtScp(r.access_token) || "").toLowerCase().includes("mail.readwrite"),
      has_transcript:
        (r.scope || "").toLowerCase().includes("onlinemeetingtranscript") ||
        (decodeJwtScp(r.access_token) || "").toLowerCase().includes("onlinemeetingtranscript"),
      has_ai_insight:
        (r.scope || "").toLowerCase().includes("onlinemeetingaiinsight") ||
        (decodeJwtScp(r.access_token) || "").toLowerCase().includes("onlinemeetingaiinsight"),
    })),
    note: "If has_transcript or has_ai_insight is false, re-visit /auth/microsoft to re-consent.",
  });
});

// Debug: step-by-step transcript chain for a given ms_event_id
app.get("/api/debug/transcript-chain/:eventId", async (c) => {
  const eventId = c.req.param("eventId");
  const steps: Array<{ step: string; result: unknown; error?: string }> = [];

  try {
    const { graphRequest } = await import("./integrations/microsoft-graph.js");

    // Step 1: Get calendar event
    try {
      // Get event WITHOUT onlineMeetingId (doesn't exist on this tenant)
      const ev = await graphRequest("GET", `/me/events/${encodeURIComponent(eventId)}?$select=subject,onlineMeeting`);
      const joinUrl = ev?.onlineMeeting?.joinUrl;
      steps.push({ step: "1_get_event", result: { subject: ev?.subject, joinUrl } });

      if (joinUrl) {
        // Step 2a: JoinWebUrl filter (v1.0 - organizer only)
        try {
          const filter = encodeURIComponent(`JoinWebUrl eq '${joinUrl}'`);
          const v1Result = await graphRequest("GET", `/me/onlineMeetings?$filter=${filter}`);
          const meetings = v1Result?.value || [];
          steps.push({ step: "2a_joinurl_v1", result: { count: meetings.length, ids: meetings.map((m: any) => m.id) } });

          if (meetings.length > 0) {
            const meetingId = meetings[0].id;
            // Step 3: Try transcripts
            try {
              const t = await graphRequest("GET", `/me/onlineMeetings/${encodeURIComponent(meetingId)}/transcripts`, undefined, undefined, { useBeta: true });
              steps.push({ step: "3_transcripts_beta", result: { count: t?.value?.length, items: (t?.value || []).map((x: any) => ({ id: x.id, createdDateTime: x.createdDateTime })) } });
            } catch (err: any) {
              steps.push({ step: "3_transcripts_beta", result: null, error: err.message });
            }
            // Step 4: Try AI insights
            try {
              const ai = await graphRequest("GET", `/me/onlineMeetings/${encodeURIComponent(meetingId)}/aiInsights`, undefined, undefined, { useBeta: true });
              steps.push({ step: "4_ai_insights_beta", result: { count: ai?.value?.length } });
            } catch (err: any) {
              steps.push({ step: "4_ai_insights_beta", result: null, error: err.message });
            }
          }
        } catch (err: any) {
          steps.push({ step: "2a_joinurl_v1", result: null, error: err.message });
        }

        // Step 2b: JoinWebUrl filter (beta - might work for attendees)
        try {
          const filter = encodeURIComponent(`JoinWebUrl eq '${joinUrl}'`);
          const betaResult = await graphRequest("GET", `/me/onlineMeetings?$filter=${filter}`, undefined, undefined, { useBeta: true });
          const meetings = betaResult?.value || [];
          steps.push({ step: "2b_joinurl_beta", result: { count: meetings.length, ids: meetings.map((m: any) => m.id) } });

          if (meetings.length > 0 && !steps.some(s => s.step === "3_transcripts_beta")) {
            const meetingId = meetings[0].id;
            try {
              const t = await graphRequest("GET", `/me/onlineMeetings/${encodeURIComponent(meetingId)}/transcripts`, undefined, undefined, { useBeta: true });
              steps.push({ step: "3b_transcripts_beta_via_beta_meeting", result: { count: t?.value?.length } });
            } catch (err: any) {
              steps.push({ step: "3b_transcripts_beta_via_beta_meeting", result: null, error: err.message });
            }
          }
        } catch (err: any) {
          steps.push({ step: "2b_joinurl_beta", result: null, error: err.message });
        }
      }

    } catch (err: any) {
      steps.push({ step: "1_get_event", result: null, error: err.message });
    }
  } catch (err: any) {
    steps.push({ step: "0_import", result: null, error: err.message });
  }

  return c.json({ eventId, steps });
});

// Debug: show VTT sample + extracted speakers for a meeting
app.get("/api/debug/transcript-speakers/:eventId", async (c) => {
  try {
    const { graphRequest } = await import("./integrations/microsoft-graph.js");
    const eventId = c.req.param("eventId");

    // Get event
    const ev = await graphRequest("GET", `/me/events/${encodeURIComponent(eventId)}?$select=subject,onlineMeeting,attendees`);
    const joinUrl = ev?.onlineMeeting?.joinUrl;
    if (!joinUrl) return c.json({ error: "No joinUrl on event" });

    // Get attendees from calendar
    const calAttendees = (ev?.attendees || []).map((a: any) => ({
      name: a.emailAddress?.name,
      email: a.emailAddress?.address,
      response: a.status?.response,
    }));

    // Get meeting
    const filter = encodeURIComponent(`JoinWebUrl eq '${joinUrl}'`);
    const meetingData = await graphRequest("GET", `/me/onlineMeetings?$filter=${filter}`);
    const meeting = meetingData?.value?.[0];
    if (!meeting) return c.json({ error: "JoinWebUrl filter returned empty", calAttendees });

    // Get latest transcript
    const tList = await graphRequest("GET", `/me/onlineMeetings/${encodeURIComponent(meeting.id)}/transcripts`, undefined, undefined, { useBeta: true });
    const latest = tList?.value?.[0];
    if (!latest) return c.json({ error: "No transcripts", meetingId: meeting.id, calAttendees });

    // Fetch VTT content
    const vtt = await graphRequest("GET", `/me/onlineMeetings/${encodeURIComponent(meeting.id)}/transcripts/${encodeURIComponent(latest.id)}/content?$format=text/vtt`, undefined, undefined, { useBeta: true });

    const vttType = typeof vtt;
    const vttSample = typeof vtt === "string" ? vtt.slice(0, 2000) : JSON.stringify(vtt).slice(0, 2000);

    // Extract speakers
    const speakers = new Set<string>();
    if (typeof vtt === "string") {
      for (const line of vtt.split(/\r?\n/)) {
        const m = line.trim().match(/^<v\s+([^>]+)>/);
        if (m) speakers.add(m[1]);
      }
    }

    return c.json({
      subject: ev.subject,
      calAttendees,
      vttType,
      vttSampleFirst2000chars: vttSample,
      extractedSpeakers: [...speakers],
      transcriptId: latest.id,
      transcriptCreated: latest.createdDateTime,
    });
  } catch (err: any) {
    return c.json({ error: err.message });
  }
});

// Debug: call getMeetingTranscript directly and show what it returns
app.get("/api/debug/transcript-full/:eventId", async (c) => {
  try {
    const { getMeetingTranscript } = await import("./integrations/ms-actions.js");
    const result = await getMeetingTranscript(c.req.param("eventId"));
    return c.json({
      speakers: result.speakers,
      calendarAttendees: result.calendarAttendees,
      transcriptCount: result.transcriptCount,
      contentFirst3000chars: result.content.slice(0, 3000),
      note: result.note,
    });
  } catch (err: any) {
    return c.json({ error: err.message });
  }
});

// Clear chat history (so agent doesn't use cached wrong answers)
app.post("/api/chat/clear", (c) => {
  db.prepare("DELETE FROM chat_messages").run();
  return c.json({ cleared: true });
});

// Debug: show all calendar events in the DB for today
app.get("/api/debug/calendar-db", (c) => {
  const { start, end } = getTodayBoundsPT();
  const events = db.prepare(
    `SELECT id, title, start_time, end_time, provider, calendar_id, calendar_name, ms_event_id, google_event_id, synced_at
     FROM calendar_events
     WHERE start_time >= ? AND start_time < ?
     ORDER BY start_time`
  ).all(start, end);
  return c.json({ todayStart: start, todayEnd: end, count: events.length, events });
});

// Debug: dump ms_message_id coverage + sample source_urls for email tasks
app.get("/api/debug/email-tasks", (c) => {
  const rows = db
    .prepare(
      `SELECT id, title, status, ms_message_id, source_url
       FROM tasks
       WHERE source = 'email'
       ORDER BY created_at DESC
       LIMIT 50`
    )
    .all() as Array<{
    id: string;
    title: string;
    status: string;
    ms_message_id: string | null;
    source_url: string | null;
  }>;
  const total = rows.length;
  const withId = rows.filter((r) => r.ms_message_id).length;
  return c.json({
    total,
    withMsMessageId: withId,
    withoutMsMessageId: total - withId,
    tasks: rows.map((r) => ({
      id: r.id,
      title: r.title.slice(0, 80),
      status: r.status,
      has_ms_message_id: !!r.ms_message_id,
      ms_message_id_preview: r.ms_message_id
        ? r.ms_message_id.slice(0, 40) + "…"
        : null,
      source_url_preview: r.source_url ? r.source_url.slice(0, 80) + "…" : null,
    })),
  });
});

// GET alias so Marcel can trigger a deep sync from the browser address bar.
app.get("/api/sync", (c) => {
  const deep = c.req.query("deep") === "true";
  kickoffSync(deep);
  return c.json({ started: true, deep });
});

// Initialize database, push notifications, start cron jobs, and start server
initDb();
initPush();
startCronJobs();

// Self-heal morning briefing on startup: if the cron missed today's 6:30 AM PT
// window (e.g. container was asleep/recycled across that moment), generate now.
// Delayed 10s so initial DB/push setup completes first.
setTimeout(() => selfHealMorningBriefing(), 10_000);

const port = parseInt(process.env.PORT || "3001", 10);
console.log(`Server started on port ${port}`);
console.log(`CORS allowed origin: ${frontendUrl}`);

serve({ fetch: app.fetch, port });
