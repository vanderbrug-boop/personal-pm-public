import type { ChatMessage as ChatMessageType } from "@/lib/types";
import { formatTime } from "@/lib/utils";

interface ChatMessageProps {
  message: ChatMessageType;
}

/**
 * Minimal markdown/URL parser for chat bubbles:
 * - [label](url) → clickable link
 * - bare http(s) or ms-outlook:// URLs → autolinked
 *
 * Preserves plain text between matches. No full markdown — that's
 * overkill here; we just need links to work.
 */
function renderInline(text: string): (string | React.ReactElement)[] {
  const parts: (string | React.ReactElement)[] = [];
  // Match [label](url) OR a bare URL. Groups:
  //   1: label (if markdown), 2: url (if markdown), 3: bare url
  const pattern = /\[([^\]]+)\]\(([^)]+)\)|((?:https?:\/\/|ms-outlook:\/\/)[^\s)]+)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const [, mdLabel, mdUrl, bareUrl] = match;
    const url = mdUrl || bareUrl;
    const label = mdLabel || bareUrl!;
    parts.push(
      <a
        key={`lnk-${key++}`}
        href={url}
        target={url.startsWith("http") ? "_blank" : undefined}
        rel="noreferrer noopener"
        style={{
          color: "var(--work-border)",
          textDecoration: "underline",
          wordBreak: "break-word",
        }}
      >
        {label}
      </a>
    );
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts.length > 0 ? parts : [text];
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

  // Split on newlines → paragraphs; render inline markdown/links inside each
  const lines = message.content.split("\n");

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
          overflowWrap: "break-word",
          wordBreak: "break-word",
        }}
      >
        <div>
          {lines.map((line, i) => (
            <p key={i} style={{ margin: i > 0 ? "0.4em 0 0 0" : 0 }}>
              {renderInline(line)}
            </p>
          ))}
        </div>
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
