/**
 * Email Marketing Routes — Stone AIO
 *
 * All routes require the resolveWorkspace middleware (applied in server.ts).
 * workspaceId is read from req.workspaceId — NEVER from req.body or req.query.
 *
 * Route structure:
 *   Lists & Audience
 *     GET    /api/email-marketing/lists
 *     POST   /api/email-marketing/lists
 *     GET    /api/email-marketing/lists/:listId
 *     PATCH  /api/email-marketing/lists/:listId
 *     DELETE /api/email-marketing/lists/:listId
 *     GET    /api/email-marketing/lists/:listId/members
 *     POST   /api/email-marketing/lists/:listId/members
 *     DELETE /api/email-marketing/lists/:listId/members/:contactId
 *     POST   /api/email-marketing/lists/:listId/import
 *     GET    /api/email-marketing/lists/:listId/export
 *
 *   Segments
 *     GET    /api/email-marketing/segments
 *     POST   /api/email-marketing/segments
 *     PATCH  /api/email-marketing/segments/:segmentId
 *     DELETE /api/email-marketing/segments/:segmentId
 *     POST   /api/email-marketing/segments/:segmentId/preview  (count matching contacts)
 *
 *   Suppression
 *     GET    /api/email-marketing/suppression
 *     POST   /api/email-marketing/suppression
 *     DELETE /api/email-marketing/suppression/:email
 *
 *   Templates
 *     GET    /api/email-marketing/templates
 *     POST   /api/email-marketing/templates
 *     GET    /api/email-marketing/templates/:templateId
 *     PATCH  /api/email-marketing/templates/:templateId
 *     DELETE /api/email-marketing/templates/:templateId
 *
 *   Campaigns
 *     GET    /api/email-marketing/campaigns
 *     POST   /api/email-marketing/campaigns
 *     GET    /api/email-marketing/campaigns/:campaignId
 *     PATCH  /api/email-marketing/campaigns/:campaignId
 *     DELETE /api/email-marketing/campaigns/:campaignId
 *     POST   /api/email-marketing/campaigns/:campaignId/send
 *     POST   /api/email-marketing/campaigns/:campaignId/schedule
 *     POST   /api/email-marketing/campaigns/:campaignId/cancel
 *     GET    /api/email-marketing/campaigns/:campaignId/preview  (returns compiled HTML)
 *     GET    /api/email-marketing/campaigns/:campaignId/analytics
 *
 *   Unsubscribe (public — no auth)
 *     GET    /api/email-marketing/unsubscribe/:token
 *     POST   /api/email-marketing/unsubscribe/:token  (RFC 8058 one-click)
 */

import { Router, type Request, type Response } from 'express';
import {
  createEmailList, getEmailLists, getEmailList,
  updateEmailList, deleteEmailList,
  addContactToList, removeContactFromList, getListMemberships,
  importContactsCsv, exportListAsCsv,
  createSegment, getSegments, updateSegment, deleteSegment, evaluateSegment,
  getSuppressionList, addToSuppressionList, removeFromSuppressionList,
  unsubscribeByEmail,
} from '../services/email-marketing/audience.service.js';
import {
  createTemplate, getTemplates, getTemplate, updateTemplate, deleteTemplate,
  createCampaign, getCampaigns, getCampaign, updateCampaign, deleteCampaign,
  sendCampaign, scheduleCampaign, cancelCampaign, selectABTestWinner,
  previewCampaignHtml, getCampaignAnalytics, processScheduledCampaigns,
} from '../services/email-marketing/campaigns.service.js';
import {
  getCampaignSequenceOverview,
  markContactReplied,
  processDripSequences,
} from '../services/email-marketing/sequence-scheduler.service.js';
import { processDueSequenceSteps } from '../services/email-marketing/sequence-runner.service.js';
import { processDueReactions } from '../services/email-marketing/reaction-engine.service.js';
import { processDueAbWinners, processHealthAutoPause } from '../services/email-marketing/ab-test.service.js';
import { processColdDrip } from '../services/email-marketing/cold-outreach.service.js';
import {
  createSendingDomain,
  getSendingDomains,
  verifySendingDomain,
  deleteSendingDomain,
} from '../services/email-marketing/sending-domain.service.js';
import emailCopilotRouter from './email-copilot.routes.js';
import createWithAiRouter from './create-with-ai.routes.js';

// Background runner: check for due scheduled campaigns & drip sequence follow-ups
setInterval(() => {
  processScheduledCampaigns().catch(err => console.error('[ScheduledCampaigns] Background runner error:', err));
  processDripSequences().catch(err => console.error('[SequenceScheduler] Background runner error:', err));
  // M5: reactions FIRST (they own pending sends + windows), then sequences
  // (which skip reaction-pending states) — same 30s tick, own try/catch.
  processDueReactions().catch(err => console.error('[ReactionEngine] Background runner error:', err));
  processDueSequenceSteps().catch(err => console.error('[SequenceRunner] Background runner error:', err));
  // M6: A/B winner rollout + health auto-pause (own try/catch each; the
  // winner tick skips PAUSED campaigns, so auto-pause stops rollouts too).
  processDueAbWinners().catch(err => console.error('[ABWinner] Background runner error:', err));
  processHealthAutoPause().catch(err => console.error('[HealthAutoPause] Background runner error:', err));
  // M7: cold drip (ramp cap + window + exit re-check; own try/catch).
  processColdDrip().catch(err => console.error('[ColdDrip] Background runner error:', err));
}, 30_000);

import { ConsentSource } from '@prisma/client';
import {
  verifyUnsubscribeToken,
  verifyClickTrackingSignature,
  isSafeRedirectUrl,
} from '../lib/crypto-tokens.js';
import { env } from '../../infrastructure/config/env.js';
import { requirePlan, assertPlan } from '../middleware/plan-guard.js';
import { validate } from '../middleware/validate.js';
import { captureServerError } from '../utils/sentry.js';
import {
  AutomationCreateSchema, AutomationEnrollBulkSchema, AutomationEnrollSchema,
  CampaignCreateSchema, CampaignScheduleSchema, CampaignSelectWinnerSchema,
  CampaignSendTestSchema, ListCreateSchema, ListImportSchema, SegmentCreateSchema,
  SuppressionAddSchema, TemplateCreateSchema,
} from '../schemas/write-endpoints.schema.js';
import { EMAIL_AND_AUTOMATION_PLAN } from '../services/billing/plans.js';
import { recomputeLeadScore } from '../services/crm.service.js';

const router = Router();

// Mount AI Campaign Copilot
router.use('/ai-copilot', emailCopilotRouter);

// Mount Create with AI (Business Profile, Writing Samples, Website Prefill)
router.use('/create-with-ai', createWithAiRouter);

// ── Helper ────────────────────────────────────────────────────────────────────

function getWid(req: Request): string {
  const wid = (req as any).workspaceId as string;
  if (!wid) throw new Error('workspaceId not resolved — resolveWorkspace middleware missing');
  return wid;
}

function asyncHandler(fn: (req: Request, res: Response) => Promise<void>) {
  return (req: Request, res: Response) => {
    fn(req, res).catch((err: Error) => {
      console.error('[EmailMarketing] Route error:', err.message);
      // Unified Slice H: local catch used to bypass Sentry entirely.
      captureServerError(err, { method: req.method, path: req.path });
      res.status(500).json({ error: err.message || 'Internal server error' });
    });
  };
}

// ── Lists ─────────────────────────────────────────────────────────────────────

router.get('/lists', asyncHandler(async (req, res) => {
  const lists = await getEmailLists(getWid(req));
  res.json(lists);
}));

router.post('/lists', validate({ body: ListCreateSchema }), asyncHandler(async (req, res) => {
  const { name, doubleOptIn } = req.body;
  if (!name) { res.status(400).json({ error: 'name is required' }); return; }
  const list = await createEmailList(getWid(req), name, doubleOptIn ?? false);
  res.status(201).json(list);
}));

router.get('/lists/:listId', asyncHandler(async (req, res) => {
  const list = await getEmailList(getWid(req), req.params.listId);
  if (!list) { res.status(404).json({ error: 'List not found' }); return; }
  res.json(list);
}));

router.patch('/lists/:listId', asyncHandler(async (req, res) => {
  const { name, doubleOptIn } = req.body;
  await updateEmailList(getWid(req), req.params.listId, { name, doubleOptIn });
  res.json({ ok: true });
}));

router.delete('/lists/:listId', asyncHandler(async (req, res) => {
  await deleteEmailList(getWid(req), req.params.listId);
  res.json({ ok: true });
}));

// ── List members ──────────────────────────────────────────────────────────────

router.get('/lists/:listId/members', asyncHandler(async (req, res) => {
  const page = parseInt(String(req.query.page ?? '1'), 10);
  const pageSize = parseInt(String(req.query.pageSize ?? '50'), 10);
  const result = await getListMemberships(getWid(req), req.params.listId, page, pageSize);
  res.json(result);
}));

router.post('/lists/:listId/members', asyncHandler(async (req, res) => {
  const { contactId, consentSource } = req.body;
  if (!contactId) { res.status(400).json({ error: 'contactId is required' }); return; }
  const source: ConsentSource = (consentSource as ConsentSource) || ConsentSource.MANUAL_ADD;
  const membership = await addContactToList(getWid(req), contactId, req.params.listId, source);
  res.status(201).json(membership);
}));

router.delete('/lists/:listId/members/:contactId', asyncHandler(async (req, res) => {
  await removeContactFromList(getWid(req), req.params.contactId, req.params.listId);
  res.json({ ok: true });
}));

// ── CSV import/export ─────────────────────────────────────────────────────────

router.post('/lists/:listId/import', validate({ body: ListImportSchema }), asyncHandler(async (req, res) => {
  const { rows } = req.body;
  if (!Array.isArray(rows)) { res.status(400).json({ error: 'rows must be an array' }); return; }
  const result = await importContactsCsv(getWid(req), req.params.listId, rows);
  res.json(result);
}));

router.get('/lists/:listId/export', asyncHandler(async (req, res) => {
  const csv = await exportListAsCsv(getWid(req), req.params.listId);
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="list-${req.params.listId}.csv"`);
  res.send(csv);
}));

// ── Segments ──────────────────────────────────────────────────────────────────

router.get('/segments', asyncHandler(async (req, res) => {
  res.json(await getSegments(getWid(req)));
}));

router.post('/segments', validate({ body: SegmentCreateSchema }), asyncHandler(async (req, res) => {
  const { name, filterDefinition } = req.body;
  if (!name || !filterDefinition) { res.status(400).json({ error: 'name and filterDefinition are required' }); return; }
  res.status(201).json(await createSegment(getWid(req), name, filterDefinition));
}));

router.patch('/segments/:segmentId', asyncHandler(async (req, res) => {
  const { name, filterDefinition } = req.body;
  await updateSegment(getWid(req), req.params.segmentId, { name, filterDefinition });
  res.json({ ok: true });
}));

router.delete('/segments/:segmentId', asyncHandler(async (req, res) => {
  await deleteSegment(getWid(req), req.params.segmentId);
  res.json({ ok: true });
}));

router.post('/segments/:segmentId/preview', asyncHandler(async (req, res) => {
  const { filterDefinition } = req.body;
  const contactIds = await evaluateSegment(getWid(req), filterDefinition);
  res.json({ count: contactIds.length });
}));

// ── Suppression ───────────────────────────────────────────────────────────────

router.get('/suppression', asyncHandler(async (req, res) => {
  const page = parseInt(String(req.query.page ?? '1'), 10);
  const pageSize = parseInt(String(req.query.pageSize ?? '50'), 10);
  const q = typeof req.query.q === 'string' ? req.query.q : undefined;
  res.json(await getSuppressionList(getWid(req), page, pageSize, q));
}));

router.post('/suppression', validate({ body: SuppressionAddSchema }), asyncHandler(async (req, res) => {
  const { email, reason } = req.body;
  if (!email) { res.status(400).json({ error: 'email is required' }); return; }
  const entry = await addToSuppressionList(getWid(req), email, reason || 'manual');
  res.status(201).json(entry);
}));

router.delete('/suppression/:email', asyncHandler(async (req, res) => {
  await removeFromSuppressionList(getWid(req), req.params.email);
  res.json({ ok: true });
}));

// ── Templates ─────────────────────────────────────────────────────────────────

router.get('/templates', asyncHandler(async (req, res) => {
  res.json(await getTemplates(getWid(req)));
}));

router.post('/templates', validate({ body: TemplateCreateSchema }), asyncHandler(async (req, res) => {
  const { name, blockJson } = req.body;
  if (!name || !blockJson) { res.status(400).json({ error: 'name and blockJson are required' }); return; }
  res.status(201).json(await createTemplate(getWid(req), name, blockJson));
}));

router.get('/templates/:templateId', asyncHandler(async (req, res) => {
  const t = await getTemplate(getWid(req), req.params.templateId);
  if (!t) { res.status(404).json({ error: 'Template not found' }); return; }
  res.json(t);
}));

router.patch('/templates/:templateId', asyncHandler(async (req, res) => {
  const { name, blockJson } = req.body;
  await updateTemplate(getWid(req), req.params.templateId, { name, blockJson });
  res.json({ ok: true });
}));

router.delete('/templates/:templateId', asyncHandler(async (req, res) => {
  await deleteTemplate(getWid(req), req.params.templateId);
  res.json({ ok: true });
}));

// ── Campaigns ─────────────────────────────────────────────────────────────────

router.get('/campaigns', asyncHandler(async (req, res) => {
  res.json(await getCampaigns(getWid(req)));
}));

router.post('/campaigns', validate({ body: CampaignCreateSchema }), asyncHandler(async (req, res) => {
  const { name, subject, blockJson, listId, segmentId, smartListId, scheduledAtUtc, abTestConfig } = req.body;
  if (!name || !subject || !blockJson) {
    res.status(400).json({ error: 'name, subject, and blockJson are required' }); return;
  }
  const campaign = await createCampaign(getWid(req), {
    name, subject, blockJson,
    listId: listId || null,
    segmentId: segmentId || null,
    smartListId: smartListId || null,
    scheduledAtUtc: scheduledAtUtc ? new Date(scheduledAtUtc) : null,
    abTestConfig: abTestConfig || null,
  });
  res.status(201).json(campaign);
}));

router.get('/campaigns/:campaignId', asyncHandler(async (req, res) => {
  const campaign = await getCampaign(getWid(req), req.params.campaignId);
  if (!campaign) { res.status(404).json({ error: 'Campaign not found' }); return; }
  res.json(campaign);
}));

router.patch('/campaigns/:campaignId', asyncHandler(async (req, res) => {
  const { name, subject, blockJson, listId, segmentId, smartListId, scheduledAtUtc, abTestConfig } = req.body;
  await updateCampaign(getWid(req), req.params.campaignId, {
    name, subject, blockJson,
    listId: listId !== undefined ? listId : undefined,
    segmentId: segmentId !== undefined ? segmentId : undefined,
    smartListId: smartListId !== undefined ? smartListId : undefined,
    scheduledAtUtc: scheduledAtUtc !== undefined ? new Date(scheduledAtUtc) : undefined,
    abTestConfig: abTestConfig !== undefined ? abTestConfig : undefined,
  });
  res.json({ ok: true });
}));

// ── Smart List Integration ───────────────────────────────────────────────────

router.post('/smart-lists/:smartListId/sync', asyncHandler(async (req, res) => {
  const { smartListId } = req.params;
  const workspaceId = getWid(req);
  const { getSmartListContacts } = await import('../services/crm.service.js');
  const { createEmailList, addContactToList } = await import('../services/email-marketing/audience.service.js');

  const contactsRes = await getSmartListContacts(smartListId, workspaceId, 1, 100000);
  if (!contactsRes || !contactsRes.contacts) {
    res.status(404).json({ error: 'Smart List not found or empty' });
    return;
  }

  const { db } = await import('../../infrastructure/database/client.js');
  const smartList = await db.smartList.findFirst({ where: { id: smartListId, workspaceId } });
  const listName = smartList ? `Smart List: ${smartList.name}` : `Smart List ${smartListId}`;
  const list = await createEmailList(workspaceId, listName, false);

  let synced = 0;
  for (const c of contactsRes.contacts) {
    if (c.email) {
      await addContactToList(workspaceId, c.id, list.id, 'MANUAL_ADD' as any);
      synced++;
    }
  }

  res.json({ success: true, listId: list.id, listName: list.name, syncedCount: synced });
}));

router.delete('/campaigns/:campaignId', asyncHandler(async (req, res) => {
  await deleteCampaign(getWid(req), req.params.campaignId);
  res.json({ ok: true });
}));

router.get('/outreach/capacity', asyncHandler(async (req, res) => {
  const { getWorkspaceOutreachCapacity } = await import('../services/email-marketing/mailbox-pool.service.js');
  res.json(await getWorkspaceOutreachCapacity(getWid(req)));
}));

router.get('/campaigns/:campaignId/outreach-plan', asyncHandler(async (req, res) => {
  const { getCampaignOutreachPlan } = await import('../services/email-marketing/campaigns.service.js');
  res.json(await getCampaignOutreachPlan(getWid(req), req.params.campaignId));
}));

router.post('/campaigns/:campaignId/send', asyncHandler(async (req, res) => {
  const result = await sendCampaign(getWid(req), req.params.campaignId);
  res.json(result);
}));

router.post('/campaigns/:campaignId/schedule', validate({ body: CampaignScheduleSchema }), asyncHandler(async (req, res) => {
  const { scheduledAtUtc } = req.body;
  if (!scheduledAtUtc) { res.status(400).json({ error: 'scheduledAtUtc is required' }); return; }
  const result = await scheduleCampaign(getWid(req), req.params.campaignId, new Date(scheduledAtUtc));
  res.json({ ok: true, recipientCount: result.recipientCount });
}));

router.post('/campaigns/:campaignId/cancel', asyncHandler(async (req, res) => {
  await cancelCampaign(getWid(req), req.params.campaignId);
  res.json({ ok: true });
}));

router.get('/campaigns/:campaignId/preview', asyncHandler(async (req, res) => {
  const variant = (req.query.variant as 'A' | 'B') || 'A';
  const html = await previewCampaignHtml(getWid(req), req.params.campaignId, variant);
  res.setHeader('Content-Type', 'text/html');
  res.send(html);
}));

router.post('/campaigns/:campaignId/select-winner', validate({ body: CampaignSelectWinnerSchema }), asyncHandler(async (req, res) => {
  const { winnerVariant } = req.body;
  if (!winnerVariant || (winnerVariant !== 'A' && winnerVariant !== 'B')) {
    res.status(400).json({ error: 'winnerVariant must be "A" or "B"' });
    return;
  }
  const result = await selectABTestWinner(getWid(req), req.params.campaignId, winnerVariant, true);
  res.json(result);
}));

router.post('/campaigns/:campaignId/send-test', validate({ body: CampaignSendTestSchema }), asyncHandler(async (req, res) => {
  const { email, subject, html, fromName } = req.body;
  if (!email) { res.status(400).json({ error: 'Recipient email is required' }); return; }
  const workspaceId = getWid(req);

  // Item 1.7: test emails require + carry the business postal address.
  // Item 1.8: placeholders resolve here too, so a literal
  // {{contact.first_name | fallback:"there"}} never reaches the inbox.
  // Phase 0 honest test send: subject sent exactly as written (no [TEST]
  // mangling), footer appended only once, no invented from-name, and NO
  // simulated success — without a usable Gmail mailbox nothing is sent
  // and the error says so. Test sends count against the mailbox's Stone
  // daily cap (default 40/day) like any other send.
  const { getWorkspaceMailingAddress, appendMailingAddressFooterHtml, MissingMailingAddressError } =
    await import('../services/email-marketing/mailing-address.js');
  const mailingAddress = await getWorkspaceMailingAddress(workspaceId);
  if (!mailingAddress) {
    const err = new MissingMailingAddressError();
    res.status(400).json({ error: err.message, code: err.code, settingsPath: err.settingsPath });
    return;
  }
  const { replaceEmailPlaceholders } = await import('../services/email-marketing/mjml-compiler.service.js');
  const testCtx = { contact: { first_name: null, last_name: null, email } };
  const resolvedSubject = replaceEmailPlaceholders(subject || 'Campaign Preview', testCtx);
  const resolvedBody = replaceEmailPlaceholders(html || '', testCtx);
  const resolvedHtml = resolvedBody.includes(mailingAddress)
    ? resolvedBody
    : appendMailingAddressFooterHtml(resolvedBody, mailingAddress);

  const { selectNextMailbox, getWorkspaceOutreachCapacity, recordSendSuccess, recordSendAuthError } =
    await import('../services/email-marketing/mailbox-pool.service.js');
  const mailbox = await selectNextMailbox(workspaceId);
  if (!mailbox) {
    const capacity = await getWorkspaceOutreachCapacity(workspaceId).catch(() => null);
    const error = capacity && capacity.activeMailboxes > 0
      ? `Test email not sent: every connected Gmail inbox has reached its Stone daily cap (default ${capacity.defaultDailySendLimit}/day per inbox) or is paused. It will be available again tomorrow, or raise the cap in Settings → Email Outreach.`
      : 'Test email not sent: no Gmail inbox is connected. Connect one in Settings → Channels, then send the test again.';
    res.status(400).json({ error, code: 'NO_GMAIL_MAILBOX' });
    return;
  }

  const { sendGmailMessage } = await import('../services/channels/gmail.service.js');
  const plainText = resolvedHtml.replace(/<[^>]*>?/gm, '').trim();
  try {
    await sendGmailMessage(
      mailbox.id,
      email,
      resolvedSubject,
      plainText,
      undefined,
      resolvedHtml,
      fromName || undefined
    );
  } catch (err: any) {
    await recordSendAuthError(mailbox.id, err?.message || String(err)).catch(() => {});
    throw err;
  }
  await recordSendSuccess(mailbox.id).catch(() => {});
  res.json({
    ok: true,
    sentTo: email,
    sentFrom: mailbox.email,
    dailySendLimit: mailbox.dailySendLimit,
    sentTodayCount: mailbox.sentTodayCount + 1,
    remainingToday: Math.max(0, mailbox.remaining - 1),
  });
}));

router.get('/campaigns/:campaignId/analytics', asyncHandler(async (req, res) => {
  res.json(await getCampaignAnalytics(getWid(req), req.params.campaignId));
}));

router.get('/campaigns/:campaignId/sequence-overview', asyncHandler(async (req, res) => {
  res.json(await getCampaignSequenceOverview(getWid(req), req.params.campaignId));
}));

router.post('/campaigns/:campaignId/recipients/:contactId/reply', asyncHandler(async (req, res) => {
  res.json(await markContactReplied(getWid(req), req.params.campaignId, req.params.contactId));
}));

// ── Automations ───────────────────────────────────────────────────────────────

router.get('/automations', asyncHandler(async (req, res) => {
  const { db } = await import('../../infrastructure/database/client.js');
  const { automationCounts } = await import('../services/email-marketing/recipes.js');
  const automations = await db.automation.findMany({
    where: { workspaceId: getWid(req) },
    orderBy: { updatedAt: 'desc' },
    include: { _count: { select: { enrollments: true } } },
  });
  // Honest counts (Phase 2 Slice 2): active = still in the automation,
  // completed = finished/goal-met, errored = stopped on a step error.
  const counts = await automationCounts(getWid(req));
  res.json(automations.map((a: any) => ({
    ...a,
    activeCount: counts.get(a.id)?.active ?? 0,
    completedCount: counts.get(a.id)?.completed ?? 0,
    erroredCount: counts.get(a.id)?.errored ?? 0,
  })));
}));

// ── Recipes (Phase 2 Slice 2) ────────────────────────────────────────────────
// Catalog + installed state + plan/mailbox preflight. Reads stay open;
// activation is plan-gated in the service preflight (plain-words reasons).
router.get('/recipes', asyncHandler(async (req, res) => {
  const { listRecipes } = await import('../services/email-marketing/recipes.js');
  const { isPlatformAdmin } = await import('../services/billing/access.js');
  // Item 1.2: internal (beta) recipe is platform-admin only.
  res.json(await listRecipes(getWid(req), { isPlatformAdmin: isPlatformAdmin((req as any).userId) }));
}));

router.post('/recipes/:recipeKey/preview', asyncHandler(async (req, res) => {
  const { previewRecipe } = await import('../services/email-marketing/recipes.js');
  const { isPlatformAdmin } = await import('../services/billing/access.js');
  try {
    res.json({ previews: previewRecipe(req.params.recipeKey, (req.body?.config ?? {}) as Record<string, string>, { isPlatformAdmin: isPlatformAdmin((req as any).userId) }) });
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Recipe not found.' });
  }
}));

router.post('/recipes/:recipeKey/activate', asyncHandler(async (req, res) => {
  const { activateRecipe, RecipePreflightError } = await import('../services/email-marketing/recipes.js');
  const { isPlatformAdmin } = await import('../services/billing/access.js');
  try {
    const result = await activateRecipe(getWid(req), req.params.recipeKey, (req.body?.config ?? {}) as Record<string, string>, { isPlatformAdmin: isPlatformAdmin((req as any).userId) });
    res.status(result.alreadyInstalled ? 200 : 201).json(result);
  } catch (err) {
    if (err instanceof RecipePreflightError) {
      res.status(400).json({ error: err.message, reasons: err.reasons });
      return;
    }
    const message = err instanceof Error ? err.message : 'Activation failed.';
    res.status(/not found/i.test(message) ? 404 : 400).json({ error: message });
  }
}));

router.post('/automations', requirePlan(EMAIL_AND_AUTOMATION_PLAN), validate({ body: AutomationCreateSchema }), asyncHandler(async (req, res) => {
  const { name, triggerType, triggerConfig, canvasJson, reentryAllowed, reentryCooldownDays, status } = req.body;
  if (!name || !triggerType) { res.status(400).json({ error: 'name and triggerType are required' }); return; }
  // Trigger honesty (Unified Slice B): only triggers with a real firing
  // path can be created. LIST_JOINED / API_EVENT remain DB enum values for
  // compatibility but nothing emits them — creating one would build an
  // automation that can never run.
  const FIREABLE_TRIGGER_TYPES = [
    'CONTACT_CREATED', 'TAG_ADDED', 'TAG_REMOVED', 'FORM_SUBMITTED',
    'DEAL_STAGE_CHANGED', 'CUSTOM_FIELD_CHANGED', 'DATE_BASED',
    'EMAIL_OPENED', 'EMAIL_LINK_CLICKED', 'MANUAL_ENROLLMENT',
    'APPOINTMENT_REMINDER', 'APPOINTMENT_NO_SHOW', 'APPOINTMENT_BOOKED',
    'APPOINTMENT_CANCELLED', 'DEAL_WON', 'DEAL_LOST', 'TASK_CREATED',
    'TASK_COMPLETED', 'CONVERSATION_REPLY',
  ];
  if (!FIREABLE_TRIGGER_TYPES.includes(triggerType)) {
    res.status(400).json({ error: `Trigger ${String(triggerType)} cannot fire in Stone AIO today, so it cannot be used. Pick a trigger from the builder list.` });
    return;
  }
  const { db } = await import('../../infrastructure/database/client.js');
  const automation = await db.automation.create({
    data: {
      workspaceId: getWid(req),
      name,
      triggerType,
      triggerConfig: triggerConfig || {},
      canvasJson: canvasJson || { nodes: [], edges: [] },
      reentryAllowed: reentryAllowed ?? false,
      reentryCooldownDays: reentryCooldownDays ?? 0,
      status: status || 'DRAFT',
    },
  });
  res.status(201).json(automation);
}));

router.get('/automations/:automationId', asyncHandler(async (req, res) => {
  const { db } = await import('../../infrastructure/database/client.js');
  const automation = await db.automation.findFirst({ where: { id: req.params.automationId, workspaceId: getWid(req) } });
  if (!automation) { res.status(404).json({ error: 'Automation not found' }); return; }
  res.json(automation);
}));

router.patch('/automations/:automationId', asyncHandler(async (req, res) => {
  const { name, triggerConfig, canvasJson, status, reentryAllowed, reentryCooldownDays } = req.body;
  if (status !== undefined && !['DRAFT', 'ACTIVE', 'PAUSED', 'ARCHIVED'].includes(status)) {
    res.status(400).json({ error: `Unknown automation status: ${String(status)}` });
    return;
  }
  // Activating is plan-gated (Phase 2 Slice 2); pausing/editing never is —
  // a downgraded workspace can always stop its automations.
  if (status === 'ACTIVE') {
    try {
      await assertPlan(getWid(req), EMAIL_AND_AUTOMATION_PLAN);
    } catch (err) {
      res.status(403).json({ error: err instanceof Error ? err.message.replace(' (PLAN_REQUIRED)', '') : 'Plan required.', code: 'PLAN_REQUIRED', requiredPlan: EMAIL_AND_AUTOMATION_PLAN });
      return;
    }
  }
  const { db } = await import('../../infrastructure/database/client.js');
  await db.automation.updateMany({
    where: { id: req.params.automationId, workspaceId: getWid(req) },
    data: {
      ...(name !== undefined ? { name } : {}),
      ...(triggerConfig !== undefined ? { triggerConfig } : {}),
      ...(canvasJson !== undefined ? { canvasJson } : {}),
      ...(status !== undefined ? { status } : {}),
      ...(reentryAllowed !== undefined ? { reentryAllowed } : {}),
      ...(reentryCooldownDays !== undefined ? { reentryCooldownDays } : {}),
    },
  });
  res.json({ ok: true });
}));

router.delete('/automations/:automationId', asyncHandler(async (req, res) => {
  const { db } = await import('../../infrastructure/database/client.js');
  await db.automation.deleteMany({ where: { id: req.params.automationId, workspaceId: getWid(req) } });
  res.json({ ok: true });
}));

// Slice 1c: manual enrollment — the "Enroll" button in AutomationsList.
// Only MANUAL_ENROLLMENT automations accept it; the service throws a
// plain-words error otherwise (surfaced as 400 here).
router.post('/automations/:automationId/enroll', requirePlan(EMAIL_AND_AUTOMATION_PLAN), validate({ body: AutomationEnrollSchema }), asyncHandler(async (req, res) => {
  const { contactId } = req.body as { contactId?: unknown };
  if (typeof contactId !== 'string' || !contactId.trim()) {
    res.status(400).json({ error: 'contactId is required.' });
    return;
  }
  const { enrollContactManually } = await import(
    '../services/email-marketing/automation-runner.service.js'
  );
  try {
    const enrollment = await enrollContactManually(getWid(req), req.params.automationId, contactId.trim());
    if (!enrollment) {
      res.json({ ok: true, enrolled: false, reason: 'Contact is already active in this automation, or already ran it and re-entry is off.' });
      return;
    }
    res.json({ ok: true, enrolled: true, enrollmentId: enrollment.id });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Enrollment failed.';
    const status = /not found/i.test(message) ? 404 : 400;
    res.status(status).json({ error: message });
  }
}));

// Phase 2 Slice 2: bulk enroll (by contactIds or tag, capped, per-contact results).
router.post('/automations/:automationId/enroll-bulk', requirePlan(EMAIL_AND_AUTOMATION_PLAN), validate({ body: AutomationEnrollBulkSchema }), asyncHandler(async (req, res) => {
  const { bulkEnroll } = await import('../services/email-marketing/recipes.js');
  try {
    res.json(await bulkEnroll(getWid(req), req.params.automationId, {
      contactIds: Array.isArray(req.body?.contactIds) ? req.body.contactIds : undefined,
      tag: typeof req.body?.tag === 'string' ? req.body.tag : undefined,
    }));
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Bulk enrollment failed.';
    res.status(/not found/i.test(message) ? 404 : 400).json({ error: message });
  }
}));

// Phase 2 Slice 2: enrollments list with honest counts + lastError visibility.
router.get('/automations/:automationId/enrollments', asyncHandler(async (req, res) => {
  const { listEnrollments } = await import('../services/email-marketing/recipes.js');
  const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
  const pageSize = Math.min(200, Math.max(1, parseInt(String(req.query.pageSize ?? '50'), 10) || 50));
  try {
    res.json(await listEnrollments(getWid(req), req.params.automationId, page, pageSize));
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Automation not found.' });
  }
}));

// Unified Slice B: retry an enrollment parked on a step error. Re-runs the
// failing step only; a waiting/exited/healthy enrollment is a plain 400.
router.post('/automations/:automationId/enrollments/:enrollmentId/retry', requirePlan(EMAIL_AND_AUTOMATION_PLAN), asyncHandler(async (req, res) => {
  const { retryEnrollment } = await import('../services/email-marketing/automation-runner.service.js');
  try {
    res.json({ ok: true, enrollment: await retryEnrollment(getWid(req), req.params.automationId, req.params.enrollmentId) });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Retry failed.';
    res.status(/not found/i.test(message) ? 404 : 400).json({ error: message });
  }
}));

// Phase 2 Slice 2: preview email steps with sample data. Renders only — no send.
router.get('/automations/:automationId/preview', asyncHandler(async (req, res) => {
  const { previewAutomation } = await import('../services/email-marketing/recipes.js');
  try {
    res.json(await previewAutomation(getWid(req), req.params.automationId));
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Automation not found.' });
  }
}));

// Phase 2 Slice 2: send a labeled test to the requester's own mailbox inbox.
router.post('/automations/:automationId/send-test', requirePlan(EMAIL_AND_AUTOMATION_PLAN), asyncHandler(async (req, res) => {
  const { sendAutomationTestToMe } = await import('../services/email-marketing/recipes.js');
  try {
    res.json({ ok: true, ...(await sendAutomationTestToMe(getWid(req), req.params.automationId)) });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Test send failed.';
    res.status(/not found/i.test(message) ? 404 : 400).json({ error: message });
  }
}));

// ── Open & Click Tracking (public routes — no resolveWorkspace) ─────────────
// Registered in server.ts before resolveWorkspace middleware so recipient clicks/opens
// are tracked immediately without requiring authentication.

export async function handleTrackClick(req: Request, res: Response): Promise<void> {
  const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
  const targetUrl = rawUrl ? decodeURIComponent(rawUrl) : '';
  let workspaceId = typeof req.query.w === 'string' ? req.query.w : '';
  const contactId = typeof req.query.c === 'string' ? req.query.c : '';
  const campaignId = typeof req.query.cmp === 'string' && req.query.cmp ? req.query.cmp : null;
  const automationEnrollmentId = typeof req.query.ae === 'string' && req.query.ae ? req.query.ae : null;
  const sig = typeof req.query.sig === 'string' ? req.query.sig : '';
  const token = typeof req.query.t === 'string' ? req.query.t : '';

  // Signed tracking tokens (spec §20): when a token is present it must
  // verify against the claimed campaign, contact and destination. A failed
  // token records nothing and redirects home — a forged click must neither
  // pollute analytics nor turn this endpoint into an open redirect.
  // Links without a token keep the legacy behavior (the pre-existing flow
  // sends tokenless links); signing for that flow is a follow-up, and
  // tokenless forgery for already-delivered legacy links remains possible.
  if (token) {
    const { verifyTrackingToken } = await import('../services/email-marketing/fact-validator.js');
    if (!campaignId || !contactId || !targetUrl || !verifyTrackingToken(token, campaignId, contactId, targetUrl)) {
      res.writeHead(302, {
        Location: '/',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      });
      res.end();
      return;
    }
  }

  // 1. Destination URL syntax & protocol validation
  if (!targetUrl || !isSafeRedirectUrl(targetUrl)) {
    res.status(400).json({ error: 'Invalid redirect destination' });
    return;
  }

  // 2. Open redirect defense:
  // External URLs must carry a valid HMAC signature matching the send context,
  // or match the configured application domain.
  const isRelative = targetUrl.startsWith('/') && !targetUrl.startsWith('//');
  let isAllowed = isRelative;

  if (!isAllowed) {
    if (token) {
      isAllowed = true;
    } else if (sig && workspaceId && contactId) {
      isAllowed = verifyClickTrackingSignature({ url: targetUrl, workspaceId, contactId }, sig);
    }
    if (!isAllowed) {
      const appUrl = env.PUBLIC_APP_URL || env.VITE_APP_URL;
      let appHost: string | null = null;
      try {
        if (appUrl) appHost = new URL(appUrl).hostname;
      } catch {
        // ignore
      }
      const allowedHosts = appHost ? [appHost, 'localhost'] : ['localhost'];
      isAllowed = isSafeRedirectUrl(targetUrl, allowedHosts);
    }

    if (!isAllowed) {
      res.status(400).json({ error: 'Untrusted or unsigned redirect URL' });
      return;
    }
  }

  const safeUrl = targetUrl;

  try {
    const { db } = await import('../../infrastructure/database/client.js');
    const { EmailEventType } = await import('@prisma/client');

    // Auto-resolve workspaceId if missing
    if (!workspaceId) {
      if (campaignId) {
        const cmp = await db.campaign.findFirst({ where: { id: campaignId }, select: { workspaceId: true } });
        if (cmp) workspaceId = cmp.workspaceId;
      }
      if (!workspaceId && contactId) {
        const ct = await db.contact.findFirst({ where: { id: contactId }, select: { workspaceId: true } });
        if (ct) workspaceId = ct.workspaceId;
      }
    }

    // Workspace isolation: the claimed workspace, contact, campaign and
    // enrollment must all agree. A mismatched (forged legacy) link
    // records nothing — no cross-workspace events or triggers — while
    // the recipient still gets the redirect/pixel below.
    if (workspaceId && contactId) {
      const [ownContact, ownCampaign, ownEnrollment] = await Promise.all([
        db.contact.findFirst({ where: { id: contactId, workspaceId }, select: { id: true } }),
        campaignId
          ? db.campaign.findFirst({ where: { id: campaignId, workspaceId }, select: { id: true } })
          : Promise.resolve(true),
        automationEnrollmentId
          ? db.automationEnrollment.findFirst({
              where: { id: automationEnrollmentId, workspaceId, contactId },
              select: { id: true },
            })
          : Promise.resolve(true),
      ]);
      if (!ownContact || !ownCampaign || !ownEnrollment) {
        workspaceId = '';
      }
    }

    if (workspaceId && contactId) {
      // 1. Record EmailEvent — with M3 bot filtering (spec §18): clicks ≤10s
      // after delivery, or matching known scanner user agents, are recorded
      // with is_bot_suspected and never counted as real clicks.
      let deliveredAt: Date | null = null;
      if (campaignId) {
        const recipient = await db.campaignRecipient.findFirst({
          where: { campaignId, contactId },
          select: { sentAt: true },
        });
        deliveredAt = recipient?.sentAt || null;
        if (!deliveredAt) {
          const sent = await db.emailEvent.findFirst({
            where: { campaignId, contactId, eventType: EmailEventType.SENT },
            orderBy: { occurredAt: 'asc' },
            select: { occurredAt: true },
          });
          deliveredAt = sent?.occurredAt || null;
        }
      }
      const userAgent = req.headers['user-agent'] || null;
      const { isBotClick, decodeTrackingTokenEmailId } = await import('../services/email-marketing/fact-validator.js');
      const botSuspected = isBotClick(deliveredAt, new Date(), userAgent);
      // M5: per-email click attribution for reaction rules. Signed tokens
      // carry the CampaignEmail id; tokenless worker links (Email 1) carry
      // none and fall back to utm_content / order-1 attribution in the
      // reaction engine.
      const tokenEmailId = token ? decodeTrackingTokenEmailId(token, campaignId || '', contactId, targetUrl) : null;
      await db.emailEvent.create({
        data: {
          workspaceId,
          contactId,
          campaignId,
          automationEnrollmentId,
          eventType: EmailEventType.CLICKED,
          linkUrl: safeUrl,
          isBotSuspected: botSuspected,
          metadata: { userAgent, botSuspected, emailId: tokenEmailId },
        } as any,
      });

      // 2. Update contact lastEmailClickedAt
      await db.contact.updateMany({
        where: { id: contactId, workspaceId },
        data: {
          lastEmailClickedAt: new Date(),
        },
      });

      // Lead scoring (item 7): a real (non-bot) click is an engagement
      // signal; a bot click is recorded but never counts. Fire-and-forget.
      if (workspaceId && contactId) recomputeLeadScore(contactId, workspaceId).catch(() => {});

      // 3. Record contact event for CRM timeline
      try {
        await db.contactEvent.create({
          data: {
            contactId,
            type: 'email',
            title: `Clicked link in email: ${safeUrl}`,
            content: `Recipient clicked: ${safeUrl}`,
            metadataJson: JSON.stringify({ campaignId, linkUrl: safeUrl }),
          },
        });
      } catch {
        // ignore
      }

      // 4. Emit internal trigger for automations / workflows
      try {
        const { emitTrigger } = await import('../services/trigger-emitter.service.js');
        emitTrigger(workspaceId, 'campaign.clicked', {
          contactId,
          campaignId,
          linkUrl: safeUrl,
        });
      } catch {
        // ignore
      }
    }
  } catch (err) {
    console.error('[TrackClick] Error recording click event:', err);
  }

  // HTTP 302 Redirect to destination URL
  res.writeHead(302, {
    Location: safeUrl,
    'Cache-Control': 'no-cache, no-store, must-revalidate',
  });
  res.end();
}

export async function handleTrackOpen(req: Request, res: Response): Promise<void> {
  let workspaceId = typeof req.query.w === 'string' ? req.query.w : '';
  const contactId = typeof req.query.c === 'string' ? req.query.c : '';
  const campaignId = typeof req.query.cmp === 'string' && req.query.cmp ? req.query.cmp : null;
  const automationEnrollmentId = typeof req.query.ae === 'string' && req.query.ae ? req.query.ae : null;

  try {
    const { db } = await import('../../infrastructure/database/client.js');
    const { EmailEventType } = await import('@prisma/client');

    // Auto-resolve workspaceId if missing
    if (!workspaceId) {
      if (campaignId) {
        const cmp = await db.campaign.findFirst({ where: { id: campaignId }, select: { workspaceId: true } });
        if (cmp) workspaceId = cmp.workspaceId;
      }
      if (!workspaceId && contactId) {
        const ct = await db.contact.findFirst({ where: { id: contactId }, select: { workspaceId: true } });
        if (ct) workspaceId = ct.workspaceId;
      }
    }

    // Workspace isolation: the claimed workspace, contact, campaign and
    // enrollment must all agree. A mismatched (forged legacy) link
    // records nothing — no cross-workspace events or triggers — while
    // the recipient still gets the redirect/pixel below.
    if (workspaceId && contactId) {
      const [ownContact, ownCampaign, ownEnrollment] = await Promise.all([
        db.contact.findFirst({ where: { id: contactId, workspaceId }, select: { id: true } }),
        campaignId
          ? db.campaign.findFirst({ where: { id: campaignId, workspaceId }, select: { id: true } })
          : Promise.resolve(true),
        automationEnrollmentId
          ? db.automationEnrollment.findFirst({
              where: { id: automationEnrollmentId, workspaceId, contactId },
              select: { id: true },
            })
          : Promise.resolve(true),
      ]);
      if (!ownContact || !ownCampaign || !ownEnrollment) {
        workspaceId = '';
      }
    }

    if (workspaceId && contactId) {
      // 1. Record EmailEvent
      await db.emailEvent.create({
        data: {
          workspaceId,
          contactId,
          campaignId,
          automationEnrollmentId,
          eventType: EmailEventType.OPENED,
        },
      });

      // 2. Update contact lastEmailOpenedAt
      await db.contact.updateMany({
        where: { id: contactId, workspaceId },
        data: {
          lastEmailOpenedAt: new Date(),
        },
      });

      // Lead scoring (item 7): an open is an engagement signal.
      // Fire-and-forget.
      recomputeLeadScore(contactId, workspaceId).catch(() => {});

      // 3. Emit internal trigger
      try {
        const { emitTrigger } = await import('../services/trigger-emitter.service.js');
        emitTrigger(workspaceId, 'campaign.opened', {
          contactId,
          campaignId,
        });
      } catch {
        // ignore
      }
    }
  } catch (err) {
    console.error('[TrackOpen] Error recording open event:', err);
  }

  // 1x1 transparent GIF pixel
  const pixel = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
  res.writeHead(200, {
    'Content-Type': 'image/gif',
    'Content-Length': pixel.length,
    'Cache-Control': 'no-cache, no-store, must-revalidate, max-age=0',
    'Pragma': 'no-cache',
    'Expires': '0',
  });
  res.end(pixel);
}

// Attach track routes to router as well
router.get('/track/click', handleTrackClick);
router.get('/track/open', handleTrackOpen);

// ── Sending Domains ─────────────────────────────────────────────────────────

router.get('/domains', asyncHandler(async (req, res) => {
  const wid = getWid(req);
  const domains = await getSendingDomains(wid);
  res.json(domains);
}));

router.post('/domains', asyncHandler(async (req, res) => {
  const wid = getWid(req);
  const { domain, region } = req.body;
  if (!domain || typeof domain !== 'string') {
    res.status(400).json({ error: 'Valid domain is required' });
    return;
  }
  const result = await createSendingDomain(wid, domain, region);
  res.status(201).json(result);
}));

router.post('/domains/:id/verify', asyncHandler(async (req, res) => {
  const wid = getWid(req);
  const result = await verifySendingDomain(wid, req.params.id);
  res.json(result);
}));

router.delete('/domains/:id', asyncHandler(async (req, res) => {
  const wid = getWid(req);
  await deleteSendingDomain(wid, req.params.id);
  res.json({ success: true });
}));

// ── Unsubscribe (public routes — no resolveWorkspace) ────────────────────────
export async function handleUnsubscribeGet(req: Request, res: Response): Promise<void> {
  try {
    const { token } = req.params;
    if (!token) {
      res.status(400).send('Invalid unsubscribe link');
      return;
    }

    const verified = verifyUnsubscribeToken(token);
    if (!verified) {
      res.status(400).send('Invalid or expired unsubscribe link');
      return;
    }

    const { workspaceId, contactId } = verified;

    const contact = await import('../../infrastructure/database/client.js').then(m =>
      m.db.contact.findFirst({ where: { id: contactId, workspaceId }, select: { email: true } })
    );
    if (!contact?.email) { res.status(404).send('Contact not found'); return; }

    await unsubscribeByEmail(workspaceId, contact.email);

    res.send(`
      <!DOCTYPE html><html><head><title>Unsubscribed</title>
      <style>body{font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#f9fafb;}
      .card{text-align:center;padding:40px;background:#fff;border-radius:12px;box-shadow:0 2px 16px rgba(0,0,0,.08);}
      h1{color:#111827;font-size:24px;}p{color:#6b7280;}</style></head>
      <body><div class="card"><h1>You've been unsubscribed</h1>
      <p>You won't receive any more marketing emails from this sender.</p></div></body></html>
    `);
  } catch (err: any) {
    console.error('[Unsubscribe] Error:', err);
    res.status(500).send('An error occurred');
  }
}

export async function handleUnsubscribePost(req: Request, res: Response): Promise<void> {
  await handleUnsubscribeGet(req, res);
}

export default router;
