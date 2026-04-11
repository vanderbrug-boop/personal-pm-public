"use client";

import { useState, useCallback, useRef } from "react";
import { Header } from "@/components/Header";
import { StatusBar } from "@/components/StatusBar";
import { CalendarView } from "@/components/CalendarView";
import { TaskList } from "@/components/TaskList";
import { ChatPanel } from "@/components/ChatPanel";
import { AddTaskButton } from "@/components/AddTaskButton";
import { useTasks } from "@/hooks/useTasks";
import { useCalendar } from "@/hooks/useCalendar";
import { useChat } from "@/hooks/useChat";

export function Dashboard() {
  const { tasks, summary, loading, error, completeTask, updateTask, createTask, refresh } = useTasks();
  const { events } = useCalendar();
  const { messages, sendMessage, loading: chatLoading } = useChat(refresh);
  const [undoToast, setUndoToast] = useState<{ id: string; title: string } | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleComplete = useCallback(async (id: string) => {
    const task = tasks.find(t => t.id === id);
    await completeTask(id);
    if (task) {
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      setUndoToast({ id, title: task.title });
      undoTimerRef.current = setTimeout(() => setUndoToast(null), 5000);
    }
  }, [tasks, completeTask]);

  const handleUndo = useCallback(async () => {
    if (!undoToast) return;
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    await updateTask(undoToast.id, { status: "open" });
    setUndoToast(null);
  }, [undoToast, updateTask]);

  // Sort by priority then age for "needs attention"
  const priorityOrder: Record<string, number> = {
    critical: 0,
    high: 1,
    medium: 2,
    low: 3,
  };
  const topTasks = [...tasks]
    .filter((t) => t.status !== "done" && t.status !== "archived")
    .sort((a, b) => {
      const pDiff =
        (priorityOrder[a.priority] ?? 3) - (priorityOrder[b.priority] ?? 3);
      if (pDiff !== 0) return pDiff;
      return (
        new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
      );
    })
    .slice(0, 6);

  if (loading) {
    return (
      <div className="flex flex-col pb-4">
        <Header />
        <div
          className="flex items-center justify-center py-20"
          style={{ color: "var(--text-secondary)", fontSize: 14 }}
        >
          Loading...
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col pb-4">
        <Header />
        <div
          className="mx-4 mt-4 rounded-[12px] border-thin p-4 text-center"
          style={{
            backgroundColor: "var(--overdue-bg)",
            color: "var(--overdue-text)",
            fontSize: 13,
          }}
        >
          <p className="font-medium">Cannot connect to backend</p>
          <p className="mt-1 opacity-75">
            Make sure the backend is running on port 3001
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col pb-20">
      <Header />
      <StatusBar counts={summary} />
      <CalendarView events={events} />
      <TaskList tasks={topTasks} onComplete={handleComplete} />
      <ChatPanel messages={messages} loading={chatLoading} onSend={sendMessage} />
      <AddTaskButton onCreate={createTask} />

      {/* Undo toast */}
      {undoToast && (
        <div
          className="fixed bottom-20 left-4 right-4 z-50 flex items-center justify-between rounded-[12px] px-4 py-3 mx-auto"
          style={{
            maxWidth: 480,
            backgroundColor: "var(--text-primary)",
            color: "var(--bg-primary)",
            fontSize: 14,
          }}
        >
          <span className="truncate mr-3">
            Completed &ldquo;{undoToast.title}&rdquo;
          </span>
          <button
            onClick={handleUndo}
            className="shrink-0 font-semibold"
            style={{ color: "var(--work-badge)" }}
          >
            Undo
          </button>
        </div>
      )}
    </div>
  );
}
