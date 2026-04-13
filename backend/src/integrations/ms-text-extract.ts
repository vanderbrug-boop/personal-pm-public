/**
 * Shared text extraction for Graph-sourced files (attachments, SharePoint,
 * OneDrive). PDFs → pdf-parse, DOCX → mammoth, plain text / HTML handled
 * inline. Images and legacy .doc files return empty strings.
 */

// pdf-parse v1.1.1's index.js runs a test fixture at module load, which
// crashes at startup (ENOENT) when loaded from ESM. Import the library
// file directly to bypass that debug harness.
// @ts-expect-error — pdf-parse has no bundled types for the subpath
import pdfParse from "pdf-parse/lib/pdf-parse.js";
import mammoth from "mammoth";

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_EXTRACTED_CHARS = 20_000;

export async function extractTextFromBuffer(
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
  if (ct.includes("officedocument.wordprocessingml") || ext === "docx") {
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

  return "";
}

export function truncateText(text: string): string {
  if (text.length <= MAX_EXTRACTED_CHARS) return text;
  return text.slice(0, MAX_EXTRACTED_CHARS) + "\n\n…[truncated]";
}
