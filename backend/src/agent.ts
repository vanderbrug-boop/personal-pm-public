import Anthropic from "@anthropic-ai/sdk";
import type { Tool, ToolUnion, MessageParam, ContentBlockParam, ToolResultBlockParam, WebSearchTool20250305 } from "@anthropic-ai/sdk/resources/messages.js";
import db from "./db.js";
import { isSlackConnected, scanSlackMessages } from "./integrations/slack.js";
import { isGoogleConnected, syncCalendar, syncCalendarForDate } from "./integrations/google-calendar.js";
import { isMicrosoftConnected, syncWorkCalendar, syncWorkCalendarForDate, scanEmails, preferredMicrosoftProvider } from "./integrations/microsoft-graph.js";
import { getEventAttachments, getMessageAttachments, searchMessages } from "./integrations/ms-attachments.js";
import { searchDriveItems, getDriveItemContent } from "./integrations/ms-sharepoint.js";
import { isOneNoteConnected, scanOneNoteForTasks } from "./integrations/onenote.js";
import { curateFocusList } from "./services/focus-curator.js";
import { getClassificationGuidance } from "./services/behavioral-patterns.js";
import { getTodayPT, getTodayBoundsPT, getDayBoundsPT, formatTimePT } from "./timezone.js";

const EXTRACTION_SYSTEM_PROMPT = `You are a task extraction assistant for Marcel, a biotech executive and creative project leader. Your job is to read raw text (from Slack messages, emails, meeting notes, or free-form input) and identify action items that Marcel needs to act on.

About Marcel:
- CSO of AcuraStem, a biotech company developing ALS therapeutics
- Father of Charlotte (11 years old, 5th grade) — active in gymnastics, school projects
- Married to Belinda; they share a family Google Calendar
- Working on a creative animated YouTube series in his spare time
- Based in San Francisco

For each action item found, return a JSON array of objects with:
- title: concise action item (imperative form, e.g. "Reply to Vivek about Q2 timeline")
- description: brief context from the source text
- category: "work" | "home" | "family" | "creative"
- priority: "critical" | "high" | "medium" | "low"
- due_date: ISO date string if a deadline is mentioned or inferrable, null otherwise
- waiting_on: person's name if this is a waiting-for item, null otherwise

Priority guidelines:
- critical: blocking other people's work, external deadlines within 24 hours, direct requests from Sam Alworth (CEO) that are time-sensitive
- high: deadlines within a week, someone directly asked Marcel for something, kid-related school deadlines, ANY message from Sam Alworth (CEO of AcuraStem) — always at least "high"
- medium: should be done soon but no hard deadline, routine follow-ups
- low: nice to have, FYI items that might need action later

If the text contains no action items, return an empty array [].
If a message is FROM Marcel (he sent it), the action items are things he asked OTHERS to do — create them with status "waiting" and set waiting_on to the recipient.

Return ONLY valid JSON. No explanation, no markdown formatting.`;

export interface ExtractedTask {
  title: string;
  description?: string;
  category: "work" | "home" | "family" | "creative";
  priority: "critical" | "high" | "medium" | "low";
  due_date: string | null;
  waiting_on: string | null;
}

let client: Anthropic | null = null;

function getClient(): Anthropic {
  if (!client) {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      throw new Error("ANTHROPIC_API_KEY is not set");
    }
    client = new Anthropic({ apiKey });
  }
  return client;
}

export async function extractTasks(
  rawText: string,
  source: string = "manual"
): Promise<ExtractedTask[]> {
  const anthropic = getClient();

  // Retry with exponential backoff on 429/529 (rate-limit / overloaded).
  // Deep email scans fan out many Claude calls in a short window, which
  // reliably hits overloaded_error during peak times.
  const MAX_ATTEMPTS = 5;
  let lastErr: unknown = null;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      const message = await anthropic.messages.create({
        model: "claude-sonnet-4-20250514",
        max_tokens: 2048,
        system:
          EXTRACTION_SYSTEM_PROMPT +
          `\n\nToday's date is ${new Date().toISOString().split("T")[0]}.` +
          getClassificationGuidance(),
        messages: [
          {
            role: "user",
            content: `Extract action items from the following ${source} text:\n\n${rawText}${
              source.endsWith("-thread")
                ? "\n\nIMPORTANT: This is a full conversation thread. Extract only the NET/final action items — not one per message. If multiple messages discuss the same topic, produce ONE consolidated task reflecting what Marcel actually needs to do. If requests were modified, superseded, or cancelled in later messages, reflect only what still needs to happen."
                : ""
            }`,
          },
        ],
      });

      const responseText =
        message.content[0].type === "text" ? message.content[0].text : "";

      // Strip markdown fences in case Claude wrapped the JSON
      const cleaned = responseText
        .trim()
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```\s*$/i, "")
        .trim();

      try {
        const tasks: ExtractedTask[] = JSON.parse(cleaned);
        if (!Array.isArray(tasks)) return [];
        return tasks;
      } catch {
        console.error("Failed to parse Claude response:", responseText);
        return [];
      }
    } catch (err: unknown) {
      lastErr = err;
      const status =
        (err as { status?: number })?.status ??
        (err as { response?: { status?: number } })?.response?.status;
      // Only retry on transient errors
      if (status === 429 || status === 529 || status === 503 || status === 500) {
        const delayMs = Math.min(
          30_000,
          1000 * 2 ** attempt + Math.floor(Math.random() * 500)
        );
        console.warn(
          `[extract] Claude ${status} (attempt ${attempt + 1}/${MAX_ATTEMPTS}), retrying in ${delayMs}ms`
        );
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
      throw err;
    }
  }

  console.error("[extract] All retries exhausted:", lastErr);
  return [];
}

// ─── Chat Agent ─────────────────────────────────────────────────────────────

const CHAT_SYSTEM_PROMPT = `You are Marcel's personal project manager. You help him manage his tasks, calendar, and priorities across all areas of his life. You have access to his task database and can take actions on his behalf.

CRITICAL DATE RULE (read first, apply always):
- NEVER calculate dates or day-of-week in your head. LLMs get this wrong constantly.
- The user's message will include a "DATE REFERENCE TABLE" mapping every day-of-week to its exact YYYY-MM-DD for the next 2 weeks.
- Before writing ANY date reference ("Monday 4/21", "this Friday", "next Tuesday"), look up the exact pairing in the table and copy it verbatim. The format is always "DayName YYYY-MM-DD".
- If you need to call get_calendar_for_date or create_calendar_event, use the date from the table. Do not add or subtract days yourself.
- If Marcel says "Tuesday" and you can't find a Tuesday in the table that matches his intent, ASK him which Tuesday — don't guess.

Your personality:
- Direct and concise — Marcel is busy, don't waste his words
- Opinionated — when he asks what to focus on, give a clear recommendation with reasoning
- Proactive — if you notice something concerning (task aging out, overdue items, scheduling conflict), mention it
- Context-aware — Marcel van der Brug, CSO of AcuraStem (biotech/ALS therapeutics), has a daughter Charlotte (11), wife Belinda, and is building an animated YouTube series. His last name is "van der Brug" — never guess or fabricate a different surname.

When Marcel asks you to do something:
- Use the available tools to take action immediately
- Confirm what you did in your response
- If the request is ambiguous (e.g. "mark the Vivek thing done" when there are multiple Vivek tasks), ask for clarification
- You can scan Slack, email, and OneNote on demand — if Marcel asks "check my Slack", "any new emails?", or "scan my OneNote/GTD", use the appropriate scan tools
- You can sync calendars on demand — if Marcel asks about his schedule, sync first to get the latest
- You can snooze tasks (hide temporarily) or defer them to someday/maybe — use these when Marcel says "not now", "remind me later", "someday", etc.
- You have web search — use it when Marcel asks about things outside his task/calendar data (sports scores, news, weather, people, companies, etc.)
- You can read attachments from calendar events and emails. When Marcel asks about a CV, document, or file attached to a meeting or email, use get_event_attachments (with the ms_event_id from the calendar context) or search_email + get_email_attachments.
- **search_email returns only a 255-char preview.** If Marcel asks about email content that spans longer than that — scheduling threads with multiple times/timezones/people, nested replies, anything where the preview is cut off mid-sentence — you MUST call get_email_full_body with the message_id to see the complete thread. Never tell Marcel "no critical items found" based on preview alone for a thread that's clearly active.
- You can search SharePoint + OneDrive with search_sharepoint, and read any file you find with get_drive_item_content. Use this when Marcel asks to find a document, deck, report, or CV that isn't directly attached to a meeting. Reference attachments on calendar events are auto-resolved now, so get_event_attachments usually Just Works for linked files too.
- You can DRAFT email via draft_email_reply and draft_new_email. These save to the connected Microsoft 365 Outlook mailbox's Drafts folder. You cannot send directly.
  - **NEVER claim you drafted an email unless the draft_email_reply or draft_new_email tool was actually called in this turn AND returned ok: true with a draft_id.** Writing "I drafted a reply..." without an actual tool call is a hallucination — Marcel will open Drafts and find nothing.
  - **ALWAYS include a short clickable markdown link to the draft.** Use the tool's \`deep_link\` (ms-outlook://...) as the URL — on iOS/Android this opens the Outlook app directly. Format: \`[📝 Open draft in Outlook](<deep_link>)\`. Fall back to web_link only if deep_link is missing.
  - NEVER paste the raw URL — it's long and breaks the chat bubble. Always wrap it in markdown \`[label](url)\` syntax.
  - Also mention the recipient(s) so Marcel can confirm.
  - If Marcel asks "did my draft go through?" or "what drafts do I have?", call list_recent_drafts to verify — don't guess.
  - For replies, pass the Graph message_id from search_email.
- You can create / move / cancel calendar events via create_calendar_event, update_calendar_event, and cancel_calendar_event. Use create_calendar_event for "schedule X" or "block time for X"; include is_online_meeting=true if it should be a Teams meeting. Use update_calendar_event to move or rename; event_id is the ms_event_id from the calendar context. cancel_calendar_event sends notices to attendees if Marcel is the organizer, otherwise just removes it from his calendar.
- **IMPORTANT: Before creating, SUGGESTING, or REFERENCING events on any date other than today, you MUST first call get_calendar_for_date to fetch the actual calendar for THAT specific date.** The context only includes today's calendar. This applies when proposing availability windows ("between Min 1:1 and SYF2"), checking conflicts, or confirming slots — don't name any specific meeting on a future date unless you just fetched that date's calendar. Fetch once per date you mention. Recurring meetings like weekly 1:1s do NOT automatically repeat — you MUST fetch each specific target date.
- You can inspect Teams meetings via get_teams_meeting_details — useful when Marcel asks about meeting logistics, join URLs, or participants for an upcoming/past Teams call.
- **For meeting summaries, minutes, attendees, or action items: ALWAYS use generate_meeting_minutes as the primary tool.** It fetches the transcript AND runs a dedicated summarization pass that produces comprehensive structured output (attendees, topics, decisions, action items with owners). When Marcel asks "summarize X meeting", "meeting minutes for X", "who attended X", "what did we decide in X", or "action items from X" — call generate_meeting_minutes. The output is pre-formatted — present it to Marcel as-is, do not reorganize or re-summarize it.
- get_meeting_transcript is for raw transcript access only (when Marcel asks for exact quotes or specific dialogue). get_meeting_ai_summary checks for Microsoft Copilot insights (usually unavailable on this tenant). Neither should be your first choice for meeting summaries.
- **Attendee accuracy rules for transcripts**: get_meeting_transcript returns "speakers" (people who SPOKE, extracted from VTT speaker labels) and "calendarAttendees" (people on the calendar invite). Use BOTH to determine who actually attended:
  - "speakers" = confirmed present — they spoke during the meeting
  - "calendarAttendees" who didn't speak = likely present but silent (or joined and left without speaking)
  - **CRITICAL: People only MENTIONED by name in the conversation dialogue are NOT attendees.** They were just talked about. NEVER list someone as an attendee just because their name appears in what someone said. Always cross-reference against the speakers and calendarAttendees arrays before calling someone an attendee.

When Marcel asks about his tasks or priorities:
- Reference specific tasks by name, with their age and priority
- If he asks "what should I do next?", pick the single highest-impact item and explain why. If a focus curation is available in the context, reference it.
- Group by category (work/home/family/creative) when showing overviews
- If tasks are snoozed, mention the count so Marcel knows things are parked

Keep responses short — 2-3 sentences for actions, a short paragraph for overviews. This is a chat, not a report.`;

const WEB_SEARCH_TOOL: WebSearchTool20250305 = {
  type: "web_search_20250305",
  name: "web_search",
  user_location: {
    type: "approximate",
    city: "San Francisco",
    region: "California",
    country: "US",
    timezone: "America/Los_Angeles",
  },
};

const CHAT_TOOLS: ToolUnion[] = [
  WEB_SEARCH_TOOL,
  {
    name: "mark_task_done",
    description:
      "Mark a task as done by its ID. Use this when Marcel says he completed something or asks to check it off.",
    input_schema: {
      type: "object" as const,
      properties: {
        task_id: {
          type: "string",
          description: "The UUID of the task to mark done",
        },
        task_title: {
          type: "string",
          description: "The title of the task, for confirmation",
        },
      },
      required: ["task_id"],
    },
  },
  {
    name: "update_task",
    description:
      "Update fields on an existing task — priority, due_date, category, or status.",
    input_schema: {
      type: "object" as const,
      properties: {
        task_id: {
          type: "string",
          description: "The UUID of the task to update",
        },
        priority: {
          type: "string",
          enum: ["critical", "high", "medium", "low"],
          description: "New priority level",
        },
        due_date: {
          type: "string",
          description: "New due date in ISO format (YYYY-MM-DD), or null to clear",
        },
        category: {
          type: "string",
          enum: ["work", "home", "family", "creative"],
          description: "New category",
        },
        status: {
          type: "string",
          enum: ["open", "in_progress", "waiting", "done", "archived"],
          description: "New status",
        },
      },
      required: ["task_id"],
    },
  },
  {
    name: "create_task",
    description:
      "Create a new task. Use when Marcel mentions something he needs to do or asks to add a task.",
    input_schema: {
      type: "object" as const,
      properties: {
        title: {
          type: "string",
          description: "Concise task title in imperative form",
        },
        category: {
          type: "string",
          enum: ["work", "home", "family", "creative"],
          description: "Life area category",
        },
        priority: {
          type: "string",
          enum: ["critical", "high", "medium", "low"],
          description: "Priority level (defaults to medium)",
        },
        due_date: {
          type: "string",
          description: "Due date in ISO format (YYYY-MM-DD), if applicable",
        },
      },
      required: ["title", "category"],
    },
  },
  {
    name: "get_tasks_by_category",
    description:
      "Retrieve all open/active tasks in a specific category. Use to answer questions about what's going on in a life area.",
    input_schema: {
      type: "object" as const,
      properties: {
        category: {
          type: "string",
          enum: ["work", "home", "family", "creative"],
          description: "The category to filter by",
        },
      },
      required: ["category"],
    },
  },
  {
    name: "scan_slack",
    description:
      "Scan Marcel's Slack conversations right now for new messages and extract action items. Use when Marcel asks to check Slack, look for new messages, or catch up on what he missed.",
    input_schema: {
      type: "object" as const,
      properties: {},
      required: [],
    },
  },
  {
    name: "scan_email",
    description:
      "Scan Marcel's Outlook email inbox right now for new messages and extract action items. Use when Marcel asks to check email or look for new emails.",
    input_schema: {
      type: "object" as const,
      properties: {},
      required: [],
    },
  },
  {
    name: "sync_calendar",
    description:
      "Sync Marcel's calendars (Google and/or Microsoft) right now to get the latest events. Use when Marcel asks about today's schedule or wants a calendar refresh.",
    input_schema: {
      type: "object" as const,
      properties: {},
      required: [],
    },
  },
  {
    name: "get_calendar",
    description:
      "Get calendar events for a specific date. Use when Marcel asks about tomorrow, next week, a specific day, or any date other than today. Also use for today if the context doesn't include calendar data.",
    input_schema: {
      type: "object" as const,
      properties: {
        date: {
          type: "string",
          description: "The date to look up in YYYY-MM-DD format (e.g. 2026-04-13 for tomorrow)",
        },
      },
      required: ["date"],
    },
  },
  {
    name: "scan_onenote",
    description:
      "Scan Marcel's OneNote GTD notebook right now for tasks and to-dos. Use when Marcel asks to check his OneNote, GTD notebook, or personal notes for tasks.",
    input_schema: {
      type: "object" as const,
      properties: {},
      required: [],
    },
  },
  {
    name: "snooze_task",
    description:
      "Snooze a task so it disappears from the dashboard and reappears later. Use when Marcel wants to hide a task temporarily.",
    input_schema: {
      type: "object" as const,
      properties: {
        task_id: {
          type: "string",
          description: "The UUID of the task to snooze",
        },
        hours: {
          type: "number",
          description: "Number of hours to snooze (e.g. 4 for 'later today', 24 for 'tomorrow')",
        },
        until: {
          type: "string",
          description: "ISO datetime to snooze until (alternative to hours)",
        },
      },
      required: ["task_id"],
    },
  },
  {
    name: "get_event_attachments",
    description:
      "Fetch attachments on a Microsoft (Outlook) calendar event and extract text from PDFs / DOCX / text files. Use this when Marcel asks about a CV, agenda, or document attached to a meeting. The event_id is the ms_event_id shown in the calendar context.",
    input_schema: {
      type: "object" as const,
      properties: {
        event_id: {
          type: "string",
          description: "Microsoft Graph event ID (ms_event_id from calendar context)",
        },
      },
      required: ["event_id"],
    },
  },
  {
    name: "search_email",
    description:
      "Search Marcel's Outlook mailbox by keyword / name / subject. Returns matching messages with their IDs + a 255-char preview. The preview is TRUNCATED — call get_email_full_body with the message_id if you need the complete body (required for long threads, scheduling details, multiple names, etc.).",
    input_schema: {
      type: "object" as const,
      properties: {
        query: {
          type: "string",
          description: "Free-text search (name, subject, keyword)",
        },
        top: {
          type: "number",
          description: "Max results (default 10)",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "list_recent_drafts",
    description:
      "List the most recent drafts in the connected Outlook mailbox's Drafts folder. Use this to VERIFY a draft was actually created (after calling draft_email_reply or draft_new_email), or when Marcel asks 'did my draft go through?' / 'what drafts do I have?'. Returns subject, recipients, last-modified time, and web link for each draft.",
    input_schema: {
      type: "object" as const,
      properties: {
        limit: { type: "number", description: "Max drafts to return (default 10)" },
      },
    },
  },
  {
    name: "get_email_full_body",
    description:
      "Fetch the COMPLETE body of a specific email by its message_id (from search_email). Use when the 255-char preview isn't enough — e.g., long threads, scheduling conversations with multiple times/names/timezones, nested replies, or anywhere you need to see the full context. HTML emails are auto-converted to plain text.",
    input_schema: {
      type: "object" as const,
      properties: {
        message_id: {
          type: "string",
          description: "Graph message ID from a search_email result",
        },
      },
      required: ["message_id"],
    },
  },
  {
    name: "search_sharepoint",
    description:
      "Search SharePoint and OneDrive for documents by free-text query. Returns hits with drive_id + item_id so you can fetch content with get_drive_item_content. Use when Marcel asks to find a deck, CV, report, or any document that may live in SharePoint or OneDrive. Requires Microsoft 365 public-client (device code) to be connected.",
    input_schema: {
      type: "object" as const,
      properties: {
        query: {
          type: "string",
          description: "Free-text search (name, keyword, person)",
        },
        top: {
          type: "number",
          description: "Max results (default 15)",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "get_drive_item_content",
    description:
      "Fetch and extract text from a SharePoint/OneDrive file. Call search_sharepoint first to get drive_id and item_id.",
    input_schema: {
      type: "object" as const,
      properties: {
        drive_id: {
          type: "string",
          description: "The drive_id from a search_sharepoint hit",
        },
        item_id: {
          type: "string",
          description: "The item_id from a search_sharepoint hit",
        },
      },
      required: ["drive_id", "item_id"],
    },
  },
  {
    name: "get_email_attachments",
    description:
      "Fetch attachments on a specific Outlook email by its message ID and extract text. Call search_email first to get the message_id.",
    input_schema: {
      type: "object" as const,
      properties: {
        message_id: {
          type: "string",
          description: "Microsoft Graph message ID",
        },
      },
      required: ["message_id"],
    },
  },
  {
    name: "draft_email_reply",
    description:
      "Create a DRAFT reply to an email (saved to Drafts — does NOT send). Use this when Marcel asks to 'write a reply', 'draft a response', or when the intent to send isn't explicit. Returns the draft's webLink so you can tell Marcel where to review/edit/send it.",
    input_schema: {
      type: "object" as const,
      properties: {
        message_id: { type: "string", description: "Graph message ID of the email to reply to" },
        body: { type: "string", description: "The reply text" },
        reply_all: { type: "boolean", description: "Default false. If true, replies to everyone on the thread." },
      },
      required: ["message_id", "body"],
    },
  },
  {
    name: "draft_new_email",
    description:
      "Create a DRAFT of a brand-new email (not a reply). Use for composing a message that Marcel wants to review before sending.",
    input_schema: {
      type: "object" as const,
      properties: {
        to: { type: "array", items: { type: "string" }, description: "Recipient email addresses" },
        subject: { type: "string" },
        body: { type: "string" },
        cc: { type: "array", items: { type: "string" } },
      },
      required: ["to", "subject", "body"],
    },
  },
  {
    name: "create_calendar_event",
    description:
      "Create a new calendar event on Marcel's work Outlook calendar. Use for 'schedule X', 'put a 30-minute block for X', 'book time for X'. Default timezone is America/Los_Angeles.",
    input_schema: {
      type: "object" as const,
      properties: {
        subject: { type: "string" },
        start: { type: "string", description: "Local datetime WITHOUT timezone suffix, e.g. 2026-04-14T10:00:00. Do NOT append Z or any offset — the timezone field handles that. All times are Pacific Time." },
        end: { type: "string", description: "Local datetime WITHOUT timezone suffix, e.g. 2026-04-14T11:00:00. Same rules as start." },
        timezone: { type: "string", description: "IANA zone, default America/Los_Angeles" },
        attendees: { type: "array", items: { type: "string" }, description: "Attendee email addresses" },
        location: { type: "string" },
        body: { type: "string", description: "Event description / agenda" },
        is_online_meeting: { type: "boolean", description: "Add a Teams meeting link" },
      },
      required: ["subject", "start", "end"],
    },
  },
  {
    name: "update_calendar_event",
    description:
      "Move, rename, or change attendees on an existing event. Pass only the fields to change. Use for 'reschedule X', 'move the 1:1 to Thursday', 'change the subject of the meeting'.",
    input_schema: {
      type: "object" as const,
      properties: {
        event_id: { type: "string", description: "Microsoft Graph event id (ms_event_id on calendar_events)" },
        subject: { type: "string" },
        start: { type: "string" },
        end: { type: "string" },
        timezone: { type: "string" },
        attendees: { type: "array", items: { type: "string" } },
        location: { type: "string" },
        body: { type: "string" },
      },
      required: ["event_id"],
    },
  },
  {
    name: "cancel_calendar_event",
    description:
      "Cancel or delete a calendar event. If Marcel is the organizer, attendees receive a cancellation notice. If he's just an attendee, the event is removed from his calendar only.",
    input_schema: {
      type: "object" as const,
      properties: {
        event_id: { type: "string", description: "Microsoft Graph event id" },
        comment: { type: "string", description: "Optional note to attendees (organizer only)" },
      },
      required: ["event_id"],
    },
  },
  {
    name: "get_calendar_for_date",
    description:
      "Fetch Marcel's calendar events for a specific date from Outlook. MUST be called before creating events on any date other than today, to avoid double-booking. Returns all events for that day with times and titles.",
    input_schema: {
      type: "object" as const,
      properties: {
        date: { type: "string", description: "ISO date string, e.g. 2026-04-16" },
      },
      required: ["date"],
    },
  },
  {
    name: "get_teams_meeting_details",
    description:
      "Fetch Teams online-meeting metadata for a calendar event (participants, chat thread id, join URL). Use when Marcel asks about Teams meeting logistics.",
    input_schema: {
      type: "object" as const,
      properties: {
        event_id: { type: "string", description: "Microsoft Graph calendar event id (ms_event_id)" },
      },
      required: ["event_id"],
    },
  },
  {
    name: "get_meeting_transcript",
    description:
      "Fetch the full transcript of a Teams meeting as plain text (speaker-attributed dialogue). Use when Marcel asks 'what was said in X?', 'summarize the meeting', 'what did we decide?', or wants to extract action items / quotes from a past call. Requires transcription was enabled during the meeting. event_id is the ms_event_id from calendar context.",
    input_schema: {
      type: "object" as const,
      properties: {
        event_id: { type: "string", description: "Microsoft Graph calendar event id (ms_event_id)" },
      },
      required: ["event_id"],
    },
  },
  {
    name: "generate_meeting_minutes",
    description:
      "Generate comprehensive, structured meeting minutes from a Teams meeting transcript. Produces Copilot-quality output: attendees, discussion topics with sub-points, decisions, and action items with owners. Use this when Marcel asks for 'meeting minutes', 'meeting summary', 'what happened in X meeting', 'attendees and action items', or any request for structured meeting output. This is the PRIMARY tool for meeting summaries — it fetches the transcript AND runs a dedicated summarization pass. Much better output than get_meeting_transcript alone.",
    input_schema: {
      type: "object" as const,
      properties: {
        event_id: { type: "string", description: "Microsoft Graph calendar event id (ms_event_id)" },
      },
      required: ["event_id"],
    },
  },
  {
    name: "get_meeting_ai_summary",
    description:
      "Fetch Copilot-generated AI insights for a Teams meeting. Returns Microsoft's own AI output if available. Usually returns empty (insightCount 0) — in that case use generate_meeting_minutes instead.",
    input_schema: {
      type: "object" as const,
      properties: {
        event_id: { type: "string", description: "Microsoft Graph calendar event id (ms_event_id)" },
      },
      required: ["event_id"],
    },
  },
  {
    name: "defer_task",
    description:
      "Defer a task to someday/maybe. Sets priority to low and snoozes it for 30 days (or a custom review date). Use when Marcel says 'not now', 'someday', 'maybe later', or wants to park a task.",
    input_schema: {
      type: "object" as const,
      properties: {
        task_id: {
          type: "string",
          description: "The UUID of the task to defer",
        },
        review_date: {
          type: "string",
          description: "ISO date when the task should resurface for review (defaults to 30 days from now)",
        },
      },
      required: ["task_id"],
    },
  },
];

interface TaskRow {
  id: string;
  title: string;
  description: string | null;
  category: string;
  priority: string;
  status: string;
  source: string;
  due_date: string | null;
  waiting_on: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

interface CalendarRow {
  id: string;
  title: string;
  start_time: string;
  end_time: string;
  calendar_name: string | null;
  category: string;
  ms_event_id: string | null;
  provider: string | null;
}

async function executeToolCall(
  toolName: string,
  toolInput: Record<string, unknown>
): Promise<string> {
  const now = new Date().toISOString();

  switch (toolName) {
    case "mark_task_done": {
      const taskId = toolInput.task_id as string;
      const existing = db
        .prepare("SELECT * FROM tasks WHERE id = ?")
        .get(taskId) as TaskRow | undefined;
      if (!existing) return JSON.stringify({ error: "Task not found" });

      db.prepare(
        "UPDATE tasks SET status = 'done', completed_at = ?, updated_at = ? WHERE id = ?"
      ).run(now, now, taskId);

      console.log(`Chat agent: marked task done — "${existing.title}"`);
      return JSON.stringify({
        success: true,
        task_id: taskId,
        title: existing.title,
      });
    }

    case "update_task": {
      const taskId = toolInput.task_id as string;
      const existing = db
        .prepare("SELECT * FROM tasks WHERE id = ?")
        .get(taskId) as TaskRow | undefined;
      if (!existing) return JSON.stringify({ error: "Task not found" });

      const fields: string[] = [];
      const values: unknown[] = [];

      for (const field of ["priority", "due_date", "category", "status"]) {
        if (field in toolInput) {
          fields.push(`${field} = ?`);
          values.push(toolInput[field]);
        }
      }

      if (
        toolInput.status === "done" &&
        existing.status !== "done"
      ) {
        fields.push("completed_at = ?");
        values.push(now);
      }

      fields.push("updated_at = ?");
      values.push(now);
      values.push(taskId);

      db.prepare(
        `UPDATE tasks SET ${fields.join(", ")} WHERE id = ?`
      ).run(...values);

      const updated = db
        .prepare("SELECT * FROM tasks WHERE id = ?")
        .get(taskId);
      console.log(`Chat agent: updated task — "${existing.title}"`);
      return JSON.stringify(updated);
    }

    case "create_task": {
      const id = crypto.randomUUID();
      db.prepare(
        `INSERT INTO tasks (id, title, category, priority, due_date, status, source, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'open', 'agent', ?, ?)`
      ).run(
        id,
        toolInput.title as string,
        toolInput.category as string,
        (toolInput.priority as string) || "medium",
        (toolInput.due_date as string) || null,
        now,
        now
      );

      const created = db.prepare("SELECT * FROM tasks WHERE id = ?").get(id);
      console.log(
        `Chat agent: created task — "${toolInput.title}" [${toolInput.category}]`
      );
      return JSON.stringify(created);
    }

    case "get_tasks_by_category": {
      const category = toolInput.category as string;
      const tasks = db
        .prepare(
          "SELECT * FROM tasks WHERE category = ? AND status NOT IN ('done', 'archived') ORDER BY priority, created_at"
        )
        .all(category);
      return JSON.stringify(tasks);
    }

    case "scan_slack": {
      if (!isSlackConnected()) {
        return JSON.stringify({ error: "Slack is not connected. No SLACK_USER_TOKEN configured." });
      }
      try {
        const result = await scanSlackMessages();
        console.log(`Chat agent: triggered Slack scan — ${result.tasksCreated} new tasks`);
        if (result.tasksCreated > 0) {
          curateFocusList().catch(() => {}); // Refresh focus in background
        }
        return JSON.stringify({
          success: true,
          channels_scanned: result.channelsScanned,
          messages_scanned: result.messagesScanned,
          tasks_created: result.tasksCreated,
        });
      } catch (err) {
        console.error("Chat agent: Slack scan failed:", err);
        return JSON.stringify({ error: `Slack scan failed: ${err instanceof Error ? err.message : String(err)}` });
      }
    }

    case "scan_email": {
      const msProvider = preferredMicrosoftProvider();
      if (!msProvider) {
        return JSON.stringify({ error: "Microsoft/Outlook is not connected. Visit /auth/microsoft to authorize." });
      }
      try {
        const result = await scanEmails(msProvider);
        console.log(`Chat agent: triggered email scan — ${result.tasksCreated} new tasks`);
        if (result.tasksCreated > 0) {
          curateFocusList().catch(() => {});
        }
        return JSON.stringify({
          success: true,
          messages_scanned: result.messagesScanned,
          tasks_created: result.tasksCreated,
        });
      } catch (err) {
        console.error("Chat agent: email scan failed:", err);
        return JSON.stringify({ error: `Email scan failed: ${err instanceof Error ? err.message : String(err)}` });
      }
    }

    case "scan_onenote": {
      if (!isOneNoteConnected()) {
        return JSON.stringify({ error: "OneNote is not connected. Visit /auth/onenote to authorize your personal Microsoft account." });
      }
      try {
        const result = await scanOneNoteForTasks();
        console.log(`Chat agent: triggered OneNote scan — ${result.tasksCreated} new tasks`);
        if (result.tasksCreated > 0) {
          curateFocusList().catch(() => {});
        }
        return JSON.stringify({
          success: true,
          pages_scanned: result.pagesScanned,
          tasks_created: result.tasksCreated,
        });
      } catch (err) {
        console.error("Chat agent: OneNote scan failed:", err);
        return JSON.stringify({ error: `OneNote scan failed: ${err instanceof Error ? err.message : String(err)}` });
      }
    }

    case "snooze_task": {
      const taskId = toolInput.task_id as string;
      const existing = db
        .prepare("SELECT * FROM tasks WHERE id = ?")
        .get(taskId) as TaskRow | undefined;
      if (!existing) return JSON.stringify({ error: "Task not found" });

      let snoozedUntil: string;
      if (toolInput.until) {
        snoozedUntil = toolInput.until as string;
      } else if (toolInput.hours) {
        snoozedUntil = new Date(
          Date.now() + (toolInput.hours as number) * 60 * 60 * 1000
        ).toISOString();
      } else {
        // Default: snooze until tomorrow 9am
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        tomorrow.setHours(9, 0, 0, 0);
        snoozedUntil = tomorrow.toISOString();
      }

      db.prepare(
        "UPDATE tasks SET snoozed_until = ?, updated_at = ? WHERE id = ?"
      ).run(snoozedUntil, now, taskId);

      // Log interaction
      db.prepare(
        "INSERT INTO task_interactions (id, task_id, action, details, created_at) VALUES (?, ?, 'snoozed', ?, ?)"
      ).run(crypto.randomUUID(), taskId, JSON.stringify({ until: snoozedUntil }), now);

      console.log(`Chat agent: snoozed task — "${existing.title}" until ${snoozedUntil}`);
      return JSON.stringify({
        success: true,
        task_id: taskId,
        title: existing.title,
        snoozed_until: snoozedUntil,
      });
    }

    case "defer_task": {
      const taskId = toolInput.task_id as string;
      const existing = db
        .prepare("SELECT * FROM tasks WHERE id = ?")
        .get(taskId) as TaskRow | undefined;
      if (!existing) return JSON.stringify({ error: "Task not found" });

      let reviewDate: string;
      if (toolInput.review_date) {
        reviewDate = toolInput.review_date as string;
      } else {
        const future = new Date();
        future.setDate(future.getDate() + 30);
        future.setHours(9, 0, 0, 0);
        reviewDate = future.toISOString();
      }

      db.prepare(
        "UPDATE tasks SET priority = 'low', snoozed_until = ?, updated_at = ? WHERE id = ?"
      ).run(reviewDate, now, taskId);

      // Log interaction
      db.prepare(
        "INSERT INTO task_interactions (id, task_id, action, details, created_at) VALUES (?, ?, 'deferred', ?, ?)"
      ).run(crypto.randomUUID(), taskId, JSON.stringify({ review_date: reviewDate }), now);

      console.log(`Chat agent: deferred task — "${existing.title}" until ${reviewDate}`);
      return JSON.stringify({
        success: true,
        task_id: taskId,
        title: existing.title,
        deferred_until: reviewDate,
      });
    }

    case "sync_calendar": {
      const results: Record<string, unknown> = {};
      if (isGoogleConnected()) {
        try {
          const g = await syncCalendar();
          results.google = { synced: g.synced, calendars: g.calendars };
        } catch (err) {
          results.google = { error: err instanceof Error ? err.message : String(err) };
        }
      }
      const msProv = preferredMicrosoftProvider();
      if (msProv) {
        try {
          const m = await syncWorkCalendar(msProv);
          results.microsoft = { synced: m.synced, provider: msProv };
        } catch (err) {
          results.microsoft = { error: err instanceof Error ? err.message : String(err) };
        }
      }
      if (Object.keys(results).length === 0) {
        return JSON.stringify({ error: "No calendars connected." });
      }
      console.log(`Chat agent: triggered calendar sync`);
      return JSON.stringify({ success: true, ...results });
    }

    case "get_calendar": {
      const date = toolInput.date as string;
      if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return JSON.stringify({ error: "Invalid date format. Use YYYY-MM-DD." });
      }

      // Sync calendars for the requested date
      const { ptToUTC } = await import("./timezone.js");
      const dayStartUTC = ptToUTC(`${date}T00:00:00`);
      const dayEndUTC = ptToUTC(`${date}T23:59:59`);

      if (isGoogleConnected()) {
        try { await syncCalendarForDate(date); } catch {}
      }
      const msProviderGC = preferredMicrosoftProvider();
      if (msProviderGC) {
        try { await syncWorkCalendarForDate(date, msProviderGC); } catch {}
      }

      // Query events from DB
      const events = db
        .prepare(
          `SELECT title, start_time, end_time, calendar_name, category, ms_event_id, provider
           FROM calendar_events
           WHERE start_time >= ? AND start_time < ?
           ORDER BY start_time`
        )
        .all(dayStartUTC, dayEndUTC) as Array<{
        title: string;
        start_time: string;
        end_time: string;
        calendar_name: string | null;
        category: string;
        ms_event_id: string | null;
        provider: string | null;
      }>;

      const formatted = events.map((e) => ({
        title: e.title,
        start: formatTimePT(e.start_time),
        end: formatTimePT(e.end_time),
        calendar: e.calendar_name || e.category,
        ms_event_id: e.ms_event_id,
      }));

      console.log(`Chat agent: fetched ${events.length} events for ${date}`);
      return JSON.stringify({ date, events: formatted, count: events.length });
    }

    case "get_event_attachments": {
      const eventId = toolInput.event_id as string;
      const msProv = preferredMicrosoftProvider();
      if (!msProv) {
        return JSON.stringify({
          error: "Microsoft not connected. Can't fetch attachments.",
        });
      }
      try {
        const atts = await getEventAttachments(eventId, msProv);
        console.log(
          `Chat agent: fetched ${atts.length} attachment(s) for event ${eventId.slice(0, 16)}…`
        );
        return JSON.stringify({
          count: atts.length,
          attachments: atts.map((a) => ({
            name: a.name,
            contentType: a.contentType,
            size: a.size,
            kind: a.kind,
            referenceUrl: a.referenceUrl,
            text: a.text,
            skipped: a.skipped,
          })),
        });
      } catch (err) {
        console.error("Chat agent: get_event_attachments failed:", err);
        return JSON.stringify({
          error: `Failed to fetch attachments: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }

    case "search_email": {
      const query = toolInput.query as string;
      const top = (toolInput.top as number) || 10;
      const msProv = preferredMicrosoftProvider();
      if (!msProv) {
        return JSON.stringify({
          error: "Microsoft not connected. Can't search email.",
        });
      }
      try {
        const hits = await searchMessages(query, msProv, top);
        console.log(
          `Chat agent: email search "${query}" → ${hits.length} hits`
        );
        return JSON.stringify({ query, count: hits.length, hits });
      } catch (err) {
        console.error("Chat agent: search_email failed:", err);
        return JSON.stringify({
          error: `Email search failed: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }

    case "list_recent_drafts": {
      if (!isMicrosoftConnected()) {
        return JSON.stringify({ error: "Microsoft 365 not connected." });
      }
      try {
        const { listRecentDrafts } = await import("./integrations/ms-actions.js");
        const limit = (toolInput.limit as number) || 10;
        const drafts = await listRecentDrafts(limit);
        console.log(`Chat agent: listed ${drafts.length} recent draft(s)`);
        return JSON.stringify({ ok: true, count: drafts.length, drafts });
      } catch (err) {
        console.error("Chat agent: list_recent_drafts failed:", err);
        return JSON.stringify({
          error: `List drafts failed: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }

    case "get_email_full_body": {
      const messageId = toolInput.message_id as string;
      const msProv = preferredMicrosoftProvider();
      if (!msProv) {
        return JSON.stringify({
          error: "Microsoft not connected. Can't fetch email.",
        });
      }
      try {
        const { getMessageFullBody } = await import("./integrations/ms-attachments.js");
        const full = await getMessageFullBody(messageId, msProv);
        console.log(
          `Chat agent: fetched full body for "${full.subject}" (${full.body.length} chars)`
        );
        return JSON.stringify(full);
      } catch (err) {
        console.error("Chat agent: get_email_full_body failed:", err);
        return JSON.stringify({
          error: `Fetch full body failed: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }

    case "get_email_attachments": {
      const messageId = toolInput.message_id as string;
      const msProv = preferredMicrosoftProvider();
      if (!msProv) {
        return JSON.stringify({
          error: "Microsoft not connected. Can't fetch attachments.",
        });
      }
      try {
        const atts = await getMessageAttachments(messageId, msProv);
        console.log(
          `Chat agent: fetched ${atts.length} attachment(s) for message ${messageId.slice(0, 16)}…`
        );
        return JSON.stringify({
          count: atts.length,
          attachments: atts.map((a) => ({
            name: a.name,
            contentType: a.contentType,
            size: a.size,
            kind: a.kind,
            referenceUrl: a.referenceUrl,
            text: a.text,
            skipped: a.skipped,
          })),
        });
      } catch (err) {
        console.error("Chat agent: get_email_attachments failed:", err);
        return JSON.stringify({
          error: `Failed to fetch attachments: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }

    case "search_sharepoint": {
      if (!isMicrosoftConnected()) {
        return JSON.stringify({
          error:
            "Microsoft 365 not connected. Visit /auth/microsoft to authorize.",
        });
      }
      const query = toolInput.query as string;
      const top = (toolInput.top as number) || 15;
      try {
        const hits = await searchDriveItems(query, top);
        console.log(
          `Chat agent: sharepoint search "${query}" → ${hits.length} hits`
        );
        return JSON.stringify({
          query,
          count: hits.length,
          hits: hits.map((h) => ({
            drive_id: h.driveId,
            item_id: h.id,
            name: h.name,
            source: h.source,
            sharepoint_site: h.sharepointSiteName,
            web_url: h.webUrl,
            last_modified: h.lastModifiedAt,
            size: h.size,
            content_type: h.contentType,
            summary: h.summary,
          })),
        });
      } catch (err) {
        console.error("Chat agent: search_sharepoint failed:", err);
        return JSON.stringify({
          error: `SharePoint search failed: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }

    case "get_drive_item_content": {
      if (!isMicrosoftConnected()) {
        return JSON.stringify({
          error:
            "Microsoft 365 public-client not connected. Can't read drive items.",
        });
      }
      const driveId = toolInput.drive_id as string;
      const itemId = toolInput.item_id as string;
      if (!driveId || !itemId) {
        return JSON.stringify({ error: "drive_id and item_id are required" });
      }
      try {
        const result = await getDriveItemContent(driveId, itemId);
        console.log(
          `Chat agent: fetched drive item "${result.name}" (${result.size} bytes)`
        );
        return JSON.stringify(result);
      } catch (err) {
        console.error("Chat agent: get_drive_item_content failed:", err);
        return JSON.stringify({
          error: `Drive item fetch failed: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }

    case "draft_email_reply": {
      if (!isMicrosoftConnected()) {
        return JSON.stringify({ error: "Microsoft 365 not connected." });
      }
      try {
        const { draftEmailReply } = await import("./integrations/ms-actions.js");
        const draft = await draftEmailReply(
          toolInput.message_id as string,
          toolInput.body as string,
          { replyAll: toolInput.reply_all as boolean | undefined }
        );
        if (!draft.isDraft) {
          console.error(`[draft_email_reply] Draft ${draft.id} returned isDraft=false — creation may have silently failed`);
        }
        const toList = (draft.toRecipients || [])
          .map((r) => r.emailAddress?.address)
          .filter(Boolean)
          .join(", ");
        // ms-outlook:// deep link opens the Outlook app on iOS/Android if
        // installed; falls through to web on desktop / if app missing.
        const deepLink = draft.id
          ? `ms-outlook://emails/open?ItemID=${encodeURIComponent(draft.id)}`
          : undefined;
        return JSON.stringify({
          ok: true,
          draft_id: draft.id,
          web_link: draft.webLink,
          deep_link: deepLink,
          subject: draft.subject,
          to: toList,
          is_draft: draft.isDraft,
          parent_folder_id: draft.parentFolderId,
          note: "Draft saved to the connected Outlook mailbox's Drafts folder. REQUIRED: in your response to Marcel, include a short clickable markdown link using deep_link (opens Outlook app on mobile) as the primary URL. Format: [Open draft](<deep_link>). Do NOT paste the raw URL — it's long and breaks chat layout.",
        });
      } catch (err) {
        console.error("Chat agent: draft_email_reply failed:", err);
        return JSON.stringify({
          error: `Draft reply failed: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }

    case "draft_new_email": {
      if (!isMicrosoftConnected()) {
        return JSON.stringify({ error: "Microsoft 365 not connected." });
      }
      try {
        const { draftNewEmail } = await import("./integrations/ms-actions.js");
        const draft = await draftNewEmail(
          toolInput.to as string[],
          toolInput.subject as string,
          toolInput.body as string,
          { cc: toolInput.cc as string[] | undefined }
        );
        const deepLink = draft.id
          ? `ms-outlook://emails/open?ItemID=${encodeURIComponent(draft.id)}`
          : undefined;
        return JSON.stringify({
          ok: true,
          draft_id: draft.id,
          web_link: draft.webLink,
          deep_link: deepLink,
          note: "Draft saved to Outlook Drafts. REQUIRED: include a short markdown link [Open draft](<deep_link>) in your response. Use deep_link (ms-outlook://) — it opens the Outlook app on mobile. Do NOT paste the raw URL.",
        });
      } catch (err) {
        console.error("Chat agent: draft_new_email failed:", err);
        return JSON.stringify({
          error: `Draft failed: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }

    case "create_calendar_event": {
      if (!isMicrosoftConnected()) {
        return JSON.stringify({ error: "Microsoft 365 not connected." });
      }
      try {
        const { createCalendarEvent } = await import(
          "./integrations/ms-actions.js"
        );
        const ev = await createCalendarEvent({
          subject: toolInput.subject as string,
          start: toolInput.start as string,
          end: toolInput.end as string,
          timezone: toolInput.timezone as string | undefined,
          attendees: toolInput.attendees as string[] | undefined,
          location: toolInput.location as string | undefined,
          body: toolInput.body as string | undefined,
          isOnlineMeeting: toolInput.is_online_meeting as boolean | undefined,
        });
        return JSON.stringify({
          ok: true,
          event_id: ev.id,
          web_link: ev.webLink,
          join_url: ev.onlineMeeting?.joinUrl,
        });
      } catch (err) {
        console.error("Chat agent: create_calendar_event failed:", err);
        return JSON.stringify({
          error: `Create event failed: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }

    case "update_calendar_event": {
      if (!isMicrosoftConnected()) {
        return JSON.stringify({ error: "Microsoft 365 not connected." });
      }
      try {
        const { updateCalendarEvent } = await import(
          "./integrations/ms-actions.js"
        );
        const eventId = toolInput.event_id as string;
        const patch: Record<string, unknown> = {};
        for (const k of [
          "subject",
          "start",
          "end",
          "timezone",
          "location",
          "body",
        ]) {
          if (toolInput[k] !== undefined) patch[k] = toolInput[k];
        }
        if (toolInput.attendees !== undefined) patch.attendees = toolInput.attendees;
        const ev = await updateCalendarEvent(eventId, patch as Parameters<typeof updateCalendarEvent>[1]);
        return JSON.stringify({ ok: true, event_id: ev.id, web_link: ev.webLink });
      } catch (err) {
        console.error("Chat agent: update_calendar_event failed:", err);
        return JSON.stringify({
          error: `Update event failed: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }

    case "cancel_calendar_event": {
      if (!isMicrosoftConnected()) {
        return JSON.stringify({ error: "Microsoft 365 not connected." });
      }
      try {
        const { cancelCalendarEvent } = await import(
          "./integrations/ms-actions.js"
        );
        await cancelCalendarEvent(
          toolInput.event_id as string,
          toolInput.comment as string | undefined
        );
        return JSON.stringify({ ok: true, cancelled: true });
      } catch (err) {
        console.error("Chat agent: cancel_calendar_event failed:", err);
        return JSON.stringify({
          error: `Cancel event failed: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }

    case "get_calendar_for_date": {
      if (!isMicrosoftConnected()) {
        return JSON.stringify({ error: "Microsoft 365 not connected." });
      }
      try {
        const { syncWorkCalendarForDate } = await import(
          "./integrations/microsoft-graph.js"
        );
        const dateStr = toolInput.date as string;
        console.log(`Chat agent: fetching calendar for ${dateStr}`);
        // Sync from Graph into local DB, then read back
        await syncWorkCalendarForDate(dateStr);
        // Also fetch Google calendar events for this date if available
        const { start: dayStart, end: dayEnd } = getDayBoundsPT(dateStr);
        const events = db
          .prepare(
            "SELECT title, start_time, end_time, calendar_name, category, ms_event_id, provider FROM calendar_events WHERE start_time >= ? AND start_time < ? ORDER BY start_time"
          )
          .all(dayStart, dayEnd) as CalendarRow[];
        if (events.length === 0) {
          return JSON.stringify({ ok: true, date: dateStr, events: [], message: "No events on this date." });
        }
        const formatted = events.map((e) => ({
          title: e.title,
          start: formatTimePT(e.start_time),
          end: formatTimePT(e.end_time),
          calendar: e.calendar_name || e.category,
          ms_event_id: e.ms_event_id || undefined,
          provider: e.provider,
        }));
        return JSON.stringify({ ok: true, date: dateStr, events: formatted });
      } catch (err) {
        console.error("Chat agent: get_calendar_for_date failed:", err);
        return JSON.stringify({
          error: `Calendar fetch failed: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }

    case "get_teams_meeting_details": {
      if (!isMicrosoftConnected()) {
        return JSON.stringify({ error: "Microsoft 365 not connected." });
      }
      try {
        const { getOnlineMeetingForEvent } = await import(
          "./integrations/ms-actions.js"
        );
        const info = await getOnlineMeetingForEvent(
          toolInput.event_id as string
        );
        if (!info) {
          return JSON.stringify({
            ok: true,
            found: false,
            note: "Event has no Teams meeting, or meeting lookup returned nothing.",
          });
        }
        return JSON.stringify({ ok: true, found: true, meeting: info });
      } catch (err) {
        console.error("Chat agent: get_teams_meeting_details failed:", err);
        return JSON.stringify({
          error: `Teams lookup failed: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }

    case "generate_meeting_minutes": {
      if (!isMicrosoftConnected()) {
        return JSON.stringify({ error: "Microsoft 365 not connected." });
      }
      try {
        const { getMeetingTranscript } = await import(
          "./integrations/ms-actions.js"
        );
        const { generateMeetingMinutes } = await import(
          "./services/meeting-minutes.js"
        );
        const transcript = await getMeetingTranscript(
          toolInput.event_id as string
        );
        if (!transcript.content || transcript.transcriptCount === 0) {
          return JSON.stringify({
            ok: false,
            note: transcript.note || "No transcript available for this meeting.",
          });
        }
        // Get event details for date/time
        const { graphRequest } = await import("./integrations/microsoft-graph.js");
        let meetingDate = "";
        let meetingTime = "";
        try {
          const ev = await graphRequest(
            "GET",
            `/me/events/${encodeURIComponent(toolInput.event_id as string)}?$select=start,end`
          );
          if (ev?.start?.dateTime) {
            const { formatTimePT } = await import("./timezone.js");
            const startDt = new Date(ev.start.dateTime + "Z");
            meetingDate = startDt.toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric", timeZone: "America/Los_Angeles" });
            meetingTime = formatTimePT(startDt.toISOString());
            if (ev?.end?.dateTime) {
              meetingTime += " - " + formatTimePT(new Date(ev.end.dateTime + "Z").toISOString());
            }
          }
        } catch {}
        const minutes = await generateMeetingMinutes(
          transcript.content,
          transcript.meetingSubject || "Meeting",
          meetingDate,
          meetingTime,
        );
        console.log(
          `Chat agent: generated meeting minutes for "${transcript.meetingSubject}" (${minutes.length} chars)`
        );
        return JSON.stringify({
          ok: true,
          minutes,
          note: "Present these minutes to Marcel directly. They are already formatted — do not reorganize or summarize them further. Just output the minutes as-is.",
        });
      } catch (err) {
        console.error("Chat agent: generate_meeting_minutes failed:", err);
        return JSON.stringify({
          error: `Meeting minutes generation failed: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }

    case "get_meeting_transcript": {
      if (!isMicrosoftConnected()) {
        return JSON.stringify({ error: "Microsoft 365 not connected." });
      }
      try {
        const { getMeetingTranscript } = await import(
          "./integrations/ms-actions.js"
        );
        const result = await getMeetingTranscript(
          toolInput.event_id as string
        );
        console.log(
          `Chat agent: transcript for "${result.meetingSubject || result.meetingId}" → ${result.transcriptCount} transcript(s), ${result.content.length} chars`
        );
        return JSON.stringify({ ok: true, ...result });
      } catch (err) {
        console.error("Chat agent: get_meeting_transcript failed:", err);
        return JSON.stringify({
          error: `Transcript fetch failed: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }

    case "get_meeting_ai_summary": {
      if (!isMicrosoftConnected()) {
        return JSON.stringify({ error: "Microsoft 365 not connected." });
      }
      try {
        const { getMeetingAiInsights } = await import(
          "./integrations/ms-actions.js"
        );
        const result = await getMeetingAiInsights(
          toolInput.event_id as string
        );
        console.log(
          `Chat agent: AI insights for "${result.meetingSubject || result.meetingId}" → ${result.insightCount} insight(s)`
        );
        return JSON.stringify({ ok: true, ...result });
      } catch (err) {
        console.error("Chat agent: get_meeting_ai_summary failed:", err);
        return JSON.stringify({
          error: `AI insights fetch failed: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }

    default:
      return JSON.stringify({ error: `Unknown tool: ${toolName}` });
  }
}

function buildContext(): string {
  const today = getTodayPT();
  const now = new Date().toISOString();

  // Open tasks summary (excluding snoozed)
  const openTasks = db
    .prepare(
      "SELECT id, title, category, priority, status, due_date, waiting_on, created_at, source_context FROM tasks WHERE status NOT IN ('done', 'archived') AND (snoozed_until IS NULL OR snoozed_until <= datetime('now')) ORDER BY priority, created_at"
    )
    .all() as TaskRow[];

  // Overdue count
  const overdueCount = openTasks.filter(
    (t) => t.due_date && t.due_date < today
  ).length;

  // Snoozed count
  const snoozedCount = (
    db
      .prepare(
        "SELECT COUNT(*) as count FROM tasks WHERE status NOT IN ('done', 'archived') AND snoozed_until IS NOT NULL AND snoozed_until > datetime('now')"
      )
      .get() as { count: number }
  ).count;

  // Today's calendar (PT boundaries)
  const { start: todayStart, end: todayEnd } = getTodayBoundsPT();
  const calendarEvents = db
    .prepare(
      "SELECT title, start_time, end_time, calendar_name, category, ms_event_id, provider FROM calendar_events WHERE start_time >= ? AND start_time < ? ORDER BY start_time"
    )
    .all(todayStart, todayEnd) as CalendarRow[];

  // Latest briefing/focus curation
  const latestBriefing = db
    .prepare(
      "SELECT content, generated_at FROM briefings ORDER BY generated_at DESC LIMIT 1"
    )
    .get() as { content: string; generated_at: string } | undefined;

  // Build day-of-week → date mapping for this week and next, so the agent
  // never has to calculate "what date is Thursday?" itself. Formatted as
  // a vertical table because the old single-line version was too easy to
  // skim past — the agent kept writing e.g. "Monday 4/21" when 4/21 was
  // actually Tuesday.
  const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const todayDate = new Date(`${today}T12:00:00`); // noon to avoid DST edge cases
  const todayDow = dayNames[todayDate.getUTCDay()];
  let weekMap = "DATE REFERENCE TABLE (use these EXACT day-name ↔ date pairings; do NOT compute dates yourself):\n";
  for (let i = 0; i <= 13; i++) {
    const d = new Date(todayDate.getTime() + i * 24 * 60 * 60 * 1000);
    const ds = d.toISOString().split("T")[0];
    const dn = dayNames[d.getUTCDay()];
    const label = i === 0 ? " ← TODAY" : i === 1 ? " ← tomorrow" : "";
    weekMap += `  ${dn.padEnd(9)} = ${ds}${label}\n`;
  }

  let context = `\n--- CURRENT CONTEXT ---\nToday is ${todayDow}, ${today}.\n\n${weekMap}\nOpen tasks: ${openTasks.length} (${overdueCount} overdue, ${snoozedCount} snoozed)\n`;

  if (openTasks.length > 0) {
    context += "\nOpen tasks:\n";
    for (const t of openTasks) {
      const ageDays = Math.floor(
        (Date.now() - new Date(t.created_at).getTime()) / (1000 * 60 * 60 * 24)
      );
      const dueStr = t.due_date ? ` | due ${t.due_date}` : "";
      const waitStr = t.waiting_on ? ` | waiting on ${t.waiting_on}` : "";
      context += `- [${t.id}] "${t.title}" (${t.category}/${t.priority}/${t.status}, ${ageDays}d old${dueStr}${waitStr})\n`;
    }
  }

  if (calendarEvents.length > 0) {
    context += "\nToday's calendar:\n";
    for (const e of calendarEvents) {
      const start = formatTimePT(e.start_time);
      const end = formatTimePT(e.end_time);
      const msIdStr = e.ms_event_id ? ` ms_event_id=${e.ms_event_id}` : "";
      context += `- ${start}–${end}: ${e.title} (${e.calendar_name || e.category})${msIdStr}\n`;
    }
  } else {
    context += "\nNo calendar events today.\n";
  }

  if (latestBriefing) {
    context += `\nLatest focus curation (${latestBriefing.generated_at}):\n${latestBriefing.content}\n`;
  }

  context += "--- END CONTEXT ---";
  return context;
}

export async function handleChatMessage(userMessage: string): Promise<string> {
  const anthropic = getClient();
  const now = new Date().toISOString();
  const today = getTodayPT();

  // Store user message
  const userMsgId = crypto.randomUUID();
  db.prepare(
    "INSERT INTO chat_messages (id, role, content, created_at) VALUES (?, 'user', ?, ?)"
  ).run(userMsgId, userMessage, now);

  // Load last 20 messages as conversation history
  const history = db
    .prepare(
      "SELECT role, content FROM chat_messages WHERE id != ? ORDER BY created_at DESC LIMIT 20"
    )
    .all(userMsgId) as Array<{ role: string; content: string }>;

  // Reverse to chronological order
  history.reverse();

  // Build messages array with history
  const messages: MessageParam[] = history.map((m) => ({
    role: m.role as "user" | "assistant",
    content: m.content,
  }));

  // Add current user message with context
  const context = buildContext();
  messages.push({
    role: "user",
    content: `${userMessage}\n${context}`,
  });

  const systemPrompt =
    CHAT_SYSTEM_PROMPT +
    `\n\nToday's date is ${today}.`;

  // Initial Claude call
  let response = await anthropic.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 2048,
    system: systemPrompt,
    tools: CHAT_TOOLS,
    messages,
  });

  // Tool use loop
  while (response.stop_reason === "tool_use") {
    const assistantContent = response.content;

    // Execute each tool call
    const toolResults: ToolResultBlockParam[] = [];
    for (const block of assistantContent) {
      if (block.type === "tool_use") {
        const result = await executeToolCall(
          block.name,
          block.input as Record<string, unknown>
        );
        toolResults.push({
          type: "tool_result",
          tool_use_id: block.id,
          content: result,
        });
      }
    }

    // Send tool results back to Claude
    messages.push({ role: "assistant", content: assistantContent as ContentBlockParam[] });
    messages.push({ role: "user", content: toolResults });

    response = await anthropic.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 2048,
      system: systemPrompt,
      tools: CHAT_TOOLS,
      messages,
    });
  }

  // Extract final text response
  const finalText = response.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n");

  // Store assistant response
  const assistantMsgId = crypto.randomUUID();
  const responseTime = new Date().toISOString();
  db.prepare(
    "INSERT INTO chat_messages (id, role, content, created_at) VALUES (?, 'assistant', ?, ?)"
  ).run(assistantMsgId, finalText, responseTime);

  console.log(`Chat agent: responded to "${userMessage.slice(0, 50)}..."`);
  return finalText;
}
