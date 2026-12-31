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

describe('Gmail connect configured + callback errors', () => {
  beforeEach(() => {
    process.env.GMAIL_CLIENT_ID = 'dummy-client-id';
    process.env.GMAIL_CLIENT_SECRET = 'dummy-client-secret';
    process.env.GMAIL_REDIRECT_URI = 'https://app.stoneaio.com/api/channels/gmail/callback';
    process.env.OAUTH_STATE_SECRET = 'test-state-secret-at-least-32-chars-long';
  });

  it('configured → real Google auth URL with redirect, scopes, offline consent, signed state', async () => {
    const res = await request(app()).get('/channels/gmail/connect');
    expect(res.status).toBe(200);
    const url = new URL(res.body.url);
    expect(url.hostname).toBe('accounts.google.com');
    expect(url.searchParams.get('client_id')).toBe('dummy-client-id');
    expect(url.searchParams.get('redirect_uri')).toBe('https://app.stoneaio.com/api/channels/gmail/callback');
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('prompt')).toBe('consent');
    expect(url.searchParams.get('scope')).toContain('gmail.readonly');
    expect(url.searchParams.get('scope')).toContain('gmail.send');
    expect(url.searchParams.get('state')).toContain('.');
  });

  it('missing OAUTH_STATE_SECRET → plain GMAIL_NOT_CONFIGURED, no env instructions leaked', async () => {
    delete process.env.OAUTH_STATE_SECRET;
    const res = await request(app()).get('/channels/gmail/connect');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('GMAIL_NOT_CONFIGURED');
    expect(res.body.error).not.toContain('OAUTH_STATE_SECRET');
  });

  it('callback access_denied → Settings redirect with plain cancelled message', async () => {
    const res = await request(app()).get('/channels/gmail/callback?error=access_denied');
    expect(res.status).toBe(302);
    expect(res.headers.location).toContain('/settings?tab=integrations&error=');
    expect(decodeURIComponent(res.headers.location)).toContain('cancelled');
  });

  it('callback missing code/state → Settings redirect, not a bare error page', async () => {
    const res = await request(app()).get('/channels/gmail/callback');
    expect(res.status).toBe(302);
    expect(decodeURIComponent(res.headers.location)).toContain('incomplete or expired');
  });
});
