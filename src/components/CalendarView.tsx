"use client";

import { useState } from "react";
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

  const now = new Date();
  const pastEvents: typeof events = [];
  const upcomingEvents: typeof events = [];

  for (const event of events) {
    const startRaw = getStartTime(event);
    const endRaw = "end_time" in event ? event.end_time : "endTime" in event ? event.endTime : null;
    // Use end_time if available, otherwise fall back to start_time
    const compareTime = endRaw ? new Date(endRaw) : new Date(typeof startRaw === "string" ? startRaw : startRaw);
    if (compareTime < now) {
      pastEvents.push(event);
    } else {
      upcomingEvents.push(event);
    }
  }

  const [showPast, setShowPast] = useState(false);

  // If all events are past, show them all (don't collapse everything)
  const allPast = upcomingEvents.length === 0 && pastEvents.length > 0;

  function renderEvent(
    event: (typeof events)[number],
    i: number,
    showBorder: boolean,
    dimmed: boolean
  ) {
    const category = getCategory(event);
    const note = getNote(event);
    const title = getTitle(event);
    const time = formatTime(getStartTime(event));

    return (
      <div
        key={event.id}
        className="flex items-start gap-3 px-3 py-2.5 transition-colors active:bg-[var(--bg-tertiary)]"
        style={{
          borderTop: showBorder
            ? "0.5px solid var(--border-color)"
            : undefined,
          cursor: onEventTap ? "pointer" : undefined,
          opacity: dimmed ? 0.45 : 1,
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
        {/* Collapsed past events summary */}
        {!allPast && pastEvents.length > 0 && !showPast && (
          <button
            onClick={() => setShowPast(true)}
            className="w-full flex items-center gap-2 px-3 py-2 transition-colors hover:bg-[var(--bg-tertiary)] active:bg-[var(--bg-tertiary)]"
            style={{ fontSize: 12, color: "var(--text-tertiary)" }}
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <path d="m9 18 6-6-6-6" />
            </svg>
            {pastEvents.length} earlier event{pastEvents.length !== 1 ? "s" : ""}
          </button>
        )}

        {/* Expanded past events (dimmed) */}
        {!allPast && pastEvents.length > 0 && showPast && (
          <>
            <button
              onClick={() => setShowPast(false)}
              className="w-full flex items-center gap-2 px-3 py-2 transition-colors hover:bg-[var(--bg-tertiary)] active:bg-[var(--bg-tertiary)]"
              style={{ fontSize: 12, color: "var(--text-tertiary)" }}
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
              Earlier
            </button>
            {pastEvents.map((event, i) =>
              renderEvent(event, i, i > 0, true)
            )}
          </>
        )}

        {/* All-past fallback: show everything dimmed */}
        {allPast &&
          pastEvents.map((event, i) =>
            renderEvent(event, i, i > 0, true)
          )}

        {/* Upcoming events */}
        {upcomingEvents.map((event, i) =>
          renderEvent(
            event,
            i,
            i > 0 || pastEvents.length > 0,
            false
          )
        )}
      </div>
    </section>
  );
}
