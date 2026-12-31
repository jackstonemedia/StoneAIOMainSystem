import React, { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Save, RefreshCw } from '../shared/icons';
import { apiFetch } from '../../lib/apiClient';
import { useToast } from '../ui/Toast';
import { useWorkspaceConfig, type WorkspaceConfig } from '../../hooks/useWorkspaceConfig';

/**
 * Business config card (Unified Slice F) — edits the canonical workspace
 * config (GET/PUT /api/settings/config): business name/type, timezone,
 * business hours, currency, sender. One save writes through to the owning
 * rows (Workspace / email BusinessProfile / CrmSettings / booking source)
 * so Settings, Today, calendar, booking and email all read the same truth.
 */

const BUSINESS_TYPES: Array<[string, string]> = [
  ['local', 'Local business'],
  ['home-services', 'Home services'],
  ['agency', 'Agency'],
  ['coaching', 'Coaching / consulting'],
  ['realestate', 'Real estate'],
  ['ecommerce', 'E-commerce'],
  ['saas', 'SaaS / software'],
  ['other', 'Other'],
];

const TIMEZONES = [
  'America/New_York', 'America/Chicago', 'America/Denver', 'America/Phoenix',
  'America/Los_Angeles', 'America/Anchorage', 'Pacific/Honolulu',
  'America/Toronto', 'America/Mexico_City', 'America/Sao_Paulo',
  'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Africa/Lagos',
  'Asia/Dubai', 'Asia/Karachi', 'Asia/Kolkata', 'Asia/Singapore',
  'Asia/Tokyo', 'Australia/Sydney', 'Pacific/Auckland', 'UTC',
];

const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'NZD', 'JPY', 'INR', 'MXN', 'BRL', 'ZAR', 'AED'];

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const inputCls =
  'w-full px-3 h-[var(--ds-control-h)] bg-[var(--ds-panel)] border border-[var(--ds-border)] rounded-[var(--radius-input)] text-body-lg leading-5 text-text-main outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] disabled:opacity-45 disabled:cursor-not-allowed';
const labelCls =
  'block mb-1.5 text-caption font-medium text-text-muted';

interface FormState {
  businessName: string;
  businessType: string;
  timezone: string;
  currency: string;
  senderName: string;
  replyToEmail: string;
  websiteUrl: string;
  phone: string;
  days: number[];
  startHour: number;
  endHour: number;
}

function formFromConfig(c: WorkspaceConfig): FormState {
  return {
    businessName: c.businessName,
    businessType: c.businessType ?? '',
    timezone: c.timezone ?? '',
    currency: c.currency,
    senderName: c.senderName,
    replyToEmail: c.replyToEmail ?? '',
    websiteUrl: c.websiteUrl ?? '',
    phone: c.phone ?? '',
    days: c.hours.days,
    startHour: c.hours.startHour,
    endHour: c.hours.endHour,
  };
}

export default function BusinessConfigSettings() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: config, isLoading } = useWorkspaceConfig();
  const [form, setForm] = useState<FormState | null>(null);
  const [edited, setEdited] = useState(false);

  useEffect(() => {
    if (config && !edited) setForm(formFromConfig(config));
  }, [config, edited]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setEdited(true);
    setForm((f) => (f ? { ...f, [key]: value } : f));
  };

  const save = useMutation({
    mutationFn: async () => {
      if (!form || !config) throw new Error('Config not loaded');
      const patch: Record<string, unknown> = {
        businessName: form.businessName,
        businessType: form.businessType || null,
        timezone: form.timezone || null,
        currency: form.currency,
        hours: { days: form.days, startHour: form.startHour, endHour: form.endHour },
      };
      // Sender fields live on the email profile; only send them when one
      // exists (the API refuses honestly otherwise).
      if (config.hasBusinessProfile) {
        patch.senderName = form.senderName;
        patch.replyToEmail = form.replyToEmail;
        patch.websiteUrl = form.websiteUrl || null;
        patch.phone = form.phone || null;
      }
      const r = await apiFetch('/api/settings/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = await r.json().catch(() => null);
      if (!r.ok) throw new Error(data?.error || 'Failed to save business settings');
      return data as WorkspaceConfig;
    },
    onSuccess: (data) => {
      setEdited(false);
      setForm(formFromConfig(data));
      qc.invalidateQueries({ queryKey: ['settings'] });
      toast('success', 'Business settings saved!');
    },
    onError: (err: any) => toast('error', err?.message || 'Failed to save business settings'),
  });

  if (isLoading || !form || !config) {
    return (
      <div className="bg-surface border border-border rounded-[var(--radius-panel)] p-6 text-body text-text-muted">
        Loading business settings…
      </div>
    );
  }

  const tzOptions = [...new Set([form.timezone, ...TIMEZONES].filter(Boolean))];
  const currencyOptions = [...new Set([form.currency, ...CURRENCIES])];

  return (
    <div className="bg-surface border border-border rounded-[var(--radius-panel)] overflow-hidden">
      <div className="px-6 py-4 border-b border-border bg-surface-hover/20">
        <h3 className="text-body font-semibold text-text-main">Business</h3>
        <p className="text-caption text-text-muted mt-0.5">
          One set of business details for the whole platform — Today, calendar,
          booking pages and email all read these.
        </p>
      </div>
      <div className="p-6 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>Business Name</label>
            <input value={form.businessName} onChange={(e) => set('businessName', e.target.value)} className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Business Type</label>
            <select value={form.businessType} onChange={(e) => set('businessType', e.target.value)} className={inputCls}>
              <option value="">Not set</option>
              {BUSINESS_TYPES.map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
              {form.businessType && !BUSINESS_TYPES.some(([v]) => v === form.businessType) && (
                <option value={form.businessType}>{form.businessType}</option>
              )}
            </select>
          </div>
          <div>
            <label className={labelCls}>Time Zone</label>
            <select value={form.timezone} onChange={(e) => set('timezone', e.target.value)} className={inputCls}>
              <option value="">Not set (uses each viewer's browser)</option>
              {tzOptions.map((tz) => (
                <option key={tz} value={tz}>{tz.replace(/_/g, ' ')}</option>
              ))}
            </select>
            <p className="text-caption text-text-muted mt-1">
              Defines “today” on the dashboard, calendar times, booking hours and the email send window.
            </p>
          </div>
          <div>
            <label className={labelCls}>Currency</label>
            <select value={form.currency} onChange={(e) => set('currency', e.target.value)} className={inputCls}>
              {currencyOptions.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className={labelCls}>Business Hours</label>
          <div className="flex flex-wrap items-center gap-2">
            {DAY_LABELS.map((label, day) => {
              const open = form.days.includes(day);
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() =>
                    set('days', open ? form.days.filter((d) => d !== day) : [...form.days, day].sort())
                  }
                  className={`inline-flex items-center justify-center w-[46px] px-0 h-[var(--ds-control-h)] rounded-[var(--radius-control)] text-body font-semibold border transition-colors ${
                    open
                      ? 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] border-transparent'
                      : 'bg-bg  border-border hover:border-transparent'
                  }`}
                >
                  {label}
                </button>
              );
            })}
            <span className="text-caption text-text-muted ml-2">from</span>
            <select
              value={form.startHour}
              onChange={(e) => set('startHour', Number(e.target.value))}
              className="px-3 h-[var(--ds-control-h)] bg-[var(--ds-panel)] border border-[var(--ds-border)] rounded-[var(--radius-input)] text-body-lg leading-5 text-text-main outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>{h === 0 ? '12 AM' : h < 12 ? `${h} AM` : h === 12 ? '12 PM' : `${h - 12} PM`}</option>
              ))}
            </select>
            <span className="text-caption text-text-muted">to</span>
            <select
              value={form.endHour}
              onChange={(e) => set('endHour', Number(e.target.value))}
              className="px-3 h-[var(--ds-control-h)] bg-[var(--ds-panel)] border border-[var(--ds-border)] rounded-[var(--radius-input)] text-body-lg leading-5 text-text-main outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {Array.from({ length: 24 }, (_, i) => i + 1).map((h) => (
                <option key={h} value={h}>{h === 24 ? '12 AM' : h < 12 ? `${h} AM` : h === 12 ? '12 PM' : `${h - 12} PM`}</option>
              ))}
            </select>
          </div>
          <p className="text-caption text-text-muted mt-1">
            Your default booking link takes bookings on these days and hours.
          </p>
        </div>

        {config.hasBusinessProfile ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>Sender Name (email)</label>
              <input value={form.senderName} onChange={(e) => set('senderName', e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Reply-To Email</label>
              <input value={form.replyToEmail} onChange={(e) => set('replyToEmail', e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Website</label>
              <input value={form.websiteUrl} onChange={(e) => set('websiteUrl', e.target.value)} placeholder="https://…" className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Phone</label>
              <input value={form.phone} onChange={(e) => set('phone', e.target.value)} className={inputCls} />
            </div>
          </div>
        ) : (
          <p className="text-caption text-text-muted">
            Sender name, reply-to email, website and phone come from your email
            business profile — set that up in Email Marketing → Create with AI
            and they will be editable here too.
          </p>
        )}

        <div className="pt-1">
          <button
            onClick={() => save.mutate()}
            disabled={save.isPending}
            className="flex items-center gap-2 px-4 h-[var(--ds-control-h)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] rounded-[var(--radius-control)] text-body font-semibold hover:opacity-90 disabled:opacity-50 transition-opacity"
          >
            {save.isPending ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Save Business Settings
          </button>
        </div>
      </div>
    </div>
  );
}
