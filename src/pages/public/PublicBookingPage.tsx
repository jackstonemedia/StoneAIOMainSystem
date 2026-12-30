/**
 * Public Booking Page.
 *
 * Standalone, unauthenticated scheduling interface for a business's leads.
 * Carries the workspace's name only — no platform branding. Slots are in
 * the business's booking timezone (shown on the page); calendar invites via
 * .ics / Google / Outlook links.
 */

import React, { useState, useEffect } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import {
  Calendar as CalendarIcon,
  Clock,
  User,
  CheckCircle2,
  CalendarPlus,
  Download,
  AlertCircle,
  Loader2,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { Button, TextAreaField, TextField } from '../../components/shared';
import { publicBtnClass } from './publicUi';

interface BookingInfo {
  workspaceId: string;
  workspaceName: string;
  slug: string;
  bookingTitle: string;
  bookingDescription: string;
  availableDurations: number[];
  defaultDuration: number;
  timezone?: string;
  hours?: { days: number[]; startHour: number; endHour: number };
}

interface BookingConfirmation {
  success: boolean;
  appointment: {
    id: string;
    title: string;
    startTime: string;
    endTime: string;
    durationMinutes: number;
    status: string;
  };
  workspaceName?: string;
  confirmationEmail?: 'sent' | 'not_configured' | 'failed';
  icsUrl?: string;
}

export default function PublicBookingPage() {
  const { slug } = useParams<{ slug: string }>();
  const [searchParams] = useSearchParams();

  const [bookingInfo, setBookingInfo] = useState<BookingInfo | null>(null);
  const [selectedDuration, setSelectedDuration] = useState<number>(30);
  const [currentMonth, setCurrentMonth] = useState<Date>(new Date());
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    const today = new Date();
    // Default to tomorrow if today is late afternoon
    if (today.getHours() >= 17) {
      today.setDate(today.getDate() + 1);
    }
    return today.toISOString().split('T')[0];
  });

  const [slots, setSlots] = useState<string[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null);
  const [isLoadingSlots, setIsLoadingSlots] = useState<boolean>(false);
  const [slotsFailed, setSlotsFailed] = useState<boolean>(false);
  const [isLoadingInfo, setIsLoadingInfo] = useState<boolean>(true);
  const [infoFailed, setInfoFailed] = useState<boolean>(false);

  // Form fields
  const [name, setName] = useState<string>('');
  const [email, setEmail] = useState<string>(searchParams.get('email') || '');
  const [phone, setPhone] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [bookingConfirmation, setBookingConfirmation] = useState<BookingConfirmation | null>(null);

  // 1. Fetch workspace booking info
  useEffect(() => {
    async function fetchInfo() {
      // No slug = no business: honest unavailable, never a generic
      // generic session calendar that cannot actually book.
      if (!slug) {
        setInfoFailed(true);
        setIsLoadingInfo(false);
        return;
      }
      setIsLoadingInfo(true);
      try {
        const res = await fetch(`/api/public/calendar/booking-info/${encodeURIComponent(slug)}`);
        if (!res.ok) throw new Error('Failed to load scheduling page');
        const data = await res.json();
        setBookingInfo(data);
        if (data.defaultDuration) {
          setSelectedDuration(data.defaultDuration);
        }
      } catch {
        setInfoFailed(true);
      } finally {
        setIsLoadingInfo(false);
      }
    }
    fetchInfo();
  }, [slug]);

  // 2. Fetch available slots for the selected date & duration
  useEffect(() => {
    if (!bookingInfo || !selectedDate || !slug) return;

    let isCancelled = false;
    async function fetchSlots() {
      setIsLoadingSlots(true);
      setSlotsFailed(false);
      setSelectedSlot(null);
      setErrorMessage(null);
      try {
        const url = `/api/public/calendar/slots/${encodeURIComponent(slug)}?date=${selectedDate}&durationMinutes=${selectedDuration}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error('Could not fetch available slots');
        const data = await res.json();
        if (!isCancelled) {
          setSlots(data.availableSlots || []);
        }
      } catch {
        if (!isCancelled) {
          setSlots([]);
          setSlotsFailed(true);
        }
      } finally {
        if (!isCancelled) setIsLoadingSlots(false);
      }
    }

    fetchSlots();
    return () => {
      isCancelled = true;
    };
  }, [bookingInfo, selectedDate, selectedDuration, slug]);

  const handleBookingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slug) {
      setErrorMessage('This booking link is not available.');
      return;
    }
    if (!selectedSlot || !selectedDate) {
      setErrorMessage('Please pick an available date and time slot.');
      return;
    }
    if (!name.trim()) {
      setErrorMessage('Please enter your full name.');
      return;
    }
    if (!email.trim() || !email.includes('@')) {
      setErrorMessage('Please enter a valid work email.');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const res = await fetch(`/api/public/calendar/book/${encodeURIComponent(slug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim().toLowerCase(),
          phone: phone.trim() || undefined,
          date: selectedDate,
          time: selectedSlot,
          durationMinutes: selectedDuration,
          notes: notes.trim() || undefined,
          utm: Object.fromEntries(['utm_source','utm_medium','utm_campaign','utm_term','utm_content'].map(k=>[k,new URLSearchParams(window.location.search).get(k)]).filter(([,v])=>v)),
          referrer: document.referrer || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to complete booking');
      }

      setBookingConfirmation(data);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'An error occurred while booking. Please try another slot.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Helper calendar calculations
  const year = currentMonth.getFullYear();
  const month = currentMonth.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  const prevMonth = () => {
    const today = new Date();
    if (year === today.getFullYear() && month <= today.getMonth()) return;
    setCurrentMonth(new Date(year, month - 1, 1));
  };

  const nextMonth = () => {
    setCurrentMonth(new Date(year, month + 1, 1));
  };

  const formatSlotDisplay = (timeStr: string) => {
    const [h, m] = timeStr.split(':').map(Number);
    const period = h >= 12 ? 'PM' : 'AM';
    const displayH = h % 12 === 0 ? 12 : h % 12;
    return `${displayH}:${String(m).padStart(2, '0')} ${period}`;
  };

  // Google Calendar Link generator
  const getGoogleCalendarUrl = () => {
    if (!bookingConfirmation?.appointment) return '#';
    const { title, startTime, endTime } = bookingConfirmation.appointment;
    const s = new Date(startTime).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const e = new Date(endTime).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const details = encodeURIComponent(`Confirmed booking with ${bookingInfo?.workspaceName || 'us'}.`);
    return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${s}/${e}&details=${details}&location=Online+Video+Meeting`;
  };

  // Outlook Calendar Link generator
  const getOutlookCalendarUrl = () => {
    if (!bookingConfirmation?.appointment) return '#';
    const { title, startTime, endTime } = bookingConfirmation.appointment;
    const s = encodeURIComponent(new Date(startTime).toISOString());
    const e = encodeURIComponent(new Date(endTime).toISOString());
    const subject = encodeURIComponent(title);
    const body = encodeURIComponent(`Confirmed booking with ${bookingInfo?.workspaceName || 'us'}.`);
    return `https://outlook.office.com/calendar/0/deeplink/compose?subject=${subject}&startdt=${s}&enddt=${e}&body=${body}&location=Online+Meeting`;
  };

  if (isLoadingInfo) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--text-main)] flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-6 h-6 animate-spin text-[var(--text-muted)]" />
          <p className="text-body-lg text-[var(--text-muted)]">Loading scheduling calendar…</p>
        </div>
      </div>
    );
  }

  // ── Unavailable State (no slug / unknown or disabled booking link) ───────
  if (infoFailed || !bookingInfo) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--text-main)] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] p-8 text-center">
          <AlertCircle className="w-8 h-8 text-[var(--text-muted)] mx-auto mb-4" />
          <h1 className="text-title font-semibold mb-2">This booking link is not available</h1>
          <p className="text-body-lg text-[var(--text-muted)] leading-relaxed">
            The link may be incomplete, expired, or turned off. Please check
            the link, or ask the business for a fresh booking link.
          </p>
        </div>
      </div>
    );
  }

  // ── Success State ──────────────────────────────────────────────────────────
  if (bookingConfirmation) {
    const appt = bookingConfirmation.appointment;
    const dateFormatted = new Date(appt.startTime).toLocaleDateString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
    const timeFormatted = new Date(appt.startTime).toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    });

    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--text-main)] flex items-center justify-center p-4">
        <div className="max-w-xl w-full bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] p-6 sm:p-8 shadow-[var(--shadow-card)]">
          <div className="flex flex-col items-center text-center">
            <div className="w-12 h-12 rounded-[var(--radius-panel)] bg-[var(--ds-success-bg)] text-[var(--ds-success)] flex items-center justify-center mb-5">
              <CheckCircle2 className="w-7 h-7" />
            </div>

            <span className="text-caption uppercase tracking-widest font-semibold text-[var(--text-muted)] mb-2">Booking confirmed</span>
            <h1 className="text-page font-semibold mb-2">You're on the calendar</h1>
            <p className="text-[var(--text-muted)] text-body-lg leading-relaxed max-w-md mb-6">
              {bookingConfirmation.confirmationEmail === 'sent' ? (
                <>A confirmation email is on its way to <strong className="text-[var(--text-main)]">{email}</strong>.</>
              ) : (
                <>You're booked, <strong className="text-[var(--text-main)]">{name}</strong>. Add it to your calendar below so you don't miss it.</>
              )}
            </p>

            <div className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-[var(--radius-panel)] p-5 mb-6 text-left space-y-3">
              <div className="flex items-center gap-3 text-body-lg">
                <CalendarIcon className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                <span className="font-semibold">{dateFormatted}</span>
              </div>
              <div className="flex items-center gap-3 text-body-lg">
                <Clock className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                <span>{timeFormatted} ({appt.durationMinutes} minutes)</span>
              </div>
              <div className="flex items-center gap-3 text-body-lg">
                <User className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                <span>{bookingInfo?.workspaceName || 'Your host'}</span>
              </div>
            </div>

            <div className="w-full space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <a
                  href={getGoogleCalendarUrl()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={publicBtnClass}
                >
                  <CalendarPlus className="w-4 h-4" />
                  Add to Google Calendar
                </a>
                <a
                  href={getOutlookCalendarUrl()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={publicBtnClass}
                >
                  <CalendarPlus className="w-4 h-4" />
                  Add to Outlook
                </a>
              </div>

              {bookingConfirmation.icsUrl && (
                <a
                  href={bookingConfirmation.icsUrl}
                  download
                  className={`${publicBtnClass} w-full`}
                >
                  <Download className="w-4 h-4" />
                  Download .ics calendar invite
                </a>
              )}
            </div>

            <Button
              variant="link"
              onClick={() => {
                setBookingConfirmation(null);
                setSelectedSlot(null);
              }}
              className="mt-6 h-11 px-2 text-body-lg"
            >
              &larr; Book another time
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // ── Scheduling Interface ───────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text-main)] flex flex-col justify-between px-4 py-6 sm:p-6 lg:p-10">
      <main className="max-w-5xl mx-auto w-full my-auto">
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] shadow-[var(--shadow-card)] overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          
          {/* Left Column: Meeting Details & Duration */}
          <div className="lg:col-span-5 p-6 sm:p-8 border-b lg:border-b-0 lg:border-r border-[var(--border)] flex flex-col justify-between bg-[var(--sidebar-bg)] text-[var(--sidebar-text-main)]">
            <div>
              <div className="flex items-center gap-2.5 mb-6">
                <div className="stone-logo w-9 h-9 text-body-lg shrink-0" aria-hidden>
                  {(bookingInfo?.workspaceName || 'B').trim().charAt(0).toUpperCase()}
                </div>
                <h3 className="text-body-lg font-semibold tracking-tight">{bookingInfo?.workspaceName || 'Book a time'}</h3>
              </div>

              <h1 className="text-page font-semibold mb-2 leading-tight">
                {bookingInfo?.bookingTitle || 'Book a time'}
              </h1>
              {bookingInfo?.bookingDescription && (
                <p className="text-[var(--sidebar-text-muted)] text-body-lg leading-relaxed mb-6">
                  {bookingInfo.bookingDescription}
                </p>
              )}

              {/* Duration Selector */}
              <div className="space-y-2 mb-6">
                <span className="block text-caption font-semibold text-[var(--sidebar-text-muted)]">Meeting length</span>
                <div className="grid grid-cols-4 gap-2">
                  {(bookingInfo?.availableDurations || [15, 30, 45, 60]).map((dur) => (
                    <Button
                      key={dur}
                      variant="secondary"
                      aria-pressed={selectedDuration === dur}
                      onClick={() => setSelectedDuration(dur)}
                      className={`h-11 px-1 text-body-lg ${
                        selectedDuration === dur ? 'font-semibold bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] shadow-[inset_0_0_0_2px_var(--accent-blue)]' : ''
                      }`}
                    >
                      {dur}m
                    </Button>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5 pt-4 border-t border-[var(--border)] text-body-lg text-[var(--sidebar-text-muted)]">
                <div className="flex items-center gap-2.5">
                  <Clock className="w-4 h-4 shrink-0" />
                  <span>{selectedDuration} minutes</span>
                </div>
                {bookingInfo?.timezone && (
                  <div className="flex items-center gap-2.5">
                    <CalendarIcon className="w-4 h-4 shrink-0" />
                    <span>Times in {bookingInfo.timezone.replace(/_/g, ' ')}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="pt-8 text-body text-[var(--sidebar-text-muted)] space-y-1.5">
              <p className="font-medium text-[var(--sidebar-text-main)]">What happens next</p>
              <p>1. Pick a day and time.</p>
              <p>2. Add your name and email.</p>
              <p>3. Add the invite to your calendar.</p>
            </div>
          </div>

          {/* Right Column: Date Picker, Slots, and Guest Form */}
          <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between">
            {errorMessage && (
              <div role="alert" className="mb-6 p-3.5 rounded-[var(--radius-control)] bg-[var(--ds-danger-bg)] text-[var(--ds-danger)] text-body-lg flex items-center gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            {!selectedSlot ? (
              <div className="space-y-6">
                {/* Month header & navigation */}
                <div className="flex items-center justify-between">
                  <h2 className="text-title font-semibold flex items-center gap-2">
                    <CalendarIcon className="w-4 h-4 text-[var(--text-muted)]" />
                    {monthNames[month]} {year}
                  </h2>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="secondary"
                      iconOnly
                      aria-label="Previous month"
                      disabled={year === new Date().getFullYear() && month <= new Date().getMonth()}
                      onClick={prevMonth}
                      icon={<ChevronLeft className="w-4 h-4" />}
                      className="h-10 w-10"
                    />
                    <Button
                      variant="secondary"
                      iconOnly
                      aria-label="Next month"
                      onClick={nextMonth}
                      icon={<ChevronRight className="w-4 h-4" />}
                      className="h-10 w-10"
                    />
                  </div>
                </div>

                {/* Day grid */}
                <div>
                  <div className="grid grid-cols-7 gap-1 text-center text-caption font-semibold text-[var(--text-muted)] mb-2">
                    <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
                  </div>
                  <div className="grid grid-cols-7 gap-1.5">
                    {Array.from({ length: firstDay }).map((_, i) => (
                      <div key={`empty-${i}`} className="h-10" />
                    ))}
                    {Array.from({ length: daysInMonth }).map((_, i) => {
                      const dayNumber = i + 1;
                      const dayDate = new Date(year, month, dayNumber);
                      const isClosed = bookingInfo?.hours ? !bookingInfo.hours.days.includes(dayDate.getDay()) : false;
                      const isPast = isClosed || dayDate < new Date(new Date().setHours(0, 0, 0, 0));
                      const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(dayNumber).padStart(2, '0')}`;
                      const isSelected = selectedDate === dateStr;
                      const isToday = dateStr === new Date().toISOString().split('T')[0];

                      return (
                        <Button
                          key={dayNumber}
                          variant="secondary"
                          disabled={isPast}
                          aria-pressed={isSelected}
                          aria-label={dayDate.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
                          onClick={() => setSelectedDate(dateStr)}
                          className={`relative h-10 px-0 text-body-lg ${
                            isSelected
                              ? 'font-semibold bg-[var(--accent-blue)] text-[var(--ds-on-primary)] hover:bg-[var(--accent-blue)]'
                              : 'bg-transparent text-[var(--text-main)] hover:bg-[var(--surface-hover)]'
                          }`}
                        >
                          {dayNumber}
                          {isToday && !isSelected && <span aria-hidden className="absolute bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-[var(--accent-blue)]" />}
                        </Button>
                      );
                    })}
                  </div>
                </div>

                {/* Available Slots */}
                <div className="pt-4 border-t border-[var(--border)]">
                  <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between mb-3">
                    <span className="text-body-lg font-semibold">
                      Available times for {new Date(selectedDate + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                    </span>
                    <span className="text-body text-[var(--text-muted)]">
                      {slots.length} available{bookingInfo?.timezone ? ` · ${bookingInfo.timezone.replace(/_/g, ' ')}` : ''}
                    </span>
                  </div>

                  {isLoadingSlots ? (
                    <div aria-busy="true" aria-label="Loading available times" className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {Array.from({ length: 9 }).map((_, i) => <div key={i} className="skeleton h-11 rounded-[var(--radius-control)]" />)}
                    </div>
                  ) : slotsFailed ? (
                    <div role="alert" className="text-center py-8 bg-[var(--bg)] rounded-[var(--radius-panel)] border border-[var(--border)] p-4">
                      <p className="text-body-lg font-medium">Available times could not be loaded.</p>
                      <p className="text-body text-[var(--text-muted)] mt-1">Pick another day, or reload this page to try again.</p>
                    </div>
                  ) : slots.length === 0 ? (
                    <div className="text-center py-8 bg-[var(--bg)] rounded-[var(--radius-panel)] border border-[var(--border)] p-4">
                      <CalendarIcon className="w-7 h-7 text-[var(--text-muted)] mx-auto mb-2" />
                      <p className="text-body-lg font-medium">No open slots on this date.</p>
                      <p className="text-body text-[var(--text-muted)] mt-1">Please select another day on the calendar.</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-56 overflow-y-auto pr-1">
                      {slots.map((slot) => (
                        <Button
                          key={slot}
                          variant="secondary"
                          onClick={() => setSelectedSlot(slot)}
                          className="cal-event h-11 px-3 text-body-lg hover:bg-[var(--surface-hover)]"
                        >
                          <Clock className="w-4 h-4" />
                          {formatSlotDisplay(slot)}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              /* Contact details step once slot is selected */
              <form onSubmit={handleBookingSubmit} className="space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
                  <Button
                    variant="link"
                    onClick={() => setSelectedSlot(null)}
                    className="h-11 px-0 text-body-lg"
                  >
                    &larr; Change time
                  </Button>
                  <div className="text-right text-body-lg">
                    <span className="text-[var(--text-muted)]">Selected: </span>
                    <strong className="text-[var(--text-main)]">
                      {new Date(selectedDate + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} at {formatSlotDisplay(selectedSlot)}
                    </strong>
                  </div>
                </div>

                <div>
                  <label className="block text-caption font-semibold text-[var(--text-muted)] mb-1.5">
                    Your full name <span className="text-[var(--ds-danger)]">*</span>
                  </label>
                  <TextField
                      type="text"
                      required
                      placeholder="Jane Doe" autoComplete="name" aria-label="Your full name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="h-11 px-3.5 text-body-lg"
                    />
                </div>

                <div>
                  <label className="block text-caption font-semibold text-[var(--text-muted)] mb-1.5">
                    Work email <span className="text-[var(--ds-danger)]">*</span>
                  </label>
                  <TextField
                      type="email"
                      required
                      placeholder="jane@company.com" autoComplete="email" aria-label="Work email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="h-11 px-3.5 text-body-lg"
                    />
                </div>

                <div>
                  <label className="block text-caption font-semibold text-[var(--text-muted)] mb-1.5">
                    Phone number (optional)
                  </label>
                  <TextField
                      type="tel"
                      placeholder="+1 (555) 000-0000" autoComplete="tel" aria-label="Phone number (optional)"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="h-11 px-3.5 text-body-lg"
                    />
                </div>

                <div>
                  <label className="block text-caption font-semibold text-[var(--text-muted)] mb-1.5">
                    What would you like to discuss?
                  </label>
                  <TextAreaField
                    rows={3}
                    placeholder="Briefly tell us about your project or questions…"
                    aria-label="What would you like to discuss?"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="px-3.5 py-2.5 text-body-lg"
                  />
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  disabled={isSubmitting}
                  className="w-full h-11 px-4 text-body-lg"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Reserving your time…
                    </>
                  ) : (
                    'Confirm booking'
                  )}
                </Button>
              </form>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
