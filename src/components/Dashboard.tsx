"use client";

import { useState, useCallback, useRef, useMemo } from "react";
import { Header } from "@/components/Header";
import { ChatPromptBar } from "@/components/ChatPromptBar";
import { CalendarView } from "@/components/CalendarView";
import { TaskList } from "@/components/TaskList";
import { ChatPanel } from "@/components/ChatPanel";
import { AddTaskButton } from "@/components/AddTaskButton";
import { DashboardSkeleton } from "@/components/DashboardSkeleton";
import { useTasks } from "@/hooks/useTasks";
import { useCalendar } from "@/hooks/useCalendar";
import { useChat } from "@/hooks/useChat";

export function Dashboard() {
  const { tasks, loading, error, completeTask, updateTask, createTask, refresh } =
    useTasks();
  const { events } = useCalendar();
  const { messages, sendMessage, loading: chatLoading } = useChat(refresh);

  // Chat state (lifted from ChatPanel)
  const [chatExpanded, setChatExpanded] = useState(false);
  const [prefillMessage, setPrefillMessage] = useState<string | undefined>();

  // Task filtering
  const [filterCategory, setFilterCategory] = useState("all");
  const [showCompleted, setShowCompleted] = useState(false);

  // Undo toast
  const [undoToast, setUndoToast] = useState<{
    id: string;
    title: string;
  } | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Sort tasks by priority then age
  const priorityOrder: Record<string, number> = {
    critical: 0,
    high: 1,
    medium: 2,
    low: 3,
  };

  const allActiveTasks = useMemo(
    () =>
      [...tasks]
        .filter((t) => t.status !== "done" && t.status !== "archived")
        .sort((a, b) => {
          const pDiff =
            (priorityOrder[a.priority] ?? 3) -
            (priorityOrder[b.priority] ?? 3);
          if (pDiff !== 0) return pDiff;
          return (
            new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
          );
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tasks]
  );

  const completedTasks = useMemo(
    () => tasks.filter((t) => t.status === "done"),
    [tasks]
  );

  // Filter active tasks by category
  const filteredTasks = useMemo(
    () =>
      filterCategory === "all"
        ? allActiveTasks
        : allActiveTasks.filter((t) => t.category === filterCategory),
    [allActiveTasks, filterCategory]
  );

  const handleComplete = useCallback(
    async (id: string) => {
      const task = tasks.find((t) => t.id === id);
      await completeTask(id);
      if (task) {
        if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
        setUndoToast({ id, title: task.title });
        undoTimerRef.current = setTimeout(() => setUndoToast(null), 5000);
      }
    },
    [tasks, completeTask]
  );

  const handleUndo = useCallback(async () => {
    if (!undoToast) return;
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    await updateTask(undoToast.id, { status: "open" });
    setUndoToast(null);
  }, [undoToast, updateTask]);

  const openChat = useCallback((message?: string) => {
    setPrefillMessage(message);
    setChatExpanded(true);
  }, []);

  const closeChat = useCallback(() => {
    setChatExpanded(false);
    setPrefillMessage(undefined);
  }, []);

  const handleEventTap = useCallback(
    (title: string, time: string) => {
      openChat(`Tell me about "${title}" at ${time}`);
    },
    [openChat]
  );

  if (loading) {
    return <DashboardSkeleton />;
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
      <Header taskCount={allActiveTasks.length} />
      <ChatPromptBar onTap={() => openChat()} />
      <CalendarView events={events} onEventTap={handleEventTap} />
      <TaskList
        tasks={filteredTasks}
        completedTasks={completedTasks}
        showCompleted={showCompleted}
        onToggleCompleted={() => setShowCompleted((p) => !p)}
        filterCategory={filterCategory}
        onFilterChange={setFilterCategory}
        onComplete={handleComplete}
      />
      <ChatPanel
        messages={messages}
        loading={chatLoading}
        onSend={sendMessage}
        expanded={chatExpanded}
        onClose={closeChat}
        prefillMessage={prefillMessage}
      />
      <AddTaskButton onCreate={createTask} hidden={chatExpanded} />

      {/* Undo toast */}
      {undoToast && (
        <div
          className="fixed bottom-24 left-4 right-4 z-50 flex items-center justify-between rounded-[12px] px-4 py-3 mx-auto toast-enter"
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
