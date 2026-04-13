import Anthropic from "@anthropic-ai/sdk";
import db from "../db.js";
import { computeBehavioralPatterns } from "./behavioral-patterns.js";
import { sendPushToAll } from "./push.js";
import { getTodayPT, getDayOfWeekPT, getTodayBoundsPT, formatTimePT } from "../timezone.js";

const MORNING_SYSTEM_PROMPT = `You are Marcel's AI personal project manager. Your job is to generate his morning briefing — a concise, personal daily digest that helps him start his day with clarity.

About Marcel:
- CSO of AcuraStem, a biotech company developing ALS therapeutics
- Father of Charlotte (11, 5th grade) — gymnastics, school projects
- Married to Belinda; shared family Google Calendar
- Working on a creative animated YouTube series
- Based in San Francisco

Your output must be ONLY valid JSON with this exact structure:
{
  "focus_ids": ["task-id-1", "task-id-2", "task-id-3"],
  "reasoning": "One sentence explaining why these are the top picks.",
  "nudge": "Optional: one proactive observation. null if nothing notable.",
  "greeting": "A brief, personal one-sentence morning message summarizing the day ahead. Warm but direct.",
  "calendar_summary": "One line about today's meetings. null if no meetings.",
  "meeting_prep": [
    {
      "time": "11:00 AM",
      "title": "Weekly Sync",
      "attendees": ["Andrew Butler"],
      "related_task_ids": ["task-id-1", "task-id-2"],
      "prep_note": "3 adropin tasks to discuss with Andrew"
    }
  ]
}

Rules:
- Pick 3-5 tasks max for the focus list, ordered by impact
- Weight due dates heavily — overdue and due-today tasks almost always make the list
- Messages from Sam Alworth (CEO) are always high priority
- The greeting should mention the most important thing about the day: overdue items, big meetings, delegation follow-ups, or if it's a light day, say so
- If there are delegation follow-ups (people Marcel is waiting on), mention the most urgent one in the greeting
- The calendar_summary should be useful: "5 meetings, first at 9:00 AM (1:1 with Sam)" not just "5 meetings"
- For each work meeting today that would benefit from prep (skip personal/family events like lunch, gym, 1:1 with Belinda), identify which open tasks are relevant by matching attendee names, meeting title, topic, or project keywords. Include a brief prep_note.
- meeting_prep should only include meetings that have relevant open tasks. Empty array if no meetings need prep.
- Keep everything SHORT — this is a glanceable morning briefing, not a report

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
  source_context: string | null;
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

interface DelegationFollowup {
  task_id: string;
  title: string;
  waiting_on: string;
  days_waiting: number;
}

export interface MeetingPrepItem {
  time: string;
  title: string;
  attendees: string[];
  related_task_ids: string[];
  prep_note: string;
}

export interface MorningBriefingContent {
  type: "morning";
  focus_ids: string[];
  reasoning: string;
  nudge: string | null;
  greeting: string;
  calendar_summary: string | null;
  overdue_count: number;
  delegation_followups: DelegationFollowup[];
  meeting_prep: MeetingPrepItem[];
}

export async function generateMorningBriefing(): Promise<MorningBriefingContent | null> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.log("[morning-briefing] No ANTHROPIC_API_KEY, skipping");
    return null;
  }

  const anthropic = new Anthropic({ apiKey });
  const today = getTodayPT();
  const dayOfWeek = getDayOfWeekPT();

  // 1. Get open tasks (excluding snoozed)
  const openTasks = db
    .prepare(
      "SELECT id, title, category, priority, status, source, due_date, waiting_on, created_at, source_context FROM tasks WHERE status NOT IN ('done', 'archived') AND (snoozed_until IS NULL OR snoozed_until <= datetime('now')) ORDER BY created_at"
    )
    .all() as TaskRow[];

  if (openTasks.length === 0) {
    console.log("[morning-briefing] No open tasks, skipping");
    return null;
  }

  // 2. Count overdue tasks
  const overdueCount = (
    db
      .prepare(
        `SELECT COUNT(*) as count FROM tasks
         WHERE status NOT IN ('done', 'archived')
         AND due_date IS NOT NULL AND due_date < ?
         AND (snoozed_until IS NULL OR snoozed_until <= datetime('now'))`
      )
      .get(today) as { count: number }
  ).count;

  // 3. Get today's calendar events (using PT boundaries)
  const { start: todayStart, end: todayEnd } = getTodayBoundsPT();
  const calendarEvents = db
    .prepare(
      "SELECT title, start_time, end_time, calendar_name, category, attendees, organizer, description FROM calendar_events WHERE start_time >= ? AND start_time < ? ORDER BY start_time"
    )
    .all(todayStart, todayEnd) as CalendarRow[];

  // 4. Get delegation follow-ups (waiting > 5 days)
  const delegationFollowups = db
    .prepare(
      `SELECT id, title, waiting_on,
        CAST((julianday('now') - julianday(updated_at)) AS INTEGER) as days_waiting
       FROM tasks
       WHERE status = 'waiting' AND waiting_on IS NOT NULL
       AND (julianday('now') - julianday(updated_at)) >= 5
       ORDER BY days_waiting DESC
       LIMIT 5`
    )
    .all() as Array<{
    id: string;
    title: string;
    waiting_on: string;
    days_waiting: number;
  }>;

  // 5. Behavioral patterns
  const patterns = computeBehavioralPatterns();

  // 6. Format tasks for the prompt
  let taskList = "";
  for (const t of openTasks) {
    const ageDays = Math.floor(
      (Date.now() - new Date(t.created_at).getTime()) / (1000 * 60 * 60 * 24)
    );
    const dueStr = t.due_date ? ` | due: ${t.due_date}` : "";
    const waitStr = t.waiting_on ? ` | waiting on: ${t.waiting_on}` : "";
    const srcCtx = t.source_context || "";
    taskList += `- [${t.id}] "${t.title}" (${t.category}/${t.priority}/${t.status}, ${ageDays}d old, source: ${t.source}${dueStr}${waitStr}${srcCtx ? ` | context: ${srcCtx}` : ""})\n`;
  }

  // 7. Format calendar (times converted to PT)
  let calendarStr = "";
  if (calendarEvents.length > 0) {
    for (const e of calendarEvents) {
      const start = formatTimePT(e.start_time);
      let line = `- ${start}: ${e.title} (${e.calendar_name || e.category})`;
      if (e.attendees) {
        try {
          const names = JSON.parse(e.attendees) as string[];
          if (names.length > 0) line += ` [attendees: ${names.join(", ")}]`;
        } catch {}
      }
      if (e.organizer) line += ` [organizer: ${e.organizer}]`;
      if (e.description) line += ` [desc: ${e.description.slice(0, 120)}]`;
      calendarStr += line + "\n";
    }
  } else {
    calendarStr = "No events today.\n";
  }

  // 8. Format delegation follow-ups
  let delegationStr = "";
  if (delegationFollowups.length > 0) {
    for (const d of delegationFollowups) {
      delegationStr += `- "${d.title}" — waiting on ${d.waiting_on} for ${d.days_waiting} days\n`;
    }
  } else {
    delegationStr = "No stale delegations.\n";
  }

  const userMessage = `Good morning! Generate Marcel's morning briefing.

Date: ${dayOfWeek}, ${today}
Overdue tasks: ${overdueCount}
Total open tasks: ${openTasks.length}

Open tasks:
${taskList}

Today's calendar (${calendarEvents.length} events):
${calendarStr}

Delegation follow-ups (waiting >5 days):
${delegationStr}

${patterns}

Generate the morning briefing JSON.`;

  try {
    const response = await anthropic.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 768,
      system: MORNING_SYSTEM_PROMPT,
      messages: [{ role: "user", content: userMessage }],
    });

    const responseText =
      response.content[0].type === "text" ? response.content[0].text : "";

    // Strip markdown code fences if Claude wrapped the JSON (```json ... ```)
    const cleanedText = responseText
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```\s*$/i, "")
      .trim();

    const parsed = JSON.parse(cleanedText) as {
      focus_ids: string[];
      reasoning: string;
      nudge: string | null;
      greeting: string;
      calendar_summary: string | null;
      meeting_prep?: MeetingPrepItem[];
    };

    // Validate
    if (!Array.isArray(parsed.focus_ids) || typeof parsed.greeting !== "string") {
      console.error("[morning-briefing] Invalid response:", responseText);
      return null;
    }

    // Filter to valid task IDs
    const validIds = new Set(openTasks.map((t) => t.id));
    parsed.focus_ids = parsed.focus_ids.filter((id) => validIds.has(id));

    // Validate meeting_prep task IDs
    const meetingPrep = (parsed.meeting_prep || []).map((mp) => ({
      ...mp,
      related_task_ids: mp.related_task_ids.filter((id) => validIds.has(id)),
    }));

    const briefing: MorningBriefingContent = {
      type: "morning",
      focus_ids: parsed.focus_ids,
      reasoning: parsed.reasoning,
      nudge: parsed.nudge,
      greeting: parsed.greeting,
      calendar_summary: parsed.calendar_summary,
      overdue_count: overdueCount,
      delegation_followups: delegationFollowups.map((d) => ({
        task_id: d.id,
        title: d.title,
        waiting_on: d.waiting_on,
        days_waiting: d.days_waiting,
      })),
      meeting_prep: meetingPrep,
    };

    // Store in briefings table
    db.prepare(
      "INSERT INTO briefings (id, type, content, generated_at) VALUES (?, 'morning', ?, ?)"
    ).run(crypto.randomUUID(), JSON.stringify(briefing), new Date().toISOString());

    // Send push notification
    await sendPushToAll({
      title: "Good morning",
      body: parsed.greeting,
      url: "/",
      tag: "morning-briefing",
    });

    console.log(`[morning-briefing] Generated and pushed: ${parsed.greeting.slice(0, 80)}...`);
    return briefing;
  } catch (err) {
    console.error("[morning-briefing] Generation failed:", err);
    return null;
  }
}
