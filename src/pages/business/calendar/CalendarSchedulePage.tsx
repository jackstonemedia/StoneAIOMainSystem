import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft, ChevronRight, ChevronDown, Plus, Video, Clock, X, MapPin,
  Trash2, User, Check, Copy, Link as LinkIcon, Phone, CalendarDays,
  ListTodo, Settings as SettingsIcon, Search, PanelLeft, Bell, Eye,
} from 'lucide-react';
import { useToast } from '../../../components/ui/Toast';
import { apiClient, apiFetch } from '../../../lib/apiClient';
import { saveAppointment, deleteAppointment, mergeCalendarAppointments } from '../../../lib/appointments';
import type { Appointment } from '../../../types/business';
import { useWorkspaceConfig } from '../../../hooks/useWorkspaceConfig';

/**
 * Stone AIO Calendar — Macro-standard 1:1 surface (Jack, 2026-12-30).
 * Page-local dark neutrals only (no global CSS): #0E0E0E / #121212 /
 * #171717 / #1F1F1F, border #262626, text #FFF / #C7C7C7 / #818181,
 * white primary. Stone identity, copy and icons throughout; no Macro assets.
 *
 * Live functions preserved: appointments CRUD (/business/appointments,
 * honest save/delete via lib/appointments), booking links (capture
 * sources kind=booking -> /book/:slug), tasks (/crm/tasks), workspace
 * timezone. Measured behavior: clicking a slot creates a 15-minute draft
 * with a live chip + anchored editor popover; discarding a dirty draft
 * asks first; D/W/M switch views; saving an event is blocked with an
 * honest state when no calendar is connected (sync-status API).
 * Motion: menus 120ms, modal/popover 160ms, hover 100ms, ease-out, no bounce.
 */

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const MONTHS_S = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const DAYS_S = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const HOUR_H = 78; // ~78px hours (measured spec)

export type CalendarViewType = 'month' | 'week' | 'day' | 'agenda' | 'year';

const CATEGORIES: Record<string, { label: string; color: string }> = {
  demo: { label: 'Product Demo', color: '#7DD3FC' },
  meeting: { label: 'Strategy Session', color: '#C4B5FD' },
  video: { label: 'Virtual Meeting', color: '#6EE7B7' },
  calls: { label: 'Discovery Call', color: '#FCD34D' },
  tasks: { label: 'Internal Sync', color: '#F9A8D4' },
  consultation: { label: 'Consultation', color: '#FCA5A5' },
};
const catOf = (t?: string) => CATEGORIES[t || 'meeting'] || CATEGORIES.meeting;

const CAL_VARS = {
  '--cal-bg': '#0E0E0E', '--cal-panel': '#121212', '--cal-raised': '#171717',
  '--cal-hover': '#1F1F1F', '--cal-border': '#262626', '--cal-text': '#FFFFFF',
  '--cal-sec': '#C7C7C7', '--cal-muted': '#818181',
} as React.CSSProperties;

const PAGE_CSS = `
.cal-root{color-scheme:dark}
.cal-root ::-webkit-scrollbar{width:10px;height:10px}
.cal-root ::-webkit-scrollbar-thumb{background:#262626;border-radius:8px;border:2px solid #0E0E0E}
.cal-root ::-webkit-scrollbar-track{background:transparent}
@keyframes cal-menu-in{from{opacity:0;transform:translateY(-4px) scale(.98)}to{opacity:1;transform:none}}
@keyframes cal-pop-in{from{opacity:0;transform:translateY(6px) scale(.99)}to{opacity:1;transform:none}}
.cal-menu{animation:cal-menu-in 120ms ease-out}
.cal-pop{animation:cal-pop-in 160ms ease-out}
.cal-hover{transition:background-color 100ms ease-out,color 100ms ease-out,border-color 100ms ease-out,opacity 100ms ease-out}
.cal-root input[type="date"]::-webkit-calendar-picker-indicator,
.cal-root input[type="time"]::-webkit-calendar-picker-indicator{filter:invert(.7);cursor:pointer}
`;

function keyOf(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function parseKey(k: string) { const [y, m, d] = k.split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); }
function addDays(d: Date, n: number) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function startOfWeek(d: Date, weekStart: 0 | 1) {
  const x = new Date(d); x.setHours(0, 0, 0, 0);
  const diff = (x.getDay() - weekStart + 7) % 7;
  return addDays(x, -diff);
}
function monthGrid(year: number, month: number, weekStart: 0 | 1) {
  const first = new Date(year, month, 1);
  const start = startOfWeek(first, weekStart);
  return Array.from({ length: 42 }, (_, i) => {
    const date = addDays(start, i);
    return { date, dateStr: keyOf(date), day: date.getDate(), inMonth: date.getMonth() === month };
  });
}

let configuredTimeZone: string | null = null;
function fmtTime(d: Date) {
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', ...(configuredTimeZone ? { timeZone: configuredTimeZone } : {}) });
}
const fmtRange = (s: Date, e: Date) => `${fmtTime(s)} – ${fmtTime(e)}`;
const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h >= 12 ? 'PM' : 'AM'}`;

interface LayoutEv { apt: Appointment; top: number; height: number; left: number; width: number; z: number }
function layoutDay(events: Appointment[]): LayoutEv[] {
  const parsed = events.map((apt) => {
    const s = new Date(apt.startTime); const e = new Date(apt.endTime || apt.startTime);
    const sm = s.getHours() * 60 + s.getMinutes();
    let em = e.getHours() * 60 + e.getMinutes();
    if (em <= sm) em = sm + 15;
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
      height: Math.max(20, ((ev.em - ev.sm) / 60) * HOUR_H - 2),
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
  showEvents: boolean; showTasks: boolean; showBooking: boolean;
  weekStart: 0 | 1; workStart: number; workEnd: number;
  notify: boolean; notifyLead: number;
}
const DEFAULT_SETTINGS: CalSettings = {
  showEvents: true, showTasks: true, showBooking: true,
  weekStart: 1, workStart: 9, workEnd: 17, notify: true, notifyLead: 15,
};
function loadSettings(): CalSettings {
  try { return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem('stone-calendar-settings') || '{}') }; }
  catch { return DEFAULT_SETTINGS; }
}

const EMPTY_FORM = {
  id: '', title: '', type: 'meeting', date: '', time: '10:00', duration: 15,
  contactId: '', contactName: '', contactEmail: '', contactPhone: '',
  location: '', description: '', status: 'confirmed',
};
type FormState = typeof EMPTY_FORM;

interface TaskRow { id: string; title: string; status: string; dueDate?: string; dueTime?: string; priority?: string; assigneeId?: string | null }
interface BookingSource { id: string; kind: string; label?: string; slug?: string; enabled?: boolean; bookingTitle?: string | null; durations?: number[] }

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

  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [menu, setMenu] = useState<null | 'view' | 'new' | 'picker'>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [miniMonth, setMiniMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });

  const [editedEvents, setEditedEvents] = useState<Record<string, Appointment>>({});
  const [createdEvents, setCreatedEvents] = useState<Appointment[]>([]);
  const [deletedIds, setDeletedIds] = useState<string[]>([]);

  // Anchored editor popover + live draft
  const [editorOpen, setEditorOpen] = useState(false);
  const [anchor, setAnchor] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [form, setForm] = useState<FormState>({ ...EMPTY_FORM, date: keyOf(new Date()) });
  const [initialForm, setInitialForm] = useState<string>('');
  const [discardOpen, setDiscardOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [contactSearch, setContactSearch] = useState('');
  const [contactDropOpen, setContactDropOpen] = useState(false);

  // Booking-link + task creators (same popover shell)
  const [creator, setCreator] = useState<null | 'booking' | 'task'>(null);
  const [bookingForm, setBookingForm] = useState({ label: '', title: '', description: '', duration: 30 });
  const [taskForm, setTaskForm] = useState({ title: '', date: keyOf(new Date()), time: '', priority: 'medium' });

  // ── Data (live APIs preserved) ──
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
  const filtered = useMemo(() => allEvents.filter((apt) => {
    if (apt.status === 'cancelled') return false;
    if (!settings.showEvents) return false;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return [apt.title, apt.location, apt.description,
      `${apt.contact?.firstName || ''} ${apt.contact?.lastName || ''} ${apt.contact?.email || ''}`]
      .join(' ').toLowerCase().includes(q);
  }), [allEvents, searchQuery, settings.showEvents]);

  const byDate = useMemo(() => {
    const map = new Map<string, Appointment[]>();
    for (const apt of filtered) {
      if (!apt.startTime) continue;
      const k = keyOf(new Date(apt.startTime));
      map.set(k, [...(map.get(k) || []), apt]);
    }
    for (const list of map.values()) list.sort((a, b) => a.startTime.localeCompare(b.startTime));
    return map;
  }, [filtered]);

  const openTasks = useMemo(() => tasks.filter((t) => t.status !== 'completed'), [tasks]);
  const tasksByDate = useMemo(() => {
    const map = new Map<string, TaskRow[]>();
    if (!settings.showTasks) return map;
    for (const t of openTasks) {
      if (!t.dueDate) continue;
      const k = keyOf(new Date(t.dueDate));
      map.set(k, [...(map.get(k) || []), t]);
    }
    return map;
  }, [openTasks, settings.showTasks]);

  const upcoming = useMemo(() => {
    const now = Date.now();
    return filtered.filter((a) => new Date(a.startTime).getTime() >= now)
      .sort((a, b) => a.startTime.localeCompare(b.startTime)).slice(0, 5);
  }, [filtered]);

  // ── Mutations ──
  const saveMutation = useMutation({
    mutationFn: (payload: any) => saveAppointment(payload),
    onSuccess: (saved: Appointment) => {
      if (form.id) {
        setEditedEvents((p) => ({ ...p, [saved.id]: saved }));
        setCreatedEvents((p) => p.map((a) => (a.id === saved.id ? saved : a)));
      } else setCreatedEvents((p) => [saved, ...p]);
      qc.invalidateQueries({ queryKey: ['appointments'] });
      toast('success', form.id ? 'Event updated' : 'Event saved', `"${saved.title}" has been saved.`);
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
  const taskToggle = useMutation({
    mutationFn: async (t: TaskRow) => {
      const r = await apiFetch(`/api/crm/tasks/${t.id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: t.status === 'completed' ? 'pending' : 'completed' }),
      });
      if (!r.ok) throw new Error('Failed to update task');
      return r.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tasks'] }),
    onError: (e: any) => toast('error', e.message || 'Failed to update task'),
  });
  const createTask = useMutation({
    mutationFn: async () => {
      const r = await apiFetch('/api/crm/tasks', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: taskForm.title.trim(), dueDate: taskForm.date || undefined,
          dueTime: taskForm.time || undefined, priority: taskForm.priority, type: 'follow_up',
        }),
      });
      if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d.error || 'Failed to create task'); }
      return r.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tasks'] });
      toast('success', 'Task created'); setCreator(null);
      setTaskForm({ title: '', date: keyOf(new Date()), time: '', priority: 'medium' });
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
    },
    onError: (e: any) => toast('error', 'Could not create booking link', e?.message),
  });

  const copyText = async (text: string, label: string) => {
    try { await navigator.clipboard.writeText(text); toast('success', label, text); }
    catch { toast('error', 'Could not copy', text); }
  };
  const copyBookingLink = async (source?: BookingSource) => {
    if (source?.slug) return copyText(`${window.location.origin}/book/${source.slug}`, 'Booking link copied');
    try {
      const { data } = await apiClient.get('/workspaces');
      const current = (data as any[]).find((w) => w.isCurrent) ?? (data as any[])[0];
      if (!current?.id) throw new Error('No workspace found');
      await copyText(`${window.location.origin}/book/${current.id}`, 'Booking link copied');
    } catch { toast('error', 'Could not copy booking link', 'Your workspace could not be loaded. Try again.'); }
  };

  // ── Navigation ──
  const year = currentDate.getFullYear(); const month = currentDate.getMonth();
  const todayStr = keyOf(new Date());
  const step = (dir: 1 | -1) => {
    const d = new Date(currentDate);
    if (view === 'month') d.setMonth(d.getMonth() + dir);
    else if (view === 'week') d.setDate(d.getDate() + 7 * dir);
    else if (view === 'day') d.setDate(d.getDate() + dir);
    else d.setMonth(d.getMonth() + dir);
    setCurrentDate(d);
    setMiniMonth(new Date(d.getFullYear(), d.getMonth(), 1));
  };
  const jumpToday = () => { const d = new Date(); setCurrentDate(d); setMiniMonth(new Date(d.getFullYear(), d.getMonth(), 1)); };
  const goToDate = (d: Date) => { setCurrentDate(d); setMiniMonth(new Date(d.getFullYear(), d.getMonth(), 1)); };

  const weekDays = useMemo(() => {
    const start = startOfWeek(currentDate, settings.weekStart);
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }, [currentDate, settings.weekStart]);
  const grid = useMemo(() => monthGrid(year, month, settings.weekStart), [year, month, settings.weekStart]);
  const weekdayOrder = useMemo(
    () => Array.from({ length: 7 }, (_, i) => DAYS_S[(settings.weekStart + i) % 7]),
    [settings.weekStart],
  );

  const title = view === 'day'
    ? `${MONTHS[month]} ${currentDate.getDate()}, ${year}`
    : `${MONTHS[month]} ${year}`;

  // ── Draft / editor ──
  const openEditor = (next: FormState, at?: { x: number; y: number }) => {
    setForm(next); setInitialForm(JSON.stringify(next));
    setContactSearch(next.contactName); setContactDropOpen(false);
    setAnchor(at || { x: window.innerWidth / 2 - 210, y: 120 });
    setDiscardOpen(false); setEditorOpen(true); setMenu(null);
  };
  /** Clicking a slot creates a 15-minute draft (measured behavior). */
  const openDraft = (dateStr: string, timeStr: string, at: { x: number; y: number }, type = 'meeting') => {
    openEditor({
      ...EMPTY_FORM, date: dateStr, time: timeStr, duration: 15, type,
      location: type === 'calls' ? 'Phone' : '',
    }, at);
  };
  const openEdit = (apt: Appointment, at: { x: number; y: number }) => {
    const s = new Date(apt.startTime); const e = new Date(apt.endTime || apt.startTime);
    const cn = apt.contact ? `${apt.contact.firstName || ''} ${apt.contact.lastName || ''}`.trim() : '';
    openEditor({
      id: apt.id, title: apt.title, type: apt.type || 'meeting',
      date: keyOf(s), time: `${String(s.getHours()).padStart(2, '0')}:${String(s.getMinutes()).padStart(2, '0')}`,
      duration: Math.max(15, Math.round((e.getTime() - s.getTime()) / 60000)),
      contactId: apt.contactId || '', contactName: cn,
      contactEmail: apt.contact?.email || '', contactPhone: apt.contact?.phone || '',
      location: apt.location || '', description: apt.description || '',
      status: apt.status || 'confirmed',
    }, at);
  };
  const requestCloseEditor = useCallback(() => {
    if (JSON.stringify(form) !== initialForm) setDiscardOpen(true);
    else setEditorOpen(false);
  }, [form, initialForm]);

  const draftApt: Appointment | null = useMemo(() => {
    if (!editorOpen || form.id || !form.date || !form.time) return null;
    const [h, m] = form.time.split(':').map(Number);
    const s = parseKey(form.date); s.setHours(h || 0, m || 0, 0, 0);
    const e = new Date(s.getTime() + form.duration * 60000);
    return {
      id: '__draft__', workspaceId: '', title: form.title.trim() || 'New event',
      description: form.description || null, type: form.type, location: form.location || null,
      contactId: form.contactId || null, startTime: s.toISOString(), endTime: e.toISOString(),
      status: 'confirmed', createdAt: '', updatedAt: '',
    } as Appointment;
  }, [editorOpen, form]);

  const handleSave = () => {
    if (!calendarConnected) {
      toast('warning', 'No calendar connected', 'Saving is blocked until a calendar is connected. Your draft stays open.');
      return;
    }
    if (!form.title.trim() || !form.date || !form.time) {
      toast('warning', 'Missing required fields', 'Please enter a title, date, and start time.');
      return;
    }
    const [h, m] = form.time.split(':').map(Number);
    const s = parseKey(form.date); s.setHours(h || 0, m || 0, 0, 0);
    const e = new Date(s.getTime() + form.duration * 60000);
    saveMutation.mutate({
      id: form.id || undefined, title: form.title.trim(), type: form.type,
      location: form.location, contactId: form.contactId || undefined,
      contactName: form.contactName || undefined, contactEmail: form.contactEmail || undefined,
      contactPhone: form.contactPhone || undefined,
      startTime: s.toISOString(), endTime: e.toISOString(),
      description: form.description, status: form.status,
      contact: form.contactName ? {
        firstName: form.contactName.split(' ')[0] || '',
        lastName: form.contactName.split(' ').slice(1).join(' ') || '',
        email: form.contactEmail, phone: form.contactPhone,
      } : undefined,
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

  // ── Keyboard: D/W/M (+A agenda, T today, N new, arrows, Esc) ──
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
      if (e.key === 'Escape') {
        if (discardOpen) setDiscardOpen(false);
        else if (deleteOpen) setDeleteOpen(false);
        else if (editorOpen) requestCloseEditor();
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
      else if (k === 'n') openDraft(keyOf(currentDate), '10:00', { x: window.innerWidth / 2 - 210, y: 120 });
      else if (e.key === 'ArrowLeft') step(-1);
      else if (e.key === 'ArrowRight') step(1);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorOpen, creator, menu, discardOpen, deleteOpen, sidebarOpen, requestCloseEditor, handleSetView, currentDate, view]);

  // Close menus on outside click
  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('[data-cal-menu]')) setMenu(null);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [menu]);

  // Week/day scroll to working-hours start
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (view === 'week' || view === 'day') {
      requestAnimationFrame(() => {
        if (scrollRef.current) scrollRef.current.scrollTop = Math.max(0, (settings.workStart - 1) * HOUR_H);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  const [nowMin, setNowMin] = useState(() => { const n = new Date(); return n.getHours() * 60 + n.getMinutes(); });
  useEffect(() => {
    const t = setInterval(() => { const n = new Date(); setNowMin(n.getHours() * 60 + n.getMinutes()); }, 60000);
    return () => clearInterval(t);
  }, []);

  const slotClick = (dateStr: string, e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-cal-event]')) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const mins = Math.max(0, Math.min(1425, Math.floor(((e.clientY - rect.top) / HOUR_H) * 60 / 15) * 15));
    const time = `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
    openDraft(dateStr, time, { x: e.clientX, y: e.clientY });
  };

  // ── Shared bits ──
  const pillBtn = 'cal-hover inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-full text-[13px] font-medium text-[var(--cal-sec,#C7C7C7)] bg-[var(--cal-raised,#171717)] border border-[var(--cal-border,#262626)] hover:bg-[var(--cal-hover,#1F1F1F)] hover:text-white';
  const iconPill = 'cal-hover inline-flex items-center justify-center w-8 h-8 text-[var(--cal-sec,#C7C7C7)] hover:bg-[var(--cal-hover,#1F1F1F)] hover:text-white';
  const menuCls = 'cal-menu absolute z-50 min-w-[220px] rounded-xl border border-[var(--cal-border,#262626)] bg-[var(--cal-raised,#171717)] p-1.5 shadow-[0_16px_48px_rgba(0,0,0,.55)]';
  const menuItem = 'cal-hover flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] text-[var(--cal-sec,#C7C7C7)] hover:bg-[var(--cal-hover,#1F1F1F)] hover:text-white';
  const fieldCls = 'w-full rounded-lg border border-[var(--cal-border,#262626)] bg-[var(--cal-panel,#121212)] px-2.5 py-2 text-[13px] text-white placeholder:text-[var(--cal-muted,#818181)] outline-none focus:border-[#3A3A3A]';
  const sectionLabel = 'px-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--cal-muted,#818181)]';

  const eventChip = (apt: Appointment, compact = false) => {
    const c = catOf(apt.type);
    const isDraft = apt.id === '__draft__';
    return (
      <div
        key={apt.id} data-cal-event
        onClick={(e) => { e.stopPropagation(); if (!isDraft) openEdit(apt, { x: e.clientX, y: e.clientY }); }}
        className={`cal-hover flex items-center gap-1.5 truncate rounded-md px-1.5 ${compact ? 'py-0.5' : 'py-1'} text-[12px] leading-tight ${isDraft ? 'border border-dashed border-white/70 text-white' : 'cursor-pointer text-white/95 hover:brightness-125'}`}
        style={{ backgroundColor: isDraft ? 'rgba(255,255,255,.14)' : `${c.color}2E` }}
        title={`${apt.title} · ${fmtRange(new Date(apt.startTime), new Date(apt.endTime || apt.startTime))}`}
      >
        <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: isDraft ? '#fff' : c.color }} />
        <span className="truncate font-medium">{apt.title}</span>
        {!compact && <span className="ml-auto shrink-0 tabular-nums text-white/60">{fmtTime(new Date(apt.startTime))}</span>}
      </div>
    );
  };

  const positionedEvent = (lev: LayoutEv) => {
    const apt = lev.apt; const c = catOf(apt.type);
    const isDraft = apt.id === '__draft__';
    const s = new Date(apt.startTime); const e = new Date(apt.endTime || s);
    return (
      <div
        key={apt.id} data-cal-event
        onClick={(ev) => { ev.stopPropagation(); if (!isDraft) openEdit(apt, { x: ev.clientX, y: ev.clientY }); }}
        className={`cal-hover absolute overflow-hidden rounded-lg px-2 py-1 ${isDraft ? 'border border-dashed border-white/80' : 'cursor-pointer hover:brightness-125'}`}
        style={{
          top: lev.top, height: lev.height, left: `calc(${lev.left}% + 2px)`,
          width: `calc(${lev.width}% - 5px)`, zIndex: isDraft ? 40 : lev.z,
          backgroundColor: isDraft ? 'rgba(255,255,255,.16)' : `${c.color}30`,
          boxShadow: isDraft ? 'none' : `inset 2px 0 0 ${c.color}`,
        }}
        title={`${apt.title} (${fmtRange(s, e)})`}
      >
        <div className="flex items-center gap-1.5 truncate text-[12px] font-semibold leading-tight text-white">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: isDraft ? '#fff' : c.color }} />
          <span className="truncate">{apt.title}</span>
        </div>
        {lev.height >= 38 && (
          <div className="mt-0.5 truncate text-[11px] tabular-nums text-white/65">{fmtRange(s, e)}</div>
        )}
        {lev.height >= 62 && apt.location && (
          <div className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-white/55">
            <MapPin className="h-3 w-3 shrink-0" />{apt.location}
          </div>
        )}
      </div>
    );
  };

  const dayColumn = (date: Date, opts: { showHeaderDate?: boolean } = {}) => {
    const dateStr = keyOf(date);
    const isToday = dateStr === todayStr;
    const dayEvents = [...(byDate.get(dateStr) || [])];
    if (draftApt && keyOf(new Date(draftApt.startTime)) === dateStr) dayEvents.push(draftApt);
    return (
      <div
        key={dateStr}
        onClick={(e) => slotClick(dateStr, e)}
        className="relative cursor-pointer border-l border-[var(--cal-border,#262626)]/60 first:border-l-0"
        style={{ height: 24 * HOUR_H }}
        aria-label={`Create event on ${dateStr}`}
      >
        {/* working-hours shading */}
        <div className="pointer-events-none absolute inset-x-0 top-0 bg-black/25" style={{ height: settings.workStart * HOUR_H }} />
        <div className="pointer-events-none absolute inset-x-0 bg-black/25" style={{ top: settings.workEnd * HOUR_H, bottom: 0 }} />
        {isToday && (
          <div className="pointer-events-none absolute inset-x-0 z-30 flex items-center" style={{ top: (nowMin / 60) * HOUR_H }}>
            <span className="-ml-1 h-2 w-2 rounded-full bg-white" />
            <span className="h-px flex-1 bg-white/80" />
          </div>
        )}
        {layoutDay(dayEvents).map(positionedEvent)}
        {opts.showHeaderDate && null}
      </div>
    );
  };

  const hourGutter = (
    <div className="relative w-14 shrink-0 select-none" style={{ height: 24 * HOUR_H }}>
      {Array.from({ length: 24 }, (_, h) => h === 0 ? null : (
        <div key={h} className="absolute right-2 -translate-y-1/2 text-[11px] tabular-nums text-[var(--cal-muted,#818181)]" style={{ top: h * HOUR_H }}>
          {hourLabel(h)}
        </div>
      ))}
    </div>
  );
  const hourLines = (
    <div className="pointer-events-none absolute inset-0">
      {Array.from({ length: 24 }, (_, h) => (
        <div key={h} className="border-t border-[var(--cal-border,#262626)]/50" style={{ height: HOUR_H }} />
      ))}
    </div>
  );

  const miniCalendar = (base: Date, onPick: (d: Date) => void, compact = true) => {
    const cells = monthGrid(base.getFullYear(), base.getMonth(), settings.weekStart);
    return (
      <div>
        <div className="mb-1 grid grid-cols-7 text-center">
          {weekdayOrder.map((d, i) => (
            <span key={i} className="py-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--cal-muted,#818181)]">{d[0]}</span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-y-0.5">
          {cells.map((cell) => {
            const isToday = cell.dateStr === todayStr;
            const isSel = cell.dateStr === keyOf(currentDate);
            const has = (byDate.get(cell.dateStr) || []).length > 0;
            return (
              <button
                key={cell.dateStr} type="button" onClick={() => onPick(cell.date)}
                aria-label={cell.dateStr}
                className={`cal-hover relative mx-auto flex ${compact ? 'h-7 w-7 text-[12px]' : 'h-8 w-8 text-[13px]'} items-center justify-center rounded-full tabular-nums ${
                  isToday ? 'bg-white font-semibold text-black'
                    : isSel ? 'bg-[var(--cal-hover,#1F1F1F)] font-semibold text-white ring-1 ring-[#3A3A3A]'
                    : cell.inMonth ? 'text-[var(--cal-sec,#C7C7C7)] hover:bg-[var(--cal-hover,#1F1F1F)] hover:text-white'
                    : 'text-[var(--cal-muted,#818181)]/60 hover:bg-[var(--cal-hover,#1F1F1F)]'
                }`}
              >
                {cell.day}
                {has && !isToday && <span className="absolute bottom-0.5 h-1 w-1 rounded-full bg-[var(--cal-muted,#818181)]" />}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const toggleRow = (label: string, checked: boolean, onChange: (v: boolean) => void) => (
    <button type="button" onClick={() => onChange(!checked)} aria-pressed={checked}
      className="cal-hover flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] text-[var(--cal-sec,#C7C7C7)] hover:bg-[var(--cal-hover,#1F1F1F)] hover:text-white">
      <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${checked ? 'border-white bg-white text-black' : 'border-[#3A3A3A] text-transparent'}`}>
        <Check className="h-3 w-3" />
      </span>
      {label}
    </button>
  );

  const sidebar = (
    <aside className="flex h-full w-[220px] shrink-0 flex-col overflow-y-auto border-r border-[var(--cal-border,#262626)] bg-[var(--cal-panel,#121212)] px-3 py-3">
      {/* Mini month */}
      <div className="mb-1 flex items-center justify-between px-1">
        <span className="text-[13px] font-semibold text-white">
          {MONTHS[miniMonth.getMonth()]} <span className="font-normal text-[var(--cal-muted,#818181)]">{miniMonth.getFullYear()}</span>
        </span>
        <span className="flex items-center">
          <button type="button" aria-label="Previous month" className={`${iconPill} !h-6 !w-6 rounded-full`}
            onClick={() => setMiniMonth(new Date(miniMonth.getFullYear(), miniMonth.getMonth() - 1, 1))}>
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <button type="button" aria-label="Next month" className={`${iconPill} !h-6 !w-6 rounded-full`}
            onClick={() => setMiniMonth(new Date(miniMonth.getFullYear(), miniMonth.getMonth() + 1, 1))}>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </span>
      </div>
      {miniCalendar(miniMonth, (d) => { goToDate(d); setSidebarOpen(false); })}

      {/* Tasks assigned */}
      <div className="mt-5">
        <div className="mb-1 flex items-center justify-between px-1">
          <span className={sectionLabel}>Tasks assigned</span>
          <Link to="/crm/tasks" className="cal-hover text-[11px] text-[var(--cal-muted,#818181)] hover:text-white">All</Link>
        </div>
        {openTasks.length === 0 ? (
          <p className="px-1 py-1 text-[12px] text-[var(--cal-muted,#818181)]">No open tasks.</p>
        ) : openTasks.slice(0, 6).map((t) => (
          <div key={t.id} className="cal-hover group flex items-start gap-2 rounded-lg px-2 py-1.5 hover:bg-[var(--cal-hover,#1F1F1F)]">
            <button type="button" aria-label={`Complete ${t.title}`} onClick={() => taskToggle.mutate(t)}
              className="cal-hover mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-[#3A3A3A] text-transparent hover:border-white hover:text-white">
              <Check className="h-3 w-3" />
            </button>
            <div className="min-w-0">
              <div className="truncate text-[13px] text-[var(--cal-sec,#C7C7C7)] group-hover:text-white">{t.title}</div>
              {t.dueDate && (
                <div className={`text-[11px] tabular-nums ${keyOf(new Date(t.dueDate)) < todayStr ? 'text-[#FCA5A5]' : 'text-[var(--cal-muted,#818181)]'}`}>
                  {keyOf(new Date(t.dueDate)) === todayStr ? 'Today' : `${MONTHS_S[new Date(t.dueDate).getMonth()]} ${new Date(t.dueDate).getDate()}`}
                  {t.dueTime ? ` · ${t.dueTime}` : ''}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Booking links */}
      {settings.showBooking && (
        <div className="mt-5">
          <div className="mb-1 flex items-center justify-between px-1">
            <span className={sectionLabel}>Booking links</span>
            <button type="button" aria-label="New booking link" className="cal-hover text-[var(--cal-muted,#818181)] hover:text-white"
              onClick={(e) => { setAnchor({ x: e.clientX, y: e.clientY }); setCreator('booking'); setSidebarOpen(false); }}>
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
          {bookingLinks.length === 0 ? (
            <button type="button" onClick={() => copyBookingLink()}
              className="cal-hover flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] text-[var(--cal-sec,#C7C7C7)] hover:bg-[var(--cal-hover,#1F1F1F)] hover:text-white">
              <LinkIcon className="h-3.5 w-3.5 shrink-0" /> Copy booking link
            </button>
          ) : bookingLinks.slice(0, 5).map((s) => (
            <div key={s.id} className="cal-hover group flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-[var(--cal-hover,#1F1F1F)]">
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${s.enabled === false ? 'bg-[#3A3A3A]' : 'bg-emerald-400'}`} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] text-[var(--cal-sec,#C7C7C7)] group-hover:text-white">{s.label || s.bookingTitle || 'Booking link'}</div>
                <div className="truncate text-[11px] text-[var(--cal-muted,#818181)]">/book/{s.slug}</div>
              </div>
              <button type="button" aria-label={`Copy ${s.label || 'booking'} link`} onClick={() => copyBookingLink(s)}
                className="cal-hover shrink-0 text-[var(--cal-muted,#818181)] opacity-0 hover:text-white group-hover:opacity-100">
                <Copy className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Upcoming */}
      <div className="mt-5">
        <div className="mb-1 px-1"><span className={sectionLabel}>Upcoming</span></div>
        {upcoming.length === 0 ? (
          <p className="px-1 py-1 text-[12px] text-[var(--cal-muted,#818181)]">Nothing coming up.</p>
        ) : upcoming.map((apt) => {
          const s = new Date(apt.startTime);
          return (
            <button key={apt.id} type="button"
              onClick={(e) => { goToDate(s); openEdit(apt, { x: e.clientX, y: e.clientY }); }}
              className="cal-hover flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-[var(--cal-hover,#1F1F1F)]">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: catOf(apt.type).color }} />
              <span className="min-w-0">
                <span className="block truncate text-[13px] text-[var(--cal-sec,#C7C7C7)]">{apt.title}</span>
                <span className="block text-[11px] tabular-nums text-[var(--cal-muted,#818181)]">
                  {keyOf(s) === todayStr ? 'Today' : `${DAYS_S[s.getDay()]}, ${MONTHS_S[s.getMonth()]} ${s.getDate()}`} · {fmtTime(s)}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {/* Settings (collapsible) */}
      <div className="mt-auto pt-5">
        <button type="button" aria-expanded={settingsOpen} onClick={() => setSettingsOpen(!settingsOpen)}
          className="cal-hover flex w-full items-center gap-2 rounded-lg px-2 py-2 text-[13px] font-medium text-[var(--cal-sec,#C7C7C7)] hover:bg-[var(--cal-hover,#1F1F1F)] hover:text-white">
          <SettingsIcon className="h-4 w-4" /> Settings
          <ChevronDown className={`ml-auto h-3.5 w-3.5 transition-transform duration-[120ms] ease-out ${settingsOpen ? 'rotate-180' : ''}`} />
        </button>
        {settingsOpen && (
          <div className="cal-menu mt-1 space-y-3 px-1 pb-2">
            <div>
              <div className="mb-1 flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--cal-muted,#818181)]">
                <Eye className="h-3 w-3" /> Visibility
              </div>
              {toggleRow('Events', settings.showEvents, (v) => updateSettings({ showEvents: v }))}
              {toggleRow('Tasks', settings.showTasks, (v) => updateSettings({ showTasks: v }))}
              {toggleRow('Booking links', settings.showBooking, (v) => updateSettings({ showBooking: v }))}
            </div>
            <div>
              <div className={`${sectionLabel} mb-1`}>Week starts on</div>
              <div className="flex gap-1 px-1">
                {([1, 0] as const).map((d) => (
                  <button key={d} type="button" aria-pressed={settings.weekStart === d}
                    onClick={() => updateSettings({ weekStart: d })}
                    className={`cal-hover h-7 flex-1 rounded-full border text-[12px] font-medium ${settings.weekStart === d ? 'border-white bg-white text-black' : 'border-[var(--cal-border,#262626)] bg-[var(--cal-raised,#171717)] text-[var(--cal-sec,#C7C7C7)] hover:bg-[var(--cal-hover,#1F1F1F)] hover:text-white'}`}>
                    {d === 1 ? 'Monday' : 'Sunday'}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className={`${sectionLabel} mb-1`}>Working hours</div>
              <div className="flex items-center gap-1.5 px-1">
                <select aria-label="Working hours start" value={settings.workStart}
                  onChange={(e) => updateSettings({ workStart: Number(e.target.value) })}
                  className="h-7 flex-1 rounded-lg border border-[var(--cal-border,#262626)] bg-[var(--cal-panel,#121212)] px-1.5 text-[12px] text-white outline-none">
                  {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
                </select>
                <span className="text-[var(--cal-muted,#818181)]">–</span>
                <select aria-label="Working hours end" value={settings.workEnd}
                  onChange={(e) => updateSettings({ workEnd: Number(e.target.value) })}
                  className="h-7 flex-1 rounded-lg border border-[var(--cal-border,#262626)] bg-[var(--cal-panel,#121212)] px-1.5 text-[12px] text-white outline-none">
                  {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
                </select>
              </div>
            </div>
            <div>
              <div className="mb-1 flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--cal-muted,#818181)]">
                <Bell className="h-3 w-3" /> Notifications
              </div>
              {toggleRow('Remind me before events', settings.notify, (v) => updateSettings({ notify: v }))}
              {settings.notify && (
                <select aria-label="Reminder lead time" value={settings.notifyLead}
                  onChange={(e) => updateSettings({ notifyLead: Number(e.target.value) })}
                  className="mx-1 h-7 w-[calc(100%-8px)] rounded-lg border border-[var(--cal-border,#262626)] bg-[var(--cal-panel,#121212)] px-1.5 text-[12px] text-white outline-none">
                  {[5, 10, 15, 30, 60].map((m) => <option key={m} value={m}>{m} minutes before</option>)}
                </select>
              )}
              <p className="px-2 pt-1 text-[11px] leading-snug text-[var(--cal-muted,#818181)]">
                Saved on this device. Stone does not send calendar reminders yet.
              </p>
            </div>
            <div>
              <div className={`${sectionLabel} mb-1`}>Calendar connection</div>
              <p className="px-2 text-[12px] leading-snug text-[var(--cal-sec,#C7C7C7)]">
                {syncLoading ? 'Checking connection…'
                  : calendarConnected ? 'A calendar is connected. Events can be saved.'
                  : 'No calendar connected. You can draft events, but saving is blocked until a calendar is connected.'}
              </p>
              {!calendarConnected && !syncLoading && (
                <Link to="/settings?tab=outreach" className="cal-hover mt-1 inline-block px-2 text-[12px] font-medium text-white underline underline-offset-2">
                  Open connection settings
                </Link>
              )}
            </div>
            <div>
              <div className={`${sectionLabel} mb-1`}>Shortcuts</div>
              {[['D', 'Day'], ['W', 'Week'], ['M', 'Month'], ['A', 'Agenda'], ['T', 'Today'], ['N', 'New event'], ['← →', 'Previous / next'], ['Esc', 'Close']].map(([k, label]) => (
                <div key={k} className="flex items-center justify-between px-2 py-0.5 text-[12px] text-[var(--cal-sec,#C7C7C7)]">
                  <span>{label}</span>
                  <kbd className="rounded border border-[var(--cal-border,#262626)] bg-[var(--cal-raised,#171717)] px-1.5 py-0.5 font-sans text-[11px] text-white">{k}</kbd>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  );

  const viewOptions: { id: CalendarViewType; label: string; key: string }[] = [
    { id: 'day', label: 'Day', key: 'D' },
    { id: 'week', label: 'Week', key: 'W' },
    { id: 'month', label: 'Month', key: 'M' },
    { id: 'agenda', label: 'Agenda', key: 'A' },
  ];

  const header = (
    <header className="relative z-40 flex min-h-[var(--ds-topbar-h)] shrink-0 flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--sidebar-bg)] px-3 py-2 sm:px-4">
      <button type="button" aria-label="Open calendar sidebar" onClick={() => setSidebarOpen(true)}
        className={`${iconPill} rounded-full lg:hidden`}>
        <PanelLeft className="h-4 w-4" />
      </button>
      {/* prev / next pill */}
      <div className="flex items-center overflow-hidden rounded-full border border-[var(--cal-border,#262626)] bg-[var(--cal-raised,#171717)]">
        <button type="button" aria-label="Previous period" onClick={() => step(-1)} className={`${iconPill} !w-9`}>
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="h-4 w-px bg-[var(--cal-border,#262626)]" />
        <button type="button" aria-label="Next period" onClick={() => step(1)} className={`${iconPill} !w-9`}>
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
      <button type="button" onClick={jumpToday} className={pillBtn}>Today</button>

      {/* month title picker */}
      <div className="relative" data-cal-menu>
        <button type="button" aria-haspopup="dialog" aria-expanded={menu === 'picker'}
          onClick={() => setMenu(menu === 'picker' ? null : 'picker')}
          className="cal-hover flex items-center gap-1.5 rounded-full px-2 py-1 text-left hover:bg-[var(--cal-hover,#1F1F1F)]">
          <span className="text-[17px] font-semibold leading-tight text-white">{title}</span>
          <ChevronDown className="h-4 w-4 text-[var(--cal-muted,#818181)]" />
        </button>
        {menu === 'picker' && (
          <div className={`${menuCls} left-0 top-[calc(100%+6px)] w-[264px] p-3`} role="dialog" aria-label="Pick a date">
            <div className="mb-1 flex items-center justify-between">
              <span className="text-[13px] font-semibold text-white">
                {MONTHS[miniMonth.getMonth()]} <span className="font-normal text-[var(--cal-muted,#818181)]">{miniMonth.getFullYear()}</span>
              </span>
              <span className="flex">
                <button type="button" aria-label="Previous month" className={`${iconPill} !h-6 !w-6 rounded-full`}
                  onClick={() => setMiniMonth(new Date(miniMonth.getFullYear(), miniMonth.getMonth() - 1, 1))}><ChevronLeft className="h-3.5 w-3.5" /></button>
                <button type="button" aria-label="Next month" className={`${iconPill} !h-6 !w-6 rounded-full`}
                  onClick={() => setMiniMonth(new Date(miniMonth.getFullYear(), miniMonth.getMonth() + 1, 1))}><ChevronRight className="h-3.5 w-3.5" /></button>
              </span>
            </div>
            {miniCalendar(miniMonth, (d) => { goToDate(d); setMenu(null); }, false)}
            <button type="button" onClick={() => { jumpToday(); setMenu(null); }}
              className="cal-hover mt-2 w-full rounded-lg bg-white py-1.5 text-[13px] font-semibold text-black hover:bg-white/90">
              Jump to today
            </button>
          </div>
        )}
      </div>

      <span className="hidden text-[12px] tabular-nums text-[var(--cal-muted,#818181)] md:inline">
        {filtered.length} event{filtered.length === 1 ? '' : 's'}
        {configTimeZone ? ` · ${configTimeZone.replace('_', ' ')}` : ''}
      </span>

      <div className="ml-auto flex items-center gap-2">
        {searchOpen ? (
          <span className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--cal-muted,#818181)]" />
            <input autoFocus value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
              onBlur={() => { if (!searchQuery) setSearchOpen(false); }}
              placeholder="Search events" aria-label="Search events"
              className="h-8 w-[160px] rounded-full border border-[var(--cal-border,#262626)] bg-[var(--cal-raised,#171717)] pl-8 pr-3 text-[13px] text-white outline-none placeholder:text-[var(--cal-muted,#818181)] focus:border-[#3A3A3A] sm:w-[200px]" />
          </span>
        ) : (
          <button type="button" aria-label="Search events" onClick={() => setSearchOpen(true)} className={`${iconPill} rounded-full border border-[var(--cal-border,#262626)] bg-[var(--cal-raised,#171717)]`}>
            <Search className="h-4 w-4" />
          </button>
        )}

        {/* view menu */}
        <div className="relative" data-cal-menu>
          <button type="button" aria-haspopup="menu" aria-expanded={menu === 'view'}
            onClick={() => setMenu(menu === 'view' ? null : 'view')} className={pillBtn}>
            {viewOptions.find((v) => v.id === view)?.label}
            <ChevronDown className="h-3.5 w-3.5 text-[var(--cal-muted,#818181)]" />
          </button>
          {menu === 'view' && (
            <div className={`${menuCls} right-0 top-[calc(100%+6px)]`} role="menu">
              {viewOptions.map((v) => (
                <button key={v.id} type="button" role="menuitem"
                  onClick={() => { handleSetView(v.id); setMenu(null); }} className={menuItem}>
                  <span className="w-4">{view === v.id && <Check className="h-3.5 w-3.5 text-white" />}</span>
                  <span className="flex-1">{v.label}</span>
                  <kbd className="rounded border border-[var(--cal-border,#262626)] bg-[var(--cal-panel,#121212)] px-1.5 py-0.5 font-sans text-[11px] text-[var(--cal-muted,#818181)]">{v.key}</kbd>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* + New menu */}
        <div className="relative" data-cal-menu>
          <button type="button" aria-haspopup="menu" aria-expanded={menu === 'new'}
            onClick={() => setMenu(menu === 'new' ? null : 'new')}
            className="cal-hover inline-flex h-8 items-center gap-1 rounded-full bg-white px-3.5 text-[13px] font-semibold text-black hover:bg-white/90">
            <Plus className="h-4 w-4" /> New
          </button>
          {menu === 'new' && (
            <div className={`${menuCls} right-0 top-[calc(100%+6px)]`} role="menu">
              <button type="button" role="menuitem" className={menuItem}
                onClick={(e) => openDraft(keyOf(currentDate), '10:00', { x: e.clientX - 420, y: e.clientY })}>
                <CalendarDays className="h-4 w-4" /> Event
              </button>
              <button type="button" role="menuitem" className={menuItem}
                onClick={(e) => openDraft(keyOf(currentDate), '10:00', { x: e.clientX - 420, y: e.clientY }, 'calls')}>
                <Phone className="h-4 w-4" /> Call
              </button>
              <button type="button" role="menuitem" className={menuItem}
                onClick={(e) => { setAnchor({ x: e.clientX - 420, y: e.clientY }); setCreator('booking'); setMenu(null); }}>
                <LinkIcon className="h-4 w-4" /> Booking link
              </button>
              <button type="button" role="menuitem" className={menuItem}
                onClick={(e) => { setAnchor({ x: e.clientX - 420, y: e.clientY }); setTaskForm((p) => ({ ...p, date: keyOf(currentDate) })); setCreator('task'); setMenu(null); }}>
                <ListTodo className="h-4 w-4" /> Task
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );

  const tasksRow = (dates: Date[]) => settings.showTasks && dates.some((d) => (tasksByDate.get(keyOf(d)) || []).length > 0) ? (
    <div className="flex shrink-0 border-b border-[var(--cal-border,#262626)]">
      <div className="flex w-14 shrink-0 items-center justify-end pr-2 text-[10px] font-semibold uppercase tracking-wide text-[var(--cal-muted,#818181)]">Tasks</div>
      <div className={`grid flex-1 ${dates.length === 7 ? 'grid-cols-7' : 'grid-cols-1'}`}>
        {dates.map((d) => (
          <div key={keyOf(d)} className="space-y-1 border-l border-[var(--cal-border,#262626)]/60 p-1.5 first:border-l-0">
            {(tasksByDate.get(keyOf(d)) || []).slice(0, 3).map((t) => (
              <button key={t.id} type="button" onClick={() => taskToggle.mutate(t)}
                title={`Complete: ${t.title}`}
                className="cal-hover flex w-full items-center gap-1.5 truncate rounded-md bg-white/[.07] px-1.5 py-1 text-left text-[12px] text-[var(--cal-sec,#C7C7C7)] hover:bg-white/[.12] hover:text-white">
                <span className="h-3 w-3 shrink-0 rounded-full border border-[#4A4A4A]" />
                <span className="truncate">{t.title}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  ) : null;

  const weekView = (
    <div className="flex min-h-0 flex-1 flex-col overflow-x-auto overflow-y-hidden">
      <div className="flex h-full min-w-[720px] flex-col">
        <div className="flex shrink-0 border-b border-[var(--cal-border,#262626)]">
          <div className="w-14 shrink-0" />
          <div className="grid flex-1 grid-cols-7">
            {weekDays.map((d) => {
              const isToday = keyOf(d) === todayStr;
              return (
                <button key={keyOf(d)} type="button"
                  onClick={() => { goToDate(d); handleSetView('day'); }}
                  className="cal-hover flex flex-col items-center gap-0.5 border-l border-[var(--cal-border,#262626)]/60 py-2 first:border-l-0 hover:bg-[var(--cal-hover,#1F1F1F)]/60"
                  aria-label={`Open ${DAYS_S[d.getDay()]} ${d.getDate()}`}>
                  <span className={`text-[11px] font-semibold uppercase tracking-[0.08em] ${isToday ? 'text-white' : 'text-[var(--cal-muted,#818181)]'}`}>
                    {DAYS_S[d.getDay()]}
                  </span>
                  <span className={`flex h-7 w-7 items-center justify-center rounded-full text-[15px] tabular-nums ${isToday ? 'bg-white font-semibold text-black' : 'font-medium text-[var(--cal-sec,#C7C7C7)]'}`}>
                    {d.getDate()}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        {tasksRow(weekDays)}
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
      <div className="flex shrink-0 items-center gap-3 border-b border-[var(--cal-border,#262626)] px-4 py-2">
        <span className={`flex h-8 w-8 items-center justify-center rounded-full text-[16px] tabular-nums ${keyOf(currentDate) === todayStr ? 'bg-white font-semibold text-black' : 'font-medium text-white'}`}>
          {currentDate.getDate()}
        </span>
        <div>
          <div className="text-[13px] font-semibold text-white">{DAYS_S[currentDate.getDay()]}{keyOf(currentDate) === todayStr ? ' · Today' : ''}</div>
          <div className="text-[12px] tabular-nums text-[var(--cal-muted,#818181)]">
            {(byDate.get(keyOf(currentDate)) || []).length} events · {(tasksByDate.get(keyOf(currentDate)) || []).length} tasks due
          </div>
        </div>
      </div>
      {tasksRow([currentDate])}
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
      <div className="sticky top-0 z-10 grid shrink-0 grid-cols-7 border-b border-[var(--cal-border,#262626)] bg-[var(--cal-bg,#0E0E0E)]">
        {weekdayOrder.map((d) => (
          <div key={d} className="px-2.5 py-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--cal-muted,#818181)]">{d}</div>
        ))}
      </div>
      <div className="grid flex-1 grid-cols-7" style={{ gridTemplateRows: 'repeat(6, minmax(104px, 1fr))' }}>
        {grid.map((cell) => {
          const dayEvents = [...(byDate.get(cell.dateStr) || [])];
          if (draftApt && keyOf(new Date(draftApt.startTime)) === cell.dateStr) dayEvents.push(draftApt);
          const dayTasks = tasksByDate.get(cell.dateStr) || [];
          const isToday = cell.dateStr === todayStr;
          return (
            <div key={cell.dateStr}
              onClick={(e) => { if (!(e.target as HTMLElement).closest('[data-cal-event]')) openDraft(cell.dateStr, '09:00', { x: e.clientX, y: e.clientY }); }}
              className={`group cursor-pointer border-b border-l border-[var(--cal-border,#262626)]/60 p-1.5 first:border-l-0 ${cell.inMonth ? '' : 'bg-black/20'}`}
              aria-label={`Create event on ${cell.dateStr}`}>
              <div className="mb-1 flex items-center justify-between">
                <span className={`flex h-6 min-w-6 items-center justify-center whitespace-nowrap rounded-full px-1 text-[12px] tabular-nums ${
                  isToday ? 'bg-white font-semibold text-black'
                    : cell.inMonth ? 'font-medium text-[var(--cal-sec,#C7C7C7)]'
                    : 'text-[var(--cal-muted,#818181)]/60'
                }`}>
                  {cell.day === 1 ? `${MONTHS_S[cell.date.getMonth()]} 1` : cell.day}
                </span>
                <Plus className="h-3.5 w-3.5 text-[var(--cal-muted,#818181)] opacity-0 transition-opacity duration-[100ms] ease-out group-hover:opacity-100" />
              </div>
              <div className={`space-y-1 ${cell.inMonth ? '' : 'opacity-45'}`}>
                {dayEvents.slice(0, 3).map((apt) => eventChip(apt, true))}
                {dayTasks.slice(0, Math.max(0, 3 - dayEvents.length)).map((t) => (
                  <div key={t.id} data-cal-event onClick={(e) => { e.stopPropagation(); taskToggle.mutate(t); }}
                    title={`Complete: ${t.title}`}
                    className="cal-hover flex cursor-pointer items-center gap-1.5 truncate rounded-md bg-white/[.06] px-1.5 py-0.5 text-[12px] text-[var(--cal-sec,#C7C7C7)] hover:bg-white/[.11] hover:text-white">
                    <span className="h-3 w-3 shrink-0 rounded-full border border-[#4A4A4A]" />
                    <span className="truncate">{t.title}</span>
                  </div>
                ))}
                {dayEvents.length > 3 && (
                  <button type="button" data-cal-event
                    onClick={(e) => { e.stopPropagation(); goToDate(cell.date); handleSetView('day'); }}
                    className="cal-hover px-1.5 text-[12px] font-medium text-[var(--cal-muted,#818181)] hover:text-white">
                    +{dayEvents.length - 3} more
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  const agendaGroups = useMemo(() => {
    const entries = Array.from(byDate.entries()).sort(([a], [b]) => a.localeCompare(b));
    const upcomingEntries = entries.filter(([k]) => k >= todayStr);
    return upcomingEntries.length ? upcomingEntries : entries;
  }, [byDate, todayStr]);

  const agendaView = (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {draftApt && (
        <div className="border-b border-dashed border-white/40 px-4 py-3 sm:px-6">
          <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--cal-muted,#818181)]">Draft</div>
          <div className="mt-1 max-w-xl">{eventChip(draftApt)}</div>
        </div>
      )}
      {agendaGroups.length === 0 ? (
        <div className="flex flex-col items-center gap-3 px-6 py-20 text-center">
          <CalendarDays className="h-8 w-8 text-[var(--cal-muted,#818181)]" />
          <p className="text-[14px] font-medium text-white">{searchQuery ? 'No events match your search' : 'No events scheduled'}</p>
          <p className="max-w-sm text-[13px] text-[var(--cal-muted,#818181)]">
            {searchQuery ? 'Try a different search.' : 'Click any time slot in Week or Day view to draft a 15-minute event.'}
          </p>
          {searchQuery
            ? <button type="button" onClick={() => setSearchQuery('')} className={pillBtn}>Clear search</button>
            : <button type="button" onClick={(e) => openDraft(todayStr, '10:00', { x: e.clientX - 210, y: e.clientY })} className="cal-hover inline-flex h-8 items-center gap-1 rounded-full bg-white px-3.5 text-[13px] font-semibold text-black hover:bg-white/90"><Plus className="h-4 w-4" /> New event</button>}
        </div>
      ) : agendaGroups.map(([dateStr, events]) => {
        const d = parseKey(dateStr);
        const isToday = dateStr === todayStr;
        return (
          <section key={dateStr} className="flex gap-4 border-b border-[var(--cal-border,#262626)]/60 px-4 py-4 sm:gap-6 sm:px-6">
            <button type="button" onClick={() => { goToDate(d); handleSetView('day'); }}
              className="cal-hover flex w-14 shrink-0 flex-col items-center self-start rounded-xl py-1 hover:bg-[var(--cal-hover,#1F1F1F)]">
              <span className={`text-[11px] font-semibold uppercase tracking-[0.08em] ${isToday ? 'text-white' : 'text-[var(--cal-muted,#818181)]'}`}>{DAYS_S[d.getDay()]}</span>
              <span className={`mt-0.5 flex h-8 w-8 items-center justify-center rounded-full text-[17px] tabular-nums ${isToday ? 'bg-white font-semibold text-black' : 'font-medium text-white'}`}>{d.getDate()}</span>
              <span className="text-[11px] text-[var(--cal-muted,#818181)]">{MONTHS_S[d.getMonth()]}</span>
            </button>
            <div className="min-w-0 flex-1 space-y-1">
              {events.map((apt) => {
                const s = new Date(apt.startTime); const e = new Date(apt.endTime || s);
                const c = catOf(apt.type);
                return (
                  <button key={apt.id} type="button" data-cal-event
                    onClick={(ev) => openEdit(apt, { x: ev.clientX, y: ev.clientY })}
                    className="cal-hover flex w-full flex-wrap items-center gap-x-4 gap-y-1 rounded-xl px-3 py-2.5 text-left hover:bg-[var(--cal-hover,#1F1F1F)]">
                    <span className="w-[150px] shrink-0 text-[12px] tabular-nums text-[var(--cal-muted,#818181)]">{fmtRange(s, e)}</span>
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: c.color }} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-medium text-white">{apt.title}</span>
                      {(apt.location || apt.contact) && (
                        <span className="block truncate text-[12px] text-[var(--cal-muted,#818181)]">
                          {[apt.location, apt.contact ? `${apt.contact.firstName || ''} ${apt.contact.lastName || ''}`.trim() : ''].filter(Boolean).join(' · ')}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 rounded-full border border-[var(--cal-border,#262626)] px-2 py-0.5 text-[11px] text-[var(--cal-sec,#C7C7C7)]">{c.label}</span>
                  </button>
                );
              })}
              {(tasksByDate.get(dateStr) || []).map((t) => (
                <button key={t.id} type="button" onClick={() => taskToggle.mutate(t)}
                  className="cal-hover flex w-full items-center gap-4 rounded-xl px-3 py-2 text-left hover:bg-[var(--cal-hover,#1F1F1F)]">
                  <span className="w-[150px] shrink-0 text-[12px] tabular-nums text-[var(--cal-muted,#818181)]">{t.dueTime || 'Task due'}</span>
                  <span className="h-3.5 w-3.5 shrink-0 rounded-full border border-[#4A4A4A]" />
                  <span className="truncate text-[14px] text-[var(--cal-sec,#C7C7C7)]">{t.title}</span>
                </button>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );

  // ── Anchored popover shell ──
  const popStyle = (width = 420): React.CSSProperties => {
    if (typeof window !== 'undefined' && window.innerWidth < 640) {
      return { left: 8, right: 8, bottom: 8, width: 'auto' };
    }
    // Anchor beside the click; flip to the left near the right edge so the
    // live draft chip stays visible next to the editor.
    const left = anchor.x + 14 + width <= window.innerWidth - 12
      ? anchor.x + 14
      : Math.max(12, anchor.x - width - 14);
    const top = Math.max(12, Math.min(anchor.y - 24, window.innerHeight - 560));
    return { left, top: Math.max(12, top), width };
  };
  const popCls = 'cal-pop fixed z-[70] max-h-[calc(100dvh-24px)] overflow-y-auto rounded-2xl border border-[var(--cal-border,#262626)] bg-[var(--cal-raised,#171717)] shadow-[0_24px_64px_rgba(0,0,0,.6)]';

  const editor = editorOpen && (
    <>
      <div className="fixed inset-0 z-[60]" onClick={requestCloseEditor} aria-hidden />
      <div className={popCls} style={popStyle(420)} role="dialog" aria-label={form.id ? 'Edit event' : 'New event'}>
        <div className="p-4">
          <div className="flex items-start gap-2">
            <input autoFocus value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder={form.type === 'calls' ? 'Call title' : 'Event title'} aria-label="Event title"
              className="min-w-0 flex-1 bg-transparent text-[18px] font-semibold text-white outline-none placeholder:text-[var(--cal-muted,#818181)]" />
            <button type="button" aria-label="Close editor" onClick={requestCloseEditor}
              className={`${iconPill} !h-7 !w-7 shrink-0 rounded-full`}>
              <X className="h-4 w-4" />
            </button>
          </div>

          {!calendarConnected && (
            <div className="mt-3 rounded-xl border border-[#3A3A3A] bg-[var(--cal-panel,#121212)] px-3 py-2.5 text-[12px] leading-snug text-[var(--cal-sec,#C7C7C7)]" role="status">
              <span className="font-semibold text-white">No calendar connected.</span>{' '}
              {syncLoading ? 'Checking your connection…' : 'You can draft this event, but saving is blocked until a calendar is connected.'}{' '}
              <Link to="/settings?tab=outreach" className="font-medium text-white underline underline-offset-2">Connection settings</Link>
            </div>
          )}

          {/* date / time pills */}
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <label className="cal-hover inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--cal-border,#262626)] bg-[var(--cal-panel,#121212)] px-2.5 hover:bg-[var(--cal-hover,#1F1F1F)]">
              <CalendarDays className="h-3.5 w-3.5 text-[var(--cal-muted,#818181)]" />
              <input type="date" value={form.date} aria-label="Event date"
                onChange={(e) => setForm({ ...form, date: e.target.value })}
                className="bg-transparent text-[13px] tabular-nums text-white outline-none" />
            </label>
            <label className="cal-hover inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--cal-border,#262626)] bg-[var(--cal-panel,#121212)] px-2.5 hover:bg-[var(--cal-hover,#1F1F1F)]">
              <Clock className="h-3.5 w-3.5 text-[var(--cal-muted,#818181)]" />
              <input type="time" step={900} value={form.time} aria-label="Start time"
                onChange={(e) => setForm({ ...form, time: e.target.value })}
                className="bg-transparent text-[13px] tabular-nums text-white outline-none" />
            </label>
            <select value={form.duration} aria-label="Duration"
              onChange={(e) => setForm({ ...form, duration: Number(e.target.value) })}
              className="cal-hover h-8 rounded-full border border-[var(--cal-border,#262626)] bg-[var(--cal-panel,#121212)] px-2.5 text-[13px] tabular-nums text-white outline-none hover:bg-[var(--cal-hover,#1F1F1F)]">
              {[15, 30, 45, 60, 90, 120].map((d) => <option key={d} value={d}>{d < 60 ? `${d} min` : `${d / 60} hr${d > 60 ? 's' : ''}`}</option>)}
            </select>
            {draftApt && <span className="text-[12px] tabular-nums text-[var(--cal-muted,#818181)]">Ends {fmtTime(new Date(draftApt.endTime))}</span>}
          </div>

          <div className="mt-3 space-y-2">
            {/* guests */}
            <div className="relative">
              <div className="flex items-center gap-2.5 rounded-xl border border-[var(--cal-border,#262626)] bg-[var(--cal-panel,#121212)] px-3 py-2">
                <User className="h-4 w-4 shrink-0 text-[var(--cal-muted,#818181)]" />
                {form.contactName ? (
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white text-[11px] font-semibold text-black">{form.contactName[0]}</span>
                    <span className="min-w-0 flex-1 truncate text-[13px] text-white">
                      {form.contactName}{form.contactEmail ? <span className="text-[var(--cal-muted,#818181)]"> · {form.contactEmail}</span> : null}
                    </span>
                    <button type="button" aria-label="Remove guest" onClick={() => selectContact(null)} className="cal-hover text-[var(--cal-muted,#818181)] hover:text-white">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </span>
                ) : (
                  <input value={contactSearch} aria-label="Add guests"
                    onFocus={() => setContactDropOpen(true)}
                    onChange={(e) => { setContactSearch(e.target.value); setContactDropOpen(true); }}
                    placeholder="Add guests"
                    className="min-w-0 flex-1 bg-transparent text-[13px] text-white outline-none placeholder:text-[var(--cal-muted,#818181)]" />
                )}
              </div>
              {contactDropOpen && !form.contactName && (
                <div className="cal-menu absolute inset-x-0 top-[calc(100%+4px)] z-10 max-h-48 overflow-y-auto rounded-xl border border-[var(--cal-border,#262626)] bg-[var(--cal-raised,#171717)] p-1 shadow-[0_16px_48px_rgba(0,0,0,.55)]">
                  {crmContacts
                    .filter((c: any) => `${c.firstName} ${c.lastName} ${c.email}`.toLowerCase().includes(contactSearch.toLowerCase()))
                    .slice(0, 8)
                    .map((c: any) => (
                      <button key={c.id} type="button" onClick={() => selectContact(c)} className={menuItem}>
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--cal-hover,#1F1F1F)] text-[11px] font-semibold text-white">{(c.firstName || c.email || '?')[0]}</span>
                        <span className="min-w-0 flex-1 truncate">{c.firstName} {c.lastName}</span>
                        <span className="truncate text-[12px] text-[var(--cal-muted,#818181)]">{c.email}</span>
                      </button>
                    ))}
                  {crmContacts.length === 0 && <p className="px-2.5 py-2 text-[12px] text-[var(--cal-muted,#818181)]">No contacts yet.</p>}
                </div>
              )}
            </div>

            {/* location */}
            <div className="flex items-center gap-2.5 rounded-xl border border-[var(--cal-border,#262626)] bg-[var(--cal-panel,#121212)] px-3 py-2">
              {form.location.toLowerCase().includes('meet') || form.location.toLowerCase().includes('zoom') || form.location.toLowerCase().includes('http')
                ? <Video className="h-4 w-4 shrink-0 text-[var(--cal-muted,#818181)]" />
                : <MapPin className="h-4 w-4 shrink-0 text-[var(--cal-muted,#818181)]" />}
              <input value={form.location} aria-label="Location"
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                placeholder="Add location or meeting link"
                className="min-w-0 flex-1 bg-transparent text-[13px] text-white outline-none placeholder:text-[var(--cal-muted,#818181)]" />
              {!form.location && (
                <button type="button" onClick={() => setForm({ ...form, location: 'https://meet.google.com/new' })}
                  className="cal-hover shrink-0 rounded-full border border-[var(--cal-border,#262626)] px-2 py-0.5 text-[11px] font-medium text-[var(--cal-sec,#C7C7C7)] hover:bg-[var(--cal-hover,#1F1F1F)] hover:text-white">
                  Add Meet link
                </button>
              )}
            </div>

            {/* description */}
            <textarea value={form.description} rows={3} aria-label="Description"
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Add a description"
              className={`${fieldCls} resize-none !rounded-xl !px-3`} />

            {/* color dot + category + status */}
            <div className="flex flex-wrap items-center gap-1.5">
              {Object.entries(CATEGORIES).map(([value, c]) => (
                <button key={value} type="button" title={c.label} aria-label={c.label} aria-pressed={form.type === value}
                  onClick={() => setForm({ ...form, type: value })}
                  className={`cal-hover flex h-7 w-7 items-center justify-center rounded-full ${form.type === value ? 'ring-2 ring-white ring-offset-2 ring-offset-[#171717]' : 'hover:bg-[var(--cal-hover,#1F1F1F)]'}`}>
                  <span className="h-3 w-3 rounded-full" style={{ backgroundColor: c.color }} />
                </button>
              ))}
              <span className="ml-1 text-[12px] text-[var(--cal-sec,#C7C7C7)]">{catOf(form.type).label}</span>
              <select value={form.status} aria-label="Status"
                onChange={(e) => setForm({ ...form, status: e.target.value })}
                className="cal-hover ml-auto h-8 rounded-full border border-[var(--cal-border,#262626)] bg-[var(--cal-panel,#121212)] px-2.5 text-[13px] text-white outline-none hover:bg-[var(--cal-hover,#1F1F1F)]">
                <option value="confirmed">Confirmed</option>
                <option value="tentative">Tentative</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>
          </div>

          <div className="mt-4 flex items-center gap-2">
            {form.id && (
              <button type="button" onClick={() => setDeleteOpen(true)}
                className="cal-hover mr-auto inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-[#FCA5A5] hover:bg-[#FCA5A5]/10">
                <Trash2 className="h-4 w-4" /> Delete
              </button>
            )}
            <span className={form.id ? '' : 'ml-auto'} />
            <button type="button" onClick={requestCloseEditor} className={`${pillBtn} !h-9 !px-4`}>Cancel</button>
            <button type="button" onClick={handleSave} disabled={saveMutation.isPending || !calendarConnected}
              title={!calendarConnected ? 'Saving is blocked until a calendar is connected' : undefined}
              className="cal-hover inline-flex h-9 items-center rounded-full bg-white px-5 text-[13px] font-semibold text-black hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-40">
              {saveMutation.isPending ? 'Saving…' : 'Save'}
            </button>
          </div>
          {!calendarConnected && (
            <p className="mt-2 text-right text-[11px] text-[var(--cal-muted,#818181)]">Save is blocked — no calendar connected.</p>
          )}
        </div>

        {discardOpen && (
          <div className="cal-pop absolute inset-0 z-10 flex items-center justify-center rounded-2xl bg-black/60 p-4" role="alertdialog" aria-label="Discard draft">
            <div className="w-full max-w-[320px] rounded-2xl border border-[var(--cal-border,#262626)] bg-[var(--cal-raised,#171717)] p-4 shadow-[0_24px_64px_rgba(0,0,0,.6)]">
              <p className="text-[15px] font-semibold text-white">Discard {form.id ? 'changes' : 'draft'}?</p>
              <p className="mt-1 text-[13px] leading-snug text-[var(--cal-muted,#818181)]">
                {form.id ? 'Your edits have not been saved.' : 'This 15-minute draft has not been saved.'}
              </p>
              <div className="mt-4 flex justify-end gap-2">
                <button type="button" onClick={() => setDiscardOpen(false)} className={`${pillBtn} !h-9 !px-4`}>Keep editing</button>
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
      <div className={popCls} style={popStyle(420)} role="dialog" aria-label={creator === 'booking' ? 'New booking link' : 'New task'}>
        <div className="p-4">
          <div className="flex items-start gap-2">
            <h2 className="flex-1 text-[16px] font-semibold text-white">{creator === 'booking' ? 'New booking link' : 'New task'}</h2>
            <button type="button" aria-label="Close" onClick={() => setCreator(null)} className={`${iconPill} !h-7 !w-7 rounded-full`}>
              <X className="h-4 w-4" />
            </button>
          </div>
          {creator === 'booking' ? (
            <div className="mt-3 space-y-2">
              <input value={bookingForm.label} aria-label="Booking link label" placeholder="Label (e.g. Free estimate)"
                onChange={(e) => setBookingForm({ ...bookingForm, label: e.target.value })} className={fieldCls} />
              <input value={bookingForm.title} aria-label="Booking page title" placeholder="Page title (e.g. Book a free estimate)"
                onChange={(e) => setBookingForm({ ...bookingForm, title: e.target.value })} className={fieldCls} />
              <textarea value={bookingForm.description} rows={2} aria-label="Booking page description"
                placeholder="What happens when someone books?"
                onChange={(e) => setBookingForm({ ...bookingForm, description: e.target.value })}
                className={`${fieldCls} resize-none`} />
              <div className="flex items-center gap-1.5">
                <span className="text-[12px] text-[var(--cal-muted,#818181)]">Duration</span>
                {[15, 30, 45, 60].map((d) => (
                  <button key={d} type="button" aria-pressed={bookingForm.duration === d}
                    onClick={() => setBookingForm({ ...bookingForm, duration: d })}
                    className={`cal-hover h-8 rounded-full border px-3 text-[13px] tabular-nums ${bookingForm.duration === d ? 'border-white bg-white font-semibold text-black' : 'border-[var(--cal-border,#262626)] bg-[var(--cal-panel,#121212)] text-[var(--cal-sec,#C7C7C7)] hover:bg-[var(--cal-hover,#1F1F1F)] hover:text-white'}`}>
                    {d}m
                  </button>
                ))}
              </div>
              <p className="text-[12px] leading-snug text-[var(--cal-muted,#818181)]">
                Creates a public /book link using your workspace hours{configTimeZone ? ` (${configTimeZone.replace('_', ' ')})` : ''}. Nothing is sent to anyone.
              </p>
            </div>
          ) : (
            <div className="mt-3 space-y-2">
              <input autoFocus value={taskForm.title} aria-label="Task title" placeholder="Task title"
                onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })} className={fieldCls} />
              <div className="flex flex-wrap gap-1.5">
                <label className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--cal-border,#262626)] bg-[var(--cal-panel,#121212)] px-2.5">
                  <CalendarDays className="h-3.5 w-3.5 text-[var(--cal-muted,#818181)]" />
                  <input type="date" value={taskForm.date} aria-label="Task due date"
                    onChange={(e) => setTaskForm({ ...taskForm, date: e.target.value })}
                    className="bg-transparent text-[13px] tabular-nums text-white outline-none" />
                </label>
                <label className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--cal-border,#262626)] bg-[var(--cal-panel,#121212)] px-2.5">
                  <Clock className="h-3.5 w-3.5 text-[var(--cal-muted,#818181)]" />
                  <input type="time" value={taskForm.time} aria-label="Task due time"
                    onChange={(e) => setTaskForm({ ...taskForm, time: e.target.value })}
                    className="bg-transparent text-[13px] tabular-nums text-white outline-none" />
                </label>
                <select value={taskForm.priority} aria-label="Task priority"
                  onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value })}
                  className="h-8 rounded-full border border-[var(--cal-border,#262626)] bg-[var(--cal-panel,#121212)] px-2.5 text-[13px] text-white outline-none">
                  <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
                </select>
              </div>
            </div>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setCreator(null)} className={`${pillBtn} !h-9 !px-4`}>Cancel</button>
            {creator === 'booking' ? (
              <button type="button" disabled={createBooking.isPending} onClick={() => createBooking.mutate()}
                className="cal-hover inline-flex h-9 items-center rounded-full bg-white px-5 text-[13px] font-semibold text-black hover:bg-white/90 disabled:opacity-40">
                {createBooking.isPending ? 'Creating…' : 'Create link'}
              </button>
            ) : (
              <button type="button" disabled={createTask.isPending || !taskForm.title.trim()} onClick={() => createTask.mutate()}
                className="cal-hover inline-flex h-9 items-center rounded-full bg-white px-5 text-[13px] font-semibold text-black hover:bg-white/90 disabled:opacity-40">
                {createTask.isPending ? 'Creating…' : 'Create task'}
              </button>
            )}
          </div>
        </div>
      </div>
    </>
  );

  return (
    <div className="cal-root flex h-full min-h-0 w-full bg-[var(--cal-bg,#0E0E0E)] text-white" style={CAL_VARS}>
      <style>{PAGE_CSS}</style>
      <div className="hidden lg:flex">{sidebar}</div>
      {sidebarOpen && (
        <div className="fixed inset-0 z-[65] lg:hidden">
          <div className="absolute inset-0 bg-black/60" onClick={() => setSidebarOpen(false)} aria-hidden />
          <div className="cal-pop absolute inset-y-0 left-0 shadow-[0_24px_64px_rgba(0,0,0,.6)]">{sidebar}</div>
        </div>
      )}
      <main className="flex min-w-0 flex-1 flex-col bg-[var(--cal-bg,#0E0E0E)]">
        {header}
        {!calendarConnected && !syncLoading && (
          <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-[var(--cal-border,#262626)] bg-[var(--cal-panel,#121212)] px-3 py-2 text-[12px] text-[var(--cal-sec,#C7C7C7)] sm:px-4" role="status">
            <span className="h-1.5 w-1.5 rounded-full bg-[#FCD34D]" />
            <span><span className="font-semibold text-white">No calendar connected.</span> Drafts work, but saving events is blocked until a calendar is connected. Booking links and tasks still work.</span>
            <Link to="/settings?tab=outreach" className="font-medium text-white underline underline-offset-2">Connection settings</Link>
          </div>
        )}
        {view === 'week' && weekView}
        {view === 'day' && dayView}
        {view === 'month' && monthView}
        {view === 'agenda' && agendaView}
      </main>
      {editor}
      {creatorPop}
      {deleteOpen && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4" role="alertdialog" aria-label="Delete event">
          <div className="cal-pop w-full max-w-[340px] rounded-2xl border border-[var(--cal-border,#262626)] bg-[var(--cal-raised,#171717)] p-4 shadow-[0_24px_64px_rgba(0,0,0,.6)]">
            <p className="text-[15px] font-semibold text-white">Delete this event?</p>
            <p className="mt-1 text-[13px] text-[var(--cal-muted,#818181)]">“{form.title}” will be removed from the calendar.</p>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setDeleteOpen(false)} className={`${pillBtn} !h-9 !px-4`}>Cancel</button>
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
