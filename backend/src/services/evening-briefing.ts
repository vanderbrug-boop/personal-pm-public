import Anthropic from "@anthropic-ai/sdk";
import db from "../db.js";
import {
  getTodayPT,
  getTomorrowPT,
  getTomorrowDayOfWeekPT,
  getTomorrowBoundsPT,
  getTodayBoundsPT,
  formatTimePT,
} from "../timezone.js";
import { isGoogleConnected, syncCalendarForDate } from "../integrations/google-calendar.js";
import { isMicrosoftConnected, syncWorkCalendarForDate } from "../integrations/microsoft-graph.js";

const EVENING_SYSTEM_PROMPT = `You are Marcel's AI personal project manager. Your job is to generate his evening briefing — a concise, personal end-of-day digest that helps him wrap up and prepare for tomorrow.

About Marcel:
- CSO of AcuraStem, a biotech company developing ALS therapeutics
- Father of Charlotte (11, 5th grade) — gymnastics, school projects
- Married to Belinda; shared family Google Calendar
- Working on a creative animated YouTube series
- Based in San Francisco

Your output must be ONLY valid JSON with this exact structure:
{
  "greeting": "A brief, personal evening message. Acknowledge what was accomplished today if anything notable, then preview tomorrow.",
  "tomorrow_calendar_summary": "One line about tomorrow's meetings. null if no meetings.",
  "tomorrow_prep": [
    {
      "time": "9:00 AM",
      "title": "Meeting Name",
      "prep_note": "Brief note about what to prepare"
    }
  ],
  "carry_forward": ["task-id-1", "task-id-2"],
  "carry_forward_note": "Brief note about unfinished high-priority items that should be top of mind tomorrow.",
  "nudge": "Optional: one kind observation about the day or week. null if nothing notable."
}

Rules:
- The greeting should be warm and brief — acknowledge if it was a heavy day (many meetings) or a light one
- If tomorrow has early or important meetings, flag them
- carry_forward: pick 1-3 tasks MAX that are high-priority and didn't get done today. Skip routine/low-priority items.
- If it's Friday evening, mention the weekend and any family/home items that might matter
- tomorrow_prep: only include meetings that need actual prep, not routine check-ins. Empty array if nothing needs prep.
- Keep everything SHORT — this is a glanceable evening wrap-up, not a report

Return ONLY valid JSON. No explanation, no markdown.`;

interface TaskRow {
  id: string;
  title: string;
  category: string;
  priority: string;
  status: string;
  source: string;
  due_date: string | null;
  waiting_on: string | null;
  created_at: string;
}

interface CalendarRow {
  title: string;
  start_time: string;
  end_time: string;
  calendar_name: string | null;
  category: string;
  attendees: string | null;
  organizer: string | null;
  description: string | null;
}

export interface EveningBriefingContent {
  type: "evening";
  greeting: string;
  tomorrow_calendar_summary: string | null;
  tomorrow_prep: Array<{
    time: string;
    title: string;
    prep_note: string;
  }>;
  carry_forward: string[];
  carry_forward_note: string | null;
  nudge: string | null;
  tomorrow_event_count: number;
  tasks_completed_today: number;
}

export async function generateEveningBriefing(): Promise<EveningBriefingContent | null> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.log("[evening-briefing] No ANTHROPIC_API_KEY, skipping");
    return null;
  }

  const anthropic = new Anthropic({ apiKey });
  const today = getTodayPT();
  const tomorrow = getTomorrowPT();
  const tomorrowDay = getTomorrowDayOfWeekPT();

  // 0. Sync tomorrow's calendar from both providers so the DB has fresh data.
  // The regular cron only syncs today's events — tomorrow's events won't exist
  // in the DB unless we explicitly fetch them here.
  try {
    const syncPromises: Promise<unknown>[] = [];
    if (isGoogleConnected()) syncPromises.push(syncCalendarForDate(tomorrow));
    if (isMicrosoftConnected()) syncPromises.push(syncWorkCalendarForDate(tomorrow));
    if (syncPromises.length > 0) {
      await Promise.all(syncPromises);
      console.log(`[evening-briefing] Synced tomorrow's calendar (${tomorrow})`);
    }
  } catch (err) {
    console.error("[evening-briefing] Tomorrow calendar sync failed:", err);
    // Continue anyway — we'll just have whatever was already in the DB
  }

  // 1. Open tasks
  const openTasks = db
    .prepare(
      `SELECT id, title, category, priority, status, source, due_date, waiting_on, created_at
       FROM tasks
       WHERE status NOT IN ('done', 'archived')
         AND (snoozed_until IS NULL OR snoozed_until <= datetime('now'))
       ORDER BY created_at`
    )
    .all() as TaskRow[];

  if (openTasks.length === 0) {
    console.log("[evening-briefing] No open tasks, skipping");
    return null;
  }

  // 2. Tasks completed today
  const { start: todayStart, end: todayEnd } = getTodayBoundsPT();
  const completedToday = (
    db
      .prepare(
        `SELECT COUNT(*) as count FROM tasks
         WHERE status IN ('done', 'archived')
           AND completed_at >= ? AND completed_at < ?`
      )
      .get(todayStart, todayEnd) as { count: number }
  ).count;

  // 3. Today's calendar (for context on how the day went)
  const todayEvents = db
    .prepare(
      "SELECT title, start_time, end_time, calendar_name, category FROM calendar_events WHERE start_time >= ? AND start_time < ? ORDER BY start_time"
    )
    .all(todayStart, todayEnd) as CalendarRow[];

  // 4. Tomorrow's calendar
  const { start: tomorrowStart, end: tomorrowEnd } = getTomorrowBoundsPT();
  const tomorrowEvents = db
    .prepare(
      "SELECT title, start_time, end_time, calendar_name, category, attendees, organizer, description FROM calendar_events WHERE start_time >= ? AND start_time < ? ORDER BY start_time"
    )
    .all(tomorrowStart, tomorrowEnd) as CalendarRow[];

  // 5. Format data for the prompt
  let taskList = "";
  for (const t of openTasks) {
    const ageDays = Math.floor(
      (Date.now() - new Date(t.created_at).getTime()) / (1000 * 60 * 60 * 24)
    );
    const dueStr = t.due_date ? ` | due: ${t.due_date}` : "";
    const waitStr = t.waiting_on ? ` | waiting on: ${t.waiting_on}` : "";
    taskList += `- [${t.id}] "${t.title}" (${t.category}/${t.priority}/${t.status}, ${ageDays}d old${dueStr}${waitStr})\n`;
  }

  let todayCalStr = "";
  if (todayEvents.length > 0) {
    for (const e of todayEvents) {
      todayCalStr += `- ${formatTimePT(e.start_time)}: ${e.title}\n`;
    }
  } else {
    todayCalStr = "No events today.\n";
  }

  let tomorrowCalStr = "";
  if (tomorrowEvents.length > 0) {
    for (const e of tomorrowEvents) {
      let line = `- ${formatTimePT(e.start_time)}: ${e.title} (${e.calendar_name || e.category})`;
      if (e.attendees) {
        try {
          const names = JSON.parse(e.attendees) as string[];
          if (names.length > 0) line += ` [attendees: ${names.join(", ")}]`;
        } catch {}
      }
      if (e.description) line += ` [desc: ${e.description.slice(0, 120)}]`;
      tomorrowCalStr += line + "\n";
    }
  } else {
    tomorrowCalStr = "No events tomorrow.\n";
  }

  const userMessage = `Generate Marcel's evening briefing.

Date: ${today} (wrapping up)
Tomorrow: ${tomorrowDay}, ${tomorrow}
Tasks completed today: ${completedToday}
Total open tasks: ${openTasks.length}

Today's calendar (${todayEvents.length} events):
${todayCalStr}

Tomorrow's calendar (${tomorrowEvents.length} events):
${tomorrowCalStr}

Open tasks (carry-forward candidates):
${taskList}

Generate the evening briefing JSON.`;

  try {
    const response = await anthropic.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 768,
      system: EVENING_SYSTEM_PROMPT,
      messages: [{ role: "user", content: userMessage }],
    });

    const responseText =
      response.content[0].type === "text" ? response.content[0].text : "";

    const cleanedText = responseText
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```\s*$/i, "")
      .trim();

    const parsed = JSON.parse(cleanedText) as {
      greeting: string;
      tomorrow_calendar_summary: string | null;
      tomorrow_prep?: Array<{ time: string; title: string; prep_note: string }>;
      carry_forward: string[];
      carry_forward_note: string | null;
      nudge: string | null;
    };

    if (typeof parsed.greeting !== "string") {
      console.error("[evening-briefing] Invalid response:", responseText);
      return null;
    }

    // Filter to valid task IDs
    const validIds = new Set(openTasks.map((t) => t.id));
    parsed.carry_forward = (parsed.carry_forward || []).filter((id) =>
      validIds.has(id)
    );

    const briefing: EveningBriefingContent = {
      type: "evening",
      greeting: parsed.greeting,
      tomorrow_calendar_summary: parsed.tomorrow_calendar_summary,
      tomorrow_prep: parsed.tomorrow_prep || [],
      carry_forward: parsed.carry_forward,
      carry_forward_note: parsed.carry_forward_note,
      nudge: parsed.nudge,
      tomorrow_event_count: tomorrowEvents.length,
      tasks_completed_today: completedToday,
    };

    // Store in briefings table
    db.prepare(
      "INSERT INTO briefings (id, type, content, generated_at) VALUES (?, 'evening', ?, ?)"
    ).run(crypto.randomUUID(), JSON.stringify(briefing), new Date().toISOString());

    console.log(
      `[evening-briefing] Generated: ${parsed.greeting.slice(0, 80)}...`
    );
    return briefing;
  } catch (err) {
    console.error("[evening-briefing] Generation failed:", err);
    return null;
  }
}
