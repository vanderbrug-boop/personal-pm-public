import { graphGet, type MSProvider } from "./microsoft-graph.js";
import {
  extractTextFromBuffer,
  truncateText,
  MAX_FILE_BYTES,
} from "./ms-text-extract.js";
import {
  isMicrosoftConnected,
  isMicrosoftPublicConnected,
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
      if (att.sourceUrl && (isMicrosoftConnected() || isMicrosoftPublicConnected())) {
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
