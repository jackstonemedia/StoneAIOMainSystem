/**
 * Recipes — Phase 2 Slice 2.
 *
 * One-click automations for service businesses, built on the Email
 * Automations engine (Automation + AutomationEnrollment + runner). A recipe
 * is a catalog entry in code: who it's for, what it does, what it needs,
 * the config it asks for, and a canvas builder. Activating a recipe
 * creates a normal Automation (triggerConfig.recipeKey marks it), so the
 * owner can open it in the existing canvas and edit every step.
 *
 * Activation preflight (plan, mailbox, required config) runs BEFORE
 * anything is created: a failed preflight creates nothing and says why in
 * plain words. Activating an already-installed recipe is idempotent — it
 * returns the existing automation instead of making a duplicate.
 *
 * Honest limits:
 * - Emails send from the workspace's connected Gmail/Outlook mailbox and
 *   count against its daily limit. No mailbox = no activation.
 * - The review recipe only sends the owner's own review link. Stone AIO
 *   does not monitor or collect reviews.
 * - Appointment reminders enroll when the appointment enters the window
 *   (5-min scanner) and send immediately; cancelling before the window
 *   means no reminder is ever queued.
 */
import { db } from '../../../infrastructure/database/client.js';
import { assertPlan } from '../../middleware/plan-guard.js';
import { EMAIL_AND_AUTOMATION_PLAN } from '../billing/plans.js';
import {
  enrollContactExplicit,
  renderAutomationTemplate,
} from './automation-runner.service.js';

export interface RecipeConfigField {
  key: string;
  label: string;
  type: 'text' | 'url' | 'number' | 'stage';
  required?: boolean;
  placeholder?: string;
  help?: string;
  defaultValue?: string;
}

export interface RecipeDefinition {
  key: string;
  name: string;
  who: string;
  what: string;
  prerequisites: string[];
  configFields: RecipeConfigField[];
  /** Plain-words step list shown before activation. */
  stepsPreview: string[];
  /** Internal/dogfood recipes are labeled as such in the library. */
  internal?: boolean;
}

type CanvasNode = {
  id: string;
  type: 'automationNode';
  position: { x: number; y: number };
  data: { stepType: string; label: string; description: string; config: Record<string, unknown> };
};
type CanvasEdge = { id: string; source: string; target: string; sourceHandle?: string };

interface BuiltAutomation {
  name: string;
  triggerType: string;
  triggerConfig: Record<string, unknown>;
  canvasJson: { nodes: CanvasNode[]; edges: CanvasEdge[] };
  reentryAllowed: boolean;
  reentryCooldownDays: number;
}

type RecipeConfig = Record<string, string>;

const LABELS: Record<string, string> = {
  TRIGGER: 'Trigger',
  SEND_EMAIL: 'Send Email',
  WAIT: 'Wait',
  CONDITION_BRANCH: 'Condition',
  ADD_TAG: 'Add Tag',
  GOAL_CHECK: 'Goal Check',
  EXIT_AUTOMATION: 'Exit',
};

let nodeSeq = 0;
function node(stepType: string, config: Record<string, unknown>, x = 300, y = 60): CanvasNode {
  nodeSeq += 1;
  return {
    id: `recipe-${stepType.toLowerCase()}-${nodeSeq}`,
    type: 'automationNode',
    position: { x, y },
    data: { stepType, label: LABELS[stepType] ?? stepType, description: '', config },
  };
}
function edge(source: CanvasNode, target: CanvasNode, sourceHandle?: string): CanvasEdge {
  return {
    id: `e-${source.id}-${target.id}${sourceHandle ? `-${sourceHandle}` : ''}`,
    source: source.id,
    target: target.id,
    ...(sourceHandle ? { sourceHandle } : {}),
  };
}
/** Linear chain canvas: TRIGGER → step → step → … (trigger connected). */
function chain(triggerLabel: string, steps: CanvasNode[]): { nodes: CanvasNode[]; edges: CanvasEdge[] } {
  const trigger = node('TRIGGER', {}, 300, 60);
  trigger.data.label = triggerLabel;
  const nodes = [trigger, ...steps];
  steps.forEach((s, i) => { s.position = { x: 300, y: 180 + i * 120 }; });
  const edges: CanvasEdge[] = [];
  for (let i = 0; i < nodes.length - 1; i += 1) edges.push(edge(nodes[i], nodes[i + 1]));
  return { nodes, edges };
}
const email = (subject: string, body: string) => node('SEND_EMAIL', { subject, body, fromName: '' });
const wait = (amount: number, unit: 'hours' | 'days') => node('WAIT', { amount, unit });
const goalTag = (tag: string) => node('GOAL_CHECK', { field: 'tag', operator: 'contains', value: tag, customFieldName: '' });

function sign(cfg: RecipeConfig): string {
  const name = (cfg.businessName ?? '').trim();
  return name ? `\n\nThanks,\n${name}` : '\n\nThanks!';
}
function bookingLine(cfg: RecipeConfig, text: string): string {
  const link = (cfg.bookingLink ?? '').trim();
  return link ? `\n\n${text}: ${link}` : '';
}

const BUSINESS_NAME_FIELD: RecipeConfigField = {
  key: 'businessName', label: 'Business name (sign-off)', type: 'text',
  placeholder: 'e.g. Bright Plumbing', help: 'Used to sign the emails. Leave blank for a plain sign-off.',
};
const BOOKING_LINK_FIELD: RecipeConfigField = {
  key: 'bookingLink', label: 'Booking link (optional)', type: 'url',
  placeholder: 'https://…', help: 'Your Stone AIO booking link, added to the emails that ask them to book.',
};

// ── Catalog ──────────────────────────────────────────────────────────────────

interface Recipe extends RecipeDefinition {
  build: (cfg: RecipeConfig) => BuiltAutomation[];
}

export const RECIPES: Recipe[] = [
  {
    key: 'new-lead-follow-up',
    name: 'New lead instant follow-up',
    who: 'Any business that gets leads from a form, widget, or booking page.',
    what: 'Every new contact gets a welcome email right away, then two follow-ups over three days unless they reply. Leads with your priority tag get a faster-sounding first email.',
    prerequisites: ['A connected Gmail or Outlook mailbox', 'Lead capture set up (form, widget, or booking) so new leads become contacts'],
    configFields: [
      BUSINESS_NAME_FIELD,
      BOOKING_LINK_FIELD,
      { key: 'priorityTag', label: 'Priority tag (optional)', type: 'text', placeholder: 'e.g. hot-lead', help: 'Contacts with this tag get the priority version of the first email.' },
    ],
    stepsPreview: [
      'New contact created → welcome email immediately (priority version if they have your priority tag)',
      'Wait 1 day → follow-up email with your booking link',
      'Wait 2 days → last check-in email, then tag them "lead-followed-up"',
      'Stops early if they reply',
    ],
    build: (cfg) => {
      const trigger = node('TRIGGER', {}, 300, 60);
      trigger.data.label = 'Contact Created';
      const branch = node('CONDITION_BRANCH', {
        field: 'tag', operator: 'contains', value: (cfg.priorityTag ?? '').trim(), customFieldName: '',
      }, 300, 180);
      const priorityEmail = email(
        'Thanks for reaching out, {{firstName}} — you’re at the front of the queue',
        `Hi {{firstName}},\n\nThanks for getting in touch. We’ve flagged your request as a priority and will be back to you shortly with next steps.${bookingLine(cfg, 'Want to grab a time now? Book here')}${sign(cfg)}`,
      );
      priorityEmail.position = { x: 120, y: 320 };
      const welcomeEmail = email(
        'Thanks for reaching out, {{firstName}}',
        `Hi {{firstName}},\n\nThanks for getting in touch — we’ve got your details and will be back to you shortly.${bookingLine(cfg, 'Want to grab a time now? Book here')}${sign(cfg)}`,
      );
      welcomeEmail.position = { x: 480, y: 320 };
      const wait1 = wait(1, 'days'); wait1.position = { x: 300, y: 470 };
      const followUp = email(
        'Still need a hand, {{firstName}}?',
        `Hi {{firstName}},\n\nJust checking in — is there anything we can help with? Reply to this email and we’ll pick it up right away.${bookingLine(cfg, 'Or book a time that suits you')}${sign(cfg)}`,
      );
      followUp.position = { x: 300, y: 590 };
      const wait2 = wait(2, 'days'); wait2.position = { x: 300, y: 710 };
      const lastCheck = email(
        'Last check-in from us',
        `Hi {{firstName}},\n\nWe don’t want to keep bothering you, so this is our last check-in. If you still need us, just reply — we’re here.${sign(cfg)}`,
      );
      lastCheck.position = { x: 300, y: 830 };
      const tag = node('ADD_TAG', { tag: 'lead-followed-up' }, 300, 950);
      return [{
        name: 'New lead instant follow-up',
        triggerType: 'CONTACT_CREATED',
        triggerConfig: {},
        canvasJson: {
          nodes: [trigger, branch, priorityEmail, welcomeEmail, wait1, followUp, wait2, lastCheck, tag],
          edges: [
            edge(trigger, branch),
            edge(branch, priorityEmail, 'TRUE_PATH'),
            edge(branch, welcomeEmail, 'FALSE_PATH'),
            edge(priorityEmail, wait1),
            edge(welcomeEmail, wait1),
            edge(wait1, followUp),
            edge(followUp, wait2),
            edge(wait2, lastCheck),
            edge(lastCheck, tag),
          ],
        },
        reentryAllowed: false,
        reentryCooldownDays: 0,
      }];
    },
  },
  {
    key: 'quote-follow-up',
    name: 'Quote follow-up',
    who: 'Businesses that send quotes and lose track of chasing them.',
    what: 'When a deal moves into your quote stage, the contact gets three gentle chases over nine days. The moment the deal leaves that stage (won, lost, or moved on), the chases stop.',
    prerequisites: ['A connected Gmail or Outlook mailbox', 'A pipeline stage you use for sent quotes'],
    configFields: [
      BUSINESS_NAME_FIELD,
      { key: 'stageId', label: 'Quote stage', type: 'stage', required: true, help: 'Deals entering this stage start the follow-up. Leaving it stops the follow-up.' },
    ],
    stepsPreview: [
      'Deal enters your quote stage → wait 2 days',
      'Still in the quote stage? → check-in email',
      'Wait 3 days → still there? → second email answering common questions',
      'Wait 4 days → still there? → final email',
      'Stops as soon as the deal leaves the quote stage, or they reply',
    ],
    build: (cfg) => {
      const stageId = cfg.stageId.trim();
      const goalLeftStage = () => node('GOAL_CHECK', {
        field: 'dealStage', operator: 'not_equals', value: stageId, customFieldName: '',
      });
      return [{
        name: 'Quote follow-up',
        triggerType: 'DEAL_STAGE_CHANGED',
        triggerConfig: { stageId },
        canvasJson: chain('Deal Stage Changed', [
          wait(2, 'days'),
          goalLeftStage(),
          email(
            'Any questions on your quote, {{firstName}}?',
            `Hi {{firstName}},\n\nJust checking you received your quote and seeing if any questions came up. Happy to walk through it — just reply here.${sign(cfg)}`,
          ),
          wait(3, 'days'),
          goalLeftStage(),
          email(
            'Still thinking it over?',
            `Hi {{firstName}},\n\nNo pressure at all — if timing or budget is the hold-up, tell us and we’ll see what we can do. If you’d like anything changed on the quote, reply and we’ll adjust it.${sign(cfg)}`,
          ),
          wait(4, 'days'),
          goalLeftStage(),
          email(
            'Should we close your quote?',
            `Hi {{firstName}},\n\nWe’ll close this quote out unless we hear from you. If you’d still like to go ahead — now or later — just reply and we’ll pick it back up.${sign(cfg)}`,
          ),
        ]),
        reentryAllowed: true,
        reentryCooldownDays: 30,
      }];
    },
  },
  {
    key: 'appointment-reminder-noshow',
    name: 'Appointment reminder + no-show recovery',
    who: 'Businesses that book appointments and lose time to no-shows.',
    what: 'Contacts get a reminder email before their appointment. If an appointment is marked no-show, they get a friendly rebook email and one follow-up.',
    prerequisites: ['A connected Gmail or Outlook mailbox', 'Appointments with a contact attached (booking page does this automatically)'],
    configFields: [
      BUSINESS_NAME_FIELD,
      BOOKING_LINK_FIELD,
      { key: 'hoursBefore', label: 'Remind how many hours before?', type: 'number', defaultValue: '24', help: 'Between 1 and 72 hours. The reminder sends when the appointment enters this window.' },
    ],
    stepsPreview: [
      'Appointment within your reminder window → reminder email',
      'Cancelled before the window → no reminder is queued',
      'Appointment marked no-show → "sorry we missed you" email with your booking link',
      'Wait 3 days → one more rebook nudge',
    ],
    build: (cfg) => {
      const hoursBefore = Math.min(72, Math.max(1, parseInt(cfg.hoursBefore || '24', 10) || 24));
      return [
        {
          name: 'Appointment reminder',
          triggerType: 'APPOINTMENT_REMINDER',
          triggerConfig: { hoursBefore, recipePart: 'reminder' },
          canvasJson: chain('Appointment Reminder', [
            email(
              'Reminder: your appointment is coming up',
              `Hi {{firstName}},\n\nA quick reminder that your appointment with us is coming up. If you need to reschedule, just reply to this email and we’ll sort it out.${sign(cfg)}`,
            ),
          ]),
          reentryAllowed: true,
          reentryCooldownDays: 0,
        },
        {
          name: 'No-show recovery',
          triggerType: 'APPOINTMENT_NO_SHOW',
          triggerConfig: { recipePart: 'no-show' },
          canvasJson: chain('Appointment No-Show', [
            email(
              'Sorry we missed you, {{firstName}}',
              `Hi {{firstName}},\n\nWe missed you at your appointment — no worries, these things happen. Want to rebook?${bookingLine(cfg, 'Pick a new time here')}\n\nOr just reply and we’ll find a time that works.${sign(cfg)}`,
            ),
            wait(3, 'days'),
            email(
              'Still want to rebook?',
              `Hi {{firstName}},\n\nJust a quick nudge in case you still want that appointment.${bookingLine(cfg, 'Book here')}${sign(cfg)}`,
            ),
          ]),
          reentryAllowed: true,
          reentryCooldownDays: 7,
        },
      ];
    },
  },
  {
    key: 'review-request',
    name: 'Review request',
    who: 'Businesses that finish a job and forget to ask for the review.',
    what: 'When you tag a contact as job-complete, they get an email with your review link, plus one nudge three days later. Stone AIO sends your link only — it does not monitor or collect reviews.',
    prerequisites: ['A connected Gmail or Outlook mailbox', 'Your public review link (e.g. your Google review page)'],
    configFields: [
      BUSINESS_NAME_FIELD,
      { key: 'reviewUrl', label: 'Your review link', type: 'url', required: true, placeholder: 'https://…', help: 'Baked into the email exactly as you paste it.' },
      { key: 'tag', label: 'Tag that starts it', type: 'text', defaultValue: 'job-complete', help: 'Add this tag to a contact when their job is done.' },
    ],
    stepsPreview: [
      'You add the job-complete tag → review request email with your link',
      'Wait 3 days → one gentle nudge',
      'Stops early if they reply',
    ],
    build: (cfg) => {
      const tag = (cfg.tag ?? '').trim() || 'job-complete';
      const url = cfg.reviewUrl.trim();
      return [{
        name: 'Review request',
        triggerType: 'TAG_ADDED',
        triggerConfig: { tag },
        canvasJson: chain('Tag Added', [
          email(
            'How did we do, {{firstName}}?',
            `Hi {{firstName}},\n\nThanks for choosing us. If you have 30 seconds, a review really helps other people find us:\n\n${url}\n\nAnd if anything wasn’t right, reply here first and we’ll make it right.${sign(cfg)}`,
          ),
          wait(3, 'days'),
          email(
            'Quick favour, {{firstName}}?',
            `Hi {{firstName}},\n\nJust a quick nudge — if you were happy with the work, we’d love a review:\n\n${url}${sign(cfg)}`,
          ),
        ]),
        reentryAllowed: true,
        reentryCooldownDays: 90,
      }];
    },
  },
  {
    key: 'reactivation',
    name: 'Reactivation (win back old customers)',
    who: 'Businesses with a list of past customers who have gone quiet.',
    what: 'You pick who goes in (by tag, from the automations list). They get a check-in email and one follow-up five days later. Nothing sends until you enroll people.',
    prerequisites: ['A connected Gmail or Outlook mailbox', 'Past customers tagged so you can enroll them in one go'],
    configFields: [
      BUSINESS_NAME_FIELD,
      BOOKING_LINK_FIELD,
      { key: 'offer', label: 'Offer (optional)', type: 'text', placeholder: 'e.g. 10% off your next visit', help: 'Mentioned in the second email.' },
    ],
    stepsPreview: [
      'You enroll contacts (by tag) → check-in email',
      'Wait 5 days → follow-up email with your offer, if you set one',
      'Stops early if they reply',
    ],
    build: (cfg) => {
      const offer = (cfg.offer ?? '').trim();
      return [{
        name: 'Reactivation',
        triggerType: 'MANUAL_ENROLLMENT',
        triggerConfig: {},
        canvasJson: chain('Manual Enrollment', [
          email(
            'It’s been a while, {{firstName}}',
            `Hi {{firstName}},\n\nIt’s been a while since we last saw you — hope you’re doing well. If there’s anything we can help with, we’d love to see you again.${bookingLine(cfg, 'Book here')}${sign(cfg)}`,
          ),
          wait(5, 'days'),
          email(
            'A little something to welcome you back',
            `Hi {{firstName}},\n\n${offer ? `As a thank-you for coming back: ${offer}. Just mention this email when you book.` : 'We’d love to welcome you back — reply here and we’ll get you sorted.'}${bookingLine(cfg, 'Book here')}${sign(cfg)}`,
          ),
        ]),
        reentryAllowed: true,
        reentryCooldownDays: 180,
      }];
    },
  },
  {
    key: 'beta-onboarding',
    name: 'Beta onboarding + conversion (internal)',
    who: 'Stone AIO’s own beta pipeline. Internal use — other businesses don’t need this one.',
    what: 'When a beta user is tagged as on trial, they get a welcome email, then check-ins at day 21, 25, and 30 of the trial. Tagging them converted stops the sequence.',
    prerequisites: ['A connected Gmail or Outlook mailbox', 'Beta contacts tagged when their trial starts'],
    configFields: [
      { key: 'tag', label: 'Trial-start tag', type: 'text', defaultValue: 'beta-trial', help: 'Add this tag when the 30-day trial starts.' },
      { key: 'convertedTag', label: 'Converted tag', type: 'text', defaultValue: 'converted', help: 'Add this tag when they become a paying customer — the sequence stops.' },
      { key: 'discordInvite', label: 'Discord invite link (optional)', type: 'url', placeholder: 'https://discord.gg/…' },
    ],
    stepsPreview: [
      'Trial-start tag added → welcome email (Discord invite if set)',
      'Day 21 → check-in email (stops if converted)',
      'Day 25 → conversion email (stops if converted)',
      'Day 30 → trial-ending email (stops if converted)',
    ],
    internal: true,
    build: (cfg) => {
      const tag = (cfg.tag ?? '').trim() || 'beta-trial';
      const convertedTag = (cfg.convertedTag ?? '').trim() || 'converted';
      const discord = (cfg.discordInvite ?? '').trim();
      return [{
        name: 'Beta onboarding + conversion',
        triggerType: 'TAG_ADDED',
        triggerConfig: { tag },
        canvasJson: chain('Tag Added', [
          email(
            'Welcome to the Stone AIO beta, {{firstName}}',
            `Hi {{firstName}},\n\nWelcome aboard — your 30-day free trial starts now. The fastest first win: capture one real lead (form, widget, or booking link) and reply to it from your inbox.${discord ? `\n\nJoin the community and tell us what you think: ${discord}` : ''}\n\nReply to this email any time — a real person reads it.\n\nThanks,\nStone AIO`,
          ),
          wait(21, 'days'),
          goalTag(convertedTag),
          email(
            'How’s Stone AIO working for you?',
            `Hi {{firstName}},\n\nYou’re three weeks into your trial. What’s working, what isn’t? Reply and tell us — beta feedback is literally shaping the product.\n\nThanks,\nStone AIO`,
          ),
          wait(4, 'days'),
          goalTag(convertedTag),
          email(
            'Your trial ends in 5 days',
            `Hi {{firstName}},\n\nYour free trial ends in 5 days. If Stone AIO is earning its keep, keep it going from Settings → Billing. Need more time or a hand deciding? Reply here.\n\nThanks,\nStone AIO`,
          ),
          wait(5, 'days'),
          goalTag(convertedTag),
          email(
            'Your Stone AIO trial ends today',
            `Hi {{firstName}},\n\nYour 30-day trial ends today. Keep your leads, inbox, and follow-ups running by picking a plan in Settings → Billing — or reply if you need an extension.\n\nThanks for testing with us,\nStone AIO`,
          ),
        ]),
        reentryAllowed: false,
        reentryCooldownDays: 0,
      }];
    },
  },
];

export function getRecipe(key: string): Recipe | null {
  return RECIPES.find((r) => r.key === key) ?? null;
}

// ── Preflight + activation ───────────────────────────────────────────────────

export interface RecipePreflight {
  ok: boolean;
  reasons: string[];
  planOk: boolean;
  mailboxOk: boolean;
  mailboxCapacity: { activeMailboxes: number; remainingToday: number } | null;
}

function validateConfig(recipe: Recipe, cfg: RecipeConfig): string[] {
  const reasons: string[] = [];
  for (const field of recipe.configFields) {
    const value = (cfg[field.key] ?? '').trim();
    if (field.required && !value) {
      reasons.push(`${field.label} is required.`);
      continue;
    }
    if (value && field.type === 'url') {
      let ok = false;
      try {
        const u = new URL(value);
        ok = u.protocol === 'http:' || u.protocol === 'https:';
      } catch { ok = false; }
      if (!ok) reasons.push(`${field.label} must be a valid http(s) link.`);
    }
    if (value && field.type === 'number') {
      const n = parseInt(value, 10);
      if (!Number.isFinite(n) || n < 1 || n > 72) reasons.push(`${field.label} must be between 1 and 72.`);
    }
  }
  return reasons;
}

export async function recipePreflight(
  workspaceId: string,
  recipe: Recipe,
  cfg: RecipeConfig,
): Promise<RecipePreflight> {
  const reasons = validateConfig(recipe, cfg);

  let planOk = true;
  try {
    await assertPlan(workspaceId, EMAIL_AND_AUTOMATION_PLAN);
  } catch (err) {
    planOk = false;
    reasons.push(err instanceof Error ? err.message.replace(' (PLAN_REQUIRED)', '') : 'Your plan does not include automations.');
  }

  let mailboxOk = false;
  let mailboxCapacity: RecipePreflight['mailboxCapacity'] = null;
  try {
    const { getWorkspaceOutreachCapacity } = await import('./mailbox-pool.service.js');
    const cap = await getWorkspaceOutreachCapacity(workspaceId);
    mailboxCapacity = { activeMailboxes: cap.activeMailboxes, remainingToday: cap.remainingToday };
    mailboxOk = cap.activeMailboxes > 0;
    if (!mailboxOk) {
      reasons.push('No sending mailbox is connected. Connect Gmail or Outlook in Settings → Email Outreach first — recipe emails send from your own inbox.');
    }
  } catch {
    reasons.push('Could not check your sending mailbox. Try again in a moment.');
  }

  // Quote stage must belong to this workspace.
  if (recipe.key === 'quote-follow-up' && (cfg.stageId ?? '').trim()) {
    const stage = await (db as any).pipelineStage?.findUnique({
      where: { id: cfg.stageId.trim() },
      include: { pipeline: { select: { workspaceId: true } } },
    }).catch(() => null);
    if (!stage || stage.pipeline?.workspaceId !== workspaceId) {
      reasons.push('That quote stage does not belong to this workspace. Pick a stage from your pipeline.');
    }
  }

  return { ok: reasons.length === 0, reasons, planOk, mailboxOk, mailboxCapacity };
}

export interface InstalledRecipe {
  automationIds: string[];
  status: string;
}

export interface RecipeAccessOptions {
  /** Internal recipes (beta onboarding) are platform-admin only (item 1.2). */
  isPlatformAdmin?: boolean;
}

function visibleRecipe(recipe: Recipe, opts?: RecipeAccessOptions): boolean {
  return !recipe.internal || opts?.isPlatformAdmin === true;
}

export async function listRecipes(workspaceId: string, opts?: RecipeAccessOptions) {
  const automations = (await db.automation.findMany({
    where: { workspaceId },
    select: { id: true, name: true, status: true, triggerType: true, triggerConfig: true },
  })) as any[];
  const installed = new Map<string, InstalledRecipe>();
  for (const a of automations) {
    const key = (a.triggerConfig as any)?.recipeKey;
    if (typeof key !== 'string') continue;
    const entry: InstalledRecipe = installed.get(key) ?? { automationIds: [], status: a.status };
    entry.automationIds.push(a.id);
    // Any part ACTIVE → the recipe reads as active; all paused → paused.
    if (a.status === 'ACTIVE') entry.status = 'ACTIVE';
    else if (entry.status !== 'ACTIVE') entry.status = a.status;
    installed.set(key, entry);
  }
  // Preflight without config: plan + mailbox only (required-config reasons
  // are checked at activation, when the owner has filled the form).
  const base = await recipePreflight(workspaceId, RECIPES[0], {});
  return {
    preflight: {
      planOk: base.planOk,
      mailboxOk: base.mailboxOk,
      mailboxCapacity: base.mailboxCapacity,
      requiredPlan: EMAIL_AND_AUTOMATION_PLAN,
    },
    recipes: RECIPES.filter((r) => visibleRecipe(r, opts)).map((r) => ({
      key: r.key,
      name: r.name,
      who: r.who,
      what: r.what,
      prerequisites: r.prerequisites,
      configFields: r.configFields,
      stepsPreview: r.stepsPreview,
      internal: r.internal ?? false,
      installed: installed.get(r.key) ?? null,
    })),
  };
}

export class RecipePreflightError extends Error {
  reasons: string[];
  constructor(reasons: string[]) {
    super(reasons.join(' '));
    this.name = 'RecipePreflightError';
    this.reasons = reasons;
  }
}

/**
 * Activate a recipe: preflight first (creates nothing on failure), then
 * create the automation(s) ACTIVE. Already installed → returns the
 * existing automation(s) with alreadyInstalled, creating nothing.
 */
export async function activateRecipe(workspaceId: string, key: string, cfg: RecipeConfig, opts?: RecipeAccessOptions) {
  const recipe = getRecipe(key);
  // Internal recipes do not exist for non-platform-admins (item 1.2) —
  // checked before the already-installed shortcut so it cannot leak.
  if (!recipe || !visibleRecipe(recipe, opts)) throw new Error('Recipe not found.');

  const existing = (await db.automation.findMany({ where: { workspaceId } })) as any[];
  const already = existing.filter((a) => (a.triggerConfig as any)?.recipeKey === key);
  if (already.length > 0) {
    return { alreadyInstalled: true, automations: already };
  }

  const preflight = await recipePreflight(workspaceId, recipe, cfg);
  if (!preflight.ok) throw new RecipePreflightError(preflight.reasons);

  const built = recipe.build(cfg);
  const created: any[] = [];
  for (const b of built) {
    const automation = await db.automation.create({
      data: {
        workspaceId,
        name: b.name,
        status: 'ACTIVE',
        triggerType: b.triggerType as never,
        triggerConfig: { ...b.triggerConfig, recipeKey: key, recipeConfig: cfg } as never,
        canvasJson: b.canvasJson as never,
        reentryAllowed: b.reentryAllowed,
        reentryCooldownDays: b.reentryCooldownDays,
      },
    });
    created.push(automation);
  }
  return { alreadyInstalled: false, automations: created };
}

// ── Preview + send-test ──────────────────────────────────────────────────────

const SAMPLE_CONTACT = { firstName: 'Alex', lastName: 'Sample', email: 'alex@example.com', phone: null };

export function renderCanvasEmailSteps(
  canvasJson: unknown,
  companyName: string | null,
): { stepId: string; subject: string; body: string }[] {
  const nodes = ((canvasJson as any)?.nodes ?? []) as any[];
  return nodes
    .filter((n) => n.data?.stepType === 'SEND_EMAIL')
    .map((n) => ({
      stepId: n.id,
      subject: renderAutomationTemplate(String(n.data?.config?.subject ?? ''), SAMPLE_CONTACT, companyName),
      body: renderAutomationTemplate(String(n.data?.config?.body ?? ''), SAMPLE_CONTACT, companyName),
    }));
}

/** Preview a recipe's emails with sample data. Renders only — never sends. */
export function previewRecipe(key: string, cfg: RecipeConfig, opts?: RecipeAccessOptions) {
  const recipe = getRecipe(key);
  if (!recipe || !visibleRecipe(recipe, opts)) throw new Error('Recipe not found.');
  return recipe.build(cfg).map((b) => ({
    automationName: b.name,
    emails: renderCanvasEmailSteps(b.canvasJson, null),
  }));
}

/** Preview an installed automation's emails with sample data. Never sends. */
export async function previewAutomation(workspaceId: string, automationId: string) {
  const automation = await db.automation.findFirst({ where: { id: automationId, workspaceId } });
  if (!automation) throw new Error('Automation not found.');
  return {
    automationName: automation.name,
    emails: renderCanvasEmailSteps(automation.canvasJson, null),
  };
}

/**
 * Send the first email step to the requester's own inbox (the connected
 * mailbox's address — there is no arbitrary recipient). Labeled [TEST].
 * Throws a plain-words error when no mailbox is available.
 */
export async function sendAutomationTestToMe(workspaceId: string, automationId: string) {
  await assertPlan(workspaceId, EMAIL_AND_AUTOMATION_PLAN);
  const automation = await db.automation.findFirst({ where: { id: automationId, workspaceId } });
  if (!automation) throw new Error('Automation not found.');
  const emails = renderCanvasEmailSteps(automation.canvasJson, null);
  if (emails.length === 0) throw new Error('This automation has no email step to test.');
  const { subject, body } = emails[0];
  if (!subject.trim() || !body.trim()) throw new Error('The first email step has no subject or body yet.');
  // Item 1.7: test emails carry the business postal address, and are
  // blocked (with the settings path) when none is on file.
  const { requireWorkspaceMailingAddress, appendMailingAddressFooterText } =
    await import('./mailing-address.js');
  const mailingAddress = await requireWorkspaceMailingAddress(workspaceId);

  const { selectNextMailbox, recordSendSuccess, recordSendAuthError } = await import('./mailbox-pool.service.js');
  const mailbox = await selectNextMailbox(workspaceId);
  if (!mailbox || !mailbox.email) {
    throw new Error('No available sending mailbox (Gmail or Outlook) in this workspace, or today’s send limit is reached. Check Settings → Email Outreach.');
  }
  const testSubject = `[TEST] ${subject}`;
  const testBody = appendMailingAddressFooterText(
    `This is a test of "${automation.name}" sent to your own inbox. Sample data was used for the name.\n\n---\n\n${body}`,
    mailingAddress,
  );
  try {
    if (mailbox.provider === 'gmail') {
      const { sendGmailMessage } = await import('../channels/gmail.service.js');
      await sendGmailMessage(mailbox.id, mailbox.email, testSubject, testBody);
    } else if (mailbox.provider === 'outlook') {
      const { sendOutlookEmail } = await import('../channels/outlook.service.js');
      await sendOutlookEmail(mailbox.id, mailbox.email, testSubject, testBody);
    } else {
      throw new Error(`Unsupported mailbox provider: ${String((mailbox as any).provider)}`);
    }
    await recordSendSuccess(mailbox.id);
  } catch (err) {
    await recordSendAuthError(mailbox.id, err instanceof Error ? err.message : String(err)).catch(() => undefined);
    throw new Error(`Test send failed through ${mailbox.email}: ${err instanceof Error ? err.message : String(err)}`);
  }
  return { sentTo: mailbox.email, subject: testSubject };
}

// ── Bulk enroll + enrollments ────────────────────────────────────────────────

export const BULK_ENROLL_CAP = 200;

export async function bulkEnroll(
  workspaceId: string,
  automationId: string,
  input: { contactIds?: string[]; tag?: string },
) {
  await assertPlan(workspaceId, EMAIL_AND_AUTOMATION_PLAN);
  const automation = await db.automation.findFirst({ where: { id: automationId, workspaceId } });
  if (!automation) throw new Error('Automation not found.');
  if (automation.status !== 'ACTIVE') {
    throw new Error(`Automation is ${automation.status} — activate it before enrolling contacts.`);
  }

  let contactIds: string[] = [];
  if (Array.isArray(input.contactIds) && input.contactIds.length > 0) {
    contactIds = [...new Set(input.contactIds.filter((c) => typeof c === 'string' && c.trim()))];
  } else if (typeof input.tag === 'string' && input.tag.trim()) {
    const tag = input.tag.trim().toLowerCase();
    const contacts = (await db.contact.findMany({
      where: { workspaceId },
      select: { id: true, tagsJson: true },
    })) as any[];
    contactIds = contacts
      .filter((c) => {
        try {
          const tags = JSON.parse(c.tagsJson ?? '[]');
          return Array.isArray(tags) && tags.some((t: unknown) => String(t).toLowerCase() === tag);
        } catch { return false; }
      })
      .map((c) => c.id);
  } else {
    throw new Error('Provide contactIds or a tag to enroll.');
  }

  // Skip contacts already inside before applying the cap, so re-running a
  // capped bulk enroll reaches the rest instead of retrying the same head.
  const existing = (await db.automationEnrollment.findMany({
    where: { automationId },
    select: { contactId: true, exitedAt: true },
  })) as any[];
  const activeContactIds = new Set(existing.filter((e) => !e.exitedAt).map((e) => e.contactId));
  const candidates = contactIds.filter((id) => !activeContactIds.has(id));
  const skippedActive = contactIds.length - candidates.length;

  const capped = candidates.length > BULK_ENROLL_CAP;
  const toEnroll = candidates.slice(0, BULK_ENROLL_CAP);
  const results: { contactId: string; enrolled: boolean; reason?: string }[] = [];
  for (const contactId of toEnroll) {
    try {
      const enrollment = await enrollContactExplicit(workspaceId, automationId, contactId);
      results.push(enrollment
        ? { contactId, enrolled: true }
        : { contactId, enrolled: false, reason: 'Already active in this automation, or already ran it and re-entry is off / in cooldown.' });
    } catch (err) {
      results.push({ contactId, enrolled: false, reason: err instanceof Error ? err.message : 'Enrollment failed.' });
    }
  }
  return {
    totalMatched: contactIds.length,
    attempted: toEnroll.length,
    enrolled: results.filter((r) => r.enrolled).length,
    skippedActive,
    capped,
    cap: BULK_ENROLL_CAP,
    results,
  };
}

export async function listEnrollments(
  workspaceId: string,
  automationId: string,
  page = 1,
  pageSize = 50,
) {
  const automation = await db.automation.findFirst({
    where: { id: automationId, workspaceId },
    select: { id: true },
  });
  if (!automation) throw new Error('Automation not found.');
  const all = (await db.automationEnrollment.findMany({
    where: { automationId, workspaceId },
    orderBy: { enrolledAt: 'desc' },
  })) as any[];
  const counts = {
    total: all.length,
    active: all.filter((e) => !e.exitedAt && !e.lastError).length,
    waiting: all.filter((e) => !e.exitedAt && e.resumeAt && new Date(e.resumeAt) > new Date()).length,
    errored: all.filter((e) => !e.exitedAt && e.lastError).length,
    completed: all.filter((e) => e.exitReason === 'COMPLETED_ALL_STEPS' || e.exitReason === 'GOAL_MET').length,
    exited: all.filter((e) => e.exitedAt).length,
  };
  const start = Math.max(0, (page - 1) * pageSize);
  const slice = all.slice(start, start + pageSize);
  const contactIds = [...new Set(slice.map((e) => e.contactId))];
  const contacts = contactIds.length
    ? ((await db.contact.findMany({
        where: { id: { in: contactIds } },
        select: { id: true, firstName: true, lastName: true, email: true },
      })) as any[])
    : [];
  const byId = new Map(contacts.map((c) => [c.id, c]));
  return {
    counts,
    page,
    pageSize,
    enrollments: slice.map((e) => ({
      id: e.id,
      contactId: e.contactId,
      contactName: byId.has(e.contactId)
        ? [byId.get(e.contactId).firstName, byId.get(e.contactId).lastName].filter(Boolean).join(' ') || byId.get(e.contactId).email
        : null,
      contactEmail: byId.get(e.contactId)?.email ?? null,
      status: e.exitedAt ? 'exited' : e.lastError ? 'error' : e.resumeAt && new Date(e.resumeAt) > new Date() ? 'waiting' : 'active',
      currentStepId: e.currentStepId,
      resumeAt: e.resumeAt,
      lastError: e.lastError,
      attempts: e.attempts,
      enrolledAt: e.enrolledAt,
      exitedAt: e.exitedAt,
      exitReason: e.exitReason,
    })),
  };
}

/** Honest per-automation counts for the list (active vs completed vs errored). */
export async function automationCounts(workspaceId: string): Promise<Map<string, { active: number; completed: number; errored: number; total: number }>> {
  const enrollments = (await db.automationEnrollment.findMany({
    where: { workspaceId },
    select: { automationId: true, exitedAt: true, exitReason: true, lastError: true },
  })) as any[];
  const map = new Map<string, { active: number; completed: number; errored: number; total: number }>();
  for (const e of enrollments) {
    const entry = map.get(e.automationId) ?? { active: 0, completed: 0, errored: 0, total: 0 };
    entry.total += 1;
    if (!e.exitedAt && e.lastError) entry.errored += 1;
    else if (!e.exitedAt) entry.active += 1;
    if (e.exitReason === 'COMPLETED_ALL_STEPS' || e.exitReason === 'GOAL_MET') entry.completed += 1;
    map.set(e.automationId, entry);
  }
  return map;
}
