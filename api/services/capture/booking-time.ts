/**
 * Booking time math — Phase 2 Slice 1.
 *
 * The old public booking computed its 9–5 grid in UTC, so a "9:00" slot was
 * 9am UTC no matter where the business is, weekends and past times were
 * bookable, and any duration (including negative) was accepted. Here the
 * grid is computed in the capture source's IANA timezone with its configured
 * days/hours, durations come from an allowlist, and past slots are excluded.
 *
 * No date library: offsets come from Intl (same approach as
 * business.service's dayBoundsInTimezone).
 */

export interface BookingHours {
  /** Days of week the business takes bookings, 0=Sunday … 6=Saturday. */
  days: number[];
  /** Local hour bookings start (0–23), in the source timezone. */
  startHour: number;
  /** Local hour bookings end (1–24); a slot must finish by this hour. */
  endHour: number;
}

export const DEFAULT_BOOKING_TIMEZONE = 'America/Los_Angeles';
export const DEFAULT_BOOKING_HOURS: BookingHours = { days: [1, 2, 3, 4, 5], startHour: 9, endHour: 17 };
export const DEFAULT_BOOKING_DURATIONS = [15, 30, 45, 60];

export function isValidTimezone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || !tz) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function parseBookingHours(json: string | null | undefined): BookingHours {
  try {
    const raw = JSON.parse(json || '{}');
    const days = Array.isArray(raw.days)
      ? [...new Set<number>(raw.days.filter((d: any): d is number => Number.isInteger(d) && d >= 0 && d <= 6))]
      : DEFAULT_BOOKING_HOURS.days;
    const startHour = Number.isInteger(raw.startHour) && raw.startHour >= 0 && raw.startHour <= 23
      ? raw.startHour : DEFAULT_BOOKING_HOURS.startHour;
    const endHour = Number.isInteger(raw.endHour) && raw.endHour > startHour && raw.endHour <= 24
      ? raw.endHour : DEFAULT_BOOKING_HOURS.endHour;
    return { days: days.length ? days : DEFAULT_BOOKING_HOURS.days, startHour, endHour };
  } catch {
    return { ...DEFAULT_BOOKING_HOURS };
  }
}

export function parseBookingDurations(json: string | null | undefined): number[] {
  try {
    const raw = JSON.parse(json || '[]');
    const durations = Array.isArray(raw)
      ? [...new Set<number>(raw.filter((d: any): d is number => Number.isInteger(d) && d >= 5 && d <= 480))].sort((a, b) => a - b)
      : [];
    return durations.length ? durations : [...DEFAULT_BOOKING_DURATIONS];
  } catch {
    return [...DEFAULT_BOOKING_DURATIONS];
  }
}

/** Offset (ms) of `tz` from UTC at instant `date`: local wall time = UTC + offset. */
export function tzOffsetMs(tz: string, date: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  // Intl can report hour "24" at midnight with hour12:false in some ICU
  // versions; normalize so Date.UTC doesn't roll into the next day wrongly.
  const hour = get('hour') % 24;
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), hour, get('minute'), get('second'));
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/**
 * The UTC instant of a local wall-clock time (`dateStr` YYYY-MM-DD + `timeStr`
 * HH:MM) in `tz`. One DST re-check: the offset at the guess can differ from
 * the offset at the answer across a transition.
 */
export function zonedTimeToUtc(tz: string, dateStr: string, timeStr: string): Date | null {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr || '');
  const tm = /^(\d{1,2}):(\d{2})$/.exec(timeStr || '');
  if (!dm || !tm) return null;
  const [, y, mo, d] = dm.map(Number) as unknown as number[];
  const hour = Number(tm[1]);
  const minute = Number(tm[2]);
  if (hour > 23 || minute > 59) return null;
  // Reject impossible calendar dates (2026-02-31 rolls over in Date.UTC).
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) return null;
  const guess = Date.UTC(y, mo - 1, d, hour, minute);
  const offset = tzOffsetMs(tz, new Date(guess));
  let utc = guess - offset;
  const offset2 = tzOffsetMs(tz, new Date(utc));
  if (offset2 !== offset) utc = guess - offset2;
  return new Date(utc);
}

/** Day of week (0=Sun) for a YYYY-MM-DD calendar date — timezone-independent. */
export function dayOfWeek(dateStr: string): number | null {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr || '');
  if (!dm) return null;
  const probe = new Date(Date.UTC(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3])));
  if (probe.getUTCMonth() !== Number(dm[2]) - 1 || probe.getUTCDate() !== Number(dm[3])) return null;
  return probe.getUTCDay();
}

export interface SlotGrid {
  /** "HH:MM" local start times still bookable. */
  slots: string[];
  /** Why the grid is empty, when it is a config/calendar reason (not "full"). */
  reason?: 'invalid_date' | 'closed_day' | 'past_date';
}

/**
 * Bookable start times for `dateStr` in `tz`: inside configured hours on a
 * configured day, finishing by endHour, not in the past (relative to `now`),
 * and not overlapping an existing appointment.
 */
export function computeSlots(opts: {
  dateStr: string;
  durationMinutes: number;
  timezone: string;
  hours: BookingHours;
  existing: { startTime: Date; endTime: Date }[];
  now?: Date;
}): SlotGrid {
  const { dateStr, durationMinutes, timezone, hours, existing } = opts;
  const now = opts.now ?? new Date();
  const dow = dayOfWeek(dateStr);
  if (dow === null) return { slots: [], reason: 'invalid_date' };
  if (!hours.days.includes(dow)) return { slots: [], reason: 'closed_day' };

  const slots: string[] = [];
  for (let mins = hours.startHour * 60; mins + durationMinutes <= hours.endHour * 60; mins += durationMinutes) {
    const timeStr = `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
    const slotStart = zonedTimeToUtc(timezone, dateStr, timeStr);
    if (!slotStart) continue;
    const slotEnd = new Date(slotStart.getTime() + durationMinutes * 60_000);
    if (slotStart.getTime() <= now.getTime()) continue; // past (or starting now)
    const conflict = existing.some(
      (a) => slotStart.getTime() < new Date(a.endTime).getTime() && slotEnd.getTime() > new Date(a.startTime).getTime(),
    );
    if (!conflict) slots.push(timeStr);
  }
  if (slots.length === 0) {
    const dayEnd = zonedTimeToUtc(timezone, dateStr, '23:59');
    if (dayEnd && dayEnd.getTime() <= now.getTime()) return { slots, reason: 'past_date' };
  }
  return { slots };
}

/** Validate a requested booking start against config; returns an error string or the UTC start. */
export function validateBookingStart(opts: {
  dateStr: string;
  timeStr: string;
  durationMinutes: number;
  timezone: string;
  hours: BookingHours;
  durations: number[];
  now?: Date;
}): { start: Date; end: Date } | { error: string; code: 'invalid' | 'past' | 'closed' | 'duration' } {
  const { dateStr, timeStr, durationMinutes, timezone, hours, durations } = opts;
  const now = opts.now ?? new Date();
  if (!durations.includes(durationMinutes)) {
    return { error: `Duration must be one of: ${durations.join(', ')} minutes.`, code: 'duration' };
  }
  const dow = dayOfWeek(dateStr);
  if (dow === null) return { error: 'A valid date (YYYY-MM-DD) is required.', code: 'invalid' };
  if (!hours.days.includes(dow)) return { error: 'Bookings are not taken on that day.', code: 'closed' };
  const start = zonedTimeToUtc(timezone, dateStr, timeStr);
  if (!start) return { error: 'A valid time (HH:MM) is required.', code: 'invalid' };
  const [h, m] = timeStr.split(':').map(Number);
  const startMins = h * 60 + m;
  if (startMins < hours.startHour * 60 || startMins + durationMinutes > hours.endHour * 60) {
    return { error: 'That time is outside booking hours.', code: 'closed' };
  }
  // Slots start on the duration grid from startHour (same grid computeSlots
  // offers) — an off-grid time was never offered and must not book.
  if ((startMins - hours.startHour * 60) % durationMinutes !== 0) {
    return { error: 'That time is not an available slot.', code: 'invalid' };
  }
  if (start.getTime() <= now.getTime()) return { error: 'That time has already passed.', code: 'past' };
  return { start, end: new Date(start.getTime() + durationMinutes * 60_000) };
}
