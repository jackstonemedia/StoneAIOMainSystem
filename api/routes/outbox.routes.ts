/**
 * Event outbox visibility — Unified Slice E.
 * Mounted after resolveWorkspace in server.ts, so req.workspaceId is the
 * authenticated member's workspace; every query is scoped to it (a foreign
 * event id is indistinguishable from a missing one).
 *
 * GET  /api/outbox/events?status=failed&limit=50 — delivery history,
 *      including failed events with attempts + lastError.
 * POST /api/outbox/events/:id/retry — requeue a failed event.
 */
import { Router } from 'express';
import { listOutboxEvents, retryOutboxEvent } from '../services/trigger-emitter.service.js';

const router = Router();

router.get('/events', async (req, res) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const limit = Number(req.query.limit) || undefined;
    const events = await listOutboxEvents(req.workspaceId, { status, limit });
    res.json({
      events: events.map((e: any) => ({
        id: e.id,
        eventType: e.eventType,
        entityType: e.entityType,
        entityId: e.entityId,
        status: e.status,
        attempts: e.attempts,
        lastError: e.lastError,
        nextAttemptAt: e.nextAttemptAt,
        createdAt: e.createdAt,
        processedAt: e.processedAt,
      })),
    });
  } catch (err: any) {
    console.error('[Outbox] list error:', err);
    res.status(500).json({ error: 'Failed to list outbox events' });
  }
});

router.post('/events/:id/retry', async (req, res) => {
  try {
    const requeued = await retryOutboxEvent(req.workspaceId, req.params.id);
    if (!requeued) {
      res.status(404).json({ error: 'No failed outbox event with that id in this workspace.' });
      return;
    }
    res.json({ success: true });
  } catch (err: any) {
    console.error('[Outbox] retry error:', err);
    res.status(500).json({ error: 'Failed to retry outbox event' });
  }
});

export default router;
