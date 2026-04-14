"use client";

import { useState, useEffect, useCallback } from "react";
import { api } from "@/lib/api";
import { hapticLight } from "@/lib/haptics";

interface IntegrationInfo {
  connected: boolean;
  lastSync?: string | null;
  lastCalSync?: string | null;
  lastEmailSync?: string | null;
  label: string;
}

interface StatusData {
  integrations: Record<string, IntegrationInfo>;
  pushSubscriptions: number;
}

interface CalendarPref {
  calendar_id: string;
  calendar_name: string;
  provider: string;
  visible: boolean;
}

interface SettingsPanelProps {
  open: boolean;
  onClose: () => void;
  onCalendarChanged?: () => void;
  onWeeklyReview?: () => void;
}

function formatTimeAgo(isoString: string | null | undefined): string {
  if (!isoString) return "Never";
  const diff = Date.now() - new Date(isoString).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export function SettingsPanel({ open, onClose, onCalendarChanged, onWeeklyReview }: SettingsPanelProps) {
  const [status, setStatus] = useState<StatusData | null>(null);
  const [calPrefs, setCalPrefs] = useState<CalendarPref[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [loading, setLoading] = useState(true);

  // Theme: "system" | "light" | "dark"
  const [theme, setTheme] = useState<"system" | "light" | "dark">(() => {
    if (typeof window === "undefined") return "system";
    return (localStorage.getItem("theme") as "light" | "dark") || "system";
  });

  function applyTheme(t: "system" | "light" | "dark") {
    setTheme(t);
    hapticLight();
    if (t === "system") {
      localStorage.removeItem("theme");
      document.documentElement.removeAttribute("data-theme");
    } else {
      localStorage.setItem("theme", t);
      document.documentElement.setAttribute("data-theme", t);
    }
  }

  const fetchStatus = useCallback(async () => {
    try {
      const [data, prefs] = await Promise.all([
        api.getStatus(),
        api.getCalendarPreferences(),
      ]);
      setStatus(data);
      setCalPrefs(prefs);
    } catch {
      // silently fail
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setLoading(true);
      fetchStatus();
    }
  }, [open, fetchStatus]);

  const handleSync = async () => {
    setSyncing(true);
    // Snapshot current sync timestamps — the backend /api/sync is
    // fire-and-forget, so we watch /api/status until one of them advances
    // before clearing the "Syncing..." indicator.
    const before = JSON.stringify(
      Object.fromEntries(
        Object.entries(status?.integrations ?? {}).map(([k, v]) => [
          k,
          [v.lastSync, v.lastCalSync, v.lastEmailSync],
        ])
      )
    );
    try {
      await api.triggerSync();
    } catch (err) {
      console.error("[sync] triggerSync failed:", err);
      setSyncing(false);
      return;
    }

    const started = Date.now();
    const poll = async (): Promise<void> => {
      try {
        const data = await api.getStatus();
        setStatus(data);
        const after = JSON.stringify(
          Object.fromEntries(
            Object.entries(data.integrations).map(([k, v]) => [
              k,
              [v.lastSync, v.lastCalSync, v.lastEmailSync],
            ])
          )
        );
        if (after !== before) {
          onCalendarChanged?.();
          setSyncing(false);
          return;
        }
      } catch (err) {
        console.error("[sync] poll failed:", err);
      }
      if (Date.now() - started > 90_000) {
        // Safety timeout — give up waiting but still refresh
        onCalendarChanged?.();
        setSyncing(false);
        return;
      }
      setTimeout(poll, 3000);
    };
    setTimeout(poll, 2000);
  };

  const toggleCalendar = async (calId: string, currentVisible: boolean) => {
    const newVisible = !currentVisible;
    // Optimistic update
    setCalPrefs((prev) =>
      prev.map((p) =>
        p.calendar_id === calId ? { ...p, visible: newVisible } : p
      )
    );
    try {
      await api.setCalendarVisibility(calId, newVisible);
      onCalendarChanged?.();
    } catch {
      // Revert on error
      setCalPrefs((prev) =>
        prev.map((p) =>
          p.calendar_id === calId ? { ...p, visible: currentVisible } : p
        )
      );
    }
  };

  if (!open) return null;

  // Group calendars by provider
  const googleCals = calPrefs.filter((p) => p.provider === "google");
  const msCals = calPrefs.filter((p) => p.provider === "microsoft");

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-40"
        style={{ backgroundColor: "rgba(0,0,0,0.3)" }}
        onClick={onClose}
      />

      {/* Panel */}
      <div
        className="fixed top-0 right-0 z-50 w-full max-w-sm h-full overflow-y-auto action-sheet-enter"
        style={{
          backgroundColor: "var(--bg-primary)",
          borderLeft: "0.5px solid var(--border-color)",
        }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-4 pt-4 pb-3"
          style={{ borderBottom: "0.5px solid var(--border-color)" }}
        >
          <h2
            className="font-semibold"
            style={{ fontSize: 16, color: "var(--text-primary)" }}
          >
            Settings
          </h2>
          <button
            onClick={onClose}
            className="flex items-center justify-center rounded-full"
            style={{
              width: 32,
              height: 32,
              backgroundColor: "var(--bg-tertiary)",
              color: "var(--text-secondary)",
            }}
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

        <div className="px-4 py-4">
          {/* Weekly Review */}
          {onWeeklyReview && (
            <button
              onClick={() => {
                onClose();
                setTimeout(() => onWeeklyReview(), 300);
              }}
              className="w-full rounded-[10px] px-3 py-3 mb-4 flex items-center gap-3 active:opacity-80 transition-opacity"
              style={{ backgroundColor: "var(--family-bg)" }}
            >
              <span style={{ fontSize: 18 }}>📋</span>
              <div className="text-left flex-1">
                <div className="font-medium" style={{ fontSize: 13, color: "var(--family-text)" }}>
                  Weekly Review
                </div>
                <div style={{ fontSize: 11, color: "var(--family-text)", opacity: 0.7 }}>
                  Review all tasks and clean up your list
                </div>
              </div>
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="var(--family-text)"
                strokeWidth="2"
                strokeLinecap="round"
              >
                <path d="m9 18 6-6-6-6" />
              </svg>
            </button>
          )}

          {/* Appearance */}
          <h3
            className="uppercase tracking-wider font-semibold mb-3"
            style={{ fontSize: 10, color: "var(--text-tertiary)" }}
          >
            Appearance
          </h3>
          <div
            className="flex items-center rounded-[8px] p-0.5 mb-4"
            style={{ backgroundColor: "var(--bg-tertiary)" }}
          >
            {(["light", "system", "dark"] as const).map((opt) => (
              <button
                key={opt}
                onClick={() => applyTheme(opt)}
                className="flex-1 flex items-center justify-center gap-1.5 rounded-[6px] py-2 transition-all"
                style={{
                  fontSize: 12,
                  fontWeight: theme === opt ? 600 : 400,
                  backgroundColor: theme === opt ? "var(--bg-primary)" : "transparent",
                  color: theme === opt ? "var(--text-primary)" : "var(--text-tertiary)",
                  boxShadow: theme === opt ? "0 1px 3px rgba(0,0,0,0.1)" : "none",
                }}
              >
                <span style={{ fontSize: 14 }}>
                  {opt === "light" ? "\u2600\uFE0F" : opt === "dark" ? "\uD83C\uDF19" : "\u2699\uFE0F"}
                </span>
                {opt.charAt(0).toUpperCase() + opt.slice(1)}
              </button>
            ))}
          </div>

          {/* Integrations */}
          <h3
            className="uppercase tracking-wider font-semibold mb-3"
            style={{ fontSize: 10, color: "var(--text-tertiary)" }}
          >
            Integrations
          </h3>

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="skeleton" style={{ height: 48 }} />
              ))}
            </div>
          ) : status ? (
            <div className="space-y-1">
              {Object.entries(status.integrations).map(([key, info]) => (
                <IntegrationRow key={key} name={key} info={info} />
              ))}
            </div>
          ) : (
            <p style={{ fontSize: 13, color: "var(--text-secondary)" }}>
              Could not load status
            </p>
          )}

          {/* Sync button */}
          <button
            onClick={handleSync}
            disabled={syncing}
            className="mt-4 w-full rounded-[8px] py-2.5 font-medium transition-colors active:opacity-80 disabled:opacity-50"
            style={{
              fontSize: 13,
              backgroundColor: "var(--work-bg)",
              color: "var(--work-text)",
            }}
          >
            {syncing ? "Syncing..." : "Sync now"}
          </button>

          {/* Calendar Preferences */}
          {calPrefs.length > 0 && (
            <div className="mt-5">
              <h3
                className="uppercase tracking-wider font-semibold mb-3"
                style={{ fontSize: 10, color: "var(--text-tertiary)" }}
              >
                Calendars
              </h3>

              {googleCals.length > 0 && (
                <>
                  <p
                    className="font-medium mb-1.5"
                    style={{ fontSize: 12, color: "var(--text-secondary)" }}
                  >
                    Google
                  </p>
                  <div className="space-y-0.5 mb-3">
                    {googleCals.map((cal) => (
                      <CalendarToggle
                        key={cal.calendar_id}
                        cal={cal}
                        onToggle={toggleCalendar}
                      />
                    ))}
                  </div>
                </>
              )}

              {msCals.length > 0 && (
                <>
                  <p
                    className="font-medium mb-1.5"
                    style={{ fontSize: 12, color: "var(--text-secondary)" }}
                  >
                    Microsoft
                  </p>
                  <div className="space-y-0.5">
                    {msCals.map((cal) => (
                      <CalendarToggle
                        key={cal.calendar_id}
                        cal={cal}
                        onToggle={toggleCalendar}
                      />
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {/* Push status */}
          {status && (
            <div className="mt-5">
              <h3
                className="uppercase tracking-wider font-semibold mb-2"
                style={{ fontSize: 10, color: "var(--text-tertiary)" }}
              >
                Notifications
              </h3>
              <div
                className="flex items-center gap-2"
                style={{ fontSize: 13, color: "var(--text-secondary)" }}
              >
                <span
                  className="inline-block rounded-full"
                  style={{
                    width: 8,
                    height: 8,
                    backgroundColor:
                      status.pushSubscriptions > 0
                        ? "#22c55e"
                        : "var(--text-tertiary)",
                  }}
                />
                {status.pushSubscriptions > 0
                  ? `${status.pushSubscriptions} device${status.pushSubscriptions !== 1 ? "s" : ""} subscribed`
                  : "No devices subscribed"}
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function CalendarToggle({
  cal,
  onToggle,
}: {
  cal: CalendarPref;
  onToggle: (calId: string, currentVisible: boolean) => void;
}) {
  return (
    <button
      onClick={() => onToggle(cal.calendar_id, cal.visible)}
      className="w-full flex items-center gap-3 py-2 px-1 transition-colors active:bg-[var(--bg-tertiary)] rounded-[6px]"
    >
      {/* Toggle */}
      <div
        className="shrink-0 rounded-full transition-colors"
        style={{
          width: 36,
          height: 20,
          padding: 2,
          backgroundColor: cal.visible ? "#22c55e" : "var(--border-color)",
        }}
      >
        <div
          className="rounded-full bg-white transition-transform"
          style={{
            width: 16,
            height: 16,
            transform: cal.visible ? "translateX(16px)" : "translateX(0)",
          }}
        />
      </div>
      <span
        className="flex-1 text-left truncate"
        style={{
          fontSize: 13,
          color: cal.visible ? "var(--text-primary)" : "var(--text-tertiary)",
        }}
      >
        {cal.calendar_name}
      </span>
    </button>
  );
}

function IntegrationRow({
  name,
  info,
}: {
  name: string;
  info: IntegrationInfo;
}) {
  const lastSynced = info.lastSync || info.lastCalSync || info.lastEmailSync;

  const icons: Record<string, string> = {
    google: "G",
    microsoft: "M",
    slack: "S",
    onenote: "N",
  };

  const iconColors: Record<string, { bg: string; text: string }> = {
    google: { bg: "var(--family-bg)", text: "var(--family-text)" },
    microsoft: { bg: "var(--work-bg)", text: "var(--work-text)" },
    slack: { bg: "var(--creative-bg)", text: "var(--creative-text)" },
    onenote: { bg: "var(--home-bg)", text: "var(--home-text)" },
  };

  const colors = iconColors[name] || { bg: "var(--bg-tertiary)", text: "var(--text-primary)" };

  return (
    <div
      className="flex items-center gap-3 py-2.5 px-1"
      style={{ borderBottom: "0.5px solid var(--border-color)" }}
    >
      <div
        className="flex items-center justify-center rounded-[6px] font-semibold shrink-0"
        style={{
          width: 32,
          height: 32,
          fontSize: 13,
          backgroundColor: colors.bg,
          color: colors.text,
        }}
      >
        {icons[name] || "?"}
      </div>
      <div className="flex-1 min-w-0">
        <div
          className="font-medium truncate"
          style={{ fontSize: 13, color: "var(--text-primary)" }}
        >
          {info.label}
        </div>
        <div style={{ fontSize: 11, color: "var(--text-tertiary)" }}>
          {info.connected ? `Synced ${formatTimeAgo(lastSynced)}` : "Not connected"}
        </div>
      </div>
      <span
        className="inline-block rounded-full shrink-0"
        style={{
          width: 8,
          height: 8,
          backgroundColor: info.connected ? "#22c55e" : "var(--text-tertiary)",
        }}
      />
    </div>
  );
}
