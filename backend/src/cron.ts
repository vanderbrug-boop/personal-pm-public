import cron from "node-cron";
import {
  isGoogleConnected,
  syncCalendar,
} from "./integrations/google-calendar.js";
import {
  isSlackConnected,
  scanSlackMessages,
} from "./integrations/slack.js";

export function startCronJobs() {
  // Sync Google Calendar every 15 minutes
  cron.schedule("*/15 * * * *", async () => {
    if (!isGoogleConnected()) return;

    try {
      const result = await syncCalendar();
      console.log(
        `[cron] Calendar sync: ${result.synced} events from ${result.calendars} calendars`
      );
    } catch (err) {
      console.error("[cron] Calendar sync failed:", err);
    }
  });

  // Scan Slack every 30 minutes
  cron.schedule("*/30 * * * *", async () => {
    if (!isSlackConnected()) return;

    try {
      const result = await scanSlackMessages();
      console.log(
        `[cron] Slack scan: ${result.channelsScanned} channels, ${result.messagesScanned} messages, ${result.tasksCreated} new tasks`
      );
    } catch (err) {
      console.error("[cron] Slack scan failed:", err);
    }
  });

  console.log(
    "Cron jobs started (calendar: every 15 min, slack: every 30 min)"
  );
}
