import { useState, useMemo, useRef } from "react";
import type { ApiTask, ApiBriefing } from "@/lib/api";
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
  onActionSheet?: (task: ApiTask) => void;
  onTaskTap?: (task: ApiTask) => void;
  briefing?: ApiBriefing | null;
  snoozedCount?: number;
  projectNames?: Record<string, string>;
}

const PRIMARY_FILTERS: Array<{ key: string; label: string }> = [
  { key: "all", label: "All" },
  { key: "work", label: LIFE_AREA_LABELS.work },
  { key: "home", label: LIFE_AREA_LABELS.home },
  { key: "family", label: LIFE_AREA_LABELS.family },
  { key: "creative", label: LIFE_AREA_LABELS.creative },
];

const MORE_FILTERS: Array<{ key: string; label: string }> = [
  { key: "snoozed", label: "Snoozed" },
];

function SectionHeader({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-2 mt-3 mb-1.5">
      <span
        className="uppercase tracking-wider font-semibold"
        style={{ fontSize: 11, color: "var(--text-tertiary)" }}
      >
        {label}
      </span>
      <div
        className="flex-1"
        style={{
          height: 0.5,
          backgroundColor: "var(--border-color)",
        }}
      />
    </div>
  );
}

export function TaskList({
  tasks,
  completedTasks = [],
  showCompleted = false,
  onToggleCompleted,
  filterCategory,
  onFilterChange,
  onComplete,
  onActionSheet,
  briefing,
  snoozedCount = 0,
  onTaskTap,
  projectNames = {},
}: TaskListProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const isSearching = searchQuery.trim().length > 0;

  // Filter tasks by search query (title + description)
  const searchFilteredTasks = useMemo(() => {
    if (!isSearching) return tasks;
    const q = searchQuery.toLowerCase().trim();
    return tasks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        (t.description && t.description.toLowerCase().includes(q)) ||
        (t.waiting_on && t.waiting_on.toLowerCase().includes(q))
    );
  }, [tasks, searchQuery, isSearching]);

  const filteredCompleted = useMemo(() => {
    let filtered =
      filterCategory === "all"
        ? completedTasks
        : completedTasks.filter((t) => t.category === filterCategory);
    if (isSearching) {
      const q = searchQuery.toLowerCase().trim();
      filtered = filtered.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          (t.description && t.description.toLowerCase().includes(q))
      );
    }
    return filtered;
  }, [completedTasks, filterCategory, searchQuery, isSearching]);

  // Split tasks into sections based on focus briefing and status
  const focusIds = new Set(briefing?.focus_ids || []);
  const focusTasks: ApiTask[] = [];
  const upNextTasks: ApiTask[] = [];
  const waitingTasks: ApiTask[] = [];

  for (const task of searchFilteredTasks) {
    if (task.status === "waiting") {
      waitingTasks.push(task);
    } else if (focusIds.has(task.id)) {
      focusTasks.push(task);
    } else {
      upNextTasks.push(task);
    }
  }

  // If no briefing, use top 3 tasks as focus
  if (focusTasks.length === 0 && upNextTasks.length > 0) {
    const topTasks = upNextTasks.splice(0, Math.min(3, upNextTasks.length));
    focusTasks.push(...topTasks);
  }

  const totalActive = searchFilteredTasks.filter((t) => t.status !== "waiting").length;

  // Track whether "More" is expanded
  const [showMore, setShowMore] = useState(false);
  // If a "more" filter is active, always show the expanded row
  const isMoreFilterActive = MORE_FILTERS.some((f) => f.key === filterCategory);

  function renderFilterButton(opt: { key: string; label: string }) {
    const isActive = filterCategory === opt.key;
    const isCategory = !["all", "snoozed"].includes(opt.key);
    const category = opt.key as LifeArea;
    const isSnoozed = opt.key === "snoozed";

    return (
      <button
        key={opt.key}
        onClick={() => onFilterChange(opt.key)}
        className="shrink-0 rounded-full px-3 py-1 transition-colors flex items-center gap-1"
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
        {isSnoozed && snoozedCount > 0 && (
          <span
            className="rounded-full px-1.5 py-0.5"
            style={{
              fontSize: 10,
              backgroundColor: isActive
                ? "var(--bg-primary)"
                : "var(--due-soon-bg)",
              color: isActive
                ? "var(--text-primary)"
                : "var(--due-soon-text)",
            }}
          >
            {snoozedCount}
          </span>
        )}
      </button>
    );
  }

  return (
    <section className="px-4 py-2">
      {/* Section header with count + search */}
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
            {isSearching ? `${searchFilteredTasks.length}/${tasks.length}` : tasks.length}
          </span>
        )}
        <div className="flex-1" />
        {/* Search toggle */}
        <button
          onClick={() => {
            if (searchOpen) {
              setSearchQuery("");
              setSearchOpen(false);
            } else {
              setSearchOpen(true);
              setTimeout(() => searchInputRef.current?.focus(), 50);
            }
          }}
          className="flex items-center justify-center rounded-full transition-colors"
          style={{
            width: 28,
            height: 28,
            backgroundColor: searchOpen ? "var(--work-bg)" : "transparent",
            color: searchOpen ? "var(--work-text)" : "var(--text-tertiary)",
          }}
          aria-label="Search tasks"
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.35-4.35" />
          </svg>
        </button>
      </div>

      {/* Search input (expandable) */}
      <div
        className="overflow-hidden transition-all"
        style={{
          maxHeight: searchOpen ? 44 : 0,
          opacity: searchOpen ? 1 : 0,
          marginBottom: searchOpen ? 8 : 0,
        }}
      >
        <div className="relative">
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search tasks..."
            className="w-full bg-transparent outline-none py-2 pl-8 pr-8 rounded-[10px] border-thin"
            style={{
              fontSize: 13,
              color: "var(--text-primary)",
              backgroundColor: "var(--bg-secondary)",
            }}
          />
          <svg
            className="absolute left-2.5 top-1/2 -translate-y-1/2"
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="var(--text-tertiary)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.35-4.35" />
          </svg>
          {searchQuery && (
            <button
              onClick={() => {
                setSearchQuery("");
                searchInputRef.current?.focus();
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center justify-center rounded-full"
              style={{
                width: 18,
                height: 18,
                backgroundColor: "var(--text-tertiary)",
                opacity: 0.5,
              }}
            >
              <svg
                width="10"
                height="10"
                viewBox="0 0 24 24"
                fill="none"
                stroke="#fff"
                strokeWidth="3"
                strokeLinecap="round"
              >
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>
      </div>

      {/* Primary filter chips */}
      <div className="flex gap-2 pb-2 -mx-4 px-4">
        {PRIMARY_FILTERS.map(renderFilterButton)}
        {/* More button — compact circle */}
        <button
          onClick={() => setShowMore((p) => !p)}
          className="shrink-0 flex items-center justify-center rounded-full transition-colors"
          style={{
            width: 26,
            height: 26,
            backgroundColor: isMoreFilterActive
              ? "var(--text-primary)"
              : "var(--bg-tertiary)",
            color: isMoreFilterActive
              ? "var(--bg-primary)"
              : "var(--text-secondary)",
          }}
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            style={{
              transform: showMore || isMoreFilterActive ? "rotate(90deg)" : "rotate(0deg)",
              transition: "transform 0.2s",
            }}
          >
            <path d="m9 18 6-6-6-6" />
          </svg>
        </button>
      </div>

      {/* Expanded "More" filters */}
      {(showMore || isMoreFilterActive) && (
        <div className="flex gap-2 pb-2 -mx-4 px-4">
          {MORE_FILTERS.map(renderFilterButton)}
        </div>
      )}

      {/* Task list or empty state */}
      {searchFilteredTasks.length === 0 ? (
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
            {isSearching
              ? "No matches"
              : filterCategory === "all"
                ? "All caught up!"
                : filterCategory === "snoozed"
                  ? "No snoozed tasks"
                  : `Nothing for ${LIFE_AREA_LABELS[filterCategory as LifeArea] || filterCategory}`}
          </span>
          <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>
            {isSearching
              ? `No tasks match "${searchQuery.trim()}"`
              : filterCategory === "all"
                ? "Your PM agent will surface tasks as they come in"
                : filterCategory === "snoozed"
                  ? "Snoozed tasks will appear here"
                  : "Tasks from Slack, email, and OneNote will appear here"}
          </span>
        </div>
      ) : (
        <div className="flex flex-col">
          {/* AI reasoning / nudge */}
          {briefing?.reasoning && filterCategory !== "snoozed" && (
            <div
              className="rounded-[8px] px-3 py-2 mb-2"
              style={{
                backgroundColor: "var(--work-bg)",
                fontSize: 12,
                color: "var(--work-text)",
              }}
            >
              <span className="font-medium">AI Focus: </span>
              {briefing.reasoning}
              {briefing.nudge && (
                <>
                  <br />
                  <span className="italic opacity-80">{briefing.nudge}</span>
                </>
              )}
            </div>
          )}

          {/* Focus section */}
          {focusTasks.length > 0 && filterCategory !== "snoozed" && (
            <>
              <SectionHeader label="Focus" />
              <div className="flex flex-col gap-2">
                {focusTasks.map((task, i) => (
                  <div
                    key={task.id}
                    className="card-enter"
                    style={{ animationDelay: `${Math.min(i, 6) * 50}ms` }}
                  >
                    <TaskCard
                      task={task}
                      onComplete={onComplete}
                      onActionSheet={onActionSheet}
                      onTap={onTaskTap}
                      projectName={task.project_id ? projectNames[task.project_id] : undefined}
                    />
                  </div>
                ))}
              </div>
            </>
          )}

          {/* Waiting on — compact delegation summary */}
          {waitingTasks.length > 0 && filterCategory !== "snoozed" && (
            <>
              <SectionHeader label="Waiting on" />
              <div
                className="rounded-[8px] border-thin px-3 py-2 mb-1 flex flex-col gap-1.5"
                style={{ backgroundColor: "var(--bg-secondary)" }}
              >
                {waitingTasks.slice(0, 3).map((task) => {
                  const ageDays = Math.floor(
                    (Date.now() - new Date(task.created_at).getTime()) / (1000 * 60 * 60 * 24)
                  );
                  return (
                    <div
                      key={task.id}
                      className="flex items-center gap-2 cursor-pointer active:opacity-70"
                      onClick={() => onActionSheet?.(task)}
                    >
                      <span
                        className="font-medium shrink-0"
                        style={{ fontSize: 12, color: "var(--due-soon-text)" }}
                      >
                        {task.waiting_on || "Someone"}
                      </span>
                      <span
                        className="truncate"
                        style={{ fontSize: 12, color: "var(--text-secondary)" }}
                      >
                        — {task.title}
                      </span>
                      <span
                        className="shrink-0 ml-auto"
                        style={{ fontSize: 11, color: "var(--text-tertiary)" }}
                      >
                        {ageDays}d
                      </span>
                    </div>
                  );
                })}
                {waitingTasks.length > 3 && (
                  <span style={{ fontSize: 11, color: "var(--text-tertiary)" }}>
                    +{waitingTasks.length - 3} more
                  </span>
                )}
              </div>
            </>
          )}

          {/* Up Next section */}
          {upNextTasks.length > 0 && filterCategory !== "snoozed" && (
            <>
              {(focusTasks.length > 0 || waitingTasks.length > 0) && (
                <SectionHeader label="Up Next" />
              )}
              <div className="flex flex-col gap-2">
                {upNextTasks.map((task, i) => (
                  <div
                    key={task.id}
                    className="card-enter"
                    style={{
                      animationDelay: `${Math.min(i + focusTasks.length, 6) * 50}ms`,
                    }}
                  >
                    <TaskCard
                      task={task}
                      onComplete={onComplete}
                      onActionSheet={onActionSheet}
                      onTap={onTaskTap}
                      projectName={task.project_id ? projectNames[task.project_id] : undefined}
                    />
                  </div>
                ))}
              </div>
            </>
          )}

          {/* Snoozed view (when filter is "snoozed") */}
          {filterCategory === "snoozed" && (
            <div className="flex flex-col gap-2">
              {tasks.map((task) => (
                <div key={task.id} className="card-enter">
                  <TaskCard
                    task={task}
                    onComplete={onComplete}
                    onActionSheet={onActionSheet}
                    projectName={task.project_id ? projectNames[task.project_id] : undefined}
                  />
                </div>
              ))}
            </div>
          )}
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
