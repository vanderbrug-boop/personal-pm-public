import type { ChatMessage as ChatMessageType } from "@/lib/types";
import { formatTime } from "@/lib/utils";

interface ChatMessageProps {
  message: ChatMessageType;
}

export function ChatMessage({ message }: ChatMessageProps) {
  const isUser = message.role === "user";
  const isAction =
    !isUser &&
    (message.content.startsWith("Done") ||
      message.content.startsWith("Got it") ||
      message.content.startsWith("Created") ||
      message.content.startsWith("Updated") ||
      message.content.startsWith("Completed"));

  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
      <div
        className="max-w-[85%] px-3 py-2"
        style={{
          fontSize: 14,
          lineHeight: 1.45,
          backgroundColor: isAction
            ? "var(--on-track-bg)"
            : isUser
              ? "var(--chat-user-bg)"
              : "var(--chat-assistant-bg)",
          color: "var(--text-primary)",
          borderRadius: isUser ? "12px 12px 4px 12px" : "12px 12px 12px 4px",
        }}
      >
        <p>{message.content}</p>
        <div
          className="mt-1"
          style={{
            fontSize: 11,
            color: "var(--text-tertiary)",
            textAlign: isUser ? "right" : "left",
          }}
        >
          {formatTime(message.createdAt)}
        </div>
      </div>
    </div>
  );
}
