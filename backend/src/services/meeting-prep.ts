import Anthropic from "@anthropic-ai/sdk";
import db from "../db.js";
import { sendPushToAll, logNotification, wasNotificationSent } from "./push.js";

const MEETING_PREP_SYSTEM_PROMPT = `You are Marcel's meeting prep assistant. Given an upcoming meeting and his open tasks, decide:
1. Does this meeting need task prep? (Skip personal, social, family events like lunch, gym, 1:1 with Belinda, school pickup)
2. If yes, which tasks are relevant? Match by attendee names, meeting title, topic, project keywords, or anything contextually related.

About Marcel:
- CSO of AcuraStem, a biotech company developing ALS therapeutics
- Father of Charlotte (11, 5th grade) — gymnastics, school projects
- Married to Belinda; shared family Google Calendar
- Working on a creative animated YouTube series

Return ONLY valid JSON:
{ "needs_prep": boolean, "task_ids": ["id1", "id2"], "prep_note": "Brief note about what to discuss/prepare" }

Return task_ids as empty array and needs_prep as false if no prep needed.
Return ONLY valid JSON. No explanation, no markdown.`;

interface CalendarEventRow {
  id: string;
  google_event_id: string | null;
  ms_event_id: string | null;
  title: string;
  start_time: string;
  end_time: string;
  calendar_name: string | null;
  category: string;
  attendees: string | null;
  organizer: string | null;
  description: string | null;
}

interface TaskRow {
  id: string;
  title: string;
  category: string;
  priority: string;
  status: string;
  source: string;
  due_date: string | null;
  waiting_on: string | null;
  source_context: string | null;
}

export async function checkUpcomingMeetings(): Promise<void> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.log("[meeting-prep] No ANTHROPIC_API_KEY, skipping");
    return;
  }

  const now = new Date();
  const min15 = new Date(now.getTime() + 15 * 60 * 1000).toISOString();
  const min30 = new Date(now.getTime() + 30 * 60 * 1000).toISOString();

  // Find meetings starting in 15-30 minutes
  const upcomingEvents = db
    .prepare(
      `SELECT id, google_event_id, ms_event_id, title, start_time, end_time,
              calendar_name, category, attendees, organizer, description
       FROM calendar_events
       WHERE start_time >= ? AND start_time <= ?
       AND category = 'work'
       ORDER BY start_time`
    )
    .all(min15, min30) as CalendarEventRow[];

  if (upcomingEvents.length === 0) {
    return;
  }

  // Get open tasks for matching
  const openTasks = db
    .prepare(
      `SELECT id, title, category, priority, status, source, due_date, waiting_on, source_context
       FROM tasks
       WHERE status NOT IN ('done', 'archived')
       AND (snoozed_until IS NULL OR snoozed_until <= datetime('now'))
       ORDER BY priority, created_at`
    )
    .all() as TaskRow[];

  if (openTasks.length === 0) {
    console.log("[meeting-prep] No open tasks, skipping");
    return;
  }

  const anthropic = new Anthropic({ apiKey });

  for (const event of upcomingEvents) {
    // Use a stable event identifier for dedup
    const eventRef = event.google_event_id || event.ms_event_id || event.id;
    if (wasNotificationSent("meeting-prep", eventRef)) {
      continue;
    }

    // Parse attendees
    let attendeeNames: string[] = [];
    if (event.attendees) {
      try {
        attendeeNames = JSON.parse(event.attendees) as string[];
      } catch {}
    }

    // Format the meeting context
    const startTime = new Date(event.start_time).toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      timeZone: "America/Los_Angeles",
    });

    const meetingContext = [
      `Meeting: ${event.title}`,
      `Time: ${startTime}`,
      attendeeNames.length > 0 ? `Attendees: ${attendeeNames.join(", ")}` : null,
      event.organizer ? `Organizer: ${event.organizer}` : null,
      event.description ? `Description: ${event.description.slice(0, 200)}` : null,
    ]
      .filter(Boolean)
      .join("\n");

    // Format tasks
    const taskList = openTasks
      .map((t) => {
        const waitStr = t.waiting_on ? ` (waiting on: ${t.waiting_on})` : "";
        const dueStr = t.due_date ? ` (due: ${t.due_date})` : "";
        const ctx = t.source_context ? ` [${t.source_context}]` : "";
        return `- [${t.id}] "${t.title}" (${t.category}/${t.priority}${dueStr}${waitStr}${ctx})`;
      })
      .join("\n");

    try {
      const response = await anthropic.messages.create({
        model: "claude-sonnet-4-20250514",
        max_tokens: 256,
        system: MEETING_PREP_SYSTEM_PROMPT,
        messages: [
          {
            role: "user",
            content: `${meetingContext}\n\nMarcel's open tasks:\n${taskList}\n\nDoes this meeting need task prep?`,
          },
        ],
      });

      const responseText =
        response.content[0].type === "text" ? response.content[0].text : "";

      const parsed = JSON.parse(responseText) as {
        needs_prep: boolean;
        task_ids: string[];
        prep_note: string;
      };

      // Always log to prevent re-checking
      logNotification("meeting-prep", eventRef);

      if (parsed.needs_prep && parsed.task_ids.length > 0) {
        // Validate task IDs
        const validIds = new Set(openTasks.map((t) => t.id));
        const validTaskIds = parsed.task_ids.filter((id) => validIds.has(id));

        if (validTaskIds.length > 0) {
          // Build notification body
          const taskTitles = validTaskIds
            .slice(0, 3)
            .map((id) => openTasks.find((t) => t.id === id)?.title || "")
            .filter(Boolean);
          const body =
            taskTitles.length === 1
              ? taskTitles[0]
              : `${validTaskIds.length} tasks: ${taskTitles.join(", ")}${validTaskIds.length > 3 ? "..." : ""}`;

          await sendPushToAll({
            title: `Prep: ${startTime} ${event.title}`,
            body,
            url: "/",
            tag: `meeting-prep-${eventRef}`,
          });

          console.log(
            `[meeting-prep] Sent prep for "${event.title}": ${validTaskIds.length} tasks`
          );
        }
      } else {
        console.log(`[meeting-prep] No prep needed for "${event.title}"`);
      }
    } catch (err) {
      console.error(`[meeting-prep] Failed for "${event.title}":`, err);
      // Still log to prevent retrying on the same meeting
      logNotification("meeting-prep", eventRef);
    }
  }
}
