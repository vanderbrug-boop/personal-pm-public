"use client";

import { useRef, useEffect, useState } from "react";
import type { ChatMessage as ChatMessageType } from "@/lib/types";
import { ChatMessage } from "./ChatMessage";
import { ChatInput } from "./ChatInput";

interface ChatPanelProps {
  messages: ChatMessageType[];
  loading: boolean;
  onSend: (text: string) => void;
  expanded: boolean;
  onClose: () => void;
  prefillMessage?: string;
}

export function ChatPanel({
  messages,
  loading,
  onSend,
  expanded,
  onClose,
  prefillMessage,
}: ChatPanelProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const dragStartY = useRef<number | null>(null);
  const [dragOffset, setDragOffset] = useState(0);

  // Auto-scroll to bottom when new messages arrive or panel expands
  useEffect(() => {
    if (scrollRef.current && expanded) {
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

  // Drag-to-dismiss handlers
  function handleDragStart(e: React.TouchEvent) {
    dragStartY.current = e.touches[0].clientY;
  }

  function handleDragMove(e: React.TouchEvent) {
    if (dragStartY.current === null) return;
    const delta = e.touches[0].clientY - dragStartY.current;
    if (delta > 0) {
      setDragOffset(delta);
    }
  }

  function handleDragEnd() {
    if (dragOffset > 100) {
      onClose();
    }
    setDragOffset(0);
    dragStartY.current = null;
  }

  return (
    <>
      {/* Backdrop overlay */}
      {expanded && (
        <div
          className="fixed inset-0 z-40"
          style={{
            backgroundColor: "rgba(0,0,0,0.3)",
            opacity: dragOffset > 0 ? Math.max(0, 1 - dragOffset / 300) : 1,
          }}
          onClick={onClose}
        />
      )}

      {/* Expanded panel */}
      <div
        className="fixed left-0 right-0 bottom-0 z-50 flex flex-col"
        style={{
          height: "85vh",
          backgroundColor: "var(--bg-primary)",
          borderRadius: "16px 16px 0 0",
          borderTop: "0.5px solid var(--border-color)",
          transform: expanded
            ? `translateY(${dragOffset}px)`
            : "translateY(100%)",
          transition: dragOffset > 0 ? "none" : "transform 0.3s ease",
          paddingBottom: "env(safe-area-inset-bottom)",
        }}
      >
        {/* Handle bar + header */}
        <div
          className="flex flex-col items-center pt-2 pb-1 shrink-0"
          style={{ borderBottom: "0.5px solid var(--border-color)" }}
          onTouchStart={handleDragStart}
          onTouchMove={handleDragMove}
          onTouchEnd={handleDragEnd}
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
              onClick={onClose}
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
                <span
                  className="chat-typing-dot"
                  style={{ animationDelay: "0ms" }}
                />
                <span
                  className="chat-typing-dot"
                  style={{ animationDelay: "150ms" }}
                />
                <span
                  className="chat-typing-dot"
                  style={{ animationDelay: "300ms" }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Input area */}
        <div className="shrink-0">
          <ChatInput
            onSend={onSend}
            disabled={loading}
            autoFocus={expanded}
            prefillMessage={prefillMessage}
          />
        </div>
      </div>
    </>
  );
}
