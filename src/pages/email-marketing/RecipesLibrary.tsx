/**
 * Recipes library — Phase 2 Slice 2.
 *
 * Simple cards in the Automations area: what each recipe does, who it's
 * for, what it needs, and an activate flow that collects its config.
 * Installed recipes link to the canvas editor and can be paused/activated.
 * Preview renders the emails with sample data and sends nothing.
 */
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { apiClient, extractApiError } from '../../lib/apiClient';
import { crmApi } from '../../lib/api/crm';
import { useToast } from '../../components/ui/Toast';
import { Zap, Play, Pause, Eye, X, AlertCircle, CheckCircle2, Users } from 'lucide-react';

interface RecipeField {
  key: string; label: string; type: 'text' | 'url' | 'number' | 'stage';
  required?: boolean; placeholder?: string; help?: string; defaultValue?: string;
}
interface Recipe {
  key: string; name: string; who: string; what: string;
  prerequisites: string[]; configFields: RecipeField[]; stepsPreview: string[];
  internal: boolean;
  installed: { automationIds: string[]; status: string } | null;
}

const api = {
  getRecipes: () => apiClient.get('/email-marketing/recipes').then((r) => r.data),
  activate: (key: string, config: Record<string, string>) =>
    apiClient.post(`/email-marketing/recipes/${key}/activate`, { config }).then((r) => r.data),
  previewRecipe: (key: string, config: Record<string, string>) =>
    apiClient.post(`/email-marketing/recipes/${key}/preview`, { config }).then((r) => r.data),
  previewAutomation: (id: string) =>
    apiClient.get(`/email-marketing/automations/${id}/preview`).then((r) => r.data),
  sendTest: (id: string) =>
    apiClient.post(`/email-marketing/automations/${id}/send-test`).then((r) => r.data),
  setStatus: (id: string, status: string) =>
    apiClient.patch(`/email-marketing/automations/${id}`, { status }),
  getEnrollments: (id: string) =>
    apiClient.get(`/email-marketing/automations/${id}/enrollments`, { params: { pageSize: 100 } }).then((r) => r.data),
  bulkEnroll: (id: string, tag: string) =>
    apiClient.post(`/email-marketing/automations/${id}/enroll-bulk`, { tag }).then((r) => r.data),
  retryEnrollment: (automationId: string, enrollmentId: string) =>
    apiClient.post(`/email-marketing/automations/${automationId}/enrollments/${enrollmentId}/retry`).then((r) => r.data),
};

function Modal({ title, subtitle, onClose, children }: {
  title: string; subtitle?: string; onClose: () => void; children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-black/60" />
      <div
        className="relative w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-xl border border-border bg-surface shadow-2xl p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-semibold text-text-main">{title}</h3>
            {subtitle && <p className="text-[12px] text-text-muted mt-0.5">{subtitle}</p>}
          </div>
          <button onClick={onClose} className="p-1 text-text-muted hover:text-text-main rounded-[6px]" title="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function EmailPreviews({ previews }: { previews: { automationName: string; emails: { subject: string; body: string }[] }[] }) {
  return (
    <div className="mt-4 space-y-4">
      <p className="text-[12px] text-text-muted">Preview only — nothing was sent. Sample name “Alex” is used.</p>
      {previews.map((p) => (
        <div key={p.automationName} className="space-y-3">
          {previews.length > 1 && <p className="text-[13px] font-semibold text-text-main">{p.automationName}</p>}
          {p.emails.map((e, i) => (
            <div key={i} className="rounded-lg border border-border bg-surface-hover/50 p-3">
              <p className="text-[13px] font-semibold text-text-main">{e.subject}</p>
              <p className="mt-1.5 text-[13px] text-text-muted whitespace-pre-wrap">{e.body}</p>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export function RecipesLibrary() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [activateTarget, setActivateTarget] = useState<Recipe | null>(null);
  const [config, setConfig] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<{ title: string; previews: any[] } | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['email-marketing', 'recipes'],
    queryFn: api.getRecipes,
    staleTime: 15_000,
  });
  const { data: pipelines } = useQuery({
    queryKey: ['crm', 'pipelines'],
    queryFn: () => crmApi.getPipelines(),
    enabled: !!activateTarget?.configFields.some((f) => f.type === 'stage'),
  });
  const stageOptions = ((pipelines as any[]) || []).flatMap((p: any) =>
    (p.stages || []).map((s: any) => ({ id: s.id, label: `${p.name} / ${s.name}` })),
  );

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['email-marketing', 'recipes'] });
    qc.invalidateQueries({ queryKey: ['email-marketing', 'automations'] });
  };

  const activateMutation = useMutation({
    mutationFn: ({ key, cfg }: { key: string; cfg: Record<string, string> }) => api.activate(key, cfg),
    onSuccess: (result: any) => {
      invalidate();
      setActivateTarget(null);
      toast('success', result?.alreadyInstalled ? 'Recipe already on' : 'Recipe activated',
        result?.alreadyInstalled ? 'It was already installed — no duplicate was created.' : 'It is live now. You can edit every step in the canvas.');
    },
    onError: (err: any) => toast('error', 'Could not activate recipe', extractApiError(err)),
  });

  const statusMutation = useMutation({
    mutationFn: ({ ids, status }: { ids: string[]; status: string }) =>
      Promise.all(ids.map((id) => api.setStatus(id, status))),
    onSuccess: (_data, vars) => {
      invalidate();
      toast('success', vars.status === 'PAUSED' ? 'Recipe paused' : 'Recipe activated',
        vars.status === 'PAUSED'
          ? 'New contacts will not enter. People already inside are held where they are and continue when you re-activate.'
          : undefined);
    },
    onError: (err: any) => toast('error', 'Could not change status', extractApiError(err)),
  });

  const previewMutation = useMutation({
    mutationFn: async (recipe: Recipe) => {
      if (recipe.installed?.automationIds?.length) {
        const previews = await Promise.all(
          recipe.installed.automationIds.map(async (id) => {
            const p = await api.previewAutomation(id);
            return { automationName: p.automationName, emails: p.emails };
          }),
        );
        return { title: recipe.name, previews };
      }
      const p = await api.previewRecipe(recipe.key, {});
      return { title: recipe.name, previews: p.previews };
    },
    onSuccess: (result) => setPreview(result),
    onError: (err: any) => toast('error', 'Preview failed', extractApiError(err)),
  });

  const sendTestMutation = useMutation({
    mutationFn: (id: string) => api.sendTest(id),
    onSuccess: (result: any) => toast('success', 'Test sent to your inbox', `Sent to ${result.sentTo} with a [TEST] subject.`),
    onError: (err: any) => toast('error', 'Test send failed', extractApiError(err)),
  });

  if (isLoading) return null;
  if (error) {
    return (
      <div className="mx-6 mt-5 p-4 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 flex items-center gap-3 text-[13px] relative z-10">
        <AlertCircle className="w-5 h-5 shrink-0" />
        Failed to load recipes. {extractApiError(error)}
      </div>
    );
  }

  const recipes: Recipe[] = data?.recipes ?? [];
  const preflight = data?.preflight;

  return (
    <div className="px-6 pt-5 relative z-10">
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <h2 className="text-[15px] font-semibold text-text-main">Recipes</h2>
        <p className="text-[12px] text-text-muted">
          One-click follow-ups. Activate, preview the emails, edit any step in the canvas.
        </p>
      </div>

      {preflight && (!preflight.planOk || !preflight.mailboxOk) && (
        <div className="mt-3 p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-300 flex items-start gap-2.5 text-[13px]">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            {!preflight.planOk && <>Recipes need the {preflight.requiredPlan} plan. </>}
            {!preflight.mailboxOk && <>No sending mailbox is connected — connect Gmail in Settings → Email Outreach so recipe emails can send from your inbox.</>}
          </span>
        </div>
      )}

      <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {recipes.map((recipe) => (
          <div key={recipe.key} className="rounded-xl border border-border/60 bg-surface/60 p-4 flex flex-col">
            <div className="flex items-start justify-between gap-2">
              <p className="text-[14px] font-semibold text-text-main">{recipe.name}</p>
              {recipe.installed && (
                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border shrink-0 ${
                  recipe.installed.status === 'ACTIVE'
                    ? 'text-accent-green bg-accent-green/10 border-accent-green/30'
                    : 'text-text-muted bg-surface-hover border-border'
                }`}>
                  {recipe.installed.status === 'ACTIVE' ? <CheckCircle2 className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                  {recipe.installed.status === 'ACTIVE' ? 'On' : 'Paused'}
                </span>
              )}
            </div>
            <p className="mt-1 text-[12px] text-text-muted">{recipe.who}</p>
            <p className="mt-2 text-[13px] text-text-muted flex-1">{recipe.what}</p>
            <ul className="mt-2 space-y-1">
              {recipe.stepsPreview.map((step, i) => (
                <li key={i} className="text-[12px] text-text-muted flex gap-1.5">
                  <Zap className="w-3 h-3 mt-0.5 shrink-0 text-primary" /> {step}
                </li>
              ))}
            </ul>
            <div className="mt-3 flex items-center gap-2 flex-wrap">
              {!recipe.installed ? (
                <button
                  onClick={() => {
                    const defaults: Record<string, string> = {};
                    for (const f of recipe.configFields) if (f.defaultValue) defaults[f.key] = f.defaultValue;
                    setConfig(defaults);
                    setActivateTarget(recipe);
                  }}
                  className="flex items-center gap-1 px-2.5 py-1 bg-primary hover:bg-primary-hover text-white rounded-[6px] text-[11px] font-semibold transition-all shadow-sm"
                >
                  <Play className="w-3 h-3" /> Activate
                </button>
              ) : (
                <>
                  {recipe.installed.status === 'ACTIVE' ? (
                    <button
                      onClick={() => statusMutation.mutate({ ids: recipe.installed!.automationIds, status: 'PAUSED' })}
                      className="flex items-center gap-1 px-2.5 py-1 border border-border bg-surface-hover hover:bg-surface text-text-main rounded-[6px] text-[11px] font-semibold transition-all shadow-sm"
                    >
                      <Pause className="w-3 h-3 text-amber-400" /> Pause
                    </button>
                  ) : (
                    <button
                      onClick={() => statusMutation.mutate({ ids: recipe.installed!.automationIds, status: 'ACTIVE' })}
                      className="flex items-center gap-1 px-2.5 py-1 bg-primary hover:bg-primary-hover text-white rounded-[6px] text-[11px] font-semibold transition-all shadow-sm"
                    >
                      <Play className="w-3 h-3" /> Activate
                    </button>
                  )}
                  <button
                    onClick={() => navigate(`/email-marketing/automations/${recipe.installed!.automationIds[0]}`)}
                    className="px-2.5 py-1 border border-border bg-surface-hover hover:bg-surface text-text-main rounded-[6px] text-[11px] font-semibold transition-all shadow-sm"
                  >
                    Edit steps
                  </button>
                  <button
                    onClick={() => sendTestMutation.mutate(recipe.installed!.automationIds[0])}
                    disabled={sendTestMutation.isPending}
                    title="Sends the first email, labeled [TEST], to your own connected inbox"
                    className="px-2.5 py-1 border border-border bg-surface-hover hover:bg-surface text-text-main rounded-[6px] text-[11px] font-semibold transition-all shadow-sm disabled:opacity-50"
                  >
                    Send test to me
                  </button>
                </>
              )}
              <button
                onClick={() => previewMutation.mutate(recipe)}
                className="flex items-center gap-1 px-2.5 py-1 border border-border bg-surface-hover hover:bg-surface text-text-main rounded-[6px] text-[11px] font-semibold transition-all shadow-sm"
              >
                <Eye className="w-3 h-3" /> Preview emails
              </button>
            </div>
          </div>
        ))}
      </div>

      {activateTarget && (
        <Modal
          title={`Activate: ${activateTarget.name}`}
          subtitle="It goes live as soon as you activate. You can edit every step afterwards."
          onClose={() => setActivateTarget(null)}
        >
          <div className="mt-4 space-y-3">
            <div>
              <p className="text-[12px] font-semibold text-text-main">Before you start</p>
              <ul className="mt-1 space-y-0.5">
                {activateTarget.prerequisites.map((p, i) => (
                  <li key={i} className="text-[12px] text-text-muted">• {p}</li>
                ))}
              </ul>
            </div>
            {activateTarget.configFields.map((field) => (
              <label key={field.key} className="block">
                <span className="text-[12px] font-semibold text-text-main">
                  {field.label}{field.required ? ' *' : ''}
                </span>
                {field.type === 'stage' ? (
                  <select
                    value={config[field.key] ?? ''}
                    onChange={(e) => setConfig((c) => ({ ...c, [field.key]: e.target.value }))}
                    className="mt-1 w-full px-3 py-2 rounded-lg border border-border bg-surface-hover text-[13px] text-text-main outline-none focus:border-primary"
                  >
                    <option value="">Choose a stage…</option>
                    {stageOptions.map((s: any) => (
                      <option key={s.id} value={s.id}>{s.label}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    type={field.type === 'number' ? 'number' : 'text'}
                    value={config[field.key] ?? ''}
                    placeholder={field.placeholder}
                    onChange={(e) => setConfig((c) => ({ ...c, [field.key]: e.target.value }))}
                    className="mt-1 w-full px-3 py-2 rounded-lg border border-border bg-surface-hover text-[13px] text-text-main placeholder:text-text-muted outline-none focus:border-primary"
                  />
                )}
                {field.help && <span className="mt-1 block text-[12px] text-text-muted">{field.help}</span>}
              </label>
            ))}
            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={() => activateMutation.mutate({ key: activateTarget.key, cfg: config })}
                disabled={activateMutation.isPending}
                className="px-3 py-1.5 bg-primary hover:bg-primary-hover text-white rounded-[6px] text-[12px] font-semibold transition-all shadow-sm disabled:opacity-50"
              >
                {activateMutation.isPending ? 'Activating…' : 'Activate recipe'}
              </button>
              <button
                onClick={async () => {
                  try {
                    const p = await api.previewRecipe(activateTarget.key, config);
                    setPreview({ title: activateTarget.name, previews: p.previews });
                  } catch (err) {
                    toast('error', 'Preview failed', extractApiError(err));
                  }
                }}
                className="px-3 py-1.5 border border-border bg-surface-hover hover:bg-surface text-text-main rounded-[6px] text-[12px] font-semibold transition-all shadow-sm"
              >
                Preview emails first
              </button>
            </div>
          </div>
        </Modal>
      )}

      {preview && (
        <Modal title={`Preview: ${preview.title}`} onClose={() => setPreview(null)}>
          <EmailPreviews previews={preview.previews} />
        </Modal>
      )}
    </div>
  );
}

/** Enrollments for one automation: honest counts + per-person status/error. */
export function EnrollmentsModal({ automation, onClose }: { automation: any; onClose: () => void }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data, isLoading, error } = useQuery({
    queryKey: ['email-marketing', 'enrollments', automation.id],
    queryFn: () => api.getEnrollments(automation.id),
  });
  // Unified Slice B: retry a contact stopped on a step error. The failing
  // step re-runs; steps that already succeeded do not.
  const retryMutation = useMutation({
    mutationFn: (enrollmentId: string) => api.retryEnrollment(automation.id, enrollmentId),
    onSuccess: (result: any) => {
      qc.invalidateQueries({ queryKey: ['email-marketing', 'enrollments', automation.id] });
      qc.invalidateQueries({ queryKey: ['email-marketing', 'automations'] });
      if (result?.enrollment?.status === 'error') {
        toast('error', 'Retry stopped again', result.enrollment.lastError || 'The step failed again.');
      } else {
        toast('success', 'Retried', 'The contact picked up where they stopped.');
      }
    },
    onError: (err: any) => toast('error', 'Retry failed', extractApiError(err)),
  });
  return (
    <Modal
      title={`People in “${automation.name}”`}
      subtitle={automation.status === 'PAUSED'
        ? 'Paused: people inside are held where they are and continue when you re-activate.'
        : undefined}
      onClose={onClose}
    >
      <div className="mt-4">
        {isLoading && <p className="text-[13px] text-text-muted">Loading…</p>}
        {error && <p className="text-[13px] text-red-400">Failed to load enrollments. {extractApiError(error)}</p>}
        {data && (
          <>
            <p className="text-[12px] text-text-muted">
              {data.counts.active} active · {data.counts.waiting} waiting · {data.counts.completed} completed ·{' '}
              {data.counts.exited} exited · {data.counts.errored} stopped on an error
            </p>
            <div className="mt-3 space-y-2 max-h-[50vh] overflow-y-auto">
              {data.enrollments.length === 0 && (
                <p className="text-[13px] text-text-muted py-3 text-center">Nobody has entered this automation yet.</p>
              )}
              {data.enrollments.map((e: any) => (
                <div key={e.id} className="rounded-lg border border-border bg-surface-hover/50 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[13px] font-medium text-text-main">{e.contactName || e.contactEmail || e.contactId}</p>
                    <span className="text-[11px] font-semibold text-text-muted uppercase">{e.status}</span>
                  </div>
                  <p className="text-[12px] text-text-muted">
                    Entered {new Date(e.enrolledAt).toLocaleString()}
                    {e.exitReason && <> · exited: {String(e.exitReason).toLowerCase().replace(/_/g, ' ')}</>}
                    {e.resumeAt && e.status === 'waiting' && <> · next step {new Date(e.resumeAt).toLocaleString()}</>}
                  </p>
                  {e.lastError && (
                    <div className="mt-1 flex items-start justify-between gap-2">
                      <p className="text-[12px] text-red-400 flex items-start gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" /> Stopped: {e.lastError}
                      </p>
                      {e.status === 'error' && (
                        <button
                          onClick={() => retryMutation.mutate(e.id)}
                          disabled={retryMutation.isPending}
                          className="shrink-0 px-2.5 py-1 rounded-lg border border-border text-[12px] font-semibold text-text-main hover:bg-surface disabled:opacity-50"
                          title="Re-run the step that failed. Steps that already succeeded will not run again."
                        >
                          {retryMutation.isPending ? 'Retrying…' : 'Retry'}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

/** Bulk enroll everyone with a tag (reactivation / review request). */
export function BulkEnrollModal({ automation, onClose }: { automation: any; onClose: () => void }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [tag, setTag] = useState('');
  const mutation = useMutation({
    mutationFn: () => api.bulkEnroll(automation.id, tag.trim()),
    onSuccess: (result: any) => {
      qc.invalidateQueries({ queryKey: ['email-marketing', 'automations'] });
      toast('success', `Enrolled ${result.enrolled} of ${result.attempted}`,
        result.capped
          ? `${result.totalMatched} contacts matched the tag; enrollment is capped at ${result.cap} at a time. Run it again for the rest.`
          : 'Anyone already in this automation was skipped.');
      onClose();
    },
    onError: (err: any) => toast('error', 'Bulk enroll failed', extractApiError(err)),
  });
  return (
    <Modal
      title={`Enroll by tag: “${automation.name}”`}
      subtitle="Everyone with the tag enters now (up to 200 at a time). People already inside are skipped."
      onClose={onClose}
    >
      <div className="mt-4 space-y-3">
        <label className="block">
          <span className="text-[12px] font-semibold text-text-main">Tag</span>
          <input
            autoFocus
            value={tag}
            onChange={(e) => setTag(e.target.value)}
            placeholder="e.g. past-customer"
            className="mt-1 w-full px-3 py-2 rounded-lg border border-border bg-surface-hover text-[13px] text-text-main placeholder:text-text-muted outline-none focus:border-primary"
          />
        </label>
        <button
          onClick={() => mutation.mutate()}
          disabled={!tag.trim() || mutation.isPending}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-primary hover:bg-primary-hover text-white rounded-[6px] text-[12px] font-semibold transition-all shadow-sm disabled:opacity-50"
        >
          <Users className="w-3.5 h-3.5" /> {mutation.isPending ? 'Enrolling…' : 'Enroll everyone with this tag'}
        </button>
      </div>
    </Modal>
  );
}
