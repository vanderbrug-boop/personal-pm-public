"use client";

import { useState, useEffect, useCallback } from "react";
import { api } from "@/lib/api";
import type { ApiTask, ApiStatusCounts } from "@/lib/api";

export function useTasks() {
  const [tasks, setTasks] = useState<ApiTask[]>([]);
  const [summary, setSummary] = useState<ApiStatusCounts>({
    overdue: 0,
    dueSoon: 0,
    onTrack: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchTasks = useCallback(async () => {
    try {
      const [taskData, summaryData] = await Promise.all([
        api.getTasks(),
        api.getTaskSummary(),
      ]);
      setTasks(taskData);
      setSummary(summaryData);
      setError(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to fetch tasks";
      setError(msg);
      console.error("Failed to fetch tasks:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTasks();
  }, [fetchTasks]);

  const createTask = useCallback(
    async (task: {
      title: string;
      category?: string;
      priority?: string;
      due_date?: string;
      notes?: string;
    }) => {
      const created = await api.createTask(task);
      await fetchTasks();
      return created;
    },
    [fetchTasks]
  );

  const updateTask = useCallback(
    async (id: string, updates: Partial<ApiTask>) => {
      const updated = await api.updateTask(id, updates);
      await fetchTasks();
      return updated;
    },
    [fetchTasks]
  );

  const completeTask = useCallback(
    async (id: string) => {
      return updateTask(id, { status: "done" });
    },
    [updateTask]
  );

  return {
    tasks,
    summary,
    loading,
    error,
    refresh: fetchTasks,
    createTask,
    updateTask,
    completeTask,
  };
}
