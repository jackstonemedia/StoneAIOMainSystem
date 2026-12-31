import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Save, Rocket, Check, Info, MonitorPlay, Plus, X, ChevronDown, MapPin, AlertCircle } from '../../components/shared/icons';
import { useCreateCampaign, useUpdateCampaign, useAdCampaign, useLaunchCampaign } from '../../hooks/useAdCampaigns';
import type { AdType, CampaignDraft, AdTargeting } from '../../types/ads';
import MediaLibraryModal from '../../components/ads/MediaLibraryModal';

import { GoogleLogo, MetaLogo, OBJECTIVE_MAP, STEPS } from './components/CampaignBuilder/shared';
import { Step1Campaign } from './components/CampaignBuilder/Step1Campaign';
import { Step2Budget } from './components/CampaignBuilder/Step2Budget';
import { Step3Targeting } from './components/CampaignBuilder/Step3Targeting';
import { Step4Creative } from './components/CampaignBuilder/Step4Creative';
import { Step5Review } from './components/CampaignBuilder/Step5Review';

// ── Progress bar ──────────────────────────────────────────────────────────────
function ProgressBar({ currentStep, totalSteps }: { currentStep: number; totalSteps: number }) {
  return (
    <div className="flex items-center gap-0">
      {STEPS.map((step, i) => {
        const isComplete = step.id < currentStep;
        const isActive = step.id === currentStep;
        return (
          <div key={step.id} className="flex items-center">
            <div className="flex items-center gap-2">
              <div className={`w-7 h-7 rounded-full flex items-center justify-center text-caption font-medium tabular-nums transition-colors duration-100 ${
                isComplete
                  ? 'bg-[var(--ds-selected)] text-text-main'
                  : isActive
                  ? 'bg-[var(--ds-selected)] text-text-main shadow-[inset_0_0_0_1px_var(--text-main)]'
                  : 'bg-[var(--surface-hover)] text-text-muted'
              }`}>
                {isComplete ? <Check className="w-4 h-4" aria-hidden /> : step.id}
              </div>
              <span className={`text-body hidden sm:block ${isActive ? 'text-text-main font-semibold' : 'text-text-muted font-medium'}`}>
                {step.label}
              </span>
            </div>
            {i < STEPS.length - 1 && (
              <div className={`w-8 sm:w-16 h-px mx-2 transition-colors duration-100 ${i < currentStep - 1 ? 'bg-[var(--text-muted)]' : 'bg-[var(--border)]'}`} />
            )}
          </div>
        );
      })}
    </div>
  );
}

// ── Main CampaignBuilder ──────────────────────────────────────────────────────
export default function CampaignBuilder() {
  const { id, type: typeParam } = useParams<{ id: string; type: string }>();
  const navigate = useNavigate();
  const isEditing = !!id;

  // Resolve objective from URL param
  const objectiveId = typeParam || 'google_leads';
  const objInfo = OBJECTIVE_MAP[objectiveId] || OBJECTIVE_MAP['google_leads'];
  const platform = objInfo.platform;

  const { data: existingCampaign, isLoading } = useAdCampaign(id || '');
  const { mutate: create, isPending: isCreating } = useCreateCampaign();
  const { mutate: update, isPending: isUpdating } = useUpdateCampaign();
  const { mutate: launch, isPending: isLaunching } = useLaunchCampaign();

  const [step, setStep] = useState(1);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Partial<CampaignDraft>>({
    adType: objInfo.adType,
    name: '',
    objective: '',
    budgetType: 'DAILY',
    budgetAmountCents: 5000,
    scheduleType: 'CONTINUOUS',
    bidStrategy: 'MAXIMIZE_CONVERSIONS',
    targeting: { locations: ['United States'] },
    creative: { headlines: [], descriptions: [] },
  });

  useEffect(() => {
    if (existingCampaign) {
      setDraft({
        adType: existingCampaign.adType as AdType,
        name: existingCampaign.name,
        objective: existingCampaign.objective,
        budgetType: existingCampaign.budgetType,
        budgetAmountCents: existingCampaign.budgetAmountCents,
        scheduleType: existingCampaign.scheduleType,
        startDate: existingCampaign.startDate || undefined,
        endDate: existingCampaign.endDate || undefined,
        bidStrategy: existingCampaign.bidStrategy || 'MAXIMIZE_CONVERSIONS',
        targeting: existingCampaign.targeting,
        creative: existingCampaign.creative,
      });
    }
  }, [existingCampaign]);

  // Ensure creative.descriptions is never empty (backend requires min 1)
  const prepareDraft = useCallback((d: Partial<CampaignDraft>): Partial<CampaignDraft> => {
    const creative = d.creative || {};
    const descriptions = (creative.descriptions || []).filter(Boolean);
    if (descriptions.length === 0) {
      // fallback: use primaryText or first headline as description
      const fallback = creative.primaryText || (creative.headlines || [])[0] || 'Contact us today';
      return { ...d, creative: { ...creative, descriptions: [fallback.slice(0, 90)] } };
    }
    return d;
  }, []);

  const handleSaveDraft = useCallback(() => {
    setSaveError(null);
    const prepared = prepareDraft(draft);
    if (isEditing) {
      update({ id, data: prepared }, {
        onSuccess: () => navigate('/ads/campaigns'),
        onError: (e: any) => setSaveError(e?.message || 'Failed to save. Check all required fields.'),
      });
    } else {
      create(prepared, {
        onSuccess: () => navigate('/ads/campaigns'),
        onError: (e: any) => setSaveError(e?.message || 'Failed to save. Check all required fields.'),
      });
    }
  }, [draft, isEditing, id, prepareDraft]);

  const handleLaunch = useCallback(() => {
    setLaunchError(null);
    const prepared = prepareDraft(draft);

    // Hard validation before launch
    if (!prepared.name) return setLaunchError('Campaign name is required.');
    if (!prepared.targeting?.locations?.length) return setLaunchError('At least one location is required.');
    if (!prepared.creative?.finalUrl) return setLaunchError('Website URL is required for the ad destination.');
    if (platform === 'META' && !prepared.creative?.imageUrls?.length) return setLaunchError('An ad image or video is required for Meta Ads.');

    if (!id) {
      create(prepared, {
        onSuccess: (newC: any) => {
          launch(newC.id, {
            onSuccess: () => navigate(`/ads/campaigns/${newC.id}`),
            onError: (e: any) => setLaunchError(e?.message || 'Launch failed. Please try again.'),
          });
        },
        onError: (e: any) => setLaunchError(e?.message || 'Could not save campaign. Check all required fields.'),
      });
    } else {
      update({ id, data: prepared }, {
        onSuccess: () => {
          launch(id, {
            onSuccess: () => navigate(`/ads/campaigns/${id}`),
            onError: (e: any) => setLaunchError(e?.message || 'Launch failed. Please try again.'),
          });
        },
        onError: (e: any) => setLaunchError(e?.message || 'Could not save campaign. Check all required fields.'),
      });
    }
  }, [draft, id, isEditing, prepareDraft]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="w-6 h-6 border-2 border-[var(--border)] border-t-[var(--text-muted)] rounded-full animate-spin" />
      </div>
    );
  }

  const isSaving = isCreating || isUpdating;
  const isLastStep = step === STEPS.length;

  const creative = draft.creative || {};

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* ── Top header ────────────────────────────────────────────────────── */}
      <header className="shrink-0 h-[var(--ds-topbar-h)] border-b border-[var(--border)] bg-[var(--topbar-bg)] flex items-center justify-between px-4 gap-4 z-10">
        <div className="flex items-center gap-2 min-w-0">
          <button
            onClick={() => navigate('/ads/campaigns/new')}
            className="w-8 h-8 inline-flex items-center justify-center rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] text-text-muted hover:text-text-main hover:bg-[var(--ds-button-bg-hover)] transition-colors duration-100 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden />
          </button>

          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-[var(--radius-control)] flex items-center justify-center" style={{ background: platform === 'GOOGLE' ? 'rgba(234,67,53,0.1)' : 'rgba(24,119,242,0.1)' }}>
              {platform === 'GOOGLE' ? <GoogleLogo size={16} /> : <MetaLogo size={16} />}
            </div>
            <p className="font-display text-[17px] font-semibold text-text-main whitespace-nowrap">{isEditing ? 'Edit campaign' : 'New campaign'}</p>
            <span className="text-caption text-text-muted whitespace-nowrap hidden sm:inline">· {platform === 'GOOGLE' ? 'Google Ads' : 'Meta Ads'} · {objInfo.label}</span>
          </div>
        </div>

        {/* Progress bar (desktop) */}
        <div className="hidden lg:flex flex-1 items-center justify-center px-4">
          <ProgressBar currentStep={step} totalSteps={STEPS.length} />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={handleSaveDraft}
            disabled={isSaving || isLaunching}
            className="flex items-center gap-2 h-[var(--ds-control-h)] px-3 rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] text-body font-medium text-text-main hover:bg-[var(--ds-button-bg-hover)] transition-colors duration-100 cursor-pointer disabled:opacity-45"
          >
            {isSaving ? 'Saving…' : <><Save className="w-4 h-4" aria-hidden /> Save draft</>}
          </button>
          {isLastStep && (
            <button
              onClick={handleLaunch}
              disabled={isSaving || isLaunching || existingCampaign?.status === 'ACTIVE'}
              className="flex items-center gap-2 h-[var(--ds-control-h)] px-3 bg-[var(--ds-primary)] text-white rounded-[var(--radius-control)] text-body font-semibold hover:bg-[var(--ds-primary-hover)] disabled:opacity-45 transition-colors duration-100 cursor-pointer"
            >
              {isLaunching ? 'Launching…' : <><Rocket className="w-4 h-4" aria-hidden /> Launch</>}
            </button>
          )}
        </div>
      </header>

      {/* ── Content area ──────────────────────────────────────────────────── */}
      <div className="flex-1 overflow-hidden flex bg-bg">
        {/* Main form */}
        <div className="flex-1 overflow-y-auto">
          <div className="max-w-2xl mx-auto px-4 py-4 space-y-4">
            {/* Mobile step indicator */}
            <div className="lg:hidden overflow-x-auto pb-1">
              <ProgressBar currentStep={step} totalSteps={STEPS.length} />
            </div>

            {/* Step label */}
            <div>
              <p className="text-caption text-text-muted mb-0.5 tabular-nums">
                Step {step} of {STEPS.length}
              </p>
              <h2 className="text-body-lg font-semibold text-text-main">
                {STEPS[step - 1].label}
              </h2>
            </div>

            {/* Save / Launch error banners */}
            {saveError && (
              <div className="flex items-start gap-2.5 px-4 py-3 rounded-[var(--radius-card)] border border-transparent bg-[var(--ds-danger-bg)] text-[var(--ds-danger)]">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <p className="text-body font-medium mb-0.5">Couldn't save draft</p>
                  <p className="text-body">{saveError}</p>
                </div>
                <button onClick={() => setSaveError(null)} aria-label="Dismiss" className="ml-auto w-8 h-8 inline-flex items-center justify-center rounded-[var(--radius-control)] hover:bg-[var(--ds-hover)] transition-colors duration-100 cursor-pointer"><X className="w-4 h-4" aria-hidden /></button>
              </div>
            )}
            {launchError && (
              <div className="flex items-start gap-2.5 px-4 py-3 rounded-[var(--radius-card)] border border-transparent bg-[var(--ds-danger-bg)] text-[var(--ds-danger)]">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <p className="text-body font-medium mb-0.5">Launch failed</p>
                  <p className="text-body">{launchError}</p>
                </div>
                <button onClick={() => setLaunchError(null)} aria-label="Dismiss" className="ml-auto w-8 h-8 inline-flex items-center justify-center rounded-[var(--radius-control)] hover:bg-[var(--ds-hover)] transition-colors duration-100 cursor-pointer"><X className="w-4 h-4" aria-hidden /></button>
              </div>
            )}

            {/* Step content */}
            {step === 1 && <Step1Campaign draft={draft} setDraft={setDraft} objectiveId={objectiveId} platform={platform} />}
            {step === 2 && <Step2Budget draft={draft} setDraft={setDraft} platform={platform} />}
            {step === 3 && <Step3Targeting draft={draft} setDraft={setDraft} platform={platform} objectiveId={objectiveId} />}
            {step === 4 && <Step4Creative draft={draft} setDraft={setDraft} platform={platform} objectiveId={objectiveId} />}
            {step === 5 && <Step5Review draft={draft} objectiveId={objectiveId} platform={platform} />}

            {/* Navigation */}
            <div className="flex items-center justify-between pt-4 border-t border-[var(--border)]">
              <button
                type="button"
                onClick={() => setStep(s => Math.max(1, s - 1))}
                disabled={step === 1}
                className="flex items-center gap-2 h-[var(--ds-control-h)] px-3 rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] text-body font-medium text-text-main hover:bg-[var(--ds-button-bg-hover)] transition-colors duration-100 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <ArrowLeft className="w-4 h-4" /> Previous
              </button>

              {!isLastStep ? (
                <button
                  type="button"
                  onClick={() => setStep(s => Math.min(STEPS.length, s + 1))}
                  className="flex items-center gap-2 h-[var(--ds-control-h)] px-3 bg-[var(--ds-primary)] text-white rounded-[var(--radius-control)] text-body font-semibold hover:bg-[var(--ds-primary-hover)] transition-colors duration-100 cursor-pointer"
                >
                  Continue <ArrowRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleLaunch}
                  disabled={isSaving || isLaunching}
                  className="flex items-center gap-2 h-[var(--ds-control-h)] px-3 bg-[var(--ds-primary)] text-white rounded-[var(--radius-control)] text-body font-semibold hover:bg-[var(--ds-primary-hover)] disabled:opacity-45 transition-colors duration-100 cursor-pointer"
                >
                  {isLaunching ? 'Launching…' : <><Rocket className="w-4 h-4" aria-hidden /> Launch campaign</>}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Preview panel */}
        <div
          className="hidden xl:flex w-[400px] shrink-0 border-l border-[var(--border)] bg-[var(--surface)] flex-col overflow-hidden"
        >
          <div className="px-4 py-3.5 border-b border-[var(--border)] flex items-center gap-2">
            <MonitorPlay className="w-4 h-4 text-text-muted" />
            <h3 className="text-body-lg font-semibold text-text-main">Live preview</h3>
          </div>
          <div className="flex-1 overflow-y-auto p-4">
            {platform === 'GOOGLE' ? (
              <div className="rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5">
                <div className="flex items-center gap-1.5 mb-1.5">
                  <span className="h-6 inline-flex items-center text-caption bg-[var(--ds-raised)] text-text-muted px-2.5 rounded-full font-medium">Ad</span>
                  <span className="text-caption text-[var(--ds-success)]">{(creative.finalUrl || 'yourwebsite.com').replace(/^https?:\/\//, '').split('/')[0]}</span>
                </div>
                <div className="text-title text-text-main font-medium mb-1">
                  {(creative.headlines || []).filter(Boolean).slice(0, 3).join(' | ') || 'Your headline here'}
                </div>
                <div className="text-body text-[var(--ds-text-muted)] ">
                  {creative.descriptions?.[0] || 'Your description shows here and tells users what to do. Keep it informative.'}
                </div>
                {creative.imageUrls?.[0] && (
                  <div className="mt-3 rounded-[var(--radius-control)] overflow-hidden border border-[var(--ds-border)] aspect-video">
                    <img src={creative.imageUrls[0]} className="w-full h-full object-cover" alt="Ad preview" />
                  </div>
                )}
              </div>
            ) : (
              <div className="border border-[var(--border)] rounded-[var(--radius-card)] overflow-hidden bg-[var(--surface)]">
                <div className="flex items-center gap-2 px-4 py-3.5 border-b border-[var(--border)]">
                  <div className="w-8 h-8 rounded-full bg-[var(--surface-hover)] flex items-center justify-center text-text-main font-medium text-body">S</div>
                  <div>
                    <p className="text-body font-medium text-text-main">Your page</p>
                    <p className="text-caption text-text-muted mt-0.5">Sponsored</p>
                  </div>
                </div>
                {creative.primaryText && (
                  <div className="px-3.5 pt-3 pb-2 text-body-lg text-text-main ">{creative.primaryText}</div>
                )}
                {creative.imageUrls?.[0] ? (
                  <div className="w-full aspect-square border-y border-[var(--border)] bg-black flex items-center justify-center">
                     <img src={creative.imageUrls[0]} alt="Creative preview" className="w-full h-full object-cover" />
                  </div>
                ) : (
                  <div className="h-48 bg-gradient-to-br from-primary/10 to-primary/25 flex items-center justify-center border-y border-[var(--border)]">
                    <span className="text-caption text-text-muted">Ad image</span>
                  </div>
                )}
                <div className="flex items-center justify-between p-3.5 bg-surface hover:bg-surface-hover transition-colors cursor-pointer">
                  <div>
                    <p className="text-caption text-text-muted mb-0.5">{(creative.finalUrl || 'yourwebsite.com').replace(/^https?:\/\//, '').split('/')[0]}</p>
                    <p className="text-body-lg font-semibold text-text-main leading-tight">{creative.headlines?.[0] || 'Your Headline'}</p>
                    {creative.descriptions?.[0] && <p className="text-body text-text-muted mt-1">{creative.descriptions[0]}</p>}
                  </div>
                  <span className="px-3 py-1.5 bg-border text-text-main rounded-[var(--radius-control)] text-caption font-semibold shrink-0 ml-2">
                    {(creative.callToAction || 'LEARN_MORE').replace(/_/g, ' ')}
                  </span>
                </div>
              </div>
            )}

            <div className="mt-4 p-3 rounded-[var(--radius-control)] border border-[var(--border)] bg-surface">
              <p className="text-body-lg font-semibold text-text-main mb-2">Campaign summary</p>
              <div className="space-y-1.5">
                {[
                  { k: 'Name', v: draft.name || '—' },
                  { k: 'Budget', v: draft.budgetAmountCents ? `$${(draft.budgetAmountCents/100).toFixed(0)}/day` : '—' },
                  { k: 'Locations', v: (draft.targeting?.locations || []).join(', ') || '—' },
                ].map(item => (
                  <div key={item.k} className="flex items-start justify-between gap-2">
                    <span className="text-caption text-text-muted">{item.k}</span>
                    <span className="text-caption font-semibold text-text-main text-right truncate max-w-[120px]">{item.v}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
