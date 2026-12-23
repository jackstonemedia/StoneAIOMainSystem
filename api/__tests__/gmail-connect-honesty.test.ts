/** Gmail connect must never dead-end with a raw server error: when OAuth
 *  env is missing it returns a plain message + GMAIL_NOT_CONFIGURED code
 *  the UI turns into an honest skip state (2026-12-23 onboarding redo). */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../../infrastructure/database/client.js', () => ({ db: {} }));

import channelsRouter from '../routes/channels.routes.js';

function app() {
  const a = express();
  a.use(express.json());
  a.use((req: any, _res: any, next: any) => {
    req.userId = 'user_owner';
    req.workspaceId = 'ws_1';
    next();
  });
  a.use('/channels', channelsRouter);
  return a;
}

describe('Gmail connect honesty', () => {
  beforeEach(() => {
    delete process.env.GMAIL_CLIENT_ID;
    delete process.env.GMAIL_CLIENT_SECRET;
    delete process.env.GMAIL_REDIRECT_URI;
  });

  it('unconfigured → plain message + code, no raw server wording', async () => {
    const res = await request(app()).get('/channels/gmail/connect');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('GMAIL_NOT_CONFIGURED');
    expect(res.body.error).toContain('not switched on yet');
    expect(res.body.error).not.toContain('OAuth is not configured on this server');
  });

  it('partial config (client id only) is still honestly unconfigured', async () => {
    process.env.GMAIL_CLIENT_ID = 'x';
    const res = await request(app()).get('/channels/gmail/connect');
    expect(res.body.code).toBe('GMAIL_NOT_CONFIGURED');
  });
});
