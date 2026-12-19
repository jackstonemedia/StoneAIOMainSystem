/**
 * Tier 2 fix 14 + Unified Slice B — workflow triggers that can never fire.
 *
 * 'Review Received' (review.received) has no source (no reputation
 * backend), so it stays out of the picker and its StoneAIOEvent
 * declaration was deleted in Slice B. 'Form Submitted' (form.submitted)
 * was removed in Tier 2 when no form surface existed, but capture /
 * landing / funnel submits emit it today, so Slice B offers it again.
 * Slice B also hides the gated send-SMS node from the builder catalog
 * (no-SMS lock; the backend node stays registered).
 */
process.env.CHANNEL_ENCRYPTION_KEY = 'ab'.repeat(32);

import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import workflowsRouter from '../routes/workflows.routes.js';
import { triggerCrmEvent } from '../services/workflow-engine/nodes/trigger-crm-event.js';
import { registerAllNodes } from '../services/workflow-engine/nodes/index.js';
import { errorHandler } from '../middleware/error.js';

// The node registry is populated by registerAllNodes() at server startup
// (server.ts) — without it the catalog is empty even in production.
registerAllNodes();

vi.mock('../../infrastructure/database/client.js', () => ({ db: {} }));

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).workspaceId = 'ws-test';
    (req as any).userId = 'user-test';
    next();
  });
  app.use('/api/workflows', workflowsRouter);
  app.use(errorHandler);
  return app;
}

function eventTypeOptions(node: any): string[] {
  const field = (node.configSchema || []).find((f: any) => f.key === 'eventType');
  return (field?.options || []).map((o: any) => o.value);
}

describe('Tier 2 fix 14 — unfireable workflow triggers', () => {
  it('the CRM Event node offers only events that emit (no review.received)', () => {
    const values = eventTypeOptions(triggerCrmEvent);
    expect(values).not.toContain('review.received');
    // The real triggers are there, including form.submitted (emitted by
    // capture/landing/funnel today) and the Slice B additions.
    expect(values).toContain('contact.created');
    expect(values).toContain('contact.updated');
    expect(values).toContain('deal.won');
    expect(values).toContain('deal.stage_changed');
    expect(values).toContain('appointment.booked');
    expect(values).toContain('form.submitted');
    expect(values).toContain('task.completed');
    expect(values).toContain('conversation.message_received');
  });

  it('the node catalog offers no review trigger and no SMS node (no-SMS lock)', async () => {
    const app = buildApp();
    const res = await request(app).get('/api/workflows/nodes/catalog');
    expect(res.status).toBe(200);

    // The catalog returns [{ category, nodes: [...] }, ...].
    const allNodes: any[] = (res.body as any[]).flatMap((g) => g.nodes);
    expect(allNodes.some((n) => n.type === 'trigger-form')).toBe(false);
    expect(allNodes.some((n) => n.displayName === 'Form Submitted')).toBe(false);

    const crmEvent = allNodes.find((n) => n.type === 'trigger.crm_event');
    expect(crmEvent).toBeDefined();
    const values = eventTypeOptions(crmEvent);
    expect(values).not.toContain('review.received');
    expect(values).toContain('contact.created');
    expect(values).toContain('appointment.booked');
    expect(values).toContain('form.submitted');
    // Gated SMS backend stays registered but never surfaces in the palette.
    expect(allNodes.some((n) => n.type === 'communication.send_sms')).toBe(false);
    expect(allNodes.some((n) => n.type === 'communication.send_email')).toBe(true);
  });
});
