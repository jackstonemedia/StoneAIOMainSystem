/**
 * Lead Capture Kit API — Phase 2 Slice 1. Mounted at /api/capture behind
 * resolveWorkspace (authed). Simple by design: list sources (defaults are
 * auto-provisioned so copy-link always yields a real key), create a labeled
 * source, tweak the few settings that matter, rotate/clear the secret,
 * send a test capture, read analytics. Secret plaintext is returned exactly
 * once, on rotate.
 */
import { Router } from 'express';
import { db } from '../../infrastructure/database/client.js';
import { requireRole } from '../middleware/requireRole.js';
import { validate } from '../middleware/validate.js';
import { CaptureSourceCreateSchema, CaptureSourcePatchSchema } from '../schemas/write-endpoints.schema.js';
import {
  CAPTURE_KINDS,
  captureAnalytics,
  captureLead,
  clampTaskDueHours,
  clearCaptureSecret,
  createCaptureSource,
  ensureDefaultCaptureSources,
  normalizeEmail,
  rotateCaptureSecret,
  serializeCaptureSource,
  slugifyLabel,
} from '../services/capture/capture.service.js';
import {
  isValidTimezone,
  parseBookingDurations,
  parseBookingHours,
} from '../services/capture/booking-time.js';

const router = Router();

router.get('/sources', async (req, res) => {
  try {
    const sources = await ensureDefaultCaptureSources(req.workspaceId);
    res.json({ sources: sources.map(serializeCaptureSource) });
  } catch (e) {
    console.error('[Capture] list sources failed:', e);
    res.status(500).json({ error: 'Failed to load capture sources' });
  }
});

router.post('/sources', requireRole('admin', 'owner'), validate({ body: CaptureSourceCreateSchema }), async (req, res) => {
  try {
    const { kind, label, tag, timezone, bookingTitle, bookingDescription, durations, hours } = req.body || {};
    if (kind && !(CAPTURE_KINDS as readonly string[]).includes(kind)) {
      return res.status(400).json({ error: `kind must be one of: ${CAPTURE_KINDS.join(', ')}` });
    }
    // Appointment-type template install (Phase 6): one call creates the
    // editable booking link. Nothing is sent and nothing is activated.
    const source = await createCaptureSource(req.workspaceId, {
      kind, label, tag, timezone,
      bookingTitle: typeof bookingTitle === 'string' ? bookingTitle : undefined,
      bookingDescription: typeof bookingDescription === 'string' ? bookingDescription : undefined,
      durations: Array.isArray(durations) ? durations : undefined,
      hours: hours && typeof hours === 'object' ? hours : undefined,
    });
    res.status(201).json({ source: serializeCaptureSource(source) });
  } catch (e) {
    console.error('[Capture] create source failed:', e);
    res.status(500).json({ error: 'Failed to create capture source' });
  }
});

router.patch('/sources/:id', requireRole('admin', 'owner'), validate({ body: CaptureSourcePatchSchema }), async (req, res) => {
  try {
    const existing = await db.captureSource.findFirst({
      where: { id: req.params.id, workspaceId: req.workspaceId },
    });
    if (!existing) return res.status(404).json({ error: 'Capture source not found' });

    const body = req.body || {};
    const data: Record<string, unknown> = {};
    if (typeof body.label === 'string' && body.label.trim()) data.label = body.label.trim().slice(0, 80);
    if ('tag' in body) data.tag = typeof body.tag === 'string' && body.tag.trim() ? body.tag.trim().slice(0, 60) : null;
    if (typeof body.enabled === 'boolean') data.enabled = body.enabled;
    if (typeof body.createTask === 'boolean') data.createTask = body.createTask;
    if ('taskDueHours' in body) data.taskDueHours = clampTaskDueHours(body.taskDueHours);
    if (Array.isArray(body.allowedOrigins)) {
      const origins = body.allowedOrigins
        .filter((o: any) => typeof o === 'string' && /^https?:\/\/[^\s/]+$/.test(o.trim()))
        .map((o: string) => o.trim().replace(/\/$/, ''))
        .slice(0, 20);
      data.allowedOriginsJson = JSON.stringify(origins);
    }
    // Booking config
    if ('timezone' in body) {
      if (!isValidTimezone(body.timezone)) return res.status(400).json({ error: 'Invalid timezone' });
      data.timezone = body.timezone;
    }
    if ('bookingTitle' in body) data.bookingTitle = typeof body.bookingTitle === 'string' && body.bookingTitle.trim() ? body.bookingTitle.trim().slice(0, 120) : null;
    if ('bookingDescription' in body) data.bookingDescription = typeof body.bookingDescription === 'string' && body.bookingDescription.trim() ? body.bookingDescription.trim().slice(0, 500) : null;
    if (body.hours && typeof body.hours === 'object') {
      data.hoursJson = JSON.stringify(parseBookingHours(JSON.stringify(body.hours)));
    }
    if (Array.isArray(body.durations)) {
      data.durationsJson = JSON.stringify(parseBookingDurations(JSON.stringify(body.durations)));
    }
    if (typeof body.slug === 'string' && existing.kind === 'booking') {
      const slug = slugifyLabel(body.slug);
      if (!slug) return res.status(400).json({ error: 'Invalid booking slug' });
      const clash = await db.captureSource.findUnique({ where: { slug }, select: { id: true } });
      if (clash && clash.id !== existing.id) return res.status(409).json({ error: 'That booking link is already taken.' });
      data.slug = slug;
    }

    const updated = await db.captureSource.update({ where: { id: existing.id }, data });
    res.json({ source: serializeCaptureSource(updated) });
  } catch (e) {
    console.error('[Capture] update source failed:', e);
    res.status(500).json({ error: 'Failed to update capture source' });
  }
});

router.delete('/sources/:id', requireRole('admin', 'owner'), async (req, res) => {
  try {
    const existing = await db.captureSource.findFirst({
      where: { id: req.params.id, workspaceId: req.workspaceId },
    });
    if (!existing) return res.status(404).json({ error: 'Capture source not found' });
    if (existing.isDefault) {
      return res.status(400).json({ error: 'Default capture sources can be turned off, not deleted.' });
    }
    await db.captureSource.delete({ where: { id: existing.id } });
    res.json({ success: true });
  } catch (e) {
    console.error('[Capture] delete source failed:', e);
    res.status(500).json({ error: 'Failed to delete capture source' });
  }
});

// Rotate returns the plaintext secret exactly once; only its hash is stored.
router.post('/sources/:id/rotate-secret', requireRole('admin', 'owner'), async (req, res) => {
  try {
    const secret = await rotateCaptureSecret(req.workspaceId, req.params.id);
    if (!secret) return res.status(404).json({ error: 'Capture source not found' });
    res.json({ secret });
  } catch (e) {
    console.error('[Capture] rotate secret failed:', e);
    res.status(500).json({ error: 'Failed to rotate secret' });
  }
});

router.post('/sources/:id/clear-secret', requireRole('admin', 'owner'), async (req, res) => {
  try {
    const ok = await clearCaptureSecret(req.workspaceId, req.params.id);
    if (!ok) return res.status(404).json({ error: 'Capture source not found' });
    res.json({ success: true });
  } catch (e) {
    console.error('[Capture] clear secret failed:', e);
    res.status(500).json({ error: 'Failed to clear secret' });
  }
});

// Test capture: runs the real spine with a clearly-labeled test lead so the
// owner can see the contact + follow-up task land. Deduped like any capture.
router.post('/sources/:id/test', requireRole('admin', 'owner'), async (req, res) => {
  try {
    const source = await db.captureSource.findFirst({
      where: { id: req.params.id, workspaceId: req.workspaceId },
    });
    if (!source) return res.status(404).json({ error: 'Capture source not found' });
    const email = normalizeEmail(req.body?.email) || `test-lead+${source.id.slice(0, 8)}@example.com`;
    const result = await captureLead({
      workspaceId: req.workspaceId,
      source,
      kind: source.kind === 'booking' ? 'booking' : source.kind === 'qr' ? 'qr' : 'form',
      name: 'Test Lead',
      email,
      tag: 'test-capture',
      metadata: { test: true },
    });
    res.json({
      status: result.status,
      contactId: result.contact?.id ?? null,
      taskId: result.task?.id ?? null,
      message: result.status === 'duplicate'
        ? 'Already captured in the last 24 hours — no duplicate contact or task was created.'
        : 'Test lead captured. Check Contacts and your follow-up tasks.',
    });
  } catch (e) {
    console.error('[Capture] test capture failed:', e);
    res.status(500).json({ error: 'Test capture failed' });
  }
});

router.get('/analytics', async (req, res) => {
  try {
    const days = Number(req.query.days) || 30;
    res.json(await captureAnalytics(req.workspaceId, days));
  } catch (e) {
    console.error('[Capture] analytics failed:', e);
    res.status(500).json({ error: 'Failed to load capture analytics' });
  }
});

export default router;
