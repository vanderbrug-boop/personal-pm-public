"use client";

import type { ApiMorningBriefing } from "@/lib/api";

interface MorningBriefingCardProps {
  briefing: ApiMorningBriefing;
  onAcknowledge: () => void;
}

export function MorningBriefingCard({
  briefing,
  onAcknowledge,
}: MorningBriefingCardProps) {
  return (
    <div
      className="mx-4 mt-2 rounded-[12px] border-thin p-4 card-enter"
      style={{
        backgroundColor: "var(--bg-secondary)",
        borderColor: "var(--work-border)",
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
        {briefing.overdue_count > 0 && (
          <span
            className="inline-flex items-center rounded-full px-2.5 py-0.5 font-medium"
            style={{
              fontSize: 11,
              backgroundColor: "var(--overdue-bg)",
              color: "var(--overdue-text)",
            }}
          >
            {briefing.overdue_count} overdue
          </span>
        )}
        {briefing.calendar_summary && (
          <span
            className="inline-flex items-center rounded-full px-2.5 py-0.5"
            style={{
              fontSize: 11,
              backgroundColor: "var(--work-bg)",
              color: "var(--work-text)",
            }}
          >
            {briefing.calendar_summary}
          </span>
        )}
      </div>

      {/* Meeting Prep */}
      {briefing.meeting_prep && briefing.meeting_prep.length > 0 && (
        <div className="mt-2.5">
          <p
            className="uppercase tracking-wider font-semibold mb-1"
            style={{ fontSize: 10, color: "var(--text-tertiary)" }}
          >
            Meeting prep
          </p>
          {briefing.meeting_prep.map((mp, i) => (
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

      {/* Delegation follow-ups */}
      {briefing.delegation_followups && briefing.delegation_followups.length > 0 && (
        <div className="mt-2.5">
          <p
            className="uppercase tracking-wider font-semibold mb-1"
            style={{ fontSize: 10, color: "var(--text-tertiary)" }}
          >
            Follow up
          </p>
          {briefing.delegation_followups.map((d) => (
            <p
              key={d.task_id}
              style={{ fontSize: 12, color: "var(--text-secondary)" }}
              className="leading-snug"
            >
              <span className="font-medium" style={{ color: "var(--due-soon-text)" }}>
                {d.waiting_on}
              </span>
              {" — "}
              {d.title} ({d.days_waiting}d)
            </p>
          ))}
        </div>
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
