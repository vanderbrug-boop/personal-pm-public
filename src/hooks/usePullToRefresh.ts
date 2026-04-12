"use client";

import { useRef, useState, useEffect, useCallback, type RefObject } from "react";

const THRESHOLD = 60;
const MAX_PULL = 100;
const ACTIVATION_DELTA = 15;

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
      if (!el) return;
      // Only prime for pull if scrolled to top (with tolerance for sub-pixel iOS values)
      if (el.scrollTop > 2) return;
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

      // If scrolled away from top, cancel any active pull
      if (el.scrollTop > 2) {
        if (pullingRef.current) {
          pullingRef.current = false;
          pullDistanceRef.current = 0;
          setPullDistance(0);
        }
        return;
      }

      const deltaY = e.touches[0].clientY - startYRef.current;
      if (deltaY > ACTIVATION_DELTA) {
        pullingRef.current = true;
        const distance = Math.min(deltaY * 0.4, MAX_PULL);
        pullDistanceRef.current = distance;
        setPullDistance(distance);
        // Block native scroll/bounce — only works reliably on document-level listener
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

    // Attach to document level so preventDefault() reliably blocks
    // iOS Safari's compositor-driven native scroll/bounce
    document.addEventListener("touchstart", handleTouchStart, {
      passive: true,
    });
    document.addEventListener("touchmove", handleTouchMove, {
      passive: false,
    });
    document.addEventListener("touchend", handleTouchEnd, { passive: true });

    return () => {
      document.removeEventListener("touchstart", handleTouchStart);
      document.removeEventListener("touchmove", handleTouchMove);
      document.removeEventListener("touchend", handleTouchEnd);
    };
  }, [containerRef, handleTouchStart, handleTouchMove, handleTouchEnd]);

  return { pullDistance, refreshing };
}
