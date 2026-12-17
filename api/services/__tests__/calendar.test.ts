/**
 * Calendar slot engine + booking service — Phase 2 Slice 1.
 * Slots are computed in the booking timezone (default America/Los_Angeles,
 * Mon–Fri 9–5); booking goes through the capture spine.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const harness = vi.hoisted(() => ({ stores: null as any }));

vi.mock('../../../infrastructure/database/client.js', async () => {
  const helper = await import('../../__tests__/helpers/capture-mock-db.js');
  harness.stores = helper.makeCaptureStores();
  return { db: helper.createCaptureMockDb(harness.stores) };
});

vi.mock('../trigger-emitter.service.js', () => ({
  emitTrigger: vi.fn().mockResolvedValue(undefined),
}));

import * as biz from '../business.service.js';
import { seedWorkspace } from '../../__tests__/helpers/capture-mock-db.js';

// A Monday comfortably in the future; January = PST (UTC-8).
const MONDAY = '2027-01-18';

beforeEach(() => {
  const s = harness.stores;
  s.workspaces.clear(); s.sources.clear(); s.contacts.clear();
  s.events.length = 0; s.tasks.length = 0; s.appointments.length = 0;
  s.notifications.length = 0; s.channelConnections.length = 0;
  seedWorkspace(s, 'ws-123', 'Austin Plumbing');
});

describe('Calendar & Scheduling Hub Services', () => {
  describe('getAvailableSlots', () => {
    it('returns business-hour slots in the booking timezone when no appointments exist', async () => {
      const result = await biz.getAvailableSlots('ws-123', { date: MONDAY, durationMinutes: 30 });
      expect(result.timezone).toBe('America/Los_Angeles');
      expect(result.availableSlots).toContain('09:00');
      expect(result.availableSlots).toContain('09:30');
      expect(result.availableSlots).toContain('16:30');
      expect(result.availableSlots).not.toContain('17:00');
      expect(result.availableSlots.length).toBe(16);
    });

    it('filters out slots that overlap existing appointments (10:00 PT = 18:00Z)', async () => {
      harness.stores.appointments.push({
        id: 'apt-1', workspaceId: 'ws-123', status: 'confirmed',
        startTime: new Date(`${MONDAY}T18:00:00.000Z`),
        endTime: new Date(`${MONDAY}T19:00:00.000Z`),
      });
      const result = await biz.getAvailableSlots('ws-123', { date: MONDAY, durationMinutes: 30 });
      expect(result.availableSlots).toContain('09:00');
      expect(result.availableSlots).not.toContain('10:00');
      expect(result.availableSlots).not.toContain('10:30');
      expect(result.availableSlots).toContain('11:00');
    });

    it('weekends and past dates have no slots', async () => {
      const weekend = await biz.getAvailableSlots('ws-123', { date: '2027-01-16', durationMinutes: 30 });
      expect(weekend.availableSlots).toEqual([]);
      const past = await biz.getAvailableSlots('ws-123', { date: '2026-12-01', durationMinutes: 30 });
      expect(past.availableSlots).toEqual([]);
    });
  });

  describe('bookPublicAppointment', () => {
    it('creates the CRM contact via the capture spine and confirms the appointment', async () => {
      const res = await biz.bookPublicAppointment('ws-123', {
        name: 'Alex Johnson',
        email: 'alex@austinplumbing.com',
        phone: '+15125550199',
        date: MONDAY,
        time: '14:00',
        durationMinutes: 30,
        notes: 'Interested in SDR module',
      });
      expect(res.contact.email).toBe('alex@austinplumbing.com');
      expect(res.appointment.contactId).toBe(res.contact.id);
      // 14:00 PST = 22:00Z
      expect(new Date(res.appointment.startTime).toISOString()).toBe(`${MONDAY}T22:00:00.000Z`);
      expect(harness.stores.tasks).toHaveLength(1);
      expect(harness.stores.events).toHaveLength(1);
      expect(harness.stores.events[0].kind).toBe('booking');
    });

    it('rejects a double-booked slot', async () => {
      const input = {
        name: 'Alex Johnson', email: 'alex@austinplumbing.com',
        date: MONDAY, time: '14:00', durationMinutes: 30,
      };
      await biz.bookPublicAppointment('ws-123', input);
      await expect(
        biz.bookPublicAppointment('ws-123', { ...input, name: 'Other', email: 'other@x.com' }),
      ).rejects.toThrow(/no longer available/);
      expect(harness.stores.appointments).toHaveLength(1);
    });
  });

  describe('getCalendarSyncStatus', () => {
    it('a Gmail mail connection is mail, not a calendar sync', async () => {
      harness.stores.channelConnections.push({
        id: 'conn-1', workspaceId: 'ws-123', provider: 'gmail',
        email: 'jack@example.com', isActive: true,
      });
      const s = await biz.getCalendarSyncStatus('ws-123');
      expect(s.hasGoogleMail).toBe(true);
      expect(s.hasGoogleCalendar).toBe(false);
      expect(s.calendarSyncConnected).toBe(false);
      expect(s.message).toMatch(/No calendar sync is connected/);
    });
  });
});
