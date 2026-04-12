"use client";

import { useRef, useState, useEffect, useCallback, type RefObject } from "react";

const THRESHOLD = 60;
const MAX_PULL = 120;

function applyResistance(delta: number): number {
  // Rubber-band resistance: slows down as you pull further
  if (delta <= 0) return 0;
  const maxDelta = 200;
  const ratio = Math.min(delta / maxDelta, 1);
  return MAX_PULL * (1 - Math.pow(1 - ratio, 2));
}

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
  const activatedRef = useRef(false);

  refreshingRef.current = refreshing;

  const handleTouchStart = useCallback(
    (e: TouchEvent) => {
      if (refreshingRef.current) return;
      if (e.touches.length !== 1) return;
      const el = containerRef.current;
      if (!el) return;
      // Only prime for pull when at the very top
      if (el.scrollTop <= 2) {
        startYRef.current = e.touches[0].clientY;
        activatedRef.current = true;
      } else {
        activatedRef.current = false;
      }
      pullingRef.current = false;
    },
    [containerRef]
  );

  const handleTouchMove = useCallback(
    (e: TouchEvent) => {
      if (refreshingRef.current || !activatedRef.current) return;
      const el = containerRef.current;
      if (!el) return;

      // If user scrolled back into content, cancel
      if (el.scrollTop > 2) {
        if (pullingRef.current) {
          pullingRef.current = false;
          pullDistanceRef.current = 0;
          setPullDistance(0);
        }
        activatedRef.current = false;
        return;
      }

      const deltaY = e.touches[0].clientY - startYRef.current;

      if (deltaY > 10 && el.scrollTop <= 2) {
        // We're pulling down from the top — take over the gesture
        e.preventDefault();
        pullingRef.current = true;
        const distance = applyResistance(deltaY);
        pullDistanceRef.current = distance;
        setPullDistance(distance);
      }
    },
    [containerRef]
  );

  const handleTouchEnd = useCallback(async () => {
    if (!pullingRef.current) return;
    pullingRef.current = false;
    activatedRef.current = false;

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

    // Listen on the scrollable container itself with passive:false
    // so preventDefault() blocks iOS Safari's scroll handling.
    // html/body must have overflow:hidden to prevent native rubber-band.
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
