import Anthropic from "@anthropic-ai/sdk";
import db from "../db.js";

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

function computeBehavioralPatterns(): string {
  // Completion speed by category
  const completionPatterns = db
    .prepare(`
      SELECT
        t.category,
        COUNT(*) as completed_count,
        AVG(
          (julianday(t.completed_at) - julianday(t.created_at)) * 24
        ) as avg_hours_to_complete
      FROM tasks t
      WHERE t.status = 'done' AND t.completed_at IS NOT NULL
      AND t.created_at > datetime('now', '-30 days')
      GROUP BY t.category
    `)
    .all() as Array<{
    category: string;
    completed_count: number;
    avg_hours_to_complete: number;
  }>;

  // Snooze frequency by category
  const snoozePatterns = db
    .prepare(`
      SELECT
        t.category,
        COUNT(*) as snooze_count
      FROM task_interactions ti
      JOIN tasks t ON ti.task_id = t.id
      WHERE ti.action = 'snoozed'
      AND ti.created_at > datetime('now', '-30 days')
      GROUP BY t.category
    `)
    .all() as Array<{ category: string; snooze_count: number }>;

  // Tasks ignored for >14 days
  const ignoredTasks = db
    .prepare(`
      SELECT COUNT(*) as count
      FROM tasks
      WHERE status NOT IN ('done', 'archived')
      AND (snoozed_until IS NULL OR snoozed_until <= datetime('now'))
      AND created_at < datetime('now', '-14 days')
    `)
    .get() as { count: number };

  // CEO message response time
  const ceoPatterns = db
    .prepare(`
      SELECT
        AVG(
          (julianday(t.completed_at) - julianday(t.created_at)) * 24
        ) as avg_hours
      FROM tasks t
      WHERE t.status = 'done' AND t.completed_at IS NOT NULL
      AND t.source_context LIKE '%Sam Alworth%'
    `)
    .get() as { avg_hours: number | null };

  let patterns = "Marcel's behavioral patterns (last 30 days):\n";

  if (completionPatterns.length > 0) {
    for (const p of completionPatterns) {
      const hours = Math.round(p.avg_hours_to_complete);
      patterns += `- Completes ${p.category} tasks in ~${hours}h on average (${p.completed_count} completed)\n`;
    }
  } else {
    patterns += "- No completion data yet (new user)\n";
  }

  for (const s of snoozePatterns) {
    patterns += `- Snoozed ${s.category} tasks ${s.snooze_count} times\n`;
  }

  if (ignoredTasks.count > 0) {
    patterns += `- ${ignoredTasks.count} tasks have been open for >14 days without action\n`;
  }

  if (ceoPatterns.avg_hours !== null) {
    patterns += `- Responds to CEO (Sam Alworth) tasks in ~${Math.round(ceoPatterns.avg_hours)}h\n`;
  }

  return patterns;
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
      "INSERT INTO briefings (id, content, generated_at) VALUES (?, ?, ?)"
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
