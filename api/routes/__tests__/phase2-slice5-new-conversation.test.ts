import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

// Phase 2 Slice 5 — legacy POST /business/conversations must surface
// dispatch failure (it used to catch and return success) and verify
// contact / sending-account workspace ownership.
const contactFindFirst = vi.fn();
const connectionFindFirst = vi.fn();
const conversationCreate = vi.fn();
const conversationFindUnique = vi.fn();
const messageUpdate = vi.fn();
const sendConversationMessage = vi.fn();

vi.mock('../../../infrastructure/database/client.js', () => ({
  db: {
    contact: {
      findFirst: (...a: any[]) => contactFindFirst(...a),
      create: vi.fn(async () => ({ id: 'contact-new' })),
    },
    channelConnection: { findFirst: (...a: any[]) => connectionFindFirst(...a) },
    conversation: {
      create: (...a: any[]) => conversationCreate(...a),
      findUnique: (...a: any[]) => conversationFindUnique(...a),
      update: vi.fn(async () => ({})),
    },
    conversationMessage: {
      update: (...a: any[]) => messageUpdate(...a),
      findFirst: vi.fn(async () => null),
    },
  },
}));
vi.mock('../../services/business.service.js', () => ({
  sendConversationMessage: (...a: any[]) => sendConversationMessage(...a),
}));
vi.mock('../../services/trigger-emitter.service.js', () => ({ emitTrigger: vi.fn(async () => {}) }));
vi.mock('../../../packages/ai/generate.js', () => ({ generateAI: vi.fn(), isAIConfigured: () => false }));

import businessRouter from '../business.routes.js';

function createApp() {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).workspaceId = 'ws1';
    (req as any).userId = 'user-1';
    next();
  });
  app.use('/api/business', businessRouter);
  return app;
}

beforeEach(() => {
  vi.clearAllMocks();
  contactFindFirst.mockResolvedValue({ id: 'contact-1' });
  connectionFindFirst.mockResolvedValue(null); // no mailbox connected
  conversationCreate.mockResolvedValue({
    id: 'conv-1', channel: 'email', subject: 'Hi', contactId: 'contact-1', channelConnectionId: null,
  });
  conversationFindUnique.mockResolvedValue({
    id: 'conv-1', channel: 'email', subject: 'Hi', contactId: 'contact-1',
    contact: { email: 'ada@example.com' },
  });
  sendConversationMessage.mockResolvedValue({ id: 'msg-1' });
  messageUpdate.mockResolvedValue({});
});

describe('POST /business/conversations (new email)', () => {
  it('dispatch failure returns 400 with the reason + conversationId, not success', async () => {
    const res = await request(createApp())
      .post('/api/business/conversations')
      .send({ contactId: 'contact-1', channel: 'email', subject: 'Hi', body: 'Hello', to: 'ada@example.com' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/No active Gmail or Outlook/);
    expect(res.body.conversationId).toBe('conv-1');
  });

  it('rejects a contact from another workspace before creating anything', async () => {
    contactFindFirst.mockResolvedValue(null);
    const res = await request(createApp())
      .post('/api/business/conversations')
      .send({ contactId: 'foreign', channel: 'email', subject: 'Hi', body: 'Hello' });
    expect(res.status).toBe(400);
    expect(conversationCreate).not.toHaveBeenCalled();
  });

  it('rejects a sending account from another workspace', async () => {
    connectionFindFirst.mockResolvedValue(null);
    const res = await request(createApp())
      .post('/api/business/conversations')
      .send({ contactId: 'contact-1', channel: 'email', subject: 'Hi', body: 'Hello', fromChannelId: 'foreign-conn' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Sending account/);
    expect(conversationCreate).not.toHaveBeenCalled();
  });
});
