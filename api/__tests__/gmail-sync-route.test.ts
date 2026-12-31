/** Manual Gmail sync endpoint auth: workspace + owner checks before any
 *  sync work starts. */
import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const h = vi.hoisted(() => ({ conn: null as any }));
vi.mock('../../infrastructure/database/client.js', () => ({
  db: { channelConnection: { findUnique: vi.fn(async () => h.conn) } },
}));

import channelsRouter from '../routes/channels.routes.js';

function app() {
  const a = express();
  a.use(express.json());
  a.use((req: any, _res: any, next: any) => { req.userId = 'user_owner'; req.workspaceId = 'ws_1'; next(); });
  a.use('/channels', channelsRouter);
  return a;
}

describe('Gmail sync endpoint auth', () => {
  it('other workspace → 403', async () => {
    h.conn = { id: 'c1', workspaceId: 'ws_other', userId: 'user_owner', provider: 'gmail' };
    const res = await request(app()).post('/channels/connections/c1/sync');
    expect(res.status).toBe(403);
  });
  it('other user in same workspace → 403', async () => {
    h.conn = { id: 'c1', workspaceId: 'ws_1', userId: 'someone_else', provider: 'gmail' };
    const res = await request(app()).post('/channels/connections/c1/sync');
    expect(res.status).toBe(403);
  });
  it('non-gmail connection → 400', async () => {
    h.conn = { id: 'c1', workspaceId: 'ws_1', userId: 'user_owner', provider: 'twilio' };
    const res = await request(app()).post('/channels/connections/c1/sync');
    expect(res.status).toBe(400);
  });
  it('missing connection → 404', async () => {
    h.conn = null;
    const res = await request(app()).post('/channels/connections/nope/sync');
    expect(res.status).toBe(404);
  });
});
