import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, CheckCircle2, Circle, ExternalLink, Info, Loader2 } from 'lucide-react';
import { apiFetch } from '../../lib/apiClient';
import { DISCORD_INVITE_URL } from '../../lib/community';

/**
 * Guided setup checklist (Unified Phase 6) — one component for Today,
 * Settings → General, and the onboarding final step.
 *
 * Every item is computed server-side from real rows + canonical
 * workspace config (GET /api/onboarding/checklist): choosing "later"
 * in the onboarding flow never ticks a box. Owners can skip an item
 * (reversible, removes it from the progress denominator); branding is
 * an honest info row — no logo storage exists, so it is never counted.
 */

export interface ChecklistItem {
  id: string;
  label: string;
  status: 'done' | 'todo' | 'skipped' | 'info';
  detail: string;
  href: string;
  actionLabel: string;
  counted: boolean;
}

export interface SetupChecklistData {
  items: ChecklistItem[];
  doneCount: number;
  totalCount: number;
  percent: number;
  allDone: boolean;
  onboardingCompleted: boolean;
  isOwner: boolean;
}

export function useSetupChecklist() {
  return useQuery<SetupChecklistData>({
    queryKey: ['onboarding', 'checklist'],
    queryFn: async () => {
      const r = await apiFetch('/api/onboarding/checklist');
      if (!r.ok) throw new Error(`Request failed (${r.status})`);
      return r.json();
    },
    staleTime: 30_000,
  });
}

export default function SetupChecklist({
  compact = false,
  showWhenAllDone = false,
  ownerOnly = false,
}: {
  compact?: boolean;
  showWhenAllDone?: boolean;
  /** Today: invitees are never pushed through setup. */
  ownerOnly?: boolean;
}) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useSetupChecklist();
  const [busyId, setBusyId] = useState<string | null>(null);

  const skipMutation = useMutation({
    mutationFn: async ({ itemId, skipped }: { itemId: string; skipped: boolean }) => {
      const r = await apiFetch('/api/onboarding/checklist/skip', {
        method: 'POST',
        body: JSON.stringify({ itemId, skipped }),
      });
      if (!r.ok) throw new Error(`Request failed (${r.status})`);
      return r.json() as Promise<SetupChecklistData>;
    },
    onSuccess: (fresh) => {
      qc.setQueryData(['onboarding', 'checklist'], fresh);
    },
    onSettled: () => setBusyId(null),
  });

  if (isLoading) {
    return (
      <div className="rounded-[10px] border border-border bg-surface/30 p-4 flex items-center gap-2 text-xs text-text-muted">
        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading setup checklist…
      </div>
    );
  }
  if (isError || !data) {
    return (
      <div className="rounded-[10px] border border-border bg-surface/30 p-4 text-xs text-text-muted">
        Setup checklist could not be loaded.{' '}
        <button type="button" onClick={() => refetch()} className="font-semibold text-primary hover:underline">
          Retry
        </button>
      </div>
    );
  }
  if (ownerOnly && !data.isOwner) return null;
  if (data.allDone && !showWhenAllDone) return null;

  return (
    <div className="rounded-[10px] bg-surface/30 backdrop-blur-xl border border-primary/30 shadow-luxury ring-1 ring-white/5 p-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-sm font-semibold text-text-main">
            {data.allDone ? 'Setup complete' : 'Set up your workspace'}
          </h3>
          <p className="text-[11px] text-text-muted mt-0.5">
            {data.doneCount} of {data.totalCount} done — checked against your real workspace, not your answers.
            Skip anything that does not apply; you can undo a skip anytime.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {!data.onboardingCompleted && (
            <button
              type="button"
              onClick={() => navigate('/onboarding')}
              className="text-[11px] font-semibold text-primary hover:underline inline-flex items-center gap-1"
            >
              Guided setup <ArrowRight className="w-3 h-3" />
            </button>
          )}
          <span className="text-xs font-bold text-text-main">{data.percent}%</span>
        </div>
      </div>
      <div className="h-1.5 rounded-full bg-border/60 mt-3 overflow-hidden" aria-hidden>
        <div
          className="h-full rounded-full bg-primary transition-all duration-500"
          style={{ width: `${data.percent}%` }}
        />
      </div>

      <ul className={`mt-3 ${compact ? 'grid grid-cols-1 lg:grid-cols-2 gap-x-6' : ''}`}>
        {data.items.map((item) => (
          <li
            key={item.id}
            className="flex items-start gap-2.5 py-2 border-b border-border/40 last:border-b-0"
          >
            {item.status === 'done' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
            ) : item.status === 'info' ? (
              <Info className="w-4 h-4 shrink-0 mt-0.5 text-text-muted" />
            ) : (
              <Circle
                className={`w-4 h-4 shrink-0 mt-0.5 ${item.status === 'skipped' ? 'text-text-muted/40' : 'text-text-muted'}`}
              />
            )}
            <div className="flex-1 min-w-0">
              <span
                className={`text-[12px] font-semibold ${
                  item.status === 'skipped' ? 'text-text-muted line-through' : 'text-text-main'
                }`}
              >
                {item.label}
                {item.status === 'skipped' && (
                  <span className="ml-2 text-[10px] font-semibold uppercase tracking-wide text-text-muted no-underline">
                    Skipped
                  </span>
                )}
              </span>
              <p className="text-[11px] text-text-muted mt-0.5 leading-relaxed">{item.detail}</p>
              <div className="flex items-center gap-3 mt-1 flex-wrap">
                {item.status !== 'done' && (
                  <button
                    type="button"
                    onClick={() => navigate(item.href)}
                    className="text-[11px] font-semibold text-primary hover:underline inline-flex items-center gap-1"
                  >
                    {item.actionLabel} <ArrowRight className="w-3 h-3" />
                  </button>
                )}
                {item.id === 'community' && DISCORD_INVITE_URL && (
                  <a
                    href={DISCORD_INVITE_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[11px] font-semibold text-primary hover:underline inline-flex items-center gap-1"
                  >
                    Join the Discord <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                {data.isOwner && item.counted && item.status !== 'done' && (
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => {
                      setBusyId(item.id);
                      skipMutation.mutate({ itemId: item.id, skipped: item.status !== 'skipped' });
                    }}
                    className="text-[11px] font-semibold text-text-muted hover:text-text-main disabled:opacity-50"
                  >
                    {busyId === item.id ? 'Saving…' : item.status === 'skipped' ? 'Undo skip' : 'Skip'}
                  </button>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>
      {skipMutation.isError && (
        <p className="text-[11px] text-rose-400 mt-2">That skip could not be saved — please try again.</p>
      )}
    </div>
  );
}
