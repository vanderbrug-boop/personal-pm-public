"use client";

import { useState, useCallback } from "react";
import type { ApiWeeklyReview, ApiTask } from "@/lib/api";
import { LIFE_AREA_LABELS } from "@/lib/colors";
import type { LifeArea } from "@/lib/types";
import { api } from "@/lib/api";

interface WeeklyReviewProps {
  open: boolean;
  onClose: () => void;
  onTaskAction: (id: string, action: "archive" | "done") => Promise<void>;
  onTaskUpdate: (id: string, updates: Partial<ApiTask>) => Promise<unknown>;
}

type ReviewStep = "loading" | "summary" | "stale" | "waiting" | "deferred" | "open" | "done";

const STEPS: ReviewStep[] = ["summary", "stale", "waiting", "deferred", "open", "done"];

function ageDays(created: string): number {
  return Math.floor((Date.now() - new Date(created).getTime()) / 86400000);
}

export function WeeklyReview({
  open,
  onClose,
  onTaskAction,
  onTaskUpdate,
}: WeeklyReviewProps) {
  const [step, setStep] = useState<ReviewStep>("loading");
  const [review, setReview] = useState<ApiWeeklyReview | null>(null);
  const [actionedIds, setActionedIds] = useState<Set<string>>(new Set());

  const startReview = useCallback(async () => {
    setStep("loading");
    setActionedIds(new Set());
    try {
      const data = await api.generateWeeklyReview();
      setReview(data);
      setStep("summary");
    } catch (err) {
      console.error("Weekly review failed:", err);
      onClose();
    }
  }, [onClose]);

  // Start review when opened
  const [started, setStarted] = useState(false);
  if (open && !started) {
    setStarted(true);
    startReview();
  }
  if (!open && started) {
    setStarted(false);
  }

  if (!open) return null;

  const currentIndex = STEPS.indexOf(step as ReviewStep);

  function nextStep() {
    if (currentIndex < STEPS.length - 1) {
      setStep(STEPS[currentIndex + 1]);
    }
  }

  function prevStep() {
    if (currentIndex > 0) {
      setStep(STEPS[currentIndex - 1]);
    }
  }

  async function handleArchive(id: string) {
    await onTaskAction(id, "archive");
    setActionedIds((prev) => new Set(prev).add(id));
  }

  async function handleDone(id: string) {
    await onTaskAction(id, "done");
    setActionedIds((prev) => new Set(prev).add(id));
  }

  function renderTaskRow(task: ApiTask, actions?: "review" | "waiting" | "deferred") {
    const category = task.category as LifeArea;
    const age = ageDays(task.created_at);
    const isActioned = actionedIds.has(task.id);

    return (
      <div
        key={task.id}
        className="flex items-center gap-3 py-2.5 border-b"
        style={{
          borderColor: "var(--border-color)",
          opacity: isActioned ? 0.4 : 1,
          transition: "opacity 0.2s",
        }}
      >
        <div
          className="shrink-0 rounded-full"
          style={{
            width: 8,
            height: 8,
            backgroundColor: `var(--${category}-border)`,
          }}
        />
        <div className="flex-1 min-w-0">
          <div
            className="truncate"
            style={{
              fontSize: 13,
              color: "var(--text-primary)",
              textDecoration: isActioned ? "line-through" : "none",
            }}
          >
            {task.title}
          </div>
          <div
            className="flex items-center gap-2 mt-0.5"
            style={{ fontSize: 11, color: "var(--text-tertiary)" }}
          >
            <span>{LIFE_AREA_LABELS[category] || category}</span>
            <span>{age}d old</span>
            {task.waiting_on && <span>waiting: {task.waiting_on}</span>}
          </div>
        </div>
        {!isActioned && actions === "review" && (
          <div className="flex gap-1.5 shrink-0">
            <button
              onClick={() => handleDone(task.id)}
              className="rounded-full px-2.5 py-1 text-xs font-medium"
              style={{
                backgroundColor: "var(--on-track-bg)",
                color: "var(--on-track-text)",
              }}
            >
              Done
            </button>
            <button
              onClick={() => handleArchive(task.id)}
              className="rounded-full px-2.5 py-1 text-xs font-medium"
              style={{
                backgroundColor: "var(--overdue-bg)",
                color: "var(--overdue-text)",
              }}
            >
              Drop
            </button>
          </div>
        )}
        {!isActioned && actions === "waiting" && (
          <div className="flex gap-1.5 shrink-0">
            <button
              onClick={() => handleDone(task.id)}
              className="rounded-full px-2.5 py-1 text-xs font-medium"
              style={{
                backgroundColor: "var(--on-track-bg)",
                color: "var(--on-track-text)",
              }}
            >
              Received
            </button>
            <button
              onClick={() => handleArchive(task.id)}
              className="rounded-full px-2.5 py-1 text-xs font-medium"
              style={{
                backgroundColor: "var(--overdue-bg)",
                color: "var(--overdue-text)",
              }}
            >
              Drop
            </button>
          </div>
        )}
        {!isActioned && actions === "deferred" && (
          <div className="flex gap-1.5 shrink-0">
            <button
              onClick={() => {
                onTaskUpdate(task.id, { snoozed_until: null, priority: "medium" } as Partial<ApiTask>);
                setActionedIds((prev) => new Set(prev).add(task.id));
              }}
              className="rounded-full px-2.5 py-1 text-xs font-medium"
              style={{
                backgroundColor: "var(--work-bg)",
                color: "var(--work-text)",
              }}
            >
              Reactivate
            </button>
            <button
              onClick={() => handleArchive(task.id)}
              className="rounded-full px-2.5 py-1 text-xs font-medium"
              style={{
                backgroundColor: "var(--overdue-bg)",
                color: "var(--overdue-text)",
              }}
            >
              Drop
            </button>
          </div>
        )}
      </div>
    );
  }

  function renderStepContent() {
    if (step === "loading" || !review) {
      return (
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center">
            <div
              className="mx-auto mb-3"
              style={{
                width: 32,
                height: 32,
                border: "3px solid var(--border-color)",
                borderTopColor: "var(--work-border)",
                borderRadius: "50%",
                animation: "spin 0.8s linear infinite",
              }}
            />
            <div style={{ fontSize: 14, color: "var(--text-secondary)" }}>
              Preparing your weekly review...
            </div>
          </div>
        </div>
      );
    }

    if (step === "summary") {
      return (
        <div className="flex-1 overflow-y-auto px-5 py-4">
          <div className="text-center mb-6">
            <div style={{ fontSize: 32 }} className="mb-2">
              {review.completed_count > 5 ? "🎉" : review.completed_count > 0 ? "👍" : "📋"}
            </div>
            <h3
              className="font-semibold mb-1"
              style={{ fontSize: 18, color: "var(--text-primary)" }}
            >
              Your Week in Review
            </h3>
          </div>

          {/* Stats grid */}
          <div className="grid grid-cols-2 gap-3 mb-5">
            <StatCard label="Completed" value={review.completed_count} color="var(--on-track-text)" bg="var(--on-track-bg)" />
            <StatCard label="Created" value={review.created_count} color="var(--work-text)" bg="var(--work-bg)" />
            <StatCard label="Open" value={review.open_tasks.length} color="var(--due-soon-text)" bg="var(--due-soon-bg)" />
            <StatCard label="Waiting" value={review.waiting_tasks.length} color="var(--family-text)" bg="var(--family-bg)" />
          </div>

          {/* AI insights */}
          {review.ai_summary && (
            <div className="flex flex-col gap-2.5">
              <InsightCard
                icon="✅"
                title="Wins"
                text={review.ai_summary.wins}
                bg="var(--on-track-bg)"
                color="var(--on-track-text)"
              />
              {review.stale_tasks.length > 0 && (
                <InsightCard
                  icon="⚠️"
                  title="Needs Attention"
                  text={review.ai_summary.concerns}
                  bg="var(--due-soon-bg)"
                  color="var(--due-soon-text)"
                />
              )}
              <InsightCard
                icon="💡"
                title="Suggestion"
                text={review.ai_summary.suggestion}
                bg="var(--work-bg)"
                color="var(--work-text)"
              />
            </div>
          )}
        </div>
      );
    }

    if (step === "stale") {
      return (
        <div className="flex-1 overflow-y-auto px-5 py-4">
          <StepHeader
            title="Stale Tasks"
            subtitle={`${review.stale_tasks.length} tasks with no activity for 14+ days`}
            icon="🧹"
          />
          {review.stale_tasks.length === 0 ? (
            <EmptyStep message="No stale tasks — nice work keeping things moving!" />
          ) : (
            <div>{review.stale_tasks.map((t) => renderTaskRow(t, "review"))}</div>
          )}
        </div>
      );
    }

    if (step === "waiting") {
      return (
        <div className="flex-1 overflow-y-auto px-5 py-4">
          <StepHeader
            title="Waiting On"
            subtitle={`${review.waiting_tasks.length} delegated items`}
            icon="⏳"
          />
          {review.waiting_tasks.length === 0 ? (
            <EmptyStep message="Nothing delegated right now." />
          ) : (
            <div>{review.waiting_tasks.map((t) => renderTaskRow(t, "waiting"))}</div>
          )}
        </div>
      );
    }

    if (step === "deferred") {
      return (
        <div className="flex-1 overflow-y-auto px-5 py-4">
          <StepHeader
            title="Someday / Maybe"
            subtitle={`${review.deferred_tasks.length} deferred tasks`}
            icon="💤"
          />
          {review.deferred_tasks.length === 0 ? (
            <EmptyStep message="No deferred tasks." />
          ) : (
            <div>{review.deferred_tasks.map((t) => renderTaskRow(t, "deferred"))}</div>
          )}
        </div>
      );
    }

    if (step === "open") {
      return (
        <div className="flex-1 overflow-y-auto px-5 py-4">
          <StepHeader
            title="All Open Tasks"
            subtitle={`${review.open_tasks.length} active tasks — anything to drop or complete?`}
            icon="📋"
          />
          {review.open_tasks.length === 0 ? (
            <EmptyStep message="Inbox zero! No open tasks." />
          ) : (
            <div>{review.open_tasks.map((t) => renderTaskRow(t, "review"))}</div>
          )}
        </div>
      );
    }

    if (step === "done") {
      return (
        <div className="flex-1 overflow-y-auto px-5 py-4">
          <div className="text-center py-8">
            <div style={{ fontSize: 48 }} className="mb-3">
              🏁
            </div>
            <h3
              className="font-semibold mb-2"
              style={{ fontSize: 18, color: "var(--text-primary)" }}
            >
              Review Complete
            </h3>
            <p style={{ fontSize: 14, color: "var(--text-secondary)" }}>
              {actionedIds.size > 0
                ? `You cleaned up ${actionedIds.size} task${actionedIds.size !== 1 ? "s" : ""}. Fresh start for the week ahead.`
                : "Your task list is reviewed and ready for next week."}
            </p>
          </div>
        </div>
      );
    }

    return null;
  }

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-50"
        style={{ backgroundColor: "rgba(0,0,0,0.4)" }}
        onClick={onClose}
      />

      {/* Panel */}
      <div
        className="fixed inset-x-0 bottom-0 z-50 flex flex-col action-sheet-enter"
        style={{
          top: "env(safe-area-inset-top, 0px)",
          backgroundColor: "var(--bg-primary)",
          borderRadius: "16px 16px 0 0",
          maxHeight: "95dvh",
        }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-5 py-3 shrink-0"
          style={{ borderBottom: "0.5px solid var(--border-color)" }}
        >
          <button
            onClick={step === "summary" || step === "loading" ? onClose : prevStep}
            style={{ fontSize: 14, color: "var(--work-border)" }}
          >
            {step === "summary" || step === "loading" ? "Close" : "Back"}
          </button>
          <span
            className="font-semibold"
            style={{ fontSize: 14, color: "var(--text-primary)" }}
          >
            Weekly Review
          </span>
          {step !== "loading" && step !== "done" ? (
            <button
              onClick={nextStep}
              className="font-semibold"
              style={{ fontSize: 14, color: "var(--work-border)" }}
            >
              {step === STEPS[STEPS.length - 2] ? "Finish" : "Next"}
            </button>
          ) : step === "done" ? (
            <button
              onClick={onClose}
              className="font-semibold"
              style={{ fontSize: 14, color: "var(--work-border)" }}
            >
              Done
            </button>
          ) : (
            <div style={{ width: 40 }} />
          )}
        </div>

        {/* Progress bar */}
        {step !== "loading" && (
          <div
            className="h-1 shrink-0"
            style={{ backgroundColor: "var(--bg-tertiary)" }}
          >
            <div
              className="h-full transition-all"
              style={{
                width: `${((currentIndex + 1) / STEPS.length) * 100}%`,
                backgroundColor: "var(--work-border)",
              }}
            />
          </div>
        )}

        {/* Content */}
        {renderStepContent()}

        {/* Safe area bottom padding */}
        <div style={{ paddingBottom: "env(safe-area-inset-bottom)" }} />
      </div>
    </>
  );
}

// --- Helper components ---

function StatCard({
  label,
  value,
  color,
  bg,
}: {
  label: string;
  value: number;
  color: string;
  bg: string;
}) {
  return (
    <div
      className="rounded-[10px] px-3 py-2.5 text-center"
      style={{ backgroundColor: bg }}
    >
      <div className="font-bold" style={{ fontSize: 22, color }}>
        {value}
      </div>
      <div style={{ fontSize: 11, color, opacity: 0.8 }}>{label}</div>
    </div>
  );
}

function InsightCard({
  icon,
  title,
  text,
  bg,
  color,
}: {
  icon: string;
  title: string;
  text: string;
  bg: string;
  color: string;
}) {
  return (
    <div className="rounded-[10px] px-3.5 py-2.5" style={{ backgroundColor: bg }}>
      <div className="flex items-center gap-1.5 mb-0.5">
        <span style={{ fontSize: 13 }}>{icon}</span>
        <span className="font-semibold" style={{ fontSize: 12, color }}>
          {title}
        </span>
      </div>
      <p style={{ fontSize: 13, color, lineHeight: 1.4 }}>{text}</p>
    </div>
  );
}

function StepHeader({
  title,
  subtitle,
  icon,
}: {
  title: string;
  subtitle: string;
  icon: string;
}) {
  return (
    <div className="mb-4">
      <div className="flex items-center gap-2 mb-1">
        <span style={{ fontSize: 20 }}>{icon}</span>
        <h3
          className="font-semibold"
          style={{ fontSize: 16, color: "var(--text-primary)" }}
        >
          {title}
        </h3>
      </div>
      <p style={{ fontSize: 13, color: "var(--text-secondary)" }}>{subtitle}</p>
    </div>
  );
}

function EmptyStep({ message }: { message: string }) {
  return (
    <div
      className="rounded-[10px] py-8 text-center"
      style={{ backgroundColor: "var(--bg-secondary)" }}
    >
      <div style={{ fontSize: 32 }} className="mb-2">
        ✅
      </div>
      <p style={{ fontSize: 14, color: "var(--text-secondary)" }}>{message}</p>
    </div>
  );
}
