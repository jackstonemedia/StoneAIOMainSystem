/**
 * Workspace config — single source of truth (Unified Slice F).
 *
 * Business identity used to live in three rows that disagreed silently:
 * Workspace (name, businessType), BusinessProfile (the email profile:
 * businessName, businessType free-text, senderName, replyToEmail, timezone,
 * website, phone, address) and CrmSettings (crmName, defaultCurrency,
 * adminEmail — saved, read by nobody), plus booking timezone/hours on the
 * default CaptureSource. Timezone existed only on the email profile, so
 * Today/calendar fell back to the viewer's browser timezone.
 *
 * This service is the one read model every consumer uses, with documented
 * precedence (first non-empty wins; `sources` reports provenance):
 *   businessName  BusinessProfile.businessName → Workspace.name → CrmSettings.crmName
 *   businessType  Workspace.businessType (validated enum) → BusinessProfile.businessType
 *   timezone      Workspace.timezone → BusinessProfile.timezone
 *                 → default booking source timezone → null
 *   hours         Workspace.businessHoursJson → default booking source
 *                 hoursJson → Mon–Fri 9–17
 *   currency      CrmSettings.defaultCurrency → 'USD'
 *   senderName    BusinessProfile.senderName → businessName
 *   replyToEmail  BusinessProfile.replyToEmail → CrmSettings.adminEmail
 *   branding/     websiteUrl / phone / physicalAddress / serviceArea from
 *   contact       the profile; logoUrl is the public logo route when a
 *                 logo has been uploaded (Step 5.4), else null
 *
 * Writes go to the owning rows and mirror to the duplicates, so existing
 * surfaces (email profile, Lead Capture kit, workspace rename) can never
 * re-split the truth. The reverse mirrors live in the workspace PUT route
 * and BusinessProfile upsert. Sender/reply-to/website/phone live only on
 * the profile: editing them before a profile exists is an honest 400,
 * never a fabricated half-profile (required fields would be invented).
 */
import { db } from '../../infrastructure/database/client.js';
import {
  DEFAULT_BOOKING_HOURS,
  isValidTimezone,
  parseBookingHours,
  type BookingHours,
} from './capture/booking-time.js';
import { isBusinessType } from './onboarding.service.js';

export type ConfigSource =
  | 'workspace'
  | 'businessProfile'
  | 'crmSettings'
  | 'bookingSource'
  | 'default'
  | null;

export interface WorkspaceConfig {
  workspaceId: string;
  businessName: string;
  businessType: string | null;
  /** IANA timezone, or null when nothing is configured anywhere. */
  timezone: string | null;
  hours: BookingHours;
  currency: string;
  senderName: string;
  replyToEmail: string | null;
  websiteUrl: string | null;
  phone: string | null;
  physicalAddress: string | null;
  serviceArea: string | null;
  bookingTitle: string | null;
  /** Public logo URL when a logo is uploaded, else null — never invented. */
  logoUrl: string | null;
  /** Whether an email BusinessProfile row exists (sender fields need one). */
  hasBusinessProfile: boolean;
  sources: Record<string, ConfigSource>;
}

export class WorkspaceConfigError extends Error {
  status = 400;
  constructor(message: string) {
    super(message);
  }
}

const clean = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const cleanOrNull = (v: unknown): string | null => clean(v) || null;

async function loadRows(workspaceId: string) {
  const [workspace, profile, crmSettings, bookingSource] = await Promise.all([
    db.workspace.findUnique({ where: { id: workspaceId } }),
    db.businessProfile.findUnique({ where: { workspaceId } }),
    db.crmSettings.findUnique({ where: { workspaceId } }),
    db.captureSource.findFirst({
      where: { workspaceId, kind: 'booking', isDefault: true },
    }),
  ]);
  return { workspace, profile, crmSettings, bookingSource };
}

export async function getWorkspaceConfig(
  workspaceId: string,
): Promise<WorkspaceConfig | null> {
  const { workspace, profile, crmSettings, bookingSource } = await loadRows(workspaceId);
  if (!workspace) return null;
  const sources: Record<string, ConfigSource> = {};

  const pick = <T>(
    field: string,
    candidates: Array<[ConfigSource, T | null | undefined]>,
    fallback: T,
  ): T => {
    for (const [source, value] of candidates) {
      if (value != null && value !== '') {
        sources[field] = source;
        return value;
      }
    }
    sources[field] = 'default';
    return fallback;
  };

  const businessName = pick<string>(
    'businessName',
    [
      ['businessProfile', cleanOrNull(profile?.businessName)],
      ['workspace', cleanOrNull(workspace.name)],
      ['crmSettings', cleanOrNull(crmSettings?.crmName)],
    ],
    'Stone AIO Workspace',
  );
  const businessType = pick<string | null>(
    'businessType',
    [
      ['workspace', cleanOrNull(workspace.businessType)],
      ['businessProfile', cleanOrNull(profile?.businessType)],
    ],
    null,
  );
  if (businessType == null) sources.businessType = null;
  const timezone = pick<string | null>(
    'timezone',
    [
      ['workspace', isValidTimezone(workspace.timezone) ? workspace.timezone : null],
      ['businessProfile', isValidTimezone(profile?.timezone) ? profile!.timezone : null],
      ['bookingSource', isValidTimezone(bookingSource?.timezone) ? bookingSource!.timezone : null],
    ],
    null,
  );
  if (timezone == null) sources.timezone = null;

  let hours: BookingHours;
  if (clean(workspace.businessHoursJson)) {
    hours = parseBookingHours(workspace.businessHoursJson);
    sources.hours = 'workspace';
  } else if (bookingSource) {
    hours = parseBookingHours(bookingSource.hoursJson);
    sources.hours = 'bookingSource';
  } else {
    hours = { ...DEFAULT_BOOKING_HOURS };
    sources.hours = 'default';
  }

  const currency = pick<string>(
    'currency',
    [['crmSettings', cleanOrNull(crmSettings?.defaultCurrency)?.toUpperCase()]],
    'USD',
  );
  const senderName = pick<string>(
    'senderName',
    [['businessProfile', cleanOrNull(profile?.senderName)]],
    businessName,
  );
  const replyToEmail = pick<string | null>(
    'replyToEmail',
    [
      ['businessProfile', cleanOrNull(profile?.replyToEmail)],
      ['crmSettings', cleanOrNull(crmSettings?.adminEmail)],
    ],
    null,
  );
  if (replyToEmail == null) sources.replyToEmail = null;
  sources.websiteUrl = profile?.websiteUrl ? 'businessProfile' : null;
  sources.phone = profile?.phone ? 'businessProfile' : null;

  return {
    workspaceId,
    businessName,
    businessType,
    timezone,
    hours,
    currency,
    senderName,
    replyToEmail,
    websiteUrl: cleanOrNull(profile?.websiteUrl),
    phone: cleanOrNull(profile?.phone),
    physicalAddress: cleanOrNull(profile?.physicalAddress),
    serviceArea: cleanOrNull(profile?.serviceArea),
    bookingTitle: cleanOrNull(bookingSource?.bookingTitle),
    logoUrl: (workspace as any).logoStoredFileId ? `/api/public/logo/${workspaceId}` : null,
    hasBusinessProfile: !!profile,
    sources,
  };
}

/**
 * The timezone a day-boundary consumer (Today, calendar/metrics) should use:
 * configured timezone wins over the viewer's browser timezone; the viewer
 * timezone is only the fallback for unconfigured workspaces.
 */
export async function resolveWorkspaceTimezone(
  workspaceId: string,
  viewerTz?: string | null,
): Promise<{ timezone: string | null; source: 'config' | 'viewer' | null }> {
  const config = await getWorkspaceConfig(workspaceId).catch(() => null);
  if (config?.timezone) return { timezone: config.timezone, source: 'config' };
  if (isValidTimezone(viewerTz)) return { timezone: viewerTz, source: 'viewer' };
  return { timezone: null, source: null };
}

export interface WorkspaceConfigPatch {
  businessName?: string;
  businessType?: string | null;
  timezone?: string | null;
  hours?: BookingHours;
  currency?: string;
  senderName?: string;
  replyToEmail?: string;
  websiteUrl?: string | null;
  phone?: string | null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CURRENCY_RE = /^[A-Za-z]{3}$/;

function validateHours(hours: unknown): BookingHours {
  const h = hours as BookingHours;
  const days = Array.isArray(h?.days)
    ? [...new Set(h.days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))]
    : [];
  if (!days.length) throw new WorkspaceConfigError('Business hours need at least one open day.');
  if (!Number.isInteger(h.startHour) || h.startHour < 0 || h.startHour > 23) {
    throw new WorkspaceConfigError('Business hours start must be an hour from 0 to 23.');
  }
  if (!Number.isInteger(h.endHour) || h.endHour <= h.startHour || h.endHour > 24) {
    throw new WorkspaceConfigError('Business hours end must be after the start hour (max 24).');
  }
  return { days: days.sort(), startHour: h.startHour, endHour: h.endHour };
}

/**
 * Write canonical fields to their owning rows, mirroring duplicates.
 * Only fields present in the patch are touched. Returns the fresh config.
 */
export async function updateWorkspaceConfig(
  workspaceId: string,
  patch: WorkspaceConfigPatch,
): Promise<WorkspaceConfig> {
  const { workspace, profile, bookingSource } = await loadRows(workspaceId);
  if (!workspace) throw new WorkspaceConfigError('Workspace not found');

  const profileOnly = ['senderName', 'replyToEmail', 'websiteUrl', 'phone'] as const;
  const touchesProfileOnly = profileOnly.some((f) => patch[f] !== undefined);
  if (touchesProfileOnly && !profile) {
    throw new WorkspaceConfigError(
      'Set up your email business profile first (Email Marketing → Create with AI) — sender name, reply-to, website and phone live there.',
    );
  }

  const wsData: Record<string, unknown> = {};
  const profileData: Record<string, unknown> = {};
  const bookingData: Record<string, unknown> = {};

  if (patch.businessName !== undefined) {
    const name = clean(patch.businessName);
    if (!name) throw new WorkspaceConfigError('Business name cannot be empty.');
    wsData.name = name;
    if (profile) profileData.businessName = name;
  }
  if (patch.businessType !== undefined) {
    if (patch.businessType !== null && patch.businessType !== '' && !isBusinessType(patch.businessType)) {
      throw new WorkspaceConfigError('Invalid business type');
    }
    wsData.businessType = patch.businessType || null;
  }
  if (patch.timezone !== undefined) {
    const tz = cleanOrNull(patch.timezone);
    if (tz && !isValidTimezone(tz)) {
      throw new WorkspaceConfigError('Time zone must be a valid IANA time zone (e.g. America/Los_Angeles).');
    }
    wsData.timezone = tz;
    if (profile) profileData.timezone = tz;
    // The default booking link follows the business timezone unless it is
    // deliberately re-pointed in the Lead Capture kit afterwards.
    if (bookingSource && tz) bookingData.timezone = tz;
  }
  if (patch.hours !== undefined) {
    const hours = validateHours(patch.hours);
    wsData.businessHoursJson = JSON.stringify(hours);
    if (bookingSource) bookingData.hoursJson = JSON.stringify(hours);
  }
  if (patch.currency !== undefined) {
    const currency = clean(patch.currency).toUpperCase();
    if (!CURRENCY_RE.test(currency)) {
      throw new WorkspaceConfigError('Currency must be a 3-letter code (e.g. USD).');
    }
    await db.crmSettings.upsert({
      where: { workspaceId },
      create: { workspaceId, defaultCurrency: currency },
      update: { defaultCurrency: currency },
    });
  }
  if (patch.senderName !== undefined) {
    const senderName = clean(patch.senderName);
    if (!senderName) throw new WorkspaceConfigError('Sender name cannot be empty.');
    profileData.senderName = senderName;
  }
  if (patch.replyToEmail !== undefined) {
    const replyToEmail = clean(patch.replyToEmail);
    if (!EMAIL_RE.test(replyToEmail)) {
      throw new WorkspaceConfigError('Reply-to email must be a valid email address.');
    }
    profileData.replyToEmail = replyToEmail;
  }
  if (patch.websiteUrl !== undefined) {
    const websiteUrl = cleanOrNull(patch.websiteUrl);
    if (websiteUrl) {
      try {
        const u = new URL(websiteUrl);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('protocol');
      } catch {
        throw new WorkspaceConfigError('Website link must start with http:// or https://.');
      }
    }
    profileData.websiteUrl = websiteUrl;
  }
  if (patch.phone !== undefined) profileData.phone = cleanOrNull(patch.phone);

  if (Object.keys(wsData).length) {
    await db.workspace.update({ where: { id: workspaceId }, data: wsData });
  }
  if (profile && Object.keys(profileData).length) {
    await db.businessProfile.update({ where: { workspaceId }, data: profileData });
  }
  if (bookingSource && Object.keys(bookingData).length) {
    await db.captureSource.update({ where: { id: bookingSource.id }, data: bookingData });
  }

  const config = await getWorkspaceConfig(workspaceId);
  if (!config) throw new WorkspaceConfigError('Workspace not found');
  return config;
}
