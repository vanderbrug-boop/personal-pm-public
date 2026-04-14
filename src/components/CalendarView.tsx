"use client";

import { useState, useRef, useCallback, useEffect } from "react";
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

function getEndTime(event: ApiCalendarEvent | CalendarEvent): string | Date | null {
  if ("end_time" in event) return event.end_time;
  if ("endTime" in event) return event.endTime;
  return null;
}

function getTitle(event: ApiCalendarEvent | CalendarEvent): string {
  return event.title;
}

function getNote(event: ApiCalendarEvent | CalendarEvent): string | undefined {
  if ("note" in event) return event.note;
  return undefined;
}

function getJoinUrl(event: ApiCalendarEvent | CalendarEvent): string | null {
  if ("join_url" in event) return event.join_url || null;
  return null;
}

function isAllDay(event: ApiCalendarEvent | CalendarEvent): boolean {
  const title = getTitle(event);
  return title.startsWith("[All day]");
}

// Get today's date key for localStorage
function getTodayKey(): string {
  const d = new Date();
  return `hidden-events-${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export function CalendarView({ events, onEventTap }: CalendarViewProps) {
  // Hidden events (persisted per day in localStorage)
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(() => {
    if (typeof window === "undefined") return new Set();
    try {
      const stored = localStorage.getItem(getTodayKey());
      return stored ? new Set(JSON.parse(stored)) : new Set();
    } catch {
      return new Set();
    }
  });

  // Save to localStorage when hiddenIds changes
  useEffect(() => {
    try {
      localStorage.setItem(getTodayKey(), JSON.stringify([...hiddenIds]));
    } catch {}
  }, [hiddenIds]);

  const hideEvent = useCallback((id: string) => {
    setHiddenIds((prev) => new Set([...prev, id]));
  }, []);

  const [showCollapsed, setShowCollapsed] = useState(false);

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

  // Categorize events
  const collapsedEvents: typeof events = []; // past + all-day + hidden
  const visibleEvents: typeof events = [];

  const pastCount = { value: 0 };
  const allDayCount = { value: 0 };
  const hiddenCount = { value: 0 };

  for (const event of events) {
    const id = event.id;

    // Hidden by user
    if (hiddenIds.has(id)) {
      hiddenCount.value++;
      collapsedEvents.push(event);
      continue;
    }

    // All-day events
    if (isAllDay(event)) {
      allDayCount.value++;
      collapsedEvents.push(event);
      continue;
    }

    // Past events
    const endRaw = getEndTime(event);
    const startRaw = getStartTime(event);
    const compareTime = endRaw ? new Date(typeof endRaw === "string" ? endRaw : endRaw) : new Date(typeof startRaw === "string" ? startRaw : startRaw);
    if (compareTime < now) {
      pastCount.value++;
      collapsedEvents.push(event);
      continue;
    }

    visibleEvents.push(event);
  }

  const hasCollapsed = collapsedEvents.length > 0;

  // Build summary label
  function buildSummaryLabel(): string {
    const parts: string[] = [];
    if (pastCount.value > 0) {
      parts.push(`${pastCount.value} earlier`);
    }
    if (allDayCount.value > 0) {
      parts.push(`${allDayCount.value} all day`);
    }
    if (hiddenCount.value > 0) {
      parts.push(`${hiddenCount.value} hidden`);
    }
    return parts.join(" · ");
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
        {/* Collapsed summary bar (shown whenever there are collapsed events and they're not expanded) */}
        {hasCollapsed && !showCollapsed && (
          <button
            onClick={() => setShowCollapsed(true)}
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
            {buildSummaryLabel()}
          </button>
        )}

        {/* Expanded collapsed events (dimmed) */}
        {hasCollapsed && showCollapsed && (
          <>
            <button
              onClick={() => setShowCollapsed(false)}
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
              {buildSummaryLabel()}
            </button>
            {collapsedEvents.map((event, i) => (
              <SwipeableEvent
                key={event.id}
                event={event}
                showBorder={i > 0}
                dimmed={true}
                onEventTap={onEventTap}
                onHide={hideEvent}
                isHidden={hiddenIds.has(event.id)}
              />
            ))}
          </>
        )}

        {/* Visible (upcoming, non-all-day) events */}
        {visibleEvents.map((event, i) => (
          <SwipeableEvent
            key={event.id}
            event={event}
            showBorder={i > 0 || hasCollapsed}
            dimmed={false}
            onEventTap={onEventTap}
            onHide={hideEvent}
            isHidden={false}
          />
        ))}
      </div>
    </section>
  );
}

// Swipeable event row
function SwipeableEvent({
  event,
  showBorder,
  dimmed,
  onEventTap,
  onHide,
  isHidden,
}: {
  event: ApiCalendarEvent | CalendarEvent;
  showBorder: boolean;
  dimmed: boolean;
  onEventTap?: (title: string, time: string) => void;
  onHide: (id: string) => void;
  isHidden: boolean;
}) {
  const category = getCategory(event);
  const note = getNote(event);
  const title = getTitle(event);
  const allDay = isAllDay(event);
  const time = allDay ? "All day" : formatTime(getStartTime(event));
  const displayTitle = allDay ? title.replace("[All day] ", "") : title;
  const joinUrl = getJoinUrl(event);

  const containerRef = useRef<HTMLDivElement>(null);
  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const currentXRef = useRef(0);
  const isDraggingRef = useRef(false);
  const lockedAxisRef = useRef<"h" | "v" | null>(null);
  const [translateX, setTranslateX] = useState(0);
  const [swiping, setSwiping] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onStart = (e: TouchEvent) => {
      startXRef.current = e.touches[0].clientX;
      startYRef.current = e.touches[0].clientY;
      currentXRef.current = 0;
      isDraggingRef.current = false;
      lockedAxisRef.current = null;
      setSwiping(false);
    };

    const onMove = (e: TouchEvent) => {
      const deltaX = e.touches[0].clientX - startXRef.current;
      const deltaY = e.touches[0].clientY - startYRef.current;

      // Lock axis on first significant movement
      if (!lockedAxisRef.current) {
        if (Math.abs(deltaX) < 8 && Math.abs(deltaY) < 8) return;
        lockedAxisRef.current = Math.abs(deltaX) > Math.abs(deltaY) ? "h" : "v";
      }

      if (lockedAxisRef.current !== "h") return;

      // Only allow left swipe
      if (deltaX < 0) {
        // Prevent vertical scroll from stealing the gesture
        if (e.cancelable) e.preventDefault();
        isDraggingRef.current = true;
        setSwiping(true);
        const clamped = Math.max(deltaX, -120);
        currentXRef.current = clamped;
        setTranslateX(clamped);
      }
    };

    const onEnd = () => {
      if (!isDraggingRef.current) {
        setTranslateX(0);
        setSwiping(false);
        lockedAxisRef.current = null;
        return;
      }

      if (currentXRef.current < -60) {
        setTranslateX(-400);
        setTimeout(() => onHide(event.id), 200);
      } else {
        setTranslateX(0);
      }
      isDraggingRef.current = false;
      setSwiping(false);
      lockedAxisRef.current = null;
    };

    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onEnd);

    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
  }, [event.id, onHide]);

  return (
    <div
      className="relative overflow-hidden"
      style={{
        borderTop: showBorder ? "0.5px solid var(--border-color)" : undefined,
      }}
    >
      {/* Hide action background */}
      <div
        className="absolute inset-0 flex items-center justify-end px-4"
        style={{ backgroundColor: "var(--text-tertiary)" }}
      >
        <span style={{ fontSize: 12, color: "#fff", fontWeight: 500 }}>
          Hide
        </span>
      </div>

      {/* Swipeable content */}
      <div
        ref={containerRef}
        className="relative flex items-start gap-3 px-3 py-2.5 active:bg-[var(--bg-tertiary)]"
        style={{
          backgroundColor: "var(--bg-secondary)",
          opacity: dimmed ? 0.45 : 1,
          cursor: onEventTap ? "pointer" : undefined,
          transform: `translateX(${translateX}px)`,
          transition: swiping ? "none" : "transform 0.2s ease-out",
        }}
        onClick={() => {
          if (!isDraggingRef.current) {
            onEventTap?.(title, time);
          }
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
            {displayTitle}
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
        {/* Teams join button */}
        {joinUrl && !dimmed && (
          <a
            href={joinUrl}
            target="_blank"
            rel="noreferrer noopener"
            onClick={(e) => e.stopPropagation()}
            className="shrink-0 flex items-center gap-1 rounded-full px-2.5 py-1 self-center transition-opacity active:opacity-70"
            style={{
              fontSize: 11,
              fontWeight: 600,
              backgroundColor: "var(--work-bg)",
              color: "var(--work-text)",
              border: "1px solid var(--work-border)",
            }}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m15.5 7.5 5-5M21 3l-5 5" />
              <path d="M8.5 16.5l-5 5M3 21l5-5" />
              <rect x="6" y="6" width="12" height="12" rx="2" />
            </svg>
            Join
          </a>
        )}
      </div>
    </div>
  );
}
