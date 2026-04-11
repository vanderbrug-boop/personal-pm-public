import type { ApiTask } from "@/lib/api";
import { LIFE_AREA_LABELS } from "@/lib/colors";
import { getSourceLabel } from "@/lib/utils";
import type { LifeArea } from "@/lib/types";

interface TaskCardProps {
  task: ApiTask;
  onComplete?: (id: string) => void;
}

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
  if (task.due_date) {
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

  const age = Math.floor(
    (Date.now() - new Date(task.created_at).getTime()) /
      (1000 * 60 * 60 * 24)
  );
  if (age === 0) return "Today";
  if (age === 1) return "1d ago";
  return `${age}d ago`;
}

export function TaskCard({ task, onComplete }: TaskCardProps) {
  const urgency = getUrgency(task);
  const category = task.category as LifeArea;

  return (
    <div
      className="flex items-start gap-3 rounded-[8px] border-thin p-3"
      style={{ backgroundColor: "var(--bg-secondary)" }}
    >
      {/* Tap-to-complete checkbox */}
      {onComplete && (
        <button
          onClick={() => onComplete(task.id)}
          className="shrink-0 mt-1 flex items-center justify-center rounded-full border-thin transition-colors"
          style={{
            width: 20,
            height: 20,
            borderColor: `var(--${category}-border)`,
          }}
          aria-label={`Mark "${task.title}" as done`}
        />
      )}

      {/* Life area color bar */}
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
        <div
          className="font-medium leading-snug"
          style={{ fontSize: 14, color: "var(--text-primary)" }}
        >
          {task.title}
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
              color: "var(--text-secondary)",
            }}
          >
            {getSourceLabel(task.source)}
          </span>

          <span
            className="inline-flex items-center rounded-full px-2 py-0.5 font-medium"
            style={{
              fontSize: 11,
              backgroundColor:
                urgency === "overdue"
                  ? "var(--overdue-bg)"
                  : urgency === "dueSoon"
                    ? "var(--due-soon-bg)"
                    : "var(--bg-tertiary)",
              color:
                urgency === "overdue"
                  ? "var(--overdue-text)"
                  : urgency === "dueSoon"
                    ? "var(--due-soon-text)"
                    : "var(--text-secondary)",
            }}
          >
            {formatAgeBadge(task)}
          </span>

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
  );
}
