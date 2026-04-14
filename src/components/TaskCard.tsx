"use client";

import { useEffect, useState, useRef } from "react";
import type { ApiTask } from "@/lib/api";
import { LIFE_AREA_LABELS } from "@/lib/colors";
import type { LifeArea } from "@/lib/types";
import { hapticSuccess, hapticMedium, hapticWarning } from "@/lib/haptics";

interface TaskCardProps {
  task: ApiTask;
  onComplete?: (id: string) => void;
  onActionSheet?: (task: ApiTask) => void;
  onTap?: (task: ApiTask) => void;
  projectName?: string;
}

const SOURCE_ICONS: Record<string, { label: string; icon: string }> = {
  slack: { label: "Slack", icon: "💬" },
  email: { label: "Email", icon: "✉️" },
  onenote: { label: "OneNote", icon: "📓" },
  calendar: { label: "Calendar", icon: "📅" },
  agent: { label: "Agent", icon: "🤖" },
  // manual has no icon — user created it themselves
};

function getUrgency(task: ApiTask): "overdue" | "dueSoon" | "onTrack" {
  const now = new Date();
  const threeDays = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);

  if (task.due_date) {
    const due = new Date(task.due_date);
    if (due < now) return "overdue";
    if (due < threeDays) return "dueSoon";
  }

  const ageDays = Math.floor(
    (now.getTime() - new Date(task.created_at).getTime()) /
      (1000 * 60 * 60 * 24)
  );
  if (ageDays >= 7 && task.priority === "high") return "overdue";
  if (ageDays >= 5 && task.priority === "high") return "dueSoon";

  return "onTrack";
}

function formatAgeBadge(task: ApiTask): string {
  const age = Math.floor(
    (Date.now() - new Date(task.created_at).getTime()) /
      (1000 * 60 * 60 * 24)
  );
  if (age === 0) return "Today";
  if (age === 1) return "1d";
  return `${age}d`;
}

function formatDueBadge(task: ApiTask): string | null {
  if (!task.due_date) return null;
  const now = new Date();
  const due = new Date(task.due_date);
  const diff = due.getTime() - now.getTime();
  const days = Math.ceil(diff / (1000 * 60 * 60 * 24));

  if (days < 0) return `${Math.abs(days)}d overdue`;
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  if (days <= 7) {
    return `Due ${due.toLocaleDateString("en-US", { weekday: "short" })}`;
  }
  return `Due in ${days}d`;
}

function getDueUrgency(task: ApiTask): "overdue" | "dueSoon" | "onTrack" {
  if (!task.due_date) return "onTrack";
  const now = new Date();
  const due = new Date(task.due_date);
  const threeDays = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
  if (due < now) return "overdue";
  if (due < threeDays) return "dueSoon";
  return "onTrack";
}

export function TaskCard({ task, onComplete, onActionSheet, onTap, projectName }: TaskCardProps) {
  const urgency = getUrgency(task);
  const category = task.category as LifeArea;
  const [completing, setCompleting] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  useEffect(() => {
    const nav = window.navigator as { standalone?: boolean };
    const standalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      !!nav.standalone;
    setIsStandalone(standalone);
  }, []);

  // Build the best source href for this device: in standalone PWA on iOS,
  // custom URL schemes (ms-outlook:, slack:, onenote:) hand off directly
  // to the installed app without going through Safari, which avoids the
  // auth-loop trap where an in-app webview can't complete Outlook login.
  function resolveSourceHref(): string | null {
    if (!task.source_url) return null;
    if (isStandalone && task.source === "email") {
      if (task.ms_message_id) {
        return `ms-outlook://emails/open?ItemID=${encodeURIComponent(
          task.ms_message_id
        )}`;
      }
      // No message id yet (pre-backfill task) — the https webLink traps
      // the PWA in an auth loop, so at least open the Outlook app to the
      // inbox where the user can find the message manually.
      return "ms-outlook://";
    }
    return task.source_url;
  }
  const sourceHref = resolveSourceHref();
  const [swipeX, setSwipeX] = useState(0);
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);
  const isHorizontalSwipe = useRef<boolean | null>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function handleComplete() {
    if (!onComplete || completing) return;
    setCompleting(true);
    hapticSuccess();
    // Allow animation to play, then trigger the actual complete
    setTimeout(() => onComplete(task.id), 600);
  }

  function handleTouchStart(e: React.TouchEvent) {
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
    isHorizontalSwipe.current = null;

    // Start long-press timer
    if (onActionSheet) {
      longPressTimer.current = setTimeout(() => {
        hapticWarning();
        onActionSheet(task);
        touchStartX.current = null; // Cancel swipe
      }, 500);
    }
  }

  function handleTouchMove(e: React.TouchEvent) {
    // Cancel long-press on any movement
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }

    if (touchStartX.current === null || touchStartY.current === null) return;

    const deltaX = e.touches[0].clientX - touchStartX.current;
    const deltaY = e.touches[0].clientY - touchStartY.current;

    if (isHorizontalSwipe.current === null) {
      if (Math.abs(deltaX) > 10 || Math.abs(deltaY) > 10) {
        isHorizontalSwipe.current = Math.abs(deltaX) > Math.abs(deltaY);
      }
      return;
    }

    if (!isHorizontalSwipe.current) return;

    // Right swipe (complete) or left swipe (action sheet)
    setSwipeX(deltaX);
  }

  function handleTouchEnd() {
    const wasLongPress = longPressTimer.current === null && isHorizontalSwipe.current === null && swipeX === 0;
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      const wasTap = isHorizontalSwipe.current === null && Math.abs(swipeX) < 5;
      longPressTimer.current = null;

      // Clean tap — no swipe, no long-press triggered
      if (wasTap && onTap) {
        onTap(task);
        touchStartX.current = null;
        touchStartY.current = null;
        isHorizontalSwipe.current = null;
        return;
      }
    }

    if (swipeX > 120) {
      handleComplete();
    } else if (swipeX < -80 && onActionSheet) {
      hapticMedium();
      onActionSheet(task);
    }
    setSwipeX(0);
    touchStartX.current = null;
    touchStartY.current = null;
    isHorizontalSwipe.current = null;
  }

  return (
    <div className="relative overflow-hidden rounded-[8px]">
      {/* Swipe right reveal — complete */}
      {swipeX > 0 && (
        <div
          className="absolute inset-0 flex items-center pl-4 rounded-[8px]"
          style={{ backgroundColor: "var(--on-track-bg)" }}
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="var(--on-track-text)"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m5 12 5 5L20 7" />
          </svg>
        </div>
      )}

      {/* Swipe left reveal — action sheet */}
      {swipeX < 0 && (
        <div
          className="absolute inset-0 flex items-center justify-end pr-4 rounded-[8px]"
          style={{ backgroundColor: "var(--due-soon-bg)" }}
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="var(--due-soon-text)"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="12" cy="12" r="1" />
            <circle cx="19" cy="12" r="1" />
            <circle cx="5" cy="12" r="1" />
          </svg>
        </div>
      )}

      <div
        className={`flex items-start gap-3 rounded-[8px] border-thin p-3${completing ? " task-complete-out" : ""}`}
        style={{
          backgroundColor: "var(--bg-secondary)",
          transform: swipeX !== 0 ? `translateX(${swipeX}px)` : undefined,
          transition: swipeX !== 0 ? "none" : "transform 0.3s ease",
        }}
        onClick={() => onTap?.(task)}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        {/* Tap-to-complete checkbox — 44px tap target, 28px visible circle */}
        {onComplete && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleComplete();
            }}
            onTouchStart={(e) => e.stopPropagation()}
            onTouchEnd={(e) => {
              e.stopPropagation();
              // Prevent the synthetic click from also firing onTap via parent onClick
              e.preventDefault();
              handleComplete();
            }}
            className="shrink-0 flex items-center justify-center transition-all active:scale-95"
            style={{
              width: 44,
              height: 44,
              marginTop: -8,
              marginBottom: -8,
              marginLeft: -8,
            }}
            aria-label={`Mark "${task.title}" as done`}
          >
            <div
              className="flex items-center justify-center rounded-full border-thin transition-colors"
              style={{
                width: 28,
                height: 28,
                borderColor: `var(--${category}-border)`,
                backgroundColor: completing
                  ? `var(--${category}-border)`
                  : "transparent",
              }}
            >
              {completing && (
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#fff"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="m5 12 5 5L20 7" />
                </svg>
              )}
            </div>
          </button>
        )}

        {/* Life area color bar (when no checkbox) */}
        {!onComplete && (
          <div
            className="shrink-0 rounded-full mt-1"
            style={{
              width: 4,
              height: 32,
              backgroundColor: `var(--${category}-border)`,
            }}
          />
        )}

        <div className="flex-1 min-w-0">
          <div className="flex items-start gap-1">
            <div
              className="flex-1 font-medium leading-snug"
              style={{
                fontSize: 14,
                color: completing ? "var(--text-tertiary)" : "var(--text-primary)",
                textDecoration: completing ? "line-through" : "none",
                transition: "color 0.3s ease, text-decoration 0.3s ease",
              }}
            >
              {task.title}
            </div>

            {/* More actions button (visible affordance for desktop + mobile) */}
            {onActionSheet && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onActionSheet(task);
                }}
                className="shrink-0 flex items-center justify-center rounded-md transition-colors hover:bg-black/5 dark:hover:bg-white/10 active:scale-95"
                style={{
                  width: 28,
                  height: 28,
                  marginTop: -2,
                  marginRight: -4,
                }}
                aria-label={`Actions for "${task.title}"`}
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="var(--text-tertiary)"
                >
                  <circle cx="12" cy="5" r="2" />
                  <circle cx="12" cy="12" r="2" />
                  <circle cx="12" cy="19" r="2" />
                </svg>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
            <span
              className="inline-flex items-center rounded-full px-2 py-0.5"
              style={{
                fontSize: 11,
                backgroundColor: `var(--${category}-bg)`,
                color: `var(--${category}-text)`,
              }}
            >
              {LIFE_AREA_LABELS[category] || category}
            </span>

            <span
              className="inline-flex items-center rounded-full px-2 py-0.5"
              style={{
                fontSize: 11,
                backgroundColor: "var(--bg-tertiary)",
                color: "var(--text-tertiary)",
              }}
            >
              {formatAgeBadge(task)}
            </span>

            {formatDueBadge(task) && (() => {
              const dueUrg = getDueUrgency(task);
              return (
                <span
                  className="inline-flex items-center rounded-full px-2 py-0.5 font-medium"
                  style={{
                    fontSize: 11,
                    backgroundColor:
                      dueUrg === "overdue"
                        ? "var(--overdue-bg)"
                        : dueUrg === "dueSoon"
                          ? "var(--due-soon-bg)"
                          : "var(--bg-tertiary)",
                    color:
                      dueUrg === "overdue"
                        ? "var(--overdue-text)"
                        : dueUrg === "dueSoon"
                          ? "var(--due-soon-text)"
                          : "var(--text-secondary)",
                  }}
                >
                  {formatDueBadge(task)}
                </span>
              );
            })()}

            {SOURCE_ICONS[task.source] && (
              sourceHref ? (
                <a
                  href={sourceHref}
                  target={sourceHref.startsWith("http") ? "_blank" : undefined}
                  rel="noreferrer noopener"
                  onClick={(e) => e.stopPropagation()}
                  className="inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 hover:underline"
                  style={{
                    fontSize: 11,
                    backgroundColor: "var(--bg-tertiary)",
                    color: "var(--text-tertiary)",
                  }}
                  title={`Open source ${SOURCE_ICONS[task.source].label}`}
                >
                  <span style={{ fontSize: 10 }}>{SOURCE_ICONS[task.source].icon}</span>
                  {SOURCE_ICONS[task.source].label}
                </a>
              ) : (
                <span
                  className="inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5"
                  style={{
                    fontSize: 11,
                    backgroundColor: "var(--bg-tertiary)",
                    color: "var(--text-tertiary)",
                  }}
                  title={`From ${SOURCE_ICONS[task.source].label}`}
                >
                  <span style={{ fontSize: 10 }}>{SOURCE_ICONS[task.source].icon}</span>
                  {SOURCE_ICONS[task.source].label}
                </span>
              )
            )}

            {projectName && (
              <span
                className="inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5"
                style={{
                  fontSize: 11,
                  backgroundColor: "var(--family-bg)",
                  color: "var(--family-text)",
                }}
              >
                <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                </svg>
                {projectName}
              </span>
            )}

            {task.status === "waiting" && task.waiting_on && (
              <span
                className="inline-flex items-center rounded-full px-2 py-0.5"
                style={{
                  fontSize: 11,
                  backgroundColor: "var(--due-soon-bg)",
                  color: "var(--due-soon-text)",
                }}
              >
                Waiting: {task.waiting_on}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
