import { getGreeting, formatDate } from "@/lib/utils";

interface HeaderProps {
  taskCount?: number;
}

export function Header({ taskCount }: HeaderProps) {
  const now = new Date();

  return (
    <header className="flex items-center justify-between px-4 pt-4 pb-2">
      <div>
        <h1
          className="font-semibold"
          style={{ fontSize: 16, color: "var(--text-primary)" }}
        >
          {getGreeting()}, Marcel
        </h1>
        <div className="flex items-center gap-2">
          <span style={{ fontSize: 13, color: "var(--text-secondary)" }}>
            {formatDate(now)}
          </span>
          {taskCount !== undefined && taskCount > 0 && (
            <>
              <span style={{ fontSize: 13, color: "var(--text-tertiary)" }}>
                ·
              </span>
              <span style={{ fontSize: 12, color: "var(--text-tertiary)" }}>
                {taskCount} open task{taskCount !== 1 ? "s" : ""}
              </span>
            </>
          )}
        </div>
      </div>
      <div
        className="flex items-center justify-center rounded-full font-semibold"
        style={{
          width: 36,
          height: 36,
          fontSize: 14,
          backgroundColor: "var(--work-bg)",
          color: "var(--work-text)",
        }}
      >
        M
      </div>
    </header>
  );
}
