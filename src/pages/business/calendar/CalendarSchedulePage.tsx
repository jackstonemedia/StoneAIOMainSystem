import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft, ChevronRight, Plus, Video, Clock, Calendar as CalIcon,
  X, MapPin, Trash2, Edit2, User, Sparkles, CheckCircle2,
  Share2, Globe, Link as LinkIcon, Tag as TagIcon,
  AlertTriangle, RefreshCw, Keyboard, Copy,
} from 'lucide-react';
import {
  PageFrame,
  Button,
  SearchInput,
  TextField,
  TextAreaField,
  SelectField,
  Checkbox,
  SidePanel,
  ConfirmDialog,
  EmptyState,
  Tag,
} from '../../../components/shared';
import { eventSurfaceStyle, eventDotStyle as calDotStyle, parseCalendarPalette, type CalendarPalette } from './calendarStyle';
import { useInfiniteWindow } from '../../../hooks/useInfiniteWindow';
import { useToast } from '../../../components/ui/Toast';
import { apiClient } from '../../../lib/apiClient';
import { saveAppointment, deleteAppointment, mergeCalendarAppointments } from '../../../lib/appointments';
import type { Appointment } from '../../../types/business';
import { useWorkspaceConfig } from '../../../hooks/useWorkspaceConfig';

// ─── Constants & Configurations ───────────────────────────────────────────────

const MONTHS_FULL = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const MONTHS_SHORT = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const DAYS_HEADER = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAYS_FULL = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export type CalendarViewType = 'month' | 'week' | 'day' | 'agenda' | 'year';

// Appointment categories. Enterprise color discipline lives in
// calendarStyle.ts: one accent by default, graphite / muted-category
// palettes selectable for comparison. Category is always text too.
const EVENT_CATEGORIES: Record<string, { label: string }> = {
  demo: { label: 'Product Demo' },
  meeting: { label: 'Strategy Session' },
  video: { label: 'Virtual Meeting' },
  calls: { label: 'Discovery Call' },
  tasks: { label: 'Internal Sync' },
  consultation: { label: 'Consultation' },
};

function getCategory(type?: string) {
  return EVENT_CATEGORIES[type || 'meeting'] || EVENT_CATEGORIES.meeting;
}

function formatDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// Safely parse local YYYY-MM-DD and optional HH:mm into a local Date object without UTC timezone shifts
function parseLocalDateAndTime(dateStr: string, timeStr: string = '10:00'): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [h, min] = timeStr.split(':').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, h || 0, min || 0, 0, 0);
}

// Unified Slice F: appointment times render in the workspace's configured
// timezone when one is set (Settings → General), not the viewer's browser
// timezone. The page component keeps this in sync from useWorkspaceConfig.
let configuredTimeZone: string | null = null;

function fmtTime(d: Date): string {
  return d.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
    ...(configuredTimeZone ? { timeZone: configuredTimeZone } : {}),
  });
}

function fmtTimeRange(start: Date, end: Date): string {
  return `${fmtTime(start)} – ${fmtTime(end)}`;
}

// Generates 7x5 or 7x6 month grid with Monday as first day of the week
function getMonthGrid(year: number, month: number) {
  const firstDayObj = new Date(year, month, 1);
  let firstDay = firstDayObj.getDay() - 1;
  if (firstDay === -1) firstDay = 6;

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const prevMonthDays = new Date(year, month, 0).getDate();

  const cells: { day: number; isCurrentMonth: boolean; dateStr: string; dateObj: Date }[] = [];

  // Trailing days from previous month
  for (let i = firstDay - 1; i >= 0; i--) {
    const dNum = prevMonthDays - i;
    const prevM = month === 0 ? 11 : month - 1;
    const prevY = month === 0 ? year - 1 : year;
    const dateStr = `${prevY}-${String(prevM + 1).padStart(2, '0')}-${String(dNum).padStart(2, '0')}`;
    cells.push({
      day: dNum,
      isCurrentMonth: false,
      dateStr,
      dateObj: new Date(prevY, prevM, dNum),
    });
  }

  // Days of current month
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    cells.push({
      day: d,
      isCurrentMonth: true,
      dateStr,
      dateObj: new Date(year, month, d),
    });
  }

  // Leading days into next month to complete the 7-column grid
  let nextDay = 1;
  while (cells.length % 7 !== 0 || cells.length < 35) {
    const nextM = month === 11 ? 0 : month + 1;
    const nextY = month === 11 ? year + 1 : year;
    const dateStr = `${nextY}-${String(nextM + 1).padStart(2, '0')}-${String(nextDay).padStart(2, '0')}`;
    cells.push({
      day: nextDay,
      isCurrentMonth: false,
      dateStr,
      dateObj: new Date(nextY, nextM, nextDay),
    });
    nextDay++;
  }

  return cells;
}

// Get 7 days of the current week (Monday to Sunday)
function getWeekDays(currentDate: Date) {
  const d = new Date(currentDate);
  let day = d.getDay() - 1;
  if (day === -1) day = 6;
  
  const monday = new Date(d);
  monday.setDate(d.getDate() - day);
  monday.setHours(0, 0, 0, 0);

  const days: { dateObj: Date; dateStr: string; dayName: string; dayNum: number }[] = [];
  for (let i = 0; i < 7; i++) {
    const date = new Date(monday);
    date.setDate(monday.getDate() + i);
    days.push({
      dateObj: date,
      dateStr: formatDateKey(date),
      dayName: DAYS_HEADER[i],
      dayNum: date.getDate(),
    });
  }
  return days;
}

// ── Vertical Column Week Layout Calculator ───────────────────────────────────
interface DayColumnLayoutEvent {
  appointment: Appointment;
  top: number;
  height: number;
  startMinutes: number;
  endMinutes: number;
  leftPercent: number;
  widthPercent: number;
  zIndex: number;
}

function computeDayColumnLayout(events: Appointment[], hourHeight: number = 60): DayColumnLayoutEvent[] {
  if (!events || events.length === 0) return [];

  const parsed = events.map(apt => {
    const s = new Date(apt.startTime);
    const e = new Date(apt.endTime || apt.startTime);
    const startMinutes = s.getHours() * 60 + s.getMinutes();
    let endMinutes = e.getHours() * 60 + e.getMinutes();
    if (endMinutes <= startMinutes) {
      endMinutes = startMinutes + 30; // default 30 min duration
    }
    const top = (startMinutes / 60) * hourHeight;
    const height = Math.max(26, ((endMinutes - startMinutes) / 60) * hourHeight - 2);
    return {
      appointment: apt,
      startMinutes,
      endMinutes,
      top,
      height,
      column: 0,
    };
  }).sort((a, b) => a.startMinutes - b.startMinutes || (b.endMinutes - b.startMinutes) - (a.endMinutes - a.startMinutes));

  // Group into clusters of overlapping events
  const clusters: (typeof parsed)[] = [];
  let currentCluster: typeof parsed = [];
  let clusterEnd = -1;

  for (const ev of parsed) {
    if (currentCluster.length === 0) {
      currentCluster.push(ev);
      clusterEnd = ev.endMinutes;
    } else if (ev.startMinutes < clusterEnd) {
      currentCluster.push(ev);
      clusterEnd = Math.max(clusterEnd, ev.endMinutes);
    } else {
      clusters.push(currentCluster);
      currentCluster = [ev];
      clusterEnd = ev.endMinutes;
    }
  }
  if (currentCluster.length > 0) {
    clusters.push(currentCluster);
  }

  // Allocate side-by-side columns inside each overlapping cluster
  const result: DayColumnLayoutEvent[] = [];
  for (const cluster of clusters) {
    const columns: number[] = [];

    for (const ev of cluster) {
      let placed = false;
      for (let i = 0; i < columns.length; i++) {
        if (columns[i] <= ev.startMinutes) {
          ev.column = i;
          columns[i] = ev.endMinutes;
          placed = true;
          break;
        }
      }
      if (!placed) {
        ev.column = columns.length;
        columns.push(ev.endMinutes);
      }
    }

    const totalCols = Math.max(1, columns.length);
    for (const ev of cluster) {
      const leftPercent = (ev.column / totalCols) * 100;
      const widthPercent = (1 / totalCols) * 100;
      result.push({
        appointment: ev.appointment,
        top: ev.top,
        height: ev.height,
        startMinutes: ev.startMinutes,
        endMinutes: ev.endMinutes,
        leftPercent,
        widthPercent,
        zIndex: 10 + ev.column,
      });
    }
  }

  return result;
}

// Form row label, one type scale
const FormRow = ({ label, icon: Icon, required, children }: any) => (
  <div className="space-y-1.5">
    <label className="text-caption font-medium text-[var(--text-muted)] flex items-center gap-1.5">
      {Icon && <Icon className="w-3.5 h-3.5 text-text-muted" />}
      {label}
      {required && <span className="text-[var(--ds-danger)]">*</span>}
    </label>
    {children}
  </div>
);

const EMPTY_FORM = {
  id: '',
  title: '',
  type: 'demo',
  date: '',
  time: '10:00',
  duration: 30,
  contactId: '',
  contactName: '',
  contactEmail: '',
  contactPhone: '',
  locationType: 'Google Meet',
  location: 'https://meet.google.com/new',
  description: '',
  status: 'confirmed',
  isShared: true,
  isPublic: false,
};

export default function CalendarSchedulePage() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: workspaceConfig } = useWorkspaceConfig();
  const configTimeZone = workspaceConfig?.timezone ?? null;
  if (configuredTimeZone !== configTimeZone) configuredTimeZone = configTimeZone;

  // ── State ──
  const [searchParams, setSearchParams] = useSearchParams();
  const paramView = searchParams.get('view') as CalendarViewType | null;
  const [currentDate, setCurrentDate] = useState<Date>(new Date());
  const [view, setView] = useState<CalendarViewType>(() => {
    if (paramView && ['month', 'week', 'day', 'agenda', 'year'].includes(paramView)) {
      return paramView;
    }
    return 'month';
  });

  useEffect(() => {
    const pv = searchParams.get('view') as CalendarViewType | null;
    if (pv && ['month', 'week', 'day', 'agenda', 'year'].includes(pv) && pv !== view) {
      setView(pv);
    }
  }, [searchParams, view]);

  const handleSetView = (nextView: CalendarViewType) => {
    setView(nextView);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('view', nextView);
    setSearchParams(nextParams, { replace: true });
  };

  const palette: CalendarPalette = parseCalendarPalette(searchParams.get('palette'));
  const setPalette = (next: CalendarPalette) => {
    const nextParams = new URLSearchParams(searchParams);
    if (next === 'accent') nextParams.delete('palette'); else nextParams.set('palette', next);
    setSearchParams(nextParams, { replace: true });
  };
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  
  // Local modifications state: tracks in-place edits, creations, and deletions
  const [editedEvents, setEditedEvents] = useState<Record<string, Appointment>>({});
  const [createdEvents, setCreatedEvents] = useState<Appointment[]>([]);
  const [deletedEventIds, setDeletedEventIds] = useState<string[]>([]);

  // Day Schedule Inspector Drawer
  const [dayDetailDate, setDayDetailDate] = useState<Date | null>(null);

  // Slide-over & Delete State for Appointment Creation/Editing
  const [panelOpen, setPanelOpen] = useState<'appointment' | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Appointment | null>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM, date: formatDateKey(new Date()) });

  // Contact Lookup Dropdown
  const [contactSearch, setContactSearch] = useState('');
  const [contactDropOpen, setContactDropOpen] = useState(false);
  const contactRef = useRef<HTMLDivElement>(null);
  const searchWrapRef = useRef<HTMLSpanElement>(null);

  // ⌘K opens the command palette (see menus/ins-outs section below).

  // Close dropdowns on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (contactRef.current && !contactRef.current.contains(e.target as Node)) {
        setContactDropOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // ── Data Queries ──
  // Loading / error are real states, never swallowed into a fake
  // "no events" void (enterprise pass 2026-12-30).
  const {
    data: serverAppointments = [],
    isLoading: appointmentsLoading,
    isError: appointmentsError,
    refetch: refetchAppointments,
  } = useQuery<Appointment[]>({
    queryKey: ['appointments'],
    queryFn: async () => {
      const { data } = await apiClient.get('/business/appointments');
      return Array.isArray(data) ? data : [];
    },
  });

  const { data: crmContacts = [] } = useQuery<any[]>({
    queryKey: ['crm', 'contacts-lookup'],
    queryFn: async () => {
      try {
        const { data } = await apiClient.get('/crm/contacts');
        return data?.contacts || (Array.isArray(data) ? data : []);
      } catch {
        return [];
      }
    },
  });

  // Combined events with accurate in-place edits and additions.
  // mergeCalendarAppointments dedupes by id: a just-created meeting lives in
  // createdEvents AND (after the invalidate refetch) in serverAppointments —
  // concatenating both rendered it twice (Jack, 2026-12-18). Server wins.
  const allEvents = useMemo(
    () => mergeCalendarAppointments(serverAppointments, createdEvents, editedEvents, deletedEventIds),
    [serverAppointments, editedEvents, createdEvents, deletedEventIds],
  );

  // ── Mutations ──
  const saveMutation = useMutation({
    // saveAppointment throws on a failed POST/PUT — the error reaches
    // onError below (honest error toast, nothing added). It must never
    // return a local id for a failed save: that is how phantom
    // appointments and false "Appointment scheduled" toasts happened.
    mutationFn: (payload: any) => saveAppointment(payload),
    onSuccess: (saved: Appointment) => {
      const isEdit = Boolean(form.id);
      if (isEdit) {
        // Update in-place in editedEvents map
        setEditedEvents(prev => ({
          ...prev,
          [saved.id]: saved,
        }));
        // If it was created in this session, also update the created list
        setCreatedEvents(prev => prev.map(a => (a.id === saved.id ? saved : a)));
      } else {
        // Add new appointment to created list
        setCreatedEvents(prev => [saved, ...prev]);
      }

      qc.invalidateQueries({ queryKey: ['appointments'] });
      toast('success', isEdit ? 'Appointment updated' : 'Appointment scheduled', `"${saved.title}" has been saved.`);
      setPanelOpen(null);
    },
    onError: (err: any) => toast('error', 'Action failed', err?.response?.data?.error || err?.message),
  });

  const deleteMutation = useMutation({
    // deleteAppointment throws on failure (Tranche A fix 19) — the old
    // mutationFn swallowed the DELETE error and returned the id anyway, so
    // onSuccess always ran and "Appointment deleted" toasted for a delete
    // the server never performed. Now a failed delete reaches onError and
    // the appointment stays listed.
    mutationFn: (id: string) => deleteAppointment(id),
    onSuccess: (deletedId) => {
      setDeletedEventIds(prev => [...prev, deletedId]);
      setEditedEvents(prev => {
        const next = { ...prev };
        delete next[deletedId];
        return next;
      });
      setCreatedEvents(prev => prev.filter(a => a.id !== deletedId));
      qc.invalidateQueries({ queryKey: ['appointments'] });
      toast('success', 'Appointment deleted', 'The appointment has been removed.');
      setDeleteTarget(null);
      setPanelOpen(null);
    },
    onError: (err: any) => toast('error', 'Delete failed', err?.response?.data?.error || err?.message),
  });

  // ── Date Computations ──
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const todayObj = new Date();
  const todayStr = formatDateKey(todayObj);

  // Period Navigation
  const handlePrev = () => {
    const d = new Date(currentDate);
    if (view === 'month') d.setMonth(d.getMonth() - 1);
    else if (view === 'week') d.setDate(d.getDate() - 7);
    else if (view === 'day') d.setDate(d.getDate() - 1);
    else if (view === 'agenda') d.setMonth(d.getMonth() - 1);
    else if (view === 'year') d.setFullYear(d.getFullYear() - 1);
    setCurrentDate(d);
  };

  const handleNext = () => {
    const d = new Date(currentDate);
    if (view === 'month') d.setMonth(d.getMonth() + 1);
    else if (view === 'week') d.setDate(d.getDate() + 7);
    else if (view === 'day') d.setDate(d.getDate() + 1);
    else if (view === 'agenda') d.setMonth(d.getMonth() + 1);
    else if (view === 'year') d.setFullYear(d.getFullYear() + 1);
    setCurrentDate(d);
  };

  const jumpToday = () => setCurrentDate(new Date());

  const monthGrid = useMemo(() => getMonthGrid(year, month), [year, month]);
  const weekDays = useMemo(() => getWeekDays(currentDate), [currentDate]);

  // Dynamic Date Range Subtitle Text
  const dateRangeSubtitle = useMemo(() => {
    if (view === 'month') {
      const lastDay = new Date(year, month + 1, 0).getDate();
      return `${MONTHS_SHORT[month]} 1, ${year} – ${MONTHS_SHORT[month]} ${lastDay}, ${year}`;
    }
    if (view === 'week') {
      const start = weekDays[0].dateObj;
      const end = weekDays[6].dateObj;
      return `${MONTHS_SHORT[start.getMonth()]} ${start.getDate()} – ${MONTHS_SHORT[end.getMonth()]} ${end.getDate()}, ${end.getFullYear()}`;
    }
    if (view === 'day') {
      const dayName = DAYS_FULL[currentDate.getDay() === 0 ? 6 : currentDate.getDay() - 1];
      return `${dayName}, ${MONTHS_FULL[month]} ${currentDate.getDate()}, ${year}`;
    }
    if (view === 'agenda') {
      return `Upcoming schedule for ${MONTHS_FULL[month]} ${year}`;
    }
    return `Full Year Calendar Overview (${year})`;
  }, [view, year, month, currentDate, weekDays]);

  // Main Header Title
  const headerTitle = useMemo(() => {
    if (view === 'year') return `${year}`;
    if (view === 'day') return `${MONTHS_FULL[month]} ${currentDate.getDate()}, ${year}`;
    return `${MONTHS_FULL[month]} ${year}`;
  }, [view, month, year, currentDate]);

  // Filtered appointments by search query
  const filteredAppointments = useMemo(() => {
    return allEvents.filter(apt => {
      if (apt.status === 'cancelled') return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchTitle = apt.title?.toLowerCase().includes(q);
        const matchLocation = apt.location?.toLowerCase().includes(q);
        const matchDesc = apt.description?.toLowerCase().includes(q);
        const matchContact = `${apt.contact?.firstName || ''} ${apt.contact?.lastName || ''} ${apt.contact?.email || ''}`.toLowerCase().includes(q);
        return matchTitle || matchLocation || matchDesc || matchContact;
      }
      return true;
    });
  }, [allEvents, searchQuery]);

  // Group appointments by date string
  const appointmentsByDate = useMemo(() => {
    const map = new Map<string, Appointment[]>();
    for (const apt of filteredAppointments) {
      if (!apt.startTime) continue;
      const key = formatDateKey(new Date(apt.startTime));
      const list = map.get(key) || [];
      list.push(apt);
      list.sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
      map.set(key, list);
    }
    return map;
  }, [filteredAppointments]);

  // Appointments for the selected day in inspector drawer
  const dayDetailEvents = useMemo(() => {
    if (!dayDetailDate) return [];
    return appointmentsByDate.get(formatDateKey(dayDetailDate)) || [];
  }, [dayDetailDate, appointmentsByDate]);

  // Agenda is upcoming: past days drop off (search still finds them).
  const agendaGroups = useMemo(
    () =>
      Array.from(appointmentsByDate.entries())
        .filter(([dateKey]) => searchQuery.trim() || dateKey >= todayStr)
        .sort(([a], [b]) => a.localeCompare(b)),
    [appointmentsByDate, searchQuery, todayStr],
  );
  const {
    visibleCount: agendaVisible,
    sentinelRef: agendaSentinelRef,
    hasMore: agendaHasMore,
  } = useInfiniteWindow(agendaGroups.length, 14);

  const copyBookingLink = async () => {
    try {
      const { data } = await apiClient.get('/workspaces');
      const current = (data as any[]).find((w) => w.isCurrent) ?? (data as any[])[0];
      if (!current?.id) throw new Error('No workspace found');
      const url = `${window.location.origin}/book/${current.id}`;
      await navigator.clipboard.writeText(url);
      toast('success', 'Booking link copied!', url);
    } catch {
      toast('error', 'Could not copy booking link', 'Your workspace could not be loaded. Try again.');
    }
  };

  // ── Appointment Form Openers ──
  const openCreateAppointment = (dateStr?: string, timeStr?: string) => {
    setForm({
      ...EMPTY_FORM,
      date: dateStr || (dayDetailDate ? formatDateKey(dayDetailDate) : formatDateKey(currentDate)),
      time: timeStr || '10:00',
    });
    setContactSearch('');
    setPanelOpen('appointment');
  };

  const openEditAppointment = (apt: Appointment) => {
    setSelectedEventId(apt.id);
    const s = new Date(apt.startTime);
    const e = new Date(apt.endTime || apt.startTime);
    const dur = Math.max(15, Math.round((e.getTime() - s.getTime()) / 60000));
    const cn = apt.contact ? `${apt.contact.firstName || ''} ${apt.contact.lastName || ''}`.trim() : '';
    setForm({
      id: apt.id,
      title: apt.title,
      type: apt.type || 'demo',
      date: formatDateKey(s),
      time: `${String(s.getHours()).padStart(2, '0')}:${String(s.getMinutes()).padStart(2, '0')}`,
      duration: dur,
      contactId: apt.contactId || '',
      contactName: cn,
      contactEmail: apt.contact?.email || '',
      contactPhone: apt.contact?.phone || '',
      locationType: apt.location?.toLowerCase().includes('zoom') ? 'Zoom' : apt.location?.toLowerCase().includes('teams') ? 'Microsoft Teams' : apt.location?.toLowerCase().includes('phone') ? 'Phone Call' : 'Google Meet',
      location: apt.location || 'Google Meet',
      description: apt.description || '',
      status: apt.status || 'confirmed',
      isShared: (apt as any).isShared ?? true,
      isPublic: (apt as any).isPublic ?? false,
    });
    setContactSearch(cn);
    setPanelOpen('appointment');
  };

  const handleSaveAppointment = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!form.title.trim() || !form.date || !form.time) {
      toast('warning', 'Missing required fields', 'Please enter an appointment title, date, and start time.');
      return;
    }
    const sDate = parseLocalDateAndTime(form.date, form.time);
    const eDate = new Date(sDate.getTime() + form.duration * 60000);

    saveMutation.mutate({
      id: form.id || undefined,
      title: form.title,
      type: form.type,
      location: form.location,
      contactId: form.contactId || undefined,
      contactName: form.contactName || undefined,
      contactEmail: form.contactEmail || undefined,
      contactPhone: form.contactPhone || undefined,
      startTime: sDate.toISOString(),
      endTime: eDate.toISOString(),
      description: form.description,
      status: form.status,
      isShared: form.isShared,
      isPublic: form.isPublic,
      contact: form.contactName ? {
        firstName: form.contactName.split(' ')[0] || '',
        lastName: form.contactName.split(' ').slice(1).join(' ') || '',
        email: form.contactEmail,
        phone: form.contactPhone,
      } : undefined,
    });
  };

  const selectContact = (c: any) => {
    if (!c) {
      setForm(prev => ({ ...prev, contactId: '', contactName: '', contactEmail: '', contactPhone: '' }));
      setContactSearch('');
      return;
    }
    const name = `${c.firstName || ''} ${c.lastName || ''}`.trim() || c.email || 'Contact';
    setForm(prev => ({
      ...prev,
      contactId: c.id,
      contactName: name,
      contactEmail: c.email || '',
      contactPhone: c.phone || '',
      title: prev.title || `Appointment with ${name}`,
    }));
    setContactSearch(name);
    setContactDropOpen(false);
  };

  // Week view scroll ref & real-time indicator
  const weekScrollRef = useRef<HTMLDivElement>(null);
  const [currentTimeMinutes, setCurrentTimeMinutes] = useState(() => {
    const n = new Date();
    return n.getHours() * 60 + n.getMinutes();
  });

  useEffect(() => {
    const timer = setInterval(() => {
      const n = new Date();
      setCurrentTimeMinutes(n.getHours() * 60 + n.getMinutes());
    }, 60000);
    return () => clearInterval(timer);
  }, []);

  // Auto-scroll week view to 8:00 AM (or 1h before current time) on mount/switch
  useEffect(() => {
    if (view !== 'week') return;
    // rAF: the 1440px grid must lay out before scrollTop sticks, and
    // re-run when appointments arrive (skeleton -> grid swap).
    const raf = requestAnimationFrame(() => {
      if (!weekScrollRef.current) return;
      const curHour = new Date().getHours();
      const targetHour = Math.max(0, curHour >= 7 && curHour <= 19 ? curHour - 1 : 7);
      weekScrollRef.current.scrollTop = targetHour * 60;
    });
    return () => cancelAnimationFrame(raf);
  }, [view, appointmentsLoading]);

  // Click-to-create in vertical week column
  const handleColumnClick = (dateStr: string, e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const offsetY = e.clientY - rect.top;
    const totalMinutes = Math.max(0, Math.min(1439, Math.floor(offsetY)));
    const snappedMinutes = Math.floor(totalMinutes / 15) * 15;
    const hour = Math.floor(snappedMinutes / 60);
    const min = snappedMinutes % 60;
    const timeStr = `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
    openCreateAppointment(dateStr, timeStr);
  };

  // Day cell click handler in Month View -> opens Day Schedule Inspector
  const handleDayClick = (cellDate: Date) => {
    setDayDetailDate(cellDate);
  };

  // ── Menus / ins & outs (enterprise pass) ─────────────────────────────
  // One restraint rule: every overlay is neutral surface + border +
  // shadow-luxury, 120ms fade/scale, Esc closes, arrows move, Enter acts.
  const [paletteMenuOpen, setPaletteMenuOpen] = useState(false);
  const paletteMenuRef = useRef<HTMLDivElement>(null);
  const [contextMenu, setContextMenu] = useState<{ apt: Appointment; x: number; y: number } | null>(null);
  const [hoverEvent, setHoverEvent] = useState<{ apt: Appointment; x: number; y: number } | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false); // command palette
  const [paletteQuery, setPaletteQuery] = useState('');
  const [paletteIndex, setPaletteIndex] = useState(0);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const openContextMenu = (apt: Appointment, e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation();
    setHoverEvent(null); setSelectedEventId(apt.id);
    setContextMenu({ apt, x: Math.min(e.clientX, window.innerWidth - 232), y: Math.min(e.clientY, window.innerHeight - 260) });
  };
  const showHover = (apt: Appointment, e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setHoverEvent({
      apt, x: Math.min(r.left, window.innerWidth - 292), y: Math.min(r.bottom + 6, window.innerHeight - 190),
    }), 350);
  };
  const hideHover = () => { if (hoverTimer.current) clearTimeout(hoverTimer.current); setHoverEvent(null); };
  const eventKeyDown = (apt: Appointment) => (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); openEditAppointment(apt); }
    if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      e.preventDefault(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      setSelectedEventId(apt.id); setContextMenu({ apt, x: r.left, y: r.bottom + 4 });
    }
  };
  const eventA11y = (apt: Appointment) => ({
    role: 'button' as const, tabIndex: 0,
    'aria-label': `${apt.title}, ${fmtTime(new Date(apt.startTime))}. Enter to edit, right-click for actions.`,
    onKeyDown: eventKeyDown(apt),
    onContextMenu: (e: React.MouseEvent) => openContextMenu(apt, e),
    onMouseEnter: (e: React.MouseEvent) => showHover(apt, e),
    onMouseLeave: hideHover,
    onFocus: () => setSelectedEventId(apt.id),
  });

  const commands = [
    { id: 'new', label: 'New event', hint: 'N', run: () => openCreateAppointment() },
    { id: 'today', label: 'Go to today', hint: 'T', run: jumpToday },
    { id: 'month', label: 'Month view', hint: 'M', run: () => handleSetView('month') },
    { id: 'week', label: 'Week view', hint: 'W', run: () => handleSetView('week') },
    { id: 'day', label: 'Day view', hint: 'D', run: () => handleSetView('day') },
    { id: 'agenda', label: 'Agenda view', hint: 'A', run: () => handleSetView('agenda') },
    { id: 'year', label: 'Year view', hint: 'Y', run: () => handleSetView('year') },
    { id: 'booking', label: 'Copy booking link', hint: '', run: copyBookingLink },
    { id: 'shortcuts', label: 'Keyboard shortcuts', hint: '?', run: () => setShortcutsOpen(true) },
  ].filter(c => c.label.toLowerCase().includes(paletteQuery.toLowerCase()));

  // Global shortcuts; never steal keys from inputs/panels.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault(); setPaletteQuery(''); setPaletteIndex(0); setPaletteOpen(v => !v); return;
      }
      if (e.key === 'Escape') { setContextMenu(null); setPaletteOpen(false); setShortcutsOpen(false); setPaletteMenuOpen(false); hideHover(); return; }
      if (typing || panelOpen || dayDetailDate || paletteOpen) return;
      const k = e.key.toLowerCase();
      if (k === 'n') openCreateAppointment();
      else if (k === 't') jumpToday();
      else if (k === 'm') handleSetView('month');
      else if (k === 'w') handleSetView('week');
      else if (k === 'd') handleSetView('day');
      else if (k === 'a') handleSetView('agenda');
      else if (k === 'y') handleSetView('year');
      else if (e.key === '?') setShortcutsOpen(true);
      else if (e.key === 'ArrowLeft') handlePrev();
      else if (e.key === 'ArrowRight') handleNext();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (paletteMenuRef.current && !paletteMenuRef.current.contains(e.target as Node)) setPaletteMenuOpen(false);
      setContextMenu(null);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  return (
    <PageFrame
      tabs={[
        { id: 'month', label: 'Month' },
        { id: 'week', label: 'Week' },
        { id: 'day', label: 'Day' },
        { id: 'agenda', label: 'Agenda' },
        { id: 'year', label: 'Year' },
      ]}
      activeTab={view}
      onTabChange={(id) => handleSetView(id as CalendarViewType)}
      count={`${filteredAppointments.length} appointment${filteredAppointments.length === 1 ? '' : 's'}`}
      search={
        <span ref={searchWrapRef} className="contents">
          <SearchInput
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search calendar"
            className="w-[140px] sm:w-[220px]"
          />
        </span>
      }
      mainAction={
        <Button
          variant="primary"
          icon={<Plus className="w-4 h-4" aria-hidden />}
          onClick={() => openCreateAppointment()}
        >
          Add Event
        </Button>
      }
      menuGroups={[
        {
          label: 'Data',
          items: [
            {
              id: 'booking-link',
              label: 'Copy booking link',
              icon: <LinkIcon className="w-4 h-4" aria-hidden />,
              onSelect: copyBookingLink,
            },
          ],
        },
      ]}
      banner={
        <div className="shrink-0 flex items-center justify-between gap-2 px-3 sm:px-4 py-2 bg-[var(--sidebar-bg)]">
          <div className="min-w-0">
            <h2 className="text-body-lg font-semibold text-[var(--sidebar-text-main)] truncate leading-tight">
              {headerTitle}
            </h2>
            <p className="text-caption text-[var(--sidebar-text-muted)] truncate">
              {dateRangeSubtitle}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <div ref={paletteMenuRef} className="relative hidden sm:block">
              <Button aria-haspopup="menu" aria-expanded={paletteMenuOpen} onClick={() => setPaletteMenuOpen(v => !v)}>
                {palette === 'accent' ? 'Accent' : palette === 'graphite' ? 'Graphite' : 'Muted'}
              </Button>
              {paletteMenuOpen && (
                <div role="menu" aria-label="Event color palette" className="cal-pop absolute right-0 top-full mt-1.5 w-56 z-40 bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] shadow-[var(--shadow-luxury)] p-1">
                  {([
                    ['accent', 'Accent', 'One steel accent. Recommended.'],
                    ['graphite', 'Graphite', 'No hue. Fill and weight only.'],
                    ['muted', 'Muted categories', 'Slate-family hue per category.'],
                  ] as [CalendarPalette, string, string][]).map(([id, label, desc]) => (
                    <Button key={id} role="menuitemradio" aria-checked={palette === id} variant="quiet"
                      className="w-full h-auto justify-start text-left px-2.5 py-2 bg-transparent hover:bg-[var(--surface-hover)] whitespace-normal"
                      onClick={() => { setPalette(id); setPaletteMenuOpen(false); }}>
                      <span className="block w-full">
                        <span className="flex items-center justify-between text-body font-medium text-[var(--text-main)]">{label}{palette === id && <span aria-hidden>✓</span>}</span>
                        <span className="block text-caption text-[var(--text-muted)]">{desc}</span>
                      </span>
                    </Button>
                  ))}
                </div>
              )}
            </div>
            <Button iconOnly aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)"
              icon={<Keyboard className="w-4 h-4" aria-hidden />} onClick={() => setShortcutsOpen(true)} />
            <Button
              iconOnly
              aria-label="Previous period"
              title="Previous"
              icon={<ChevronLeft className="w-4 h-4" aria-hidden />}
              onClick={handlePrev}
            />
            <Button onClick={jumpToday}>Today</Button>
            <Button
              iconOnly
              aria-label="Next period"
              title="Next"
              icon={<ChevronRight className="w-4 h-4" aria-hidden />}
              onClick={handleNext}
            />
          </div>
        </div>
      }
    >
      {/* ── Main content: full-bleed flush to bars ────────── */}
      <div className="cal-scroll flex-1 overflow-auto w-full relative flex flex-col min-h-0 select-none">
        {appointmentsError && (
          <div role="alert" className="shrink-0 flex flex-wrap items-center gap-3 px-4 py-2.5 bg-[var(--ds-danger-bg)] text-body">
            <AlertTriangle className="w-4 h-4 text-[var(--ds-danger)] shrink-0" aria-hidden />
            <span className="text-[var(--text-main)]">Calendar could not be loaded. Events below may be missing — this is not an empty calendar.</span>
            <Button icon={<RefreshCw className="w-4 h-4" aria-hidden />} onClick={() => refetchAppointments()}>Retry</Button>
          </div>
        )}
        {!appointmentsLoading && !appointmentsError && filteredAppointments.length === 0 && view !== 'agenda' && (
          <div className="shrink-0 flex flex-wrap items-center gap-3 px-4 py-2.5 border-b border-[color-mix(in_srgb,var(--border)_55%,transparent)] text-body">
            <CalIcon className="w-4 h-4 text-[var(--text-muted)] shrink-0" aria-hidden />
            <span className="text-[var(--text-muted)]">{searchQuery ? `No events match “${searchQuery}”.` : 'No events scheduled yet. Add one, or share your booking link and let clients pick a time.'}</span>
            {searchQuery
              ? <Button onClick={() => setSearchQuery('')}>Clear search</Button>
              : <><Button variant="primary" icon={<Plus className="w-4 h-4" aria-hidden />} onClick={() => openCreateAppointment()}>Add Event</Button>
                  <Button icon={<LinkIcon className="w-4 h-4" aria-hidden />} onClick={copyBookingLink}>Copy booking link</Button></>}
          </div>
        )}
        {appointmentsLoading ? (
          <div aria-busy="true" aria-label="Loading calendar" className="flex-1 p-4 grid grid-cols-7 gap-px">
            {Array.from({ length: 35 }).map((_, i) => (
              <div key={i} className="min-h-[92px] p-2 space-y-2">
                <div className="skeleton w-6 h-6 rounded-full" />
                {i % 3 === 0 && <div className="skeleton h-5 w-full rounded" />}
                {i % 5 === 0 && <div className="skeleton h-5 w-3/4 rounded" />}
              </div>
            ))}
          </div>
        ) : (<>

        {/* ── 1. MONTH VIEW ───────────────────────────────────────────── */}
        {view === 'month' && (
          <div className="flex-1 flex flex-col min-h-full">
            {/* Weekday Header */}
            <div className="grid grid-cols-7 bg-[var(--sidebar-bg)] sticky top-0 z-10">
              {DAYS_HEADER.map(d => (
                <div key={d} className="py-2.5 px-3 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)]">
                  {d}
                </div>
              ))}
            </div>

            {/* 7-Column Days Grid */}
            <div className="grid grid-cols-7 divide-x divide-y divide-[color-mix(in_srgb,var(--border)_55%,transparent)] flex-1">
              {monthGrid.map((cell, idx) => {
                const dayEvents = appointmentsByDate.get(cell.dateStr) || [];
                const isToday = cell.dateStr === todayStr;
                const isSelected = dayDetailDate && cell.dateStr === formatDateKey(dayDetailDate);

                return (
                  <div
                    key={idx}
                    onClick={() => handleDayClick(cell.dateObj)}
                    className={`min-h-[92px] sm:min-h-[112px] p-2 flex flex-col hover:bg-[var(--surface-hover)] transition-colors cursor-pointer group ${
                      !cell.isCurrentMonth ? 'opacity-40' : ''
                    } ${isSelected ? 'shadow-[inset_0_0_0_2px_var(--text-main)]' : ''}`}
                  >
                    {/* Top: Day Number & Day schedule quick trigger */}
                    <div className="flex items-center justify-between mb-1.5">
                      <span
                        className={`text-caption w-6 h-6 rounded-full flex items-center justify-center ${
                          isToday
                            ? 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] font-semibold'
                            : cell.isCurrentMonth
                            ? 'text-[var(--text-main)] font-medium'
                            : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {cell.day}
                      </span>

                      {/* Hover Add Button */}
                      <Button
                        iconOnly
                        aria-label="Add event to this day"
                        title="Add event to this day"
                        icon={<Plus className="w-4 h-4" aria-hidden />}
                        className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 w-6 h-6"
                        onClick={(e) => {
                          e.stopPropagation();
                          openCreateAppointment(cell.dateStr, '10:00');
                        }}
                      />
                    </div>

                    {/* Event Pills List inside Cell */}
                    <div className="space-y-1 flex-1 overflow-hidden">
                      {dayEvents.slice(0, 4).map(apt => {
                        const s = new Date(apt.startTime);

                        return (
                          <div
                            key={apt.id}
                            onClick={e => {
                              e.stopPropagation();
                              openEditAppointment(apt);
                            }}
                            style={eventSurfaceStyle(apt.type, { palette, status: apt.status, selected: selectedEventId === apt.id })}
                            className="cal-event px-2 py-1 rounded-[var(--radius-control)] text-caption font-medium flex items-center justify-between gap-1 truncate cursor-pointer" {...eventA11y(apt)}
                          >
                            <div className="flex items-center gap-1.5 min-w-0 truncate">
                              <span className="w-1.5 h-1.5 rounded-full shrink-0" style={calDotStyle(apt.type, palette)} />
                              <span className="truncate">{apt.title}</span>
                            </div>
                            <span className="text-caption opacity-80 shrink-0 ml-1 tabular-nums">
                              {fmtTime(s)}
                            </span>
                          </div>
                        );
                      })}

                      {dayEvents.length > 4 && (
                        <Button
                          className="h-6 px-2 text-caption self-start"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDayClick(cell.dateObj);
                          }}
                        >
                          +{dayEvents.length - 4} more
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ── 2. VERTICAL COLUMN WEEK VIEW ────────────────────────────── */}
        {view === 'week' && (
          <div className="flex-1 flex flex-col min-h-0 bg-bg select-none">
            {/* Sticky Week Header */}
            <div className="flex bg-[var(--sidebar-bg)] sticky top-0 z-20">
              {/* Timezone Gutter */}
              <div className="w-16 shrink-0 py-3 px-2 flex flex-col items-center justify-center text-caption font-semibold text-[var(--sidebar-text-muted)] uppercase tracking-[0.06em]">
                <Clock className="w-4 h-4 mb-0.5" aria-hidden />
                <span>{configuredTimeZone ? new Intl.DateTimeFormat([], { timeZone: configuredTimeZone, timeZoneName: 'short' }).formatToParts(new Date()).find(part => part.type === 'timeZoneName')?.value : 'Local'}</span>
              </div>

              {/* 7 Day Columns Header */}
              <div className="flex-1 grid grid-cols-7">
                {weekDays.map(d => {
                  const isToday = d.dateStr === todayStr;
                  const dayEventsCount = (appointmentsByDate.get(d.dateStr) || []).length;

                  return (
                    <div
                      key={d.dateStr}
                      onClick={() => handleDayClick(d.dateObj)}
                      className="py-2.5 px-2 text-center cursor-pointer group"
                      role="button"
                      tabIndex={0}
                      aria-label={`Open ${d.dayName} ${d.dayNum} schedule`}
                      onKeyDown={(e) => { if (e.key === 'Enter') handleDayClick(d.dateObj); }}
                    >
                      <div className={`text-caption font-semibold uppercase tracking-[0.06em] ${
                        isToday ? 'text-[var(--sidebar-text-main)]' : 'text-[var(--sidebar-text-muted)] group-hover:text-[var(--sidebar-text-main)]'
                      }`}>
                        {d.dayName}
                      </div>
                      <div className="flex items-center justify-center gap-1.5 mt-1">
                        <div className={`text-body w-7 h-7 rounded-full flex items-center justify-center ${
                          isToday
                            ? 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] font-semibold'
                            : 'text-[var(--sidebar-text-main)] font-medium'
                        }`}>
                          {d.dayNum}
                        </div>
                        {dayEventsCount > 0 && (
                          <span className="hidden sm:inline-block text-caption text-[var(--sidebar-text-muted)] tabular-nums">
                            {dayEventsCount}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Scrollable 24-Hour Time Grid */}
            <div
              ref={weekScrollRef}
              className="flex-1 overflow-y-auto overflow-x-hidden relative custom-scrollbar flex"
            >
              {/* Left Time Label Column */}
              <div className="w-16 shrink-0 border-r border-[color-mix(in_srgb,var(--border)_55%,transparent)] relative select-none" style={{ height: '1440px' }}>
                {Array.from({ length: 24 }).map((_, hour) => {
                  if (hour === 0) return null;
                  const hourFormatted = `${hour % 12 === 0 ? 12 : hour % 12} ${hour >= 12 ? 'PM' : 'AM'}`;
                  return (
                    <div
                      key={hour}
                      className="absolute right-2.5 text-caption text-[var(--text-muted)] -translate-y-1/2 tabular-nums"
                      style={{ top: `${hour * 60}px` }}
                    >
                      {hourFormatted}
                    </div>
                  );
                })}
              </div>

              {/* 7 Vertical Day Columns Container */}
              <div className="flex-1 grid grid-cols-7 divide-x divide-[color-mix(in_srgb,var(--border)_55%,transparent)] relative" style={{ height: '1440px' }}>
                {/* Background Hour & Half-Hour Gridlines across all 7 days */}
                <div className="absolute inset-0 pointer-events-none flex flex-col">
                  {Array.from({ length: 24 }).map((_, hour) => (
                    <div
                      key={hour}
                      className="relative border-t border-[color-mix(in_srgb,var(--border)_55%,transparent)]"
                      style={{ height: '60px' }}
                    >
                      {/* 30-minute subtle dashed divider line */}
                      <div className="absolute top-[30px] left-0 right-0 border-t border-dashed border-[color-mix(in_srgb,var(--border)_35%,transparent)]" />
                    </div>
                  ))}
                </div>

                {/* Day Columns */}
                {weekDays.map(d => {
                  const isToday = d.dateStr === todayStr;
                  const dayEvents = appointmentsByDate.get(d.dateStr) || [];
                  const layoutEvents = computeDayColumnLayout(dayEvents, 60);

                  return (
                    <div
                      key={d.dateStr}
                      onClick={(e) => handleColumnClick(d.dateStr, e)}
                      className={`relative h-[1440px] cursor-pointer group ${
                        isToday ? '' : 'hover:bg-[var(--surface-hover)]'
                      }`}
                    >
                      {/* Off-hours shading: 12–7am / 7pm–12am read as closed, workday stays bright */}
                      <div aria-hidden className="absolute left-0 right-0 top-0 h-[420px] bg-[color-mix(in_srgb,var(--surface)_55%,transparent)] pointer-events-none" />
                      <div aria-hidden className="absolute left-0 right-0 top-[1140px] h-[300px] bg-[color-mix(in_srgb,var(--surface)_55%,transparent)] pointer-events-none" />
                      {/* Red Current Time Line if Today */}
                      {isToday && (
                        <div
                          className="absolute left-0 right-0 z-20 pointer-events-none flex items-center -translate-y-1/2"
                          style={{ top: `${currentTimeMinutes}px` }}
                        >
                          <div className="w-2.5 h-2.5 -ml-1.5 rounded-full" style={{ backgroundColor: 'var(--ds-danger)' }} />
                          <div className="flex-1 h-[2px]" style={{ backgroundColor: 'var(--ds-danger)' }} />
                        </div>
                      )}

                      {/* Positioned Event Cards */}
                      {layoutEvents.map(lev => {
                        const apt = lev.appointment;
                        const s = new Date(apt.startTime);
                        const e = new Date(apt.endTime || s);
                        const isShort = lev.height < 40;
                        const isTiny = lev.height < 28;

                        return (
                          <div
                            key={apt.id}
                            onClick={(ev) => {
                              ev.stopPropagation();
                              openEditAppointment(apt);
                            }}
                            className="cal-event absolute rounded-[var(--radius-control)] p-1.5 overflow-hidden cursor-pointer hover:z-30 flex flex-col justify-between" {...eventA11y(apt)}
                            style={{ ...eventSurfaceStyle(apt.type, { palette, status: apt.status, selected: selectedEventId === apt.id }), top: `${lev.top}px`, height: `${lev.height}px`, left: `${lev.leftPercent}%`, width: `calc(${lev.widthPercent}% - 3px)`, zIndex: lev.zIndex }}
                          >
                            <div className="min-w-0 flex-1">
                              {/* Event Header */}
                              <div className="flex items-center gap-1 min-w-0">
                                <span className="w-1.5 h-1.5 rounded-full shrink-0" style={calDotStyle(apt.type, palette)} />
                                <span className="text-caption font-semibold truncate leading-tight">
                                  {apt.title}
                                </span>
                              </div>

                              {/* Time & Details if height allows */}
                              {!isTiny && (
                                <div className="text-caption opacity-85 truncate mt-0.5 flex items-center gap-1 tabular-nums">
                                  <Clock className="w-2.5 h-2.5 shrink-0 opacity-70" />
                                  <span>{fmtTimeRange(s, e)}</span>
                                </div>
                              )}

                              {!isShort && apt.location && (
                                <div className="text-caption opacity-75 truncate mt-0.5 flex items-center gap-1">
                                  <MapPin className="w-2.5 h-2.5 shrink-0 opacity-70" />
                                  <span>{apt.location}</span>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* ── 3. DAY VIEW ─────────────────────────────────────────────── */}
        {view === 'day' && (
          <div className="flex-1 flex flex-col min-h-full">
            <div className="flex items-center justify-between gap-2 px-3 sm:px-4 py-2 bg-[var(--sidebar-bg)]">
              <span className="text-body text-[var(--sidebar-text-main)] tabular-nums">
                {(appointmentsByDate.get(formatDateKey(currentDate)) || []).length} events
                {' · '}
                {(appointmentsByDate.get(formatDateKey(currentDate)) || []).reduce((acc, a) => {
                  const s = new Date(a.startTime).getTime();
                  const e = new Date(a.endTime || a.startTime).getTime();
                  return acc + Math.round((e - s) / 60000);
                }, 0)} mins
              </span>
              <Button
                icon={<Plus className="w-4 h-4" aria-hidden />}
                onClick={() => openCreateAppointment(formatDateKey(currentDate))}
              >
                Book Slot
              </Button>
            </div>

            {/* 24-Hour Timeline */}
            <div className="divide-y divide-[color-mix(in_srgb,var(--border)_55%,transparent)] flex-1 overflow-y-auto">
              {Array.from({ length: 14 }).map((_, i) => {
                const hour = i + 7; // 7 AM to 8 PM
                const hourFormatted = `${hour % 12 === 0 ? 12 : hour % 12}:00 ${hour >= 12 ? 'PM' : 'AM'}`;
                const hourKey = `${String(hour).padStart(2, '0')}:00`;
                const dateKey = formatDateKey(currentDate);
                const dayEvents = (appointmentsByDate.get(dateKey) || []).filter(apt => {
                  const s = new Date(apt.startTime);
                  return s.getHours() === hour;
                });

                return (
                  <div key={hour} className={`flex ${dayEvents.length ? "min-h-[68px]" : "min-h-[44px]"} hover:bg-[var(--surface-hover)] transition-colors group/hour`}>
                    <div className="w-24 p-3 text-caption font-medium text-[var(--text-muted)] border-r border-[color-mix(in_srgb,var(--border)_55%,transparent)] shrink-0 tabular-nums">
                      {hourFormatted}
                    </div>

                    <div
                      onClick={() => openCreateAppointment(dateKey, hourKey)}
                      className="flex-1 p-2 flex flex-col gap-2 cursor-pointer"
                    >
                      {dayEvents.map(apt => {
                        const category = getCategory(apt.type);
                        const s = new Date(apt.startTime);
                        const e = new Date(apt.endTime || s);

                        return (
                          <div
                            key={apt.id}
                            onClick={(ev) => {
                              ev.stopPropagation();
                              openEditAppointment(apt);
                            }}
                            style={eventSurfaceStyle(apt.type, { palette, status: apt.status, selected: selectedEventId === apt.id })}
                            className="cal-event p-3 rounded-[var(--radius-panel)] flex flex-wrap items-center justify-between gap-3 cursor-pointer" {...eventA11y(apt)}
                          >
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="w-2 h-2 rounded-full shrink-0" style={calDotStyle(apt.type, palette)} />
                                <span className="text-body font-semibold">{apt.title}</span>
                                <span className="text-caption font-medium text-[var(--text-muted)] border border-[var(--border)] rounded-full px-2 py-0.5">{category.label}</span>
                              </div>
                              <div className="flex flex-wrap items-center gap-3 text-caption opacity-90">
                                <span className="flex items-center gap-1 font-semibold">
                                  <Clock className="w-3 h-3" />
                                  {fmtTimeRange(s, e)}
                                </span>
                                {apt.location && (
                                  <span className="flex items-center gap-1">
                                    <MapPin className="w-3 h-3" />
                                    {apt.location}
                                  </span>
                                )}
                                {apt.contact && (
                                  <span className="flex items-center gap-1 font-medium">
                                    <User className="w-3 h-3" />
                                    {apt.contact.firstName} {apt.contact.lastName} ({apt.contact.email})
                                  </span>
                                )}
                              </div>
                              {apt.description && (
                                <p className="text-caption pt-1 max-w-xl line-clamp-1 opacity-90">
                                  {apt.description}
                                </p>
                              )}
                            </div>

                            <div className="flex items-center gap-2">
                              {apt.location?.toLowerCase().includes('http') || apt.location?.toLowerCase().includes('meet') || apt.location?.toLowerCase().includes('zoom') ? (
                                <Button
                                  icon={<Video className="w-4 h-4" aria-hidden />}
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    window.open(
                                      apt.location!.startsWith('http') ? apt.location! : `https://${apt.location}`,
                                      '_blank',
                                      'noopener,noreferrer',
                                    );
                                  }}
                                >
                                  Join Call
                                </Button>
                              ) : null}
                              <Button
                                iconOnly
                                aria-label="Edit event"
                                title="Edit Event"
                                icon={<Edit2 className="w-4 h-4" aria-hidden />}
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  openEditAppointment(apt);
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ── 4. AGENDA / LIST VIEW ───────────────────────────────────── */}
        {view === 'agenda' && (
          <div className="flex-1 flex flex-col min-h-full">
            {filteredAppointments.length === 0 ? (
              <EmptyState
                title={searchQuery ? 'No events match your search' : 'No events scheduled'}
                action={
                  searchQuery ? (
                    <Button onClick={() => setSearchQuery('')}>Clear search</Button>
                  ) : (
                    <Button
                      variant="primary"
                      icon={<Plus className="w-4 h-4" aria-hidden />}
                      onClick={() => openCreateAppointment()}
                    >
                      Add Event
                    </Button>
                  )
                }
              />
            ) : (
              <div className="divide-y divide-[color-mix(in_srgb,var(--border)_55%,transparent)]">
                {agendaGroups.slice(0, agendaVisible).map(([dateKey, events]) => {
                    const dateObj = parseLocalDateAndTime(dateKey);
                    const isToday = dateKey === todayStr;

                    return (
                      <div key={dateKey} className="p-4 sm:p-5 space-y-3">
                        <div className="flex items-center gap-2">
                          {isToday ? (
                            <Tag>Today</Tag>
                          ) : (
                            <span className="text-body font-semibold text-[var(--text-main)]">
                              {DAYS_FULL[dateObj.getDay() === 0 ? 6 : dateObj.getDay() - 1]}
                            </span>
                          )}
                          <span className="text-body text-[var(--text-muted)]">
                            {MONTHS_FULL[dateObj.getMonth()]} {dateObj.getDate()}, {dateObj.getFullYear()}
                          </span>
                        </div>

                        <div className="space-y-2">
                          {events.map(apt => {
                            const category = getCategory(apt.type);
                            const s = new Date(apt.startTime);
                            const e = new Date(apt.endTime || s);

                            return (
                              <div
                                key={apt.id}
                                onClick={() => openEditAppointment(apt)}
                                style={eventSurfaceStyle(apt.type, { palette, status: apt.status, selected: selectedEventId === apt.id })}
                                className="cal-event px-3 py-2.5 rounded-[var(--radius-control)] flex flex-wrap items-center gap-x-4 gap-y-1 cursor-pointer" {...eventA11y(apt)}
                              >
                                <div className="space-y-1 min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span className="text-body font-semibold">{apt.title}</span>
                                    <span className="text-caption font-medium text-[var(--text-muted)] border border-[var(--border)] rounded-full px-2 py-0.5">{category.label}</span>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-3 text-caption opacity-90">
                                    <span className="font-medium tabular-nums">{fmtTimeRange(s, e)}</span>
                                    {apt.location && (
                                      <span className="flex items-center gap-1">
                                        <MapPin className="w-3.5 h-3.5" aria-hidden />
                                        {apt.location}
                                      </span>
                                    )}
                                    {apt.contact && (
                                      <span className="flex items-center gap-1">
                                        <User className="w-3.5 h-3.5" aria-hidden />
                                        {apt.contact.firstName} {apt.contact.lastName}
                                      </span>
                                    )}
                                  </div>
                                  {apt.description && (
                                    <p className="text-caption max-w-xl line-clamp-1 opacity-90">
                                      {apt.description}
                                    </p>
                                  )}
                                </div>

                                <Button
                                  iconOnly
                                  aria-label="Edit event"
                                  title="Edit Event"
                                  className="ml-auto shrink-0"
                                  icon={<Edit2 className="w-4 h-4" aria-hidden />}
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    openEditAppointment(apt);
                                  }}
                                />
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                {agendaHasMore && (
                  <div
                    ref={agendaSentinelRef}
                    className="py-4 text-center text-caption text-[var(--text-muted)]"
                  >
                    Loading more…
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ── 5. YEAR VIEW ────────────────────────────────────────────── */}
        {view === 'year' && (
          <div className="p-4 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 overflow-y-auto">
            {Array.from({ length: 12 }).map((_, mIdx) => {
              const miniGrid = getMonthGrid(year, mIdx);
              const isCurrentMonth = todayObj.getFullYear() === year && todayObj.getMonth() === mIdx;

              return (
                <div
                  key={mIdx}
                  className={`p-3.5 rounded-[var(--radius-panel)] border bg-[var(--surface)] ${
                    isCurrentMonth ? 'border-[var(--text-muted)]' : 'border-[var(--border)]'
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <Button
                      className="px-2 font-semibold"
                      onClick={() => {
                        const d = new Date(currentDate);
                        d.setMonth(mIdx);
                        setCurrentDate(d);
                        handleSetView('month');
                      }}
                    >
                      {MONTHS_FULL[mIdx]}
                    </Button>
                    {isCurrentMonth && (
                      <Tag>Current</Tag>
                    )}
                  </div>

                  <div className="grid grid-cols-7 text-center mb-1">
                    {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
                      <span key={i} className="text-caption font-medium text-[var(--text-muted)]">
                        {d}
                      </span>
                    ))}
                  </div>

                  <div className="grid grid-cols-7 gap-y-1 text-center">
                    {miniGrid.map((cell, cIdx) => {
                      const hasEvents = (appointmentsByDate.get(cell.dateStr) || []).length > 0;
                      const isToday = cell.dateStr === todayStr;

                      return (
                        <Button
                          key={cIdx}
                          aria-label={`${MONTHS_FULL[mIdx]} ${cell.day}`}
                          disabled={!cell.isCurrentMonth}
                          onClick={() => handleDayClick(cell.dateObj)}
                          className={`w-7 h-7 mx-auto px-0 rounded-full text-caption relative ${
                            isToday ? 'font-semibold shadow-[inset_0_0_0_2px_var(--text-main)]' : 'font-medium'
                          } ${!cell.isCurrentMonth ? 'opacity-35' : ''}`}
                        >
                          <span>{cell.day}</span>
                          {hasEvents && !isToday && (
                            <span className="w-1 h-1 rounded-full absolute bottom-0.5" style={{ backgroundColor: 'var(--text-main)' }} />
                          )}
                        </Button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        </>)}
      </div>

      {/* ── 6. DAY SCHEDULE PANEL ──── */}
      <SidePanel
        open={Boolean(dayDetailDate)}
        onClose={() => setDayDetailDate(null)}
        title={dayDetailDate ? `Schedule — ${DAYS_FULL[dayDetailDate.getDay() === 0 ? 6 : dayDetailDate.getDay() - 1]}, ${MONTHS_FULL[dayDetailDate.getMonth()]} ${dayDetailDate.getDate()}` : 'Day Schedule'}
        width={500}
        footer={
          <>
            <Button
              variant="primary"
              icon={<Plus className="w-4 h-4" aria-hidden />}
              onClick={() => openCreateAppointment(formatDateKey(dayDetailDate!))}
              className="mr-auto"
            >
              Add Appointment
            </Button>
            <Button onClick={() => setDayDetailDate(null)}>Close</Button>
          </>
        }
      >
        {dayDetailDate && (
          <div className="space-y-4">
            {/* Quick summary card */}
            <div className="flex items-center justify-between">
              <div>
                <span className="text-caption font-medium text-[var(--text-muted)] block">
                  {formatDateKey(dayDetailDate) === todayStr ? 'Today’s Schedule' : 'Schedule Overview'}
                </span>
                <span className="text-body-lg font-semibold text-[var(--text-main)]">
                  {dayDetailEvents.length} {dayDetailEvents.length === 1 ? 'Appointment' : 'Appointments'} Scheduled
                </span>
              </div>
              <span className="text-caption text-[var(--text-muted)] tabular-nums">
                {dayDetailEvents.reduce((acc, a) => {
                  const s = new Date(a.startTime).getTime();
                  const e = new Date(a.endTime || a.startTime).getTime();
                  return acc + Math.round((e - s) / 60000);
                }, 0)} mins total
              </span>
            </div>

            {/* List of Day Events */}
            {dayDetailEvents.length === 0 ? (
              <EmptyState
                title="No appointments scheduled"
                action={
                  <Button
                    variant="primary"
                    icon={<Plus className="w-4 h-4" aria-hidden />}
                    onClick={() => openCreateAppointment(formatDateKey(dayDetailDate))}
                  >
                    Schedule on this date
                  </Button>
                }
              />
            ) : (
              <div className="space-y-3">
                {dayDetailEvents.map(apt => {
                  const category = getCategory(apt.type);
                  const s = new Date(apt.startTime);
                  const e = new Date(apt.endTime || s);

                  return (
                    <div
                      key={apt.id}
                      onClick={() => openEditAppointment(apt)}
                      style={eventSurfaceStyle(apt.type, { palette, status: apt.status, selected: selectedEventId === apt.id })}
                      className="cal-event p-3.5 rounded-[var(--radius-panel)] cursor-pointer space-y-2.5" {...eventA11y(apt)}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full shrink-0" style={calDotStyle(apt.type, palette)} />
                            <span className="text-body font-semibold">{apt.title}</span>
                          </div>
                          <div className="text-caption font-medium mt-0.5 opacity-90 flex items-center gap-1 tabular-nums">
                            <Clock className="w-3 h-3" />
                            {fmtTimeRange(s, e)}
                          </div>
                        </div>

                        <span className="text-caption font-medium text-[var(--text-muted)] border border-[var(--border)] rounded-full px-2 py-0.5">{category.label}</span>
                      </div>

                      {/* Contact & Location info */}
                      <div className="space-y-1 text-caption">
                        {apt.location && (
                          <div className="flex items-center gap-1.5 opacity-90">
                            <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden />
                            <span>{apt.location}</span>
                          </div>
                        )}
                        {apt.contact && (
                          <div className="flex items-center gap-1.5 opacity-90">
                            <User className="w-3.5 h-3.5 shrink-0" aria-hidden />
                            <span>{apt.contact.firstName} {apt.contact.lastName}</span>
                          </div>
                        )}
                      </div>

                      {/* Card Action Buttons */}
                      <div className="flex items-center justify-end gap-2">
                        {apt.location?.toLowerCase().includes('http') || apt.location?.toLowerCase().includes('meet') || apt.location?.toLowerCase().includes('zoom') ? (
                          <Button
                            icon={<Video className="w-4 h-4" aria-hidden />}
                            onClick={(ev) => {
                              ev.stopPropagation();
                              window.open(
                                apt.location!.startsWith('http') ? apt.location! : `https://${apt.location}`,
                                '_blank',
                                'noopener,noreferrer',
                              );
                            }}
                          >
                            Join Call
                          </Button>
                        ) : null}

                        <Button
                          icon={<Edit2 className="w-4 h-4" aria-hidden />}
                          onClick={(ev) => {
                            ev.stopPropagation();
                            openEditAppointment(apt);
                          }}
                        >
                          Edit
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </SidePanel>

      {/* ── 7. APPOINTMENT PANEL (1-to-1 matching NewContactSlideOver) ────── */}
      <SidePanel
        open={panelOpen === 'appointment'}
        onClose={() => { setPanelOpen(null); setSelectedEventId(null); }}
        title={form.id ? 'Edit Appointment' : 'Add Appointment'}
        width={500}
        footer={
          <>
            {form.id && (
              <Button
                variant="danger"
                icon={<Trash2 className="w-4 h-4" aria-hidden />}
                onClick={() => setDeleteTarget({ id: form.id } as Appointment)}
                className="mr-auto"
              >
                Delete
              </Button>
            )}
            <Button onClick={() => setPanelOpen(null)}>Cancel</Button>
            <Button
              variant="primary"
              loading={saveMutation.isPending}
              onClick={() => handleSaveAppointment()}
            >
              {form.id ? 'Save Changes' : 'Save Appointment'}
            </Button>
          </>
        }
      >
        <div className="space-y-5 relative">
          
          {/* Section 1: Appointment Info */}
          <div className="space-y-4">
            <FormRow label="Appointment Title" icon={Sparkles} required>
              <TextField
                type="text"
                required
                value={form.title}
                onChange={e => setForm({ ...form, title: e.target.value })}
                placeholder="e.g. Discovery Call, Strategy Roadmap, Design Sync"
                
              />
            </FormRow>

            <div className="grid grid-cols-2 gap-3">
              <FormRow label="Category" icon={TagIcon}>
                <SelectField
                  value={form.type}
                  onChange={e => setForm({ ...form, type: e.target.value })}
                  
                >
                  <option value="demo">Product Demo</option>
                  <option value="meeting">Strategy Session</option>
                  <option value="video">Virtual Meeting</option>
                  <option value="calls">Discovery Call</option>
                  <option value="tasks">Internal Sync</option>
                  <option value="consultation">Consultation</option>
                </SelectField>
              </FormRow>

              <FormRow label="Status" icon={CheckCircle2}>
                <SelectField
                  value={form.status}
                  onChange={e => setForm({ ...form, status: e.target.value })}
                  
                >
                  <option value="confirmed">Confirmed</option>
                  <option value="tentative">Tentative</option>
                  <option value="completed">Completed</option>
                  <option value="cancelled">Cancelled</option>
                </SelectField>
              </FormRow>
            </div>
          </div>

          <div className="h-px bg-[var(--border)]" />

          {/* Section 2: CRM Attendee / Contact */}
          <div className="space-y-4">
            <h3 className="text-body-lg font-semibold text-[var(--text-main)] flex items-center gap-1.5">
              <User className="w-4 h-4 text-[var(--text-muted)]" aria-hidden /> Attendee & Contact Context
            </h3>

            <div ref={contactRef} className="relative">
              <FormRow label="CRM Contact Search" icon={User}>
                <TextField
                  type="text"
                  value={contactSearch}
                  onFocus={() => setContactDropOpen(true)}
                  onChange={e => {
                    setContactSearch(e.target.value);
                    setContactDropOpen(true);
                  }}
                  placeholder="Search contacts by name or email..."
                  
                />
              </FormRow>

              {contactDropOpen && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] shadow-[var(--shadow-luxury)] max-h-48 overflow-y-auto z-50 p-1">
                  <Button className="w-full justify-start" onClick={() => selectContact(null)}>
                    No contact assigned
                  </Button>
                  {crmContacts
                    .filter((c: any) => `${c.firstName} ${c.lastName} ${c.email}`.toLowerCase().includes(contactSearch.toLowerCase()))
                    .map((c: any) => (
                      <Button
                        key={c.id}
                        className="w-full justify-between"
                        onClick={() => selectContact(c)}
                      >
                        <span className="font-medium">{c.firstName} {c.lastName}</span>
                        <span className="text-[var(--text-muted)] text-caption">{c.email}</span>
                      </Button>
                    ))}
                </div>
              )}
            </div>

            {form.contactName && (
              <div className="flex items-center justify-between p-2.5 rounded-[var(--radius-panel)] bg-[var(--surface-hover)] text-body">
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-full bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] font-semibold flex items-center justify-center text-caption">
                    {form.contactName[0]}
                  </div>
                  <div>
                    <span className="font-medium text-[var(--text-main)] block">{form.contactName}</span>
                    {form.contactEmail && <span className="text-[var(--text-muted)] text-caption">{form.contactEmail}</span>}
                  </div>
                </div>
                <Button
                  iconOnly
                  aria-label="Remove contact"
                  icon={<X className="w-4 h-4" aria-hidden />}
                  onClick={() => selectContact(null)}
                />
              </div>
            )}
          </div>

          <div className="h-px bg-[var(--border)]" />

          {/* Section 3: Schedule & Duration */}
          <div className="space-y-4">
            <h3 className="text-body-lg font-semibold text-[var(--text-main)] flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-[var(--text-muted)]" aria-hidden /> Date & Time
            </h3>

            <div className="grid grid-cols-2 gap-3">
              <FormRow label="Date" icon={CalIcon} required>
                <TextField
                  type="date"
                  required
                  value={form.date}
                  onChange={e => setForm({ ...form, date: e.target.value })}
                  
                />
              </FormRow>

              <FormRow label="Start Time" icon={Clock} required>
                <TextField
                  type="time"
                  required
                  value={form.time}
                  onChange={e => setForm({ ...form, time: e.target.value })}
                  
                />
              </FormRow>
            </div>

            <FormRow label="Duration" icon={Clock}>
              <div className="grid grid-cols-5 gap-1.5">
                {[15, 30, 45, 60, 90].map(dur => (
                    <Button
                    key={dur}
                    aria-pressed={form.duration === dur}
                    onClick={() => setForm({ ...form, duration: dur })}
                    className={form.duration === dur ? 'font-semibold shadow-[inset_0_0_0_2px_var(--text-main)]' : 'font-medium'}
                  >
                    {dur}m
                  </Button>
                ))}
              </div>
            </FormRow>
          </div>

          <div className="h-px bg-[var(--border)]" />

          {/* Section 4: Meeting Location & Link */}
          <div className="space-y-4">
            <h3 className="text-body-lg font-semibold text-[var(--text-main)] flex items-center gap-1.5">
              <Video className="w-4 h-4 text-[var(--text-muted)]" aria-hidden /> Location & Platform
            </h3>

            <div className="flex flex-wrap gap-1.5">
              {['Google Meet', 'Zoom', 'Microsoft Teams', 'Phone Call', 'In-Person'].map(loc => (
                <Button
                  key={loc}
                  aria-pressed={form.locationType === loc}
                  onClick={() => {
                    let url = form.location;
                    if (loc === 'Google Meet') url = 'https://meet.google.com/new';
                    else if (loc === 'Zoom') url = 'https://zoom.us/join';
                    else if (loc === 'Microsoft Teams') url = 'https://teams.microsoft.com';
                    else if (loc === 'Phone Call') url = 'Direct Phone (+1)';
                    setForm({ ...form, locationType: loc, location: url });
                  }}
                  className={form.locationType === loc ? 'font-semibold shadow-[inset_0_0_0_2px_var(--text-main)]' : 'font-medium'}
                >
                  {loc}
                </Button>
              ))}
            </div>

            <FormRow label="Meeting URL or Address" icon={MapPin}>
              <TextField
                type="text"
                value={form.location}
                onChange={e => setForm({ ...form, location: e.target.value })}
                placeholder="https://meet.google.com/new or physical address"
                
              />
            </FormRow>
          </div>

          <div className="h-px bg-[var(--border)]" />

          {/* Section 5: Team Sharing & Visibility */}
          <div className="grid grid-cols-2 gap-3">
            <label className="flex items-center gap-2 p-2.5 rounded-[var(--radius-panel)] bg-[var(--surface-hover)] cursor-pointer text-body font-medium">
              <Checkbox
                checked={form.isShared}
                onChange={() => setForm({ ...form, isShared: !form.isShared })}
                ariaLabel="Shared with Team"
              />
              <span className="flex items-center gap-1.5">
                <Share2 className="w-4 h-4 text-[var(--text-muted)]" aria-hidden /> Shared with Team
              </span>
            </label>

            <label className="flex items-center gap-2 p-2.5 rounded-[var(--radius-panel)] bg-[var(--surface-hover)] cursor-pointer text-body font-medium">
              <Checkbox
                checked={form.isPublic}
                onChange={() => setForm({ ...form, isPublic: !form.isPublic })}
                ariaLabel="Public Booking"
              />
              <span className="flex items-center gap-1.5">
                <Globe className="w-4 h-4 text-[var(--text-muted)]" aria-hidden /> Public Booking
              </span>
            </label>
          </div>

          <div className="h-px bg-[var(--border)]" />

          {/* Section 6: Agenda & Notes */}
          <div className="space-y-4">
            <FormRow label="Meeting Agenda / Notes" icon={Edit2}>
              <TextAreaField
                rows={3}
                value={form.description}
                onChange={e => setForm({ ...form, description: e.target.value })}
                placeholder="Enter meeting objectives, agenda items, or client context..."
                
              />
            </FormRow>
          </div>

        </div>
      </SidePanel>

      {/* Delete confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Appointment"
        body="Are you sure you want to delete this appointment from the calendar?"
        confirmLabel="Delete"
        danger
        loading={deleteMutation.isPending}
        onConfirm={() => deleteTarget?.id && deleteMutation.mutate(deleteTarget.id)}
        onCancel={() => setDeleteTarget(null)}
      />
      {/* ── Hover popover (event preview) ── */}
      {hoverEvent && !contextMenu && (
        <div role="tooltip" className="cal-pop fixed z-50 w-[280px] bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] shadow-[var(--shadow-luxury)] p-3 pointer-events-none"
          style={{ left: hoverEvent.x, top: hoverEvent.y }}>
          <p className="text-body font-semibold text-[var(--text-main)]">{hoverEvent.apt.title}</p>
          <p className="text-caption text-[var(--text-muted)] mt-0.5 tabular-nums">
            {fmtTimeRange(new Date(hoverEvent.apt.startTime), new Date(hoverEvent.apt.endTime || hoverEvent.apt.startTime))}
            {' · '}{getCategory(hoverEvent.apt.type).label}
            {hoverEvent.apt.status && hoverEvent.apt.status !== 'confirmed' ? ` · ${hoverEvent.apt.status}` : ''}
          </p>
          {hoverEvent.apt.contact && <p className="text-caption text-[var(--text-muted)] mt-1">{hoverEvent.apt.contact.firstName} {hoverEvent.apt.contact.lastName}</p>}
          {hoverEvent.apt.location && <p className="text-caption text-[var(--text-muted)] truncate">{hoverEvent.apt.location}</p>}
          <p className="text-caption text-[var(--text-muted)] mt-2">Click to edit · Right-click for actions</p>
        </div>
      )}

      {/* ── Event context menu ── */}
      {contextMenu && (
        <div role="menu" aria-label={`Actions for ${contextMenu.apt.title}`}
          className="cal-pop fixed z-50 w-[220px] bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] shadow-[var(--shadow-luxury)] p-1"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onMouseDown={e => e.stopPropagation()}>
          <p className="px-2.5 py-1.5 text-caption font-semibold text-[var(--text-muted)] truncate">{contextMenu.apt.title}</p>
          {[
            { label: 'Edit event', icon: <Edit2 className="w-4 h-4" aria-hidden />, run: () => openEditAppointment(contextMenu.apt) },
            { label: 'Copy details', icon: <Copy className="w-4 h-4" aria-hidden />, run: async () => {
                const a = contextMenu.apt;
                await navigator.clipboard.writeText(`${a.title} — ${fmtTimeRange(new Date(a.startTime), new Date(a.endTime || a.startTime))}${a.location ? ` · ${a.location}` : ''}`).catch(() => {});
                toast('success', 'Details copied', a.title);
              } },
            { label: 'Delete event', icon: <Trash2 className="w-4 h-4" aria-hidden />, danger: true, run: () => setDeleteTarget(contextMenu.apt) },
          ].map(item => (
            <Button key={item.label} role="menuitem" autoFocus={item.label === 'Edit event'} variant="quiet" icon={item.icon}
              className={`w-full justify-start px-2.5 bg-transparent hover:bg-[var(--surface-hover)] ${item.danger ? 'text-[var(--ds-danger)]' : 'text-[var(--text-main)]'}`}
              onClick={() => { setContextMenu(null); item.run(); }}>
              {item.label}
            </Button>
          ))}
        </div>
      )}

      {/* ── Command palette (⌘K) ── */}
      {paletteOpen && (
        <div className="fixed inset-0 z-50 bg-[var(--ds-overlay)] flex items-start justify-center pt-[12vh] px-4" onMouseDown={() => setPaletteOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label="Calendar commands"
            className="cal-pop w-full max-w-[520px] bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] shadow-[var(--shadow-luxury)] overflow-hidden"
            onMouseDown={e => e.stopPropagation()}>
            <TextField autoFocus value={paletteQuery} placeholder="Type a command — new event, week view, booking link…"
              aria-label="Search commands"
              className="w-full h-auto px-4 py-3 bg-transparent border-0 border-b border-[var(--border)] rounded-none text-body-lg focus:shadow-none"
              onChange={e => { setPaletteQuery(e.target.value); setPaletteIndex(0); }}
              onKeyDown={e => {
                if (e.key === 'ArrowDown') { e.preventDefault(); setPaletteIndex(i => Math.min(i + 1, commands.length - 1)); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); setPaletteIndex(i => Math.max(i - 1, 0)); }
                else if (e.key === 'Enter' && commands[paletteIndex]) { setPaletteOpen(false); commands[paletteIndex].run(); }
              }} />
            <div role="listbox" aria-label="Commands" className="cal-scroll max-h-[320px] overflow-y-auto p-1">
              {commands.length === 0 && <p className="px-3 py-4 text-body text-[var(--text-muted)]">No matching command.</p>}
              {commands.map((c, i) => (
                <Button key={c.id} role="option" aria-selected={i === paletteIndex} variant="quiet"
                  className={`w-full justify-between px-3 ${i === paletteIndex ? 'bg-[var(--surface-hover)] text-[var(--text-main)]' : 'bg-transparent text-[var(--text-muted)]'}`}
                  onMouseEnter={() => setPaletteIndex(i)}
                  onClick={() => { setPaletteOpen(false); c.run(); }}>
                  <span>{c.label}</span>
                  {c.hint && <kbd className="text-caption border border-[var(--border)] rounded px-1.5 py-0.5">{c.hint}</kbd>}
                </Button>
              ))}
            </div>
            <p className="px-4 py-2 text-caption text-[var(--text-muted)] border-t border-[var(--border)]">↑↓ navigate · Enter run · Esc close</p>
          </div>
        </div>
      )}

      {/* ── Shortcuts modal ── */}
      {shortcutsOpen && (
        <div className="fixed inset-0 z-50 bg-[var(--ds-overlay)] flex items-center justify-center px-4" onMouseDown={() => setShortcutsOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label="Keyboard shortcuts"
            className="cal-pop w-full max-w-[420px] bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] shadow-[var(--shadow-luxury)] p-5"
            onMouseDown={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-title font-semibold text-[var(--text-main)]">Keyboard shortcuts</h3>
              <Button iconOnly aria-label="Close shortcuts" icon={<X className="w-4 h-4" aria-hidden />} onClick={() => setShortcutsOpen(false)} />
            </div>
            <dl className="space-y-2 text-body">
              {[['⌘K / Ctrl+K','Command palette'],['N','New event'],['T','Go to today'],['M / W / D / A / Y','Month / Week / Day / Agenda / Year'],['← / →','Previous / next period'],['Enter on event','Edit event'],['Right-click event','Event actions'],['?','This list'],['Esc','Close menu or dialog']].map(([k,v]) => (
                <div key={k} className="flex items-center justify-between gap-4">
                  <dt><kbd className="text-caption border border-[var(--border)] rounded px-1.5 py-0.5 text-[var(--text-main)]">{k}</kbd></dt>
                  <dd className="text-[var(--text-muted)] text-right">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}
    </PageFrame>
  );
}
