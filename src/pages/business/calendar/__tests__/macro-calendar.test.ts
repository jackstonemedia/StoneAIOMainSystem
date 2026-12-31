import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { usHolidays, wallTimeToInstant, zonedKey, zonedMinutes } from '../CalendarSchedulePage';

const src = readFileSync(
  join(process.cwd(), 'src/pages/business/calendar/CalendarSchedulePage.tsx'),
  'utf8',
);

describe('Calendar 1:1 with Jack screenshots (2026-12-30)', () => {
  it('page-local dark neutrals, solid blue events, green holidays, no Macro assets', () => {
    for (const hex of ['#121212', '#171717', '#1F1F1F', '#262626', '#039BE5', '#0B8043']) {
      expect(src).toContain(hex);
    }
    expect(src).not.toMatch(/from '.*\.css'/);
    expect(src.toLowerCase()).not.toContain('macro.so');
    expect(src).toContain('Watch tutorial');
    expect(src).toContain('1:09');
    expect(src).toContain("from '@phosphor-icons/react'");
    expect(src).not.toContain('lucide-react');
  });

  it('sidebar: Calendar chevron + hide, dark +New split, mini month, tasks, booking, upcoming, calendars, settings', () => {
    expect(src).toContain('w-[256px]');
    expect(src).toContain('Hide calendar sidebar');
    expect(src).toContain('More new options');
    for (const label of ['Assigned to me', 'Booking links', 'Manage all booking links',
      'Upcoming events', 'Calendars', 'Stone calendar', 'Holidays in United States', 'Settings']) {
      expect(src).toContain(label);
    }
  });

  it('header: prev/next, Today, Month Year chevron, Day/Week/Month/Agenda segmented, +New split', () => {
    expect(src).toContain('Previous period');
    expect(src).toContain('>Today</button>');
    expect(src).toContain('Pick a date');
    expect(src).toContain('role="tablist"');
    for (const v of ["label: 'Day'", "label: 'Week'", "label: 'Month'", "label: 'Agenda'"]) {
      expect(src).toContain(v);
    }
    expect(src).toContain("newSplit('head')");
    expect(src).toContain("newSplit('side')");
  });

  it('internal events save; external invites blocked until connected (honest, no fake invite)', () => {
    expect(src).toContain('/api/business/calendar/sync-status');
    expect(src).toContain('calendarSyncConnected');
    expect(src).toContain('External invites are blocked');
    expect(src).toContain("'Save internally'");
    expect(src).toContain('no invite is sent');
    // Save is never disabled just because no external calendar is connected.
    expect(src).toContain('disabled={saveMutation.isPending}');
    expect(src).not.toContain('disabled={saveMutation.isPending || !calendarConnected}');
    expect(src).not.toContain('saving is blocked');
  });

  it('create-event editor matches screenshot rows', () => {
    for (const label of ['Event title', 'Add description, @mention anything', 'Add guests',
      'Add meeting link', 'Add location', 'Stone calendar', 'does not repeat',
      'busy, default visibility', "'Create event'"]) {
      expect(src).toContain(label);
    }
    expect(src).toContain('__draft__');
    expect(src).toContain('Discard');
    expect(src).toContain('Keep editing');
  });

  it('booking link details + manage + edit use real capture-source fields', () => {
    for (const label of ['Booking link details', 'No custom questions', 'Booking rules',
      'Edit booking link', 'Manage booking links']) {
      expect(src).toContain(label);
    }
    expect(src).toContain("'/api/capture/sources'");
    expect(src).toContain("kind: 'booking'");
    expect(src).toContain('method: \'PATCH\'');
    expect(src).toContain('/book/${');
    // No invented booking rules.
    expect(src).not.toContain('No buffers');
    expect(src).not.toContain('Minimum notice');
  });

  it('task opened in right pane with real task fields', () => {
    for (const label of ['Open in Tasks', 'In Progress', 'Mark complete', 'Discussion']) {
      expect(src).toContain(label);
    }
    expect(src).toContain("'/api/crm/tasks'");
    expect(src).toContain('setOpenTask(t)');
  });

  it('measured geometry: 65px hour pitch, 18px pills, 54px agenda cards, 30px header controls', () => {
    expect(src).toContain('const HOUR_H = 65');
    expect(src).toContain('h-[18px]');
    expect(src).toContain('py-[9px]');
    expect(src).toContain('h-[30px]');
    // Editor date/time/type/status inputs hide behind the clock row (clean ref editor).
    expect(src).toContain('whenOpen');
    expect(src).toContain('Edit date and time');
  });

  it('agenda collapses empty ranges with No events', () => {
    expect(src).toContain('No events');
    expect(src).toContain('agendaBlocks');
  });

  it('live APIs preserved: appointments CRUD + dedupe merge', () => {
    expect(src).toContain("apiClient.get('/business/appointments')");
    expect(src).toContain('saveAppointment');
    expect(src).toContain('deleteAppointment');
    expect(src).toContain('mergeCalendarAppointments');
  });

  it('computed US holidays match the screenshots (2026/2027)', () => {
    const y2026 = Object.fromEntries(usHolidays(2026).map((h) => [h.title, h.dateStr]));
    const y2027 = Object.fromEntries(usHolidays(2027).map((h) => [h.title, h.dateStr]));
    expect(y2026["New Year's Eve"]).toBe('2026-12-31');
    expect(y2027["New Year's Day"]).toBe('2027-01-01');
    expect(y2027['Martin Luther King Jr. Day']).toBe('2027-01-18');
    expect(y2027["Valentine's Day"]).toBe('2027-02-14');
    expect(y2027["Presidents' Day"]).toBe('2027-02-15');
  });
});

describe('Calendar audit fixes (Jack, 2026-12-30 refs)', () => {
  it('grid is a raised rounded panel with no outline, lighter fill on the same bg palette', () => {
    expect(src).toContain("'--cal-main': '#171717'");
    expect(src).toContain("'--cal-bg': '#121212'");
    expect(src).toContain('overflow-hidden rounded-xl bg-[var(--cal-main)]');
    expect(src).not.toContain('rounded-xl border border-[#222222]');
    expect(src).toContain('sm:ml-3.5');
  });

  it('both New buttons have no divider', () => {
    expect(src).not.toContain('my-2 w-px');
    expect(src).toContain("variant === 'side' ? 'h-[30px] w-full' : 'h-[30px] w-[88px]'"); // both New 30px, top narrower
  });

  it('mini calendar: medium title, small arrows, dim outside month, no whole-week highlight', () => {
    expect(src).toContain('mt-[26px]');
    expect(src).toContain('text-[14px] font-medium text-white');
    expect(src).toContain('gap-2');
    expect(src).toContain('!h-5 !w-6');
    expect(src).toContain("text-[#555555]");
    expect(src).not.toContain('inSelWeek');
  });

  it('upcoming rows are 36px with 9px dots and 12px dates', () => {
    expect(src).toContain('flex h-9 w-full items-center gap-2.5');
    expect(src).toContain('h-[9px] w-[9px]');
    expect(src).toContain('text-[12px] tabular-nums text-[var(--cal-muted)]">{item.when}');
  });

  it('Settings pinned on screen; Calendars collapses and scrolls above it', () => {
    expect(src).toContain('calendarsOpen');
    expect(src).toContain('aria-expanded={calendarsOpen}');
    expect(src).toContain('shrink-0 border-t border-[#1F1F1F] bg-[var(--cal-sidebar)] px-3 py-2');
    expect(src).toContain('max-h-[46vh] space-y-3 overflow-y-auto');
    expect(src).toContain('[&>*]:shrink-0');
  });

  it('month weekday header band: dates/events lower, grid lines below header only', () => {
    expect(src).toContain('h-[47px] shrink-0 grid-cols-7');
    expect(src).toContain('px-3 pt-[24px] text-[13px] leading-none');
    expect(src).toContain('mb-[7px] px-2');
    expect(src).toContain('border-[var(--cal-grid)] px-1 pb-1 pt-3');
    expect(src).toContain('[&:nth-child(n+36)]:border-b-0');
    // Week header + all-day row carry no vertical lines through the weekday band.
    expect(src).not.toContain('gap-1 border-l border-[var(--cal-border)] pb-2 pt-3');
    expect(src).not.toContain('space-y-0.5 border-l');
  });

  it('header controls bordered; task status is an orange half-circle', () => {
    expect(src).toContain('rounded-full border border-[#2E2E2E] bg-[var(--cal-panel)] p-[3px]');
    expect(src).toContain('CircleHalf');
    expect(src).toContain("text-[#F59E0B]");
    expect(src).not.toContain('bg-[#F5A623]');
  });
});

describe('Calendar timezone consistency (workspace wall clock)', () => {
  it('grid position, grouping and labels share the workspace timezone', () => {
    const instant = new Date('2026-12-28T10:00:00.000Z'); // 2am in Los Angeles
    expect(zonedMinutes(instant, 'America/Los_Angeles')).toBe(120);
    expect(zonedKey(instant, 'America/Los_Angeles')).toBe('2026-12-28');
    expect(zonedKey(new Date('2027-01-01T04:00:00.000Z'), 'America/Los_Angeles')).toBe('2026-12-31');
    expect(src).toContain('zonedMinutes(s, configuredTimeZone)');
    expect(src).toContain('keyOfInstant(new Date(apt.startTime))');
  });

  it('editor wall time saves as the instant the label shows', () => {
    expect(wallTimeToInstant('2026-12-31', '10:00', 'America/Los_Angeles').toISOString())
      .toBe('2026-12-31T18:00:00.000Z');
    // DST: July is PDT (UTC-7).
    expect(wallTimeToInstant('2026-07-01', '10:00', 'America/Los_Angeles').toISOString())
      .toBe('2026-07-01T17:00:00.000Z');
    expect(src).toContain('wallTimeToInstant(form.date, form.time, configuredTimeZone)');
  });

  it('measured surfaces: #1B1B1B editor popover, #121212 task pane, 34px date circles', () => {
    expect(src).toContain('bg-[#1B1B1B]');
    expect(src).toContain('bg-[var(--cal-bg)] shadow-[0_24px_64px');
    expect(src).toContain('h-[34px] w-[34px]');
    expect(src).toContain('ml-[30px] mt-1');
  });
});
