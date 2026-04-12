"use client";

import { useState, useEffect, useCallback } from "react";
import { api } from "@/lib/api";

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

interface PushNotificationState {
  isSupported: boolean;
  isStandalone: boolean;
  permission: NotificationPermission | "unsupported";
  isSubscribed: boolean;
  dismissed: boolean;
  subscribe: () => Promise<boolean>;
  dismiss: () => void;
}

export function usePushNotifications(): PushNotificationState {
  const [isSupported, setIsSupported] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("unsupported");
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    // Check support
    const supported =
      typeof window !== "undefined" &&
      "serviceWorker" in navigator &&
      "PushManager" in window &&
      "Notification" in window;
    setIsSupported(supported);

    // Check standalone mode (required for iOS PWA push)
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsStandalone(standalone);

    if (supported) {
      setPermission(Notification.permission);
    }

    // Check if already subscribed
    setIsSubscribed(localStorage.getItem("push_subscribed") === "true");
    setDismissed(localStorage.getItem("push_dismissed") === "true");
  }, []);

  const subscribe = useCallback(async (): Promise<boolean> => {
    try {
      // Request permission
      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== "granted") return false;

      // Get VAPID key from backend
      const { key } = await api.getVapidKey();

      // Subscribe via Push API
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(key).buffer as ArrayBuffer,
      });

      // Send subscription to backend
      const subJson = subscription.toJSON();
      await api.subscribePush({
        endpoint: subJson.endpoint!,
        keys: {
          p256dh: subJson.keys!.p256dh!,
          auth: subJson.keys!.auth!,
        },
      });

      localStorage.setItem("push_subscribed", "true");
      setIsSubscribed(true);
      return true;
    } catch (err) {
      console.error("[push] Subscription failed:", err);
      return false;
    }
  }, []);

  const dismiss = useCallback(() => {
    localStorage.setItem("push_dismissed", "true");
    setDismissed(true);
  }, []);

  return {
    isSupported,
    isStandalone,
    permission,
    isSubscribed,
    dismissed,
    subscribe,
    dismiss,
  };
}
