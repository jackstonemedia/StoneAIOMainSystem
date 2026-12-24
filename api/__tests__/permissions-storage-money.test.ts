/**
 * Builder 9 — permissions / storage / assistant money (Step 5.4/5.5/5.7).
 * Role hierarchy + viewer read-only guard, cross-workspace rejection,
 * storage driver states + logo upload/download isolation, and assistant
 * money tools (draft-only, explicit approval, no send/charge tool).
 */
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import express from 'express';
import request from 'supertest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const h = vi.hoisted(() => ({
  memberFindFirst: vi.fn(),
  workspaceFindUnique: vi.fn(),
  workspaceUpdate: vi.fn(),
  storedFileCreate: vi.fn(),
  storedFileFindFirst: vi.fn(),
  storedFileFindMany: vi.fn(),
  storedFileDelete: vi.fn(),
  estimateFindFirst: vi.fn(),
  estimateFindMany: vi.fn(),
  invoiceFindFirst: vi.fn(),
  invoiceFindMany: vi.fn(),
  jobFindFirst: vi.fn(),
  jobFindMany: vi.fn(),
  createEstimate: vi.fn(),
  createInvoice: vi.fn(),
  createJob: vi.fn(),
  listEstimates: vi.fn(),
  listInvoices: vi.fn(),
  listJobs: vi.fn(),
}));

vi.mock('../../infrastructure/database/client.js', () => ({
  db: {
    workspaceMember: { findFirst: (...a: any[]) => h.memberFindFirst(...a) },
    workspace: {
      findUnique: (...a: any[]) => h.workspaceFindUnique(...a),
      update: (...a: any[]) => h.workspaceUpdate(...a),
    },
    storedFile: {
      create: (...a: any[]) => h.storedFileCreate(...a),
      findFirst: (...a: any[]) => h.storedFileFindFirst(...a),
      findMany: (...a: any[]) => h.storedFileFindMany(...a),
      delete: (...a: any[]) => h.storedFileDelete(...a),
    },
    estimate: {
      findFirst: (...a: any[]) => h.estimateFindFirst(...a),
      findMany: (...a: any[]) => h.estimateFindMany(...a),
    },
    customerInvoice: {
      findFirst: (...a: any[]) => h.invoiceFindFirst(...a),
      findMany: (...a: any[]) => h.invoiceFindMany(...a),
    },
    serviceJob: {
      findFirst: (...a: any[]) => h.jobFindFirst(...a),
      findMany: (...a: any[]) => h.jobFindMany(...a),
    },
  },
}));

vi.mock('../services/customer-workflows.service.js', () => ({
  formatMoney: (cents: number, currency = 'USD') => `${currency} ${(cents / 100).toFixed(2)}`,
  presentEstimate: (row: any) => ({ ...row, displayStatus: row.status, customerName: row.contact?.firstName ?? null, lineItems: [] }),
  presentInvoice: (row: any) => ({
    ...row,
    displayStatus: row.status === 'sent' && row.dueDate && new Date(row.dueDate) < new Date() ? 'overdue' : row.status,
    customerName: row.contact?.firstName ?? null,
    lineItems: [],
  }),
  presentJob: (row: any) => ({ ...row, customerName: row.contact?.firstName ?? null, assigneeIds: [] }),
  createEstimate: (...a: any[]) => h.createEstimate(...a),
  createInvoice: (...a: any[]) => h.createInvoice(...a),
  createJob: (...a: any[]) => h.createJob(...a),
  listEstimates: (...a: any[]) => h.listEstimates(...a),
  listInvoices: (...a: any[]) => h.listInvoices(...a),
  listJobs: (...a: any[]) => h.listJobs(...a),
}));

import { requireRole, requireWriteAccess, roleAtLeast } from '../middleware/tenant-guard.js';
import filesRouter, { publicLogoRouter } from '../routes/files.routes.js';
import {
  storageStatus,
  sniffMimeType,
  validateUpload,
  signS3Request,
  StorageError,
} from '../services/storage/storage.service.js';
import { moneyTools } from '../services/assistant/tools/money.tools.js';
import { hasMinimumRole, evaluateModeGate } from '../services/assistant/modes.js';

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(64, 1),
]);
const tmpStorage = mkdtempSync(path.join(tmpdir(), 'stone-storage-test-'));

function appAs(role: string | null, workspaceId = 'ws-1') {
  const app = express();
  app.use('/api/public/logo', publicLogoRouter);
  app.use((req, _res, next) => {
    (req as any).workspaceId = workspaceId;
    (req as any).userId = 'user-1';
    if (role) (req as any).userRole = role;
    next();
  });
  app.use(requireWriteAccess);
  app.get('/thing', (_req, res) => res.json({ ok: true }));
  app.post('/thing', (_req, res) => res.json({ ok: true }));
  app.post('/admin-thing', requireRole('admin'), (_req, res) => res.json({ ok: true }));
  app.post('/member-thing', requireRole('member'), (_req, res) => res.json({ ok: true }));
  app.use('/files', filesRouter);
  return app;
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.STORAGE_DRIVER = 'local';
  process.env.STORAGE_LOCAL_DIR = tmpStorage;
  h.workspaceFindUnique.mockResolvedValue({ ownerId: 'someone-else', logoStoredFileId: null });
  h.workspaceUpdate.mockResolvedValue({});
  h.memberFindFirst.mockResolvedValue(null);
});
afterAll(() => rmSync(tmpStorage, { recursive: true, force: true }));

describe('role hierarchy (5.5)', () => {
  it('ranks viewer < member < admin < owner; unknown roles deny', () => {
    expect(roleAtLeast('viewer', 'viewer')).toBe(true);
    expect(roleAtLeast('viewer', 'member')).toBe(false);
    expect(roleAtLeast('member', 'viewer')).toBe(true);
    expect(roleAtLeast('admin', 'member')).toBe(true);
    expect(roleAtLeast('owner', 'admin')).toBe(true);
    expect(roleAtLeast('superuser', 'viewer')).toBe(false);
    expect(roleAtLeast(null, 'viewer')).toBe(false);
    expect(hasMinimumRole('viewer', 'member')).toBe(false);
    expect(hasMinimumRole('viewer', 'viewer')).toBe(true);
    expect(hasMinimumRole('bogus', 'viewer')).toBe(false);
  });

  it('viewer reads but every mutation 403s; member writes; admin gate holds', async () => {
    await request(appAs('viewer')).get('/thing').expect(200);
    const blocked = await request(appAs('viewer')).post('/thing').expect(403);
    expect(blocked.body.current).toBe('viewer');
    await request(appAs('member')).post('/thing').expect(200);
    await request(appAs('member')).post('/member-thing').expect(200);
    await request(appAs('member')).post('/admin-thing').expect(403);
    await request(appAs('admin')).post('/admin-thing').expect(200);
    await request(appAs('owner')).post('/admin-thing').expect(200);
  });

  it('cross-workspace member is rejected (lookup is workspace-scoped)', async () => {
    // Member of ws-2 only: scoped lookup for ws-1 finds nothing.
    h.memberFindFirst.mockImplementation(async ({ where }: any) =>
      where.workspaceId === 'ws-2' ? { role: 'admin' } : null);
    await request(appAs(null, 'ws-1')).post('/thing').expect(403);
    await request(appAs(null, 'ws-2')).post('/admin-thing').expect(200);
    expect(h.memberFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { workspaceId: 'ws-1', userId: 'user-1' } }),
    );
  });

  it('workspace ownerId upgrades an admin member row to owner', async () => {
    h.workspaceFindUnique.mockResolvedValue({ ownerId: 'user-1' });
    const app = express();
    app.use((req, _res, next) => {
      (req as any).workspaceId = 'ws-1';
      (req as any).userId = 'user-1';
      (req as any).userRole = 'admin';
      next();
    });
    app.post('/owner-thing', requireRole('owner'), (_req, res) => res.json({ ok: true }));
    await request(app).post('/owner-thing').expect(200);
  });
});

describe('storage driver states (5.4)', () => {
  it('honest unavailable states, never a fake driver', () => {
    expect(storageStatus({ NODE_ENV: 'production' } as any).available).toBe(false);
    expect(storageStatus({ NODE_ENV: 'production' } as any).reason).toMatch(/STORAGE_S3/);
    expect(storageStatus({ STORAGE_DRIVER: 'none' } as any).available).toBe(false);
    expect(storageStatus({ STORAGE_DRIVER: 's3' } as any).available).toBe(false);
    expect(storageStatus({ NODE_ENV: 'development' } as any)).toMatchObject({ available: true, driver: 'local' });
    const s3 = storageStatus({
      STORAGE_S3_ENDPOINT: 'https://example.r2.cloudflarestorage.com',
      STORAGE_S3_BUCKET: 'b', STORAGE_S3_ACCESS_KEY_ID: 'k', STORAGE_S3_SECRET_ACCESS_KEY: 's',
    } as any);
    expect(s3).toMatchObject({ available: true, driver: 's3' });
  });

  it('sniffs magic bytes and rejects spoofed/oversized uploads', () => {
    expect(sniffMimeType(PNG)).toBe('image/png');
    expect(sniffMimeType(Buffer.from('<svg onload=alert(1)>'))).toBeNull();
    expect(() => validateUpload(Buffer.from('not an image'), ['image/png'], 1024, 'logo'))
      .toThrowError(StorageError);
    expect(() => validateUpload(PNG, ['image/png'], 8, 'logo')).toThrowError(/too large/);
  });

  it('SigV4 signing is deterministic for a fixed clock', () => {
    const headers = signS3Request({
      method: 'PUT',
      url: new URL('https://s3.example.com/bucket/workspaces/ws-1/logo/x.png'),
      body: PNG,
      contentType: 'image/png',
      config: {
        endpoint: 'https://s3.example.com', bucket: 'bucket',
        accessKeyId: 'AKID', secretAccessKey: 'secret', region: 'auto',
      },
      now: new Date('2026-12-24T00:00:00Z'),
    });
    expect(headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKID\/20261224\/auto\/s3\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/);
  });
});

describe('logo + file routes (5.4)', () => {
  it('admin uploads a logo; public route serves only that logo', async () => {
    let stored: any = null;
    h.storedFileCreate.mockImplementation(async ({ data }: any) => {
      stored = { id: 'file-1', createdAt: new Date(), ...data };
      return stored;
    });
    h.workspaceFindUnique.mockImplementation(async () => ({
      ownerId: 'someone-else',
      logoStoredFileId: stored ? 'file-1' : null,
    }));
    h.storedFileFindFirst.mockImplementation(async ({ where }: any) =>
      stored && where.id === 'file-1' && where.workspaceId === 'ws-1' ? stored : null);

    const up = await request(appAs('admin'))
      .post('/files/logo?fileName=logo.png')
      .set('Content-Type', 'image/png')
      .send(PNG)
      .expect(201);
    expect(up.body.logoUrl).toBe('/api/public/logo/ws-1');
    expect(h.workspaceUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: { logoStoredFileId: 'file-1' } }),
    );

    const pub = await request(appAs(null)).get('/api/public/logo/ws-1').expect(200);
    expect(pub.headers['content-type']).toMatch(/image\/png/);
    await request(appAs(null)).get('/api/public/logo/ws-other').expect(404);
  });

  it('member cannot upload a logo; viewer cannot upload files; spoofed type 400s', async () => {
    await request(appAs('member')).post('/files/logo').set('Content-Type', 'image/png').send(PNG).expect(403);
    await request(appAs('viewer')).post('/files').set('Content-Type', 'image/png').send(PNG).expect(403);
    const spoof = await request(appAs('admin'))
      .post('/files/logo').set('Content-Type', 'image/png')
      .send(Buffer.from('<html>not a png</html>')).expect(400);
    expect(spoof.body.code).toBe('UNSUPPORTED_FILE_TYPE');
  });

  it('unconfigured storage is an honest 503', async () => {
    process.env.STORAGE_DRIVER = 'none';
    const res = await request(appAs('admin'))
      .post('/files/logo').set('Content-Type', 'image/png').send(PNG).expect(503);
    expect(res.body.code).toBe('STORAGE_UNAVAILABLE');
    const status = await request(appAs('viewer')).get('/files/status').expect(200);
    expect(status.body.available).toBe(false);
  });

  it('file content is workspace-scoped: foreign id 404s', async () => {
    h.storedFileFindFirst.mockResolvedValue(null);
    await request(appAs('member')).get('/files/foreign-id/content').expect(404);
    expect(h.storedFileFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'foreign-id', workspaceId: 'ws-1' } }),
    );
  });
});

describe('assistant money tools (5.7)', () => {
  const ctx = { workspaceId: 'ws-1', userId: 'user-1', userRole: 'member' };
  const tool = (name: string) => moneyTools.find((t) => t.name === name)!;

  it('registers reads + draft creates, and NO send/charge/void tool', () => {
    const names = moneyTools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining([
      'list_estimates', 'list_invoices', 'list_jobs',
      'get_estimate', 'get_invoice', 'get_job', 'sales_summary',
      'create_estimate_draft', 'create_invoice_draft', 'create_job',
    ]));
    expect(names.some((n) => /send|charge|void|mark.*paid|refund|delete/.test(n))).toBe(false);
    for (const name of ['create_estimate_draft', 'create_invoice_draft', 'create_job']) {
      expect(tool(name).risk).toBe('write');
      expect(tool(name).minimumRole).toBe('member');
      expect(tool(name).requiresExplicitApproval).toBe(true);
    }
    for (const name of ['list_invoices', 'sales_summary']) {
      expect(tool(name).risk).toBe('read');
      expect(tool(name).minimumRole).toBe('viewer');
    }
  });

  it('draft creates need exact approval even in Full autonomy; viewer is denied', () => {
    const gate = evaluateModeGate({
      chatMode: 'full', userRole: 'admin', toolRisk: 'write',
      minimumRole: 'member', requiresExplicitApproval: true,
    });
    expect(gate.action).toBe('needs_approval');
    const viewerGate = evaluateModeGate({
      chatMode: 'full', userRole: 'viewer', toolRisk: 'write',
      minimumRole: 'member', requiresExplicitApproval: true,
    });
    expect(viewerGate.action).toBe('no_permission');
    const viewerRead = evaluateModeGate({
      chatMode: 'read_only', userRole: 'viewer', toolRisk: 'read', minimumRole: 'viewer',
    });
    expect(viewerRead.action).toBe('execute');
  });

  it('create_invoice_draft creates a draft via the service and never sends', async () => {
    h.createInvoice.mockResolvedValue({
      id: 'inv-1', title: 'Invoice — Maria', status: 'draft', displayStatus: 'draft',
      customerName: 'Maria', contactId: 'c-1', totalCents: 40000, amountPaidCents: 0,
      currency: 'USD', dueDate: null, paymentConfigured: false,
    });
    const result: any = await tool('create_invoice_draft').execute(
      { contactId: 'c-1', amountCents: 40000, title: "Friday's clean" }, ctx,
    );
    expect(h.createInvoice).toHaveBeenCalledWith('ws-1', 'user-1',
      expect.objectContaining({ contactId: 'c-1', amountCents: 40000 }));
    expect(result).toMatchObject({ draft: true, sent: false, charged: false, total: 'USD 400.00' });
    expect(result.nextStep).toMatch(/not sent/);
  });

  it('get_invoice is workspace-scoped; foreign id errors', async () => {
    h.invoiceFindFirst.mockResolvedValue(null);
    await expect(tool('get_invoice').execute({ invoiceId: 'foreign' }, ctx))
      .rejects.toThrow(/not found in this workspace/);
    expect(h.invoiceFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'foreign', workspaceId: 'ws-1' } }),
    );
  });

  it('sales_summary aggregates outstanding/overdue honestly', async () => {
    const past = new Date(Date.now() - 86400000);
    h.invoiceFindMany.mockResolvedValue([
      { id: 'i1', status: 'sent', dueDate: past, totalCents: 10000, amountPaidCents: 0, currency: 'USD', contact: { firstName: 'Maria' } },
      { id: 'i2', status: 'paid', dueDate: past, totalCents: 5000, amountPaidCents: 5000, currency: 'USD', paidAt: new Date(), contact: null },
      { id: 'i3', status: 'draft', dueDate: null, totalCents: 99900, amountPaidCents: 0, currency: 'USD', contact: null },
    ]);
    h.estimateFindMany.mockResolvedValue([{ id: 'e1', totalCents: 20000 }]);
    h.jobFindMany.mockResolvedValue([{ id: 'j1' }, { id: 'j2' }]);
    const result: any = await tool('sales_summary').execute({}, ctx);
    expect(result).toMatchObject({
      outstandingCount: 1, outstandingCents: 10000,
      overdueCount: 1, overdueCents: 10000,
      estimatesAwaitingDecision: 1, paidLast30DaysCents: 5000, openJobs: 2,
    });
    expect(result.whoOwes[0]).toMatchObject({ customer: 'Maria', status: 'overdue' });
    expect(h.invoiceFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { workspaceId: 'ws-1' } }),
    );
  });
});
