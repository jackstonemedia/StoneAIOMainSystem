/**
 * Lead Capture Kit — Settings → Lead Capture (Phase 2 Slice 1).
 *
 * Simple on purpose: each capture source is a card with the link to copy,
 * a QR download, and a test button. Everything else (tag, follow-up task,
 * secret, allowed origins, booking hours/timezone) is tucked under
 * "Advanced". Links always contain the source's real public key / booking
 * slug from the API — never a placeholder, never the workspace id.
 */
import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { Copy, Download, Loader2, Plus, QrCode, RefreshCw, Trash2 } from '../shared/icons';
import { apiFetch } from '../../lib/apiClient';
import { useToast } from '../ui/Toast';
import { useWorkspaceConfig } from '../../hooks/useWorkspaceConfig';

interface CaptureSource {
  id: string;
  kind: 'form' | 'booking' | 'widget' | 'qr' | 'manual';
  label: string;
  publicKey: string;
  hasSecret: boolean;
  enabled: boolean;
  tag: string | null;
  createTask: boolean;
  taskDueHours: number;
  allowedOrigins: string[];
  slug: string | null;
  timezone: string;
  bookingTitle: string | null;
  bookingDescription: string | null;
  hours: { days: number[]; startHour: number; endHour: number };
  durations: number[];
  isDefault: boolean;
}

interface Analytics {
  totals: { accepted: number; duplicate: number; spam: number; booked: number };
  bySource: { captureSourceId: string | null; accepted: number; duplicate: number; spam: number; booked: number }[];
}

const KIND_LABELS: Record<string, string> = {
  form: 'Website form',
  booking: 'Booking link',
  qr: 'QR code',
  widget: 'Website chat',
  manual: 'Manual',
};

const TIMEZONES = [
  'America/Los_Angeles', 'America/Denver', 'America/Chicago', 'America/New_York',
  'America/Phoenix', 'Pacific/Honolulu', 'America/Anchorage',
  'Europe/London', 'Europe/Paris', 'Australia/Sydney', 'UTC',
];

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Appointment-type templates (Phase 6): preview first, then one click
// creates a normal editable booking link using the canonical business
// hours/time zone. Installing sends nothing to anyone.
const APPOINTMENT_TEMPLATES = [
  {
    id: 'consultation',
    label: 'Consultation',
    bookingTitle: 'Book a consultation',
    bookingDescription: 'A short call to talk through what you need and whether we are the right fit.',
    durations: [15, 30],
  },
  {
    id: 'estimate-visit',
    label: 'Estimate / quote visit',
    bookingTitle: 'Book an estimate visit',
    bookingDescription: 'We come out, look at the job, and leave you a written quote.',
    durations: [30, 60],
  },
  {
    id: 'service-appointment',
    label: 'Service appointment',
    bookingTitle: 'Book a service appointment',
    bookingDescription: 'Book the job itself. We will confirm the details before we arrive.',
    durations: [60, 90, 120],
  },
  {
    id: 'follow-up',
    label: 'Follow-up',
    bookingTitle: 'Book a follow-up',
    bookingDescription: 'A quick check-in after your appointment or job.',
    durations: [15],
  },
];

async function jsonOrThrow(res: Response) {
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error || `Request failed (${res.status})`);
  }
  return res.json();
}

function sourceLink(source: CaptureSource): string {
  const origin = window.location.origin;
  return source.kind === 'booking' && source.slug
    ? `${origin}/book/${source.slug}`
    : `${origin}/f/${source.publicKey}`;
}

function embedSnippet(source: CaptureSource): string {
  if (source.kind === 'booking') {
    return `<a href="${sourceLink(source)}">Book a time</a>`;
  }
  return [
    `fetch('${sourceLink(source)}', {`,
    `  method: 'POST',`,
    `  headers: { 'Content-Type': 'application/json' },`,
    `  body: JSON.stringify({`,
    `    firstName: 'John', lastName: 'Doe',`,
    `    email: 'john@example.com', phone: '555-0199',`,
    `    company_website: '' // honeypot: keep empty, hide the field`,
    `  })`,
    `});`,
  ].join('\n');
}

export default function LeadCaptureKit() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [newLabel, setNewLabel] = useState('');
  const [newKind, setNewKind] = useState<'form' | 'booking' | 'qr'>('form');
  const [revealedSecret, setRevealedSecret] = useState<{ sourceId: string; secret: string } | null>(null);
  const [qrBySource, setQrBySource] = useState<Record<string, string>>({});
  const [utm, setUtm] = useState({ source: '', medium: '', campaign: '' });

  const { data, isLoading, error } = useQuery<{ sources: CaptureSource[] }>({
    queryKey: ['capture', 'sources'],
    queryFn: () => apiFetch('/api/capture/sources').then(jsonOrThrow),
  });
  const { data: workspaceConfig } = useWorkspaceConfig();
  const { data: analytics } = useQuery<Analytics>({
    queryKey: ['capture', 'analytics'],
    queryFn: () => apiFetch('/api/capture/analytics?days=30').then(jsonOrThrow),
  });
  const sources = data?.sources ?? [];

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const out: Record<string, string> = {};
      for (const s of sources) {
        try { out[s.id] = await QRCode.toDataURL(sourceLink(s), { width: 320, margin: 1 }); } catch { /* QR optional */ }
      }
      if (!cancelled) setQrBySource(out);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(sources.map((s) => [s.id, s.publicKey, s.slug]))]);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['capture'] });
  };

  const createSource = useMutation({
    mutationFn: () => apiFetch('/api/capture/sources', {
      method: 'POST',
      body: JSON.stringify({ kind: newKind, label: newLabel.trim() || undefined }),
    }).then(jsonOrThrow),
    onSuccess: () => { setNewLabel(''); invalidate(); toast('success', 'Capture source created'); },
    onError: (e: any) => toast('error', 'Could not create source', e?.message),
  });

  const installAppointmentTemplate = useMutation({
    mutationFn: (t: (typeof APPOINTMENT_TEMPLATES)[number]) =>
      apiFetch('/api/capture/sources', {
        method: 'POST',
        body: JSON.stringify({
          kind: 'booking',
          label: t.label,
          bookingTitle: t.bookingTitle,
          bookingDescription: t.bookingDescription,
          durations: t.durations,
          timezone: workspaceConfig?.timezone || undefined,
          hours: workspaceConfig?.hours,
        }),
      }).then(jsonOrThrow),
    onSuccess: () => {
      invalidate();
      qc.invalidateQueries({ queryKey: ['onboarding', 'checklist'] });
      toast('success', 'Appointment type added', 'Edit its title, durations and hours below — nothing was sent to anyone.');
    },
    onError: (e: any) => toast('error', 'Could not add appointment type', e?.message),
  });

  const patchSource = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Record<string, unknown> }) =>
      apiFetch(`/api/capture/sources/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }).then(jsonOrThrow),
    onSuccess: () => { invalidate(); toast('success', 'Saved'); },
    onError: (e: any) => toast('error', 'Could not save', e?.message),
  });

  const deleteSource = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/capture/sources/${id}`, { method: 'DELETE' }).then(jsonOrThrow),
    onSuccess: () => { invalidate(); toast('success', 'Capture source deleted'); },
    onError: (e: any) => toast('error', 'Could not delete', e?.message),
  });

  const rotateSecret = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/capture/sources/${id}/rotate-secret`, { method: 'POST' }).then(jsonOrThrow),
    onSuccess: (d: any, id: string) => {
      setRevealedSecret({ sourceId: id, secret: d.secret });
      invalidate();
      toast('success', 'New secret created', 'Copy it now — it is shown only once.');
    },
    onError: (e: any) => toast('error', 'Could not rotate secret', e?.message),
  });

  const clearSecret = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/capture/sources/${id}/clear-secret`, { method: 'POST' }).then(jsonOrThrow),
    onSuccess: () => { setRevealedSecret(null); invalidate(); toast('success', 'Secret removed'); },
    onError: (e: any) => toast('error', 'Could not remove secret', e?.message),
  });

  const testCapture = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/capture/sources/${id}/test`, { method: 'POST', body: '{}' }).then(jsonOrThrow),
    onSuccess: (d: any) => { invalidate(); toast('success', 'Test capture', d.message); },
    onError: (e: any) => toast('error', 'Test capture failed', e?.message),
  });

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast('success', `${what} copied`);
    } catch {
      toast('error', 'Copy failed', 'Select the text and copy it manually.');
    }
  };

  const utmLink = (source: CaptureSource) => {
    const params = new URLSearchParams();
    if (utm.source) params.set('utm_source', utm.source);
    if (utm.medium) params.set('utm_medium', utm.medium);
    if (utm.campaign) params.set('utm_campaign', utm.campaign);
    const qs = params.toString();
    return qs ? `${sourceLink(source)}?${qs}` : sourceLink(source);
  };

  const statsFor = (id: string) => analytics?.bySource.find((b) => b.captureSourceId === id);

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-body text-text-muted py-8">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading capture sources…
      </div>
    );
  }
  if (error) {
    return (
      <div className="p-4 rounded-[var(--radius-panel)] border border-border bg-surface text-body text-text-main">
        Could not load capture sources. {(error as Error).message}
        <button onClick={() => invalidate()} className="ml-3 text-text-main font-semibold">Retry</button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-title font-semibold text-text-main mb-0.5">Lead Capture</h2>
        <p className="text-body text-text-muted">
          Share a link, embed a form, or print a QR code. Every lead lands in Contacts with a
          follow-up task — no duplicates, no spam triggers.
        </p>
        {analytics && (
          <p className="text-caption text-text-muted mt-2">
            Last 30 days: <strong className="text-text-main tabular-nums">{analytics.totals.accepted}</strong> leads captured
            {' · '}<strong className="text-text-main tabular-nums">{analytics.totals.booked}</strong> booked
            {' · '}{analytics.totals.duplicate} duplicates filtered
            {' · '}{analytics.totals.spam} spam blocked
          </p>
        )}
      </div>

      {/* Appointment-type templates: preview, then add an editable
          booking link. Hours/time zone come from canonical config. */}
      <div className="bg-surface border border-border rounded-[var(--radius-panel)] p-6">
        <h3 className="text-body font-semibold text-text-main">Appointment types</h3>
        <p className="text-caption text-text-muted mt-0.5 mb-3">
          Start from a template — preview shows exactly what customers will see.
          Adding one creates an editable booking link
          {workspaceConfig?.timezone
            ? <> in <strong className="text-text-main">{workspaceConfig.timezone.replace(/_/g, ' ')}</strong> during your business hours</>
            : <> — set your business hours &amp; time zone in Settings → General first for accurate slots</>}.
          Nothing is sent to anyone.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {APPOINTMENT_TEMPLATES.map((t) => (
            <div key={t.id} className="rounded-[var(--radius-control)] border border-border bg-bg p-3">
              <p className="text-body font-semibold text-text-main">{t.bookingTitle}</p>
              <p className="text-caption text-text-muted mt-0.5">{t.bookingDescription}</p>
              <p className="text-caption text-text-muted mt-1.5">
                Durations: {t.durations.map((d) => `${d} min`).join(' · ')}
              </p>
              <button
                type="button"
                onClick={() => installAppointmentTemplate.mutate(t)}
                disabled={installAppointmentTemplate.isPending}
                className="inline-flex items-center justify-center mt-2 px-3 h-[var(--ds-control-h)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] rounded-[var(--radius-control)] text-body font-semibold hover:opacity-90 disabled:opacity-50"
              >
                Add this appointment type
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Create a labeled source */}
      <div className="bg-surface border border-border rounded-[var(--radius-panel)] p-6 flex flex-col sm:flex-row gap-2">
        <input
          value={newLabel}
          onChange={(e) => setNewLabel(e.target.value)}
          placeholder="Label — e.g. Discord, Website, Truck QR, Beta booking"
          className="flex-1 px-3 h-[var(--ds-control-h)] bg-[var(--ds-panel)] border border-[var(--ds-border)] rounded-[var(--radius-input)] text-body-lg leading-5 text-text-main outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] disabled:opacity-45 disabled:cursor-not-allowed"
        />
        <select
          value={newKind}
          onChange={(e) => setNewKind(e.target.value as any)}
          className="px-3 h-[var(--ds-control-h)] bg-[var(--ds-panel)] border border-[var(--ds-border)] rounded-[var(--radius-input)] text-body-lg leading-5 text-text-main outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] disabled:opacity-45 disabled:cursor-not-allowed"
        >
          <option value="form">Website form</option>
          <option value="booking">Booking link</option>
          <option value="qr">QR code</option>
        </select>
        <button
          onClick={() => createSource.mutate()}
          disabled={createSource.isPending}
          className="flex items-center justify-center gap-1.5 px-4 h-[var(--ds-control-h)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] rounded-[var(--radius-control)] text-body font-semibold hover:opacity-90 disabled:opacity-50"
        >
          <Plus className="w-4 h-4" /> Add source
        </button>
      </div>

      {sources.map((source) => {
        const stats = statsFor(source.id);
        const link = sourceLink(source);
        return (
          <div key={source.id} className="bg-surface border border-border rounded-[var(--radius-panel)] overflow-hidden">
            <div className="px-6 py-4 flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-body-lg font-semibold text-text-main">{source.label}</h3>
                  <span className="inline-flex items-center text-caption font-medium bg-[var(--ds-selected)] text-text-main rounded-full px-2 py-0.5">
                    {KIND_LABELS[source.kind] || source.kind}
                  </span>
                  {!source.enabled && (
                    <span className="block mb-1.5 text-caption font-medium text-text-muted">Off</span>
                  )}
                </div>
                <p className="text-caption text-text-muted mt-1">
                  {stats
                    ? `${stats.accepted} leads · ${stats.booked} booked · ${stats.duplicate} duplicates · ${stats.spam} spam (30 days)`
                    : 'No captures yet in the last 30 days.'}
                </p>
              </div>
              <label className="flex items-center gap-2 text-caption text-text-muted shrink-0 cursor-pointer">
                {source.enabled ? 'On' : 'Off'}
                <input
                  type="checkbox"
                  checked={source.enabled}
                  onChange={(e) => patchSource.mutate({ id: source.id, patch: { enabled: e.target.checked } })}
                  className="sr-only peer"
                />
                <span className="w-11 h-6 bg-surface-hover border border-border rounded-full peer-checked:bg-[var(--ds-success)] relative after:content-[''] after:absolute after:top-[1px] after:left-[1px] after:bg-[var(--ds-button-bg)] after:border after:border-border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:translate-x-5 inline-block" />
              </label>
            </div>

            <div className="px-6 pb-6 space-y-4">
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  value={link}
                  className="flex-1 px-3 h-[var(--ds-control-h)] bg-[var(--ds-panel)] border border-[var(--ds-border)] rounded-[var(--radius-input)] text-caption text-text-main font-mono outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] disabled:opacity-45 disabled:cursor-not-allowed"
                />
                <button
                  onClick={() => copy(link, source.kind === 'booking' ? 'Booking link' : 'Form link')}
                  className="flex items-center gap-1.5 px-3 h-[var(--ds-control-h)] rounded-[var(--radius-control)] border border-transparent bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] text-body font-semibold hover:text-text-main shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" /> Copy link
                </button>
                <button
                  onClick={() => copy(embedSnippet(source), 'Embed code')}
                  className="flex items-center gap-1.5 px-3 h-[var(--ds-control-h)] rounded-[var(--radius-control)] border border-transparent bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] text-body font-semibold hover:text-text-main shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" /> Embed
                </button>
                {qrBySource[source.id] && (
                  <a
                    href={qrBySource[source.id]}
                    download={`${source.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-qr.png`}
                    className="flex items-center gap-1.5 px-3 h-[var(--ds-control-h)] rounded-[var(--radius-control)] border border-transparent bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] text-body font-semibold hover:text-text-main shrink-0"
                  >
                    <QrCode className="w-3.5 h-3.5" /> QR
                    <Download className="w-3 h-3" />
                  </a>
                )}
                <button
                  onClick={() => testCapture.mutate(source.id)}
                  disabled={testCapture.isPending}
                  className="inline-flex items-center justify-center px-3 h-[var(--ds-control-h)] rounded-[var(--radius-control)] border border-transparent bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] text-body font-semibold hover:text-text-main shrink-0 disabled:opacity-50"
                >
                  Send test lead
                </button>
              </div>

              {/* UTM builder (tucked) */}
              <details>
                <summary className="text-caption font-semibold text-text-muted cursor-pointer">Campaign link (UTM)</summary>
                <div className="flex flex-col sm:flex-row gap-2 mt-2">
                  {(['source', 'medium', 'campaign'] as const).map((field) => (
                    <input
                      key={field}
                      value={utm[field]}
                      onChange={(e) => setUtm((u) => ({ ...u, [field]: e.target.value }))}
                      placeholder={`utm_${field}`}
                      className="flex-1 px-3 h-[var(--ds-control-h)] bg-[var(--ds-panel)] border border-[var(--ds-border)] rounded-[var(--radius-input)] text-caption text-text-main font-mono outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] disabled:opacity-45 disabled:cursor-not-allowed"
                    />
                  ))}
                  <button
                    onClick={() => copy(utmLink(source), 'Campaign link')}
                    className="flex items-center justify-center gap-1.5 px-3 h-[var(--ds-control-h)] rounded-[var(--radius-control)] border border-transparent bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] text-body font-semibold hover:text-text-main shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" /> Copy campaign link
                  </button>
                </div>
              </details>

              {/* Advanced (tucked) */}
              <details>
                <summary className="text-caption font-semibold text-text-muted cursor-pointer">Advanced</summary>
                <div className="mt-3 space-y-4 text-body">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <label className="block">
                      <span className="block mb-1.5 text-caption font-medium text-text-muted">Tag new leads</span>
                      <input
                        defaultValue={source.tag || ''}
                        placeholder="e.g. discord"
                        onBlur={(e) => {
                          if ((e.target.value.trim() || null) !== source.tag) {
                            patchSource.mutate({ id: source.id, patch: { tag: e.target.value.trim() || null } });
                          }
                        }}
                        className="w-full px-3 h-[var(--ds-control-h)] bg-[var(--ds-panel)] border border-[var(--ds-border)] rounded-[var(--radius-input)] text-text-main text-body-lg leading-5 outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] disabled:opacity-45 disabled:cursor-not-allowed"
                      />
                    </label>
                    <label className="flex items-center gap-2 pt-5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={source.createTask}
                        className="w-4 h-4 shrink-0 cursor-pointer accent-[var(--primary)]"
                        onChange={(e) => patchSource.mutate({ id: source.id, patch: { createTask: e.target.checked } })}
                      />
                      Create follow-up task
                    </label>
                    <label className="block">
                      <span className="block mb-1.5 text-caption font-medium text-text-muted">Task due (hours)</span>
                      <input
                        type="number"
                        min={1}
                        max={720}
                        defaultValue={source.taskDueHours}
                        onBlur={(e) => {
                          const v = Number(e.target.value);
                          if (v && v !== source.taskDueHours) {
                            patchSource.mutate({ id: source.id, patch: { taskDueHours: v } });
                          }
                        }}
                        className="w-full px-3 h-[var(--ds-control-h)] bg-[var(--ds-panel)] border border-[var(--ds-border)] rounded-[var(--radius-input)] text-text-main text-body-lg leading-5 outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] disabled:opacity-45 disabled:cursor-not-allowed"
                      />
                    </label>
                  </div>

                  {source.kind !== 'booking' && (
                    <>
                      <label className="block">
                        <span className="block mb-1.5 text-caption font-medium text-text-muted">
                          Allowed website origins (one per line, blank = any)
                        </span>
                        <textarea
                          defaultValue={source.allowedOrigins.join('\n')}
                          rows={2}
                          placeholder="https://yourwebsite.com"
                          onBlur={(e) => {
                            const origins = e.target.value.split('\n').map((o) => o.trim()).filter(Boolean);
                            if (JSON.stringify(origins) !== JSON.stringify(source.allowedOrigins)) {
                              patchSource.mutate({ id: source.id, patch: { allowedOrigins: origins } });
                            }
                          }}
                          className="w-full px-3 py-2 bg-[var(--ds-panel)] border border-[var(--ds-border)] rounded-[var(--radius-input)] text-text-main font-mono text-caption outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] disabled:opacity-45 disabled:cursor-not-allowed"
                        />
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-text-muted">
                          {source.hasSecret
                            ? 'A secret is set — submissions must send it (x-capture-secret header).'
                            : 'No secret set — anyone with the link can submit (rate-limited + spam-filtered).'}
                        </span>
                        <button
                          onClick={() => rotateSecret.mutate(source.id)}
                          className="flex items-center gap-1.5 px-3 h-[var(--ds-control-h)] rounded-[var(--radius-control)] border border-transparent bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] text-body font-semibold hover:text-text-main"
                        >
                          <RefreshCw className="w-3.5 h-3.5" /> {source.hasSecret ? 'Rotate secret' : 'Add secret'}
                        </button>
                        {source.hasSecret && (
                          <button
                            onClick={() => clearSecret.mutate(source.id)}
                            className="inline-flex items-center justify-center px-3 h-[var(--ds-control-h)] rounded-[var(--radius-control)] border border-transparent bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] text-body font-semibold hover:text-text-main"
                          >
                            Remove secret
                          </button>
                        )}
                      </div>
                      {revealedSecret?.sourceId === source.id && (
                        <div className="flex items-center gap-2 p-3 rounded-[var(--radius-control)] border border-border bg-bg">
                          <code className="flex-1 text-caption font-mono text-text-main break-all">{revealedSecret.secret}</code>
                          <button
                            onClick={() => copy(revealedSecret.secret, 'Secret')}
                            className="flex items-center gap-1.5 px-3 h-[var(--ds-control-h)] rounded-[var(--radius-control)] border border-transparent bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] text-body font-semibold hover:text-text-main shrink-0"
                          >
                            <Copy className="w-3.5 h-3.5" /> Copy
                          </button>
                        </div>
                      )}
                    </>
                  )}

                  {source.kind === 'booking' && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="block">
                          <span className="block mb-1.5 text-caption font-medium text-text-muted">Booking title</span>
                          <input
                            defaultValue={source.bookingTitle || ''}
                            placeholder="Book a time with us"
                            onBlur={(e) => {
                              if ((e.target.value.trim() || null) !== source.bookingTitle) {
                                patchSource.mutate({ id: source.id, patch: { bookingTitle: e.target.value.trim() || null } });
                              }
                            }}
                            className="w-full px-3 h-[var(--ds-control-h)] bg-[var(--ds-panel)] border border-[var(--ds-border)] rounded-[var(--radius-input)] text-text-main text-body-lg leading-5 outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] disabled:opacity-45 disabled:cursor-not-allowed"
                          />
                        </label>
                        <label className="block">
                          <span className="block mb-1.5 text-caption font-medium text-text-muted">Timezone</span>
                          <select
                            value={source.timezone}
                            onChange={(e) => patchSource.mutate({ id: source.id, patch: { timezone: e.target.value } })}
                            className="w-full px-3 h-[var(--ds-control-h)] bg-[var(--ds-panel)] border border-[var(--ds-border)] rounded-[var(--radius-input)] text-text-main text-body-lg leading-5 outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] disabled:opacity-45 disabled:cursor-not-allowed"
                          >
                            {[...new Set([source.timezone, ...TIMEZONES])].map((tz) => (
                              <option key={tz} value={tz}>{tz.replace(/_/g, ' ')}</option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="block mb-1.5 text-caption font-medium text-text-muted">Days</span>
                        {DAY_NAMES.map((name, day) => (
                          <label key={day} className="flex items-center gap-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={source.hours.days.includes(day)}
                              className="w-4 h-4 shrink-0 cursor-pointer accent-[var(--primary)]"
                              onChange={(e) => {
                                const days = e.target.checked
                                  ? [...source.hours.days, day].sort()
                                  : source.hours.days.filter((d) => d !== day);
                                if (days.length) patchSource.mutate({ id: source.id, patch: { hours: { ...source.hours, days } } });
                              }}
                            />
                            {name}
                          </label>
                        ))}
                        <label className="flex items-center gap-1">
                          From
                          <input
                            type="number" min={0} max={23} defaultValue={source.hours.startHour}
                            onBlur={(e) => {
                              const v = Number(e.target.value);
                              if (Number.isInteger(v) && v !== source.hours.startHour) {
                                patchSource.mutate({ id: source.id, patch: { hours: { ...source.hours, startHour: v } } });
                              }
                            }}
                            className="w-16 px-2 h-[var(--ds-control-h)] bg-[var(--ds-panel)] border border-[var(--ds-border)] rounded-[var(--radius-input)] text-text-main text-body-lg leading-5 outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] disabled:opacity-45 disabled:cursor-not-allowed"
                          />
                        </label>
                        <label className="flex items-center gap-1">
                          To
                          <input
                            type="number" min={1} max={24} defaultValue={source.hours.endHour}
                            onBlur={(e) => {
                              const v = Number(e.target.value);
                              if (Number.isInteger(v) && v !== source.hours.endHour) {
                                patchSource.mutate({ id: source.id, patch: { hours: { ...source.hours, endHour: v } } });
                              }
                            }}
                            className="w-16 px-2 h-[var(--ds-control-h)] bg-[var(--ds-panel)] border border-[var(--ds-border)] rounded-[var(--radius-input)] text-text-main text-body-lg leading-5 outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] disabled:opacity-45 disabled:cursor-not-allowed"
                          />
                        </label>
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="block mb-1.5 text-caption font-medium text-text-muted">Lengths</span>
                        {[15, 30, 45, 60].map((dur) => (
                          <label key={dur} className="flex items-center gap-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={source.durations.includes(dur)}
                              className="w-4 h-4 shrink-0 cursor-pointer accent-[var(--primary)]"
                              onChange={(e) => {
                                const durations = e.target.checked
                                  ? [...source.durations, dur].sort((a, b) => a - b)
                                  : source.durations.filter((d) => d !== dur);
                                if (durations.length) patchSource.mutate({ id: source.id, patch: { durations } });
                              }}
                            />
                            {dur}m
                          </label>
                        ))}
                      </div>
                    </div>
                  )}

                  {!source.isDefault && (
                    <button
                      onClick={() => deleteSource.mutate(source.id)}
                      className="flex items-center gap-1.5 px-3 h-[var(--ds-control-h)] rounded-[var(--radius-control)] border border-transparent bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] text-body font-semibold hover:text-[var(--ds-danger)]"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete source
                    </button>
                  )}
                </div>
              </details>
            </div>
          </div>
        );
      })}
    </div>
  );
}
