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
  workspaceQuotaBytes,
  validateUpload,
  buildStorageKey,
  putObject,
  getObject,
  deleteObject,
  LOGO_MIME_TYPES,
  FILE_MIME_TYPES,
  MEDIA_MIME_TYPES,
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
  folderId: row.folderId ?? null,
  isFavorite: !!row.isFavorite,
  tags: (() => { try { const t = JSON.parse(row.tagsJson || '[]'); return Array.isArray(t) ? t : []; } catch { return []; } })(),
  createdAt: row.createdAt,
  updatedAt: row.updatedAt ?? row.createdAt,
  contentUrl: `/api/files/${row.id}/content`,
});

router.get('/status', (_req, res) => {
  res.json(storageStatus());
});

// Usage meter: bytes stored for this workspace vs quota, with alert level
// so the UI (and logs) surface near-quota state before any bill can grow.
router.get('/usage', async (req, res) => {
  try {
    const agg = await (db as any).storedFile.aggregate({
      where: { workspaceId: ws(req) },
      _sum: { sizeBytes: true },
      _count: { _all: true },
    });
    const usedBytes = agg._sum.sizeBytes ?? 0;
    const quotaBytes = workspaceQuotaBytes();
    const percent = quotaBytes > 0 ? Math.round((usedBytes / quotaBytes) * 1000) / 10 : 0;
    res.json({
      usedBytes,
      quotaBytes,
      percent,
      fileCount: agg._count._all,
      alertLevel: percent >= 100 ? 'full' : percent >= 80 ? 'warning' : 'ok',
      storage: storageStatus(),
    });
  } catch (e) { sendErr(res, e); }
});

/** Refuse uploads that would cross the per-workspace quota (no surprise bill). */
async function assertWithinQuota(workspaceId: string, incomingBytes: number) {
  const agg = await (db as any).storedFile.aggregate({
    where: { workspaceId },
    _sum: { sizeBytes: true },
  });
  const used = agg._sum.sizeBytes ?? 0;
  const quota = workspaceQuotaBytes();
  if (used + incomingBytes > quota) {
    throw new StorageError(
      413,
      'STORAGE_QUOTA_EXCEEDED',
      `Workspace storage is full (${Math.round(used / (1024 * 1024))} MB of ${Math.round(quota / (1024 * 1024))} MB used). Delete files or raise STORAGE_WORKSPACE_QUOTA_BYTES.`,
    );
  }
  if (used + incomingBytes > quota * 0.8) {
    console.warn(`[storage] workspace ${workspaceId} past 80% of storage quota (${used + incomingBytes}/${quota} bytes)`);
  }
}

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
    // Library: purpose=document (PDF/office/text/images) | media (photos/video).
    const purpose = req.query.purpose === 'media' ? 'media' : 'document';
    const fileName = typeof req.query.fileName === 'string' ? req.query.fileName.slice(0, 200) : 'file';
    const mimeType = validateUpload(
      body,
      purpose === 'media' ? MEDIA_MIME_TYPES : FILE_MIME_TYPES,
      MAX_FILE_BYTES,
      purpose === 'media' ? 'media file' : 'file',
      fileName,
    );
    const workspaceId = ws(req);
    let folderId: string | null = null;
    if (typeof req.query.folderId === 'string' && req.query.folderId) {
      const folder = await (db as any).libraryFolder.findFirst({
        where: { id: req.query.folderId, workspaceId }, select: { id: true },
      });
      if (!folder) return res.status(400).json({ error: 'folder not found in this workspace' });
      folderId = folder.id;
    }
    await assertWithinQuota(workspaceId, body!.length);
    const key = buildStorageKey(workspaceId, purpose, mimeType);
    const { driver } = await putObject(key, body!, mimeType);
    const row = await (db as any).storedFile.create({
      data: {
        workspaceId,
        uploadedBy: user(req),
        purpose,
        folderId,
        entityType: typeof req.query.entityType === 'string' ? req.query.entityType.slice(0, 50) : null,
        entityId: typeof req.query.entityId === 'string' ? req.query.entityId.slice(0, 100) : null,
        fileName,
        mimeType,
        sizeBytes: body!.length,
        storageKey: key,
        driver,
      },
    });
    // Uploaded documents get a Library document wrapper so they share
    // folders/favorites/tags/links/sharing with written documents.
    let documentId: string | null = null;
    if (purpose === 'document' && req.query.library !== '0') {
      const doc = await (db as any).crmDocument.create({
        data: {
          workspaceId,
          kind: 'file',
          title: fileName.replace(/\.[^.]+$/, '') || fileName,
          content: '',
          folderId,
          storedFileId: row.id,
          createdBy: user(req),
        },
      });
      documentId = doc.id;
    }
    res.status(201).json({ ...presentFile(row), documentId });
  } catch (e) { sendErr(res, e); }
});

// Library organization for a stored file (media favorite/folder/tags).
router.patch('/:id', requireRole('member'), async (req, res) => {
  try {
    const workspaceId = ws(req);
    const row = await (db as any).storedFile.findFirst({ where: { id: req.params.id, workspaceId } });
    if (!row) return res.status(404).json({ error: 'File not found' });
    const data: any = {};
    if (typeof req.body?.isFavorite === 'boolean') data.isFavorite = req.body.isFavorite;
    if (req.body?.folderId !== undefined) {
      if (req.body.folderId) {
        const folder = await (db as any).libraryFolder.findFirst({
          where: { id: req.body.folderId, workspaceId }, select: { id: true },
        });
        if (!folder) return res.status(400).json({ error: 'folder not found in this workspace' });
        data.folderId = folder.id;
      } else data.folderId = null;
    }
    if (Array.isArray(req.body?.tags)) {
      data.tagsJson = JSON.stringify(req.body.tags.filter((t: unknown) => typeof t === 'string').slice(0, 20));
    }
    if (Object.keys(data).length === 0) return res.status(400).json({ error: 'Nothing to update' });
    const updated = await (db as any).storedFile.update({ where: { id: row.id }, data });
    res.json(presentFile(updated));
  } catch (e) { sendErr(res, e); }
});

router.get('/', async (req, res) => {
  try {
    const rows = await (db as any).storedFile.findMany({
      where: {
        workspaceId: ws(req),
        ...(typeof req.query.entityType === 'string' ? { entityType: req.query.entityType } : {}),
        ...(typeof req.query.entityId === 'string' ? { entityId: req.query.entityId } : {}),
        ...(typeof req.query.purpose === 'string' ? { purpose: req.query.purpose } : {}),
        ...(typeof req.query.folderId === 'string' && req.query.folderId ? { folderId: req.query.folderId } : {}),
        ...(req.query.favorite === '1' ? { isFavorite: true } : {}),
        ...(typeof req.query.q === 'string' && req.query.q.trim()
          ? { fileName: { contains: req.query.q.trim(), mode: 'insensitive' } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 500,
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
    const inlineSafe = row.mimeType.startsWith('image/') || row.mimeType.startsWith('video/') || row.mimeType === 'application/pdf';
    res.setHeader('Content-Disposition', `${inlineSafe ? 'inline' : 'attachment'}; filename="${String(row.fileName).replace(/["\r\n]/g, '')}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(bytes);
  } catch (e) { sendErr(res, e); }
});

router.delete('/:id', requireRole('member'), async (req, res) => {
  try {
    const workspaceId = ws(req);
    const row = await (db as any).storedFile.findFirst({
      where: { id: req.params.id, workspaceId },
    });
    if (!row) return res.status(404).json({ error: 'File not found' });
    if (row.purpose === 'logo') {
      const member = await db.workspaceMember.findFirst({
        where: { workspaceId, userId: user(req) }, select: { role: true },
      }).catch(() => null);
      if (member?.role !== 'admin' && member?.role !== 'owner') {
        return res.status(403).json({ error: 'Only workspace admins can delete the logo' });
      }
    }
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
