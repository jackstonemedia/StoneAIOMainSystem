/**
 * Public booking routes — Phase 2 Slice 1.
 * Slug/workspace-id resolution, timezone-aware slots, capture-spine booking,
 * default-slug 404, branding-free ICS. (Deeper capture/booking rules live in
 * api/__tests__/capture-spine.test.ts.)
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';

const harness = vi.hoisted(() => ({ stores: null as any }));

vi.mock('../../../infrastructure/database/client.js', async () => {
  const helper = await import('../../__tests__/helpers/capture-mock-db.js');
  harness.stores = helper.makeCaptureStores();
  return { db: helper.createCaptureMockDb(harness.stores) };
});

vi.mock('../../services/trigger-emitter.service.js', () => ({
  emitTrigger: vi.fn().mockResolvedValue(undefined),
}));

import publicBookingRouter from '../public-booking.routes.js';
import { seedSource, seedWorkspace } from '../../__tests__/helpers/capture-mock-db.js';

const app = express();
app.use(express.json());
app.use('/api/public/calendar', publicBookingRouter);

// A Monday comfortably in the future.
const MONDAY = '2027-01-18';

beforeEach(() => {
  const s = harness.stores;
  s.workspaces.clear(); s.sources.clear(); s.contacts.clear();
  s.events.length = 0; s.tasks.length = 0; s.appointments.length = 0;
  s.notifications.length = 0; s.channelConnections.length = 0;
  seedWorkspace(s, 'ws-test-1', 'Alpha Growth Co');
  seedSource(s, {
    workspaceId: 'ws-test-1', kind: 'booking', label: 'Booking link',
    slug: 'alpha-growth-co', publicKey: 'cap_alpha', tag: 'booking',
  });
});

describe('Public booking routes', () => {
  it('GET booking-info/:slug returns the workspace profile and timezone', async () => {
    const res = await request(app).get('/api/public/calendar/booking-info/alpha-growth-co');
    expect(res.status).toBe(200);
    expect(res.body.workspaceName).toBe('Alpha Growth Co');
    expect(res.body.availableDurations).toContain(30);
    expect(res.body.bookingTitle).toContain('Alpha Growth Co');
    expect(res.body.timezone).toBe('America/Los_Angeles');
  });

  it('workspace-id links still resolve (Phase 1 behavior)', async () => {
    const res = await request(app).get('/api/public/calendar/booking-info/ws-test-1');
    expect(res.status).toBe(200);
    expect(res.body.workspaceName).toBe('Alpha Growth Co');
  });

  it('GET slots calculates open slots without double booking (source timezone)', async () => {
    // 10:00–10:30 America/Los_Angeles in January = 18:00–18:30Z.
    harness.stores.appointments.push({
      id: 'existing-appt-1', workspaceId: 'ws-test-1', status: 'confirmed',
      startTime: new Date(`${MONDAY}T18:00:00.000Z`),
      endTime: new Date(`${MONDAY}T18:30:00.000Z`),
    });
    const res = await request(app)
      .get('/api/public/calendar/slots/alpha-growth-co')
      .query({ date: MONDAY, durationMinutes: 30 });
    expect(res.status).toBe(200);
    expect(res.body.availableSlots).toContain('09:00');
    expect(res.body.availableSlots).toContain('09:30');
    expect(res.body.availableSlots).not.toContain('10:00');
    expect(res.body.availableSlots).toContain('10:30');
  });

  it('POST book creates the contact, task, event, and appointment', async () => {
    const res = await request(app)
      .post('/api/public/calendar/book/alpha-growth-co')
      .send({
        name: 'Emily Watson',
        email: 'emily@techcorp.io',
        phone: '+1 555-123-4567',
        date: MONDAY,
        time: '14:00',
        durationMinutes: 30,
        notes: 'Interested in email automation suite',
      });
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.appointment.title).toContain('Emily Watson');
    expect(res.body.icsUrl).toContain('/ics');
    expect(harness.stores.contacts.size).toBe(1);
    expect(harness.stores.tasks).toHaveLength(1);
    expect(harness.stores.events).toHaveLength(1);
    expect(harness.stores.appointments).toHaveLength(1);
  });

  it('GET booking-info/default 404s instead of booking into the first workspace', async () => {
    const res = await request(app).get('/api/public/calendar/booking-info/default');
    expect(res.status).toBe(404);
  });

  it('GET appointment/:id/ics returns a branding-free RFC 5545 invite', async () => {
    harness.stores.appointments.push({
      id: 'appt-12345', workspaceId: 'ws-test-1', captureEventId: 'ce-12345',
      title: 'Strategy Consultation', description: 'Review Q4 scaling plan',
      startTime: new Date(`${MONDAY}T23:00:00.000Z`),
      endTime: new Date(`${MONDAY}T23:30:00.000Z`),
      location: 'Google Meet', status: 'confirmed',
    });
    const res = await request(app).get('/api/public/calendar/appointment/appt-12345/ics');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/calendar');
    expect(res.text).toContain('BEGIN:VCALENDAR');
    expect(res.text).toContain('SUMMARY:Strategy Consultation');
    expect(res.text).toContain('Alpha Growth Co');
    expect(res.text).not.toMatch(/Stone AIO|stoneaio/);
    expect(res.text).toContain('END:VCALENDAR');
  });
});
