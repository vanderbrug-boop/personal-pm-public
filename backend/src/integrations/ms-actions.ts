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
 * Resolves a calendar event → online meeting record. The calendar event
 * may carry an `onlineMeeting.joinUrl` which we hand to Graph to get the
 * full meeting metadata (participants, chat thread id, etc.).
 */
export async function getOnlineMeetingForEvent(
  eventId: string
): Promise<OnlineMeetingSummary | null> {
  const ev = await graphRequest(
    "GET",
    `/me/events/${encodeURIComponent(eventId)}?$select=onlineMeeting,subject`
  );
  const joinUrl: string | undefined = ev?.onlineMeeting?.joinUrl;
  if (!joinUrl) return null;
  return getOnlineMeetingByJoinUrl(joinUrl);
}
