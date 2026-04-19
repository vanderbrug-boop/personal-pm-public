import { WebClient } from "@slack/web-api";
import db from "../db.js";
import { extractTasks } from "../agent.js";
import { getUserContext } from "../config/user-context.js";

let client: WebClient | null = null;

function getClient(): WebClient {
  if (!client) {
    // Prefer user token (xoxp-) — has access to all of Marcel's conversations
    // Falls back to bot token (xoxb-) if that's what's configured
    const token = process.env.SLACK_USER_TOKEN || process.env.SLACK_BOT_TOKEN;
    if (!token) {
      throw new Error("SLACK_USER_TOKEN (or SLACK_BOT_TOKEN) is not set");
    }
    client = new WebClient(token);
  }
  return client;
}

export function isSlackConnected(): boolean {
  return !!(process.env.SLACK_USER_TOKEN || process.env.SLACK_BOT_TOKEN);
}

interface SlackMessage {
  text: string;
  user?: string;
  ts: string;
  channel: string;
  permalink?: string;
  senderName?: string;
  thread_ts?: string;
}

// Get Marcel's Slack user ID by looking up the bot's auth info,
// then scanning for messages mentioning him or sent as DMs
let marcelUserId: string | null = null;

async function getMarcelUserId(): Promise<string | null> {
  if (marcelUserId) return marcelUserId;

  const slack = getClient();

  // The bot token's auth.test tells us the bot's own ID, not the user's.
  // We need the user's own Slack ID to filter messages that mention them.
  // Prefer SLACK_USER_ID env var; fall back to users.list name lookup.
  if (process.env.SLACK_USER_ID) {
    marcelUserId = process.env.SLACK_USER_ID;
    return marcelUserId;
  }
  // Back-compat with original env var name
  if (process.env.SLACK_MARCEL_USER_ID) {
    marcelUserId = process.env.SLACK_MARCEL_USER_ID;
    return marcelUserId;
  }

  // Search users by configured first name
  try {
    const firstNameLower = getUserContext().firstName.toLowerCase();
    const result = await slack.users.list({ limit: 200 });
    for (const member of result.members || []) {
      if (
        member.profile?.real_name?.toLowerCase().includes(firstNameLower) ||
        member.profile?.display_name?.toLowerCase().includes(firstNameLower)
      ) {
        marcelUserId = member.id || null;
        console.log(
          `Found user's Slack ID: ${marcelUserId} (${member.profile?.real_name})`
        );
        return marcelUserId;
      }
    }
  } catch (err) {
    console.error("Failed to look up user's Slack ID:", err);
  }

  return null;
}

// Cache for user display names (userId -> displayName)
const userNameCache = new Map<string, string>();

async function resolveUserName(userId: string): Promise<string | undefined> {
  if (userNameCache.has(userId)) return userNameCache.get(userId);

  const slack = getClient();
  try {
    const result = await slack.users.info({ user: userId });
    const name =
      result.user?.profile?.real_name ||
      result.user?.profile?.display_name ||
      result.user?.name;
    if (name) {
      userNameCache.set(userId, name);
      return name;
    }
  } catch {
    // Ignore lookup failures
  }
  return undefined;
}

// Get the last sync timestamp for a channel
function getLastSyncTs(channelId: string): string | null {
  const row = db
    .prepare(
      "SELECT latest_ts FROM slack_sync_log WHERE channel_id = ? ORDER BY synced_at DESC LIMIT 1"
    )
    .get(channelId) as { latest_ts: string | null } | undefined;
  return row?.latest_ts || null;
}

// Check if a task with this source_url already exists (deduplication)
function taskExistsForUrl(sourceUrl: string): boolean {
  const row = db
    .prepare("SELECT id FROM tasks WHERE source_url = ?")
    .get(sourceUrl);
  return !!row;
}

// Store a task from extraction with its Slack permalink
function storeTask(
  task: {
    title: string;
    description?: string;
    category: string;
    priority: string;
    due_date: string | null;
    waiting_on: string | null;
  },
  sourceUrl: string,
  sourceContext?: Record<string, string> | null,
  threadInfo?: { conversation_id?: string; slack_thread_ts?: string }
) {
  const now = new Date().toISOString();
  const status = task.waiting_on ? "waiting" : "open";

  db.prepare(
    `INSERT INTO tasks (id, title, description, category, priority, status, source, source_url, due_date, waiting_on, created_at, updated_at, source_context, conversation_id, slack_thread_ts)
     VALUES (?, ?, ?, ?, ?, ?, 'slack', ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    crypto.randomUUID(),
    task.title,
    task.description || null,
    task.category,
    task.priority,
    status,
    sourceUrl,
    task.due_date || null,
    task.waiting_on || null,
    now,
    now,
    sourceContext ? JSON.stringify(sourceContext) : null,
    threadInfo?.conversation_id || null,
    threadInfo?.slack_thread_ts || null
  );
}

export async function scanSlackMessages(): Promise<{
  channelsScanned: number;
  messagesScanned: number;
  tasksCreated: number;
}> {
  const slack = getClient();
  const marcelId = await getMarcelUserId();

  let totalMessages = 0;
  let totalTasks = 0;
  let channelsScanned = 0;

  // Get channels the bot is in
  const channelTypes = ["public_channel", "private_channel", "im"];
  const allChannels: Array<{ id: string; name: string; is_im: boolean }> = [];

  for (const type of channelTypes) {
    try {
      const convos = await slack.conversations.list({
        types: type,
        limit: 100,
        exclude_archived: true,
      });

      for (const ch of convos.channels || []) {
        if (ch.id) {
          allChannels.push({
            id: ch.id,
            name: ch.name || (ch.is_im ? "DM" : "unknown"),
            is_im: !!ch.is_im,
          });
        }
      }
    } catch (err) {
      console.error(`Failed to list ${type} channels:`, err);
    }
  }

  for (const channel of allChannels) {
    try {
      const lastTs = getLastSyncTs(channel.id);

      // Fetch messages since last sync (or last 2 hours if first scan)
      const oldest =
        lastTs ||
        String(Math.floor((Date.now() - 2 * 60 * 60 * 1000) / 1000));

      const history = await slack.conversations.history({
        channel: channel.id,
        oldest,
        limit: 50,
      });

      const messages = (history.messages || []).filter(
        (m) => m.type === "message" && !m.subtype && m.text && m.ts
      );

      if (messages.length === 0) continue;

      channelsScanned++;

      // Filter for messages relevant to Marcel:
      // - DMs (all messages)
      // - Messages that mention Marcel
      // - Messages from Marcel (these become "waiting" tasks)
      const relevantMessages: SlackMessage[] = [];

      const userFirstNameLower = getUserContext().firstName.toLowerCase();
      for (const msg of messages) {
        const mentionsMarcel =
          marcelId &&
          (msg.text?.includes(`<@${marcelId}>`) ||
            msg.text?.toLowerCase().includes(userFirstNameLower));
        const isFromMarcel = marcelId && msg.user === marcelId;
        const isDm = channel.is_im;

        if (isDm || mentionsMarcel || isFromMarcel) {
          // Get permalink for deduplication
          let permalink: string | undefined;
          try {
            const linkResult = await slack.chat.getPermalink({
              channel: channel.id,
              message_ts: msg.ts!,
            });
            permalink = linkResult.permalink || undefined;
          } catch {
            permalink = `slack://${channel.id}/${msg.ts}`;
          }

          // Skip if we already have a task for this message
          if (permalink && taskExistsForUrl(permalink)) continue;

          // Resolve sender name for non-Marcel messages (for context enrichment)
          let senderName: string | undefined;
          if (!isFromMarcel && msg.user) {
            senderName = await resolveUserName(msg.user);
          }

          relevantMessages.push({
            text: msg.text!,
            user: msg.user,
            ts: msg.ts!,
            channel: channel.id,
            permalink,
            senderName,
            thread_ts: (msg as { thread_ts?: string }).thread_ts || undefined,
          });
        }
      }

      if (relevantMessages.length === 0) {
        // Still log the sync even if no relevant messages
        const latestTs = messages[0]?.ts || oldest;
        db.prepare(
          `INSERT INTO slack_sync_log (id, channel_id, channel_name, oldest_ts, latest_ts, messages_scanned, tasks_created)
           VALUES (?, ?, ?, ?, ?, ?, 0)`
        ).run(
          crypto.randomUUID(),
          channel.id,
          channel.name,
          oldest,
          latestTs,
          messages.length
        );
        totalMessages += messages.length;
        continue;
      }

      // --- Thread-aware extraction ---
      // Group messages by thread so entire Slack threads are sent to Claude
      // as one unit. This produces consolidated tasks instead of one per
      // individual message in a back-and-forth conversation.
      //
      // Grouping rules:
      // 1. Messages with thread_ts share a thread key: channel:thread_ts
      // 2. Non-threaded messages from the same user within 5 minutes → grouped
      // 3. Everything else → standalone
      const CLUSTER_WINDOW_SEC = 300; // 5 minutes
      const threadGroups = new Map<string, SlackMessage[]>();

      for (const m of relevantMessages) {
        let key: string;
        if (m.thread_ts) {
          key = `${channel.id}:thread:${m.thread_ts}`;
        } else {
          // Cluster non-threaded messages by user within time windows
          const bucket = Math.floor(parseFloat(m.ts) / CLUSTER_WINDOW_SEC);
          key = `${channel.id}:${m.user || "unknown"}:${bucket}`;
        }
        if (!threadGroups.has(key)) threadGroups.set(key, []);
        threadGroups.get(key)!.push(m);
      }

      // Conversation-level dedup helper
      const conversationHasTask = (convId: string): boolean => {
        const row = db
          .prepare(
            "SELECT id FROM tasks WHERE conversation_id = ? AND source = 'slack' LIMIT 1"
          )
          .get(convId);
        return !!row;
      };

      // Extract tasks via Claude — one call per thread group
      let tasksCreated = 0;

      if (process.env.ANTHROPIC_API_KEY) {
        let groupIdx = 0;
        for (const [threadKey, groupMsgs] of threadGroups.entries()) {
          // Skip threads that already produced tasks on a prior scan
          if (conversationHasTask(threadKey)) continue;

          // Sort chronologically
          groupMsgs.sort(
            (a, b) => parseFloat(a.ts) - parseFloat(b.ts)
          );

          // Cap at 15 most recent to stay within prompt bounds
          const capped = groupMsgs.slice(-15);

          const isThread = capped.length > 1;
          const userFirstName = getUserContext().firstName;
          const batchText = capped
            .map((m) => {
              const fromMarcel = marcelId && m.user === marcelId;
              let prefix: string;
              if (fromMarcel) {
                prefix = `[Message FROM ${userFirstName}]`;
              } else if (m.senderName) {
                prefix = `[Message to ${userFirstName} from ${m.senderName} in #${channel.name}]`;
              } else {
                prefix = `[Message to ${userFirstName} in #${channel.name}]`;
              }
              return `${prefix}\n${m.text}`;
            })
            .join("\n\n---\n\n");

          // Build source context
          const firstSender = capped.find(
            (m) => m.senderName && !(marcelId && m.user === marcelId)
          );
          const batchSourceContext: Record<string, string> = {
            channel: channel.name,
          };
          if (firstSender?.senderName) {
            batchSourceContext.sender = firstSender.senderName;
          }

          try {
            const extracted = await extractTasks(
              batchText,
              isThread ? "slack-thread" : "slack"
            );

            // Use the most recent message as the anchor for source_url
            const anchorMsg = capped[capped.length - 1];
            const sourceUrl = anchorMsg?.permalink || "";

            for (const task of extracted) {
              if (sourceUrl && taskExistsForUrl(sourceUrl)) continue;

              storeTask(task, sourceUrl, batchSourceContext, {
                conversation_id: threadKey,
                slack_thread_ts: anchorMsg?.thread_ts,
              });
              tasksCreated++;
            }
          } catch (err) {
            console.error(
              `Claude extraction failed for #${channel.name} thread:`,
              err
            );
          }

          // Breathe between thread groups
          groupIdx++;
          if (groupIdx < threadGroups.size) {
            await new Promise((r) => setTimeout(r, 1500));
          }
        }
      }

      // Log sync
      const latestTs = messages[0]?.ts || oldest;
      db.prepare(
        `INSERT INTO slack_sync_log (id, channel_id, channel_name, oldest_ts, latest_ts, messages_scanned, tasks_created)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        crypto.randomUUID(),
        channel.id,
        channel.name,
        oldest,
        latestTs,
        messages.length,
        tasksCreated
      );

      totalMessages += messages.length;
      totalTasks += tasksCreated;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      // Skip channels the bot can't access (not_in_channel, etc.)
      if (
        errMsg.includes("not_in_channel") ||
        errMsg.includes("channel_not_found")
      ) {
        continue;
      }
      console.error(`Failed to scan #${channel.name}:`, err);
    }
  }

  // Always log a sync entry so "last synced" timestamp is recorded
  if (channelsScanned === 0 && allChannels.length > 0) {
    db.prepare(
      `INSERT INTO slack_sync_log (id, channel_id, channel_name, oldest_ts, latest_ts, messages_scanned, tasks_created)
       VALUES (?, '__all__', 'All channels', ?, ?, 0, 0)`
    ).run(
      crypto.randomUUID(),
      String(Math.floor((Date.now() - 2 * 60 * 60 * 1000) / 1000)),
      String(Math.floor(Date.now() / 1000))
    );
  }

  console.log(
    `Slack scan: ${channelsScanned} channels, ${totalMessages} messages, ${totalTasks} new tasks`
  );
  return {
    channelsScanned,
    messagesScanned: totalMessages,
    tasksCreated: totalTasks,
  };
}

export function getSlackSyncStatus(): {
  connected: boolean;
  lastSync: string | null;
  recentScans: Array<{
    channel_name: string;
    messages_scanned: number;
    tasks_created: number;
    synced_at: string;
  }>;
} {
  const connected = isSlackConnected();

  const lastSync = db
    .prepare(
      "SELECT synced_at FROM slack_sync_log ORDER BY synced_at DESC LIMIT 1"
    )
    .get() as { synced_at: string } | undefined;

  const recentScans = db
    .prepare(
      `SELECT channel_name, messages_scanned, tasks_created, synced_at
       FROM slack_sync_log ORDER BY synced_at DESC LIMIT 10`
    )
    .all() as Array<{
    channel_name: string;
    messages_scanned: number;
    tasks_created: number;
    synced_at: string;
  }>;

  return {
    connected,
    lastSync: lastSync?.synced_at || null,
    recentScans,
  };
}
