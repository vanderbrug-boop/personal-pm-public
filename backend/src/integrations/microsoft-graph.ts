import db from "../db.js";
import { extractTasks } from "../agent.js";
import { getTodayBoundsPT, getTodayPT, ptToUTC } from "../timezone.js";
import { getUserContext } from "../config/user-context.js";

const GRAPH_BASE = "https://graph.microsoft.com/v1.0";

/**
 * Microsoft Graph provider. Admin-consent app registration in AcuraStem tenant.
 * Uses MS_CLIENT_ID + MS_CLIENT_SECRET + MS_TENANT_ID.
 */
export type MSProvider = "microsoft";

const DEFAULT_SCOPES = "Mail.ReadWrite Calendars.ReadWrite Files.Read.All Sites.Read.All OnlineMeetings.Read User.Read offline_access";

function getConfig() {
  const clientId = process.env.MS_CLIENT_ID;
  const clientSecret = process.env.MS_CLIENT_SECRET;
  const tenantId = process.env.MS_TENANT_ID;
  const redirectUri =
    process.env.MS_REDIRECT_URI ||
    "http://localhost:3001/auth/microsoft/callback";

  if (!clientId || !clientSecret || !tenantId) {
    throw new Error("MS_CLIENT_ID, MS_CLIENT_SECRET, and MS_TENANT_ID must be set");
  }

  return { clientId, clientSecret, tenantId, redirectUri };
}

export async function syncWorkCalendarForDate(
  date: string,
  provider: MSProvider = "microsoft"
): Promise<{ synced: number }> {
  const dayStartUTC = ptToUTC(`${date}T00:00:00`);
  const dayEndUTC = ptToUTC(`${date}T23:59:59`);

  const data = await graphGet(
    `/me/calendarView?startDateTime=${dayStartUTC}&endDateTime=${dayEndUTC}&$select=subject,start,end,location,webLink,organizer,attendees,bodyPreview,isAllDay,isCancelled,onlineMeeting&$orderby=start/dateTime&$top=100`,
    { Prefer: 'outlook.timezone="America/Los_Angeles"' },
    provider
  );

  const events = data.value || [];
  const seenIds = new Set<string>();
  const upsertStmt = db.prepare(`
    INSERT INTO calendar_events (id, ms_event_id, title, start_time, end_time, calendar_name, calendar_id, category, provider, join_url, web_link, synced_at)
    VALUES (?, ?, ?, ?, ?, 'Outlook Calendar', 'microsoft-primary', 'work', 'microsoft', ?, ?, datetime('now'))
    ON CONFLICT(ms_event_id) DO UPDATE SET
      title = excluded.title, start_time = excluded.start_time, end_time = excluded.end_time,
      calendar_name = excluded.calendar_name, calendar_id = excluded.calendar_id,
      join_url = excluded.join_url, web_link = excluded.web_link, synced_at = excluded.synced_at
  `);

  let synced = 0;
  for (const event of events) {
    if (!event.subject) continue;
    if (event.isCancelled) {
      if (event.id) seenIds.add(event.id);
      continue;
    }
    let startTimeStr: string;
    let endTimeStr: string;
    if (event.isAllDay) {
      const eventDate = event.start.dateTime?.split("T")[0] || date;
      const [y, mo, d] = eventDate.split("-").map(Number);
      startTimeStr = new Date(Date.UTC(y, mo - 1, d, 7, 0, 0)).toISOString();
      endTimeStr = new Date(Date.UTC(y, mo - 1, d, 7, 59, 59)).toISOString();
    } else {
      startTimeStr = ptToUTC(event.start.dateTime);
      endTimeStr = ptToUTC(event.end.dateTime);
    }
    const title = event.isAllDay ? `[All day] ${event.subject}` : event.subject;
    const eventId = event.id || crypto.randomUUID();
    if (event.id) seenIds.add(event.id);
    const joinUrl = event.onlineMeeting?.joinUrl || null;
    const webLink = event.webLink || null;
    upsertStmt.run(crypto.randomUUID(), eventId, title, startTimeStr, endTimeStr, joinUrl, webLink);
    synced++;
  }

  // Prune deleted/cancelled events for this date
  const pruneRes = db
    .prepare(
      `DELETE FROM calendar_events
       WHERE provider = 'microsoft'
         AND start_time >= ?
         AND start_time < ?
         AND ms_event_id IS NOT NULL
         AND ms_event_id NOT IN (SELECT value FROM json_each(?))`
    )
    .run(dayStartUTC, dayEndUTC, JSON.stringify(Array.from(seenIds)));
  if (pruneRes.changes > 0) {
    console.log(`Microsoft Calendar: pruned ${pruneRes.changes} stale event(s) for ${date}`);
  }

  console.log(`Microsoft Calendar: synced ${synced} events for ${date}`);
  return { synced };
}

export function isMicrosoftConnected(): boolean {
  const row = db
    .prepare("SELECT id FROM oauth_tokens WHERE provider = 'microsoft'")
    .get();
  return !!row;
}

/**
 * Returns "microsoft" if connected, null otherwise.
 */
export function preferredMicrosoftProvider(): MSProvider | null {
  return isMicrosoftConnected() ? "microsoft" : null;
}

export function getAuthUrl(): string {
  const { clientId, tenantId, redirectUri } = getConfig();
  const scopes = "Mail.ReadWrite Calendars.ReadWrite Files.Read.All Sites.Read.All OnlineMeetings.Read OnlineMeetingTranscript.Read.All OnlineMeetingAiInsight.Read.All User.Read offline_access";

  const params = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    redirect_uri: redirectUri,
    scope: scopes,
    response_mode: "query",
    // Admin-consented scopes are included automatically — no prompt=consent needed
  });

  return `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/authorize?${params}`;
}

export async function handleCallback(code: string): Promise<void> {
  const { clientId, clientSecret, tenantId, redirectUri } = getConfig();

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
    scope: "Mail.ReadWrite Calendars.ReadWrite Files.Read.All Sites.Read.All OnlineMeetings.Read User.Read offline_access",
  });

  const res = await fetch(
    `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    }
  );

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Token exchange failed: ${err}`);
  }

  const tokens = await res.json();
  const now = new Date().toISOString();
  const expiresAt = tokens.expires_in
    ? new Date(Date.now() + tokens.expires_in * 1000).toISOString()
    : null;

  const existing = db
    .prepare("SELECT id FROM oauth_tokens WHERE provider = 'microsoft'")
    .get() as { id: string } | undefined;

  if (existing) {
    db.prepare(
      `UPDATE oauth_tokens SET access_token = ?, refresh_token = COALESCE(?, refresh_token), expires_at = ?, scope = ?, tenant_id = ?, updated_at = ? WHERE provider = 'microsoft'`
    ).run(
      tokens.access_token,
      tokens.refresh_token || null,
      expiresAt,
      tokens.scope || null,
      tenantId,
      now
    );
  } else {
    db.prepare(
      `INSERT INTO oauth_tokens (id, provider, access_token, refresh_token, expires_at, scope, tenant_id, created_at, updated_at)
       VALUES (?, 'microsoft', ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      tokens.access_token,
      tokens.refresh_token || null,
      expiresAt,
      tokens.scope || null,
      tenantId,
      now,
      now
    );
  }

  console.log("Microsoft OAuth tokens stored successfully");
}

/**
 * Returns an access token from the Microsoft provider. Throws if not set up.
 */
export async function getPreferredAccessToken(): Promise<string> {
  return getAccessToken("microsoft");
}

async function getAccessToken(provider: MSProvider = "microsoft"): Promise<string> {
  const tokenRow = db
    .prepare("SELECT * FROM oauth_tokens WHERE provider = ?")
    .get(provider) as
    | {
        access_token: string;
        refresh_token: string | null;
        expires_at: string | null;
        tenant_id: string | null;
        scope: string | null;
      }
    | undefined;

  if (!tokenRow) {
    throw new Error(`Microsoft not connected — visit /auth/microsoft to authorize`);
  }

  // Check if token is expired (with 5 min buffer)
  if (tokenRow.expires_at) {
    const expiresAt = new Date(tokenRow.expires_at).getTime();
    const now = Date.now();
    if (now > expiresAt - 5 * 60 * 1000) {
      return refreshAccessToken(provider, tokenRow.refresh_token, tokenRow.tenant_id, tokenRow.scope);
    }
  }

  return tokenRow.access_token;
}

async function refreshAccessToken(
  provider: MSProvider,
  refreshToken: string | null,
  tenantId: string | null,
  storedScope: string | null = null
): Promise<string> {
  if (!refreshToken) {
    throw new Error(`No refresh token — re-authorize at /auth/microsoft`);
  }

  const { clientId, clientSecret, tenantId: configTenantId } = getConfig();
  const tenant = tenantId || configTenantId;

  // Use the scope that was originally consented — NOT DEFAULT_SCOPES.
  // If we request scopes the user hasn't consented to (e.g. Mail.ReadWrite
  // when only Mail.Read was authorized), Azure AD rejects the refresh.
  // After re-authorization with new scopes, storedScope will update.
  const refreshScope = storedScope || DEFAULT_SCOPES;

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
    scope: refreshScope,
  });

  const res = await fetch(
    `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    }
  );

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Token refresh failed (${provider}): ${err}`);
  }

  const tokens = await res.json();
  const now = new Date().toISOString();
  const expiresAt = tokens.expires_in
    ? new Date(Date.now() + tokens.expires_in * 1000).toISOString()
    : null;

  db.prepare(
    `UPDATE oauth_tokens SET access_token = ?, refresh_token = COALESCE(?, refresh_token), expires_at = ?, scope = COALESCE(?, scope), updated_at = ? WHERE provider = ?`
  ).run(
    tokens.access_token,
    tokens.refresh_token || null,
    expiresAt,
    tokens.scope || null,
    now,
    provider
  );

  console.log(`Microsoft access token refreshed (${provider})`);
  return tokens.access_token;
}

export async function graphGet(
  path: string,
  extraHeaders?: Record<string, string>,
  provider: MSProvider = "microsoft"
): Promise<any> {
  const token = await getAccessToken(provider);
  const res = await fetch(`${GRAPH_BASE}${path}`, {
    headers: { Authorization: `Bearer ${token}`, ...extraHeaders },
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Graph API error (${res.status}, ${provider}): ${err}`);
  }

  return res.json();
}

/**
 * Generic Graph request that supports POST/PATCH/DELETE. Returns parsed
 * JSON for 2xx with a body, null for empty 204s. Throws on non-2xx.
 */
export async function graphRequest(
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
  provider?: MSProvider,
  options?: { useBeta?: boolean }
): Promise<any> {
  const resolved = provider || "microsoft";
  const base = options?.useBeta ? "https://graph.microsoft.com/beta" : GRAPH_BASE;
  const token = await getAccessToken(resolved);
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(
      `Graph ${method} ${path} failed (${res.status}, ${resolved}): ${err}`
    );
  }
  if (res.status === 204) return null;
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

// ---- Email Flagging ----

/**
 * Flag an email in Outlook to indicate it's been captured as a task.
 * Uses the "followUp" flag which shows as a flag icon in Outlook.
 * Requires Mail.ReadWrite scope.
 */
async function flagEmailAsCaptured(
  provider: MSProvider,
  messageId: string
): Promise<void> {
  await graphRequest(
    "PATCH",
    `/me/messages/${encodeURIComponent(messageId)}`,
    {
      flag: {
        flagStatus: "flagged",
      },
    },
    provider
  );
  console.log(`[email-flag] Flagged message ${messageId.slice(0, 30)}...`);
}

// ---- Email Scanning ----

function getLastEmailSyncTime(): string | null {
  const row = db
    .prepare(
      "SELECT last_email_datetime FROM email_sync_log ORDER BY synced_at DESC LIMIT 1"
    )
    .get() as { last_email_datetime: string | null } | undefined;
  return row?.last_email_datetime || null;
}

function emailTaskExists(sourceUrl: string): boolean {
  const row = db
    .prepare("SELECT id FROM tasks WHERE source_url = ?")
    .get(sourceUrl);
  return !!row;
}

interface RawMessage {
  id: string;
  subject: string;
  from: string;
  to: string;
  preview: string;
  webLink: string;
  receivedAt: string;
  direction: "inbound" | "outbound";
  conversationId?: string;
}

async function fetchInboxMessages(
  provider: MSProvider,
  sinceTime: string,
  maxPages: number
): Promise<RawMessage[]> {
  const selectFields =
    "subject,from,toRecipients,bodyPreview,receivedDateTime,webLink,isRead,conversationId";
  const filterQuery = `receivedDateTime ge ${sinceTime}`;
  const out: RawMessage[] = [];

  let url = `/me/mailFolders/inbox/messages?$top=50&$orderby=receivedDateTime desc&$select=${selectFields}&$filter=${filterQuery}`;
  for (let page = 0; page < maxPages && url; page++) {
    const data = await graphGet(url, undefined, provider);
    for (const msg of data.value || []) {
      const toList = (msg.toRecipients || [])
        .map((r: { emailAddress?: { name?: string; address?: string } }) =>
          r.emailAddress?.name || r.emailAddress?.address || ""
        )
        .filter(Boolean)
        .join(", ");
      out.push({
        id: msg.id,
        subject: msg.subject || "(no subject)",
        from:
          msg.from?.emailAddress?.name ||
          msg.from?.emailAddress?.address ||
          "Unknown",
        to: toList,
        preview: msg.bodyPreview || "",
        webLink: msg.webLink || `outlook:${msg.id}`,
        receivedAt: msg.receivedDateTime,
        direction: "inbound",
        conversationId: msg.conversationId || undefined,
      });
    }
    const next = data["@odata.nextLink"];
    if (!next) break;
    url = next.replace("https://graph.microsoft.com/v1.0", "");
  }
  return out;
}

async function fetchSentMessages(
  provider: MSProvider,
  sinceTime: string,
  maxPages: number
): Promise<RawMessage[]> {
  const selectFields =
    "subject,toRecipients,bodyPreview,sentDateTime,webLink,conversationId";
  const filterQuery = `sentDateTime ge ${sinceTime}`;
  const out: RawMessage[] = [];

  let url = `/me/mailFolders/sentitems/messages?$top=50&$orderby=sentDateTime desc&$select=${selectFields}&$filter=${filterQuery}`;
  for (let page = 0; page < maxPages && url; page++) {
    try {
      const data = await graphGet(url, undefined, provider);
      for (const msg of data.value || []) {
        const toList = (msg.toRecipients || [])
          .map((r: { emailAddress?: { name?: string; address?: string } }) =>
            r.emailAddress?.name || r.emailAddress?.address || ""
          )
          .filter(Boolean)
          .join(", ");
        out.push({
          id: msg.id,
          subject: msg.subject || "(no subject)",
          from: `${getUserContext().firstName} (you)`,
          to: toList,
          preview: msg.bodyPreview || "",
          webLink: msg.webLink || `outlook:${msg.id}`,
          receivedAt: msg.sentDateTime,
          direction: "outbound",
          conversationId: msg.conversationId || undefined,
        });
      }
      const next = data["@odata.nextLink"];
      if (!next) break;
      url = next.replace("https://graph.microsoft.com/v1.0", "");
    } catch (err) {
      console.error("[email-scan] Sent-items fetch failed:", err);
      break;
    }
  }
  return out;
}

export async function scanEmails(
  provider: MSProvider = "microsoft",
  opts: { deep?: boolean } = {}
): Promise<{
  messagesScanned: number;
  tasksCreated: number;
}> {
  const lastSync = getLastEmailSyncTime();

  // Deep scan OR first-ever scan → look back 30 days. Otherwise delta since last sync.
  const thirtyDaysAgo = new Date(
    Date.now() - 30 * 24 * 60 * 60 * 1000
  ).toISOString();
  const deep = opts.deep || !lastSync;
  const sinceTime = deep
    ? thirtyDaysAgo
    : lastSync || new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();

  const maxPages = deep ? 10 : 2; // up to ~500 inbox + ~500 sent on deep scans

  console.log(
    `[email-scan] start (${provider}) deep=${deep} since=${sinceTime}`
  );

  let inbox: RawMessage[] = [];
  let sent: RawMessage[] = [];
  try {
    inbox = await fetchInboxMessages(provider, sinceTime, maxPages);
  } catch (err) {
    console.error("[email-scan] Inbox fetch failed:", err);
  }
  try {
    sent = await fetchSentMessages(provider, sinceTime, maxPages);
  } catch (err) {
    console.error("[email-scan] Sent fetch failed:", err);
  }

  const messages = [...inbox, ...sent];

  if (messages.length === 0) {
    db.prepare(
      `INSERT INTO email_sync_log (id, messages_scanned, tasks_created, last_email_datetime)
       VALUES (?, 0, 0, ?)`
    ).run(crypto.randomUUID(), sinceTime);
    console.log(`[email-scan] no messages since ${sinceTime}`);
    return { messagesScanned: 0, tasksCreated: 0 };
  }

  // Dedup against previously-seen emails (per-message URL check)
  const relevantMessages = messages.filter((m) => !emailTaskExists(m.webLink));

  let tasksCreated = 0;

  if (relevantMessages.length > 0 && process.env.ANTHROPIC_API_KEY) {
    // --- Thread-aware extraction ---
    // Group messages by conversationId so entire email threads are sent to
    // Claude as one unit. This produces consolidated tasks instead of one
    // per individual message in a back-and-forth thread.
    const threadMap = new Map<string, RawMessage[]>();
    for (const m of relevantMessages) {
      const key = m.conversationId || `single:${m.id}`;
      if (!threadMap.has(key)) threadMap.set(key, []);
      threadMap.get(key)!.push(m);
    }

    // Conversation-level dedup helper
    const conversationHasTask = (convId: string): boolean => {
      const row = db
        .prepare("SELECT id FROM tasks WHERE conversation_id = ? LIMIT 1")
        .get(convId);
      return !!row;
    };

    let threadIdx = 0;
    for (const [convKey, threadMsgs] of threadMap.entries()) {
      // Skip conversations that already produced tasks on a prior scan
      const isRealConversation = !convKey.startsWith("single:");
      if (isRealConversation && conversationHasTask(convKey)) continue;

      // Sort chronologically (oldest first) so Claude sees the conversation flow
      threadMsgs.sort(
        (a, b) =>
          new Date(a.receivedAt).getTime() - new Date(b.receivedAt).getTime()
      );

      // Cap at 15 most recent messages to stay within reasonable prompt size
      const capped = threadMsgs.slice(-15);
      const userFirstName = getUserContext().firstName;

      const isThread = capped.length > 1;
      const batchText = capped
        .map((m) => {
          if (m.direction === "outbound") {
            return `[Email FROM ${userFirstName} TO ${m.to}]\nSubject: ${m.subject}\n${m.preview}`;
          }
          return `[Email FROM ${m.from} TO ${userFirstName}]\nSubject: ${m.subject}\n${m.preview}`;
        })
        .join("\n\n---\n\n");

      // Use the most recent message for source_url / ms_message_id
      const anchorMsg = capped[capped.length - 1];
      let threadTasksCreated = 0;

      try {
        // Use "email-thread" source for multi-message conversations so
        // the extraction prompt adds the "consolidate to NET tasks" hint.
        const extracted = await extractTasks(
          batchText,
          isThread ? "email-thread" : "email"
        );

        for (const task of extracted) {
          const sourceUrl = anchorMsg?.webLink || "";
          if (sourceUrl && emailTaskExists(sourceUrl)) continue;

          const now = new Date().toISOString();
          const status = task.waiting_on ? "waiting" : "open";

          db.prepare(
            `INSERT INTO tasks (id, title, description, category, priority, status, source, source_url, ms_message_id, conversation_id, due_date, waiting_on, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, 'email', ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            crypto.randomUUID(),
            task.title,
            task.description || null,
            task.category,
            task.priority,
            status,
            sourceUrl,
            anchorMsg?.id || null,
            isRealConversation ? convKey : null,
            task.due_date || null,
            task.waiting_on || null,
            now,
            now
          );
          tasksCreated++;
          threadTasksCreated++;
        }
      } catch (err) {
        console.error("[email-scan] Claude extraction failed:", err);
      }

      // Flag processed emails in Outlook so Marcel knows they've been captured
      if (threadTasksCreated > 0 && anchorMsg?.id) {
        try {
          await flagEmailAsCaptured(provider, anchorMsg.id);
        } catch (err) {
          console.error("[email-scan] Failed to flag email:", err);
        }
      }

      // Breathe between threads so we don't stampede the Claude API.
      threadIdx++;
      if (threadIdx < threadMap.size) {
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
  }

  const latestEmailTime = messages[0]?.receivedAt || sinceTime;
  db.prepare(
    `INSERT INTO email_sync_log (id, messages_scanned, tasks_created, last_email_datetime)
     VALUES (?, ?, ?, ?)`
  ).run(crypto.randomUUID(), messages.length, tasksCreated, latestEmailTime);

  // Reconcile: close open email-sourced tasks whose underlying message
  // has been moved out of the inbox (treat archive/delete as "handled").
  let reconciled = 0;
  try {
    reconciled = await reconcileArchivedEmailTasks(provider);
  } catch (err) {
    console.error("[email-scan] reconciliation failed:", err);
  }

  console.log(
    `[email-scan] done — inbox:${inbox.length} sent:${sent.length} new:${relevantMessages.length} tasks:${tasksCreated} autoClosed:${reconciled}`
  );
  return { messagesScanned: messages.length, tasksCreated };
}

/**
 * For every open email-sourced task, check whether the source message
 * still lives in the inbox. If Graph says it's been moved (archive,
 * deleted, any other folder) we auto-complete the task — Marcel's rule:
 * archived = handled.
 *
 * For tasks created before ms_message_id existed, we first try to
 * back-fill the id via Graph $search on the subject line.
 */
async function reconcileArchivedEmailTasks(
  provider: MSProvider
): Promise<number> {
  // Inbox folder id (stable per-mailbox, cache per-call)
  let inboxId: string;
  try {
    const inbox = await graphGet(
      "/me/mailFolders/inbox?$select=id",
      undefined,
      provider
    );
    inboxId = inbox?.id;
    if (!inboxId) return 0;
  } catch (err) {
    console.error("[email-reconcile] couldn't fetch inbox id:", err);
    return 0;
  }

  const openEmailTasks = db
    .prepare(
      `SELECT id, title, source_url, ms_message_id
       FROM tasks
       WHERE source = 'email'
         AND status IN ('open','in_progress','waiting')`
    )
    .all() as Array<{
    id: string;
    title: string;
    source_url: string | null;
    ms_message_id: string | null;
  }>;

  if (openEmailTasks.length === 0) return 0;

  console.log(
    `[email-reconcile] checking ${openEmailTasks.length} open email task(s)`
  );

  let closed = 0;
  for (const task of openEmailTasks) {
    let messageId = task.ms_message_id;

    // Back-fill for tasks created before ms_message_id was stored
    if (!messageId) {
      messageId = await resolveMessageIdBySubject(task.title, provider);
      if (messageId) {
        db.prepare(
          `UPDATE tasks SET ms_message_id = ? WHERE id = ?`
        ).run(messageId, task.id);
      }
    }

    if (!messageId) {
      // Couldn't find a message — leave the task alone
      continue;
    }

    // Check where the message currently lives
    try {
      const msg = await graphGet(
        `/me/messages/${encodeURIComponent(messageId)}?$select=parentFolderId`,
        undefined,
        provider
      );
      const parent = msg?.parentFolderId;
      if (parent && parent !== inboxId) {
        const now = new Date().toISOString();
        db.prepare(
          `UPDATE tasks
           SET status = 'done',
               completed_at = ?,
               updated_at = ?,
               notes = COALESCE(notes || char(10), '') || 'Auto-closed: source email moved out of inbox'
           WHERE id = ?`
        ).run(now, now, task.id);
        closed++;
        console.log(
          `[email-reconcile] closed task "${task.title.slice(0, 60)}" (moved out of inbox)`
        );
      }
    } catch (err) {
      const errStr = err instanceof Error ? err.message : String(err);
      // Graph 404 → message deleted. Treat as handled.
      if (/404|ErrorItemNotFound|not found/i.test(errStr)) {
        const now = new Date().toISOString();
        db.prepare(
          `UPDATE tasks
           SET status = 'done',
               completed_at = ?,
               updated_at = ?,
               notes = COALESCE(notes || char(10), '') || 'Auto-closed: source email no longer exists'
           WHERE id = ?`
        ).run(now, now, task.id);
        closed++;
      } else {
        console.error(
          `[email-reconcile] lookup failed for task ${task.id}:`,
          errStr
        );
      }
    }
  }

  return closed;
}

async function resolveMessageIdBySubject(
  subject: string,
  provider: MSProvider
): Promise<string | null> {
  // Graph $search scans the whole mailbox (inbox + archive + sent), which
  // is what we want — we're trying to find the message regardless of
  // where it currently lives.
  const q = subject.replace(/"/g, '\\"').slice(0, 120);
  if (!q.trim()) return null;
  try {
    const data = await graphGet(
      `/me/messages?$search=${encodeURIComponent(`"${q}"`)}&$top=1&$select=id`,
      undefined,
      provider
    );
    return data?.value?.[0]?.id || null;
  } catch {
    return null;
  }
}

// ---- Work Calendar Sync ----

export async function syncWorkCalendar(
  provider: MSProvider = "microsoft"
): Promise<{ synced: number }> {
  console.log(`[ms-calendar] syncWorkCalendar start (provider=${provider})`);

  // Register Microsoft calendar in preferences
  db.prepare(`
    INSERT INTO calendar_preferences (calendar_id, calendar_name, provider, visible)
    VALUES ('microsoft-primary', 'Outlook Calendar', 'microsoft', 1)
    ON CONFLICT(calendar_id) DO UPDATE SET calendar_name = excluded.calendar_name
  `).run();

  // Check if user has hidden the Microsoft calendar
  const pref = db.prepare("SELECT visible FROM calendar_preferences WHERE calendar_id = 'microsoft-primary'").get() as { visible: number } | undefined;
  if (pref && pref.visible === 0) {
    console.log("[ms-calendar] skipped — calendar is hidden in preferences");
    return { synced: 0 };
  }

  // Use PT boundaries so we fetch the right "today" on UTC servers
  const { start: todayStartISO, end: todayEndISO } = getTodayBoundsPT();
  const startOfDay = new Date(todayStartISO);
  console.log(
    `[ms-calendar] fetching ${todayStartISO} → ${todayEndISO}`
  );

  let data: any;
  try {
    data = await graphGet(
      `/me/calendarView?startDateTime=${todayStartISO}&endDateTime=${todayEndISO}&$select=subject,start,end,location,webLink,organizer,attendees,bodyPreview,isAllDay,isCancelled,onlineMeeting&$orderby=start/dateTime&$top=100`,
      { Prefer: 'outlook.timezone="America/Los_Angeles"' },
      provider
    );
  } catch (err) {
    console.error("[ms-calendar] Graph request failed:", err);
    throw err;
  }

  const events = data?.value || [];
  console.log(`[ms-calendar] Graph returned ${events.length} events`);
  // Track the IDs we saw so we can prune events that were deleted in Outlook.
  const seenIds = new Set<string>();
  // Dump the first 3 raw events (truncated) so we can see exactly what Graph is sending
  for (const e of events.slice(0, 3)) {
    console.log(
      `[ms-calendar]   raw: subject=${JSON.stringify(e.subject)} isAllDay=${e.isAllDay} start=${JSON.stringify(e.start)} end=${JSON.stringify(e.end)}`
    );
  }
  let synced = 0;

  const upsertStmt = db.prepare(`
    INSERT INTO calendar_events (id, ms_event_id, provider, title, start_time, end_time, calendar_name, calendar_id, category, attendees, organizer, description, join_url, web_link, synced_at)
    VALUES (?, ?, 'microsoft', ?, ?, ?, ?, ?, 'work', ?, ?, ?, ?, ?, ?)
    ON CONFLICT(ms_event_id) DO UPDATE SET
      title = excluded.title,
      start_time = excluded.start_time,
      end_time = excluded.end_time,
      calendar_name = excluded.calendar_name,
      calendar_id = excluded.calendar_id,
      category = excluded.category,
      attendees = excluded.attendees,
      organizer = excluded.organizer,
      description = excluded.description,
      join_url = excluded.join_url,
      web_link = excluded.web_link,
      synced_at = excluded.synced_at
  `);

  for (const event of events) {
    if (!event.subject) {
      console.log(
        `[ms-calendar]   SKIP (no subject) id=${event.id} start=${JSON.stringify(event.start)} isAllDay=${event.isAllDay}`
      );
      continue;
    }
    // Skip cancelled events — they show as greyed-out in Outlook but
    // shouldn't appear on the PM dashboard.
    if (event.isCancelled) {
      console.log(`[ms-calendar]   SKIP (cancelled) "${event.subject}"`);
      if (event.id) seenIds.add(event.id); // still mark as seen so pruning doesn't re-delete
      continue;
    }

    let startTimeStr: string;
    let endTimeStr: string;

    if (event.isAllDay) {
      // All-day events: store as PT midnight boundaries in UTC
      const eventDate = event.start.dateTime?.split("T")[0] || getTodayPT();
      const [y, mo, d] = eventDate.split("-").map(Number);
      startTimeStr = new Date(Date.UTC(y, mo - 1, d, 7, 0, 0)).toISOString(); // midnight PT ≈ 7am UTC
      endTimeStr = new Date(Date.UTC(y, mo - 1, d, 7, 59, 59)).toISOString();
    } else {
      // With Prefer timezone header, Graph returns dateTime in PT (no suffix)
      // e.g. "2026-04-12T10:00:00.0000000" — convert PT to UTC for storage
      startTimeStr = ptToUTC(event.start.dateTime);
      endTimeStr = ptToUTC(event.end.dateTime);
    }

    const title = event.isAllDay ? `[All day] ${event.subject}` : event.subject;
    const eventId = event.id || crypto.randomUUID();
    if (event.id) seenIds.add(event.id);

    // Extract attendees, organizer, description
    const attendees = (event.attendees || [])
      .filter((a: { type?: string }) => a.type !== "resource")
      .map((a: { emailAddress?: { name?: string; address?: string } }) =>
        a.emailAddress?.name || a.emailAddress?.address?.split("@")[0] || ""
      )
      .filter(Boolean);
    const organizerName = event.organizer?.emailAddress?.name || event.organizer?.emailAddress?.address?.split("@")[0] || null;
    const eventDescription = event.bodyPreview || null;

    // Teams join link (onlineMeeting.joinUrl) and Outlook web link
    const joinUrl = event.onlineMeeting?.joinUrl || null;
    const webLink = event.webLink || null;

    upsertStmt.run(
      crypto.randomUUID(),
      eventId,
      title,
      startTimeStr,
      endTimeStr,
      "Outlook Calendar",
      "microsoft-primary",
      attendees.length > 0 ? JSON.stringify(attendees) : null,
      organizerName,
      eventDescription,
      joinUrl,
      webLink,
      new Date().toISOString()
    );

    console.log(
      `[ms-calendar]   upsert "${title}" start=${startTimeStr} end=${endTimeStr}`
    );
    synced++;
  }

  // Prune events deleted/cancelled in Outlook. Scoped to today's window.
  // Uses provider = 'microsoft' (not calendar_id) because older syncs
  // left calendar_id as NULL.
  const pruneRes = db
    .prepare(
      `DELETE FROM calendar_events
       WHERE provider = 'microsoft'
         AND start_time >= ?
         AND start_time < ?
         AND ms_event_id IS NOT NULL
         AND ms_event_id NOT IN (SELECT value FROM json_each(?))`
    )
    .run(
      todayStartISO,
      todayEndISO,
      JSON.stringify(Array.from(seenIds))
    );
  if (pruneRes.changes > 0) {
    console.log(
      `[ms-calendar] pruned ${pruneRes.changes} deleted event(s) from Outlook`
    );
  }

  console.log(
    `[ms-calendar] done — ${synced} events written, ${pruneRes.changes} pruned`
  );
  return { synced };
}

export function getMicrosoftSyncStatus(): {
  connected: boolean;
  lastEmailSync: string | null;
  lastCalendarSync: string | null;
  recentEmailScans: Array<{
    messages_scanned: number;
    tasks_created: number;
    synced_at: string;
  }>;
} {
  const connected = isMicrosoftConnected();

  const lastEmailSync = db
    .prepare(
      "SELECT synced_at FROM email_sync_log ORDER BY synced_at DESC LIMIT 1"
    )
    .get() as { synced_at: string } | undefined;

  const lastCalendarSync = db
    .prepare(
      "SELECT synced_at FROM calendar_events WHERE provider = 'microsoft' ORDER BY synced_at DESC LIMIT 1"
    )
    .get() as { synced_at: string } | undefined;

  const recentEmailScans = db
    .prepare(
      `SELECT messages_scanned, tasks_created, synced_at
       FROM email_sync_log ORDER BY synced_at DESC LIMIT 10`
    )
    .all() as Array<{
    messages_scanned: number;
    tasks_created: number;
    synced_at: string;
  }>;

  return {
    connected,
    lastEmailSync: lastEmailSync?.synced_at || null,
    lastCalendarSync: lastCalendarSync?.synced_at || null,
    recentEmailScans,
  };
}
