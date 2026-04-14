import db from "../db.js";
import { extractTasks } from "../agent.js";

const GRAPH_BASE = "https://graph.microsoft.com/v1.0";
const PROVIDER = "microsoft_personal";

function getConfig() {
  const clientId = process.env.ONENOTE_CLIENT_ID;
  const clientSecret = process.env.ONENOTE_CLIENT_SECRET;
  const redirectUri =
    process.env.ONENOTE_REDIRECT_URI ||
    "http://localhost:3001/auth/onenote/callback";
  const notebookName = process.env.ONENOTE_NOTEBOOK_NAME || "GTD";

  if (!clientId || !clientSecret) {
    throw new Error("ONENOTE_CLIENT_ID and ONENOTE_CLIENT_SECRET must be set");
  }

  // Comma-separated list of section names to scan (empty = all sections)
  const sectionsFilter = process.env.ONENOTE_SECTIONS
    ? process.env.ONENOTE_SECTIONS.split(",").map((s) => s.trim().toLowerCase())
    : [];

  return { clientId, clientSecret, redirectUri, notebookName, sectionsFilter };
}

export function isOneNoteConnected(): boolean {
  const row = db
    .prepare(`SELECT id FROM oauth_tokens WHERE provider = '${PROVIDER}'`)
    .get();
  return !!row;
}

export function getOneNoteAuthUrl(): string {
  const { clientId, redirectUri } = getConfig();
  const scopes = "Notes.Read User.Read offline_access";

  const params = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    redirect_uri: redirectUri,
    scope: scopes,
    response_mode: "query",
  });

  return `https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize?${params}`;
}

export async function handleOneNoteCallback(code: string): Promise<void> {
  const { clientId, clientSecret, redirectUri } = getConfig();

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
    scope: "Notes.Read User.Read offline_access",
  });

  const res = await fetch(
    "https://login.microsoftonline.com/consumers/oauth2/v2.0/token",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    }
  );

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`OneNote token exchange failed: ${err}`);
  }

  const tokens = await res.json();
  const now = new Date().toISOString();
  const expiresAt = tokens.expires_in
    ? new Date(Date.now() + tokens.expires_in * 1000).toISOString()
    : null;

  const existing = db
    .prepare(`SELECT id FROM oauth_tokens WHERE provider = '${PROVIDER}'`)
    .get() as { id: string } | undefined;

  if (existing) {
    db.prepare(
      `UPDATE oauth_tokens SET access_token = ?, refresh_token = COALESCE(?, refresh_token), expires_at = ?, scope = ?, tenant_id = ?, updated_at = ? WHERE provider = '${PROVIDER}'`
    ).run(
      tokens.access_token,
      tokens.refresh_token || null,
      expiresAt,
      tokens.scope || null,
      "consumers",
      now
    );
  } else {
    db.prepare(
      `INSERT INTO oauth_tokens (id, provider, access_token, refresh_token, expires_at, scope, tenant_id, created_at, updated_at)
       VALUES (?, '${PROVIDER}', ?, ?, ?, ?, 'consumers', ?, ?)`
    ).run(
      crypto.randomUUID(),
      tokens.access_token,
      tokens.refresh_token || null,
      expiresAt,
      tokens.scope || null,
      now,
      now
    );
  }

  console.log("OneNote OAuth tokens stored successfully");
}

// ---- Token Management ----

async function getAccessToken(): Promise<string> {
  const tokenRow = db
    .prepare(`SELECT * FROM oauth_tokens WHERE provider = '${PROVIDER}'`)
    .get() as
    | {
        access_token: string;
        refresh_token: string | null;
        expires_at: string | null;
      }
    | undefined;

  if (!tokenRow) {
    throw new Error("OneNote not connected — visit /auth/onenote to authorize");
  }

  // Check if token is expired (with 5 min buffer)
  if (tokenRow.expires_at) {
    const expiresAt = new Date(tokenRow.expires_at).getTime();
    const now = Date.now();
    if (now > expiresAt - 5 * 60 * 1000) {
      return refreshAccessToken(tokenRow.refresh_token);
    }
  }

  return tokenRow.access_token;
}

async function refreshAccessToken(
  refreshToken: string | null
): Promise<string> {
  if (!refreshToken) {
    throw new Error("No OneNote refresh token — re-authorize at /auth/onenote");
  }

  const { clientId, clientSecret } = getConfig();

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
    scope: "Notes.Read User.Read offline_access",
  });

  const res = await fetch(
    "https://login.microsoftonline.com/consumers/oauth2/v2.0/token",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    }
  );

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`OneNote token refresh failed: ${err}`);
  }

  const tokens = await res.json();
  const now = new Date().toISOString();
  const expiresAt = tokens.expires_in
    ? new Date(Date.now() + tokens.expires_in * 1000).toISOString()
    : null;

  db.prepare(
    `UPDATE oauth_tokens SET access_token = ?, refresh_token = COALESCE(?, refresh_token), expires_at = ?, updated_at = ? WHERE provider = '${PROVIDER}'`
  ).run(tokens.access_token, tokens.refresh_token || null, expiresAt, now);

  console.log("OneNote access token refreshed");
  return tokens.access_token;
}

// ---- Graph API Helpers ----

async function graphGet(path: string): Promise<any> {
  const token = await getAccessToken();
  const res = await fetch(`${GRAPH_BASE}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`OneNote Graph API error (${res.status}): ${err}`);
  }

  return res.json();
}

async function graphGetHtml(path: string): Promise<string> {
  const token = await getAccessToken();
  const res = await fetch(`${GRAPH_BASE}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`OneNote Graph API error (${res.status}): ${err}`);
  }

  return res.text();
}

// ---- OneNote API ----

interface Notebook {
  id: string;
  displayName: string;
}

interface Section {
  id: string;
  displayName: string;
}

interface Page {
  id: string;
  title: string;
  createdDateTime: string;
  lastModifiedDateTime: string;
  links?: {
    oneNoteClientUrl?: { href?: string };
    oneNoteWebUrl?: { href?: string };
  };
}

async function listNotebooks(): Promise<Notebook[]> {
  const data = await graphGet("/me/onenote/notebooks?$select=id,displayName");
  return data.value || [];
}

async function getNotebookSections(notebookId: string): Promise<Section[]> {
  const data = await graphGet(
    `/me/onenote/notebooks/${notebookId}/sections?$select=id,displayName`
  );
  return data.value || [];
}

async function getSectionPages(sectionId: string): Promise<Page[]> {
  const data = await graphGet(
    `/me/onenote/sections/${sectionId}/pages?$select=id,title,createdDateTime,lastModifiedDateTime,links&$orderby=lastModifiedDateTime desc&$top=50`
  );
  return data.value || [];
}

async function getPageContent(pageId: string): Promise<string> {
  return graphGetHtml(`/me/onenote/pages/${pageId}/content`);
}

// ---- HTML Processing ----

function stripHtmlToText(html: string): string {
  // Extract to-do items specifically (OneNote checkboxes)
  const todoItems: string[] = [];
  const todoRegex = /data-tag="to-do"[^>]*>([^<]*(?:<(?!\/)[^>]*>[^<]*)*)/gi;
  const completedRegex =
    /data-tag="to-do:completed"[^>]*>([^<]*(?:<(?!\/)[^>]*>[^<]*)*)/gi;

  let match;
  while ((match = todoRegex.exec(html)) !== null) {
    const text = match[1].replace(/<[^>]*>/g, "").trim();
    if (text) todoItems.push(`[ ] ${text}`);
  }
  while ((match = completedRegex.exec(html)) !== null) {
    const text = match[1].replace(/<[^>]*>/g, "").trim();
    if (text) todoItems.push(`[x] ${text}`);
  }

  // General text extraction
  const text = html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<\/div>/gi, "\n")
    .replace(/<\/li>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

  if (todoItems.length > 0) {
    return `TO-DO ITEMS:\n${todoItems.join("\n")}\n\nFULL PAGE TEXT:\n${text}`;
  }

  return text;
}

// ---- Scanning ----

function hasPageBeenScanned(pageId: string, lastModified: string): boolean {
  const row = db
    .prepare(
      "SELECT id FROM onenote_sync_log WHERE page_id = ? AND last_modified >= ?"
    )
    .get(pageId, lastModified);
  return !!row;
}

function taskExistsForPage(pageId: string): boolean {
  // Match either the new (ms_message_id) or legacy (onenote://<id>) form.
  const row = db
    .prepare(
      `SELECT id FROM tasks
       WHERE source = 'onenote'
         AND (ms_message_id = ? OR source_url = ?)`
    )
    .get(pageId, `onenote://${pageId}`);
  return !!row;
}

function updateTaskCreatedAtForPage(pageId: string, createdAt: string): void {
  const row = db
    .prepare(
      `SELECT id, created_at FROM tasks
       WHERE source = 'onenote'
         AND (ms_message_id = ? OR source_url = ?)`
    )
    .get(pageId, `onenote://${pageId}`) as
    | { id: string; created_at: string }
    | undefined;
  if (!row) return;
  if (createdAt < row.created_at) {
    db.prepare("UPDATE tasks SET created_at = ? WHERE id = ?").run(createdAt, row.id);
    console.log(`OneNote: updated created_at for task ${row.id} to ${createdAt}`);
  }
}

function ensureTaskIsWaitingForPage(pageId: string, waitingOn: string): boolean {
  const row = db
    .prepare(
      `SELECT id, status FROM tasks
       WHERE source = 'onenote'
         AND (ms_message_id = ? OR source_url = ?)`
    )
    .get(pageId, `onenote://${pageId}`) as
    | { id: string; status: string }
    | undefined;
  if (!row) return false;
  // Respect user decisions: never resurrect tasks that Marcel has
  // explicitly archived or marked done. Only flip open → waiting.
  if (row.status === "archived" || row.status === "done") return true;
  if (row.status !== "waiting") {
    db.prepare(
      "UPDATE tasks SET status = 'waiting', waiting_on = COALESCE(waiting_on, ?), updated_at = ? WHERE id = ?"
    ).run(waitingOn, new Date().toISOString(), row.id);
    console.log(`OneNote: updated task ${row.id} to waiting status`);
  }
  return true;
}

export async function scanOneNoteForTasks(): Promise<{
  pagesScanned: number;
  tasksCreated: number;
}> {
  const { notebookName, sectionsFilter } = getConfig();

  // Find the target notebook
  const notebooks = await listNotebooks();
  const targetNotebook = notebooks.find(
    (n) => n.displayName.toLowerCase() === notebookName.toLowerCase()
  );

  if (!targetNotebook) {
    console.log(
      `OneNote scan: notebook "${notebookName}" not found. Available: ${notebooks.map((n) => n.displayName).join(", ")}`
    );
    return { pagesScanned: 0, tasksCreated: 0 };
  }

  // Get all sections, then filter to only the ones we want
  const allSections = await getNotebookSections(targetNotebook.id);
  const sections =
    sectionsFilter.length > 0
      ? allSections.filter((s) =>
          sectionsFilter.includes(s.displayName.toLowerCase())
        )
      : allSections;

  if (sectionsFilter.length > 0) {
    console.log(
      `OneNote scan: filtering to ${sections.length} sections: ${sections.map((s) => s.displayName).join(", ")}`
    );
  }

  let totalPagesScanned = 0;
  let totalTasksCreated = 0;

  // Sections where the page TITLE itself is the task (GTD convention).
  // For these, we create a task from the title regardless of body content.
  const ACTION_SECTION_KEYWORDS = ["next action", "next step", "quick note", "project"];

  for (const section of sections) {
    const sectionLower = section.displayName.toLowerCase();
    const isWaitingForSection = sectionLower === "waiting for";
    const isActionSection = ACTION_SECTION_KEYWORDS.some((k) =>
      sectionLower.includes(k)
    );
    const pages = await getSectionPages(section.id);

    for (const page of pages) {
      // Prefer the OneNote app deep-link (onenote:https://...) over the web
      // URL. Fall back to the legacy synthetic form if Graph didn't return
      // the links block (shouldn't happen with $select=links).
      const sourceUrl =
        page.links?.oneNoteClientUrl?.href ||
        page.links?.oneNoteWebUrl?.href ||
        `onenote://${page.id}`;
      const alreadyScanned = hasPageBeenScanned(page.id, page.lastModifiedDateTime);
      const taskExists = taskExistsForPage(page.id);

      // Always fix created_at for existing tasks to use OneNote page creation date
      if (taskExists && page.createdDateTime) {
        updateTaskCreatedAtForPage(page.id, page.createdDateTime);
      }

      // Upgrade legacy tasks (source_url = "onenote://<page_id>") to the
      // real oneNoteClientUrl so the ✉️/📓 chip opens the note in OneNote.
      if (taskExists && sourceUrl.startsWith("onenote:https://")) {
        db.prepare(
          `UPDATE tasks
           SET source_url = ?
           WHERE source = 'onenote'
             AND (ms_message_id = ? OR source_url = ?)
             AND source_url LIKE 'onenote://%'`
        ).run(sourceUrl, page.id, `onenote://${page.id}`);
      }

      // For "Waiting For" and action sections: fix existing tasks + force re-scan
      // if no task was created (e.g. prior extraction returned empty for a
      // title-only page). This makes title-as-task fallback self-healing.
      if (isWaitingForSection) {
        if (taskExists) {
          ensureTaskIsWaitingForPage(page.id, "Someone");
          if (alreadyScanned) continue;
        }
        // Fall through to extraction
      } else if (isActionSection) {
        if (taskExists && alreadyScanned) continue;
        // If scanned but no task exists, fall through so the title-fallback
        // can pick it up on the next sync.
      } else if (alreadyScanned) {
        continue;
      }

      try {
        const html = await getPageContent(page.id);
        const text = stripHtmlToText(html);

        // For non-action sections with effectively empty bodies, skip.
        // For action sections (Next Actions, Projects, Quick Notes), the title
        // itself is the task — always process.
        if (text.length < 20 && !isActionSection && !isWaitingForSection) {
          db.prepare(
            `INSERT OR REPLACE INTO onenote_sync_log (id, page_id, page_title, last_modified, tasks_created)
             VALUES (?, ?, ?, ?, 0)`
          ).run(
            crypto.randomUUID(),
            page.id,
            page.title,
            page.lastModifiedDateTime
          );
          continue;
        }

        const batchText = `[OneNote page: "${page.title}" in section "${section.displayName}"]\n${text}`;

        let tasksCreated = 0;

        if (process.env.ANTHROPIC_API_KEY) {
          try {
            // For action sections, the page title IS the task. Instruct Claude
            // to treat the title as the action item if the body doesn't add one.
            const extracted = await extractTasks(
              isActionSection
                ? `${batchText}\n\nNOTE: This page is from a GTD "${section.displayName}" section where the page title itself describes a concrete action Marcel must take. Always return at least one task using the page title as the action (refined into imperative form), even if the body is empty or just context. Infer category from the section name ("- AS" = work, "- Home" = home).`
                : batchText,
              "onenote"
            );

            for (const task of extracted) {
              // If a task already exists for this page, update it if needed
              if (taskExistsForPage(page.id)) {
                if (isWaitingForSection) {
                  ensureTaskIsWaitingForPage(
                    page.id,
                    task.waiting_on || "Someone"
                  );
                }
                continue;
              }

              const now = new Date().toISOString();
              const waitingOn = isWaitingForSection
                ? task.waiting_on || "Someone"
                : task.waiting_on || null;
              const status =
                isWaitingForSection || task.waiting_on ? "waiting" : "open";

              // Use the OneNote page's creation date so task age reflects
              // when the note was originally created, not when it was scanned
              const createdAt = page.createdDateTime || now;

              db.prepare(
                `INSERT INTO tasks (id, title, description, category, priority, status, source, source_url, ms_message_id, due_date, waiting_on, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, 'onenote', ?, ?, ?, ?, ?, ?)`
              ).run(
                crypto.randomUUID(),
                task.title,
                task.description || null,
                task.category,
                task.priority,
                status,
                sourceUrl,
                page.id,
                task.due_date || null,
                waitingOn,
                createdAt,
                now
              );
              tasksCreated++;
            }
          } catch (err) {
            console.error(
              `Claude extraction failed for OneNote page "${page.title}":`,
              err
            );
          }
        }

        // Safety net: for action sections, if no task was created (extraction
        // failed, returned empty, or API key missing), create a task directly
        // from the page title so items never disappear silently.
        if (
          tasksCreated === 0 &&
          (isActionSection || isWaitingForSection) &&
          !taskExistsForPage(page.id) &&
          page.title &&
          page.title.trim().length > 2
        ) {
          const category: "work" | "home" | "family" | "creative" =
            sectionLower.includes("- as")
              ? "work"
              : sectionLower.includes("- home")
              ? "home"
              : "work";
          const now = new Date().toISOString();
          const createdAt = page.createdDateTime || now;
          const status = isWaitingForSection ? "waiting" : "open";
          const waitingOn = isWaitingForSection ? "Someone" : null;

          db.prepare(
            `INSERT INTO tasks (id, title, description, category, priority, status, source, source_url, ms_message_id, due_date, waiting_on, created_at, updated_at)
             VALUES (?, ?, ?, ?, 'medium', ?, 'onenote', ?, ?, NULL, ?, ?, ?)`
          ).run(
            crypto.randomUUID(),
            page.title.trim(),
            text.length > 20 ? text.slice(0, 300) : null,
            category,
            status,
            sourceUrl,
            page.id,
            waitingOn,
            createdAt,
            now
          );
          tasksCreated++;
          console.log(
            `OneNote title-fallback: created task from title "${page.title}" in section "${section.displayName}"`
          );
        }

        // Log the scan
        db.prepare(
          `INSERT INTO onenote_sync_log (id, page_id, page_title, last_modified, tasks_created)
           VALUES (?, ?, ?, ?, ?)`
        ).run(
          crypto.randomUUID(),
          page.id,
          page.title,
          page.lastModifiedDateTime,
          tasksCreated
        );

        totalPagesScanned++;
        totalTasksCreated += tasksCreated;

        // Small delay between pages to avoid rate limiting
        await new Promise((resolve) => setTimeout(resolve, 200));
      } catch (err) {
        console.error(
          `Failed to scan OneNote page "${page.title}":`,
          err
        );
      }
    }
  }

  console.log(
    `OneNote scan: ${totalPagesScanned} pages from "${notebookName}", ${totalTasksCreated} new tasks`
  );
  return { pagesScanned: totalPagesScanned, tasksCreated: totalTasksCreated };
}

// ---- Status ----

export function getOneNoteSyncStatus(): {
  connected: boolean;
  notebookName: string;
  lastSync: string | null;
  recentScans: Array<{
    page_title: string;
    tasks_created: number;
    synced_at: string;
  }>;
} {
  const connected = isOneNoteConnected();
  const notebookName = process.env.ONENOTE_NOTEBOOK_NAME || "GTD";

  const lastSync = db
    .prepare(
      "SELECT synced_at FROM onenote_sync_log ORDER BY synced_at DESC LIMIT 1"
    )
    .get() as { synced_at: string } | undefined;

  const recentScans = db
    .prepare(
      `SELECT page_title, tasks_created, synced_at
       FROM onenote_sync_log ORDER BY synced_at DESC LIMIT 10`
    )
    .all() as Array<{
    page_title: string;
    tasks_created: number;
    synced_at: string;
  }>;

  return {
    connected,
    notebookName,
    lastSync: lastSync?.synced_at || null,
    recentScans,
  };
}
