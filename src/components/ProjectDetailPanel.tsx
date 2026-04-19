"use client";

import { useState, useEffect, useCallback } from "react";
import type { ApiTask, ApiProject, ApiProjectDetail } from "@/lib/api";
import { api } from "@/lib/api";
import { LIFE_AREA_LABELS } from "@/lib/colors";
import type { LifeArea } from "@/lib/types";
import { TaskCard } from "./TaskCard";

interface ProjectDetailPanelProps {
  project: ApiProject | null;
  onClose: () => void;
  onComplete: (id: string) => void;
  onActionSheet: (task: ApiTask) => void;
  onTaskTap: (task: ApiTask) => void;
}

const CATEGORIES = [
  { value: "work" as const, label: LIFE_AREA_LABELS.work },
  { value: "home" as const, label: LIFE_AREA_LABELS.home },
  { value: "family" as const, label: LIFE_AREA_LABELS.family },
  { value: "creative" as const, label: LIFE_AREA_LABELS.creative },
];

export function ProjectDetailPanel({
  project,
  onClose,
  onComplete,
  onActionSheet,
  onTaskTap,
}: ProjectDetailPanelProps) {
  const [detail, setDetail] = useState<ApiProjectDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [showManage, setShowManage] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editCategory, setEditCategory] = useState("work");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!project) {
      setDetail(null);
      return;
    }
    setLoading(true);
    try {
      const d = await api.getProjectDetail(project.id);
      setDetail(d);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [project]);

  useEffect(() => {
    loadDetail();
    setShowManage(false);
    setEditing(false);
    setConfirmDelete(false);
  }, [loadDetail]);

  if (!project) return null;

  const category = project.category as LifeArea;
  const activeTasks = detail?.tasks.filter((t) => t.status !== "done") || [];
  const doneTasks = detail?.tasks.filter((t) => t.status === "done") || [];
  const progress =
    project.task_count > 0
      ? Math.round((project.completed_count / project.task_count) * 100)
      : 0;

  function startEditing() {
    setEditName(project!.name);
    setEditDesc(project!.description || "");
    setEditCategory(project!.category);
    setEditing(true);
    setShowManage(false);
  }

  async function saveEdit() {
    if (!editName.trim()) return;
    await api.updateProject(project!.id, {
      name: editName.trim(),
      description: editDesc.trim() || null,
      category: editCategory,
    } as Partial<ApiProject>);
    setEditing(false);
    onClose(); // close to refresh
  }

  async function handleComplete() {
    await api.updateProject(project!.id, { status: "completed" } as Partial<ApiProject>);
    onClose();
  }

  async function handleArchive() {
    await api.deleteProject(project!.id);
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

      {/* Panel */}
      <div
        className="fixed left-0 right-0 bottom-0 z-50 flex flex-col action-sheet-enter"
        style={{
          backgroundColor: "var(--bg-primary)",
          borderRadius: "16px 16px 0 0",
          borderTop: "0.5px solid var(--border-color)",
          maxHeight: "85dvh",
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

        {/* Editing mode */}
        {editing ? (
          <div className="px-5 pb-4">
            <h3
              className="font-semibold mb-3"
              style={{ fontSize: 15, color: "var(--text-primary)" }}
            >
              Edit Project
            </h3>
            <input
              type="text"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              placeholder="Project name"
              autoFocus
              className="w-full bg-transparent outline-none py-2.5 px-3 rounded-[10px] border-thin mb-2"
              style={{
                fontSize: 14,
                color: "var(--text-primary)",
                backgroundColor: "var(--bg-secondary)",
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") saveEdit();
              }}
            />
            <textarea
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              placeholder="Description (optional)"
              rows={2}
              className="w-full bg-transparent outline-none py-2.5 px-3 rounded-[10px] border-thin mb-3 resize-none"
              style={{
                fontSize: 13,
                color: "var(--text-primary)",
                backgroundColor: "var(--bg-secondary)",
              }}
            />
            <div className="flex gap-2 mb-4">
              {CATEGORIES.map((cat) => {
                const isActive = editCategory === cat.value;
                const c = cat.value as LifeArea;
                return (
                  <button
                    key={cat.value}
                    onClick={() => setEditCategory(cat.value)}
                    className="shrink-0 rounded-full px-3 py-1.5 transition-colors"
                    style={{
                      fontSize: 12,
                      fontWeight: isActive ? 600 : 400,
                      backgroundColor: isActive ? `var(--${c}-bg)` : "var(--bg-tertiary)",
                      color: isActive ? `var(--${c}-text)` : "var(--text-secondary)",
                      border: isActive ? `1px solid var(--${c}-border)` : "1px solid transparent",
                    }}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setEditing(false)}
                className="flex-1 rounded-[10px] py-2.5 font-medium"
                style={{
                  fontSize: 14,
                  backgroundColor: "var(--bg-tertiary)",
                  color: "var(--text-primary)",
                }}
              >
                Cancel
              </button>
              <button
                onClick={saveEdit}
                disabled={!editName.trim()}
                className="flex-1 rounded-[10px] py-2.5 font-medium transition-opacity"
                style={{
                  fontSize: 14,
                  backgroundColor: `var(--${editCategory as LifeArea}-border)`,
                  color: "#fff",
                  opacity: editName.trim() ? 1 : 0.4,
                }}
              >
                Save
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Header */}
            <div className="px-5 pb-3 shrink-0">
              <div className="flex items-center gap-2 mb-1">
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
                  {project.task_count} task{project.task_count !== 1 ? "s" : ""}
                </span>
                <div className="flex-1" />
                {/* Manage button */}
                <button
                  onClick={() => setShowManage((p) => !p)}
                  className="flex items-center justify-center rounded-md transition-colors hover:bg-black/5 dark:hover:bg-white/10 active:scale-95"
                  style={{ width: 28, height: 28 }}
                  aria-label="Manage project"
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
              </div>

              <h2
                className="font-semibold"
                style={{ fontSize: 17, color: "var(--text-primary)", lineHeight: 1.3 }}
              >
                {project.name}
              </h2>

              {project.description && (
                <p
                  className="mt-1"
                  style={{ fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.4 }}
                >
                  {project.description}
                </p>
              )}

              {/* Progress bar */}
              {project.task_count > 0 && (
                <div className="mt-2 flex items-center gap-2">
                  <div
                    className="flex-1 rounded-full overflow-hidden"
                    style={{ height: 4, backgroundColor: "var(--bg-tertiary)" }}
                  >
                    <div
                      className="rounded-full transition-all"
                      style={{
                        height: "100%",
                        width: `${progress}%`,
                        backgroundColor: `var(--${category}-border)`,
                      }}
                    />
                  </div>
                  <span style={{ fontSize: 11, color: "var(--text-tertiary)" }}>
                    {progress}%
                  </span>
                </div>
              )}

              {/* Manage actions (expandable) */}
              {showManage && (
                <div
                  className="mt-3 rounded-[10px] border-thin overflow-hidden"
                  style={{ backgroundColor: "var(--bg-secondary)" }}
                >
                  <button
                    onClick={startEditing}
                    className="w-full flex items-center gap-3 px-3 py-2.5 transition-colors active:bg-[var(--bg-tertiary)]"
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--text-secondary)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                      <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                    </svg>
                    <span style={{ fontSize: 14, color: "var(--text-primary)" }}>Edit project</span>
                  </button>
                  <div style={{ borderTop: "0.5px solid var(--border-color)" }} />
                  <button
                    onClick={handleComplete}
                    className="w-full flex items-center gap-3 px-3 py-2.5 transition-colors active:bg-[var(--bg-tertiary)]"
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--on-track-text)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="m5 12 5 5L20 7" />
                    </svg>
                    <span style={{ fontSize: 14, color: "var(--on-track-text)" }}>Mark complete</span>
                  </button>
                  <div style={{ borderTop: "0.5px solid var(--border-color)" }} />
                  {!confirmDelete ? (
                    <button
                      onClick={() => setConfirmDelete(true)}
                      className="w-full flex items-center gap-3 px-3 py-2.5 transition-colors active:bg-[var(--bg-tertiary)]"
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--overdue-text)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                        <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                      </svg>
                      <span style={{ fontSize: 14, color: "var(--overdue-text)" }}>Archive project</span>
                    </button>
                  ) : (
                    <button
                      onClick={handleArchive}
                      className="w-full flex items-center gap-3 px-3 py-2.5 transition-colors"
                      style={{ backgroundColor: "var(--overdue-bg)" }}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--overdue-text)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                        <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                      </svg>
                      <span style={{ fontSize: 14, color: "var(--overdue-text)", fontWeight: 600 }}>
                        Confirm archive (unlinks all tasks)
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Scrollable task list */}
            <div className="flex-1 overflow-y-auto px-5 pb-4">
              {loading ? (
                <div className="flex flex-col gap-2">
                  {[1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="skeleton"
                      style={{ height: 64, borderRadius: 8 }}
                    />
                  ))}
                </div>
              ) : (
                <>
                  {activeTasks.length === 0 && doneTasks.length === 0 && (
                    <div
                      className="rounded-[8px] px-3 py-6 text-center"
                      style={{
                        fontSize: 13,
                        color: "var(--text-tertiary)",
                        backgroundColor: "var(--bg-secondary)",
                      }}
                    >
                      No tasks in this project yet.
                      <br />
                      <span style={{ fontSize: 12 }}>
                        Assign tasks via the action menu on any task card.
                      </span>
                    </div>
                  )}

                  {activeTasks.length > 0 && (
                    <div className="flex flex-col gap-2">
                      {activeTasks.map((task) => (
                        <TaskCard
                          key={task.id}
                          task={task}
                          onComplete={onComplete}
                          onActionSheet={onActionSheet}
                          onTap={onTaskTap}
                        />
                      ))}
                    </div>
                  )}

                  {doneTasks.length > 0 && (
                    <div className="mt-3">
                      <div
                        className="uppercase tracking-wider font-semibold mb-2"
                        style={{ fontSize: 10, color: "var(--text-tertiary)" }}
                      >
                        Completed ({doneTasks.length})
                      </div>
                      <div className="flex flex-col gap-1.5">
                        {doneTasks.map((task) => (
                          <div
                            key={task.id}
                            className="flex items-center gap-2 rounded-[8px] px-3 py-2 opacity-50"
                            style={{ backgroundColor: "var(--bg-secondary)" }}
                          >
                            <svg
                              width="14"
                              height="14"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="var(--on-track-text)"
                              strokeWidth="2.5"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d="m5 12 5 5L20 7" />
                            </svg>
                            <span
                              className="line-through truncate"
                              style={{ fontSize: 13, color: "var(--text-secondary)" }}
                            >
                              {task.title}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
}
