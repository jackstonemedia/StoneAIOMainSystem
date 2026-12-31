import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CaretLeft as ChevronLeft, CaretRight as ChevronRight, CaretDown as ChevronDown,
  Plus, VideoCamera as Video, Clock, X, MapPin, Trash as Trash2, User, Check, Copy,
  Link as LinkIcon, Phone, CalendarBlank as CalendarDays, ListChecks as ListTodo,
  Gear as SettingsIcon, SidebarSimple as PanelLeft, Bell, Eye, Flag,
  ArrowSquareOut as ExternalLink, TextAlignLeft as AlignLeft, CalendarCheck, Users,
  ArrowsOutSimple as Maximize2, Question as CircleHelp, PlayCircle, CircleHalf,
} from '@phosphor-icons/react';
import { useToast } from '../../../components/ui/Toast';
import { apiClient, apiFetch } from '../../../lib/apiClient';
import { saveAppointment, deleteAppointment, mergeCalendarAppointments } from '../../../lib/appointments';
import type { Appointment } from '../../../types/business';
import { useWorkspaceConfig } from '../../../hooks/useWorkspaceConfig';

/**
 * Stone AIO Calendar — 1:1 with Jack's Macro screenshots (2026-12-30):
 * dark calendar sidebar (Calendar chevron + hide, dark +New split button,
 * mini month, Tasks / Assigned to me, Booking links, Upcoming events,
 * Calendars, Settings), header (prev/next pill, Today, Month Year chevron,
 * Day/Week/Month/Agenda segmented, dark +New split), month/week/day/agenda,
 * anchored create-event editor (Event/Task toggle), booking-link details,
 * task opened in a right pane. No top bar; the darker main sidebar with
 * Search is the shell's (base 1006d02) and is untouched here.
 *
 * Honest save rule (Jack approved): internal events always save to Stone
 * (/business/appointments — the server sends no external invite). External
 * invites are blocked until a real calendar is connected
 * (/api/business/calendar/sync-status): with a guest added and no calendar
 * connected, the editor says so plainly and the button reads
 * "Save internally" — no invite is ever claimed sent.
 * Holidays are computed US holidays, toggleable in Calendars.
 */

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const MONTHS_S = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const DAYS_S = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const DAYS_L = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const HOUR_H = 65; // measured: ref grid lines pitch 65px (233,298,363…)
const EVENT_BLUE = '#039BE5'; // measured ref dominant #039BE6
const HOLIDAY_GREEN = '#0B8043'; // measured ref dominant #0A8043

export type CalendarViewType = 'month' | 'week' | 'day' | 'agenda' | 'year';

const CATEGORIES: Record<string, { label: string }> = {
  meeting: { label: 'Meeting' },
  demo: { label: 'Product Demo' },
  video: { label: 'Virtual Meeting' },
  calls: { label: 'Call' },
  tasks: { label: 'Internal Sync' },
  consultation: { label: 'Consultation' },
};
const catOf = (t?: string) => CATEGORIES[t || 'meeting'] || CATEGORIES.meeting;

const CAL_VARS = {
  '--cal-bg': '#121212', '--cal-panel': '#171717', '--cal-sidebar': '#121212', '--cal-main': '#171717',
  '--cal-raised': '#1F1F1F', '--cal-hover': '#262626', '--cal-border': '#262626', '--cal-grid': '#262626',
  '--cal-text': '#FFFFFF', '--cal-sec': '#E8E8E8', '--cal-muted': '#A3A3A3',
} as React.CSSProperties;

const PAGE_CSS = `
.cal-root{color-scheme:dark}
.cal-root ::-webkit-scrollbar{width:10px;height:10px}
.cal-root ::-webkit-scrollbar-thumb{background:#2E2E2E;border-radius:8px;border:2px solid #121212}
.cal-root ::-webkit-scrollbar-track{background:transparent}
@keyframes cal-menu-in{from{opacity:0;transform:translateY(-4px) scale(.98)}to{opacity:1;transform:none}}
@keyframes cal-pop-in{from{opacity:0;transform:translateY(6px) scale(.99)}to{opacity:1;transform:none}}
.cal-menu{animation:cal-menu-in 120ms ease-out}
.cal-pop{animation:cal-pop-in 160ms ease-out}
.cal-hover{transition:background-color 100ms ease-out,color 100ms ease-out,border-color 100ms ease-out,opacity 100ms ease-out}
.cal-root input[type="date"]::-webkit-calendar-picker-indicator,
.cal-root input[type="time"]::-webkit-calendar-picker-indicator{filter:invert(.7);cursor:pointer}
.cal-root select option{background:#1F1F1F;color:#fff}
`;

function keyOf(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function parseKey(k: string) { const [y, m, d] = k.split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); }
function addDays(d: Date, n: number) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function startOfWeek(d: Date, weekStart: 0 | 1) {
  const x = new Date(d); x.setHours(0, 0, 0, 0);
  return addDays(x, -((x.getDay() - weekStart + 7) % 7));
}
function monthGrid(year: number, month: number, weekStart: 0 | 1) {
  const start = startOfWeek(new Date(year, month, 1), weekStart);
  return Array.from({ length: 42 }, (_, i) => {
    const date = addDays(start, i);
    return { date, dateStr: keyOf(date), day: date.getDate(), inMonth: date.getMonth() === month };
  });
}

/** Computed US holidays (deterministic; no external feed claimed). */
export function usHolidays(year: number): { dateStr: string; title: string }[] {
  const nth = (month: number, weekday: number, n: number) => {
    const d = new Date(year, month, 1);
    d.setDate(1 + ((weekday - d.getDay() + 7) % 7) + (n - 1) * 7);
    return d;
  };
  const last = (month: number, weekday: number) => {
    const d = new Date(year, month + 1, 0);
    d.setDate(d.getDate() - ((d.getDay() - weekday + 7) % 7));
    return d;
  };
  const fixed = (month: number, day: number, title: string) => ({ dateStr: keyOf(new Date(year, month, day)), title });
  return [
    fixed(0, 1, "New Year's Day"),
    { dateStr: keyOf(nth(0, 1, 3)), title: 'Martin Luther King Jr. Day' },
    fixed(1, 14, "Valentine's Day"),
    { dateStr: keyOf(nth(1, 1, 3)), title: 'Presidents\' Day' },
    { dateStr: keyOf(last(4, 1)), title: 'Memorial Day' },
    fixed(5, 19, 'Juneteenth'),
    fixed(6, 4, 'Independence Day'),
    { dateStr: keyOf(nth(8, 1, 1)), title: 'Labor Day' },
    fixed(9, 31, 'Halloween'),
    fixed(10, 11, 'Veterans Day'),
    { dateStr: keyOf(nth(10, 4, 4)), title: 'Thanksgiving Day' },
    fixed(11, 25, 'Christmas Day'),
    fixed(11, 31, "New Year's Eve"),
  ];
}

let configuredTimeZone: string | null = null;
function fmtTime(d: Date) {
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', ...(configuredTimeZone ? { timeZone: configuredTimeZone } : {}) });
}
/** 11am / 11:30am / 1pm — the screenshot style. */
function fmtShort(d: Date) {
  const parts = new Intl.DateTimeFormat([], {
    hour: 'numeric', minute: '2-digit', hour12: true,
    ...(configuredTimeZone ? { timeZone: configuredTimeZone } : {}),
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  const min = get('minute');
  return `${get('hour')}${min && min !== '00' ? `:${min}` : ''}${get('dayPeriod').toLowerCase()}`;
}
const fmtRangeShort = (s: Date, e: Date) => {
  const a = fmtShort(s); const b = fmtShort(e);
  const strip = (x: string) => x.replace(/(am|pm)$/, '');
  return a.slice(-2) === b.slice(-2) ? `${strip(a)} – ${b}` : `${a} – ${b}`;
};
const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12}${h >= 12 ? 'pm' : 'am'}`;

/**
 * Workspace-timezone wall clock. Labels (fmtShort) already render in the
 * configured timezone; grid position, day grouping, editor fields and save
 * must use the same wall clock or an event sits at 10am labelled 2am when
 * the browser timezone differs from the workspace timezone.
 */
export function zonedParts(d: Date, timeZone: string | null) {
  if (!timeZone) {
    return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), hour: d.getHours(), minute: d.getMinutes() };
  }
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(d);
  const get = (t: string) => Number(parts.find((x) => x.type === t)?.value || 0);
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour') % 24, minute: get('minute') };
}
export function zonedKey(d: Date, timeZone: string | null) {
  const z = zonedParts(d, timeZone);
  return `${z.year}-${String(z.month).padStart(2, '0')}-${String(z.day).padStart(2, '0')}`;
}
export function zonedMinutes(d: Date, timeZone: string | null) {
  const z = zonedParts(d, timeZone);
  return z.hour * 60 + z.minute;
}
/** Instant for a wall-clock date+time in the given timezone. */
export function wallTimeToInstant(dateStr: string, timeStr: string, timeZone: string | null): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [h, mi] = (timeStr || '00:00').split(':').map(Number);
  if (!timeZone) { const x = new Date(y, (m || 1) - 1, d || 1); x.setHours(h || 0, mi || 0, 0, 0); return x; }
  const target = Date.UTC(y, (m || 1) - 1, d || 1, h || 0, mi || 0);
  let guess = target;
  for (let i = 0; i < 3; i++) {
    const z = zonedParts(new Date(guess), timeZone);
    const asUtc = Date.UTC(z.year, z.month - 1, z.day, z.hour, z.minute);
    const next = guess + (target - asUtc);
    if (next === guess) break;
    guess = next;
  }
  return new Date(guess);
}
const keyOfInstant = (d: Date) => zonedKey(d, configuredTimeZone);

function isAllDay(apt: Appointment) {
  const s = new Date(apt.startTime); const e = new Date(apt.endTime || apt.startTime);
  return e.getTime() - s.getTime() >= 20 * 3600_000;
}

interface LayoutEv { apt: Appointment; top: number; height: number; left: number; width: number; z: number }
function layoutDay(events: Appointment[]): LayoutEv[] {
  const parsed = events.map((apt) => {
    const s = new Date(apt.startTime); const e = new Date(apt.endTime || apt.startTime);
    const sm = zonedMinutes(s, configuredTimeZone);
    let em = sm + Math.round((e.getTime() - s.getTime()) / 60000);
    if (em <= sm) em = sm + 15;
    em = Math.min(em, 1440);
    return { apt, sm, em, col: 0 };
  }).sort((a, b) => a.sm - b.sm || b.em - a.em);
  const out: LayoutEv[] = [];
  let cluster: typeof parsed = []; let clusterEnd = -1;
  const flush = () => {
    const cols: number[] = [];
    for (const ev of cluster) {
      let placed = false;
      for (let i = 0; i < cols.length; i++) if (cols[i] <= ev.sm) { ev.col = i; cols[i] = ev.em; placed = true; break; }
      if (!placed) { ev.col = cols.length; cols.push(ev.em); }
    }
    const total = Math.max(1, cols.length);
    for (const ev of cluster) out.push({
      apt: ev.apt, top: (ev.sm / 60) * HOUR_H,
      height: Math.max(20, ((ev.em - ev.sm) / 60) * HOUR_H - 4),
      left: (ev.col / total) * 100, width: 100 / total, z: 10 + ev.col,
    });
    cluster = []; clusterEnd = -1;
  };
  for (const ev of parsed) {
    if (cluster.length && ev.sm >= clusterEnd) flush();
    cluster.push(ev); clusterEnd = Math.max(clusterEnd, ev.em);
  }
  if (cluster.length) flush();
  return out;
}

interface CalSettings {
  showEvents: boolean; showTasks: boolean; showBooking: boolean; showHolidays: boolean;
  weekStart: 0 | 1; workStart: number; workEnd: number;
  notify: boolean; notifyLead: number;
}
const DEFAULT_SETTINGS: CalSettings = {
  showEvents: true, showTasks: true, showBooking: true, showHolidays: true,
  weekStart: 0, workStart: 8, workEnd: 18, notify: true, notifyLead: 30,
};
function loadSettings(): CalSettings {
  try { return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem('stone-calendar-settings') || '{}') }; }
  catch { return DEFAULT_SETTINGS; }
}

const EMPTY_FORM = {
  id: '', title: '', type: 'meeting', date: '', time: '10:00', duration: 30,
  contactId: '', contactName: '', contactEmail: '', contactPhone: '',
  location: '', meetingLink: '', description: '', status: 'confirmed',
};
type FormState = typeof EMPTY_FORM;

interface TaskRow {
  id: string; title: string; status: string; description?: string | null;
  dueDate?: string | null; priority?: string; assigneeId?: string | null;
  contact?: { firstName?: string; lastName?: string } | null;
}
interface BookingSource {
  id: string; kind: string; label?: string; slug?: string; enabled?: boolean;
  bookingTitle?: string | null; bookingDescription?: string | null;
  durations?: number[]; timezone?: string;
  hours?: { days: number[]; startHour: number; endHour: number };
  createTask?: boolean; taskDueHours?: number; isDefault?: boolean;
}

export default function CalendarSchedulePage() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: workspaceConfig } = useWorkspaceConfig();
  const configTimeZone = workspaceConfig?.timezone ?? null;
  if (configuredTimeZone !== configTimeZone) configuredTimeZone = configTimeZone;

  const [searchParams, setSearchParams] = useSearchParams();
  const paramView = searchParams.get('view') as CalendarViewType | null;
  const [currentDate, setCurrentDate] = useState<Date>(new Date());
  const [view, setView] = useState<CalendarViewType>(
    paramView && ['month', 'week', 'day', 'agenda'].includes(paramView) ? paramView : 'week',
  );
  useEffect(() => {
    const pv = searchParams.get('view') as CalendarViewType | null;
    if (pv && ['month', 'week', 'day', 'agenda'].includes(pv) && pv !== view) setView(pv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);
  const handleSetView = useCallback((next: CalendarViewType) => {
    setView(next);
    const p = new URLSearchParams(searchParams); p.set('view', next);
    setSearchParams(p, { replace: true });
  }, [searchParams, setSearchParams]);

  const [settings, setSettings] = useState<CalSettings>(loadSettings);
  const updateSettings = (patch: Partial<CalSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      try { localStorage.setItem('stone-calendar-settings', JSON.stringify(next)); } catch { /* private mode */ }
      return next;
    });
  };

  const [menu, setMenu] = useState<null | 'cal' | 'sideNew' | 'headNew' | 'picker'>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false); // mobile drawer
  const [sidebarHidden, setSidebarHidden] = useState(false); // desktop hide
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [calendarsOpen, setCalendarsOpen] = useState(true);
  const settingsRef = useRef<HTMLDivElement>(null);
  const [miniMonth, setMiniMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });

  const [editedEvents, setEditedEvents] = useState<Record<string, Appointment>>({});
  const [createdEvents, setCreatedEvents] = useState<Appointment[]>([]);
  const [deletedIds, setDeletedIds] = useState<string[]>([]);

  const [editorOpen, setEditorOpen] = useState(false);
  const [anchor, setAnchor] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [form, setForm] = useState<FormState>({ ...EMPTY_FORM, date: keyOf(new Date()) });
  const [initialForm, setInitialForm] = useState<string>('');
  // Once the workspace timezone loads, "today" is that timezone's today —
  // otherwise a browser in another timezone selects the wrong day and both
  // today and the selection render as white circles.
  const tzSyncedRef = useRef(false);
  useEffect(() => {
    if (!configTimeZone || tzSyncedRef.current) return;
    tzSyncedRef.current = true;
    const d = parseKey(zonedKey(new Date(), configTimeZone));
    setCurrentDate(d);
    setMiniMonth(new Date(d.getFullYear(), d.getMonth(), 1));
    setForm((prev) => (prev.id ? prev : { ...prev, date: keyOf(d) }));
  }, [configTimeZone]);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [contactSearch, setContactSearch] = useState('');
  const [contactDropOpen, setContactDropOpen] = useState(false);
  const [whenOpen, setWhenOpen] = useState(false); // date/time/type/status inputs, hidden until clock row clicked (ref editor is clean)

  const [creator, setCreator] = useState<null | 'booking' | 'task'>(null);
  const [bookingForm, setBookingForm] = useState({ label: '', title: '', description: '', duration: 30 });
  const [taskForm, setTaskForm] = useState({ title: '', date: keyOf(new Date()), priority: 'medium' });

  const [bookingDetail, setBookingDetail] = useState<BookingSource | null>(null);
  const [bookingEditing, setBookingEditing] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [openTask, setOpenTask] = useState<TaskRow | null>(null);

  // ── Data (live APIs) ──
  const { data: serverAppointments = [] } = useQuery<Appointment[]>({
    queryKey: ['appointments'],
    queryFn: async () => {
      try { const { data } = await apiClient.get('/business/appointments'); return Array.isArray(data) ? data : []; }
      catch { return []; }
    },
  });
  const { data: crmContacts = [] } = useQuery<any[]>({
    queryKey: ['crm', 'contacts-lookup'],
    queryFn: async () => {
      try { const { data } = await apiClient.get('/crm/contacts'); return data?.contacts || (Array.isArray(data) ? data : []); }
      catch { return []; }
    },
  });
  const { data: tasks = [] } = useQuery<TaskRow[]>({
    queryKey: ['tasks'],
    queryFn: () => apiFetch('/api/crm/tasks').then((r) => (r.ok ? r.json() : [])).catch(() => []),
  });
  const { data: captureData } = useQuery<{ sources: BookingSource[] }>({
    queryKey: ['capture', 'sources'],
    queryFn: () => apiFetch('/api/capture/sources').then((r) => (r.ok ? r.json() : { sources: [] })).catch(() => ({ sources: [] })),
  });
  const bookingLinks = (captureData?.sources || []).filter((s) => s.kind === 'booking');
  const { data: syncStatus, isLoading: syncLoading } = useQuery<any>({
    queryKey: ['calendar', 'sync-status'],
    queryFn: () => apiFetch('/api/business/calendar/sync-status').then((r) => (r.ok ? r.json() : null)).catch(() => null),
  });
  const calendarConnected = syncStatus?.calendarSyncConnected === true;

  const allEvents = useMemo(
    () => mergeCalendarAppointments(serverAppointments, createdEvents, editedEvents, deletedIds),
    [serverAppointments, createdEvents, editedEvents, deletedIds],
  );
  const filtered = useMemo(
    () => allEvents.filter((apt) => apt.status !== 'cancelled' && settings.showEvents),
    [allEvents, settings.showEvents],
  );
  const byDate = useMemo(() => {
    const map = new Map<string, Appointment[]>();
    for (const apt of filtered) {
      if (!apt.startTime) continue;
      const k = keyOfInstant(new Date(apt.startTime));
      map.set(k, [...(map.get(k) || []), apt]);
    }
    for (const list of map.values()) list.sort((a, b) => a.startTime.localeCompare(b.startTime));
    return map;
  }, [filtered]);

  const holidayByDate = useMemo(() => {
    const map = new Map<string, string[]>();
    if (!settings.showHolidays) return map;
    const y = currentDate.getFullYear();
    for (const yr of [y - 1, y, y + 1]) {
      for (const h of usHolidays(yr)) map.set(h.dateStr, [...(map.get(h.dateStr) || []), h.title]);
    }
    return map;
  }, [currentDate, settings.showHolidays]);

  const openTasks = useMemo(() => tasks.filter((t) => t.status !== 'completed'), [tasks]);
  const tasksByDate = useMemo(() => {
    const map = new Map<string, TaskRow[]>();
    if (!settings.showTasks) return map;
    for (const t of openTasks) {
      if (!t.dueDate) continue;
      const k = keyOfInstant(new Date(t.dueDate));
      map.set(k, [...(map.get(k) || []), t]);
    }
    return map;
  }, [openTasks, settings.showTasks]);

  const todayStr = keyOfInstant(new Date());
  const tomorrowStr = keyOf(addDays(parseKey(todayStr), 1));
  const upcoming = useMemo(() => {
    const now = Date.now();
    const items: { key: string; title: string; when: string; color: string; date: Date; apt?: Appointment }[] = [];
    for (const apt of filtered) {
      const s = new Date(apt.startTime);
      const sKey = keyOfInstant(s);
      if (s.getTime() < now && !(isAllDay(apt) && sKey === todayStr)) continue;
      const sDay = parseKey(sKey);
      items.push({
        key: apt.id, title: apt.title, date: sDay, apt, color: EVENT_BLUE,
        when: isAllDay(apt)
          ? `${sKey === todayStr ? 'Today' : sKey === tomorrowStr ? 'Tomorrow' : `${MONTHS_S[sDay.getMonth()]} ${sDay.getDate()}`}, all day`
          : `${sKey === todayStr ? 'Today' : sKey === tomorrowStr ? 'Tomorrow' : `${MONTHS_S[sDay.getMonth()]} ${sDay.getDate()}`}, ${fmtShort(s)}`,
      });
    }
    if (settings.showHolidays) {
      const y = new Date().getFullYear();
      for (const yr of [y, y + 1]) {
        for (const h of usHolidays(yr)) {
          if (h.dateStr < todayStr) continue;
          const d = parseKey(h.dateStr);
          items.push({
            key: `hol-${h.dateStr}-${h.title}`, title: h.title, date: d, color: HOLIDAY_GREEN,
            when: `${h.dateStr === todayStr ? 'Today' : h.dateStr === tomorrowStr ? 'Tomorrow' : `${MONTHS_S[d.getMonth()]} ${d.getDate()}`}, all day`,
          });
        }
      }
    }
    return items.sort((a, b) => (a.apt ? new Date(a.apt.startTime).getTime() : a.date.getTime()) - (b.apt ? new Date(b.apt.startTime).getTime() : b.date.getTime())).slice(0, 6);
  }, [filtered, settings.showHolidays, todayStr, tomorrowStr]);

  // ── Mutations ──
  const saveMutation = useMutation({
    mutationFn: (payload: any) => saveAppointment(payload),
    onSuccess: (saved: Appointment) => {
      if (form.id) {
        setEditedEvents((p) => ({ ...p, [saved.id]: saved }));
        setCreatedEvents((p) => p.map((a) => (a.id === saved.id ? saved : a)));
      } else setCreatedEvents((p) => [saved, ...p]);
      qc.invalidateQueries({ queryKey: ['appointments'] });
      const guestBlocked = Boolean(form.contactName) && !calendarConnected;
      toast('success', form.id ? 'Event updated' : 'Event saved',
        guestBlocked
          ? `"${saved.title}" saved internally in Stone. No invite was sent — external invites are blocked until a calendar is connected.`
          : `"${saved.title}" has been saved.`);
      setEditorOpen(false); setDiscardOpen(false);
    },
    onError: (err: any) => toast('error', 'Action failed', err?.response?.data?.error || err?.message),
  });
  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteAppointment(id),
    onSuccess: (id) => {
      setDeletedIds((p) => [...p, id]);
      setCreatedEvents((p) => p.filter((a) => a.id !== id));
      qc.invalidateQueries({ queryKey: ['appointments'] });
      toast('success', 'Event deleted', 'The event has been removed.');
      setDeleteOpen(false); setEditorOpen(false);
    },
    onError: (err: any) => toast('error', 'Delete failed', err?.response?.data?.error || err?.message),
  });
  const updateTask = useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Record<string, any> }) => {
      const r = await apiFetch(`/api/crm/tasks/${id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch),
      });
      if (!r.ok) throw new Error('Failed to update task');
      return r.json();
    },
    onSuccess: (saved: TaskRow) => {
      qc.invalidateQueries({ queryKey: ['tasks'] });
      setOpenTask((p) => (p && p.id === saved.id ? { ...p, ...saved } : p));
    },
    onError: (e: any) => toast('error', e.message || 'Failed to update task'),
  });
  const deleteTask = useMutation({
    mutationFn: async (id: string) => {
      const r = await apiFetch(`/api/crm/tasks/${id}`, { method: 'DELETE' });
      if (!r.ok) throw new Error('Failed to delete task');
      return id;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tasks'] });
      toast('success', 'Task deleted'); setOpenTask(null);
    },
    onError: (e: any) => toast('error', e.message || 'Failed to delete task'),
  });
  const createTask = useMutation({
    mutationFn: async () => {
      const r = await apiFetch('/api/crm/tasks', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: taskForm.title.trim(), dueDate: taskForm.date || undefined,
          priority: taskForm.priority, type: 'follow_up',
        }),
      });
      if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d.error || 'Failed to create task'); }
      return r.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tasks'] });
      toast('success', 'Task created'); setCreator(null);
      setTaskForm({ title: '', date: keyOf(new Date()), priority: 'medium' });
    },
    onError: (e: any) => toast('error', e.message || 'Failed to create task'),
  });
  const createBooking = useMutation({
    mutationFn: async () => {
      const r = await apiFetch('/api/capture/sources', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'booking',
          label: bookingForm.label.trim() || undefined,
          bookingTitle: bookingForm.title.trim() || undefined,
          bookingDescription: bookingForm.description.trim() || undefined,
          durations: [bookingForm.duration],
          timezone: workspaceConfig?.timezone || undefined,
          hours: workspaceConfig?.hours,
        }),
      });
      if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d.error || 'Failed to create booking link'); }
      return r.json();
    },
    onSuccess: (d: any) => {
      qc.invalidateQueries({ queryKey: ['capture', 'sources'] });
      const slug = d?.source?.slug;
      toast('success', 'Booking link created', slug ? `${window.location.origin}/book/${slug}` : undefined);
      setCreator(null); setBookingForm({ label: '', title: '', description: '', duration: 30 });
      if (d?.source) { setBookingDetail(d.source); setBookingEditing(false); }
    },
    onError: (e: any) => toast('error', 'Could not create booking link', e?.message),
  });
  const patchBooking = useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Record<string, any> }) => {
      const r = await apiFetch(`/api/capture/sources/${id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Failed to update booking link');
      return d.source as BookingSource;
    },
    onSuccess: (source) => {
      qc.invalidateQueries({ queryKey: ['capture', 'sources'] });
      setBookingDetail(source); setBookingEditing(false);
      toast('success', 'Booking link updated');
    },
    onError: (e: any) => toast('error', 'Could not update booking link', e?.message),
  });

  const copyText = async (text: string, label: string) => {
    try { await navigator.clipboard.writeText(text); toast('success', label, text); }
    catch { toast('error', 'Could not copy', text); }
  };
  const bookingUrl = (s: BookingSource) => `${window.location.origin}/book/${s.slug}`;

  // ── Navigation ──
  const year = currentDate.getFullYear(); const month = currentDate.getMonth();
  const step = (dir: 1 | -1) => {
    const d = new Date(currentDate);
    if (view === 'week') d.setDate(d.getDate() + 7 * dir);
    else if (view === 'day') d.setDate(d.getDate() + dir);
    else d.setMonth(d.getMonth() + dir);
    setCurrentDate(d);
  };
  const jumpToday = () => { const d = parseKey(keyOfInstant(new Date())); setCurrentDate(d); setMiniMonth(new Date(d.getFullYear(), d.getMonth(), 1)); };
  const goToDate = (d: Date) => { setCurrentDate(d); };

  const weekDays = useMemo(() => {
    const start = startOfWeek(currentDate, settings.weekStart);
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }, [currentDate, settings.weekStart]);
  const grid = useMemo(() => monthGrid(year, month, settings.weekStart), [year, month, settings.weekStart]);
  const weekdayOrder = useMemo(
    () => Array.from({ length: 7 }, (_, i) => DAYS_S[(settings.weekStart + i) % 7]),
    [settings.weekStart],
  );
  const title = `${MONTHS[month]} ${year}`;

  // ── Draft / editor ──
  const openEditor = (next: FormState, at?: { x: number; y: number }) => {
    setForm(next); setInitialForm(JSON.stringify(next));
    setContactSearch(next.contactName); setContactDropOpen(false); setWhenOpen(false);
    setAnchor(at || { x: window.innerWidth / 2 - 240, y: 110 });
    setDiscardOpen(false); setEditorOpen(true); setMenu(null);
  };
  const openDraft = (dateStr: string, timeStr: string, at: { x: number; y: number }, type = 'meeting', duration = 30) => {
    openEditor({
      ...EMPTY_FORM, date: dateStr, time: timeStr, duration, type,
      location: type === 'calls' ? 'Phone' : '',
    }, at);
  };
  const openEdit = (apt: Appointment, at: { x: number; y: number }) => {
    const s = new Date(apt.startTime); const e = new Date(apt.endTime || apt.startTime);
    const cn = apt.contact ? `${apt.contact.firstName || ''} ${apt.contact.lastName || ''}`.trim() : '';
    const loc = apt.location || '';
    const isLink = /^https?:\/\//.test(loc);
    openEditor({
      id: apt.id, title: apt.title, type: apt.type || 'meeting',
      date: keyOfInstant(s), time: `${String(zonedParts(s, configuredTimeZone).hour).padStart(2, '0')}:${String(zonedParts(s, configuredTimeZone).minute).padStart(2, '0')}`,
      duration: Math.max(15, Math.round((e.getTime() - s.getTime()) / 60000)),
      contactId: apt.contactId || '', contactName: cn,
      contactEmail: apt.contact?.email || '', contactPhone: apt.contact?.phone || '',
      location: isLink ? '' : loc, meetingLink: isLink ? loc : '',
      description: apt.description || '', status: apt.status || 'confirmed',
    }, at);
  };
  const requestCloseEditor = useCallback(() => {
    if (JSON.stringify(form) !== initialForm) setDiscardOpen(true);
    else setEditorOpen(false);
  }, [form, initialForm]);

  const draftApt: Appointment | null = useMemo(() => {
    if (!editorOpen || form.id || !form.date || !form.time) return null;
    const s = wallTimeToInstant(form.date, form.time, configuredTimeZone);
    const e = new Date(s.getTime() + form.duration * 60000);
    return {
      id: '__draft__', workspaceId: '', title: form.title.trim() || 'New event',
      description: form.description || null, type: form.type, location: form.location || null,
      contactId: form.contactId || null, startTime: s.toISOString(), endTime: e.toISOString(),
      status: 'confirmed', createdAt: '', updatedAt: '',
    } as Appointment;
  }, [editorOpen, form]);

  const hasGuest = Boolean(form.contactName);
  const inviteBlocked = hasGuest && !calendarConnected;

  const handleSave = () => {
    if (!form.title.trim() || !form.date || !form.time) {
      toast('warning', 'Missing required fields', 'Please enter a title, date, and start time.');
      return;
    }
    const s = wallTimeToInstant(form.date, form.time, configuredTimeZone);
    const e = new Date(s.getTime() + form.duration * 60000);
    saveMutation.mutate({
      id: form.id || undefined, title: form.title.trim(), type: form.type,
      location: form.location.trim() || form.meetingLink.trim(),
      contactId: form.contactId || undefined,
      startTime: s.toISOString(), endTime: e.toISOString(),
      description: form.description, status: form.status,
    });
  };

  const selectContact = (c: any) => {
    if (!c) {
      setForm((p) => ({ ...p, contactId: '', contactName: '', contactEmail: '', contactPhone: '' }));
      setContactSearch(''); setContactDropOpen(false); return;
    }
    const name = `${c.firstName || ''} ${c.lastName || ''}`.trim() || c.email || 'Contact';
    setForm((p) => ({
      ...p, contactId: c.id, contactName: name, contactEmail: c.email || '', contactPhone: c.phone || '',
      title: p.title || `Appointment with ${name}`,
    }));
    setContactSearch(name); setContactDropOpen(false);
  };

  // ── Keyboard: D/W/M/A/T/N, arrows, Esc ──
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
      if (e.key === 'Escape') {
        if (discardOpen) setDiscardOpen(false);
        else if (deleteOpen) setDeleteOpen(false);
        else if (editorOpen) requestCloseEditor();
        else if (bookingDetail) { setBookingDetail(null); setBookingEditing(false); }
        else if (manageOpen) setManageOpen(false);
        else if (openTask) setOpenTask(null);
        else if (creator) setCreator(null);
        else if (menu) setMenu(null);
        else if (sidebarOpen) setSidebarOpen(false);
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'd') handleSetView('day');
      else if (k === 'w') handleSetView('week');
      else if (k === 'm') handleSetView('month');
      else if (k === 'a') handleSetView('agenda');
      else if (k === 't') jumpToday();
      else if (k === 'n') openDraft(keyOf(currentDate), '10:00', { x: window.innerWidth / 2 - 240, y: 110 });
      else if (e.key === 'ArrowLeft') step(-1);
      else if (e.key === 'ArrowRight') step(1);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorOpen, creator, menu, discardOpen, deleteOpen, sidebarOpen, bookingDetail, manageOpen, openTask, requestCloseEditor, handleSetView, currentDate, view]);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('[data-cal-menu]')) setMenu(null);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [menu]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const weekScrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // On narrow screens the week grid scrolls sideways — start on the
    // selected day instead of Sunday.
    const el = weekScrollRef.current;
    if (!el || view !== 'week') return;
    const idx = weekDays.findIndex((d) => keyOf(d) === keyOf(currentDate));
    if (idx > 0) el.scrollLeft = Math.max(0, (idx * (720 / 7)) - 90);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);
  useEffect(() => {
    if (view === 'week' || view === 'day') {
      requestAnimationFrame(() => {
        if (scrollRef.current) scrollRef.current.scrollTop = Math.max(0, (settings.workStart - 1) * HOUR_H + 32); // ref: 8am line at y168
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  const [nowMin, setNowMin] = useState(() => zonedMinutes(new Date(), configuredTimeZone));
  useEffect(() => {
    const t = setInterval(() => setNowMin(zonedMinutes(new Date(), configuredTimeZone)), 60000);
    return () => clearInterval(t);
  }, []);

  const slotClick = (dateStr: string, e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-cal-event]')) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const mins = Math.max(0, Math.min(1425, Math.floor(((e.clientY - rect.top) / HOUR_H) * 60 / 15) * 15));
    const time = `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
    openDraft(dateStr, time, { x: e.clientX, y: e.clientY }, 'meeting', 15);
  };

  // ── Shared bits ──
  const darkPill = 'cal-hover inline-flex items-center justify-center gap-1.5 h-[30px] px-3.5 rounded-full border border-[#2E2E2E] text-[13px] font-medium text-[var(--cal-sec)] bg-[var(--cal-panel)] hover:bg-[var(--cal-hover)] hover:text-white';
  const iconBtn = 'cal-hover inline-flex items-center justify-center w-8 h-8 rounded-full text-[var(--cal-sec)] hover:bg-[var(--cal-hover)] hover:text-white';
  const menuCls = 'cal-menu absolute z-50 min-w-[230px] rounded-xl border border-[var(--cal-border)] bg-[var(--cal-raised)] p-1.5 shadow-[0_16px_48px_rgba(0,0,0,.55)]';
  const menuItem = 'cal-hover flex w-full items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-left text-[13px] text-[var(--cal-sec)] hover:bg-[var(--cal-hover)] hover:text-white';
  const fieldCls = 'w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-panel)] px-3 py-2 text-[14px] text-white placeholder:text-[var(--cal-muted)] outline-none focus:border-[#3A3A3A]';
  const sideLabel = 'text-[13px] font-medium text-white';

  const newMenuItems = (close: () => void) => (
    <>
      <button type="button" role="menuitem" className={menuItem}
        onClick={(e) => { close(); openDraft(keyOf(currentDate), '10:00', { x: Math.max(12, e.clientX - 500), y: 110 }); }}>
        <CalendarDays className="h-4 w-4" /> Event
      </button>
      <button type="button" role="menuitem" className={menuItem}
        onClick={(e) => { close(); setTaskForm((p) => ({ ...p, title: '', date: keyOf(currentDate) })); setAnchor({ x: Math.max(12, e.clientX - 500), y: 110 }); setCreator('task'); }}>
        <ListTodo className="h-4 w-4" /> Task
      </button>
      <button type="button" role="menuitem" className={menuItem}
        onClick={(e) => { close(); openDraft(keyOf(currentDate), '10:00', { x: Math.max(12, e.clientX - 500), y: 110 }, 'calls'); }}>
        <Phone className="h-4 w-4" /> Call
      </button>
      <button type="button" role="menuitem" className={menuItem}
        onClick={(e) => { close(); setAnchor({ x: Math.max(12, e.clientX - 500), y: 110 }); setCreator('booking'); }}>
        <LinkIcon className="h-4 w-4" /> Booking link
      </button>
    </>
  );

  /** Dark +New split button (sidebar full-width / header pill). */
  const newSplit = (variant: 'side' | 'head') => {
    const menuId = variant === 'side' ? 'sideNew' : 'headNew';
    return (
      <div className={`relative ${variant === 'side' ? 'w-full' : ''}`} data-cal-menu>
        <div className={`flex items-stretch overflow-hidden rounded-full border border-[#2E2E2E] bg-[var(--cal-panel)] ${variant === 'side' ? 'h-[30px] w-full' : 'h-[30px] w-[88px]'}`}>
          <button type="button" aria-label="New event"
            onClick={(e) => openDraft(keyOf(currentDate), '10:00', { x: variant === 'side' ? e.clientX + 24 : Math.max(12, e.clientX - 500), y: 110 })}
            className={`cal-hover flex items-center gap-1.5 text-[13px] font-medium text-white hover:bg-[var(--cal-hover)] ${variant === 'side' ? 'flex-1 px-4' : 'flex-1 px-3'}`}>
            <Plus className="h-4 w-4" /> New
          </button>
          <button type="button" aria-label="More new options" aria-haspopup="menu" aria-expanded={menu === menuId}
            onClick={() => setMenu(menu === menuId ? null : menuId)}
            className={`cal-hover flex items-center text-[var(--cal-muted)] hover:bg-[var(--cal-hover)] hover:text-white ${variant === 'side' ? 'px-3' : 'px-1.5'}`}>
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        </div>
        {menu === menuId && (
          <div className={`${menuCls} ${variant === 'side' ? 'left-0' : 'right-0'} top-[calc(100%+6px)]`} role="menu">
            {newMenuItems(() => setMenu(null))}
          </div>
        )}
      </div>
    );
  };

  const holidayBar = (dateStr: string, name: string, compact = false) => (
    <button key={`hol-${dateStr}-${name}`} type="button" data-cal-event
      onClick={(e) => { e.stopPropagation(); goToDate(parseKey(dateStr)); }}
      title={name}
      className={`flex h-[18px] w-full items-center truncate rounded-[4px] px-2 text-left text-[11px] font-semibold leading-none text-white`}
      style={{ backgroundColor: HOLIDAY_GREEN }}>
      <span className="min-w-0 truncate">{name}</span>
    </button>
  );

  /** Task status: orange half-circle (in progress), like the reference. */
  const taskStatusIcon = (status?: string, size = 'h-4 w-4') => (
    status === 'completed'
      ? <span className={`flex ${size} shrink-0 items-center justify-center rounded-full bg-emerald-400 text-black`}><Check className="h-2.5 w-2.5" weight="bold" /></span>
      : <CircleHalf weight="fill" aria-hidden className={`${size} shrink-0 text-[#F59E0B]`} />
  );

  const taskPill = (t: TaskRow) => (
    <button key={t.id} type="button" data-cal-event
      onClick={(e) => { e.stopPropagation(); setOpenTask(t); }}
      title={t.title}
      className="cal-hover flex w-full items-center gap-1.5 truncate rounded-full border border-[#333] bg-[var(--cal-panel)] h-[18px] px-2 text-left text-[11px] leading-none text-[var(--cal-sec)] hover:bg-[var(--cal-hover)] hover:text-white">
      {taskStatusIcon(t.status, 'h-3.5 w-3.5')}
      <span className="truncate">{t.title}</span>
      <Flag className="ml-auto h-3 w-3 shrink-0 text-[var(--cal-muted)]" />
    </button>
  );

  const positionedEvent = (lev: LayoutEv) => {
    const apt = lev.apt;
    const isDraft = apt.id === '__draft__';
    const s = new Date(apt.startTime); const e = new Date(apt.endTime || s);
    return (
      <div
        key={apt.id} data-cal-event
        onClick={(ev) => { ev.stopPropagation(); if (!isDraft) openEdit(apt, { x: ev.clientX, y: ev.clientY }); }}
        className={`absolute overflow-hidden rounded-[4px] px-2 py-[2px] ${isDraft ? 'border border-dashed border-white/80' : 'cal-hover cursor-pointer hover:brightness-110'}`}
        style={{
          top: lev.top, height: lev.height, left: `calc(${lev.left}% + 4px)`,
          width: `calc(${lev.width}% - 8px)`, zIndex: isDraft ? 40 : lev.z,
          backgroundColor: isDraft ? EVENT_BLUE : EVENT_BLUE,
          opacity: isDraft ? 0.85 : 1,
        }}
        title={`${apt.title} (${fmtRangeShort(s, e)})`}
      >
        <div className="truncate text-[12px] font-semibold leading-[13px] text-[#04263B]">{apt.title}</div>
        {lev.height >= 28 && (
          <div className="truncate text-[11px] leading-[12px] tabular-nums text-[#04263B]/70">{fmtRangeShort(s, e)}</div>
        )}
        {lev.height >= 64 && apt.location && (
          <div className="mt-0.5 flex items-center gap-1 truncate text-[12px] text-[#04263B]/70">
            <MapPin className="h-3 w-3 shrink-0" />{apt.location}
          </div>
        )}
      </div>
    );
  };

  const dayColumn = (date: Date) => {
    const dateStr = keyOf(date);
    const isToday = dateStr === todayStr;
    const dayEvents = (byDate.get(dateStr) || []).filter((a) => !isAllDay(a));
    if (draftApt && keyOfInstant(new Date(draftApt.startTime)) === dateStr) dayEvents.push(draftApt);
    return (
      <div
        key={dateStr}
        onClick={(e) => slotClick(dateStr, e)}
        className="relative cursor-pointer border-l border-[var(--cal-grid)] first:border-l-0"
        style={{ height: 24 * HOUR_H }}
        aria-label={`Create event on ${dateStr}`}
      >
        {isToday && (
          <div className="pointer-events-none absolute inset-x-0 z-30 flex items-center" style={{ top: (nowMin / 60) * HOUR_H }}>
            <span className="-ml-1 h-2 w-2 rounded-full bg-white" />
            <span className="h-px flex-1 bg-white/80" />
          </div>
        )}
        {layoutDay(dayEvents).map(positionedEvent)}
      </div>
    );
  };

  const hourGutter = (
    <div className="relative w-12 shrink-0 select-none" style={{ height: 24 * HOUR_H }}>
      {Array.from({ length: 24 }, (_, h) => h === 0 ? null : (
        <div key={h} className="absolute right-2.5 -translate-y-1/2 text-[12px] tabular-nums text-[var(--cal-muted)]" style={{ top: h * HOUR_H }}>
          {hourLabel(h)}
        </div>
      ))}
    </div>
  );
  const hourLines = (
    <div className="pointer-events-none absolute inset-0">
      {Array.from({ length: 24 }, (_, h) => (
        <div key={h} className="border-t border-[var(--cal-grid)]" style={{ height: HOUR_H }} />
      ))}
    </div>
  );

  /** All-day row: holidays (green), all-day events (blue), due tasks. */
  const allDayRow = (dates: Date[]) => {
    const any = dates.some((d) => {
      const k = keyOf(d);
      return (holidayByDate.get(k) || []).length > 0
        || (byDate.get(k) || []).some(isAllDay)
        || (tasksByDate.get(k) || []).length > 0;
    });
    if (!any) return null;
    return (
      <div className="flex shrink-0">
        <div className="w-12 shrink-0" />
        <div className={`grid flex-1 ${dates.length === 7 ? 'grid-cols-7' : 'grid-cols-1'}`}>
          {dates.map((d) => {
            const k = keyOf(d);
            return (
              <div key={k} className="min-w-0 space-y-0.5 overflow-hidden px-1 py-1">
                {(holidayByDate.get(k) || []).map((name) => holidayBar(k, name))}
                {(byDate.get(k) || []).filter(isAllDay).map((apt) => (
                  <button key={apt.id} type="button" data-cal-event
                    onClick={(e) => openEdit(apt, { x: e.clientX, y: e.clientY })}
                    className="cal-hover flex h-[18px] w-full items-center truncate rounded-[4px] px-2 text-left text-[11px] font-semibold leading-none text-[#04263B] hover:brightness-110"
                    style={{ backgroundColor: EVENT_BLUE }}>
                    <span className="min-w-0 truncate">{apt.title}</span>
                  </button>
                ))}
                {(tasksByDate.get(k) || []).slice(0, 2).map(taskPill)}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const miniCalendar = (base: Date, onPick: (d: Date) => void) => {
    const cells = monthGrid(base.getFullYear(), base.getMonth(), settings.weekStart);
    return (
      <div>
        <div className="grid grid-cols-7 text-center">
          {weekdayOrder.map((d, i) => (
            <span key={i} className="py-1 text-[11px] font-medium text-[var(--cal-muted)]">{d[0]}</span>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {cells.map((cell) => {
            const isToday = cell.dateStr === todayStr;
            const isSel = cell.dateStr === keyOf(currentDate);
            return (
              <button
                key={cell.dateStr} type="button" onClick={() => onPick(cell.date)}
                aria-label={cell.dateStr}
                className={`cal-hover relative mx-auto flex h-[26px] w-full max-w-[34px] items-center justify-center rounded-lg text-[13px] tabular-nums ${
                  isToday ? 'font-semibold text-white ring-1 ring-inset ring-white/80'
                    : isSel ? 'bg-[#3A3A3A] font-medium text-white'
                    : cell.inMonth ? 'text-[var(--cal-sec)] hover:bg-[var(--cal-hover)] hover:text-white'
                    : 'text-[#555555] hover:bg-[var(--cal-hover)] hover:text-[var(--cal-muted)]'
                }`}
              >
                {cell.day}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const toggleRow = (label: string, checked: boolean, onChange: (v: boolean) => void) => (
    <button type="button" onClick={() => onChange(!checked)} aria-pressed={checked}
      className="cal-hover flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] text-[var(--cal-sec)] hover:bg-[var(--cal-hover)] hover:text-white">
      <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${checked ? 'border-white bg-white text-black' : 'border-[#3A3A3A] text-transparent'}`}>
        <Check className="h-3 w-3" />
      </span>
      {label}
    </button>
  );

  const calendarCheckRow = (label: string, color: string, checked: boolean, onChange: (v: boolean) => void, sub?: string) => (
    <button type="button" onClick={() => onChange(!checked)} aria-pressed={checked}
      className="cal-hover flex w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left hover:bg-[var(--cal-hover)]">
      <span className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[4px] border ${checked ? 'border-white bg-white text-black' : 'border-[#3A3A3A] text-transparent'}`}>
        <Check className="h-3.5 w-3.5" weight="bold" />
      </span>
      <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ backgroundColor: color }} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] text-[var(--cal-sec)]">{label}</span>
        {sub && <span className="block truncate text-[12px] text-[var(--cal-muted)]">{sub}</span>}
      </span>
    </button>
  );

  const sidebar = (
    <aside className="flex h-full min-h-0 w-[256px] shrink-0 flex-col border-r border-[var(--ds-page-sidebar-border)] bg-[var(--cal-sidebar)]">
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pb-3 pt-3 [&>*]:shrink-0">
      {/* Calendar chevron + hide */}
      <div className="relative flex items-center justify-between" data-cal-menu>
        <button type="button" aria-haspopup="menu" aria-expanded={menu === 'cal'}
          onClick={() => setMenu(menu === 'cal' ? null : 'cal')}
          className="cal-hover flex h-8 items-center gap-1 rounded-lg px-1.5 text-[15px] font-semibold leading-none text-white hover:bg-[var(--cal-hover)]">
          Calendar <ChevronDown className="h-3.5 w-3.5 text-[var(--cal-muted)]" />
        </button>
        <button type="button" aria-label="Hide calendar sidebar"
          onClick={() => { setSidebarHidden(true); setSidebarOpen(false); }}
          className={iconBtn}>
          <PanelLeft className="h-4 w-4" />
        </button>
        {menu === 'cal' && (
          <div className={`${menuCls} left-0 top-[calc(100%+4px)]`} role="menu">
            <button type="button" role="menuitem" className={menuItem} onClick={() => setMenu(null)}>
              <CalendarDays className="h-4 w-4" /> Calendar
              <Check className="ml-auto h-4 w-4 text-white" />
            </button>
            <Link to="/crm/tasks" role="menuitem" className={menuItem} onClick={() => setMenu(null)}>
              <ListTodo className="h-4 w-4" /> Tasks
            </Link>
            <button type="button" role="menuitem" className={menuItem}
              onClick={() => { setMenu(null); setManageOpen(true); }}>
              <LinkIcon className="h-4 w-4" /> Booking links
            </button>
            <button type="button" role="menuitem" className={menuItem}
              onClick={() => { setMenu(null); setSettingsOpen(true); }}>
              <SettingsIcon className="h-4 w-4" /> Calendar settings
            </button>
          </div>
        )}
      </div>

      <div className="mt-2.5">{newSplit('side')}</div>

      {/* Tutorial row (ref: play circle + duration) */}
      <button type="button"
        onClick={() => toast('success', 'Calendar tutorial', 'No tutorial video is connected yet.')}
        className="cal-hover mt-1 flex h-[34px] w-full items-center gap-2.5 rounded-lg px-2 text-left hover:bg-[var(--cal-hover)]">
        <PlayCircle className="h-4 w-4 shrink-0 text-[var(--cal-sec)]" />
        <span className="flex-1 text-[14px] text-[var(--cal-sec)]">Watch tutorial</span>
        <span className="text-[12px] tabular-nums text-[var(--cal-muted)]">1:09</span>
      </button>

      {/* Mini month */}
      <div className="mb-1 mt-[26px] flex items-center justify-between pl-1">
        <button type="button" className="cal-hover flex items-center gap-1 rounded-md px-1 py-0.5 text-[14px] font-medium text-white hover:bg-[var(--cal-hover)]"
          onClick={() => { goToDate(miniMonth); handleSetView('month'); }}>
          {MONTHS[miniMonth.getMonth()]} {miniMonth.getFullYear()}
          <ChevronDown className="h-3 w-3 text-[var(--cal-muted)]" />
        </button>
        <span className="flex items-center gap-2">
          <button type="button" aria-label="Previous month" className={`${iconBtn} !h-5 !w-6`}
            onClick={() => setMiniMonth(new Date(miniMonth.getFullYear(), miniMonth.getMonth() - 1, 1))}>
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <button type="button" aria-label="Next month" className={`${iconBtn} !h-5 !w-6`}
            onClick={() => setMiniMonth(new Date(miniMonth.getFullYear(), miniMonth.getMonth() + 1, 1))}>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </span>
      </div>
      <div className="mt-1.5">{miniCalendar(miniMonth, (d) => { goToDate(d); setSidebarOpen(false); })}</div>

      {/* Tasks */}
      <div className="mt-[30px]">
        <div className="mb-1.5 flex items-center px-1 py-0.5">
          <span className={sideLabel}>Tasks</span>
          <span className="ml-auto flex items-center gap-1">
            <Link to="/crm/tasks" className="cal-hover rounded-md px-1.5 py-0.5 text-[13px] text-[var(--cal-muted)] hover:bg-[var(--cal-hover)] hover:text-white">
              Assigned to me
            </Link>
            <button type="button" aria-label="New task"
              onClick={(e) => { setAnchor({ x: e.clientX + 24, y: e.clientY }); setTaskForm((p) => ({ ...p, date: keyOf(currentDate) })); setCreator('task'); setSidebarOpen(false); }}
              className={`${iconBtn} !h-6 !w-6`}>
              <Plus className="h-4 w-4" />
            </button>
          </span>
        </div>
        {openTasks.length === 0 ? (
          <p className="px-1 py-1 text-[13px] text-[var(--cal-muted)]">No open tasks.</p>
        ) : openTasks.slice(0, 5).map((t) => {
          const due = t.dueDate ? parseKey(keyOfInstant(new Date(t.dueDate))) : null;
          const overdue = due && keyOf(due) < todayStr;
          return (
            <button key={t.id} type="button" onClick={() => { setOpenTask(t); setSidebarOpen(false); }}
              className="cal-hover flex w-full items-center gap-2 rounded-lg px-1.5 py-[5px] text-left hover:bg-[var(--cal-hover)]">
              {taskStatusIcon(t.status)}
              <span className="min-w-0 flex-1 truncate text-[13px] text-[var(--cal-sec)]">{t.title}</span>
              {due && (
                <span className={`flex shrink-0 items-center gap-0.5 text-[12px] tabular-nums ${overdue ? 'text-[#F08A4B]' : 'text-[var(--cal-muted)]'}`}>
                  <Flag className="h-3 w-3" />{DAYS_S[due.getDay()]}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Booking links */}
      {settings.showBooking && (
        <div className="mt-[30px]">
          <div className="mb-1.5 flex items-center justify-between px-1 py-0.5">
            <span className={sideLabel}>Booking links</span>
            <button type="button" aria-label="New booking link" className={`${iconBtn} !h-6 !w-6`}
              onClick={(e) => { setAnchor({ x: e.clientX + 24, y: e.clientY }); setCreator('booking'); setSidebarOpen(false); }}>
              <Plus className="h-4 w-4" />
            </button>
          </div>
          {bookingLinks.length === 0 ? (
            <p className="px-1 py-1 text-[13px] text-[var(--cal-muted)]">No booking links yet.</p>
          ) : bookingLinks.slice(0, 4).map((s) => (
            <button key={s.id} type="button"
              onClick={() => { setBookingDetail(s); setBookingEditing(false); setSidebarOpen(false); }}
              className="cal-hover flex w-full items-center gap-2.5 rounded-lg px-1.5 py-[5px] text-left hover:bg-[var(--cal-hover)]">
              <LinkIcon className="h-4 w-4 shrink-0 text-[var(--cal-muted)]" />
              <span className="min-w-0 flex-1 truncate text-[13px] text-[var(--cal-sec)]">
                {s.label || s.bookingTitle || 'Booking link'}
              </span>
              {s.enabled === false && <span className="shrink-0 text-[11px] text-[var(--cal-muted)]">Off</span>}
            </button>
          ))}
          <button type="button" onClick={() => { setManageOpen(true); setSidebarOpen(false); }}
            className="cal-hover flex w-full items-center gap-2.5 rounded-lg px-1.5 py-[5px] text-left hover:bg-[var(--cal-hover)]">
            <ExternalLink className="h-4 w-4 shrink-0 text-[var(--cal-muted)]" />
            <span className="text-[13px] text-[var(--cal-sec)]">Manage all booking links</span>
          </button>
        </div>
      )}

      {/* Upcoming events */}
      <div className="mt-[30px]">
        <div className="mb-1.5 flex items-center justify-between px-1 py-0.5">
          <span className={sideLabel}>Upcoming events</span>
          <button type="button" aria-label="New event"
            onClick={(e) => openDraft(todayStr, '10:00', { x: e.clientX + 24, y: e.clientY })}
            className={`${iconBtn} !h-6 !w-6`}>
            <CalendarCheck className="h-4 w-4" />
          </button>
        </div>
        {upcoming.length === 0 ? (
          <p className="px-1 py-1 text-[13px] text-[var(--cal-muted)]">Nothing coming up.</p>
        ) : upcoming.map((item) => (
          <button key={item.key} type="button"
            onClick={(e) => {
              goToDate(item.date);
              if (item.apt) openEdit(item.apt, { x: e.clientX + 24, y: e.clientY });
            }}
            className="cal-hover flex h-9 w-full items-center gap-2.5 rounded-lg px-1.5 text-left hover:bg-[var(--cal-hover)]">
            <span className="h-[9px] w-[9px] shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
            <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-white">{item.title}</span>
            <span className="shrink-0 text-[12px] tabular-nums text-[var(--cal-muted)]">{item.when}</span>
          </button>
        ))}
      </div>

      {/* Calendars */}
      <div className="mt-[30px]">
        <button type="button" aria-expanded={calendarsOpen} onClick={() => setCalendarsOpen(!calendarsOpen)}
          className="cal-hover mb-1.5 flex w-full items-center justify-between rounded-lg px-1 py-1 text-left hover:bg-[var(--cal-hover)]">
          <span className={sideLabel}>Calendars</span>
          <ChevronDown className={`h-3.5 w-3.5 text-[var(--cal-muted)] transition-transform duration-[120ms] ease-out ${calendarsOpen ? '' : '-rotate-90'}`} />
        </button>
        {calendarsOpen && (<>
        {calendarCheckRow('Stone calendar', EVENT_BLUE, settings.showEvents,
          (v) => updateSettings({ showEvents: v }))}
        {calendarCheckRow('Holidays in United States', HOLIDAY_GREEN, settings.showHolidays,
          (v) => updateSettings({ showHolidays: v }))}
        <p className="px-1.5 pt-1.5 text-[12px] leading-snug text-[var(--cal-muted)]">
          {syncLoading ? 'Checking external calendar…'
            : calendarConnected ? 'An external calendar is connected.'
            : 'No external calendar connected — invites blocked.'}
        </p>
        {!calendarConnected && !syncLoading && (
          <Link to="/settings?tab=outreach" className="cal-hover mt-0.5 inline-block px-1.5 text-[12px] font-medium text-white underline underline-offset-2">
            Connection settings
          </Link>
        )}
        </>)}
      </div>

      </div>
      {/* Settings — pinned footer, always on screen; Calendars scrolls above it */}
      <div ref={settingsRef} className="shrink-0 border-t border-[#1F1F1F] bg-[var(--cal-sidebar)] px-3 py-2">
        <button type="button" aria-expanded={settingsOpen}
          onClick={() => setSettingsOpen(!settingsOpen)}
          className="cal-hover flex w-full items-center gap-2.5 rounded-lg px-1.5 py-2 text-[14px] text-[var(--cal-sec)] hover:bg-[var(--cal-hover)] hover:text-white">
          <SettingsIcon className="h-4 w-4" /> Settings
        </button>
        {settingsOpen && (
          <div className="cal-menu mt-1 max-h-[46vh] space-y-3 overflow-y-auto px-1 pb-2">
            <div>
              <div className="mb-1 flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--cal-muted)]">
                <Eye className="h-3 w-3" /> Visibility
              </div>
              {toggleRow('Events', settings.showEvents, (v) => updateSettings({ showEvents: v }))}
              {toggleRow('Tasks', settings.showTasks, (v) => updateSettings({ showTasks: v }))}
              {toggleRow('Booking links', settings.showBooking, (v) => updateSettings({ showBooking: v }))}
              {toggleRow('Holidays', settings.showHolidays, (v) => updateSettings({ showHolidays: v }))}
            </div>
            <div>
              <div className="mb-1 px-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--cal-muted)]">Week starts on</div>
              <div className="flex gap-1 px-1">
                {([0, 1] as const).map((d) => (
                  <button key={d} type="button" aria-pressed={settings.weekStart === d}
                    onClick={() => updateSettings({ weekStart: d })}
                    className={`cal-hover h-7 flex-1 rounded-full text-[12px] font-medium ${settings.weekStart === d ? 'bg-white text-black' : 'bg-[var(--cal-raised)] text-[var(--cal-sec)] hover:bg-[var(--cal-hover)] hover:text-white'}`}>
                    {d === 0 ? 'Sunday' : 'Monday'}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="mb-1 px-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--cal-muted)]">Working hours</div>
              <div className="flex items-center gap-1.5 px-1">
                <select aria-label="Working hours start" value={settings.workStart}
                  onChange={(e) => updateSettings({ workStart: Number(e.target.value) })}
                  className="h-7 flex-1 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-panel)] px-1.5 text-[12px] text-white outline-none">
                  {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
                </select>
                <span className="text-[var(--cal-muted)]">–</span>
                <select aria-label="Working hours end" value={settings.workEnd}
                  onChange={(e) => updateSettings({ workEnd: Number(e.target.value) })}
                  className="h-7 flex-1 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-panel)] px-1.5 text-[12px] text-white outline-none">
                  {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
                </select>
              </div>
            </div>
            <div>
              <div className="mb-1 flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--cal-muted)]">
                <Bell className="h-3 w-3" /> Notifications
              </div>
              {toggleRow('Remind me before events', settings.notify, (v) => updateSettings({ notify: v }))}
              {settings.notify && (
                <select aria-label="Reminder lead time" value={settings.notifyLead}
                  onChange={(e) => updateSettings({ notifyLead: Number(e.target.value) })}
                  className="mx-1 h-7 w-[calc(100%-8px)] rounded-lg border border-[var(--cal-border)] bg-[var(--cal-panel)] px-1.5 text-[12px] text-white outline-none">
                  {[5, 10, 15, 30, 60].map((m) => <option key={m} value={m}>{m} minutes before</option>)}
                </select>
              )}
              <p className="px-2 pt-1 text-[11px] leading-snug text-[var(--cal-muted)]">
                Saved on this device. Stone does not send calendar reminders yet.
              </p>
            </div>
            <div>
              <div className="mb-1 px-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--cal-muted)]">Shortcuts</div>
              {[['D', 'Day'], ['W', 'Week'], ['M', 'Month'], ['A', 'Agenda'], ['T', 'Today'], ['N', 'New event'], ['← →', 'Previous / next'], ['Esc', 'Close']].map(([k, label]) => (
                <div key={k} className="flex items-center justify-between px-2 py-0.5 text-[12px] text-[var(--cal-sec)]">
                  <span>{label}</span>
                  <kbd className="rounded border border-[var(--cal-border)] bg-[var(--cal-raised)] px-1.5 py-0.5 font-sans text-[11px] text-white">{k}</kbd>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  );

  const viewOptions: { id: CalendarViewType; label: string }[] = [
    { id: 'day', label: 'Day' },
    { id: 'week', label: 'Week' },
    { id: 'month', label: 'Month' },
    { id: 'agenda', label: 'Agenda' },
  ];

  const header = (
    <header className="relative z-40 flex shrink-0 flex-wrap items-center gap-2 px-2 pb-[13px] pt-[11px] sm:pl-3.5 sm:pr-2">
      {(sidebarHidden || true) && (
        <button type="button" aria-label="Open calendar sidebar"
          onClick={() => { setSidebarHidden(false); setSidebarOpen(true); }}
          className={`${iconBtn} ${sidebarHidden ? '' : 'lg:hidden'}`}>
          <PanelLeft className="h-4 w-4" />
        </button>
      )}
      <div className="flex h-[30px] items-center overflow-hidden rounded-full border border-[#2E2E2E] bg-[var(--cal-panel)]">
        <button type="button" aria-label="Previous period" onClick={() => step(-1)}
          className="cal-hover flex h-full w-[30px] items-center justify-center text-[var(--cal-sec)] hover:bg-[var(--cal-hover)] hover:text-white">
          <ChevronLeft className="h-4 w-4" />
        </button>
        <button type="button" aria-label="Next period" onClick={() => step(1)}
          className="cal-hover flex h-full w-[30px] items-center justify-center text-[var(--cal-sec)] hover:bg-[var(--cal-hover)] hover:text-white">
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
      <button type="button" onClick={jumpToday} className={darkPill}>Today</button>

      <div className="relative" data-cal-menu>
        <button type="button" aria-haspopup="dialog" aria-expanded={menu === 'picker'}
          onClick={() => setMenu(menu === 'picker' ? null : 'picker')}
          className="cal-hover flex items-center gap-1.5 rounded-full px-2 py-1 text-left hover:bg-[var(--cal-hover)]">
          <span className="text-[20px] font-semibold leading-tight text-white">{title}</span>
          <ChevronDown className="h-4 w-4 text-[var(--cal-muted)]" />
        </button>
        {menu === 'picker' && (
          <div className={`${menuCls} left-0 top-[calc(100%+6px)] w-[272px] p-3`} role="dialog" aria-label="Pick a date">
            <div className="mb-1 flex items-center justify-between">
              <span className="text-[14px] font-medium text-white">{MONTHS[miniMonth.getMonth()]} {miniMonth.getFullYear()}</span>
              <span className="flex">
                <button type="button" aria-label="Previous month" className={`${iconBtn} !h-6 !w-6`}
                  onClick={() => setMiniMonth(new Date(miniMonth.getFullYear(), miniMonth.getMonth() - 1, 1))}><ChevronLeft className="h-3.5 w-3.5" /></button>
                <button type="button" aria-label="Next month" className={`${iconBtn} !h-6 !w-6`}
                  onClick={() => setMiniMonth(new Date(miniMonth.getFullYear(), miniMonth.getMonth() + 1, 1))}><ChevronRight className="h-3.5 w-3.5" /></button>
              </span>
            </div>
            {miniCalendar(miniMonth, (d) => { goToDate(d); setMenu(null); })}
            <button type="button" onClick={() => { jumpToday(); setMenu(null); }}
              className="cal-hover mt-2 w-full rounded-full bg-white py-1.5 text-[13px] font-semibold text-black hover:bg-white/90">
              Jump to today
            </button>
          </div>
        )}
      </div>

      <div className="ml-auto flex items-center gap-2">
        <div className="flex h-[30px] items-center rounded-full border border-[#2E2E2E] bg-[var(--cal-panel)] p-[3px]" role="tablist" aria-label="Calendar view">
          {viewOptions.map((v) => (
            <button key={v.id} type="button" role="tab" aria-selected={view === v.id}
              onClick={() => handleSetView(v.id)}
              className={`cal-hover h-6 rounded-full px-3 text-[13px] font-medium sm:px-3.5 ${view === v.id ? 'bg-[#333] text-white' : 'text-[var(--cal-sec)] hover:text-white'}`}>
              {v.label}
            </button>
          ))}
        </div>
        {newSplit('head')}
      </div>
    </header>
  );

  const weekView = (
    <div ref={weekScrollRef} className="flex min-h-0 flex-1 flex-col overflow-x-auto overflow-y-hidden">
      <div className="flex h-full min-w-[720px] flex-col">
        <div className="flex shrink-0">
          <div className="w-12 shrink-0" />
          <div className="grid flex-1 grid-cols-7">
            {weekDays.map((d) => {
              const isToday = keyOf(d) === todayStr;
              const isSel = keyOf(d) === keyOf(currentDate);
              return (
                <button key={keyOf(d)} type="button"
                  onClick={() => { goToDate(d); handleSetView('day'); }}
                  className="cal-hover flex flex-col items-center gap-1 pb-2 pt-3 hover:bg-white/[.03]"
                  aria-label={`Open ${DAYS_L[d.getDay()]} ${d.getDate()}`}>
                  <span className={`text-[13px] ${isToday || isSel ? 'font-semibold text-white' : 'text-[var(--cal-muted)]'}`}>
                    {DAYS_S[d.getDay()]}
                  </span>
                  <span className={`flex h-[34px] w-[34px] items-center justify-center rounded-full text-[20px] leading-none tabular-nums ${
                    isToday ? 'bg-white font-semibold text-black'
                      : isSel ? 'bg-[#333333] font-semibold text-white ring-1 ring-inset ring-white/25'
                      : 'font-medium text-[var(--cal-sec)]'}`}>
                    {d.getDate()}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        {allDayRow(weekDays)}
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
          <div className="flex">
            {hourGutter}
            <div className="relative grid flex-1 grid-cols-7">
              {hourLines}
              {weekDays.map((d) => dayColumn(d))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  const dayView = (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0">
        <div className="w-12 shrink-0" />
        <button type="button" onClick={() => handleSetView('week')}
          className="cal-hover flex flex-1 flex-col items-center gap-1 pb-2 pt-3 hover:bg-white/[.03]"
          aria-label="Back to week">
          <span className="text-[13px] font-semibold text-white">{DAYS_S[currentDate.getDay()]}</span>
          <span className={`flex h-[34px] w-[34px] items-center justify-center rounded-full text-[20px] leading-none tabular-nums ${
            'bg-white font-semibold text-black'}`}>
            {currentDate.getDate()}
          </span>
        </button>
      </div>
      {allDayRow([currentDate])}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex">
          {hourGutter}
          <div className="relative flex-1">
            {hourLines}
            {dayColumn(currentDate)}
          </div>
        </div>
      </div>
    </div>
  );

  const monthView = (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      {/* Weekday header: own 47px band — grid lines start below it, so
          dates/events sit 18-27px lower, matching the reference. */}
      <div className="sticky top-0 z-10 grid h-[47px] shrink-0 grid-cols-7 bg-[var(--cal-main)]" aria-hidden>
        {weekdayOrder.map((d, i) => (
          <div key={i} className="px-3 pt-[24px] text-[13px] leading-none text-[var(--cal-muted)]">{d}</div>
        ))}
      </div>
      <div className="grid flex-1 grid-cols-7" style={{ gridTemplateRows: 'repeat(6, minmax(104px, 1fr))' }}>
        {grid.map((cell) => {
          const dayEvents = [...(byDate.get(cell.dateStr) || [])];
          if (draftApt && keyOfInstant(new Date(draftApt.startTime)) === cell.dateStr) dayEvents.push(draftApt);
          const holidays = holidayByDate.get(cell.dateStr) || [];
          const dayTasks = tasksByDate.get(cell.dateStr) || [];
          const isToday = cell.dateStr === todayStr;
          const isSel = cell.dateStr === keyOf(currentDate);
          const timed = dayEvents.filter((a) => !isAllDay(a));
          const allDay = dayEvents.filter(isAllDay);
          const shown = holidays.length + allDay.length + timed.length + dayTasks.length;
          return (
            <div key={cell.dateStr}
              onClick={(e) => { if (!(e.target as HTMLElement).closest('[data-cal-event]')) { goToDate(cell.date); openDraft(cell.dateStr, '09:00', { x: e.clientX, y: e.clientY }, 'meeting', 30); } }}
              className="min-w-0 cursor-pointer overflow-hidden border-b border-l border-[var(--cal-grid)] px-1 pb-1 pt-3 [&:nth-child(7n+1)]:border-l-0 [&:nth-child(n+36)]:border-b-0"
              aria-label={`Create event on ${cell.dateStr}`}>
              <div className="mb-[7px] px-2">
                <span className={`inline-flex h-[20px] min-w-[20px] items-center justify-center rounded-full px-1 text-[13px] tabular-nums ${
                  isToday ? 'bg-white font-semibold text-black'
                    : isSel ? 'rounded-md bg-[#E8E8E8] font-semibold text-black'
                    : cell.inMonth ? 'text-[var(--cal-sec)]'
                    : 'text-[#6B6B6B]'
                }`}>
                  {cell.day}
                </span>
              </div>
              <div className="space-y-[3px]">
                {holidays.map((name) => holidayBar(cell.dateStr, name, true))}
                {allDay.map((apt) => (
                  <button key={apt.id} type="button" data-cal-event
                    onClick={(e) => { e.stopPropagation(); openEdit(apt, { x: e.clientX, y: e.clientY }); }}
                    className="cal-hover flex h-[18px] w-full items-center truncate rounded-[4px] px-2 text-left text-[11px] font-semibold leading-none text-[#04263B] hover:brightness-110"
                    style={{ backgroundColor: EVENT_BLUE }}>
                    <span className="min-w-0 truncate">{apt.title}</span>
                  </button>
                ))}
                {timed.slice(0, 3).map((apt) => (
                  <button key={apt.id} type="button" data-cal-event
                    onClick={(e) => { e.stopPropagation(); if (apt.id !== '__draft__') openEdit(apt, { x: e.clientX, y: e.clientY }); }}
                    className={`cal-hover flex w-full items-center gap-1.5 h-[18px] truncate rounded px-2 text-left text-[11px] leading-none hover:bg-white/[.06] ${apt.id === '__draft__' ? 'border border-dashed border-white/60' : ''}`}>
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: EVENT_BLUE }} />
                    <span className="truncate font-medium text-white">{apt.title}</span>
                    <span className="shrink-0 tabular-nums text-[var(--cal-muted)]">{fmtShort(new Date(apt.startTime))}</span>
                  </button>
                ))}
                {dayTasks.slice(0, 2).map(taskPill)}
                {shown > 6 && (
                  <button type="button" data-cal-event
                    onClick={(e) => { e.stopPropagation(); goToDate(cell.date); handleSetView('day'); }}
                    className="cal-hover px-1 text-[12px] font-medium text-[var(--cal-muted)] hover:text-white">
                    +{shown - 6} more
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  /** Agenda: 6 weeks from the 1st of the viewed month, empty ranges collapsed. */
  const agendaBlocks = useMemo(() => {
    const start = new Date(year, month, 1);
    type Item = { kind: 'event'; apt: Appointment } | { kind: 'holiday'; name: string } | { kind: 'task'; task: TaskRow };
    type Block = { from: Date; to: Date; items: Item[] };
    const blocks: Block[] = [];
    let emptyRun: Block | null = null;
    for (let i = 0; i < 62; i++) {
      const d = addDays(start, i);
      const k = keyOf(d);
      const items: Item[] = [
        ...(holidayByDate.get(k) || []).map((name) => ({ kind: 'holiday' as const, name })),
        ...(byDate.get(k) || []).map((apt) => ({ kind: 'event' as const, apt })),
        ...(tasksByDate.get(k) || []).map((task) => ({ kind: 'task' as const, task })),
      ];
      if (draftApt && keyOfInstant(new Date(draftApt.startTime)) === k) items.push({ kind: 'event', apt: draftApt });
      if (items.length === 0) {
        if (emptyRun) emptyRun.to = d;
        else { emptyRun = { from: d, to: d, items: [] }; blocks.push(emptyRun); }
      } else {
        emptyRun = null;
        blocks.push({ from: d, to: d, items });
      }
    }
    return blocks;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year, month, byDate, holidayByDate, tasksByDate, draftApt]);

  const agendaView = (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2 sm:px-6">
      {agendaBlocks.map((block) => {
        const d = block.from;
        const range = keyOf(block.from) !== keyOf(block.to);
        const heading = range
          ? `${DAYS_S[d.getDay()]}, ${MONTHS_S[d.getMonth()]} ${d.getDate()} – ${DAYS_S[block.to.getDay()]}, ${MONTHS_S[block.to.getMonth()]} ${block.to.getDate()}`
          : null;
        return (
          <section key={keyOf(d)} className="border-b border-[var(--cal-grid)] py-[18px]">
            {range ? (
              <h3 className="text-[14px] font-semibold text-white">{heading}</h3>
            ) : (
              <button type="button" onClick={() => { goToDate(d); handleSetView('day'); }}
                className="cal-hover rounded-lg px-1 py-0.5 text-left hover:bg-white/[.04]">
                <span className="block text-[14px] font-semibold leading-tight text-white">{DAYS_L[d.getDay()]}</span>
                <span className="block text-[14px] font-semibold leading-tight text-white">{MONTHS_S[d.getMonth()]} {d.getDate()}</span>
              </button>
            )}
            {block.items.length === 0 ? (
              <p className="mt-3 pl-[76px] text-[13px] text-[var(--cal-muted)]">No events</p>
            ) : (
              <div className="mt-3 space-y-2">
                {block.items.map((item, i) => {
                  if (item.kind === 'holiday') {
                    return (
                      <div key={`h-${i}`} className="flex items-start gap-3">
                        <span className="w-16 shrink-0 pt-2 text-[13px] text-[var(--cal-sec)]">All day</span>
                        <div className="w-full max-w-[720px] rounded-md px-3.5 py-[9px]" style={{ backgroundColor: HOLIDAY_GREEN }}>
                          <div className="text-[14px] font-semibold leading-5 text-white">{item.name}</div>
                          <div className="text-[12px] leading-4 text-white/85">{DAYS_S[d.getDay()]}, {MONTHS_S[d.getMonth()]} {d.getDate()}, all day</div>
                        </div>
                      </div>
                    );
                  }
                  if (item.kind === 'task') {
                    const t = item.task;
                    return (
                      <div key={t.id} className="flex items-start gap-3">
                        <span className="w-16 shrink-0 pt-2 text-[13px] text-[var(--cal-sec)]">Task</span>
                        <button type="button" onClick={() => setOpenTask(t)}
                          className="cal-hover flex w-full max-w-[720px] items-center gap-2.5 rounded-lg border border-[#333] bg-[var(--cal-panel)] px-3.5 py-[9px] text-left hover:bg-[var(--cal-hover)]">
                          {taskStatusIcon(item.task.status)}
                          <span className="min-w-0">
                            <span className="block truncate text-[14px] font-semibold leading-5 text-white">{t.title}</span>
                            <span className="block text-[12px] leading-4 capitalize text-[var(--cal-muted)]">{t.status.replace('_', ' ')} · {t.priority || 'medium'} priority</span>
                          </span>
                        </button>
                      </div>
                    );
                  }
                  const apt = item.apt;
                  const s = new Date(apt.startTime); const e = new Date(apt.endTime || s);
                  const allDay = isAllDay(apt);
                  return (
                    <div key={apt.id} className="flex items-start gap-3">
                      <span className="w-16 shrink-0 pt-2 text-[13px] tabular-nums text-[var(--cal-sec)]">
                        {allDay ? 'All day' : fmtShort(s)}
                      </span>
                      <button type="button" data-cal-event
                        onClick={(ev) => { if (apt.id !== '__draft__') openEdit(apt, { x: ev.clientX, y: ev.clientY }); }}
                        className={`cal-hover w-full max-w-[720px] rounded-md px-3.5 py-[9px] text-left hover:brightness-110 ${apt.id === '__draft__' ? 'border border-dashed border-white/70' : ''}`}
                        style={{ backgroundColor: EVENT_BLUE }}>
                        <span className="block truncate text-[14px] font-semibold leading-5 text-[#04263B]">{apt.title}</span>
                        <span className="block text-[12px] leading-4 tabular-nums text-[#04263B]/75">
                          {allDay
                            ? `${DAYS_S[d.getDay()]}, ${MONTHS_S[d.getMonth()]} ${d.getDate()}, all day`
                            : fmtRangeShort(s, e)}
                          {apt.location ? ` · ${apt.location}` : ''}
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );

  // ── Anchored popover shell ──
  const popStyle = (width = 480): React.CSSProperties => {
    if (typeof window !== 'undefined' && window.innerWidth < 640) {
      return { left: 8, right: 8, bottom: 8, width: 'auto' };
    }
    const left = anchor.x + 14 + width <= window.innerWidth - 12
      ? anchor.x + 14
      : Math.max(12, anchor.x - width - 14);
    const top = Math.max(12, Math.min(anchor.y - 24, window.innerHeight - 600));
    return { left, top: Math.max(12, top), width };
  };
  const popCls = 'cal-pop fixed z-[70] max-h-[calc(100dvh-24px)] overflow-y-auto rounded-2xl border border-[var(--cal-border)] bg-[#1B1B1B] shadow-[0_24px_64px_rgba(0,0,0,.6)]';

  const editorDate = form.date ? parseKey(form.date) : new Date();
  const editorStart = wallTimeToInstant(form.date || keyOf(editorDate), form.time || '10:00', configuredTimeZone);
  const editorEnd = new Date(editorStart.getTime() + form.duration * 60000);
  const tzLabel = configTimeZone
    ? `${configTimeZone.split('/').pop()?.replace('_', ' ')} (${new Intl.DateTimeFormat([], { timeZone: configTimeZone, timeZoneName: 'short' }).formatToParts(editorStart).find((p) => p.type === 'timeZoneName')?.value || configTimeZone})`
    : 'Local time';

  const rowIcon = 'mt-0.5 h-4 w-4 shrink-0 text-[var(--cal-muted)]';

  const editor = editorOpen && (
    <>
      <div className="fixed inset-0 z-[60]" onClick={requestCloseEditor} aria-hidden />
      <div className={popCls} style={popStyle(484)} role="dialog" aria-label={form.id ? 'Edit event' : 'Create event'}>
        <div className="px-5 pb-4 pt-2.5">
          <div className="flex items-center justify-between">
            <button type="button" aria-label="Expand editor"
              onClick={() => setAnchor({ x: window.innerWidth / 2 - 240, y: 80 })}
              className={`${iconBtn} !h-7 !w-7`}>
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
            <button type="button" aria-label="Close editor" onClick={requestCloseEditor}
              className={`${iconBtn} !h-7 !w-7`}>
              <X className="h-4 w-4" />
            </button>
          </div>

          <input autoFocus value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })}
            placeholder={form.type === 'calls' ? 'Call title' : 'Event title'} aria-label="Event title"
            className="ml-[30px] mt-1 w-[calc(100%-30px)] bg-transparent text-[24px] font-semibold leading-tight text-white outline-none placeholder:text-[var(--cal-muted)]" />

          {/* Event / Task toggle */}
          <div className="ml-[30px] mt-2.5 flex items-center gap-1.5">
            <span className="rounded-full bg-[#E8E8E8] px-3 py-[3px] text-[12px] font-semibold text-black">Event</span>
            <button type="button"
              onClick={() => {
                setTaskForm({ title: form.title, date: form.date || keyOf(new Date()), priority: 'medium' });
                setEditorOpen(false); setCreator('task');
              }}
              className="cal-hover rounded-full bg-[var(--cal-hover)] px-3 py-[3px] text-[12px] font-medium text-[var(--cal-sec)] hover:text-white">
              Task
            </button>
          </div>

          {inviteBlocked && (
            <div className="mt-4 rounded-xl border border-[#3A3A3A] bg-[var(--cal-panel)] px-3.5 py-3 text-[13px] leading-snug text-[var(--cal-sec)]" role="status">
              <span className="font-semibold text-white">External invites are blocked</span> until a calendar is
              connected. This event saves internally in Stone and {form.contactName} stays linked as a contact —
              no invite is sent.{' '}
              <Link to="/settings?tab=outreach" className="font-medium text-white underline underline-offset-2">Connection settings</Link>
            </div>
          )}

          <div className="mt-5 space-y-5">
            {/* When */}
            <div className="flex items-start gap-3.5">
              <Clock className={rowIcon} />
              <div className="min-w-0 flex-1">
                <button type="button" aria-expanded={whenOpen} aria-label="Edit date and time"
                  onClick={() => setWhenOpen(!whenOpen)} className="cal-hover block rounded-md text-left">
                  <span className="block text-[14px] font-semibold text-white">
                    {DAYS_S[editorDate.getDay()]}, {MONTHS_S[editorDate.getMonth()]} {editorDate.getDate()}, {fmtRangeShort(editorStart, editorEnd)}
                  </span>
                  <span className="block text-[12px] text-[var(--cal-muted)]">{tzLabel}, does not repeat</span>
                </button>
                {whenOpen && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <input type="date" value={form.date} aria-label="Event date"
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                    className="cal-hover h-8 rounded-full bg-[var(--cal-hover)] px-3 text-[13px] tabular-nums text-white outline-none" />
                  <input type="time" step={900} value={form.time} aria-label="Start time"
                    onChange={(e) => setForm({ ...form, time: e.target.value })}
                    className="cal-hover h-8 rounded-full bg-[var(--cal-hover)] px-3 text-[13px] tabular-nums text-white outline-none" />
                  <select value={form.duration} aria-label="Duration"
                    onChange={(e) => setForm({ ...form, duration: Number(e.target.value) })}
                    className="cal-hover h-8 rounded-full bg-[var(--cal-hover)] px-3 text-[13px] tabular-nums text-white outline-none">
                    {[15, 30, 45, 60, 90, 120, 180, 240, 480, 1440].map((d) => (
                      <option key={d} value={d}>{d < 60 ? `${d} min` : d === 1440 ? 'All day' : `${d / 60} hr${d > 60 ? 's' : ''}`}</option>
                    ))}
                  </select>
                  <select value={form.status} aria-label="Status"
                    onChange={(e) => setForm({ ...form, status: e.target.value })}
                    className="cal-hover h-8 rounded-full bg-[var(--cal-hover)] px-3 text-[13px] text-white outline-none">
                    <option value="confirmed">Confirmed</option>
                    <option value="tentative">Tentative</option>
                    <option value="completed">Completed</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                  <select value={form.type} aria-label="Event type"
                    onChange={(e) => setForm({ ...form, type: e.target.value })}
                    className="cal-hover h-8 rounded-full bg-[var(--cal-hover)] px-3 text-[13px] text-white outline-none">
                    {Object.entries(CATEGORIES).map(([value, c]) => <option key={value} value={value}>{c.label}</option>)}
                  </select>
                </div>
                )}
              </div>
            </div>

            {/* Description */}
            <div className="flex items-start gap-3.5">
              <AlignLeft className={rowIcon} />
              <textarea value={form.description} rows={form.description ? 3 : 1} aria-label="Description"
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Add description, @mention anything"
                className="min-w-0 flex-1 resize-none bg-transparent text-[14px] text-white outline-none placeholder:text-[var(--cal-muted)]" />
            </div>

            {/* Guests */}
            <div className="flex items-start gap-3.5">
              <Users className={rowIcon} />
              <div className="relative min-w-0 flex-1">
                {form.contactName ? (
                  <span className="flex items-center gap-2">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white text-[11px] font-semibold text-black">{form.contactName[0]}</span>
                    <span className="min-w-0 flex-1 truncate text-[14px] text-white">
                      {form.contactName}
                      {form.contactEmail ? <span className="text-[var(--cal-muted)]"> · {form.contactEmail}</span> : null}
                    </span>
                    <button type="button" aria-label="Remove guest" onClick={() => selectContact(null)}
                      className="cal-hover text-[var(--cal-muted)] hover:text-white">
                      <X className="h-4 w-4" />
                    </button>
                  </span>
                ) : (
                  <input value={contactSearch} aria-label="Add guests"
                    onFocus={() => setContactDropOpen(true)}
                    onChange={(e) => { setContactSearch(e.target.value); setContactDropOpen(true); }}
                    placeholder="Add guests"
                    className="w-full bg-transparent text-[14px] text-white outline-none placeholder:text-[var(--cal-muted)]" />
                )}
                {contactDropOpen && !form.contactName && (
                  <div className="cal-menu absolute inset-x-0 top-[calc(100%+6px)] z-10 max-h-52 overflow-y-auto rounded-xl border border-[var(--cal-border)] bg-[var(--cal-raised)] p-1.5 shadow-[0_16px_48px_rgba(0,0,0,.55)]">
                    {crmContacts
                      .filter((c: any) => `${c.firstName} ${c.lastName} ${c.email}`.toLowerCase().includes(contactSearch.toLowerCase()))
                      .slice(0, 8)
                      .map((c: any) => (
                        <button key={c.id} type="button" onClick={() => selectContact(c)} className={menuItem}>
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--cal-hover)] text-[11px] font-semibold text-white">{(c.firstName || c.email || '?')[0]}</span>
                          <span className="min-w-0 flex-1 truncate">{c.firstName} {c.lastName}</span>
                          <span className="truncate text-[12px] text-[var(--cal-muted)]">{c.email}</span>
                        </button>
                      ))}
                    {crmContacts.length === 0 && <p className="px-2.5 py-2 text-[13px] text-[var(--cal-muted)]">No contacts yet.</p>}
                    <p className="border-t border-[var(--cal-grid)] px-2.5 pb-1 pt-2 text-[12px] leading-snug text-[var(--cal-muted)]">
                      {calendarConnected
                        ? 'Guests link to the contact record.'
                        : 'External invites are blocked until a calendar is connected — guests link internally, no invite is sent.'}
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* Meeting link */}
            <div className="flex items-start gap-3.5">
              <Video className={rowIcon} />
              <div className="min-w-0 flex-1">
                <input value={form.meetingLink} aria-label="Meeting link"
                  onChange={(e) => setForm({ ...form, meetingLink: e.target.value })}
                  placeholder="Add meeting link"
                  className="w-full bg-transparent text-[14px] text-white outline-none placeholder:text-[var(--cal-muted)]" />
                {!form.meetingLink && (
                  <div className="text-[13px] text-[var(--cal-muted)]">Paste a Google Meet, Zoom, or other call link</div>
                )}
              </div>
            </div>

            {/* Location */}
            <div className="flex items-start gap-3.5">
              <MapPin className={rowIcon} />
              <input value={form.location} aria-label="Location"
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                placeholder="Add location"
                className="min-w-0 flex-1 bg-transparent text-[14px] text-white outline-none placeholder:text-[var(--cal-muted)]" />
            </div>

            {/* Calendar */}
            <div className="flex items-start gap-3.5">
              <CalendarDays className={rowIcon} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: EVENT_BLUE }} />
                  <span className="text-[14px] font-semibold text-white">Stone calendar</span>
                </div>
                <div className="mt-0.5 text-[13px] text-[var(--cal-muted)]">
                  {settings.notify ? `${settings.notifyLead} min before` : 'No reminder'}, busy, default visibility
                  {calendarConnected ? '' : ' · internal only'}
                </div>
              </div>
            </div>
          </div>

          <div className="mt-4 flex items-center gap-2">
            {form.id && (
              <button type="button" onClick={() => setDeleteOpen(true)}
                className="cal-hover mr-auto inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[14px] font-medium text-[#FCA5A5] hover:bg-[#FCA5A5]/10">
                <Trash2 className="h-4 w-4" /> Delete
              </button>
            )}
            <span className={form.id ? '' : 'ml-auto'} />
            <button type="button" onClick={requestCloseEditor}
              className="cal-hover inline-flex h-9 items-center rounded-full px-4 text-[14px] font-medium text-[var(--cal-sec)] hover:bg-[var(--cal-hover)] hover:text-white">
              Cancel
            </button>
            <button type="button" onClick={handleSave} disabled={saveMutation.isPending}
              className="cal-hover inline-flex h-9 items-center rounded-full bg-white px-5 text-[14px] font-semibold text-black hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-40">
              {saveMutation.isPending ? 'Saving…'
                : inviteBlocked ? 'Save internally'
                : form.id ? 'Save changes' : 'Create event'}
            </button>
          </div>
        </div>

        {discardOpen && (
          <div className="cal-pop absolute inset-0 z-10 flex items-center justify-center rounded-2xl bg-black/60 p-4" role="alertdialog" aria-label="Discard draft">
            <div className="w-full max-w-[320px] rounded-2xl border border-[var(--cal-border)] bg-[var(--cal-raised)] p-4 shadow-[0_24px_64px_rgba(0,0,0,.6)]">
              <p className="text-[14px] font-semibold text-white">Discard {form.id ? 'changes' : 'draft'}?</p>
              <p className="mt-1 text-[13px] leading-snug text-[var(--cal-muted)]">
                {form.id ? 'Your edits have not been saved.' : 'This draft has not been saved.'}
              </p>
              <div className="mt-4 flex justify-end gap-2">
                <button type="button" onClick={() => setDiscardOpen(false)} className={`${darkPill} !h-9`}>Keep editing</button>
                <button type="button" onClick={() => { setDiscardOpen(false); setEditorOpen(false); }}
                  className="cal-hover inline-flex h-9 items-center rounded-full bg-white px-4 text-[13px] font-semibold text-black hover:bg-white/90">
                  Discard
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );

  const creatorPop = creator && (
    <>
      <div className="fixed inset-0 z-[60]" onClick={() => setCreator(null)} aria-hidden />
      <div className={popCls} style={popStyle(480)} role="dialog" aria-label={creator === 'booking' ? 'New booking link' : 'New task'}>
        <div className="px-5 pb-5 pt-3">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-medium text-[var(--cal-muted)]">
              {creator === 'booking' ? 'Booking link' : 'Task'}
            </span>
            <button type="button" aria-label="Close" onClick={() => setCreator(null)} className={`${iconBtn} !h-7 !w-7`}>
              <X className="h-4 w-4" />
            </button>
          </div>
          {creator === 'booking' ? (
            <div className="mt-2 space-y-3">
              <input autoFocus value={bookingForm.label} aria-label="Booking link label" placeholder="Label (e.g. Free estimate)"
                onChange={(e) => setBookingForm({ ...bookingForm, label: e.target.value })}
                className="w-full bg-transparent text-[24px] font-semibold text-white outline-none placeholder:text-[var(--cal-muted)]" />
              <input value={bookingForm.title} aria-label="Booking page title" placeholder="Page title (e.g. Book a free estimate)"
                onChange={(e) => setBookingForm({ ...bookingForm, title: e.target.value })} className={fieldCls} />
              <textarea value={bookingForm.description} rows={2} aria-label="Booking page description"
                placeholder="What happens when someone books?"
                onChange={(e) => setBookingForm({ ...bookingForm, description: e.target.value })}
                className={`${fieldCls} resize-none`} />
              <div className="flex items-center gap-1.5">
                <span className="text-[13px] text-[var(--cal-muted)]">Duration</span>
                {[15, 30, 45, 60].map((d) => (
                  <button key={d} type="button" aria-pressed={bookingForm.duration === d}
                    onClick={() => setBookingForm({ ...bookingForm, duration: d })}
                    className={`cal-hover h-8 rounded-full px-3.5 text-[13px] tabular-nums ${bookingForm.duration === d ? 'bg-white font-semibold text-black' : 'bg-[var(--cal-hover)] text-[var(--cal-sec)] hover:text-white'}`}>
                    {d}m
                  </button>
                ))}
              </div>
              <p className="text-[13px] leading-snug text-[var(--cal-muted)]">
                Creates a public /book link using your workspace hours{configTimeZone ? ` (${configTimeZone.replace('_', ' ')})` : ''}. Nothing is sent to anyone.
              </p>
            </div>
          ) : (
            <div className="mt-2 space-y-3">
              <input autoFocus value={taskForm.title} aria-label="Task title" placeholder="Task title"
                onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })}
                className="w-full bg-transparent text-[24px] font-semibold text-white outline-none placeholder:text-[var(--cal-muted)]" />
              <div className="flex items-center gap-1.5">
                <span className="rounded-full bg-[var(--cal-hover)] px-3.5 py-1 text-[13px] font-medium text-[var(--cal-sec)]">Event</span>
                <span className="rounded-full bg-[#E8E8E8] px-3.5 py-1 text-[13px] font-semibold text-black">Task</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <label className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--cal-hover)] px-3">
                  <CalendarDays className="h-3.5 w-3.5 text-[var(--cal-muted)]" />
                  <input type="date" value={taskForm.date} aria-label="Task due date"
                    onChange={(e) => setTaskForm({ ...taskForm, date: e.target.value })}
                    className="bg-transparent text-[13px] tabular-nums text-white outline-none" />
                </label>
                <select value={taskForm.priority} aria-label="Task priority"
                  onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value })}
                  className="h-9 rounded-full bg-[var(--cal-hover)] px-3 text-[13px] text-white outline-none">
                  <option value="low">Low priority</option>
                  <option value="medium">Medium priority</option>
                  <option value="high">High priority</option>
                </select>
              </div>
            </div>
          )}
          <div className="mt-6 flex justify-end gap-2">
            <button type="button" onClick={() => setCreator(null)}
              className="cal-hover inline-flex h-10 items-center rounded-full px-4 text-[15px] font-medium text-[var(--cal-sec)] hover:bg-[var(--cal-hover)] hover:text-white">
              Cancel
            </button>
            {creator === 'booking' ? (
              <button type="button" disabled={createBooking.isPending} onClick={() => createBooking.mutate()}
                className="cal-hover inline-flex h-10 items-center rounded-full bg-white px-5 text-[15px] font-semibold text-black hover:bg-white/90 disabled:opacity-40">
                {createBooking.isPending ? 'Creating…' : 'Create link'}
              </button>
            ) : (
              <button type="button" disabled={createTask.isPending || !taskForm.title.trim()} onClick={() => createTask.mutate()}
                className="cal-hover inline-flex h-10 items-center rounded-full bg-white px-5 text-[15px] font-semibold text-black hover:bg-white/90 disabled:opacity-40">
                {createTask.isPending ? 'Creating…' : 'Create task'}
              </button>
            )}
          </div>
        </div>
      </div>
    </>
  );

  // ── Booking link details (centered modal) ──
  const hoursSummary = (s: BookingSource) => {
    if (!s.hours) return 'Working hours';
    const ds = [...s.hours.days].sort((a, b) => a - b);
    const contiguous = ds.length > 2 && ds.every((d, i) => i === 0 || d === ds[i - 1] + 1);
    const days = contiguous ? `${DAYS_S[ds[0]]}–${DAYS_S[ds[ds.length - 1]]}` : ds.map((d) => DAYS_S[d]).join(', ');
    return `${days} · ${hourLabel(s.hours.startHour)}–${hourLabel(s.hours.endHour)}`;
  };
  const detailField = (label: string, value: React.ReactNode) => (
    <div>
      <div className="text-[12px] text-[var(--cal-muted)]">{label}</div>
      <div className="mt-0.5 break-words text-[14px] font-medium text-white">{value}</div>
    </div>
  );

  const [editBooking, setEditBooking] = useState({ label: '', title: '', description: '', duration: 30, enabled: true });
  useEffect(() => {
    if (bookingDetail && bookingEditing) {
      setEditBooking({
        label: bookingDetail.label || '',
        title: bookingDetail.bookingTitle || '',
        description: bookingDetail.bookingDescription || '',
        duration: bookingDetail.durations?.[0] || 30,
        enabled: bookingDetail.enabled !== false,
      });
    }
  }, [bookingDetail, bookingEditing]);

  const bookingModal = bookingDetail && (
    <div className="fixed inset-0 z-[75] flex items-start justify-center bg-black/60 p-3 pt-6 backdrop-blur-[2px] sm:pt-[72px]"
      role="dialog" aria-label="Booking link details"
      onClick={() => { setBookingDetail(null); setBookingEditing(false); }}>
      <div className="cal-pop max-h-[calc(100dvh-96px)] w-full max-w-[672px] overflow-y-auto rounded-2xl border border-[var(--cal-border)] bg-[var(--cal-main)] shadow-[0_24px_64px_rgba(0,0,0,.6)]"
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-[var(--cal-grid)] px-5 py-3">
          <h2 className="text-[16px] font-semibold text-white">Booking link details</h2>
          <button type="button" aria-label="Close booking link details"
            onClick={() => { setBookingDetail(null); setBookingEditing(false); }} className={iconBtn}>
            <X className="h-4 w-4" />
          </button>
        </div>

        {!bookingEditing ? (
          <>
            <div className="space-y-5 px-5 py-5">
              <div className="flex items-start gap-3.5">
                <CalendarDays className={rowIcon} />
                <div className="min-w-0 flex-1 space-y-3">
                  {detailField('Title', bookingDetail.bookingTitle || bookingDetail.label || 'Booking link')}
                  {detailField('Description', bookingDetail.bookingDescription || 'No description')}
                  <div>
                    <div className="text-[12px] text-[var(--cal-muted)]">Link</div>
                    <div className="mt-0.5 flex items-start gap-2">
                      <span className="min-w-0 flex-1 break-all text-[13px] font-medium text-white">{bookingUrl(bookingDetail)}</span>
                      <button type="button" aria-label="Copy booking link"
                        onClick={() => copyText(bookingUrl(bookingDetail), 'Booking link copied')}
                        className={`${iconBtn} shrink-0`}>
                        <Copy className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-x-6 gap-y-4">
                    {detailField('Duration', (bookingDetail.durations?.length ? bookingDetail.durations : [30]).map((d) => `${d}m`).join(', '))}
                    {detailField('Status', bookingDetail.enabled === false ? 'Paused' : 'Active')}
                    {detailField('Meeting location', 'Internal Stone event')}
                    {detailField('Availability', `Working hours · ${hoursSummary(bookingDetail)}`)}
                    {detailField('Time zone', bookingDetail.timezone || configTimeZone || 'America/Los Angeles')}
                  </div>
                </div>
              </div>

              <div className="flex items-start gap-3.5">
                <CircleHelp className={rowIcon} />
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-semibold text-white">Questions</div>
                  <div className="mt-0.5 text-[13px] text-[var(--cal-sec)]">No custom questions</div>
                </div>
              </div>

              <div className="flex items-start gap-3.5">
                <CalendarDays className={rowIcon} />
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-semibold text-white">Booking rules</div>
                  <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-4">
                    {detailField('Time-slot interval', `${bookingDetail.durations?.[0] || 30} minutes`)}
                    {detailField('Follow-up task', bookingDetail.createTask === false
                      ? 'Off'
                      : `Created, due in ${bookingDetail.taskDueHours ?? 24} hours`)}
                    {detailField('Booked events', 'Saved internally in Stone')}
                    {detailField('External invites', calendarConnected ? 'Calendar connected' : 'Blocked until a calendar is connected')}
                  </div>
                </div>
              </div>
            </div>
            <div className="flex justify-end border-t border-[var(--cal-grid)] px-5 py-3">
              <button type="button" onClick={() => setBookingEditing(true)}
                className="cal-hover inline-flex h-9 items-center rounded-full bg-[var(--cal-hover)] px-4 text-[13px] font-medium text-white hover:bg-[#333]">
                Edit booking link
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="space-y-3 px-6 py-5">
              <label className="block">
                <span className="mb-1 block text-[13px] text-[var(--cal-muted)]">Label</span>
                <input value={editBooking.label} aria-label="Booking link label"
                  onChange={(e) => setEditBooking({ ...editBooking, label: e.target.value })} className={fieldCls} />
              </label>
              <label className="block">
                <span className="mb-1 block text-[13px] text-[var(--cal-muted)]">Page title</span>
                <input value={editBooking.title} aria-label="Booking page title"
                  onChange={(e) => setEditBooking({ ...editBooking, title: e.target.value })} className={fieldCls} />
              </label>
              <label className="block">
                <span className="mb-1 block text-[13px] text-[var(--cal-muted)]">Description</span>
                <textarea value={editBooking.description} rows={2} aria-label="Booking page description"
                  onChange={(e) => setEditBooking({ ...editBooking, description: e.target.value })}
                  className={`${fieldCls} resize-none`} />
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[13px] text-[var(--cal-muted)]">Duration</span>
                {[15, 30, 45, 60].map((d) => (
                  <button key={d} type="button" aria-pressed={editBooking.duration === d}
                    onClick={() => setEditBooking({ ...editBooking, duration: d })}
                    className={`cal-hover h-8 rounded-full px-3.5 text-[13px] tabular-nums ${editBooking.duration === d ? 'bg-white font-semibold text-black' : 'bg-[var(--cal-hover)] text-[var(--cal-sec)] hover:text-white'}`}>
                    {d}m
                  </button>
                ))}
                <button type="button" aria-pressed={editBooking.enabled}
                  onClick={() => setEditBooking({ ...editBooking, enabled: !editBooking.enabled })}
                  className={`cal-hover ml-auto h-8 rounded-full px-3.5 text-[13px] font-medium ${editBooking.enabled ? 'bg-white text-black' : 'bg-[var(--cal-hover)] text-[var(--cal-sec)]'}`}>
                  {editBooking.enabled ? 'Active' : 'Paused'}
                </button>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--cal-grid)] px-5 py-3">
              <button type="button" onClick={() => setBookingEditing(false)}
                className="cal-hover inline-flex h-10 items-center rounded-full px-4 text-[15px] font-medium text-[var(--cal-sec)] hover:bg-[var(--cal-hover)] hover:text-white">
                Cancel
              </button>
              <button type="button" disabled={patchBooking.isPending}
                onClick={() => patchBooking.mutate({
                  id: bookingDetail.id,
                  patch: {
                    label: editBooking.label.trim() || undefined,
                    bookingTitle: editBooking.title.trim(),
                    bookingDescription: editBooking.description.trim(),
                    durations: [editBooking.duration],
                    enabled: editBooking.enabled,
                  },
                })}
                className="cal-hover inline-flex h-10 items-center rounded-full bg-white px-5 text-[15px] font-semibold text-black hover:bg-white/90 disabled:opacity-40">
                {patchBooking.isPending ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );

  const manageModal = manageOpen && (
    <div className="fixed inset-0 z-[75] flex items-center justify-center bg-black/60 p-3 backdrop-blur-[2px]"
      role="dialog" aria-label="Manage booking links" onClick={() => setManageOpen(false)}>
      <div className="cal-pop max-h-[calc(100dvh-24px)] w-full max-w-[620px] overflow-y-auto rounded-2xl border border-[var(--cal-border)] bg-[var(--cal-main)] shadow-[0_24px_64px_rgba(0,0,0,.6)]"
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-[var(--cal-grid)] px-6 py-4">
          <h2 className="text-[18px] font-semibold text-white">Booking links</h2>
          <span className="flex items-center gap-1">
            <button type="button" aria-label="New booking link"
              onClick={(e) => { setManageOpen(false); setAnchor({ x: e.clientX - 500, y: 110 }); setCreator('booking'); }}
              className={iconBtn}><Plus className="h-4 w-4" /></button>
            <button type="button" aria-label="Close" onClick={() => setManageOpen(false)} className={iconBtn}>
              <X className="h-4 w-4" />
            </button>
          </span>
        </div>
        <div className="px-3 py-3">
          {bookingLinks.length === 0 ? (
            <p className="px-3 py-6 text-center text-[14px] text-[var(--cal-muted)]">No booking links yet. Use + to create one.</p>
          ) : bookingLinks.map((s) => (
            <div key={s.id} className="cal-hover flex items-center gap-3 rounded-xl px-3 py-3 hover:bg-white/[.04]">
              <LinkIcon className="h-4 w-4 shrink-0 text-[var(--cal-muted)]" />
              <button type="button" className="min-w-0 flex-1 text-left"
                onClick={() => { setManageOpen(false); setBookingDetail(s); setBookingEditing(false); }}>
                <span className="block truncate text-[15px] font-medium text-white">{s.label || s.bookingTitle || 'Booking link'}</span>
                <span className="block truncate text-[13px] text-[var(--cal-muted)]">
                  /book/{s.slug} · {(s.durations?.[0] || 30)}m · {s.enabled === false ? 'Paused' : 'Active'}
                </span>
              </button>
              <button type="button" aria-label={`Copy ${s.label || 'booking'} link`}
                onClick={() => copyText(bookingUrl(s), 'Booking link copied')} className={iconBtn}>
                <Copy className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );

  // ── Task opened (right pane) ──
  const taskPane = openTask && (
    <>
      <div className="fixed inset-0 z-[72] bg-black/40" onClick={() => setOpenTask(null)} aria-hidden />
      <aside className="cal-pop fixed inset-y-0 right-0 z-[73] flex w-[560px] max-w-full flex-col border-l border-[var(--cal-border)] bg-[var(--cal-bg)] shadow-[0_24px_64px_rgba(0,0,0,.6)]"
        role="dialog" aria-label={`Task: ${openTask.title}`}>
        <div className="flex items-center gap-2 border-b border-[var(--cal-grid)] px-4 py-3">
          <span className={`flex h-5 w-5 items-center justify-center rounded-[5px] border ${openTask.status === 'completed' ? 'border-emerald-400 bg-emerald-400 text-black' : 'border-[#3A3A3A] text-transparent'}`}>
            <Check className="h-3.5 w-3.5" weight="bold" />
          </span>
          <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-white">{openTask.title}</span>
          <Link to="/crm/tasks" className="cal-hover shrink-0 rounded-full px-2.5 py-1 text-[13px] text-[var(--cal-muted)] hover:bg-[var(--cal-hover)] hover:text-white">
            Open in Tasks
          </Link>
          <button type="button" aria-label="Close task" onClick={() => setOpenTask(null)} className={iconBtn}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
          <textarea value={openTask.title} aria-label="Task title" rows={1}
            onChange={(e) => setOpenTask({ ...openTask, title: e.target.value })}
            onBlur={(e) => { if (e.target.value.trim()) updateTask.mutate({ id: openTask.id, patch: { title: e.target.value.trim() } }); }}
            className="w-full resize-none bg-transparent text-[24px] font-semibold leading-tight text-white outline-none" />

          <div className="mt-4 flex flex-wrap items-center gap-1.5">
            <select value={openTask.status} aria-label="Task status"
              onChange={(e) => updateTask.mutate({ id: openTask.id, patch: { status: e.target.value } })}
              className="cal-hover h-[26px] rounded-full bg-[var(--cal-hover)] px-3 text-[12px] font-medium text-white outline-none">
              <option value="pending">To do</option>
              <option value="in_progress">In Progress</option>
              <option value="completed">Completed</option>
            </select>
            <select value={openTask.priority || 'medium'} aria-label="Task priority"
              onChange={(e) => updateTask.mutate({ id: openTask.id, patch: { priority: e.target.value } })}
              className="cal-hover h-[26px] rounded-full bg-[var(--cal-hover)] px-3 text-[12px] text-[var(--cal-sec)] outline-none">
              <option value="low">Low priority</option>
              <option value="medium">Medium priority</option>
              <option value="high">High priority</option>
            </select>
            <label className="inline-flex h-[26px] items-center gap-1.5 rounded-full bg-[var(--cal-hover)] px-3">
              <CalendarDays className="h-3.5 w-3.5 text-[var(--cal-muted)]" />
              <span className="text-[13px] text-[var(--cal-sec)]">Due</span>
              <input type="date" aria-label="Task due date"
                value={openTask.dueDate ? keyOfInstant(new Date(openTask.dueDate)) : ''}
                onChange={(e) => updateTask.mutate({ id: openTask.id, patch: { dueDate: e.target.value || null } })}
                className="bg-transparent text-[13px] tabular-nums text-white outline-none" />
            </label>
            <span className="inline-flex h-[26px] items-center gap-1.5 rounded-full bg-[var(--cal-hover)] px-3 text-[13px] text-[var(--cal-sec)]">
              <User className="h-3.5 w-3.5 text-[var(--cal-muted)]" />
              {openTask.assigneeId ? 'Assigned' : 'Unassigned'}
            </span>
            {openTask.contact && (
              <span className="inline-flex h-[26px] items-center rounded-full bg-[var(--cal-hover)] px-3 text-[12px] text-[var(--cal-sec)]">
                {`${openTask.contact.firstName || ''} ${openTask.contact.lastName || ''}`.trim()}
              </span>
            )}
          </div>

          <textarea value={openTask.description || ''} rows={3} aria-label="Task description"
            placeholder="Add a description…"
            onChange={(e) => setOpenTask({ ...openTask, description: e.target.value })}
            onBlur={(e) => updateTask.mutate({ id: openTask.id, patch: { description: e.target.value } })}
            className="mt-4 w-full resize-none bg-transparent text-[14px] leading-relaxed text-[var(--cal-sec)] outline-none placeholder:text-[var(--cal-muted)]" />

          <div className="mt-5 border-t border-[var(--cal-grid)] pt-4">
            <div className="text-[13px] font-medium text-[var(--cal-sec)]">Discussion</div>
            <p className="mt-1.5 text-[13px] leading-snug text-[var(--cal-muted)]">
              Task comments live in Tasks. Status, priority, due date, title, and description save from here.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 border-t border-[var(--cal-grid)] px-4 py-3">
          <button type="button" disabled={deleteTask.isPending}
            onClick={() => deleteTask.mutate(openTask.id)}
            className="cal-hover inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[14px] font-medium text-[#FCA5A5] hover:bg-[#FCA5A5]/10 disabled:opacity-40">
            <Trash2 className="h-4 w-4" /> Delete
          </button>
          <span className="ml-auto" />
          <button type="button"
            onClick={() => updateTask.mutate({
              id: openTask.id,
              patch: { status: openTask.status === 'completed' ? 'pending' : 'completed' },
            })}
            className="cal-hover inline-flex h-10 items-center rounded-full bg-white px-5 text-[15px] font-semibold text-black hover:bg-white/90">
            {openTask.status === 'completed' ? 'Reopen task' : 'Mark complete'}
          </button>
        </div>
      </aside>
    </>
  );

  return (
    <div className="cal-root flex h-full min-h-0 w-full bg-[var(--cal-bg)] text-white" style={CAL_VARS}>
      <style>{PAGE_CSS}</style>
      {!sidebarHidden && <div className="hidden lg:flex">{sidebar}</div>}
      {sidebarOpen && (
        <div className="fixed inset-0 z-[65] lg:hidden">
          <div className="absolute inset-0 bg-black/60" onClick={() => setSidebarOpen(false)} aria-hidden />
          <div className="cal-pop absolute inset-y-0 left-0 shadow-[0_24px_64px_rgba(0,0,0,.6)]">{sidebar}</div>
        </div>
      )}
      <main className="flex min-w-0 flex-1 flex-col bg-[var(--cal-bg)]">
        {header}
        <div className="mb-2 ml-2 mr-2 flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl bg-[var(--cal-main)] sm:ml-3.5">
          {view === 'week' && weekView}
          {view === 'day' && dayView}
          {view === 'month' && monthView}
          {view === 'agenda' && agendaView}
        </div>
      </main>
      {editor}
      {creatorPop}
      {bookingModal}
      {manageModal}
      {taskPane}
      {deleteOpen && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4" role="alertdialog" aria-label="Delete event">
          <div className="cal-pop w-full max-w-[340px] rounded-2xl border border-[var(--cal-border)] bg-[var(--cal-raised)] p-4 shadow-[0_24px_64px_rgba(0,0,0,.6)]">
            <p className="text-[15px] font-semibold text-white">Delete this event?</p>
            <p className="mt-1 text-[13px] text-[var(--cal-muted)]">“{form.title}” will be removed from the calendar.</p>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setDeleteOpen(false)} className={`${darkPill} !h-9`}>Cancel</button>
              <button type="button" disabled={deleteMutation.isPending}
                onClick={() => form.id && deleteMutation.mutate(form.id)}
                className="cal-hover inline-flex h-9 items-center rounded-full bg-[#E5484D] px-4 text-[13px] font-semibold text-white hover:bg-[#E5484D]/90 disabled:opacity-40">
                {deleteMutation.isPending ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
