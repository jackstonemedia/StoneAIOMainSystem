import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Check, Loader2 } from '../components/shared/icons';
import { apiFetch } from '../lib/apiClient';
import { channelConnectionsApi } from '../lib/api/conversations';
import { Button, SelectField, TextField } from '../components/shared';

/**
 * Onboarding, redone 2026-12-23 (Jack: "needs to just make sense").
 *
 * Minimal two steps (Jack removed onboarding clutter):
 *   1. Your business — name, type, first goal, time zone.
 *   2. Your email    — connect Gmail, or skip. If Gmail OAuth is not
 *      configured on the server, say so plainly and make Skip the
 *      way forward — never a Connect button that dead-ends in a
 *      raw "not configured" error.
 *
 * Progress saves to the server on every step; refresh or skip resumes
 * here. A failed save never marks setup complete. Invitees/non-owners
 * are never forced through this.
 */

const BUSINESS_TYPES = [
  { id: 'home-services', label: 'Home services', desc: 'HVAC, plumbing, cleaning, trades' },
  { id: 'local', label: 'Local service business', desc: 'Appointments, jobs, walk-ins' },
  { id: 'agency', label: 'Agency / consulting', desc: 'Marketing, design, advising' },
  { id: 'realestate', label: 'Real estate', desc: 'Buyers, sellers, property' },
  { id: 'other', label: 'Something else', desc: 'Tell us in feedback' },
];

const GOALS = [
  { id: 'more-leads', label: 'Get more leads' },
  { id: 'faster-follow-up', label: 'Follow up faster' },
  { id: 'fewer-no-shows', label: 'Fewer no-shows' },
  { id: 'more-reviews', label: 'More reviews' },
  { id: 'win-back', label: 'Win back old customers' },
];


const TOTAL_STEPS = 2;
const STEP_LABELS = ['Your business', 'Your email'];

const TIMEZONES = [
  'America/New_York', 'America/Chicago', 'America/Denver', 'America/Phoenix',
  'America/Los_Angeles', 'America/Anchorage', 'Pacific/Honolulu',
  'America/Toronto', 'America/Mexico_City', 'America/Sao_Paulo',
  'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Africa/Lagos',
  'Asia/Dubai', 'Asia/Karachi', 'Asia/Kolkata', 'Asia/Singapore',
  'Asia/Tokyo', 'Australia/Sydney', 'Pacific/Auckland', 'UTC',
];

interface Answers {
  businessName?: string;
  businessType?: string;
  goal?: string;
  customersChoice?: string;
  gmailChoice?: string;
  recipeKey?: string;
  timezone?: string;
}

export default function Onboarding() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [step, setStep] = useState(1);
  const [answers, setAnswers] = useState<Answers>({});
  const [gmailConnected, setGmailConnected] = useState<boolean | null>(null);
  const [gmailConfigured, setGmailConfigured] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await apiFetch('/api/onboarding/status');
        if (!r.ok) throw new Error(`Request failed (${r.status})`);
        const s = await r.json();
        if (cancelled) return;
        if (s.completed || !s.isOwner) {
          navigate('/dashboard', { replace: true });
          return;
        }
        const saved: Answers = { ...(s.progress?.answers ?? {}) };
        if (!saved.businessName && s.workspaceName) saved.businessName = s.workspaceName;
        if (!saved.businessType && s.businessType) saved.businessType = s.businessType;
        if (!saved.timezone) {
          saved.timezone = s.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
        }
        setAnswers(saved);
        // Old longer-flow progress clamps into the two-step flow.
        if (s.progress?.step) setStep(Math.min(Math.max(s.progress.step, 1), TOTAL_STEPS));
        setGmailConfigured(typeof s.gmailConfigured === 'boolean' ? s.gmailConfigured : null);
        setLoading(false);
      } catch (e: any) {
        if (!cancelled) {
          setLoadError(e?.message || 'Setup could not be loaded.');
          setLoading(false);
        }
      }
    })();
    channelConnectionsApi.list()
      .then((conns: any[]) => {
        if (!cancelled) setGmailConnected(conns.some((c) => c.provider === 'gmail' && c.isActive !== false));
      })
      .catch(() => { if (!cancelled) setGmailConnected(null); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const set = (patch: Partial<Answers>) => setAnswers((a) => ({ ...a, ...patch }));

  const save = async (nextStep: number, nextAnswers: Answers) => {
    const r = await apiFetch('/api/onboarding/progress', {
      method: 'PUT',
      body: JSON.stringify({
        progress: { step: nextStep, answers: nextAnswers },
        name: nextAnswers.businessName,
        businessType: nextAnswers.businessType,
      }),
    });
    if (!r.ok) throw new Error(`Save failed (${r.status})`);
    const s = await r.json();
    if (typeof s.gmailConfigured === 'boolean') setGmailConfigured(s.gmailConfigured);
    if (nextAnswers.timezone) {
      const cr = await apiFetch('/api/settings/config', {
        method: 'PUT',
        body: JSON.stringify({ timezone: nextAnswers.timezone }),
      });
      if (!cr.ok) throw new Error(`Time zone save failed (${cr.status})`);
    }
  };

  const goNext = async (patch: Partial<Answers> = {}) => {
    const nextAnswers = { ...answers, ...patch };
    const nextStep = Math.min(step + 1, TOTAL_STEPS);
    setSaving(true);
    setError(null);
    try {
      await save(nextStep, nextAnswers);
      setAnswers(nextAnswers);
      setStep(nextStep);
    } catch (e: any) {
      setError(e?.message || 'Could not save your progress. Nothing was marked complete — please try again.');
    } finally {
      setSaving(false);
    }
  };

  const skipAll = async () => {
    setSaving(true);
    setError(null);
    try {
      const r = await apiFetch('/api/onboarding/skip', {
        method: 'POST',
        body: JSON.stringify({ progress: { step, answers } }),
      });
      if (!r.ok) throw new Error(`Skip failed (${r.status})`);
      navigate('/dashboard');
    } catch (e: any) {
      setError(e?.message || 'Could not skip right now. Please try again.');
      setSaving(false);
    }
  };

  const finish = async () => {
    setSaving(true);
    setError(null);
    try {
      const r = await apiFetch('/api/onboarding/complete', {
        method: 'POST',
        body: JSON.stringify({
          progress: { step: TOTAL_STEPS, answers },
          name: answers.businessName,
          businessType: answers.businessType,
        }),
      });
      if (!r.ok) throw new Error(`Finish failed (${r.status})`);
      navigate('/dashboard');
    } catch (e: any) {
      setError(e?.message || 'Could not finish setup. Nothing was marked complete — please try again.');
      setSaving(false);
    }
  };

  const connectGmail = async () => {
    setSaving(true);
    setError(null);
    try {
      await save(step, { ...answers, gmailChoice: 'connecting' });
      setAnswers((a) => ({ ...a, gmailChoice: 'connecting' }));
      await channelConnectionsApi.connectGmail();
    } catch (e: any) {
      // Plain language, always a way forward — never the raw server text.
      // Only the server's GMAIL_NOT_CONFIGURED code means "not switched
      // on yet"; any other failure (save, network, auth) is shown as an
      // error with Skip still available, not mislabeled as unconfigured.
      if (e?.code === 'GMAIL_NOT_CONFIGURED') {
        setGmailConfigured(false);
        setError(null);
      } else {
        setError('Gmail connect could not start. You can try again, or skip and connect later in Settings → Integrations.');
      }
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--bg)] flex items-center justify-center text-[var(--text-muted)] gap-2 text-body-lg">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading setup…
      </div>
    );
  }
  if (loadError) {
    return (
      <div className="min-h-screen bg-[var(--bg)] flex flex-col items-center justify-center p-4 text-center">
        <p className="font-display text-title font-semibold text-[var(--text-main)]">Setup could not be loaded</p>
        <p className="text-body text-[var(--text-muted)] mt-1">{loadError}</p>
        <Button variant="primary" onClick={() => window.location.reload()} className="mt-4 h-11 px-5 text-body-lg">
          Retry
        </Button>
      </div>
    );
  }

  // Selectable option card — neutral surface, selected = darker neutral
  // + semibold (same language as tags); action buttons stay solid-fill.
  const choiceBtn = (active: boolean) =>
    `w-full h-auto min-h-11 p-4 rounded-[var(--radius-panel)] justify-start text-left whitespace-normal ${
      active
        ? 'bg-[var(--surface-hover)] text-[var(--text-main)] hover:bg-[var(--surface-hover)] outline-2 outline-[var(--text-muted)]'
        : 'bg-[var(--surface)] text-[var(--text-main)] hover:bg-[var(--surface-hover)]'
    }`;

  const header = (title: string, sub: string) => (
    <div className="mb-8">
      <p className="text-caption font-semibold text-[var(--text-muted)] mb-2">
        Step {step} of {TOTAL_STEPS} · {STEP_LABELS[step - 1]}
      </p>
      <h1 className="font-display text-page font-semibold tracking-tight mb-2">{title}</h1>
      <p className="text-body-lg text-[var(--text-muted)] leading-relaxed">{sub}</p>
    </div>
  );

  const nav = (canContinue: boolean, onContinue: () => void, continueLabel = 'Continue') => (
    <div className="flex items-center justify-between mt-8">
      {step > 1 ? (
        <Button variant="secondary" onClick={() => setStep((s) => Math.max(1, s - 1))} disabled={saving} className="h-11 px-5 text-body-lg">
          Back
        </Button>
      ) : <span />}
      <Button variant="primary" onClick={onContinue} disabled={!canContinue || saving} className="h-11 px-5 text-body-lg">
        {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <>{continueLabel} <ArrowRight className="w-4 h-4" /></>}
      </Button>
    </div>
  );

  return (
    <div className="min-h-screen w-full bg-[var(--bg)] text-[var(--text-main)] flex flex-col items-center px-4 py-6 sm:p-8 font-sans">
      <div className="w-full max-w-2xl">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-2">
            <div className="stone-logo w-8 h-8 text-caption" aria-hidden>S</div>
            <span className="text-body-lg font-semibold">Stone AIO setup</span>
          </div>
          <Button variant="link" onClick={skipAll} disabled={saving}
            className="h-11 px-2 text-body-lg"
            title="Skip for now — progress is saved">
            Skip setup for now
          </Button>
        </div>
        <div className="h-1 rounded-full bg-[var(--surface-hover)] overflow-hidden mb-8" role="progressbar" aria-valuenow={step} aria-valuemin={1} aria-valuemax={TOTAL_STEPS} aria-label={`Step ${step} of ${TOTAL_STEPS}`}>
          <div className="h-full bg-[var(--text-main)] transition-all duration-300" style={{ width: `${(step / TOTAL_STEPS) * 100}%` }} />
        </div>

        {error && (
          <div role="alert" className="mb-4 p-3 rounded-[var(--radius-control)] bg-[var(--ds-danger-bg)] text-body text-[var(--ds-danger)]">{error}</div>
        )}

        {step === 1 && (
          <div>
            {header('Your business', 'Thirty seconds of basics so Today, your calendar, and follow-ups speak your language.')}
            <label className="block text-caption font-medium text-[var(--text-muted)] mb-1.5">Business name</label>
            <TextField type="text" autoFocus autoComplete="organization" aria-label="Business name" value={answers.businessName ?? ''}
              onChange={(e) => set({ businessName: e.target.value })}
              placeholder="e.g. Stone Plumbing"
              className="h-11 px-3.5 text-body-lg font-medium mb-6" />
            <label className="block text-caption font-medium text-[var(--text-muted)] mb-1.5">What kind of business?</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-6">
              {BUSINESS_TYPES.map((bt) => (
                <Button key={bt.id} variant="secondary" aria-pressed={answers.businessType === bt.id} onClick={() => set({ businessType: bt.id })} className={choiceBtn(answers.businessType === bt.id)}>
                  <span>
                    <span className={`block text-body-lg ${answers.businessType === bt.id ? 'font-semibold' : 'font-medium'}`}>{bt.label}</span>
                    <span className="block text-body text-[var(--text-muted)] mt-0.5">{bt.desc}</span>
                  </span>
                </Button>
              ))}
            </div>
            <label className="block text-caption font-medium text-[var(--text-muted)] mb-1.5">First thing you want fixed</label>
            <div className="flex flex-wrap gap-2 mb-6">
              {GOALS.map((g) => (
                <Button key={g.id} variant="secondary" aria-pressed={answers.goal === g.id} onClick={() => set({ goal: g.id })}
                  className={`h-9 px-3.5 rounded-full text-body-lg ${
                    answers.goal === g.id
                      ? 'bg-[var(--surface-hover)] text-[var(--text-main)] hover:bg-[var(--surface-hover)] font-semibold outline-2 outline-[var(--text-muted)]'
                      : 'bg-[var(--surface)] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-main)]'
                  }`}>
                  {g.label}
                </Button>
              ))}
            </div>
            <label className="block text-caption font-medium text-[var(--text-muted)] mb-1.5">Time zone</label>
            <SelectField aria-label="Time zone" value={answers.timezone ?? ''} onChange={(e) => set({ timezone: e.target.value })}
              className="h-11 px-3.5 text-body-lg">
              {[...new Set([answers.timezone, ...TIMEZONES].filter(Boolean))].map((tz) => (
                <option key={tz} value={tz}>{String(tz).replace(/_/g, ' ')}</option>
              ))}
            </SelectField>
            {nav(Boolean(answers.businessName?.trim() && answers.businessType), () => goNext())}
            {(!answers.businessName?.trim() || !answers.businessType) && (
              <p className="text-body text-[var(--text-muted)] mt-2 text-right">Add your business name and type to continue.</p>
            )}
          </div>
        )}


        {step === 2 && (
          <div>
            {header('Your email', 'Follow-ups, reminders, and replies go through your own Gmail — customers see your address, not ours.')}
            {gmailConnected ? (
              <div className="p-5 rounded-[var(--radius-panel)] bg-[var(--ds-success-bg)] text-center">
                <Check className="w-6 h-6 text-[var(--ds-success)] mx-auto mb-2" />
                <p className="text-body-lg font-semibold">Gmail is connected</p>
                <p className="text-body text-[var(--text-muted)] mt-1">You are ready to send and receive customer email.</p>
              </div>
            ) : gmailConfigured === false ? (
              <div className="p-5 rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--surface)]">
                <p className="font-semibold text-body-lg mb-1">Gmail connect is not switched on yet</p>
                <p className="text-body-lg text-[var(--text-muted)] leading-relaxed">
                  This is on us, not you — the Google connection still needs to be enabled for
                  Stone AIO. Nothing is broken in your account. Skip this step and keep setting
                  up; when it is switched on, connect in <span className="font-semibold text-[var(--text-main)]">Settings → Integrations</span>.
                  Until then Stone cannot send customer email, and email follow-ups stay off.
                </p>
              </div>
            ) : (
              <div className="p-5 rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--surface)]">
                <p className="font-semibold text-body-lg mb-1">Connect Gmail</p>
                <p className="text-body-lg text-[var(--text-muted)] leading-relaxed mb-4">
                  Google will ask you to approve access, then bring you back here — your setup
                  progress is saved first.
                </p>
                <Button variant="primary" onClick={connectGmail} disabled={saving} className="h-11 px-5 text-body-lg">
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Connect Gmail'}
                </Button>
                <p className="text-body text-[var(--text-muted)] mt-3 leading-relaxed">
                  Prefer later? Skip — connect anytime in Settings → Integrations. Until a mailbox
                  is connected, Stone cannot send customer email.
                </p>
              </div>
            )}
            {nav(true, () => { setAnswers((a) => ({ ...a, gmailChoice: gmailConnected ? 'connected' : 'later' })); finish(); },
              gmailConnected ? 'Go to Today' : 'Skip — go to Today')}
          </div>
        )}

      </div>
    </div>
  );
}
