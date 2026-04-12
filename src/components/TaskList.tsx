import type { ApiTask } from "@/lib/api";
import { LIFE_AREA_LABELS } from "@/lib/colors";
import type { LifeArea } from "@/lib/types";
import { TaskCard } from "./TaskCard";

interface TaskListProps {
  tasks: ApiTask[];
  completedTasks?: ApiTask[];
  showCompleted?: boolean;
  onToggleCompleted?: () => void;
  filterCategory: string;
  onFilterChange: (category: string) => void;
  onComplete?: (id: string) => void;
}

const FILTER_OPTIONS: Array<{ key: string; label: string }> = [
  { key: "all", label: "All" },
  { key: "work", label: "AcuraStem" },
  { key: "home", label: "Home" },
  { key: "family", label: "Family" },
  { key: "creative", label: "Creative" },
];

export function TaskList({
  tasks,
  completedTasks = [],
  showCompleted = false,
  onToggleCompleted,
  filterCategory,
  onFilterChange,
  onComplete,
}: TaskListProps) {
  const filteredCompleted =
    filterCategory === "all"
      ? completedTasks
      : completedTasks.filter((t) => t.category === filterCategory);

  return (
    <section className="px-4 py-2">
      {/* Section header with count */}
      <div className="flex items-center gap-2 mb-2">
        <h2
          className="font-semibold"
          style={{ fontSize: 14, color: "var(--text-primary)" }}
        >
          Tasks
        </h2>
        {tasks.length > 0 && (
          <span
            className="rounded-full px-2 py-0.5"
            style={{
              fontSize: 11,
              backgroundColor: "var(--bg-tertiary)",
              color: "var(--text-secondary)",
            }}
          >
            {tasks.length}
          </span>
        )}
      </div>

      {/* Filter chips */}
      <div className="flex gap-2 overflow-x-auto scrollbar-hide pb-2 -mx-4 px-4">
        {FILTER_OPTIONS.map((opt) => {
          const isActive = filterCategory === opt.key;
          const isCategory = opt.key !== "all";
          const category = opt.key as LifeArea;

          return (
            <button
              key={opt.key}
              onClick={() => onFilterChange(opt.key)}
              className="shrink-0 rounded-full px-3 py-1 transition-colors"
              style={{
                fontSize: 12,
                fontWeight: isActive ? 600 : 400,
                backgroundColor: isActive && isCategory
                  ? `var(--${category}-bg)`
                  : isActive
                    ? "var(--text-primary)"
                    : "var(--bg-tertiary)",
                color: isActive && isCategory
                  ? `var(--${category}-text)`
                  : isActive
                    ? "var(--bg-primary)"
                    : "var(--text-secondary)",
                border: isActive && isCategory
                  ? `1px solid var(--${category}-border)`
                  : "1px solid transparent",
              }}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {/* Task list or empty state */}
      {tasks.length === 0 ? (
        <div
          className="rounded-[12px] border-thin py-8 flex flex-col items-center justify-center gap-2"
          style={{ backgroundColor: "var(--bg-secondary)" }}
        >
          <svg
            width="32"
            height="32"
            viewBox="0 0 24 24"
            fill="none"
            stroke="var(--creative-border)"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="12" cy="12" r="10" />
            <path d="m9 12 2 2 4-4" />
          </svg>
          <span
            className="font-medium"
            style={{ fontSize: 14, color: "var(--text-primary)" }}
          >
            {filterCategory === "all"
              ? "All caught up!"
              : `Nothing for ${LIFE_AREA_LABELS[filterCategory as LifeArea] || filterCategory}`}
          </span>
          <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>
            {filterCategory === "all"
              ? "Your PM agent will surface tasks as they come in"
              : "Tasks from Slack, email, and OneNote will appear here"}
          </span>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {tasks.map((task, i) => (
            <div
              key={task.id}
              className="card-enter"
              style={{ animationDelay: `${Math.min(i, 6) * 50}ms` }}
            >
              <TaskCard task={task} onComplete={onComplete} />
            </div>
          ))}
        </div>
      )}

      {/* Show completed toggle */}
      {filteredCompleted.length > 0 && onToggleCompleted && (
        <div className="mt-3">
          <button
            onClick={onToggleCompleted}
            className="w-full text-center py-2"
            style={{ fontSize: 12, color: "var(--text-tertiary)" }}
          >
            {showCompleted
              ? "Hide completed"
              : `Show ${filteredCompleted.length} completed task${filteredCompleted.length !== 1 ? "s" : ""}`}
          </button>

          {showCompleted && (
            <div className="flex flex-col gap-2 mt-2">
              {filteredCompleted.map((task) => (
                <div
                  key={task.id}
                  className="flex items-start gap-3 rounded-[8px] border-thin p-3 opacity-50"
                  style={{ backgroundColor: "var(--bg-secondary)" }}
                >
                  <div
                    className="shrink-0 mt-1 flex items-center justify-center rounded-full"
                    style={{
                      width: 28,
                      height: 28,
                      backgroundColor: `var(--${task.category}-border)`,
                    }}
                  >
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
                  </div>
                  <span
                    className="flex-1 line-through"
                    style={{
                      fontSize: 14,
                      color: "var(--text-secondary)",
                    }}
                  >
                    {task.title}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
