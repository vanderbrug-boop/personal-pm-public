# Personal PM

AI-curated personal project manager. A PWA that captures action items from your work tools (Slack, Outlook email, Google Calendar, Teams meetings, OneNote, manual input), extracts tasks with Claude, and surfaces what matters right now through a mobile dashboard and a chat assistant.

**Core idea:** the system comes to you, not the other way around. No manual inbox processing, no weekly reviews to remember. An AI agent does the GTD clarify/organize/review steps autonomously and presents an opinionated, prioritized list.

---

## Architecture

```
┌─────────────────────────────────────────────────┐
│  Frontend — Next.js PWA (Vercel)                │
│  Dashboard, calendar, task list, chat panel     │
└────────────────────┬────────────────────────────┘
                     │ REST
┌────────────────────▼────────────────────────────┐
│  Backend — Hono + SQLite (Railway)              │
│  Claude agent, cron jobs, OAuth integrations    │
└────┬──────────┬──────────┬────────┬─────────────┘
     │          │          │        │
   Slack   MS Graph   Google Cal   Claude
   API    (Mail+Cal+   API          API
          Teams+OneNote)
```

- **Frontend:** Next.js 14 App Router, TypeScript, Tailwind, PWA manifest + service worker. Dark mode, swipe gestures, haptic feedback.
- **Backend:** Node.js + Hono, better-sqlite3, Anthropic SDK, Microsoft Graph, Google APIs, Slack Web API. Cron-driven syncs.
- **AI:** Claude Sonnet 4 for task extraction, focus curation, morning/evening briefings, meeting minutes.

---

## Quick start (local dev)

### Prerequisites

- Node.js 20+
- An Anthropic API key
- (Optional) Microsoft 365 work account, Google account, Slack workspace

### 1. Clone + install

```bash
git clone <this-repo> personal-pm
cd personal-pm
npm install
cd backend && npm install && cd ..
```

### 2. Configure

**Backend env vars** — copy `backend/.env.example` to `backend/.env` and fill in:

```bash
cp backend/.env.example backend/.env
```

Required at minimum:
- `ANTHROPIC_API_KEY` — from [console.anthropic.com](https://console.anthropic.com)
- `USER_FIRST_NAME`, `USER_FULL_NAME`, `USER_EMAIL`, `USER_COMPANY_NAME`, `USER_BIO` — personalizes the AI assistant

Optional (one or more integrations):
- Google Calendar (see *Google setup* below)
- Microsoft 365 — email, calendar, Teams transcripts (see *Microsoft setup*)
- Slack (see *Slack setup*)
- OneNote (see *OneNote setup*)
- Web Push notifications (see *Push setup*)

**Frontend env vars** — copy `.env.example` to `.env.local`:

```bash
cp .env.example .env.local
```

Required:
- `NEXT_PUBLIC_USER_FIRST_NAME` — appears in the greeting
- `NEXT_PUBLIC_USER_COMPANY_NAME` — label for the "work" life area
- `NEXT_PUBLIC_API_URL` — backend URL (default `http://localhost:3001`)

### 3. Run

Two processes, two terminals:

```bash
# Terminal 1 — backend
cd backend
npm run dev

# Terminal 2 — frontend
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

---

## Integrations

### Claude API (required)

Sign up at [console.anthropic.com](https://console.anthropic.com), create an API key, set `ANTHROPIC_API_KEY`. The app uses Claude Sonnet 4 for all AI features.

### Google Calendar

1. Go to [Google Cloud Console](https://console.cloud.google.com) → new project
2. APIs & Services → enable "Google Calendar API"
3. OAuth consent screen → configure (External, add your email as test user)
4. Credentials → Create OAuth Client ID → Web application
   - Authorized redirect URI: `http://localhost:3001/auth/google/callback`
5. Copy Client ID + Secret to `backend/.env` as `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`
6. Visit `http://localhost:3001/auth/google` to authorize

### Microsoft 365 (Outlook email, calendar, Teams, OneDrive)

1. Go to [Azure Portal](https://portal.azure.com) → Microsoft Entra ID → App registrations → New registration
2. Name: "Personal PM"; single tenant; Redirect URI (Web): `http://localhost:3001/auth/microsoft/callback`
3. Copy **Application (client) ID** and **Directory (tenant) ID**
4. Certificates & secrets → New client secret (24 months) → copy the **Value** immediately
5. API permissions → Add Delegated Microsoft Graph permissions:
   - `Mail.Read` + `Mail.ReadWrite`
   - `Calendars.Read` + `Calendars.ReadWrite`
   - `Files.Read.All` + `Sites.Read.All`
   - `OnlineMeetings.Read`
   - `User.Read` + `offline_access`
   - (Optional, for meeting transcripts) `OnlineMeetingTranscript.Read.All` + `OnlineMeetingAiInsight.Read.All` — these require admin consent
6. Grant admin consent for your tenant
7. Set `MS_CLIENT_ID`, `MS_CLIENT_SECRET`, `MS_TENANT_ID` in `backend/.env`
8. Visit `http://localhost:3001/auth/microsoft` to authorize

### Slack

1. Go to [api.slack.com/apps](https://api.slack.com/apps) → Create New App → From scratch
2. OAuth & Permissions → add User Token Scopes:
   - `channels:history`, `channels:read`, `groups:history`, `groups:read`
   - `im:history`, `im:read`, `mpim:history`, `mpim:read`
   - `users:read`
3. Install App to Workspace → copy **User OAuth Token** (starts with `xoxp-`)
4. Set `SLACK_USER_TOKEN` in `backend/.env`
5. (Optional) Set `SLACK_USER_ID` if auto-lookup by first name doesn't work

### OneNote (personal Microsoft account)

Uses a separate app registration because OneNote requires personal MS account scopes.

1. Azure Portal → App registrations → New → "Personal Microsoft accounts only" or "multitenant + personal"
2. Redirect URI: `http://localhost:3001/auth/onenote/callback`
3. API permissions → `Notes.Read`, `User.Read`, `offline_access`
4. Set `ONENOTE_CLIENT_ID`, `ONENOTE_CLIENT_SECRET`, `ONENOTE_NOTEBOOK_NAME` (name of notebook to scan)
5. Visit `http://localhost:3001/auth/onenote` to authorize

### Web Push notifications

```bash
cd backend
npx web-push generate-vapid-keys
```

Copy the public + private key into `backend/.env` as `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`.

---

## Deploying

**Frontend** — Vercel. Set the `NEXT_PUBLIC_*` env vars in the Vercel dashboard. Point `NEXT_PUBLIC_API_URL` at your Railway backend URL.

**Backend** — Railway. Set all `backend/.env` values in Railway variables. Add `FRONTEND_URL` = your Vercel URL. Update OAuth redirect URIs in Azure/Google to match the Railway URL.

---

## Project structure

```
├── src/                          # Next.js frontend
│   ├── app/                      # App Router pages
│   ├── components/               # React components
│   ├── hooks/                    # Custom hooks (useTasks, useCalendar, useChat)
│   └── lib/                      # API client, types, colors, user-context
└── backend/
    └── src/
        ├── index.ts              # Hono app entry
        ├── agent.ts              # Chat agent + task extraction
        ├── cron.ts               # Scheduled syncs
        ├── config/
        │   └── user-context.ts   # Single source of user personal context
        ├── services/             # Focus curator, briefings, meeting minutes, push
        ├── integrations/         # Slack, Google Cal, MS Graph, OneNote
        └── routes/               # HTTP endpoints
```

---

## Features

- **AI task extraction** from Slack messages, email, OneNote pages
- **Opinionated focus curation** — Claude picks 3–5 tasks to focus on right now
- **Morning + evening briefings** with meeting prep
- **Meeting minutes generator** — full Teams transcripts → structured minutes (attendees, decisions, action items with owners)
- **Conversational chat** — natural-language task management with 27+ tools
- **Calendar integration** — Google + Microsoft, merged view, Teams join buttons
- **Swipe gestures** — swipe right to complete, left for actions
- **Undo toasts** for destructive actions
- **Dark mode** (Light / System / Dark toggle)
- **Haptic feedback** on iOS PWA
- **Offline-friendly** PWA shell
- **Weekly review** (GTD)
- **Projects** — group related tasks
- **Search + filter** across tasks
- **Behavioral learning** — AI adjusts to which tasks you consistently ignore

---

## Notes

- The repo contains two historical developer docs (`CLAUDE.md` and `PROJECT-OVERVIEW.md`) that were written for the original author's use and still reference the original user by name. They're kept for context but **are not needed for setup** — follow this README instead.
- No secrets or personal data are committed. `.gitignore` excludes `.env*` and the SQLite database.
- The SQLite DB lives in `backend/data/pm.db` and is created on first run.

## License

MIT — do whatever you want with it. No warranty.
