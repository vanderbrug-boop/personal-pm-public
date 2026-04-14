const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options?.headers,
    },
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`API error ${res.status}: ${body}`);
  }

  return res.json();
}

// Task types from the API (snake_case from SQLite)
export interface ApiTask {
  id: string;
  title: string;
  description: string | null;
  category: string;
  priority: string;
  status: string;
  source: string;
  source_url: string | null;
  due_date: string | null;
  waiting_on: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  notes: string | null;
  snoozed_until: string | null;
  source_context: string | null;
  ms_message_id: string | null;
  project_id: string | null;
  _focus_score?: number;
}

export interface ApiBriefing {
  id: string;
  type?: string;
  focus_ids: string[];
  reasoning: string;
  nudge: string | null;
  generated_at: string;
  acknowledged: boolean;
}

export interface ApiMeetingPrep {
  time: string;
  title: string;
  attendees: string[];
  related_task_ids: string[];
  prep_note: string;
}

export interface ApiMorningBriefing extends ApiBriefing {
  type: "morning";
  greeting: string;
  calendar_summary: string | null;
  overdue_count: number;
  delegation_followups: Array<{
    task_id: string;
    title: string;
    waiting_on: string;
    days_waiting: number;
  }>;
  meeting_prep?: ApiMeetingPrep[];
}

export interface ApiEveningBriefing {
  id: string;
  type: "evening";
  greeting: string;
  tomorrow_calendar_summary: string | null;
  tomorrow_prep: Array<{
    time: string;
    title: string;
    prep_note: string;
  }>;
  carry_forward: string[];
  carry_forward_note: string | null;
  nudge: string | null;
  tomorrow_event_count: number;
  tasks_completed_today: number;
  generated_at: string;
  acknowledged: boolean;
}

export interface ApiCalendarEvent {
  id: string;
  google_event_id: string;
  title: string;
  start_time: string;
  end_time: string;
  calendar_name: string | null;
  calendar_id: string | null;
  category: string;
  synced_at: string;
  join_url: string | null;
  web_link: string | null;
}

export interface ApiTaskInteraction {
  id: string;
  action: string;
  details: string | null;
  created_at: string;
}

export interface ApiTaskDetail {
  task: ApiTask;
  interactions: ApiTaskInteraction[];
}

export interface ApiWeeklyReview {
  completed_count: number;
  created_count: number;
  archived_count: number;
  open_tasks: ApiTask[];
  waiting_tasks: ApiTask[];
  deferred_tasks: ApiTask[];
  stale_tasks: ApiTask[];
  completed_this_week: ApiTask[];
  ai_summary: {
    wins: string;
    concerns: string;
    suggestion: string;
  } | null;
}

export interface ApiProject {
  id: string;
  name: string;
  description: string | null;
  category: string;
  status: string;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  task_count: number;
  completed_count: number;
}

export interface ApiProjectDetail {
  project: ApiProject;
  tasks: ApiTask[];
}

export interface ApiStatusCounts {
  overdue: number;
  dueSoon: number;
  onTrack: number;
}

// Tasks
export const api = {
  getTasks(params?: { category?: string; status?: string; priority?: string }) {
    const query = new URLSearchParams();
    if (params?.category) query.set("category", params.category);
    if (params?.status) query.set("status", params.status);
    if (params?.priority) query.set("priority", params.priority);
    const qs = query.toString();
    return request<ApiTask[]>(`/api/tasks${qs ? `?${qs}` : ""}`);
  },

  getTaskDetail(id: string) {
    return request<ApiTaskDetail>(`/api/tasks/${id}/detail`);
  },

  getTaskSummary() {
    return request<ApiStatusCounts>("/api/tasks/summary");
  },

  createTask(task: {
    title: string;
    category?: string;
    priority?: string;
    due_date?: string;
    notes?: string;
  }) {
    return request<ApiTask>("/api/tasks", {
      method: "POST",
      body: JSON.stringify({ ...task, source: "manual" }),
    });
  },

  updateTask(id: string, updates: Partial<ApiTask>) {
    return request<ApiTask>(`/api/tasks/${id}`, {
      method: "PATCH",
      body: JSON.stringify(updates),
    });
  },

  deleteTask(id: string) {
    return request<{ success: boolean }>(`/api/tasks/${id}`, {
      method: "DELETE",
    });
  },

  snoozeTask(id: string, options: { hours?: number; until?: string }) {
    return request<ApiTask>(`/api/tasks/${id}/snooze`, {
      method: "POST",
      body: JSON.stringify(options),
    });
  },

  deferTask(id: string, reviewDate?: string) {
    return request<ApiTask>(`/api/tasks/${id}/defer`, {
      method: "POST",
      body: JSON.stringify({ review_date: reviewDate }),
    });
  },

  getSnoozedTasks() {
    return request<ApiTask[]>("/api/tasks/snoozed");
  },

  getLatestBriefing() {
    return request<ApiBriefing | null>("/api/briefings/latest");
  },

  getLatestMorningBriefing() {
    return request<ApiMorningBriefing | null>("/api/briefings/latest?type=morning");
  },

  getLatestEveningBriefing() {
    return request<ApiEveningBriefing | null>("/api/briefings/latest?type=evening");
  },

  refreshBriefing(force = false) {
    const qs = force ? "?force=true" : "";
    return request<{ refreshed: boolean }>(`/api/briefings/refresh${qs}`, {
      method: "POST",
    });
  },

  regenerateBriefing(type: "morning" | "evening" = "morning") {
    return request<{ success: boolean }>(`/api/briefings/regenerate?type=${type}`, {
      method: "POST",
    });
  },

  acknowledgeBriefing(id: string) {
    return request<{ success: boolean }>(`/api/briefings/${id}/acknowledge`, {
      method: "POST",
    });
  },

  // Push notifications
  getVapidKey() {
    return request<{ key: string }>("/api/push/vapid-key");
  },

  subscribePush(subscription: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
  }) {
    return request<{ success: boolean }>("/api/push/subscribe", {
      method: "POST",
      body: JSON.stringify(subscription),
    });
  },

  unsubscribePush(endpoint: string) {
    return request<{ success: boolean }>("/api/push/unsubscribe", {
      method: "DELETE",
      body: JSON.stringify({ endpoint }),
    });
  },

  // Calendar
  getCalendarToday() {
    return request<ApiCalendarEvent[]>("/api/calendar/today");
  },

  getCalendarPreferences() {
    return request<
      Array<{
        calendar_id: string;
        calendar_name: string;
        provider: string;
        visible: boolean;
      }>
    >("/api/calendar/preferences");
  },

  setCalendarVisibility(calendarId: string, visible: boolean) {
    return request<{ success: boolean }>(
      `/api/calendar/preferences/${encodeURIComponent(calendarId)}`,
      {
        method: "PATCH",
        body: JSON.stringify({ visible }),
      }
    );
  },

  // Chat
  sendMessage(message: string) {
    return request<{ response: string }>("/api/chat", {
      method: "POST",
      body: JSON.stringify({ message }),
    });
  },

  getChatHistory() {
    return request<
      Array<{ id: string; role: string; content: string; created_at: string }>
    >("/api/chat/history");
  },

  // Status & Sync
  getStatus() {
    return request<{
      integrations: Record<
        string,
        {
          connected: boolean;
          lastSync?: string | null;
          lastCalSync?: string | null;
          lastEmailSync?: string | null;
          label: string;
        }
      >;
      pushSubscriptions: number;
    }>("/api/status");
  },

  triggerSync() {
    return request<{ synced: boolean; results: Record<string, unknown> }>(
      "/api/sync",
      { method: "POST" }
    );
  },

  // Weekly review
  generateWeeklyReview() {
    return request<ApiWeeklyReview>("/api/weekly-review", { method: "POST" });
  },

  // Projects
  getProjects(status = "active") {
    return request<ApiProject[]>(`/api/projects?status=${status}`);
  },

  getProjectDetail(id: string) {
    return request<ApiProjectDetail>(`/api/projects/${id}`);
  },

  createProject(project: {
    name: string;
    description?: string;
    category?: string;
  }) {
    return request<ApiProject>("/api/projects", {
      method: "POST",
      body: JSON.stringify(project),
    });
  },

  updateProject(id: string, updates: Partial<ApiProject>) {
    return request<ApiProject>(`/api/projects/${id}`, {
      method: "PATCH",
      body: JSON.stringify(updates),
    });
  },

  deleteProject(id: string) {
    return request<{ success: boolean }>(`/api/projects/${id}`, {
      method: "DELETE",
    });
  },

  assignTaskToProject(projectId: string, taskId: string) {
    return request<ApiTask>(`/api/projects/${projectId}/tasks/${taskId}`, {
      method: "POST",
    });
  },

  removeTaskFromProject(projectId: string, taskId: string) {
    return request<ApiTask>(`/api/projects/${projectId}/tasks/${taskId}`, {
      method: "DELETE",
    });
  },

  // Health
  health() {
    return request<{ status: string; timestamp: string }>("/api/health");
  },
};
