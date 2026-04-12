"use client";

import { useRef, useState, useEffect, useCallback, type RefObject } from "react";

const THRESHOLD = 60;
const MAX_PULL = 100;

export function usePullToRefresh(
  onRefresh: () => Promise<void>,
  containerRef: RefObject<HTMLElement | null>
) {
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const startYRef = useRef(0);
  const pullDistanceRef = useRef(0);
  const pullingRef = useRef(false);
  const refreshingRef = useRef(false);

  // Keep refs in sync
  refreshingRef.current = refreshing;

  const handleTouchStart = useCallback(
    (e: TouchEvent) => {
      if (refreshingRef.current) return;
      const el = containerRef.current;
      if (!el || el.scrollTop > 0) return;
      startYRef.current = e.touches[0].clientY;
      pullingRef.current = false;
    },
    [containerRef]
  );

  const handleTouchMove = useCallback(
    (e: TouchEvent) => {
      if (refreshingRef.current) return;
      const el = containerRef.current;
      if (!el) return;

      // If already pulling, check scroll position
      if (el.scrollTop > 0) {
        if (pullingRef.current) {
          pullingRef.current = false;
          pullDistanceRef.current = 0;
          setPullDistance(0);
        }
        return;
      }

      const deltaY = e.touches[0].clientY - startYRef.current;
      if (deltaY > 5) {
        pullingRef.current = true;
        const distance = Math.min(deltaY * 0.4, MAX_PULL);
        pullDistanceRef.current = distance;
        setPullDistance(distance);
        e.preventDefault();
      }
    },
    [containerRef]
  );

  const handleTouchEnd = useCallback(async () => {
    if (!pullingRef.current) return;
    pullingRef.current = false;

    const distance = pullDistanceRef.current;
    if (distance >= THRESHOLD) {
      setRefreshing(true);
      setPullDistance(40);
      pullDistanceRef.current = 40;
      try {
        await onRefresh();
      } catch {
        // silently fail
      }
      setRefreshing(false);
    }
    pullDistanceRef.current = 0;
    setPullDistance(0);
  }, [onRefresh]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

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
