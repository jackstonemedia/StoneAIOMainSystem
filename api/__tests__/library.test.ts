/**
 * Library (2027-01-01): folders, document visibility/sharing, share-link
 * create/revoke, upload type validation (office/video/text), quota, and
 * honest 503 when storage is unconfigured. In-memory fake DB.
 */
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import express from 'express';
import request from 'supertest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

const h = vi.hoisted(() => {
  const state = {
    docs: [] as any[],
    files: [] as any[],
    folders: [] as any[],
    members: [] as any[],
    contacts: [{ id: 'c1', workspaceId: 'ws-1', firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com' }],
    companies: [{ id: 'co1', workspaceId: 'ws-1', name: 'Acme' }],
    deals: [{ id: 'd1', workspaceId: 'ws-1', title: 'Roof job' }],
    seq: 0,
  };
  const id = () => `id-${++state.seq}`;
  const match = (row: any, where: any) =>
    Object.entries(where ?? {}).every(([k, v]: [string, any]) => {
      if (v && typeof v === 'object' && 'contains' in v) {
        return String(row[k] ?? '').toLowerCase().includes(String(v.contains).toLowerCase());
      }
      return row[k] === v;
    });
  const withFile = (doc: any) => ({
    ...doc,
    storedFile: state.files.find((f) => f.id === doc.storedFileId) ?? null,
  });
  const crud = (rows: () => any[], decorate?: (r: any) => any) => ({
    create: async ({ data }: any) => {
      const row = { id: id(), createdAt: new Date(), updatedAt: new Date(), ...data };
      rows().push(row);
      return decorate ? decorate(row) : row;
    },
    findFirst: async ({ where }: any) => {
      const row = rows().find((r) => match(r, where));
      return row ? (decorate ? decorate(row) : row) : null;
    },
    findMany: async ({ where }: any = {}) =>
      rows().filter((r) => match(r, where)).map((r) => (decorate ? decorate(r) : r)),
    update: async ({ where, data }: any) => {
      const row = rows().find((r) => r.id === where.id);
      Object.assign(row, data, { updatedAt: new Date() });
      return decorate ? decorate(row) : row;
    },
    delete: async ({ where }: any) => {
      const arr = rows();
      const i = arr.findIndex((r) => r.id === where.id);
      if (i >= 0) arr.splice(i, 1);
      return {};
    },
    aggregate: async ({ where }: any = {}) => {
      const rows2 = rows().filter((r) => match(r, where));
      return {
        _sum: { sizeBytes: rows2.reduce((a, r) => a + (r.sizeBytes ?? 0), 0) },
        _count: { _all: rows2.length },
      };
    },
  });
  return { state, crud, withFile };
});

vi.mock('../../infrastructure/database/client.js', () => ({
  db: {
    crmDocument: h.crud(() => h.state.docs, h.withFile),
    storedFile: h.crud(() => h.state.files),
    libraryFolder: h.crud(() => h.state.folders),
    workspaceMember: {
      findFirst: async ({ where }: any) =>
        h.state.members.find((m) => m.workspaceId === where.workspaceId && m.userId === where.userId) ?? null,
      findMany: async ({ where }: any) => h.state.members.filter((m) => m.workspaceId === where.workspaceId),
    },
    workspace: {
      findUnique: async () => ({ logoStoredFileId: null }),
      update: async () => ({}),
    },
    contact: {
      findMany: async () => h.state.contacts,
      findFirst: async ({ where }: any) => h.state.contacts.find((c) => c.id === where.id && c.workspaceId === where.workspaceId) ?? null,
    },
    company: {
      findMany: async () => h.state.companies,
      findFirst: async ({ where }: any) => h.state.companies.find((c) => c.id === where.id && c.workspaceId === where.workspaceId) ?? null,
    },
    deal: {
      findMany: async () => h.state.deals,
      findFirst: async ({ where }: any) => h.state.deals.find((d) => d.id === where.id && d.workspaceId === where.workspaceId) ?? null,
    },
  },
}));

import libraryRouter, { publicLibraryRouter } from '../routes/library.routes.js';
import filesRouter from '../routes/files.routes.js';
import { sniffMimeType, workspaceQuotaBytes } from '../services/storage/storage.service.js';

const tmpStorage = mkdtempSync(path.join(tmpdir(), 'stone-library-test-'));
afterAll(() => rmSync(tmpStorage, { recursive: true, force: true }));

function appAs(userId = 'user-1', workspaceId = 'ws-1') {
  const app = express();
  app.use(express.json());
  app.use('/api/public/library', publicLibraryRouter);
  app.use((req, _res, next) => {
    (req as any).workspaceId = workspaceId;
    (req as any).userId = userId;
    (req as any).userRole = 'member';
    next();
  });
  app.use('/api/library', libraryRouter);
  app.use('/api/files', filesRouter);
  return app;
}

beforeEach(() => {
  h.state.docs = [];
  h.state.files = [];
  h.state.folders = [];
  h.state.members = [
    { workspaceId: 'ws-1', userId: 'user-1', role: 'member' },
    { workspaceId: 'ws-1', userId: 'user-2', role: 'member' },
    { workspaceId: 'ws-1', userId: 'admin-1', role: 'admin' },
  ];
  process.env.STORAGE_DRIVER = 'local';
  process.env.STORAGE_LOCAL_DIR = tmpStorage;
  delete process.env.STORAGE_WORKSPACE_QUOTA_BYTES;
});

describe('library documents + folders', () => {
  it('creates, lists, patches (tags/favorite/links) and folders documents', async () => {
    const app = appAs();
    const folder = await request(app).post('/api/library/folders')
      .send({ name: 'Contracts', kind: 'documents' }).expect(201);
    const doc = await request(app).post('/api/library/documents')
      .send({ title: 'Service Agreement', content: '<p>Hello</p>', folderId: folder.body.id })
      .expect(201);
    expect(doc.body.kind).toBe('doc');

    const patched = await request(app).patch(`/api/library/documents/${doc.body.id}`)
      .send({ tags: ['legal'], isFavorite: true, contactId: 'c1', companyId: 'co1', dealId: 'd1' })
      .expect(200);
    expect(patched.body.tags).toEqual(['legal']);
    expect(patched.body.isFavorite).toBe(true);
    expect(patched.body.contactId).toBe('c1');

    const list = await request(app).get('/api/library/documents').expect(200);
    expect(list.body).toHaveLength(1);
    const favs = await request(app).get('/api/library/documents?favorite=1').expect(200);
    expect(favs.body).toHaveLength(1);

    // Bad link id is refused, foreign folder refused.
    await request(app).patch(`/api/library/documents/${doc.body.id}`)
      .send({ contactId: 'nope' }).expect(400);
    await request(app).post('/api/library/documents')
      .send({ title: 'X', folderId: 'nope' }).expect(400);
  });

  it('visibility: private hides from teammates, shared shows to picked, admin sees all', async () => {
    const mine = appAs('user-1');
    const doc = await request(mine).post('/api/library/documents')
      .send({ title: 'Secret', content: '' }).expect(201);
    await request(mine).patch(`/api/library/documents/${doc.body.id}`)
      .send({ visibility: 'private' }).expect(200);

    const teammate = appAs('user-2');
    expect((await request(teammate).get('/api/library/documents').expect(200)).body).toHaveLength(0);
    await request(teammate).get(`/api/library/documents/${doc.body.id}`).expect(404);

    await request(mine).patch(`/api/library/documents/${doc.body.id}`)
      .send({ visibility: 'shared', sharedWith: ['user-2'] }).expect(200);
    expect((await request(teammate).get('/api/library/documents').expect(200)).body).toHaveLength(1);

    await request(mine).patch(`/api/library/documents/${doc.body.id}`)
      .send({ visibility: 'private' }).expect(200);
    const admin = appAs('admin-1');
    expect((await request(admin).get('/api/library/documents').expect(200)).body).toHaveLength(1);
  });

  it('other workspace documents are invisible', async () => {
    const doc = await request(appAs()).post('/api/library/documents')
      .send({ title: 'Mine', content: '' }).expect(201);
    const other = appAs('user-9', 'ws-2');
    expect((await request(other).get('/api/library/documents').expect(200)).body).toHaveLength(0);
    await request(other).get(`/api/library/documents/${doc.body.id}`).expect(404);
  });
});

describe('share links', () => {
  it('creates a hashed view-only link, serves it publicly, revoke kills it', async () => {
    const app = appAs();
    const doc = await request(app).post('/api/library/documents')
      .send({ title: 'Proposal', content: '<p>Price</p>' }).expect(201);
    const link = await request(app).post(`/api/library/documents/${doc.body.id}/share-link`)
      .send({}).expect(201);
    expect(link.body.path).toMatch(/^\/library\/shared\//);
    // Only the hash is stored.
    const stored = h.state.docs[0];
    expect(stored.shareTokenHash).toBe(createHash('sha256').update(link.body.token).digest('hex'));
    expect(stored.shareTokenHash).not.toContain(link.body.token);

    const pub = await request(app).get(`/api/public/library/${link.body.token}`).expect(200);
    expect(pub.body.title).toBe('Proposal');
    expect(pub.body.content).toContain('Price');

    await request(app).delete(`/api/library/documents/${doc.body.id}/share-link`).expect(200);
    await request(app).get(`/api/public/library/${link.body.token}`).expect(404);
    await request(app).get('/api/public/library/not-a-real-token-123456').expect(404);
  });
});

describe('uploads: types, media, quota, honest 503', () => {
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);
  const PDF = Buffer.from('%PDF-1.7 fake body');
  const DOCX = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(32, 2)]);
  const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(32, 3)]);

  it('sniffs office/video/text by magic + extension, rejects renamed junk', () => {
    expect(sniffMimeType(DOCX, 'contract.docx')).toContain('wordprocessingml');
    expect(sniffMimeType(DOCX, 'evil.exe')).toBeNull();
    expect(sniffMimeType(MP4, 'clip.mp4')).toBe('video/mp4');
    expect(sniffMimeType(Buffer.from('hello\nworld'), 'notes.txt')).toBe('text/plain');
    expect(sniffMimeType(Buffer.from([0, 1, 2, 3]), 'notes.txt')).toBeNull();
  });

  it('document upload creates a Library file-document; media upload stays media', async () => {
    const app = appAs();
    const up = await request(app)
      .post('/api/files?purpose=document&fileName=contract.pdf')
      .set('Content-Type', 'application/pdf').send(PDF).expect(201);
    expect(up.body.documentId).toBeTruthy();
    const docs = await request(app).get('/api/library/documents').expect(200);
    expect(docs.body[0]).toMatchObject({ kind: 'file', title: 'contract' });
    expect(docs.body[0].file.mimeType).toBe('application/pdf');

    const media = await request(app)
      .post('/api/files?purpose=media&fileName=job.png')
      .set('Content-Type', 'image/png').send(PNG).expect(201);
    expect(media.body.documentId).toBeNull();
    const list = await request(app).get('/api/files?purpose=media').expect(200);
    expect(list.body).toHaveLength(1);

    // PDFs are not media; junk is not a document.
    await request(app).post('/api/files?purpose=media&fileName=x.pdf')
      .set('Content-Type', 'application/pdf').send(PDF).expect(400);
    await request(app).post('/api/files?purpose=document&fileName=x.docx')
      .set('Content-Type', 'application/octet-stream').send(Buffer.from('not a zip')).expect(400);
  });

  it('usage meter + quota refusal (no surprise bill)', async () => {
    const app = appAs();
    process.env.STORAGE_WORKSPACE_QUOTA_BYTES = '100';
    expect(workspaceQuotaBytes()).toBe(100);
    await request(app).post('/api/files?purpose=media&fileName=a.png')
      .set('Content-Type', 'image/png').send(PNG).expect(201); // 40 bytes
    const usage = await request(app).get('/api/files/usage').expect(200);
    expect(usage.body.usedBytes).toBe(PNG.length);
    expect(usage.body.quotaBytes).toBe(100);
    const big = Buffer.concat([PNG, Buffer.alloc(200, 1)]);
    const refused = await request(app).post('/api/files?purpose=media&fileName=b.png')
      .set('Content-Type', 'image/png').send(big).expect(413);
    expect(refused.body.code).toBe('STORAGE_QUOTA_EXCEEDED');
  });

  it('unconfigured storage is an honest 503, never fake success', async () => {
    process.env.STORAGE_DRIVER = 'none';
    const app = appAs();
    const res = await request(app).post('/api/files?purpose=document&fileName=x.pdf')
      .set('Content-Type', 'application/pdf').send(PDF).expect(503);
    expect(res.body.code).toBe('STORAGE_UNAVAILABLE');
    const status = await request(app).get('/api/files/status').expect(200);
    expect(status.body.available).toBe(false);
  });
});
