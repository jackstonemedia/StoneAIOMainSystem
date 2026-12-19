import { Router } from 'express';
import { db } from '../../infrastructure/database/client.js';
import { isPlatformAdmin } from '../services/billing/access.js';
import { validate } from '../middleware/validate.js';
import { captureServerError } from '../utils/sentry.js';
import { FeedbackCreateSchema, FeedbackPatchSchema } from '../schemas/write-endpoints.schema.js';
import { notifyFeedbackReceived } from '../services/notifications/producers.service.js';

const router = Router();

// Feedback (Phase 2 Slice 3) — in-product feedback / bug / support notes,
// recorded in the submitting workspace. Optionally linked to the contact
// or company it is about (Slice 4's timeline surfaces it there). Discord
// is the community front door; items logged back from Discord by hand use
// source 'discord'. There is no Discord bot writing here.

const KINDS = ['feedback', 'bug', 'support'];
const SOURCES = ['in_app', 'discord'];
const STATUSES = ['open', 'triaged', 'done'];

router.post('/', validate({ body: FeedbackCreateSchema }), async (req, res) => {
  try {
    const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
    if (!body) return res.status(400).json({ error: 'Feedback text is required' });
    const kind = req.body?.kind ?? 'feedback';
    if (!KINDS.includes(kind)) return res.status(400).json({ error: 'Invalid feedback kind' });
    const source = req.body?.source ?? 'in_app';
    if (!SOURCES.includes(source)) return res.status(400).json({ error: 'Invalid feedback source' });

    // Optional links must belong to THIS workspace — never attach another
    // workspace's contact/company.
    let contactId: string | null = null;
    if (req.body?.contactId) {
      const contact = await db.contact.findFirst({
        where: { id: req.body.contactId, workspaceId: req.workspaceId },
        select: { id: true },
      });
      if (!contact) return res.status(400).json({ error: 'Contact not found in this workspace' });
      contactId = contact.id;
    }
    let companyId: string | null = null;
    if (req.body?.companyId) {
      const company = await db.company.findFirst({
        where: { id: req.body.companyId, workspaceId: req.workspaceId },
        select: { id: true },
      });
      if (!company) return res.status(400).json({ error: 'Company not found in this workspace' });
      companyId = company.id;
    }

    const item = await db.feedbackItem.create({
      data: {
        workspaceId: req.workspaceId,
        userId: (req as any).userId,
        contactId,
        companyId,
        kind,
        body: body.slice(0, 5000),
        pageUrl: typeof req.body?.pageUrl === 'string' ? req.body.pageUrl.slice(0, 500) : null,
        status: 'open',
        source,
      },
    });
    // Notification producer (Slice F): the workspace bell hears about new
    // feedback/bugs/support notes, deep-linked to the feedback settings tab.
    void notifyFeedbackReceived(req.workspaceId!, item.id, kind, body);
    res.status(201).json(item);
  } catch (e) {
    console.error('[Feedback create]', e);
    captureServerError(e); res.status(500).json({ error: 'Internal server error' });
  }
});

router.get('/', async (req, res) => {
  try {
    const where: Record<string, unknown> = { workspaceId: req.workspaceId };
    if (typeof req.query.status === 'string' && STATUSES.includes(req.query.status)) {
      where.status = req.query.status;
    }
    if (typeof req.query.kind === 'string' && KINDS.includes(req.query.kind)) {
      where.kind = req.query.kind;
    }
    if (typeof req.query.contactId === 'string') where.contactId = req.query.contactId;
    if (typeof req.query.companyId === 'string') where.companyId = req.query.companyId;
    const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? '50'), 10) || 50, 1), 200);
    const items = await db.feedbackItem.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    res.json({ items });
  } catch (e) {
    console.error('[Feedback list]', e);
    captureServerError(e); res.status(500).json({ error: 'Internal server error' });
  }
});

// Triage (Phase 2 gap fix): status/kind can be updated in-product.
// Workspace-scoped: another workspace's item is a 404, never a leak.
router.patch('/:id', validate({ body: FeedbackPatchSchema }), async (req, res) => {
  try {
    const data: Record<string, string> = {};
    if (req.body?.status !== undefined) {
      if (!STATUSES.includes(req.body.status)) return res.status(400).json({ error: 'Invalid feedback status' });
      data.status = req.body.status;
    }
    if (req.body?.kind !== undefined) {
      if (!KINDS.includes(req.body.kind)) return res.status(400).json({ error: 'Invalid feedback kind' });
      data.kind = req.body.kind;
    }
    if (Object.keys(data).length === 0) {
      return res.status(400).json({ error: 'Nothing to update — send status and/or kind' });
    }
    const existing = await db.feedbackItem.findFirst({
      where: { id: req.params.id, workspaceId: req.workspaceId },
      select: { id: true },
    });
    if (!existing) return res.status(404).json({ error: 'Feedback item not found' });
    const item = await db.feedbackItem.update({ where: { id: existing.id }, data });
    res.json(item);
  } catch (e) {
    console.error('[Feedback update]', e);
    captureServerError(e); res.status(500).json({ error: 'Internal server error' });
  }
});

// Delete: owner/admin, or the member who created the item.
router.delete('/:id', async (req, res) => {
  try {
    const existing = await db.feedbackItem.findFirst({
      where: { id: req.params.id, workspaceId: req.workspaceId },
      select: { id: true, userId: true },
    });
    if (!existing) return res.status(404).json({ error: 'Feedback item not found' });
    const role = String((req as any).userRole || 'member').toLowerCase();
    const isCreator = existing.userId === (req as any).userId;
    if (!isCreator && role !== 'owner' && role !== 'admin') {
      return res.status(403).json({ error: 'Only the creator or a workspace owner/admin can delete feedback' });
    }
    await db.feedbackItem.delete({ where: { id: existing.id } });
    res.json({ success: true, id: existing.id });
  } catch (e) {
    console.error('[Feedback delete]', e);
    captureServerError(e); res.status(500).json({ error: 'Internal server error' });
  }
});

// Phase 6b (legal/support audit P0): operator inbox. Feedback lands in
// the submitter's workspace; without this the Stone AIO team cannot see
// support/legal requests the UI and legal pages route here.
router.get('/admin/inbox', async (req, res) => {
  try {
    if (!isPlatformAdmin((req as any).userId)) return res.status(403).json({ error: 'Platform admin only' });
    const where: Record<string, unknown> = {};
    if (typeof req.query.status === 'string' && STATUSES.includes(req.query.status)) where.status = req.query.status;
    if (typeof req.query.kind === 'string' && KINDS.includes(req.query.kind)) where.kind = req.query.kind;
    const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? '100'), 10) || 100, 1), 500);
    const items = await db.feedbackItem.findMany({ where, orderBy: { createdAt: 'desc' }, take: limit });
    const openCount = await db.feedbackItem.count({ where: { status: 'open' } });
    res.json({ items, openCount });
  } catch (e) {
    console.error('[Feedback admin inbox]', e);
    captureServerError(e); res.status(500).json({ error: 'Internal server error' });
  }
});

router.patch('/admin/inbox/:id', async (req, res) => {
  try {
    if (!isPlatformAdmin((req as any).userId)) return res.status(403).json({ error: 'Platform admin only' });
    if (!STATUSES.includes(req.body?.status)) return res.status(400).json({ error: 'Invalid feedback status' });
    const existing = await db.feedbackItem.findUnique({ where: { id: req.params.id }, select: { id: true } });
    if (!existing) return res.status(404).json({ error: 'Feedback item not found' });
    const item = await db.feedbackItem.update({ where: { id: existing.id }, data: { status: req.body.status } });
    res.json(item);
  } catch (e) {
    console.error('[Feedback admin update]', e);
    captureServerError(e); res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
