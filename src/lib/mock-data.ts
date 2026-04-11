import type { Task, CalendarEvent, ChatMessage } from "./types";

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

function daysFromNow(days: number): Date {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
}

function todayAt(hours: number, minutes = 0): Date {
  const d = new Date();
  d.setHours(hours, minutes, 0, 0);
  return d;
}

export const mockTasks: Task[] = [
  {
    id: "1",
    title: "Reply to Vivek re: Q2 timeline",
    category: "work",
    priority: "high",
    status: "open",
    source: "email",
    createdAt: daysAgo(4),
    updatedAt: daysAgo(4),
  },
  {
    id: "2",
    title: "Schedule Luxna Biotech meeting",
    category: "work",
    priority: "high",
    status: "open",
    source: "manual",
    createdAt: daysAgo(7),
    updatedAt: daysAgo(7),
  },
  {
    id: "3",
    title: "Charlotte field trip permission slip",
    category: "family",
    priority: "high",
    status: "open",
    source: "manual",
    dueDate: daysFromNow(2),
    createdAt: daysAgo(3),
    updatedAt: daysAgo(3),
  },
  {
    id: "4",
    title: "Sarah's UNC13A primer design question",
    category: "work",
    priority: "medium",
    status: "open",
    source: "slack",
    createdAt: daysAgo(2),
    updatedAt: daysAgo(2),
  },
  {
    id: "5",
    title: "Antibody order budget approval",
    category: "work",
    priority: "medium",
    status: "open",
    source: "slack",
    createdAt: daysAgo(1),
    updatedAt: daysAgo(1),
  },
  {
    id: "6",
    title: "Update 2FA by Friday",
    category: "work",
    priority: "low",
    status: "open",
    source: "slack",
    dueDate: daysFromNow(3),
    createdAt: daysAgo(2),
    updatedAt: daysAgo(2),
    notes: "IT security request",
  },
  {
    id: "7",
    title: "Schedule Porsche brake replacement",
    category: "home",
    priority: "medium",
    status: "open",
    source: "manual",
    createdAt: daysAgo(5),
    updatedAt: daysAgo(5),
  },
  {
    id: "8",
    title: "Dental appointment for crown",
    category: "home",
    priority: "medium",
    status: "waiting",
    source: "manual",
    waitingOn: "Dr. Park's office",
    createdAt: daysAgo(10),
    updatedAt: daysAgo(3),
  },
  {
    id: "9",
    title: "Review animated series episode 1 storyboard",
    category: "creative",
    priority: "medium",
    status: "open",
    source: "manual",
    createdAt: daysAgo(3),
    updatedAt: daysAgo(3),
  },
  {
    id: "10",
    title: "David Fein — Peptone contract details",
    category: "work",
    priority: "medium",
    status: "waiting",
    source: "manual",
    waitingOn: "David Fein",
    createdAt: daysAgo(6),
    updatedAt: daysAgo(6),
    notes: "6 days, no reply",
  },
];

export const mockCalendarEvents: CalendarEvent[] = [
  {
    id: "cal-1",
    title: "Charlotte gymnastics drop-off",
    startTime: todayAt(9, 0),
    endTime: todayAt(9, 30),
    category: "family",
  },
  {
    id: "cal-2",
    title: "Andrew Butler call — adropin analogs",
    startTime: todayAt(11, 0),
    endTime: todayAt(12, 0),
    category: "work",
  },
  {
    id: "cal-3",
    title: "Free block",
    startTime: todayAt(15, 0),
    endTime: todayAt(17, 0),
    category: "creative",
    note: "Agent suggests: animated series deep work",
  },
];

export const mockChatMessages: ChatMessage[] = [
  {
    id: "msg-1",
    role: "assistant",
    content:
      "Good morning, Marcel. You have 2 items that need attention today — the Vivek email is 4 days old now, and Charlotte's permission slip is due Monday. I'd also suggest using your 3 PM free block for the storyboard review.",
    createdAt: todayAt(7, 0),
  },
  {
    id: "msg-2",
    role: "user",
    content: "Thanks. Can you remind me about the Vivek email after my 11 AM call?",
    createdAt: todayAt(7, 2),
  },
  {
    id: "msg-3",
    role: "assistant",
    content:
      "Done — I'll surface the Vivek email right after your Andrew Butler call ends at noon. I also noticed David Fein hasn't replied in 6 days about the Peptone contract. Want me to draft a follow-up?",
    createdAt: todayAt(7, 2),
  },
];
