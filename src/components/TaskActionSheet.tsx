"use client";

import { useState } from "react";
import type { ApiTask } from "@/lib/api";

interface TaskActionSheetProps {
  task: ApiTask;
  onClose: () => void;
  onSnooze: (id: string, options: { hours?: number; until?: string }) => void;
  onDefer: (id: string) => void;
  onWaiting: (id: string, waitingOn: string) => void;
  onArchive: (id: string) => void;
}

type SubMenu = null | "snooze" | "waiting";

export function TaskActionSheet({
  task,
  onClose,
  onSnooze,
  onDefer,
  onWaiting,
  onArchive,
}: TaskActionSheetProps) {
  const [subMenu, setSubMenu] = useState<SubMenu>(null);
  const [waitingName, setWaitingName] = useState("");

  function handleSnoozeOption(hours: number) {
    onSnooze(task.id, { hours });
    onClose();
  }

  function handleSnoozeNextWeek() {
    const nextMon = new Date();
    nextMon.setDate(nextMon.getDate() + ((8 - nextMon.getDay()) % 7 || 7));
    nextMon.setHours(9, 0, 0, 0);
    onSnooze(task.id, { until: nextMon.toISOString() });
    onClose();
  }

  function handleDefer() {
    onDefer(task.id);
    onClose();
  }

  function handleWaitingSubmit() {
    const name = waitingName.trim();
    if (!name) return;
    onWaiting(task.id, name);
    onClose();
  }

  function handleArchive() {
    onArchive(task.id);
    onClose();
  }

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-50"
        style={{ backgroundColor: "rgba(0,0,0,0.3)" }}
        onClick={onClose}
      />

      {/* Sheet */}
      <div
        className="fixed left-0 right-0 bottom-0 z-50 action-sheet-enter"
        style={{
          backgroundColor: "var(--bg-primary)",
          borderRadius: "16px 16px 0 0",
          borderTop: "0.5px solid var(--border-color)",
          paddingBottom: "env(safe-area-inset-bottom)",
        }}
      >
        {/* Handle bar */}
        <div className="flex justify-center pt-2 pb-1">
          <div
            className="rounded-full"
            style={{
              width: 36,
              height: 4,
              backgroundColor: "var(--text-tertiary)",
              opacity: 0.5,
            }}
          />
        </div>

        {/* Task title */}
        <div className="px-4 pb-2">
          <p
            className="font-medium truncate"
            style={{ fontSize: 14, color: "var(--text-primary)" }}
          >
            {task.title}
          </p>
        </div>

        {/* Main actions or sub-menu */}
        {subMenu === null && (
          <div className="px-4 pb-4 flex flex-col gap-1">
            <button
              onClick={() => setSubMenu("snooze")}
              className="flex items-center gap-3 px-3 py-3 rounded-[10px] transition-colors hover:bg-[var(--bg-tertiary)] active:bg-[var(--bg-tertiary)]"
            >
              <div
                className="flex items-center justify-center rounded-full"
                style={{
                  width: 36,
                  height: 36,
                  backgroundColor: "var(--due-soon-bg)",
                }}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="var(--due-soon-text)"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="12" cy="12" r="10" />
                  <path d="M12 6v6l4 2" />
                </svg>
              </div>
              <div className="text-left">
                <div style={{ fontSize: 14, color: "var(--text-primary)" }}>
                  Snooze
                </div>
                <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                  Hide and resurface later
                </div>
              </div>
            </button>

            <button
              onClick={handleDefer}
              className="flex items-center gap-3 px-3 py-3 rounded-[10px] transition-colors hover:bg-[var(--bg-tertiary)] active:bg-[var(--bg-tertiary)]"
            >
              <div
                className="flex items-center justify-center rounded-full"
                style={{
                  width: 36,
                  height: 36,
                  backgroundColor: "var(--family-bg)",
                }}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="var(--family-text)"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
              </div>
              <div className="text-left">
                <div style={{ fontSize: 14, color: "var(--text-primary)" }}>
                  Defer
                </div>
                <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                  Someday / maybe — review in 30 days
                </div>
              </div>
            </button>

            <button
              onClick={() => setSubMenu("waiting")}
              className="flex items-center gap-3 px-3 py-3 rounded-[10px] transition-colors hover:bg-[var(--bg-tertiary)] active:bg-[var(--bg-tertiary)]"
            >
              <div
                className="flex items-center justify-center rounded-full"
                style={{
                  width: 36,
                  height: 36,
                  backgroundColor: "var(--work-bg)",
                }}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="var(--work-text)"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                  <circle cx="12" cy="7" r="4" />
                </svg>
              </div>
              <div className="text-left">
                <div style={{ fontSize: 14, color: "var(--text-primary)" }}>
                  Waiting on...
                </div>
                <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                  Delegated — waiting for someone
                </div>
              </div>
            </button>

            <button
              onClick={handleArchive}
              className="flex items-center gap-3 px-3 py-3 rounded-[10px] transition-colors hover:bg-[var(--bg-tertiary)] active:bg-[var(--bg-tertiary)]"
            >
              <div
                className="flex items-center justify-center rounded-full"
                style={{
                  width: 36,
                  height: 36,
                  backgroundColor: "var(--overdue-bg)",
                }}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="var(--overdue-text)"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                  <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                </svg>
              </div>
              <div className="text-left">
                <div style={{ fontSize: 14, color: "var(--text-primary)" }}>
                  Archive
                </div>
                <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                  Remove from your task list
                </div>
              </div>
            </button>
          </div>
        )}

        {/* Snooze sub-menu */}
        {subMenu === "snooze" && (
          <div className="px-4 pb-4 flex flex-col gap-1">
            <button
              onClick={() => setSubMenu(null)}
              className="flex items-center gap-2 px-3 py-2 mb-1"
              style={{ fontSize: 13, color: "var(--text-secondary)" }}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              >
                <path d="m15 18-6-6 6-6" />
              </svg>
              Back
            </button>
            {[
              { label: "Later today", subtitle: "In 4 hours", hours: 4 },
              { label: "Tomorrow morning", subtitle: "9:00 AM", hours: -1 },
              { label: "Next week", subtitle: "Monday 9:00 AM", hours: -2 },
            ].map((opt) => (
              <button
                key={opt.label}
                onClick={() => {
                  if (opt.hours === -1) {
                    // Tomorrow 9am
                    const tomorrow = new Date();
                    tomorrow.setDate(tomorrow.getDate() + 1);
                    tomorrow.setHours(9, 0, 0, 0);
                    onSnooze(task.id, { until: tomorrow.toISOString() });
                    onClose();
                  } else if (opt.hours === -2) {
                    handleSnoozeNextWeek();
                  } else {
                    handleSnoozeOption(opt.hours);
                  }
                }}
                className="flex items-center justify-between px-3 py-3 rounded-[10px] transition-colors active:bg-[var(--bg-tertiary)]"
              >
                <span style={{ fontSize: 14, color: "var(--text-primary)" }}>
                  {opt.label}
                </span>
                <span style={{ fontSize: 12, color: "var(--text-tertiary)" }}>
                  {opt.subtitle}
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Waiting sub-menu */}
        {subMenu === "waiting" && (
          <div className="px-4 pb-4">
            <button
              onClick={() => setSubMenu(null)}
              className="flex items-center gap-2 px-3 py-2 mb-2"
              style={{ fontSize: 13, color: "var(--text-secondary)" }}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              >
                <path d="m15 18-6-6 6-6" />
              </svg>
              Back
            </button>
            <div className="flex gap-2">
              <input
                type="text"
                value={waitingName}
                onChange={(e) => setWaitingName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleWaitingSubmit();
                }}
                placeholder="Who are you waiting on?"
                autoFocus
                className="flex-1 bg-transparent outline-none px-3 py-2.5 rounded-[10px] border-thin"
                style={{
                  fontSize: 14,
                  color: "var(--text-primary)",
                }}
              />
              <button
                onClick={handleWaitingSubmit}
                disabled={!waitingName.trim()}
                className="shrink-0 rounded-[10px] px-4 py-2.5 font-medium"
                style={{
                  fontSize: 14,
                  backgroundColor: waitingName.trim()
                    ? "var(--work-border)"
                    : "var(--bg-tertiary)",
                  color: waitingName.trim() ? "#fff" : "var(--text-tertiary)",
                }}
              >
                Save
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
