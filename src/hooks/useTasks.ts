"use client";

import { useState, useEffect, useCallback } from "react";
import { api } from "@/lib/api";
import type { ApiTask } from "@/lib/api";

export function useTasks() {
  const [tasks, setTasks] = useState<ApiTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchTasks = useCallback(async () => {
    try {
      const taskData = await api.getTasks();
      setTasks(taskData);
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

  const snoozeTask = useCallback(
    async (id: string, options: { hours?: number; until?: string }) => {
      const result = await api.snoozeTask(id, options);
      await fetchTasks();
      return result;
    },
    [fetchTasks]
  );

  const deferTask = useCallback(
    async (id: string, reviewDate?: string) => {
      const result = await api.deferTask(id, reviewDate);
      await fetchTasks();
      return result;
    },
    [fetchTasks]
  );

  const archiveTask = useCallback(
    async (id: string) => {
      await api.deleteTask(id);
      await fetchTasks();
    },
    [fetchTasks]
  );

  return {
    tasks,
    loading,
    error,
    refresh: fetchTasks,
    createTask,
    updateTask,
    completeTask,
    snoozeTask,
    deferTask,
    archiveTask,
  };
}
