"use client";

import { useState, useEffect, useCallback } from "react";
import { api } from "@/lib/api";
import type { ApiCalendarEvent } from "@/lib/api";

export function useCalendar() {
  const [events, setEvents] = useState<ApiCalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchEvents = useCallback(async () => {
    try {
      const data = await api.getCalendarToday();
      setEvents(data);
      setError(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to fetch calendar";
      setError(msg);
      console.error("Failed to fetch calendar:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchEvents();
  }, [fetchEvents]);

  return { events, loading, error, refresh: fetchEvents };
}
