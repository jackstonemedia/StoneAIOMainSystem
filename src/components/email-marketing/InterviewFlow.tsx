/**
 * Create with AI — Interview flow container (Milestone 2, spec §3 + §5).
 *
 * Owns draft state: resume-or-start-new, turns, retry, escape hatch, Back,
 * recap corrections, Brief confirmation, and the profile-change prompt.
 * All interview text input is typed (or dictated into the box for review);
 * there are no clickable answer options anywhere in this flow.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../shared/Button';
import InterviewChat from './InterviewChat';
import InterviewThread from './InterviewThread';
import DraftReviewFlow from './DraftReviewFlow';
import OverflowMenu from './OverflowMenu';
import { draftSummary, relativeEdited } from './draftSummary';
import { profileToFormValues, type ProfileFormValues } from './ProfileForm';
import { createWithAiCopy } from '../../lib/createWithAiCopy';
import { extractApiError } from '../../lib/apiClient';
import { useToast } from '../../components/ui/Toast';
import {
  createDraft,
  listDrafts,
  deleteDraft,
  getDraft,
  sendTurn,
  retryTurn,
  escapeHatch,
  reopenPhase,
  confirmBrief,
  startSequence,
  startReactions,
  confirmReactions,
  startAbTesting,
  confirmPlan,
  updateDraftSnapshot,
  type CampaignDraftState,
  type ChatMessageState,
  type InterviewPhase,
  type BusinessProfile,
} from '../../lib/createWithAiApi';

const PHASE_ORDER: InterviewPhase[] = ['goal', 'audience', 'cta', 'sequence', 'reactions', 'ab_testing'];

function pickExample(pool: string[], key: string): string {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) % 997;
  return pool[h % pool.length];
}

type SpeechRecognitionCtor = new () => {
  lang: string;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

function getSpeechRecognition(): SpeechRecognitionCtor | null {
  const w = window as unknown as Record<string, SpeechRecognitionCtor | undefined>;
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export default function InterviewFlow({
  profile,
  onSaveProfile,
  saving,
  serverErrors,
}: {
  profile: BusinessProfile;
  onSaveProfile: (values: ProfileFormValues) => Promise<void>;
  saving: boolean;
  serverErrors?: Record<string, string>;
}) {
  const { toast } = useToast();
  const [draft, setDraft] = useState<CampaignDraftState | null>(null);
  const [pickList, setPickList] = useState<CampaignDraftState[] | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [listening, setListening] = useState(false);
  // Round 2 step machine (presentation only — the phase machine is untouched):
  // Step 1 Questions (interview) → Step 2 Your email (artifact panel) →
  // Step 3 Sequence (graph). The step is derived from the draft: the
  // interview is Step 1 until pastInterview, then the email step, then the
  // sequence step once the user enters it from the email step.
  const [sequenceView, setSequenceView] = useState(false);
  const [artifactOpen, setArtifactOpen] = useState(true);
  const pastInterview = useMemo(() => {
    if (!draft) return false;
    return (
      draft.status === 'ab_confirmed' ||
      draft.status === 'drafted' ||
      draft.status === 'scheduled' ||
      draft.currentPhase === 'draft_refine' ||
      draft.currentPhase === 'review_send'
    );
  }, [draft]);
  const prevPastInterviewRef = useRef(false);
  useEffect(() => {
    if (pastInterview && !prevPastInterviewRef.current) {
      // The interview just completed: reveal the email as an artifact on
      // the email step (Step 2).
      setArtifactOpen(true);
      setSequenceView(false);
    }
    prevPastInterviewRef.current = pastInterview;
  }, [pastInterview]);
  const recognitionRef = useRef<InstanceType<SpeechRecognitionCtor> | null>(null);
  // Guards the auto-create against React StrictMode's double-effect in dev:
  // without it, two concurrent loads both see an empty list and create a
  // blank draft each, leaving a stray duplicate.
  const autoCreateRef = useRef(false);

  const micSupported = useMemo(() => getSpeechRecognition() !== null, []);
  const examplePlaceholder = useMemo(() => {
    if (!draft || draft.currentPhase === 'brief_confirm' || draft.currentPhase === 'reactions_confirm') return '';
    if (!PHASE_ORDER.includes(draft.currentPhase as InterviewPhase)) return '';
    return pickExample(createWithAiCopy.interview.examplePools[draft.currentPhase as InterviewPhase], `${draft.id}:${draft.currentPhase}`);
  }, [draft]);

  // Flow improvements (2026-11-08): tappable starter chips from the same
  // example pool as the placeholder. The placeholder can't be tapped and
  // vanishes when you type; the chips give a new user a starting point.
  // Deterministic per draft+phase, and never repeats the placeholder.
  const examples = useMemo(() => {
    if (!draft || draft.currentPhase === 'brief_confirm' || draft.currentPhase === 'reactions_confirm') return [] as string[];
    if (!PHASE_ORDER.includes(draft.currentPhase as InterviewPhase)) return [] as string[];
    const pool = createWithAiCopy.interview.examplePools[draft.currentPhase as InterviewPhase];
    if (!pool || pool.length === 0) return [] as string[];
    let h = 0;
    const key = `${draft.id}:${draft.currentPhase}:chips`;
    for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) % 997;
    const out: string[] = [];
    for (let i = 0; i < pool.length && out.length < 3; i++) {
      const cand = pool[(h % pool.length + i) % pool.length];
      if (cand !== examplePlaceholder) out.push(cand);
    }
    return out;
  }, [draft, examplePlaceholder]);

  const loadPick = useCallback(async () => {
    setLoading(true);
    try {
      const { drafts } = await listDrafts();
      if (drafts.length === 0) {
        if (autoCreateRef.current) return;
        autoCreateRef.current = true;
        try {
          const { draft: fresh } = await createDraft();
          setDraft(fresh);
          setPickList(null);
        } catch (err) {
          autoCreateRef.current = false;
          throw err;
        }
      } else {
        setPickList(drafts);
      }
    } catch (err) {
      toast('error', 'Could not load drafts', extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadPick();
  }, [loadPick]);

  const profileChanged = useMemo(() => {
    if (!draft) return false;
    const snapUpdated = (draft.profileSnapshot as { updatedAt?: string }).updatedAt;
    if (!snapUpdated) return false;
    if (new Date(profile.updatedAt).getTime() <= new Date(snapUpdated).getTime()) return false;
    if (draft.profileNotedAt && new Date(profile.updatedAt).getTime() <= new Date(draft.profileNotedAt).getTime()) return false;
    return true;
  }, [draft, profile]);

  const handleSend = async () => {
    if (!draft || !input.trim() || sending) return;
    const textToSend = input.trim();
    setInput('');
    setSending(true);
    setAiError(null);

    // Optimistically update conversation so message appears instantly
    const optimisticMessage: ChatMessageState = {
      role: 'user',
      text: textToSend,
      at: new Date().toISOString(),
      kind: 'answer',
      phase: draft.currentPhase,
    };
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            conversation: [...prev.conversation, optimisticMessage],
          }
        : prev
    );

    try {
      const result = await sendTurn(draft.id, textToSend);
      setDraft(result.draft);
    } catch (err) {
      const e = err as { response?: { data?: { error?: string } }; message?: string };
      const msg = e?.response?.data?.error || e?.message || createWithAiCopy.errors.generic;
      setAiError(msg);
      // The answer IS saved server-side even on AI failure: refresh so it
      // shows in the conversation, clear the box, and let Retry re-run it
      // (re-sending the same text would duplicate the saved answer).
      try {
        const { draft: fresh } = await getDraft(draft.id);
        setDraft(fresh);
      } catch {
        // Keep the stale draft; Retry will surface the server state.
      }
    } finally {
      setSending(false);
    }
  };

  const handleRetry = async () => {
    if (!draft || sending) return;
    setSending(true);
    setAiError(null);
    try {
      const result = await retryTurn(draft.id);
      setDraft(result.draft);
      setInput('');
    } catch (err) {
      const e = err as { response?: { data?: { error?: string } }; message?: string };
      setAiError(e?.response?.data?.error || e?.message || createWithAiCopy.errors.generic);
    } finally {
      setSending(false);
    }
  };

  const handleEscapeHatch = async () => {
    if (!draft || sending) return;
    setSending(true);
    setAiError(null);
    try {
      const { draft: next } = await escapeHatch(draft.id);
      setDraft(next);
    } catch (err) {
      const e = err as { response?: { data?: { error?: string } }; message?: string };
      setAiError(e?.response?.data?.error || e?.message || createWithAiCopy.errors.generic);
    } finally {
      setSending(false);
    }
  };

  const handleBack = async () => {
    if (!draft || sending) return;
    const idx = PHASE_ORDER.indexOf(draft.currentPhase as InterviewPhase);
    const finished = PHASE_ORDER.filter((p, i) => {
      if (draft.currentPhase === 'brief_confirm') return true;
      return i < idx;
    });
    const target = finished[finished.length - 1];
    if (!target) return;
    setSending(true);
    try {
      const { draft: next } = await reopenPhase(draft.id, target);
      setDraft(next);
    } catch (err) {
      toast('error', 'Could not go back', extractApiError(err));
    } finally {
      setSending(false);
    }
  };

  const handleCorrectRecap = async (phase: InterviewPhase) => {
    if (!draft || sending) return;
    setSending(true);
    try {
      const { draft: next } = await reopenPhase(draft.id, phase);
      setDraft(next);
    } catch (err) {
      toast('error', 'Could not reopen that phase', extractApiError(err));
    } finally {
      setSending(false);
    }
  };

  const handleConfirmBrief = async (text: string) => {
    if (!draft || !text.trim() || sending) return;
    const textToSend = text.trim();
    setInput('');
    setSending(true);
    setAiError(null);

    const optimisticMessage: ChatMessageState = {
      role: 'user',
      text: textToSend,
      at: new Date().toISOString(),
      kind: 'answer',
      phase: draft.currentPhase,
    };
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            conversation: [...prev.conversation, optimisticMessage],
          }
        : prev
    );

    try {
      const result = await confirmBrief(draft.id, textToSend);
      setDraft(result.draft);
    } catch (err) {
      const e = err as { response?: { data?: { error?: string } }; message?: string };
      setAiError(e?.response?.data?.error || e?.message || createWithAiCopy.errors.generic);
      // A correction is saved before the turn runs; refresh so it shows.
      try {
        const { draft: fresh } = await getDraft(draft.id);
        setDraft(fresh);
      } catch {
        // Keep the stale draft; Retry will surface the server state.
      }
    } finally {
      setSending(false);
    }
  };

  const handleConfirmReactions = async (text: string) => {
    if (!draft || !text.trim() || sending) return;
    const textToSend = text.trim();
    setInput('');
    setSending(true);
    setAiError(null);

    const optimisticMessage: ChatMessageState = {
      role: 'user',
      text: textToSend,
      at: new Date().toISOString(),
      kind: 'answer',
      phase: draft.currentPhase,
    };
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            conversation: [...prev.conversation, optimisticMessage],
          }
        : prev
    );

    try {
      const result = await confirmReactions(draft.id, textToSend);
      setDraft(result.draft);
    } catch (err) {
      const e = err as { response?: { data?: { error?: string } }; message?: string };
      setAiError(e?.response?.data?.error || e?.message || createWithAiCopy.errors.generic);
      try {
        const { draft: fresh } = await getDraft(draft.id);
        setDraft(fresh);
      } catch {
        // Keep the stale draft; Retry will surface the server state.
      }
    } finally {
      setSending(false);
    }
  };

  const handleSnapshot = async (action: 'regenerate' | 'keep') => {
    if (!draft) return;
    try {
      const { draft: next } = await updateDraftSnapshot(draft.id, action);
      setDraft(next);
      setPanelOpen(false);
    } catch (err) {
      toast('error', 'Could not update the draft snapshot', extractApiError(err));
    }
  };

  const handleMic = () => {
    const Ctor = getSpeechRecognition();
    if (!Ctor) return;
    if (recognitionRef.current && listening) {
      recognitionRef.current.stop();
      return;
    }
    const rec = new Ctor();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.onresult = (e) => {
      const transcript = Array.from(e.results)
        .map((r) => r[0]?.transcript || '')
        .join(' ')
        .trim();
      if (transcript) setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
    }
  };

  const startNew = async () => {
    setLoading(true);
    try {
      const { draft: fresh } = await createDraft();
      setDraft(fresh);
      setPickList(null);
      setInput('');
      setAiError(null);
    } catch (err) {
      toast('error', 'Could not start a new campaign', extractApiError(err));
    } finally {
      setLoading(false);
    }
  };

  // Flow improvements (2026-11-08): delete a draft from the pick-list. The
  // API already had DELETE /drafts/:draftId — the UI just never called it.
  const handleDeleteDraft = async (id: string) => {
    try {
      await deleteDraft(id);
      setPickList((list) => (list || []).filter((d) => d.id !== id));
      setConfirmDeleteId(null);
      toast('success', 'Draft deleted');
    } catch (err) {
      toast('error', 'Could not delete draft', extractApiError(err));
    }
  };

  if (loading) return <div className="p-6 text-text-muted">Loading…</div>;

  if (pickList && !draft) {
    return (
      <div className="flex-1 flex items-center justify-center p-6 w-full h-full">
        <div className="w-full max-w-xl p-7 rounded-[18px] bg-[var(--surface)] border border-border/70 backdrop-blur-xl space-y-5 animate-in fade-in duration-300">
          <div className="pb-3 border-b border-[var(--border)]">
            <h3 className="text-base font-semibold text-text-main">{createWithAiCopy.flow.resume}</h3>
            <p className="text-xs text-text-muted">{createWithAiCopy.flow.resumeHint}</p>
          </div>

          <div className="space-y-2.5 max-h-60 overflow-y-auto">
            {pickList.map((d) => {
              const confirming = confirmDeleteId === d.id;
              const summary = draftSummary(d);
              return (
                <div key={d.id} className="flex items-center justify-between gap-3 p-3.5 rounded-[12px] bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--text-muted)] transition-colors">
                  {confirming ? (
                    <div className="min-w-0 flex-1">
                      <span className="text-xs text-text-main font-semibold block">Delete this draft?</span>
                      <span className="text-caption text-text-muted">It can&apos;t be undone.</span>
                    </div>
                  ) : (
                    <div className="min-w-0">
                      <span className="text-xs text-text-main font-semibold block truncate">{summary}</span>
                      <span className="text-caption text-text-muted">
                        Phase {d.currentPhase}
                        {relativeEdited(d.updatedAt) ? ` · ${relativeEdited(d.updatedAt)}` : ''}
                      </span>
                    </div>
                  )}
                  {confirming ? (
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        type="button"
                        onClick={() => handleDeleteDraft(d.id)}
                        className="px-3 py-1.5 rounded-lg bg-[var(--ds-danger-bg)] border border-transparent text-[var(--ds-danger)] text-xs font-semibold hover:bg-[var(--ds-danger-bg)] transition-colors cursor-pointer"
                      >
                        Delete
                      </Button>
                      <Button type="button" onClick={() => setConfirmDeleteId(null)} className="btn-secondary text-xs cursor-pointer">
                        Keep it
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <OverflowMenu
                        ariaLabel={`Options for draft: ${summary}`}
                        items={[{ label: 'Delete draft', onClick: () => setConfirmDeleteId(d.id) }]}
                      />
                      <Button type="button" onClick={() => setDraft(d)} className="btn-primary text-xs shrink-0 cursor-pointer">
                        Resume
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="pt-3 border-t border-[var(--border)] flex items-center justify-between">
            <span className="text-xs text-text-muted">{createWithAiCopy.flow.startNewHint}</span>
            <Button type="button" onClick={startNew} className="btn-primary text-xs cursor-pointer">
              {createWithAiCopy.flow.startNew}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!draft) return <div className="p-6 text-text-muted">No draft available.</div>;

  // Past the interview (Reactions confirmed onward): Phase 7 Draft +
  // Phase 8 Review live in DraftReviewFlow. "Edit brief" (reopen Call to
  // Action) lives in the artifact panel header menu. M5: a sequence_confirmed
  // draft WITHOUT reactions confirmed stops at the Phase 5 entry card below
  // (the user must plan reactions first; the Phase 5 escape hatch assembles
  // from what they have).
  const hasSequence =
    !!draft.sequence &&
    typeof draft.sequence === 'object' &&
    Number((draft.sequence as Record<string, unknown>).count) > 0;
  const reactionsDone =
    draft.status === 'reactions_confirmed' ||
    draft.status === 'drafted' ||
    draft.status === 'scheduled' ||
    draft.currentPhase === 'draft_refine' ||
    draft.currentPhase === 'review_send';
  const abDone =
    draft.status === 'ab_confirmed' ||
    draft.status === 'drafted' ||
    draft.status === 'scheduled' ||
    draft.currentPhase === 'draft_refine' ||
    draft.currentPhase === 'review_send';
  const needsSequenceEntry = draft.status === 'brief_confirmed' && !hasSequence;
  const needsReactionsEntry =
    !reactionsDone && (draft.status === 'sequence_confirmed' || (draft.status === 'brief_confirmed' && hasSequence));
  const needsAbEntry = !abDone && draft.status === 'reactions_confirmed';

  const handleStartSequence = async () => {
    if (sending) return;
    setSending(true);
    try {
      const { draft: next } = await startSequence(draft.id);
      setDraft(next);
    } catch (err) {
      toast('error', 'Could not start Sequence and Timing', extractApiError(err));
    } finally {
      setSending(false);
    }
  };

  const handleStartAbTesting = async () => {
    if (sending) return;
    setSending(true);
    try {
      const { draft: next } = await startAbTesting(draft.id);
      setDraft(next);
    } catch (err) {
      toast('error', 'Could not start A/B Testing', extractApiError(err));
    } finally {
      setSending(false);
    }
  };

  const handleConfirmPlan = async (text: string) => {
    if (!draft || !text.trim() || sending) return;
    const textToSend = text.trim();
    setInput('');
    setSending(true);
    setAiError(null);

    const optimisticMessage: ChatMessageState = {
      role: 'user',
      text: textToSend,
      at: new Date().toISOString(),
      kind: 'answer',
      phase: draft.currentPhase,
    };
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            conversation: [...prev.conversation, optimisticMessage],
          }
        : prev
    );

    try {
      const result = await confirmPlan(draft.id, textToSend);
      setDraft(result.draft);
    } catch (err) {
      const e = err as { response?: { data?: { error?: string } }; message?: string };
      setAiError(e?.response?.data?.error || e?.message || createWithAiCopy.errors.generic);
      try {
        const { draft: fresh } = await getDraft(draft.id);
        setDraft(fresh);
      } catch {
        // Keep the stale draft; Retry will surface the server state.
      }
    } finally {
      setSending(false);
    }
  };

  const handleStartReactions = async () => {
    if (sending) return;
    setSending(true);
    try {
      const { draft: next } = await startReactions(draft.id);
      setDraft(next);
    } catch (err) {
      toast('error', 'Could not start Reactions', extractApiError(err));
    } finally {
      setSending(false);
    }
  };

  const handleEditBrief = async () => {
    if (sending) return;
    setSending(true);
    try {
      const { draft: next } = await reopenPhase(draft.id, 'cta');
      setDraft(next);
    } catch (err) {
      toast('error', 'Could not reopen the Brief', extractApiError(err));
    } finally {
      setSending(false);
    }
  };

  // Steps 2–3 (past the interview): the email is revealed as a Claude-style
  // artifact in a right panel (assistant ArtifactSidePanel styling), with
  // the interview thread + confirmed brief on the left. Step 3 (sequence)
  // swaps the artifact's content to the graph.
  if (pastInterview) {
    return (
      <div className="flex-1 flex flex-col overflow-hidden min-h-0 w-full h-full bg-[var(--bg)]">
        {/* Step bar */}
        <div className="px-5 py-3 border-b border-[var(--border)] shrink-0">
          <span className="text-xs font-semibold text-[var(--text-muted)]">
            {sequenceView ? 'Step 3 of 3 — Sequence' : 'Step 2 of 3 — Your email'}
          </span>
        </div>
        <div className="flex-1 flex overflow-hidden min-h-0 w-full">
          {/* Left: confirmed brief + interview history */}
          <div
            className={`${
              artifactOpen ? 'w-[400px] xl:w-[440px] border-r border-[var(--border)]' : 'flex-1'
            } shrink-0 flex flex-col h-full min-h-0 overflow-hidden`}
          >
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {!artifactOpen && (
                <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-2">
                  <p className="text-sm font-semibold text-[var(--text-main)]">Your email is ready</p>
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                    The interview is done — your email is drafted and waiting in the panel.
                  </p>
                  <Button type="button" onClick={() => setArtifactOpen(true)} className="btn-primary text-xs">
                    Open email
                  </Button>
                </div>
              )}

              <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-2">
                <h4 className="text-xs font-semibold text-[var(--text-main)] uppercase tracking-wider">
                  Confirmed Campaign Brief
                </h4>
                <p className="text-xs text-[var(--text-main)] leading-relaxed whitespace-pre-line">
                  {typeof (draft.brief as any)?.text === 'string'
                    ? (draft.brief as any).text
                    : 'Campaign brief synthesized from your interview answers.'}
                </p>
              </div>

              <InterviewThread messages={draft.conversation} />
            </div>
          </div>

          {/* Right: email artifact panel — the ONLY side panel in the AI flow,
              and it only opens once the email exists. */}
          {artifactOpen && (
            <div className="flex-1 min-w-0 flex flex-col h-full bg-[var(--bg)] min-h-0 overflow-hidden animate-in slide-in-from-right-4 duration-200">
              <div className="px-5 py-3 border-b border-[var(--border)] bg-[var(--bg)] flex items-center justify-between shrink-0">
                <span className="text-xs font-semibold text-[var(--text-main)]">Your email</span>
                <div className="flex items-center gap-2">
                  <OverflowMenu
                    ariaLabel="Email options"
                    items={[
                      {
                        label: 'Edit brief (reopen interview)',
                        onClick: handleEditBrief,
                      },
                    ]}
                  />
                  <Button
                    type="button"
                    onClick={() => setArtifactOpen(false)}
                    className="text-xs text-[var(--text-muted)] hover:text-[var(--text-main)]"
                  >
                    Close
                  </Button>
                </div>
              </div>
              <div className="flex-1 overflow-y-auto p-5">
                <DraftReviewFlow
                  draft={draft}
                  profile={profile}
                  onDraftChange={setDraft}
                  sequenceStep={sequenceView}
                  onEnterSequence={() => setSequenceView(true)}
                  onExitSequence={() => setSequenceView(false)}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Step 1: the interview is one full-width chat thread — no email, no
  // preview, no side panel visible at any point during the interview. (The
  // old Studio two-pane branch and LiveEmailCanvas are gone.)
  return (
    <div className="flex-1 flex flex-col overflow-hidden min-h-0 w-full h-full bg-[var(--bg)]">
      {/* Step bar */}
      <div className="px-5 py-3 border-b border-[var(--border)] shrink-0">
        <span className="text-xs font-semibold text-[var(--text-muted)]">Step 1 of 3 — Questions</span>
      </div>
      <div className="flex-1 flex overflow-hidden min-h-0 w-full">
        <InterviewChat
          draft={draft}
          input={input}
          onInputChange={setInput}
          sending={sending}
          aiError={aiError}
          examplePlaceholder={examplePlaceholder}
          examples={examples}
          micSupported={micSupported}
          listening={listening}
          onMic={handleMic}
          onSend={handleSend}
          onRetry={handleRetry}
          onBack={handleBack}
          onEditProfile={() => {}}
          onEscapeHatch={handleEscapeHatch}
          onCorrectRecap={handleCorrectRecap}
          onConfirmBrief={handleConfirmBrief}
          onConfirmReactions={handleConfirmReactions}
          onConfirmPlan={handleConfirmPlan}
          profileChanged={false}
          onRegenerateProfile={() => {}}
          onKeepProfile={() => {}}
          onStartNew={startNew}
          isBigChat={true}
        />
      </div>
    </div>
  );
}
