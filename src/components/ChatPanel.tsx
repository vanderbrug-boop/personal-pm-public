"use client";

import { useState } from "react";
import type { ChatMessage as ChatMessageType } from "@/lib/types";
import { ChatMessage } from "./ChatMessage";

interface ChatPanelProps {
  initialMessages: ChatMessageType[];
}

export function ChatPanel({ initialMessages }: ChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessageType[]>(initialMessages);
  const [input, setInput] = useState("");

  function handleSend() {
    const text = input.trim();
    if (!text) return;

    const userMsg: ChatMessageType = {
      id: `msg-${Date.now()}`,
      role: "user",
      content: text,
      createdAt: new Date(),
    };

    const botMsg: ChatMessageType = {
      id: `msg-${Date.now() + 1}`,
      role: "assistant",
      content:
        "Got it — I'll take care of that. (Backend not connected yet — this is a Phase 1 preview.)",
      createdAt: new Date(),
    };

    setMessages((prev) => [...prev, userMsg, botMsg]);
    setInput("");
  }

  return (
    <section className="px-4 py-2">
      <h2
        className="font-semibold mb-2"
        style={{ fontSize: 14, color: "var(--text-primary)" }}
      >
        Chat with PM
      </h2>
      <div
        className="rounded-[12px] border-thin overflow-hidden flex flex-col"
        style={{ backgroundColor: "var(--bg-secondary)" }}
      >
        {/* Messages */}
        <div className="flex flex-col gap-2 p-3 scrollbar-hide overflow-y-auto max-h-[300px]">
          {messages.map((msg) => (
            <ChatMessage key={msg.id} message={msg} />
          ))}
        </div>

        {/* Input */}
        <div
          className="flex items-center gap-2 p-2"
          style={{ borderTop: "0.5px solid var(--border-color)" }}
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder="Ask your PM agent..."
            className="flex-1 bg-transparent outline-none px-2 py-1.5"
            style={{
              fontSize: 14,
              color: "var(--text-primary)",
            }}
          />
          <button
            onClick={handleSend}
            disabled={!input.trim()}
            className="shrink-0 rounded-full flex items-center justify-center transition-opacity"
            style={{
              width: 32,
              height: 32,
              backgroundColor: "var(--work-border)",
              color: "#fff",
              opacity: input.trim() ? 1 : 0.4,
            }}
            aria-label="Send message"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M22 2L11 13" />
              <path d="M22 2L15 22L11 13L2 9L22 2Z" />
            </svg>
          </button>
        </div>
      </div>
    </section>
  );
}
