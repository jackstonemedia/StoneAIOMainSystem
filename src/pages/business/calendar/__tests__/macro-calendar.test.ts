import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = readFileSync(
  join(process.cwd(), 'src/pages/business/calendar/CalendarSchedulePage.tsx'),
  'utf8',
);

describe('Macro-standard Calendar (Jack 2026-12-30)', () => {
  it('page-local dark neutrals with fallbacks, no global CSS import', () => {
    for (const hex of ['#0E0E0E', '#121212', '#171717', '#1F1F1F', '#262626', '#FFFFFF', '#C7C7C7', '#818181']) {
      expect(src).toContain(hex);
    }
    expect(src).toContain('var(--cal-bg,#0E0E0E)');
    expect(src).not.toMatch(/from '.*\.css'/);
    expect(src.toLowerCase()).not.toContain('macro.so');
  });

  it('220px sidebar: mini-month, tasks, booking links, upcoming, collapsible settings', () => {
    expect(src).toContain('w-[220px]');
    for (const label of ['Tasks assigned', 'Booking links', 'Upcoming', 'Settings',
      'Visibility', 'Week starts on', 'Working hours', 'Notifications', 'Shortcuts']) {
      expect(src).toContain(label);
    }
    // today white chip in mini-month
    expect(src).toContain("bg-white font-semibold text-black");
  });

  it('header pills, title picker, view menu D/W/M, +New menu', () => {
    expect(src).toContain('Previous period');
    expect(src).toContain('>Today</button>');
    expect(src).toContain('Pick a date');
    for (const v of ["label: 'Day', key: 'D'", "label: 'Week', key: 'W'", "label: 'Month', key: 'M'", "label: 'Agenda'"]) {
      expect(src).toContain(v);
    }
    for (const item of ['Event', 'Call', 'Booking link', 'Task']) {
      expect(src).toContain(`> ${item}`);
    }
  });

  it('week grid ~78px hours, month 7-col muted out-days', () => {
    expect(src).toContain('const HOUR_H = 78');
    expect(src).toContain('grid-cols-7');
    expect(src).toContain('cell.inMonth');
  });

  it('measured behavior: slot click = 15-min draft, live chip, anchored editor, discard confirm', () => {
    expect(src).toContain('duration: 15');
    expect(src).toContain('__draft__');
    expect(src).toContain('Discard');
    expect(src).toContain('Keep editing');
    expect(src).toContain('popStyle');
    // editor fields
    for (const label of ['Event title', 'Add guests', 'Add location or meeting link', 'Add a description']) {
      expect(src).toContain(label);
    }
    expect(src).toContain('>Cancel</button>');
    expect(src).toContain("'Save'");
  });

  it('D/W/M shortcuts and motion timings (menu 120, popover 160, hover 100, ease-out)', () => {
    expect(src).toContain("k === 'd'");
    expect(src).toContain("k === 'w'");
    expect(src).toContain("k === 'm'");
    expect(src).toContain('cal-menu-in 120ms ease-out');
    expect(src).toContain('cal-pop-in 160ms ease-out');
    expect(src).toContain('100ms ease-out');
    expect(src).not.toMatch(/animation:[^;]*bounce|cubic-bezier\([^)]*1\.[0-9]/);
  });

  it('saving blocked honestly when no calendar connected', () => {
    expect(src).toContain('/api/business/calendar/sync-status');
    expect(src).toContain('calendarSyncConnected');
    expect(src).toContain('No calendar connected');
    expect(src).toContain('saving is blocked');
    expect(src).toContain('disabled={saveMutation.isPending || !calendarConnected}');
  });

  it('live APIs preserved: appointments, booking capture sources, tasks', () => {
    expect(src).toContain("apiClient.get('/business/appointments')");
    expect(src).toContain('saveAppointment');
    expect(src).toContain('deleteAppointment');
    expect(src).toContain('mergeCalendarAppointments');
    expect(src).toContain("'/api/capture/sources'");
    expect(src).toContain("kind: 'booking'");
    expect(src).toContain('/book/${');
    expect(src).toContain("'/api/crm/tasks'");
  });
});
