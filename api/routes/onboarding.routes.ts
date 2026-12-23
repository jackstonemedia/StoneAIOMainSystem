import { Router } from 'express';
import { db } from '../../infrastructure/database/client.js';
import {
  CHECKLIST_ITEM_IDS,
  isBusinessType,
  parseChecklistSkips,
  parseProgress,
  recommendedRecipeKey,
  sanitizeProgress,
} from '../services/onboarding.service.js';
import { gmailConfigured } from '../services/channels/gmail.service.js';
import { getSetupChecklist } from '../services/setup-checklist.service.js';

const router = Router();

// Onboarding (complete-platform item 6 + Phase 2 Slice 3 first win).
// The server decides whether this login should see onboarding; the client
// (AppShell) just navigates on `shouldRedirect`. The rule is deliberately
// narrow: ONLY the workspace owner, and ONLY while setup is neither
// completed nor consciously skipped. Invitees are members, never owners,
// so they are never forced into setup. A skip is honest and resumable:
// progress is kept and the Today setup checklist links back here until
// setup is actually completed.
function statusPayload(req: any, ws: any) {
  const isOwner = ws.ownerId === req.userId;
  const completed = ws.onboardingCompletedAt != null;
  const skipped = !completed && ws.onboardingSkippedAt != null;
  const progress = parseProgress(ws.onboardingProgressJson);
  return {
    shouldRedirect: isOwner && !completed && !skipped,
    workspaceId: ws.id,
    workspaceName: ws.name,
    businessType: ws.businessType ?? null,
    timezone: ws.timezone ?? null,
    isOwner,
    completed,
    completedAt: ws.onboardingCompletedAt ?? null,
    skipped,
    skippedAt: ws.onboardingSkippedAt ?? null,
    progress,
    gmailConfigured: gmailConfigured(),
    recommendedRecipeKey: recommendedRecipeKey(
      ws.businessType ?? progress?.answers.businessType,
      progress?.answers.goal,
    ),
  };
}

router.get('/status', async (req, res) => {
  try {
    const ws = await db.workspace.findUnique({ where: { id: req.workspaceId } });
    if (!ws) {
      return res.json({
        shouldRedirect: false, workspaceId: req.workspaceId, workspaceName: null,
        businessType: null, isOwner: false, completed: false, completedAt: null,
        skipped: false, skippedAt: null, progress: null,
        gmailConfigured: gmailConfigured(),
        recommendedRecipeKey: recommendedRecipeKey(null, null),
      });
    }
    res.json(statusPayload(req, ws));
  } catch (e) {
    console.error('[Onboarding status]', e);
    // Never a blocker: a failed status check must not trap the user.
    res.json({
      shouldRedirect: false, workspaceId: req.workspaceId, workspaceName: null,
      businessType: null, isOwner: false, completed: false, completedAt: null,
      skipped: false, skippedAt: null, progress: null,
      gmailConfigured: gmailConfigured(),
        recommendedRecipeKey: recommendedRecipeKey(null, null),
    });
  }
});

async function ownerWorkspace(req: any, res: any) {
  const ws = await db.workspace.findUnique({ where: { id: req.workspaceId } });
  if (!ws) {
    res.status(404).json({ error: 'Workspace not found' });
    return null;
  }
  if (ws.ownerId !== req.userId) {
    res.status(403).json({ error: 'Only the workspace owner can change onboarding setup' });
    return null;
  }
  return ws;
}

/** Validated fields shared by progress/complete saves. Throws on bad input. */
function saveFields(body: any): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  const progress = sanitizeProgress(body?.progress ?? body);
  if (progress) data.onboardingProgressJson = JSON.stringify(progress);
  const answers = progress?.answers ?? {};
  const businessType = body?.businessType ?? answers.businessType;
  if (businessType != null && businessType !== '') {
    if (!isBusinessType(businessType)) {
      throw Object.assign(new Error('Invalid business type'), { status: 400 });
    }
    data.businessType = businessType;
  }
  const name = typeof body?.name === 'string' ? body.name.trim() : answers.businessName;
  if (name) data.name = name.slice(0, 200);
  return data;
}

// Save progress for the current step. Called on every step transition so
// a refresh (or a skip, then resume from Today) picks up exactly here.
router.put('/progress', async (req, res) => {
  try {
    const ws = await ownerWorkspace(req, res);
    if (!ws) return;
    const updated = await db.workspace.update({
      where: { id: req.workspaceId },
      data: saveFields(req.body),
    });
    res.json(statusPayload(req, updated));
  } catch (e: any) {
    console.error('[Onboarding progress]', e);
    res.status(e?.status ?? 500).json({ error: e?.message ?? String(e) });
  }
});

// Honest skip: records WHEN they skipped and keeps progress. It does not
// mark setup complete — the Today checklist stays until they finish.
router.post('/skip', async (req, res) => {
  try {
    const ws = await ownerWorkspace(req, res);
    if (!ws) return;
    if (ws.onboardingCompletedAt != null) return res.json(statusPayload(req, ws));
    const updated = await db.workspace.update({
      where: { id: req.workspaceId },
      data: { ...saveFields(req.body), onboardingSkippedAt: new Date() },
    });
    res.json({ ...statusPayload(req, updated), skipped: true });
  } catch (e: any) {
    console.error('[Onboarding skip]', e);
    res.status(e?.status ?? 500).json({ error: e?.message ?? String(e) });
  }
});

// Mark onboarding done for the current workspace. Owner only — a non-owner
// who opens /onboarding directly must not be able to mark someone else's
// workspace complete. A failed save returns an error and the client stays
// on the page; nothing is marked complete behind a failure.
router.post('/complete', async (req, res) => {
  try {
    const ws = await ownerWorkspace(req, res);
    if (!ws) return;
    const updated = await db.workspace.update({
      where: { id: req.workspaceId },
      data: {
        ...saveFields(req.body),
        onboardingCompletedAt: new Date(),
        onboardingSkippedAt: null,
      },
    });
    res.json({
      ...statusPayload(req, updated),
      completed: true,
      onboardingCompletedAt: updated.onboardingCompletedAt,
    });
  } catch (e: any) {
    console.error('[Onboarding complete]', e);
    res.status(e?.status ?? 500).json({ error: e?.message ?? String(e) });
  }
});

// Guided setup checklist (Phase 6): every item computed from real rows +
// canonical workspace config — never from onboarding answers, so choosing
// "later" in the flow cannot tick a box. Any member may read it (it is
// workspace state); only the owner may skip/un-skip an item.
router.get('/checklist', async (req, res) => {
  try {
    const checklist = await getSetupChecklist(req.workspaceId, req.userId ?? '');
    if (!checklist) return res.status(404).json({ error: 'Workspace not found' });
    res.json(checklist);
  } catch (e) {
    console.error('[Onboarding checklist]', e);
    res.status(500).json({ error: 'Setup checklist could not be loaded' });
  }
});

router.post('/checklist/skip', async (req, res) => {
  try {
    const ws = await ownerWorkspace(req, res);
    if (!ws) return;
    const itemId = String(req.body?.itemId ?? '');
    if (!(CHECKLIST_ITEM_IDS as readonly string[]).includes(itemId) || itemId === 'branding') {
      return res.status(400).json({ error: 'Unknown checklist item' });
    }
    const skipped = req.body?.skipped !== false;
    const progress = parseProgress(ws.onboardingProgressJson) ?? { step: 1, answers: {} };
    const skips = new Set(parseChecklistSkips(progress.answers.checklistSkips));
    if (skipped) skips.add(itemId as any);
    else skips.delete(itemId as any);
    const answers = { ...progress.answers };
    if (skips.size) answers.checklistSkips = [...skips].join(',');
    else delete answers.checklistSkips;
    await db.workspace.update({
      where: { id: req.workspaceId },
      data: {
        onboardingProgressJson: JSON.stringify({ step: progress.step, answers }),
      },
    });
    const checklist = await getSetupChecklist(req.workspaceId, req.userId ?? '');
    res.json(checklist);
  } catch (e: any) {
    console.error('[Onboarding checklist skip]', e);
    res.status(500).json({ error: 'Checklist skip could not be saved' });
  }
});

export default router;
