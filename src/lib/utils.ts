import type { Task } from "./types";

export function getAgeDays(date: Date): number {
  const now = new Date();
  const diff = now.getTime() - date.getTime();
  return Math.floor(diff / (1000 * 60 * 60 * 24));
}

export function formatTime(date: Date): string {
  return date.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

export function formatDate(date: Date): string {
  return date.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

export function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export function getTaskUrgency(task: Task): "overdue" | "dueSoon" | "onTrack" {
  const now = new Date();
  const threeDaysFromNow = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);

  if (task.dueDate) {
    if (task.dueDate < now) return "overdue";
    if (task.dueDate < threeDaysFromNow) return "dueSoon";
  }

  // Tasks older than 5 days with high priority are considered overdue
  const ageDays = getAgeDays(task.createdAt);
  if (ageDays >= 7 && task.priority === "high") return "overdue";
  if (ageDays >= 5 && task.priority === "high") return "dueSoon";

  return "onTrack";
}

export function formatAgeBadge(task: Task): string {
  if (task.dueDate) {
    const now = new Date();
    const diff = task.dueDate.getTime() - now.getTime();
    const days = Math.ceil(diff / (1000 * 60 * 60 * 24));

    if (days < 0) return `${Math.abs(days)}d overdue`;
    if (days === 0) return "Due today";
    if (days === 1) return "Due tomorrow";
    if (days <= 7) {
      const dayName = task.dueDate.toLocaleDateString("en-US", { weekday: "short" });
      return `Due ${dayName}`;
    }
    return `Due in ${days}d`;
  }

  const age = getAgeDays(task.createdAt);
  if (age === 0) return "Today";
  if (age === 1) return "1d ago";
  return `${age}d ago`;
}

export function cn(...classes: (string | false | undefined | null)[]): string {
  return classes.filter(Boolean).join(" ");
}

export function getSourceLabel(source: string): string {
  const labels: Record<string, string> = {
    slack: "Slack",
    email: "Email",
    teams: "Teams",
    calendar: "Calendar",
    manual: "Manual",
    agent: "Agent",
  };
  return labels[source] || source;
}
