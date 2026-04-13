# Next up

## Thread-aware email extraction (queued)

After the SharePoint / device-code work ships, Marcel wants thread-aware
email extraction. Currently each email is scored in isolation by Claude.
For back-and-forth threads, aggregating the whole thread before extraction
would catch signals like "you said you'd get back to me Thursday" that
the single-message view misses.

Sketch:

- Microsoft Graph exposes `conversationId` on every message — group inbox +
  sent messages by conversationId in `scanEmails()` before chunking.
- Sort each thread chronologically, label each turn with sender + direction,
  and feed the whole thread as a single extraction unit.
- Deduplication: store `conversation_id` on created tasks so a subsequent
  scan of the same thread (plus one new reply) doesn't create duplicates —
  it either updates the existing task or adds a new one only if the new
  reply introduces a genuinely new action.
- Watch the Claude prompt size — a long thread of 40 messages could blow
  past the batch size. Cap threads at last N messages or last 30 days.
