/**
 * Route A: convert OOXML to Google files by uploading through Drive v3, and export them back.
 */
import { randomBytes } from "node:crypto";
import { KontorError } from "@kontor/core";
import { API, type GoogleClient } from "./http.js";

export type GoogleKind = "slides" | "docs" | "sheets";
export type ExportFormat = "pptx" | "docx" | "xlsx" | "pdf";

export const GOOGLE_MIME: Record<GoogleKind, string> = {
  slides: "application/vnd.google-apps.presentation",
  docs: "application/vnd.google-apps.document",
  sheets: "application/vnd.google-apps.spreadsheet",
};

export const OOXML_MIME: Record<"pptx" | "docx" | "xlsx" | "xlsm", string> = {
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xlsm: "application/vnd.ms-excel.sheet.macroEnabled.12",
};

export const EXPORT_MIME: Record<ExportFormat, string> = { pptx: OOXML_MIME.pptx, docx: OOXML_MIME.docx, xlsx: OOXML_MIME.xlsx, pdf: "application/pdf" };

const KIND_OF_EXT: Record<string, GoogleKind> = { pptx: "slides", docx: "docs", xlsx: "sheets", xlsm: "sheets" };

/** Files above this size go through a resumable upload (multipart is limited to 5 MB). */
export const MULTIPART_LIMIT = 5 * 1024 * 1024;

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  webViewLink?: string;
  appProperties?: Record<string, string>;
}

export interface UploadOptions {
  /** File name in Drive; its extension decides source MIME type and target kind unless given. */
  name: string;
  data: Uint8Array;
  /** Target Google format. Default: derived from the extension (.pptx → slides, .docx → docs, .xlsx → sheets). */
  convertTo?: GoogleKind;
  sourceMimeType?: string;
  /** Parent folder ids. */
  parents?: string[];
  appProperties?: Record<string, string>;
}

const FILE_FIELDS = "id,name,mimeType,webViewLink,appProperties";

function extOf(name: string): string {
  return name.toLowerCase().split(".").pop() ?? "";
}

/** Upload an OOXML file and let Drive convert it. Returns id and link of the new Google file. */
export async function uploadAndConvert(client: GoogleClient, options: UploadOptions): Promise<DriveFile & { kind: GoogleKind }> {
  const ext = extOf(options.name);
  const kind = options.convertTo ?? KIND_OF_EXT[ext];
  if (!kind) throw new KontorError("google_unknown_kind", `Cannot tell the Google target for "${options.name}"`, "Pass convertTo: 'slides' | 'docs' | 'sheets'.");
  const sourceMime = options.sourceMimeType ?? OOXML_MIME[ext as keyof typeof OOXML_MIME] ?? "application/octet-stream";
  // Drive keeps the extension in the title otherwise.
  const metadata: Record<string, unknown> = { name: options.name.replace(/\.(pptx|docx|xlsx|xlsm)$/i, ""), mimeType: GOOGLE_MIME[kind] };
  if (options.parents) metadata.parents = options.parents;
  if (options.appProperties) metadata.appProperties = options.appProperties;

  let file: DriveFile;
  if (options.data.byteLength <= MULTIPART_LIMIT) {
    const boundary = `kontor-${randomBytes(8).toString("hex")}`;
    const head = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${sourceMime}\r\n\r\n`;
    const body = Buffer.concat([Buffer.from(head), Buffer.from(options.data), Buffer.from(`\r\n--${boundary}--`)]);
    file = await client.request<DriveFile>("POST", `${API.driveUpload}/files`, {
      query: { uploadType: "multipart", fields: FILE_FIELDS, supportsAllDrives: true },
      headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
      body,
    });
  } else {
    const start = await client.request<Response>("POST", `${API.driveUpload}/files`, {
      query: { uploadType: "resumable", fields: FILE_FIELDS, supportsAllDrives: true },
      headers: { "X-Upload-Content-Type": sourceMime, "X-Upload-Content-Length": String(options.data.byteLength) },
      json: metadata,
      raw: true,
    });
    const session = start.headers.get("location");
    if (!session) throw new KontorError("google_upload_failed", "Drive returned no resumable session URL");
    file = await client.request<DriveFile>("PUT", session, { headers: { "Content-Type": sourceMime }, body: Buffer.from(options.data) });
  }
  return { ...file, kind };
}

/** Export a Google file as pptx/docx/xlsx/pdf. Drive limits exports to 10 MB. */
export async function exportFile(client: GoogleClient, fileId: string, format: ExportFormat): Promise<Uint8Array> {
  const res = await client.request<Response>("GET", `${API.drive}/files/${encodeURIComponent(fileId)}/export`, { query: { mimeType: EXPORT_MIME[format] }, raw: true });
  return new Uint8Array(await res.arrayBuffer());
}

export function getFile(client: GoogleClient, fileId: string, fields = FILE_FIELDS): Promise<DriveFile> {
  return client.get<DriveFile>(`${API.drive}/files/${encodeURIComponent(fileId)}`, { query: { fields, supportsAllDrives: true } });
}

/** Set (string) or delete (null) private app properties. Limit: 30 per app and file, 124 bytes key+value each. */
export function setAppProperties(client: GoogleClient, fileId: string, properties: Record<string, string | null>): Promise<DriveFile> {
  return client.request<DriveFile>("PATCH", `${API.drive}/files/${encodeURIComponent(fileId)}`, { query: { fields: FILE_FIELDS, supportsAllDrives: true }, json: { appProperties: properties } });
}

/** Create an empty Google file (no upload). */
export function createEmpty(client: GoogleClient, kind: GoogleKind, name: string, parents?: string[]): Promise<DriveFile> {
  return client.post<DriveFile>(`${API.drive}/files`, { name, mimeType: GOOGLE_MIME[kind], ...(parents ? { parents } : {}) }, { query: { fields: FILE_FIELDS, supportsAllDrives: true } });
}

/** Delete a file permanently (skips the trash). */
export async function deleteFile(client: GoogleClient, fileId: string): Promise<void> {
  await client.request("DELETE", `${API.drive}/files/${encodeURIComponent(fileId)}`, { query: { supportsAllDrives: true } });
}
