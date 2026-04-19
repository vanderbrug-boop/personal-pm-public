import webPush from "web-push";
import db from "../db.js";
import { getUserContext } from "../config/user-context.js";

interface PushSubscriptionRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

interface PushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}

// Initialize VAPID keys
let vapidPublicKey: string;
let vapidPrivateKey: string;
let initialized = false;

export function initPush() {
  if (initialized) return;

  vapidPublicKey = process.env.VAPID_PUBLIC_KEY || "";
  vapidPrivateKey = process.env.VAPID_PRIVATE_KEY || "";

  if (!vapidPublicKey || !vapidPrivateKey) {
    const keys = webPush.generateVAPIDKeys();
    vapidPublicKey = keys.publicKey;
    vapidPrivateKey = keys.privateKey;

    console.log("\n" + "=".repeat(60));
    console.log("[push] VAPID keys auto-generated. Add these to your env vars:");
    console.log(`  VAPID_PUBLIC_KEY=${vapidPublicKey}`);
    console.log(`  VAPID_PRIVATE_KEY=${vapidPrivateKey}`);
    console.log("=".repeat(60) + "\n");
  }

  webPush.setVapidDetails(
    `mailto:${getUserContext().email}`,
    vapidPublicKey,
    vapidPrivateKey
  );

  initialized = true;
  console.log("[push] VAPID configured");
}

export function getVapidPublicKey(): string {
  if (!initialized) initPush();
  return vapidPublicKey;
}

export function saveSubscription(endpoint: string, p256dh: string, auth: string): void {
  db.prepare(`
    INSERT INTO push_subscriptions (id, endpoint, p256dh, auth)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth
  `).run(crypto.randomUUID(), endpoint, p256dh, auth);
}

export function removeSubscription(endpoint: string): void {
  db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").run(endpoint);
}

export async function sendPushToAll(payload: PushPayload): Promise<{ sent: number; failed: number }> {
  if (!initialized) initPush();

  const subscriptions = db
    .prepare("SELECT id, endpoint, p256dh, auth FROM push_subscriptions")
    .all() as PushSubscriptionRow[];

  if (subscriptions.length === 0) {
    console.log("[push] No subscriptions, skipping push");
    return { sent: 0, failed: 0 };
  }

  let sent = 0;
  let failed = 0;

  for (const sub of subscriptions) {
    const pushSubscription = {
      endpoint: sub.endpoint,
      keys: {
        p256dh: sub.p256dh,
        auth: sub.auth,
      },
    };

    try {
      await webPush.sendNotification(
        pushSubscription,
        JSON.stringify(payload)
      );
      sent++;
    } catch (err: unknown) {
      const statusCode = (err as { statusCode?: number }).statusCode;
      if (statusCode === 410 || statusCode === 404) {
        // Subscription expired or invalid — remove it
        db.prepare("DELETE FROM push_subscriptions WHERE id = ?").run(sub.id);
        console.log(`[push] Removed expired subscription: ${sub.endpoint.slice(0, 50)}...`);
      } else {
        console.error(`[push] Failed to send to ${sub.endpoint.slice(0, 50)}...`, err);
      }
      failed++;
    }
  }

  console.log(`[push] Sent ${sent}/${subscriptions.length} notifications (${failed} failed)`);
  return { sent, failed };
}

export function logNotification(type: string, referenceId: string): void {
  db.prepare(
    "INSERT INTO notification_log (id, type, reference_id) VALUES (?, ?, ?)"
  ).run(crypto.randomUUID(), type, referenceId);
}

export function wasNotificationSent(type: string, referenceId: string): boolean {
  const row = db
    .prepare(
      "SELECT id FROM notification_log WHERE type = ? AND reference_id = ? LIMIT 1"
    )
    .get(type, referenceId);
  return !!row;
}
