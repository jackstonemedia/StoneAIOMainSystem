import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Check, ExternalLink, Loader2 } from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import { DISCORD_INVITE_URL } from '../lib/community';
import { channelConnectionsApi } from '../lib/api/conversations';
import SetupChecklist from '../components/onboarding/SetupChecklist';

/**
 * Onboarding first win (Phase 2 Slice 3).
 *
 * Service-business flow: basics → bring customers → connect Gmail (or
 * consciously skip) → activate one recipe → community/feedback → Today.
 * Progress is saved to the server on EVERY step, so a refresh or a skip
 * resumes exactly here. A failed save never marks setup complete and
 * never navigates away. Skip is honest: it records the skip, keeps
 * progress, and the Today checklist stays until setup is finished.
 * Invitees/non-owners are never forced through this.
 */

const BUSINESS_TYPES = [
  { id: 'local', label: 'Local service business', desc: 'Appointments, jobs, walk-ins' },
  { id: 'home-services', label: 'Home services', desc: 'HVAC, plumbing, cleaning, trades' },
  { id: 'agency', label: 'Agency', desc: 'Marketing, design, consulting' },
  { id: 'coaching', label: 'Coaching / Consulting', desc: 'Teaching, training, advising' },
  { id: 'realestate', label: 'Real Estate', desc: 'Buyers, sellers, property' },
  { id: 'ecommerce', label: 'E-Commerce', desc: 'Selling products online' },
  { id: 'saas', label: 'SaaS / Tech', desc: 'Software product or startup' },
  { id: 'other', label: 'Other', desc: 'Something else entirely' },
];

const GOALS = [
  { id: 'more-leads', label: 'Get more leads' },
  { id: 'faster-follow-up', label: 'Follow up faster' },
  { id: 'fewer-no-shows', label: 'Fewer no-shows' },
  { id: 'more-reviews', label: 'More reviews' },
  { id: 'win-back', label: 'Win back old customers' },
];

const RECIPE_NAMES: Record<string, string> = {
  'new-lead-follow-up': 'New lead instant follow-up',
  'quote-follow-up': 'Quote follow-up',
  'appointment-reminder-noshow': 'Appointment reminder + no-show recovery',
  'review-request': 'Review request',
  reactivation: 'Reactivation (win back old customers)',
};

const TOTAL_STEPS = 6;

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
  const [feedback, setFeedback] = useState('');
  const [feedbackSent, setFeedbackSent] = useState(false);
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
        // Completed, or not the owner (invitee): never forced into setup.
        if (s.completed || !s.isOwner) {
          navigate('/dashboard', { replace: true });
          return;
        }
        const saved: Answers = { ...(s.progress?.answers ?? {}) };
        if (!saved.businessName && s.workspaceName) saved.businessName = s.workspaceName;
        if (!saved.businessType && s.businessType) saved.businessType = s.businessType;
        // Canonical config timezone wins; otherwise prefill the browser's
        // so Today/calendar/booking stop falling back per-viewer.
        if (!saved.timezone) {
          saved.timezone = s.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
        }
        setAnswers(saved);
        if (s.progress?.step) setStep(Math.min(Math.max(s.progress.step, 1), TOTAL_STEPS));
        if (s.recommendedRecipeKey) setRecommendedRecipe(s.recommendedRecipeKey);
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

  /** Persist progress; throws on failure so the caller stays put. */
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
    // Time zone lives in canonical workspace config (Slice F), not just
    // onboarding answers — Today, calendar and booking read it there.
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

  const skip = async () => {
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
      // Save failure does not mark complete and does not navigate.
      setError(e?.message || 'Could not finish setup. Nothing was marked complete — please try again.');
      setSaving(false);
    }
  };

  const connectGmail = async () => {
    setSaving(true);
    setError(null);
    try {
      // Save first: OAuth leaves the page, and the checklist resumes here.
      await save(step, { ...answers, gmailChoice: 'connecting' });
      setAnswers((a) => ({ ...a, gmailChoice: 'connecting' }));
      await channelConnectionsApi.connectGmail();
    } catch (e: any) {
      setError(e?.message || 'Gmail connect could not start. You can connect later in Settings → Email Outreach.');
      setSaving(false);
    }
  };

  const sendFeedback = async () => {
    if (!feedback.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const r = await apiFetch('/api/feedback', {
        method: 'POST',
        body: JSON.stringify({ kind: 'feedback', body: feedback.trim(), pageUrl: '/onboarding', source: 'in_app' }),
      });
      if (!r.ok) throw new Error(`Request failed (${r.status})`);
      setFeedbackSent(true);
      setFeedback('');
    } catch (e: any) {
      setError(e?.message || 'Feedback could not be sent. Please try again.');
    } finally {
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
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-4 px-4 py-2 rounded-lg bg-primary text-white text-xs font-semibold"
        >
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
    'px-6 py-3 rounded-2xl font-bold text-white bg-primary disabled:opacity-40 disabled:cursor-not-allowed hover:opacity-90 transition-all inline-flex items-center gap-2';

  return (
    <div className="min-h-screen w-full bg-bg flex flex-col items-center justify-center p-4 relative font-sans">
      <div className="absolute top-8 left-1/2 -translate-x-1/2 flex items-center gap-2">
        {Array.from({ length: TOTAL_STEPS }).map((_, i) => (
          <div
            key={i}
            className={`transition-all duration-500 rounded-full ${i + 1 <= step ? 'w-6 h-2 bg-primary' : 'w-2 h-2 bg-border'}`}
          />
        ))}
      </div>
      <div className="absolute top-6 left-8 flex items-center gap-2">
        <div className="stone-logo w-8 h-8 text-xs">S</div>
        <span className="text-sm font-semibold text-text-main hidden sm:block">Stone AIO</span>
      </div>
      <button
        type="button"
        onClick={skip}
        disabled={saving}
        className="absolute top-6 right-8 text-sm font-semibold text-text-muted hover:text-text-main transition-colors disabled:opacity-50"
        title="Skip for now — progress is saved and setup stays on your Today page"
      >
        Skip for now
      </button>

      <div className="w-full max-w-2xl">
        {error && (
          <div className="mb-4 p-3 rounded-xl bg-rose-500/5 border border-rose-500/20 text-xs text-rose-400">
            {error}
          </div>
        )}

        {step === 1 && (
          <div>
            <div className="text-center mb-8">
              <p className="text-xs font-semibold text-primary mb-2">Welcome to the Stone AIO beta</p>
              <h1 className="text-3xl sm:text-4xl font-black tracking-tight mb-3">Your business, in one place</h1>
              <p className="text-text-muted">
                Leads in, replies out, jobs booked — a few minutes of setup and Today runs your day.
                As a beta business your feedback shapes what we build next.
              </p>
            </div>
            <label className="block text-xs font-bold uppercase tracking-wider text-text-muted mb-2">Business name</label>
            <input
              type="text"
              autoFocus
              value={answers.businessName ?? ''}
              onChange={(e) => set({ businessName: e.target.value })}
              placeholder="e.g. Stone Media"
              className="w-full px-5 py-3.5 text-lg bg-surface/60 border border-border rounded-2xl focus:outline-none focus:ring-2 focus:ring-primary/50 font-bold placeholder-text-muted/40 mb-6"
            />
            <label className="block text-xs font-bold uppercase tracking-wider text-text-muted mb-2">Business type</label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-6">
              {BUSINESS_TYPES.map((bt) => (
                <button key={bt.id} type="button" onClick={() => set({ businessType: bt.id })} className={choiceBtn(answers.businessType === bt.id)}>
                  <span className="block font-bold text-sm">{bt.label}</span>
                  <span className="block text-xs text-text-muted mt-0.5">{bt.desc}</span>
                </button>
              ))}
            </div>
            <label className="block text-xs font-bold uppercase tracking-wider text-text-muted mb-2">First goal</label>
            <div className="flex flex-wrap gap-2 mb-8">
              {GOALS.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => set({ goal: g.id })}
                  className={`px-3.5 py-2 rounded-full text-xs font-semibold border transition-colors ${
                    answers.goal === g.id ? 'bg-primary text-white border-primary' : 'border-border text-text-muted hover:text-text-main'
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>
            <label className="block text-xs font-bold uppercase tracking-wider text-text-muted mb-2">Business time zone</label>
            <select
              value={answers.timezone ?? ''}
              onChange={(e) => set({ timezone: e.target.value })}
              className="w-full px-4 py-3 bg-surface/60 border border-border rounded-2xl focus:outline-none focus:ring-2 focus:ring-primary/50 text-sm mb-2"
            >
              {[...new Set([answers.timezone, ...TIMEZONES].filter(Boolean))].map((tz) => (
                <option key={tz} value={tz}>{String(tz).replace(/_/g, ' ')}</option>
              ))}
            </select>
            <p className="text-xs text-text-muted mb-8">
              Today, your calendar, and your booking page run on this time zone. Open days and hours
              are on the setup checklist — confirm them in Settings whenever you are ready.
            </p>
            <div className="text-center">
              <button
                type="button"
                onClick={() => goNext()}
                disabled={!answers.businessName?.trim() || !answers.businessType || saving}
                className={primaryBtn}
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <>Continue <ArrowRight className="w-4 h-4" /></>}
              </button>
              {(!answers.businessName?.trim() || !answers.businessType) && (
                <p className="text-xs text-text-muted mt-2">Add your business name and type to continue.</p>
              )}
            </div>
          </div>
        )}

        {step === 2 && (
          <div>
            <div className="text-center mb-8">
              <h1 className="text-3xl sm:text-4xl font-black tracking-tight mb-3">Bring in your customers</h1>
              <p className="text-text-muted">Start with whoever you already serve — or set up capture for the next lead.</p>
            </div>
            <div className="space-y-2.5 mb-8">
              {[
                {
                  id: 'import', title: 'Import a CSV', href: '/crm/contacts',
                  desc: 'Upload your customer list from Contacts → Import.',
                },
                {
                  id: 'manual', title: 'Add customers manually', href: '/crm/contacts',
                  desc: 'Add your first few customers by hand.',
                },
                {
                  id: 'capture', title: 'Set up lead capture', href: '/settings?tab=capture',
                  desc: 'A form link, booking link, and QR code for your own website and truck.',
                },
                {
                  id: 'later', title: 'I will do this later', href: null,
                  desc: 'Fine — Today will keep pointing you here.',
                },
              ].map((c) => (
                <button key={c.id} type="button" onClick={() => set({ customersChoice: c.id })} className={choiceBtn(answers.customersChoice === c.id)}>
                  <span className="flex items-center justify-between">
                    <span className="font-bold text-sm">{c.title}</span>
                    {c.href && (
                      <a
                        href={c.href}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="text-xs font-semibold text-primary hover:underline inline-flex items-center gap-1"
                      >
                        Open <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </span>
                  <span className="block text-xs text-text-muted mt-0.5">{c.desc}</span>
                </button>
              ))}
            </div>
            <div className="text-center">
              <button type="button" onClick={() => goNext()} disabled={!answers.customersChoice || saving} className={primaryBtn}>
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <>Continue <ArrowRight className="w-4 h-4" /></>}
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div>
            <div className="text-center mb-8">
              <h1 className="text-3xl sm:text-4xl font-black tracking-tight mb-3">Connect your Gmail</h1>
              <p className="text-text-muted">
                Customer email sends and replies through your own mailbox — that is how follow-ups,
                reminders, and recipes reach people.
              </p>
            </div>
            {gmailConnected ? (
              <div className="p-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 text-center mb-8">
                <Check className="w-6 h-6 text-emerald-400 mx-auto mb-2" />
                <p className="text-sm font-semibold text-text-main">Gmail is connected</p>
                <p className="text-xs text-text-muted mt-1">Replies and recipe emails will use your mailbox.</p>
              </div>
            ) : (
              <div className="space-y-2.5 mb-8">
                <div className={choiceBtn(answers.gmailChoice === 'connecting')}>
                  <span className="font-bold text-sm block">Connect Gmail now</span>
                  <span className="text-xs text-text-muted block mt-0.5 mb-3">
                    You will approve access with Google, then come back — your setup progress is saved.
                  </span>
                  <button type="button" onClick={connectGmail} disabled={saving} className={primaryBtn}>
                    {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Connect Gmail'}
                  </button>
                </div>
                <button type="button" onClick={() => set({ gmailChoice: 'later' })} className={choiceBtn(answers.gmailChoice === 'later')}>
                  <span className="font-bold text-sm block">Skip for now</span>
                  <span className="text-xs text-text-muted block mt-0.5">
                    Honest consequence: until a mailbox is connected, Stone AIO cannot send or receive
                    customer email, and email recipes cannot activate. You can connect anytime in
                    Settings → Email Outreach.
                  </span>
                </button>
              </div>
            )}
            <div className="text-center">
              <button
                type="button"
                onClick={() => goNext(gmailConnected ? { gmailChoice: 'connected' } : {})}
                disabled={(!gmailConnected && answers.gmailChoice !== 'later') || saving}
                className={primaryBtn}
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <>Continue <ArrowRight className="w-4 h-4" /></>}
              </button>
            </div>
          </div>
        )}

        {step === 4 && (
          <div>
            <div className="text-center mb-8">
              <h1 className="text-3xl sm:text-4xl font-black tracking-tight mb-3">Turn on one recipe</h1>
              <p className="text-text-muted">
                Based on your business and goal, start with{' '}
                <span className="font-semibold text-text-main">{RECIPE_NAMES[recommendedRecipe] ?? recommendedRecipe}</span>.
                Activation checks your plan and mailbox first and explains plainly if something is missing —
                nothing sends until it is really on.
              </p>
            </div>
            <div className="space-y-2.5 mb-8">
              <button
                type="button"
                onClick={() => set({ recipeKey: recommendedRecipe })}
                className={choiceBtn(answers.recipeKey === recommendedRecipe)}
              >
                <span className="flex items-center justify-between">
                  <span className="font-bold text-sm">{RECIPE_NAMES[recommendedRecipe] ?? recommendedRecipe}</span>
                  <a
                    href="/email-marketing/automations"
                    target="_blank"
                    rel="noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="text-xs font-semibold text-primary hover:underline inline-flex items-center gap-1"
                  >
                    Open recipes <ExternalLink className="w-3 h-3" />
                  </a>
                </span>
                <span className="block text-xs text-text-muted mt-0.5">
                  Preview it, send yourself a labeled test, then activate.
                </span>
              </button>
              <button type="button" onClick={() => set({ recipeKey: 'later' })} className={choiceBtn(answers.recipeKey === 'later')}>
                <span className="font-bold text-sm block">Later</span>
                <span className="text-xs text-text-muted block mt-0.5">
                  Recipes live under Email Marketing → Automations whenever you are ready.
                </span>
              </button>
            </div>
            <div className="text-center">
              <button type="button" onClick={() => goNext()} disabled={!answers.recipeKey || saving} className={primaryBtn}>
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <>Continue <ArrowRight className="w-4 h-4" /></>}
              </button>
            </div>
          </div>
        )}

        {step === 5 && (
          <div>
            <div className="text-center mb-8">
              <h1 className="text-3xl sm:text-4xl font-black tracking-tight mb-3">You are not doing this alone</h1>
              <p className="text-text-muted">
                Beta businesses talk directly with the Stone AIO team. Tell us what works and what does not —
                it goes straight into what we build next.
              </p>
            </div>
            {DISCORD_INVITE_URL ? (
              <a
                href={DISCORD_INVITE_URL}
                target="_blank"
                rel="noreferrer"
                className="block p-4 rounded-2xl border border-border bg-surface/40 hover:border-primary/30 text-center mb-4"
              >
                <span className="font-bold text-sm block">Join the Discord community</span>
                <span className="text-xs text-text-muted block mt-0.5">Ask questions, share wins, shape the product.</span>
              </a>
            ) : (
              <p className="text-xs text-text-muted text-center mb-4">
                The community invite will be shared with beta businesses directly — feedback below reaches us either way.
              </p>
            )}
            {feedbackSent ? (
              <p className="text-sm text-center text-emerald-400 mb-8">Thanks — feedback recorded.</p>
            ) : (
              <div className="mb-8">
                <textarea
                  value={feedback}
                  onChange={(e) => setFeedback(e.target.value)}
                  rows={3}
                  placeholder="Anything you want us to know as you start? (optional)"
                  className="w-full px-4 py-3 rounded-2xl border border-border bg-surface/60 text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
                <button
                  type="button"
                  onClick={sendFeedback}
                  disabled={!feedback.trim() || saving}
                  className="mt-2 text-xs font-semibold text-primary hover:underline disabled:opacity-40"
                >
                  Send feedback
                </button>
              </div>
            )}
            <div className="text-center">
              <button type="button" onClick={() => goNext()} disabled={saving} className={primaryBtn}>
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <>Continue <ArrowRight className="w-4 h-4" /></>}
              </button>
            </div>
          </div>
        )}

        {step === 6 && (
          <div className="text-center">
            <h1 className="text-3xl sm:text-4xl font-black tracking-tight mb-3">
              {answers.businessName ? `${answers.businessName} is set up` : 'You are set up'}
            </h1>
            <p className="text-text-muted mb-8">
              Your day now starts on Today: replies waiting, follow-ups due, appointments,
              and deals needing a next step — one list, in order. Here is where setup
              really stands:
            </p>
            {/* Real state, not answers (Phase 6): anything still todo
                stays on Today and in Settings until it is actually
                done or consciously skipped. */}
            <div className="text-left mb-8">
              <SetupChecklist compact showWhenAllDone />
            </div>
            <button type="button" onClick={finish} disabled={saving} className={primaryBtn}>
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <>Go to Today <ArrowRight className="w-4 h-4" /></>}
            </button>
          </div>
        )}

        {step > 1 && (
          <div className="text-center mt-6">
            <button
              type="button"
              onClick={() => setStep((s) => Math.max(1, s - 1))}
              disabled={saving}
              className="text-xs font-semibold text-text-muted hover:text-text-main disabled:opacity-50"
            >
              Back
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
