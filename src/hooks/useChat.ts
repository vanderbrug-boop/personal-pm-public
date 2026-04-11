"use client";

import { useState, useEffect, useCallback } from "react";
import { api } from "@/lib/api";
import type { ChatMessage } from "@/lib/types";

export function useChat(onActionComplete?: () => void) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function loadHistory() {
      try {
        const history = await api.getChatHistory();
        if (cancelled) return;
        setMessages(
          history.map((m) => ({
            id: m.id,
            role: m.role as "user" | "assistant",
            content: m.content,
            createdAt: new Date(m.created_at),
          }))
        );
      } catch {
        // Backend might not be running yet; keep empty messages
      }
    }

    loadHistory();
    return () => {
      cancelled = true;
    };
  }, []);

  const sendMessage = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || loading) return;

      const userMsg: ChatMessage = {
        id: `msg-${Date.now()}`,
        role: "user",
        content: trimmed,
        createdAt: new Date(),
      };

      setMessages((prev) => [...prev, userMsg]);
      setLoading(true);

      try {
        const { response } = await api.sendMessage(trimmed);
        const assistantMsg: ChatMessage = {
          id: `msg-${Date.now() + 1}`,
          role: "assistant",
          content: response,
          createdAt: new Date(),
        };
        setMessages((prev) => [...prev, assistantMsg]);

        // If the agent took an action, refresh tasks
        if (onActionComplete) {
          onActionComplete();
        }
      } catch {
        const errorMsg: ChatMessage = {
          id: `msg-${Date.now() + 1}`,
          role: "assistant",
          content:
            "Sorry, I could not connect to the backend. Make sure the server is running.",
          createdAt: new Date(),
        };
        setMessages((prev) => [...prev, errorMsg]);
      } finally {
        setLoading(false);
      }
    },
    [loading, onActionComplete]
  );

  return { messages, sendMessage, loading };
}
