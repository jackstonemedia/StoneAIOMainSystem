/**
 * Landing Pages list (Wave 1 item 1.1 / outline 02-17).
 * Lists the workspace's pages with real stats (views, submissions,
 * conversion — "—" at 0 views, never a fabricated %). Create flows from
 * a starter template; publish / unpublish / duplicate / delete are real
 * mutations. The editor itself is Slice 2 (LandingPageBuilder).
 */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { landingPagesApi, publicPageUrl, type LandingPage } from '../../lib/api/landingPages';
import { useToast } from '../../components/ui/Toast';
import { PageFrame } from '../../components/shared/PageFrame';
import { Button } from '../../components/shared/Button';
import { EmptyState } from '../../components/shared/panels';
import { ConfirmDelete } from '../../components/ui/ConfirmDelete';
import { Plus, Eye, Copy, Trash2, ExternalLink, Loader2 } from '../../components/shared/icons';

function conversionLabel(page: LandingPage): string {
  if (page.stats.conversion === null) return '—';
  return `${page.stats.conversion}%`;
}

export default function LandingPagesList() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [newTemplate, setNewTemplate] = useState('lead-capture');
  const [deleteTarget, setDeleteTarget] = useState<LandingPage | null>(null);

  const { data: pages = [], isLoading, error } = useQuery({
    queryKey: ['landing-pages'],
    queryFn: landingPagesApi.list,
  });
  const { data: templates = [] } = useQuery({
    queryKey: ['landing-pages', 'templates'],
    queryFn: landingPagesApi.templates,
  });

  const invalidate = () => qc.invalidateQueries({ queryKey: ['landing-pages'] });

  const createMutation = useMutation({
    mutationFn: (input: { name: string; templateId: string }) => landingPagesApi.create(input),
    onSuccess: (page) => {
      invalidate();
      setShowCreate(false);
      setNewName('');
      toast('success', 'Page created', `"${page.name}" is ready to edit.`);
      navigate(`/email-marketing/landing-pages/${page.id}`);
    },
    onError: (e: unknown) =>
      toast('error', 'Could not create page', e instanceof Error ? e.message : 'Unknown error'),
  });

  const publishMutation = useMutation({
    mutationFn: (id: string) => landingPagesApi.publish(id),
    onSuccess: (page) => {
      invalidate();
      toast('success', 'Page published', `"${page.name}" is live at ${publicPageUrl(page.slug)}.`);
    },
    onError: (e: unknown) =>
      toast('error', 'Could not publish', e instanceof Error ? e.message : 'Unknown error'),
  });

  const unpublishMutation = useMutation({
    mutationFn: (id: string) => landingPagesApi.unpublish(id),
    onSuccess: () => {
      invalidate();
      toast('success', 'Page unpublished', 'The public URL no longer serves the page.');
    },
    onError: (e: unknown) =>
      toast('error', 'Could not unpublish', e instanceof Error ? e.message : 'Unknown error'),
  });

  const duplicateMutation = useMutation({
    mutationFn: (id: string) => landingPagesApi.duplicate(id),
    onSuccess: (page) => {
      invalidate();
      toast('success', 'Page duplicated', `"${page.name}" is a draft.`);
    },
    onError: (e: unknown) =>
      toast('error', 'Could not duplicate', e instanceof Error ? e.message : 'Unknown error'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => landingPagesApi.remove(id),
    onSuccess: () => {
      invalidate();
      setDeleteTarget(null);
      toast('success', 'Page deleted', 'The page, its views, and its form responses are gone.');
    },
    onError: (e: unknown) =>
      toast('error', 'Could not delete', e instanceof Error ? e.message : 'Unknown error'),
  });

  return (
    <PageFrame
      title="Landing pages"
      count={`${pages.length} ${pages.length === 1 ? 'page' : 'pages'}`}
      mainAction={<Button variant="primary" icon={<Plus className="w-4 h-4" aria-hidden />} onClick={() => setShowCreate(true)}>New page</Button>}
    >

      <div className="flex-1 overflow-auto min-h-0 p-4">
        {isLoading ? (
          <div className="flex items-center gap-2 text-text-muted">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading pages…
          </div>
        ) : error ? (
          <div className="text-[var(--ds-danger)]">
            Could not load landing pages: {error instanceof Error ? error.message : 'Unknown error'}
          </div>
        ) : pages.length === 0 ? (
          <EmptyState title="No landing pages yet" description="Build a page from a template, publish it, and collect leads at a public URL." action={<Button variant="primary" icon={<Plus className="w-4 h-4" aria-hidden />} onClick={() => setShowCreate(true)}>Create your first page</Button>} />
        ) : (
          <table className="w-full text-left">
            <thead>
              <tr className="bg-[var(--ds-app)]">
                <th className="px-3 py-2.5 text-caption leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap text-[var(--sidebar-text-muted)] first:pl-4">Page</th>
                <th className="px-3 py-2.5 text-caption leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap text-[var(--sidebar-text-muted)] first:pl-4">Status</th>
                <th className="px-3 py-2.5 text-caption leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap text-[var(--sidebar-text-muted)] text-right last:pr-4">Views</th>
                <th className="px-3 py-2.5 text-caption leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap text-[var(--sidebar-text-muted)] text-right last:pr-4">Submissions</th>
                <th className="px-3 py-2.5 text-caption leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap text-[var(--sidebar-text-muted)] text-right last:pr-4">Conversion</th>
                <th className="px-3 py-2.5 text-caption leading-[16px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap text-[var(--sidebar-text-muted)] text-right last:pr-4">Actions</th>
              </tr>
            </thead>
            <tbody>
              {pages.map((page) => (
                <tr key={page.id} className="border-b border-[color-mix(in_srgb,var(--border)_55%,transparent)] text-body transition-colors duration-100 hover:bg-[var(--surface-hover)]">
                  <td className="px-3 py-2.5 align-middle first:pl-4">
                    <button
                      className="font-medium hover:underline text-left"
                      onClick={() => navigate(`/email-marketing/landing-pages/${page.id}`)}
                    >
                      {page.name}
                    </button>
                    <div className="text-caption text-text-muted">/{page.slug}</div>
                  </td>
                  <td className="px-3 py-2.5 align-middle first:pl-4">
                    {page.status === 'published' ? (
                      <span className="text-[var(--ds-success)]">Published</span>
                    ) : (
                      <span className="text-text-muted">Draft</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 align-middle text-right tabular-nums">{page.stats.views}</td>
                  <td className="px-3 py-2.5 align-middle text-right tabular-nums">{page.stats.submissions}</td>
                  <td className="px-3 py-2.5 align-middle text-right tabular-nums">{conversionLabel(page)}</td>
                  <td className="px-3 py-2.5 align-middle first:pl-4">
                    <div className="flex items-center justify-end gap-1">
                      {page.status === 'published' ? (
                        <>
                          <a
                            className="inline-flex items-center justify-center w-[var(--ds-control-h)] h-[var(--ds-control-h)] rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] transition-colors duration-100"
                            href={publicPageUrl(page.slug)}
                            target="_blank"
                            rel="noreferrer"
                            title="View live page"
                          >
                            <ExternalLink className="w-4 h-4" />
                          </a>
                          <button
                            className="inline-flex items-center justify-center w-[var(--ds-control-h)] h-[var(--ds-control-h)] rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] transition-colors duration-100"
                            title="Unpublish"
                            onClick={() => unpublishMutation.mutate(page.id)}
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                        </>
                      ) : (
                        <Button onClick={() => publishMutation.mutate(page.id)}>Publish</Button>
                      )}
                      <button
                        className="inline-flex items-center justify-center w-[var(--ds-control-h)] h-[var(--ds-control-h)] rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] transition-colors duration-100"
                        title="Duplicate"
                        onClick={() => duplicateMutation.mutate(page.id)}
                      >
                        <Copy className="w-4 h-4" />
                      </button>
                      <button
                        className="inline-flex items-center justify-center w-[var(--ds-control-h)] h-[var(--ds-control-h)] rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] transition-colors duration-100"
                        title="Delete"
                        onClick={() => setDeleteTarget(page)}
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
            <h2 className="text-body-lg font-semibold text-text-main">New landing page</h2>
            <label className="block text-caption font-medium text-[var(--text-muted)] mb-1.5">Page name</label>
            <input
              className="w-full h-[var(--ds-control-h)] px-3 rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-[var(--ds-text)] text-body-lg leading-5 placeholder:text-[var(--ds-text-muted)] outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)]"
              placeholder="e.g. Free Guide"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              autoFocus
            />
            <label className="block text-caption font-medium text-[var(--text-muted)] mb-1.5">Start from a template</label>
            <select
              className="w-full h-[var(--ds-control-h)] px-3 rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-[var(--ds-text)] text-body-lg leading-5 placeholder:text-[var(--ds-text-muted)] outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)]"
              value={newTemplate}
              onChange={(e) => setNewTemplate(e.target.value)}
            >
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} — {t.description}
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2">
              <Button onClick={() => setShowCreate(false)}>Cancel</Button>
              <Button variant="primary"
                disabled={!newName.trim() || createMutation.isPending}
                onClick={() => createMutation.mutate({ name: newName.trim(), templateId: newTemplate })}
              >
                {createMutation.isPending ? 'Creating…' : 'Create page'}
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
          title="Delete landing page?"
          message={`"${deleteTarget.name}" and its views and form responses will be permanently deleted. A published page's public URL will stop working.`}
        />
      )}
    </PageFrame>
  );
}
