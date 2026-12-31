/**
 * Business Profile form — three short screens, all typed inputs.
 * No pick-lists, chips, or dropdowns anywhere (spec §4).
 *
 * Screen 1: Business basics (required) + website prefill shortcut.
 * Screen 2: Sending details (required + booking link and/or phone).
 * Screen 3: Optional extras (all skippable via "Skip for now").
 */

import React, { useState } from 'react';
import { Button } from '../shared/Button';
import { Globe, Check } from '../shared/icons';
import { createWithAiCopy } from '../../lib/createWithAiCopy';
import { prefillFromWebsite, type BusinessProfile } from '../../lib/createWithAiApi';
import { extractApiError } from '../../lib/apiClient';

export type ProfileFormValues = {
  businessName: string;
  businessType: string;
  services: string;
  serviceArea: string;
  senderName: string;
  replyToEmail: string;
  physicalAddress: string;
  bookingLink: string;
  phone: string;
  customerType: string;
  voiceDescription: string;
  wordsToAvoid: string;
  websiteUrl: string;
  differentiators: string;
  guaranteesProof: string;
  timezone: string;
};

export function profileToFormValues(p: Partial<BusinessProfile> | null): ProfileFormValues {
  return {
    businessName: p?.businessName || '',
    businessType: p?.businessType || '',
    services: p?.services || '',
    serviceArea: p?.serviceArea || '',
    senderName: p?.senderName || '',
    replyToEmail: p?.replyToEmail || '',
    physicalAddress: p?.physicalAddress || '',
    bookingLink: p?.bookingLink || '',
    phone: p?.phone || '',
    customerType: p?.customerType || '',
    voiceDescription: p?.voiceDescription || '',
    wordsToAvoid: p?.wordsToAvoid || '',
    websiteUrl: p?.websiteUrl || '',
    differentiators: p?.differentiators || '',
    guaranteesProof: p?.guaranteesProof || '',
    timezone: p?.timezone || '',
  };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateScreen(values: ProfileFormValues, screen: number): Record<string, string> {
  const errors: Record<string, string> = {};
  const req = (key: keyof ProfileFormValues, label: string) => {
    if (!values[key].trim()) errors[key] = `${label} is required.`;
  };
  if (screen === 1) {
    req('businessName', 'Business name');
    req('businessType', 'Business type');
    req('services', 'Services or products');
    req('serviceArea', 'Service area');
  }
  if (screen === 2) {
    req('senderName', 'Sender name');
    req('replyToEmail', 'Reply-to email');
    if (values.replyToEmail.trim() && !EMAIL_RE.test(values.replyToEmail.trim())) {
      errors.replyToEmail = 'Reply-to email must be a valid email address.';
    }
    req('physicalAddress', 'Business address');
    if (!values.bookingLink.trim() && !values.phone.trim()) {
      errors.bookingLink = 'Enter a booking/action link or phone number (at least one is required).';
    }
  }
  return errors;
}

function FormField({
  label,
  hint,
  error,
  required,
  children,
  className = '',
}: {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`space-y-1.5 ${className}`}>
      <label className="flex items-center justify-between text-caption font-medium text-[var(--text-muted)]">
        <span className="flex items-center gap-1.5">
          <span>{label}</span>
          {required && <span className="text-[var(--ds-danger)] font-semibold">*</span>}
        </span>
        {hint && <span className="text-caption text-text-muted font-normal">{hint}</span>}
      </label>
      {children}
      {error && (
        <p className="flex items-center gap-1 text-caption text-[var(--ds-danger)] font-medium animate-in fade-in">
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}

const inputCls =
  'w-full min-h-[var(--ds-control-h)] px-3 py-[5px] rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-[var(--ds-text)] text-body-lg leading-5 placeholder:text-[var(--ds-text-muted)] outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)]';

export default function ProfileForm({
  initial,
  onSave,
  saving,
  serverErrors,
  submitLabel,
  onCancel,
  compact = false,
}: {
  initial: ProfileFormValues;
  onSave: (values: ProfileFormValues) => Promise<void>;
  saving: boolean;
  serverErrors?: Record<string, string>;
  submitLabel?: string;
  onCancel?: () => void;
  compact?: boolean;
}) {
  const copy = createWithAiCopy.profile;
  const [screen, setScreen] = useState(1);
  const [values, setValues] = useState<ProfileFormValues>(initial);
  const [localErrors, setLocalErrors] = useState<Record<string, string>>({});
  const [prefillUrl, setPrefillUrl] = useState('');
  const [prefillBusy, setPrefillBusy] = useState(false);
  const [prefillError, setPrefillError] = useState('');
  const [prefillInfo, setPrefillInfo] = useState('');
  const [suggestions, setSuggestions] = useState<Record<string, string> | null>(null);

  const errors = { ...localErrors, ...(serverErrors || {}) };
  const set = (key: keyof ProfileFormValues) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setValues((v) => ({ ...v, [key]: e.target.value }));
    setLocalErrors((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const next = () => {
    const errs = validateScreen(values, screen);
    setLocalErrors(errs);
    if (Object.keys(errs).length === 0) {
      setScreen((s) => Math.min(3, s + 1));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const runPrefill = async () => {
    if (!prefillUrl.trim()) return;
    setPrefillBusy(true);
    setPrefillError('');
    setPrefillInfo('');
    setSuggestions(null);
    try {
      const result = await prefillFromWebsite(prefillUrl.trim());
      const found = result.suggestions;
      if (Object.keys(found).length === 0) {
        setPrefillInfo(copy.prefill.noneFound);
      } else {
        setSuggestions(found as Record<string, string>);
        setPrefillInfo(`${Object.keys(found).length} suggestion(s) detected. Review and apply below.`);
      }
    } catch (err) {
      setPrefillError(extractApiError(err) || copy.prefill.failed);
    } finally {
      setPrefillBusy(false);
    }
  };

  const applySuggestions = () => {
    if (!suggestions) return;
    setValues((v) => {
      const next = { ...v };
      for (const [key, value] of Object.entries(suggestions)) {
        if (key in next) (next as Record<string, string>)[key] = value;
      }
      if (suggestions.websiteUrl === undefined && prefillUrl.trim()) next.websiteUrl = prefillUrl.trim();
      return next;
    });
    setSuggestions(null);
    setPrefillInfo('Suggestions applied! Continue below to review.');
  };

  const steps = [
    { num: 1, title: 'Basics & Services', subtitle: 'Identity, offerings & location' },
    { num: 2, title: 'Sender & Compliance', subtitle: 'Email, address & action link' },
    { num: 3, title: 'Voice & Strategy', subtitle: 'Audience, tone & differentiators' },
  ];

  const screenTitle =
    screen === 1 ? copy.screens.basics.title : screen === 2 ? copy.screens.sending.title : copy.screens.extras.title;
  const screenHint =
    screen === 1 ? copy.screens.basics.hint : screen === 2 ? copy.screens.sending.hint : copy.screens.extras.hint;

  if (compact) {
    return (
      <div className="space-y-5">
        <div>
          <h3 className="text-body-lg font-semibold text-text-main">
            {screenTitle} <span className="text-text-muted font-normal">({screen} of 3)</span>
          </h3>
          <p className="text-caption text-text-muted mt-0.5">{screenHint}</p>
        </div>

        {screen === 1 && (
          <div className="space-y-4">
            <FormField label={copy.fields.businessName.label} required error={errors.businessName}>
              <input value={values.businessName} onChange={set('businessName')} placeholder={copy.fields.businessName.placeholder} className={inputCls} />
            </FormField>
            <FormField label={copy.fields.businessType.label} required error={errors.businessType}>
              <input value={values.businessType} onChange={set('businessType')} placeholder={copy.fields.businessType.placeholder} className={inputCls} />
            </FormField>
            <FormField label={copy.fields.services.label} hint={copy.fields.services.hint} required error={errors.services}>
              <textarea value={values.services} onChange={set('services')} placeholder={copy.fields.services.placeholder} rows={3} className={inputCls} />
            </FormField>
            <FormField label={copy.fields.serviceArea.label} required error={errors.serviceArea}>
              <input value={values.serviceArea} onChange={set('serviceArea')} placeholder={copy.fields.serviceArea.placeholder} className={inputCls} />
            </FormField>
          </div>
        )}

        {screen === 2 && (
          <div className="space-y-4">
            <FormField label={copy.fields.senderName.label} required error={errors.senderName}>
              <input value={values.senderName} onChange={set('senderName')} placeholder={copy.fields.senderName.placeholder} className={inputCls} />
            </FormField>
            <FormField label={copy.fields.replyToEmail.label} required error={errors.replyToEmail}>
              <input type="email" value={values.replyToEmail} onChange={set('replyToEmail')} placeholder={copy.fields.replyToEmail.placeholder} className={inputCls} />
            </FormField>
            <FormField label={copy.fields.physicalAddress.label} hint={copy.fields.physicalAddress.hint} required error={errors.physicalAddress}>
              <input value={values.physicalAddress} onChange={set('physicalAddress')} placeholder={copy.fields.physicalAddress.placeholder} className={inputCls} />
            </FormField>
            <FormField label={copy.fields.bookingLink.label} hint={copy.fields.bookingOrPhoneHint} error={errors.bookingLink}>
              <input type="url" value={values.bookingLink} onChange={set('bookingLink')} placeholder={copy.fields.bookingLink.placeholder} className={inputCls} />
            </FormField>
            <FormField label={copy.fields.phone.label} error={errors.phone}>
              <input type="tel" value={values.phone} onChange={set('phone')} placeholder={copy.fields.phone.placeholder} className={inputCls} />
            </FormField>
            <FormField label={copy.fields.timezone.label} hint={copy.fields.timezone.hint} error={errors.timezone}>
              <input value={values.timezone} onChange={set('timezone')} placeholder={copy.fields.timezone.placeholder} className={inputCls} />
            </FormField>
          </div>
        )}

        {screen === 3 && (
          <div className="space-y-4">
            <FormField label={copy.fields.customerType.label} error={errors.customerType}>
              <input value={values.customerType} onChange={set('customerType')} placeholder={copy.fields.customerType.placeholder} className={inputCls} />
            </FormField>
            <FormField label={copy.fields.voiceDescription.label} error={errors.voiceDescription}>
              <textarea value={values.voiceDescription} onChange={set('voiceDescription')} placeholder={copy.fields.voiceDescription.placeholder} rows={3} className={inputCls} />
            </FormField>
            <FormField label={copy.fields.wordsToAvoid.label} error={errors.wordsToAvoid}>
              <textarea value={values.wordsToAvoid} onChange={set('wordsToAvoid')} placeholder={copy.fields.wordsToAvoid.placeholder} rows={2} className={inputCls} />
            </FormField>
            <FormField label={copy.fields.websiteUrl.label} error={errors.websiteUrl}>
              <input type="url" value={values.websiteUrl} onChange={set('websiteUrl')} placeholder={copy.fields.websiteUrl.placeholder} className={inputCls} />
            </FormField>
            <FormField label={copy.fields.differentiators.label} error={errors.differentiators}>
              <textarea value={values.differentiators} onChange={set('differentiators')} placeholder={copy.fields.differentiators.placeholder} rows={2} className={inputCls} />
            </FormField>
            <FormField label={copy.fields.guaranteesProof.label} error={errors.guaranteesProof}>
              <textarea value={values.guaranteesProof} onChange={set('guaranteesProof')} placeholder={copy.fields.guaranteesProof.placeholder} rows={2} className={inputCls} />
            </FormField>
          </div>
        )}

        <div className="flex items-center justify-between gap-3 pt-3 border-t border-[var(--border)]">
          <div>
            {screen > 1 && (
              <Button type="button" onClick={() => setScreen(screen - 1)} >
                {copy.buttons.back}
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            {onCancel && (
              <Button type="button" onClick={onCancel} >
                Cancel
              </Button>
            )}
            {screen < 3 ? (
              <Button type="button" onClick={next} variant="primary">
                {copy.buttons.continue}
              </Button>
            ) : (
              <>
                <Button type="button" onClick={() => onSave(values)} disabled={saving} >
                  {copy.buttons.skip}
                </Button>
                <Button type="button" onClick={() => onSave(values)} disabled={saving} variant="primary">
                  {saving ? copy.buttons.saving : submitLabel || copy.buttons.save}
                </Button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-5xl mx-auto py-8 px-4 sm:px-6 space-y-8">
      {/* Top Banner / Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[var(--border)]">
        <div>
          <div className="inline-flex items-center gap-2 px-2.5 h-6 bg-[var(--ds-raised)] rounded-[var(--radius-pill)] text-[var(--ds-text-secondary)] text-caption font-medium mb-2">
            <span>AI Business Profile Setup</span>
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-text-main tracking-tight">
            Configure your business profile
          </h2>
          <p className="text-body text-text-muted mt-1 max-w-2xl">
            Stone AIO grounds all AI-generated email copy in your verified company identity, target audience, and compliance details.
          </p>
        </div>

        {onCancel && (
          <Button 
            type="button" 
            onClick={onCancel} 
            className="self-start sm:self-center"
          >
            Cancel
          </Button>
        )}
      </div>

      {/* 3-Step Interactive Ribbon */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {steps.map((st) => {
          const isActive = screen === st.num;
          const isDone = screen > st.num;
          return (
            <div
              key={st.num}
              onClick={() => {
                if (isDone) setScreen(st.num);
              }}
              className={`flex items-center gap-3 px-4 py-3.5 rounded-[var(--radius-card)] border transition-colors duration-100 ${
                isDone ? 'cursor-pointer hover:bg-[var(--surface-hover)]' : ''
              } ${
                isActive
                  ? 'bg-[var(--ds-selected)] border-[var(--border)]'
                  : isDone
                  ? 'bg-[var(--surface)] border-[var(--border)] text-text-muted'
                  : 'bg-[var(--surface)] border-[var(--border)] text-text-muted opacity-70'
              }`}
            >
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center font-semibold text-body shrink-0 transition-colors duration-100 ${
                  isActive
                    ? 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)]'
                    : isDone
                    ? 'bg-[var(--ds-success-bg)] border border-[var(--ds-success-bg)] text-[var(--ds-success)]'
                    : 'bg-surface border border-border text-text-muted'
                }`}
              >
                {isDone ? <Check className="w-4 h-4 stroke-[3]" /> : st.num}
              </div>
              <div className="min-w-0">
                <p className={`text-body font-semibold truncate ${isActive ? 'text-text-main' : isDone ? 'text-text-main' : 'text-text-muted'}`}>
                  {st.title}
                </p>
                <p className="text-caption text-text-muted truncate">{st.subtitle}</p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Screen 1: Business Basics */}
      {screen === 1 && (
        <div className="space-y-4">
          {/* Smart Website Auto-Fill Hero Card */}
          <div className="p-6 rounded-[var(--radius-card)] bg-[var(--surface)] border border-[var(--border)]">
            <div className="space-y-4">
              <div className="flex items-center gap-2.5">
                <div>
                  <h3 className="text-body-lg font-semibold text-text-main">Instant auto-fill from website</h3>
                  <p className="text-caption text-text-muted">Enter your business URL and our crawler will automatically detect your business name, services, and location.</p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                  <Globe className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-text-muted" />
                  <input
                    type="url"
                    value={prefillUrl}
                    onChange={(e) => setPrefillUrl(e.target.value)}
                    placeholder="https://yourbusiness.com"
                    className={`${inputCls} pl-9`}
                  />
                </div>
                <Button
                  type="button"
                  onClick={runPrefill}
                  disabled={prefillBusy || !prefillUrl.trim()}
                  variant="primary" className="shrink-0"
                >
                  <span>{prefillBusy ? 'Analyzing Website…' : 'Scan & Auto-Fill'}</span>
                </Button>
              </div>

              {prefillError && (
                <div className="flex items-center gap-2 text-caption text-[var(--ds-danger)] bg-[var(--ds-danger-bg)] border border-transparent px-3 py-2 rounded-lg">
                  <span>{prefillError}</span>
                </div>
              )}

              {prefillInfo && (
                <div className="flex items-center gap-2 text-caption text-text-muted bg-[var(--surface)] border border-[var(--border)] px-3 py-2 rounded-lg">
                  <span>{prefillInfo}</span>
                </div>
              )}

              {suggestions && (
                <div className="mt-4 px-4 py-3.5 rounded-[var(--radius-control)] bg-[var(--bg)] border border-[var(--border)] space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-body-lg font-semibold text-text-main">Detected business information</span>
                    <Button
                      type="button"
                      onClick={applySuggestions}
                      variant="primary"
                    >
                      <span>Apply All Suggestions</span>
                    </Button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-caption">
                    {Object.entries(suggestions).map(([key, value]) => (
                      <div key={key} className="px-3 py-2.5 rounded-[var(--radius-control)] bg-[var(--surface)] border border-[var(--border)]">
                        <span className="text-text-muted font-medium block">
                          {(copy.fields as unknown as Record<string, { label: string }>)[key]?.label || key}
                        </span>
                        <span className="text-text-main font-semibold mt-0.5 line-clamp-2">{value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Core Information Card Grid */}
          <div className="px-4 py-3.5 rounded-[var(--radius-card)] bg-[var(--surface)] border border-[var(--border)] space-y-4">
            <h3 className="text-body-lg font-semibold text-text-main">Core business details</h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField 
                label={copy.fields.businessName.label} 
                required 
                error={errors.businessName}
              >
                <input
                  value={values.businessName}
                  onChange={set('businessName')}
                  placeholder={copy.fields.businessName.placeholder}
                  className={inputCls}
                />
              </FormField>

              <FormField 
                label={copy.fields.businessType.label} 
                required 
                error={errors.businessType}
              >
                <input
                  value={values.businessType}
                  onChange={set('businessType')}
                  placeholder={copy.fields.businessType.placeholder}
                  className={inputCls}
                />
              </FormField>
            </div>

            <FormField 
              label={copy.fields.services.label} 
              hint={copy.fields.services.hint} 
              required 
              error={errors.services}
            >
              <textarea
                value={values.services}
                onChange={set('services')}
                placeholder={copy.fields.services.placeholder}
                rows={4}
                className={inputCls}
              />
            </FormField>

            <FormField 
              label={copy.fields.serviceArea.label} 
              required 
              error={errors.serviceArea}
            >
              <input
                value={values.serviceArea}
                onChange={set('serviceArea')}
                placeholder={copy.fields.serviceArea.placeholder}
                className={inputCls}
              />
            </FormField>
          </div>
        </div>
      )}

      {/* Screen 2: Sending & Compliance */}
      {screen === 2 && (
        <div className="space-y-4">
          <div className="px-4 py-3.5 rounded-[var(--radius-card)] bg-[var(--surface)] border border-[var(--border)] space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-body-lg font-semibold text-text-main">Sending Identity & CAN-SPAM Compliance</h3>
              <span className="text-caption text-text-muted bg-[var(--ds-raised)] px-2.5 h-6 inline-flex items-center rounded-[var(--radius-pill)]">
                Required for real-world email deliverability
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField 
                label={copy.fields.senderName.label} 
                required 
                error={errors.senderName}
              >
                <input
                  value={values.senderName}
                  onChange={set('senderName')}
                  placeholder={copy.fields.senderName.placeholder}
                  className={inputCls}
                />
              </FormField>

              <FormField 
                label={copy.fields.replyToEmail.label} 
                required 
                error={errors.replyToEmail}
              >
                <input
                  type="email"
                  value={values.replyToEmail}
                  onChange={set('replyToEmail')}
                  placeholder={copy.fields.replyToEmail.placeholder}
                  className={inputCls}
                />
              </FormField>
            </div>

            <FormField 
              label={copy.fields.physicalAddress.label} 
              hint={copy.fields.physicalAddress.hint} 
              required 
              error={errors.physicalAddress}
            >
              <input
                value={values.physicalAddress}
                onChange={set('physicalAddress')}
                placeholder={copy.fields.physicalAddress.placeholder}
                className={inputCls}
              />
            </FormField>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField 
                label={copy.fields.bookingLink.label} 
                hint={copy.fields.bookingOrPhoneHint} 
                error={errors.bookingLink}
              >
                <input
                  type="url"
                  value={values.bookingLink}
                  onChange={set('bookingLink')}
                  placeholder={copy.fields.bookingLink.placeholder}
                  className={inputCls}
                />
              </FormField>

              <FormField 
                label={copy.fields.phone.label} 
                error={errors.phone}
              >
                <input
                  type="tel"
                  value={values.phone}
                  onChange={set('phone')}
                  placeholder={copy.fields.phone.placeholder}
                  className={inputCls}
                />
              </FormField>
            </div>

            <FormField 
              label={copy.fields.timezone.label} 
              hint={copy.fields.timezone.hint} 
              error={errors.timezone}
            >
              <input
                value={values.timezone}
                onChange={set('timezone')}
                placeholder={copy.fields.timezone.placeholder}
                className={inputCls}
              />
            </FormField>
          </div>
        </div>
      )}

      {/* Screen 3: Voice & Strategy */}
      {screen === 3 && (
        <div className="space-y-4">
          <div className="px-4 py-3.5 rounded-[var(--radius-card)] bg-[var(--surface)] border border-[var(--border)] space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-body-lg font-semibold text-text-main">Brand Voice, Audience & Differentiators</h3>
              <span className="text-caption text-text-muted bg-[var(--ds-raised)] px-2.5 h-6 inline-flex items-center rounded-[var(--radius-pill)]">
                Optional · Enhances copy nuance
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField 
                label={copy.fields.customerType.label} 
                error={errors.customerType}
              >
                <input
                  value={values.customerType}
                  onChange={set('customerType')}
                  placeholder={copy.fields.customerType.placeholder}
                  className={inputCls}
                />
              </FormField>

              <FormField 
                label={copy.fields.websiteUrl.label} 
                error={errors.websiteUrl}
              >
                <input
                  type="url"
                  value={values.websiteUrl}
                  onChange={set('websiteUrl')}
                  placeholder={copy.fields.websiteUrl.placeholder}
                  className={inputCls}
                />
              </FormField>
            </div>

            <FormField 
              label={copy.fields.voiceDescription.label} 
              error={errors.voiceDescription}
            >
              <textarea
                value={values.voiceDescription}
                onChange={set('voiceDescription')}
                placeholder={copy.fields.voiceDescription.placeholder}
                rows={3}
                className={inputCls}
              />
            </FormField>

            <FormField 
              label={copy.fields.wordsToAvoid.label} 
              error={errors.wordsToAvoid}
            >
              <textarea
                value={values.wordsToAvoid}
                onChange={set('wordsToAvoid')}
                placeholder={copy.fields.wordsToAvoid.placeholder}
                rows={2}
                className={inputCls}
              />
            </FormField>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField 
                label={copy.fields.differentiators.label} 
                error={errors.differentiators}
              >
                <textarea
                  value={values.differentiators}
                  onChange={set('differentiators')}
                  placeholder={copy.fields.differentiators.placeholder}
                  rows={3}
                  className={inputCls}
                />
              </FormField>

              <FormField 
                label={copy.fields.guaranteesProof.label} 
                error={errors.guaranteesProof}
              >
                <textarea
                  value={values.guaranteesProof}
                  onChange={set('guaranteesProof')}
                  placeholder={copy.fields.guaranteesProof.placeholder}
                  rows={3}
                  className={inputCls}
                />
              </FormField>
            </div>
          </div>
        </div>
      )}

      {/* Floating Bottom Control Bar */}
      <div className="pt-4 border-t border-[var(--border)] flex items-center justify-between gap-4">
        <div>
          {screen > 1 ? (
            <Button
              type="button"
              onClick={() => setScreen(screen - 1)}
              
            >
              <span>{copy.buttons.back}</span>
            </Button>
          ) : (
            <span className="text-caption text-text-muted">Step 1 of 3: Core business details</span>
          )}
        </div>

        <div className="flex items-center gap-3">
          {screen < 3 ? (
            <Button
              type="button"
              onClick={next}
              variant="primary"
            >
              <span>{copy.buttons.continue}</span>
            </Button>
          ) : (
            <>
              <Button
                type="button"
                onClick={() => onSave(values)}
                disabled={saving}
                
              >
                {copy.buttons.skip}
              </Button>
              <Button
                type="button"
                onClick={() => onSave(values)}
                disabled={saving}
                variant="primary"
              >
                <span>{saving ? copy.buttons.saving : submitLabel || 'Save Profile & Launch Studio'}</span>
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

