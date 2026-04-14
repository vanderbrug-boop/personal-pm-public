"use client";

import { useState, useEffect, useCallback } from "react";
import type { ApiProject } from "@/lib/api";
import { api } from "@/lib/api";
import { LIFE_AREA_LABELS } from "@/lib/colors";
import type { LifeArea } from "@/lib/types";

interface ProjectListProps {
  onProjectTap: (project: ApiProject) => void;
  onCreateProject: () => void;
  refreshKey?: number;
}

export function ProjectList({ onProjectTap, onCreateProject, refreshKey }: ProjectListProps) {
  const [projects, setProjects] = useState<ApiProject[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const data = await api.getProjects("active");
      setProjects(data);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  return (
    <section className="px-4 py-2">
      <div className="flex items-center gap-2 mb-2">
        <h2
          className="font-semibold"
          style={{ fontSize: 14, color: "var(--text-primary)" }}
        >
          Projects
        </h2>
        {projects.length > 0 && (
          <span
            className="rounded-full px-2 py-0.5"
            style={{
              fontSize: 11,
              backgroundColor: "var(--bg-tertiary)",
              color: "var(--text-secondary)",
            }}
          >
            {projects.length}
          </span>
        )}
        <div className="flex-1" />
        <button
          onClick={onCreateProject}
          className="flex items-center justify-center rounded-full transition-colors active:scale-95"
          style={{
            width: 28,
            height: 28,
            backgroundColor: "var(--bg-tertiary)",
            color: "var(--text-secondary)",
          }}
          aria-label="Create project"
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
          >
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
      </div>

      {loading ? (
        <div className="flex gap-3 overflow-x-auto -mx-4 px-4 pb-1">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="skeleton shrink-0"
              style={{ width: 200, height: 80, borderRadius: 10 }}
            />
          ))}
        </div>
      ) : projects.length === 0 ? (
        <button
          onClick={onCreateProject}
          className="w-full rounded-[10px] border-thin py-4 flex flex-col items-center gap-1.5 transition-opacity active:opacity-70"
          style={{ backgroundColor: "var(--bg-secondary)" }}
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="var(--text-tertiary)"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
            <path d="M12 11v6M9 14h6" />
          </svg>
          <span style={{ fontSize: 13, color: "var(--text-secondary)", fontWeight: 500 }}>
            Create your first project
          </span>
          <span style={{ fontSize: 11, color: "var(--text-tertiary)" }}>
            Group related tasks together
          </span>
        </button>
      ) : (
        <div className="flex gap-3 overflow-x-auto -mx-4 px-4 pb-1 snap-x snap-mandatory" style={{ scrollbarWidth: "none" }}>
          {projects.map((project) => (
            <ProjectCard
              key={project.id}
              project={project}
              onTap={() => onProjectTap(project)}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function ProjectCard({
  project,
  onTap,
}: {
  project: ApiProject;
  onTap: () => void;
}) {
  const category = project.category as LifeArea;
  const progress =
    project.task_count > 0
      ? Math.round((project.completed_count / project.task_count) * 100)
      : 0;

  return (
    <button
      onClick={onTap}
      className="shrink-0 snap-start rounded-[10px] border-thin p-3 text-left transition-opacity active:opacity-80"
      style={{
        width: 200,
        backgroundColor: "var(--bg-secondary)",
      }}
    >
      <div className="flex items-start justify-between gap-2 mb-1.5">
        <span
          className="font-medium truncate"
          style={{ fontSize: 13, color: "var(--text-primary)", lineHeight: 1.3 }}
        >
          {project.name}
        </span>
        <span
          className="shrink-0 inline-flex items-center rounded-full px-1.5 py-0.5"
          style={{
            fontSize: 10,
            backgroundColor: `var(--${category}-bg)`,
            color: `var(--${category}-text)`,
          }}
        >
          {LIFE_AREA_LABELS[category] || category}
        </span>
      </div>

      {/* Progress bar */}
      <div className="flex items-center gap-2 mb-1.5">
        <div
          className="flex-1 rounded-full overflow-hidden"
          style={{ height: 3, backgroundColor: "var(--bg-tertiary)" }}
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
        <span style={{ fontSize: 10, color: "var(--text-tertiary)" }}>
          {project.completed_count}/{project.task_count}
        </span>
      </div>

      {project.description && (
        <p
          className="truncate"
          style={{ fontSize: 11, color: "var(--text-tertiary)" }}
        >
          {project.description}
        </p>
      )}
    </button>
  );
}
