/**
 * Library (2027-01-01) — Documents + Media Storage home.
 *
 * Authed (mounted after resolveWorkspace): /api/library/*
 *   GET    /folders                 list (kind=documents|media filter)
 *   POST   /folders                 {name, kind}
 *   PATCH  /folders/:id             {name}
 *   DELETE /folders/:id             items inside become unfiled (SetNull)
 *   GET    /documents               Library documents (written + uploaded),
 *                                   visibility-filtered for the caller;
 *                                   ?folderId=&favorite=1&q=
 *   GET    /documents/:id           full doc (content + links + share state)
 *   POST   /documents               {title?, content?, folderId?, links…}
 *   PATCH  /documents/:id           title/content/folder/favorite/tags/
 *                                   visibility/sharedWith/links
 *   DELETE /documents/:id           also deletes the uploaded file bytes
 *   POST   /documents/:id/share-link    create/rotate view-only link token
 *   DELETE /documents/:id/share-link    revoke it
 *   GET    /records?q=              contact/company/deal picker search
 *   GET    /team                    workspace members for the share dialog
 *
 * Public (mounted before resolveWorkspace): /api/public/library/*
 *   GET    /:token                  read-only shared document (JSON)
 *   GET    /:token/file             uploaded-file bytes for a shared file doc
 *   GET    /:token/file/:fileId     image bytes ONLY if the shared doc's
 *                                   content references that media file
 *
 * Documents are CrmDocument rows (existing data preserved; /api/crm/documents
 * is untouched for contact tabs + estimates/invoices). Visibility:
 * 'workspace' = every teammate, 'private' = creator only, 'shared' =
 * creator + sharedWithJson user ids. The creator can always see/edit their
 * own; workspace admins can see everything (they manage the workspace).
 * Share tokens are random, stored SHA-256-hashed, revocable, view-only.
 */
import { Router, Request, Response } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { db } from '../../infrastructure/database/client.js';
import { getObject, deleteObject, StorageError } from '../services/storage/storage.service.js';

const router = Router();
const ws = (req: Request) => (req as any).workspaceId as string;
const user = (req: Request) => ((req as any).userId as string) || 'system';

function err(res: Response, e: unknown) {
  if (e instanceof StorageError) return res.status(e.status).json({ error: e.message, code: e.code });
  console.error('[Library API]', e);
  return res.status(500).json({ error: 'Something went wrong in the Library.' });
}

const parseJsonArray = (v: unknown): string[] => {
  if (Array.isArray(v)) return v.filter((x) => typeof x === 'string');
  if (typeof v === 'string') {
    try { const p = JSON.parse(v); return Array.isArray(p) ? p.filter((x) => typeof x === 'string') : []; }
    catch { return []; }
  }
  return [];
};

async function isAdmin(req: Request): Promise<boolean> {
  const m = await db.workspaceMember.findFirst({
    where: { workspaceId: ws(req), userId: user(req) },
    select: { role: true },
  }).catch(() => null);
  return m?.role === 'admin' || m?.role === 'owner';
}

/** Can this caller see the document? Creator + admins always; then visibility. */
function canSee(doc: any, req: Request, admin: boolean): boolean {
  if (admin) return true;
  const me = user(req);
  if (!doc.createdBy || doc.createdBy === me) return true;
  if (doc.visibility === 'private') return false;
  if (doc.visibility === 'shared') return parseJsonArray(doc.sharedWithJson).includes(me);
  return true; // workspace
}

const presentDoc = (doc: any, opts: { content?: boolean } = {}) => ({
  id: doc.id,
  kind: doc.kind || 'doc',
  title: doc.title,
  ...(opts.content ? { content: doc.content || '' } : {}),
  folderId: doc.folderId ?? null,
  isFavorite: !!doc.isFavorite,
  tags: parseJsonArray(doc.tagsJson),
  visibility: doc.visibility || 'workspace',
  sharedWith: parseJsonArray(doc.sharedWithJson),
  hasShareLink: !!doc.shareTokenHash,
  shareCreatedAt: doc.shareCreatedAt ?? null,
  contactId: doc.contactId ?? null,
  companyId: doc.companyId ?? null,
  dealId: doc.dealId ?? null,
  createdBy: doc.createdBy ?? null,
  createdAt: doc.createdAt,
  updatedAt: doc.updatedAt,
  file: doc.storedFile
    ? {
        id: doc.storedFile.id,
        fileName: doc.storedFile.fileName,
        mimeType: doc.storedFile.mimeType,
        sizeBytes: doc.storedFile.sizeBytes,
        contentUrl: `/api/files/${doc.storedFile.id}/content`,
      }
    : null,
});

async function validateLinks(workspaceId: string, body: any): Promise<string | null> {
  for (const [model, key] of [['contact', 'contactId'], ['company', 'companyId'], ['deal', 'dealId']] as const) {
    const v = body?.[key];
    if (v !== undefined && v !== null && v !== '') {
      if (typeof v !== 'string') return `${key} must be a string`;
      const row = await (db as any)[model].findFirst({ where: { id: v, workspaceId }, select: { id: true } });
      if (!row) return `${model} not found in this workspace`;
    }
  }
  if (body?.folderId) {
    const folder = await (db as any).libraryFolder.findFirst({
      where: { id: body.folderId, workspaceId }, select: { id: true },
    });
    if (!folder) return 'folder not found in this workspace';
  }
  return null;
}

async function loadVisibleDoc(req: Request, id: string) {
  const doc = await (db as any).crmDocument.findFirst({
    where: { id, workspaceId: ws(req) },
    include: { storedFile: true },
  });
  if (!doc) return null;
  if (!canSee(doc, req, await isAdmin(req))) return null;
  return doc;
}

// ── Folders ──────────────────────────────────────────────────────────────────
router.get('/folders', async (req, res) => {
  try {
    const where: any = { workspaceId: ws(req) };
    if (req.query.kind === 'documents' || req.query.kind === 'media') where.kind = req.query.kind;
    const folders = await (db as any).libraryFolder.findMany({ where, orderBy: { name: 'asc' } });
    res.json(folders);
  } catch (e) { err(res, e); }
});

router.post('/folders', async (req, res) => {
  try {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 120) : '';
    if (!name) return res.status(400).json({ error: 'Folder name is required' });
    const kind = req.body?.kind === 'media' ? 'media' : 'documents';
    const folder = await (db as any).libraryFolder.create({
      data: { workspaceId: ws(req), name, kind, createdBy: user(req) },
    });
    res.status(201).json(folder);
  } catch (e) { err(res, e); }
});

router.patch('/folders/:id', async (req, res) => {
  try {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 120) : '';
    if (!name) return res.status(400).json({ error: 'Folder name is required' });
    const existing = await (db as any).libraryFolder.findFirst({ where: { id: req.params.id, workspaceId: ws(req) } });
    if (!existing) return res.status(404).json({ error: 'Folder not found' });
    res.json(await (db as any).libraryFolder.update({ where: { id: existing.id }, data: { name } }));
  } catch (e) { err(res, e); }
});

router.delete('/folders/:id', async (req, res) => {
  try {
    const existing = await (db as any).libraryFolder.findFirst({ where: { id: req.params.id, workspaceId: ws(req) } });
    if (!existing) return res.status(404).json({ error: 'Folder not found' });
    // FK SetNull unfiles the items — nothing is deleted with the folder.
    await (db as any).libraryFolder.delete({ where: { id: existing.id } });
    res.json({ success: true });
  } catch (e) { err(res, e); }
});

// ── Documents ────────────────────────────────────────────────────────────────
router.get('/documents', async (req, res) => {
  try {
    const where: any = { workspaceId: ws(req) };
    if (typeof req.query.folderId === 'string' && req.query.folderId) where.folderId = req.query.folderId;
    if (req.query.favorite === '1') where.isFavorite = true;
    if (typeof req.query.q === 'string' && req.query.q.trim()) {
      where.title = { contains: req.query.q.trim(), mode: 'insensitive' };
    }
    const docs = await (db as any).crmDocument.findMany({
      where, orderBy: { updatedAt: 'desc' }, take: 500, include: { storedFile: true },
    });
    const admin = await isAdmin(req);
    res.json(docs.filter((d: any) => canSee(d, req, admin)).map((d: any) => presentDoc(d)));
  } catch (e) { err(res, e); }
});

router.get('/documents/:id', async (req, res) => {
  try {
    const doc = await loadVisibleDoc(req, req.params.id);
    if (!doc) return res.status(404).json({ error: 'Document not found' });
    res.json(presentDoc(doc, { content: true }));
  } catch (e) { err(res, e); }
});

router.post('/documents', async (req, res) => {
  try {
    const linkError = await validateLinks(ws(req), req.body);
    if (linkError) return res.status(400).json({ error: linkError });
    const doc = await (db as any).crmDocument.create({
      data: {
        workspaceId: ws(req),
        kind: 'doc',
        title: typeof req.body?.title === 'string' && req.body.title.trim() ? req.body.title.trim().slice(0, 300) : 'Untitled Document',
        content: typeof req.body?.content === 'string' ? req.body.content : '',
        folderId: req.body?.folderId || null,
        contactId: req.body?.contactId || null,
        companyId: req.body?.companyId || null,
        dealId: req.body?.dealId || null,
        tagsJson: JSON.stringify(parseJsonArray(req.body?.tags).slice(0, 20)),
        createdBy: user(req),
      },
      include: { storedFile: true },
    });
    res.status(201).json(presentDoc(doc, { content: true }));
  } catch (e) { err(res, e); }
});

router.patch('/documents/:id', async (req, res) => {
  try {
    const existing = await loadVisibleDoc(req, req.params.id);
    if (!existing) return res.status(404).json({ error: 'Document not found' });
    const linkError = await validateLinks(ws(req), req.body);
    if (linkError) return res.status(400).json({ error: linkError });
    const data: any = {};
    if (typeof req.body?.title === 'string') data.title = req.body.title.slice(0, 300);
    if (typeof req.body?.content === 'string') data.content = req.body.content;
    if (req.body?.folderId !== undefined) data.folderId = req.body.folderId || null;
    if (typeof req.body?.isFavorite === 'boolean') data.isFavorite = req.body.isFavorite;
    if (req.body?.tags !== undefined) data.tagsJson = JSON.stringify(parseJsonArray(req.body.tags).slice(0, 20));
    if (['workspace', 'private', 'shared'].includes(req.body?.visibility)) data.visibility = req.body.visibility;
    if (req.body?.sharedWith !== undefined) data.sharedWithJson = JSON.stringify(parseJsonArray(req.body.sharedWith).slice(0, 100));
    for (const key of ['contactId', 'companyId', 'dealId'] as const) {
      if (req.body?.[key] !== undefined) data[key] = req.body[key] || null;
    }
    if (Object.keys(data).length === 0) return res.status(400).json({ error: 'Nothing to update' });
    const doc = await (db as any).crmDocument.update({
      where: { id: existing.id }, data, include: { storedFile: true },
    });
    res.json(presentDoc(doc, { content: true }));
  } catch (e) { err(res, e); }
});

router.delete('/documents/:id', async (req, res) => {
  try {
    const existing = await loadVisibleDoc(req, req.params.id);
    if (!existing) return res.status(404).json({ error: 'Document not found' });
    const file = existing.storedFile;
    await (db as any).crmDocument.delete({ where: { id: existing.id } });
    if (file) {
      await deleteObject(file.storageKey, file.driver).catch(() => null);
      await (db as any).storedFile.delete({ where: { id: file.id } }).catch(() => null);
    }
    res.json({ success: true });
  } catch (e) { err(res, e); }
});

// ── Share link (view-only, revocable) ────────────────────────────────────────
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

router.post('/documents/:id/share-link', async (req, res) => {
  try {
    const existing = await loadVisibleDoc(req, req.params.id);
    if (!existing) return res.status(404).json({ error: 'Document not found' });
    const token = randomBytes(32).toString('base64url');
    await (db as any).crmDocument.update({
      where: { id: existing.id },
      data: { shareTokenHash: hashToken(token), shareCreatedAt: new Date() },
    });
    // The raw token is returned once; only its hash is stored.
    res.status(201).json({ token, path: `/library/shared/${token}` });
  } catch (e) { err(res, e); }
});

router.delete('/documents/:id/share-link', async (req, res) => {
  try {
    const existing = await loadVisibleDoc(req, req.params.id);
    if (!existing) return res.status(404).json({ error: 'Document not found' });
    await (db as any).crmDocument.update({
      where: { id: existing.id },
      data: { shareTokenHash: null, shareCreatedAt: null },
    });
    res.json({ success: true, revoked: true });
  } catch (e) { err(res, e); }
});

// ── Record picker + team ─────────────────────────────────────────────────────
router.get('/records', async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const workspaceId = ws(req);
    const [contacts, companies, deals] = await Promise.all([
      db.contact.findMany({
        where: {
          workspaceId,
          ...(q ? { OR: [
            { firstName: { contains: q, mode: 'insensitive' } },
            { lastName: { contains: q, mode: 'insensitive' } },
            { email: { contains: q, mode: 'insensitive' } },
          ] } : {}),
        },
        select: { id: true, firstName: true, lastName: true, email: true },
        orderBy: { updatedAt: 'desc' }, take: 8,
      }),
      db.company.findMany({
        where: { workspaceId, ...(q ? { name: { contains: q, mode: 'insensitive' } } : {}) },
        select: { id: true, name: true },
        orderBy: { updatedAt: 'desc' }, take: 8,
      }),
      db.deal.findMany({
        where: { workspaceId, ...(q ? { title: { contains: q, mode: 'insensitive' } } : {}) },
        select: { id: true, title: true },
        orderBy: { updatedAt: 'desc' }, take: 8,
      }),
    ]);
    res.json({
      contacts: contacts.map((c) => ({ id: c.id, label: [c.firstName, c.lastName].filter(Boolean).join(' ') || c.email || 'Contact', sub: c.email || '' })),
      companies: companies.map((c) => ({ id: c.id, label: c.name, sub: '' })),
      deals: deals.map((d) => ({ id: d.id, label: d.title, sub: '' })),
    });
  } catch (e) { err(res, e); }
});

router.get('/team', async (req, res) => {
  try {
    const members = await db.workspaceMember.findMany({
      where: { workspaceId: ws(req) },
      select: { userId: true, role: true },
    });
    res.json(members.filter((m) => !m.userId.startsWith('pending_')));
  } catch (e) { err(res, e); }
});

export default router;

// ── Public shared document (view-only link; mounted before auth) ─────────────
export const publicLibraryRouter = Router();

async function loadSharedDoc(token: string) {
  if (!token || token.length < 20 || token.length > 200) return null;
  return (db as any).crmDocument.findFirst({
    where: { shareTokenHash: hashToken(token) },
    include: { storedFile: true },
  });
}

publicLibraryRouter.get('/:token', async (req, res) => {
  try {
    const doc = await loadSharedDoc(req.params.token);
    if (!doc) return res.status(404).json({ error: 'This link is not available. It may have been revoked.' });
    res.json({
      title: doc.title,
      kind: doc.kind || 'doc',
      content: doc.content || '',
      tags: parseJsonArray(doc.tagsJson),
      updatedAt: doc.updatedAt,
      file: doc.storedFile
        ? { fileName: doc.storedFile.fileName, mimeType: doc.storedFile.mimeType, sizeBytes: doc.storedFile.sizeBytes }
        : null,
    });
  } catch (e) { err(res, e); }
});

publicLibraryRouter.get('/:token/file', async (req, res) => {
  try {
    const doc = await loadSharedDoc(req.params.token);
    if (!doc?.storedFile) return res.status(404).json({ error: 'This link is not available.' });
    const bytes = await getObject(doc.storedFile.storageKey, doc.storedFile.driver);
    res.setHeader('Content-Type', doc.storedFile.mimeType);
    res.setHeader('Content-Length', String(bytes.length));
    res.setHeader('Content-Disposition', `inline; filename="${String(doc.storedFile.fileName).replace(/["\r\n]/g, '')}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(bytes);
  } catch (e) { err(res, e); }
});

publicLibraryRouter.get('/:token/file/:fileId', async (req, res) => {
  try {
    const doc = await loadSharedDoc(req.params.token);
    if (!doc) return res.status(404).json({ error: 'This link is not available.' });
    // Only media the shared document itself references — never a file browser.
    if (!String(doc.content || '').includes(req.params.fileId)) {
      return res.status(404).json({ error: 'File not found' });
    }
    const row = await (db as any).storedFile.findFirst({
      where: { id: req.params.fileId, workspaceId: doc.workspaceId, purpose: 'media' },
    });
    if (!row) return res.status(404).json({ error: 'File not found' });
    const bytes = await getObject(row.storageKey, row.driver);
    res.setHeader('Content-Type', row.mimeType);
    res.setHeader('Content-Length', String(bytes.length));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(bytes);
  } catch (e) { err(res, e); }
});
