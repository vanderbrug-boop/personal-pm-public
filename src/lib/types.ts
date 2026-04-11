export type LifeArea = "work" | "home" | "family" | "creative";

export type Priority = "critical" | "high" | "medium" | "low";

export type TaskStatus = "open" | "in_progress" | "waiting" | "done" | "archived";

export type TaskSource = "slack" | "email" | "teams" | "calendar" | "manual" | "agent";

export interface Task {
  id: string;
  title: string;
  description?: string;
  category: LifeArea;
  priority: Priority;
  status: TaskStatus;
  source: TaskSource;
  sourceUrl?: string;
  dueDate?: Date;
  waitingOn?: string;
  createdAt: Date;
  updatedAt: Date;
  completedAt?: Date;
  notes?: string;
}

export interface CalendarEvent {
  id: string;
  title: string;
  startTime: Date;
  endTime: Date;
  category: LifeArea;
  isAllDay?: boolean;
  note?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: Date;
}

export interface StatusCounts {
  overdue: number;
  dueSoon: number;
  onTrack: number;
}

export interface LifeAreaColors {
  bg: string;
  border: string;
  text: string;
  badge: string;
}
