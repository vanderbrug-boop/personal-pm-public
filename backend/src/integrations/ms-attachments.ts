import { graphGet, type MSProvider } from "./microsoft-graph.js";
// pdf-parse v1.1.1's index.js runs a test fixture at module load, which
// crashes at startup (ENOENT) when loaded from ESM. Import the library
// file directly to bypass that debug harness.
// @ts-expect-error — pdf-parse has no bundled types for the subpath
import pdfParse from "pdf-parse/lib/pdf-parse.js";
import mammoth from "mammoth";

// Hard cap on content we'll pull into Claude's context per attachment.
// Large CVs / decks are routine; PDFs > 5 MB are usually scans / images
// and text extraction is unlikely to help anyway.
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const MAX_EXTRACTED_CHARS = 20_000;

export interface AttachmentSummary {
  id: string;
  name: string;
  contentType: string;
  size: number;
  kind: "file" | "reference" | "item" | "unknown";
  referenceUrl?: string;
  /** Extracted text (if we could parse it) — truncated to MAX_EXTRACTED_CHARS */
  text?: string;
  /** Why text is missing, if applicable */
  skipped?: string;
}

/**
 * Lists attachments for a calendar event and extracts text from each one.
 * Returns a summary per attachment — the agent gets either parsed text or
 * a clear explanation why it couldn't be read.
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
      summary.skipped =
        "Reference attachment (link to SharePoint/OneDrive) — content not fetched";
      results.push(summary);
      continue;
    }

    if (kind !== "file") {
      summary.skipped = `Unsupported attachment type (${att["@odata.type"] || "unknown"})`;
      results.push(summary);
      continue;
    }

    if (summary.size > MAX_ATTACHMENT_BYTES) {
      summary.skipped = `Attachment too large (${Math.round(summary.size / 1024)} KB; max ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB)`;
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
      const text = await extractText(summary.name, summary.contentType, buf);
      if (text) {
        summary.text =
          text.length > MAX_EXTRACTED_CHARS
            ? text.slice(0, MAX_EXTRACTED_CHARS) + "\n\n…[truncated]"
            : text;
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

async function extractText(
  filename: string,
  contentType: string,
  buf: Buffer
): Promise<string> {
  const ext = filename.toLowerCase().split(".").pop() || "";
  const ct = contentType.toLowerCase();

  // PDF
  if (ct.includes("pdf") || ext === "pdf") {
    const result = await pdfParse(buf);
    return result.text || "";
  }

  // DOCX
  if (
    ct.includes("officedocument.wordprocessingml") ||
    ext === "docx"
  ) {
    const result = await mammoth.extractRawText({ buffer: buf });
    return result.value || "";
  }

  // Plain text / markdown / csv / json / html (strip tags crudely)
  if (
    ct.startsWith("text/") ||
    ["txt", "md", "csv", "json", "html", "htm", "log"].includes(ext)
  ) {
    const s = buf.toString("utf-8");
    if (ct.includes("html") || ext === "html" || ext === "htm") {
      return s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    }
    return s;
  }

  // Legacy .doc (not DOCX) — mammoth can't handle, skip
  // Images — would need OCR, skip
  return "";
}

/**
 * Searches Marcel's mailbox for messages matching a free-text query.
 * Uses Graph's $search (KQL). Returns enough headers + preview for the
 * agent to choose a target, plus the message id needed for attachments.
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
  // $search uses KQL — wrap in quotes to treat as phrase search
  const searchParam = encodeURIComponent(`"${query.replace(/"/g, '\\"')}"`);
  // Graph rejects $orderby with $search; it sorts by relevance natively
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
