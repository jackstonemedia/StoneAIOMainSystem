/**
 * Funnels list (Wave 1 item 1.2 / outline 02-18).
 * Lists the workspace's funnels with real totals (views, submissions,
 * conversion — "—" at 0 views, never a fabricated %). Create is name-only
 * in v1 (no funnel templates); steps are added in the builder (Slice 2).
 * Publish / unpublish / duplicate / delete are real mutations.
 */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { funnelsApi, publicFunnelUrl, type Funnel } from '../../lib/api/funnels';
import { useToast } from '../../components/ui/Toast';
import { PageFrame } from '../../components/shared/PageFrame';
import { Button } from '../../components/shared/Button';
import { EmptyState } from '../../components/shared/panels';
import { ConfirmDelete } from '../../components/ui/ConfirmDelete';
import { Plus, Eye, Copy, Trash2, ExternalLink, Loader2 } from '../../components/shared/icons';

function conversionLabel(funnel: Funnel): string {
  if (funnel.totals.conversion === null) return '—';
  return `${funnel.totals.conversion}%`;
}

export default function FunnelsList() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Funnel | null>(null);

  const { data: funnels = [], isLoading, error } = useQuery({
    queryKey: ['funnels'],
    queryFn: funnelsApi.list,
  });

  const invalidate = () => qc.invalidateQueries({ queryKey: ['funnels'] });

  const createMutation = useMutation({
    mutationFn: (input: { name: string }) => funnelsApi.create(input),
    onSuccess: (funnel) => {
      invalidate();
      setShowCreate(false);
      setNewName('');
      toast('success', 'Funnel created', `"${funnel.name}" is ready — add steps to it.`);
      navigate(`/email-marketing/funnels/${funnel.id}`);
    },
    onError: (e: unknown) =>
      toast('error', 'Could not create funnel', e instanceof Error ? e.message : 'Unknown error'),
  });

  const publishMutation = useMutation({
    mutationFn: (id: string) => funnelsApi.publish(id),
    onSuccess: (funnel) => {
      invalidate();
      toast('success', 'Funnel published', `"${funnel.name}" is live at ${publicFunnelUrl(funnel.slug, 1)}.`);
    },
    onError: (e: unknown) =>
      toast('error', 'Could not publish', e instanceof Error ? e.message : 'Unknown error'),
  });

  const unpublishMutation = useMutation({
    mutationFn: (id: string) => funnelsApi.unpublish(id),
    onSuccess: () => {
      invalidate();
      toast('success', 'Funnel unpublished', 'The public step URLs no longer serve the funnel.');
    },
    onError: (e: unknown) =>
      toast('error', 'Could not unpublish', e instanceof Error ? e.message : 'Unknown error'),
  });

  const duplicateMutation = useMutation({
    mutationFn: (id: string) => funnelsApi.duplicate(id),
    onSuccess: (page) => {
      invalidate();
      toast('success', 'Funnel duplicated', `"${page.name}" is a draft.`);
    },
    onError: (e: unknown) =>
      toast('error', 'Could not duplicate', e instanceof Error ? e.message : 'Unknown error'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => funnelsApi.remove(id),
    onSuccess: () => {
      invalidate();
      setDeleteTarget(null);
      toast('success', 'Funnel deleted', 'The funnel, its steps, and its step views are gone.');
    },
    onError: (e: unknown) =>
      toast('error', 'Could not delete', e instanceof Error ? e.message : 'Unknown error'),
  });

  return (
    <PageFrame
      title="Funnels"
      count={`${funnels.length} ${funnels.length === 1 ? 'funnel' : 'funnels'}`}
      mainAction={<Button variant="primary" icon={<Plus className="w-4 h-4" aria-hidden />} onClick={() => setShowCreate(true)}>New funnel</Button>}
    >

      <div className="flex-1 overflow-auto min-h-0 p-4">
        {isLoading ? (
          <div className="flex items-center gap-2 text-text-muted">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading funnels…
          </div>
        ) : error ? (
          <div className="text-[var(--ds-danger)]">
            Could not load funnels: {error instanceof Error ? error.message : 'Unknown error'}
          </div>
        ) : funnels.length === 0 ? (
          <EmptyState title="No funnels yet" description="Chain landing pages into steps — opt-in, sales page, offer, thank-you — and watch contacts move through them." action={<Button variant="primary" icon={<Plus className="w-4 h-4" aria-hidden />} onClick={() => setShowCreate(true)}>Create your first funnel</Button>} />
        ) : (
          <table className="w-full text-left">
            <thead>
              <tr className="bg-[var(--ds-app)]">
                <th className="px-3 py-2.5 text-caption leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap text-[var(--sidebar-text-muted)] first:pl-4">Funnel</th>
                <th className="px-3 py-2.5 text-caption leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap text-[var(--sidebar-text-muted)] first:pl-4">Status</th>
                <th className="px-3 py-2.5 text-caption leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap text-[var(--sidebar-text-muted)] text-right last:pr-4">Steps</th>
                <th className="px-3 py-2.5 text-caption leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap text-[var(--sidebar-text-muted)] text-right last:pr-4">Views</th>
                <th className="px-3 py-2.5 text-caption leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap text-[var(--sidebar-text-muted)] text-right last:pr-4">Submissions</th>
                <th className="px-3 py-2.5 text-caption leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap text-[var(--sidebar-text-muted)] text-right last:pr-4">Conversion</th>
                <th className="px-3 py-2.5 text-caption leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap text-[var(--sidebar-text-muted)] text-right last:pr-4">Actions</th>
              </tr>
            </thead>
            <tbody>
              {funnels.map((funnel) => (
                <tr key={funnel.id} className="border-b border-[color-mix(in_srgb,var(--border)_55%,transparent)] text-body transition-colors duration-100 hover:bg-[var(--surface-hover)]">
                  <td className="px-3 py-2.5 align-middle first:pl-4">
                    <button
                      className="font-medium hover:underline text-left"
                      onClick={() => navigate(`/email-marketing/funnels/${funnel.id}`)}
                    >
                      {funnel.name}
                    </button>
                    <div className="text-caption text-text-muted">/{funnel.slug}</div>
                  </td>
                  <td className="px-3 py-2.5 align-middle first:pl-4">
                    {funnel.status === 'published' ? (
                      <span className="text-[var(--ds-success)]">Published</span>
                    ) : (
                      <span className="text-text-muted">Draft</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 align-middle text-right tabular-nums">{funnel.steps.length}</td>
                  <td className="px-3 py-2.5 align-middle text-right tabular-nums">{funnel.totals.views}</td>
                  <td className="px-3 py-2.5 align-middle text-right tabular-nums">{funnel.totals.submissions}</td>
                  <td className="px-3 py-2.5 align-middle text-right tabular-nums">{conversionLabel(funnel)}</td>
                  <td className="px-3 py-2.5 align-middle first:pl-4">
                    <div className="flex items-center justify-end gap-1">
                      {funnel.status === 'published' ? (
                        <>
                          <a
                            className="inline-flex items-center justify-center w-[var(--ds-control-h)] h-[var(--ds-control-h)] rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] transition-colors duration-100"
                            href={publicFunnelUrl(funnel.slug, 1)}
                            target="_blank"
                            rel="noreferrer"
                            title="View live funnel"
                          >
                            <ExternalLink className="w-4 h-4" />
                          </a>
                          <button
                            className="inline-flex items-center justify-center w-[var(--ds-control-h)] h-[var(--ds-control-h)] rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] transition-colors duration-100"
                            title="Unpublish"
                            onClick={() => unpublishMutation.mutate(funnel.id)}
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                        </>
                      ) : (
                        <Button onClick={() => publishMutation.mutate(funnel.id)}>Publish</Button>
                      )}
                      <button
                        className="inline-flex items-center justify-center w-[var(--ds-control-h)] h-[var(--ds-control-h)] rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] transition-colors duration-100"
                        title="Duplicate"
                        onClick={() => duplicateMutation.mutate(funnel.id)}
                      >
                        <Copy className="w-4 h-4" />
                      </button>
                      <button
                        className="inline-flex items-center justify-center w-[var(--ds-control-h)] h-[var(--ds-control-h)] rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] transition-colors duration-100"
                        title="Delete"
                        onClick={() => setDeleteTarget(funnel)}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--ds-overlay)] p-4">
          <div className="bg-surface border border-[var(--border)] rounded-[var(--radius-modal)] p-4 w-full max-w-md space-y-4">
            <h2 className="text-body-lg font-semibold text-text-main">New funnel</h2>
            <label className="block text-caption font-medium text-[var(--text-muted)] mb-1.5">Funnel name</label>
            <input
              className="w-full h-[var(--ds-control-h)] px-3 rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-[var(--ds-text)] text-body-lg leading-5 placeholder:text-[var(--ds-text-muted)] outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)]"
              placeholder="e.g. Free Guide Funnel"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              autoFocus
            />
            <p className="text-caption text-text-muted mb-4">
              A funnel needs at least 2 steps to publish. Add them in the builder, each one linking a landing page.
            </p>
            <div className="flex justify-end gap-2">
              <Button onClick={() => setShowCreate(false)}>Cancel</Button>
              <Button variant="primary"
                disabled={!newName.trim() || createMutation.isPending}
                onClick={() => createMutation.mutate({ name: newName.trim() })}
              >
                {createMutation.isPending ? 'Creating…' : 'Create funnel'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <ConfirmDelete
          isOpen
          onClose={() => setDeleteTarget(null)}
          onConfirm={() => deleteMutation.mutate(deleteTarget.id)}
          title="Delete funnel?"
          message={`"${deleteTarget.name}" and its steps and step views will be permanently deleted. A published funnel's public URLs will stop working.`}
        />
      )}
    </PageFrame>
  );
}
