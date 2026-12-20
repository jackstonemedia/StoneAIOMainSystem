/**
 * Unified Phase 6 — guided setup checklist (real state), per-item skip,
 * service-business pipeline presets, appointment-type create fields.
 *
 * The core honesty rule: onboarding answers ("later") never tick a box.
 * Only live rows + canonical workspace config count.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

const state = vi.hoisted(() => ({
  workspace: null as any,
  members: 1,
  invites: 0,
  contacts: 0,
  gmail: null as any,
  pipeline: null as any,
  bookingSources: [] as any[],
  automations: [] as any[],
  feedback: 0,
  createdSource: null as any,
}));

vi.mock('../../infrastructure/database/client.js', () => ({
  db: {
    workspace: {
      findUnique: vi.fn(async () => state.workspace),
      update: vi.fn(async ({ data }: any) => {
        state.workspace = { ...state.workspace, ...data };
        return state.workspace;
      }),
    },
    businessProfile: { findUnique: vi.fn(async () => null) },
    crmSettings: { findUnique: vi.fn(async () => null) },
    workspaceMember: { count: vi.fn(async () => state.members) },
    workspaceInvite: { count: vi.fn(async () => state.invites) },
    contact: { count: vi.fn(async () => state.contacts) },
    channelConnection: { findFirst: vi.fn(async () => state.gmail) },
    pipeline: { findFirst: vi.fn(async () => state.pipeline) },
    captureSource: {
      findUnique: vi.fn(async () => null),
      findFirst: vi.fn(async () => state.bookingSources.find((s: any) => s.isDefault) ?? null),
      findMany: vi.fn(async () => state.bookingSources),
      create: vi.fn(async ({ data }: any) => {
        state.createdSource = { id: 'src_new', ...data };
        return state.createdSource;
      }),
    },
    automation: { findMany: vi.fn(async () => state.automations) },
    feedbackItem: { count: vi.fn(async () => state.feedback) },
  },
}));

import onboardingRouter from '../routes/onboarding.routes.js';
import { PIPELINE_TEMPLATES } from '../services/opportunities.service.js';
import { createCaptureSource } from '../services/capture/capture.service.js';
import { parseChecklistSkips, sanitizeProgress } from '../services/onboarding.service.js';

function app(userId = 'user_owner') {
  const a = express();
  a.use(express.json());
  a.use((req: any, _res: any, next: any) => {
    req.userId = userId;
    req.workspaceId = 'ws_1';
    next();
  });
  a.use('/onboarding', onboardingRouter);
  return a;
}

const item = (body: any, id: string) => body.items.find((i: any) => i.id === id);

beforeEach(() => {
  state.workspace = {
    id: 'ws_1',
    name: 'Acme Plumbing',
    ownerId: 'user_owner',
    businessType: 'home-services',
    timezone: null,
    businessHoursJson: null,
    onboardingCompletedAt: null,
    onboardingSkippedAt: null,
    // Owner answered "later" to everything in the flow.
    onboardingProgressJson: JSON.stringify({
      step: 6,
      answers: {
        businessName: 'Acme Plumbing',
        businessType: 'home-services',
        customersChoice: 'later',
        gmailChoice: 'later',
        recipeKey: 'later',
      },
    }),
  };
  state.members = 1;
  state.invites = 0;
  state.contacts = 0;
  state.gmail = null;
  state.pipeline = null;
  state.bookingSources = [];
  state.automations = [];
  state.feedback = 0;
  state.createdSource = null;
});

describe('setup checklist — real state, not answers', () => {
  it('"later" answers do not tick customers/Gmail/recipe boxes', async () => {
    const res = await request(app()).get('/onboarding/checklist');
    expect(res.status).toBe(200);
    expect(item(res.body, 'customers').status).toBe('todo');
    expect(item(res.body, 'gmail').status).toBe('todo');
    expect(item(res.body, 'recipe').status).toBe('todo');
    expect(item(res.body, 'business-info').status).toBe('done');
    expect(res.body.allDone).toBe(false);
  });

  it('branding is honest info (no logo storage) and never counted', async () => {
    const res = await request(app()).get('/onboarding/checklist');
    const branding = item(res.body, 'branding');
    expect(branding.status).toBe('info');
    expect(branding.counted).toBe(false);
    expect(branding.detail).toMatch(/logo upload is not available/i);
    // 10 items, branding uncounted → denominator 9.
    expect(res.body.totalCount).toBe(9);
  });

  it('items flip done from live rows: contacts, Gmail, team, pipeline, booking, recipe, feedback', async () => {
    state.contacts = 12;
    state.gmail = { email: 'owner@acme.example' };
    state.members = 3;
    state.pipeline = {
      name: 'Home Services Jobs',
      stages: [{ name: 'New Lead' }, { name: 'Quote Sent' }, { name: 'Job Completed' }],
    };
    state.bookingSources = [
      { bookingTitle: null, durationsJson: '[30]', isDefault: true },
      { bookingTitle: 'Book an estimate visit', durationsJson: '[30,60]', isDefault: false },
    ];
    state.automations = [
      { name: 'New lead instant follow-up', status: 'ACTIVE', triggerConfig: { recipeKey: 'new-lead-follow-up' } },
    ];
    state.feedback = 1;
    state.workspace.timezone = 'America/Los_Angeles';
    state.workspace.businessHoursJson = JSON.stringify({ days: [1, 2, 3, 4, 5], startHour: 8, endHour: 17 });

    const res = await request(app()).get('/onboarding/checklist');
    for (const id of ['business-info', 'hours-timezone', 'team', 'customers', 'gmail', 'pipeline', 'booking', 'recipe', 'community']) {
      expect(item(res.body, id).status, id).toBe('done');
    }
    expect(item(res.body, 'customers').detail).toContain('12 contacts');
    expect(item(res.body, 'pipeline').detail).toContain('New Lead → Quote Sent');
    expect(res.body.percent).toBe(100);
    expect(res.body.allDone).toBe(true);
  });

  it('default booking link without a title is still todo (auto-provisioned ≠ set up)', async () => {
    state.bookingSources = [{ bookingTitle: null, durationsJson: '[15,30,45,60]', isDefault: true }];
    const res = await request(app()).get('/onboarding/checklist');
    expect(item(res.body, 'booking').status).toBe('todo');
    expect(item(res.body, 'booking').detail).toMatch(/no title yet/i);
  });

  it('installed-but-paused recipe is todo, not done', async () => {
    state.automations = [
      { name: 'Quote follow-up', status: 'PAUSED', triggerConfig: { recipeKey: 'quote-follow-up' } },
    ];
    const res = await request(app()).get('/onboarding/checklist');
    expect(item(res.body, 'recipe').status).toBe('todo');
    expect(item(res.body, 'recipe').detail).toMatch(/not active/i);
  });

  it('timezone alone (default hours) leaves hours-timezone todo', async () => {
    state.workspace.timezone = 'America/Chicago';
    const res = await request(app()).get('/onboarding/checklist');
    expect(item(res.body, 'hours-timezone').status).toBe('todo');
    expect(item(res.body, 'hours-timezone').detail).toMatch(/confirm your open days/i);
  });
});

describe('setup checklist — skip / resume', () => {
  it('owner skip removes item from denominator, persists, and undo restores it', async () => {
    const skipped = await request(app())
      .post('/onboarding/checklist/skip')
      .send({ itemId: 'team', skipped: true });
    expect(skipped.status).toBe(200);
    expect(item(skipped.body, 'team').status).toBe('skipped');
    expect(skipped.body.totalCount).toBe(8);
    // Persisted in progress answers, other answers preserved.
    const progress = JSON.parse(state.workspace.onboardingProgressJson);
    expect(progress.answers.checklistSkips).toBe('team');
    expect(progress.answers.customersChoice).toBe('later');

    const undone = await request(app())
      .post('/onboarding/checklist/skip')
      .send({ itemId: 'team', skipped: false });
    expect(item(undone.body, 'team').status).toBe('todo');
    expect(undone.body.totalCount).toBe(9);
  });

  it('non-owner cannot skip (403); branding/unknown items rejected (400)', async () => {
    const forbidden = await request(app('user_invitee'))
      .post('/onboarding/checklist/skip')
      .send({ itemId: 'team', skipped: true });
    expect(forbidden.status).toBe(403);

    for (const itemId of ['branding', 'nope']) {
      const res = await request(app()).post('/onboarding/checklist/skip').send({ itemId });
      expect(res.status).toBe(400);
    }
  });

  it('skip sanitization drops unknown ids and dedupes', () => {
    expect(parseChecklistSkips('team,team,evil,gmail')).toEqual(['team', 'gmail']);
    const p = sanitizeProgress({ step: 3, answers: { checklistSkips: 'team,evil', timezone: 'America/Denver' } });
    expect(p?.answers.checklistSkips).toBe('team');
    expect(p?.answers.timezone).toBe('America/Denver');
  });

  it('status payload carries configured timezone for onboarding prefill', async () => {
    state.workspace.timezone = 'America/Phoenix';
    const res = await request(app()).get('/onboarding/status');
    expect(res.body.timezone).toBe('America/Phoenix');
  });
});

describe('business templates', () => {
  it('service-business pipeline presets exist with won/lost stages', () => {
    for (const key of ['home-services', 'local-appointments']) {
      const tpl = PIPELINE_TEMPLATES[key];
      expect(tpl, key).toBeTruthy();
      expect(tpl.stages.some((s) => s.isWon)).toBe(true);
      expect(tpl.stages.some((s) => s.isLost)).toBe(true);
      expect(tpl.reasons.length).toBeGreaterThan(0);
    }
    expect(PIPELINE_TEMPLATES['home-services'].stages.map((s) => s.name)).toEqual([
      'New Lead', 'Estimate Scheduled', 'Quote Sent', 'Job Booked', 'Job Completed', 'Lost',
    ]);
  });

  it('appointment-type create stores title/durations/hours (editable booking link, no send)', async () => {
    await createCaptureSource('ws_1', {
      kind: 'booking',
      label: 'Estimate / quote visit',
      bookingTitle: 'Book an estimate visit',
      bookingDescription: 'We come out and leave a written quote.',
      durations: [30, 60],
      hours: { days: [1, 2, 3, 4, 5], startHour: 8, endHour: 17 },
      timezone: 'America/Los_Angeles',
    });
    expect(state.createdSource.kind).toBe('booking');
    expect(state.createdSource.bookingTitle).toBe('Book an estimate visit');
    expect(JSON.parse(state.createdSource.durationsJson)).toEqual([30, 60]);
    expect(JSON.parse(state.createdSource.hoursJson)).toMatchObject({ startHour: 8, endHour: 17 });
    expect(state.createdSource.timezone).toBe('America/Los_Angeles');
  });
});
