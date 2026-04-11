"use client";

import { useState, useRef, useEffect } from "react";
import type { ChatMessage as ChatMessageType } from "@/lib/types";
import { ChatMessage } from "./ChatMessage";
import { ChatInput } from "./ChatInput";

interface ChatPanelProps {
  messages: ChatMessageType[];
  loading: boolean;
  onSend: (text: string) => void;
}

export function ChatPanel({ messages, loading, onSend }: ChatPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom when new messages arrive or panel expands
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, expanded]);

  // Lock body scroll when expanded
  useEffect(() => {
    if (expanded) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [expanded]);

  const lastAssistantMsg = [...messages]
    .reverse()
    .find((m) => m.role === "assistant");

  const previewText = lastAssistantMsg
    ? lastAssistantMsg.content
    : "Chat with your PM agent...";

  return (
    <>
      {/* Backdrop overlay when expanded */}
      {expanded && (
        <div
          className="fixed inset-0 z-40"
          style={{ backgroundColor: "rgba(0,0,0,0.3)" }}
          onClick={() => setExpanded(false)}
        />
      )}

      {/* Collapsed bar */}
      {!expanded && (
        <section className="px-4 py-2">
          <button
            onClick={() => setExpanded(true)}
            className="w-full rounded-[12px] border-thin px-4 py-3 text-left flex items-center gap-3"
            style={{ backgroundColor: "var(--bg-secondary)" }}
          >
            <div
              className="shrink-0 rounded-full flex items-center justify-center"
              style={{
                width: 28,
                height: 28,
                backgroundColor: "var(--work-border)",
                color: "#fff",
                fontSize: 14,
              }}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              </svg>
            </div>
            <span
              className="flex-1 truncate"
              style={{
                fontSize: 13,
                color: "var(--text-secondary)",
              }}
            >
              {previewText}
            </span>
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="var(--text-tertiary)"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m18 15-6-6-6 6" />
            </svg>
          </button>
        </section>
      )}

      {/* Expanded panel */}
      <div
        className="fixed left-0 right-0 bottom-0 z-50 flex flex-col"
        style={{
          height: "85vh",
          backgroundColor: "var(--bg-primary)",
          borderRadius: "16px 16px 0 0",
          borderTop: "0.5px solid var(--border-color)",
          transform: expanded ? "translateY(0)" : "translateY(100%)",
          transition: "transform 0.3s ease",
          paddingBottom: "env(safe-area-inset-bottom)",
        }}
      >
        {/* Handle bar + header */}
        <div
          className="flex flex-col items-center pt-2 pb-1 shrink-0"
          style={{ borderBottom: "0.5px solid var(--border-color)" }}
        >
          <div
            className="rounded-full mb-2"
            style={{
              width: 36,
              height: 4,
              backgroundColor: "var(--text-tertiary)",
              opacity: 0.5,
            }}
          />
          <div className="w-full flex items-center justify-between px-4 pb-2">
            <h2
              className="font-semibold"
              style={{ fontSize: 16, color: "var(--text-primary)" }}
            >
              PM Agent
            </h2>
            <button
              onClick={() => setExpanded(false)}
              className="rounded-full flex items-center justify-center"
              style={{
                width: 28,
                height: 28,
                backgroundColor: "var(--bg-tertiary)",
              }}
              aria-label="Close chat"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="var(--text-secondary)"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="m18 15-6-6-6 6" />
              </svg>
            </button>
          </div>
        </div>

        {/* Messages area */}
        <div
          ref={scrollRef}
          className="flex-1 overflow-y-auto scrollbar-hide flex flex-col gap-2 p-4"
        >
          {messages.length === 0 && (
            <div
              className="flex-1 flex items-center justify-center"
              style={{
                color: "var(--text-tertiary)",
                fontSize: 14,
              }}
            >
              <p>Ask me anything about your tasks, schedule, or priorities.</p>
            </div>
          )}

          {messages.map((msg) => (
            <ChatMessage key={msg.id} message={msg} />
          ))}

          {/* Typing indicator */}
          {loading && (
            <div className="flex justify-start">
              <div
                className="px-3 py-2 flex items-center gap-1"
                style={{
                  backgroundColor: "var(--chat-assistant-bg)",
                  borderRadius: "12px 12px 12px 4px",
                }}
              >
                <span className="chat-typing-dot" style={{ animationDelay: "0ms" }} />
                <span className="chat-typing-dot" style={{ animationDelay: "150ms" }} />
                <span className="chat-typing-dot" style={{ animationDelay: "300ms" }} />
              </div>
            </div>
          )}
        </div>

        {/* Input area */}
        <div className="shrink-0">
          <ChatInput onSend={onSend} disabled={loading} />
        </div>
      </div>
    </>
  );
}
