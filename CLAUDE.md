# Personal PM — Marcel's GTD System

## Project overview

A Progressive Web App (PWA) that acts as Marcel's personal project manager. It captures tasks from multiple sources (Slack, Outlook email, Google Calendar, Teams meetings, manual input), processes them with a Claude-powered AI agent, and surfaces the right things at the right time through a unified dashboard and conversational chat interface.

The core philosophy: **the system comes to Marcel, not the other way around.** No manual inbox processing, no weekly reviews to remember. The agent does the GTD clarify/organize/review steps autonomously and presents Marcel with opinionated, prioritized action items.

## Architecture

```
┌─────────────────────────────────────────────────┐
│  Frontend: Next.js PWA (Vercel)                 │
│  - Dashboard (unified work + home + creative)   │
│  - Chat interface (natural language task mgmt)   │
│  - Push notifications                           │
└─────────────────┬───────────────────────────────┘
                  │ REST API
┌─────────────────▼───────────────────────────────┐
│  Backend: Node.js + Hono (Railway)              │
│  - Claude API for intelligence                  │
│  - Cron: morning briefing, periodic scans       │
│  - OAuth integrations                           │
│  - SQLite task store                            │
└─────────────────────────────────────────────────┘
     │          │              │              │
  Slack    MS Graph API   Google Calendar   Claude
  API      (Email+Cal)   API (family)       API
```

## Build phases

### Phase 1: Dashboard UI + PWA shell ✅ COMPLETE
- Next.js app with App Router, PWA manifest, service worker
- Dashboard UI with mock data, color-coded life areas
- Deployed to Vercel

### Phase 2: Backend + Google Calendar + Slack ✅ COMPLETE
- Hono backend with SQLite on Railway
- Task CRUD API + Claude-powered task extraction
- Google Calendar sync (every 15 min)
- Slack scanning for action items (every 30 min, 24/7)
- Manual task creation via floating action button
- Frontend connected to real backend API
- Deployed: Vercel (frontend) + Railway (backend, auto-redeploy from git push)

### Phase 3: Outlook integration + chat interface (CURRENT)

Phase 3 has three steps. The goal is to end with: (1) work email scanned for action items, (2) work calendar merged into dashboard alongside family calendar, and (3) a chat interface where Marcel can manage tasks in natural language.

#### Step 1: Microsoft Graph integration (email + work calendar)

**How Microsoft Graph works (context for Claude Code):**
- Microsoft Graph API (https://graph.microsoft.com/v1.0/) is the single endpoint for accessing Outlook email, calendar, contacts, Teams, etc.
- Authentication uses OAuth 2.0 via Azure AD (Microsoft Entra ID). Marcel registers an app in the Azure portal, which gives a Client ID and Client Secret.
- We use the **authorization code flow with PKCE** for delegated permissions (acting as Marcel, not as an application).
- Scopes needed: `Mail.Read` (read email), `Calendars.Read` (read calendar), `User.Read` (get profile), `offline_access` (refresh tokens).
- Access tokens expire after ~1 hour. Refresh tokens last 90 days but get renewed on each use, so as long as the cron runs regularly, auth stays alive.
- **Client secrets expire** (max 2 years). Claude Code should log the expiry date on startup and warn if it's within 30 days.

**Marcel must do these steps manually:**
1. Go to https://portal.azure.com and sign in with your AcuraStem credentials
2. In the search bar at the top, type "App registrations" and click the result under "Microsoft Entra ID"
3. Click "+ New registration"
4. Fill in:
   - Name: "Personal PM"
   - Supported account types: "Accounts in this organizational directory only" (single tenant — AcuraStem only)
   - Redirect URI: Select "Web" from the dropdown, enter `http://localhost:3001/auth/microsoft/callback`
5. Click "Register". You'll land on the app's overview page.
6. Copy these two values (you'll need them for the .env file):
   - **Application (client) ID** — this is your MS_CLIENT_ID
   - **Directory (tenant) ID** — this is your MS_TENANT_ID
7. In the left sidebar, click "Certificates & secrets"
8. Click "+ New client secret"
   - Description: "Personal PM Backend"
   - Expires: Choose "24 months"
9. Click "Add". **Immediately copy the "Value" column** (not the Secret ID) — this is your MS_CLIENT_SECRET. You can never see this value again after leaving this page.
10. In the left sidebar, click "API permissions"
11. Click "+ Add a permission" → "Microsoft Graph" → "Delegated permissions"
12. Search for and check these permissions:
    - `Mail.Read`
    - `Calendars.Read`
    - `User.Read` (should already be there)
    - `offline_access` (should already be there)
13. Click "Add permissions"
14. If you see a "Grant admin consent for AcuraStem" button, click it and confirm. (If you don't see it, ask your admin to do this — but since you said you can access the portal, you likely have admin rights.)
15. Paste MS_CLIENT_ID, MS_TENANT_ID, and MS_CLIENT_SECRET into the backend `.env` file.

**Claude Code builds:**

**OAuth flow:**
- `/auth/microsoft` endpoint: redirects to `https://login.microsoftonline.com/{tenant}/oauth2/v2.0/authorize` with the right scopes
- `/auth/microsoft/callback` endpoint: exchanges the authorization code for access + refresh tokens, stores them in the oauth_tokens table (provider = 'microsoft')
- Token refresh logic: before any Graph API call, check if access token is expired; if so, use refresh token to get a new one via `https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token`
- Use the `@microsoft/microsoft-graph-client` npm package for API calls, or plain fetch with the access token in the Authorization header (plain fetch is simpler and avoids dependency bloat — Claude Code should decide)

**Email scanning:**
- A cron job that runs every 30 minutes during work hours (8am-7pm PT, Mon-Fri)
- Fetches recent emails from Marcel's inbox using: `GET /me/mailFolders/inbox/messages?$top=50&$orderby=receivedDateTime desc&$select=subject,from,bodyPreview,receivedDateTime,webLink,isRead&$filter=receivedDateTime ge {last_scan_time}`
- Only processes unread emails, or emails received since the last scan (track last scan time in a new table or reuse the pattern from slack_sync_log)
- Sends each batch of email subjects + bodyPreview to the existing `/api/tasks/extract` endpoint
- Deduplication: use the email's `webLink` or `id` as `source_url` to avoid creating duplicate tasks
- Store email scan results in a new `email_sync_log` table

**Work calendar sync:**
- Fetches today's events using: `GET /me/calendarView?startDateTime={today_start}&endDateTime={today_end}&$select=subject,start,end,location,webLink,organizer&$orderby=start/dateTime`
- Store work calendar events in the same `calendar_events` table, but with a `provider` column to distinguish Google vs Microsoft events
- All work calendar events get `category: 'work'` (blue)
- Cron: sync every 15 minutes (same schedule as Google Calendar sync)

**New/modified database tables:**
```sql
-- Add provider column to calendar_events (migration)
ALTER TABLE calendar_events ADD COLUMN provider TEXT DEFAULT 'google' CHECK (provider IN ('google', 'microsoft'));
ALTER TABLE calendar_events ADD COLUMN ms_event_id TEXT;

-- Email scan log
CREATE TABLE email_sync_log (
  id TEXT PRIMARY KEY,
  messages_scanned INTEGER DEFAULT 0,
  tasks_created INTEGER DEFAULT 0,
  last_email_datetime TEXT,
  synced_at TEXT DEFAULT (datetime('now'))
);
```

**New API endpoints:**
```
GET  /auth/microsoft                    — Start Microsoft OAuth flow
GET  /auth/microsoft/callback           — Handle OAuth callback
GET  /api/integrations/microsoft/status — Last sync times, token health
```

**Frontend changes for Step 1:**
- CalendarView component: merge Microsoft calendar events with Google calendar events, both sorted by start time. Work events show with blue indicator, family events with purple, home with amber (same as before — just more data now).
- The `/api/calendar/today` endpoint should return events from both providers, merged and sorted.

#### Step 2: Chat interface

**API endpoints:**
```
POST /api/chat                         — Send a message, get agent response
GET  /api/chat/history                 — Recent chat messages (last 50)
```

**The /api/chat endpoint is the conversational PM agent.** It receives Marcel's natural language message, plus context (current tasks, today's calendar), and returns Claude's response. Claude can also take actions: mark tasks done, change priorities, reschedule due dates, create new tasks.

**Claude Code builds:**

**Backend — chat agent:**
- The `/api/chat` endpoint:
  1. Receives `{ message: string }` from the frontend
  2. Fetches current context: open tasks (with age, priority, category), today's calendar, overdue count
  3. Builds a Claude API call with a system prompt (see below) + context + chat history (last 20 messages)
  4. Claude responds with both a natural language reply AND optional tool calls
  5. Store both the user message and assistant response in the `chat_messages` table
  6. Return the response to the frontend

**Tool use for the chat agent:**
Claude should have these tools available via the Anthropic tool_use API:

```json
[
  {
    "name": "mark_task_done",
    "description": "Mark a task as completed",
    "input_schema": {
      "type": "object",
      "properties": {
        "task_id": { "type": "string" },
        "task_title": { "type": "string", "description": "For confirmation in the response" }
      },
      "required": ["task_id"]
    }
  },
  {
    "name": "update_task",
    "description": "Update a task's priority, due date, category, or status",
    "input_schema": {
      "type": "object",
      "properties": {
        "task_id": { "type": "string" },
        "priority": { "type": "string", "enum": ["critical", "high", "medium", "low"] },
        "due_date": { "type": "string", "description": "ISO date string" },
        "category": { "type": "string", "enum": ["work", "home", "family", "creative"] },
        "status": { "type": "string", "enum": ["open", "in_progress", "waiting", "done"] }
      },
      "required": ["task_id"]
    }
  },
  {
    "name": "create_task",
    "description": "Create a new task",
    "input_schema": {
      "type": "object",
      "properties": {
        "title": { "type": "string" },
        "category": { "type": "string", "enum": ["work", "home", "family", "creative"] },
        "priority": { "type": "string", "enum": ["critical", "high", "medium", "low"] },
        "due_date": { "type": "string", "description": "ISO date string, optional" }
      },
      "required": ["title", "category"]
    }
  },
  {
    "name": "get_tasks_by_category",
    "description": "Get all open tasks for a specific life area",
    "input_schema": {
      "type": "object",
      "properties": {
        "category": { "type": "string", "enum": ["work", "home", "family", "creative"] }
      },
      "required": ["category"]
    }
  }
]
```

When Claude uses a tool, the backend executes it against the database, then calls Claude again with the tool result to get the final natural language response. This is the standard Anthropic tool_use loop.

**Frontend — chat panel:**
- The ChatPanel component (already stubbed from Phase 1) becomes active
- Positioned at the bottom of the dashboard, collapsed by default showing last agent message
- Tap to expand into a full-height chat view with message history and text input
- Messages from the agent are left-aligned (gray bubble), messages from Marcel are right-aligned (blue bubble)
- When the agent takes an action (marks task done, changes priority), the dashboard data should refresh automatically
- The text input should support sending on Enter (desktop) and have a send button (mobile)
- Show a typing indicator while waiting for the agent response

**Chat UX considerations:**
- On mobile, the expanded chat should be a slide-up panel covering most of the screen (not a full page navigation — the user should feel like they're still "in" the dashboard)
- When collapsed, show the most recent agent message as a preview line, like a notification
- If the agent took an action, show a small inline confirmation: "Done — marked 'Reply to Vivek' as complete"

#### Step 3: Deploy and update Railway

**Marcel must do these steps manually:**
1. Go to Railway dashboard → your Personal PM backend service → Variables tab
2. Add three new environment variables:
   - `MS_CLIENT_ID` (from Azure portal step 6)
   - `MS_CLIENT_SECRET` (from Azure portal step 9)
   - `MS_TENANT_ID` (from Azure portal step 6)
3. Railway will auto-redeploy from the git push
4. After deployment, go to Azure portal → App registrations → Personal PM → Authentication
5. Add a new redirect URI: `https://<your-railway-url>/auth/microsoft/callback`
6. Visit `https://<your-railway-url>/auth/microsoft` in your browser to authorize the app with your AcuraStem account
7. You'll be redirected to Microsoft login → consent screen → back to your app. After this, email scanning and work calendar sync will start automatically.

**Claude Code builds:**
- Update the Dockerfile if any new dependencies were added
- Update .env.example with the new Microsoft variables
- Verify CORS still allows the Vercel frontend URL

### Phase 4: Morning briefing + push notifications (FUTURE)
- Cron job: 6:30 AM PT morning briefing generation
- Web Push notifications via VAPID keys
- Auto-drafted weekly review for Marcel to approve/adjust
- Smart scheduling suggestions based on calendar gaps

## Design system

### Life area color coding
These match Marcel's existing calendar color conventions:
- **AcuraStem (work):** Blue
  - Background: #E6F1FB, Border: #185FA5, Text: #0C447C, Badge: #85B7EB
- **Home:** Amber/Orange
  - Background: #FAEEDA, Border: #854F0B, Text: #633806, Badge: #EF9F27
- **Family:** Purple
  - Background: #EEEDFE, Border: #534AB7, Text: #3C3489, Badge: #AFA9EC
- **Creative:** Teal (for the animated series and other projects)
  - Background: #E1F5EE, Border: #0F6E56, Text: #085041, Badge: #5DCAA5

### Priority indicators
- Overdue: Red background (#FCEBEB), red text (#A32D2D)
- Due soon (within 3 days): Amber background (#FAEEDA), amber text (#854F0B)
- On track: Teal background (#E1F5EE), teal text (#0F6E56)

### UI principles
- Mobile-first — this will primarily be used on iPhone and iPad
- Clean, flat surfaces. No gradients or shadows.
- 0.5px borders, generous whitespace
- System font stack (-apple-system, BlinkMacSystemFont, sans-serif) for native feel on Apple devices
- Dark mode support required (use CSS variables)
- Typography: 16px base, 13px secondary, 12px labels/timestamps, 11px badges
- Border radius: 8px for small elements, 12px for cards
- The dashboard should feel like a native iOS app, not a website

### Dashboard layout (top to bottom)
1. **Header**: Greeting + date + avatar
2. **Status bar**: Three metric cards (overdue / due soon / on track)
3. **Today's calendar**: Merged Google + Outlook calendar entries, color-coded
4. **Needs attention**: Agent's top picks, with age badges and source labels
5. **Add task button**: Floating action button → modal for manual task creation
6. **Chat panel**: Collapsed at bottom showing last agent message, expandable to full chat

### Responsive behavior
- Mobile (< 640px): Single column, full-width cards
- Tablet/Desktop (≥ 640px): Wider layout, max-width ~480px for content

## Tech stack

### Frontend
- Next.js 14+ (App Router), TypeScript, Tailwind CSS
- next-pwa for PWA support
- Deployed on Vercel

### Backend
- Node.js + Hono
- better-sqlite3 for SQLite
- @anthropic-ai/sdk for Claude API calls
- googleapis for Google Calendar
- @slack/web-api for Slack
- @microsoft/microsoft-graph-client (or plain fetch) for Microsoft Graph
- node-cron for scheduled jobs
- Deployed on Railway

### Environment variables (backend/.env)
```
# Required
ANTHROPIC_API_KEY=

# Google Calendar OAuth
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=http://localhost:3001/auth/google/callback

# Microsoft Graph OAuth (Phase 3)
MS_CLIENT_ID=
MS_CLIENT_SECRET=
MS_TENANT_ID=
MS_REDIRECT_URI=http://localhost:3001/auth/microsoft/callback

# Slack
SLACK_BOT_TOKEN=
SLACK_SIGNING_SECRET=

# App config
PORT=3001
FRONTEND_URL=http://localhost:3000
DATABASE_PATH=./data/pm.db
```

## Data model

```sql
CREATE TABLE tasks (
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

CREATE TABLE calendar_events (
  id TEXT PRIMARY KEY,
  google_event_id TEXT,
  ms_event_id TEXT,
  provider TEXT DEFAULT 'google' CHECK (provider IN ('google', 'microsoft')),
  title TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  calendar_name TEXT,
  calendar_id TEXT,
  category TEXT DEFAULT 'home' CHECK (category IN ('work', 'home', 'family', 'creative')),
  synced_at TEXT DEFAULT (datetime('now')),
  UNIQUE(google_event_id),
  UNIQUE(ms_event_id)
);

CREATE TABLE oauth_tokens (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL UNIQUE,
  access_token TEXT NOT NULL,
  refresh_token TEXT,
  expires_at TEXT,
  scope TEXT,
  tenant_id TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE slack_sync_log (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL,
  channel_name TEXT,
  oldest_ts TEXT,
  latest_ts TEXT,
  messages_scanned INTEGER DEFAULT 0,
  tasks_created INTEGER DEFAULT 0,
  synced_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE email_sync_log (
  id TEXT PRIMARY KEY,
  messages_scanned INTEGER DEFAULT 0,
  tasks_created INTEGER DEFAULT 0,
  last_email_datetime TEXT,
  synced_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE chat_messages (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE briefings (
  id TEXT PRIMARY KEY,
  content TEXT NOT NULL,
  generated_at TEXT DEFAULT (datetime('now')),
  acknowledged INTEGER DEFAULT 0
);
```

## Claude system prompt for task extraction

When calling Claude via /api/tasks/extract, use this system prompt:

```
You are a task extraction assistant for Marcel, a biotech executive and creative project leader. Your job is to read raw text (from Slack messages, emails, meeting notes, or free-form input) and identify action items that Marcel needs to act on.

About Marcel:
- CSO of AcuraStem, a biotech company developing ALS therapeutics
- Father of Charlotte (11 years old, 5th grade) — active in gymnastics, school projects
- Married to Belinda; they share a family Google Calendar
- Working on a creative animated YouTube series in his spare time
- Based in San Francisco

For each action item found, return a JSON array of objects with:
- title: concise action item (imperative form, e.g. "Reply to Vivek about Q2 timeline")
- description: brief context from the source text
- category: "work" | "home" | "family" | "creative"
- priority: "critical" | "high" | "medium" | "low"
- due_date: ISO date string if a deadline is mentioned or inferrable, null otherwise
- waiting_on: person's name if this is a waiting-for item, null otherwise

Priority guidelines:
- critical: blocking other people's work, external deadlines within 24 hours
- high: deadlines within a week, someone directly asked Marcel for something, kid-related school deadlines
- medium: should be done soon but no hard deadline, routine follow-ups
- low: nice to have, FYI items that might need action later

If the text contains no action items, return an empty array [].
If a message is FROM Marcel (he sent it), the action items are things he asked OTHERS to do — create them with status "waiting" and set waiting_on to the recipient.

Return ONLY valid JSON. No explanation, no markdown formatting.
```

## Claude system prompt for chat agent

When calling Claude via /api/chat, use this system prompt. Include the current task and calendar context in the user message, not in the system prompt.

```
You are Marcel's personal project manager. You help him manage his tasks, calendar, and priorities across all areas of his life. You have access to his task database and can take actions on his behalf.

Your personality:
- Direct and concise — Marcel is busy, don't waste his words
- Opinionated — when he asks what to focus on, give a clear recommendation with reasoning
- Proactive — if you notice something concerning (task aging out, overdue items, scheduling conflict), mention it
- Context-aware — you know he's CSO of AcuraStem (biotech/ALS), has a daughter Charlotte (11), wife Belinda, and is building an animated YouTube series

When Marcel asks you to do something:
- Use the available tools to take action immediately
- Confirm what you did in your response
- If the request is ambiguous (e.g. "mark the Vivek thing done" when there are multiple Vivek tasks), ask for clarification

When Marcel asks about his tasks or priorities:
- Reference specific tasks by name, with their age and priority
- If he asks "what should I do next?", pick the single highest-impact item and explain why
- Group by category (work/home/family/creative) when showing overviews

Keep responses short — 2-3 sentences for actions, a short paragraph for overviews. This is a chat, not a report.
```

## File structure

```
personal_pm/
├── CLAUDE.md
├── package.json
├── next.config.js
├── tailwind.config.ts
├── tsconfig.json
├── public/
│   ├── manifest.json
│   ├── sw.js
│   ├── icon-192.png
│   └── icon-512.png
├── src/                           # Frontend (Next.js)
│   ├── app/
│   │   ├── layout.tsx
│   │   ├── page.tsx
│   │   └── globals.css
│   ├── components/
│   │   ├── Header.tsx
│   │   ├── StatusBar.tsx
│   │   ├── CalendarView.tsx
│   │   ├── TaskList.tsx
│   │   ├── TaskCard.tsx
│   │   ├── AddTaskModal.tsx
│   │   ├── AddTaskButton.tsx
│   │   ├── ChatPanel.tsx          # Phase 3 — activated
│   │   ├── ChatMessage.tsx        # Phase 3 — activated
│   │   └── ChatInput.tsx          # Phase 3 — new
│   ├── lib/
│   │   ├── types.ts
│   │   ├── api.ts
│   │   ├── colors.ts
│   │   └── utils.ts
│   └── hooks/
│       ├── useTasks.ts
│       ├── useCalendar.ts
│       └── useChat.ts             # Phase 3 — activated
└── backend/
    ├── package.json
    ├── tsconfig.json
    ├── Dockerfile
    ├── .env
    ├── .env.example
    ├── src/
    │   ├── index.ts
    │   ├── db.ts
    │   ├── agent.ts               # Task extraction + chat agent
    │   ├── cron.ts
    │   ├── routes/
    │   │   ├── tasks.ts
    │   │   ├── calendar.ts
    │   │   ├── chat.ts            # Phase 3 — new
    │   │   └── auth.ts            # Google + Microsoft OAuth
    │   └── integrations/
    │       ├── google-calendar.ts
    │       ├── microsoft-graph.ts # Phase 3 — new
    │       └── slack.ts
    └── data/
        └── .gitkeep
```

## Notes for Claude Code

- Marcel is NOT a developer. He is technical and comfortable in a terminal, but does not write code himself. Claude Code should do as much as possible autonomously — scaffold, install, configure, write all code, and run commands directly. When Marcel needs to take an action that Claude Code cannot do (e.g. creating an account on Vercel, generating API keys, opening a URL in a browser, or approving an OAuth consent screen), explain the exact steps in plain language with specific URLs and button names.
- If something fails, diagnose and fix it — don't just show the error and ask Marcel what to do.
- Mobile-first. Test the layout at 390px width (iPhone 15) as the primary viewport.
- Use TypeScript throughout, strict mode.
- Tailwind for styling — no CSS modules or styled-components.
- Keep components small and composable.
- The backend is a separate package in the `backend/` directory with its own package.json.
- Generate UUIDs for all database primary keys using crypto.randomUUID().
- All timestamps in the database should be ISO 8601 format in UTC.
- The backend should log clearly to stdout.
- For database migrations (e.g. adding provider column to calendar_events): check if the column exists before attempting ALTER TABLE to avoid crashes on restart.
- Microsoft Graph token refresh is critical — always check token expiry before API calls, and refresh proactively. Log a warning on startup if the client secret expires within 30 days.
- The chat agent uses Anthropic's tool_use feature. Handle the tool use loop properly: send initial request → if Claude returns tool_use blocks → execute the tools → send tool results back to Claude → get final text response.

## Phase 3 launch prompt

Use this prompt to kick off Phase 3 in Claude Code:

> Build Phase 3. Start with Step 1: Microsoft Graph integration. Add the Microsoft OAuth flow (/auth/microsoft and /auth/microsoft/callback), email scanning cron (every 30 min during work hours), and work calendar sync (every 15 min). Add the provider column to calendar_events via migration. Update the /api/calendar/today endpoint to merge Google and Microsoft events. Then pause and tell me exactly what I need to do in the Azure portal to create the app registration. After I've done that and we've tested email scanning, move to Step 2: build the chat interface — backend /api/chat endpoint with tool use, and the frontend ChatPanel with the slide-up mobile UX.
