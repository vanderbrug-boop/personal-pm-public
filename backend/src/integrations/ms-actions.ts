/**
 * Write-side Microsoft Graph actions used by the chat agent:
 *   - Mail: draft + send replies, compose + send new mail
 *   - Calendar: create / update / cancel events
 *   - Teams: fetch online-meeting details
 *
 * All operations run through the preferred Microsoft provider
 * (admin-consent `microsoft` first, device-code fallback). Requires
 * the corresponding delegated scopes:
 *   Mail.ReadWrite, Calendars.ReadWrite, OnlineMeetings.Read.
 */

import { graphRequest } from "./microsoft-graph.js";

// ---------- Mail ----------

export interface DraftInfo {
  id: string;
  webLink?: string;
  subject?: string;
  toRecipients?: Array<{ emailAddress?: { address?: string; name?: string } }>;
  parentFolderId?: string;
  isDraft?: boolean;
}

/**
 * Creates a reply draft in the user's Drafts folder. Returns draft id +
 * webLink so the caller (agent) can tell Marcel how to open it in
 * Outlook to review before sending.
 *
 * If `replyAll` is true, everyone on the original thread gets the
 * reply; otherwise only the original sender.
 */
export async function draftEmailReply(
  messageId: string,
  body: string,
  opts: { replyAll?: boolean; contentType?: "text" | "html" } = {}
): Promise<DraftInfo> {
  const endpoint = opts.replyAll
    ? `/me/messages/${encodeURIComponent(messageId)}/createReplyAll`
    : `/me/messages/${encodeURIComponent(messageId)}/createReply`;

  // Graph's createReply returns a fresh draft with empty body; we then
  // patch the body in so Claude's text actually lands in the draft.
  const draft = (await graphRequest("POST", endpoint, {})) as DraftInfo;
  if (!draft?.id) {
    throw new Error("createReply returned no draft id");
  }
  await graphRequest("PATCH", `/me/messages/${encodeURIComponent(draft.id)}`, {
    body: {
      contentType: opts.contentType || "text",
      content: body,
    },
  });
  // Re-fetch to get the populated webLink + subject + folder location so
  // the caller can verify the draft actually landed in the Drafts folder.
  const full = (await graphRequest(
    "GET",
    `/me/messages/${encodeURIComponent(draft.id)}?$select=id,webLink,subject,toRecipients,parentFolderId,isDraft`
  )) as DraftInfo;
  console.log(
    `[ms-actions] draftEmailReply: created draft id=${full.id} isDraft=${full.isDraft} parentFolderId=${full.parentFolderId} webLink=${full.webLink}`
  );
  return full;
}

/**
 * Sends a reply immediately. Uses Graph /reply or /replyAll with a
 * `comment` field (the body prepended to the quoted thread).
 *
 * NOTE: Graph's /reply always quotes the original message automatically —
 * your `body` becomes the new content above the quote.
 */
export async function sendEmailReply(
  messageId: string,
  body: string,
  opts: { replyAll?: boolean } = {}
): Promise<void> {
  const endpoint = opts.replyAll
    ? `/me/messages/${encodeURIComponent(messageId)}/replyAll`
    : `/me/messages/${encodeURIComponent(messageId)}/reply`;
  await graphRequest("POST", endpoint, { comment: body });
}

/**
 * Creates a brand-new draft (not a reply) in the Drafts folder.
 */
export async function draftNewEmail(
  to: string[],
  subject: string,
  body: string,
  opts: { cc?: string[]; bcc?: string[]; contentType?: "text" | "html" } = {}
): Promise<DraftInfo> {
  const msg = buildMessagePayload(to, subject, body, opts);
  const draft = (await graphRequest("POST", "/me/messages", msg)) as DraftInfo;
  return draft;
}

/**
 * Lists the most recent drafts in the connected Outlook mailbox's
 * Drafts folder. Use this to verify that a draft was actually created
 * (after calling draft_email_reply or draft_new_email).
 */
export async function listRecentDrafts(limit: number = 10): Promise<Array<{
  id: string;
  subject: string;
  to: string;
  lastModified: string;
  webLink: string;
}>> {
  const data = await graphRequest(
    "GET",
    `/me/mailFolders/drafts/messages?$top=${limit}&$orderby=lastModifiedDateTime desc&$select=id,subject,toRecipients,lastModifiedDateTime,webLink`
  );
  return (data?.value || []).map((m: {
    id: string;
    subject?: string;
    toRecipients?: Array<{ emailAddress?: { address?: string; name?: string } }>;
    lastModifiedDateTime?: string;
    webLink?: string;
  }) => ({
    id: m.id,
    subject: m.subject || "(no subject)",
    to: (m.toRecipients || [])
      .map((r) => r.emailAddress?.address || r.emailAddress?.name || "")
      .filter(Boolean)
      .join(", "),
    lastModified: m.lastModifiedDateTime || "",
    webLink: m.webLink || "",
  }));
}

/**
 * Sends a brand-new email immediately. Does NOT save a draft first.
 */
export async function sendNewEmail(
  to: string[],
  subject: string,
  body: string,
  opts: {
    cc?: string[];
    bcc?: string[];
    contentType?: "text" | "html";
    saveToSentItems?: boolean;
  } = {}
): Promise<void> {
  const message = buildMessagePayload(to, subject, body, opts);
  await graphRequest("POST", "/me/sendMail", {
    message,
    saveToSentItems: opts.saveToSentItems !== false,
  });
}

function buildMessagePayload(
  to: string[],
  subject: string,
  body: string,
  opts: { cc?: string[]; bcc?: string[]; contentType?: "text" | "html" }
) {
  const recipients = (addrs: string[] = []) =>
    addrs.map((a) => ({ emailAddress: { address: a } }));
  return {
    subject,
    body: {
      contentType: opts.contentType || "text",
      content: body,
    },
    toRecipients: recipients(to),
    ccRecipients: recipients(opts.cc || []),
    bccRecipients: recipients(opts.bcc || []),
  };
}

// ---------- Calendar ----------

export interface CalendarEventCreate {
  subject: string;
  /** ISO 8601 datetime — include timezone or rely on defaultTz */
  start: string;
  end: string;
  /** IANA timezone name (default: America/Los_Angeles) */
  timezone?: string;
  attendees?: string[];
  location?: string;
  body?: string;
  /** Auto-create a Teams meeting link */
  isOnlineMeeting?: boolean;
}

export interface CalendarEventInfo {
  id: string;
  webLink?: string;
  subject?: string;
  onlineMeeting?: { joinUrl?: string };
}

/**
 * Creates a calendar event on Marcel's primary work calendar.
 */
/**
 * Strip timezone offset (Z, +00:00, -07:00 etc.) from a datetime string.
 * Graph ignores the timeZone field if the dateTime has an offset, which
 * causes wrong-day bugs. We always provide timeZone explicitly, so the
 * datetime should be naive (no offset).
 */
function stripTzOffset(dt: string): string {
  // Remove trailing Z, +HH:MM, -HH:MM, +HHMM, -HHMM
  return dt.replace(/[Zz]$/, "").replace(/[+-]\d{2}:?\d{2}$/, "");
}

export async function createCalendarEvent(
  input: CalendarEventCreate
): Promise<CalendarEventInfo> {
  const tz = input.timezone || "America/Los_Angeles";
  const startClean = stripTzOffset(input.start);
  const endClean = stripTzOffset(input.end);
  const payload: Record<string, unknown> = {
    subject: input.subject,
    start: { dateTime: startClean, timeZone: tz },
    end: { dateTime: endClean, timeZone: tz },
  };
  if (input.body) {
    payload.body = { contentType: "text", content: input.body };
  }
  if (input.location) {
    payload.location = { displayName: input.location };
  }
  if (input.attendees?.length) {
    payload.attendees = input.attendees.map((a) => ({
      emailAddress: { address: a },
      type: "required",
    }));
  }
  if (input.isOnlineMeeting) {
    payload.isOnlineMeeting = true;
    payload.onlineMeetingProvider = "teamsForBusiness";
  }
  console.log(`[ms-actions] createCalendarEvent: subject="${input.subject}" start="${input.start}" end="${input.end}" tz="${tz}"`);
  console.log(`[ms-actions] createCalendarEvent payload:`, JSON.stringify(payload));
  const ev = (await graphRequest(
    "POST",
    "/me/events",
    payload
  )) as CalendarEventInfo;
  console.log(`[ms-actions] createCalendarEvent result: id=${ev?.id} webLink=${ev?.webLink}`);
  return ev;
}

/**
 * Patches an existing event. Pass only the fields you want to change.
 */
export async function updateCalendarEvent(
  eventId: string,
  patch: Partial<CalendarEventCreate>
): Promise<CalendarEventInfo> {
  const tz = patch.timezone || "America/Los_Angeles";
  const payload: Record<string, unknown> = {};
  if (patch.subject !== undefined) payload.subject = patch.subject;
  if (patch.start !== undefined) {
    payload.start = { dateTime: stripTzOffset(patch.start), timeZone: tz };
  }
  if (patch.end !== undefined) {
    payload.end = { dateTime: stripTzOffset(patch.end), timeZone: tz };
  }
  if (patch.location !== undefined) {
    payload.location = { displayName: patch.location };
  }
  if (patch.body !== undefined) {
    payload.body = { contentType: "text", content: patch.body };
  }
  if (patch.attendees !== undefined) {
    payload.attendees = patch.attendees.map((a) => ({
      emailAddress: { address: a },
      type: "required",
    }));
  }
  const ev = (await graphRequest(
    "PATCH",
    `/me/events/${encodeURIComponent(eventId)}`,
    payload
  )) as CalendarEventInfo;
  return ev;
}

/**
 * Cancels / deletes an event. If Marcel is the organizer, Graph sends
 * cancellation notices to attendees automatically.
 */
export async function cancelCalendarEvent(
  eventId: string,
  comment?: string
): Promise<void> {
  // /cancel sends a cancellation message to attendees (organizer-only).
  // If that fails (not organizer), fall back to DELETE which just removes
  // the event from Marcel's calendar.
  try {
    await graphRequest(
      "POST",
      `/me/events/${encodeURIComponent(eventId)}/cancel`,
      { Comment: comment || "" }
    );
  } catch (err) {
    const errStr = err instanceof Error ? err.message : String(err);
    // "can only cancel if organizer" → delete from own calendar
    if (/organizer|ErrorAccessDenied|ErrorInvalidRequest/i.test(errStr)) {
      await graphRequest(
        "DELETE",
        `/me/events/${encodeURIComponent(eventId)}`
      );
      return;
    }
    throw err;
  }
}

// ---------- Teams / online meetings ----------

export interface OnlineMeetingSummary {
  id: string;
  subject?: string;
  joinUrl?: string;
  startDateTime?: string;
  endDateTime?: string;
  participants?: unknown;
  chatInfo?: { threadId?: string };
}

/**
 * Looks up a Teams online meeting by its join URL. Requires
 * OnlineMeetings.Read. Graph's filter syntax for this endpoint is
 * specific — must be `JoinWebUrl eq '...'`.
 */
export async function getOnlineMeetingByJoinUrl(
  joinUrl: string
): Promise<OnlineMeetingSummary | null> {
  const filter = encodeURIComponent(`JoinWebUrl eq '${joinUrl}'`);
  const data = await graphRequest(
    "GET",
    `/me/onlineMeetings?$filter=${filter}`
  );
  return data?.value?.[0] || null;
}

/**
 * Resolves a calendar event → online meeting record.
 *
 * Strategy (in order):
 * 1. Use event.onlineMeetingId → GET /me/onlineMeetings/{id}
 *    This works for BOTH organizers AND attendees.
 * 2. Fall back to JoinWebUrl filter (organizer-only, legacy path).
 *
 * The old code only used the JoinWebUrl filter, which silently returned
 * nothing for meetings Marcel attended but didn't organize — breaking
 * transcript and AI summary lookups.
 */
export async function getOnlineMeetingForEvent(
  eventId: string
): Promise<OnlineMeetingSummary | null> {
  // Get event — don't request onlineMeetingId as it doesn't exist on all tenants
  const ev = await graphRequest(
    "GET",
    `/me/events/${encodeURIComponent(eventId)}?$select=onlineMeeting,subject`
  );
  const joinUrl: string | undefined = ev?.onlineMeeting?.joinUrl;
  if (!joinUrl) {
    console.log(`[ms-actions] getOnlineMeetingForEvent: no joinUrl on event "${ev?.subject}"`);
    return null;
  }
  console.log(`[ms-actions] getOnlineMeetingForEvent: event="${ev?.subject}" joinUrl present`);

  // Try JoinWebUrl filter on both beta and v1.0
  for (const useBeta of [true, false]) {
    try {
      const filter = encodeURIComponent(`JoinWebUrl eq '${joinUrl}'`);
      const data = await graphRequest(
        "GET",
        `/me/onlineMeetings?$filter=${filter}`,
        undefined,
        undefined,
        { useBeta }
      );
      if (data?.value?.[0]) {
        console.log(`[ms-actions] getOnlineMeetingForEvent: resolved via JoinWebUrl (${useBeta ? "beta" : "v1.0"}) → id=${data.value[0].id}`);
        return data.value[0] as OnlineMeetingSummary;
      }
    } catch (err) {
      console.warn(`[ms-actions] JoinWebUrl filter failed (${useBeta ? "beta" : "v1.0"}):`, err instanceof Error ? err.message : err);
    }
  }

  console.log(`[ms-actions] getOnlineMeetingForEvent: JoinWebUrl filter returned empty — Marcel likely isn't the organizer`);
  return null;
}

// ---------- Transcripts & Copilot AI insights ----------

/**
 * Strip VTT timing/metadata and return just the dialogue. VTT format:
 *
 *   WEBVTT
 *
 *   00:00:01.000 --> 00:00:04.000
 *   <v Alice>Hello everyone</v>
 *
 * We want "Alice: Hello everyone" one line per utterance.
 */
/**
 * Extract unique speaker names from VTT content. These are the people
 * who actually SPOKE during the meeting (not just mentioned in conversation).
 */
function extractSpeakers(vtt: string): string[] {
  const speakers = new Set<string>();
  for (const line of vtt.split(/\r?\n/)) {
    const match = line.trim().match(/^<v\s+([^>]+)>/);
    if (match) speakers.add(match[1]);
  }
  return [...speakers];
}

function vttToPlainText(vtt: string): string {
  const lines = vtt.split(/\r?\n/);
  const out: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line === "WEBVTT") continue;
    // Skip timing lines: "00:00:01.000 --> 00:00:04.000"
    if (/^\d{2}:\d{2}:\d{2}[.,]\d{3}\s*-->/.test(line)) continue;
    // Skip cue identifiers (plain integers or uuid-like)
    if (/^[0-9a-f-]{6,}$/i.test(line) && !line.includes(" ")) continue;
    if (/^\d+$/.test(line)) continue;
    // Convert <v Speaker>text</v> → "Speaker: text"
    const speakerMatch = line.match(/^<v\s+([^>]+)>(.*?)<\/v>$/);
    if (speakerMatch) {
      out.push(`${speakerMatch[1]}: ${speakerMatch[2]}`);
    } else {
      // Strip any other tags, keep plain text
      out.push(line.replace(/<[^>]+>/g, ""));
    }
  }
  return out.join("\n");
}

export interface MeetingTranscriptResult {
  meetingId: string;
  meetingSubject?: string;
  transcriptCount: number;
  content: string; // plain text, concatenated if multiple transcripts
  /** People who SPOKE in the transcript (from VTT speaker labels) */
  speakers?: string[];
  /** People on the calendar invitation (from event.attendees) */
  calendarAttendees?: string[];
  note?: string;
}

/**
 * Fetch the transcript(s) for a Teams meeting, given a calendar event ID.
 * Resolves event → onlineMeeting → transcripts → VTT content → plain text.
 * Requires OnlineMeetingTranscript.Read.All.
 */
export async function getMeetingTranscript(
  eventId: string
): Promise<MeetingTranscriptResult> {
  const meeting = await getOnlineMeetingForEvent(eventId);
  if (!meeting?.id) {
    return {
      meetingId: "",
      transcriptCount: 0,
      content: "",
      note: "Event has no Teams meeting, or the meeting lookup returned nothing.",
    };
  }
  console.log(`[ms-actions] getMeetingTranscript: meeting id=${meeting.id} subject="${meeting.subject}"`);

  // Try beta first (some tenants only expose transcripts via beta), then v1.0
  let listData: { value?: Array<{ id: string }> } | null = null;
  for (const useBeta of [true, false]) {
    try {
      listData = await graphRequest(
        "GET",
        `/me/onlineMeetings/${encodeURIComponent(meeting.id)}/transcripts`,
        undefined,
        undefined,
        { useBeta }
      );
      const count = listData?.value?.length ?? 0;
      console.log(`[ms-actions] transcripts list (${useBeta ? "beta" : "v1.0"}): ${count} found`);
      if (count > 0) break;
    } catch (err) {
      console.warn(`[ms-actions] transcripts list failed (${useBeta ? "beta" : "v1.0"}):`, err);
    }
  }

  const transcripts: Array<{ id: string }> = listData?.value || [];
  if (transcripts.length === 0) {
    return {
      meetingId: meeting.id,
      meetingSubject: meeting.subject,
      transcriptCount: 0,
      content: "",
      note: `No transcripts returned by Graph API for meeting ${meeting.id}. Transcription must have been enabled during the call. If you can see it in Teams, this may be a Graph API permissions/timing issue.`,
    };
  }
  // Only fetch the most recent transcript (first item, sorted by createdDateTime desc)
  // For recurring meetings there may be many historical transcripts.
  const latest = transcripts[0];
  const allSpeakers = new Set<string>();
  const chunks: string[] = [];

  try {
    const vtt = (await graphRequest(
      "GET",
      `/me/onlineMeetings/${encodeURIComponent(meeting.id)}/transcripts/${encodeURIComponent(latest.id)}/content?$format=text/vtt`,
      undefined,
      undefined,
      { useBeta: true }
    )) as string;
    if (typeof vtt === "string") {
      chunks.push(vttToPlainText(vtt));
      for (const s of extractSpeakers(vtt)) allSpeakers.add(s);
    }
  } catch (err) {
    console.error(`[ms-actions] Failed to fetch transcript content ${latest.id}:`, err);
  }

  let content = chunks.join("\n");
  const MAX_CHARS = 80_000;
  if (content.length > MAX_CHARS) {
    content = content.slice(0, MAX_CHARS) + `\n\n[...truncated from ${content.length} chars]`;
  }

  // Fetch calendar event attendees for cross-reference
  let calendarAttendees: string[] = [];
  try {
    const ev = await graphRequest(
      "GET",
      `/me/events/${encodeURIComponent(eventId)}?$select=attendees`
    );
    calendarAttendees = (ev?.attendees || [])
      .map((a: { emailAddress?: { name?: string; address?: string }; status?: { response?: string } }) =>
        a.emailAddress?.name || a.emailAddress?.address || ""
      )
      .filter(Boolean);
  } catch (err) {
    console.warn(`[ms-actions] Failed to fetch event attendees:`, err instanceof Error ? err.message : err);
  }

  const speakerList = [...allSpeakers];

  // Prepend a clear attendee section to the content so the agent can't
  // miss it or hallucinate attendees from conversation mentions.
  let attendeeHeader = "=== VERIFIED MEETING ATTENDANCE ===\n";
  attendeeHeader += "SPEAKERS (confirmed present — spoke during the meeting):\n";
  if (speakerList.length > 0) {
    for (const s of speakerList) attendeeHeader += `  - ${s}\n`;
  } else {
    attendeeHeader += "  (no speaker labels found in transcript)\n";
  }
  attendeeHeader += "CALENDAR INVITEES (on the invitation list):\n";
  if (calendarAttendees.length > 0) {
    for (const a of calendarAttendees) attendeeHeader += `  - ${a}\n`;
  } else {
    attendeeHeader += "  (could not fetch attendee list)\n";
  }
  attendeeHeader += "NOTE: People mentioned BY NAME in the dialogue but NOT in the above lists are NOT attendees — they were merely discussed.\n";
  attendeeHeader += "=== END ATTENDANCE ===\n\n";

  return {
    meetingId: meeting.id,
    meetingSubject: meeting.subject,
    transcriptCount: transcripts.length,
    content: attendeeHeader + content,
    speakers: speakerList,
    calendarAttendees,
  };
}

export interface MeetingAiInsightsResult {
  meetingId: string;
  meetingSubject?: string;
  insightCount: number;
  insights: Array<{
    id: string;
    callId?: string;
    viewPoint?: unknown;
    meetingNotes?: Array<{ title?: string; text?: string; subpoints?: unknown }>;
    actionItems?: Array<{ title?: string; text?: string; assignee?: unknown }>;
    mentionEvents?: unknown;
    createdDateTime?: string;
  }>;
  note?: string;
}

/**
 * Fetch Copilot AI insights (meeting notes, action items, mentions) for
 * a Teams meeting. Only present for meetings where Copilot was enabled
 * during the call AND the user has a Copilot license.
 * Requires OnlineMeetingAiInsight.Read.All.
 */
export async function getMeetingAiInsights(
  eventId: string
): Promise<MeetingAiInsightsResult> {
  const meeting = await getOnlineMeetingForEvent(eventId);
  if (!meeting?.id) {
    return {
      meetingId: "",
      insightCount: 0,
      insights: [],
      note: "Event has no Teams meeting or lookup failed.",
    };
  }
  console.log(`[ms-actions] getMeetingAiInsights: meeting id=${meeting.id} subject="${meeting.subject}"`);

  // aiInsights is beta-only in many tenants
  let data: { value?: unknown[] } | null = null;
  for (const useBeta of [true, false]) {
    try {
      data = await graphRequest(
        "GET",
        `/me/onlineMeetings/${encodeURIComponent(meeting.id)}/aiInsights`,
        undefined,
        undefined,
        { useBeta }
      );
      const count = data?.value?.length ?? 0;
      console.log(`[ms-actions] aiInsights (${useBeta ? "beta" : "v1.0"}): ${count} found`);
      if (count > 0) break;
    } catch (err) {
      console.warn(`[ms-actions] aiInsights failed (${useBeta ? "beta" : "v1.0"}):`, err);
    }
  }

  const insights = data?.value || [];
  if (insights.length === 0) {
    return {
      meetingId: meeting.id,
      meetingSubject: meeting.subject,
      insightCount: 0,
      insights: [],
      note: "No Copilot AI insights returned by Graph API. Copilot may not have been enabled during this call, or the API may not be available for your tenant/license.",
    };
  }
  return {
    meetingId: meeting.id,
    meetingSubject: meeting.subject,
    insightCount: insights.length,
    insights: insights as MeetingAiInsightsResult["insights"],
  };
}
