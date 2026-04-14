"use client";

import { useState, useEffect } from "react";
import type { ApiTask, ApiTaskInteraction } from "@/lib/api";
import { api } from "@/lib/api";
import { LIFE_AREA_LABELS } from "@/lib/colors";
import type { LifeArea } from "@/lib/types";

interface TaskDetailPanelProps {
  task: ApiTask | null;
  onClose: () => void;
  onComplete: (id: string) => void;
  onActionSheet: (task: ApiTask) => void;
  projectName?: string;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: d.getFullYear() !== new Date().getFullYear() ? "numeric" : undefined,
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatAge(iso: string): string {
  const days = Math.floor(
    (Date.now() - new Date(iso).getTime()) / 86400000
  );
  if (days === 0) return "Today";
  if (days === 1) return "1 day ago";
  if (days < 30) return `${days} days ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 8) return `${weeks} weeks ago`;
  const months = Math.floor(days / 30);
  return `${months} months ago`;
}

function formatInteraction(action: string, details: string | null): string {
  try {
    const d = details ? JSON.parse(details) : null;
    switch (action) {
      case "completed":
        return "Marked as done";
      case "archived":
        return "Archived";
      case "snoozed":
        return d?.until ? `Snoozed until ${formatDate(d.until)}` : "Snoozed";
      case "deferred":
        return d?.review_date
          ? `Deferred until ${formatDate(d.review_date)}`
          : "Deferred to someday";
      case "category_changed":
        return `Category: ${d?.from} → ${d?.to}`;
      case "priority_changed":
        return `Priority: ${d?.from} → ${d?.to}`;
      case "due_date_changed":
        return `Due date: ${d?.from || "none"} → ${d?.to || "none"}`;
      default:
        return action.replace(/_/g, " ");
    }
  } catch {
    return action.replace(/_/g, " ");
  }
}

export function TaskDetailPanel({
  task,
  onClose,
  onComplete,
  onActionSheet,
  projectName,
}: TaskDetailPanelProps) {
  const [interactions, setInteractions] = useState<ApiTaskInteraction[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!task) {
      setInteractions([]);
      return;
    }
    setLoading(true);
    api
      .getTaskDetail(task.id)
      .then((detail) => {
        setInteractions(detail.interactions);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [task]);

  if (!task) return null;

  const category = task.category as LifeArea;
  const age = formatAge(task.created_at);

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-50"
        style={{ backgroundColor: "rgba(0,0,0,0.3)" }}
        onClick={onClose}
      />

      {/* Panel */}
      <div
        className="fixed left-0 right-0 bottom-0 z-50 flex flex-col action-sheet-enter"
        style={{
          backgroundColor: "var(--bg-primary)",
          borderRadius: "16px 16px 0 0",
          borderTop: "0.5px solid var(--border-color)",
          maxHeight: "80dvh",
          paddingBottom: "env(safe-area-inset-bottom)",
        }}
      >
        {/* Handle bar */}
        <div className="flex justify-center pt-2 pb-1 shrink-0">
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

        {/* Scrollable content */}
        <div className="flex-1 overflow-y-auto px-5 pb-4">
          {/* Category + priority badges */}
          <div className="flex items-center gap-2 mb-2 mt-1">
            <span
              className="inline-flex items-center rounded-full px-2.5 py-0.5 font-medium"
              style={{
                fontSize: 11,
                backgroundColor: `var(--${category}-bg)`,
                color: `var(--${category}-text)`,
                border: `1px solid var(--${category}-border)`,
              }}
            >
              {LIFE_AREA_LABELS[category] || category}
            </span>
            <span
              className="inline-flex items-center rounded-full px-2.5 py-0.5"
              style={{
                fontSize: 11,
                backgroundColor: "var(--bg-tertiary)",
                color: "var(--text-secondary)",
              }}
            >
              {task.priority}
            </span>
            <span
              className="inline-flex items-center rounded-full px-2.5 py-0.5"
              style={{
                fontSize: 11,
                backgroundColor: "var(--bg-tertiary)",
                color: "var(--text-tertiary)",
              }}
            >
              {task.source}
            </span>
            {projectName && (
              <span
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5"
                style={{
                  fontSize: 11,
                  backgroundColor: "var(--family-bg)",
                  color: "var(--family-text)",
                }}
              >
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                </svg>
                {projectName}
              </span>
            )}
          </div>

          {/* Title */}
          <h2
            className="font-semibold mb-1"
            style={{ fontSize: 17, color: "var(--text-primary)", lineHeight: 1.3 }}
          >
            {task.title}
          </h2>

          {/* Meta row */}
          <div
            className="flex flex-wrap gap-x-4 gap-y-1 mb-4"
            style={{ fontSize: 12, color: "var(--text-secondary)" }}
          >
            <span>Created {age}</span>
            {task.due_date && (
              <span>
                Due{" "}
                {new Date(task.due_date).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                })}
              </span>
            )}
            {task.waiting_on && (
              <span
                style={{ color: "var(--due-soon-text)" }}
              >
                Waiting on {task.waiting_on}
              </span>
            )}
            {task.status !== "open" && (
              <span>Status: {task.status.replace("_", " ")}</span>
            )}
          </div>

          {/* Description */}
          {task.description && (
            <div className="mb-4">
              <div
                className="uppercase tracking-wider font-semibold mb-1.5"
                style={{ fontSize: 10, color: "var(--text-tertiary)" }}
              >
                Description
              </div>
              <p
                className="rounded-[8px] px-3 py-2"
                style={{
                  fontSize: 13,
                  color: "var(--text-primary)",
                  backgroundColor: "var(--bg-secondary)",
                  lineHeight: 1.5,
                }}
              >
                {task.description}
              </p>
            </div>
          )}

          {/* Notes */}
          {task.notes && (
            <div className="mb-4">
              <div
                className="uppercase tracking-wider font-semibold mb-1.5"
                style={{ fontSize: 10, color: "var(--text-tertiary)" }}
              >
                Notes
              </div>
              <p
                className="rounded-[8px] px-3 py-2"
                style={{
                  fontSize: 13,
                  color: "var(--text-primary)",
                  backgroundColor: "var(--bg-secondary)",
                  lineHeight: 1.5,
                }}
              >
                {task.notes}
              </p>
            </div>
          )}

          {/* Source link */}
          {task.source_url && (
            <div className="mb-4">
              <a
                href={task.source_url}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex items-center gap-1.5 rounded-[8px] px-3 py-2"
                style={{
                  fontSize: 12,
                  color: "var(--work-text)",
                  backgroundColor: "var(--work-bg)",
                }}
              >
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                  <polyline points="15 3 21 3 21 9" />
                  <line x1="10" y1="14" x2="21" y2="3" />
                </svg>
                Open in {task.source === "email" ? "Outlook" : task.source === "slack" ? "Slack" : task.source}
              </a>
            </div>
          )}

          {/* Activity history */}
          <div>
            <div
              className="uppercase tracking-wider font-semibold mb-2"
              style={{ fontSize: 10, color: "var(--text-tertiary)" }}
            >
              Activity
            </div>
            {loading ? (
              <div
                className="skeleton"
                style={{ height: 60, borderRadius: 8 }}
              />
            ) : interactions.length === 0 ? (
              <div
                className="rounded-[8px] px-3 py-3 text-center"
                style={{
                  fontSize: 12,
                  color: "var(--text-tertiary)",
                  backgroundColor: "var(--bg-secondary)",
                }}
              >
                No activity recorded yet
              </div>
            ) : (
              <div className="relative pl-4">
                {/* Timeline line */}
                <div
                  className="absolute left-[5px] top-1 bottom-1"
                  style={{
                    width: 1,
                    backgroundColor: "var(--border-color)",
                  }}
                />
                {interactions.map((i) => (
                  <div key={i.id} className="relative flex items-start gap-3 pb-3">
                    {/* Dot */}
                    <div
                      className="absolute rounded-full shrink-0"
                      style={{
                        width: 7,
                        height: 7,
                        left: -13,
                        top: 5,
                        backgroundColor:
                          i.action === "completed"
                            ? "var(--on-track-text)"
                            : i.action === "archived"
                              ? "var(--overdue-text)"
                              : "var(--text-tertiary)",
                      }}
                    />
                    <div className="flex-1 min-w-0">
                      <div
                        style={{
                          fontSize: 13,
                          color: "var(--text-primary)",
                        }}
                      >
                        {formatInteraction(i.action, i.details)}
                      </div>
                      <div style={{ fontSize: 11, color: "var(--text-tertiary)" }}>
                        {formatDate(i.created_at)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Bottom action bar */}
        <div
          className="shrink-0 flex gap-2 px-5 py-3"
          style={{ borderTop: "0.5px solid var(--border-color)" }}
        >
          <button
            onClick={() => {
              onClose();
              onComplete(task.id);
            }}
            className="flex-1 rounded-[10px] py-2.5 font-medium"
            style={{
              fontSize: 14,
              backgroundColor: "var(--on-track-bg)",
              color: "var(--on-track-text)",
            }}
          >
            Mark Done
          </button>
          <button
            onClick={() => {
              onClose();
              setTimeout(() => onActionSheet(task), 200);
            }}
            className="flex-1 rounded-[10px] py-2.5 font-medium"
            style={{
              fontSize: 14,
              backgroundColor: "var(--bg-tertiary)",
              color: "var(--text-primary)",
            }}
          >
            Actions
          </button>
        </div>
      </div>
    </>
  );
}
