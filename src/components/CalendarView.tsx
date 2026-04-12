import type { ApiCalendarEvent } from "@/lib/api";
import type { CalendarEvent } from "@/lib/types";

interface CalendarViewProps {
  events: (ApiCalendarEvent | CalendarEvent)[];
  onEventTap?: (title: string, time: string) => void;
}

function formatTime(dateStr: string | Date): string {
  const d = typeof dateStr === "string" ? new Date(dateStr) : dateStr;
  return d.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

function getCategory(event: ApiCalendarEvent | CalendarEvent): string {
  return "start_time" in event ? event.category : event.category;
}

function getStartTime(event: ApiCalendarEvent | CalendarEvent): string | Date {
  return "start_time" in event ? event.start_time : event.startTime;
}

function getTitle(event: ApiCalendarEvent | CalendarEvent): string {
  return event.title;
}

function getNote(event: ApiCalendarEvent | CalendarEvent): string | undefined {
  if ("note" in event) return event.note;
  if ("calendar_name" in event && event.title === "Free block") {
    return "Agent suggests: animated series deep work";
  }
  return undefined;
}

export function CalendarView({ events, onEventTap }: CalendarViewProps) {
  if (events.length === 0) {
    return (
      <section className="px-4 py-2">
        <h2
          className="font-semibold mb-2"
          style={{ fontSize: 14, color: "var(--text-primary)" }}
        >
          Today
        </h2>
        <div
          className="rounded-[12px] border-thin py-6 flex flex-col items-center justify-center gap-2"
          style={{ backgroundColor: "var(--bg-secondary)" }}
        >
          <svg
            width="28"
            height="28"
            viewBox="0 0 24 24"
            fill="none"
            stroke="var(--text-tertiary)"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="3" y="4" width="18" height="18" rx="2" />
            <path d="M16 2v4M8 2v4M3 10h18" />
          </svg>
          <span
            className="font-medium"
            style={{ fontSize: 14, color: "var(--text-primary)" }}
          >
            Clear schedule today
          </span>
          <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>
            A good day for deep work
          </span>
        </div>
      </section>
    );
  }

  return (
    <section className="px-4 py-2">
      <h2
        className="font-semibold mb-2"
        style={{ fontSize: 14, color: "var(--text-primary)" }}
      >
        Today
      </h2>
      <div className="rounded-[12px] border-thin overflow-hidden">
        {events.map((event, i) => {
          const category = getCategory(event);
          const note = getNote(event);
          const title = getTitle(event);
          const time = formatTime(getStartTime(event));

          return (
            <div
              key={event.id}
              className="flex items-start gap-3 px-3 py-2.5 transition-colors active:bg-[var(--bg-tertiary)]"
              style={{
                borderTop:
                  i > 0 ? "0.5px solid var(--border-color)" : undefined,
                cursor: onEventTap ? "pointer" : undefined,
              }}
              onClick={() => onEventTap?.(title, time)}
            >
              <div
                className="shrink-0 mt-0.5"
                style={{
                  fontSize: 13,
                  color: "var(--text-secondary)",
                  width: 64,
                }}
              >
                {time}
              </div>
              <div
                className="flex-1 pl-3"
                style={{
                  borderLeft: `3px solid var(--${category}-border)`,
                }}
              >
                <div
                  style={{
                    fontSize: 14,
                    color: "var(--text-primary)",
                  }}
                >
                  {title}
                </div>
                {note && (
                  <div
                    className="italic mt-0.5"
                    style={{
                      fontSize: 12,
                      color: `var(--${category}-text)`,
                      opacity: 0.8,
                    }}
                  >
                    {note}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
