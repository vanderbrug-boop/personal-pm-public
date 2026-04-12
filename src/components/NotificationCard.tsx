"use client";

interface NotificationCardProps {
  isSupported: boolean;
  isStandalone: boolean;
  isSubscribed: boolean;
  dismissed: boolean;
  permission: NotificationPermission | "unsupported";
  onEnable: () => void;
  onDismiss: () => void;
}

export function NotificationCard({
  isSupported,
  isStandalone,
  isSubscribed,
  dismissed,
  permission,
  onEnable,
  onDismiss,
}: NotificationCardProps) {
  // Don't show if: not supported, already subscribed, already dismissed, or permission denied
  if (!isSupported || isSubscribed || dismissed || permission === "denied") {
    return null;
  }

  // iOS: not in standalone mode — need to add to home screen first
  if (!isStandalone) {
    return (
      <div
        className="mx-4 mt-2 rounded-[12px] border-thin p-4"
        style={{ backgroundColor: "var(--bg-secondary)" }}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div
              className="shrink-0 flex items-center justify-center rounded-full"
              style={{
                width: 32,
                height: 32,
                backgroundColor: "var(--work-bg)",
              }}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="var(--work-text)"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                <path d="M13.73 21a2 2 0 0 1-3.46 0" />
              </svg>
            </div>
            <div>
              <p
                className="font-medium"
                style={{ fontSize: 13, color: "var(--text-primary)" }}
              >
                Get morning briefings
              </p>
              <p style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                Add Personal PM to your home screen to enable push notifications
              </p>
            </div>
          </div>
          <button
            onClick={onDismiss}
            className="shrink-0 p-1"
            style={{ color: "var(--text-tertiary)" }}
            aria-label="Dismiss"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>
    );
  }

  // Standalone and can subscribe
  return (
    <div
      className="mx-4 mt-2 rounded-[12px] border-thin p-4"
      style={{ backgroundColor: "var(--bg-secondary)" }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div
            className="shrink-0 flex items-center justify-center rounded-full"
            style={{
              width: 32,
              height: 32,
              backgroundColor: "var(--work-bg)",
            }}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="var(--work-text)"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
              <path d="M13.73 21a2 2 0 0 1-3.46 0" />
            </svg>
          </div>
          <div>
            <p
              className="font-medium"
              style={{ fontSize: 13, color: "var(--text-primary)" }}
            >
              Morning briefing at 6:30 AM
            </p>
            <p style={{ fontSize: 12, color: "var(--text-secondary)" }}>
              Get your daily digest + overdue alerts via push notification
            </p>
          </div>
        </div>
        <button
          onClick={onDismiss}
          className="shrink-0 p-1"
          style={{ color: "var(--text-tertiary)" }}
          aria-label="Dismiss"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>
      <button
        onClick={onEnable}
        className="mt-3 w-full rounded-[8px] py-2 font-medium transition-colors active:opacity-80"
        style={{
          fontSize: 13,
          backgroundColor: "var(--work-border)",
          color: "#fff",
        }}
      >
        Enable notifications
      </button>
    </div>
  );
}
