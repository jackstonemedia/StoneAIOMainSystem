import { describe, it, expect, vi, beforeEach } from 'vitest';

// Slice 1c: emitTrigger must fan out to the email Automation runner with a
// normalized event — and never throw, whatever the consumers do.

const runnerCtl = vi.hoisted(() => ({
  evaluate: vi.fn(async (..._args: any[]) => undefined),
  failNext: false,
}));
vi.mock('../services/email-marketing/automation-runner.service.js', () => ({
  evaluateAutomationTrigger: vi.fn(async (...args: any[]) => {
    if (runnerCtl.failNext) {
      runnerCtl.failNext = false;
      throw new Error('runner down');
    }
    return runnerCtl.evaluate(...args);
  }),
}));

vi.mock('../services/workflow-engine/queue.service.js', () => ({
  queueService: { enqueue: vi.fn(async () => undefined) },
}));

// The native dispatch finds no subscriptions here (no delegate at all —
// the emitter's optional chaining treats that as "no subscriptions").
vi.mock('../../infrastructure/database/client.js', () => ({ db: {} }));

import { emitTrigger } from '../services/trigger-emitter.service';

const flush = () => new Promise((resolve) => setTimeout(resolve, 100));

describe('trigger emitter → automations (complete-platform item 1, Slice 1c)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    runnerCtl.failNext = false;
  });

  it('maps contact.created with the contact id', async () => {
    await emitTrigger('ws1', 'contact.created', {
      contactId: 'ct1',
      name: 'Alice',
      tags: ['a'],
    });
    await flush();
    expect(runnerCtl.evaluate).toHaveBeenCalledTimes(1);
    const [ws, event] = runnerCtl.evaluate.mock.calls[0];
    expect(ws).toBe('ws1');
    expect(event.type).toBe('contact.created');
    expect(event.contactId).toBe('ct1');
  });

  it('maps contact.tag_added / tag_removed with the tag', async () => {
    await emitTrigger('ws1', 'contact.tag_added', { contactId: 'ct1', tag: 'vip' });
    await emitTrigger('ws1', 'contact.tag_removed', { contactId: 'ct1', tag: 'cold' });
    await flush();
    expect(runnerCtl.evaluate).toHaveBeenCalledTimes(2);
    expect(runnerCtl.evaluate.mock.calls[0][1]).toMatchObject({
      type: 'contact.tag_added',
      contactId: 'ct1',
      tag: 'vip',
    });
    expect(runnerCtl.evaluate.mock.calls[1][1]).toMatchObject({
      type: 'contact.tag_removed',
      contactId: 'ct1',
      tag: 'cold',
    });
  });

  it('maps deal.stage_changed newStageId → stageId with the contact id', async () => {
    await emitTrigger('ws1', 'deal.stage_changed', {
      dealId: 'dl1',
      previousStageId: 'st1',
      newStageId: 'st2',
      contactId: 'ct1',
    });
    await flush();
    expect(runnerCtl.evaluate).toHaveBeenCalledTimes(1);
    expect(runnerCtl.evaluate.mock.calls[0][1]).toMatchObject({
      type: 'deal.stage_changed',
      contactId: 'ct1',
      stageId: 'st2',
    });
  });

  it('maps form.submitted with pageId, and without one for the raw webhook', async () => {
    await emitTrigger('ws1', 'form.submitted', { contactId: 'ct1', pageId: 'pg1' });
    await emitTrigger('ws1', 'form.submitted', { contactId: 'ct2' });
    await flush();
    expect(runnerCtl.evaluate).toHaveBeenCalledTimes(2);
    expect(runnerCtl.evaluate.mock.calls[0][1]).toMatchObject({
      type: 'form.submitted',
      contactId: 'ct1',
      pageId: 'pg1',
    });
    expect(runnerCtl.evaluate.mock.calls[1][1].pageId).toBeUndefined();
  });

  it('maps contact.updated changedCustomFields → changedFields', async () => {
    await emitTrigger('ws1', 'contact.updated', {
      contactId: 'ct1',
      updatedFields: ['customFieldsJson'],
      changedCustomFields: ['company_size'],
    });
    await flush();
    expect(runnerCtl.evaluate).toHaveBeenCalledTimes(1);
    expect(runnerCtl.evaluate.mock.calls[0][1]).toMatchObject({
      type: 'contact.updated',
      contactId: 'ct1',
      changedFields: ['company_size'],
    });
  });

  it('maps campaign.opened / campaign.clicked with the campaign id', async () => {
    await emitTrigger('ws1', 'campaign.opened', { contactId: 'ct1', campaignId: 'cp1' });
    await emitTrigger('ws1', 'campaign.clicked', { contactId: 'ct1', campaignId: 'cp1' });
    await flush();
    expect(runnerCtl.evaluate).toHaveBeenCalledTimes(2);
    expect(runnerCtl.evaluate.mock.calls[0][1]).toMatchObject({
      type: 'campaign.opened',
      campaignId: 'cp1',
    });
    expect(runnerCtl.evaluate.mock.calls[1][1]).toMatchObject({
      type: 'campaign.clicked',
      campaignId: 'cp1',
    });
  });

  it('ignores events with no automation mapping', async () => {
    await emitTrigger('ws1', 'contact.deleted', { contactId: 'ct-del' });
    await flush();
    expect(runnerCtl.evaluate).not.toHaveBeenCalled();
  });

  it('maps booked/won/task/reply events (Unified Slice B)', async () => {
    await emitTrigger('ws1', 'appointment.booked', { contactId: 'ct-b', appointmentId: 'ap1' });
    await emitTrigger('ws1', 'deal.won', { id: 'dl9', contactId: 'ct-w' });
    await emitTrigger('ws1', 'task.completed', { id: 'tk1', contactId: 'ct-t' });
    await emitTrigger('ws1', 'conversation.message_received', {
      contactId: 'ct-r', conversationId: 'cv1', messageId: 'ms1',
    });
    await flush();
    expect(runnerCtl.evaluate).toHaveBeenCalledTimes(4);
    const types = runnerCtl.evaluate.mock.calls.map((c: any[]) => c[1].type);
    expect(types).toEqual([
      'appointment.booked', 'deal.won', 'task.completed', 'conversation.message_received',
    ]);
    // Raw-row payloads are normalized to dealId/taskId for dedupe context.
    expect(runnerCtl.evaluate.mock.calls[1][1].payload.dealId).toBe('dl9');
    expect(runnerCtl.evaluate.mock.calls[2][1].payload.taskId).toBe('tk1');
  });

  it('suppresses a duplicate emit of the same logical event (Unified Slice B)', async () => {
    await emitTrigger('ws1', 'deal.created', { dealId: 'dl-dup', contactId: 'ct-d' });
    await emitTrigger('ws1', 'deal.created', { dealId: 'dl-dup', contactId: 'ct-d' });
    await flush();
    // deal.created has no automation mapping, so use a mapped event too:
    await emitTrigger('ws1', 'appointment.booked', { contactId: 'ct-d2', appointmentId: 'ap-dup' });
    await emitTrigger('ws1', 'appointment.booked', { contactId: 'ct-d2', appointmentId: 'ap-dup' });
    await flush();
    const booked = runnerCtl.evaluate.mock.calls.filter(
      (c: any[]) => c[1].type === 'appointment.booked' && c[1].contactId === 'ct-d2',
    );
    expect(booked).toHaveLength(1);
  });

  it('never throws when the runner throws', async () => {
    runnerCtl.failNext = true;
    await expect(
      emitTrigger('ws1', 'contact.created', { contactId: 'ct1' }),
    ).resolves.toBeUndefined();
    await flush();
    expect(runnerCtl.evaluate).toHaveBeenCalledTimes(0);
  });
});
