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
import { Button } from '../shared/Button';
import { SelectField } from '../shared/fields';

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
      toast('success', 'Appointment type added', 'Edit its title, durations and hours below. Nothing was sent to anyone.');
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
      toast('success', 'New secret created', 'Copy it now. It is shown only once.');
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
      <div className="flex items-center gap-2 text-body text-text-muted py-10">
        <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading capture sources…
      </div>
    );
  }
  if (error) {
    return (
      <div className="px-4 py-3.5 rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)] text-body text-text-main flex items-center gap-3 flex-wrap">
        <span>Could not load capture sources. {(error as Error).message}</span>
        <Button onClick={() => invalidate()}>Retry</Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-display text-[17px] font-semibold text-text-main mb-0.5">Lead capture</h2>
        <p className="text-body text-text-muted">
          Share a link, embed a form, or print a QR code. Every lead lands in Contacts with a
          follow-up task, with duplicates and spam filtered out.
        </p>
        {analytics && (
          <p className="text-caption text-text-muted mt-1.5 tabular-nums">
            Last 30 days: <span className="font-medium text-text-main">{analytics.totals.accepted}</span> leads captured
            {' · '}<span className="font-medium text-text-main">{analytics.totals.booked}</span> booked
            {' · '}{analytics.totals.duplicate} duplicates filtered
            {' · '}{analytics.totals.spam} spam blocked
          </p>
        )}
      </div>

      {/* Appointment-type templates: preview, then add an editable
          booking link. Hours/time zone come from canonical config. */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] px-5 py-4">
        <h3 className="text-body-lg font-semibold text-text-main">Appointment types</h3>
        <p className="text-body text-text-muted mt-0.5 mb-3">
          Start from a template. The preview shows exactly what customers will see.
          Adding one creates an editable booking link
          {workspaceConfig?.timezone
            ? <> in <span className="font-medium text-text-main">{workspaceConfig.timezone.replace(/_/g, ' ')}</span> during your business hours</>
            : <> . Set your business hours and time zone in Settings, then General, first for accurate slots</>}.
          Nothing is sent to anyone.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {APPOINTMENT_TEMPLATES.map((t) => (
            <div key={t.id} className="rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--bg)] px-5 py-4">
              <p className="text-body font-medium text-text-main">{t.bookingTitle}</p>
              <p className="text-body text-text-muted mt-0.5">{t.bookingDescription}</p>
              <p className="text-caption text-text-muted mt-1.5 tabular-nums">
                Durations: {t.durations.map((d) => `${d} min`).join(' · ')}
              </p>
              <Button className="mt-3" onClick={() => installAppointmentTemplate.mutate(t)} disabled={installAppointmentTemplate.isPending}>Add this appointment type</Button>
            </div>
          ))}
        </div>
      </div>

      {/* Create a labeled source */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] px-5 py-4 flex flex-col sm:flex-row gap-2">
        <input
          value={newLabel}
          onChange={(e) => setNewLabel(e.target.value)}
          placeholder="Label, e.g. Discord, Website, Truck QR"
          className="flex-1 min-w-0 h-[var(--ds-control-h)] px-3 rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-body-lg text-[var(--ds-text)] placeholder:text-[var(--ds-text-muted)] outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)]"
        />
        <SelectField aria-label="Source kind" value={newKind} onChange={(e) => setNewKind(e.target.value as any)} className="sm:w-[180px]">
          <option value="form">Website form</option>
          <option value="booking">Booking link</option>
          <option value="qr">QR code</option>
        </SelectField>
        <Button variant="primary" icon={<Plus className="w-4 h-4" aria-hidden />} onClick={() => createSource.mutate()} disabled={createSource.isPending}>Add source</Button>
      </div>

      {sources.map((source) => {
        const stats = statsFor(source.id);
        const link = sourceLink(source);
        return (
          <div key={source.id} className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] overflow-hidden">
            <div className="px-4 pt-3.5 pb-3 flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-body-lg font-semibold text-text-main">{source.label}</h3>
                  <span className="inline-flex items-center h-6 px-2.5 rounded-full text-caption font-medium bg-[var(--ds-raised)] text-text-muted">
                    {KIND_LABELS[source.kind] || source.kind}
                  </span>
                  {!source.enabled && (
                    <span className="inline-flex items-center h-6 px-2.5 rounded-full text-caption font-medium bg-[var(--ds-raised)] text-text-muted">Off</span>
                  )}
                </div>
                <p className="text-caption text-text-muted mt-0.5 tabular-nums">
                  {stats
                    ? `${stats.accepted} leads · ${stats.booked} booked · ${stats.duplicate} duplicates · ${stats.spam} spam (30 days)`
                    : 'No captures yet in the last 30 days.'}
                </p>
              </div>
              <label className="flex items-center gap-2 text-body text-text-muted shrink-0 cursor-pointer">
                {source.enabled ? 'On' : 'Off'}
                <input
                  type="checkbox"
                  checked={source.enabled}
                  onChange={(e) => patchSource.mutate({ id: source.id, patch: { enabled: e.target.checked } })}
                  className="sr-only peer"
                />
                <span className="w-11 h-6 bg-[var(--ds-selected)] rounded-full peer-checked:bg-[var(--ds-primary)] relative after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-transform after:duration-100 peer-checked:after:translate-x-full inline-block" />
              </label>
            </div>

            <div className="px-4 pb-3.5 space-y-3">
              <div className="flex items-center gap-2 flex-wrap">
                <input
                  readOnly
                  value={link}
                  className="flex-1 min-w-[200px] h-[var(--ds-control-h)] px-3 rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-body-lg text-[var(--ds-text)] placeholder:text-[var(--ds-text-muted)] outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] font-mono text-body"
                />
                <Button icon={<Copy className="w-4 h-4" aria-hidden />} onClick={() => copy(link, source.kind === 'booking' ? 'Booking link' : 'Form link')}>Copy link</Button>
                <Button icon={<Copy className="w-4 h-4" aria-hidden />} onClick={() => copy(embedSnippet(source), 'Embed code')}>Embed</Button>
                {qrBySource[source.id] && (
                  <a
                    href={qrBySource[source.id]}
                    download={`${source.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-qr.png`}
                    className="flex items-center gap-2 h-[var(--ds-control-h)] px-3 rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] text-body font-medium text-text-main hover:bg-[var(--ds-button-bg-hover)] transition-colors duration-100 shrink-0"
                  >
                    <QrCode className="w-4 h-4" aria-hidden /> QR
                    <Download className="w-3.5 h-3.5" aria-hidden />
                  </a>
                )}
                <Button onClick={() => testCapture.mutate(source.id)} disabled={testCapture.isPending}>Send test lead</Button>
              </div>

              {/* UTM builder (tucked) */}
              <details>
                <summary className="text-body font-medium text-text-muted hover:text-text-main transition-colors duration-100 cursor-pointer">Campaign link (UTM)</summary>
                <div className="flex flex-col sm:flex-row gap-2 mt-2">
                  {(['source', 'medium', 'campaign'] as const).map((field) => (
                    <input
                      key={field}
                      value={utm[field]}
                      onChange={(e) => setUtm((u) => ({ ...u, [field]: e.target.value }))}
                      placeholder={`utm_${field}`}
                      className="flex-1 min-w-[200px] h-[var(--ds-control-h)] px-3 rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-body-lg text-[var(--ds-text)] placeholder:text-[var(--ds-text-muted)] outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] font-mono text-body"
                    />
                  ))}
                  <Button icon={<Copy className="w-4 h-4" aria-hidden />} onClick={() => copy(utmLink(source), 'Campaign link')}>Copy campaign link</Button>
                </div>
              </details>

              {/* Advanced (tucked) */}
              <details>
                <summary className="text-body font-medium text-text-muted hover:text-text-main transition-colors duration-100 cursor-pointer">Advanced</summary>
                <div className="mt-3 space-y-4 text-body">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <label className="block">
                      <span className="text-caption font-medium text-[var(--text-muted)] mb-1.5 block">Tag new leads</span>
                      <input
                        defaultValue={source.tag || ''}
                        placeholder="e.g. discord"
                        onBlur={(e) => {
                          if ((e.target.value.trim() || null) !== source.tag) {
                            patchSource.mutate({ id: source.id, patch: { tag: e.target.value.trim() || null } });
                          }
                        }}
                        className="w-full h-[var(--ds-control-h)] px-3 rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-body-lg text-[var(--ds-text)] placeholder:text-[var(--ds-text-muted)] outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)]"
                      />
                    </label>
                    <label className="flex items-center gap-2 pt-6 cursor-pointer text-body text-text-main">
                      <input
                        type="checkbox"
                        checked={source.createTask}
                        onChange={(e) => patchSource.mutate({ id: source.id, patch: { createTask: e.target.checked } })}
                      />
                      Create follow-up task
                    </label>
                    <label className="block">
                      <span className="text-caption font-medium text-[var(--text-muted)] mb-1.5 block">Task due (hours)</span>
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
                        className="w-full h-[var(--ds-control-h)] px-3 rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-body-lg text-[var(--ds-text)] placeholder:text-[var(--ds-text-muted)] outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)]"
                      />
                    </label>
                  </div>

                  {source.kind !== 'booking' && (
                    <>
                      <label className="block">
                        <span className="text-caption font-medium text-[var(--text-muted)] mb-1.5 block">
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
                          className="w-full min-h-[var(--ds-control-h)] px-3 py-[5px] rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-body-lg text-[var(--ds-text)] placeholder:text-[var(--ds-text-muted)] outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] font-mono text-body resize-none"
                        />
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-text-muted">
                          {source.hasSecret
                            ? 'A secret is set. Submissions must send it (x-capture-secret header).'
                            : 'No secret set. Anyone with the link can submit (rate-limited and spam-filtered).'}
                        </span>
                        <Button icon={<RefreshCw className="w-4 h-4" aria-hidden />} onClick={() => rotateSecret.mutate(source.id)}>{source.hasSecret ? 'Rotate secret' : 'Add secret'}</Button>
                        {source.hasSecret && (
                          <Button onClick={() => clearSecret.mutate(source.id)}>Remove secret</Button>
                        )}
                      </div>
                      {revealedSecret?.sourceId === source.id && (
                        <div className="flex items-center gap-2 px-3 py-2.5 rounded-[var(--radius-control)] bg-[var(--bg)]">
                          <code className="flex-1 text-body font-mono text-text-main break-all">{revealedSecret.secret}</code>
                          <Button icon={<Copy className="w-4 h-4" aria-hidden />} onClick={() => copy(revealedSecret.secret, 'Secret')}>Copy</Button>
                        </div>
                      )}
                    </>
                  )}

                  {source.kind === 'booking' && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <label className="block">
                          <span className="text-caption font-medium text-[var(--text-muted)] mb-1.5 block">Booking title</span>
                          <input
                            defaultValue={source.bookingTitle || ''}
                            placeholder="Book a time with us"
                            onBlur={(e) => {
                              if ((e.target.value.trim() || null) !== source.bookingTitle) {
                                patchSource.mutate({ id: source.id, patch: { bookingTitle: e.target.value.trim() || null } });
                              }
                            }}
                            className="w-full h-[var(--ds-control-h)] px-3 rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-body-lg text-[var(--ds-text)] placeholder:text-[var(--ds-text-muted)] outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)]"
                          />
                        </label>
                        <label className="block">
                          <span className="text-caption font-medium text-[var(--text-muted)] mb-1.5 block">Timezone</span>
                          <SelectField aria-label="Timezone" value={source.timezone} onChange={(e) => patchSource.mutate({ id: source.id, patch: { timezone: e.target.value } })}>
                            {[...new Set([source.timezone, ...TIMEZONES])].map((tz) => (
                              <option key={tz} value={tz}>{tz.replace(/_/g, ' ')}</option>
                            ))}
                          </SelectField>
                        </label>
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="text-caption font-medium text-[var(--text-muted)] mb-1.5 block">Days</span>
                        {DAY_NAMES.map((name, day) => (
                          <label key={day} className="flex items-center gap-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={source.hours.days.includes(day)}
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
                        <label className="flex items-center gap-1.5 text-body text-text-main">
                          From
                          <input
                            type="number" min={0} max={23} defaultValue={source.hours.startHour}
                            onBlur={(e) => {
                              const v = Number(e.target.value);
                              if (Number.isInteger(v) && v !== source.hours.startHour) {
                                patchSource.mutate({ id: source.id, patch: { hours: { ...source.hours, startHour: v } } });
                              }
                            }}
                            className="w-16 h-[var(--ds-control-h)] px-3 rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-body-lg text-[var(--ds-text)] placeholder:text-[var(--ds-text-muted)] outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] tabular-nums"
                          />
                        </label>
                        <label className="flex items-center gap-1.5 text-body text-text-main">
                          To
                          <input
                            type="number" min={1} max={24} defaultValue={source.hours.endHour}
                            onBlur={(e) => {
                              const v = Number(e.target.value);
                              if (Number.isInteger(v) && v !== source.hours.endHour) {
                                patchSource.mutate({ id: source.id, patch: { hours: { ...source.hours, endHour: v } } });
                              }
                            }}
                            className="w-16 h-[var(--ds-control-h)] px-3 rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-body-lg text-[var(--ds-text)] placeholder:text-[var(--ds-text-muted)] outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] tabular-nums"
                          />
                        </label>
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="text-caption font-medium text-[var(--text-muted)] mb-1.5 block">Lengths</span>
                        {[15, 30, 45, 60].map((dur) => (
                          <label key={dur} className="flex items-center gap-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={source.durations.includes(dur)}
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
                    <Button variant="danger" icon={<Trash2 className="w-4 h-4" aria-hidden />} onClick={() => deleteSource.mutate(source.id)}>Delete source</Button>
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
