"use client";

import { useRef, useState, useEffect, useCallback, type RefObject } from "react";

const THRESHOLD = 80;
const MAX_PULL = 120;

export function usePullToRefresh(
  onRefresh: () => Promise<void>,
  containerRef: RefObject<HTMLElement | null>
) {
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const startYRef = useRef(0);
  const pullingRef = useRef(false);

  const handleTouchStart = useCallback(
    (e: TouchEvent) => {
      if (refreshing) return;
      const el = containerRef.current;
      if (!el || el.scrollTop > 0) return;
      startYRef.current = e.touches[0].clientY;
      pullingRef.current = false;
    },
    [containerRef, refreshing]
  );

  const handleTouchMove = useCallback(
    (e: TouchEvent) => {
      if (refreshing) return;
      const el = containerRef.current;
      if (!el || el.scrollTop > 0) {
        // If scrolled down, reset
        if (pullingRef.current) {
          pullingRef.current = false;
          setPullDistance(0);
        }
        return;
      }

      const deltaY = e.touches[0].clientY - startYRef.current;
      if (deltaY > 10) {
        pullingRef.current = true;
        // Apply resistance: diminishing returns past threshold
        const distance = Math.min(deltaY * 0.5, MAX_PULL);
        setPullDistance(distance);
        // Prevent native scroll while pulling
        if (distance > 0) {
          e.preventDefault();
        }
      }
    },
    [containerRef, refreshing]
  );

  const handleTouchEnd = useCallback(async () => {
    if (!pullingRef.current) return;
    pullingRef.current = false;

    if (pullDistance >= THRESHOLD) {
      setRefreshing(true);
      setPullDistance(THRESHOLD * 0.5); // Hold at a smaller height while refreshing
      try {
        await onRefresh();
      } catch {
        // silently fail
      }
      setRefreshing(false);
    }
    setPullDistance(0);
  }, [pullDistance, onRefresh]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    // passive: false needed so we can preventDefault on touchmove
    el.addEventListener("touchstart", handleTouchStart, { passive: true });
    el.addEventListener("touchmove", handleTouchMove, { passive: false });
    el.addEventListener("touchend", handleTouchEnd, { passive: true });

    return () => {
      el.removeEventListener("touchstart", handleTouchStart);
      el.removeEventListener("touchmove", handleTouchMove);
      el.removeEventListener("touchend", handleTouchEnd);
    };
  }, [containerRef, handleTouchStart, handleTouchMove, handleTouchEnd]);

  return { pullDistance, refreshing };
}
