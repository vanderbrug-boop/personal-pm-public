import type { StatusCounts } from "@/lib/types";

interface StatusBarProps {
  counts: StatusCounts;
}

function MetricCard({
  count,
  label,
  bgVar,
  textVar,
}: {
  count: number;
  label: string;
  bgVar: string;
  textVar: string;
}) {
  return (
    <div
      className="flex-1 rounded-[12px] border-thin px-3 py-2.5 text-center"
      style={{ backgroundColor: bgVar }}
    >
      <div className="font-bold" style={{ fontSize: 20, color: textVar }}>
        {count}
      </div>
      <div style={{ fontSize: 11, color: textVar, opacity: 0.8 }}>{label}</div>
    </div>
  );
}

export function StatusBar({ counts }: StatusBarProps) {
  return (
    <div className="flex gap-3 px-4 py-2">
      <MetricCard
        count={counts.overdue}
        label="Overdue"
        bgVar="var(--overdue-bg)"
        textVar="var(--overdue-text)"
      />
      <MetricCard
        count={counts.dueSoon}
        label="Due soon"
        bgVar="var(--due-soon-bg)"
        textVar="var(--due-soon-text)"
      />
      <MetricCard
        count={counts.onTrack}
        label="On track"
        bgVar="var(--on-track-bg)"
        textVar="var(--on-track-text)"
      />
    </div>
  );
}
