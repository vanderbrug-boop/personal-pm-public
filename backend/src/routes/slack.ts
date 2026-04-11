import { Hono } from "hono";
import {
  isSlackConnected,
  scanSlackMessages,
  getSlackSyncStatus,
} from "../integrations/slack.js";

const slack = new Hono();

// GET /api/integrations/slack/status
slack.get("/status", (c) => {
  const status = getSlackSyncStatus();
  return c.json(status);
});

// POST /api/integrations/slack/scan — trigger a manual scan
slack.post("/scan", async (c) => {
  if (!isSlackConnected()) {
    return c.json({ error: "Slack not connected — set SLACK_BOT_TOKEN in .env" }, 400);
  }

  try {
    const result = await scanSlackMessages();
    return c.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("Manual Slack scan failed:", err);
    return c.json({ error: message }, 500);
  }
});

export default slack;
