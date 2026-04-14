"use client";

import type { ApiEveningBriefing } from "@/lib/api";

interface EveningBriefingCardProps {
  briefing: ApiEveningBriefing;
  onAcknowledge: () => void;
}

export function EveningBriefingCard({
  briefing,
  onAcknowledge,
}: EveningBriefingCardProps) {
  return (
    <div
      className="mx-4 mt-2 rounded-[12px] border-thin p-4 card-enter"
      style={{
        backgroundColor: "var(--bg-secondary)",
        borderColor: "var(--family-border)",
        borderWidth: 1,
      }}
    >
      {/* Greeting */}
      <p
        className="font-medium leading-snug"
        style={{ fontSize: 14, color: "var(--text-primary)" }}
      >
        {briefing.greeting}
      </p>

      {/* Stats row */}
      <div className="flex flex-wrap gap-2 mt-2.5">
        {briefing.tasks_completed_today > 0 && (
          <span
            className="inline-flex items-center rounded-full px-2.5 py-0.5 font-medium"
            style={{
              fontSize: 11,
              backgroundColor: "var(--on-track-bg)",
              color: "var(--on-track-text)",
            }}
          >
            {briefing.tasks_completed_today} completed today
          </span>
        )}
        {briefing.tomorrow_calendar_summary && (
          <span
            className="inline-flex items-center rounded-full px-2.5 py-0.5"
            style={{
              fontSize: 11,
              backgroundColor: "var(--work-bg)",
              color: "var(--work-text)",
            }}
          >
            {briefing.tomorrow_calendar_summary}
          </span>
        )}
      </div>

      {/* Tomorrow prep */}
      {briefing.tomorrow_prep && briefing.tomorrow_prep.length > 0 && (
        <div className="mt-2.5">
          <p
            className="uppercase tracking-wider font-semibold mb-1"
            style={{ fontSize: 10, color: "var(--text-tertiary)" }}
          >
            Prep for tomorrow
          </p>
          {briefing.tomorrow_prep.map((mp, i) => (
            <div key={i} className="mb-1.5">
              <p
                className="font-medium leading-snug"
                style={{ fontSize: 12, color: "var(--work-text)" }}
              >
                {mp.time} — {mp.title}
              </p>
              <p
                className="leading-snug"
                style={{ fontSize: 12, color: "var(--text-secondary)" }}
              >
                {mp.prep_note}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Carry forward note */}
      {briefing.carry_forward_note && (
        <p
          className="mt-2 italic"
          style={{ fontSize: 12, color: "var(--due-soon-text)" }}
        >
          {briefing.carry_forward_note}
        </p>
      )}

      {/* Nudge */}
      {briefing.nudge && (
        <p
          className="mt-2 italic"
          style={{ fontSize: 12, color: "var(--text-secondary)" }}
        >
          {briefing.nudge}
        </p>
      )}

      {/* Got it button */}
      <button
        onClick={onAcknowledge}
        className="mt-3 w-full rounded-[8px] py-2 font-medium transition-colors active:opacity-80"
        style={{
          fontSize: 13,
          backgroundColor: "var(--bg-tertiary)",
          color: "var(--text-primary)",
        }}
      >
        Got it
      </button>
    </div>
  );
}
