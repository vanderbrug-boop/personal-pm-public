import { graphGet, type MSProvider } from "./microsoft-graph.js";
import {
  extractTextFromBuffer,
  truncateText,
  MAX_FILE_BYTES,
} from "./ms-text-extract.js";
import {
  isMicrosoftConnected,
} from "./microsoft-graph.js";
import { fetchDriveItemByShareUrl } from "./ms-sharepoint.js";

export interface AttachmentSummary {
  id: string;
  name: string;
  contentType: string;
  size: number;
  kind: "file" | "reference" | "item" | "unknown";
  referenceUrl?: string;
  /** Extracted text (if we could parse it) — truncated */
  text?: string;
  /** Why text is missing, if applicable */
  skipped?: string;
}

/**
 * Lists attachments for a calendar event and extracts text from each one.
 * Reference attachments (SharePoint/OneDrive links) are resolved via the
 * public-client drive API if that path is connected.
 */
export async function getEventAttachments(
  eventId: string,
  provider: MSProvider = "microsoft"
): Promise<AttachmentSummary[]> {
  const data = await graphGet(
    `/me/events/${encodeURIComponent(eventId)}/attachments`,
    undefined,
    provider
  );
  return processAttachments(data.value || []);
}

/**
 * Lists attachments for a mail message and extracts text from each one.
 */
export async function getMessageAttachments(
  messageId: string,
  provider: MSProvider = "microsoft"
): Promise<AttachmentSummary[]> {
  const data = await graphGet(
    `/me/messages/${encodeURIComponent(messageId)}/attachments`,
    undefined,
    provider
  );
  return processAttachments(data.value || []);
}

interface RawAttachment {
  id: string;
  name?: string;
  contentType?: string;
  size?: number;
  "@odata.type"?: string;
  contentBytes?: string; // fileAttachment — base64
  sourceUrl?: string;    // referenceAttachment — link
  isInline?: boolean;
}

async function processAttachments(
  raw: RawAttachment[]
): Promise<AttachmentSummary[]> {
  const results: AttachmentSummary[] = [];
  for (const att of raw) {
    const kind = classify(att["@odata.type"]);
    const summary: AttachmentSummary = {
      id: att.id,
      name: att.name || "(unnamed)",
      contentType: att.contentType || "application/octet-stream",
      size: att.size || 0,
      kind,
    };

    if (kind === "reference") {
      summary.referenceUrl = att.sourceUrl;
      // Try to fetch the linked SharePoint/OneDrive file via the public-client
      // path (requires Files.Read.All + Sites.Read.All).
      if (att.sourceUrl && isMicrosoftConnected()) {
        try {
          const item = await fetchDriveItemByShareUrl(att.sourceUrl);
          if (item.text) {
            summary.text = truncateText(item.text);
            summary.contentType = item.contentType || summary.contentType;
            summary.size = item.size || summary.size;
          } else if (item.skipped) {
            summary.skipped = `Linked file: ${item.skipped}`;
          }
        } catch (err) {
          summary.skipped = `Reference attachment: link resolution failed — ${err instanceof Error ? err.message : String(err)}`;
        }
      } else {
        summary.skipped =
          "Reference attachment (SharePoint/OneDrive link) — connect Microsoft 365 to fetch content";
      }
      results.push(summary);
      continue;
    }

    if (kind !== "file") {
      summary.skipped = `Unsupported attachment type (${att["@odata.type"] || "unknown"})`;
      results.push(summary);
      continue;
    }

    if (summary.size > MAX_FILE_BYTES) {
      summary.skipped = `Attachment too large (${Math.round(summary.size / 1024)} KB; max ${MAX_FILE_BYTES / 1024 / 1024} MB)`;
      results.push(summary);
      continue;
    }

    if (!att.contentBytes) {
      summary.skipped = "No contentBytes in Graph response";
      results.push(summary);
      continue;
    }

    try {
      const buf = Buffer.from(att.contentBytes, "base64");
      const text = await extractTextFromBuffer(
        summary.name,
        summary.contentType,
        buf
      );
      if (text) {
        summary.text = truncateText(text);
      } else {
        summary.skipped = "No text extractor matched content type";
      }
    } catch (err) {
      summary.skipped = `Extraction failed: ${err instanceof Error ? err.message : String(err)}`;
    }

    results.push(summary);
  }
  return results;
}

function classify(odataType?: string): AttachmentSummary["kind"] {
  if (!odataType) return "unknown";
  if (odataType.endsWith("fileAttachment")) return "file";
  if (odataType.endsWith("referenceAttachment")) return "reference";
  if (odataType.endsWith("itemAttachment")) return "item";
  return "unknown";
}

/**
 * Searches Marcel's mailbox for messages matching a free-text query.
 * Uses Graph's $search (KQL).
 */
export interface MessageSearchHit {
  id: string;
  subject: string;
  from: string;
  to: string;
  preview: string;
  receivedAt: string;
  webLink: string;
  hasAttachments: boolean;
}

export async function searchMessages(
  query: string,
  provider: MSProvider = "microsoft",
  top: number = 10
): Promise<MessageSearchHit[]> {
  const searchParam = encodeURIComponent(`"${query.replace(/"/g, '\\"')}"`);
  const url = `/me/messages?$search=${searchParam}&$top=${top}&$select=subject,from,toRecipients,bodyPreview,receivedDateTime,webLink,hasAttachments`;
  const data = await graphGet(url, undefined, provider);

  return (data.value || []).map(
    (msg: {
      id: string;
      subject?: string;
      from?: { emailAddress?: { name?: string; address?: string } };
      toRecipients?: Array<{ emailAddress?: { name?: string; address?: string } }>;
      bodyPreview?: string;
      receivedDateTime?: string;
      webLink?: string;
      hasAttachments?: boolean;
    }) => ({
      id: msg.id,
      subject: msg.subject || "(no subject)",
      from:
        msg.from?.emailAddress?.name ||
        msg.from?.emailAddress?.address ||
        "Unknown",
      to: (msg.toRecipients || [])
        .map(
          (r) => r.emailAddress?.name || r.emailAddress?.address || ""
        )
        .filter(Boolean)
        .join(", "),
      preview: msg.bodyPreview || "",
      receivedAt: msg.receivedDateTime || "",
      webLink: msg.webLink || "",
      hasAttachments: !!msg.hasAttachments,
    })
  );
}

export interface MessageFullBody {
  id: string;
  subject: string;
  from: string;
  to: string;
  receivedAt: string;
  webLink: string;
  body: string;
  contentType: "text" | "html";
}

/**
 * Fetch the FULL body of a specific email by message id. Use this when
 * bodyPreview (truncated at ~255 chars) isn't enough — e.g., long threads
 * with scheduling details, multiple people, or nested replies.
 *
 * Returns plain text: strips HTML tags if the body is HTML so the agent
 * doesn't choke on markup.
 */
export async function getMessageFullBody(
  messageId: string,
  provider: MSProvider = "microsoft"
): Promise<MessageFullBody> {
  const url = `/me/messages/${encodeURIComponent(messageId)}?$select=id,subject,from,toRecipients,receivedDateTime,webLink,body`;
  const msg = await graphGet(url, undefined, provider);

  const rawContent: string = msg?.body?.content || "";
  const contentType: "text" | "html" =
    msg?.body?.contentType?.toLowerCase() === "html" ? "html" : "text";

  // Strip HTML → plain text (simple, fast, good enough for Claude)
  let body = rawContent;
  if (contentType === "html") {
    body = rawContent
      .replace(/<style[\s\S]*?<\/style>/gi, "")
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/p>/gi, "\n\n")
      .replace(/<\/div>/gi, "\n")
      .replace(/<\/li>/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  // Cap at 50K chars to keep Claude context manageable
  const MAX_BODY_CHARS = 50_000;
  if (body.length > MAX_BODY_CHARS) {
    body = body.slice(0, MAX_BODY_CHARS) + `\n\n[...truncated from ${body.length} chars]`;
  }

  return {
    id: msg?.id || messageId,
    subject: msg?.subject || "(no subject)",
    from:
      msg?.from?.emailAddress?.name ||
      msg?.from?.emailAddress?.address ||
      "Unknown",
    to: (msg?.toRecipients || [])
      .map(
        (r: { emailAddress?: { name?: string; address?: string } }) =>
          r.emailAddress?.name || r.emailAddress?.address || ""
      )
      .filter(Boolean)
      .join(", "),
    receivedAt: msg?.receivedDateTime || "",
    webLink: msg?.webLink || "",
    body,
    contentType,
  };
}
