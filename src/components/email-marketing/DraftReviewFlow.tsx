/**
 * Create with AI — Draft + Review flow container (Milestone 3, spec §12–§13;
 * Milestone 4 multi-email sequences, spec §9).
 *
 * Owns the post-Brief flow. Single email (M3): generate the one email
 * (Phase 7), refine it, then Review and Send (Phase 8). Multi-email
 * sequence (M4, draft.sequence.count > 1): generate all sequence emails,
 * refine each one from the email list, then SequenceReview (Phase 8) —
 * one recipient pick, checks per email, one confirm-all. "Edit Brief"
 * (reopen the Call to Action phase, back to the interview) lives in the
 * artifact panel header menu in InterviewFlow — not scattered here.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { Button } from '../shared/Button';
import DraftEditor from './DraftEditor';
import ReviewSend from './ReviewSend';
import SequenceGraph from './SequenceGraph';
import SequenceReview from './SequenceReview';
import ReactionEmailsSection from './ReactionEmailsSection';
import { createWithAiCopy } from '../../lib/createWithAiCopy';
import { extractApiError } from '../../lib/apiClient';
import { useToast } from '../../components/ui/Toast';
import {
  generateEmail,
  generateSequence,
  listDraftEmails,
  getReactionStatus,
  type BusinessProfile,
  type CampaignDraftState,
  type DraftEmailState,
  type ReactionRuleState,
} from '../../lib/createWithAiApi';

export default function DraftReviewFlow({
  draft,
  profile,
  onDraftChange,
  sequenceStep = false,
  onEnterSequence,
  onExitSequence,
}: {
  draft: CampaignDraftState;
  profile: BusinessProfile;
  onDraftChange: (draft: CampaignDraftState) => void;
  /** Round 2: when true, the sequence step shows the graph instead of the email list. */
  sequenceStep?: boolean;
  onEnterSequence?: () => void;
  onExitSequence?: () => void;
}) {
  const { toast } = useToast();
  const [email, setEmail] = useState<DraftEmailState | null>(null);
  const [emails, setEmails] = useState<DraftEmailState[]>([]);
  const [reactionRules, setReactionRules] = useState<ReactionRuleState[]>([]);
  const [view, setView] = useState<'draft' | 'review'>('draft');
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sequence = (draft.sequence || {}) as { count?: number };
  const isSequence = !!draft.sequence && Number(sequence.count) > 1;
  const scheduledEmails = emails.filter((e) => e.kind === 'scheduled');
  const reactionEmails = emails.filter((e) => e.kind === 'reaction');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { emails: all } = await listDraftEmails(draft.id);
      const sorted = [...all].sort((a, b) => a.order - b.order);
      setEmails(sorted);
      const first = sorted.find((e) => e.kind === 'scheduled') || null;
      setEmail(first);
      if (first && (first.status === 'scheduled' || first.status === 'sending' || first.status === 'sent')) {
        setView('review');
      }
    } catch (err) {
      toast('error', 'Could not load the draft email', extractApiError(err));
    } finally {
      setLoading(false);
    }
    // M5: reaction plan is best-effort here (older drafts have no rules).
    try {
      const status = await getReactionStatus(draft.id);
      setReactionRules(status.rules);
    } catch {
      setReactionRules([]);
    }
  }, [draft.id, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const handleGenerate = async () => {
    setGenerating(true);
    setError(null);
    try {
      const { email: next } = await generateEmail(draft.id);
      setEmail(next);
      setView('draft');
      onDraftChange({ ...draft, status: 'drafted', currentPhase: 'draft_refine' });
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setGenerating(false);
    }
  };

  const handleGenerateSequence = async () => {
    setGenerating(true);
    setError(null);
    try {
      const { emails: all } = await generateSequence(draft.id);
      const sorted = [...all].sort((a, b) => a.order - b.order);
      setEmails(sorted);
      setEmail(sorted[0] || null);
      setView('draft');
      onDraftChange({ ...draft, status: 'drafted', currentPhase: 'draft_refine' });
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setGenerating(false);
    }
  };

  if (loading)
    return (
      <div className="space-y-4" data-testid="artifact-loading">
        <p className="text-xs text-[var(--text-muted)]">Loading your email…</p>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4 animate-pulse" aria-hidden="true">
          <div className="h-4 w-2/3 rounded bg-[var(--border)]" />
          <div className="h-3 w-1/2 rounded bg-[var(--border)]" />
          <div className="space-y-2 pt-2">
            <div className="h-3 w-full rounded bg-[var(--border)]" />
            <div className="h-3 w-full rounded bg-[var(--border)]" />
            <div className="h-3 w-11/12 rounded bg-[var(--border)]" />
            <div className="h-3 w-4/5 rounded bg-[var(--border)]" />
          </div>
          <div className="space-y-2 pt-2">
            <div className="h-3 w-full rounded bg-[var(--border)]" />
            <div className="h-3 w-3/4 rounded bg-[var(--border)]" />
          </div>
          <div className="h-8 w-32 rounded-lg bg-[var(--border)]" />
        </div>
      </div>
    );

  // ── Multi-email sequence (M4) ──────────────────────────────────────────
  if (isSequence) {
    const planEmails = [...(((draft.sequence as Record<string, unknown>)?.emails as { order: number; offsetDays: number; purpose: string }[]) || [])].sort(
      (a, b) => a.order - b.order,
    );
    const spanDays = planEmails.length > 0 ? planEmails[planEmails.length - 1].offsetDays : 0;
    const chainSummary = planEmails
      .map((e, i) =>
        i === 0
          ? `Email ${e.order}`
          : `Wait ${e.offsetDays - planEmails[i - 1].offsetDays} day${e.offsetDays - planEmails[i - 1].offsetDays === 1 ? '' : 's'} → Email ${e.order}`,
      )
      .join(' → ');
    return (
      <div className="space-y-4">
        {error && (
          <div className="border border-transparent rounded-lg p-3 bg-[var(--ds-danger-bg)]">
            <p className="text-sm text-[var(--ds-danger)]">{error}</p>
          </div>
        )}

        {sequenceStep ? (
          view === 'review' ? (
            <SequenceReview draft={draft} emails={emails} profile={profile} onBack={() => setView('draft')} />
          ) : (
            <SequenceGraph
              draft={draft}
              emails={emails}
              rules={reactionRules}
              readOnly={draft.status === 'scheduled'}
              generating={generating}
              onGenerateAll={handleGenerateSequence}
              onRulesChange={setReactionRules}
              onSequenceChange={(sequence) => onDraftChange({ ...draft, sequence })}
              onBack={() => onExitSequence?.()}
              onReview={() => setView('review')}
            />
          )
        ) : (
          <div className="border border-border rounded-lg p-4 bg-[var(--surface)] space-y-2">
            <p className="text-sm font-semibold text-text-main">
              Sequence — {planEmails.length} email{planEmails.length === 1 ? '' : 's'}
              {spanDays > 0 ? ` over ${spanDays} day${spanDays === 1 ? '' : 's'}` : ''}
            </p>
            <p className="text-sm text-text-muted">{chainSummary}</p>
            <Button type="button" onClick={() => onEnterSequence?.()} className="btn-secondary text-sm">
              View sequence
            </Button>
          </div>
        )}

        {!sequenceStep && emails.length === 0 && (
          <div className="border border-border rounded-lg p-4 bg-[var(--surface)] space-y-2">
            <p className="text-sm text-text-main">{createWithAiCopy.draft.opening}</p>
            <p className="text-sm text-text-muted">
              Your sequence is confirmed. Generate all {Number(sequence.count)} emails for this campaign — each one gets
              3 subject options, preview text, HTML + plain-text bodies, and a fact map validated by code. Later emails
              build on the earlier ones so the series reads as one story.
            </p>
            <Button type="button" onClick={handleGenerateSequence} className="btn-primary text-sm" disabled={generating}>
              {generating ? createWithAiCopy.draft.generating : `Generate all ${Number(sequence.count)} emails`}
            </Button>
          </div>
        )}

        {!sequenceStep && emails.length > 0 && view === 'draft' && (
          <>
            <div className="border border-border rounded-lg p-4 bg-[var(--surface)] space-y-2">
              <p className="text-sm font-semibold text-text-main">Emails in this sequence</p>
              <div className="flex flex-wrap gap-2">
                {scheduledEmails.map((e) => (
                  <Button
                    key={e.id}
                    type="button"
                    onClick={() => setEmail(e)}
                    className={
                      email?.id === e.id
                        ? 'px-3 py-1 rounded-full bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] text-sm font-semibold'
                        : 'px-3 py-1 rounded-full bg-surface text-text-main text-sm'
                    }
                  >
                    Email {e.order} · {e.status}
                  </Button>
                ))}
              </div>
            </div>
            {email && (
              <DraftEditor email={email} profile={profile} onChanged={setEmail} onContinue={() => setView('review')} />
            )}
            <ReactionEmailsSection
              draftId={draft.id}
              rules={reactionRules}
              reactionEmails={reactionEmails}
              scheduledReady={scheduledEmails.length > 0}
              profile={profile}
              onGenerated={load}
            />
            <Button type="button" onClick={() => setView('review')} className="btn-primary text-sm">
              Continue to Review and Send
            </Button>
          </>
        )}

        {!sequenceStep && emails.length > 0 && view === 'review' && (
          <SequenceReview draft={draft} emails={emails} profile={profile} onBack={() => setView('draft')} />
        )}
      </div>
    );
  }

  // ── Single email (M3, unchanged) ───────────────────────────────────────
  return (
    <div className="space-y-4">
      {error && (
        <div className="border border-transparent rounded-lg p-3 bg-[var(--ds-danger-bg)]">
          <p className="text-sm text-[var(--ds-danger)]">{error}</p>
        </div>
      )}

      {!email && (
        <div className="border border-border rounded-lg p-4 bg-[var(--surface)] space-y-2">
          <p className="text-sm text-text-main">{createWithAiCopy.draft.opening}</p>
          <p className="text-sm text-text-muted">
            Your Brief is confirmed. Generate the single email for this campaign — 3 subject options, preview text, HTML + plain-text
            bodies, and a fact map validated by code.
          </p>
          <Button type="button" onClick={handleGenerate} className="btn-primary text-sm" disabled={generating}>
            {generating ? createWithAiCopy.draft.generating : createWithAiCopy.draft.generate}
          </Button>
        </div>
      )}

      {email && view === 'draft' && (
        <>
          <DraftEditor email={email} profile={profile} onChanged={setEmail} onContinue={() => setView('review')} />
          <ReactionEmailsSection
            draftId={draft.id}
            rules={reactionRules}
            reactionEmails={reactionEmails}
            scheduledReady={scheduledEmails.length > 0}
            profile={profile}
            onGenerated={load}
          />
        </>
      )}

      {email && view === 'review' && (
        <ReviewSend draft={draft} email={email} profile={profile} onBack={() => setView('draft')} />
      )}
    </div>
  );
}
