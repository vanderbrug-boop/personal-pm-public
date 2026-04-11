import { getGreeting, formatDate } from "@/lib/utils";

export function Header() {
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
        <p style={{ fontSize: 13, color: "var(--text-secondary)" }}>
          {formatDate(now)}
        </p>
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
