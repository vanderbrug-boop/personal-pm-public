import Anthropic from "@anthropic-ai/sdk";
import db from "../db.js";
import { computeBehavioralPatterns } from "./behavioral-patterns.js";

const CURATION_SYSTEM_PROMPT = `You are Marcel's AI focus curator. Your job is to analyze his open tasks, calendar, and behavioral patterns, and recommend what he should focus on RIGHT NOW.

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
  "nudge": "Optional: one proactive observation about aging tasks, conflicts, or patterns. null if nothing notable."
}

Rules:
- Pick 3-5 tasks max for the focus list, ordered by impact
- Weight due dates heavily — overdue and due-today tasks almost always make the list
- Messages from Sam Alworth (CEO) are always high priority
- Consider the time of day and day of week (don't suggest work tasks at 9pm Saturday)
- If behavioral patterns show Marcel ignores certain types of tasks, deprioritize them slightly but still surface them occasionally with a nudge
- Tasks that are aging without action deserve a nudge
- IMPORTANT: Pay special attention to "waiting" tasks (delegated to others). If Marcel asked someone for something 5+ days ago and hasn't gotten it, surface it in the focus list or nudge — he likely needs to follow up. Include the person's name: "You asked [name] for X [N] days ago — time to follow up?"
- Keep reasoning and nudge SHORT — one sentence each max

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
}

interface InteractionPattern {
  category: string;
  action: string;
  count: number;
  avg_hours_to_act: number | null;
}

interface FocusCuration {
  focus_ids: string[];
  reasoning: string;
  nudge: string | null;
}

export async function curateFocusList(): Promise<FocusCuration | null> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.log("[focus-curator] No ANTHROPIC_API_KEY, skipping curation");
    return null;
  }

  const anthropic = new Anthropic({ apiKey });
  const today = new Date().toISOString().split("T")[0];
  const now = new Date();
  const hour = now.getHours();
  const dayOfWeek = now.toLocaleDateString("en-US", { weekday: "long" });

  // Get open tasks (excluding snoozed)
  const openTasks = db
    .prepare(
      "SELECT id, title, category, priority, status, source, due_date, waiting_on, created_at, source_context FROM tasks WHERE status NOT IN ('done', 'archived') AND (snoozed_until IS NULL OR snoozed_until <= datetime('now')) ORDER BY created_at"
    )
    .all() as TaskRow[];

  if (openTasks.length === 0) {
    console.log("[focus-curator] No open tasks, skipping curation");
    return null;
  }

  // Get today's calendar
  const todayStart = `${today}T00:00:00`;
  const todayEnd = `${today}T23:59:59`;
  const calendarEvents = db
    .prepare(
      "SELECT title, start_time, end_time, calendar_name, category FROM calendar_events WHERE start_time >= ? AND start_time <= ? ORDER BY start_time"
    )
    .all(todayStart, todayEnd) as CalendarRow[];

  // Build behavioral patterns
  const patterns = computeBehavioralPatterns();

  // Format tasks for Claude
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

  let calendarStr = "";
  if (calendarEvents.length > 0) {
    for (const e of calendarEvents) {
      const start = e.start_time.split("T")[1]?.slice(0, 5) || e.start_time;
      calendarStr += `- ${start}: ${e.title} (${e.calendar_name || e.category})\n`;
    }
  } else {
    calendarStr = "No events today.\n";
  }

  const userMessage = `Current time: ${dayOfWeek}, ${today} at ${hour}:00

Open tasks (${openTasks.length}):
${taskList}

Today's calendar:
${calendarStr}

${patterns}

Pick the top 3-5 tasks Marcel should focus on right now and explain why.`;

  try {
    const response = await anthropic.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 512,
      system: CURATION_SYSTEM_PROMPT,
      messages: [{ role: "user", content: userMessage }],
    });

    const responseText =
      response.content[0].type === "text" ? response.content[0].text : "";

    const curation: FocusCuration = JSON.parse(responseText);

    // Validate the response
    if (
      !Array.isArray(curation.focus_ids) ||
      typeof curation.reasoning !== "string"
    ) {
      console.error("[focus-curator] Invalid curation response:", responseText);
      return null;
    }

    // Filter to only valid task IDs
    const validIds = new Set(openTasks.map((t) => t.id));
    curation.focus_ids = curation.focus_ids.filter((id) => validIds.has(id));

    // Store in briefings table
    db.prepare(
      "INSERT INTO briefings (id, type, content, generated_at) VALUES (?, 'focus', ?, ?)"
    ).run(
      crypto.randomUUID(),
      JSON.stringify(curation),
      new Date().toISOString()
    );

    console.log(
      `[focus-curator] Curated ${curation.focus_ids.length} focus tasks: ${curation.reasoning}`
    );
    return curation;
  } catch (err) {
    console.error("[focus-curator] Curation failed:", err);
    return null;
  }
}
