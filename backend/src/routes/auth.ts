import { Hono } from "hono";
import {
  getAuthUrl,
  handleCallback,
  isGoogleConnected,
  syncCalendar,
} from "../integrations/google-calendar.js";
import {
  getAuthUrl as getMsAuthUrl,
  handleCallback as handleMsCallback,
  isMicrosoftConnected,
  syncWorkCalendar,
  getMicrosoftSyncStatus,
} from "../integrations/microsoft-graph.js";
import {
  startDeviceCodeAuth,
  getPublicConnectionStatus,
} from "../integrations/microsoft-graph-public.js";
import {
  getOneNoteAuthUrl,
  handleOneNoteCallback,
  isOneNoteConnected,
  getOneNoteSyncStatus,
} from "../integrations/onenote.js";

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

// ---- Microsoft OAuth ----

// GET /auth/microsoft — redirect to Microsoft consent screen
auth.get("/microsoft", (c) => {
  try {
    const url = getMsAuthUrl();
    return c.redirect(url);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "OAuth error";
    console.error("Microsoft OAuth error:", msg);
    return c.json({ error: msg }, 500);
  }
});

// GET /auth/microsoft/callback — handle the OAuth callback
auth.get("/microsoft/callback", async (c) => {
  const code = c.req.query("code");
  if (!code) {
    return c.json({ error: "No authorization code received" }, 400);
  }

  try {
    await handleMsCallback(code);

    // Trigger initial calendar sync (admin-consent flow just completed)
    const result = await syncWorkCalendar("microsoft");

    const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000";
    return c.html(`
      <html>
        <body style="font-family: -apple-system, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; background: #f9fafb;">
          <div style="text-align: center; padding: 2rem;">
            <h2 style="color: #0C447C;">Microsoft Account Connected</h2>
            <p style="color: #6b7280;">Synced ${result.synced} work calendar events. Email scanning will start automatically.</p>
            <a href="${frontendUrl}" style="display: inline-block; margin-top: 1rem; padding: 0.75rem 1.5rem; background: #185FA5; color: white; border-radius: 8px; text-decoration: none;">Return to Dashboard</a>
          </div>
        </body>
      </html>
    `);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Callback error";
    console.error("Microsoft callback error:", msg);
    return c.json({ error: msg }, 500);
  }
});

// GET /auth/microsoft/status — check connection status
auth.get("/microsoft/status", (c) => {
  return c.json(getMicrosoftSyncStatus());
});

// ---- Microsoft public-client (device code, no admin consent) ----

// GET /auth/microsoft-public/start — kick off device code flow
auth.get("/microsoft-public/start", async (c) => {
  try {
    const data = await startDeviceCodeAuth();
    return c.json({
      user_code: data.user_code,
      verification_uri: data.verification_uri,
      expires_in: data.expires_in,
      message: data.message,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Device code error";
    console.error("Microsoft device code error:", msg);
    return c.json({ error: msg }, 500);
  }
});

// GET /auth/microsoft-public/status — connection + in-flight device-code state
auth.get("/microsoft-public/status", (c) => {
  return c.json(getPublicConnectionStatus());
});

// ---- OneNote OAuth (personal Microsoft account) ----

// GET /auth/onenote — redirect to Microsoft personal account consent screen
auth.get("/onenote", (c) => {
  try {
    const url = getOneNoteAuthUrl();
    return c.redirect(url);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "OAuth error";
    console.error("OneNote OAuth error:", msg);
    return c.json({ error: msg }, 500);
  }
});

// GET /auth/onenote/callback — handle the OAuth callback
auth.get("/onenote/callback", async (c) => {
  const code = c.req.query("code");
  if (!code) {
    return c.json({ error: "No authorization code received" }, 400);
  }

  try {
    await handleOneNoteCallback(code);

    const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000";
    return c.html(`
      <html>
        <body style="font-family: -apple-system, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; background: #f9fafb;">
          <div style="text-align: center; padding: 2rem;">
            <h2 style="color: #0F6E56;">OneNote Connected</h2>
            <p style="color: #6b7280;">Your personal OneNote account is now linked. The GTD notebook will be scanned for tasks automatically.</p>
            <a href="${frontendUrl}" style="display: inline-block; margin-top: 1rem; padding: 0.75rem 1.5rem; background: #0F6E56; color: white; border-radius: 8px; text-decoration: none;">Return to Dashboard</a>
          </div>
        </body>
      </html>
    `);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Callback error";
    console.error("OneNote callback error:", msg);
    return c.json({ error: msg }, 500);
  }
});

// GET /auth/onenote/status — check connection status
auth.get("/onenote/status", (c) => {
  return c.json(getOneNoteSyncStatus());
});

export default auth;
