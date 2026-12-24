/**
 * File storage + business logo routes (Step 5.4).
 *
 * Authed (mounted after resolveWorkspace): /api/files/*
 *   GET    /status          storage availability (honest unavailable state)
 *   POST   /logo            admin/owner; raw image bytes (PNG/JPEG/WebP,
 *                           <=2MB, magic-byte checked). Replaces current logo.
 *   DELETE /logo            admin/owner; removes the logo.
 *   POST   /                member+; raw bytes (PNG/JPEG/WebP/GIF/PDF,
 *                           <=10MB). ?fileName=&entityType=&entityId=
 *   GET    /                member+ list (metadata only, workspace-scoped)
 *   GET    /:id/content     member+ download; other workspace => 404
 *   DELETE /:id             admin/owner
 *
 * Public (mounted before resolveWorkspace): /api/public/logo/:workspaceId
 *   Serves ONLY the workspace's current logo (public branding shown on
 *   estimate/invoice/booking pages). No other file is reachable here.
 *
 * Uploads are raw-body (no multipart dependency): the client sends the
 * file bytes with its Content-Type; the server sniffs magic bytes and
 * ignores the claimed type. When no storage driver is configured every
 * upload is an honest 503 STORAGE_UNAVAILABLE — never a fake success.
 */
import { Router, Request, Response, raw } from 'express';
import { db } from '../../infrastructure/database/client.js';
import { requireRole } from '../middleware/requireRole.js';
import {
  StorageError,
  storageStatus,
  validateUpload,
  buildStorageKey,
  putObject,
  getObject,
  deleteObject,
  LOGO_MIME_TYPES,
  FILE_MIME_TYPES,
  MAX_LOGO_BYTES,
  MAX_FILE_BYTES,
} from '../services/storage/storage.service.js';

const router = Router();
const ws = (req: Request) => (req as any).workspaceId as string;
const user = (req: Request) => ((req as any).userId as string) || 'system';

function sendErr(res: Response, e: unknown) {
  if (e instanceof StorageError) {
    return res.status(e.status).json({ error: e.message, code: e.code });
  }
  console.error('[Files API]', e);
  return res.status(500).json({ error: 'Something went wrong with file storage.' });
}

const presentFile = (row: any) => ({
  id: row.id,
  purpose: row.purpose,
  entityType: row.entityType,
  entityId: row.entityId,
  fileName: row.fileName,
  mimeType: row.mimeType,
  sizeBytes: row.sizeBytes,
  createdAt: row.createdAt,
  contentUrl: `/api/files/${row.id}/content`,
});

router.get('/status', (_req, res) => {
  res.json(storageStatus());
});

// Raw-body parsers scoped to the upload routes only. `type: () => true`
// accepts any claimed Content-Type; validateUpload sniffs the real type.
const logoBody = raw({ type: () => true, limit: MAX_LOGO_BYTES + 1024 });
const fileBody = raw({ type: () => true, limit: MAX_FILE_BYTES + 1024 });

router.post('/logo', requireRole('admin'), logoBody, async (req, res) => {
  try {
    const body = Buffer.isBuffer(req.body) ? req.body : undefined;
    const mimeType = validateUpload(body, LOGO_MIME_TYPES, MAX_LOGO_BYTES, 'logo');
    const workspaceId = ws(req);
    const key = buildStorageKey(workspaceId, 'logo', mimeType);
    const { driver } = await putObject(key, body!, mimeType);
    const row = await (db as any).storedFile.create({
      data: {
        workspaceId,
        uploadedBy: user(req),
        purpose: 'logo',
        fileName: typeof req.query.fileName === 'string' ? req.query.fileName.slice(0, 200) : 'logo',
        mimeType,
        sizeBytes: body!.length,
        storageKey: key,
        driver,
      },
    });
    const workspace = await db.workspace.findUnique({
      where: { id: workspaceId },
      select: { logoStoredFileId: true } as any,
    }) as any;
    await db.workspace.update({
      where: { id: workspaceId },
      data: { logoStoredFileId: row.id } as any,
    });
    // Remove the replaced logo (best-effort; the new logo is already live).
    if (workspace?.logoStoredFileId && workspace.logoStoredFileId !== row.id) {
      const old = await (db as any).storedFile.findFirst({
        where: { id: workspace.logoStoredFileId, workspaceId },
      });
      if (old) {
        await deleteObject(old.storageKey, old.driver).catch(() => null);
        await (db as any).storedFile.delete({ where: { id: old.id } }).catch(() => null);
      }
    }
    res.status(201).json({ ...presentFile(row), logoUrl: `/api/public/logo/${workspaceId}` });
  } catch (e) { sendErr(res, e); }
});

router.delete('/logo', requireRole('admin'), async (req, res) => {
  try {
    const workspaceId = ws(req);
    const workspace = await db.workspace.findUnique({
      where: { id: workspaceId },
      select: { logoStoredFileId: true } as any,
    }) as any;
    if (!workspace?.logoStoredFileId) return res.json({ success: true, removed: false });
    await db.workspace.update({
      where: { id: workspaceId },
      data: { logoStoredFileId: null } as any,
    });
    const old = await (db as any).storedFile.findFirst({
      where: { id: workspace.logoStoredFileId, workspaceId },
    });
    if (old) {
      await deleteObject(old.storageKey, old.driver).catch(() => null);
      await (db as any).storedFile.delete({ where: { id: old.id } }).catch(() => null);
    }
    res.json({ success: true, removed: true });
  } catch (e) { sendErr(res, e); }
});

router.post('/', requireRole('member'), fileBody, async (req, res) => {
  try {
    const body = Buffer.isBuffer(req.body) ? req.body : undefined;
    const mimeType = validateUpload(body, FILE_MIME_TYPES, MAX_FILE_BYTES, 'file');
    const workspaceId = ws(req);
    const key = buildStorageKey(workspaceId, 'document', mimeType);
    const { driver } = await putObject(key, body!, mimeType);
    const row = await (db as any).storedFile.create({
      data: {
        workspaceId,
        uploadedBy: user(req),
        purpose: 'document',
        entityType: typeof req.query.entityType === 'string' ? req.query.entityType.slice(0, 50) : null,
        entityId: typeof req.query.entityId === 'string' ? req.query.entityId.slice(0, 100) : null,
        fileName: typeof req.query.fileName === 'string' ? req.query.fileName.slice(0, 200) : 'file',
        mimeType,
        sizeBytes: body!.length,
        storageKey: key,
        driver,
      },
    });
    res.status(201).json(presentFile(row));
  } catch (e) { sendErr(res, e); }
});

router.get('/', async (req, res) => {
  try {
    const rows = await (db as any).storedFile.findMany({
      where: {
        workspaceId: ws(req),
        ...(typeof req.query.entityType === 'string' ? { entityType: req.query.entityType } : {}),
        ...(typeof req.query.entityId === 'string' ? { entityId: req.query.entityId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    res.json(rows.map(presentFile));
  } catch (e) { sendErr(res, e); }
});

router.get('/:id/content', async (req, res) => {
  try {
    // Workspace-scoped lookup: another workspace's file is a plain 404.
    const row = await (db as any).storedFile.findFirst({
      where: { id: req.params.id, workspaceId: ws(req) },
    });
    if (!row) return res.status(404).json({ error: 'File not found' });
    const bytes = await getObject(row.storageKey, row.driver);
    res.setHeader('Content-Type', row.mimeType);
    res.setHeader('Content-Length', String(bytes.length));
    res.setHeader('Content-Disposition', `inline; filename="${String(row.fileName).replace(/["\r\n]/g, '')}"`);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(bytes);
  } catch (e) { sendErr(res, e); }
});

router.delete('/:id', requireRole('admin'), async (req, res) => {
  try {
    const workspaceId = ws(req);
    const row = await (db as any).storedFile.findFirst({
      where: { id: req.params.id, workspaceId },
    });
    if (!row) return res.status(404).json({ error: 'File not found' });
    const workspace = await db.workspace.findUnique({
      where: { id: workspaceId },
      select: { logoStoredFileId: true } as any,
    }) as any;
    if (workspace?.logoStoredFileId === row.id) {
      await db.workspace.update({
        where: { id: workspaceId },
        data: { logoStoredFileId: null } as any,
      });
    }
    await deleteObject(row.storageKey, row.driver);
    await (db as any).storedFile.delete({ where: { id: row.id } });
    res.json({ success: true });
  } catch (e) { sendErr(res, e); }
});

export default router;

// ── Public logo (branding only; mounted before resolveWorkspace) ────────────
export const publicLogoRouter = Router();

publicLogoRouter.get('/:workspaceId', async (req, res) => {
  try {
    const workspace = await db.workspace.findUnique({
      where: { id: req.params.workspaceId },
      select: { logoStoredFileId: true } as any,
    }) as any;
    if (!workspace?.logoStoredFileId) return res.status(404).json({ error: 'No logo' });
    const row = await (db as any).storedFile.findFirst({
      where: { id: workspace.logoStoredFileId, workspaceId: req.params.workspaceId, purpose: 'logo' },
    });
    if (!row) return res.status(404).json({ error: 'No logo' });
    const bytes = await getObject(row.storageKey, row.driver);
    res.setHeader('Content-Type', row.mimeType);
    res.setHeader('Content-Length', String(bytes.length));
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(bytes);
  } catch (e) { sendErr(res, e); }
});
