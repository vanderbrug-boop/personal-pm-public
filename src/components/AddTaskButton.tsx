"use client";

import { useState } from "react";
import { AddTaskModal } from "./AddTaskModal";

interface AddTaskButtonProps {
  onCreate: (task: {
    title: string;
    category?: string;
    priority?: string;
    due_date?: string;
    notes?: string;
  }) => Promise<unknown>;
  hidden?: boolean;
}

export function AddTaskButton({ onCreate, hidden }: AddTaskButtonProps) {
  const [showModal, setShowModal] = useState(false);

  if (hidden) return null;

  return (
    <>
      <button
        onClick={() => setShowModal(true)}
        className="fixed bottom-6 right-6 z-40 flex items-center justify-center rounded-full transition-transform active:scale-95"
        style={{
          width: 56,
          height: 56,
          backgroundColor: "var(--work-border)",
          color: "#fff",
        }}
        aria-label="Add new task"
      >
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
        >
          <path d="M12 5v14M5 12h14" />
        </svg>
      </button>
      {showModal && (
        <AddTaskModal
          onClose={() => setShowModal(false)}
          onCreate={async (task) => {
            await onCreate(task);
            setShowModal(false);
          }}
        />
      )}
    </>
  );
}
