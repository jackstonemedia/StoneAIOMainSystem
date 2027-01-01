/**
 * CRM Service — all business logic and DB access for the CRM domain.
 * Routes call these functions and handle HTTP concerns only.
 */
import { db } from '../../infrastructure/database/client.js';
import { emitTrigger } from './trigger-emitter.service.js';
import { AppError } from '../middleware/error.js';
import { validateTagColor, TAG_COLOR_UNSET } from './tagColor.js';

// Workspace isolation: a foreign-key id supplied by a caller must name a
// row in the caller's own workspace, otherwise attaching it leaks the
// other workspace's row through relation includes and pollutes its
// timelines/scores.
async function assertOwnFk(
  model: 'contact' | 'company' | 'deal' | 'pipeline' | 'appointment',
  id: unknown,
  workspaceId: string,
): Promise<void> {
  if (id === undefined || id === null || id === '') return;
  const row = await (db as any)[model].findFirst({ where: { id: String(id), workspaceId }, select: { id: true } });
  if (!row) throw new AppError(400, `${model} not found in this workspace`);
}
async function assertOwnStage(stageId: unknown, workspaceId: string): Promise<void> {
  if (stageId === undefined || stageId === null || stageId === '') return;
  const row = await db.pipelineStage.findFirst({
    where: { id: String(stageId), pipeline: { workspaceId } },
    select: { id: true },
  });
  if (!row) throw new AppError(400, 'pipeline stage not found in this workspace');
}

// ── Types ─────────────────────────────────────────────────────────────────────

export interface ContactFilters {
  search?: string;
  status?: string;
  page?: number;
  limit?: number;
  filtersJson?: string;
  /** Outline Step 2.4: server-side sort so order holds across infinite scroll. */
  sort?: string;
  direction?: string;
  /** Outline Step 2.4: every matching id (select-all), no pagination. */
  idsOnly?: boolean;
}

const CONTACT_SORT_FIELDS = ['name', 'email', 'businessName', 'createdAt', 'updatedAt'] as const;

function contactOrderBy(sort?: string, direction?: string): any {
  const dir = direction === 'asc' ? 'asc' : 'desc';
  switch (sort) {
    case 'name':
      return [{ firstName: dir }, { lastName: dir }, { createdAt: 'desc' }];
    case 'email':
      return [{ email: dir }, { createdAt: 'desc' }];
    case 'businessName':
      return [{ company: { name: dir } }, { createdAt: 'desc' }];
    case 'updatedAt':
      return { updatedAt: dir };
    case 'createdAt':
      return { createdAt: dir };
    default:
      return { createdAt: 'desc' };
  }
}

function sortFormattedContacts(contacts: any[], sort?: string, direction?: string): any[] {
  if (!sort || !(CONTACT_SORT_FIELDS as readonly string[]).includes(sort)) return contacts;
  const dir = direction === 'asc' ? 1 : -1;
  const value = (c: any) => {
    if (sort === 'createdAt' || sort === 'updatedAt') return new Date(c[sort]).getTime();
    return String(c[sort] ?? '').toLowerCase();
  };
  return [...contacts].sort((a, b) => {
    const va = value(a);
    const vb = value(b);
    if (va < vb) return -dir;
    if (va > vb) return dir;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
}

export function buildPrismaWhere(group: any): any {
  if (!group) return {};
  if (Array.isArray(group)) {
    if (group.length === 0) return {};
    return { AND: group.map(buildRule) };
  }
  if (group.matchMode) {
    if (!group.rules || group.rules.length === 0) return {};
    const arr = group.rules.filter((r: any) => r.value || r.operator === 'not_empty' || r.operator === 'is not empty').map(buildPrismaWhere);
    if (arr.length === 0) return {};
    return group.matchMode === 'any' ? { OR: arr } : { AND: arr };
  }
  return buildRule(group);
}

function buildRule(f: any): any {
  const { field, operator, value } = f;
  
  // Support both 'not_empty' and 'is not empty' operator naming
  if (operator === 'not_empty' || operator === 'is not empty') {
    if (field === 'tags' || field === 'tagsJson' || field === 'tag') {
      return { AND: [{ tagsJson: { not: null } }, { tagsJson: { not: '[]' } }, { tagsJson: { not: '' } }] };
    }
    if (field === 'name') return { OR: [{ firstName: { not: null } }, { lastName: { not: null } }] };
    return { [field]: { not: null } };
  }

  const val = String(value || '').trim();
  if (!val) return {}; // skip empty value rules
  
  if (field === 'tags' || field === 'tagsJson' || field === 'tag') {
    return {
      OR: [
        { tagsJson: { contains: val, mode: 'insensitive' } },
        { tagsJson: { contains: val.replace(/-/g, ' '), mode: 'insensitive' } },
        { tagsJson: { contains: val.replace(/\s+/g, '-'), mode: 'insensitive' } },
      ],
    };
  }

  if (field === 'name') {
    if (operator === 'contains') return { OR: [{ firstName: { contains: val } }, { lastName: { contains: val } }] };
    if (operator === 'equals') return { OR: [{ firstName: { equals: val } }, { lastName: { equals: val } }] };
    if (operator === 'starts_with' || operator === 'starts with') return { OR: [{ firstName: { startsWith: val } }, { lastName: { startsWith: val } }] };
  }

  let pOp = 'equals';
  if (operator === 'contains') pOp = 'contains';
  if (operator === 'starts_with' || operator === 'starts with') pOp = 'startsWith';

  if (field === 'businessName') return { company: { name: { [pOp]: val } } };

  return { [field]: { [pOp]: val } };
}

export interface ContactCreateInput {
  firstName: string;
  lastName?: string | null;
  middleName?: string | null;
  suffix?: string | null;
  avatarUrl?: string | null;
  email?: string | null;
  emailsJson?: string | null;
  phone?: string | null;
  phonesJson?: string | null;
  companyId?: string | null;
  title?: string | null;
  tagsJson?: string | null;
  color?: string | null;
  source?: string | null;
  status?: string | null;
  about?: string | null;
}

export interface DealCreateInput {
  title: string;
  amount?: number | null;
  priority?: 'low' | 'medium' | 'high' | null;
  probability?: number | null;
  closeDate?: string | null;
  pipelineStageId: string;
  companyId?: string | null;
  contactId?: string | null;
  description?: string | null;
}

export interface TaskCreateInput {
  title: string;
  description?: string | null;
  dueDate?: string | null;
  assigneeId?: string | null;
  contactId?: string | null;
  companyId?: string | null;
  dealId?: string | null;
  appointmentId?: string | null;
  status?: 'pending' | 'completed' | null;
  priority?: 'low' | 'medium' | 'high' | null;
  type?: string | null;
}

// ── Contact helpers ───────────────────────────────────────────────────────────

function formatContact(c: any) {
  return {
    ...c,
    name: `${c.firstName} ${c.lastName ?? ''}`.trim(),
    businessName: c.company?.name ?? '',
    tags: JSON.parse(c.tagsJson ?? '[]'),
    color: '#FFFFFF',
  };
}

// ── Dashboard ─────────────────────────────────────────────────────────────────

export async function getDashboard(workspaceId: string) {
  const now = new Date();
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const firstOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  const [
    totalContacts,
    newContactsThisMonth,
    allDeals,
    wonDealsLast30,
    activitiesToday,
    tasksOverdue,
    recentActivities,
    topContacts,
    pipelines,
  ] = await Promise.all([
    db.contact.count({ where: { workspaceId } }),
    db.contact.count({ where: { workspaceId, createdAt: { gte: firstOfMonth } } }),
    db.deal.findMany({ where: { workspaceId }, include: { pipelineStage: true } }),
    db.deal.findMany({ where: { workspaceId, OR: [{ status: 'won' }, { pipelineStage: { isWon: true } }], updatedAt: { gte: thirtyDaysAgo } } }),
    db.activity.count({ where: { workspaceId, createdAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) } } }),
    db.task.count({ where: { workspaceId, status: 'pending', dueDate: { lt: new Date() } } }),
    db.activity.findMany({ where: { workspaceId }, orderBy: { createdAt: 'desc' }, take: 8 }),
    db.contact.findMany({ where: { workspaceId }, orderBy: { leadScore: 'desc' }, take: 5, include: { company: true } }),
    db.pipeline.findMany({ where: { workspaceId }, include: { stages: { orderBy: { order: 'asc' } } } }),
  ]);

  // A deal is won/lost by flag, never by stage name (see business.service.ts).
  const isWonDeal = (d: any) => d.status === 'won' || d.pipelineStage?.isWon;
  const isLostDeal = (d: any) => d.status === 'lost' || d.pipelineStage?.isLost;
  const openDeals = allDeals.filter((d) => !isWonDeal(d) && !isLostDeal(d));
  const wonDealsValue = wonDealsLast30.reduce((s, d) => s + d.amount, 0);
  const openDealsValue = openDeals.reduce((s, d) => s + d.amount, 0);

  const formatCur = (n: number) => {
    if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `$${Math.round(n / 1_000)}k`;
    return `$${n.toLocaleString()}`;
  };

  const pipeline = pipelines[0];
  const dealsByStage = pipeline
    ? pipeline.stages.map((stage) => {
        const stageDeals = allDeals.filter((d) => d.pipelineStageId === stage.id);
        return {
          stageName: stage.name,
          count: stageDeals.length,
          value: stageDeals.reduce((s, d) => s + d.amount, 0),
        };
      })
    : [];

  const totalWon = allDeals.filter(isWonDeal).length;
  const totalLost = allDeals.filter(isLostDeal).length;
  const conversionRate = totalWon + totalLost > 0 ? (totalWon / (totalWon + totalLost)) * 100 : 0;

  return {
    stats: {
      totalContacts,
      newContactsThisMonth,
      openDeals: openDeals.length,
      openDealsValue: formatCur(openDealsValue),
      wonDeals: wonDealsLast30.length,
      wonDealsValue: formatCur(wonDealsValue),
      activitiesToday,
      tasksOverdue,
    },
    recentActivities,
    topContacts: topContacts.map(formatContact),
    dealsByStage,
    conversionRate: Math.round(conversionRate * 10) / 10,
  };
}

export function matchesRule(contact: any, rule: any): boolean {
  if (!rule || typeof rule !== 'object') return true;
  const { field, operator, value } = rule;
  const val = String(value || '').toLowerCase().trim();

  if (operator === 'not_empty' || operator === 'is not empty') {
    if (field === 'tags' || field === 'tagsJson' || field === 'tag') {
      const tags = Array.isArray(contact.tags) ? contact.tags : JSON.parse(contact.tagsJson || '[]');
      return Array.isArray(tags) && tags.length > 0;
    }
    if (field === 'name') return Boolean((contact.firstName || contact.lastName || '').trim());
    return Boolean(contact[field]);
  }

  if (field === 'tags' || field === 'tagsJson' || field === 'tag') {
    let tags: string[] = [];
    try {
      tags = Array.isArray(contact.tags)
        ? contact.tags
        : JSON.parse(contact.tagsJson || '[]');
    } catch {
      tags = [];
    }

    if (operator === 'is_empty' || operator === 'is empty') {
      return !Array.isArray(tags) || tags.length === 0;
    }

    if (!Array.isArray(tags) || tags.length === 0) {
      return operator === 'not_contains' || operator === 'does not contain' || operator === 'not_equals';
    }

    if (!val && operator !== 'is_empty' && operator !== 'is empty') return true;

    const matchesAnyTag = tags.some((t: string) => {
      const tagStr = String(t || '').toLowerCase().trim();
      const cleanVal = val.toLowerCase().trim();
      const tagWithSpaces = tagStr.replace(/-/g, ' ');
      const valWithSpaces = cleanVal.replace(/-/g, ' ');

      if (operator === 'equals' || operator === 'is') return tagStr === cleanVal || tagWithSpaces === valWithSpaces;
      if (operator === 'starts_with' || operator === 'starts with') return tagStr.startsWith(cleanVal);
      if (operator === 'in') {
        const set = Array.isArray(value) ? value.map((v: any) => String(v).toLowerCase().trim()) : val.split(',').map(v => v.trim());
        return set.includes(tagStr);
      }
      // 'contains' / default:
      return (
        tagStr.includes(cleanVal) ||
        cleanVal.includes(tagStr) ||
        tagWithSpaces.includes(valWithSpaces)
      );
    });

    if (operator === 'not_contains' || operator === 'does not contain' || operator === 'not_equals' || operator === 'is not') {
      return !matchesAnyTag;
    }

    return matchesAnyTag;
  }

  if (!val) return true;

  if (field === 'name') {
    const fullName = `${contact.firstName || ''} ${contact.lastName || ''}`.toLowerCase();
    if (operator === 'equals') return fullName === val;
    if (operator === 'starts_with' || operator === 'starts with') return fullName.startsWith(val);
    return fullName.includes(val);
  }

  if (field === 'businessName') {
    const bName = String(contact.businessName || contact.company?.name || '').toLowerCase();
    if (operator === 'equals') return bName === val;
    if (operator === 'starts_with' || operator === 'starts with') return bName.startsWith(val);
    return bName.includes(val);
  }

  const fieldValue = String(contact[field] || '').toLowerCase();
  if (operator === 'equals') return fieldValue === val;
  if (operator === 'starts_with' || operator === 'starts with') return fieldValue.startsWith(val);
  return fieldValue.includes(val);
}

export function extractRulesAndMatchMode(input: any): { rules: any[]; matchMode: string } {
  if (!input) return { rules: [], matchMode: 'all' };

  let current = input;
  if (typeof current === 'string') {
    try { current = JSON.parse(current); } catch { return { rules: [], matchMode: 'all' }; }
  }

  let matchMode = 'all';

  for (let i = 0; i < 3; i++) {
    if (Array.isArray(current)) {
      return { rules: current, matchMode };
    }
    if (current && typeof current === 'object') {
      if (current.matchMode) matchMode = current.matchMode;
      if (Array.isArray(current.rules)) {
        return { rules: current.rules, matchMode };
      }
      if (current.rules && typeof current.rules === 'object') {
        current = current.rules;
      } else if (current.filters && (Array.isArray(current.filters) || typeof current.filters === 'object')) {
        current = current.filters;
      } else {
        break;
      }
    } else {
      break;
    }
  }

  return { rules: Array.isArray(current) ? current : [], matchMode };
}

// ── Contacts ──────────────────────────────────────────────────────────────────

export function listContacts(
  workspaceId: string,
  filters: ContactFilters & { idsOnly: true },
): Promise<{ ids: string[]; total: number }>;
export function listContacts(
  workspaceId: string,
  filters: ContactFilters,
): Promise<{ contacts: any[]; total: number; page: number; limit: number }>;
export async function listContacts(workspaceId: string, filters: ContactFilters) {
  const { search, status, page = 1, limit = 50 } = filters;
  const where: any = { workspaceId };

  if (search) {
    // Split into terms: a full name ("Alex Rivera") matches no single
    // field as a substring, so the old single-contains query returned
    // zero rows for every full-name search (found live by the Phase 4
    // eval 2026-11-13 — the model burned rounds re-searching). Every
    // term must appear in some field (first/last name, email, phone,
    // company name). Case-insensitive: callers query in any case.
    const terms = String(search).trim().split(/\s+/).filter(Boolean);
    if (terms.length > 0) {
      where.AND = terms.map((term) => ({
        OR: [
          { firstName: { contains: term, mode: 'insensitive' } },
          { lastName: { contains: term, mode: 'insensitive' } },
          { email: { contains: term, mode: 'insensitive' } },
          { phone: { contains: term } },
          { company: { name: { contains: term, mode: 'insensitive' } } },
        ],
      }));
    }
  }
  if (status) where.status = status;

  const parsedPage = Math.max(1, parseInt(String(page)) || 1);
  const parsedLimit = Math.max(1, parseInt(String(limit)) || 50);
  const skip = (parsedPage - 1) * parsedLimit;
  
  if (filters.filtersJson) {
    try {
      const { rules, matchMode } = extractRulesAndMatchMode(filters.filtersJson);

      const validRules = rules.filter((r: any) =>
        r && (
          (r.value !== undefined && r.value !== null && String(r.value).trim() !== '') ||
          r.operator === 'not_empty' ||
          r.operator === 'is not empty'
        )
      );

      if (validRules.length > 0) {
        const allContacts = await db.contact.findMany({
          where: { workspaceId },
          select: {
            id: true,
            workspaceId: true,
            companyId: true,
            firstName: true,
            lastName: true,
            email: true,
            phone: true,
            title: true,
            location: true,
            dateOfBirth: true,
            dndEnabled: true,
            customFieldsJson: true,
            status: true,
            leadScore: true,
            source: true,
            color: true,
            tagsJson: true,
            ownerId: true,
            assignedUserId: true,
            createdAt: true,
            updatedAt: true,
            company: { select: { id: true, name: true } },
          },
          orderBy: { createdAt: 'desc' },
        });

        const formatted = allContacts.map(formatContact);

        const filtered = formatted.filter(c => {
          if (search) {
            const terms = String(search).toLowerCase().split(/\s+/).filter(Boolean);
            const haystack = [c.name, c.email || '', c.phone || '', c.businessName || ''].join(' ').toLowerCase();
            if (!terms.every((t) => haystack.includes(t))) return false;
          }
          if (status && c.status !== status) return false;

          if (matchMode === 'any') {
            return validRules.some((r: any) => matchesRule(c, r));
          }
          return validRules.every((r: any) => matchesRule(c, r));
        });

        const sorted = sortFormattedContacts(filtered, filters.sort, filters.direction);
        const total = sorted.length;
        if (filters.idsOnly) {
          return { ids: sorted.slice(0, 10000).map((c: any) => c.id), total };
        }
        const paged = sorted.slice(skip, skip + parsedLimit);

        return {
          contacts: paged,
          total,
          page: parsedPage,
          limit: parsedLimit,
        };
      }
    } catch (e) {
      console.error('[listContacts] Filter processing error:', e);
    }
  }

  if (filters.idsOnly) {
    const [rows, total] = await Promise.all([
      db.contact.findMany({
        where,
        select: { id: true },
        orderBy: contactOrderBy(filters.sort, filters.direction),
        take: 10000,
      }),
      db.contact.count({ where }),
    ]);
    return { ids: rows.map((r: any) => r.id), total };
  }

  const [contacts, total] = await Promise.all([
    db.contact.findMany({
      where,
      select: {
        id: true,
        workspaceId: true,
        companyId: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        title: true,
        location: true,
        dateOfBirth: true,
        dndEnabled: true,
        customFieldsJson: true,
        status: true,
        leadScore: true,
        source: true,
        color: true,
        tagsJson: true,
        ownerId: true,
        assignedUserId: true,
        createdAt: true,
        updatedAt: true,
        company: { select: { id: true, name: true } }
      },
      orderBy: contactOrderBy(filters.sort, filters.direction),
      skip,
      take: parsedLimit,
    }),
    db.contact.count({ where }),
  ]);

  return {
    contacts: contacts.map(formatContact),
    total,
    page: Number(page),
    limit: Number(limit),
  };
}

export async function getContact(id: string, workspaceId: string) {
  const contact = await db.contact.findUnique({
    where: { id },
    include: {
      company: true,
      events: { orderBy: { createdAt: 'desc' } },
      deals: { include: { pipelineStage: true } },
      tasks: true,
      appointments: true,
    },
  });
  if (!contact || contact.workspaceId !== workspaceId) return null;
  // Email suppression (Unified slice C): the marketing unsubscribe
  // state for this contact's address, shown on the record and in
  // conversations. Case-insensitive — suppression rows keep the case
  // they were added with.
  let suppression: { email: string; reason: string; createdAt: Date } | null = null;
  if (contact.email) {
    suppression = (await db.suppressionEntry?.findFirst({
      where: { workspaceId, email: { equals: contact.email, mode: 'insensitive' } },
      select: { email: true, reason: true, createdAt: true },
    })) ?? null;
  }
  return { ...formatContact(contact), suppression, isSuppressed: !!suppression };
}

// ── Lead scoring (complete-platform item 7) ──────────────────────────────────
// One lead score, 0–100, computed from real rows only. Design:
// workspace/launch/lead-health-scoring-design.md; build decisions:
// workspace/launch/lead-health-scoring-build.md.
//   Recency 30 + Engagement 30 + Pipeline 25 + Completeness 15.
// Bands: 75+ Hot / 50–74 Warm / 25–49 Cool / 0–24 Cold. A total of 0
// renders as "—" in the UI, never "0" — that is the fix for the
// decorative-zero lie (the columns were never written before this item).

export function scoreBand(total: number): 'Hot' | 'Warm' | 'Cool' | 'Cold' {
  if (total >= 75) return 'Hot';
  if (total >= 50) return 'Warm';
  if (total >= 25) return 'Cool';
  return 'Cold';
}

export interface LeadScoreBreakdown {
  total: number;
  band: 'Hot' | 'Warm' | 'Cool' | 'Cold';
  components: { recency: number; engagement: number; pipeline: number; completeness: number };
  storedLeadScore: number;
}

const LEAD_SCORE_DAY_MS = 24 * 60 * 60 * 1000;

export async function computeLeadScore(
  contactId: string,
  workspaceId: string,
  now: Date = new Date(),
): Promise<LeadScoreBreakdown | null> {
  const contact = await db.contact.findUnique({
    where: { id: contactId, workspaceId },
    select: { id: true, email: true, phone: true, companyId: true, ownerId: true, lastContactedAt: true, leadScore: true },
  });
  if (!contact) return null;

  const cutoff90 = new Date(now.getTime() - 90 * LEAD_SCORE_DAY_MS);

  // ── Recency (30): latest touch across lastContactedAt, ContactEvent,
  // Activity, Conversation.lastMessageAt. Two tables carry system
  // bookkeeping that is NOT a touch with the person and must be excluded,
  // or "—" is unreachable: every contact is "touched" at birth by its own
  // creation record. ContactEvent: 'contact_created' (create route),
  // 'deal_created' (deal route — the deal is already credited by the
  // pipeline component, and creating a deal is not interacting with the
  // person). Activity: 'contact.created' / 'contact.updated' /
  // 'contacts.imported' / 'contact_created'. A future type that IS a real
  // interaction counts automatically.
  const [latestEvent, latestActivity, latestConversation] = await Promise.all([
    db.contactEvent.findFirst({ where: { contactId, type: { notIn: ['contact_created', 'deal_created'] } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
    db.activity.findFirst({ where: { contactId, type: { notIn: ['contact.created', 'contact.updated', 'contacts.imported', 'contact_created'] } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
    db.conversation.findFirst({ where: { contactId, workspaceId, lastMessageAt: { not: null } }, orderBy: { lastMessageAt: 'desc' }, select: { lastMessageAt: true } }),
  ]);
  const touches = [contact.lastContactedAt, latestEvent?.createdAt, latestActivity?.createdAt, latestConversation?.lastMessageAt]
    .filter((d): d is Date => !!d);
  const lastTouch = touches.length ? new Date(Math.max(...touches.map((d) => d.getTime()))) : null;
  const ageDays = lastTouch == null ? Infinity : (now.getTime() - lastTouch.getTime()) / LEAD_SCORE_DAY_MS;
  const recency = ageDays <= 7 ? 30 : ageDays <= 30 ? 20 : ageDays <= 90 ? 10 : 0;

  // ── Engagement (30): best non-bot EmailEvent in 90d. ──
  const events = await db.emailEvent.findMany({
    where: {
      contactId, workspaceId, occurredAt: { gte: cutoff90 },
      eventType: { in: ['OPENED', 'CLICKED', 'REPLIED', 'BOUNCED', 'COMPLAINED', 'UNSUBSCRIBED'] },
    },
    select: { eventType: true, isBotSuspected: true },
  });
  const hasNegative = events.some((e) => e.eventType === 'BOUNCED' || e.eventType === 'COMPLAINED' || e.eventType === 'UNSUBSCRIBED');
  let engagement = 0;
  if (!hasNegative) {
    const real = events.filter((e) => !e.isBotSuspected);
    if (real.some((e) => e.eventType === 'REPLIED')) engagement = 30;
    else if (real.some((e) => e.eventType === 'CLICKED')) engagement = 20;
    else if (real.some((e) => e.eventType === 'OPENED')) engagement = 10;
  }

  // ── Pipeline (25): highest-probability open deal, else a recent win. ──
  const deals = await db.deal.findMany({
    where: { contactId, workspaceId },
    include: { pipelineStage: { select: { isWon: true, isLost: true } } },
  });
  const openDeals = deals.filter((d) => !(d.pipelineStage?.isWon || d.pipelineStage?.isLost));
  let pipeline = 0;
  if (openDeals.length > 0) {
    const best = openDeals.reduce((a, b) => ((b.probability ?? 0) > (a.probability ?? 0) ? b : a));
    pipeline = 10 + Math.round(((best.probability ?? 0) * 15) / 100);
  } else {
    const recentWin = deals.some((d) => {
      if (!d.pipelineStage?.isWon) return false;
      const wonAt = (d as any).closeDate ?? (d as any).updatedAt ?? (d as any).createdAt;
      return wonAt && new Date(wonAt).getTime() >= cutoff90.getTime();
    });
    if (recentWin) pipeline = 15;
  }

  // ── Completeness (15) ──
  const completeness = (contact.email ? 5 : 0) + (contact.phone ? 5 : 0) + (contact.companyId ? 3 : 0) + (contact.ownerId ? 2 : 0);

  const total = recency + engagement + pipeline + completeness;
  return { total, band: scoreBand(total), components: { recency, engagement, pipeline, completeness }, storedLeadScore: contact.leadScore ?? 0 };
}

// Recompute + persist one contact's score. Never throws — a scoring failure
// must not break the write path that triggered it. Writes only when the
// value changed, so a recompute is not pointless updatedAt churn.
export async function recomputeLeadScore(contactId: string, workspaceId: string): Promise<LeadScoreBreakdown | null> {
  try {
    const score = await computeLeadScore(contactId, workspaceId);
    if (!score) return null;
    if (score.total !== score.storedLeadScore) {
      await db.contact.update({ where: { id: contactId, workspaceId }, data: { leadScore: score.total } });
    }
    return score;
  } catch (e) {
    console.error('[lead-score] recompute failed for', contactId, e);
    return null;
  }
}

// Nightly backfill (server.ts cron 30 0 * * *): scores decay as windows age,
// so every contact is recomputed daily even if no hook fired for them.
export async function recomputeAllLeadScores(): Promise<{ checked: number; changed: number }> {
  let checked = 0;
  let changed = 0;
  let cursor: string | undefined;
  for (;;) {
    const page = await db.contact.findMany({
      take: 500,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      orderBy: { id: 'asc' },
      select: { id: true, workspaceId: true },
    });
    if (page.length === 0) break;
    for (const c of page) {
      checked += 1;
      const score = await recomputeLeadScore(c.id, c.workspaceId);
      if (score && score.total !== score.storedLeadScore) changed += 1;
    }
    cursor = page[page.length - 1].id;
    if (page.length < 500) break;
  }
  return { checked, changed };
}

// ── Company health (complete-platform item 7, health Option A) ─────────────
// Computed on read, no new column: average leadScore of the company's
// contacts; if it has no contacts but open deals, the average pipeline
// component of those deals; else null (renders "—").
export function computeCompanyHealth(company: {
  contacts?: Array<{ leadScore?: number | null }> | null;
  deals?: Array<{ probability?: number | null; pipelineStage?: { isWon?: boolean; isLost?: boolean } | null }> | null;
}): { health: number | null; contactCount: number; openDealCount: number } {
  const contacts = company.contacts ?? [];
  const deals = company.deals ?? [];
  const openDeals = deals.filter((d) => !(d.pipelineStage?.isWon || d.pipelineStage?.isLost));
  if (contacts.length > 0) {
    const avg = contacts.reduce((s, c) => s + (c.leadScore ?? 0), 0) / contacts.length;
    return { health: Math.round(avg), contactCount: contacts.length, openDealCount: openDeals.length };
  }
  if (openDeals.length > 0) {
    const avg = openDeals.reduce((s, d) => s + 10 + Math.round(((d.probability ?? 0) * 15) / 100), 0) / openDeals.length;
    return { health: Math.round(avg), contactCount: 0, openDealCount: openDeals.length };
  }
  return { health: null, contactCount: 0, openDealCount: 0 };
}

export async function createContact(workspaceId: string, data: any) {
  let finalCompanyId = data.companyId ?? null;
  if (finalCompanyId && !data.businessName) await assertOwnFk('company', finalCompanyId, workspaceId);

  if (data.businessName) {
    const bName = String(data.businessName).trim();
    if (bName) {
      let comp = await db.company.findFirst({
        where: { name: bName, workspaceId }
      });
      if (!comp) {
        comp = await db.company.create({
          data: { name: bName, workspaceId }
        });
      }
      finalCompanyId = comp.id;
    }
  }

  // Normalize tags
  let tagsArray: string[] = [];
  if (Array.isArray(data.tags)) {
    tagsArray = data.tags.map((t: any) => String(t).trim()).filter(Boolean);
  } else if (typeof data.tagsJson === 'string' && data.tagsJson.trim()) {
    try {
      const parsed = JSON.parse(data.tagsJson);
      if (Array.isArray(parsed)) tagsArray = parsed.map((t: any) => String(t).trim()).filter(Boolean);
      else tagsArray = data.tagsJson.split(',').map((t: any) => t.trim()).filter(Boolean);
    } catch {
      tagsArray = data.tagsJson.split(',').map((t: any) => t.trim()).filter(Boolean);
    }
  } else if (Array.isArray(data.tagsJson)) {
    tagsArray = data.tagsJson.map((t: any) => String(t).trim()).filter(Boolean);
  }
  const finalTagsJson = JSON.stringify(Array.from(new Set(tagsArray)));

  // Owner + the other accepted fields the old code silently dropped (Tier 2
  // fix 11). An owner/assignee must be a real member of this workspace —
  // a stray id would render as a person who doesn't exist.
  async function resolveMemberId(value: unknown, field: string): Promise<string | null> {
    if (value === undefined || value === null || value === '') return null;
    const id = String(value);
    const member = await db.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: id } },
    });
    if (!member) throw new AppError(400, `${field} is not a member of this workspace`);
    return id;
  }
  const ownerId = await resolveMemberId(data.ownerId, 'ownerId');
  const assignedUserId = await resolveMemberId(data.assignedUserId, 'assignedUserId');

  let customFieldsJson: string | null = null;
  if (data.customFieldsJson !== undefined && data.customFieldsJson !== null) {
    customFieldsJson = typeof data.customFieldsJson === 'string'
      ? data.customFieldsJson
      : JSON.stringify(data.customFieldsJson);
  }

  let dateOfBirth: Date | null = null;
  if (data.dateOfBirth !== undefined && data.dateOfBirth !== null && data.dateOfBirth !== '') {
    const parsed = new Date(data.dateOfBirth);
    if (Number.isNaN(parsed.getTime())) throw new AppError(400, 'dateOfBirth is not a valid date');
    dateOfBirth = parsed;
  }

  const c = await db.contact.create({
    data: {
      workspaceId,
      firstName: data.firstName ?? '',
      lastName: data.lastName ?? '',
      middleName: data.middleName ?? null,
      suffix: data.suffix ?? null,
      avatarUrl: data.avatarUrl ?? null,
      email: data.email ?? null,
      emailsJson: data.emailsJson ?? null,
      phone: data.phone ?? null,
      phonesJson: data.phonesJson ?? null,
      companyId: finalCompanyId,
      title: data.title ?? null,
      location: data.location ?? null,
      tagsJson: finalTagsJson,
      color: data.color ?? '#7dd3fc',
      source: data.source ?? null,
      status: data.status ?? 'Lead',
      about: data.about ?? data.notes ?? null,
      ownerId,
      assignedUserId,
      customFieldsJson,
      dateOfBirth,
    },
    include: { company: true }
  });

  if (c.tagsJson) {
    syncContactTagsToWorkspace(workspaceId, c.tagsJson).catch(() => {});
  }

  emitTrigger(workspaceId, 'contact.created', {
    contactId: c.id,
    name: `${c.firstName} ${c.lastName ?? ''}`.trim(),
    email: c.email,
    phone: c.phone,
    source: c.source,
    tags: JSON.parse(c.tagsJson ?? '[]'),
  }).catch(err => console.error('[trigger]', err));

  try {
    const name = `${c.firstName} ${c.lastName ?? ''}`.trim() || 'New contact';
    const summaryParts: string[] = [];
    if (c.email) summaryParts.push(`Email: ${c.email}`);
    if (c.phone) summaryParts.push(`Phone: ${c.phone}`);
    if (c.company?.name) summaryParts.push(`Company: ${c.company.name}`);

    await db.activity.create({
      data: {
        workspaceId,
        contactId: c.id,
        type: 'contact.created',
        title: name,
        notes: summaryParts.length ? summaryParts.join(' • ') : null,
      },
    });
  } catch (e) {
    console.error('[crm.activity] Failed to log contact.created', e);
  }

  // Lead scoring (item 7): a new contact's score is its completeness until
  // signals arrive. Fire-and-forget — scoring never blocks the create.
  recomputeLeadScore(c.id, workspaceId).catch(() => {});

  return formatContact(c);
}

// Slice 1c helpers: parse a tagsJson/customFieldsJson value into a list /
// object without throwing on malformed stored JSON.
function parseTagList(v: unknown): string[] {
  if (!v) return [];
  try {
    const p = typeof v === 'string' ? JSON.parse(v) : v;
    return Array.isArray(p) ? p.filter((t): t is string => typeof t === 'string') : [];
  } catch {
    return [];
  }
}

function diffCustomFieldNames(oldJson: unknown, newJson: unknown): string[] {
  if (newJson === undefined || newJson === null) return [];
  const parse = (v: unknown): Record<string, unknown> => {
    if (!v) return {};
    if (typeof v === 'object') return v as Record<string, unknown>;
    try {
      const p = JSON.parse(String(v));
      return p && typeof p === 'object' ? p : {};
    } catch {
      return {};
    }
  };
  const oldFields = parse(oldJson);
  const newFields = parse(newJson);
  const keys = new Set([...Object.keys(oldFields), ...Object.keys(newFields)]);
  return [...keys].filter((k) => JSON.stringify(oldFields[k]) !== JSON.stringify(newFields[k]));
}

export async function updateContact(id: string, workspaceId: string, raw: any) {
  const { name, tags, businessName, company, ...data } = raw;

  // Lead scoring (item 7): scores are server-computed only. A client that
  // round-trips the displayed score (the ContactDetail edit form does)
  // must not be able to set it — the recompute below overwrites it anyway.
  delete (data as any).leadScore;
  delete (data as any).healthScore;
  delete (data as any).engagementScore;

  // Phase 2 Slice 4: only real Contact columns may be written. The old
  // pass-through sent UI-only keys (smsOptOut / emailUnsubscribed DND
  // toggles, jobTitle, scoreBreakdown…) straight to Prisma, which threw —
  // the toggle looked saved and wasn't. dndEnabled is the one real DND
  // column. Undefined keys are dropped so a partial save can never wipe a
  // field the form didn't carry; explicit null still clears.
  const CONTACT_WRITABLE = [
    'firstName', 'lastName', 'middleName', 'suffix', 'avatarUrl', 'email',
    'emailsJson', 'phone', 'phonesJson', 'companyId', 'title', 'location',
    'ownerId', 'assignedUserId', 'dndEnabled', 'preferredChannel', 'about',
    'tagsJson', 'source', 'status', 'color', 'customFieldsJson',
    'dateOfBirth', 'preferredName', 'socialProfilesJson', 'addressesJson',
    'contactType', 'reportingManagerId', 'teamId',
  ] as const;
  for (const key of Object.keys(data)) {
    if (!(CONTACT_WRITABLE as readonly string[]).includes(key) || data[key] === undefined) {
      delete data[key];
    }
  }
  if (data.dateOfBirth !== undefined && data.dateOfBirth !== null && data.dateOfBirth !== '') {
    const parsed = new Date(data.dateOfBirth);
    if (Number.isNaN(parsed.getTime())) throw new AppError(400, 'dateOfBirth is not a valid date');
    data.dateOfBirth = parsed;
  } else if (data.dateOfBirth === '') {
    data.dateOfBirth = null;
  }
  if (data.customFieldsJson !== undefined && data.customFieldsJson !== null && typeof data.customFieldsJson !== 'string') {
    data.customFieldsJson = JSON.stringify(data.customFieldsJson);
  }
  if (data.dndEnabled !== undefined) data.dndEnabled = Boolean(data.dndEnabled);

  // Slice 1c: load the pre-update tags + custom fields so the emit below
  // can diff them (tag add/remove + which custom field names changed).
  const before = await db.contact.findUnique({
    where: { id, workspaceId },
    select: { tagsJson: true, customFieldsJson: true },
  });

  if (tags !== undefined) {
    data.tagsJson = Array.isArray(tags) ? JSON.stringify(tags) : String(tags || '[]');
  } else if (data.tagsJson !== undefined) {
    if (Array.isArray(data.tagsJson)) {
      data.tagsJson = JSON.stringify(data.tagsJson);
    }
  }

  if (businessName !== undefined) {
    const bName = String(businessName).trim();
    if (!bName) {
      data.companyId = null;
    } else {
      let comp = await db.company.findFirst({
        where: { name: bName, workspaceId }
      });
      if (!comp) {
        comp = await db.company.create({
          data: { name: bName, workspaceId }
        });
      }
      data.companyId = comp.id;
    }
  }

  if (businessName === undefined && data.companyId) {
    await assertOwnFk('company', data.companyId, workspaceId);
  }
  const c = await db.contact.update({
    where: { id, workspaceId },
    data,
    include: { company: true }
  });

  if (c.tagsJson) {
    syncContactTagsToWorkspace(workspaceId, c.tagsJson).catch(() => {});
  }

  const formatted = formatContact(c);

  // Slice 1c: tag add/remove diff — the runner's TAG_ADDED / TAG_REMOVED
  // triggers only fire when the tag actually changed on this update.
  if (data.tagsJson !== undefined && before) {
    const oldTags = parseTagList(before.tagsJson);
    const newTags = parseTagList(data.tagsJson);
    for (const tag of newTags.filter((t) => !oldTags.includes(t))) {
      emitTrigger(workspaceId, 'contact.tag_added', { contactId: formatted.id, tag }).catch((err) => console.error('[trigger]', err));
    }
    for (const tag of oldTags.filter((t) => !newTags.includes(t))) {
      emitTrigger(workspaceId, 'contact.tag_removed', { contactId: formatted.id, tag }).catch((err) => console.error('[trigger]', err));
    }
  }

  // Slice 1c: which custom field NAMES changed (the runner matches
  // CUSTOM_FIELD_CHANGED against this list, not the raw column name).
  const changedCustomFields = diffCustomFieldNames(before?.customFieldsJson, data.customFieldsJson);

  emitTrigger(workspaceId, 'contact.updated', {
    contactId: formatted.id,
    updatedFields: Object.keys(data),
    changedCustomFields,
    contact: formatted,
  }).catch(err => console.error('[trigger]', err));

  try {
    const name = `${formatted.firstName} ${formatted.lastName ?? ''}`.trim() || 'Contact updated';
    const changed = Object.keys(data || {});
    await db.activity.create({
      data: {
        workspaceId,
        contactId: formatted.id,
        type: 'contact.updated',
        title: name,
        notes: changed.length ? `Updated: ${changed.join(', ')}` : null,
      },
    });
  } catch (e) {
    console.error('[crm.activity] Failed to log contact.updated', e);
  }

  // Lead scoring (item 7): an edit can change the completeness fields, so
  // recompute. Fire-and-forget.
  recomputeLeadScore(id, workspaceId).catch(() => {});

  return formatted;
}

export async function deleteContact(id: string, workspaceId: string) {
  const deletedContact = await db.contact.delete({ where: { id, workspaceId } });

  emitTrigger(workspaceId, 'contact.deleted', {
    contactId: deletedContact.id,
    name: `${deletedContact.firstName} ${deletedContact.lastName ?? ''}`.trim(),
  }).catch(err => console.error('[trigger]', err));
}

export async function bulkContacts(workspaceId: string, action: string, contactIds: string[], payload: any) {
  // Phase 2 Slice 4: report what actually happened — affected is the real
  // row count, requested echoes the ask, failedIds names every id that did
  // not land (missing, other workspace, or errored). The old code returned
  // contactIds.length even when half the ids matched nothing.
  const requested = contactIds.length;
  const uniqueIds = Array.from(new Set(contactIds));

  if (action === 'delete') {
    const cs = await db.contact.findMany({ where: { id: { in: uniqueIds }, workspaceId }, select: { id: true, firstName: true, lastName: true } });
    const res = await db.contact.deleteMany({ where: { id: { in: uniqueIds }, workspaceId } });
    for (const c of cs) {
      emitTrigger(workspaceId, 'contact.deleted', {
        contactId: c.id,
        name: `${c.firstName} ${(c as any).lastName ?? ''}`.trim(),
      }).catch(err => console.error('[trigger]', err));
    }
    const deletedIds = new Set(cs.map((c) => c.id));
    return {
      success: res.count === requested,
      affected: res.count,
      requested,
      failedIds: uniqueIds.filter((id) => !deletedIds.has(id)),
    };
  }

  if (action === 'tag') {
    const cs = await db.contact.findMany({ where: { id: { in: uniqueIds }, workspaceId } });
    const foundIds = new Set(cs.map((c) => c.id));
    let affected = 0;
    const failedIds = uniqueIds.filter((id) => !foundIds.has(id));
    for (const c of cs) {
      try {
        const tags: string[] = JSON.parse((c as any).tagsJson ?? '[]');
        if (!tags.includes(payload.tag)) {
          tags.push(payload.tag);
          await db.contact.update({ where: { id: c.id }, data: { tagsJson: JSON.stringify(tags) } });
          emitTrigger(workspaceId, 'contact.tag_added', {
            contactId: c.id,
            tag: payload.tag,
            allTags: tags,
          }).catch(err => console.error('[trigger]', err));
        }
        affected++;
      } catch {
        failedIds.push(c.id);
      }
    }
    return { success: failedIds.length === 0, affected, requested, failedIds };
  }

  if (action === 'assign') {
    const res = await db.contact.updateMany({
      where: { id: { in: uniqueIds }, workspaceId },
      data: { assignedUserId: payload.userId },
    });
    const found = await db.contact.findMany({ where: { id: { in: uniqueIds }, workspaceId }, select: { id: true } });
    const foundIds = new Set(found.map((c) => c.id));
    return {
      success: res.count === requested,
      affected: res.count,
      requested,
      failedIds: uniqueIds.filter((id) => !foundIds.has(id)),
    };
  }

  if (action === 'export') {
    const cs = await db.contact.findMany({ where: { id: { in: uniqueIds }, workspaceId } });
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [
      'First Name,Last Name,Email,Phone,Status,Lead Score',
      ...cs.map(
        (c) =>
          [esc(c.firstName), esc(c.lastName), esc(c.email), esc(c.phone), esc((c as any).status), (c as any).leadScore ?? 0].join(','),
      ),
    ].join('\n');
    const foundIds = new Set(cs.map((c) => c.id));
    return {
      csv,
      affected: cs.length,
      requested,
      failedIds: uniqueIds.filter((id) => !foundIds.has(id)),
    };
  }

  return { success: false, affected: 0, requested, failedIds: uniqueIds };
}

// ── Duplicate detection + merge (Tier 2 fix 7) ───────────────────────────────
// The Contacts page used to detect duplicates client-side from the current
// paginated page only, with exact-match email/phone and no merge action at
// all. Detection is now workspace-wide and normalized; merging moves every
// linked record to the kept contact in one transaction before deleting the
// duplicates, so nothing the duplicates owned is lost to a cascade.

/** Email match key: trimmed + lowercased. Empty → null (never a group). */
export function normalizeContactEmail(email: unknown): string | null {
  if (typeof email !== 'string') return null;
  const norm = email.trim().toLowerCase();
  return norm.length > 0 ? norm : null;
}

/** Phone match key: digits only, US country code stripped. Too short → null. */
export function normalizeContactPhone(phone: unknown): string | null {
  if (typeof phone !== 'string') return null;
  let digits = phone.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
  return digits.length >= 7 ? digits : null;
}

export interface DuplicateContactSummary {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  createdAt: string;
}

export interface DuplicateGroup {
  key: string;
  matchOn: 'email' | 'phone';
  matchedValue: string;
  contacts: DuplicateContactSummary[];
}

export async function findDuplicateGroups(workspaceId: string): Promise<DuplicateGroup[]> {
  const contacts = await db.contact.findMany({
    where: { workspaceId },
    select: { id: true, firstName: true, lastName: true, email: true, phone: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  });
  const byKey = new Map<string, { matchOn: 'email' | 'phone'; matchedValue: string; contacts: DuplicateContactSummary[] }>();
  for (const c of contacts) {
    const summary: DuplicateContactSummary = {
      id: c.id,
      name: `${c.firstName} ${c.lastName ?? ''}`.trim(),
      email: c.email ?? null,
      phone: c.phone ?? null,
      createdAt: new Date(c.createdAt).toISOString(),
    };
    const emailKey = normalizeContactEmail(c.email);
    if (emailKey) {
      const key = `email:${emailKey}`;
      if (!byKey.has(key)) byKey.set(key, { matchOn: 'email', matchedValue: emailKey, contacts: [] });
      byKey.get(key)!.contacts.push(summary);
    }
    const phoneKey = normalizeContactPhone(c.phone);
    if (phoneKey) {
      const key = `phone:${phoneKey}`;
      if (!byKey.has(key)) byKey.set(key, { matchOn: 'phone', matchedValue: phoneKey, contacts: [] });
      const group = byKey.get(key)!;
      if (!group.contacts.some((x) => x.id === c.id)) group.contacts.push(summary);
    }
  }
  return [...byKey.entries()]
    .filter(([, g]) => g.contacts.length > 1)
    .map(([key, g]) => ({ key, ...g }));
}

function validationError(message: string): Error {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = 400;
  return err;
}

/** Models whose rows point at a contact and must follow it in a merge. */
const MERGE_MOVE_MODELS = [
  'deal',
  'task',
  'activity',
  'appointment',
  'conversation',
  'contactEvent',
  'smartListItem',
  'contactListMembership',
  'campaignRecipient',
  'automationEnrollment',
  'emailEvent',
  'recipientState',
  'sdrLeadDossier',
] as const;

/**
 * Merge duplicateIds into keepId. The kept contact keeps its own primary
 * fields and earliest createdAt wins; tags are unioned; a duplicate's
 * distinct email/phone is preserved in the kept contact's emailsJson /
 * phonesJson; an ad-lead link is carried over when the kept contact has
 * none. Every linked record moves first (unique-constrained lists are
 * deduped so the move cannot collide), relations between the merged set
 * are dropped instead of becoming self-relations, then the duplicates are
 * deleted — all in one transaction.
 */
export async function mergeContacts(workspaceId: string, keepId: string, duplicateIds: string[]) {
  if (!Array.isArray(duplicateIds) || duplicateIds.length === 0) {
    throw validationError('duplicateIds (a non-empty array of contact ids) is required');
  }
  if (duplicateIds.includes(keepId)) {
    throw validationError('The kept contact cannot also be listed as a duplicate.');
  }
  if (new Set(duplicateIds).size !== duplicateIds.length) {
    throw validationError('duplicateIds contains a repeated id.');
  }
  const kept = await db.contact.findFirst({ where: { id: keepId, workspaceId } });
  if (!kept) throw validationError('Kept contact not found in this workspace.');
  const dups = await db.contact.findMany({
    where: { id: { in: duplicateIds }, workspaceId },
  });
  if (dups.length !== duplicateIds.length) {
    throw validationError('One or more duplicate contacts were not found in this workspace.');
  }
  // A merge target must actually be a duplicate of the kept contact:
  // same normalized email or same normalized phone.
  const keptEmail = normalizeContactEmail((kept as any).email);
  const keptPhone = normalizeContactPhone((kept as any).phone);
  for (const dup of dups) {
    const sameEmail = keptEmail !== null && normalizeContactEmail((dup as any).email) === keptEmail;
    const samePhone = keptPhone !== null && normalizeContactPhone((dup as any).phone) === keptPhone;
    if (!sameEmail && !samePhone) {
      throw validationError(`Contact ${dup.id} is not a duplicate of the kept contact (no shared email or phone).`);
    }
  }

  const allIds = [keepId, ...duplicateIds];
  return db.$transaction(async (tx: any) => {
    // Tags: union across the whole set. Earliest createdAt wins.
    const parseTags = (json: unknown): string[] => {
      try {
        const arr = JSON.parse(typeof json === 'string' ? json : '[]');
        return Array.isArray(arr) ? arr.map(String) : [];
      } catch {
        return [];
      }
    };
    const tags = [...new Set([...parseTags((kept as any).tagsJson), ...dups.flatMap((d: any) => parseTags(d.tagsJson))])];
    const earliestCreatedAt = [kept, ...dups].reduce(
      (min: Date, c: any) => (new Date(c.createdAt) < min ? new Date(c.createdAt) : min),
      new Date((kept as any).createdAt),
    );
    // Preserve the duplicates' distinct email/phone in the multi-value
    // fields so the merged-away addresses stay resolvable.
    const mergeJsonList = (existing: unknown, values: (string | null | undefined)[]): string => {
      const arr = parseTags(existing);
      for (const v of values) {
        if (typeof v === 'string' && v.trim() && !arr.includes(v.trim())) arr.push(v.trim());
      }
      return JSON.stringify(arr);
    };
    const emailsJson = mergeJsonList((kept as any).emailsJson, dups.map((d: any) => d.email));
    const phonesJson = mergeJsonList((kept as any).phonesJson, dups.map((d: any) => d.phone));
    const data: Record<string, unknown> = {
      tagsJson: JSON.stringify(tags),
      createdAt: earliestCreatedAt,
      emailsJson,
      phonesJson,
    };
    if (!(kept as any).adLeadId) {
      const withAdLead = dups.find((d: any) => d.adLeadId);
      if (withAdLead) data.adLeadId = withAdLead.adLeadId;
    }
    await tx.contact.update({ where: { id: keepId }, data });

    // Unique-constrained lists: drop the duplicate's rows that would
    // collide with a row the kept contact already has, then move the rest.
    const keptListIds = (await tx.smartListItem.findMany({ where: { contactId: keepId }, select: { smartListId: true } })).map(
      (r: any) => r.smartListId,
    );
    if (keptListIds.length > 0) {
      await tx.smartListItem.deleteMany({ where: { contactId: { in: duplicateIds }, smartListId: { in: keptListIds } } });
    }
    const keptMembershipListIds = (await tx.contactListMembership.findMany({ where: { contactId: keepId }, select: { listId: true } })).map(
      (r: any) => r.listId,
    );
    if (keptMembershipListIds.length > 0) {
      await tx.contactListMembership.deleteMany({ where: { contactId: { in: duplicateIds }, listId: { in: keptMembershipListIds } } });
    }
    const keptDraftIds = (await tx.recipientState.findMany({ where: { contactId: keepId, workspaceId }, select: { draftId: true } })).map(
      (r: any) => r.draftId,
    );
    if (keptDraftIds.length > 0) {
      await tx.recipientState.deleteMany({ where: { contactId: { in: duplicateIds }, workspaceId, draftId: { in: keptDraftIds } } });
    }

    // Contact-to-contact relations: drop relations internal to the merge
    // set (they would become self-relations), dedupe the rest against
    // relations the kept contact already has, then move what remains.
    await tx.contactRelation.deleteMany({
      where: { sourceContactId: { in: allIds }, targetContactId: { in: allIds } },
    });
    const keptRelations = await tx.contactRelation.findMany({
      where: { OR: [{ sourceContactId: keepId }, { targetContactId: keepId }] },
      select: { sourceContactId: true, targetContactId: true, relationshipType: true },
    });
    const keptKeys = new Set(keptRelations.map((r: any) => `${r.sourceContactId}|${r.targetContactId}|${r.relationshipType}`));
    const dupRelations = await tx.contactRelation.findMany({
      where: { OR: [{ sourceContactId: { in: duplicateIds } }, { targetContactId: { in: duplicateIds } }] },
    });
    for (const rel of dupRelations) {
      const movedSource = duplicateIds.includes(rel.sourceContactId) ? keepId : rel.sourceContactId;
      const movedTarget = duplicateIds.includes(rel.targetContactId) ? keepId : rel.targetContactId;
      if (keptKeys.has(`${movedSource}|${movedTarget}|${rel.relationshipType}`)) {
        await tx.contactRelation.delete({ where: { id: rel.id } });
      }
    }
    await tx.contactRelation.updateMany({ where: { sourceContactId: { in: duplicateIds } }, data: { sourceContactId: keepId } });
    await tx.contactRelation.updateMany({ where: { targetContactId: { in: duplicateIds } }, data: { targetContactId: keepId } });

    // Move every other linked record to the kept contact.
    for (const model of MERGE_MOVE_MODELS) {
      await tx[model].updateMany({ where: { contactId: { in: duplicateIds } }, data: { contactId: keepId } });
    }

    await tx.contact.deleteMany({ where: { id: { in: duplicateIds }, workspaceId } });
    for (const dup of dups) {
      emitTrigger(workspaceId, 'contact.deleted', {
        contactId: dup.id,
        name: `${(dup as any).firstName} ${((dup as any).lastName ?? '') as string}`.trim(),
      }).catch((err) => console.error('[trigger]', err));
    }
    return { keptId: keepId, mergedIds: duplicateIds };
  });
}

export async function importContacts(workspaceId: string, rows: any[], globalTags: string[] = []) {
  const created: string[] = [];
  const baseTags = (Array.isArray(globalTags) ? globalTags : []).map(t => String(t).trim()).filter(Boolean);

  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;

    let firstName = row.firstName ?? row.first_name ?? '';
    let lastName = row.lastName ?? row.last_name ?? '';

    // Handle full name string
    if (!firstName && row.name) {
      const parts = String(row.name).trim().split(/\s+/);
      firstName = parts[0] || 'Unknown';
      lastName = parts.slice(1).join(' ');
    } else if (!firstName && row.contactName) {
      const parts = String(row.contactName).trim().split(/\s+/);
      firstName = parts[0] || 'Unknown';
      lastName = parts.slice(1).join(' ');
    }

    // If no name is provided but we have business name or email/phone, use business or "Unknown"
    const businessName = (
      row.businessName ?? row.business_name ?? row.company ??
      row.company_name ?? row.business ?? row.organization ?? ''
    ).trim();

    if (!firstName && !row.email && !row.phone && !businessName) {
      continue;
    }
    if (!firstName) {
      firstName = businessName || 'Unknown';
    }

    // Handle company auto-link/creation. A supplied companyId that is
    // not in this workspace is dropped, never attached.
    let companyId = row.companyId ?? null;
    if (companyId) {
      const own = await db.company.findFirst({ where: { id: String(companyId), workspaceId }, select: { id: true } }).catch(() => null);
      if (!own) companyId = null;
    }
    if (!companyId && businessName) {
      try {
        let comp = await db.company.findFirst({
          where: { name: businessName, workspaceId }
        });
        if (!comp) {
          comp = await db.company.create({
            data: {
              name: businessName,
              workspaceId,
              website: row.website ? String(row.website).trim() : null,
              location: [row.city, row.state].filter(Boolean).join(', ') || null,
            }
          });
        }
        companyId = comp.id;
      } catch (err) {
        console.error('[importContacts] Company link failed:', err);
      }
    }

    // Merge row tags + global import tags
    let rowTags: string[] = [];
    if (Array.isArray(row.tags)) {
      rowTags = row.tags.map((t: any) => String(t).trim()).filter(Boolean);
    } else if (typeof row.tags === 'string' && row.tags.trim()) {
      try {
        const parsed = JSON.parse(row.tags);
        if (Array.isArray(parsed)) rowTags = parsed.map((t: any) => String(t).trim()).filter(Boolean);
        else rowTags = row.tags.split(/[,;|]/).map((t: any) => t.trim()).filter(Boolean);
      } catch {
        rowTags = row.tags.split(/[,;|]/).map((t: any) => t.trim()).filter(Boolean);
      }
    } else if (typeof row.tagsJson === 'string' && row.tagsJson.trim()) {
      try {
        const parsed = JSON.parse(row.tagsJson);
        if (Array.isArray(parsed)) rowTags = parsed.map((t: any) => String(t).trim()).filter(Boolean);
        else rowTags = row.tagsJson.split(/[,;|]/).map((t: any) => t.trim()).filter(Boolean);
      } catch {
        rowTags = row.tagsJson.split(/[,;|]/).map((t: any) => t.trim()).filter(Boolean);
      }
    }

    // Category from Lead Studio or external scrapers
    if (row.category && typeof row.category === 'string') {
      rowTags.push(row.category.trim());
    }

    const combinedTags = Array.from(new Set([...baseTags, ...rowTags])).filter(Boolean);

    const location = row.location ?? ([row.address, row.city, row.state, row.postalCode || row.zip].filter(Boolean).join(', ') || null);

    const c = await db.contact
      .create({
        data: {
          workspaceId,
          firstName: String(firstName).trim(),
          lastName: String(lastName).trim(),
          email: row.email ? String(row.email).trim() : null,
          phone: row.phone ? String(row.phone).trim() : null,
          companyId,
          title: row.title ? String(row.title).trim() : (row.category ? String(row.category).trim() : null),
          location,
          tagsJson: JSON.stringify(combinedTags),
          source: row.source ? String(row.source).trim() : 'import',
          status: row.status ? String(row.status).trim() : 'Lead',
          about: row.about ?? row.notes ?? (row.website ? `Website: ${row.website}` : null),
          color: row.color ?? '#7dd3fc',
        },
      })
      .catch((err) => {
        console.error('[importContacts] Error creating contact row:', err);
        return null;
      });

    if (c) {
      created.push(c.id);
      if (combinedTags.length > 0) {
        syncContactTagsToWorkspace(workspaceId, JSON.stringify(combinedTags)).catch(() => {});
      }
    }
  }

  // Log activity for import
  if (created.length > 0) {
    try {
      await db.activity.create({
        data: {
          workspaceId,
          type: 'contacts.imported',
          title: `Imported ${created.length} Contacts`,
          notes: JSON.stringify({ count: created.length, tags: baseTags }),
        }
      });
    } catch { /* ignore */ }

    // Lead scoring (item 7): imported contacts are raw creates (no
    // createContact hook), so score them now — otherwise every import
    // shows "—" until the nightly backfill. Fire-and-forget.
    (async () => {
      for (const contactId of created) {
        await recomputeLeadScore(contactId, workspaceId).catch(() => {});
      }
    })().catch(() => {});
  }

  return { success: true, imported: created.length };
}

// ── Companies ─────────────────────────────────────────────────────────────────

export async function listCompanies(workspaceId: string, search?: string, industry?: string) {
  const where: any = { workspaceId };
  if (search) where.name = { contains: String(search) };
  if (industry) where.industry = String(industry);
  return db.company.findMany({
    where,
    include: { _count: { select: { contacts: true, deals: true } } },
    orderBy: { name: 'asc' },
  });
}

export async function getCompany(id: string, workspaceId: string) {
  return db.company.findUnique({
    where: { id, workspaceId },
    // Deals carry their stage so the company-health roll-up (item 7) can
    // tell open from won/lost without a second query.
    include: { contacts: true, deals: { include: { pipelineStage: true } } },
  });
}

export async function createCompany(workspaceId: string, data: any) {
  const { domain, ...rest } = data ?? {};
  const COMPANY_WRITABLE = [
    'name', 'logoUrl', 'website', 'industry', 'location', 'employees',
    'revenue', 'description', 'customFieldsJson', 'tagsJson',
  ] as const;
  const clean: Record<string, any> = {};
  for (const key of COMPANY_WRITABLE) {
    if (rest[key] !== undefined) clean[key] = rest[key];
  }
  return db.company.create({ data: { ...clean, name: clean.name ?? '', website: domain ?? clean.website, workspaceId } });
}

export async function updateCompany(id: string, workspaceId: string, data: any) {
  // Only real Company columns; computed/relation keys (healthScore,
  // healthDetail, contacts, deals, _count) round-tripping from the detail
  // page must not reach Prisma.
  const COMPANY_WRITABLE = [
    'name', 'logoUrl', 'website', 'industry', 'location', 'employees',
    'revenue', 'description', 'customFieldsJson', 'tagsJson',
  ] as const;
  const rest: Record<string, any> = {};
  for (const key of COMPANY_WRITABLE) {
    if (data?.[key] !== undefined) rest[key] = data[key];
  }
  if (rest.customFieldsJson !== undefined && rest.customFieldsJson !== null && typeof rest.customFieldsJson !== 'string') {
    rest.customFieldsJson = JSON.stringify(rest.customFieldsJson);
  }
  if (rest.tagsJson !== undefined && rest.tagsJson !== null && typeof rest.tagsJson !== 'string') {
    rest.tagsJson = JSON.stringify(rest.tagsJson);
  }
  return db.company.update({ where: { id, workspaceId }, data: rest });
}

export async function deleteCompany(id: string, workspaceId: string) {
  await db.company.delete({ where: { id, workspaceId } });
}

// ── Deals ─────────────────────────────────────────────────────────────────────

export async function listDeals(workspaceId: string, filters: Record<string, string>) {
  const where: any = { workspaceId };
  if (filters.pipelineId) where.pipelineStage = { pipelineId: filters.pipelineId };
  if (filters.stageId) where.pipelineStageId = filters.stageId;
  if (filters.contactId) where.contactId = filters.contactId;
  if (filters.companyId) where.companyId = filters.companyId;
  return db.deal.findMany({
    where,
    include: { company: true, contact: true, pipelineStage: true },
    orderBy: { createdAt: 'desc' },
  });
}

export async function createDeal(workspaceId: string, userId: string, data: DealCreateInput) {
  await assertOwnFk('contact', data.contactId, workspaceId);
  await assertOwnFk('company', data.companyId, workspaceId);
  await assertOwnStage(data.pipelineStageId, workspaceId);
  const deal = await db.deal.create({
    data: {
      workspaceId,
      title: data.title,
      amount: parseFloat(String(data.amount)) || 0,
      priority: data.priority ?? 'medium',
      probability: parseInt(String(data.probability)) || 0,
      closeDate: data.closeDate ? new Date(data.closeDate) : null,
      pipelineStageId: data.pipelineStageId,
      companyId: data.companyId ?? null,
      contactId: data.contactId ?? null,
      description: data.description ?? null,
      ownerId: userId,
    },
    include: { company: true, pipelineStage: true },
  });

  emitTrigger(workspaceId, 'deal.created', {
    dealId: deal.id,
    title: deal.title,
    value: deal.amount,
    contactId: deal.contactId,
    stageId: deal.pipelineStageId,
    pipelineId: deal.pipelineStage?.pipelineId,
  }).catch(err => console.error('[trigger]', err));

  // Lead scoring (item 7): a new deal changes the pipeline component.
  if (deal.contactId) recomputeLeadScore(deal.contactId, workspaceId).catch(() => {});

  return deal;
}

export async function updateDeal(id: string, workspaceId: string, raw: any) {
  // Writable-field whitelist: workspaceId/id/timestamps in the body must
  // never move the deal to another workspace.
  const DEAL_WRITABLE = [
    'companyId', 'contactId', 'pipelineStageId', 'title', 'amount',
    'probability', 'priority', 'closeDate', 'ownerId', 'description',
    'wonLostReason', 'currency', 'dealType', 'competitor',
    'probabilityOverride', 'customFieldsJson', 'tagsJson', 'source',
    'status', 'wonLostNotes',
  ] as const;
  const data: Record<string, any> = {};
  for (const key of DEAL_WRITABLE) {
    if (raw?.[key] !== undefined) data[key] = raw[key];
  }
  if (data.amount !== undefined) data.amount = parseFloat(data.amount);
  if (data.probability !== undefined) data.probability = parseInt(data.probability);
  if (data.closeDate !== undefined) data.closeDate = data.closeDate ? new Date(data.closeDate) : null;
  await assertOwnFk('contact', data.contactId, workspaceId);
  await assertOwnFk('company', data.companyId, workspaceId);
  await assertOwnStage(data.pipelineStageId, workspaceId);

  const previousDeal = await db.deal.findUnique({ where: { id, workspaceId } });

  const deal = await db.deal.update({
    where: { id, workspaceId },
    data,
    include: { company: true, pipelineStage: true },
  });

  if (previousDeal && previousDeal.pipelineStageId !== deal.pipelineStageId) {
    emitTrigger(workspaceId, 'deal.stage_changed', {
      dealId: deal.id,
      title: deal.title,
      previousStageId: previousDeal.pipelineStageId,
      newStageId: deal.pipelineStageId,
      value: deal.amount,
      contactId: deal.contactId,
    }).catch(err => console.error('[trigger]', err));

    if (deal.pipelineStage?.isWon) {
      emitTrigger(workspaceId, 'deal.won', {
        dealId: deal.id,
        title: deal.title,
        value: deal.amount,
        contactId: deal.contactId,
      }).catch(err => console.error('[trigger]', err));
    } else if (deal.pipelineStage?.isLost) {
      emitTrigger(workspaceId, 'deal.lost', {
        dealId: deal.id,
        title: deal.title,
        reason: (deal as any).lostReason,
        contactId: deal.contactId,
      }).catch(err => console.error('[trigger]', err));
    }
  }

  // Lead scoring (item 7): a stage move changes the pipeline component
  // (and a win/loss changes the fallback). Fire-and-forget.
  if (deal.contactId) recomputeLeadScore(deal.contactId, workspaceId).catch(() => {});

  return deal;
}

export async function deleteDeal(id: string, workspaceId: string) {
  const deleted = await db.deal.delete({ where: { id, workspaceId } });
  // Lead scoring (item 7): removing a deal can drop the pipeline component.
  if (deleted.contactId) recomputeLeadScore(deleted.contactId, workspaceId).catch(() => {});
}

// ── Pipelines ─────────────────────────────────────────────────────────────────

export async function listPipelines(workspaceId: string) {
  // Phase 2 Slice 4: seed the default pipeline ONCE, only when the
  // workspace has no pipeline at all. The old read path re-injected
  // New Lead / Proposal Sent / Closed into the default pipeline on every
  // GET, so deleting or renaming a standard stage never stuck.
  let pipelines = await db.pipeline.findMany({
    where: { workspaceId },
    include: { stages: { orderBy: { order: 'asc' } } },
  });

  if (pipelines.length === 0) {
    const created = await db.pipeline.create({
      data: {
        workspaceId,
        name: 'Sales Pipeline',
        isDefault: true,
        stages: {
          create: [
            { name: 'New Lead', color: '#818CF8', order: 0, probability: 20 },
            { name: 'Proposal Sent', color: '#FBBF24', order: 1, probability: 60 },
            { name: 'Closed', color: '#34D399', order: 2, probability: 100, isWon: true },
            { name: 'Lost', color: '#F87171', order: 3, probability: 0, isLost: true },
          ],
        },
      },
      include: { stages: { orderBy: { order: 'asc' } } },
    });
    pipelines = [created];
  }

  return pipelines;
}

export async function createPipeline(workspaceId: string, name: string, stages: any[]) {
  return db.pipeline.create({
    data: {
      workspaceId,
      name,
      isDefault: false,
      stages: {
        create: stages.map((s: any, i: number) => ({
          name: s.name ?? `Stage ${i + 1}`,
          color: s.color ?? '#64748b',
          order: s.order ?? i,
          probability: s.probability ?? 30,
          isWon: Boolean(s.isWon),
          isLost: Boolean(s.isLost),
        })),
      },
    },
    include: { stages: { orderBy: { order: 'asc' } } },
  });
}

export async function deletePipeline(id: string, workspaceId: string) {
  const p = await db.pipeline.findUnique({ where: { id, workspaceId } });
  if (!p || p.isDefault) throw new Error('Cannot delete default pipeline');
  await db.pipelineStage.deleteMany({ where: { pipelineId: id } });
  await db.pipeline.delete({ where: { id } });
}

// ── Tasks ─────────────────────────────────────────────────────────────────────

export async function listTasks(workspaceId: string, filters: Record<string, string>) {
  const where: any = { workspaceId };
  if (filters.contactId) where.contactId = filters.contactId;
  if (filters.companyId) where.companyId = filters.companyId;
  if (filters.dealId) where.dealId = filters.dealId;
  if (filters.appointmentId) where.appointmentId = filters.appointmentId;
  if (filters.status) where.status = filters.status;
  if (filters.priority) where.priority = filters.priority;
  // Assignee filter (Unified slice C): a member user id, or
  // 'unassigned' for tasks with nobody on them.
  if (filters.assigneeId === 'unassigned') where.assigneeId = null;
  else if (filters.assigneeId) where.assigneeId = filters.assigneeId;
  return db.task.findMany({
    where,
    include: {
      contact: true,
      company: { select: { id: true, name: true } },
      deal: { select: { id: true, title: true, status: true } },
      appointment: { select: { id: true, title: true, startTime: true, status: true } },
    },
    orderBy: { dueDate: 'asc' },
  });
}

export async function createTask(workspaceId: string, data: TaskCreateInput) {
  await assertOwnFk('contact', data.contactId, workspaceId);
  await assertOwnFk('company', data.companyId, workspaceId);
  await assertOwnFk('deal', data.dealId, workspaceId);
  await assertOwnFk('appointment', data.appointmentId, workspaceId);
  return db.task.create({
    data: {
      workspaceId,
      title: data.title,
      type: data.type ?? 'follow_up',
      priority: data.priority ?? 'medium',
      status: data.status ?? 'pending',
      dueDate: data.dueDate ? new Date(data.dueDate) : null,
      contactId: data.contactId ?? null,
      companyId: data.companyId ?? null,
      dealId: data.dealId ?? null,
      appointmentId: data.appointmentId || null,
      description: data.description ?? null,
      assigneeId: data.assigneeId ?? null,
    },
    include: { contact: true, company: { select: { id: true, name: true } }, deal: { select: { id: true, title: true, status: true } }, appointment: { select: { id: true, title: true, startTime: true, status: true } } },
  });
}

export async function updateTask(id: string, workspaceId: string, raw: any) {
  const TASK_WRITABLE = [
    'contactId', 'companyId', 'dealId', 'appointmentId', 'title', 'description', 'type',
    'dueDate', 'priority', 'status', 'assigneeId',
  ] as const;
  const data: Record<string, any> = {};
  for (const key of TASK_WRITABLE) {
    if (raw?.[key] !== undefined) data[key] = raw[key];
  }
  if (data.dueDate) data.dueDate = new Date(data.dueDate);
  await assertOwnFk('contact', data.contactId, workspaceId);
  await assertOwnFk('company', data.companyId, workspaceId);
  await assertOwnFk('deal', data.dealId, workspaceId);
  await assertOwnFk('appointment', data.appointmentId, workspaceId);
  if (data.appointmentId === '') data.appointmentId = null;
  return db.task.update({ where: { id, workspaceId }, data, include: { contact: true, company: { select: { id: true, name: true } }, deal: { select: { id: true, title: true, status: true } }, appointment: { select: { id: true, title: true, startTime: true, status: true } } } });
}

export async function deleteTask(id: string, workspaceId: string) {
  await db.task.delete({ where: { id, workspaceId } });
}

// ── Smart Lists ───────────────────────────────────────────────────────────────

export async function listSmartLists(workspaceId: string) {
  // Purge any legacy default smart lists from earlier versions
  try {
    await db.smartList.deleteMany({
      where: {
        workspaceId,
        OR: [
          { name: { equals: 'Hot Leads', mode: 'insensitive' } },
          { name: { equals: 'Enterprise Contacts', mode: 'insensitive' } },
          { name: { equals: 'All Active Contacts', mode: 'insensitive' } },
        ]
      }
    });
  } catch { /* ignore — best-effort */ }

  const lists = await db.smartList.findMany({
    where: { 
      workspaceId,
      NOT: {
        OR: [
          { name: { equals: 'Hot Leads', mode: 'insensitive' } },
          { name: { equals: 'Enterprise Contacts', mode: 'insensitive' } },
          { name: { equals: 'All Active Contacts', mode: 'insensitive' } },
        ]
      }
    },
    orderBy: { createdAt: 'desc' },
    include: { _count: { select: { items: true } } },
  });

  // Calculate live dynamic contact count for each smart list
  const allContacts = await db.contact.findMany({
    where: { workspaceId },
    select: {
      id: true,
      workspaceId: true,
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
      status: true,
      leadScore: true,
      source: true,
      color: true,
      tagsJson: true,
      createdAt: true,
      updatedAt: true,
      company: { select: { id: true, name: true } },
    }
  });
  const formattedContacts = allContacts.map(formatContact);

  return lists.map(list => {
    const { rules, matchMode } = extractRulesAndMatchMode(list.filtersJson);
    const validRules = rules.filter((r: any) => r && (
      (r.value !== undefined && r.value !== null && String(r.value).trim() !== '') ||
      r.operator === 'not_empty' ||
      r.operator === 'is not empty'
    ));

    let matchingCount = 0;
    if (validRules.length === 0) {
      if (list.name && list.name.toLowerCase() !== 'all active contacts' && list.name.toLowerCase() !== 'all contacts' && list.name.toLowerCase() !== 'all') {
        const autoRule = { field: 'tags', operator: 'contains', value: list.name.trim() };
        matchingCount = formattedContacts.filter(c => matchesRule(c, autoRule)).length;
      } else {
        matchingCount = formattedContacts.length;
      }
    } else {
      matchingCount = formattedContacts.filter(c => {
        if (matchMode === 'any') return validRules.some((r: any) => matchesRule(c, r));
        return validRules.every((r: any) => matchesRule(c, r));
      }).length;
    }

    return {
      ...list,
      contactCount: matchingCount,
      _count: {
        items: matchingCount,
      }
    };
  });
}

export async function createSmartList(workspaceId: string, data: any) {
  // Normalize the filters — can come in as { matchMode, rules } object or plain array
  const filtersPayload = data.filters ?? [];
  const matchMode = data.matchMode || (filtersPayload?.matchMode) || 'all';
  let rules: any[] = Array.isArray(filtersPayload) ? filtersPayload : (filtersPayload?.rules ?? []);

  // Filter out empty invalid rules
  rules = rules.filter((r: any) => r && (
    (r.value !== undefined && r.value !== null && String(r.value).trim() !== '') ||
    r.operator === 'not_empty' ||
    r.operator === 'is not empty'
  ));

  // If no explicit valid rules were provided OR if explicit tag was passed, check for existing tag match
  if (rules.length === 0 && data.name) {
    const trimmedName = String(data.name).trim();
    const explicitTag = data.tag ? String(data.tag).trim() : null;

    // Check workspace tags in db.tag
    const existingTags = await db.tag.findMany({ where: { workspaceId } });
    const matchedTag = existingTags.find(t => 
      t.name.toLowerCase().trim() === (explicitTag || trimmedName).toLowerCase() ||
      t.name.toLowerCase().replace(/[-_]/g, ' ') === (explicitTag || trimmedName).toLowerCase().replace(/[-_]/g, ' ')
    );

    let targetTagName = explicitTag || matchedTag?.name;

    // If not found in db.tag, check if any contact in workspace has this tag in tagsJson
    if (!targetTagName) {
      const contacts = await db.contact.findMany({
        where: { workspaceId },
        select: { tagsJson: true },
        take: 1000,
      });
      for (const c of contacts) {
        try {
          const tags: string[] = JSON.parse(c.tagsJson || '[]');
          const found = tags.find(t => 
            t.toLowerCase().trim() === trimmedName.toLowerCase() ||
            t.toLowerCase().replace(/[-_]/g, ' ') === trimmedName.toLowerCase().replace(/[-_]/g, ' ')
          );
          if (found) {
            targetTagName = found;
            break;
          }
        } catch { /* ignore — best-effort */ }
      }
    }

    // Auto-create a tag filter rule if tag matches or name was provided
    if (targetTagName || explicitTag) {
      rules = [
        {
          id: `rule-tag-${Date.now()}`,
          field: 'tags',
          operator: 'contains',
          value: targetTagName || explicitTag || trimmedName,
        }
      ];
    }
  }
  
  return db.smartList.create({
    data: {
      workspaceId,
      name: data.name,
      description: data.description || '',
      filtersJson: JSON.stringify(rules),
      matchMode,
      viewMode: data.viewMode || 'table',
      columnsJson: JSON.stringify(data.columns || []),
      author: data.author || 'Jack Stone',
    },
    include: { _count: { select: { items: true } } },
  });
}

export async function updateSmartList(id: string, workspaceId: string, data: any) {
  const filtersPayload = data.filters ?? undefined;
  const matchMode = data.matchMode || (filtersPayload?.matchMode) || undefined;
  const rules = filtersPayload ? (Array.isArray(filtersPayload) ? filtersPayload : (filtersPayload?.rules ?? [])) : undefined;

  return db.smartList.update({
    where: { id, workspaceId },
    data: {
      ...(data.name !== undefined && { name: data.name }),
      ...(data.description !== undefined && { description: data.description }),
      ...(rules !== undefined && { filtersJson: JSON.stringify(rules) }),
      ...(matchMode !== undefined && { matchMode }),
      ...(data.viewMode !== undefined && { viewMode: data.viewMode }),
      ...(data.columns !== undefined && { columnsJson: JSON.stringify(data.columns) }),
    },
    include: { _count: { select: { items: true } } },
  });
}

export async function deleteSmartList(id: string, workspaceId: string) {
  return db.smartList.delete({ where: { id, workspaceId } });
}

export async function getSmartListContacts(
  id: string,
  workspaceId: string,
  page = 1,
  limit = 50,
  search?: string,
  opts?: { sort?: string; direction?: string; idsOnly?: boolean },
) {
  const list = await db.smartList.findUnique({ where: { id, workspaceId } });
  if (!list) return null;

  const extracted = extractRulesAndMatchMode(list.filtersJson);
  let rules = extracted.rules;
  const matchMode = extracted.matchMode;

  const hasValidRules = rules.some((r: any) => r && (
    (r.value !== undefined && r.value !== null && String(r.value).trim() !== '') ||
    r.operator === 'not_empty' ||
    r.operator === 'is not empty'
  ));

  // If the smart list has no valid rules stored, check if the list name corresponds to an existing tag in the workspace
  if (!hasValidRules && list.name && list.name.toLowerCase() !== 'all contacts' && list.name.toLowerCase() !== 'all') {
    rules = [
      {
        id: `rule-tag-auto`,
        field: 'tags',
        operator: 'contains',
        value: list.name.trim()
      }
    ];
  }

  const group = { matchMode: list.matchMode || matchMode || 'all', rules };
  const filtersJson = JSON.stringify(group);
  return listContacts(workspaceId, { filtersJson, page, limit, search, ...opts });
}

// ── Tags ──────────────────────────────────────────────────────────────────────

export async function renameTag(id: string, workspaceId: string, newName: string) {
  return updateTag(id, workspaceId, { name: newName });
}

/**
 * Update a tag's name and/or saved color (Jack 2027-01-01), workspace
 * scoped: a tag id from another workspace is "not found", never edited.
 * Color must be a palette hex (an unchanged legacy color is allowed);
 * omitted color leaves the saved color untouched.
 */
export async function updateTag(id: string, workspaceId: string, data: { name?: string; color?: string }) {
  const tag = await db.tag.findUnique({ where: { id, workspaceId } });
  if (!tag) throw new AppError(404, 'Tag not found');
  const oldName = tag.name;
  const newName = data.name?.trim() ? data.name.trim() : oldName;
  let color = tag.color;
  if (data.color !== undefined) {
    const validated = validateTagColor(data.color);
    if (validated === null && data.color.toLowerCase() !== tag.color.toLowerCase()) {
      throw new AppError(400, 'Tag color must be one of the tag palette colors');
    }
    color = validated ?? data.color;
  }
  const updated = await db.tag.update({ where: { id, workspaceId }, data: { name: newName, color } });
  if (newName === oldName) return updated;

  const contacts = await db.contact.findMany({ where: { workspaceId } });
  for (const c of contacts) {
    const tags = JSON.parse(c.tagsJson ?? '[]');
    if (tags.includes(oldName)) {
      const newTags = tags.map((t: string) => t === oldName ? newName : t);
      await db.contact.update({ where: { id: c.id }, data: { tagsJson: JSON.stringify(newTags) } });
      // Slice 1c: a rename is a remove of the old tag + an add of the new one.
      emitTrigger(workspaceId, 'contact.tag_removed', { contactId: c.id, tag: oldName }).catch((err) => console.error('[trigger]', err));
      emitTrigger(workspaceId, 'contact.tag_added', { contactId: c.id, tag: newName }).catch((err) => console.error('[trigger]', err));
    }
  }
  return updated;
}

export async function deleteTag(id: string, workspaceId: string) {
  const tag = await db.tag.findUnique({ where: { id, workspaceId } });
  if (!tag) return { success: false };

  await db.tag.delete({ where: { id } });

  const contacts = await db.contact.findMany({ where: { workspaceId } });
  for (const c of contacts) {
    const tags = JSON.parse(c.tagsJson ?? '[]');
    if (tags.includes(tag.name)) {
      const newTags = tags.filter((t: string) => t !== tag.name);
      await db.contact.update({ where: { id: c.id }, data: { tagsJson: JSON.stringify(newTags) } });
      // Slice 1c: the tag was really removed from this contact.
      emitTrigger(workspaceId, 'contact.tag_removed', { contactId: c.id, tag: tag.name }).catch((err) => console.error('[trigger]', err));
    }
  }
  return { success: true };
}

export async function mergeTags(sourceTagId: string, targetTagId: string, workspaceId: string) {
  const sourceTag = await db.tag.findUnique({ where: { id: sourceTagId, workspaceId } });
  const targetTag = await db.tag.findUnique({ where: { id: targetTagId, workspaceId } });
  if (!sourceTag || !targetTag) throw new Error('Tag not found');

  const contacts = await db.contact.findMany({ where: { workspaceId } });
  for (const c of contacts) {
    const tags = JSON.parse(c.tagsJson ?? '[]');
    if (tags.includes(sourceTag.name)) {
      const newTags = tags.filter((t: string) => t !== sourceTag.name);
      const addedTarget = !newTags.includes(targetTag.name);
      if (addedTarget) newTags.push(targetTag.name);
      await db.contact.update({ where: { id: c.id }, data: { tagsJson: JSON.stringify(newTags) } });
      // Slice 1c: source tag removed; target tag added only when it was new.
      emitTrigger(workspaceId, 'contact.tag_removed', { contactId: c.id, tag: sourceTag.name }).catch((err) => console.error('[trigger]', err));
      if (addedTarget) {
        emitTrigger(workspaceId, 'contact.tag_added', { contactId: c.id, tag: targetTag.name }).catch((err) => console.error('[trigger]', err));
      }
    }
  }

  await db.tag.delete({ where: { id: sourceTagId } });
  return { success: true };
}

export async function syncContactTagsToWorkspace(workspaceId: string, tagsInput: any) {
  if (!tagsInput) return;
  let tags: string[] = [];
  try {
    if (Array.isArray(tagsInput)) {
      tags = tagsInput;
    } else if (typeof tagsInput === 'string') {
      tags = JSON.parse(tagsInput);
    }
  } catch {
    if (typeof tagsInput === 'string') tags = [tagsInput];
  }

  if (!Array.isArray(tags)) return;

  for (const t of tags) {
    if (t && typeof t === 'string' && t.trim()) {
      const cleanName = t.trim();
      try {
        const existing = await db.tag.findFirst({
          where: { workspaceId, name: { equals: cleanName, mode: 'insensitive' } },
        });
        if (!existing) {
          await db.tag.create({
            data: { workspaceId, name: cleanName, color: TAG_COLOR_UNSET },
          });
        }
      } catch { /* ignore — best-effort */ }
    }
  }
}

export async function getWorkspaceTags(workspaceId: string): Promise<Array<{ id: string; name: string; color: string }>> {
  const dbTags = await db.tag.findMany({
    where: { workspaceId },
    orderBy: { name: 'asc' },
  });

  const tagMap = new Map<string, { id: string; name: string; color: string }>();

  for (const t of dbTags) {
    if (t?.name) {
      tagMap.set(t.name.toLowerCase().trim(), { id: t.id, name: t.name, color: t.color || TAG_COLOR_UNSET });
    }
  }

  const contacts = await db.contact.findMany({
    where: { workspaceId },
    select: { tagsJson: true },
  });

  for (const c of contacts) {
    try {
      const tags: string[] = JSON.parse(c.tagsJson || '[]');
      for (const t of tags) {
        if (t && typeof t === 'string' && t.trim()) {
          const clean = t.trim();
          const lower = clean.toLowerCase();
          if (!tagMap.has(lower)) {
            const newObj = { id: `tag_${lower}`, name: clean, color: TAG_COLOR_UNSET };
            tagMap.set(lower, newObj);
            db.tag.create({ data: { workspaceId, name: clean, color: TAG_COLOR_UNSET } }).catch(() => {});
          }
        }
      }
    } catch { /* ignore — best-effort */ }
  }

  return Array.from(tagMap.values());
}
