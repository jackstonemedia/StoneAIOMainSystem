/**
 * Business Hub Service — all logic for campaigns, appointments, reviews,
 * conversations, forms, and analytics.
 */
import { db } from '../../infrastructure/database/client.js';
import { emitTrigger } from './trigger-emitter.service.js';
import {
  DEFAULT_BOOKING_DURATIONS,
  DEFAULT_BOOKING_HOURS,
  DEFAULT_BOOKING_TIMEZONE,
  computeSlots,
  isValidTimezone,
  parseBookingDurations,
  parseBookingHours,
  validateBookingStart,
  zonedTimeToUtc,
  type BookingHours,
} from './capture/booking-time.js';
import { captureLead, type CaptureSourceRow } from './capture/capture.service.js';
import { FEATURES } from '../../infrastructure/config/features.js';
import {
  getWorkspaceConfig,
  resolveWorkspaceTimezone,
} from './workspace-config.service.js';
import { notifyAppointment } from './notifications/producers.service.js';

/**
 * Complete-platform item 10 — one day definition.
 *
 * The Dashboard page uses the browser-local day, but the server used to
 * compute "today" from server-local time (UTC on the VM), so the
 * todayAppointmentsCount and the page disagreed near midnight. The
 * client now sends its IANA timezone (?tz=) and the day/week bounds are
 * computed in that zone. No date library: the offset comes from Intl
 * (formatToParts), and midnight is resolved with one DST re-check
 * (a zone offset can change across a midnight boundary).
 */
export function tzOffsetMs(tz: string, date: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return asUtc - date.getTime();
}

/** The UTC instant of local midnight on year/month/day in `tz`. */
export function zonedMidnightUtc(tz: string, year: number, month: number, day: number): Date {
  const guess = Date.UTC(year, month - 1, day, 0, 0, 0, 0);
  const offset = tzOffsetMs(tz, new Date(guess));
  let start = new Date(guess - offset);
  const offset2 = tzOffsetMs(tz, start);
  if (offset2 !== offset) start = new Date(guess - offset2);
  return start;
}

export interface DayBounds {
  startOfToday: Date;
  endOfToday: Date;
  startOfWeek: Date;
  endOfWeek: Date;
}

/**
 * Day/week bounds for "today" in `tz`. Returns null when `tz` is not a
 * valid IANA timezone — the caller falls back to server-local bounds.
 */
export function dayBoundsInTimezone(tz: string, now: Date = new Date()): DayBounds | null {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
    }).formatToParts(now);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    const year = Number(get('year'));
    const month = Number(get('month'));
    const day = Number(get('day'));
    const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
    if (!year || !month || !day || weekday < 0) return null;
    const startOfToday = zonedMidnightUtc(tz, year, month, day);
    const endOfToday = new Date(zonedMidnightUtc(tz, year, month, day + 1).getTime() - 1);
    const startOfWeek = zonedMidnightUtc(tz, year, month, day - weekday);
    const endOfWeek = new Date(startOfWeek.getTime() + 7 * 86_400_000 - 1);
    return { startOfToday, endOfToday, startOfWeek, endOfWeek };
  } catch {
    return null;
  }
}

// ── Metrics ───────────────────────────────────────────────────────────────────

export async function getBusinessMetrics(workspaceId: string, from?: string, to?: string, tz?: string) {
  const now = new Date();

  // Resolve time window: current period and previous comparison period
  let currentFrom: Date;
  let currentTo: Date;

  if (from && to && !isNaN(new Date(from).getTime()) && !isNaN(new Date(to).getTime())) {
    currentFrom = new Date(from);
    currentTo = new Date(to);
  } else {
    currentTo = now;
    currentFrom = new Date(now.getTime() - 30 * 86_400_000);
  }

  const durationMs = Math.max(currentTo.getTime() - currentFrom.getTime(), 86_400_000);
  const prevFrom = new Date(currentFrom.getTime() - durationMs);
  const prevTo = new Date(currentFrom.getTime());

  // Fourteen days ago for stale deals
  const fourteenDaysAgo = new Date(now.getTime() - 14 * 86_400_000);

  // Today & This Week boundaries for Calendar — in the workspace's
  // configured timezone (Unified Slice F config); the viewer's ?tz= is
  // only the fallback for unconfigured workspaces, server-local last.
  // A day is not always 24h (DST), so end-of-day is next midnight −1ms.
  const resolvedTz = await resolveWorkspaceTimezone(workspaceId, tz);
  const tzBounds = resolvedTz.timezone ? dayBoundsInTimezone(resolvedTz.timezone, now) : null;
  const startOfToday = tzBounds?.startOfToday ?? new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const endOfToday = tzBounds?.endOfToday ?? new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  const startOfWeek = tzBounds?.startOfWeek ?? (() => {
    const s = new Date(now.getTime() - now.getDay() * 86_400_000);
    s.setHours(0, 0, 0, 0);
    return s;
  })();
  const endOfWeek = tzBounds?.endOfWeek ?? new Date(startOfWeek.getTime() + 7 * 86_400_000 - 1);

  // Parallel database queries
  const [
    contactsCurrent,
    contactsPrev,
    allContacts,
    allDeals,
    wonDealsCurrent,
    wonDealsPrev,
    unreadConvosCount,
    openConvosCount,
    allConvos,
    allMessages,
    allAppointments,
    upcomingAppointments,
    campaignRecipients,
    emailEvents,
    lastSentCampaign,
    activeWorkflowsCount,
    allWorkflows,
    workflowRuns,
    upcomingAppointmentsCount,
    awaitingConvos,
  ] = await Promise.all([
    db.contact.count({ where: { workspaceId, createdAt: { gte: currentFrom, lte: currentTo } } }),
    db.contact.count({ where: { workspaceId, createdAt: { gte: prevFrom, lt: currentFrom } } }),
    db.contact.findMany({
      where: { workspaceId },
      select: { id: true, firstName: true, lastName: true, email: true, source: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    }),
    db.deal.findMany({
      where: { workspaceId },
      include: { pipelineStage: true, contact: { select: { firstName: true, lastName: true, email: true } } },
    }),
    db.deal.findMany({
      where: { workspaceId, OR: [{ status: 'won' }, { pipelineStage: { isWon: true } }], updatedAt: { gte: currentFrom, lte: currentTo } },
    }),
    db.deal.findMany({
      where: { workspaceId, OR: [{ status: 'won' }, { pipelineStage: { isWon: true } }], updatedAt: { gte: prevFrom, lt: currentFrom } },
    }),
    db.conversation.count({ where: { workspaceId, unreadCount: { gt: 0 } } }),
    db.conversation.count({ where: { workspaceId, status: 'open' } }),
    db.conversation.findMany({
      where: { workspaceId },
      include: {
        contact: { select: { firstName: true, lastName: true, email: true } },
        messages: { orderBy: { createdAt: 'asc' } },
      },
      orderBy: { lastMessageAt: 'desc' },
      take: 50,
    }),
    db.conversationMessage.findMany({
      where: { conversation: { workspaceId } },
      select: { channel: true, direction: true, createdAt: true },
    }),
    db.appointment.findMany({
      where: { workspaceId },
      include: { contact: { select: { firstName: true, lastName: true, email: true, phone: true } } },
      orderBy: { startTime: 'desc' },
    }),
    db.appointment.findMany({
      where: { workspaceId, startTime: { gte: now }, status: { notIn: ['cancelled', 'no_show'] } },
      include: { contact: { select: { firstName: true, lastName: true, email: true, phone: true } } },
      orderBy: { startTime: 'asc' },
      take: 5,
    }),
    db.campaignRecipient.findMany({
      where: { campaign: { workspaceId } },
      select: { contactId: true, status: true, sentAt: true },
    }),
    db.emailEvent.findMany({
      where: { workspaceId },
      select: { contactId: true, eventType: true, linkUrl: true, occurredAt: true },
    }),
    db.campaign.findFirst({
      where: { workspaceId, status: 'SENT' },
      orderBy: { updatedAt: 'desc' },
    }),
    db.workflow.count({ where: { workspaceId, status: 'ACTIVE' } }),
    db.workflow.findMany({
      where: { workspaceId },
      select: { id: true, name: true },
    }),
    db.workflowRun.findMany({
      where: { workspaceId },
      include: { workflow: { select: { id: true, name: true } } },
      orderBy: { startedAt: 'desc' },
      take: 100,
    }),
    // True upcoming count — the list above is capped at 5 for display and
    // must never be reported as the count. Cancelled/no-show excluded.
    db.appointment.count({
      where: { workspaceId, startTime: { gte: now }, status: { notIn: ['cancelled', 'no_show'] } },
    }),
    // Awaiting-reply true count: every open thread whose LAST message is
    // inbound. The old code scanned the 50 most recent conversations and
    // reported the capped list length (max 5) as the count.
    db.conversation.findMany({
      where: { workspaceId, status: 'open' },
      include: {
        contact: { select: { firstName: true, lastName: true, email: true } },
        messages: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    }),
  ]);

  // 1. Headline Numbers
  // A deal is won/lost by flag, never by stage name: either its status
  // says so or its stage is flagged. The default Sales template names
  // the won stage 'Closed', so name matching counted zero wins and
  // counted every closed-won deal as lost. (Same rule as
  // opportunities.service.ts wonCount/lostCount.)
  const isWonDeal = (d: any) => d.status === 'won' || d.pipelineStage?.isWon;
  const isLostDeal = (d: any) => d.status === 'lost' || d.pipelineStage?.isLost;
  const openDeals = allDeals.filter((d) => !isWonDeal(d) && !isLostDeal(d));
  const pipelineValue = openDeals.reduce((sum, d) => sum + (d.amount || 0), 0);
  const wonCountCurrent = wonDealsCurrent.length;
  const wonValueCurrent = wonDealsCurrent.reduce((sum, d) => sum + (d.amount || 0), 0);
  const wonCountPrev = wonDealsPrev.length;
  const wonValuePrev = wonDealsPrev.reduce((sum, d) => sum + (d.amount || 0), 0);
  const wonValueChangePct = wonValuePrev > 0 ? Math.round(((wonValueCurrent - wonValuePrev) / wonValuePrev) * 100) : null;
  const wonCountChangePct = wonCountPrev > 0 ? Math.round(((wonCountCurrent - wonCountPrev) / wonCountPrev) * 100) : null;
  const contactsChangePct = contactsPrev > 0 ? Math.round(((contactsCurrent - contactsPrev) / contactsPrev) * 100) : null;

  // 2. CRM / Pipeline
  const wonTotal = allDeals.filter(isWonDeal).length;
  const lostTotal = allDeals.filter(isLostDeal).length;
  const winRate = (wonTotal + lostTotal) > 0 ? Math.round((wonTotal / (wonTotal + lostTotal)) * 1000) / 10 : null;

  const STAGE_COLORS: Record<string, string> = {
    'New Lead': '#64748b', Lead: '#64748b', Qualified: '#818cf8', Proposal: '#fbbf24',
    'Proposal Sent': '#fbbf24', Negotiation: '#a78bfa', Won: '#34d399', Closed: '#34d399',
  };
  const stageMap = new Map<string, { count: number; value: number; color: string }>();
  allDeals.forEach((d) => {
    const sName = d.pipelineStage?.name || 'Unassigned';
    const entry = stageMap.get(sName) || { count: 0, value: 0, color: STAGE_COLORS[sName] || '#52677D' };
    entry.count += 1;
    entry.value += d.amount || 0;
    stageMap.set(sName, entry);
  });
  const pipelineStages = Array.from(stageMap.entries()).map(([name, data]) => ({
    name,
    count: data.count,
    value: data.value,
    color: data.color,
  }));

  // Lead sources breakdown
  const sourceMap: Record<string, number> = {};
  allContacts.forEach((c) => {
    const s = (c.source || 'Direct / Organic').trim();
    sourceMap[s] = (sourceMap[s] || 0) + 1;
  });
  const leadSources = Object.entries(sourceMap).map(([source, count]) => ({
    source,
    count,
    percentage: allContacts.length > 0 ? Math.round((count / allContacts.length) * 100) : 0,
  }));

  // Stale deals (open deals with updatedAt < fourteenDaysAgo)
  const staleDealsList = openDeals.filter((d) => new Date(d.updatedAt) < fourteenDaysAgo);
  const staleDeals = {
    count: staleDealsList.length,
    value: staleDealsList.reduce((sum, d) => sum + (d.amount || 0), 0),
    topStale: staleDealsList.slice(0, 5).map((d) => ({
      id: d.id,
      name: d.title,
      amount: d.amount,
      daysStale: Math.floor((now.getTime() - new Date(d.updatedAt).getTime()) / 86_400_000),
      stage: d.pipelineStage?.name || 'Open',
      contactName: d.contact ? `${d.contact.firstName} ${d.contact.lastName || ''}`.trim() : null,
    })),
  };

  // New contacts over time (buckets in selected range)
  const daysInRange = Math.ceil(durationMs / 86_400_000);
  const bucketCount = Math.min(Math.max(daysInRange, 7), 30);
  const bucketSizeMs = durationMs / bucketCount;
  const contactsOverTime = Array.from({ length: bucketCount }, (_, i) => {
    const bStart = new Date(currentFrom.getTime() + i * bucketSizeMs);
    const bEnd = new Date(currentFrom.getTime() + (i + 1) * bucketSizeMs);
    const count = allContacts.filter((c) => c.createdAt >= bStart && c.createdAt < bEnd).length;
    return {
      date: bStart.toISOString().split('T')[0],
      count,
    };
  });

  // Won revenue over time (same buckets, won-deal value by updatedAt).
  // Uses the same won-deal set as the headline revenue figure so the
  // chart and the card can never disagree.
  const revenueOverTime = Array.from({ length: bucketCount }, (_, i) => {
    const bStart = new Date(currentFrom.getTime() + i * bucketSizeMs);
    const bEnd = new Date(currentFrom.getTime() + (i + 1) * bucketSizeMs);
    const value = wonDealsCurrent
      .filter((d) => new Date(d.updatedAt) >= bStart && new Date(d.updatedAt) < bEnd)
      .reduce((sum, d) => sum + (d.amount || 0), 0);
    return {
      date: bStart.toISOString().split('T')[0],
      value,
    };
  });

  // 3. Conversations
  const emailSent = allMessages.filter((m) => m.channel === 'email' && m.direction === 'outbound').length;
  const emailReceived = allMessages.filter((m) => m.channel === 'email' && m.direction === 'inbound').length;
  const smsSent = allMessages.filter((m) => m.channel === 'sms' && m.direction === 'outbound').length;
  const smsReceived = allMessages.filter((m) => m.channel === 'sms' && m.direction === 'inbound').length;

  let totalResponseMins = 0;
  let respondedCount = 0;
  allConvos.forEach((c) => {
    const inbound = c.messages.find((m) => m.direction === 'inbound');
    if (inbound) {
      const outbound = c.messages.find((m) => m.direction === 'outbound' && new Date(m.createdAt) > new Date(inbound.createdAt));
      if (outbound) {
        totalResponseMins += (new Date(outbound.createdAt).getTime() - new Date(inbound.createdAt).getTime()) / 60000;
        respondedCount++;
      }
    }
  });
  const avgFirstResponseMinutes = respondedCount > 0 ? Math.round(totalResponseMins / respondedCount) : null;

  const awaitingAll = awaitingConvos
    .filter((c: any) => c.messages.length > 0 && c.messages[0].direction === 'inbound')
    .sort((a: any, b: any) =>
      new Date(a.messages[0].createdAt).getTime() - new Date(b.messages[0].createdAt).getTime());
  const awaitingReplyList = awaitingAll
    .slice(0, 5)
    .map((c: any) => ({
      id: c.id,
      subject: c.subject || 'Direct message',
      contactName: c.contact ? `${c.contact.firstName} ${c.contact.lastName || ''}`.trim() : 'Customer',
      lastMessageAt: c.lastMessageAt,
      snippet: c.messages[0]?.body?.slice(0, 90) || '',
    }));

  // 4. Calendar
  const liveAppointments = allAppointments.filter((a) => a.status !== 'cancelled' && a.status !== 'no_show');
  const todayAppointmentsCount = liveAppointments.filter((a) => a.startTime >= startOfToday && a.startTime <= endOfToday).length;
  const thisWeekAppointmentsCount = liveAppointments.filter((a) => a.startTime >= startOfWeek && a.startTime <= endOfWeek).length;
  const calendarStatusBreakdown = {
    booked: allAppointments.filter((a) => a.status === 'confirmed' || a.status === 'booked' || a.status === 'scheduled').length,
    completed: allAppointments.filter((a) => a.status === 'completed').length,
    cancelled: allAppointments.filter((a) => a.status === 'cancelled' || a.status === 'no_show').length,
  };
  const upcomingAppointmentsList = upcomingAppointments.map((a) => ({
    id: a.id,
    title: a.title || 'Scheduled Appointment',
    startTime: a.startTime,
    endTime: a.endTime,
    status: a.status,
    type: a.type || 'Meeting',
    contactName: a.contact ? `${a.contact.firstName} ${a.contact.lastName || ''}`.trim() : null,
    contactEmail: a.contact?.email || null,
  }));

  // 5. Email Marketing
  const emailSentCount = Math.max(
    emailEvents.filter((e) => e.eventType === 'SENT').length,
    campaignRecipients.filter((r) => r.status === 'SENT' || r.sentAt).length,
  );
  // Delivered is the real DELIVERED event count — never invented from
  // sent. (Gmail sends produce no DELIVERED events, so this is often 0;
  // rates below then use sent as the denominator, which is labelled by
  // the sent/delivered figures shown beside them.)
  const emailDeliveredCount = emailEvents.filter((e) => e.eventType === 'DELIVERED').length;
  const rateDenominator = emailDeliveredCount > 0 ? emailDeliveredCount : emailSentCount;
  const uniqueOpens = new Set(emailEvents.filter((e) => e.eventType === 'OPENED').map((e) => e.contactId)).size;
  const uniqueClicks = new Set(emailEvents.filter((e) => e.eventType === 'CLICKED').map((e) => e.contactId)).size;
  const emailBouncedCount = emailEvents.filter((e) => e.eventType === 'BOUNCED').length;
  const emailUnsubscribedCount = emailEvents.filter((e) => e.eventType === 'UNSUBSCRIBED').length;
  const openRatePct = rateDenominator > 0 ? Math.round((uniqueOpens / rateDenominator) * 1000) / 10 : 0;
  const clickRatePct = rateDenominator > 0 ? Math.round((uniqueClicks / rateDenominator) * 1000) / 10 : 0;

  const lastCampaignCard = lastSentCampaign
    ? {
        id: lastSentCampaign.id,
        name: lastSentCampaign.name,
        subject: lastSentCampaign.subject,
        sentAt: lastSentCampaign.updatedAt,
        totalRecipients: lastSentCampaign.recipientCount || 0,
        openRate: openRatePct,
        clickRate: clickRatePct,
      }
    : null;

  // 6. Automations
  const runsInPeriod = workflowRuns.filter((r) => r.startedAt >= currentFrom && r.startedAt <= currentTo);
  const succeededRuns = runsInPeriod.filter((r) => r.status === 'SUCCEEDED').length;
  const failedRuns = runsInPeriod.filter((r) => r.status === 'FAILED').length;
  const totalRuns = runsInPeriod.length;
  const automationSuccessRate = totalRuns > 0 ? Math.round((succeededRuns / totalRuns) * 100) : null;
  const recentFailedRuns = workflowRuns
    .filter((r) => r.status === 'FAILED')
    .slice(0, 5)
    .map((r) => ({
      id: r.id,
      workflowId: r.workflowId,
      workflowName: r.workflow?.name || 'Automation Workflow',
      startedAt: r.startedAt,
      durationMs: r.durationMs,
      error: r.errorMessage || 'Execution failed',
    }));

  // 7. Activity Feed (chronological union of real events)
  const activityEvents: Array<{
    id: string;
    type: 'contact_created' | 'deal_won' | 'appointment_booked' | 'campaign_sent' | 'workflow_failed';
    title: string;
    subtitle: string;
    timestamp: Date;
    link: string;
  }> = [];

  allContacts.slice(0, 5).forEach((c) => {
    activityEvents.push({
      id: 'contact-' + c.id,
      type: 'contact_created',
      title: 'New lead added',
      subtitle: `${c.firstName} ${c.lastName || ''} (${c.email || c.source || 'Direct'})`.trim(),
      timestamp: c.createdAt,
      link: `/crm/contacts/${c.id}`,
    });
  });

  allDeals.filter(isWonDeal).slice(0, 5).forEach((d) => {
    activityEvents.push({
      id: 'deal-' + d.id,
      type: 'deal_won',
      title: 'Deal won',
      subtitle: `${d.title} (${(d.amount || 0).toLocaleString()})`,
      timestamp: d.updatedAt,
      link: '/opportunities',
    });
  });

  allAppointments.slice(0, 5).forEach((a) => {
    activityEvents.push({
      id: 'appt-' + a.id,
      type: 'appointment_booked',
      title: 'Appointment booked',
      subtitle: `${a.title || 'Meeting'}${a.contact ? ` with ${a.contact.firstName} ${a.contact.lastName || ''}` : ''}`,
      timestamp: a.createdAt,
      link: '/calendar',
    });
  });

  if (lastSentCampaign) {
    activityEvents.push({
      id: 'campaign-' + lastSentCampaign.id,
      type: 'campaign_sent',
      title: 'Email campaign dispatched',
      subtitle: `${lastSentCampaign.name} (${lastSentCampaign.recipientCount || 0} recipients)`,
      timestamp: lastSentCampaign.updatedAt,
      link: '/email-marketing/campaigns',
    });
  }

  workflowRuns.filter((r) => r.status === 'FAILED').slice(0, 5).forEach((r) => {
    activityEvents.push({
      id: 'wf-' + r.id,
      type: 'workflow_failed',
      title: 'Automation failed',
      subtitle: `${r.workflow?.name || 'Workflow'} encountered an execution error`,
      timestamp: r.startedAt,
      link: '/automations',
    });
  });

  activityEvents.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  return {
    headline: {
      newContacts: {
        count: contactsCurrent,
        total: allContacts.length,
        changePct: contactsChangePct,
      },
      openOpportunities: {
        count: openDeals.length,
        value: pipelineValue,
      },
      wonDeals: {
        count: wonCountCurrent,
        value: wonValueCurrent,
        changePct: wonValueChangePct,
        wonCountChangePct,
        allTimeValue: allDeals.filter(isWonDeal).reduce((sum, d) => sum + (d.amount || 0), 0),
      },
      unreadConversations: {
        count: unreadConvosCount,
        openThreads: openConvosCount,
      },
      upcomingAppointments: {
        count: upcomingAppointmentsCount,
      },
    },
    crm: {
      pipelineStages,
      winRate,
      wonDealsCount: wonTotal,
      lostDealsCount: lostTotal,
      leadSources,
      staleDeals,
      contactsOverTime,
      revenueOverTime,
    },
    conversations: {
      unreadCount: unreadConvosCount,
      openThreads: openConvosCount,
      messages: {
        emailSent,
        emailReceived,
        smsSent,
        smsReceived,
        totalSent: emailSent + smsSent,
        totalReceived: emailReceived + smsReceived,
      },
      avgFirstResponseMinutes,
      awaitingReply: {
        count: awaitingAll.length,
        items: awaitingReplyList,
      },
    },
    calendar: {
      // Which timezone "today/this week" were computed in (Slice F config
      // wins over the viewer's browser timezone).
      timezone: resolvedTz.timezone,
      timezoneSource: resolvedTz.source,
      todayAppointmentsCount,
      thisWeekAppointmentsCount,
      statusBreakdown: calendarStatusBreakdown,
      upcomingAppointments: upcomingAppointmentsList,
    },
    emailMarketing: {
      sent: emailSentCount,
      delivered: emailDeliveredCount,
      uniqueOpens,
      uniqueClicks,
      bounces: emailBouncedCount,
      unsubscribes: emailUnsubscribedCount,
      openRate: openRatePct,
      clickRate: clickRatePct,
      lastCampaign: lastCampaignCard,
      listGrowth: {
        newSubscribers: contactsCurrent,
        unsubscribes: emailUnsubscribedCount,
        netGrowth: contactsCurrent - emailUnsubscribedCount,
      },
    },
    automations: {
      activeWorkflows: activeWorkflowsCount,
      totalRuns,
      succeededRuns,
      failedRuns,
      successRate: automationSuccessRate,
      recentFailedRuns,
    },
    activityFeed: activityEvents.slice(0, 10),

    // Backward-compat fields for existing hooks
    revenue: {
      current: wonValueCurrent,
      trend: revenueOverTime.map((b) => b.value),
      changePct: wonValueChangePct,
    },
    pipeline: { value: pipelineValue },
    contacts: {
      total: allContacts.length,
      trend: contactsOverTime.map((b) => b.count),
      changePct: contactsChangePct,
    },
    open_conversations: openConvosCount,
    pipeline_stages: pipelineStages,
    email: {
      sent: emailSentCount,
      delivered: emailDeliveredCount,
      uniqueOpens,
      totalOpens: uniqueOpens,
      uniqueClicks,
      totalClicks: uniqueClicks,
      hardBounces: emailBouncedCount,
      softBounces: 0,
      complaints: 0,
      unsubscribes: emailUnsubscribedCount,
    },
  };
}

export interface ListAppointmentsFilters {
  startDate?: string;
  endDate?: string;
  contactId?: string;
  dealId?: string;
  companyId?: string;
  status?: string;
  type?: string;
  search?: string;
}

export async function listAppointments(workspaceId: string, filters: ListAppointmentsFilters = {}) {
  const where: any = { workspaceId };
  if (filters.contactId) where.contactId = filters.contactId;
  if (filters.dealId) where.dealId = filters.dealId;
  if (filters.companyId) where.companyId = filters.companyId;
  if (filters.status && filters.status !== 'all') where.status = filters.status;
  if (filters.type && filters.type !== 'all') where.type = filters.type;
  if (filters.startDate || filters.endDate) {
    where.startTime = {};
    if (filters.startDate) where.startTime.gte = new Date(filters.startDate);
    if (filters.endDate) where.startTime.lte = new Date(filters.endDate);
  }
  if (filters.search) {
    where.OR = [
      { title: { contains: filters.search, mode: 'insensitive' } },
      { description: { contains: filters.search, mode: 'insensitive' } },
      { location: { contains: filters.search, mode: 'insensitive' } },
      { contact: { firstName: { contains: filters.search, mode: 'insensitive' } } },
      { contact: { lastName: { contains: filters.search, mode: 'insensitive' } } },
      { contact: { email: { contains: filters.search, mode: 'insensitive' } } },
    ];
  }

  return db.appointment.findMany({
    where,
    include: {
      contact: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          phone: true,
          companyId: true,
          company: { select: { id: true, name: true } },
          title: true,
        },
      },
      deal: { select: { id: true, title: true } },
      company: { select: { id: true, name: true } },
    },
    orderBy: { startTime: 'asc' },
  });
}

export async function getAppointment(id: string, workspaceId: string) {
  return db.appointment.findFirst({ where: { id, workspaceId }, include: { contact: true, deal: { select: { id: true, title: true } }, company: { select: { id: true, name: true } } } });
}

export async function createAppointment(workspaceId: string, data: any) {
  const { title, description, type, location, contactId, dealId, companyId, startTime, endTime, status } = data;
  // Canonical relations (Slice D): every linked record must belong to
  // this workspace — a foreign id is rejected, never attached.
  for (const [model, fk, label] of [['contact', contactId, 'Contact'], ['deal', dealId, 'Deal'], ['company', companyId, 'Company']] as const) {
    if (fk) {
      const row = await (db as any)[model].findFirst({ where: { id: fk, workspaceId }, select: { id: true } });
      if (!row) throw new Error(`${label} not found in this workspace`);
    }
  }
  const appointment = await db.appointment.create({
    data: {
      workspaceId,
      title: title ?? 'Meeting',
      description: description ?? null,
      type: type ?? 'meeting',
      location: location ?? null,
      contactId: contactId || null,
      dealId: dealId || null,
      companyId: companyId || null,
      startTime: new Date(startTime),
      endTime: new Date(endTime),
      status: status ?? 'scheduled',
    },
    include: { contact: true, deal: { select: { id: true, title: true } }, company: { select: { id: true, name: true } } },
  });

  emitTrigger(workspaceId, 'appointment.booked', {
    appointmentId: appointment.id,
    contactId: appointment.contactId,
    dealId: appointment.dealId,
    companyId: appointment.companyId,
    title: appointment.title,
    startTime: appointment.startTime,
    endTime: appointment.endTime,
    type: appointment.type,
  }).catch(console.error);

  // Notification producer (Slice F): booked bell, deduped per appointment.
  const contactName = appointment.contact
    ? [appointment.contact.firstName, appointment.contact.lastName].filter(Boolean).join(' ')
    : null;
  void notifyAppointment(workspaceId, 'booked', appointment, contactName);

  return appointment;
}

export async function updateAppointment(id: string, workspaceId: string, raw: any) {
  // Writable-field whitelist: workspaceId/id/timestamps/capture links in
  // the body must never move or re-parent the appointment.
  const WRITABLE = ['title', 'description', 'type', 'location', 'contactId', 'dealId', 'companyId', 'startTime', 'endTime', 'status'] as const;
  const data: Record<string, any> = {};
  for (const key of WRITABLE) {
    if (raw?.[key] !== undefined) data[key] = raw[key];
  }
  if (data.startTime) data.startTime = new Date(data.startTime);
  if (data.endTime) data.endTime = new Date(data.endTime);
  for (const [model, fk, label] of [['contact', data.contactId, 'Contact'], ['deal', data.dealId, 'Deal'], ['company', data.companyId, 'Company']] as const) {
    if (fk) {
      const row = await (db as any)[model].findFirst({ where: { id: fk, workspaceId }, select: { id: true } });
      if (!row) throw new Error(`${label} not found in this workspace`);
    }
  }
  for (const k of ['contactId', 'dealId', 'companyId'] as const) if (data[k] === '') data[k] = null;

  const prev = await db.appointment.findFirst({ where: { id, workspaceId } });
  if (!prev) throw new Error('Appointment not found');
  const appointment = await db.appointment.update({ where: { id: prev.id }, data, include: { contact: true, deal: { select: { id: true, title: true } }, company: { select: { id: true, name: true } } } });

  if (prev && prev.status !== appointment.status) {
    if (appointment.status === 'cancelled') {
      emitTrigger(appointment.workspaceId, 'appointment.cancelled', {
        appointmentId: appointment.id,
        contactId: appointment.contactId,
        reason: (appointment as any).cancellationReason,
      }).catch(console.error);
      const contactName = appointment.contact
        ? [appointment.contact.firstName, appointment.contact.lastName].filter(Boolean).join(' ')
        : null;
      void notifyAppointment(appointment.workspaceId, 'cancelled', appointment, contactName);
    } else if (appointment.status === 'no_show') {
      emitTrigger(appointment.workspaceId, 'appointment.no_show', {
        appointmentId: appointment.id,
        contactId: appointment.contactId,
      }).catch(console.error);
    } else if (appointment.status === 'completed') {
      emitTrigger(appointment.workspaceId, 'appointment.completed', {
        appointmentId: appointment.id,
        contactId: appointment.contactId,
        notes: (appointment as any).notes,
      }).catch(console.error);
    }
  }

  return appointment;
}

export async function deleteAppointment(id: string, workspaceId: string) {
  await db.appointment.deleteMany({ where: { id, workspaceId } });
}

// ── Calendar Slot Engine & Booking ──────────────────────────────────────────
// Phase 2 Slice 1: slots are computed in the booking source's timezone with
// its configured days/hours (defaults: Mon–Fri 9–5 America/Los_Angeles,
// durations 15/30/45/60). Past times, closed days, off-grid times, and
// non-allowlisted durations cannot book. The contact goes through the
// capture spine (dedupe, source/tag, follow-up task), and the appointment
// insert re-checks conflicts inside a transaction under a per-workspace
// advisory lock, so two simultaneous bookings cannot take the same slot.

export interface BookingConfig {
  timezone: string;
  hours: BookingHours;
  durations: number[];
}

export function bookingConfigFromSource(source?: CaptureSourceRow | null): BookingConfig {
  if (!source) {
    return {
      timezone: DEFAULT_BOOKING_TIMEZONE,
      hours: { ...DEFAULT_BOOKING_HOURS },
      durations: [...DEFAULT_BOOKING_DURATIONS],
    };
  }
  return {
    timezone: isValidTimezone(source.timezone) ? source.timezone : DEFAULT_BOOKING_TIMEZONE,
    hours: parseBookingHours(source.hoursJson),
    durations: parseBookingDurations(source.durationsJson),
  };
}

/**
 * Slot config when no booking source is in play: the canonical workspace
 * config (Unified Slice F) — configured timezone/hours instead of the
 * hardcoded America/Los_Angeles 9–5. A source's own config remains a
 * legitimate per-link override and still wins when present.
 */
export async function canonicalBookingConfig(
  workspaceId: string,
  source?: CaptureSourceRow | null,
): Promise<BookingConfig> {
  if (source) return bookingConfigFromSource(source);
  const config = await getWorkspaceConfig(workspaceId).catch(() => null);
  if (!config) return bookingConfigFromSource(null);
  return {
    timezone: config.timezone ?? DEFAULT_BOOKING_TIMEZONE,
    hours: config.hours,
    durations: [...DEFAULT_BOOKING_DURATIONS],
  };
}

export class BookingError extends Error {
  code: 'invalid' | 'past' | 'closed' | 'duration' | 'conflict';
  constructor(message: string, code: BookingError['code']) {
    super(message);
    this.code = code;
  }
}

export async function getAvailableSlots(
  workspaceId: string,
  options: { date: string; durationMinutes?: number; config?: BookingConfig; now?: Date },
) {
  const config = options.config ?? (await canonicalBookingConfig(workspaceId));
  const duration = options.durationMinutes || 30;
  const targetDateStr = (options.date || '').split('T')[0];

  if (!config.durations.includes(duration)) {
    return {
      date: targetDateStr,
      durationMinutes: duration,
      timezone: config.timezone,
      availableSlots: [] as string[],
      reason: 'invalid_duration' as const,
    };
  }

  // Existing appointments overlapping the local day (in UTC instants).
  const dayStart = zonedTimeToUtc(config.timezone, targetDateStr, '00:00');
  const dayEnd = dayStart ? new Date(dayStart.getTime() + 36 * 60 * 60 * 1000) : null;
  const existingAppointments = dayStart && dayEnd
    ? await db.appointment.findMany({
        where: {
          workspaceId,
          startTime: { gte: new Date(dayStart.getTime() - 12 * 60 * 60 * 1000), lt: dayEnd },
          status: { notIn: ['cancelled', 'no_show'] },
        },
      })
    : [];

  const { slots, reason } = computeSlots({
    dateStr: targetDateStr,
    durationMinutes: duration,
    timezone: config.timezone,
    hours: config.hours,
    existing: existingAppointments,
    now: options.now,
  });

  return {
    date: targetDateStr,
    durationMinutes: duration,
    timezone: config.timezone,
    availableSlots: slots,
    ...(reason ? { reason } : {}),
  };
}

export async function bookPublicAppointment(workspaceId: string, data: {
  name: string;
  email: string;
  phone?: string;
  date: string;
  time: string;
  durationMinutes?: number;
  notes?: string;
  source?: CaptureSourceRow | null;
  config?: BookingConfig;
  utm?: Record<string, unknown> | null;
  referrer?: string | null;
  now?: Date;
}) {
  const config = data.config ?? (await canonicalBookingConfig(workspaceId, data.source ?? null));
  const duration = data.durationMinutes || 30;
  const dateStr = (data.date || '').split('T')[0];

  const validated = validateBookingStart({
    dateStr,
    timeStr: data.time,
    durationMinutes: duration,
    timezone: config.timezone,
    hours: config.hours,
    durations: config.durations,
    now: data.now,
  });
  if ('error' in validated) throw new BookingError(validated.error, validated.code);
  const { start: startTime, end: endTime } = validated;

  // Lead through the capture spine first: deduped contact, source/tag,
  // follow-up task, owner notification. Even if the slot turns out to be
  // taken, the business still has the lead and a task to follow up.
  const capture = await captureLead({
    workspaceId,
    source: data.source ?? null,
    kind: 'booking',
    name: data.name,
    email: data.email,
    phone: data.phone,
    utm: data.utm,
    referrer: data.referrer,
    dedupeScope: `${(data.email || '').trim().toLowerCase()}:${startTime.toISOString()}`,
    taskTitle: `Prepare for booking with ${data.name.trim()}`,
    now: data.now,
  });
  const contact = capture.contact;

  const title = data.source?.bookingTitle
    ? `${data.source.bookingTitle} with ${data.name.trim()}`
    : `Meeting with ${data.name.trim()}`;

  // Conflict re-check + insert in one transaction under a per-workspace
  // advisory lock — the slot list the visitor saw is not a reservation.
  const appointment = await db.$transaction(async (tx: any) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))`;
    const conflict = await tx.appointment.findFirst({
      where: {
        workspaceId,
        status: { notIn: ['cancelled', 'no_show'] },
        startTime: { lt: endTime },
        endTime: { gt: startTime },
      },
    });
    if (conflict) {
      throw new BookingError('The selected time slot is no longer available. Please select another time.', 'conflict');
    }
    return tx.appointment.create({
      data: {
        workspaceId,
        title,
        description: data.notes || null,
        type: 'discovery',
        contactId: contact.id,
        captureSourceId: data.source?.id ?? null,
        captureEventId: capture.event?.id ?? null,
        startTime,
        endTime,
        status: 'confirmed',
      },
      include: { contact: true },
    });
  });

  emitTrigger(workspaceId, 'appointment.booked', {
    appointmentId: appointment.id,
    contactId: contact.id,
    title: appointment.title,
    startTime: appointment.startTime,
    endTime: appointment.endTime,
    type: appointment.type,
  }).catch(console.error);

  void notifyAppointment(workspaceId, 'booked', appointment, data.name.trim());

  return { contact, appointment, capture };
}

export async function getCalendarSyncStatus(workspaceId: string) {
  const connections = await db.channelConnection.findMany({
    where: { workspaceId, isActive: true },
  });
  // Honest split: a Gmail/Outlook *mail* connection is NOT a calendar sync.
  // No calendar sync exists yet — only a real google_calendar /
  // outlook_calendar connection counts as one, and none is ever created
  // today. Reporting mail connections as calendar syncs was the lie.
  const hasGoogleMail = connections.some((c: any) => c.provider === 'gmail');
  const hasOutlookMail = connections.some((c: any) => c.provider === 'outlook');
  const hasGoogleCalendar = connections.some((c: any) => (c.provider as string) === 'google_calendar');
  const hasOutlookCalendar = connections.some((c: any) => (c.provider as string) === 'outlook_calendar');
  const calendarSyncConnected = hasGoogleCalendar || hasOutlookCalendar;
  return {
    hasGoogleMail,
    hasOutlookMail,
    hasGoogleCalendar,
    hasOutlookCalendar,
    calendarSyncConnected,
    message: calendarSyncConnected
      ? 'A calendar sync is connected.'
      : 'No calendar sync is connected. Mail connections do not sync calendars — a real Google/Outlook calendar sync is a separate feature.',
    connections,
  };
}

export async function generateAiScheduleSuggestion(workspaceId: string, data: any) {
  // Real suggestions from the workspace's actual appointments — never canned
  // times. Delegates to getAvailableSlots, the same free-slot computer the
  // public booking flow uses; returns the first 3 free slots. Durations snap
  // to the booking allowlist so a suggestion is always a bookable slot.
  const requested = Number(data?.durationMinutes) || 30;
  const duration = DEFAULT_BOOKING_DURATIONS.find((d) => d >= requested) ?? 60;
  const dateStr =
    typeof data?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.date)
      ? data.date
      : new Date().toISOString().slice(0, 10);
  const config = bookingConfigFromSource(null);
  if (isValidTimezone(data?.timezone)) config.timezone = data.timezone;
  const { availableSlots } = await getAvailableSlots(workspaceId, {
    date: dateStr,
    durationMinutes: duration,
    config,
  });
  const suggestedSlots = availableSlots.slice(0, 3);
  return {
    date: dateStr,
    durationMinutes: duration,
    timezone: config.timezone,
    suggestedSlots,
    rationale:
      suggestedSlots.length > 0
        ? `Free ${duration}-minute slots on ${dateStr} (${config.timezone}), checked against the workspace's existing appointments.`
        : `No free ${duration}-minute slots on ${dateStr} (${config.timezone}) during booking hours — the day is fully booked or closed.`,
  };
}

export function conversationWhere(workspaceId: string, filters: Record<string, any> = {}, currentUserId?: string) {
  const andClauses: any[] = [{ workspaceId }];

  if (filters.channel && filters.channel !== 'all') {
    andClauses.push({ channel: filters.channel });
  }
  if (Array.isArray(filters.channels) && filters.channels.length > 0) {
    andClauses.push({ channel: { in: filters.channels } });
  }

  if (filters.status && filters.status !== 'all') {
    andClauses.push({ status: filters.status });
  }
  if (Array.isArray(filters.statusIn) && filters.statusIn.length > 0) {
    andClauses.push({ status: { in: filters.statusIn } });
  }
  if (Array.isArray(filters.statusNotIn) && filters.statusNotIn.length > 0) {
    andClauses.push({ status: { notIn: filters.statusNotIn } });
  }
  if (filters.starred === true) {
    andClauses.push({ starred: true });
  }
  if (filters.hasOutbound === true) {
    andClauses.push({ messages: { some: { direction: 'outbound' } } });
  }
  if (filters.hasInbound === true) {
    andClauses.push({ messages: { some: { direction: 'inbound' } } });
  }
  if (filters.assignedNotNull === true) {
    andClauses.push({ assignedUserId: { not: null } });
  }
  // Conversations surface (Jack, 2027-01-01): all mail comes through
  // the Inbox, but Conversations shows only REAL conversations — a
  // random imported email (unknown sender, never replied to) stays
  // Inbox-only. An email thread counts as real when it is linked to
  // a contact, the workspace has sent in it (emailed first / replied),
  // its participant matches an existing contact's email, or a human
  // promoted it (starred / assigned). Non-email channels (live chat,
  // Meta, SMS) are customer-initiated conversations by definition.
  if (filters.realOnly === true) {
    const knownEmails = Array.isArray(filters.knownParticipantEmails)
      ? filters.knownParticipantEmails.filter((e: any) => typeof e === 'string' && e)
      : [];
    andClauses.push({
      OR: [
        { channel: { notIn: ['email', 'gmail', 'outlook'] } },
        { contactId: { not: null } },
        { messages: { some: { direction: 'outbound' } } },
        { starred: true },
        { assignedUserId: { not: null } },
        ...(knownEmails.length ? [{ participantEmail: { in: knownEmails } }] : []),
      ],
    });
  }

  if (filters.assignedUserId) {
    if (filters.assignedUserId === 'unassigned') {
      andClauses.push({ assignedUserId: null });
    } else if (filters.assignedUserId === 'me') {
      if (currentUserId) andClauses.push({ assignedUserId: currentUserId });
    } else {
      andClauses.push({ assignedUserId: filters.assignedUserId });
    }
  }

  if (filters.view) {
    if (filters.view === 'unassigned') {
      andClauses.push({ assignedUserId: null });
    } else if (filters.view === 'mine') {
      if (currentUserId) andClauses.push({ assignedUserId: currentUserId });
    } else if (filters.view === 'unread') {
      andClauses.push({ unreadCount: { gt: 0 } });
    } else if (filters.view === 'snoozed') {
      andClauses.push({ status: 'snoozed' });
    } else if (filters.view === 'archived') {
      andClauses.push({ status: 'archived' });
    }
  }

  if (filters.isRead === 'true' || filters.isRead === true) {
    andClauses.push({ unreadCount: 0 });
  } else if (filters.isRead === 'false' || filters.isRead === false) {
    andClauses.push({ unreadCount: { gt: 0 } });
  }

  if (filters.search?.trim()) {
    const q = filters.search.trim();
    andClauses.push({
      OR: [
        { subject: { contains: q } },
        { contact: { firstName: { contains: q } } },
        { contact: { lastName: { contains: q } } },
        { contact: { email: { contains: q } } },
        { contact: { phone: { contains: q } } },
        { participantName: { contains: q } },
        { participantEmail: { contains: q } },
        { messages: { some: { body: { contains: q } } } },
      ],
    });
  }

  if (filters.dateFrom) {
    andClauses.push({ createdAt: { gte: new Date(filters.dateFrom) } });
  }
  if (filters.dateTo) {
    andClauses.push({ createdAt: { lte: new Date(filters.dateTo) } });
  }

  return { AND: andClauses };
}

export async function countConversations(workspaceId: string, filters: Record<string, any> = {}, currentUserId?: string) {
  return db.conversation.count({ where: conversationWhere(workspaceId, filters, currentUserId) });
}

export async function sumConversationUnread(workspaceId: string, filters: Record<string, any> = {}, currentUserId?: string) {
  const agg = await db.conversation.aggregate({
    where: conversationWhere(workspaceId, filters, currentUserId),
    _sum: { unreadCount: true },
  });
  return agg._sum.unreadCount ?? 0;
}

export async function listConversations(workspaceId: string, filters: Record<string, any> = {}, currentUserId?: string) {
  const where = conversationWhere(workspaceId, filters, currentUserId);

  let orderBy: any = [{ lastMessageAt: 'desc' }, { updatedAt: 'desc' }];
  if (filters.sort === 'oldest') {
    orderBy = [{ createdAt: 'asc' }];
  } else if (filters.sort === 'unread_first') {
    orderBy = [{ unreadCount: 'desc' }, { lastMessageAt: 'desc' }, { updatedAt: 'desc' }];
  }

  const include = {
    contact: {
      select: { id: true, firstName: true, lastName: true, email: true, phone: true, color: true, avatarUrl: true, tagsJson: true },
    },
    // Bounded list calls (unified inbox) get a lean latest-message:
    // Gmail rows carry the full HTML body in `attachments`, and pulling
    // that for every thread made Conversations fail to load after a
    // large Gmail import (2027-01-01). Unbounded legacy callers keep
    // the full row exactly as before.
    messages: filters.limit
      ? {
          take: 1,
          orderBy: { createdAt: 'desc' as const },
          select: { id: true, body: true, direction: true, createdAt: true },
        }
      : { take: 1, orderBy: { createdAt: 'desc' as const } },
  };
  const take = filters.limit ? Math.max(1, Number(filters.limit)) : undefined;

  try {
    return await db.conversation.findMany({
      where,
      include,
      orderBy,
      ...(take ? { take } : {}),
    });
  } catch {
    return await db.conversation.findMany({ where, include, orderBy: [{ updatedAt: 'desc' }], ...(take ? { take } : {}) });
  }
}

export async function getConversationMessages(conversationId: string, workspaceId: string) {
  const conversation = await db.conversation.findFirst({
    where: { id: conversationId, workspaceId },
    select: { id: true },
  });
  if (!conversation) return [];
  return db.conversationMessage.findMany({
    where: { conversationId: conversation.id },
    orderBy: { createdAt: 'asc' },
  });
}

export async function sendConversationMessage(
  conversationId: string,
  body: string,
  sender: string,
  direction: string,
  workspaceId: string,
) {
  const owned = await db.conversation.findUnique({
    where: { id: conversationId },
    select: { id: true, workspaceId: true },
  });
  if (!owned || owned.workspaceId !== workspaceId) throw new Error('Conversation not found');
  const msg = await db.conversationMessage.create({
    data: { conversationId, sender: sender ?? 'user', body, direction: direction ?? 'outbound' },
  });
  const conversation = await db.conversation.update({
    where: { id: conversationId },
    data: { updatedAt: new Date(), lastMessageAt: new Date() },
  }).catch(() => null);

  if (conversation) {
    if (msg.direction === 'inbound') {
      emitTrigger(conversation.workspaceId, 'conversation.message_received', {
        conversationId: conversation.id,
        messageId: msg.id,
        contactId: conversation.contactId,
        channel: (conversation as any).channel ?? 'chat',
        body: msg.body,
        receivedAt: new Date().toISOString(),
      }).catch(console.error);
    } else {
      emitTrigger(conversation.workspaceId, 'conversation.message_sent', {
        conversationId: conversation.id,
        messageId: msg.id,
        contactId: conversation.contactId,
        channel: (conversation as any).channel ?? 'chat',
        body: msg.body,
        sentAt: new Date().toISOString(),
      }).catch(console.error);
    }
  }

  return msg;
}

// ── Analytics ─────────────────────────────────────────────────────────────────

export async function getAnalyticsOverview(workspaceId: string, days = 30) {
  const from = new Date(Date.now() - days * 86_400_000);
  const [
    totalContacts, newContacts, allDeals, wonDealsRecent,
    openConvos, totalAppointments, completedApts
  ] = await Promise.all([
    db.contact.count({ where: { workspaceId } }),
    db.contact.count({ where: { workspaceId, createdAt: { gte: from } } }),
    db.deal.findMany({ where: { workspaceId }, include: { pipelineStage: true } }),
    db.deal.findMany({ where: { workspaceId, createdAt: { gte: from }, OR: [{ status: 'won' }, { pipelineStage: { isWon: true } }] }, include: { pipelineStage: true } }),
    db.conversation.count({ where: { workspaceId, status: 'open' } }),
    db.appointment.count({ where: { workspaceId } }),
    db.appointment.count({ where: { workspaceId, status: 'completed' } }),
  ]);

  // A deal is won by flag, never by stage name (see getBusinessMetrics).
  const isWonDeal = (d: any) => d.status === 'won' || d.pipelineStage?.isWon;
  const allWon = allDeals.filter(isWonDeal);
  const now = new Date();

  const monthlyRevenue = Array.from({ length: 6 }, (_, i) => {
    const m = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1);
    const mEnd = new Date(now.getFullYear(), now.getMonth() - (5 - i) + 1, 1);
    const monthWon = allDeals.filter(
      (d) => isWonDeal(d) && d.updatedAt >= m && d.updatedAt < mEnd,
    );
    return { month: m.toLocaleString('default', { month: 'short' }), won: monthWon.reduce((s, d) => s + d.amount, 0), deals: monthWon.length };
  });

  // byStage lists the stages that actually have deals — the old hardcoded
  // name list omitted 'Closed', so a default-template workspace's won
  // deals vanished from it entirely.
  const stagesById = new Map<string, NonNullable<(typeof allDeals)[number]['pipelineStage']>>();
  for (const d of allDeals) {
    if (d.pipelineStage && !stagesById.has(d.pipelineStage.id)) {
      stagesById.set(d.pipelineStage.id, d.pipelineStage);
    }
  }
  const presentStages = [...stagesById.values()].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const byStage = presentStages.map((stage) => ({
    name: stage.name,
    count: allDeals.filter((d) => d.pipelineStage?.id === stage.id).length,
    value: allDeals.filter((d) => d.pipelineStage?.id === stage.id).reduce((s, d) => s + d.amount, 0),
  }));

  return {
    contacts: { total: totalContacts, newThisPeriod: newContacts },
    deals: {
      total: allDeals.length,
      totalValue: allDeals.reduce((s, d) => s + d.amount, 0),
      won: allWon.length,
      wonValue: allWon.reduce((s, d) => s + d.amount, 0),
      recentWon: wonDealsRecent.length,
      recentRevenue: wonDealsRecent.reduce((s, d) => s + d.amount, 0),
      byStage,
    },
    conversations: { open: openConvos },
    appointments: { total: totalAppointments, completed: completedApts },
    monthlyRevenue,
  };
}

// ── Today queue (Phase 2 Slice 3) ───────────────────────────────────────────
// The command center: lead in → reply/follow up → book/move pipeline →
// done. One bounded payload, one section per next-action kind. Every
// section is computed independently (Promise.allSettled): a section that
// fails reports { status: 'error' } and NEVER zeros or empties the rest —
// error is not zero, and an empty section is a real, verified empty.
// Counts are true totals; items are the top few, oldest/most-urgent first.

export interface TodaySection<T = any> {
  status: 'ok' | 'error';
  count: number | null;
  items: T[];
  error?: string;
  [extra: string]: unknown;
}

const TODAY_ITEM_LIMIT = 5;

function sectionOk<T>(count: number, items: T[], extra: Record<string, unknown> = {}): TodaySection<T> {
  return { status: 'ok', count, items, ...extra };
}

async function todayAwaitingReply(workspaceId: string, now: Date) {
  // Both conversation stores (unified inbox read-both: no writer writes
  // the same message to both, so merging cannot double-count).
  const [convos, inboxConvos] = await Promise.all([
    db.conversation.findMany({
      where: { workspaceId, status: 'open' },
      include: {
        contact: { select: { id: true, firstName: true, lastName: true, email: true } },
        messages: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    }),
    db.inboxConversation.findMany({
      where: { workspaceId, status: 'open' },
      include: {
        inboxContact: { select: { name: true, email: true } },
        messages: { where: { private: false }, orderBy: { createdAt: 'desc' }, take: 1 },
      },
    }),
  ]);
  const snoozed = (c: any) => c.snoozedUntil && new Date(c.snoozedUntil) > now;
  const items: any[] = [];
  for (const c of convos as any[]) {
    const last = c.messages?.[0];
    if (!last || last.direction !== 'inbound' || snoozed(c)) continue;
    items.push({
      id: c.id,
      source: 'conversation',
      contactId: c.contactId ?? c.contact?.id ?? null,
      contactName: c.contact
        ? `${c.contact.firstName} ${c.contact.lastName || ''}`.trim() || c.contact.email || 'Customer'
        : 'Customer',
      subject: c.subject || null,
      snippet: (last.body || '').slice(0, 90),
      waitingSince: last.createdAt,
      waitMinutes: Math.max(0, Math.floor((now.getTime() - new Date(last.createdAt).getTime()) / 60_000)),
      link: '/conversations',
    });
  }
  for (const c of inboxConvos as any[]) {
    const last = c.messages?.[0];
    if (!last || last.senderType !== 'contact' || snoozed(c)) continue;
    items.push({
      id: c.id,
      source: 'inbox',
      contactId: c.crmContactId ?? null,
      contactName: c.inboxContact?.name || c.inboxContact?.email || 'Website visitor',
      subject: c.subject || null,
      snippet: (last.content || '').slice(0, 90),
      waitingSince: last.createdAt,
      waitMinutes: Math.max(0, Math.floor((now.getTime() - new Date(last.createdAt).getTime()) / 60_000)),
      link: '/conversations',
    });
  }
  items.sort((a, b) => new Date(a.waitingSince).getTime() - new Date(b.waitingSince).getTime());
  return sectionOk(items.length, items.slice(0, TODAY_ITEM_LIMIT));
}

async function todayTasksDue(workspaceId: string, endOfToday: Date, now: Date) {
  const where = {
    workspaceId,
    status: { not: 'completed' },
    dueDate: { not: null, lte: endOfToday },
  };
  const [count, overdueCount, rows] = await Promise.all([
    db.task.count({ where }),
    db.task.count({ where: { ...where, dueDate: { lt: now } } }),
    db.task.findMany({
      where,
      include: {
        contact: { select: { id: true, firstName: true, lastName: true } },
        deal: { select: { id: true, title: true } },
      },
      orderBy: { dueDate: 'asc' },
      take: TODAY_ITEM_LIMIT,
    }),
  ]);
  return sectionOk(count, (rows as any[]).map((t) => ({
    id: t.id,
    title: t.title,
    type: t.type,
    priority: t.priority,
    dueDate: t.dueDate,
    overdue: new Date(t.dueDate) < now,
    contactId: t.contactId ?? null,
    contactName: t.contact ? `${t.contact.firstName} ${t.contact.lastName || ''}`.trim() : null,
    dealId: t.dealId ?? null,
    dealTitle: t.deal?.title ?? null,
    link: '/crm/tasks',
  })), { overdueCount });
}

async function todayAppointments(workspaceId: string, startOfToday: Date, endOfToday: Date) {
  const rows = await db.appointment.findMany({
    where: {
      workspaceId,
      startTime: { gte: startOfToday, lte: endOfToday },
      status: { notIn: ['cancelled', 'no_show'] },
    },
    include: { contact: { select: { id: true, firstName: true, lastName: true } } },
    orderBy: { startTime: 'asc' },
  });
  return sectionOk(rows.length, (rows as any[]).slice(0, TODAY_ITEM_LIMIT).map((a) => ({
    id: a.id,
    title: a.title,
    startTime: a.startTime,
    endTime: a.endTime,
    status: a.status,
    contactId: a.contactId ?? null,
    contactName: a.contact ? `${a.contact.firstName} ${a.contact.lastName || ''}`.trim() : null,
    link: '/business/calendar',
  })));
}

async function todayDealsNeedingNextStep(workspaceId: string, now: Date) {
  // Open deal (by status AND stage flags — never by stage name) with no
  // open task attached: nobody has a next step scheduled. Sorted by
  // urgency: closing soonest first, then stalest.
  const deals = await db.deal.findMany({
    where: {
      workspaceId,
      status: { notIn: ['won', 'lost'] },
      OR: [{ pipelineStageId: null }, { pipelineStage: { isWon: false, isLost: false } }],
      tasks: { none: { status: { not: 'completed' } } },
    },
    include: {
      pipelineStage: { select: { name: true } },
      contact: { select: { id: true, firstName: true, lastName: true } },
    },
  });
  const soonMs = 14 * 86_400_000;
  const scored = (deals as any[]).map((d) => {
    const closeMs = d.closeDate ? new Date(d.closeDate).getTime() - now.getTime() : null;
    const staleDays = Math.floor((now.getTime() - new Date(d.updatedAt).getTime()) / 86_400_000);
    return { d, closeMs, staleDays, urgent: closeMs != null && closeMs <= soonMs };
  });
  scored.sort((a, b) => {
    if (a.urgent !== b.urgent) return a.urgent ? -1 : 1;
    if (a.urgent && b.urgent) return (a.closeMs ?? 0) - (b.closeMs ?? 0);
    return b.staleDays - a.staleDays;
  });
  return sectionOk(scored.length, scored.slice(0, TODAY_ITEM_LIMIT).map(({ d, staleDays }) => ({
    id: d.id,
    title: d.title,
    amount: d.amount,
    stage: d.pipelineStage?.name ?? 'Open',
    closeDate: d.closeDate ?? null,
    staleDays,
    contactId: d.contactId ?? null,
    contactName: d.contact ? `${d.contact.firstName} ${d.contact.lastName || ''}`.trim() : null,
    link: `/crm/opportunities/${d.id}`,
  })));
}

async function todayApprovals(workspaceId: string) {
  // AssistantToolCall pending is the real queue. Legacy AIAction rows are
  // only counted when the legacy AI surface is actually enabled — with
  // the flag off those routes don't exist, so counting them would send
  // the owner to approve something they cannot reach.
  const [count, rows, legacyCount] = await Promise.all([
    db.assistantToolCall.count({ where: { workspaceId, status: 'pending' } }),
    db.assistantToolCall.findMany({
      where: { workspaceId, status: 'pending' },
      orderBy: { createdAt: 'asc' },
      take: TODAY_ITEM_LIMIT,
      // args ride along so the Dashboard queue can show the exact
      // copy and edit-in-place before approving (approve accepts
      // edited args; see assistant.routes approve handler).
      select: { id: true, toolName: true, risk: true, createdAt: true, args: true },
    }),
    FEATURES.legacyAi
      ? db.aIAction.count({ where: { workspaceId, status: 'pending' } })
      : Promise.resolve(0),
  ]);
  return sectionOk(count + legacyCount, (rows as any[]).map((r) => ({
    id: r.id,
    toolName: r.toolName,
    risk: r.risk,
    createdAt: r.createdAt,
    args: r.args ?? {},
    link: '/assistant',
  })), { assistantCount: count, legacyCount });
}

async function todayCaptureHealth(workspaceId: string, now: Date) {
  const since = new Date(now.getTime() - 7 * 86_400_000);
  const [recent, lastAccepted, sources] = await Promise.all([
    db.captureEvent.findMany({
      where: { workspaceId, createdAt: { gte: since } },
      select: {
        id: true, kind: true, status: true, createdAt: true, captureSourceId: true, contactId: true,
        contact: { select: { id: true, firstName: true, lastName: true, email: true } },
        captureSource: { select: { id: true, label: true, kind: true } },
      },
      orderBy: { createdAt: 'desc' },
    }),
    db.captureEvent.findFirst({
      where: { workspaceId, status: 'accepted' },
      orderBy: { createdAt: 'desc' },
      select: { id: true, kind: true, createdAt: true, contactId: true },
    }),
    db.captureSource.findMany({
      where: { workspaceId },
      select: { id: true, kind: true, label: true, enabled: true },
    }),
  ]);
  const byKind: Record<string, { accepted: number; duplicate: number; spam: number }> = {};
  for (const e of recent as any[]) {
    const row = byKind[e.kind] ?? { accepted: 0, duplicate: 0, spam: 0 };
    if (e.status === 'accepted') row.accepted += 1;
    else if (e.status === 'duplicate') row.duplicate += 1;
    else if (e.status === 'spam') row.spam += 1;
    byKind[e.kind] = row;
  }
  const accepted7d = (recent as any[]).filter((e) => e.status === 'accepted').length;
  // New leads are a Today next action, not just a health count: the
  // newest accepted captures (last 7d, top 5) ride along as items so a
  // fresh lead is obvious and one click from the contact. count stays
  // the true 7d accepted total; items are only the newest few.
  const kindLabel: Record<string, string> = {
    form: 'Website form', booking: 'Booking', widget: 'Website widget', qr: 'QR code', manual: 'Manual entry',
  };
  const newLeads = (recent as any[])
    .filter((e) => e.status === 'accepted')
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, TODAY_ITEM_LIMIT)
    .map((e) => {
      const contactName = [e.contact?.firstName, e.contact?.lastName].filter(Boolean).join(' ').trim()
        || e.contact?.email || 'New lead';
      const href = e.contactId ? `/crm/contacts/${e.contactId}` : '/conversations';
      return {
        id: e.id,
        contactId: e.contactId ?? null,
        contactName,
        contactEmail: e.contact?.email ?? null,
        kind: e.kind,
        sourceLabel: e.captureSource?.label || kindLabel[e.kind] || e.kind,
        capturedAt: e.createdAt,
        href,
        link: href,
      };
    });
  return sectionOk(accepted7d, newLeads, {
    windowDays: 7,
    byKind,
    duplicates7d: (recent as any[]).filter((e) => e.status === 'duplicate').length,
    spam7d: (recent as any[]).filter((e) => e.status === 'spam').length,
    lastCaptureAt: lastAccepted?.createdAt ?? null,
    lastCaptureKind: lastAccepted?.kind ?? null,
    sourcesTotal: (sources as any[]).length,
    sourcesEnabled: (sources as any[]).filter((s) => s.enabled).length,
    link: '/settings?tab=capture',
  });
}

async function todayRecipeHealth(workspaceId: string, now: Date) {
  const since = new Date(now.getTime() - 7 * 86_400_000);
  const [activeAutomations, activeEnrollments, errorEnrollments] = await Promise.all([
    db.automation.count({ where: { workspaceId, status: 'ACTIVE' } }),
    db.automationEnrollment.count({ where: { workspaceId, exitedAt: null } }),
    db.automationEnrollment.findMany({
      where: { workspaceId, exitedAt: null, lastError: { not: null } },
      include: { automation: { select: { id: true, name: true } } },
      orderBy: { enrolledAt: 'desc' },
      take: TODAY_ITEM_LIMIT,
    }),
  ]);
  const recentErrors = (errorEnrollments as any[]).filter(
    (e) => new Date(e.enrolledAt) >= since || e.lastError,
  );
  return sectionOk(recentErrors.length, recentErrors.map((e) => ({
    id: e.id,
    automationId: e.automationId,
    automationName: e.automation?.name ?? 'Automation',
    error: e.lastError,
    enrolledAt: e.enrolledAt,
    link: '/email-marketing/automations',
  })), {
    activeAutomations,
    activeEnrollments,
    errorCount: recentErrors.length,
    link: '/email-marketing/automations',
  });
}

/**
 * Today's money + work (Dashboard command center, blueprint §6.2/§7.1).
 * Real records only: CustomerInvoice / Estimate / ServiceJob, workspace
 * timezone day bounds, integer cents. Owed = sent invoices' unpaid
 * balance (total − amountPaid), overdue = due date passed. Estimates
 * awaiting = sent, not decided, not past expiry. Jobs today =
 * scheduled/in-progress starting inside today's bounds. Item lists ride
 * along so every headline number clicks through to its records (there
 * is no Sales list page yet — items link to the deal/contact record).
 */
async function todayMoney(workspaceId: string, startOfToday: Date, endOfToday: Date, now: Date) {
  const [collected, owed, estimates, jobs] = await Promise.all([
    db.customerInvoice.findMany({
      where: { workspaceId, status: 'paid', paidAt: { gte: startOfToday, lte: endOfToday } },
      include: { contact: { select: { id: true, firstName: true, lastName: true } } },
      orderBy: { paidAt: 'desc' },
    }),
    db.customerInvoice.findMany({
      where: { workspaceId, status: { in: ['sent', 'failed'] } },
      include: { contact: { select: { id: true, firstName: true, lastName: true } } },
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }],
    }),
    db.estimate.findMany({
      where: {
        workspaceId,
        status: 'sent',
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      include: { contact: { select: { id: true, firstName: true, lastName: true } } },
      orderBy: { sentAt: 'asc' },
    }),
    db.serviceJob.findMany({
      where: {
        workspaceId,
        status: { in: ['scheduled', 'in_progress'] },
        scheduledStart: { gte: startOfToday, lte: endOfToday },
      },
      include: { contact: { select: { id: true, firstName: true, lastName: true } } },
      orderBy: { scheduledStart: 'asc' },
    }),
  ]);
  const name = (r: any) => (r.contact ? `${r.contact.firstName} ${r.contact.lastName || ''}`.trim() : null);
  const link = (r: any) =>
    r.dealId ? `/crm/opportunities/${r.dealId}` : r.contactId ? `/crm/contacts/${r.contactId}` : '/crm/opportunities';
  const balance = (r: any) => Math.max(0, (r.totalCents || 0) - (r.amountPaidCents || 0));
  const owedRows = (owed as any[]).filter((r) => balance(r) > 0);
  const overdueRows = owedRows.filter((r) => r.dueDate && new Date(r.dueDate) < now);
  const currencies = [
    ...new Set(
      [...(collected as any[]), ...owedRows, ...(estimates as any[])].map((r) => r.currency || 'USD'),
    ),
  ];
  const upcomingJob = (jobs as any[]).find((j) => j.scheduledStart && new Date(j.scheduledStart) >= now);
  return sectionOk(owedRows.length, [], {
    currency: currencies.length === 1 ? currencies[0] : null,
    currencies,
    collectedTodayCents: (collected as any[]).reduce(
      (s, r) => s + (r.amountPaidCents || r.totalCents || 0), 0),
    collectedTodayCount: (collected as any[]).length,
    owedCents: owedRows.reduce((s, r) => s + balance(r), 0),
    owedCount: owedRows.length,
    overdueCents: overdueRows.reduce((s, r) => s + balance(r), 0),
    overdueCount: overdueRows.length,
    estimatesAwaitingCents: (estimates as any[]).reduce((s, r) => s + (r.totalCents || 0), 0),
    estimatesAwaitingCount: (estimates as any[]).length,
    jobsTodayCount: (jobs as any[]).length,
    nextJobAt: upcomingJob?.scheduledStart ?? null,
    collectedItems: (collected as any[]).slice(0, TODAY_ITEM_LIMIT).map((r) => ({
      id: r.id, title: r.title, amountCents: r.amountPaidCents || r.totalCents || 0,
      paidAt: r.paidAt, contactName: name(r), link: link(r),
    })),
    owedItems: owedRows.slice(0, TODAY_ITEM_LIMIT).map((r) => ({
      id: r.id, title: r.title, amountCents: balance(r), dueDate: r.dueDate,
      overdue: !!(r.dueDate && new Date(r.dueDate) < now), contactName: name(r), link: link(r),
    })),
    estimateItems: (estimates as any[]).slice(0, TODAY_ITEM_LIMIT).map((r) => ({
      id: r.id, title: r.title, amountCents: r.totalCents || 0, sentAt: r.sentAt,
      expiresAt: r.expiresAt, contactName: name(r), link: link(r),
    })),
    jobItems: (jobs as any[]).slice(0, TODAY_ITEM_LIMIT).map((r) => ({
      id: r.id, title: r.title, scheduledStart: r.scheduledStart, status: r.status,
      contactName: name(r), link: link(r),
    })),
  });
}

export async function getTodayQueue(workspaceId: string, tz?: string, now: Date = new Date()) {
  // Unified Slice F: the workspace's configured timezone defines "today";
  // the viewer's browser timezone (?tz=) is only the unconfigured fallback.
  const resolvedTz = await resolveWorkspaceTimezone(workspaceId, tz);
  const bounds = resolvedTz.timezone ? dayBoundsInTimezone(resolvedTz.timezone, now) : null;
  const startOfToday = bounds?.startOfToday
    ?? new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const endOfToday = bounds?.endOfToday
    ?? new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

  const sections = {
    moneyToday: () => todayMoney(workspaceId, startOfToday, endOfToday, now),
    awaitingReply: () => todayAwaitingReply(workspaceId, now),
    tasksDue: () => todayTasksDue(workspaceId, endOfToday, now),
    appointmentsToday: () => todayAppointments(workspaceId, startOfToday, endOfToday),
    dealsNeedingNextStep: () => todayDealsNeedingNextStep(workspaceId, now),
    approvals: () => todayApprovals(workspaceId),
    captureHealth: () => todayCaptureHealth(workspaceId, now),
    recipeHealth: () => todayRecipeHealth(workspaceId, now),
  } as const;

  const keys = Object.keys(sections) as Array<keyof typeof sections>;
  const settled = await Promise.allSettled(keys.map((k) => sections[k]()));
  const out: Record<string, TodaySection> = {};
  settled.forEach((r, i) => {
    out[keys[i]] = r.status === 'fulfilled'
      ? r.value
      : { status: 'error', count: null, items: [], error: 'This section could not be loaded.' };
    if (r.status === 'rejected') console.error(`[Today:${keys[i]}]`, r.reason);
  });

  return {
    date: startOfToday.toISOString(),
    timezone: bounds ? resolvedTz.timezone : null,
    timezoneSource: bounds ? resolvedTz.source : null,
    generatedAt: now.toISOString(),
    sections: out,
  };
}
