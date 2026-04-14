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

  // Category reclassifications — what Marcel corrects
  const categoryChanges = db
    .prepare(`
      SELECT
        json_extract(ti.details, '$.from') as from_cat,
        json_extract(ti.details, '$.to') as to_cat,
        json_extract(ti.details, '$.source') as source,
        COUNT(*) as count
      FROM task_interactions ti
      WHERE ti.action = 'category_changed'
      AND ti.created_at > datetime('now', '-60 days')
      GROUP BY from_cat, to_cat, source
      ORDER BY count DESC
      LIMIT 10
    `)
    .all() as Array<{
    from_cat: string;
    to_cat: string;
    source: string | null;
    count: number;
  }>;

  // Priority reclassifications — what Marcel bumps up or down
  const priorityChanges = db
    .prepare(`
      SELECT
        json_extract(ti.details, '$.from') as from_pri,
        json_extract(ti.details, '$.to') as to_pri,
        COUNT(*) as count
      FROM task_interactions ti
      WHERE ti.action = 'priority_changed'
      AND ti.created_at > datetime('now', '-60 days')
      GROUP BY from_pri, to_pri
      ORDER BY count DESC
      LIMIT 10
    `)
    .all() as Array<{
    from_pri: string;
    to_pri: string;
    count: number;
  }>;

  // Keyword patterns in reclassified tasks — what titles get changed
  const reclassifiedTitles = db
    .prepare(`
      SELECT
        json_extract(ti.details, '$.from') as from_cat,
        json_extract(ti.details, '$.to') as to_cat,
        json_extract(ti.details, '$.title') as title
      FROM task_interactions ti
      WHERE ti.action = 'category_changed'
      AND ti.created_at > datetime('now', '-60 days')
      ORDER BY ti.created_at DESC
      LIMIT 20
    `)
    .all() as Array<{
    from_cat: string;
    to_cat: string;
    title: string | null;
  }>;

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

  // Category reclassification patterns
  if (categoryChanges.length > 0) {
    patterns += "\nCategory corrections (Marcel reclassified these):\n";
    for (const c of categoryChanges) {
      const srcStr = c.source ? ` (from ${c.source})` : "";
      patterns += `- Changed ${c.from_cat} → ${c.to_cat} ${c.count}x${srcStr}\n`;
    }
  }

  // Show example titles so Claude can learn keyword → category mapping
  if (reclassifiedTitles.length > 0) {
    patterns += "\nRecent reclassification examples:\n";
    for (const r of reclassifiedTitles) {
      if (r.title) {
        patterns += `- "${r.title}": ${r.from_cat} → ${r.to_cat}\n`;
      }
    }
  }

  // Priority reclassification patterns
  if (priorityChanges.length > 0) {
    patterns += "\nPriority corrections:\n";
    for (const p of priorityChanges) {
      const direction = isHigherPriority(p.to_pri, p.from_pri) ? "↑ elevated" : "↓ lowered";
      patterns += `- ${direction}: ${p.from_pri} → ${p.to_pri} ${p.count}x\n`;
    }
  }

  return patterns;
}

function isHigherPriority(to: string, from: string): boolean {
  const rank: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1 };
  return (rank[to] || 0) > (rank[from] || 0);
}

/**
 * Generates a compact classification guidance string from behavioral patterns.
 * Used to append to the task extraction prompt so new tasks are classified
 * more accurately based on Marcel's past corrections.
 */
export function getClassificationGuidance(): string {
  // Category corrections — build rules from patterns
  const categoryRules = db
    .prepare(`
      SELECT
        json_extract(ti.details, '$.from') as from_cat,
        json_extract(ti.details, '$.to') as to_cat,
        json_extract(ti.details, '$.source') as source,
        json_extract(ti.details, '$.title') as title,
        COUNT(*) as count
      FROM task_interactions ti
      WHERE ti.action = 'category_changed'
      AND ti.created_at > datetime('now', '-60 days')
      GROUP BY from_cat, to_cat, source
      HAVING count >= 2
      ORDER BY count DESC
      LIMIT 5
    `)
    .all() as Array<{
    from_cat: string;
    to_cat: string;
    source: string | null;
    title: string | null;
    count: number;
  }>;

  // Get example titles for the most common corrections
  const exampleTitles = db
    .prepare(`
      SELECT
        json_extract(ti.details, '$.from') as from_cat,
        json_extract(ti.details, '$.to') as to_cat,
        json_extract(ti.details, '$.title') as title
      FROM task_interactions ti
      WHERE ti.action = 'category_changed'
      AND ti.created_at > datetime('now', '-60 days')
      AND json_extract(ti.details, '$.title') IS NOT NULL
      ORDER BY ti.created_at DESC
      LIMIT 15
    `)
    .all() as Array<{ from_cat: string; to_cat: string; title: string }>;

  // Priority corrections
  const priorityRules = db
    .prepare(`
      SELECT
        json_extract(ti.details, '$.from') as from_pri,
        json_extract(ti.details, '$.to') as to_pri,
        COUNT(*) as count
      FROM task_interactions ti
      WHERE ti.action = 'priority_changed'
      AND ti.created_at > datetime('now', '-60 days')
      GROUP BY from_pri, to_pri
      HAVING count >= 2
      ORDER BY count DESC
      LIMIT 5
    `)
    .all() as Array<{ from_pri: string; to_pri: string; count: number }>;

  if (categoryRules.length === 0 && priorityRules.length === 0 && exampleTitles.length === 0) {
    return "";
  }

  let guidance = "\n\nCLASSIFICATION GUIDANCE (learned from Marcel's past corrections):\n";

  if (categoryRules.length > 0) {
    guidance += "Category patterns Marcel has corrected:\n";
    for (const r of categoryRules) {
      const srcStr = r.source ? ` from ${r.source}` : "";
      guidance += `- Tasks${srcStr} were often mis-classified as "${r.from_cat}" but Marcel prefers "${r.to_cat}" (corrected ${r.count}x)\n`;
    }
  }

  if (exampleTitles.length > 0) {
    guidance += "Examples of tasks Marcel reclassified:\n";
    for (const e of exampleTitles) {
      guidance += `- "${e.title}": was ${e.from_cat}, should be ${e.to_cat}\n`;
    }
  }

  if (priorityRules.length > 0) {
    guidance += "Priority patterns Marcel has corrected:\n";
    for (const r of priorityRules) {
      guidance += `- Tasks classified as "${r.from_pri}" were often changed to "${r.to_pri}" (corrected ${r.count}x)\n`;
    }
  }

  guidance += "Apply these patterns when classifying new tasks.\n";
  return guidance;
}
