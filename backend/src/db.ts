import Database, { type Database as DatabaseType } from "better-sqlite3";
import path from "path";
import fs from "fs";

const dbPath = process.env.DATABASE_PATH || "./data/pm.db";

// Ensure the data directory exists
const dir = path.dirname(dbPath);
if (!fs.existsSync(dir)) {
  fs.mkdirSync(dir, { recursive: true });
}

const db: DatabaseType = new Database(dbPath);

// Enable WAL mode for better concurrent performance
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

export function initDb() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT,
      category TEXT NOT NULL CHECK (category IN ('work', 'home', 'family', 'creative')),
      priority TEXT DEFAULT 'medium' CHECK (priority IN ('critical', 'high', 'medium', 'low')),
      status TEXT DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'waiting', 'done', 'archived')),
      source TEXT NOT NULL CHECK (source IN ('slack', 'email', 'teams', 'calendar', 'manual', 'agent')),
      source_url TEXT,
      due_date TEXT,
      waiting_on TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      completed_at TEXT,
      notes TEXT
    );

    CREATE TABLE IF NOT EXISTS calendar_events (
      id TEXT PRIMARY KEY,
      google_event_id TEXT UNIQUE,
      title TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      calendar_name TEXT,
      calendar_id TEXT,
      category TEXT DEFAULT 'home' CHECK (category IN ('work', 'home', 'family', 'creative')),
      synced_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS oauth_tokens (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL UNIQUE,
      access_token TEXT NOT NULL,
      refresh_token TEXT,
      expires_at TEXT,
      scope TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS slack_sync_log (
      id TEXT PRIMARY KEY,
      channel_id TEXT NOT NULL,
      channel_name TEXT,
      oldest_ts TEXT,
      latest_ts TEXT,
      messages_scanned INTEGER DEFAULT 0,
      tasks_created INTEGER DEFAULT 0,
      synced_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS chat_messages (
      id TEXT PRIMARY KEY,
      role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
      content TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS briefings (
      id TEXT PRIMARY KEY,
      content TEXT NOT NULL,
      generated_at TEXT DEFAULT (datetime('now')),
      acknowledged INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS email_sync_log (
      id TEXT PRIMARY KEY,
      messages_scanned INTEGER DEFAULT 0,
      tasks_created INTEGER DEFAULT 0,
      last_email_datetime TEXT,
      synced_at TEXT DEFAULT (datetime('now'))
    );
  `);

  // Migrations: add columns that may not exist yet
  const columns = db
    .prepare("PRAGMA table_info(calendar_events)")
    .all() as Array<{ name: string }>;
  const colNames = columns.map((c) => c.name);

  if (!colNames.includes("attendees")) {
    db.exec(`ALTER TABLE calendar_events ADD COLUMN attendees TEXT`);
    console.log("Migration: added attendees column to calendar_events");
  }
  if (!colNames.includes("organizer")) {
    db.exec(`ALTER TABLE calendar_events ADD COLUMN organizer TEXT`);
    console.log("Migration: added organizer column to calendar_events");
  }
  if (!colNames.includes("description")) {
    db.exec(`ALTER TABLE calendar_events ADD COLUMN description TEXT`);
    console.log("Migration: added description column to calendar_events");
  }

  if (!colNames.includes("provider")) {
    db.exec(
      `ALTER TABLE calendar_events ADD COLUMN provider TEXT DEFAULT 'google' CHECK (provider IN ('google', 'microsoft'))`
    );
    console.log("Migration: added provider column to calendar_events");
  }
  if (!colNames.includes("ms_event_id")) {
    db.exec(
      `ALTER TABLE calendar_events ADD COLUMN ms_event_id TEXT`
    );
    console.log("Migration: added ms_event_id column to calendar_events");
  }
  // Always ensure the unique index exists — older DBs added the column
  // without the index, which breaks ON CONFLICT(ms_event_id) upserts.
  // Use a FULL (non-partial) unique index because SQLite requires the
  // upsert's conflict target to match exactly, and ON CONFLICT(ms_event_id)
  // won't match a partial index with a WHERE clause. SQLite allows multiple
  // NULLs in a UNIQUE column, so Google rows (which have NULL ms_event_id)
  // continue to work fine.
  db.exec(`DROP INDEX IF EXISTS idx_ms_event_id`);
  db.exec(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_ms_event_id ON calendar_events(ms_event_id)`
  );

  // Add tenant_id to oauth_tokens if not present
  const tokenCols = db
    .prepare("PRAGMA table_info(oauth_tokens)")
    .all() as Array<{ name: string }>;
  if (!tokenCols.map((c) => c.name).includes("tenant_id")) {
    db.exec(`ALTER TABLE oauth_tokens ADD COLUMN tenant_id TEXT`);
    console.log("Migration: added tenant_id column to oauth_tokens");
  }

  // Migration: add 'onenote' to tasks.source CHECK constraint
  // SQLite can't alter CHECK constraints, so we recreate the table
  const tasksSql = db
    .prepare("SELECT sql FROM sqlite_master WHERE name = 'tasks'")
    .get() as { sql: string } | undefined;
  if (tasksSql && !tasksSql.sql.includes("'onenote'")) {
    db.exec(`
      BEGIN TRANSACTION;
      CREATE TABLE tasks_new (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT,
        category TEXT NOT NULL CHECK (category IN ('work', 'home', 'family', 'creative')),
        priority TEXT DEFAULT 'medium' CHECK (priority IN ('critical', 'high', 'medium', 'low')),
        status TEXT DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'waiting', 'done', 'archived')),
        source TEXT NOT NULL CHECK (source IN ('slack', 'email', 'teams', 'calendar', 'manual', 'agent', 'onenote')),
        source_url TEXT,
        due_date TEXT,
        waiting_on TEXT,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now')),
        completed_at TEXT,
        notes TEXT
      );
      INSERT INTO tasks_new SELECT * FROM tasks;
      DROP TABLE tasks;
      ALTER TABLE tasks_new RENAME TO tasks;
      COMMIT;
    `);
    console.log("Migration: added 'onenote' to tasks.source CHECK constraint");
  }

  // Create onenote_sync_log table
  db.exec(`
    CREATE TABLE IF NOT EXISTS onenote_sync_log (
      id TEXT PRIMARY KEY,
      page_id TEXT NOT NULL,
      page_title TEXT,
      last_modified TEXT NOT NULL,
      tasks_created INTEGER DEFAULT 0,
      synced_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_onenote_page_id ON onenote_sync_log(page_id);
  `);

  // Migration: add snoozed_until and source_context columns to tasks
  const taskCols = db
    .prepare("PRAGMA table_info(tasks)")
    .all() as Array<{ name: string }>;
  const taskColNames = taskCols.map((c) => c.name);

  if (!taskColNames.includes("snoozed_until")) {
    db.exec(`ALTER TABLE tasks ADD COLUMN snoozed_until TEXT`);
    console.log("Migration: added snoozed_until column to tasks");
  }
  if (!taskColNames.includes("source_context")) {
    db.exec(`ALTER TABLE tasks ADD COLUMN source_context TEXT`);
    console.log("Migration: added source_context column to tasks");
  }
  if (!taskColNames.includes("ms_message_id")) {
    db.exec(`ALTER TABLE tasks ADD COLUMN ms_message_id TEXT`);
    db.exec(
      `CREATE INDEX IF NOT EXISTS idx_tasks_ms_message_id ON tasks(ms_message_id)`
    );
    console.log("Migration: added ms_message_id column to tasks");
  }

  if (!taskColNames.includes("conversation_id")) {
    db.exec(`ALTER TABLE tasks ADD COLUMN conversation_id TEXT`);
    db.exec(
      `CREATE INDEX IF NOT EXISTS idx_tasks_conversation_id ON tasks(conversation_id)`
    );
    console.log("Migration: added conversation_id column to tasks");
  }
  if (!taskColNames.includes("slack_thread_ts")) {
    db.exec(`ALTER TABLE tasks ADD COLUMN slack_thread_ts TEXT`);
    console.log("Migration: added slack_thread_ts column to tasks");
  }

  // One-shot backfill: populate ms_message_id for OneNote tasks whose legacy
  // source_url is the synthetic "onenote://<page_id>" form. New OneNote tasks
  // store the Graph oneNoteClientUrl in source_url and keep the page id in
  // ms_message_id for dedup.
  const legacyOneNote = db
    .prepare(
      `SELECT id, source_url FROM tasks
       WHERE source = 'onenote'
         AND ms_message_id IS NULL
         AND source_url LIKE 'onenote://%'`
    )
    .all() as Array<{ id: string; source_url: string }>;
  if (legacyOneNote.length > 0) {
    const update = db.prepare(
      `UPDATE tasks SET ms_message_id = ? WHERE id = ?`
    );
    for (const row of legacyOneNote) {
      const pageId = row.source_url.replace(/^onenote:\/\//, "");
      update.run(pageId, row.id);
    }
    console.log(
      `Migration: backfilled ms_message_id for ${legacyOneNote.length} legacy OneNote task(s)`
    );
  }

  // Create task_interactions table for behavioral learning
  db.exec(`
    CREATE TABLE IF NOT EXISTS task_interactions (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL,
      action TEXT NOT NULL,
      details TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_task_interactions_task_id ON task_interactions(task_id);
  `);

  // Push notifications tables
  db.exec(`
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id TEXT PRIMARY KEY,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notification_log (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      reference_id TEXT,
      sent_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_notification_log_ref ON notification_log(type, reference_id);
  `);

  // Migration: add type column to briefings
  const briefingCols = db
    .prepare("PRAGMA table_info(briefings)")
    .all() as Array<{ name: string }>;
  if (!briefingCols.map((c) => c.name).includes("type")) {
    db.exec(`ALTER TABLE briefings ADD COLUMN type TEXT DEFAULT 'focus'`);
    console.log("Migration: added type column to briefings");
  }

  // Calendar preferences table — which calendars to show/hide
  db.exec(`
    CREATE TABLE IF NOT EXISTS calendar_preferences (
      calendar_id TEXT PRIMARY KEY,
      calendar_name TEXT NOT NULL,
      provider TEXT NOT NULL,
      visible INTEGER DEFAULT 1,
      updated_at TEXT DEFAULT (datetime('now'))
    );
  `);

  // Migration: add join_url and web_link columns to calendar_events
  const calCols = db
    .prepare("PRAGMA table_info(calendar_events)")
    .all() as Array<{ name: string }>;
  const calColNames = calCols.map((c) => c.name);
  if (!calColNames.includes("join_url")) {
    db.exec(`ALTER TABLE calendar_events ADD COLUMN join_url TEXT`);
    console.log("Migration: added join_url column to calendar_events");
  }
  if (!calColNames.includes("web_link")) {
    db.exec(`ALTER TABLE calendar_events ADD COLUMN web_link TEXT`);
    console.log("Migration: added web_link column to calendar_events");
  }

  // Projects table — lightweight GTD project grouping
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      category TEXT NOT NULL CHECK (category IN ('work', 'home', 'family', 'creative')),
      status TEXT DEFAULT 'active' CHECK (status IN ('active', 'completed', 'archived')),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      completed_at TEXT
    );
  `);

  // Migration: add project_id column to tasks
  const taskCols2 = db
    .prepare("PRAGMA table_info(tasks)")
    .all() as Array<{ name: string }>;
  if (!taskCols2.map((c) => c.name).includes("project_id")) {
    db.exec(`ALTER TABLE tasks ADD COLUMN project_id TEXT REFERENCES projects(id)`);
    console.log("Migration: added project_id column to tasks");
  }

  console.log("Database initialized");
}

export default db;
