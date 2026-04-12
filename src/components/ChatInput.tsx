"use client";

import { useState, useRef, useEffect } from "react";

interface ChatInputProps {
  onSend: (text: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
  prefillMessage?: string;
}

export function ChatInput({
  onSend,
  disabled,
  autoFocus,
  prefillMessage,
}: ChatInputProps) {
  const [value, setValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  // Auto-focus when requested (e.g. when chat panel opens from prompt bar)
  // Select all text if prefilled so typing immediately replaces it
  useEffect(() => {
    if (autoFocus && inputRef.current) {
      const timer = setTimeout(() => {
        inputRef.current?.focus();
        if (prefillMessage && inputRef.current) {
          inputRef.current.select();
        }
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [autoFocus, prefillMessage]);

  // Prefill message when provided
  useEffect(() => {
    if (prefillMessage) {
      setValue(prefillMessage);
    }
  }, [prefillMessage]);

  function handleSend() {
    const trimmed = value.trim();
    if (!trimmed || disabled) return;
    onSend(trimmed);
    setValue("");
  }

  return (
    <div
      className="flex items-center gap-2 px-3 py-2"
      style={{ borderTop: "0.5px solid var(--border-color)" }}
    >
      <div className="flex-1 relative">
        <input
          ref={inputRef}
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              handleSend();
            }
          }}
          placeholder="Ask your PM agent..."
          disabled={disabled}
          className="w-full bg-transparent outline-none py-1.5 rounded-[12px] border-thin"
          style={{
            fontSize: 14,
            color: "var(--text-primary)",
            opacity: disabled ? 0.6 : 1,
            paddingLeft: 8,
            paddingRight: value ? 32 : 8,
          }}
        />
        {value && !disabled && (
          <button
            onClick={() => {
              setValue("");
              inputRef.current?.focus();
            }}
            className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center justify-center rounded-full"
            style={{
              width: 20,
              height: 20,
              backgroundColor: "var(--text-tertiary)",
              opacity: 0.6,
            }}
            aria-label="Clear input"
          >
            <svg
              width="10"
              height="10"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#fff"
              strokeWidth="3"
              strokeLinecap="round"
            >
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        )}
      </div>
      <button
        onClick={handleSend}
        disabled={!value.trim() || disabled}
        className="shrink-0 rounded-full flex items-center justify-center transition-opacity"
        style={{
          width: 32,
          height: 32,
          backgroundColor: "var(--work-border)",
          color: "#fff",
          opacity: value.trim() && !disabled ? 1 : 0.4,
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
          <path d="M5 12h14" />
          <path d="m12 5 7 7-7 7" />
        </svg>
      </button>
    </div>
  );
}
