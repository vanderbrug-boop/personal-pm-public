"use client";

import { useState, useRef, useEffect, useCallback } from "react";

interface ChatInputProps {
  onSend: (text: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
  prefillMessage?: string;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SpeechRecognitionInstance = any;

function createRecognition(): SpeechRecognitionInstance | null {
  if (typeof window === "undefined") return null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const W = window as any;
  const Ctor = W.SpeechRecognition || W.webkitSpeechRecognition;
  if (!Ctor) return null;
  return new Ctor();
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
  // Track accumulated text so we can append speech results
  const textBeforeRef = useRef("");
  // Safety timeout — force-stop after 30s if onend never fires
  const safetyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setSpeechSupported(createRecognition() !== null);
  }, []);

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

  useEffect(() => {
    if (prefillMessage) {
      setValue(prefillMessage);
    }
  }, [prefillMessage]);

  // Clean up on unmount
  useEffect(() => {
    return () => {
      stopListening();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function stopListening() {
    if (safetyTimerRef.current) {
      clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    setListening(false);
  }

  function handleSend() {
    // Stop any active recognition first
    if (recognitionRef.current) {
      stopListening();
    }
    const trimmed = value.trim();
    if (!trimmed || disabled) return;
    onSend(trimmed);
    setValue("");
  }

  const toggleListening = useCallback(() => {
    // If already listening, stop
    if (listening || recognitionRef.current) {
      stopListening();
      return;
    }

    const recognition = createRecognition();
    if (!recognition) return;

    // iOS Safari PWA: continuous=false, interimResults=false is most reliable
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = "en-US";

    textBeforeRef.current = value;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    recognition.onresult = (event: any) => {
      let transcript = "";
      for (let i = 0; i < event.results.length; i++) {
        transcript += event.results[i][0].transcript;
      }
      if (transcript) {
        const before = textBeforeRef.current;
        const separator = before.length > 0 && !before.endsWith(" ") ? " " : "";
        setValue(before + separator + transcript);
      }
    };

    recognition.onend = () => {
      stopListening();
      inputRef.current?.focus();
    };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    recognition.onerror = (event: any) => {
      console.warn("[speech] error:", event?.error || event);
      stopListening();
    };

    recognition.onspeechend = () => {
      // Safari sometimes needs an explicit stop after speech ends
      try {
        recognition.stop();
      } catch {
        // ignore
      }
    };

    recognitionRef.current = recognition;

    try {
      recognition.start();
      setListening(true);

      // Safety timeout: force-stop after 30 seconds
      safetyTimerRef.current = setTimeout(() => {
        console.warn("[speech] Safety timeout — stopping recognition");
        stopListening();
      }, 30_000);
    } catch (err) {
      console.warn("[speech] Failed to start:", err);
      recognitionRef.current = null;
      setListening(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

      {/* Mic button — always visible when listening (even if text exists) */}
      {speechSupported && (listening || !hasText) && !disabled && (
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
          {listening ? (
            // Stop icon (square) when listening
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
              <rect x="4" y="4" width="16" height="16" rx="2" />
            </svg>
          ) : (
            // Mic icon when idle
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
          )}
        </button>
      )}

      {/* Send button — shown when there's text and not listening, or mic not supported */}
      {(hasText || !speechSupported || disabled) && !listening && (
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
