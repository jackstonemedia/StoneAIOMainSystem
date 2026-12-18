/**
 * Phase 2 Slice 1 — Capture spine + hardening.
 *
 * Form webhook: public key (not workspace id), legacy 410, secret/HMAC,
 * origin allowlist, honeypot spam, validation, dedupe (one contact / task /
 * trigger), generic response with no contactId oracle.
 * Booking: timezone-aware slots, past/weekend/duration rejection,
 * double-book conflict, capture-spine contact+task, no Stone branding in ICS.
 * Analytics counts by source/kind/status.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import crypto from 'node:crypto';

const harness = vi.hoisted(() => ({
  stores: null as any,
  triggers: [] as { workspaceId: string; event: string; payload: any }[],
}));

vi.mock('../../infrastructure/database/client.js', async () => {
  const helper = await import('./helpers/capture-mock-db.js');
  harness.stores = helper.makeCaptureStores();
  return { db: helper.createCaptureMockDb(harness.stores) };
});

vi.mock('../services/trigger-emitter.service.js', () => ({
  emitTrigger: vi.fn(async (workspaceId: string, event: string, payload: any) => {
    harness.triggers.push({ workspaceId, event, payload });
  }),
}));

import { formCaptureWebhook } from '../webhooks/forms.webhook.js';
import publicBookingRouter from '../routes/public-booking.routes.js';
import {
  captureAnalytics,
  captureLead,
  ensureDefaultCaptureSources,
  hashCaptureSecret,
  normalizeEmail,
  normalizePhone,
} from '../services/capture/capture.service.js';
import { seedSource, seedWorkspace } from './helpers/capture-mock-db.js';

function buildApp() {
  const app = express();
  // Mirror server.ts: raw body capture for /f/* (HMAC), then JSON.
  app.use(/^\/f\//, express.raw({ type: 'application/json' }), (req: any, _res, next) => {
    req.rawBody = req.body;
    try { req.body = JSON.parse(req.body.toString('utf8')); } catch { /* handler 400s */ }
    next();
  });
  app.use(express.json());
  app.post('/f/:publicKey', formCaptureWebhook);
  app.use('/api/public/calendar', publicBookingRouter);
  return app;
}

const stores = () => harness.stores;

beforeEach(() => {
  const s = stores();
  s.workspaces.clear(); s.sources.clear(); s.contacts.clear();
  s.events.length = 0; s.tasks.length = 0; s.appointments.length = 0;
  s.notifications.length = 0; s.channelConnections.length = 0;
  harness.triggers.length = 0;
  seedWorkspace(s);
});

describe('normalization', () => {
  it('normalizes email and phone', () => {
    expect(normalizeEmail('  Jane@Example.COM ')).toBe('jane@example.com');
    expect(normalizeEmail('not-an-email')).toBeNull();
    expect(normalizePhone('(555) 019-2834')).toBe('+15550192834');
    expect(normalizePhone('+44 20 7946 0958')).toBe('+442079460958');
    expect(normalizePhone('123')).toBeNull();
  });
});

describe('form capture webhook', () => {
  it('captures a lead: contact + task + event + notification + triggers, generic response', async () => {
    seedSource(stores());
    const res = await request(buildApp())
      .post('/f/cap_testkey123')
      .send({ firstName: 'Jane', lastName: 'Doe', email: 'Jane@Example.com', phone: '555-019-2834', utm_source: 'discord' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true }); // no contactId oracle

    const contacts = [...stores().contacts.values()];
    expect(contacts).toHaveLength(1);
    expect(contacts[0].email).toBe('jane@example.com');
    expect(contacts[0].phone).toBe('+15550192834');
    expect(contacts[0].source).toBe('Website form');
    expect(JSON.parse(contacts[0].tagsJson)).toContain('web-lead');

    expect(stores().tasks).toHaveLength(1);
    expect(stores().tasks[0].assigneeId).toBe('owner_1');
    const dueInHours = (new Date(stores().tasks[0].dueDate).getTime() - Date.now()) / 3_600_000;
    expect(dueInHours).toBeGreaterThan(23);
    expect(dueInHours).toBeLessThan(25);

    expect(stores().events).toHaveLength(1);
    expect(stores().events[0].status).toBe('accepted');
    expect(JSON.parse(stores().events[0].utmJson)).toEqual({ utm_source: 'discord' });
    expect(stores().notifications).toHaveLength(1);
    expect(harness.triggers.map((t) => t.event)).toEqual(['contact.created', 'form.submitted']);
  });

  it('duplicate submission: one contact, one task, triggers fire once', async () => {
    seedSource(stores());
    const app = buildApp();
    const payload = { name: 'Jane Doe', email: 'jane@example.com' };
    await request(app).post('/f/cap_testkey123').send(payload);
    const again = await request(app).post('/f/cap_testkey123').send(payload);
    expect(again.status).toBe(200);
    expect(again.body).toEqual({ success: true });
    expect(stores().contacts.size).toBe(1);
    expect(stores().tasks).toHaveLength(1);
    expect(stores().events.map((e: any) => e.status)).toEqual(['accepted', 'duplicate']);
    expect(harness.triggers).toHaveLength(2);
  });

  it('legacy workspace-id URL returns 410 with migration message; unknown key 404', async () => {
    const app = buildApp();
    const legacy = await request(app).post('/f/ws_1').send({ email: 'a@b.com' });
    expect(legacy.status).toBe(410);
    expect(legacy.body.error).toMatch(/Lead Capture/);
    const unknown = await request(app).post('/f/cap_nope').send({ email: 'a@b.com' });
    expect(unknown.status).toBe(404);
    expect(stores().contacts.size).toBe(0);
  });

  it('bad secret rejected; correct secret and HMAC signature accepted', async () => {
    seedSource(stores(), { secretHash: hashCaptureSecret('s3cret-value') });
    const app = buildApp();
    const bad = await request(app).post('/f/cap_testkey123')
      .set('x-capture-secret', 'wrong')
      .send({ email: 'jane@example.com' });
    expect(bad.status).toBe(401);
    const missing = await request(app).post('/f/cap_testkey123').send({ email: 'jane@example.com' });
    expect(missing.status).toBe(401);

    const good = await request(app).post('/f/cap_testkey123')
      .set('x-capture-secret', 's3cret-value')
      .send({ email: 'jane@example.com' });
    expect(good.status).toBe(200);

    const body = JSON.stringify({ email: 'hmac@example.com' });
    const signature = crypto.createHmac('sha256', hashCaptureSecret('s3cret-value')).update(body).digest('hex');
    const signed = await request(app).post('/f/cap_testkey123')
      .set('Content-Type', 'application/json')
      .set('x-capture-signature', `sha256=${signature}`)
      .send(body);
    expect(signed.status).toBe(200);
    expect(stores().contacts.size).toBe(2);
  });

  it('origin allowlist enforced when configured', async () => {
    seedSource(stores(), { allowedOriginsJson: JSON.stringify(['https://mysite.example']) });
    const app = buildApp();
    const bad = await request(app).post('/f/cap_testkey123')
      .set('Origin', 'https://evil.example')
      .send({ email: 'jane@example.com' });
    expect(bad.status).toBe(403);
    const good = await request(app).post('/f/cap_testkey123')
      .set('Origin', 'https://mysite.example')
      .send({ email: 'jane@example.com' });
    expect(good.status).toBe(200);
  });

  it('honeypot submission is recorded as spam with no contact/task/trigger', async () => {
    seedSource(stores());
    const res = await request(buildApp()).post('/f/cap_testkey123')
      .send({ email: 'bot@spam.example', company_website: 'http://spam.example' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });
    expect(stores().contacts.size).toBe(0);
    expect(stores().tasks).toHaveLength(0);
    expect(stores().events).toHaveLength(1);
    expect(stores().events[0].status).toBe('spam');
    expect(harness.triggers).toHaveLength(0);
  });

  it('invalid email and missing identity are rejected', async () => {
    seedSource(stores());
    const app = buildApp();
    expect((await request(app).post('/f/cap_testkey123').send({ email: 'nope' })).status).toBe(400);
    expect((await request(app).post('/f/cap_testkey123').send({ firstName: 'Jane' })).status).toBe(400);
    expect(stores().contacts.size).toBe(0);
  });

  it('existing contact is reused: blanks filled, tags merged, nothing overwritten', async () => {
    seedSource(stores());
    stores().contacts.set('c1', {
      id: 'c1', workspaceId: 'ws_1', firstName: 'Janet', lastName: 'Smith',
      email: 'jane@example.com', phone: null, source: 'Referral',
      tagsJson: JSON.stringify(['vip']),
    });
    await request(buildApp()).post('/f/cap_testkey123')
      .send({ firstName: 'Jane', email: 'JANE@example.com', phone: '555-019-2834' });
    expect(stores().contacts.size).toBe(1);
    const c = stores().contacts.get('c1');
    expect(c.firstName).toBe('Janet'); // not overwritten
    expect(c.source).toBe('Referral'); // original source kept
    expect(c.phone).toBe('+15550192834'); // blank filled
    expect(JSON.parse(c.tagsJson)).toEqual(expect.arrayContaining(['vip', 'web-lead']));
    // Not a new contact -> no contact.created; form.submitted still fires.
    expect(harness.triggers.map((t) => t.event)).toEqual(['form.submitted']);
  });
});

describe('default sources', () => {
  it('auto-provisions a form source with a real key and a booking source with a slug', async () => {
    const sources = await ensureDefaultCaptureSources('ws_1');
    const form = sources.find((s: any) => s.kind === 'form')!;
    const booking = sources.find((s: any) => s.kind === 'booking')!;
    expect(form.publicKey).toMatch(/^cap_/);
    expect(form.publicKey).not.toBe('ws_1');
    expect(booking.slug).toBe('alpha-plumbing');
    const again = await ensureDefaultCaptureSources('ws_1');
    expect(again).toHaveLength(2); // idempotent
  });
});

describe('public booking', () => {
  const MONDAY = '2027-01-18';
  const SATURDAY = '2027-01-16';

  function seedBooking(overrides: Record<string, any> = {}) {
    return seedSource(stores(), {
      kind: 'booking', label: 'Booking link', slug: 'alpha-plumbing',
      publicKey: 'cap_bookingkey', tag: 'booking', ...overrides,
    });
  }

  it('booking-info resolves slug, carries workspace name + timezone, no workspace id', async () => {
    seedBooking();
    const res = await request(buildApp()).get('/api/public/calendar/booking-info/alpha-plumbing');
    expect(res.status).toBe(200);
    expect(res.body.workspaceName).toBe('Alpha Plumbing');
    expect(res.body.timezone).toBe('America/Los_Angeles');
    expect(res.body.workspaceId).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toMatch(/Stone AIO/);
  });

  it('default and unknown slugs 404', async () => {
    const app = buildApp();
    expect((await request(app).get('/api/public/calendar/booking-info/default')).status).toBe(404);
    expect((await request(app).get('/api/public/calendar/booking-info/nope-nope')).status).toBe(404);
  });

  it('slots are timezone-aware: a 14:00Z appointment blocks 09:00 New York time', async () => {
    seedBooking({ timezone: 'America/New_York' });
    stores().appointments.push({
      id: 'a1', workspaceId: 'ws_1', title: 'Existing', status: 'confirmed',
      startTime: new Date(`${MONDAY}T14:00:00.000Z`), // 09:00 EST
      endTime: new Date(`${MONDAY}T14:30:00.000Z`),
    });
    const res = await request(buildApp())
      .get('/api/public/calendar/slots/alpha-plumbing')
      .query({ date: MONDAY, durationMinutes: 30 });
    expect(res.status).toBe(200);
    expect(res.body.timezone).toBe('America/New_York');
    expect(res.body.availableSlots).not.toContain('09:00');
    expect(res.body.availableSlots).toContain('09:30');
  });

  it('weekend and past dates offer no slots; invalid duration is rejected', async () => {
    seedBooking();
    const app = buildApp();
    const weekend = await request(app).get('/api/public/calendar/slots/alpha-plumbing')
      .query({ date: SATURDAY, durationMinutes: 30 });
    expect(weekend.body.availableSlots).toEqual([]);
    expect(weekend.body.reason).toBe('closed_day');

    const past = await request(app).get('/api/public/calendar/slots/alpha-plumbing')
      .query({ date: '2026-12-01', durationMinutes: 30 });
    expect(past.body.availableSlots).toEqual([]);

    const badDuration = await request(app).get('/api/public/calendar/slots/alpha-plumbing')
      .query({ date: MONDAY, durationMinutes: -30 });
    expect(badDuration.status).toBe(400);
  });

  it('books through the capture spine: contact, task, event, appointment in source timezone', async () => {
    seedBooking({ timezone: 'America/New_York' });
    const res = await request(buildApp())
      .post('/api/public/calendar/book/alpha-plumbing')
      .send({ name: 'Emily Watson', email: 'emily@techcorp.io', date: MONDAY, time: '10:00', durationMinutes: 30 });
    expect(res.status).toBe(201);
    expect(res.body.workspaceName).toBe('Alpha Plumbing');
    // 10:00 EST = 15:00Z
    expect(new Date(res.body.appointment.startTime).toISOString()).toBe(`${MONDAY}T15:00:00.000Z`);
    // No mailbox connected -> honest confirmation status, not a fake "sent".
    expect(res.body.confirmationEmail).toBe('not_configured');

    const contacts = [...stores().contacts.values()];
    expect(contacts).toHaveLength(1);
    expect(contacts[0].source).toBe('Booking link');
    expect(JSON.parse(contacts[0].tagsJson)).toContain('booking');
    expect(stores().tasks).toHaveLength(1);
    expect(stores().events).toHaveLength(1);
    expect(stores().events[0].kind).toBe('booking');
    expect(stores().appointments).toHaveLength(1);
    expect(stores().appointments[0].captureEventId).toBe(stores().events[0].id);
    expect(harness.triggers.map((t) => t.event)).toContain('appointment.booked');
    expect(harness.triggers.map((t) => t.event)).toContain('contact.created');
  });

  it('rejects past, weekend, off-grid, and non-allowlisted bookings', async () => {
    seedBooking();
    const app = buildApp();
    const base = { name: 'Emily Watson', email: 'emily@techcorp.io', durationMinutes: 30 };
    expect((await request(app).post('/api/public/calendar/book/alpha-plumbing')
      .send({ ...base, date: '2026-12-01', time: '10:00' })).status).toBe(400);
    expect((await request(app).post('/api/public/calendar/book/alpha-plumbing')
      .send({ ...base, date: SATURDAY, time: '10:00' })).status).toBe(400);
    expect((await request(app).post('/api/public/calendar/book/alpha-plumbing')
      .send({ ...base, date: MONDAY, time: '10:07' })).status).toBe(400);
    expect((await request(app).post('/api/public/calendar/book/alpha-plumbing')
      .send({ ...base, date: MONDAY, time: '10:00', durationMinutes: 20 })).status).toBe(400);
    expect((await request(app).post('/api/public/calendar/book/alpha-plumbing')
      .send({ ...base, date: MONDAY, time: '18:00' })).status).toBe(400);
    expect(stores().appointments).toHaveLength(0);
  });

  it('double-booking the same slot conflicts (409) and creates one appointment', async () => {
    seedBooking();
    const app = buildApp();
    const first = await request(app).post('/api/public/calendar/book/alpha-plumbing')
      .send({ name: 'Emily Watson', email: 'emily@techcorp.io', date: MONDAY, time: '10:00', durationMinutes: 30 });
    expect(first.status).toBe(201);
    const second = await request(app).post('/api/public/calendar/book/alpha-plumbing')
      .send({ name: 'Other Person', email: 'other@techcorp.io', date: MONDAY, time: '10:00', durationMinutes: 30 });
    expect(second.status).toBe(409);
    expect(stores().appointments).toHaveLength(1);
  });

  it('ICS carries the workspace name and no Stone AIO branding', async () => {
    stores().appointments.push({
      id: 'appt_ics_1', workspaceId: 'ws_1', captureEventId: 'ce_ics_1', title: 'Meeting with Emily Watson',
      description: null, location: null, status: 'confirmed',
      startTime: new Date(`${MONDAY}T18:00:00.000Z`),
      endTime: new Date(`${MONDAY}T18:30:00.000Z`),
    });
    const res = await request(buildApp()).get('/api/public/calendar/appointment/appt_ics_1/ics');
    expect(res.status).toBe(200);
    expect(res.text).toContain('BEGIN:VCALENDAR');
    expect(res.text).toContain('Alpha Plumbing');
    expect(res.text).not.toMatch(/Stone AIO|stoneaio/);
  });
});

describe('capture analytics', () => {
  it('counts accepted/duplicate/spam/booked by source and kind', async () => {
    const form = seedSource(stores());
    seedSource(stores(), {
      kind: 'booking', label: 'Booking link', slug: 'alpha-plumbing', publicKey: 'cap_bk',
    });
    const app = buildApp();
    await request(app).post('/f/cap_testkey123').send({ email: 'a@example.com' });
    await request(app).post('/f/cap_testkey123').send({ email: 'a@example.com' }); // duplicate
    await request(app).post('/f/cap_testkey123').send({ email: 'bot@x.example', _hp: 'filled' }); // spam
    await request(app).post('/api/public/calendar/book/alpha-plumbing')
      .send({ name: 'Emily Watson', email: 'emily@techcorp.io', date: '2027-01-18', time: '10:00', durationMinutes: 30 });

    const analytics = await captureAnalytics('ws_1', 30);
    expect(analytics.totals).toEqual({ accepted: 2, duplicate: 1, spam: 1, booked: 1 });
    const formStats = analytics.bySource.find((b) => b.captureSourceId === form.id);
    expect(formStats).toMatchObject({ accepted: 1, duplicate: 1, spam: 1 });
    expect(analytics.byKind.find((k) => k.kind === 'booking')).toMatchObject({ accepted: 1 });
  });

  it('captureLead dedupe window: same identity via another source is a new capture', async () => {
    const discord = seedSource(stores(), { label: 'Discord', publicKey: 'cap_discord', tag: 'discord' });
    const website = seedSource(stores(), { label: 'Website', publicKey: 'cap_website' });
    const first = await captureLead({ workspaceId: 'ws_1', source: discord, kind: 'form', email: 'a@example.com', name: 'A' });
    const second = await captureLead({ workspaceId: 'ws_1', source: website, kind: 'form', email: 'a@example.com', name: 'A' });
    expect(first.status).toBe('accepted');
    expect(second.status).toBe('accepted');
    expect(stores().contacts.size).toBe(1);
  });
});
