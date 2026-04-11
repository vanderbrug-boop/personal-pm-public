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
        │              │              │
   Slack API    MS Graph API   Google Calendar API
   (AcuraStem)  (Outlook/Teams)  (family calendar)
```

## Build phases

### Phase 1: Dashboard UI + PWA shell ✅ COMPLETE
- Next.js app with App Router
- PWA manifest + service worker for "Add to Home Screen"
- Dashboard UI with mock data
- Color-coded life areas (blue=work, amber=home, purple=family, teal=creative)
- Deployed to Vercel

### Phase 2: Backend + first integrations (CURRENT)

Phase 2 has four steps. The goal is to end with a dashboard showing REAL calendar data and REAL Slack-extracted tasks — not mock data.

#### Step 1: Backend service (Claude Code does all of this)
Build a Hono server with SQLite database inside the `backend/` directory of this project. Wire up CRUD API for tasks. Connect Claude API for intelligence (action item extraction, task classification). Update the Phase 1 frontend to call the real backend API instead of reading mock data.

**API endpoints to build:**
```
GET    /api/tasks                  — List tasks (filterable by category, status, priority)
POST   /api/tasks                  — Create a task manually
PATCH  /api/tasks/:id              — Update a task (status, priority, due date, etc.)
DELETE /api/tasks/:id              — Soft-delete (archive) a task
GET    /api/tasks/summary          — Status counts for the dashboard status bar
GET    /api/calendar/today         — Today's merged calendar entries
POST   /api/tasks/extract          — Send raw text to Claude, get back structured tasks
GET    /api/health                 — Health check
```

**The /api/tasks/extract endpoint is the brain.** It accepts raw text (a Slack message, an email body, meeting notes, or free-form input from Marcel) and calls Claude to:
1. Identify any action items in the text
2. For each action item, return: title, description, suggested category (work/home/family/creative), suggested priority, suggested due date (if mentioned or inferrable), who it's waiting on (if applicable)
3. Store the extracted tasks in the database

The Claude system prompt for extraction should know Marcel's context:
- He is CSO of AcuraStem (a biotech company focused on ALS therapeutics)
- He has a daughter Charlotte (11, 5th grade) with gymnastics and school activities
- He is married to Belinda; they share a family Google Calendar
- He is working on a creative animated YouTube series
- Work tasks from Slack/email that mention experiments, data, meetings, follow-ups, approvals, or deadlines are high priority
- Home tasks involving kids' school deadlines, medical appointments, or car/home maintenance are medium-high
- Creative project tasks are medium unless there's a deadline

**Frontend changes for Step 1:**
- Replace all mock data imports with fetch() calls to the backend API
- Add a manual task creation form (floating action button → modal with title, category, priority, optional due date)
- Add swipe-to-complete or tap-to-mark-done on task cards
- Status bar counts should come from /api/tasks/summary

#### Step 2: Google Calendar integration

**Marcel must do these steps manually (Claude Code cannot do them):**
1. Go to https://console.cloud.google.com
2. Click "Select a project" at the top → "New Project" → name it "Personal PM" → Create
3. Wait for it to create, then select it
4. In the left sidebar: "APIs & Services" → "Library"
5. Search "Google Calendar API" → click it → click "Enable"
6. In the left sidebar: "APIs & Services" → "Credentials"
7. Click "+ Create Credentials" → "OAuth client ID"
8. If prompted to configure consent screen: choose "External", fill in app name "Personal PM", your email for support email, and your email for developer contact. Add scope `https://www.googleapis.com/auth/calendar.readonly`. Save.
9. Back in Credentials → "+ Create Credentials" → "OAuth client ID" → Application type: "Web application"
10. Name: "Personal PM Backend"
11. Under "Authorized redirect URIs", add: `http://localhost:3001/auth/google/callback`
12. Click Create. Copy the Client ID and Client Secret.
13. Claude Code will have created a `.env` file in the backend directory. Paste the values there.

**Claude Code builds:**
- OAuth2 flow: `/auth/google` redirects to Google consent, `/auth/google/callback` handles the token exchange
- Token storage in SQLite (encrypted refresh token, access token, expiry)
- Auto-refresh of expired access tokens
- Calendar sync function: fetches today's events from ALL calendars the user has access to (Marcel shares a family Google Calendar with Belinda)
- A cron job that syncs calendar data every 15 minutes
- Each calendar event stored with: title, start_time, end_time, calendar_name, calendar_color (mapped to our category colors where possible)
- The `/api/calendar/today` endpoint returns merged, sorted events from all synced calendars
- Frontend CalendarView component updated to show real data with color-coded source indicators

**New database table:**
```sql
CREATE TABLE calendar_events (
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

CREATE TABLE oauth_tokens (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL UNIQUE,
  access_token TEXT NOT NULL,
  refresh_token TEXT,
  expires_at TEXT,
  scope TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
```

**Calendar-to-category mapping logic:**
- If the calendar name contains "AcuraStem" or "work" → category: work (blue)
- If the calendar name contains "family" or "kids" or "Charlotte" → category: family (purple)
- If the event title contains keywords like "gymnastics", "school", "pickup", "drop-off" → category: family (purple)
- Default → category: home (amber)
- Marcel can override these mappings later

#### Step 3: Slack integration

**Marcel must do these steps manually:**
1. Go to https://api.slack.com/apps
2. Click "Create New App" → "From scratch"
3. App Name: "Personal PM Bot", Workspace: select the AcuraStem workspace
4. In the left sidebar: "OAuth & Permissions"
5. Under "Bot Token Scopes", add these scopes:
   - `channels:history` (read messages in public channels)
   - `channels:read` (list channels)
   - `groups:history` (read messages in private channels you're in)
   - `groups:read` (list private channels)
   - `im:history` (read DMs)
   - `im:read` (list DMs)
   - `users:read` (get user info for names)
6. Click "Install to Workspace" at the top of the OAuth page → Allow
7. Copy the "Bot User OAuth Token" (starts with xoxb-)
8. In the left sidebar: "Basic Information" → copy the "Signing Secret"
9. Paste both values into the `.env` file

**Claude Code builds:**
- Slack API client using `@slack/web-api`
- A scan function that runs on a cron (every 30 minutes during work hours 8am-7pm PT):
  1. Fetches recent messages from channels Marcel is in
  2. Filters for messages that mention Marcel or are DMs to Marcel
  3. Sends each message batch to Claude via /api/tasks/extract
  4. Claude identifies action items and creates tasks automatically
  5. Deduplication: check if a task with the same source_url (Slack message permalink) already exists before creating
- Store the Slack message permalink as `source_url` so Marcel can click through to the original message
- A `/api/integrations/slack/status` endpoint showing last sync time and message count

**Slack action item extraction prompt guidance for Claude:**
Messages that are action items: someone asking Marcel to do something, approve something, review something, schedule something, follow up on something, make a decision about something.
Messages that are NOT action items: FYI/informational messages, social chat, automated bot messages, messages Marcel sent (those are things HE asked others to do — those go to "waiting" status with waiting_on set to the recipient).

#### Step 4: Deploy backend to Railway

**Marcel must do these steps manually:**
1. Go to https://railway.app and sign up (can use GitHub login)
2. Click "New Project" → "Deploy from GitHub repo"
3. Select the personal_pm repository
4. Railway will auto-detect the backend — set the root directory to `/backend`
5. Go to the "Variables" tab and add all the environment variables from the `.env` file:
   - ANTHROPIC_API_KEY
   - GOOGLE_CLIENT_ID
   - GOOGLE_CLIENT_SECRET
   - SLACK_BOT_TOKEN
   - SLACK_SIGNING_SECRET
   - FRONTEND_URL (your Vercel deployment URL)
6. Railway will auto-deploy. Copy the deployment URL (something like personal-pm-backend-production.up.railway.app)
7. Update the frontend's environment variable to point to this URL instead of localhost

**Claude Code builds:**
- A Dockerfile for the backend
- A `railway.toml` or `nixpacks.toml` config file
- CORS configuration that allows requests from the Vercel frontend URL
- Environment variable validation on startup (crash with clear error if required vars are missing)
- A volume mount for the SQLite database file so it persists across deployments

**Post-deployment, Marcel needs to update Google OAuth redirect URI:**
1. Go back to https://console.cloud.google.com → Credentials
2. Edit the OAuth client → add the Railway URL callback: `https://<your-railway-url>/auth/google/callback`

### Phase 3: Outlook email + chat interface (FUTURE)
- Microsoft Graph API integration (Outlook email scanning + work calendar)
- Chat panel connected to Claude agent backend
- Natural language task management ("push X to Thursday", "what's overdue at work")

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
2. **Status bar**: Three metric cards (overdue / due soon / on track) — from /api/tasks/summary
3. **Today's calendar**: Merged Google Calendar entries, color-coded by category
4. **Needs attention**: Agent's top picks, with age badges and source labels — from /api/tasks
5. **Add task button**: Floating action button → modal for manual task creation
6. **Chat panel**: Conversation with PM agent (Phase 3)

### Responsive behavior
- Mobile (< 640px): Single column, full-width cards
- Tablet/Desktop (≥ 640px): Can use wider layout but keep content max-width ~480px for readability

## Tech stack

### Frontend
- Next.js 14+ (App Router)
- TypeScript
- Tailwind CSS
- next-pwa (or @ducanh2912/next-pwa) for PWA support
- Deployed on Vercel

### Backend
- Node.js + Hono (lightweight, fast)
- better-sqlite3 for SQLite
- @anthropic-ai/sdk for Claude API calls
- googleapis for Google Calendar
- @slack/web-api for Slack
- node-cron for scheduled jobs
- Deployed on Railway

### Environment variables (backend/.env)
```
# Required — Marcel has this
ANTHROPIC_API_KEY=

# Google Calendar OAuth (Step 2 — Marcel creates at console.cloud.google.com)
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=http://localhost:3001/auth/google/callback

# Slack (Step 3 — Marcel creates at api.slack.com/apps)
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
  google_event_id TEXT UNIQUE,
  title TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  calendar_name TEXT,
  calendar_id TEXT,
  category TEXT DEFAULT 'home' CHECK (category IN ('work', 'home', 'family', 'creative')),
  synced_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE oauth_tokens (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL UNIQUE,
  access_token TEXT NOT NULL,
  refresh_token TEXT,
  expires_at TEXT,
  scope TEXT,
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

## Commands

```bash
# Frontend development (from project root)
npm run dev              # Start Next.js dev server on localhost:3000

# Backend development (from backend/ directory)
cd backend
npm run dev              # Start Hono dev server on localhost:3001

# Run both simultaneously (from project root, if concurrently is set up)
npm run dev:all          # Starts both frontend and backend

# Build & deploy
npm run build            # Production build (frontend)
cd backend && npm run build  # Production build (backend)

# Database
cd backend && npm run db:reset    # Reset and re-create database tables
cd backend && npm run db:seed     # Seed with sample tasks for testing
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
│   │   ├── AddTaskModal.tsx       # NEW — manual task creation
│   │   ├── AddTaskButton.tsx      # NEW — floating action button
│   │   ├── ChatPanel.tsx          # Phase 3
│   │   └── ChatMessage.tsx        # Phase 3
│   ├── lib/
│   │   ├── types.ts
│   │   ├── api.ts                 # NEW — fetch wrapper for backend calls
│   │   ├── colors.ts
│   │   └── utils.ts
│   └── hooks/
│       ├── useTasks.ts            # NEW — task data fetching + mutations
│       ├── useCalendar.ts         # NEW — calendar data fetching
│       └── useChat.ts             # Phase 3
└── backend/
    ├── package.json
    ├── tsconfig.json
    ├── Dockerfile
    ├── .env                       # Local env vars (gitignored)
    ├── .env.example               # Template with all required vars
    ├── src/
    │   ├── index.ts               # Hono server entry, routes, CORS, middleware
    │   ├── db.ts                  # SQLite setup, table creation, migrations
    │   ├── agent.ts               # Claude API: task extraction, classification
    │   ├── cron.ts                # Scheduled jobs: calendar sync, Slack scan
    │   ├── routes/
    │   │   ├── tasks.ts           # Task CRUD endpoints
    │   │   ├── calendar.ts        # Calendar endpoints
    │   │   └── auth.ts            # OAuth endpoints (Google, future: Microsoft)
    │   └── integrations/
    │       ├── google-calendar.ts # Google Calendar API client + sync logic
    │       └── slack.ts           # Slack API client + message scanning
    └── data/
        └── .gitkeep               # pm.db created at runtime, gitignored
```

## Notes for Claude Code

- Marcel is NOT a developer. He is technical and comfortable in a terminal, but does not write code himself. Claude Code should do as much as possible autonomously — scaffold, install, configure, write all code, and run commands directly. When Marcel needs to take an action that Claude Code cannot do (e.g. creating an account on Vercel, generating API keys, opening a URL in a browser, or approving an OAuth consent screen), explain the exact steps in plain language with specific URLs and button names.
- If something fails, diagnose and fix it — don't just show the error and ask Marcel what to do.
- Mobile-first. Test the layout at 390px width (iPhone 15) as the primary viewport.
- Use TypeScript throughout, strict mode.
- Tailwind for styling — no CSS modules or styled-components.
- Keep components small and composable.
- PWA manifest needs: name, short_name, icons, start_url, display: standalone, theme_color, background_color.
- The app should feel fast and native on iOS Safari.
- For Phase 2: build the backend as a separate package in the `backend/` directory with its own package.json and tsconfig. Do NOT try to make it a Next.js API route — it runs as a separate service.
- When creating the .env file, also create a .env.example with all required variables (empty values) and add .env to .gitignore.
- Generate UUIDs for all database primary keys using crypto.randomUUID().
- All timestamps in the database should be ISO 8601 format in UTC.
- The backend should log clearly to stdout: "Server started on port 3001", "Calendar sync complete: 12 events", "Slack scan: 3 new tasks extracted", etc.

## Phase 2 launch prompt

Use this prompt to kick off Phase 2 in Claude Code:

> Build Phase 2. Start with Step 1: create the backend service in the `backend/` directory — Hono server, SQLite database with all tables from the data model, task CRUD API, and Claude API integration for task extraction. Then update the frontend to call the real backend API instead of mock data, and add a floating action button for manual task creation. Run both servers and verify they work together. After Step 1 is working, move to Step 2 (Google Calendar) — create the OAuth flow and calendar sync, then pause and tell me exactly what I need to do in Google Cloud Console.
