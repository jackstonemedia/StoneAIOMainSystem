/**
 * Binary file storage (Step 5.4) — driver abstraction, env-gated.
 *
 * Drivers:
 *   s3    — any S3-compatible bucket (Railway bucket / Cloudflare R2 / AWS
 *           S3) via SigV4-signed HTTPS requests. No SDK dependency, no keys
 *           in code: STORAGE_S3_ENDPOINT, STORAGE_S3_BUCKET,
 *           STORAGE_S3_ACCESS_KEY_ID, STORAGE_S3_SECRET_ACCESS_KEY,
 *           STORAGE_S3_REGION (default "auto", R2-style).
 *   local — filesystem under STORAGE_LOCAL_DIR (default ./storage-data).
 *           Default ONLY outside production: Railway disks are ephemeral,
 *           so in production local must be opted into explicitly with
 *           STORAGE_DRIVER=local and is still not durable.
 *   none  — storage unavailable. Uploads return an honest 503
 *           (STORAGE_UNAVAILABLE); nothing is faked or silently dropped.
 *
 * STORAGE_DRIVER=s3|local|none forces a driver. Without it: S3 when its
 * env is complete, else local in dev, else unavailable in production.
 *
 * Keys are workspace-scoped: workspaces/<workspaceId>/<purpose>/<fileId><ext>.
 * Callers must still authorize via the StoredFile row (workspace match)
 * before reading — the key alone is never a credential we hand out.
 */
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export class StorageError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export type StorageDriverName = 's3' | 'local' | 'none';

export interface StorageStatus {
  available: boolean;
  driver: StorageDriverName;
  /** Why storage is unavailable, or a durability warning. Null when clean. */
  reason: string | null;
  maxLogoBytes: number;
  maxFileBytes: number;
  /** Per-workspace storage quota (bytes). Uploads past it are refused. */
  workspaceQuotaBytes: number;
}

/**
 * Per-workspace quota so a bucket can never turn into a surprise bill
 * (Jack, 2027-01-01: Cloudflare R2 target — 10GB free/mo, then
 * ~$0.0185/GB-mo, free egress). Default 5GB per workspace; override with
 * STORAGE_WORKSPACE_QUOTA_BYTES. At the default, even several full
 * workspaces stay inside/near R2's free tier, and usage is metered in
 * GET /api/files/usage with an 80% alert level.
 */
export function workspaceQuotaBytes(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number(env.STORAGE_WORKSPACE_QUOTA_BYTES);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 5 * 1024 * 1024 * 1024;
}

export const MAX_LOGO_BYTES = 2 * 1024 * 1024;
export const MAX_FILE_BYTES = 25 * 1024 * 1024; // Library uploads incl. short video (raw-body, in-memory)

/** MIME types accepted for generic file upload, by magic-byte sniffing. */
export const FILE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
  // Library (2027-01-01): office docs + text + video. Office formats are
  // ZIP containers — sniffed by PK magic + extension (see sniffMimeType).
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/csv',
  'text/markdown',
  'video/mp4',
  'video/quicktime',
  'video/webm',
] as const;
/** Media Storage uploads: photos + video only. */
export const MEDIA_MIME_TYPES = [
  'image/png', 'image/jpeg', 'image/webp', 'image/gif',
  'video/mp4', 'video/quicktime', 'video/webm',
] as const;
/** Document uploads: PDF / office / text (images belong in Media Storage,
 *  but are accepted here too so a dropped screenshot still lands). */
export const DOCUMENT_MIME_TYPES = FILE_MIME_TYPES;
/** Logos: raster only. SVG is excluded (script-bearing; needs sanitizing). */
export const LOGO_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

const EXT_BY_MIME: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'application/pdf': '.pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
  'text/plain': '.txt',
  'text/csv': '.csv',
  'text/markdown': '.md',
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/webm': '.webm',
};
const MIME_BY_EXT: Record<string, string> = Object.fromEntries(
  Object.entries(EXT_BY_MIME).map(([mime, ext]) => [ext, mime]),
);

/** Sniffs the real type from magic bytes — never trusts Content-Type.
 *  `fileName` only disambiguates container formats that share magic bytes
 *  (DOCX/XLSX/PPTX are all ZIP; TXT/CSV/MD have no magic and must be
 *  printable UTF-8). A renamed file still has to pass the magic check for
 *  its claimed family, and downloads of office/text types are served as
 *  attachments with nosniff (see files.routes). */
export function sniffMimeType(buf: Buffer, fileName?: string): string | null {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.length >= 6 && ['GIF87a', 'GIF89a'].includes(buf.toString('ascii', 0, 6))) return 'image/gif';
  if (buf.length >= 5 && buf.toString('ascii', 0, 5) === '%PDF-') return 'application/pdf';
  // Video: MP4/MOV share the ftyp box; brand distinguishes QuickTime.
  if (buf.length >= 12 && buf.toString('ascii', 4, 8) === 'ftyp') {
    return buf.toString('ascii', 8, 12).startsWith('qt') ? 'video/quicktime' : 'video/mp4';
  }
  if (buf.length >= 4 && buf.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return 'video/webm';
  const ext = fileName ? path.extname(fileName).toLowerCase() : '';
  // Office Open XML: ZIP container (PK\x03\x04) + office extension.
  if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    const mime = MIME_BY_EXT[ext];
    return mime && mime.includes('openxmlformats') ? mime : null;
  }
  // Plain text family: printable UTF-8 only (no NUL / control bytes).
  if (['.txt', '.csv', '.md'].includes(ext)) {
    const sample = buf.subarray(0, Math.min(buf.length, 8192));
    const printable = sample.every((b) => b === 0x09 || b === 0x0a || b === 0x0d || b >= 0x20);
    if (printable) return MIME_BY_EXT[ext];
  }
  return null;
}

interface S3Config {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
}

function s3Config(env: NodeJS.ProcessEnv): S3Config | null {
  const endpoint = env.STORAGE_S3_ENDPOINT?.trim();
  const bucket = env.STORAGE_S3_BUCKET?.trim();
  const accessKeyId = env.STORAGE_S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.STORAGE_S3_SECRET_ACCESS_KEY?.trim();
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return null;
  return {
    endpoint: endpoint.replace(/\/$/, ''),
    bucket,
    accessKeyId,
    secretAccessKey,
    region: env.STORAGE_S3_REGION?.trim() || 'auto',
  };
}

export function storageStatus(env: NodeJS.ProcessEnv = process.env): StorageStatus {
  const forced = env.STORAGE_DRIVER?.trim().toLowerCase();
  const base = { maxLogoBytes: MAX_LOGO_BYTES, maxFileBytes: MAX_FILE_BYTES, workspaceQuotaBytes: workspaceQuotaBytes(env) };
  if (forced === 'none') {
    return { ...base, available: false, driver: 'none', reason: 'File storage is disabled (STORAGE_DRIVER=none).' };
  }
  if (forced === 's3' || (!forced && s3Config(env))) {
    if (!s3Config(env)) {
      return {
        ...base, available: false, driver: 'none',
        reason: 'S3 storage is selected but STORAGE_S3_ENDPOINT / STORAGE_S3_BUCKET / STORAGE_S3_ACCESS_KEY_ID / STORAGE_S3_SECRET_ACCESS_KEY are not all set.',
      };
    }
    return { ...base, available: true, driver: 's3', reason: null };
  }
  if (forced === 'local' || !forced) {
    if (env.NODE_ENV === 'production' && forced !== 'local') {
      return {
        ...base, available: false, driver: 'none',
        reason: 'No durable file storage is configured. Set the STORAGE_S3_* variables for an S3-compatible bucket (local disk on this host is ephemeral).',
      };
    }
    return {
      ...base, available: true, driver: 'local',
      reason: env.NODE_ENV === 'production'
        ? 'Local disk storage is ephemeral on this host — files will not survive a redeploy. Configure STORAGE_S3_* for durable storage.'
        : null,
    };
  }
  return { ...base, available: false, driver: 'none', reason: `Unknown STORAGE_DRIVER "${forced}" (expected s3, local or none).` };
}

function requireAvailable(env: NodeJS.ProcessEnv): StorageStatus {
  const status = storageStatus(env);
  if (!status.available) {
    throw new StorageError(503, 'STORAGE_UNAVAILABLE', status.reason || 'File storage is not configured.');
  }
  return status;
}

export function buildStorageKey(workspaceId: string, purpose: string, mimeType: string): string {
  const ext = EXT_BY_MIME[mimeType] || '';
  return `workspaces/${workspaceId}/${purpose}/${randomUUID()}${ext}`;
}

// ── Local driver ─────────────────────────────────────────────────────────────

function localPath(env: NodeJS.ProcessEnv, key: string): string {
  const root = path.resolve(env.STORAGE_LOCAL_DIR?.trim() || path.join(process.cwd(), 'storage-data'));
  const resolved = path.resolve(root, key);
  if (!resolved.startsWith(root + path.sep)) {
    throw new StorageError(400, 'INVALID_KEY', 'Invalid storage key.');
  }
  return resolved;
}

// ── S3 driver (SigV4, path-style) ────────────────────────────────────────────

const sha256Hex = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');
const hmac = (key: Buffer | string, data: string) => createHmac('sha256', key).update(data).digest();

/** Builds a SigV4 Authorization header. Exported for unit tests. */
export function signS3Request(opts: {
  method: string;
  url: URL;
  body: Buffer;
  contentType?: string;
  config: S3Config;
  now?: Date;
}): Record<string, string> {
  const now = opts.now ?? new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(opts.body);
  const headers: Record<string, string> = {
    host: opts.url.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (opts.contentType) headers['content-type'] = opts.contentType;
  const signedHeaderNames = Object.keys(headers).sort();
  const canonicalHeaders = signedHeaderNames.map((h) => `${h}:${headers[h].trim()}\n`).join('');
  const canonicalRequest = [
    opts.method,
    opts.url.pathname.split('/').map(encodeURIComponent).join('/'),
    opts.url.searchParams.toString(),
    canonicalHeaders,
    signedHeaderNames.join(';'),
    payloadHash,
  ].join('\n');
  const scope = `${dateStamp}/${opts.config.region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');
  const kDate = hmac(`AWS4${opts.config.secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, opts.config.region);
  const kService = hmac(kRegion, 's3');
  const kSigning = hmac(kService, 'aws4_request');
  const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex');
  return {
    ...headers,
    authorization:
      `AWS4-HMAC-SHA256 Credential=${opts.config.accessKeyId}/${scope}, ` +
      `SignedHeaders=${signedHeaderNames.join(';')}, Signature=${signature}`,
  };
}

async function s3Request(
  config: S3Config,
  method: 'PUT' | 'GET' | 'DELETE',
  key: string,
  body: Buffer = Buffer.alloc(0),
  contentType?: string,
): Promise<Response> {
  const url = new URL(`${config.endpoint}/${config.bucket}/${key}`);
  const headers = signS3Request({ method, url, body, contentType, config });
  const res = await fetch(url, {
    method,
    headers,
    body: method === 'PUT' ? new Uint8Array(body) : undefined,
  });
  return res;
}

// ── Public driver API ────────────────────────────────────────────────────────

export async function putObject(
  key: string,
  body: Buffer,
  mimeType: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ driver: StorageDriverName }> {
  const status = requireAvailable(env);
  if (status.driver === 'local') {
    const filePath = localPath(env, key);
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, body);
    return { driver: 'local' };
  }
  const config = s3Config(env)!;
  const res = await s3Request(config, 'PUT', key, body, mimeType);
  if (!res.ok) {
    throw new StorageError(502, 'STORAGE_WRITE_FAILED', `Storage provider rejected the upload (HTTP ${res.status}).`);
  }
  return { driver: 's3' };
}

export async function getObject(
  key: string,
  driver: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<Buffer> {
  if (driver === 'local') {
    try {
      return await readFile(localPath(env, key));
    } catch {
      throw new StorageError(404, 'FILE_NOT_FOUND', 'The stored file could not be found.');
    }
  }
  const config = s3Config(env);
  if (!config) {
    throw new StorageError(503, 'STORAGE_UNAVAILABLE', 'S3 storage is no longer configured, so this file cannot be read.');
  }
  const res = await s3Request(config, 'GET', key);
  if (res.status === 404) throw new StorageError(404, 'FILE_NOT_FOUND', 'The stored file could not be found.');
  if (!res.ok) throw new StorageError(502, 'STORAGE_READ_FAILED', `Storage provider error (HTTP ${res.status}).`);
  return Buffer.from(await res.arrayBuffer());
}

export async function deleteObject(
  key: string,
  driver: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  if (driver === 'local') {
    await rm(localPath(env, key), { force: true });
    return;
  }
  const config = s3Config(env);
  if (!config) return; // row deletion still proceeds; object is orphaned, not faked
  const res = await s3Request(config, 'DELETE', key);
  if (!res.ok && res.status !== 404) {
    throw new StorageError(502, 'STORAGE_DELETE_FAILED', `Storage provider error (HTTP ${res.status}).`);
  }
}

/**
 * Validates an upload body against an allowlist using magic bytes.
 * Returns the sniffed MIME type or throws StorageError (400/413).
 */
export function validateUpload(
  body: Buffer | undefined,
  allowed: readonly string[],
  maxBytes: number,
  label: string,
  fileName?: string,
): string {
  if (!body || body.length === 0) {
    throw new StorageError(400, 'EMPTY_UPLOAD', `No ${label} data was received. Send the raw file bytes as the request body.`);
  }
  if (body.length > maxBytes) {
    throw new StorageError(413, 'FILE_TOO_LARGE', `${label} is too large (max ${Math.floor(maxBytes / (1024 * 1024))} MB).`);
  }
  const mime = sniffMimeType(body, fileName);
  if (!mime || !allowed.includes(mime)) {
    throw new StorageError(
      400,
      'UNSUPPORTED_FILE_TYPE',
      `Unsupported ${label} type. Allowed: ${allowed.join(', ')} (detected from file contents, not the file name).`,
    );
  }
  return mime;
}
