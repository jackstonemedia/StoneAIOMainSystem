import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Check, Loader2 } from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import { channelConnectionsApi } from '../lib/api/conversations';

/**
 * Onboarding, redone 2026-12-23 (Jack: "needs to just make sense").
 *
 * Four steps, each one real:
 *   1. Your business  — name, type, first goal, time zone.
 *   2. Your customers — import / add / lead capture / later.
 *   3. Your email     — connect Gmail, or skip. If Gmail OAuth is not
 *      configured on the server, say so plainly and make Skip the
 *      primary action — never a Connect button that dead-ends in a
 *      raw "not configured" error.
 *   4. First follow-up + finish — recommended recipe, real setup
 *      checklist, then Today.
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
  const [recommendedRecipe, setRecommendedRecipe] = useState('new-lead-follow-up');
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
        // Old 6-step progress clamps into the new 4-step flow.
        if (s.progress?.step) setStep(Math.min(Math.max(s.progress.step, 1), TOTAL_STEPS));
        if (s.recommendedRecipeKey) setRecommendedRecipe(s.recommendedRecipeKey);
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
    if (s.recommendedRecipeKey) setRecommendedRecipe(s.recommendedRecipeKey);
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
      setGmailConfigured(false);
      setError(null);
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-bg flex items-center justify-center text-text-muted gap-2 text-sm">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading setup…
      </div>
    );
  }
  if (loadError) {
    return (
      <div className="min-h-screen bg-bg flex flex-col items-center justify-center p-4 text-center">
        <p className="text-sm font-semibold text-text-main">Setup could not be loaded</p>
        <p className="text-xs text-text-muted mt-1">{loadError}</p>
        <button type="button" onClick={() => window.location.reload()}
          className="mt-4 px-4 py-2 rounded-lg bg-primary text-white text-xs font-semibold">
          Retry
        </button>
      </div>
    );
  }

  const choiceBtn = (active: boolean) =>
    `w-full p-4 rounded-2xl border text-left transition-all ${
      active ? 'border-primary/60 bg-primary/10' : 'border-border bg-surface/40 hover:border-primary/30'
    }`;
  const primaryBtn =
    'px-6 py-3 rounded-2xl font-bold text-[var(--btn-text)] bg-[var(--btn-bg)] disabled:opacity-40 disabled:cursor-not-allowed hover:opacity-90 transition-all inline-flex items-center gap-2';
  const ghostBtn =
    'px-5 py-3 rounded-2xl font-semibold text-text-muted border border-border hover:text-text-main disabled:opacity-50 transition-all inline-flex items-center gap-2';

  const header = (title: string, sub: string) => (
    <div className="mb-8">
      <p className="text-xs font-semibold text-primary mb-2">
        Step {step} of {TOTAL_STEPS} · {STEP_LABELS[step - 1]}
      </p>
      <h1 className="text-3xl sm:text-4xl font-black tracking-tight mb-3">{title}</h1>
      <p className="text-text-muted">{sub}</p>
    </div>
  );

  const nav = (canContinue: boolean, onContinue: () => void, continueLabel = 'Continue') => (
    <div className="flex items-center justify-between mt-8">
      {step > 1 ? (
        <button type="button" onClick={() => setStep((s) => Math.max(1, s - 1))} disabled={saving} className={ghostBtn}>
          Back
        </button>
      ) : <span />}
      <button type="button" onClick={onContinue} disabled={!canContinue || saving} className={primaryBtn}>
        {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <>{continueLabel} <ArrowRight className="w-4 h-4" /></>}
      </button>
    </div>
  );

  return (
    <div className="min-h-screen w-full bg-bg flex flex-col items-center p-4 sm:p-8 font-sans">
      <div className="w-full max-w-2xl">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-2">
            <div className="stone-logo w-8 h-8 text-xs">S</div>
            <span className="text-sm font-semibold text-text-main">Stone AIO setup</span>
          </div>
          <button type="button" onClick={skipAll} disabled={saving}
            className="text-sm font-semibold text-text-muted hover:text-text-main disabled:opacity-50"
            title="Skip for now — progress is saved and setup stays on your Today page">
            Skip setup for now
          </button>
        </div>
        <div className="h-1.5 rounded-full bg-border overflow-hidden mb-10" aria-label={`Step ${step} of ${TOTAL_STEPS}`}>
          <div className="h-full bg-primary transition-all duration-500" style={{ width: `${(step / TOTAL_STEPS) * 100}%` }} />
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-rose-500/5 border border-rose-500/20 text-xs text-rose-400">{error}</div>
        )}

        {step === 1 && (
          <div>
            {header('Your business', 'Thirty seconds of basics so Today, your calendar, and follow-ups speak your language.')}
            <label className="block text-xs font-bold uppercase tracking-wider text-text-muted mb-2">Business name</label>
            <input type="text" autoFocus value={answers.businessName ?? ''}
              onChange={(e) => set({ businessName: e.target.value })}
              placeholder="e.g. Stone Plumbing"
              className="w-full px-5 py-3.5 text-lg bg-surface/60 border border-border rounded-2xl focus:outline-none focus:ring-2 focus:ring-primary/50 font-bold placeholder-text-muted/40 mb-6" />
            <label className="block text-xs font-bold uppercase tracking-wider text-text-muted mb-2">What kind of business?</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-6">
              {BUSINESS_TYPES.map((bt) => (
                <button key={bt.id} type="button" onClick={() => set({ businessType: bt.id })} className={choiceBtn(answers.businessType === bt.id)}>
                  <span className="block font-bold text-sm">{bt.label}</span>
                  <span className="block text-xs text-text-muted mt-0.5">{bt.desc}</span>
                </button>
              ))}
            </div>
            <label className="block text-xs font-bold uppercase tracking-wider text-text-muted mb-2">First thing you want fixed</label>
            <div className="flex flex-wrap gap-2 mb-6">
              {GOALS.map((g) => (
                <button key={g.id} type="button" onClick={() => set({ goal: g.id })}
                  className={`px-3.5 py-2 rounded-full text-xs font-semibold border transition-colors ${
                    answers.goal === g.id ? 'bg-primary text-white border-primary' : 'border-border text-text-muted hover:text-text-main'
                  }`}>
                  {g.label}
                </button>
              ))}
            </div>
            <label className="block text-xs font-bold uppercase tracking-wider text-text-muted mb-2">Time zone</label>
            <select value={answers.timezone ?? ''} onChange={(e) => set({ timezone: e.target.value })}
              className="w-full px-4 py-3 bg-surface/60 border border-border rounded-2xl focus:outline-none focus:ring-2 focus:ring-primary/50 text-sm">
              {[...new Set([answers.timezone, ...TIMEZONES].filter(Boolean))].map((tz) => (
                <option key={tz} value={tz}>{String(tz).replace(/_/g, ' ')}</option>
              ))}
            </select>
            {nav(Boolean(answers.businessName?.trim() && answers.businessType), () => goNext())}
            {(!answers.businessName?.trim() || !answers.businessType) && (
              <p className="text-xs text-text-muted mt-2 text-right">Add your business name and type to continue.</p>
            )}
          </div>
        )}


        {step === 2 && (
          <div>
            {header('Your email', 'Follow-ups, reminders, and replies go through your own Gmail — customers see your address, not ours.')}
            {gmailConnected ? (
              <div className="p-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 text-center">
                <Check className="w-6 h-6 text-emerald-400 mx-auto mb-2" />
                <p className="text-sm font-semibold text-text-main">Gmail is connected</p>
                <p className="text-xs text-text-muted mt-1">You are ready to send and receive customer email.</p>
              </div>
            ) : gmailConfigured === false ? (
              <div className="p-5 rounded-2xl border border-border bg-surface/40">
                <p className="font-bold text-sm mb-1">Gmail connect is not switched on yet</p>
                <p className="text-sm text-text-muted">
                  This is on us, not you — the Google connection still needs to be enabled for
                  Stone AIO. Nothing is broken in your account. Skip this step and keep setting
                  up; when it is switched on, connect in <span className="font-semibold text-text-main">Settings → Integrations</span>.
                  Until then Stone cannot send customer email, and email follow-ups stay off.
                </p>
              </div>
            ) : (
              <div className="p-5 rounded-2xl border border-border bg-surface/40">
                <p className="font-bold text-sm mb-1">Connect Gmail</p>
                <p className="text-sm text-text-muted mb-4">
                  Google will ask you to approve access, then bring you back here — your setup
                  progress is saved first.
                </p>
                <button type="button" onClick={connectGmail} disabled={saving} className={primaryBtn}>
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Connect Gmail'}
                </button>
                <p className="text-xs text-text-muted mt-3">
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
