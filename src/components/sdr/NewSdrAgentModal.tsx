/**
 * New Autonomous AI SDR Agent Wizard Modal
 *
 * 4-step interactive configuration:
 * 1. ICP Target (Niche, Location, Size)
 * 2. Value Proposition & Offer
 * 3. Sequence Cadence & Guardrails
 * 4. Mode Selection (Autopilot vs. Copilot)
 */

import React, { useState } from 'react';
import { Button } from '../shared/Button';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '../../lib/apiClient';
import { useToast } from '../ui/Toast';
import {
  X, Target, Sparkles, Clock, ShieldCheck, ChevronRight,
  ChevronLeft, Check, Bot, Building2, MapPin, Calendar, Flame, Loader2
} from '../shared/icons';

interface NewSdrAgentModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (agent: any) => void;
}

export function NewSdrAgentModal({ isOpen, onClose, onSuccess }: NewSdrAgentModalProps) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [step, setStep] = useState(1);

  // Form State
  const [name, setName] = useState('Outbound Growth SDR');
  const [niche, setNiche] = useState('Residential Plumbing & HVAC');
  const [location, setLocation] = useState('Austin, TX');
  const [companySize, setCompanySize] = useState('5-50 employees');
  const [targetTitles, setTargetTitles] = useState('Owner, Founder, VP Operations');
  const [valueProposition, setValueProposition] = useState('Automated customer lead capture and instant appointment booking');
  const [primaryOffer, setPrimaryOffer] = useState('15+ qualified local service leads per month on a pay-per-show model');
  const [calendarUrl, setCalendarUrl] = useState('https://calendar.stoneaio.com/growth-team');
  const [dailyLimit, setDailyLimit] = useState(35);
  const [mode, setMode] = useState<'COPILOT' | 'AUTOPILOT'>('COPILOT');

  const createMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        name,
        targetIcp: {
          niche,
          location,
          companySize,
          targetTitles: targetTitles.split(',').map(t => t.trim()).filter(Boolean),
        },
        valueProposition,
        primaryOffer,
        calendarUrl,
        mode,
        dailyLimit,
        sequenceConfig: {
          stepCount: 3,
          followUpDelayDays: [0, 3, 7],
          sendingWindow: { start: '09:00', end: '17:00', timezone: 'America/New_York' },
          stopOnReply: true,
        },
      };

      const { data } = await apiClient.post('/sdr/agents', payload);
      return data;
    },
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ['sdr', 'agents'] });
      toast('success', 'Autonomous SDR Deployed', `${name} is ready for prospecting.`);
      onSuccess?.(data);
      setStep(1);
      onClose();
    },
    onError: (err: any) => {
      const msg = err?.response?.data?.error || err?.response?.data?.message || err?.message || 'Could not deploy SDR agent.';
      toast('error', 'Deployment Failed', msg);
    },
  });

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[var(--ds-overlay)]">
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-modal)] shadow-[var(--shadow-luxury)] animate-modal-in w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-[var(--radius-control)] bg-[var(--surface-hover)] flex items-center justify-center text-text-muted shrink-0">
              <Target className="w-5 h-5" aria-hidden />
            </div>
            <div>
              <h2 className="text-body-lg font-semibold text-text-main">Deploy AI SDR</h2>
              <p className="text-caption text-text-muted tabular-nums">Step {step} of 4 · {
                step === 1 ? 'Target ICP' :
                step === 2 ? 'Value Proposition & Offer' :
                step === 3 ? 'Cadence & Guardrails' : 'Autopilot Mode'
              }</p>
            </div>
          </div>
          <Button iconOnly aria-label="Close" icon={<X className="w-4 h-4" aria-hidden />} onClick={onClose} />
        </div>

        {/* Step Progress Bar */}
        <div className="w-full bg-[var(--surface-hover)] h-1.5">
          <div
            className="bg-[var(--text-muted)] h-full transition-[width] duration-300"
            style={{ width: `${(step / 4) * 100}%` }}
          />
        </div>

        {/* Body Form */}
        <div className="px-4 py-4 overflow-y-auto space-y-4 flex-1">
          {step === 1 && (
            <div className="space-y-4">
              <div>
                <label className="text-caption font-medium text-[var(--text-muted)] mb-1.5 flex items-center gap-1.5">Agent name</label>
                <input
                  value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder="e.g. Austin HVAC Outbound SDR"
                  className="w-full h-[var(--ds-control-h)] px-3 rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-body-lg text-[var(--ds-text)] placeholder:text-[var(--ds-text-muted)] outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-caption font-medium text-[var(--text-muted)] mb-1.5 flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-text-muted" aria-hidden /> Target niche / industry
                  </label>
                  <input
                    value={niche}
                    onChange={e => setNiche(e.target.value)}
                    placeholder="e.g. Dental Clinics, Roofing, SaaS"
                    className="w-full h-[var(--ds-control-h)] px-3 rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-body-lg text-[var(--ds-text)] placeholder:text-[var(--ds-text-muted)] outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)]"
                  />
                </div>
                <div>
                  <label className="text-caption font-medium text-[var(--text-muted)] mb-1.5 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-text-muted" aria-hidden /> Geographic target
                  </label>
                  <input
                    value={location}
                    onChange={e => setLocation(e.target.value)}
                    placeholder="e.g. Austin, TX or United States"
                    className="w-full h-[var(--ds-control-h)] px-3 rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-body-lg text-[var(--ds-text)] placeholder:text-[var(--ds-text-muted)] outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-caption font-medium text-[var(--text-muted)] mb-1.5 flex items-center gap-1.5">Company size</label>
                  <input
                    value={companySize}
                    onChange={e => setCompanySize(e.target.value)}
                    placeholder="e.g. 1-10, 11-50 employees"
                    className="w-full h-[var(--ds-control-h)] px-3 rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-body-lg text-[var(--ds-text)] placeholder:text-[var(--ds-text-muted)] outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)]"
                  />
                </div>
                <div>
                  <label className="text-caption font-medium text-[var(--text-muted)] mb-1.5 flex items-center gap-1.5">Decision-maker job titles</label>
                  <input
                    value={targetTitles}
                    onChange={e => setTargetTitles(e.target.value)}
                    placeholder="Owner, CEO, VP Marketing"
                    className="w-full h-[var(--ds-control-h)] px-3 rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-body-lg text-[var(--ds-text)] placeholder:text-[var(--ds-text-muted)] outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)]"
                  />
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div>
                <label className="text-caption font-medium text-[var(--text-muted)] mb-1.5 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-text-muted" aria-hidden /> Core value proposition
                </label>
                <textarea
                  rows={2}
                  value={valueProposition}
                  onChange={e => setValueProposition(e.target.value)}
                  placeholder="What specific outcome or efficiency do you deliver for them?"
                  className="w-full min-h-[var(--ds-control-h)] px-3 py-[5px] rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-body-lg text-[var(--ds-text)] placeholder:text-[var(--ds-text-muted)] outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] resize-none"
                />
                <p className="text-caption text-text-muted mt-1.5">The AI will seamlessly weave this into bespoke icebreakers.</p>
              </div>

              <div>
                <label className="text-caption font-medium text-[var(--text-muted)] mb-1.5 flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 text-text-muted" aria-hidden /> Primary call to action / pitch
                </label>
                <textarea
                  rows={2}
                  value={primaryOffer}
                  onChange={e => setPrimaryOffer(e.target.value)}
                  placeholder="e.g. Free 14-day pipeline audit, 15 qualified meetings guarantee"
                  className="w-full min-h-[var(--ds-control-h)] px-3 py-[5px] rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-body-lg text-[var(--ds-text)] placeholder:text-[var(--ds-text-muted)] outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] resize-none"
                />
              </div>

              <div>
                <label className="text-caption font-medium text-[var(--text-muted)] mb-1.5 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-text-muted" aria-hidden /> Calendar booking URL
                </label>
                <input
                  value={calendarUrl}
                  onChange={e => setCalendarUrl(e.target.value)}
                  placeholder="https://calendar.stoneaio.com/your-team"
                  className="w-full h-[var(--ds-control-h)] px-3 rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-body-lg text-[var(--ds-text)] placeholder:text-[var(--ds-text-muted)] outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)]"
                />
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="px-4 py-3.5 rounded-[var(--radius-card)] bg-[var(--surface)] border border-[var(--border)] space-y-3">
                <h4 className="text-body-lg font-semibold text-text-main flex items-center gap-2">
                  <Clock className="w-4 h-4 text-text-muted" aria-hidden /> Automated sequence timeline
                </h4>
                <div className="space-y-2 text-body text-text-muted">
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-full bg-[var(--ds-raised)] text-text-main font-medium text-caption tabular-nums flex items-center justify-center shrink-0">1</span>
                    <span><strong>Step 1 (Day 0)</strong>: Bespoke Website Icebreaker + Value Angle</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-full bg-[var(--ds-raised)] text-text-main font-medium text-caption tabular-nums flex items-center justify-center shrink-0">2</span>
                    <span><strong>Step 2 (Day 3)</strong>: Low-friction context bump</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-full bg-[var(--ds-raised)] text-text-main font-medium text-caption tabular-nums flex items-center justify-center shrink-0">3</span>
                    <span><strong>Step 3 (Day 7)</strong>: Respectful closing loop + Calendar URL</span>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex justify-between items-center">
                  <label className="text-caption font-medium text-[var(--text-muted)] mb-1.5 flex items-center gap-1.5">Daily outreach cap</label>
                  <span className="text-body font-medium text-text-main tabular-nums">{dailyLimit} emails / day</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={100}
                  step={5}
                  value={dailyLimit}
                  onChange={e => setDailyLimit(Number(e.target.value))}
                  className="w-full accent-[var(--text-main)]"
                />
                <p className="text-caption text-text-muted mt-1.5">Keeps domain reputation pristine with humanized sending jitter.</p>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <h3 className="text-body-lg font-semibold text-text-main">Select operational mode</h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Copilot Card */}
                <div
                  onClick={() => setMode('COPILOT')}
                  className={`px-4 py-3.5 rounded-[var(--radius-card)] border cursor-pointer transition-colors duration-100 ${mode === 'COPILOT' ? 'border-[var(--border)] bg-[var(--ds-selected)] shadow-[inset_2px_0_0_var(--text-main)]' : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)]'}`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-body font-medium text-text-main flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-text-muted" aria-hidden /> Copilot (recommended)
                    </span>
                    {mode === 'COPILOT' && <Check className="w-4 h-4 text-text-muted" aria-hidden />}
                  </div>
                  <p className="text-body text-text-muted">
                    AI researches leads and writes 1-to-1 drafts, then queues them in your dashboard for <strong>1-click batch review</strong> before dispatching.
                  </p>
                </div>

                {/* Autopilot Card */}
                <div
                  onClick={() => setMode('AUTOPILOT')}
                  className={`px-4 py-3.5 rounded-[var(--radius-card)] border cursor-pointer transition-colors duration-100 ${mode === 'AUTOPILOT' ? 'border-[var(--border)] bg-[var(--ds-selected)] shadow-[inset_2px_0_0_var(--text-main)]' : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)]'}`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-body font-medium text-text-main flex items-center gap-1.5">
                      <Bot className="w-4 h-4 text-text-muted" aria-hidden /> Autopilot (full auto)
                    </span>
                    {mode === 'AUTOPILOT' && <Check className="w-4 h-4 text-text-main" aria-hidden />}
                  </div>
                  <p className="text-body text-text-muted">
                    Self-driving outreach. AI continuously finds prospects, drafts personalized emails, and dispatches them automatically on schedule.
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Navigation */}
        <div className="px-4 py-3 border-t border-[var(--border)] flex items-center justify-between gap-4">
          {step > 1 ? (
            <Button icon={<ChevronLeft className="w-4 h-4" aria-hidden />} onClick={() => setStep(s => s - 1)}>Back</Button>
          ) : <div />}

          {step < 4 ? (
            <Button variant="primary" onClick={() => setStep(s => s + 1)}>Next step <ChevronRight className="w-4 h-4" aria-hidden /></Button>
          ) : (
            <Button variant="primary" icon={createMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Check className="w-4 h-4" aria-hidden />}
              onClick={() => createMutation.mutate()} disabled={createMutation.isPending}>
              Deploy AI SDR
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
