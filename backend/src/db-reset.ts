import db from "./db.js";

// Drop all tables and recreate
const tables = [
  "tasks",
  "calendar_events",
  "oauth_tokens",
  "slack_sync_log",
  "chat_messages",
  "briefings",
];

for (const table of tables) {
  db.exec(`DROP TABLE IF EXISTS ${table}`);
}

console.log("All tables dropped");

// Re-import and init
const { initDb } = await import("./db.js");
initDb();
console.log("Database reset complete");
process.exit(0);
