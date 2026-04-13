"use client";

import { useCallback, useEffect, useState } from "react";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";

interface StartResponse {
  user_code: string;
  verification_uri: string;
  expires_in: number;
}

interface StatusResponse {
  connected: boolean;
  expires_at: string | null;
  scope: string | null;
  updated_at: string | null;
  flow: {
    user_code: string;
    verification_uri: string;
    status: "pending" | "authorized" | "error" | "expired";
    error?: string;
  } | null;
}

/**
 * No-admin-consent connect flow for Microsoft 365.
 *
 * Displays a device code + verification URL. Marcel punches the code into
 * microsoft.com/devicelogin in another tab and authorizes with his AcuraStem
 * account. The backend polls in the background and status flips to `connected`.
 */
export function MicrosoftConnect() {
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [started, setStarted] = useState<StartResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/microsoft-public/status`);
      if (!res.ok) return;
      const data: StatusResponse = await res.json();
      setStatus(data);
    } catch {}
  }, []);

  useEffect(() => {
    fetchStatus();
    const t = setInterval(fetchStatus, 3000);
    return () => clearInterval(t);
  }, [fetchStatus]);

  const start = useCallback(async () => {
    setStarting(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/auth/microsoft-public/start`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to start device code flow");
      setStarted(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setStarting(false);
    }
  }, []);

  const connected = status?.connected === true;
  const flowActive = status?.flow?.status === "pending";

  return (
    <div
      className="rounded-[12px] border-thin px-4 py-3 flex flex-col gap-2"
      style={{ backgroundColor: "var(--bg-secondary)" }}
    >
      <div className="flex items-center justify-between">
        <div>
          <div
            style={{ fontSize: 14, color: "var(--text-primary)", fontWeight: 600 }}
          >
            Microsoft 365 (work)
          </div>
          <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
            {connected
              ? "Connected — email + calendar syncing"
              : "Not connected (no admin consent required)"}
          </div>
        </div>
        {!connected && (
          <button
            onClick={start}
            disabled={starting || flowActive}
            className="rounded-[8px] px-3 py-1.5 disabled:opacity-50"
            style={{
              fontSize: 13,
              backgroundColor: "#185FA5",
              color: "#fff",
            }}
          >
            {starting ? "Starting…" : flowActive ? "Awaiting code…" : "Connect"}
          </button>
        )}
      </div>

      {error && (
        <div style={{ fontSize: 12, color: "#A32D2D" }}>{error}</div>
      )}

      {started && !connected && (
        <div
          className="rounded-[8px] px-3 py-2 flex flex-col gap-1"
          style={{ backgroundColor: "var(--bg-tertiary)" }}
        >
          <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
            Open this URL in a browser and enter the code:
          </div>
          <a
            href={started.verification_uri}
            target="_blank"
            rel="noreferrer"
            style={{ fontSize: 13, color: "#185FA5", wordBreak: "break-all" }}
          >
            {started.verification_uri}
          </a>
          <div
            className="mt-1 select-all font-mono"
            style={{
              fontSize: 22,
              letterSpacing: "0.2em",
              color: "var(--text-primary)",
              fontWeight: 600,
            }}
          >
            {started.user_code}
          </div>
          <div style={{ fontSize: 11, color: "var(--text-tertiary)" }}>
            Code expires in {Math.round(started.expires_in / 60)} min. This page
            will update automatically when you finish.
          </div>
        </div>
      )}

      {status?.flow?.status === "error" && (
        <div style={{ fontSize: 12, color: "#A32D2D" }}>
          Authorization failed: {status.flow.error || "unknown error"}
        </div>
      )}
      {status?.flow?.status === "expired" && !connected && (
        <div style={{ fontSize: 12, color: "#854F0B" }}>
          Code expired — tap Connect to try again.
        </div>
      )}
    </div>
  );
}
