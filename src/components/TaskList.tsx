import type { ApiTask } from "@/lib/api";
import { TaskCard } from "./TaskCard";

interface TaskListProps {
  tasks: ApiTask[];
  onComplete?: (id: string) => void;
}

export function TaskList({ tasks, onComplete }: TaskListProps) {
  if (tasks.length === 0) {
    return (
      <section className="px-4 py-2">
        <h2
          className="font-semibold mb-2"
          style={{ fontSize: 14, color: "var(--text-primary)" }}
        >
          Needs attention
        </h2>
        <div
          className="rounded-[12px] border-thin p-4 text-center"
          style={{ fontSize: 13, color: "var(--text-secondary)" }}
        >
          All caught up!
        </div>
      </section>
    );
  }

  return (
    <section className="px-4 py-2">
      <h2
        className="font-semibold mb-2"
        style={{ fontSize: 14, color: "var(--text-primary)" }}
      >
        Needs attention
      </h2>
      <div className="flex flex-col gap-2">
        {tasks.map((task) => (
          <TaskCard key={task.id} task={task} onComplete={onComplete} />
        ))}
      </div>
    </section>
  );
}
