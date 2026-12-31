/**
 * Platform-admin beta access management (Phase 3 Slice 3).
 *
 * Rendered in Settings only when GET /api/access/status reports
 * isPlatformAdmin; the server re-checks on every /admin/* call
 * (PLATFORM_ADMIN_USER_IDS allowlist, honest 403 otherwise), so hiding
 * this tab is convenience, not the security boundary.
 *
 * The raw access token is shown exactly once, in the create response.
 * It is never stored server-side (hash only) and cannot be recovered —
 * the UI says so next to the one-time copy control.
 */
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Copy, Check, Loader2, ShieldAlert } from '../shared/icons';
import { useToast } from '../ui/Toast';
import {
  accessFetch,
  daysLeftLabel,
  daysRemainingUntil,
  planLabel,
  type AccessAuditEvent,
  type AccessGrant,
  type AccessLinkRow,
} from '../../lib/accessApi';

const EXTEND_OPTIONS = [7, 14, 30];

function fmtDate(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export default function AdminAccessSettings() {
  const { toast } = useToast();
  const qc = useQueryClient();

  const [label, setLabel] = useState('');
  const [durationDays, setDurationDays] = useState(30);
  const [maxRedemptions, setMaxRedemptions] = useState(1);
  const [allowedEmail, setAllowedEmail] = useState('');
  const [createdUrl, setCreatedUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [extendDays, setExtendDays] = useState<Record<string, number>>({});
  const [extendReason, setExtendReason] = useState<Record<string, string>>({});

  const linksQuery = useQuery({
    queryKey: ['access', 'admin', 'links'],
    queryFn: async () => {
      const r = await accessFetch<{ links: AccessLinkRow[] }>('/api/access/admin/links');
      if (!r.ok) throw new Error(r.error || 'Could not load access links');
      return r.data?.links ?? [];
    },
  });
  const grantsQuery = useQuery({
    queryKey: ['access', 'admin', 'grants'],
    queryFn: async () => {
      const r = await accessFetch<{ grants: AccessGrant[] }>('/api/access/admin/grants');
      if (!r.ok) throw new Error(r.error || 'Could not load access grants');
      return r.data?.grants ?? [];
    },
  });
  const auditQuery = useQuery({
    queryKey: ['access', 'admin', 'audit'],
    queryFn: async () => {
      const r = await accessFetch<{ events: AccessAuditEvent[] }>('/api/access/admin/audit?limit=50');
      if (!r.ok) throw new Error(r.error || 'Could not load the audit trail');
      return r.data?.events ?? [];
    },
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['access', 'admin'] });
    qc.invalidateQueries({ queryKey: ['access', 'status'] });
  };

  const createLink = useMutation({
    mutationFn: async () => {
      const r = await accessFetch<{ link: AccessLinkRow; token: string; accessPath: string }>(
        '/api/access/admin/links',
        {
          method: 'POST',
          body: JSON.stringify({
            label: label.trim() || undefined,
            durationDays,
            maxRedemptions,
            allowedEmail: allowedEmail.trim() || undefined,
          }),
        },
      );
      if (!r.ok || !r.data) throw new Error(r.error || 'Could not create the access link');
      return r.data;
    },
    onSuccess: (data) => {
      setCreatedUrl(`${window.location.origin}${data.accessPath}`);
      setCopied(false);
      setLabel('');
      setAllowedEmail('');
      invalidate();
      toast('success', 'Access link created', 'Copy it now — it will not be shown again.');
    },
    onError: (err: any) => toast('error', 'Could not create link', err?.message),
  });

  const revokeLink = useMutation({
    mutationFn: async (id: string) => {
      const r = await accessFetch(`/api/access/admin/links/${id}/revoke`, { method: 'POST', body: JSON.stringify({}) });
      if (!r.ok) throw new Error(r.error || 'Could not revoke the link');
    },
    onSuccess: () => { invalidate(); toast('success', 'Access link revoked'); },
    onError: (err: any) => toast('error', 'Could not revoke link', err?.message),
  });

  const extendGrant = useMutation({
    mutationFn: async (grantId: string) => {
      const reason = (extendReason[grantId] ?? '').trim();
      if (!reason) throw new Error('An extension reason is required for the audit trail.');
      const r = await accessFetch(`/api/access/admin/grants/${grantId}/extend`, {
        method: 'POST',
        body: JSON.stringify({ days: extendDays[grantId] ?? 7, reason }),
      });
      if (!r.ok) throw new Error(r.error || 'Could not extend the grant');
    },
    onSuccess: (_d, grantId) => {
      setExtendReason((prev) => ({ ...prev, [grantId]: '' }));
      invalidate();
      toast('success', 'Beta access extended');
    },
    onError: (err: any) => toast('error', 'Could not extend grant', err?.message),
  });

  const revokeGrant = useMutation({
    mutationFn: async (grantId: string) => {
      const r = await accessFetch(`/api/access/admin/grants/${grantId}/revoke`, { method: 'POST', body: JSON.stringify({}) });
      if (!r.ok) throw new Error(r.error || 'Could not revoke the grant');
    },
    onSuccess: () => { invalidate(); toast('success', 'Beta access revoked'); },
    onError: (err: any) => toast('error', 'Could not revoke grant', err?.message),
  });

  const copyCreated = async () => {
    if (!createdUrl) return;
    try {
      await navigator.clipboard.writeText(createdUrl);
      setCopied(true);
    } catch {
      toast('error', 'Copy failed', 'Select the link text and copy it manually.');
    }
  };

  const inputCls = 'px-3 h-[var(--ds-control-h)] rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-body-lg leading-5 text-text-main w-full outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] disabled:opacity-45 disabled:cursor-not-allowed';
  const sectionCls = 'bg-surface border border-border rounded-[var(--radius-panel)] overflow-hidden';
  const headCls = 'px-6 py-4 border-b border-border bg-surface-hover/20';
  const thCls = 'px-3 py-2.5 font-semibold text-left first:pl-6 last:pr-6';
  const tdCls = 'px-3 py-2.5 first:pl-6 last:pr-6';

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-title font-semibold text-text-main mb-0.5">Beta Access (Admin)</h2>
        <p className="text-body text-text-muted">
          Create special access links that grant 30 days of Complete-level features with no card.
          Every create, redemption, extension, and revoke is written to the audit trail below.
        </p>
      </div>

      {/* Create link */}
      <div className={sectionCls}>
        <div className={headCls}><h3 className="text-body font-semibold text-text-main">Create access link</h3></div>
        <div className="p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block mb-1.5 text-caption font-medium text-text-muted">Label (who is this for?)</label>
              <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Acme Plumbing — beta" className={inputCls} maxLength={200} />
            </div>
            <div>
              <label className="block mb-1.5 text-caption font-medium text-text-muted">Restrict to email (optional)</label>
              <input value={allowedEmail} onChange={(e) => setAllowedEmail(e.target.value)} placeholder="owner@business.com" className={inputCls} />
            </div>
            <div>
              <label className="block mb-1.5 text-caption font-medium text-text-muted">Duration (days)</label>
              <input type="number" min={1} max={90} value={durationDays} onChange={(e) => setDurationDays(Number(e.target.value))} className={inputCls} />
            </div>
            <div>
              <label className="block mb-1.5 text-caption font-medium text-text-muted">Max redemptions</label>
              <input type="number" min={1} max={1000} value={maxRedemptions} onChange={(e) => setMaxRedemptions(Number(e.target.value))} className={inputCls} />
            </div>
          </div>
          <button
            onClick={() => createLink.mutate()}
            disabled={createLink.isPending}
            className="inline-flex items-center justify-center rounded-[var(--radius-control)] border border-transparent bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] font-semibold px-4 h-[var(--ds-control-h)] text-body disabled:opacity-50 flex items-center gap-2"
          >
            {createLink.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
            Create link
          </button>

          {createdUrl && (
            <div className="rounded-[var(--radius-control)] border border-transparent bg-[var(--ds-warning-bg)] p-4">
              <p className="text-body font-semibold text-text-main flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-[var(--ds-warning)]" /> Copy this link now — it will not be shown again
              </p>
              <p className="text-caption text-text-muted mt-1">
                Only a hash of the token is stored, so this URL cannot be recovered later. If you lose it, revoke the link and create a new one.
              </p>
              <div className="flex items-center gap-2 mt-3">
                <input readOnly value={createdUrl} onFocus={(e) => e.target.select()} className={`${inputCls} font-mono text-caption`} />
                <button onClick={copyCreated} className="inline-flex items-center justify-center rounded-[var(--radius-control)] border border-transparent bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] font-semibold px-3 h-[var(--ds-control-h)] text-body shrink-0 flex items-center gap-1.5">
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
              <button onClick={() => setCreatedUrl(null)} className="text-caption font-semibold text-text-muted hover:text-text-main mt-2">
                I have copied it — hide
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Links table */}
      <div className={sectionCls}>
        <div className={headCls}><h3 className="text-body font-semibold text-text-main">Access links</h3></div>
        <div className="overflow-x-auto">
          <table className="w-full text-body">
            <thead className="text-text-muted text-caption uppercase tracking-[0.06em] border-b border-border">
              <tr>
                <th className={thCls}>Label</th><th className={thCls}>Level</th><th className={thCls}>Duration</th>
                <th className={thCls}>Redeemed</th><th className={thCls}>Status</th><th className={thCls}>Created</th><th className={thCls}></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {linksQuery.isLoading && <tr><td colSpan={7} className={`${tdCls} text-text-muted`}>Loading links…</td></tr>}
              {linksQuery.isError && <tr><td colSpan={7} className={`${tdCls} text-[var(--ds-danger)]`}>{(linksQuery.error as Error)?.message}</td></tr>}
              {!linksQuery.isLoading && (linksQuery.data ?? []).length === 0 && (
                <tr><td colSpan={7} className={`${tdCls} text-text-muted`}>No access links yet. Create the first one above.</td></tr>
              )}
              {(linksQuery.data ?? []).map((link) => (
                <tr key={link.id}>
                  <td className={tdCls}>
                    <div className="font-semibold text-text-main">{link.label || 'Unlabelled link'}</div>
                    {(link.allowedEmail || link.allowedDomain) && (
                      <div className="text-caption text-text-muted">Restricted to {link.allowedEmail || `@${link.allowedDomain}`}</div>
                    )}
                  </td>
                  <td className={tdCls}>{planLabel(link.featurePlan)}</td>
                  <td className={`${tdCls} tabular-nums`}>{link.durationDays} days</td>
                  <td className={`${tdCls} tabular-nums`}>{link.redemptionCount} / {link.maxRedemptions}</td>
                  <td className={`${tdCls} capitalize`}>{link.status}</td>
                  <td className={tdCls}>{fmtDate(link.createdAt)}</td>
                  <td className={`${tdCls} text-right`}>
                    {link.status !== 'revoked' && (
                      <button
                        onClick={() => revokeLink.mutate(link.id)}
                        disabled={revokeLink.isPending}
                        className="text-caption font-semibold text-[var(--ds-danger)] hover:opacity-80 disabled:opacity-50"
                      >
                        Revoke
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Grants table */}
      <div className={sectionCls}>
        <div className={headCls}><h3 className="text-body font-semibold text-text-main">Beta access grants</h3></div>
        <div className="overflow-x-auto">
          <table className="w-full text-body">
            <thead className="text-text-muted text-caption uppercase tracking-[0.06em] border-b border-border">
              <tr>
                <th className={thCls}>Workspace</th><th className={thCls}>Level</th><th className={thCls}>Status</th>
                <th className={thCls}>Ends</th><th className={thCls}>Extend</th><th className={thCls}></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {grantsQuery.isLoading && <tr><td colSpan={6} className={`${tdCls} text-text-muted`}>Loading grants…</td></tr>}
              {grantsQuery.isError && <tr><td colSpan={6} className={`${tdCls} text-[var(--ds-danger)]`}>{(grantsQuery.error as Error)?.message}</td></tr>}
              {!grantsQuery.isLoading && (grantsQuery.data ?? []).length === 0 && (
                <tr><td colSpan={6} className={`${tdCls} text-text-muted`}>No grants yet — nobody has redeemed a link.</td></tr>
              )}
              {(grantsQuery.data ?? []).map((grant) => {
                const extendable = grant.status === 'active' || grant.status === 'expired';
                return (
                  <tr key={grant.id}>
                    <td className={`${tdCls} font-mono text-caption`}>{grant.workspaceId}</td>
                    <td className={tdCls}>{planLabel(grant.featurePlan)}</td>
                    <td className={`${tdCls} capitalize`}>
                      {grant.status}
                      {grant.status === 'active' && (
                        <span className="text-text-muted normal-case"> · {daysLeftLabel(daysRemainingUntil(grant.endsAt))}</span>
                      )}
                      {(grant.extendedDays ?? 0) > 0 && (
                        <span className="text-text-muted normal-case"> · +{grant.extendedDays}d extended</span>
                      )}
                    </td>
                    <td className={tdCls}>{fmtDate(grant.endsAt)}</td>
                    <td className={tdCls}>
                      {extendable ? (
                        <div className="flex items-center gap-1.5">
                          <select
                            value={extendDays[grant.id] ?? 7}
                            onChange={(e) => setExtendDays((prev) => ({ ...prev, [grant.id]: Number(e.target.value) }))}
                            className="px-2 h-[var(--ds-control-h)] rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-caption outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] disabled:opacity-45 disabled:cursor-not-allowed"
                            aria-label="Extension days"
                          >
                            {EXTEND_OPTIONS.map((d) => <option key={d} value={d}>+{d}d</option>)}
                          </select>
                          <input
                            value={extendReason[grant.id] ?? ''}
                            onChange={(e) => setExtendReason((prev) => ({ ...prev, [grant.id]: e.target.value }))}
                            placeholder="Reason (required)"
                            className="px-2 h-[var(--ds-control-h)] rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-caption w-[150px] outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] disabled:opacity-45 disabled:cursor-not-allowed"
                          />
                          <button
                            onClick={() => extendGrant.mutate(grant.id)}
                            disabled={extendGrant.isPending}
                            className="text-caption font-semibold text-text-main hover:opacity-80 disabled:opacity-50"
                          >
                            Extend
                          </button>
                        </div>
                      ) : (
                        <span className="text-text-muted">—</span>
                      )}
                    </td>
                    <td className={`${tdCls} text-right`}>
                      {extendable && (
                        <button
                          onClick={() => revokeGrant.mutate(grant.id)}
                          disabled={revokeGrant.isPending}
                          className="text-caption font-semibold text-[var(--ds-danger)] hover:opacity-80 disabled:opacity-50"
                        >
                          Revoke
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Audit trail */}
      <div className={sectionCls}>
        <div className={headCls}><h3 className="text-body font-semibold text-text-main">Audit trail</h3></div>
        <div className="divide-y divide-border/60">
          {auditQuery.isLoading && <p className="px-6 py-4 text-body ">Loading audit events…</p>}
          {auditQuery.isError && <p className="px-6 py-4 text-body text-[var(--ds-danger)]">{(auditQuery.error as Error)?.message}</p>}
          {!auditQuery.isLoading && (auditQuery.data ?? []).length === 0 && (
            <p className="px-6 py-4 text-body ">No audit events yet.</p>
          )}
          {(auditQuery.data ?? []).map((event) => (
            <div key={event.id} className="px-6 py-3 text-body flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <span className="font-semibold text-text-main">{event.eventType.replace(/_/g, ' ')}</span>
              <span className="text-text-muted text-caption">{new Date(event.createdAt).toLocaleString()}</span>
              {event.reason && <span className="text-text-muted">“{event.reason}”</span>}
              {event.workspaceId && <span className="font-mono text-caption text-text-muted">{event.workspaceId}</span>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
