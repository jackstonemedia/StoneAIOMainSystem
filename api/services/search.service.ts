/**
 * Global search (Unified Slice A) — workspace-scoped lookup across the
 * core record types behind Cmd-K. Every query carries workspaceId in its
 * where clause; there is no cross-workspace path. Results carry the
 * in-app URL the CommandPalette navigates to.
 */
import { db } from '../../infrastructure/database/client.js';

export type SearchResultType =
  | 'contact' | 'company' | 'opportunity' | 'task'
  | 'conversation' | 'appointment' | 'document';

export interface SearchResult {
  type: SearchResultType;
  id: string;
  title: string;
  subtitle: string;
  url: string;
}

export const SEARCH_MIN_QUERY = 2;
export const SEARCH_MAX_QUERY = 100;
export const SEARCH_DEFAULT_PER_TYPE = 5;
export const SEARCH_MAX_PER_TYPE = 10;

const contains = (q: string) => ({ contains: q, mode: 'insensitive' as const });

function clampPerType(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return SEARCH_DEFAULT_PER_TYPE;
  return Math.min(Math.floor(n), SEARCH_MAX_PER_TYPE);
}

/**
 * Search one workspace. `client` is injectable for tests; production
 * callers omit it and get the shared Prisma client.
 */
export async function searchWorkspace(
  workspaceId: string,
  rawQuery: string,
  perTypeRaw?: unknown,
  client: any = db,
): Promise<{ query: string; results: SearchResult[] }> {
  const query = (rawQuery ?? '').trim().slice(0, SEARCH_MAX_QUERY);
  if (!workspaceId || query.length < SEARCH_MIN_QUERY) {
    return { query, results: [] };
  }
  const take = clampPerType(perTypeRaw);
  const c = contains(query);
  const orderBy = { updatedAt: 'desc' as const };

  const [contacts, companies, deals, tasks, conversations, appointments, documents] =
    await Promise.all([
      client.contact.findMany({
        where: {
          workspaceId,
          OR: [
            { firstName: c }, { lastName: c }, { email: c },
            { phone: c }, { title: c },
            { company: { name: c } },
          ],
        },
        select: {
          id: true, firstName: true, lastName: true, email: true,
          company: { select: { name: true } },
        },
        orderBy, take,
      }),
      client.company.findMany({
        where: {
          workspaceId,
          OR: [{ name: c }, { website: c }, { industry: c }],
        },
        select: { id: true, name: true, website: true, industry: true },
        orderBy, take,
      }),
      client.deal.findMany({
        where: {
          workspaceId,
          OR: [{ title: c }, { description: c }],
        },
        select: { id: true, title: true, amount: true, status: true },
        orderBy, take,
      }),
      client.task.findMany({
        where: {
          workspaceId,
          OR: [{ title: c }, { description: c }],
        },
        select: { id: true, title: true, status: true, dueDate: true },
        orderBy, take,
      }),
      client.conversation.findMany({
        where: {
          workspaceId,
          OR: [
            { subject: c },
            { contact: { firstName: c } },
            { contact: { lastName: c } },
            { contact: { email: c } },
            { messages: { some: { body: c } } },
          ],
        },
        select: {
          id: true, subject: true, channel: true,
          contact: { select: { firstName: true, lastName: true, email: true } },
        },
        orderBy, take,
      }),
      client.appointment.findMany({
        where: {
          workspaceId,
          OR: [
            { title: c }, { description: c }, { location: c },
            { contact: { firstName: c } },
            { contact: { lastName: c } },
          ],
        },
        select: {
          id: true, title: true, startTime: true, status: true,
          contact: { select: { firstName: true, lastName: true } },
        },
        orderBy: { startTime: 'desc' as const }, take,
      }),
      client.crmDocument.findMany({
        where: {
          workspaceId,
          OR: [{ title: c }, { content: c }],
        },
        select: { id: true, title: true },
        orderBy, take,
      }),
    ]);

  const person = (p: any) =>
    p ? `${p.firstName ?? ''} ${p.lastName ?? ''}`.trim() : '';

  const results: SearchResult[] = [
    ...contacts.map((r: any): SearchResult => ({
      type: 'contact',
      id: r.id,
      title: person(r) || r.email || 'Contact',
      subtitle: [r.email, r.company?.name].filter(Boolean).join(' · '),
      url: `/crm/contacts/${r.id}`,
    })),
    ...companies.map((r: any): SearchResult => ({
      type: 'company',
      id: r.id,
      title: r.name,
      subtitle: [r.industry, r.website].filter(Boolean).join(' · '),
      url: `/crm/companies/${r.id}`,
    })),
    ...deals.map((r: any): SearchResult => ({
      type: 'opportunity',
      id: r.id,
      title: r.title,
      subtitle: [r.status, r.amount ? `$${Number(r.amount).toLocaleString()}` : null]
        .filter(Boolean).join(' · '),
      url: `/crm/opportunities/${r.id}`,
    })),
    ...tasks.map((r: any): SearchResult => ({
      type: 'task',
      id: r.id,
      title: r.title,
      subtitle: [r.status, r.dueDate ? `due ${new Date(r.dueDate).toLocaleDateString()}` : null]
        .filter(Boolean).join(' · '),
      url: `/crm/tasks?q=${encodeURIComponent(r.title)}`,
    })),
    ...conversations.map((r: any): SearchResult => ({
      type: 'conversation',
      id: r.id,
      title: r.subject || person(r.contact) || r.contact?.email || 'Conversation',
      subtitle: [person(r.contact) || r.contact?.email, r.channel].filter(Boolean).join(' · '),
      url: `/conversations/${r.id}`,
    })),
    ...appointments.map((r: any): SearchResult => ({
      type: 'appointment',
      id: r.id,
      title: r.title,
      subtitle: [
        person(r.contact),
        r.startTime ? new Date(r.startTime).toLocaleString() : null,
        r.status,
      ].filter(Boolean).join(' · '),
      url: '/business/calendar?view=agenda',
    })),
    ...documents.map((r: any): SearchResult => ({
      type: 'document',
      id: r.id,
      title: r.title || 'Untitled Document',
      subtitle: 'Document',
      url: `/crm/documents?q=${encodeURIComponent(r.title || '')}`,
    })),
  ];

  return { query, results };
}
