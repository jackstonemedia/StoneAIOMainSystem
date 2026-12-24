import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { readFileSync } from 'fs';
import path from 'path';

// Unified Slice A: copilot mount, global search isolation, route wiring.

const copilotDraft = vi.fn();
const copilotSummarize = vi.fn();
const copilotActionItems = vi.fn();
vi.mock('../../services/conversation-copilot.service.js', () => ({
  conversationCopilotService: {
    generateDraftReply: (...a: any[]) => copilotDraft(...a),
    summarizeConversation: (...a: any[]) => copilotSummarize(...a),
    extractActionItems: (...a: any[]) => copilotActionItems(...a),
  },
}));

// Fake Prisma: honours where.workspaceId exactly like the real client —
// if the service ever drops the workspace filter, other-workspace rows
// leak into results and the isolation test fails.
const { calls, fakeDb } = vi.hoisted(() => {
  const calls: Array<{ model: string; where: any; take: any }> = [];
  function fakeModel(model: string, rows: any[]) {
    return {
      findMany: async ({ where, take }: any) => {
        calls.push({ model, where, take });
        return rows
          .filter((r) => !where?.workspaceId || r.workspaceId === where.workspaceId)
          .filter((r) => JSON.stringify(r).toLowerCase().includes('acme'))
          .slice(0, take ?? rows.length);
      },
    };
  }
  const seed = (extra: any) => [
    { workspaceId: 'ws-a', ...extra, id: `${extra.id}-a` },
    { workspaceId: 'ws-b', ...extra, id: `${extra.id}-b` },
  ];
  const fakeDb = {
    contact: fakeModel('contact', seed({ id: 'contact', firstName: 'Acme', lastName: 'Ann', email: 'ann@acme.test', company: { name: 'Acme Co' } })),
    company: fakeModel('company', seed({ id: 'company', name: 'Acme Co', website: 'acme.test', industry: 'HVAC' })),
    deal: fakeModel('deal', seed({ id: 'deal', title: 'Acme rollout', amount: 5000, status: 'open' })),
    task: fakeModel('task', seed({ id: 'task', title: 'Call Acme', status: 'pending', dueDate: null })),
    conversation: fakeModel('conversation', seed({ id: 'conv', subject: 'Acme quote', channel: 'email', contact: { firstName: 'Ann', lastName: 'A', email: 'ann@acme.test' } })),
    appointment: fakeModel('appointment', seed({ id: 'appt', title: 'Acme visit', startTime: new Date(), status: 'scheduled', contact: { firstName: 'Ann', lastName: 'A' } })),
    crmDocument: fakeModel('crmDocument', seed({ id: 'doc', title: 'Acme proposal' })),
  };
  return { calls, fakeDb };
});
vi.mock('../../../infrastructure/database/client.js', () => ({ db: fakeDb }));

import conversationCopilotRouter from '../conversation-copilot.routes.js';
import searchRouter from '../search.routes.js';

function createApp(workspaceId = 'ws-a') {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).workspaceId = workspaceId;
    (req as any).userId = 'user-1';
    next();
  });
  app.use('/api/conversations/copilot', conversationCopilotRouter);
  app.use('/api/search', searchRouter);
  return app;
}

beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
  copilotDraft.mockResolvedValue('draft text');
  copilotSummarize.mockResolvedValue('summary text');
  copilotActionItems.mockResolvedValue('1. do thing');
});

describe('conversations copilot routes (UI paths)', () => {
  it.each([
    ['/api/conversations/copilot/draft', 'draft', 'draft text'],
    ['/api/conversations/copilot/summarize', 'summary', 'summary text'],
    ['/api/conversations/copilot/action-items', 'actionItems', '1. do thing'],
  ])('POST %s succeeds workspace-scoped', async (url, key, value) => {
    const res = await request(createApp()).post(url).send({ conversationId: 'conv-a' });
    expect(res.status).toBe(200);
    expect(res.body[key]).toBe(value);
  });

  it('passes the resolved workspaceId to the service', async () => {
    await request(createApp('ws-a')).post('/api/conversations/copilot/draft').send({ conversationId: 'conv-a' });
    expect(copilotDraft).toHaveBeenCalledWith('conv-a', 'ws-a');
  });

  it('cross-workspace conversation reads as 404, not a leak', async () => {
    copilotDraft.mockRejectedValue(new Error('Unauthorized'));
    const res = await request(createApp()).post('/api/conversations/copilot/draft').send({ conversationId: 'conv-b' });
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Conversation not found');
  });

  it('missing conversationId is a 400', async () => {
    const res = await request(createApp()).post('/api/conversations/copilot/draft').send({});
    expect(res.status).toBe(400);
  });
});

describe('global search', () => {
  it('returns all seven types for the caller workspace only', async () => {
    const res = await request(createApp('ws-a')).get('/api/search?q=acme');
    expect(res.status).toBe(200);
    const types = res.body.results.map((r: any) => r.type).sort();
    expect(types).toEqual(
      ['appointment', 'company', 'contact', 'conversation', 'document', 'opportunity', 'task'],
    );
    // Cross-workspace isolation: no ws-b row anywhere.
    expect(res.body.results.every((r: any) => r.id.endsWith('-a'))).toBe(true);
    // Every underlying query carried the workspace filter.
    expect(calls).toHaveLength(7);
    expect(calls.every((c) => c.where.workspaceId === 'ws-a')).toBe(true);
    // Navigation URLs are real app routes.
    const byType = Object.fromEntries(res.body.results.map((r: any) => [r.type, r.url]));
    expect(byType.contact).toBe('/crm/contacts/contact-a');
    expect(byType.company).toBe('/crm/companies/company-a');
    expect(byType.opportunity).toBe('/crm/opportunities/deal-a');
    expect(byType.conversation).toBe('/conversations/conv-a');
  });

  it('the other workspace sees only its own rows', async () => {
    const res = await request(createApp('ws-b')).get('/api/search?q=acme');
    expect(res.body.results.length).toBeGreaterThan(0);
    expect(res.body.results.every((r: any) => r.id.endsWith('-b'))).toBe(true);
  });

  it('short/empty query returns no results and runs no queries', async () => {
    for (const q of ['', 'a']) {
      const res = await request(createApp()).get(`/api/search?q=${q}`);
      expect(res.status).toBe(200);
      expect(res.body.results).toEqual([]);
    }
    expect(calls).toHaveLength(0);
  });

  it('per-type limit is clamped', async () => {
    await request(createApp()).get('/api/search?q=acme&limit=999');
    expect(calls.every((c) => c.take === 10)).toBe(true);
  });
});

describe('server.ts mounts', () => {
  const server = readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
  it('copilot is mounted unconditionally and legacy AI routers are gone (Step 4.4)', () => {
    const mount = server.indexOf("app.use('/api/conversations/copilot'");
    expect(mount).toBeGreaterThan(-1);
    expect(server).not.toContain('FEATURE_LEGACY_AI');
    expect(server).not.toContain('legacyAi');
    for (const gone of ["app.use('/api/ai'", "app.use('/api/workflow-ai'", "app.use('/api/inbox/copilot'", "app.use('/api/conversations',"]) {
      expect(server).not.toContain(gone);
    }
  });
  it('search is mounted', () => {
    expect(server).toContain("app.use('/api/search', searchRouter)");
  });
});
