"use client";

import { useState, useRef, useEffect, useCallback } from "react";

interface ChatInputProps {
  onSend: (text: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
  prefillMessage?: string;
}

// Web Speech API types (vendor-prefixed in Safari)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SpeechRecognitionInstance = any;

interface SpeechResultEvent {
  results: { [index: number]: { [index: number]: { transcript: string }; isFinal: boolean; length: number }; length: number };
  resultIndex: number;
}

function getSpeechRecognition(): (new () => SpeechRecognitionInstance) | null {
  if (typeof window === "undefined") return null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const W = window as any;
  return W.SpeechRecognition || W.webkitSpeechRecognition || null;
}

export function ChatInput({
  onSend,
  disabled,
  autoFocus,
  prefillMessage,
}: ChatInputProps) {
  const [value, setValue] = useState("");
  const [listening, setListening] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  // Check for speech recognition support on mount
  useEffect(() => {
    setSpeechSupported(getSpeechRecognition() !== null);
  }, []);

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

  // Clean up recognition on unmount
  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        recognitionRef.current.abort();
        recognitionRef.current = null;
      }
    };
  }, []);

  function handleSend() {
    const trimmed = value.trim();
    if (!trimmed || disabled) return;
    onSend(trimmed);
    setValue("");
  }

  const toggleListening = useCallback(() => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      return;
    }

    const SpeechRecognitionCtor = getSpeechRecognition();
    if (!SpeechRecognitionCtor) return;

    const recognition = new SpeechRecognitionCtor();
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = "en-US";

    // Track the text that was in the input before we started listening,
    // so interim results append to it rather than replacing it
    const textBefore = value;

    recognition.onresult = (event: SpeechResultEvent) => {
      let interim = "";
      let final = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          final += transcript;
        } else {
          interim += transcript;
        }
      }

      if (final) {
        const separator = textBefore.length > 0 && !textBefore.endsWith(" ") ? " " : "";
        setValue(textBefore + separator + final);
      } else if (interim) {
        const separator = textBefore.length > 0 && !textBefore.endsWith(" ") ? " " : "";
        setValue(textBefore + separator + interim);
      }
    };

    recognition.onend = () => {
      setListening(false);
      recognitionRef.current = null;
      inputRef.current?.focus();
    };

    recognition.onerror = (event: Event & { error?: string }) => {
      console.warn("[speech] Recognition error:", event.error);
      setListening(false);
      recognitionRef.current = null;
    };

    recognitionRef.current = recognition;
    recognition.start();
    setListening(true);
  }, [listening, value]);

  const hasText = value.trim().length > 0;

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
          placeholder={listening ? "Listening..." : "Ask your PM agent..."}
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

      {/* Mic button — shown when speech is supported and no text typed */}
      {speechSupported && !hasText && !disabled && (
        <button
          onClick={toggleListening}
          className="shrink-0 rounded-full flex items-center justify-center transition-all"
          style={{
            width: 32,
            height: 32,
            backgroundColor: listening ? "var(--overdue-text)" : "var(--bg-tertiary)",
            color: listening ? "#fff" : "var(--text-secondary)",
            animation: listening ? "pulse-mic 1.5s ease-in-out infinite" : undefined,
          }}
          aria-label={listening ? "Stop listening" : "Voice input"}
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
            <rect x="9" y="2" width="6" height="11" rx="3" />
            <path d="M5 10a7 7 0 0 0 14 0" />
            <line x1="12" y1="19" x2="12" y2="22" />
          </svg>
        </button>
      )}

      {/* Send button — shown when there's text (or mic not supported) */}
      {(hasText || !speechSupported || disabled) && (
        <button
          onClick={handleSend}
          disabled={!hasText || disabled}
          className="shrink-0 rounded-full flex items-center justify-center transition-opacity"
          style={{
            width: 32,
            height: 32,
            backgroundColor: "var(--work-border)",
            color: "#fff",
            opacity: hasText && !disabled ? 1 : 0.4,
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
      )}
    </div>
  );
}
