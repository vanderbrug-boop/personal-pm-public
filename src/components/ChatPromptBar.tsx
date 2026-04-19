"use client";

import { useMemo } from "react";
import { USER_CONTEXT } from "@/lib/user-context";

interface ChatPromptBarProps {
  onTap: () => void;
}

const PLACEHOLDERS = [
  "What should I focus on today?",
  "Check my Slack for new messages",
  "Scan my OneNote GTD notebook",
  "What's on my calendar?",
  "Add a task...",
  `Summarize my ${USER_CONTEXT.companyName} tasks`,
  "What's overdue?",
];

export function ChatPromptBar({ onTap }: ChatPromptBarProps) {
  const placeholder = useMemo(
    () => PLACEHOLDERS[Math.floor(Math.random() * PLACEHOLDERS.length)],
    []
  );

  return (
    <section className="px-4 py-1.5">
      <button
        onClick={onTap}
        className="w-full flex items-center gap-3 rounded-[12px] border-thin px-4 transition-colors active:opacity-80"
        style={{
          height: 44,
          backgroundColor: "var(--bg-secondary)",
        }}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="var(--work-border)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="shrink-0"
        >
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
        <span
          className="flex-1 text-left truncate"
          style={{
            fontSize: 14,
            color: "var(--text-tertiary)",
          }}
        >
          {placeholder}
        </span>
      </button>
    </section>
  );
}
