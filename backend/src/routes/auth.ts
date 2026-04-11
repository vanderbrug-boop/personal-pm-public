import { Hono } from "hono";
import {
  getAuthUrl,
  handleCallback,
  isGoogleConnected,
  syncCalendar,
} from "../integrations/google-calendar.js";

const auth = new Hono();

// GET /auth/google — redirect to Google consent screen
auth.get("/google", (c) => {
  try {
    const url = getAuthUrl();
    return c.redirect(url);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "OAuth error";
    console.error("Google OAuth error:", msg);
    return c.json({ error: msg }, 500);
  }
});

// GET /auth/google/callback — handle the OAuth callback
auth.get("/google/callback", async (c) => {
  const code = c.req.query("code");
  if (!code) {
    return c.json({ error: "No authorization code received" }, 400);
  }

  try {
    await handleCallback(code);

    // Trigger initial sync
    const result = await syncCalendar();

    const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000";
    return c.html(`
      <html>
        <body style="font-family: -apple-system, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; background: #f9fafb;">
          <div style="text-align: center; padding: 2rem;">
            <h2 style="color: #0C447C;">Google Calendar Connected</h2>
            <p style="color: #6b7280;">Synced ${result.synced} events from ${result.calendars} calendars.</p>
            <a href="${frontendUrl}" style="display: inline-block; margin-top: 1rem; padding: 0.75rem 1.5rem; background: #185FA5; color: white; border-radius: 8px; text-decoration: none;">Return to Dashboard</a>
          </div>
        </body>
      </html>
    `);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Callback error";
    console.error("Google callback error:", msg);
    return c.json({ error: msg }, 500);
  }
});

// GET /auth/google/status — check if Google is connected
auth.get("/google/status", (c) => {
  return c.json({ connected: isGoogleConnected() });
});

// POST /auth/google/sync — manually trigger a calendar sync
auth.post("/google/sync", async (c) => {
  if (!isGoogleConnected()) {
    return c.json({ error: "Google not connected" }, 400);
  }

  try {
    const result = await syncCalendar();
    return c.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Sync error";
    console.error("Calendar sync error:", msg);
    return c.json({ error: msg }, 500);
  }
});

export default auth;
