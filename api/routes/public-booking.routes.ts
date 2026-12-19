/**
 * Public booking routes — Phase 2 Slice 1.
 *
 * /book/:slug resolves a booking CaptureSource by its stable slug, or a
 * workspace id (Phase 1 behavior; 'default'/unknown still 404 — never book
 * into the first workspace). Slots are timezone-aware per source config;
 * past/weekend/off-grid/non-allowlisted bookings are rejected; the contact
 * goes through the capture spine; a confirmation email is sent through the
 * workspace's connected Gmail/Outlook when one exists, and the response
 * says honestly when it does not. No Stone AIO branding: the public page,
 * ICS, and links carry the workspace's name only.
 */
import { Router, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { db } from '../../infrastructure/database/client.js';
import {
  BookingError,
  canonicalBookingConfig,
  getAvailableSlots,
  bookPublicAppointment,
} from '../services/business.service.js';
import { getWorkspaceConfig } from '../services/workspace-config.service.js';
import { normalizeEmail, normalizePhone, type CaptureSourceRow } from '../services/capture/capture.service.js';

const router = Router();

// Booking abuse limits (Phase 6): reads are cheap but enumerable;
// writes create appointments/contacts and can trigger email.
const bookingReadLimiter = rateLimit({ windowMs: 60_000, max: 60, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests, please try again in a minute.' } });
const bookingWriteLimiter = rateLimit({ windowMs: 60_000, max: 10, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many booking attempts, please try again in a minute.' } });
router.use((req, res, next) => (req.method === 'POST' ? bookingWriteLimiter : bookingReadLimiter)(req, res, next));

interface ResolvedBooking {
  workspace: { id: string; name: string; ownerId: string };
  source: CaptureSourceRow | null;
}

async function resolveBooking(slug: string): Promise<ResolvedBooking | null> {
  if (!slug || slug === 'default') return null;

  // 1. Stable booking-source slug (the link businesses share).
  const source = await db.captureSource.findUnique({ where: { slug } }).catch(() => null);
  if (source && source.kind === 'booking') {
    if (!source.enabled) return null;
    const workspace = await db.workspace.findUnique({
      where: { id: source.workspaceId },
      select: { id: true, name: true, ownerId: true },
    });
    return workspace ? { workspace, source } : null;
  }

  // 2. Workspace id (Phase 1 links keep working, default booking config).
  const byId = await db.workspace.findUnique({
    where: { id: slug },
    select: { id: true, name: true, ownerId: true },
  }).catch(() => null);
  if (byId) {
    const defaultSource = await db.captureSource.findFirst({
      where: { workspaceId: byId.id, kind: 'booking', isDefault: true },
    }).catch(() => null);
    return { workspace: byId, source: defaultSource && defaultSource.enabled ? defaultSource : null };
  }

  // Phase 6: legacy workspace-name slug resolution removed — it loaded
  // every workspace per request and let anyone guess a business name to
  // reach its booking page. Only the stable source slug or workspace id
  // (the links the product actually shares) resolve.
  return null;
}

/** Canonical business name (Unified Slice F config) for public display. */
async function canonicalName(workspace: { id: string; name: string }): Promise<string> {
  const config = await getWorkspaceConfig(workspace.id).catch(() => null);
  return config?.businessName || workspace.name;
}

function formatIcsDate(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function escapeIcs(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

function generateIcs(appointment: {
  id: string;
  title: string;
  description?: string | null;
  startTime: Date;
  endTime: Date;
  location?: string | null;
  workspaceName: string;
  status?: string;
}): string {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:-//${escapeIcs(appointment.workspaceName)}//Booking//EN`,
    'CALSCALE:GREGORIAN',
    'METHOD:REQUEST',
    'BEGIN:VEVENT',
    `UID:${appointment.id}@booking`,
    `DTSTAMP:${formatIcsDate(new Date())}`,
    `DTSTART:${formatIcsDate(appointment.startTime)}`,
    `DTEND:${formatIcsDate(appointment.endTime)}`,
    `SUMMARY:${escapeIcs(appointment.title)}`,
    `DESCRIPTION:${escapeIcs(appointment.description || `Confirmed booking with ${appointment.workspaceName}.`)}`,
    `LOCATION:${escapeIcs(appointment.location || 'Online meeting')}`,
    `STATUS:${appointment.status === 'cancelled' ? 'CANCELLED' : 'CONFIRMED'}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}

/**
 * Confirmation email through the workspace's own connected mailbox.
 * Returns 'sent' | 'not_configured' | 'failed' — the booking page shows
 * honest copy for each instead of always implying an email went out.
 */
async function sendBookingConfirmation(
  workspace: { id: string; name: string },
  to: string,
  appointment: { title: string; startTime: Date; endTime: Date },
  timezone: string,
): Promise<'sent' | 'not_configured' | 'failed'> {
  try {
    const conn = await db.channelConnection.findFirst({
      where: { workspaceId: workspace.id, provider: { in: ['gmail', 'outlook'] }, isActive: true },
      orderBy: { createdAt: 'asc' },
    });
    if (!conn) return 'not_configured';
    const when = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      weekday: 'long', month: 'long', day: 'numeric',
      hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
    }).format(appointment.startTime);
    const subject = `Booked: ${appointment.title} — ${when}`;
    const body = [
      `Hi,`,
      ``,
      `You're booked with ${workspace.name}.`,
      ``,
      `${appointment.title}`,
      `${when} (${timezone})`,
      ``,
      `Need to change it? Just reply to this email.`,
      ``,
      `— ${workspace.name}`,
    ].join('\n');
    if (conn.provider === 'gmail') {
      const { sendGmailMessage } = await import('../services/channels/gmail.service.js');
      await sendGmailMessage(conn.id, to, subject, body, undefined, undefined, workspace.name);
    } else {
      const { sendOutlookEmail } = await import('../services/channels/outlook.service.js');
      await sendOutlookEmail(conn.id, to, subject, body);
    }
    return 'sent';
  } catch (err) {
    console.error('[PublicBooking] Confirmation email failed:', err);
    return 'failed';
  }
}

// ── 1. GET /booking-info/:slug ──────────────────────────────────────────────
router.get('/booking-info/:slug', async (req: Request, res: Response) => {
  try {
    const resolved = await resolveBooking(req.params.slug);
    if (!resolved) return res.status(404).json({ error: 'Booking page not found' });
    const { workspace, source } = resolved;
    const config = await canonicalBookingConfig(workspace.id, source);
    const businessName = await canonicalName(workspace);
    res.json({
      workspaceName: businessName,
      slug: source?.slug || req.params.slug,
      bookingTitle: source?.bookingTitle || `Book a time with ${businessName}`,
      bookingDescription: source?.bookingDescription || 'Pick a date and time that works for you.',
      availableDurations: config.durations,
      defaultDuration: config.durations.includes(30) ? 30 : config.durations[0],
      timezone: config.timezone,
      hours: config.hours,
    });
  } catch (err) {
    console.error('[PublicBooking] Failed to fetch booking info:', err);
    res.status(500).json({ error: 'Failed to load booking info' });
  }
});

// ── 2. GET /slots/:slug ─────────────────────────────────────────────────────
router.get('/slots/:slug', async (req: Request, res: Response) => {
  try {
    const resolved = await resolveBooking(req.params.slug);
    if (!resolved) return res.status(404).json({ error: 'Booking page not found' });
    const config = await canonicalBookingConfig(resolved.workspace.id, resolved.source);
    const date = (req.query.date as string) || '';
    const durationMinutes = Number(req.query.durationMinutes) || 30;
    if (!config.durations.includes(durationMinutes)) {
      return res.status(400).json({ error: `Duration must be one of: ${config.durations.join(', ')} minutes.` });
    }
    const slots = await getAvailableSlots(resolved.workspace.id, { date, durationMinutes, config });
    res.json(slots);
  } catch (err) {
    console.error('[PublicBooking] Failed to fetch available slots:', err);
    res.status(500).json({ error: 'Failed to load available slots' });
  }
});

// ── 3. POST /book/:slug ─────────────────────────────────────────────────────
router.post('/book/:slug', async (req: Request, res: Response) => {
  try {
    const resolved = await resolveBooking(req.params.slug);
    if (!resolved) return res.status(404).json({ error: 'Booking page not found' });
    const { workspace, source } = resolved;
    const config = await canonicalBookingConfig(workspace.id, source);
    const businessName = await canonicalName(workspace);

    const { name, email, phone, date, time, durationMinutes = 30, notes } = req.body || {};
    if (!name || typeof name !== 'string' || !name.trim() || name.trim().length > 120) {
      return res.status(400).json({ error: 'Full name is required' });
    }
    const cleanEmail = normalizeEmail(email);
    if (!cleanEmail) {
      return res.status(400).json({ error: 'A valid email address is required' });
    }
    if (!date || !time) {
      return res.status(400).json({ error: 'Date and time slot are required' });
    }
    const duration = Number(durationMinutes);
    if (!config.durations.includes(duration)) {
      return res.status(400).json({ error: `Duration must be one of: ${config.durations.join(', ')} minutes.` });
    }

    const utm: Record<string, unknown> = {};
    for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content']) {
      if (req.body?.[key]) utm[key] = req.body[key];
    }

    const result = await bookPublicAppointment(workspace.id, {
      name: name.trim(),
      email: cleanEmail,
      phone: normalizePhone(phone) || undefined,
      date: String(date),
      time: String(time),
      durationMinutes: duration,
      notes: notes ? String(notes).trim().slice(0, 2000) : undefined,
      source,
      config,
      utm,
      referrer: (req.headers.referer as string) || null,
    });

    const confirmationEmail = await sendBookingConfirmation(
      { ...workspace, name: businessName },
      cleanEmail,
      result.appointment,
      config.timezone,
    );

    res.status(201).json({
      success: true,
      appointment: {
        id: result.appointment.id,
        title: result.appointment.title,
        startTime: result.appointment.startTime,
        endTime: result.appointment.endTime,
        durationMinutes: duration,
        status: result.appointment.status,
        timezone: config.timezone,
      },
      workspaceName: businessName,
      confirmationEmail,
      icsUrl: `/api/public/calendar/appointment/${result.appointment.id}/ics`,
    });
  } catch (err: any) {
    if (err instanceof BookingError) {
      const status = err.code === 'conflict' ? 409 : 400;
      return res.status(status).json({ error: err.message });
    }
    console.error('[PublicBooking] Booking error:', err);
    res.status(500).json({ error: 'Failed to complete booking' });
  }
});

// ── 4. GET /appointment/:id/ics ─────────────────────────────────────────────
router.get('/appointment/:id/ics', async (req: Request, res: Response) => {
  try {
    const appointment = await db.appointment.findUnique({
      where: { id: req.params.id },
      include: { workspace: { select: { name: true } } },
    });
    if (!appointment || !appointment.captureEventId) return res.status(404).send('Appointment not found');

    const icsContent = generateIcs({
      id: appointment.id,
      title: appointment.title,
      description: appointment.description,
      startTime: appointment.startTime,
      endTime: appointment.endTime,
      location: appointment.location || 'Online meeting',
      workspaceName: await canonicalName({ id: appointment.workspaceId, name: appointment.workspace.name }),
      status: appointment.status,
    });

    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="appointment-${appointment.id.slice(0, 8)}.ics"`);
    res.send(icsContent);
  } catch (err) {
    console.error('[PublicBooking] ICS download error:', err);
    res.status(500).send('Error generating calendar invite');
  }
});

export default router;
