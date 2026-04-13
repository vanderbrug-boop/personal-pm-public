/**
 * No-admin-consent path for Microsoft 365 access.
 *
 * Reuses a Microsoft-owned public client ID (e.g. Microsoft Graph PowerShell,
 * `14d82eec-204b-4c2f-b7e8-296a70dab67e`) that is pre-consented in most tenants.
 * No client secret, no custom Azure AD app registration, no admin approval
 * required. Auth happens via OAuth 2.0 device code flow so the Railway-hosted
 * backend doesn't need a redirect URI.
 *
 * Downstream sync (email scan, calendar upsert) is shared with the admin-consent
 * flow — see `microsoft-graph.ts` and the `MSProvider` parameter threaded through
 * `scanEmails`, `syncWorkCalendar`, and `syncWorkCalendarForDate`.
 */

import db from "../db.js";

const TENANT = "common"; // works for AAD + personal Microsoft accounts
const AUTHORITY = `https://login.microsoftonline.com/${TENANT}`;
const DEFAULT_SCOPES = "Mail.Read Calendars.Read User.Read offline_access";

function getPublicConfig() {
  const clientId = process.env.MS_PUBLIC_CLIENT_ID;
  const scopes = process.env.MS_PUBLIC_SCOPES || DEFAULT_SCOPES;
  if (!clientId) {
    throw new Error(
      "MS_PUBLIC_CLIENT_ID must be set to use the public-client Microsoft flow"
    );
  }
  return { clientId, scopes };
}

export interface DeviceCodeResponse {
  user_code: string;
  device_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
  message?: string;
}

/**
 * Tracks the most recent in-flight device code flow so a second call to
 * /auth/microsoft-public/start can report status instead of starting a fresh flow.
 */
let inFlight: {
  user_code: string;
  verification_uri: string;
  expires_at: number;
  status: "pending" | "authorized" | "error" | "expired";
  error?: string;
} | null = null;

export function getInFlightStatus() {
  if (!inFlight) return null;
  if (inFlight.status === "pending" && Date.now() > inFlight.expires_at) {
    inFlight.status = "expired";
  }
  return { ...inFlight };
}

/**
 * Begins the device code flow and kicks off polling in the background.
 * Returns the user_code + verification_uri the frontend should display.
 */
export async function startDeviceCodeAuth(): Promise<DeviceCodeResponse> {
  const { clientId, scopes } = getPublicConfig();

  const body = new URLSearchParams({
    client_id: clientId,
    scope: scopes,
  });

  const res = await fetch(`${AUTHORITY}/oauth2/v2.0/devicecode`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Device code request failed: ${err}`);
  }

  const data = (await res.json()) as DeviceCodeResponse;

  inFlight = {
    user_code: data.user_code,
    verification_uri: data.verification_uri,
    expires_at: Date.now() + data.expires_in * 1000,
    status: "pending",
  };

  // Fire-and-forget poll. Stored tokens land in oauth_tokens under provider='microsoft_pkce'.
  void pollDeviceCode(data.device_code, data.interval, data.expires_in).catch(
    (err) => {
      console.error("Device code polling failed:", err);
      if (inFlight) {
        inFlight.status = "error";
        inFlight.error = String(err?.message || err);
      }
    }
  );

  return data;
}

async function pollDeviceCode(
  deviceCode: string,
  intervalSec: number,
  expiresInSec: number
): Promise<void> {
  const { clientId, scopes } = getPublicConfig();
  const deadline = Date.now() + expiresInSec * 1000;
  let interval = Math.max(intervalSec, 1) * 1000;

  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, interval));

    const body = new URLSearchParams({
      client_id: clientId,
      grant_type: "urn:ietf:params:oauth:grant-type:device_code",
      device_code: deviceCode,
    });

    const res = await fetch(`${AUTHORITY}/oauth2/v2.0/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });

    const payload = await res.json().catch(() => ({}));

    if (res.ok && payload.access_token) {
      storeTokens(payload, scopes);
      if (inFlight) inFlight.status = "authorized";
      console.log("Microsoft public-client device code flow: tokens stored");
      return;
    }

    const errorCode = payload?.error as string | undefined;
    if (errorCode === "authorization_pending") {
      continue;
    }
    if (errorCode === "slow_down") {
      interval += 5000;
      continue;
    }
    if (errorCode === "authorization_declined") {
      if (inFlight) {
        inFlight.status = "error";
        inFlight.error = "User declined authorization";
      }
      return;
    }
    if (errorCode === "expired_token" || errorCode === "bad_verification_code") {
      if (inFlight) inFlight.status = "expired";
      return;
    }

    // Any other error — bail out.
    if (inFlight) {
      inFlight.status = "error";
      inFlight.error = payload?.error_description || payload?.error || "unknown";
    }
    return;
  }

  if (inFlight) inFlight.status = "expired";
}

function storeTokens(
  tokens: {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  },
  requestedScopes: string
) {
  const now = new Date().toISOString();
  const expiresAt = tokens.expires_in
    ? new Date(Date.now() + tokens.expires_in * 1000).toISOString()
    : null;

  const existing = db
    .prepare("SELECT id FROM oauth_tokens WHERE provider = 'microsoft_pkce'")
    .get() as { id: string } | undefined;

  if (existing) {
    db.prepare(
      `UPDATE oauth_tokens SET access_token = ?, refresh_token = COALESCE(?, refresh_token), expires_at = ?, scope = ?, tenant_id = ?, updated_at = ? WHERE provider = 'microsoft_pkce'`
    ).run(
      tokens.access_token,
      tokens.refresh_token || null,
      expiresAt,
      tokens.scope || requestedScopes,
      TENANT,
      now
    );
  } else {
    db.prepare(
      `INSERT INTO oauth_tokens (id, provider, access_token, refresh_token, expires_at, scope, tenant_id, created_at, updated_at)
       VALUES (?, 'microsoft_pkce', ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      tokens.access_token,
      tokens.refresh_token || null,
      expiresAt,
      tokens.scope || requestedScopes,
      TENANT,
      now,
      now
    );
  }
}

export function getPublicConnectionStatus() {
  const row = db
    .prepare(
      "SELECT expires_at, scope, updated_at FROM oauth_tokens WHERE provider = 'microsoft_pkce'"
    )
    .get() as
    | { expires_at: string | null; scope: string | null; updated_at: string }
    | undefined;

  return {
    connected: !!row,
    expires_at: row?.expires_at || null,
    scope: row?.scope || null,
    updated_at: row?.updated_at || null,
    flow: getInFlightStatus(),
  };
}
