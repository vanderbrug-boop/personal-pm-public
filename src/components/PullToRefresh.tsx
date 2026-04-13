"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

interface PullToRefreshProps {
  /** Ref to the scrollable container — pull only activates when scrollTop === 0 */
  scrollRef: React.RefObject<HTMLElement | null>;
  /** Async callback invoked when pull threshold is met. Spinner shows until it resolves. */
  onRefresh: () => Promise<unknown>;
  /** Distance in px the finger must travel before triggering refresh */
  threshold?: number;
  /** Max visual pull distance (rubber-band cap) */
  maxPull?: number;
  children?: ReactNode;
}

/**
 * iOS-style pull-to-refresh. Mounts a fixed indicator at the top of the
 * provided scroll container. Activates when user starts at scrollTop 0 and
 * drags down past `threshold`.
 */
export function PullToRefresh({
  scrollRef,
  onRefresh,
  threshold = 70,
  maxPull = 110,
}: PullToRefreshProps) {
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const startY = useRef<number | null>(null);
  const active = useRef(false);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    function onTouchStart(e: TouchEvent) {
      if (refreshing) return;
      if (!el || el.scrollTop > 0) return;
      startY.current = e.touches[0].clientY;
      active.current = true;
    }

    function onTouchMove(e: TouchEvent) {
      if (!active.current || startY.current === null) return;
      const delta = e.touches[0].clientY - startY.current;
      if (delta <= 0) {
        setPull(0);
        return;
      }
      // Rubber band: sqrt falloff past 1:1
      const eased = delta < maxPull ? delta : maxPull + Math.sqrt(delta - maxPull);
      setPull(Math.min(eased, maxPull + 20));
      // Prevent the browser's own overscroll bounce while we're handling it
      if (e.cancelable) e.preventDefault();
    }

    async function onTouchEnd() {
      if (!active.current) return;
      active.current = false;
      const shouldRefresh = pull >= threshold;
      startY.current = null;

      if (shouldRefresh) {
        setRefreshing(true);
        setPull(threshold);
        try {
          await onRefresh();
        } catch {
          // swallow — hook surfaces errors
        } finally {
          setRefreshing(false);
          setPull(0);
        }
      } else {
        setPull(0);
      }
    }

    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd);
    el.addEventListener("touchcancel", onTouchEnd);

    return () => {
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [scrollRef, onRefresh, threshold, maxPull, pull, refreshing]);

  const progress = Math.min(pull / threshold, 1);
  const armed = pull >= threshold;

  return (
    <div
      aria-hidden
      className="pointer-events-none fixed top-0 left-0 right-0 flex items-start justify-center"
      style={{
        zIndex: 30,
        height: pull,
        transition: active.current ? "none" : "height 200ms ease",
        overflow: "hidden",
      }}
    >
      <div
        className="flex items-center justify-center"
        style={{
          marginTop: 12,
          width: 32,
          height: 32,
          borderRadius: 999,
          backgroundColor: "var(--bg-secondary)",
          border: "0.5px solid var(--border-color)",
          opacity: Math.max(progress, refreshing ? 1 : 0),
        }}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{
            color: "var(--text-secondary)",
            transform: refreshing
              ? undefined
              : `rotate(${progress * 360}deg)`,
            transition: "transform 120ms linear",
            animation: refreshing ? "spin 0.9s linear infinite" : undefined,
          }}
        >
          {armed || refreshing ? (
            <>
              <path d="M21 12a9 9 0 1 1-3-6.7" />
              <path d="M21 4v5h-5" />
            </>
          ) : (
            <>
              <path d="M12 5v14" />
              <path d="m5 12 7 7 7-7" />
            </>
          )}
        </svg>
      </div>
    </div>
  );
}
