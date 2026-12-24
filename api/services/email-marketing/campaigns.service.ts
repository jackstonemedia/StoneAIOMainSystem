/**
 * Campaigns Service — Email Marketing Module
 *
 * CRUD for campaigns and templates.
 * Fan-out orchestration: resolves recipients from list/segment, creates
 * CampaignRecipient rows, and enqueues per-recipient jobs into BullMQ.
 *
 * Tenant isolation: all queries scoped to workspaceId from auth context.
 */

import { db } from '../../../infrastructure/database/client.js';
import { CampaignStatus, SubscriptionStatus, Prisma } from '@prisma/client';
import { emailMarketingSendQueue } from './email-send-worker.service.js';
import { evaluateSegment } from './audience.service.js';
import { coldSendContext } from './cold-outreach.service.js';
import { EMAIL_AND_AUTOMATION_PLAN } from '../billing/plans.js';

// ── Phase 0 safety: empty audience + scheduled blocked reason ───────────────

/** Thrown when a campaign's chosen audience resolves to nobody. Phase 0:
 * an empty audience NEVER falls back to all contacts — the send/schedule
 * is blocked with this plain reason and nobody is emailed. */
export class EmptyAudienceError extends Error {
  code = 'EMPTY_AUDIENCE';
  constructor(message = 'This campaign\'s audience is empty — nobody would receive it. Pick a list, segment, or smart list with contacts who have email addresses, then try again. No one was emailed.') {
    super(message);
    this.name = 'EmptyAudienceError';
  }
}

export function emptyAudienceMessage(campaign: { listId?: string | null; segmentId?: string | null; smartListId?: string | null }): string {
  if (campaign.smartListId) return 'The smart list chosen for this campaign has no contacts with email addresses, so nobody would receive it. Add contacts to the smart list or choose a different audience. No one was emailed.';
  if (campaign.listId) return 'The list chosen for this campaign has no subscribed contacts, so nobody would receive it. Add contacts to the list or choose a different audience. No one was emailed.';
  if (campaign.segmentId) return 'The segment chosen for this campaign matches no contacts, so nobody would receive it. Adjust the segment or choose a different audience. No one was emailed.';
  return 'No audience is chosen for this campaign, so nobody would receive it. Pick a list, segment, or smart list first. No one was emailed.';
}

/** Blocked reason for a due-but-unsent scheduled campaign, persisted in the
 * existing multiDayProgress JSON (merged, never clobbering plan data) so the
 * API/list can surface WHY instead of staying SCHEDULED silently. */
export function campaignBlockedReason(campaign: any): string | null {
  const v = campaign?.multiDayProgress?.blockedReason;
  return typeof v === 'string' && v.trim() ? v : null;
}

async function recordScheduledBlocked(workspaceId: string, campaignId: string, reason: string) {
  const campaign = await db.campaign.findFirst({
    where: { id: campaignId, workspaceId },
    select: { multiDayProgress: true },
  }).catch(() => null);
  const prev = (campaign?.multiDayProgress && typeof campaign.multiDayProgress === 'object')
    ? campaign.multiDayProgress as Record<string, any> : {};
  await db.campaign.updateMany({
    where: { id: campaignId, workspaceId },
    data: { multiDayProgress: { ...prev, blockedReason: reason, blockedAt: new Date().toISOString() } },
  }).catch(() => {});
}

async function clearScheduledBlocked(workspaceId: string, campaign: any) {
  if (!campaignBlockedReason(campaign)) return;
  const prev = { ...(campaign.multiDayProgress as Record<string, any>) };
  delete prev.blockedReason;
  delete prev.blockedAt;
  await db.campaign.updateMany({
    where: { id: campaign.id, workspaceId },
    data: { multiDayProgress: prev },
  }).catch(() => {});
}

// ── Template CRUD ─────────────────────────────────────────────────────────────

export async function createTemplate(
  workspaceId: string,
  name: string,
  blockJson: Record<string, any>
) {
  return db.emailTemplate.create({ data: { workspaceId, name, blockJson } });
}

export async function getTemplates(workspaceId: string) {
  return db.emailTemplate.findMany({
    where: { workspaceId },
    orderBy: { updatedAt: 'desc' },
  });
}

export async function getTemplate(workspaceId: string, templateId: string) {
  return db.emailTemplate.findFirst({ where: { id: templateId, workspaceId } });
}

export async function updateTemplate(
  workspaceId: string,
  templateId: string,
  data: { name?: string; blockJson?: Record<string, any> }
) {
  return db.emailTemplate.updateMany({
    where: { id: templateId, workspaceId },
    data,
  });
}

export async function deleteTemplate(workspaceId: string, templateId: string) {
  return db.emailTemplate.deleteMany({ where: { id: templateId, workspaceId } });
}

// ── Campaign CRUD ─────────────────────────────────────────────────────────────

async function assertOwnAudienceRefs(
  workspaceId: string,
  refs: { listId?: string | null; segmentId?: string | null; smartListId?: string | null },
): Promise<void> {
  if (refs.listId) {
    const row = await db.emailList.findFirst({ where: { id: refs.listId, workspaceId }, select: { id: true } });
    if (!row) throw new Error('List not found in this workspace');
  }
  if (refs.segmentId) {
    const row = await db.segment.findFirst({ where: { id: refs.segmentId, workspaceId }, select: { id: true } });
    if (!row) throw new Error('Segment not found in this workspace');
  }
  if (refs.smartListId) {
    const row = await db.smartList.findFirst({ where: { id: refs.smartListId, workspaceId }, select: { id: true } });
    if (!row) throw new Error('Smart list not found in this workspace');
  }
}


export async function createCampaign(
  workspaceId: string,
  data: {
    name: string;
    subject: string;
    blockJson: Record<string, any>;
    listId?: string | null;
    segmentId?: string | null;
    smartListId?: string | null;
    scheduledAtUtc?: Date | null;
    abTestConfig?: Record<string, any> | null;
  }
) {
  // Creating campaigns requires Plus (EMAIL_AND_AUTOMATION_PLAN).
  // Reads stay open; this gate covers routes, agent tools, and any
  // other caller in one place.
  const { assertPlan } = await import('../../middleware/plan-guard.js');
  await assertPlan(workspaceId, EMAIL_AND_AUTOMATION_PLAN);
  await assertOwnAudienceRefs(workspaceId, data);
  return db.campaign.create({
    data: {
      workspaceId,
      name: data.name,
      subject: data.subject,
      blockJson: data.blockJson,
      listId: data.listId || null,
      segmentId: data.segmentId || null,
      smartListId: data.smartListId || null,
      scheduledAtUtc: data.scheduledAtUtc || null,
      abTestConfig: data.abTestConfig ?? Prisma.JsonNull,
      status: CampaignStatus.DRAFT,
    },
  });
}

export async function resumeAndCompleteSending(workspaceId: string, campaignId: string) {
  const campaign = await db.campaign.findFirst({
    where: { id: campaignId, workspaceId },
  });
  if (!campaign) throw new Error('Campaign not found');

  const { processEmailSendJobDirectly } = await import('./email-send-worker.service.js');
  // M7: a resumed cold campaign still drips under the ramp cap.
  const coldCtx = await coldSendContext(workspaceId, campaignId);

  const recipients = await db.campaignRecipient.findMany({
    where: { campaignId },
  });

  if (recipients.length === 0) {
    const contactIds = await resolveCampaignRecipientContactIds(workspaceId, campaign);
    if (contactIds.length === 0) throw new EmptyAudienceError(emptyAudienceMessage(campaign as any));

    for (const contactId of contactIds) {
      const r = await db.campaignRecipient.create({
        data: { campaignId, contactId, status: 'PENDING' },
      });
      recipients.push(r);
    }
  }

  let queued = 0;
  let failed = 0;
  for (const recipient of recipients) {
    if (recipient.status === 'PENDING' || recipient.status === 'DEFERRED_DAILY_LIMIT') {
      if (!(await coldCtx.allowed())) continue;
      await coldCtx.jitter();
      const result = await processEmailSendJobDirectly({
        workspaceId,
        campaignId,
        campaignRecipientId: recipient.id,
        contactId: recipient.contactId,
        type: 'CAMPAIGN',
      });
      if (result.ok) {
        queued++;
      } else if (!result.deferred) {
        failed++;
        console.error(`[resumeAndCompleteSending] Send error for recipient ${recipient.id}:`, result.error);
      }
    }
  }

  const remaining = await db.campaignRecipient.count({ where: { campaignId, status: { in: ['PENDING', 'DEFERRED_DAILY_LIMIT'] } } }).catch(() => 0);
  await db.campaign.updateMany({
    where: { id: campaignId, workspaceId },
    data: { status: remaining > 0 ? CampaignStatus.SENDING : CampaignStatus.SENT, sentAtUtc: campaign.sentAtUtc || new Date() },
  });
  if (remaining > 0) return { queued, failed, deferred: remaining, status: 'SENDING' };

  // M3: the linked single email follows the campaign into SENT. Scoped to
  // kind 'scheduled' (the M3 single email); reaction emails (M5) own their
  // lifecycle. Regular campaigns have no CampaignEmail rows, so this is a
  // no-op for them. Without this, a sent email stayed 'scheduled' forever.
  await db.campaignEmail.updateMany({
    where: { campaignId, kind: 'scheduled' },
    data: { status: 'sent' },
  });

  // M4: a sequence's Email 1 reaching SENT enrolls its recipients into
  // RecipientStates (per-person timing from actual sent times). Never
  // throws — enroll failures are logged inside, never break completion.
  {
    const { enrollSequenceIfNeeded } = await import('./sequence-runner.service.js');
    await enrollSequenceIfNeeded(workspaceId, campaignId);
  }

  return { queued, failed, status: 'SENT' };
}

export async function getCampaigns(workspaceId: string) {
  const stuckSending = await db.campaign.findMany({
    where: { workspaceId, status: CampaignStatus.SENDING },
    select: { id: true, sentAtUtc: true },
  });

  for (const c of stuckSending) {
    try {
      await resumeAndCompleteSending(workspaceId, c.id);
    } catch (e) {
      // Phase 0: a failed resume is NOT a sent campaign. Leave it SENDING
      // (visible, retryable) instead of inventing a SENT state.
      console.error(`[getCampaigns] Auto-recovery error for campaign ${c.id}:`, e);
    }
  }

  const campaigns = await db.campaign.findMany({
    where: { workspaceId },
    orderBy: { updatedAt: 'desc' },
    include: {
      _count: { select: { recipients: true } },
    },
  });

  if (campaigns.length === 0) return [];

  const campaignIds = campaigns.map(c => c.id);

  const [openGroup, clickGroup, recipientStats, eventStats] = await Promise.all([
    db.emailEvent.groupBy({
      by: ['campaignId', 'contactId'],
      where: { workspaceId, campaignId: { in: campaignIds }, eventType: 'OPENED' },
    }),
    db.emailEvent.groupBy({
      by: ['campaignId', 'contactId'],
      where: { workspaceId, campaignId: { in: campaignIds }, eventType: 'CLICKED' },
    }),
    db.campaignRecipient.groupBy({
      by: ['campaignId', 'status'],
      where: { campaignId: { in: campaignIds } },
      _count: { _all: true },
    }),
    db.emailEvent.groupBy({
      by: ['campaignId', 'eventType'],
      where: { workspaceId, campaignId: { in: campaignIds } },
      _count: { _all: true },
    }),
  ]);

  const uniqueOpensMap: Record<string, number> = {};
  for (const item of openGroup) {
    if (item.campaignId) {
      uniqueOpensMap[item.campaignId] = (uniqueOpensMap[item.campaignId] || 0) + 1;
    }
  }

  const uniqueClicksMap: Record<string, number> = {};
  for (const item of clickGroup) {
    if (item.campaignId) {
      uniqueClicksMap[item.campaignId] = (uniqueClicksMap[item.campaignId] || 0) + 1;
    }
  }

  const sentMap: Record<string, number> = {};
  for (const r of recipientStats) {
    if (r.status === 'SENT') {
      sentMap[r.campaignId] = (sentMap[r.campaignId] || 0) + r._count._all;
    }
  }

  const bouncedMap: Record<string, number> = {};
  const repliedMap: Record<string, number> = {};
  for (const ev of eventStats) {
    if (!ev.campaignId) continue;
    if (ev.eventType === 'SENT') {
      sentMap[ev.campaignId] = Math.max(sentMap[ev.campaignId] || 0, ev._count._all);
    } else if (ev.eventType === 'BOUNCED') {
      bouncedMap[ev.campaignId] = (bouncedMap[ev.campaignId] || 0) + ev._count._all;
    } else if (ev.eventType === 'REPLIED') {
      repliedMap[ev.campaignId] = (repliedMap[ev.campaignId] || 0) + ev._count._all;
    }
  }

  return campaigns.map(c => {
    // Phase 0 honest stats: sent is only recipients/events that actually
    // sent (pending/held never count, SENT status alone proves nothing);
    // delivered is the sent-minus-bounced estimate — Gmail gives no
    // delivery receipt, so it is labeled, never invented from opens.
    const sentCount = sentMap[c.id] || 0;
    const bounced = bouncedMap[c.id] || 0;
    const deliveredEstimate = Math.max(0, sentCount - bounced);
    const uniqueOpens = uniqueOpensMap[c.id] || 0;
    const uniqueClicks = uniqueClicksMap[c.id] || 0;
    const openRate = deliveredEstimate > 0 ? uniqueOpens / deliveredEstimate : 0;
    const clickRate = deliveredEstimate > 0 ? uniqueClicks / deliveredEstimate : 0;

    return {
      ...c,
      blockedReason: campaignBlockedReason(c),
      stats: {
        sent: sentCount,
        bounced,
        replied: repliedMap[c.id] || 0,
        delivered: deliveredEstimate,
        deliveredEstimate,
        deliveredNote: 'Estimate: sent minus bounced. Gmail does not confirm delivery.',
        uniqueOpens,
        uniqueClicks,
        openRate: Number(openRate.toFixed(4)),
        clickRate: Number(clickRate.toFixed(4)),
      },
    };
  });
}

export async function getCampaign(workspaceId: string, campaignId: string) {
  const campaign = await db.campaign.findFirst({
    where: { id: campaignId, workspaceId },
    include: { recipients: { select: { id: true, status: true, variant: true } } },
  });
  return campaign ? { ...campaign, blockedReason: campaignBlockedReason(campaign) } : campaign;
}

export async function updateCampaign(
  workspaceId: string,
  campaignId: string,
  data: {
    name?: string;
    subject?: string;
    blockJson?: Record<string, any>;
    listId?: string | null;
    segmentId?: string | null;
    smartListId?: string | null;
    scheduledAtUtc?: Date | null;
    abTestConfig?: Record<string, any> | null;
  }
) {
  const campaign = await db.campaign.findFirst({
    where: { id: campaignId, workspaceId },
    select: { status: true },
  });
  if (!campaign) throw new Error('Campaign not found');
  await assertOwnAudienceRefs(workspaceId, data);

  return db.campaign.updateMany({
    where: { id: campaignId, workspaceId },
    data: {
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.subject !== undefined ? { subject: data.subject } : {}),
      ...(data.blockJson !== undefined ? { blockJson: data.blockJson } : {}),
      ...(data.listId !== undefined ? { listId: data.listId } : {}),
      ...(data.segmentId !== undefined ? { segmentId: data.segmentId } : {}),
      ...(data.smartListId !== undefined ? { smartListId: data.smartListId } : {}),
      ...(data.scheduledAtUtc !== undefined ? { scheduledAtUtc: data.scheduledAtUtc } : {}),
      ...(data.abTestConfig !== undefined ? { abTestConfig: data.abTestConfig ?? Prisma.JsonNull } : {}),
      ...(campaign.status === CampaignStatus.SENT ? { status: CampaignStatus.DRAFT } : {}),
    },
  });
}

export async function deleteCampaign(workspaceId: string, campaignId: string) {
  const campaign = await db.campaign.findFirst({
    where: { id: campaignId, workspaceId },
    select: { status: true },
  });
  if (!campaign) throw new Error('Campaign not found');
  if (campaign.status === CampaignStatus.SENDING) {
    throw new Error('Cannot delete a campaign while it is SENDING');
  }
  return db.campaign.deleteMany({ where: { id: campaignId, workspaceId } });
}

// ── Campaign sending ──────────────────────────────────────────────────────────

/**
 * Validates that the workspace has a mailing address configured.
 * Blocks sending if not — required by CAN-SPAM / section 2.6.
 */
async function validateMailingAddress(workspaceId: string) {
  // Item 1.7: the real BusinessProfile postal address, or a blocked send
  // naming the settings path. (This used to return the workspace name and
  // validate nothing.)
  const { requireWorkspaceMailingAddress } = await import('./mailing-address.js');
  return requireWorkspaceMailingAddress(workspaceId);
}

/**
 * Resolves the full list of contact IDs who will receive this campaign.
 * Checks SubscriptionStatus = SUBSCRIBED only; suppression checked at per-send time.
 */
async function resolveRecipientContactIds(
  workspaceId: string,
  listId: string | null | undefined,
  segmentId: string | null | undefined,
  smartListId: string | null | undefined
): Promise<string[]> {
  // Phase 0: the chosen audience is exact. A list/segment/smart list that
  // resolves to zero returns zero — it NEVER falls back to all contacts,
  // and no audience chosen also means zero. Callers block the send with
  // EmptyAudienceError. (Direct-recipient drafts are handled by
  // resolveCampaignRecipientContactIds before this is reached.)
  const targetSmartListId = smartListId || (listId ? await checkSmartListId(workspaceId, listId) : null);

  if (targetSmartListId) {
    const { getSmartListContacts } = await import('../crm.service.js');
    const res = await getSmartListContacts(targetSmartListId, workspaceId, 1, 100000);
    const contacts = res?.contacts ?? [];
    return contacts.filter((c: any) => c.email && c.email.includes('@')).map((c: any) => c.id);
  }

  if (listId) {
    const memberships = await db.contactListMembership.findMany({
      where: {
        workspaceId,
        listId,
        status: SubscriptionStatus.SUBSCRIBED,
      },
      select: { contactId: true },
    });
    return memberships.map(m => m.contactId);
  }

  if (segmentId) {
    const segment = await db.segment.findFirst({
      where: { id: segmentId, workspaceId },
    });
    if (!segment) return [];
    return evaluateSegment(workspaceId, segment.filterDefinition as any);
  }

  return [];
}

/**
 * Resolves the contact ids a campaign will actually send to.
 *
 * A campaign with direct CampaignRecipient rows and no list / segment /
 * smartList audience — e.g. a CRM bulk-email draft, built from the contacts
 * the user selected — sends to exactly those contacts, never the
 * anyone else (Phase 0 removed the all-contacts fallback). A set audience
 * always wins over direct rows: picking a list in the editor changes the
 * audience, and the direct rows stop being the resolution.
 *
 * Direct rows are filtered to contacts that still have a valid email and
 * deduplicated; a contact whose email was removed since the draft was
 * built is skipped, not sent to.
 */
export async function resolveCampaignRecipientContactIds(
  workspaceId: string,
  campaign: { id: string; listId?: string | null; segmentId?: string | null; smartListId?: string | null }
): Promise<string[]> {
  const listId = (campaign as any).listId ?? null;
  const segmentId = (campaign as any).segmentId ?? null;
  const smartListId = (campaign as any).smartListId ?? null;
  if (!listId && !segmentId && !smartListId) {
    const direct = await db.campaignRecipient.findMany({
      where: { campaignId: campaign.id },
      select: { contactId: true },
    });
    if (direct.length > 0) {
      const ids = [...new Set(direct.map((r) => r.contactId))];
      const contacts = await db.contact.findMany({
        where: { id: { in: ids }, workspaceId },
        select: { id: true, email: true },
      });
      return contacts
        .filter((c) => c.email && c.email.trim() && c.email.includes('@'))
        .map((c) => c.id);
    }
  }
  return resolveRecipientContactIds(workspaceId, listId, segmentId, smartListId);
}

async function checkSmartListId(workspaceId: string, id: string): Promise<string | null> {
  const sl = await db.smartList.findFirst({ where: { id, workspaceId }, select: { id: true } });
  return sl ? sl.id : null;
}

/**
 * Generates the multi-day outreach plan for a campaign based on active mailbox capacity.
 */
export async function getCampaignOutreachPlan(workspaceId: string, campaignId: string) {
  const campaign = await db.campaign.findFirst({
    where: { id: campaignId, workspaceId },
  });
  if (!campaign) throw new Error('Campaign not found');

  const contactIds = await resolveCampaignRecipientContactIds(workspaceId, campaign);

  const { getWorkspaceOutreachCapacity } = await import('./mailbox-pool.service.js');
  const capacity = await getWorkspaceOutreachCapacity(workspaceId);

  const { planCampaignMultiDaySchedule } = await import('./outreach-scheduler.service.js');
  const dailyLimit = capacity.totalDailyLimit > 0 ? capacity.totalDailyLimit : 40;
  const plan = planCampaignMultiDaySchedule(contactIds, dailyLimit, new Date());

  return {
    campaignId,
    recipientCount: contactIds.length,
    capacity,
    // Phase 0: rotation and Stone's per-mailbox daily cap are explicit in
    // the API, never silent — sends rotate least-used-first across the
    // listed inboxes, each capped at its dailySendLimit (default 40/day).
    mailboxRotation: 'least-used-first',
    defaultDailySendLimit: 40,
    plan,
  };
}

/**
 * Transitions a DRAFT/SCHEDULED campaign to SENDING and fans out
 * sends respecting multi-inbox capacity and multi-day scheduling.
 */
export async function sendCampaign(
  workspaceId: string,
  campaignId: string
): Promise<{ queued: number; failed?: number; totalDays?: number; multiDay?: boolean }> {
  // Sending campaigns requires Plus (EMAIL_AND_AUTOMATION_PLAN). This
  // covers routes, agent tools, and the scheduled cron in one place.
  const { assertPlan } = await import('../../middleware/plan-guard.js');
  await assertPlan(workspaceId, EMAIL_AND_AUTOMATION_PLAN);
  const campaign = await db.campaign.findFirst({
    where: { id: campaignId, workspaceId },
  });
  if (!campaign) throw new Error('Campaign not found');
  // Defense in depth for rows written before audience validation existed.
  await assertOwnAudienceRefs(workspaceId, campaign as any);
  if (campaign.status === CampaignStatus.CANCELLED) throw new Error('Campaign is cancelled');

  // Item 1.7: no postal address = no send, before any state changes.
  await validateMailingAddress(workspaceId);

  if (campaign.status === CampaignStatus.SENDING) {
    return resumeAndCompleteSending(workspaceId, campaignId);
  }

  // Validate active outreach mailbox capacity (Gmail / Outlook)
  const { getWorkspaceOutreachCapacity } = await import('./mailbox-pool.service.js');
  const capacity = await getWorkspaceOutreachCapacity(workspaceId);

  if (capacity.activeMailboxes === 0) {
    throw new Error('No active Gmail or Outlook mailbox connected. Please connect an outreach mailbox in Settings → Channels before launching.');
  }

  // Resolve the audience BEFORE the SENT-clear below deletes the direct
  // recipient rows: a re-send must go to the same contacts the draft was
  // built for, never anyone else.
  const contactIds = await resolveCampaignRecipientContactIds(workspaceId, campaign);

  // Phase 0: empty audience blocks BEFORE any state change — status stays
  // as-is, no recipient rows are created or cleared, nobody is emailed.
  if (contactIds.length === 0) {
    throw new EmptyAudienceError(emptyAudienceMessage(campaign as any));
  }
  await clearScheduledBlocked(workspaceId, campaign);

  // If already SENT, clear old recipient records to execute a fresh send
  if (campaign.status === CampaignStatus.SENT) {
    await db.campaignRecipient.deleteMany({ where: { campaignId } });
  }

  // Transition to SENDING
  await db.campaign.updateMany({
    where: { id: campaignId, workspaceId },
    data: { status: CampaignStatus.SENDING },
  });

  // M3: the linked single email follows the campaign into SENDING (scoped
  // to kind 'scheduled'; a no-op for regular campaigns, which have no
  // CampaignEmail rows).
  await db.campaignEmail.updateMany({
    where: { campaignId, kind: 'scheduled' },
    data: { status: 'sending' },
  });

  // The resolved list is the single source of truth: drop any rows the
  // draft already carries (e.g. a bulk-email draft's direct rows) before
  // the branches below create the resolved ones, so no contact is ever
  // rowed — and emailed — twice.
  await db.campaignRecipient.deleteMany({ where: { campaignId } });

  // Apply Multi-Day Schedule Planning
  const { planCampaignMultiDaySchedule, applyCampaignMultiDaySchedule } = await import('./outreach-scheduler.service.js');
  const schedulePlan = planCampaignMultiDaySchedule(contactIds, capacity.totalDailyLimit, new Date());
  await applyCampaignMultiDaySchedule(campaignId, schedulePlan);

  // Create CampaignRecipient rows and process sends
  const { processEmailSendJobDirectly } = await import('./email-send-worker.service.js');
  let queued = 0;
  let failed = 0;
  const errors: string[] = [];

  const abConfig = campaign.abTestConfig as any;
  const isAbTest = abConfig && abConfig.enabled;

  // M7: cold campaigns drip under the daily ramp cap. The gate is checked
  // before every send below; at-cap recipients stay PENDING (never failed)
  // and the drip tick finishes them day by day.
  const coldCtx = await coldSendContext(workspaceId, campaignId);

  if (isAbTest) {
    const testPct = Number(abConfig.splitPercentage ?? abConfig.testPercentage ?? 100);
    // Shuffle contacts
    const shuffled = [...contactIds].sort(() => Math.random() - 0.5);

    let variantAIds: string[] = [];
    let variantBIds: string[] = [];
    let heldIds: string[] = [];

    if (testPct >= 100) {
      // 50/50 full split
      const half = Math.ceil(shuffled.length / 2);
      variantAIds = shuffled.slice(0, half);
      variantBIds = shuffled.slice(half);
    } else {
      // Sample split with holdout
      const sampleCount = Math.max(2, Math.round((shuffled.length * testPct) / 100));
      const halfSample = Math.floor(sampleCount / 2);
      variantAIds = shuffled.slice(0, halfSample);
      variantBIds = shuffled.slice(halfSample, halfSample * 2);
      heldIds = shuffled.slice(halfSample * 2);
    }

    // Create and send Variant A
    for (const contactId of variantAIds) {
      const recipient = await db.campaignRecipient.create({
        data: {
          campaignId,
          contactId,
          variant: 'A',
          status: 'PENDING',
        },
      });

      // M7: at-cap recipients stay PENDING for the drip tick (never failed).
      if (!(await coldCtx.allowed())) continue;
      await coldCtx.jitter();
      const result = await processEmailSendJobDirectly({
        workspaceId,
        campaignId,
        campaignRecipientId: recipient.id,
        contactId,
        type: 'CAMPAIGN',
      });

      if (result.ok) queued++;
      else if (!result.deferred) {
        failed++;
        if (result.error) errors.push(result.error);
      }
    }

    // Create and send Variant B
    for (const contactId of variantBIds) {
      const recipient = await db.campaignRecipient.create({
        data: {
          campaignId,
          contactId,
          variant: 'B',
          status: 'PENDING',
        },
      });

      // M7: at-cap recipients stay PENDING for the drip tick (never failed).
      if (!(await coldCtx.allowed())) continue;
      await coldCtx.jitter();
      const result = await processEmailSendJobDirectly({
        workspaceId,
        campaignId,
        campaignRecipientId: recipient.id,
        contactId,
        type: 'CAMPAIGN',
      });

      if (result.ok) queued++;
      else if (!result.deferred) {
        failed++;
        if (result.error) errors.push(result.error);
      }
    }

    // Create Held recipients for future winner rollout
    for (const contactId of heldIds) {
      await db.campaignRecipient.create({
        data: {
          campaignId,
          contactId,
          variant: null,
          status: 'HOLD',
        },
      });
    }

    // Update A/B config status to testing
    await db.campaign.updateMany({
      where: { id: campaignId, workspaceId },
      data: {
        abTestConfig: {
          ...abConfig,
          status: 'testing',
          startedAt: new Date().toISOString(),
        },
      },
    });
  } else {
    // Standard Broadcast (non A/B)
    // M7: cold broadcasts send in shuffled order (randomized spacing).
    const broadcastOrder = coldCtx.isCold ? [...contactIds].sort(() => Math.random() - 0.5) : contactIds;
    for (const contactId of broadcastOrder) {
      const recipient = await db.campaignRecipient.create({
        data: {
          campaignId,
          contactId,
          variant: 'A',
          status: 'PENDING',
        },
      });

      // M7: at-cap recipients stay PENDING for the drip tick (never failed).
      if (!(await coldCtx.allowed())) continue;
      await coldCtx.jitter();
      const result = await processEmailSendJobDirectly({
        workspaceId,
        campaignId,
        campaignRecipientId: recipient.id,
        contactId,
        type: 'CAMPAIGN',
      });

      if (result.ok) {
        queued++;
      } else if (!result.deferred) {
        failed++;
        if (result.error) errors.push(result.error);
        console.error(`[sendCampaign] Send failed for contact ${contactId}:`, result.error);
      }
    }
  }

  const remainingRecipients = await db.campaignRecipient.count({ where: { campaignId, status: { in: ['PENDING', 'DEFERRED_DAILY_LIMIT'] } } }).catch(() => 0);
  // Update campaign status
  if (schedulePlan.totalDays > 1 || remainingRecipients > 0) {
    await db.campaign.updateMany({
      where: { id: campaignId, workspaceId },
      data: { status: CampaignStatus.SENDING, sentAtUtc: campaign.sentAtUtc || new Date() },
    });
  } else {
    await db.campaign.updateMany({
      where: { id: campaignId, workspaceId },
      data: { status: CampaignStatus.SENT, sentAtUtc: new Date() },
    });
  }

  // M3: the linked single email follows the campaign into SENT (scoped to
  // kind 'scheduled'; see the resumeAndCompleteSending transition above).
  // This runs before the all-failed throw below, so the email agrees with
  // its campaign even when every recipient failed; per-recipient outcomes
  // live on CampaignRecipient.
  await db.campaignEmail.updateMany({
    where: { campaignId, kind: 'scheduled' },
    data: { status: 'sent' },
  });

  // M4: enroll a sequence's Email 1 recipients (see resumeAndCompleteSending).
  {
    const { enrollSequenceIfNeeded } = await import('./sequence-runner.service.js');
    await enrollSequenceIfNeeded(workspaceId, campaignId);
  }

  if (queued === 0 && failed > 0) {
    // All sends failed — surface the first error to the client
    throw new Error(`All ${failed} email send(s) failed. First error: ${errors[0] || 'Unknown error'}`);
  }

  return { queued, failed, totalDays: schedulePlan.totalDays, multiDay: schedulePlan.totalDays > 1 };
}

export async function processScheduledCampaigns() {
  try {
    const dueCampaigns = await db.campaign.findMany({
      where: {
        status: CampaignStatus.SCHEDULED,
        scheduledAtUtc: { lte: new Date() },
      },
    });

    for (const campaign of dueCampaigns) {
      console.log(`[ScheduledCampaigns] Processing due campaign ${campaign.id}`);
      try {
        await sendCampaign(campaign.workspaceId, campaign.id);
      } catch (err) {
        // e.g. postal address removed after scheduling — that campaign
        // stays SCHEDULED and blocked; the rest still process. Phase 0:
        // the reason is persisted and surfaced, never silent.
        const reason = err instanceof Error ? err.message : String(err);
        console.error(`[ScheduledCampaigns] Campaign ${campaign.id} blocked:`, reason);
        await recordScheduledBlocked(campaign.workspaceId, campaign.id, reason);
      }
    }

    // Check active A/B tests with autoRollout enabled
    const activeAbCampaigns = await db.campaign.findMany({
      where: {
        status: CampaignStatus.SENT,
        abTestConfig: { not: Prisma.JsonNull },
      },
    });

    const now = Date.now();
    for (const camp of activeAbCampaigns) {
      const ab = camp.abTestConfig as any;
      if (ab?.enabled && ab?.status === 'testing' && ab?.autoRollout && !ab?.winnerVariant) {
        const startedAt = ab.startedAt ? new Date(ab.startedAt).getTime() : (camp.sentAtUtc ? new Date(camp.sentAtUtc).getTime() : 0);
        const evalHours = ab.autoSelectAfterHours || ab.evaluationHours || 24;
        const evalMs = evalHours * 60 * 60 * 1000;

        if (startedAt > 0 && (now - startedAt) >= evalMs) {
          console.log(`[ABTestAutoRollout] Evaluating winner for campaign ${camp.id}`);
          const analytics = await getCampaignAnalytics(camp.workspaceId, camp.id);
          const winner = analytics.abTest?.significance?.winner;
          if (winner === 'A' || winner === 'B') {
            await selectABTestWinner(camp.workspaceId, camp.id, winner, false);
            console.log(`[ABTestAutoRollout] Rolled out winning variant ${winner} for campaign ${camp.id}`);
          }
        }
      }
    }
  } catch (err) {
    console.error('[ScheduledCampaigns] Error processing scheduled campaigns:', err);
  }
}

export async function scheduleCampaign(
  workspaceId: string,
  campaignId: string,
  scheduledAtUtc: Date
) {
  await validateMailingAddress(workspaceId);
  const campaign = await db.campaign.findFirst({
    where: { id: campaignId, workspaceId },
  });
  if (!campaign) throw new Error('Campaign not found');
  if (campaign.status !== CampaignStatus.DRAFT) {
    throw new Error(`Only a draft campaign can be scheduled — this campaign is ${campaign.status}.`);
  }
  await assertOwnAudienceRefs(workspaceId, campaign as any);
  // Phase 0: an empty audience blocks scheduling too, with the same plain
  // reason — never schedule a campaign that would email everyone or no one.
  const contactIds = await resolveCampaignRecipientContactIds(workspaceId, campaign);
  if (contactIds.length === 0) {
    throw new EmptyAudienceError(emptyAudienceMessage(campaign as any));
  }
  await clearScheduledBlocked(workspaceId, campaign);
  const result = await db.campaign.updateMany({
    where: { id: campaignId, workspaceId, status: CampaignStatus.DRAFT },
    data: { status: CampaignStatus.SCHEDULED, scheduledAtUtc },
  });
  return { ...result, recipientCount: contactIds.length, scheduledAtUtc };
}

export async function cancelCampaign(workspaceId: string, campaignId: string) {
  return db.campaign.updateMany({
    where: {
      id: campaignId,
      workspaceId,
      status: { in: [CampaignStatus.DRAFT, CampaignStatus.SCHEDULED] },
    },
    data: { status: CampaignStatus.CANCELLED },
  });
}

// ── MJML Preview endpoint helper ──────────────────────────────────────────────

export async function previewCampaignHtml(
  workspaceId: string,
  campaignId: string,
  variant: 'A' | 'B' = 'A'
): Promise<string> {
  const campaign = await db.campaign.findFirst({
    where: { id: campaignId, workspaceId },
  });
  if (!campaign) throw new Error('Campaign not found');

  const abConfig = campaign.abTestConfig as any;
  let rawBody = '';

  if (abConfig?.enabled && variant === 'B' && abConfig.bodyHtmlB?.trim()) {
    rawBody = abConfig.bodyHtmlB;
  } else if (abConfig?.enabled && variant === 'A' && abConfig.bodyHtmlA?.trim()) {
    rawBody = abConfig.bodyHtmlA;
  } else {
    const bj = campaign.blockJson as any;
    if (typeof bj === 'string') rawBody = bj;
    else if (bj?.html) rawBody = bj.html;
    else if (bj?.body) rawBody = bj.body;
    else if (bj?.text) rawBody = bj.text;
  }

  if (!rawBody.trim()) {
    rawBody = (variant === 'B' && abConfig?.subjectB) ? abConfig.subjectB : (campaign.subject || 'Campaign Message');
  }

  // Item 1.8: same placeholder replacement as the sender, incl.
  // {{contact.first_name | fallback:"there"}} (sample contact = John Doe).
  const { replaceEmailPlaceholders } = await import('./mjml-compiler.service.js');
  let emailHtml = replaceEmailPlaceholders(rawBody, {
    contact: { first_name: 'John', last_name: 'Doe', email: 'john.doe@example.com', phone: '+1 (555) 234-5678' },
    businessName: 'Acme Corp',
  });

  if (!emailHtml.includes('<') || !emailHtml.includes('>')) {
    emailHtml = `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 15px; color: #111827; line-height: 1.6;">${emailHtml.replace(/\n/g, '<br/>')}</div>`;
  }

  // Item 1.7: preview footer shows the REAL postal address, or an honest
  // add-it notice — never a fake preview address.
  const { getWorkspaceMailingAddress, appendMailingAddressFooterHtml, missingMailingAddressPreviewHtml } =
    await import('./mailing-address.js');
  const mailingAddress = await getWorkspaceMailingAddress(workspaceId).catch(() => null);
  emailHtml = mailingAddress
    ? appendMailingAddressFooterHtml(emailHtml, mailingAddress)
    : `${emailHtml}${missingMailingAddressPreviewHtml()}`;

  return emailHtml;
}

// ── Winner Selection & Rollout ────────────────────────────────────────────────

export async function selectABTestWinner(
  workspaceId: string,
  campaignId: string,
  winnerVariant: 'A' | 'B',
  manual = true
) {
  const campaign = await db.campaign.findFirst({
    where: { id: campaignId, workspaceId },
  });
  if (!campaign) throw new Error('Campaign not found');
  await validateMailingAddress(workspaceId);

  const abConfig = (campaign.abTestConfig as any) || {};
  const updatedAbConfig = {
    ...abConfig,
    winnerVariant,
    winnerId: winnerVariant.toLowerCase(),
    status: 'completed',
    decidedAt: new Date().toISOString(),
    decidedBy: manual ? 'manual' : 'auto',
  };

  await db.campaign.updateMany({
    where: { id: campaignId, workspaceId },
    data: {
      abTestConfig: updatedAbConfig,
    },
  });

  // Find all recipients currently in HOLD status
  const heldRecipients = await db.campaignRecipient.findMany({
    where: { campaignId, status: 'HOLD' },
  });

  let rolledOut = 0;
  let failed = 0;

  if (heldRecipients.length > 0) {
    const { processEmailSendJobDirectly } = await import('./email-send-worker.service.js');
    for (const r of heldRecipients) {
      await db.campaignRecipient.updateMany({
        where: { id: r.id },
        data: { variant: winnerVariant, status: 'PENDING' },
      });

      const result = await processEmailSendJobDirectly({
        workspaceId,
        campaignId,
        campaignRecipientId: r.id,
        contactId: r.contactId,
        type: 'CAMPAIGN',
      });

      if (result.ok) rolledOut++;
      else failed++;
    }
  }

  return {
    success: true,
    winnerVariant,
    rolledOutCount: rolledOut,
    failedCount: failed,
    abTestConfig: updatedAbConfig,
  };
}

// ── Analytics ─────────────────────────────────────────────────────────────────

export async function getCampaignAnalytics(workspaceId: string, campaignId: string) {
  // Confirm the campaign belongs to this workspace
  const campaign = await db.campaign.findFirst({
    where: { id: campaignId, workspaceId },
    select: { id: true, name: true, subject: true, status: true, sentAtUtc: true, abTestConfig: true },
  });
  if (!campaign) throw new Error('Campaign not found');

  const [
    sentEvents,
    recipientCount,
    sentRecipients,
    totalOpens,
    uniqueOpens,
    totalClicks,
    uniqueClicks,
    hardBounces,
    softBounces,
    repliedEvents,
    unsubscribes,
    allRecipients,
    allEvents,
  ] = await Promise.all([
    db.emailEvent.count({ where: { workspaceId, campaignId, eventType: 'SENT' } }),
    db.campaignRecipient.count({ where: { campaignId } }),
    db.campaignRecipient.count({ where: { campaignId, status: 'SENT' } }),
    db.emailEvent.count({ where: { workspaceId, campaignId, eventType: 'OPENED' } }),
    db.emailEvent.groupBy({ by: ['contactId'], where: { workspaceId, campaignId, eventType: 'OPENED' } }).then(r => r.length),
    db.emailEvent.count({ where: { workspaceId, campaignId, eventType: 'CLICKED' } }),
    db.emailEvent.groupBy({ by: ['contactId'], where: { workspaceId, campaignId, eventType: 'CLICKED' } }).then(r => r.length),
    db.emailEvent.count({ where: { workspaceId, campaignId, eventType: 'BOUNCED', linkUrl: 'hard' } }),
    db.emailEvent.count({ where: { workspaceId, campaignId, eventType: 'BOUNCED', linkUrl: 'soft' } }),
    db.emailEvent.groupBy({ by: ['contactId'], where: { workspaceId, campaignId, eventType: 'REPLIED' } }).then(r => r.length),
    db.emailEvent.count({ where: { workspaceId, campaignId, eventType: 'UNSUBSCRIBED' } }),
    db.campaignRecipient.findMany({
      where: { campaignId },
      select: { id: true, contactId: true, variant: true, status: true, sentAt: true },
    }),
    db.emailEvent.findMany({
      where: { workspaceId, campaignId },
      select: { contactId: true, eventType: true, occurredAt: true },
    }),
  ]);

  // Phase 0 honest metrics. Sent = recipients/events that actually sent
  // (pending/held/failed rows in recipientCount never count). Gmail gives
  // no delivery receipt and DELIVERED events are never created, so
  // delivered is ONLY the sent-minus-bounced estimate, labeled as such —
  // never max()-invented from opens/clicks. Complaints are not reported
  // by Gmail at all: null, not a fake zero.
  const sent = Math.max(sentEvents, sentRecipients);
  const bounced = hardBounces + softBounces;
  const delivered = Math.max(0, sent - bounced);

  const openRate = delivered > 0 ? (uniqueOpens / delivered) : 0;
  const clickRate = delivered > 0 ? (uniqueClicks / delivered) : 0;
  const clickToOpenRate = uniqueOpens > 0 ? (uniqueClicks / uniqueOpens) : 0;

  // A/B Test Variant Metrics Breakdown
  const abConfig = (campaign.abTestConfig as any);
  let abTestAnalytics: any = null;

  if (abConfig && abConfig.enabled) {
    const openedContactIds = new Set(allEvents.filter(e => e.eventType === 'OPENED').map(e => e.contactId));
    const clickedContactIds = new Set(allEvents.filter(e => e.eventType === 'CLICKED').map(e => e.contactId));
    const bouncedContactIds = new Set(allEvents.filter(e => e.eventType === 'BOUNCED').map(e => e.contactId));
    const unsubscribedContactIds = new Set(allEvents.filter(e => e.eventType === 'UNSUBSCRIBED').map(e => e.contactId));

    const recipientsA = allRecipients.filter(r => r.variant === 'A' || !r.variant);
    const recipientsB = allRecipients.filter(r => r.variant === 'B');
    const heldRecipients = allRecipients.filter(r => r.status === 'HOLD');

    const sentA = recipientsA.filter(r => r.status === 'SENT').length;
    const sentB = recipientsB.filter(r => r.status === 'SENT').length;

    const uniqueOpensA = recipientsA.filter(r => openedContactIds.has(r.contactId)).length;
    const uniqueOpensB = recipientsB.filter(r => openedContactIds.has(r.contactId)).length;
    const totalOpensA = allEvents.filter(e => e.eventType === 'OPENED' && recipientsA.some(r => r.contactId === e.contactId)).length;
    const totalOpensB = allEvents.filter(e => e.eventType === 'OPENED' && recipientsB.some(r => r.contactId === e.contactId)).length;

    const uniqueClicksA = recipientsA.filter(r => clickedContactIds.has(r.contactId)).length;
    const uniqueClicksB = recipientsB.filter(r => clickedContactIds.has(r.contactId)).length;
    const totalClicksA = allEvents.filter(e => e.eventType === 'CLICKED' && recipientsA.some(r => r.contactId === e.contactId)).length;
    const totalClicksB = allEvents.filter(e => e.eventType === 'CLICKED' && recipientsB.some(r => r.contactId === e.contactId)).length;

    const bouncesA = recipientsA.filter(r => bouncedContactIds.has(r.contactId)).length;
    const bouncesB = recipientsB.filter(r => bouncedContactIds.has(r.contactId)).length;
    const unsubscribesA = recipientsA.filter(r => unsubscribedContactIds.has(r.contactId)).length;
    const unsubscribesB = recipientsB.filter(r => unsubscribedContactIds.has(r.contactId)).length;
    const deliveredA = Math.max(0, sentA - bouncesA);
    const deliveredB = Math.max(0, sentB - bouncesB);

    const openRateA = deliveredA > 0 ? uniqueOpensA / deliveredA : 0;
    const openRateB = deliveredB > 0 ? uniqueOpensB / deliveredB : 0;
    const clickRateA = deliveredA > 0 ? uniqueClicksA / deliveredA : 0;
    const clickRateB = deliveredB > 0 ? uniqueClicksB / deliveredB : 0;
    const clickToOpenRateA = uniqueOpensA > 0 ? uniqueClicksA / uniqueOpensA : 0;
    const clickToOpenRateB = uniqueOpensB > 0 ? uniqueClicksB / uniqueOpensB : 0;

    // Statistical significance computation
    const metricUsed: 'open_rate' | 'click_rate' = abConfig.winnerMetric || 'open_rate';
    const convA = metricUsed === 'open_rate' ? uniqueOpensA : uniqueClicksA;
    const convB = metricUsed === 'open_rate' ? uniqueOpensB : uniqueClicksB;

    let zScore = 0;
    let confidenceScore = 50;
    let winner: 'A' | 'B' | 'TIED' | 'INSUFFICIENT_DATA' = 'INSUFFICIENT_DATA';
    let diffPct = 0;

    if (deliveredA > 0 && deliveredB > 0) {
      const pA = convA / deliveredA;
      const pB = convB / deliveredB;
      if (pA === pB) {
        winner = 'TIED';
        confidenceScore = 50;
      } else {
        winner = pB > pA ? 'B' : 'A';
        const pooled = (convA + convB) / (deliveredA + deliveredB);
        const se = Math.sqrt(pooled * (1 - pooled) * (1 / deliveredA + 1 / deliveredB));
        if (se > 0) {
          zScore = Math.abs(pA - pB) / se;
          // Approximate standard normal CDF
          const x = zScore / Math.SQRT2;
          const a1 = 0.254829592, a2 = -0.284496736, a3 = 1.421413741, a4 = -1.453152027, a5 = 1.061405429, p = 0.3275911;
          const t = 1.0 / (1.0 + p * Math.abs(x));
          const erfVal = 1.0 - (((((a5 * t + a4) * t) + a3) * t + a2) * t + a1) * t * Math.exp(-x * x);
          confidenceScore = Math.min(99.9, Number((erfVal * 100).toFixed(1)));
        }
        const baseline = winner === 'B' ? pA : pB;
        const topRate = winner === 'B' ? pB : pA;
        diffPct = baseline > 0 ? Number((((topRate - baseline) / baseline) * 100).toFixed(1)) : 100;
      }
    }

    const declaredWinner = abConfig.winnerVariant || (abConfig.status === 'completed' ? (winner === 'TIED' ? 'A' : winner) : null);

    abTestAnalytics = {
      enabled: true,
      config: abConfig,
      metricUsed,
      declaredWinner,
      heldCount: heldRecipients.length,
      isCompleted: abConfig.status === 'completed' || !!declaredWinner,
      significance: {
        winner,
        metricUsed,
        rateA: metricUsed === 'open_rate' ? openRateA : clickRateA,
        rateB: metricUsed === 'open_rate' ? openRateB : clickRateB,
        differencePercent: diffPct,
        isSignificant: confidenceScore >= 95,
        confidenceScore,
        zScore: Number(zScore.toFixed(2)),
        sampleSizeA: deliveredA,
        sampleSizeB: deliveredB,
      },
      variantA: {
        variant: 'A',
        subject: abConfig.subjectA || campaign.subject,
        previewText: abConfig.previewTextA || '',
        fromName: abConfig.fromNameA || '',
        sent: sentA,
        delivered: deliveredA,
        uniqueOpens: uniqueOpensA,
        totalOpens: totalOpensA,
        openRate: Number(openRateA.toFixed(4)),
        uniqueClicks: uniqueClicksA,
        totalClicks: totalClicksA,
        clickRate: Number(clickRateA.toFixed(4)),
        clickToOpenRate: Number(clickToOpenRateA.toFixed(4)),
        bounces: bouncesA,
        unsubscribes: unsubscribesA,
      },
      variantB: {
        variant: 'B',
        subject: abConfig.subjectB || 'Variant B',
        previewText: abConfig.previewTextB || '',
        fromName: abConfig.fromNameB || '',
        sent: sentB,
        delivered: deliveredB,
        uniqueOpens: uniqueOpensB,
        totalOpens: totalOpensB,
        openRate: Number(openRateB.toFixed(4)),
        uniqueClicks: uniqueClicksB,
        totalClicks: totalClicksB,
        clickRate: Number(clickRateB.toFixed(4)),
        clickToOpenRate: Number(clickToOpenRateB.toFixed(4)),
        bounces: bouncesB,
        unsubscribes: unsubscribesB,
      },
    };
  }

  return {
    campaign,
    metrics: {
      sent,
      recipients: recipientCount,
      bounced,
      delivered,
      deliveredEstimate: delivered,
      deliveredNote: 'Estimate: sent minus bounced. Gmail does not confirm delivery.',
      totalOpens,
      uniqueOpens,
      totalClicks,
      uniqueClicks,
      hardBounces,
      softBounces,
      replied: repliedEvents,
      complaints: null,
      complaintsNote: 'Not reported by Gmail.',
      unsubscribes,
      openRate: Number(openRate.toFixed(4)),
      clickRate: Number(clickRate.toFixed(4)),
      clickToOpenRate: Number(clickToOpenRate.toFixed(4)),
    },
    abTest: abTestAnalytics,
    recipientActivity: allRecipients.slice(0, 100).map(r => ({
      id: r.id,
      contactId: r.contactId,
      variant: r.variant || 'A',
      status: r.status,
      sentAt: r.sentAt,
      opened: allEvents.some(e => e.contactId === r.contactId && e.eventType === 'OPENED'),
      clicked: allEvents.some(e => e.contactId === r.contactId && e.eventType === 'CLICKED'),
    })),
  };
}

// ── Scheduled campaign cron tick ──────────────────────────────────────────────

/**
 * Called by node-cron every minute to trigger SCHEDULED campaigns whose
 * scheduledAtUtc has passed. Cron only triggers the transition — BullMQ
 * does the actual sending work.
 */
export async function triggerScheduledCampaigns(): Promise<void> {
  const now = new Date();
  const due = await db.campaign.findMany({
    where: {
      status: CampaignStatus.SCHEDULED,
      scheduledAtUtc: { lte: now },
    },
    select: { id: true, workspaceId: true },
  });

  for (const c of due) {
    try {
      await sendCampaign(c.workspaceId, c.id);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      console.error(`[CampaignCron] Failed to send campaign ${c.id}:`, err);
      await recordScheduledBlocked(c.workspaceId, c.id, reason);
    }
  }
}

