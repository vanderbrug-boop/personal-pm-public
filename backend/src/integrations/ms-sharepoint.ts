/**
 * SharePoint + OneDrive access via the no-admin-consent public-client path.
 * Requires Files.Read.All + Sites.Read.All scopes on the microsoft_pkce
 * token — set MS_PUBLIC_SCOPES accordingly and re-authorize at
 * /auth/microsoft-public/start after changing scopes.
 *
 * Uses Microsoft Graph's unified /search/query endpoint, which hits both
 * the user's OneDrive and any SharePoint sites they can see, ranked by
 * relevance.
 */

import { graphGet } from "./microsoft-graph.js";
import {
  extractTextFromBuffer,
  truncateText,
  MAX_FILE_BYTES,
} from "./ms-text-extract.js";

const GRAPH_BASE = "https://graph.microsoft.com/v1.0";

async function getPublicToken(): Promise<string> {
  // Reuse microsoft-graph.ts's token pipeline. It lazily refreshes.
  // We need the raw access token to hit non-GET endpoints (/search/query is POST)
  // and to download file content from arbitrary URLs, so we shell out to the same
  // refresh-aware getter by making a throwaway GET first.
  // Cleaner: read directly from DB and call refresh ourselves.
  const { getAccessTokenPublic } = await import("./microsoft-graph.js");
  return getAccessTokenPublic();
}

export interface DriveItemHit {
  id: string;
  name: string;
  /** Best-effort rank hint Graph returns */
  summary: string;
  webUrl: string;
  lastModifiedAt: string;
  size: number;
  contentType: string;
  driveId: string | null;
  sharepointSiteName: string | null;
  source: "onedrive" | "sharepoint" | "unknown";
}

/**
 * Unified search across OneDrive + SharePoint using Graph /search/query.
 * Returns hits with the drive item IDs needed to fetch content.
 */
export async function searchDriveItems(
  query: string,
  top: number = 15
): Promise<DriveItemHit[]> {
  const token = await getPublicToken();

  const body = {
    requests: [
      {
        entityTypes: ["driveItem"],
        query: { queryString: query },
        from: 0,
        size: top,
      },
    ],
  };

  const res = await fetch(`${GRAPH_BASE}/search/query`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Graph /search/query failed (${res.status}): ${err}`);
  }

  const data = (await res.json()) as {
    value?: Array<{
      hitsContainers?: Array<{
        hits?: Array<{
          hitId?: string;
          summary?: string;
          resource?: {
            id?: string;
            name?: string;
            webUrl?: string;
            size?: number;
            lastModifiedDateTime?: string;
            parentReference?: {
              driveId?: string;
              siteId?: string;
            };
            file?: { mimeType?: string };
            createdBy?: { user?: { displayName?: string } };
          };
        }>;
      }>;
    }>;
  };

  const hits: DriveItemHit[] = [];
  for (const resp of data.value || []) {
    for (const container of resp.hitsContainers || []) {
      for (const hit of container.hits || []) {
        const r = hit.resource || {};
        const driveId = r.parentReference?.driveId || null;
        const siteId = r.parentReference?.siteId || null;
        hits.push({
          id: r.id || hit.hitId || "",
          name: r.name || "(unnamed)",
          summary: stripHtml(hit.summary || ""),
          webUrl: r.webUrl || "",
          lastModifiedAt: r.lastModifiedDateTime || "",
          size: r.size || 0,
          contentType:
            r.file?.mimeType || guessContentType(r.name || ""),
          driveId,
          sharepointSiteName: siteId ? truncSiteName(siteId) : null,
          source: siteId
            ? "sharepoint"
            : driveId
            ? "onedrive"
            : "unknown",
        });
      }
    }
  }
  return hits;
}

function stripHtml(s: string): string {
  return s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
}

function truncSiteName(siteId: string): string {
  // siteId looks like "contoso.sharepoint.com,guid,guid" — take the hostname
  const first = siteId.split(",")[0] || siteId;
  return first.split(".")[0] || first;
}

function guessContentType(name: string): string {
  const ext = name.toLowerCase().split(".").pop() || "";
  switch (ext) {
    case "pdf":
      return "application/pdf";
    case "docx":
      return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    case "txt":
    case "md":
    case "csv":
    case "json":
    case "log":
      return `text/${ext === "md" ? "markdown" : ext === "log" ? "plain" : ext}`;
    default:
      return "application/octet-stream";
  }
}

/**
 * Fetches a drive item's content by drive + item ID and extracts text.
 */
export async function getDriveItemContent(
  driveId: string,
  itemId: string
): Promise<{
  name: string;
  contentType: string;
  size: number;
  text?: string;
  skipped?: string;
  webUrl?: string;
}> {
  // First get metadata (so we can bail on size before downloading)
  const meta = (await graphGet(
    `/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(itemId)}`,
    undefined,
    "microsoft_pkce"
  )) as {
    name?: string;
    size?: number;
    webUrl?: string;
    file?: { mimeType?: string };
  };

  const name = meta.name || "(unnamed)";
  const contentType = meta.file?.mimeType || guessContentType(name);
  const size = meta.size || 0;

  if (size > MAX_FILE_BYTES) {
    return {
      name,
      contentType,
      size,
      webUrl: meta.webUrl,
      skipped: `File too large (${Math.round(size / 1024)} KB; max ${MAX_FILE_BYTES / 1024 / 1024} MB)`,
    };
  }

  const buf = await downloadDriveItem(driveId, itemId);
  try {
    const text = await extractTextFromBuffer(name, contentType, buf);
    if (!text) {
      return {
        name,
        contentType,
        size,
        webUrl: meta.webUrl,
        skipped: "No text extractor matched content type",
      };
    }
    return {
      name,
      contentType,
      size,
      webUrl: meta.webUrl,
      text: truncateText(text),
    };
  } catch (err) {
    return {
      name,
      contentType,
      size,
      webUrl: meta.webUrl,
      skipped: `Extraction failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/**
 * Downloads a drive item's raw bytes.
 */
async function downloadDriveItem(
  driveId: string,
  itemId: string
): Promise<Buffer> {
  const token = await getPublicToken();
  const res = await fetch(
    `${GRAPH_BASE}/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(itemId)}/content`,
    { headers: { Authorization: `Bearer ${token}` }, redirect: "follow" }
  );
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Drive item download failed (${res.status}): ${err}`);
  }
  const ab = await res.arrayBuffer();
  return Buffer.from(ab);
}

/**
 * Resolves a SharePoint / OneDrive sharing URL to its drive item and
 * extracts text. Used for reference attachments on calendar events /
 * emails where Graph gives us the link but not the content.
 *
 * Graph trick: base64url-encode the URL and prefix with "u!" to form
 * a "shareId" that can be passed to /shares/{shareId}/driveItem.
 */
export async function fetchDriveItemByShareUrl(url: string): Promise<{
  name: string;
  contentType: string;
  size: number;
  text?: string;
  skipped?: string;
}> {
  const shareId =
    "u!" +
    Buffer.from(url, "utf-8")
      .toString("base64")
      .replace(/=+$/, "")
      .replace(/\//g, "_")
      .replace(/\+/g, "-");

  const meta = (await graphGet(
    `/shares/${shareId}/driveItem`,
    undefined,
    "microsoft_pkce"
  )) as {
    id?: string;
    name?: string;
    size?: number;
    file?: { mimeType?: string };
    parentReference?: { driveId?: string };
  };

  const driveId = meta.parentReference?.driveId;
  if (!meta.id || !driveId) {
    return {
      name: meta.name || "(unknown)",
      contentType: meta.file?.mimeType || "",
      size: meta.size || 0,
      skipped: "Share URL didn't resolve to a drive item",
    };
  }

  return getDriveItemContent(driveId, meta.id);
}
