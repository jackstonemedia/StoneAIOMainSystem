import { describe, it, expect, vi, beforeEach } from 'vitest';

// Unified Slice E: transactional event outbox.
// emitTrigger writes an OutboxEvent row first; delivery to native workflows
// + email automations retries with backoff, dedupes duplicate emits, and
// lands poison/exhausted events in a visible failed state.

const ctl = vi.hoisted(() => ({
  rows: [] as any[],
  subs: [] as any[],
  evaluate: vi.fn(async (..._args: any[]) => undefined),
  enqueue: vi.fn(async (..._args: any[]) => undefined),
  failEvaluateTimes: 0,
  failCreate: false,
  seq: 0,
}));

vi.mock('../services/email-marketing/automation-runner.service.js', () => ({
  evaluateAutomationTrigger: vi.fn(async (...args: any[]) => {
    if (ctl.failEvaluateTimes > 0) {
      ctl.failEvaluateTimes--;
      throw new Error('runner down');
    }
    return ctl.evaluate(...args);
  }),
}));
vi.mock('../services/workflow-engine/queue.service.js', () => ({
  queueService: { enqueue: (...args: any[]) => ctl.enqueue(...args) },
}));

function matches(row: any, where: any = {}): boolean {
  for (const [k, v] of Object.entries(where)) {
    if (k === 'OR') {
      if (!(v as any[]).some((w) => matches(row, w))) return false;
    } else if (v && typeof v === 'object' && !(v instanceof Date)) {
      const cond = v as any;
      if ('lt' in cond && !(row[k] < cond.lt)) return false;
      if ('lte' in cond && !(row[k] != null && row[k] <= cond.lte)) return false;
      if ('in' in cond && !cond.in.includes(row[k])) return false;
    } else if (row[k] !== v) return false;
  }
  return true;
}

vi.mock('../../infrastructure/database/client.js', () => ({
  db: {
    outboxEvent: {
      create: async ({ data }: any) => {
        if (ctl.failCreate) throw new Error('db down');
        if (ctl.rows.some((r) => r.dedupeKey === data.dedupeKey)) {
          const err: any = new Error('Unique constraint failed');
          err.code = 'P2002';
          throw err;
        }
        const row = {
          id: `ob-${++ctl.seq}`, attempts: 0, lastError: null,
          nextAttemptAt: null, processedAt: null,
          createdAt: new Date(), updatedAt: new Date(), ...data,
        };
        ctl.rows.push(row);
        return row;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const row of ctl.rows) {
          if (!matches(row, where)) continue;
          for (const [k, v] of Object.entries(data)) {
            row[k] = v && typeof v === 'object' && 'increment' in (v as any)
              ? row[k] + (v as any).increment
              : v;
          }
          row.updatedAt = new Date();
          count++;
        }
        return { count };
      },
      update: async ({ where, data }: any) => {
        const row = ctl.rows.find((r) => r.id === where.id);
        Object.assign(row, data, { updatedAt: new Date() });
        return row;
      },
      findUnique: async ({ where }: any) => ctl.rows.find((r) => r.id === where.id) ?? null,
      findMany: async ({ where, take }: any = {}) => {
        const out = ctl.rows.filter((r) => matches(r, where));
        return take ? out.slice(0, take) : out;
      },
    },
    crmTriggerSubscription: {
      findMany: async ({ where }: any) => ctl.subs.filter((s) => matches(s, where)),
    },
  },
}));

import {
  emitTrigger, drainOutbox, deliverOutboxEvent,
  listOutboxEvents, retryOutboxEvent, outboxDedupeKey, OUTBOX_MAX_ATTEMPTS,
} from '../services/trigger-emitter.service';

const flush = () => new Promise((r) => setTimeout(r, 50));

beforeEach(() => {
  ctl.rows = []; ctl.subs = []; ctl.seq = 0;
  ctl.failEvaluateTimes = 0; ctl.failCreate = false;
  vi.clearAllMocks();
});

describe('event outbox (Unified Slice E)', () => {
  it('writes the row first, then delivers to automations + native workflows and marks done', async () => {
    ctl.subs.push({
      workspaceId: 'ws1', entityType: 'contact', eventType: 'created', active: true,
      workflowId: 'wf1', filtersJson: '{}',
      workflow: { id: 'wf1', status: 'published', engineType: 'native' },
    });
    await emitTrigger('ws1', 'contact.created', { contactId: 'ct1' });
    await flush();
    expect(ctl.rows).toHaveLength(1);
    expect(ctl.rows[0]).toMatchObject({
      workspaceId: 'ws1', eventType: 'contact.created',
      entityType: 'contact', entityId: 'ct1', status: 'done', attempts: 1,
    });
    expect(ctl.rows[0].processedAt).toBeInstanceOf(Date);
    expect(ctl.evaluate).toHaveBeenCalledTimes(1);
    expect(ctl.evaluate.mock.calls[0][1].payload.outboxEventId).toBe(ctl.rows[0].id);
    expect(ctl.enqueue).toHaveBeenCalledTimes(1);
    // Deterministic jobId from the outbox row: a retry cannot double-run.
    expect(ctl.enqueue.mock.calls[0][0].jobId).toBe(`trigger:outbox:${ctl.rows[0].id}:wf1`);
  });

  it('duplicate emit of the same occurrence creates one row and one delivery', async () => {
    // Different tag defeats the 500ms guard; the unique dedupeKey must catch it.
    await emitTrigger('ws1', 'contact.tag_added', { contactId: 'ct2', tag: 'a', occurrenceId: 'occ-1' });
    await emitTrigger('ws1', 'contact.tag_added', { contactId: 'ct2', tag: 'b', occurrenceId: 'occ-1' });
    await flush();
    expect(ctl.rows).toHaveLength(1);
    expect(ctl.evaluate).toHaveBeenCalledTimes(1);
  });

  it('once-per-entity events dedupe deterministically; repeatable events do not', () => {
    expect(outboxDedupeKey('ws1', 'contact.created', { contactId: 'c1' }))
      .toBe(outboxDedupeKey('ws1', 'contact.created', { contactId: 'c1' }));
    expect(outboxDedupeKey('ws1', 'contact.tag_added', { contactId: 'c1', tag: 'vip' }))
      .not.toBe(outboxDedupeKey('ws1', 'contact.tag_added', { contactId: 'c1', tag: 'vip' }));
    // Workspace is part of the key: same entity elsewhere is a different event.
    expect(outboxDedupeKey('ws1', 'contact.created', { contactId: 'c1' }))
      .not.toBe(outboxDedupeKey('ws2', 'contact.created', { contactId: 'c1' }));
  });

  it('failed delivery retries with backoff, then succeeds on drain', async () => {
    ctl.failEvaluateTimes = 1;
    await emitTrigger('ws1', 'contact.created', { contactId: 'ct3' });
    await flush();
    const row = ctl.rows[0];
    expect(row.status).toBe('pending');
    expect(row.attempts).toBe(1);
    expect(row.lastError).toContain('runner down');
    expect(row.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());

    // Not due yet: drainer leaves it alone.
    expect(await drainOutbox()).toMatchObject({ done: 0 });
    // Backoff elapsed: drainer delivers.
    row.nextAttemptAt = new Date(Date.now() - 1000);
    expect(await drainOutbox()).toMatchObject({ done: 1 });
    expect(row.status).toBe('done');
    expect(row.attempts).toBe(2);
    expect(row.lastError).toBeNull();
    expect(ctl.evaluate).toHaveBeenCalledTimes(1); // only the successful attempt
  });

  it('exhausted retries land in failed, visible via list, and manual retry requeues', async () => {
    ctl.failEvaluateTimes = 99;
    await emitTrigger('ws1', 'contact.created', { contactId: 'ct4' });
    await flush();
    const row = ctl.rows[0];
    for (let i = 1; i < OUTBOX_MAX_ATTEMPTS; i++) {
      row.nextAttemptAt = new Date(Date.now() - 1000);
      await drainOutbox();
    }
    expect(row.status).toBe('failed');
    expect(row.attempts).toBe(OUTBOX_MAX_ATTEMPTS);
    expect(row.lastError).toContain('runner down');

    const failed = await listOutboxEvents('ws1', { status: 'failed' });
    expect(failed.map((r: any) => r.id)).toEqual([row.id]);

    ctl.failEvaluateTimes = 0;
    expect(await retryOutboxEvent('ws1', row.id)).toBe(true);
    await flush();
    expect(row.status).toBe('done');
    expect(row.attempts).toBe(1); // reset by manual retry, then delivered
  });

  it('poison event (unknown type) fails immediately and stays visible', async () => {
    ctl.rows.push({
      id: 'ob-poison', workspaceId: 'ws1', eventType: 'bogus.event',
      entityType: 'bogus', entityId: null, payloadJson: '{}',
      dedupeKey: 'k-poison', status: 'pending', attempts: 0,
      lastError: null, nextAttemptAt: null, processedAt: null,
      createdAt: new Date(), updatedAt: new Date(),
    });
    expect(await drainOutbox()).toMatchObject({ failed: 1 });
    const row = ctl.rows[0];
    expect(row.status).toBe('failed');
    expect(row.attempts).toBe(1); // no pointless retries
    expect(row.lastError).toContain('poison');
    expect((await listOutboxEvents('ws1', { status: 'failed' }))).toHaveLength(1);
  });

  it('concurrent delivery of one row delivers once (atomic claim)', async () => {
    ctl.rows.push({
      id: 'ob-claim', workspaceId: 'ws1', eventType: 'contact.created',
      entityType: 'contact', entityId: 'ct5', payloadJson: JSON.stringify({ contactId: 'ct5' }),
      dedupeKey: 'k-claim', status: 'pending', attempts: 0,
      lastError: null, nextAttemptAt: null, processedAt: null,
      createdAt: new Date(), updatedAt: new Date(),
    });
    const results = await Promise.all([deliverOutboxEvent('ob-claim'), deliverOutboxEvent('ob-claim')]);
    expect(results.sort()).toEqual(['done', 'skipped']);
    expect(ctl.evaluate).toHaveBeenCalledTimes(1);
  });

  it('stale processing rows are recovered by the drainer', async () => {
    ctl.rows.push({
      id: 'ob-stale', workspaceId: 'ws1', eventType: 'contact.created',
      entityType: 'contact', entityId: 'ct6', payloadJson: JSON.stringify({ contactId: 'ct6' }),
      dedupeKey: 'k-stale', status: 'processing', attempts: 1,
      lastError: null, nextAttemptAt: null, processedAt: null,
      createdAt: new Date(Date.now() - 3_600_000),
      updatedAt: new Date(Date.now() - 3_600_000),
    });
    expect(await drainOutbox()).toMatchObject({ recovered: 1, done: 1 });
    expect(ctl.rows[0].status).toBe('done');
  });

  it('workspace isolation: list/retry/delivery never cross workspaces', async () => {
    ctl.subs.push({
      workspaceId: 'ws1', entityType: 'contact', eventType: 'created', active: true,
      workflowId: 'wf1', filtersJson: '{}',
      workflow: { id: 'wf1', status: 'published', engineType: 'native' },
    });
    // Same entity id in two workspaces: both are real, separate events.
    await emitTrigger('ws1', 'contact.created', { contactId: 'shared' });
    await emitTrigger('ws2', 'contact.created', { contactId: 'shared' });
    await flush();
    expect(ctl.rows).toHaveLength(2);
    expect(ctl.evaluate.mock.calls.map((c: any[]) => c[0]).sort()).toEqual(['ws1', 'ws2']);
    // Native workflow exists only in ws1 — ws2's event must not enqueue it.
    expect(ctl.enqueue).toHaveBeenCalledTimes(1);
    expect(ctl.enqueue.mock.calls[0][0].workspaceId).toBe('ws1');

    expect(await listOutboxEvents('ws1')).toHaveLength(1);
    expect(await listOutboxEvents('ws2')).toHaveLength(1);

    // A failed row in ws1 cannot be retried (or seen) from ws2.
    const row = ctl.rows.find((r) => r.workspaceId === 'ws1');
    row.status = 'failed';
    expect(await retryOutboxEvent('ws2', row.id)).toBe(false);
    expect(row.status).toBe('failed');
    expect(await listOutboxEvents('ws2', { status: 'failed' })).toHaveLength(0);
  });

  it('outbox write failure falls back to direct dispatch and never throws', async () => {
    ctl.failCreate = true;
    await expect(
      emitTrigger('ws1', 'contact.created', { contactId: 'ct7' }),
    ).resolves.toBeUndefined();
    await flush();
    expect(ctl.rows).toHaveLength(0);
    expect(ctl.evaluate).toHaveBeenCalledTimes(1);
  });
});
