# Personal PM — Product Overview

**A smart, AI-powered personal project manager for busy executives who wear many hats.**

Personal PM captures action items from Marcel's work tools (Slack, email, calendar), processes them with AI, and surfaces the right things at the right time through a mobile-first dashboard and conversational chat interface. The system does the GTD "clarify/organize/review" steps autonomously — no manual inbox processing, no weekly reviews to remember.

---

## Table of Contents

1. [Who It's For](#who-its-for)
2. [Core Philosophy](#core-philosophy)
3. [Live Features](#live-features)
4. [Blocked Features (Pending Admin Access)](#blocked-features)
5. [Planned Features (Phase 4)](#planned-features)
6. [Architecture Overview](#architecture-overview)
7. [How the AI Works](#how-the-ai-works)
8. [Feature Details](#feature-details)
9. [Deployment & Infrastructure](#deployment--infrastructure)

---

## Who It's For

Marcel wears four hats:

| Life Area | Color | Examples |
|-----------|-------|---------|
| **AcuraStem (work)** | Blue | Board prep, CEO requests, clinical trial follow-ups |
| **Home** | Amber | Tax filing, flight bookings, house maintenance |
| **Family** | Purple | Charlotte's gymnastics schedule, school projects, family events |
| **Creative** | Teal | Animated YouTube series production |

The app treats all four areas as first-class citizens. Tasks from every area appear in one unified, prioritized view.

---

## Core Philosophy

1. **The system comes to you.** Tasks are captured automatically from Slack, email, and calendar — not manually entered (though manual entry is supported).
2. **AI does the sorting.** A hybrid scoring system (deterministic formula + periodic AI curation) decides what surfaces at the top. No drag-and-drop prioritization needed.
3. **GTD without the overhead.** The app maps to GTD concepts (Next Actions, Waiting For, Someday/Maybe) but uses lightweight mobile gestures instead of folder management.
4. **Learn from behavior.** The AI observes how Marcel responds to surfaced tasks (completes quickly, snoozes repeatedly, ignores) and adjusts future recommendations accordingly.

---

## Live Features

### 1. Automatic Task Capture from Slack

**How it works:** Every 30 minutes (24/7), the system scans Marcel's Slack workspace for action items. It reads messages in monitored channels and DMs, sends them to Claude AI for extraction, and creates tasks automatically.

**What the AI extracts:**
- Action items directed at Marcel (e.g., "Marcel, can you review the Q3 budget?")
- Deadlines mentioned in messages (converted to due dates)
- Delegated items — when Marcel asks someone else to do something, it creates a "waiting" task with the person's name attached
- Sender identity — messages from the CEO (Sam Alworth) are always flagged as high priority

**Deduplication:** Each Slack message permalink is stored as a `source_url`. The same message won't create duplicate tasks on subsequent scans.

**Sender enrichment:** The system resolves Slack user IDs to display names and stores sender context (name, channel) on each task. This powers the CEO priority boost and delegation tracking.

### 2. Google Calendar Integration

**How it works:** Every 15 minutes, the system syncs today's events from Marcel's connected Google Calendar accounts.

**What it shows:** A horizontal scrollable timeline at the top of the dashboard showing today's events, color-coded by life area. Tapping an event opens the chat with a pre-filled question about that event.

**Calendar mapping:** Events are categorized by which calendar they belong to (e.g., "Belinda & Marcel" calendar = family, AcuraStem calendar = work).

### 3. Smart Task Display with Focus Scoring

Every task receives a **focus score** (0–300+) computed from five factors:

| Factor | What It Measures | Score Range |
|--------|-----------------|-------------|
| **Due date urgency** | How close or overdue the deadline is | 0–150 |
| **Priority level** | Critical / high / medium / low | 5–60 |
| **Task age** | How long undated tasks have been sitting | 0–45 |
| **Source importance** | CEO messages (+30), Slack DMs (+10), email (+5) | 0–40 |
| **Status bonus** | In-progress tasks (+10), aging delegations (+10 to +40) | -10 to +40 |

Tasks are sorted by focus score on every dashboard load. This means the most important items always float to the top without any manual sorting.

**Key scoring behaviors:**
- Overdue tasks dominate the list (100+ points just for being overdue, plus 5 per day late)
- CEO messages always score high regardless of stated priority
- "Waiting" tasks that are aging get escalating bonuses — a delegation sitting for 2+ weeks scores +40, ensuring Marcel is reminded to follow up
- Tasks without due dates slowly rise in priority as they age (1.5 points per day, capped at 45)

### 4. AI-Curated Focus List

**How it works:** Every 2 hours during waking hours (7am–9pm), and on-demand when new tasks are created, the system sends all open tasks, today's calendar, and Marcel's behavioral patterns to Claude AI. Claude returns a curated list of 3–5 tasks Marcel should focus on right now, with a one-sentence explanation.

**What the AI sees:**
- All open tasks with age, priority, due dates, source, and delegation status
- Today's calendar events
- Behavioral patterns from the last 30 days (see "Learning Loop" below)
- Current day of week and time of day

**What the AI returns:**
- **Focus list:** 3–5 task IDs, ordered by impact
- **Reasoning:** One sentence explaining the picks (e.g., "Q3 budget review is due Friday and Sam asked about it")
- **Nudge:** An optional proactive observation (e.g., "You asked Lisa for the SOC2 report 8 days ago — time to follow up?")

**Dashboard display:** The Focus section appears at the top of the task list with the AI's reasoning. Below it, "Up Next" shows remaining tasks by score, and "Waiting" shows delegated items.

### 5. Delegation Tracking & Follow-Up Nudges

**How it works:** When the AI extracts a message where Marcel asked someone else to do something, it creates a task with status "waiting" and the person's name in the `waiting_on` field.

**Escalation:** Waiting tasks get increasing priority as they age:
- 0–4 days: slightly deprioritized (the person is still working on it)
- 5+ days: starts gaining priority (+10)
- 7+ days: moderate boost (+25) — should probably nudge
- 14+ days: high boost (+40) — definitely needs follow-up

**AI nudges:** The focus curation AI is specifically instructed to watch for stale delegations and include follow-up reminders in its nudge field, mentioning the person by name and how long ago Marcel asked.

### 6. GTD-Lite Task Actions

Beyond just completing tasks, Marcel can process them with four actions accessible via swipe-left or long-press on any task card:

| Action | What It Does | GTD Equivalent |
|--------|-------------|----------------|
| **Snooze** | Hides the task until a chosen time (later today, tomorrow, next week) | Tickler file |
| **Defer** | Sets priority to low and snoozes for 30 days | Someday/Maybe |
| **Waiting On** | Sets status to "waiting" with a person's name | Waiting For |
| **Archive** | Soft-deletes the task | Trash |

**Snooze behavior:** Snoozed tasks disappear from the active view entirely. They reappear automatically when the snooze time passes. A "Snoozed" filter chip shows the count and lets Marcel peek at what's hidden.

**Interaction logging:** Every action (complete, snooze, defer, priority change) is logged for the behavioral learning loop.

### 7. Conversational Chat Interface

**How it works:** A slide-up chat panel at the bottom of the dashboard lets Marcel manage tasks in natural language. The AI agent has full context (all tasks, calendar, behavioral patterns) and can take actions.

**What Marcel can say:**
- "What should I focus on?" → AI picks the single highest-impact item with reasoning
- "Mark the Vivek thing done" → AI finds the matching task and completes it
- "Create a task to review the board deck by Friday, high priority" → Creates it
- "Show me all my work tasks" → Lists them grouped by status
- "Snooze the tax filing until next week" → Snoozes it
- "Move the YouTube script to low priority" → Updates it

**Tool use:** The chat agent has access to tools: `mark_task_done`, `update_task`, `create_task`, `get_tasks_by_category`, `snooze_task`, `defer_task`. When it uses a tool, the dashboard refreshes automatically.

**Mobile UX:** The chat panel slides up from the bottom, covering most of the screen. When collapsed, it shows the last agent message as a preview. Tapping the prompt bar or a calendar event opens it.

### 8. Manual Task Creation

A floating "+" button opens a quick-add form for manually creating tasks. Fields: title, category (work/home/family/creative), priority, due date, and notes. All optional except title and category.

### 9. Category Filtering

Filter chips below the calendar let Marcel view tasks by life area (All, AcuraStem, Home, Family, Creative, Snoozed). The "Snoozed" chip shows a count badge.

### 10. Completed Task History

A "Show completed" toggle reveals recently completed tasks below the active list, with completion timestamps.

### 11. Undo on Complete

When Marcel swipes right to complete a task, a toast appears for 5 seconds with an "Undo" button in case of accidental completion.

---

## Blocked Features

### Work Email Scanning (Microsoft Outlook)

**Status:** Code is built and deployed. Blocked on AcuraStem Azure AD admin consent for the app registration.

**What it will do once unblocked:**
- Scan Marcel's Outlook inbox every 30 minutes during work hours (8am–7pm PT, Mon–Fri)
- Extract action items from email subjects and body previews using AI
- Create tasks with email source links for reference
- Deduplicate against existing tasks using email IDs
- The AI will understand email content to assess importance — a direct request from the CEO in an email body will be treated the same as one from Slack

### Work Calendar Sync (Microsoft/Outlook)

**Status:** Code is built. Blocked on the same Azure AD admin consent.

**What it will do once unblocked:**
- Sync Marcel's work calendar alongside the family Google Calendar
- Work events appear in blue, family events in purple
- Both calendars merged into one timeline view on the dashboard
- 15-minute sync interval, same as Google Calendar

**What Marcel needs to do:** Complete the Azure app registration, grant admin consent for Mail.Read and Calendars.Read permissions, and authorize via the OAuth flow. Detailed steps are in the project documentation.

---

## Planned Features (Phase 4)

### Morning Briefing

A daily digest generated at 6:30 AM PT summarizing:
- Today's calendar at a glance
- Top 3 priority tasks with AI reasoning
- Overdue items that need attention
- Delegation follow-ups that are due
- Any scheduling conflicts detected

Delivered via push notification with a summary, expandable to full briefing in the app.

### Push Notifications

Web Push via VAPID keys for:
- Morning briefing delivery
- Overdue task alerts
- Delegation follow-up reminders (when a waiting task passes the follow-up threshold)
- Calendar conflict warnings

### Weekly Review Auto-Draft

An AI-generated weekly review that Marcel can approve/adjust:
- Tasks completed this week (by category)
- Tasks that aged without action
- Delegation status report
- Upcoming deadlines for next week
- Suggested priority adjustments

### Smart Scheduling Suggestions

When Marcel has calendar gaps and high-priority tasks, the AI could suggest blocking time for focused work on specific tasks.

---

## Architecture Overview

```
Frontend (Next.js PWA on Vercel)
        │
        │ REST API
        ▼
Backend (Node.js + Hono on Railway)
   ├── SQLite database (persistent volume)
   ├── Claude AI (Anthropic API — Sonnet 4)
   ├── Cron jobs (Slack scan, calendar sync, AI curation)
   └── OAuth connections
        ├── Google (Calendar)
        ├── Microsoft (Email + Calendar) [blocked]
        └── Slack (Message scanning)
```

**Frontend:** Next.js with App Router, TypeScript, Tailwind CSS. Installable as a PWA on iPhone/iPad. Mobile-first design at 390px (iPhone 15) as primary viewport. Light and dark mode support.

**Backend:** Hono web framework on Node.js. SQLite via better-sqlite3 for zero-config persistence. Deployed on Railway with auto-deploy from git push.

**AI:** All AI calls use Claude Sonnet 4 via the Anthropic SDK. Three AI touchpoints: task extraction (on scan), focus curation (periodic), and chat agent (on demand).

---

## How the AI Works

### Task Extraction

When raw text arrives from Slack (or soon, email), it's sent to Claude with a detailed system prompt about Marcel's life context. Claude identifies action items, assigns categories, priorities, due dates, and delegation status. The AI knows:
- Marcel is CSO of AcuraStem (biotech/ALS therapeutics)
- Charlotte is his 11-year-old daughter in 5th grade
- Belinda is his wife; they share a family calendar
- Sam Alworth is the CEO — his requests are always high priority
- Messages FROM Marcel to others = delegation (creates "waiting" tasks)

### Focus Curation

A separate AI call every 2 hours analyzes all open tasks holistically. Unlike the deterministic scoring, the AI can make judgment calls:
- "The board meeting is in 3 days and Marcel hasn't started the deck — that should be #1"
- "It's Saturday evening — don't surface work tasks"
- "Marcel asked Lisa for the report 10 days ago and hasn't heard back — time to follow up"

### Learning Loop

The system tracks Marcel's behavior without any machine learning:

1. **Every action is logged:** completions, snoozes, deferrals, priority changes — all stored in `task_interactions` with timestamps
2. **Patterns are computed:** Average completion time by category, snooze frequency, ignored task count, CEO response time
3. **Patterns feed the AI:** The curation prompt includes a behavioral summary like:
   - "Completes work/critical tasks within 4 hours on average"
   - "Snoozes home tasks 2.3x before completing"
   - "Has 6 tasks open for >14 days without action"
   - "Responds to CEO tasks within 1 hour"
4. **AI adjusts:** Claude uses these patterns to make better ranking decisions. If Marcel consistently ignores certain task types, they get deprioritized (but still surface occasionally with a nudge).

After 2 weeks of use, the curation becomes personalized to Marcel's actual behavior — no model training required.

### Chat Agent

The chat agent has the same context as the curation AI, plus conversational history. It can take actions (complete, create, update, snooze, defer tasks) via Anthropic's tool use API. The interaction feels like texting a capable assistant who has full visibility into Marcel's task list and calendar.

---

## Feature Details

### Cron Schedule

| Job | Frequency | Hours | Purpose |
|-----|-----------|-------|---------|
| Slack scan | Every 30 min | 24/7 | Capture action items from Slack |
| Google Calendar sync | Every 15 min | 24/7 | Keep family calendar current |
| Microsoft Calendar sync | Every 15 min | 24/7 | Keep work calendar current (when unblocked) |
| Email scan | Every 30 min | 8am–7pm PT, Mon–Fri | Capture action items from email (when unblocked) |
| AI focus curation | Every 2 hours | 7am–9pm PT | Refresh the curated focus list |

### API Cost Estimate

All AI calls use Claude Sonnet 4:
- **Task extraction:** ~48 calls/day (Slack every 30 min) — light token usage per call
- **Focus curation:** ~8 calls/day (every 2 hours + on-demand triggers) — moderate token usage
- **Chat:** Variable, depends on Marcel's usage — typically 5–20 calls/day
- **Estimated monthly cost:** ~$5–15/month at current usage patterns

### Database Tables

| Table | Purpose |
|-------|---------|
| `tasks` | All tasks with full metadata, scores, snooze state |
| `calendar_events` | Merged Google + Microsoft calendar events |
| `chat_messages` | Conversational history with the AI agent |
| `briefings` | Cached AI focus curation results |
| `task_interactions` | Behavioral signal log for learning |
| `oauth_tokens` | Google and Microsoft OAuth credentials |
| `slack_sync_log` | Slack scan history and deduplication |
| `email_sync_log` | Email scan history (when active) |

---

## Deployment & Infrastructure

| Component | Platform | Auto-Deploy | URL |
|-----------|----------|-------------|-----|
| Frontend | Vercel | Yes (git push) | Custom domain via Vercel |
| Backend | Railway | Yes (git push) | Railway-provided URL |
| Database | Railway (SQLite on persistent volume) | N/A | Local to backend |

**No external database service needed.** SQLite runs embedded in the backend process with a persistent volume on Railway.

**Environment variables** are managed in Railway's dashboard (backend) and Vercel's dashboard (frontend). Sensitive credentials (API keys, OAuth secrets) never touch the git repository.

---

## Potential Future Features (For PM Discussion)

These are not planned but could be valuable additions:

- **Task dependencies:** "Don't show Task B until Task A is done"
- **Recurring tasks:** "Every Monday: review weekly metrics"
- **Team visibility:** Share a read-only view of Marcel's commitments with his EA or direct reports
- **Email reply drafting:** AI drafts responses to emails that created tasks
- **Meeting prep:** Before a calendar event, surface related tasks and context
- **Voice input:** "Hey PM, remind me to call the contractor tomorrow" via device microphone
- **Slack bot integration:** Instead of just reading Slack, respond in-thread when a task is created ("Got it — added to Marcel's list")
- **Multi-user support:** Extend to other executives at AcuraStem
- **Task templates:** Repeatable checklists for common workflows (board meeting prep, quarterly review)
- **Time tracking:** How long Marcel spends on each life area per week
- **Integration with project management tools:** Sync with Asana/Jira for AcuraStem project tasks
