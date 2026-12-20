/**
 * Guided setup checklist — real state only (Unified Phase 6).
 *
 * The old Today checklist ticked boxes from onboarding *answers*, so
 * choosing "later" for customers/Gmail/recipe read as done. This service
 * computes every item from live rows + the canonical workspace config
 * (Slice F): business info, hours/timezone, team, customers, Gmail,
 * pipeline, booking page, active recipe, community/feedback.
 *
 * Branding is an honest `info` row: there is no logo storage, the
 * initial avatar is the placeholder, and the item is never counted in
 * progress. A per-item skip (owner-only, stored in onboarding progress
 * answers) removes the item from the denominator and is reversible; it
 * never marks the underlying work done.
 */
import { db } from '../../infrastructure/database/client.js';
import { getWorkspaceConfig } from './workspace-config.service.js';
import {
  parseChecklistSkips,
  parseProgress,
  type ChecklistItemId,
} from './onboarding.service.js';

export type ChecklistStatus = 'done' | 'todo' | 'skipped' | 'info';

export interface ChecklistItem {
  id: ChecklistItemId;
  label: string;
  status: ChecklistStatus;
  /** Plain-words real state, e.g. "12 contacts" or "No mailbox connected". */
  detail: string;
  href: string;
  actionLabel: string;
  /** Info rows (branding) are shown but never counted or skippable. */
  counted: boolean;
}

export interface SetupChecklist {
  items: ChecklistItem[];
  doneCount: number;
  /** Counted items minus skipped — the honest denominator. */
  totalCount: number;
  percent: number;
  allDone: boolean;
  onboardingCompleted: boolean;
  isOwner: boolean;
}

/** A missing delegate (unit-test mocks) reads as empty, never throws. */
async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch {
    return fallback;
  }
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export async function getSetupChecklist(
  workspaceId: string,
  userId: string,
): Promise<SetupChecklist | null> {
  const ws = await safe(
    () => db.workspace.findUnique({ where: { id: workspaceId } }),
    null as any,
  );
  if (!ws) return null;

  const progress = parseProgress(ws.onboardingProgressJson);
  const skips = new Set(parseChecklistSkips(progress?.answers.checklistSkips));
  const config = await safe(() => getWorkspaceConfig(workspaceId), null);

  const [
    memberCount,
    pendingInvites,
    contactCount,
    gmail,
    pipeline,
    bookingSources,
    automations,
    feedbackCount,
  ] = await Promise.all([
    safe(() => db.workspaceMember.count({ where: { workspaceId } }), 0),
    safe(
      () =>
        db.workspaceInvite.count({
          where: { workspaceId, acceptedAt: null, expiresAt: { gt: new Date() } },
        }),
      0,
    ),
    safe(() => db.contact.count({ where: { workspaceId } }), 0),
    safe(
      () =>
        db.channelConnection.findFirst({
          where: { workspaceId, provider: 'gmail', isActive: true },
          select: { email: true },
        }),
      null as any,
    ),
    safe(
      () =>
        db.pipeline.findFirst({
          where: { workspaceId },
          orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
          include: { stages: { orderBy: { order: 'asc' }, select: { name: true } } },
        }),
      null as any,
    ),
    safe(
      () =>
        db.captureSource.findMany({
          where: { workspaceId, kind: 'booking' },
          orderBy: { createdAt: 'asc' },
          select: { bookingTitle: true, durationsJson: true, isDefault: true },
        }),
      [] as any[],
    ),
    safe(
      () =>
        db.automation.findMany({
          where: { workspaceId },
          select: { name: true, status: true, triggerConfig: true },
        }),
      [] as any[],
    ),
    safe(() => db.feedbackItem.count({ where: { workspaceId } }), 0),
  ]);

  const businessName = config?.businessName ?? ws.name ?? '';
  const businessType = config?.businessType ?? ws.businessType ?? null;
  const timezone = config?.timezone ?? ws.timezone ?? null;
  const hoursConfigured = !!config && config.sources.hours !== 'default';
  const hours = config?.hours;
  const namedBooking = bookingSources.find((s: any) => s.bookingTitle?.trim());
  const recipeAutomations = automations.filter(
    (a: any) => typeof a.triggerConfig?.recipeKey === 'string',
  );
  const activeRecipe = recipeAutomations.find((a: any) => a.status === 'ACTIVE');
  const activeAutomation = automations.find((a: any) => a.status === 'ACTIVE');

  const raw: Array<Omit<ChecklistItem, 'status'> & { done: boolean }> = [
    {
      id: 'business-info',
      label: 'Business info',
      done: !!businessName.trim() && !!businessType,
      detail:
        businessName.trim() && businessType
          ? `${businessName} · ${businessType}`
          : 'Add your business name and type — they sign your email and booking page.',
      href: '/settings?tab=general',
      actionLabel: 'Edit business info',
      counted: true,
    },
    {
      id: 'branding',
      label: 'Branding',
      done: false,
      detail:
        'Your initial avatar is the placeholder for now — logo upload is not available yet, so nothing here is pretending otherwise.',
      href: '/settings?tab=general',
      actionLabel: 'See placeholder',
      counted: false,
    },
    {
      id: 'hours-timezone',
      label: 'Hours & time zone',
      done: !!timezone && hoursConfigured,
      detail:
        timezone && hoursConfigured && hours
          ? `${timezone.replace(/_/g, ' ')} · ${hours.days.map((d) => DAY_NAMES[d]).join(', ')} ${hours.startHour}:00–${hours.endHour}:00`
          : timezone
            ? `${timezone.replace(/_/g, ' ')} set — confirm your open days and hours.`
            : 'Not set — Today, calendar and booking fall back to each viewer\u2019s browser time zone.',
      href: '/settings?tab=general',
      actionLabel: 'Set hours & time zone',
      counted: true,
    },
    {
      id: 'team',
      label: 'Invite your team',
      done: memberCount > 1 || pendingInvites > 0,
      detail:
        memberCount > 1
          ? `${memberCount} people in this workspace`
          : pendingInvites > 0
            ? `${pendingInvites} invite${pendingInvites === 1 ? '' : 's'} pending`
            : 'Just you so far — invite whoever answers customers with you.',
      href: '/settings?tab=team',
      actionLabel: 'Invite team',
      counted: true,
    },
    {
      id: 'customers',
      label: 'Bring in customers',
      done: contactCount > 0,
      detail:
        contactCount > 0
          ? `${contactCount} contact${contactCount === 1 ? '' : 's'} in your CRM`
          : 'No contacts yet — import a CSV, add a few by hand, or share your capture link.',
      href: '/crm/contacts',
      actionLabel: 'Import or add contacts',
      counted: true,
    },
    {
      id: 'gmail',
      label: 'Connect Gmail',
      done: !!gmail,
      detail: gmail
        ? `Connected${gmail.email ? ` as ${gmail.email}` : ''} — customer email sends from your mailbox.`
        : 'Not connected — Stone AIO cannot send or receive customer email, and email recipes cannot activate, until you connect.',
      href: '/settings?tab=outreach',
      actionLabel: 'Connect Gmail',
      counted: true,
    },
    {
      id: 'pipeline',
      label: 'CRM pipeline',
      done: !!pipeline && pipeline.stages.length > 0,
      detail:
        pipeline && pipeline.stages.length > 0
          ? `${pipeline.name}: ${pipeline.stages.map((s: any) => s.name).join(' → ')}`
          : 'No pipeline yet — pick a template and rename the stages to match how jobs actually move.',
      href: '/crm/opportunities/settings/pipelines',
      actionLabel: 'Review pipeline stages',
      counted: true,
    },
    {
      id: 'booking',
      label: 'Booking page & appointment types',
      done: !!namedBooking,
      detail: namedBooking
        ? `“${namedBooking.bookingTitle}” is bookable online.`
        : bookingSources.length > 0
          ? 'A default booking link exists but has no title yet — name it and pick appointment types so customers know what they are booking.'
          : 'No booking link yet — add an appointment type and share the link.',
      href: '/settings?tab=capture',
      actionLabel: 'Set up booking',
      counted: true,
    },
    {
      id: 'recipe',
      label: 'Turn on one automation recipe',
      done: !!activeRecipe || !!activeAutomation,
      detail: activeRecipe
        ? `${activeRecipe.name} is active.`
        : activeAutomation
          ? `${activeAutomation.name} is active.`
          : recipeAutomations.length > 0
            ? 'A recipe is installed but not active — preview it, send yourself a labeled test, then activate.'
            : 'None active yet — start with one recipe; preview sends nothing until you activate.',
      href: '/email-marketing/automations',
      actionLabel: 'Browse recipes',
      counted: true,
    },
    {
      id: 'community',
      label: 'Beta community & feedback',
      done: feedbackCount > 0,
      detail:
        feedbackCount > 0
          ? 'Feedback recorded — it goes straight into what we build next.'
          : 'Join the Discord community and tell us what works and what does not; beta feedback shapes the product.',
      href: '/settings?tab=feedback',
      actionLabel: 'Send feedback',
      counted: true,
    },
  ];

  const items: ChecklistItem[] = raw.map(({ done, ...item }) => ({
    ...item,
    status: !item.counted ? 'info' : done ? 'done' : skips.has(item.id) ? 'skipped' : 'todo',
  }));
  const counted = items.filter((i) => i.counted);
  const doneCount = counted.filter((i) => i.status === 'done').length;
  const totalCount = counted.filter((i) => i.status !== 'skipped').length;

  return {
    items,
    doneCount,
    totalCount,
    percent: totalCount === 0 ? 100 : Math.round((doneCount / totalCount) * 100),
    allDone: counted.every((i) => i.status === 'done' || i.status === 'skipped'),
    onboardingCompleted: ws.onboardingCompletedAt != null,
    isOwner: ws.ownerId === userId,
  };
}
