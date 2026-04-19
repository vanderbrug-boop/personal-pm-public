import { getGreeting, formatDate } from "@/lib/utils";
import { USER_CONTEXT } from "@/lib/user-context";

interface HeaderProps {
  taskCount?: number;
  onAvatarTap?: () => void;
  onRefresh?: () => void;
  refreshing?: boolean;
}

export function Header({ taskCount, onAvatarTap, onRefresh, refreshing }: HeaderProps) {
  const now = new Date();

  return (
    <header className="flex items-center justify-between px-4 pt-4 pb-2">
      <div>
        <h1
          className="font-semibold"
          style={{ fontSize: 16, color: "var(--text-primary)" }}
        >
          {getGreeting()}, {USER_CONTEXT.firstName}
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
      <div className="flex items-center gap-2">
        <button
          onClick={onRefresh}
          disabled={refreshing}
          className="flex items-center justify-center rounded-full transition-opacity active:opacity-70"
          style={{
            width: 36,
            height: 36,
            backgroundColor: "var(--bg-tertiary)",
          }}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="var(--text-secondary)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{
              animation: refreshing ? "spin 0.8s linear infinite" : "none",
            }}
          >
            <path d="M21 12a9 9 0 1 1-6.219-8.56" />
            <polyline points="21 3 21 12 12 12" />
          </svg>
        </button>
        <button
          onClick={onAvatarTap}
          className="flex items-center justify-center rounded-full font-semibold transition-opacity active:opacity-70"
          style={{
            width: 36,
            height: 36,
            fontSize: 14,
            backgroundColor: "var(--work-bg)",
            color: "var(--work-text)",
          }}
        >
          M
        </button>
      </div>
    </header>
  );
}
