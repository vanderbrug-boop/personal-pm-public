import type { ApiCalendarEvent } from "@/lib/api";
import type { CalendarEvent } from "@/lib/types";

interface CalendarViewProps {
  events: (ApiCalendarEvent | CalendarEvent)[];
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
  // For seed data, check calendar_name for "Free block" to add agent suggestion
  if ("calendar_name" in event && event.title === "Free block") {
    return "Agent suggests: animated series deep work";
  }
  return undefined;
}

export function CalendarView({ events }: CalendarViewProps) {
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
          className="rounded-[12px] border-thin p-4 text-center"
          style={{ fontSize: 13, color: "var(--text-secondary)" }}
        >
          No events today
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

          return (
            <div
              key={event.id}
              className="flex items-start gap-3 px-3 py-2.5"
              style={{
                borderTop:
                  i > 0 ? "0.5px solid var(--border-color)" : undefined,
              }}
            >
              <div
                className="shrink-0 mt-0.5"
                style={{
                  fontSize: 13,
                  color: "var(--text-secondary)",
                  width: 64,
                }}
              >
                {formatTime(getStartTime(event))}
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
                  {getTitle(event)}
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
