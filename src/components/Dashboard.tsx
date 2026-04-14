"use client";

import { useState, useCallback, useRef, useMemo, useEffect } from "react";
import { Header } from "@/components/Header";
import { ChatPromptBar } from "@/components/ChatPromptBar";
import { CalendarView } from "@/components/CalendarView";
import { TaskList } from "@/components/TaskList";
import { TaskActionSheet } from "@/components/TaskActionSheet";
import { ChatPanel } from "@/components/ChatPanel";
import { AddTaskButton } from "@/components/AddTaskButton";
import { DashboardSkeleton } from "@/components/DashboardSkeleton";
import { NotificationCard } from "@/components/NotificationCard";
import { MorningBriefingCard } from "@/components/MorningBriefingCard";
import { EveningBriefingCard } from "@/components/EveningBriefingCard";
import { SettingsPanel } from "@/components/SettingsPanel";
import { WeeklyReview } from "@/components/WeeklyReview";
import { TaskDetailPanel } from "@/components/TaskDetailPanel";
import { ProjectList } from "@/components/ProjectList";
import { ProjectDetailPanel } from "@/components/ProjectDetailPanel";
import { CreateProjectModal } from "@/components/CreateProjectModal";
import { PullToRefresh } from "@/components/PullToRefresh";
import { useTasks } from "@/hooks/useTasks";
import { useCalendar } from "@/hooks/useCalendar";
import { useChat } from "@/hooks/useChat";
import { usePushNotifications } from "@/hooks/usePushNotifications";
import { api } from "@/lib/api";
import type { ApiTask, ApiProject, ApiBriefing, ApiMorningBriefing, ApiEveningBriefing } from "@/lib/api";
import { hapticMedium } from "@/lib/haptics";

function WeeklyReviewCard({ onStart }: { onStart: () => void }) {
  // Show on Sundays (PT timezone)
  const dayPT = new Date().toLocaleDateString("en-US", {
    weekday: "long",
    timeZone: "America/Los_Angeles",
  });
  if (dayPT !== "Sunday") return null;

  return (
    <div className="px-4 pt-2">
      <button
        onClick={onStart}
        className="w-full rounded-[12px] border-thin px-4 py-3 flex items-center gap-3 active:opacity-80 transition-opacity"
        style={{ backgroundColor: "var(--family-bg)", borderColor: "var(--family-border)" }}
      >
        <span style={{ fontSize: 20 }}>📋</span>
        <div className="text-left flex-1">
          <div className="font-semibold" style={{ fontSize: 14, color: "var(--family-text)" }}>
            Weekly Review
          </div>
          <div style={{ fontSize: 12, color: "var(--family-text)", opacity: 0.7 }}>
            Review your tasks and start the week fresh
          </div>
        </div>
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="var(--family-text)"
          strokeWidth="2"
          strokeLinecap="round"
        >
          <path d="m9 18 6-6-6-6" />
        </svg>
      </button>
    </div>
  );
}

export function Dashboard() {
  const {
    tasks,
    loading,
    error,
    completeTask,
    updateTask,
    createTask,
    snoozeTask,
    deferTask,
    archiveTask,
    refresh,
  } = useTasks();
  const { events, refresh: refreshCalendar } = useCalendar();
  const { messages, sendMessage, loading: chatLoading } = useChat(refresh);

  // Chat state (lifted from ChatPanel)
  const [chatExpanded, setChatExpanded] = useState(false);
  const [prefillMessage, setPrefillMessage] = useState<string | undefined>();

  // Task filtering
  const [filterCategory, setFilterCategory] = useState("all");
  const [showCompleted, setShowCompleted] = useState(false);

  // Action sheet state
  const [actionSheetTask, setActionSheetTask] = useState<ApiTask | null>(null);

  // Task detail panel
  const [detailTask, setDetailTask] = useState<ApiTask | null>(null);

  // AI briefing
  const [briefing, setBriefing] = useState<ApiBriefing | null>(null);
  const [morningBriefing, setMorningBriefing] = useState<ApiMorningBriefing | null>(null);
  const [eveningBriefing, setEveningBriefing] = useState<ApiEveningBriefing | null>(null);

  // Time-of-day awareness: determine which briefing card to show.
  // Before 10am PT → morning card. After 4pm PT → evening card. In between → neither.
  const getPTHour = () => {
    const ptTime = new Date().toLocaleString("en-US", {
      hour: "numeric",
      hour12: false,
      timeZone: "America/Los_Angeles",
    });
    return parseInt(ptTime, 10);
  };
  const [ptHour, setPtHour] = useState(() => getPTHour());
  // Re-check the hour every 5 minutes so the card transitions smoothly
  useEffect(() => {
    const interval = setInterval(() => setPtHour(getPTHour()), 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  // Settings panel
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Weekly review
  const [weeklyReviewOpen, setWeeklyReviewOpen] = useState(false);

  // Projects
  const [selectedProject, setSelectedProject] = useState<ApiProject | null>(null);
  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const [projectRefreshKey, setProjectRefreshKey] = useState(0);
  const [projectNames, setProjectNames] = useState<Record<string, string>>({});

  // Scroll container — pull-to-refresh attaches here
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // Refresh (used by both header button and pull-to-refresh)
  const [refreshing, setRefreshing] = useState(false);
  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      // Kick a backend sync first so new items from Slack/email/OneNote
      // are captured before we re-read tasks and re-curate focus.
      await api.triggerSync().catch(() => {});
      // Force a focus re-curation (bypasses the 30-min cooldown).
      await api.refreshBriefing(true).catch(() => {});
      await Promise.all([refresh(), refreshCalendar()]);
      // Refresh briefing cards
      api.getLatestBriefing().then(setBriefing).catch(() => {});
      // Regenerate the appropriate briefing based on time of day
      const currentHour = getPTHour();
      setPtHour(currentHour);
      if (currentHour < 10) {
        api.regenerateBriefing("morning").then(() => {
          api.getLatestMorningBriefing().then((mb) => {
            if (mb && !mb.acknowledged) {
              const today = new Date().toISOString().split("T")[0];
              const generatedDate = mb.generated_at?.split("T")[0];
              if (generatedDate === today) setMorningBriefing(mb);
            }
          }).catch(() => {});
        }).catch(() => {});
      } else if (currentHour >= 16) {
        api.regenerateBriefing("evening").then(() => {
          api.getLatestEveningBriefing().then((eb) => {
            if (eb && !eb.acknowledged) {
              const today = new Date().toISOString().split("T")[0];
              const generatedDate = eb.generated_at?.split("T")[0];
              if (generatedDate === today) setEveningBriefing(eb);
            }
          }).catch(() => {});
        }).catch(() => {});
      }
    } finally {
      setRefreshing(false);
    }
  }, [refresh, refreshCalendar]);

  // Sync-on-focus: when the PWA comes back to the foreground (tab focus,
  // visibility change, or iOS "pageshow" from the bfcache), kick a refresh
  // so deletions in Google/Outlook/Slack show up within seconds instead of
  // waiting for the next 15-min cron tick. Cooldown: 20s between triggers
  // so quickly alt-tabbing doesn't hammer the backend.
  const lastFocusSyncRef = useRef<number>(0);
  useEffect(() => {
    const COOLDOWN_MS = 20_000;
    const maybeSync = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastFocusSyncRef.current < COOLDOWN_MS) return;
      lastFocusSyncRef.current = now;
      handleRefresh();
    };
    document.addEventListener("visibilitychange", maybeSync);
    window.addEventListener("focus", maybeSync);
    // iOS Safari restores from bfcache on back-nav — fires pageshow, not focus
    window.addEventListener("pageshow", maybeSync);
    return () => {
      document.removeEventListener("visibilitychange", maybeSync);
      window.removeEventListener("focus", maybeSync);
      window.removeEventListener("pageshow", maybeSync);
    };
  }, [handleRefresh]);

  // Push notifications
  const pushNotifications = usePushNotifications();

  // Snoozed tasks count
  const [snoozedCount, setSnoozedCount] = useState(0);
  const [snoozedTasks, setSnoozedTasks] = useState<ApiTask[]>([]);

  // Undo toast — tracks any reversible action
  const [undoToast, setUndoToast] = useState<{
    id: string;
    title: string;
    message: string;
    reverseUpdates: Partial<ApiTask>;
  } | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function showUndo(id: string, title: string, message: string, reverseUpdates: Partial<ApiTask>) {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setUndoToast({ id, title, message, reverseUpdates });
    undoTimerRef.current = setTimeout(() => setUndoToast(null), 5000);
  }

  // Fetch project names for task card badges
  useEffect(() => {
    api.getProjects("active").then((projects) => {
      const names: Record<string, string> = {};
      for (const p of projects) {
        names[p.id] = p.name;
      }
      setProjectNames(names);
    }).catch(() => {});
  }, [tasks, projectRefreshKey]);

  // Fetch briefing, morning/evening briefing, and snoozed count on mount and when tasks change
  useEffect(() => {
    api.getLatestBriefing().then(setBriefing).catch(() => {});
    const today = new Date().toISOString().split("T")[0];

    // Morning briefing: only show if before 10am PT, generated today, not acknowledged
    if (ptHour < 10) {
      api
        .getLatestMorningBriefing()
        .then((mb) => {
          if (mb && !mb.acknowledged) {
            const generatedDate = mb.generated_at?.split("T")[0];
            if (generatedDate === today) {
              setMorningBriefing(mb);
            }
          }
        })
        .catch(() => {});
    } else {
      setMorningBriefing(null);
    }

    // Evening briefing: only show after 4pm PT, generated today, not acknowledged
    if (ptHour >= 16) {
      api
        .getLatestEveningBriefing()
        .then((eb) => {
          if (eb && !eb.acknowledged) {
            const generatedDate = eb.generated_at?.split("T")[0];
            if (generatedDate === today) {
              setEveningBriefing(eb);
            }
          }
        })
        .catch(() => {});
    } else {
      setEveningBriefing(null);
    }
    api
      .getSnoozedTasks()
      .then((t) => {
        setSnoozedTasks(t);
        setSnoozedCount(t.length);
      })
      .catch(() => {});
  }, [tasks]);

  // On first load, trigger background curation refresh if stale
  const hasTriggeredRefresh = useRef(false);
  useEffect(() => {
    if (hasTriggeredRefresh.current || loading) return;
    hasTriggeredRefresh.current = true;
    api
      .refreshBriefing()
      .then((res) => {
        if (res.refreshed) {
          // Re-fetch the updated briefing
          api.getLatestBriefing().then(setBriefing).catch(() => {});
        }
      })
      .catch(() => {});
  }, [loading]);

  // Tasks arrive pre-sorted by focus score from the API
  const allActiveTasks = useMemo(
    () => tasks.filter((t) => t.status !== "done" && t.status !== "archived"),
    [tasks]
  );

  const completedTasks = useMemo(
    () => tasks.filter((t) => t.status === "done"),
    [tasks]
  );

  // Filter active tasks by category (or show snoozed)
  const filteredTasks = useMemo(() => {
    if (filterCategory === "snoozed") return snoozedTasks;
    if (filterCategory === "all") return allActiveTasks;
    return allActiveTasks.filter((t) => t.category === filterCategory);
  }, [allActiveTasks, snoozedTasks, filterCategory]);

  const handleComplete = useCallback(
    async (id: string) => {
      const task = tasks.find((t) => t.id === id);
      await completeTask(id);
      if (task) {
        showUndo(id, task.title, `Completed "${task.title}"`, {
          status: task.status,
          completed_at: null,
        } as Partial<ApiTask>);
      }
    },
    [tasks, completeTask]
  );

  const handleUndo = useCallback(async () => {
    if (!undoToast) return;
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    await updateTask(undoToast.id, undoToast.reverseUpdates);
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

  // Action sheet handlers
  const handleSnooze = useCallback(
    async (id: string, options: { hours?: number; until?: string }) => {
      const task = tasks.find((t) => t.id === id);
      await snoozeTask(id, options);
      if (task) {
        showUndo(id, task.title, `Snoozed "${task.title}"`, {
          snoozed_until: task.snoozed_until ?? null,
        } as Partial<ApiTask>);
      }
    },
    [tasks, snoozeTask]
  );

  const handleDefer = useCallback(
    async (id: string) => {
      const task = tasks.find((t) => t.id === id);
      await deferTask(id);
      if (task) {
        showUndo(id, task.title, `Deferred "${task.title}"`, {
          priority: task.priority,
          snoozed_until: task.snoozed_until ?? null,
        } as Partial<ApiTask>);
      }
    },
    [tasks, deferTask]
  );

  const handleWaiting = useCallback(
    async (id: string, waitingOn: string) => {
      await updateTask(id, { status: "waiting", waiting_on: waitingOn } as Partial<ApiTask>);
    },
    [updateTask]
  );

  const handleArchive = useCallback(
    async (id: string) => {
      const task = tasks.find((t) => t.id === id);
      await archiveTask(id);
      if (task) {
        showUndo(id, task.title, `Archived "${task.title}"`, {
          status: task.status,
        } as Partial<ApiTask>);
      }
    },
    [tasks, archiveTask]
  );

  const handleAcknowledgeMorningBriefing = useCallback(async () => {
    if (!morningBriefing) return;
    await api.acknowledgeBriefing(morningBriefing.id);
    setMorningBriefing(null);
  }, [morningBriefing]);

  const handleAcknowledgeEveningBriefing = useCallback(async () => {
    if (!eveningBriefing) return;
    await api.acknowledgeBriefing(eveningBriefing.id);
    setEveningBriefing(null);
  }, [eveningBriefing]);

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
    <div ref={scrollRef} className="flex flex-col pb-20 h-[100dvh] overflow-y-auto" style={{ overscrollBehaviorY: "contain" }}>
      <PullToRefresh scrollRef={scrollRef} onRefresh={handleRefresh} />
      <Header
        taskCount={allActiveTasks.length}
        onAvatarTap={() => setSettingsOpen(true)}
        onRefresh={handleRefresh}
        refreshing={refreshing}
      />
      <NotificationCard
        isSupported={pushNotifications.isSupported}
        isStandalone={pushNotifications.isStandalone}
        isSubscribed={pushNotifications.isSubscribed}
        dismissed={pushNotifications.dismissed}
        permission={pushNotifications.permission}
        onEnable={pushNotifications.subscribe}
        onDismiss={pushNotifications.dismiss}
      />
      {morningBriefing && ptHour < 10 && (
        <MorningBriefingCard
          briefing={morningBriefing}
          onAcknowledge={handleAcknowledgeMorningBriefing}
        />
      )}
      {eveningBriefing && ptHour >= 16 && (
        <EveningBriefingCard
          briefing={eveningBriefing}
          onAcknowledge={handleAcknowledgeEveningBriefing}
        />
      )}
      {/* Weekly review nudge — show on Sundays or via settings */}
      <WeeklyReviewCard onStart={() => setWeeklyReviewOpen(true)} />
      <ChatPromptBar onTap={() => openChat()} />
      <CalendarView events={events} onEventTap={handleEventTap} />
      <ProjectList
        onProjectTap={setSelectedProject}
        onCreateProject={() => setCreateProjectOpen(true)}
        refreshKey={projectRefreshKey}
      />
      <TaskList
        tasks={filteredTasks}
        completedTasks={completedTasks}
        showCompleted={showCompleted}
        onToggleCompleted={() => setShowCompleted((p) => !p)}
        filterCategory={filterCategory}
        onFilterChange={setFilterCategory}
        onComplete={handleComplete}
        onActionSheet={setActionSheetTask}
        onTaskTap={setDetailTask}
        briefing={briefing}
        snoozedCount={snoozedCount}
        projectNames={projectNames}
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

      {/* Task detail panel */}
      <TaskDetailPanel
        task={detailTask}
        onClose={() => setDetailTask(null)}
        onComplete={handleComplete}
        onActionSheet={setActionSheetTask}
        projectName={detailTask?.project_id ? projectNames[detailTask.project_id] : undefined}
      />

      {/* Project detail panel */}
      <ProjectDetailPanel
        project={selectedProject}
        onClose={() => {
          setSelectedProject(null);
          setProjectRefreshKey((k) => k + 1);
        }}
        onComplete={handleComplete}
        onActionSheet={setActionSheetTask}
        onTaskTap={setDetailTask}
      />

      {/* Create project modal */}
      <CreateProjectModal
        open={createProjectOpen}
        onClose={() => setCreateProjectOpen(false)}
        onCreate={async (project) => {
          await api.createProject(project);
          setProjectRefreshKey((k) => k + 1);
        }}
      />

      {/* Task action sheet */}
      {actionSheetTask && (
        <TaskActionSheet
          task={actionSheetTask}
          onClose={() => setActionSheetTask(null)}
          onSnooze={handleSnooze}
          onDefer={handleDefer}
          onWaiting={handleWaiting}
          onArchive={handleArchive}
          onUpdate={async (id, updates) => {
            const task = tasks.find((t) => t.id === id);
            await updateTask(id, updates);
            if (task) {
              // Build reverse updates from original task values
              const reverse: Partial<ApiTask> = {};
              if ("category" in updates) reverse.category = task.category;
              if ("priority" in updates) reverse.priority = task.priority;
              if ("due_date" in updates) reverse.due_date = task.due_date;
              if ("status" in updates) reverse.status = task.status;

              const labels: string[] = [];
              if ("category" in updates) labels.push(`category → ${updates.category}`);
              if ("priority" in updates) labels.push(`priority → ${updates.priority}`);
              if ("due_date" in updates) labels.push(updates.due_date ? `due ${updates.due_date}` : "due date cleared");
              const msg = labels.length > 0
                ? `Updated "${task.title}": ${labels.join(", ")}`
                : `Updated "${task.title}"`;
              showUndo(id, task.title, msg, reverse);
            }
          }}
        />
      )}

      {/* Weekly review */}
      <WeeklyReview
        open={weeklyReviewOpen}
        onClose={() => {
          setWeeklyReviewOpen(false);
          refresh();
        }}
        onTaskAction={async (id, action) => {
          if (action === "done") await completeTask(id);
          else if (action === "archive") await archiveTask(id);
        }}
        onTaskUpdate={updateTask}
      />

      {/* Settings panel */}
      <SettingsPanel
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onCalendarChanged={refreshCalendar}
        onWeeklyReview={() => setWeeklyReviewOpen(true)}
      />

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
            {undoToast.message}
          </span>
          <button
            onClick={() => { hapticMedium(); handleUndo(); }}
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
