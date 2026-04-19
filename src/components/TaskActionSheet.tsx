"use client";

import { useState, useEffect } from "react";
import type { ApiTask, ApiProject } from "@/lib/api";
import { api } from "@/lib/api";
import { LIFE_AREA_LABELS } from "@/lib/colors";

interface TaskActionSheetProps {
  task: ApiTask;
  onClose: () => void;
  onSnooze: (id: string, options: { hours?: number; until?: string }) => void;
  onDefer: (id: string) => void;
  onWaiting: (id: string, waitingOn: string) => void;
  onArchive: (id: string) => void;
  onUpdate: (id: string, updates: Partial<ApiTask>) => void;
}

type SubMenu = null | "snooze" | "waiting" | "category" | "priority" | "due" | "project";

const CATEGORIES = [
  { value: "work", label: LIFE_AREA_LABELS.work, color: "var(--work-border)" },
  { value: "home", label: LIFE_AREA_LABELS.home, color: "var(--home-border)" },
  { value: "family", label: LIFE_AREA_LABELS.family, color: "var(--family-border)" },
  { value: "creative", label: LIFE_AREA_LABELS.creative, color: "var(--creative-border)" },
] as const;

const PRIORITIES = [
  { value: "critical", label: "Critical", desc: "Blocking others or due today", color: "var(--overdue-text)" },
  { value: "high", label: "High", desc: "Due this week", color: "var(--due-soon-text)" },
  { value: "medium", label: "Medium", desc: "Should do soon", color: "var(--text-secondary)" },
  { value: "low", label: "Low", desc: "Nice to have", color: "var(--text-tertiary)" },
] as const;

export function TaskActionSheet({
  task,
  onClose,
  onSnooze,
  onDefer,
  onWaiting,
  onArchive,
  onUpdate,
}: TaskActionSheetProps) {
  const [subMenu, setSubMenu] = useState<SubMenu>(null);
  const [waitingName, setWaitingName] = useState("");
  const [projects, setProjects] = useState<ApiProject[]>([]);

  useEffect(() => {
    api.getProjects("active").then(setProjects).catch(() => {});
  }, []);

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

  function handleCategoryChange(category: string) {
    onUpdate(task.id, { category } as Partial<ApiTask>);
    onClose();
  }

  function handlePriorityChange(priority: string) {
    onUpdate(task.id, { priority } as Partial<ApiTask>);
    onClose();
  }

  function handleDueDate(date: string | null) {
    onUpdate(task.id, { due_date: date } as Partial<ApiTask>);
    onClose();
  }

  const backButton = (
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
  );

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
          <div className="flex gap-2 mt-1">
            <span
              className="inline-flex items-center rounded-full px-2 py-0.5"
              style={{
                fontSize: 10,
                backgroundColor: `var(--${task.category === "work" ? "work" : task.category === "family" ? "family" : task.category === "creative" ? "creative" : "home"}-bg)`,
                color: `var(--${task.category === "work" ? "work" : task.category === "family" ? "family" : task.category === "creative" ? "creative" : "home"}-text)`,
              }}
            >
              {LIFE_AREA_LABELS[task.category as keyof typeof LIFE_AREA_LABELS] || (task.category.charAt(0).toUpperCase() + task.category.slice(1))}
            </span>
            <span
              className="inline-flex items-center rounded-full px-2 py-0.5"
              style={{
                fontSize: 10,
                backgroundColor: "var(--bg-tertiary)",
                color: "var(--text-secondary)",
              }}
            >
              {task.priority}
            </span>
            {task.due_date && (
              <span
                className="inline-flex items-center rounded-full px-2 py-0.5"
                style={{
                  fontSize: 10,
                  backgroundColor: "var(--bg-tertiary)",
                  color: "var(--text-secondary)",
                }}
              >
                Due {task.due_date}
              </span>
            )}
          </div>
        </div>

        {/* Main actions */}
        {subMenu === null && (
          <div className="px-4 pb-4 flex flex-col gap-1">
            {/* Category */}
            <ActionButton
              icon={
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--creative-text)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />
                </svg>
              }
              iconBg="var(--creative-bg)"
              label="Category"
              subtitle={LIFE_AREA_LABELS[task.category as keyof typeof LIFE_AREA_LABELS] || (task.category.charAt(0).toUpperCase() + task.category.slice(1))}
              onClick={() => setSubMenu("category")}
            />

            {/* Priority */}
            <ActionButton
              icon={
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--due-soon-text)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
                </svg>
              }
              iconBg="var(--due-soon-bg)"
              label="Priority"
              subtitle={task.priority.charAt(0).toUpperCase() + task.priority.slice(1)}
              onClick={() => setSubMenu("priority")}
            />

            {/* Due date */}
            <ActionButton
              icon={
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--on-track-text)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" />
                </svg>
              }
              iconBg="var(--on-track-bg)"
              label="Due date"
              subtitle={task.due_date || "None"}
              onClick={() => setSubMenu("due")}
            />

            {/* Project */}
            <ActionButton
              icon={
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--family-text)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                </svg>
              }
              iconBg="var(--family-bg)"
              label="Project"
              subtitle={
                task.project_id
                  ? projects.find((p) => p.id === task.project_id)?.name || "Assigned"
                  : "None"
              }
              onClick={() => setSubMenu("project")}
            />

            <div className="my-1" style={{ borderTop: "0.5px solid var(--border-color)" }} />

            {/* Snooze */}
            <ActionButton
              icon={
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--due-soon-text)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" />
                </svg>
              }
              iconBg="var(--due-soon-bg)"
              label="Snooze"
              subtitle="Hide and resurface later"
              onClick={() => setSubMenu("snooze")}
            />

            {/* Defer */}
            <ActionButton
              icon={
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--family-text)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
              }
              iconBg="var(--family-bg)"
              label="Defer"
              subtitle="Someday / maybe — review in 30 days"
              onClick={handleDefer}
            />

            {/* Waiting on */}
            <ActionButton
              icon={
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--work-text)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" />
                </svg>
              }
              iconBg="var(--work-bg)"
              label="Waiting on..."
              subtitle="Delegated — waiting for someone"
              onClick={() => setSubMenu("waiting")}
            />

            {/* Archive */}
            <ActionButton
              icon={
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--overdue-text)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                </svg>
              }
              iconBg="var(--overdue-bg)"
              label="Archive"
              subtitle="Remove from your task list"
              onClick={handleArchive}
            />
          </div>
        )}

        {/* Category sub-menu */}
        {subMenu === "category" && (
          <div className="px-4 pb-4 flex flex-col gap-1">
            {backButton}
            {CATEGORIES.map((cat) => (
              <button
                key={cat.value}
                onClick={() => handleCategoryChange(cat.value)}
                className="flex items-center justify-between px-3 py-3 rounded-[10px] transition-colors active:bg-[var(--bg-tertiary)]"
              >
                <div className="flex items-center gap-3">
                  <div
                    className="rounded-full"
                    style={{
                      width: 12,
                      height: 12,
                      backgroundColor: cat.color,
                    }}
                  />
                  <span style={{ fontSize: 14, color: "var(--text-primary)" }}>
                    {cat.label}
                  </span>
                </div>
                {task.category === cat.value && (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--work-border)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                )}
              </button>
            ))}
          </div>
        )}

        {/* Priority sub-menu */}
        {subMenu === "priority" && (
          <div className="px-4 pb-4 flex flex-col gap-1">
            {backButton}
            {PRIORITIES.map((pri) => (
              <button
                key={pri.value}
                onClick={() => handlePriorityChange(pri.value)}
                className="flex items-center justify-between px-3 py-3 rounded-[10px] transition-colors active:bg-[var(--bg-tertiary)]"
              >
                <div className="text-left">
                  <div style={{ fontSize: 14, color: pri.color, fontWeight: 500 }}>
                    {pri.label}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                    {pri.desc}
                  </div>
                </div>
                {task.priority === pri.value && (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--work-border)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                )}
              </button>
            ))}
          </div>
        )}

        {/* Due date sub-menu */}
        {subMenu === "due" && (
          <div className="px-4 pb-4 flex flex-col gap-1">
            {backButton}
            {[
              { label: "Today", date: todayStr() },
              { label: "Tomorrow", date: tomorrowStr() },
              { label: "This Friday", date: nextFridayStr() },
              { label: "Next week", date: nextMondayStr() },
              { label: "No due date", date: null },
            ].map((opt) => (
              <button
                key={opt.label}
                onClick={() => handleDueDate(opt.date)}
                className="flex items-center justify-between px-3 py-3 rounded-[10px] transition-colors active:bg-[var(--bg-tertiary)]"
              >
                <span style={{ fontSize: 14, color: "var(--text-primary)" }}>
                  {opt.label}
                </span>
                <span style={{ fontSize: 12, color: "var(--text-tertiary)" }}>
                  {opt.date || ""}
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Snooze sub-menu */}
        {subMenu === "snooze" && (
          <div className="px-4 pb-4 flex flex-col gap-1">
            {backButton}
            {[
              { label: "Later today", subtitle: "In 4 hours", hours: 4 },
              { label: "Tomorrow morning", subtitle: "9:00 AM", hours: -1 },
              { label: "Next week", subtitle: "Monday 9:00 AM", hours: -2 },
            ].map((opt) => (
              <button
                key={opt.label}
                onClick={() => {
                  if (opt.hours === -1) {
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
            {backButton}
            <div className="flex gap-2 mt-1">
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

        {/* Project sub-menu */}
        {subMenu === "project" && (
          <div className="px-4 pb-4 flex flex-col gap-1">
            {backButton}
            {/* No project option */}
            <button
              onClick={() => {
                onUpdate(task.id, { project_id: null } as Partial<ApiTask>);
                onClose();
              }}
              className="flex items-center justify-between px-3 py-3 rounded-[10px] transition-colors active:bg-[var(--bg-tertiary)]"
            >
              <span style={{ fontSize: 14, color: "var(--text-secondary)" }}>
                No project
              </span>
              {!task.project_id && (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--work-border)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              )}
            </button>
            {projects.map((project) => (
              <button
                key={project.id}
                onClick={() => {
                  if (task.project_id === project.id) {
                    onUpdate(task.id, { project_id: null } as Partial<ApiTask>);
                  } else {
                    onUpdate(task.id, { project_id: project.id } as Partial<ApiTask>);
                  }
                  onClose();
                }}
                className="flex items-center justify-between px-3 py-3 rounded-[10px] transition-colors active:bg-[var(--bg-tertiary)]"
              >
                <div className="flex items-center gap-3">
                  <div
                    className="rounded-full"
                    style={{
                      width: 12,
                      height: 12,
                      backgroundColor: `var(--${project.category}-border)`,
                    }}
                  />
                  <div className="text-left">
                    <span style={{ fontSize: 14, color: "var(--text-primary)" }}>
                      {project.name}
                    </span>
                    <span style={{ fontSize: 11, color: "var(--text-tertiary)", marginLeft: 6 }}>
                      {project.task_count} task{project.task_count !== 1 ? "s" : ""}
                    </span>
                  </div>
                </div>
                {task.project_id === project.id && (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--work-border)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                )}
              </button>
            ))}
            {projects.length === 0 && (
              <div
                className="px-3 py-4 text-center rounded-[10px]"
                style={{ fontSize: 13, color: "var(--text-tertiary)", backgroundColor: "var(--bg-secondary)" }}
              >
                No projects yet. Create one from the Projects section.
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}

// --- Reusable action button ---
function ActionButton({
  icon,
  iconBg,
  label,
  subtitle,
  onClick,
}: {
  icon: React.ReactNode;
  iconBg: string;
  label: string;
  subtitle: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-3 px-3 py-2.5 rounded-[10px] transition-colors hover:bg-[var(--bg-tertiary)] active:bg-[var(--bg-tertiary)]"
    >
      <div
        className="flex items-center justify-center rounded-full shrink-0"
        style={{ width: 36, height: 36, backgroundColor: iconBg }}
      >
        {icon}
      </div>
      <div className="text-left min-w-0">
        <div style={{ fontSize: 14, color: "var(--text-primary)" }}>{label}</div>
        <div className="truncate" style={{ fontSize: 12, color: "var(--text-secondary)" }}>
          {subtitle}
        </div>
      </div>
    </button>
  );
}

// --- Date helpers ---
function todayStr(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
}

function tomorrowStr(): string {
  const d = new Date(Date.now() + 86400000);
  return d.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
}

function nextFridayStr(): string {
  const now = new Date();
  const day = now.getDay(); // 0=Sun
  const daysUntilFri = day <= 5 ? 5 - day : 5 + 7 - day;
  const fri = new Date(now.getTime() + daysUntilFri * 86400000);
  return fri.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
}

function nextMondayStr(): string {
  const now = new Date();
  const day = now.getDay();
  const daysUntilMon = day === 0 ? 1 : 8 - day;
  const mon = new Date(now.getTime() + daysUntilMon * 86400000);
  return mon.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
}
