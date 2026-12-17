import { Router } from 'express';
import { db } from '../../infrastructure/database/client.js';

const router = Router();

// Feedback (Phase 2 Slice 3) — in-product feedback / bug / support notes,
// recorded in the submitting workspace. Optionally linked to the contact
// or company it is about (Slice 4's timeline surfaces it there). Discord
// is the community front door; items logged back from Discord by hand use
// source 'discord'. There is no Discord bot writing here.

const KINDS = ['feedback', 'bug', 'support'];
const SOURCES = ['in_app', 'discord'];
const STATUSES = ['open', 'triaged', 'done'];

router.post('/', async (req, res) => {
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
    res.status(201).json(item);
  } catch (e) {
    console.error('[Feedback create]', e);
    res.status(500).json({ error: String(e) });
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
    res.status(500).json({ error: String(e) });
  }
});

export default router;
