"use client";

import { useState, useEffect, useCallback } from "react";
import { api } from "@/lib/api";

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

interface SettingsPanelProps {
  open: boolean;
  onClose: () => void;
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

export function SettingsPanel({ open, onClose }: SettingsPanelProps) {
  const [status, setStatus] = useState<StatusData | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [loading, setLoading] = useState(true);

  const fetchStatus = useCallback(async () => {
    try {
      const data = await api.getStatus();
      setStatus(data);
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
    try {
      await api.triggerSync();
      await fetchStatus();
    } catch {
      // silently fail
    } finally {
      setSyncing(false);
    }
  };

  if (!open) return null;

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

function IntegrationRow({
  name,
  info,
}: {
  name: string;
  info: IntegrationInfo;
}) {
  // Determine the best "last synced" time
  const lastSynced = info.lastSync || info.lastCalSync || info.lastEmailSync;

  // Icons per integration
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
      {/* Icon */}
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

      {/* Label + sync time */}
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

      {/* Status dot */}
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
