/**
 * Zod schemas for highest-risk write endpoints (Unified Slice H).
 *
 * Spot-fix scope: destructive confirms, team/2FA, bulk import/enroll,
 * campaign create/send-adjacent writes, suppression, capture sources,
 * feedback. All schemas are passthrough — known fields are type-checked,
 * unknown fields are preserved for handlers that read them. Handlers keep
 * their existing plain-words checks as a second layer; validation here
 * rejects wrong types/shapes before any service or DB work runs.
 *
 * Remaining unvalidated writes are inventoried in Software Map §12.67 —
 * this file is the pattern to extend, not a claim of full coverage.
 */
import { z } from 'zod';

const optStr = z.string().optional().nullable();

// ── GDPR destructive confirms ────────────────────────────────────────────────
export const GdprWorkspaceDeleteSchema = z.object({
  confirmName: z.string().min(1, 'Type the workspace name exactly to confirm'),
}).passthrough();

export const GdprAccountDeleteSchema = z.object({
  confirm: z.literal('DELETE', { message: 'Type DELETE exactly to confirm account deletion' }),
}).passthrough();

// ── Settings: team invite + 2FA ──────────────────────────────────────────────
export const TeamInviteSchema = z.object({
  email: z.string().email('A valid email is required'),
  role: z.enum(['viewer', 'member', 'admin']).optional(),
}).passthrough();

export const TwoFactorCodeSchema = z.object({
  code: z.string().min(4).max(32),
}).passthrough();

// ── Email marketing writes ───────────────────────────────────────────────────
export const CampaignCreateSchema = z.object({
  name: z.string().min(1),
  subject: z.string().min(1),
  blockJson: z.unknown().refine((v) => v !== undefined && v !== null, 'blockJson is required'),
  listId: optStr,
  segmentId: optStr,
  smartListId: optStr,
  scheduledAtUtc: optStr,
  abTestConfig: z.unknown().optional().nullable(),
}).passthrough();

export const CampaignScheduleSchema = z.object({
  scheduledAtUtc: z.string().min(1),
}).passthrough();

export const CampaignSendTestSchema = z.object({
  email: z.string().email('Recipient email is required'),
  subject: optStr,
  html: optStr,
  fromName: optStr,
}).passthrough();

export const CampaignSelectWinnerSchema = z.object({
  winnerVariant: z.enum(['A', 'B']),
}).passthrough();

export const SuppressionAddSchema = z.object({
  email: z.string().email('A valid email is required'),
  reason: optStr,
}).passthrough();

export const ListImportSchema = z.object({
  // Bounded: unbounded import arrays are a memory/DoS vector.
  rows: z.array(z.record(z.string(), z.unknown())).max(5000, 'Import is capped at 5000 rows per request'),
}).passthrough();

export const ListCreateSchema = z.object({
  name: z.string().min(1),
  doubleOptIn: z.boolean().optional(),
}).passthrough();

export const SegmentCreateSchema = z.object({
  name: z.string().min(1),
  filterDefinition: z.unknown().refine((v) => v !== undefined && v !== null, 'filterDefinition is required'),
}).passthrough();

export const TemplateCreateSchema = z.object({
  name: z.string().min(1),
  blockJson: z.unknown().refine((v) => v !== undefined && v !== null, 'blockJson is required'),
}).passthrough();

export const AutomationCreateSchema = z.object({
  name: z.string().min(1),
  triggerType: z.string().min(1),
  triggerConfig: z.record(z.string(), z.unknown()).optional().nullable(),
  canvasJson: z.unknown().optional().nullable(),
  reentryAllowed: z.boolean().optional(),
  reentryCooldownDays: z.number().int().min(0).max(3650).optional(),
  status: z.string().optional(),
}).passthrough();

export const AutomationEnrollSchema = z.object({
  contactId: z.string().min(1),
}).passthrough();

export const AutomationEnrollBulkSchema = z.object({
  contactIds: z.array(z.string().min(1)).max(1000).optional(),
  tag: z.string().min(1).optional(),
}).passthrough().refine(
  (v) => (v.contactIds && v.contactIds.length > 0) || Boolean(v.tag),
  'Provide contactIds or a tag to enroll',
);

// ── Capture sources ──────────────────────────────────────────────────────────
export const CaptureSourceCreateSchema = z.object({
  kind: optStr,
  label: optStr,
  tag: optStr,
  timezone: optStr,
}).passthrough();

export const CaptureSourcePatchSchema = z.object({
  label: optStr,
  tag: optStr,
  enabled: z.boolean().optional(),
  createTask: z.boolean().optional(),
  taskDueHours: z.number().optional(),
  allowedOrigins: z.array(z.string()).max(20).optional(),
  timezone: optStr,
  bookingTitle: optStr,
  bookingDescription: optStr,
  hours: z.record(z.string(), z.unknown()).optional().nullable(),
  durations: z.array(z.unknown()).optional(),
  slug: optStr,
}).passthrough();

// ── Feedback ─────────────────────────────────────────────────────────────────
export const FeedbackCreateSchema = z.object({
  body: z.string().trim().min(1, 'Feedback text is required').max(10000),
  kind: z.enum(['feedback', 'bug', 'support']).optional(),
  source: z.enum(['in_app', 'discord']).optional(),
  contactId: optStr,
  companyId: optStr,
  pageUrl: optStr,
}).passthrough();

export const FeedbackPatchSchema = z.object({
  status: z.enum(['open', 'triaged', 'done']).optional(),
  kind: z.enum(['feedback', 'bug', 'support']).optional(),
}).passthrough();
