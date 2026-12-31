/**
 * Feedback triage list in Settings (Phase 3 Slice 3).
 *
 * Backed by the Phase 2 feedback API (api/routes/feedback.routes.ts):
 * GET /api/feedback (workspace-scoped, ?status=&kind= filters) and
 * PATCH /api/feedback/:id {status|kind}. This is the current
 * workspace's feedback — the internal Stone AIO workspace is where
 * beta feedback gets triaged (dogfooding), items logged back from
 * Discord carry source 'discord'.
 */
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '../ui/Toast';
import { apiFetch } from '../../lib/apiClient';

interface FeedbackItem {
  id: string;
  kind: 'feedback' | 'bug' | 'support';
  body: string;
  pageUrl: string | null;
  status: 'open' | 'triaged' | 'done';
  source: 'in_app' | 'discord';
  createdAt: string;
}

const STATUS_FILTERS = [
  { id: '', label: 'All' },
  { id: 'open', label: 'Open' },
  { id: 'triaged', label: 'Triaged' },
  { id: 'done', label: 'Done' },
] as const;

const KIND_LABEL: Record<FeedbackItem['kind'], string> = {
  feedback: 'Feedback',
  bug: 'Bug',
  support: 'Support',
};

export default function FeedbackSettings() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<string>('');

  const { data: items = [], isLoading, isError, error, refetch } = useQuery<FeedbackItem[]>({
    queryKey: ['feedback', 'list', statusFilter],
    queryFn: async () => {
      const qs = statusFilter ? `?status=${encodeURIComponent(statusFilter)}&limit=100` : '?limit=100';
      const r = await apiFetch(`/api/feedback${qs}`);
      const d = await r.json().catch(() => null);
      return (d?.items ?? []) as FeedbackItem[];
    },
  });

  const setStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: FeedbackItem['status'] }) => {
      const r = await apiFetch(`/api/feedback/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      return r.json().catch(() => null);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['feedback', 'list'] });
      toast('success', 'Feedback updated');
    },
    onError: (err: any) => toast('error', 'Could not update feedback', err?.message),
  });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-title font-semibold text-text-main mb-0.5">Feedback</h2>
        <p className="text-body text-text-muted">
          Feedback, bug reports, and support notes submitted in this workspace. Triage them here —
          closing the loop with the person who sent it is what earns the next report.
        </p>
      </div>

      <div className="flex items-center gap-2">
        {STATUS_FILTERS.map((f) => (
          <button
            key={f.id || 'all'}
            onClick={() => setStatusFilter(f.id)}
            className={`inline-flex items-center justify-center px-3 h-[var(--ds-control-h)] rounded-[var(--radius-control)] text-body font-semibold border transition-colors ${
              statusFilter === f.id
                ? 'bg-[var(--ds-selected)] text-text-main border-transparent'
                : ' border-border  hover:text-text-main'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="bg-surface border border-border rounded-[var(--radius-panel)] overflow-hidden divide-y divide-border/60">
        {isLoading && <p className="px-6 py-6 text-body ">Loading feedback…</p>}
        {isError && (
          <div className="px-6 py-6">
            <p className="text-body text-[var(--ds-danger)]">{(error as Error)?.message || 'Could not load feedback.'}</p>
            <button onClick={() => refetch()} className="mt-2 text-caption font-semibold text-text-main hover:opacity-80">Retry</button>
          </div>
        )}
        {!isLoading && !isError && items.length === 0 && (
          <p className="px-6 py-6 text-body ">
            No {statusFilter ? `${statusFilter} ` : ''}feedback yet. Items submitted from the in-app feedback button land here.
          </p>
        )}
        {items.map((item) => (
          <div key={item.id} className="px-6 py-4">
            <div className="flex flex-wrap items-center gap-2 text-caption font-semibold">
              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[var(--ds-selected)] text-text-main border border-transparent capitalize">
                {KIND_LABEL[item.kind] ?? item.kind}
              </span>
              <span className="text-text-muted">{item.source === 'discord' ? 'From Discord' : 'In app'}</span>
              <span className="text-text-muted font-normal tabular-nums">{new Date(item.createdAt).toLocaleString()}</span>
              {item.pageUrl && <span className="text-text-muted font-mono font-normal">{item.pageUrl}</span>}
              <span className="flex-1" />
              <label className="flex items-center gap-1.5 text-text-muted font-normal">
                Status
                <select
                  value={item.status}
                  disabled={setStatus.isPending}
                  onChange={(e) => setStatus.mutate({ id: item.id, status: e.target.value as FeedbackItem['status'] })}
                  className="px-2 h-[var(--ds-control-h)] rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-caption text-text-main capitalize outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <option value="open">Open</option>
                  <option value="triaged">Triaged</option>
                  <option value="done">Done</option>
                </select>
              </label>
            </div>
            <p className="text-body text-text-main mt-2 whitespace-pre-wrap">{item.body}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
