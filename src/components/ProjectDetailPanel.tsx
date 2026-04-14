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

export function ProjectDetailPanel({
  project,
  onClose,
  onComplete,
  onActionSheet,
  onTaskTap,
}: ProjectDetailPanelProps) {
  const [detail, setDetail] = useState<ApiProjectDetail | null>(null);
  const [loading, setLoading] = useState(false);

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
  }, [loadDetail]);

  if (!project) return null;

  const category = project.category as LifeArea;
  const activeTasks = detail?.tasks.filter((t) => t.status !== "done") || [];
  const doneTasks = detail?.tasks.filter((t) => t.status === "done") || [];
  const progress =
    project.task_count > 0
      ? Math.round((project.completed_count / project.task_count) * 100)
      : 0;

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
                  No tasks in this project yet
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
      </div>
    </>
  );
}
