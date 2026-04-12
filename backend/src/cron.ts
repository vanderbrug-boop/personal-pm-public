import cron from "node-cron";
import {
  isGoogleConnected,
  syncCalendar,
} from "./integrations/google-calendar.js";
import {
  isSlackConnected,
  scanSlackMessages,
} from "./integrations/slack.js";
import {
  isMicrosoftConnected,
  syncWorkCalendar,
  scanEmails,
} from "./integrations/microsoft-graph.js";
import {
  isOneNoteConnected,
  scanOneNoteForTasks,
} from "./integrations/onenote.js";
import { curateFocusList } from "./services/focus-curator.js";

export function startCronJobs() {
  // Sync Google Calendar every 15 minutes
  cron.schedule("*/15 * * * *", async () => {
    if (!isGoogleConnected()) return;

    try {
      const result = await syncCalendar();
      console.log(
        `[cron] Google calendar sync: ${result.synced} events from ${result.calendars} calendars`
      );
    } catch (err) {
      console.error("[cron] Google calendar sync failed:", err);
    }
  });

  // Sync Microsoft work calendar every 15 minutes
  cron.schedule("*/15 * * * *", async () => {
    if (!isMicrosoftConnected()) return;

    try {
      const result = await syncWorkCalendar();
      console.log(`[cron] Microsoft calendar sync: ${result.synced} events`);
    } catch (err) {
      console.error("[cron] Microsoft calendar sync failed:", err);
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

  // Scan Outlook email every 30 minutes during work hours (8am-7pm PT, weekdays)
  cron.schedule("*/30 8-19 * * 1-5", async () => {
    if (!isMicrosoftConnected()) return;

    try {
      const result = await scanEmails();
      console.log(
        `[cron] Email scan: ${result.messagesScanned} messages, ${result.tasksCreated} new tasks`
      );
    } catch (err) {
      console.error("[cron] Email scan failed:", err);
    }
  });

  // Scan OneNote every 30 minutes
  cron.schedule("*/30 * * * *", async () => {
    if (!isOneNoteConnected()) return;

    try {
      const result = await scanOneNoteForTasks();
      console.log(
        `[cron] OneNote scan: ${result.pagesScanned} pages, ${result.tasksCreated} new tasks`
      );
    } catch (err) {
      console.error("[cron] OneNote scan failed:", err);
    }
  });

  // Curate focus list every 2 hours during waking hours (7am-10pm PT)
  cron.schedule("0 7,9,11,13,15,17,19,21 * * *", async () => {
    try {
      const result = await curateFocusList();
      if (result) {
        console.log(
          `[cron] Focus curation: ${result.focus_ids.length} tasks selected`
        );
      }
    } catch (err) {
      console.error("[cron] Focus curation failed:", err);
    }
  });

  console.log(
    "Cron jobs started (google cal: 15m, ms cal: 15m, slack: 30m, email: 30m work hours, onenote: 30m, focus: 2h waking hours)"
  );
}
