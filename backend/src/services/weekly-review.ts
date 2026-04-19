import Anthropic from "@anthropic-ai/sdk";
import db from "../db.js";
import { computeBehavioralPatterns } from "./behavioral-patterns.js";
import { getUserContext } from "../config/user-context.js";

interface ReviewTask {
  id: string;
  title: string;
  category: string;
  priority: string;
  status: string;
  source: string;
  due_date: string | null;
  waiting_on: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface WeeklyReviewData {
  // Stats
  completed_count: number;
  created_count: number;
  archived_count: number;

  // Task groups for review
  open_tasks: ReviewTask[];
  waiting_tasks: ReviewTask[];
  deferred_tasks: ReviewTask[];
  stale_tasks: ReviewTask[]; // open >14 days, no activity

  // Completed this week (for celebration)
  completed_this_week: ReviewTask[];

  // AI-generated summary
  ai_summary: {
    wins: string;
    concerns: string;
    suggestion: string;
  } | null;
}

export async function generateWeeklyReview(): Promise<WeeklyReviewData> {
  const sevenDaysAgo = new Date(Date.now() - 7 * 86400000).toISOString();
  const fourteenDaysAgo = new Date(Date.now() - 14 * 86400000).toISOString();

  // Completed this week
  const completedThisWeek = db
    .prepare(
      `SELECT id, title, category, priority, status, source, due_date, waiting_on, created_at, completed_at
       FROM tasks
       WHERE status = 'done' AND completed_at >= ?
       ORDER BY completed_at DESC`
    )
    .all(sevenDaysAgo) as ReviewTask[];

  // Created this week
  const createdCount = (
    db
      .prepare("SELECT COUNT(*) as count FROM tasks WHERE created_at >= ?")
      .get(sevenDaysAgo) as { count: number }
  ).count;

  // Archived this week
  const archivedCount = (
    db
      .prepare(
        `SELECT COUNT(*) as count FROM task_interactions
         WHERE action = 'archived' AND created_at >= ?`
      )
      .get(sevenDaysAgo) as { count: number }
  ).count;

  // All open tasks (not snoozed)
  const openTasks = db
    .prepare(
      `SELECT id, title, category, priority, status, source, due_date, waiting_on, created_at, completed_at
       FROM tasks
       WHERE status IN ('open', 'in_progress')
       AND (snoozed_until IS NULL OR snoozed_until <= datetime('now'))
       ORDER BY created_at`
    )
    .all() as ReviewTask[];

  // Waiting tasks
  const waitingTasks = db
    .prepare(
      `SELECT id, title, category, priority, status, source, due_date, waiting_on, created_at, completed_at
       FROM tasks
       WHERE status = 'waiting'
       ORDER BY created_at`
    )
    .all() as ReviewTask[];

  // Deferred (snoozed far out)
  const deferredTasks = db
    .prepare(
      `SELECT id, title, category, priority, status, source, due_date, waiting_on, created_at, completed_at
       FROM tasks
       WHERE status NOT IN ('done', 'archived')
       AND snoozed_until > datetime('now', '+7 days')
       ORDER BY snoozed_until`
    )
    .all() as ReviewTask[];

  // Stale: open >14 days with no recent interaction
  const staleTasks = db
    .prepare(
      `SELECT t.id, t.title, t.category, t.priority, t.status, t.source, t.due_date, t.waiting_on, t.created_at, t.completed_at
       FROM tasks t
       WHERE t.status IN ('open', 'in_progress')
       AND t.created_at < ?
       AND (t.snoozed_until IS NULL OR t.snoozed_until <= datetime('now'))
       AND NOT EXISTS (
         SELECT 1 FROM task_interactions ti
         WHERE ti.task_id = t.id AND ti.created_at >= ?
       )
       ORDER BY t.created_at`
    )
    .all(fourteenDaysAgo, sevenDaysAgo) as ReviewTask[];

  // Generate AI summary
  let aiSummary: WeeklyReviewData["ai_summary"] = null;
  const apiKey = process.env.ANTHROPIC_API_KEY;

  if (apiKey) {
    try {
      const anthropic = new Anthropic({ apiKey });
      const patterns = computeBehavioralPatterns();

      const firstName = getUserContext().firstName;
      const prompt = `You are ${firstName}'s weekly review assistant. Analyze the week and give a brief summary.

Week stats:
- Completed: ${completedThisWeek.length} tasks
- Created: ${createdCount} new tasks
- Archived: ${archivedCount} tasks
- Open tasks: ${openTasks.length}
- Waiting on others: ${waitingTasks.length}
- Stale (>14d no action): ${staleTasks.length}
- Deferred/someday: ${deferredTasks.length}

Completed tasks this week:
${completedThisWeek.map((t) => `- "${t.title}" (${t.category})`).join("\n") || "None"}

Stale tasks needing attention:
${staleTasks.slice(0, 10).map((t) => {
  const ageDays = Math.floor((Date.now() - new Date(t.created_at).getTime()) / 86400000);
  return `- "${t.title}" (${t.category}, ${ageDays}d old)`;
}).join("\n") || "None"}

Waiting tasks:
${waitingTasks.map((t) => {
  const ageDays = Math.floor((Date.now() - new Date(t.created_at).getTime()) / 86400000);
  return `- "${t.title}" — waiting on ${t.waiting_on || "someone"} (${ageDays}d)`;
}).join("\n") || "None"}

${patterns}

Return ONLY valid JSON with this structure:
{
  "wins": "One sentence celebrating what ${firstName} accomplished this week",
  "concerns": "One sentence about what needs attention (stale tasks, overdue items, waiting too long)",
  "suggestion": "One actionable suggestion for next week"
}`;

      const response = await anthropic.messages.create({
        model: "claude-sonnet-4-20250514",
        max_tokens: 256,
        messages: [{ role: "user", content: prompt }],
      });

      const text =
        response.content[0].type === "text" ? response.content[0].text : "";
      const cleaned = text
        .trim()
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```\s*$/i, "")
        .trim();
      aiSummary = JSON.parse(cleaned);
    } catch (err) {
      console.error("[weekly-review] AI summary failed:", err);
    }
  }

  // Store the review in briefings table
  const reviewContent = JSON.stringify({
    completed_count: completedThisWeek.length,
    created_count: createdCount,
    archived_count: archivedCount,
    open_count: openTasks.length,
    waiting_count: waitingTasks.length,
    stale_count: staleTasks.length,
    deferred_count: deferredTasks.length,
    ai_summary: aiSummary,
  });

  db.prepare(
    "INSERT INTO briefings (id, type, content, generated_at) VALUES (?, 'weekly_review', ?, ?)"
  ).run(crypto.randomUUID(), reviewContent, new Date().toISOString());

  return {
    completed_count: completedThisWeek.length,
    created_count: createdCount,
    archived_count: archivedCount,
    open_tasks: openTasks,
    waiting_tasks: waitingTasks,
    deferred_tasks: deferredTasks,
    stale_tasks: staleTasks,
    completed_this_week: completedThisWeek,
    ai_summary: aiSummary,
  };
}
