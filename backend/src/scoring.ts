export interface TaskRow {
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
  snoozed_until: string | null;
}

function daysBetween(from: Date, to: Date): number {
  const msPerDay = 86_400_000;
  const fromUtcMid = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const toUtcMid = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.floor((toUtcMid - fromUtcMid) / msPerDay);
}

function computeDueScore(dueDate: string | null, today: Date): number {
  if (!dueDate) return 0;
  const due = new Date(dueDate);
  if (isNaN(due.getTime())) return 0;

  const daysUntilDue = daysBetween(today, due);

  if (daysUntilDue < 0) {
    const daysOverdue = Math.abs(daysUntilDue);
    return 100 + Math.min(daysOverdue * 5, 50);
  }
  if (daysUntilDue === 0) return 80;
  if (daysUntilDue === 1) return 60;
  if (daysUntilDue <= 7) return 40;
  if (daysUntilDue <= 14) return 20;
  return 0;
}

function computePriorityScore(priority: string): number {
  switch (priority) {
    case 'critical': return 60;
    case 'high': return 40;
    case 'medium': return 20;
    case 'low': return 5;
    default: return 0;
  }
}

function computeAgeScore(createdAt: string, hasDueDate: boolean, today: Date): number {
  if (hasDueDate) return 0;
  const created = new Date(createdAt);
  if (isNaN(created.getTime())) return 0;
  const ageDays = daysBetween(created, today);
  if (ageDays <= 0) return 0;
  return Math.min(ageDays * 1.5, 45);
}

function computeSourceScore(source: string, sourceContext: string | null): number {
  let score = 0;

  if (sourceContext) {
    try {
      const lower = sourceContext.toLowerCase();
      if (lower.includes('sam alworth')) {
        score += 30;
      }
    } catch {
      // invalid JSON or non-string — ignore
    }
  }

  if (source === 'slack') {
    score += 10;
  } else if (source === 'email') {
    score += 5;
  }

  return score;
}

function computeStatusBonus(status: string, createdAt: string, today: Date): number {
  if (status === 'in_progress') return 10;

  if (status === 'waiting') {
    // Waiting tasks get a BONUS when aging — Marcel needs to follow up
    const created = new Date(createdAt);
    if (isNaN(created.getTime())) return 0;
    const ageDays = daysBetween(created, today);

    if (ageDays >= 14) return 40;  // 2+ weeks — definitely needs follow-up
    if (ageDays >= 7) return 25;   // 1+ week — should probably nudge
    if (ageDays >= 5) return 10;   // 5 days — starting to age
    return -10;                     // Fresh — slight deprioritize (can't act on it yet)
  }

  return 0;
}

export function computeFocusScore(task: TaskRow): number {
  const today = new Date();
  const hasDueDate = task.due_date !== null && task.due_date !== '';

  const dueScore = computeDueScore(task.due_date, today);
  const priorityScore = computePriorityScore(task.priority);
  const ageScore = computeAgeScore(task.created_at, hasDueDate, today);
  const sourceScore = computeSourceScore(task.source, task.source_context);
  const statusBonus = computeStatusBonus(task.status, task.created_at, today);

  return dueScore + priorityScore + ageScore + sourceScore + statusBonus;
}

export function sortTasksByFocusScore<T extends TaskRow>(
  tasks: T[]
): (T & { _focus_score: number })[] {
  return tasks
    .map((task) => ({
      ...task,
      _focus_score: computeFocusScore(task),
    }))
    .sort((a, b) => b._focus_score - a._focus_score);
}
