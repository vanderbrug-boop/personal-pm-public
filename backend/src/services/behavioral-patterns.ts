import db from "../db.js";

/**
 * Computes Marcel's behavioral patterns from task_interactions data.
 * Used by both focus-curator and morning-briefing to provide context to Claude.
 */
export function computeBehavioralPatterns(): string {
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
