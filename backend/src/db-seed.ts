import db, { initDb } from "./db.js";

initDb();

function daysAgo(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

function daysFromNow(days: number): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

function todayAt(hours: number, minutes = 0): string {
  const d = new Date();
  d.setHours(hours, minutes, 0, 0);
  return d.toISOString();
}

const insertTask = db.prepare(`
  INSERT INTO tasks (id, title, description, category, priority, status, source, source_url, due_date, waiting_on, created_at, updated_at, notes)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);

const tasks = [
  {
    id: crypto.randomUUID(),
    title: "Reply to Vivek re: Q2 timeline",
    description: null,
    category: "work",
    priority: "high",
    status: "open",
    source: "email",
    source_url: null,
    due_date: null,
    waiting_on: null,
    created_at: daysAgo(4),
    updated_at: daysAgo(4),
    notes: null,
  },
  {
    id: crypto.randomUUID(),
    title: "Schedule Luxna Biotech meeting",
    description: null,
    category: "work",
    priority: "high",
    status: "open",
    source: "manual",
    source_url: null,
    due_date: null,
    waiting_on: null,
    created_at: daysAgo(7),
    updated_at: daysAgo(7),
    notes: null,
  },
  {
    id: crypto.randomUUID(),
    title: "Charlotte field trip permission slip",
    description: null,
    category: "family",
    priority: "high",
    status: "open",
    source: "manual",
    source_url: null,
    due_date: daysFromNow(2),
    waiting_on: null,
    created_at: daysAgo(3),
    updated_at: daysAgo(3),
    notes: null,
  },
  {
    id: crypto.randomUUID(),
    title: "Sarah's UNC13A primer design question",
    description: null,
    category: "work",
    priority: "medium",
    status: "open",
    source: "slack",
    source_url: null,
    due_date: null,
    waiting_on: null,
    created_at: daysAgo(2),
    updated_at: daysAgo(2),
    notes: null,
  },
  {
    id: crypto.randomUUID(),
    title: "Antibody order budget approval",
    description: null,
    category: "work",
    priority: "medium",
    status: "open",
    source: "slack",
    source_url: null,
    due_date: null,
    waiting_on: null,
    created_at: daysAgo(1),
    updated_at: daysAgo(1),
    notes: null,
  },
  {
    id: crypto.randomUUID(),
    title: "Update 2FA by Friday",
    description: null,
    category: "work",
    priority: "low",
    status: "open",
    source: "slack",
    source_url: null,
    due_date: daysFromNow(3),
    waiting_on: null,
    created_at: daysAgo(2),
    updated_at: daysAgo(2),
    notes: "IT security request",
  },
  {
    id: crypto.randomUUID(),
    title: "Schedule Porsche brake replacement",
    description: null,
    category: "home",
    priority: "medium",
    status: "open",
    source: "manual",
    source_url: null,
    due_date: null,
    waiting_on: null,
    created_at: daysAgo(5),
    updated_at: daysAgo(5),
    notes: null,
  },
  {
    id: crypto.randomUUID(),
    title: "Dental appointment for crown",
    description: null,
    category: "home",
    priority: "medium",
    status: "waiting",
    source: "manual",
    source_url: null,
    due_date: null,
    waiting_on: "Dr. Park's office",
    created_at: daysAgo(10),
    updated_at: daysAgo(3),
    notes: null,
  },
  {
    id: crypto.randomUUID(),
    title: "Review animated series episode 1 storyboard",
    description: null,
    category: "creative",
    priority: "medium",
    status: "open",
    source: "manual",
    source_url: null,
    due_date: null,
    waiting_on: null,
    created_at: daysAgo(3),
    updated_at: daysAgo(3),
    notes: null,
  },
  {
    id: crypto.randomUUID(),
    title: "David Fein — Peptone contract details",
    description: null,
    category: "work",
    priority: "medium",
    status: "waiting",
    source: "manual",
    source_url: null,
    due_date: null,
    waiting_on: "David Fein",
    created_at: daysAgo(6),
    updated_at: daysAgo(6),
    notes: "6 days, no reply",
  },
];

for (const t of tasks) {
  insertTask.run(
    t.id, t.title, t.description, t.category, t.priority, t.status,
    t.source, t.source_url, t.due_date, t.waiting_on, t.created_at,
    t.updated_at, t.notes
  );
}

// Seed calendar events for today
const insertEvent = db.prepare(`
  INSERT INTO calendar_events (id, google_event_id, title, start_time, end_time, calendar_name, calendar_id, category)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
`);

const events = [
  {
    id: crypto.randomUUID(),
    google_event_id: "seed-cal-1",
    title: "Charlotte gymnastics drop-off",
    start_time: todayAt(9, 0),
    end_time: todayAt(9, 30),
    calendar_name: "Family",
    calendar_id: "family",
    category: "family",
  },
  {
    id: crypto.randomUUID(),
    google_event_id: "seed-cal-2",
    title: "Andrew Butler call — adropin analogs",
    start_time: todayAt(11, 0),
    end_time: todayAt(12, 0),
    calendar_name: "AcuraStem",
    calendar_id: "work",
    category: "work",
  },
  {
    id: crypto.randomUUID(),
    google_event_id: "seed-cal-3",
    title: "Free block",
    start_time: todayAt(15, 0),
    end_time: todayAt(17, 0),
    calendar_name: "Personal",
    calendar_id: "personal",
    category: "creative",
  },
];

for (const e of events) {
  insertEvent.run(
    e.id, e.google_event_id, e.title, e.start_time, e.end_time,
    e.calendar_name, e.calendar_id, e.category
  );
}

console.log(`Seeded ${tasks.length} tasks and ${events.length} calendar events`);
process.exit(0);
