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
  syncWorkCalendar,
  scanEmails,
  preferredMicrosoftProvider,
} from "./integrations/microsoft-graph.js";
import {
  isOneNoteConnected,
  scanOneNoteForTasks,
} from "./integrations/onenote.js";
import { curateFocusList } from "./services/focus-curator.js";
import { generateMorningBriefing } from "./services/morning-briefing.js";
import { generateEveningBriefing } from "./services/evening-briefing.js";
import { checkUpcomingMeetings } from "./services/meeting-prep.js";
import { sendPushToAll, logNotification, wasNotificationSent } from "./services/push.js";
import db from "./db.js";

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
    const provider = preferredMicrosoftProvider();
    if (!provider) return;

    try {
      const result = await syncWorkCalendar(provider);
      console.log(
        `[cron] Microsoft calendar sync (${provider}): ${result.synced} events`
      );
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
      if (result.tasksCreated > 0) {
        curateFocusList().catch((err) =>
          console.error("[cron] Focus re-curation after Slack failed:", err)
        );
      }
    } catch (err) {
      console.error("[cron] Slack scan failed:", err);
    }
  });

  // Scan Outlook email every 30 minutes during work hours (8am-7pm PT, weekdays)
  cron.schedule("*/30 8-19 * * 1-5", async () => {
    const provider = preferredMicrosoftProvider();
    if (!provider) return;

    try {
      const result = await scanEmails(provider);
      console.log(
        `[cron] Email scan (${provider}): ${result.messagesScanned} messages, ${result.tasksCreated} new tasks`
      );
      if (result.tasksCreated > 0) {
        curateFocusList().catch((err) =>
          console.error("[cron] Focus re-curation after email failed:", err)
        );
      }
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
      if (result.tasksCreated > 0) {
        curateFocusList().catch((err) =>
          console.error("[cron] Focus re-curation after OneNote failed:", err)
        );
      }
    } catch (err) {
      console.error("[cron] OneNote scan failed:", err);
    }
  });

  // Curate focus list every 2 hours during waking hours (7am-10pm PT)
  // Also checks for overdue tasks and stale delegations to send push alerts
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

    // Send overdue task alerts (max 3 per cycle)
    try {
      const today = new Date().toISOString().split("T")[0];
      const overdueTasks = db
        .prepare(
          `SELECT id, title FROM tasks
           WHERE status NOT IN ('done', 'archived')
           AND due_date IS NOT NULL AND due_date < ?
           AND (snoozed_until IS NULL OR snoozed_until <= datetime('now'))
           LIMIT 5`
        )
        .all(today) as Array<{ id: string; title: string }>;

      let overdueAlertsSent = 0;
      for (const task of overdueTasks) {
        if (overdueAlertsSent >= 3) break;
        if (wasNotificationSent("overdue", task.id)) continue;

        await sendPushToAll({
          title: "Task overdue",
          body: task.title,
          url: "/",
          tag: `overdue-${task.id}`,
        });
        logNotification("overdue", task.id);
        overdueAlertsSent++;
      }
      if (overdueAlertsSent > 0) {
        console.log(`[cron] Sent ${overdueAlertsSent} overdue alerts`);
      }
    } catch (err) {
      console.error("[cron] Overdue alerts failed:", err);
    }

    // Send delegation follow-up reminders (max 2 per cycle)
    try {
      const staleDelegations = db
        .prepare(
          `SELECT id, title, waiting_on,
            CAST((julianday('now') - julianday(updated_at)) AS INTEGER) as days_waiting
           FROM tasks
           WHERE status = 'waiting' AND waiting_on IS NOT NULL
           AND (julianday('now') - julianday(updated_at)) >= 7
           ORDER BY days_waiting DESC
           LIMIT 4`
        )
        .all() as Array<{
        id: string;
        title: string;
        waiting_on: string;
        days_waiting: number;
      }>;

      let followupsSent = 0;
      for (const task of staleDelegations) {
        if (followupsSent >= 2) break;
        if (wasNotificationSent("followup", task.id)) continue;

        await sendPushToAll({
          title: "Follow up needed",
          body: `You asked ${task.waiting_on} for "${task.title}" ${task.days_waiting} days ago`,
          url: "/",
          tag: `followup-${task.id}`,
        });
        logNotification("followup", task.id);
        followupsSent++;
      }
      if (followupsSent > 0) {
        console.log(`[cron] Sent ${followupsSent} follow-up reminders`);
      }
    } catch (err) {
      console.error("[cron] Follow-up reminders failed:", err);
    }
  });

  // Morning briefing at 6:30 AM PT daily
  cron.schedule(
    "30 6 * * *",
    async () => {
      try {
        const result = await generateMorningBriefing();
        if (result) {
          console.log(`[cron] Morning briefing generated and sent`);
        }
      } catch (err) {
        console.error("[cron] Morning briefing failed:", err);
      }
    },
    { timezone: "America/Los_Angeles" }
  );

  // Evening briefing at 4:00 PM PT daily
  cron.schedule(
    "0 16 * * *",
    async () => {
      try {
        const result = await generateEveningBriefing();
        if (result) {
          console.log(`[cron] Evening briefing generated`);
        }
      } catch (err) {
        console.error("[cron] Evening briefing failed:", err);
      }
    },
    { timezone: "America/Los_Angeles" }
  );

  // Meeting prep check: every 15 min during work hours (Mon-Fri 8am-7pm PT)
  cron.schedule(
    "*/15 8-19 * * 1-5",
    async () => {
      try {
        await checkUpcomingMeetings();
      } catch (err) {
        console.error("[cron] Meeting prep check failed:", err);
      }
    },
    { timezone: "America/Los_Angeles" }
  );

  console.log(
    "Cron jobs started (google cal: 15m, ms cal: 15m, slack: 30m, email: 30m work hours, onenote: 30m, focus: 2h waking hours, morning briefing: 6:30am PT, meeting prep: 15m work hours)"
  );
}
