import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { channelConnectionsApi } from '../../../lib/api/conversations';
import { queryKeys } from '../../../lib/queryKeys';
import {
  Mail, Plus, Loader2, CheckCircle2, AlertCircle,
  RefreshCw, Trash2, ChevronDown, ChevronUp,
} from '../../../components/shared/icons';
import type { ChannelConnection } from '../../../types/conversation';
import { useToast } from '../../../components/ui/Toast';
import { useConnectGmail } from '../../../hooks/useConnectGmail';

// ── Gmail section ─────────────────────────────────────────────────────────────
function GmailSection({ connections, onDisconnect, onReconnect }: {
  connections: ChannelConnection[];
  onDisconnect: (id: string) => void;
  onReconnect: (id: string) => void;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const qc = useQueryClient();
  const { toast } = useToast();
  const { connectGmail, connectingGmail } = useConnectGmail();

  // Channel toggles must never fail silently (Phase 2 Slice 5): a
  // failed save toasts and refetches so the toggle snaps back to truth.
  const sync = useMutation({
    mutationFn: (id: string) => channelConnectionsApi.syncGmail(id),
    onSuccess: (r) => {
      toast('success', r.syncing
        ? 'Gmail is already syncing — new mail keeps arriving, and the import continues automatically'
        : r.moreAvailable
          ? `Gmail synced — ${r.imported} imported. More mail from the last 90 days is available; Sync now imports the next batch (up to 2,000 at a time), or it continues automatically`
          : r.imported > 0 ? `Gmail synced — ${r.imported} email${r.imported === 1 ? '' : 's'} imported` : 'Gmail synced — no new email to import');
      qc.invalidateQueries({ queryKey: queryKeys.conversations.channelConnections() });
    },
    onError: (err: any) => {
      toast('error', err?.response?.data?.error || err?.message || 'Gmail sync failed');
      qc.invalidateQueries({ queryKey: queryKeys.conversations.channelConnections() });
    },
  });

  const update = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<ChannelConnection> }) =>
      channelConnectionsApi.update(id, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.conversations.channelConnections() }),
    onError: (err: any) => {
      toast('error', err?.response?.data?.error || err?.message || 'Failed to save channel settings');
      qc.invalidateQueries({ queryKey: queryKeys.conversations.channelConnections() });
    },
  });

  if (connections.length === 0) {
    return (
      <div className="text-center p-8 bg-surface border border-border rounded-[12px] border-dashed">
        <Mail className="w-8 h-8 text-text-muted mx-auto mb-3" />
        <p className="text-[14px] font-semibold text-text-main mb-1">No Gmail accounts connected</p>
        <p className="text-[13px] text-text-muted mb-4">Connect a Gmail account to send and receive emails in Conversations.</p>
        <button
          onClick={connectGmail}
          disabled={connectingGmail}
          className="inline-flex items-center gap-2 px-4 btn-primary h-8 rounded-full text-[13px] font-semibold transition-colors"
        >
          <Mail className="w-4 h-4" /> {connectingGmail ? 'Connecting…' : 'Connect Gmail'}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {connections.map(conn => {
        const isExpanded = expandedId === conn.id;
        const isHealthy = conn.isActive && conn.status !== 'expired';
        return (
          <div key={conn.id} className="bg-surface border border-border rounded-[12px] overflow-hidden">
            <div className="flex items-center justify-between p-4">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-surface-hover text-text-muted flex items-center justify-center">
                  <Mail className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-[13px] font-semibold text-text-main">{conn.email ?? conn.label ?? 'Gmail Account'}</p>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    {isHealthy
                      ? <><CheckCircle2 className="w-3 h-3 text-green" /><span className="text-[11px] text-green font-medium">Connected</span></>
                      : <><AlertCircle className="w-3 h-3 text-red" /><span className="text-[11px] text-red font-medium">Expired</span></>}
                    {conn.provider === 'gmail' && (
                      <span className="text-[11px] text-text-muted">
                        {conn.gmailSyncStatus === 'syncing' || sync.isPending
                          ? '· Syncing your inbox (last 90 days, up to 2,000 per sync)…'
                          : conn.gmailSyncStatus === 'error'
                            ? `· Sync failed${conn.gmailSyncError ? `: ${conn.gmailSyncError}` : ''} — Sync now retries`
                            : conn.gmailBackfillMoreAvailable
                              ? `· ${conn.gmailBackfillImported ?? 0} imported — more mail from the last 90 days available, Sync now imports the next batch`
                              : conn.gmailBackfillCompletedAt
                                ? `· ${conn.gmailBackfillImported ?? 0} imported from the last 90 days${conn.lastPolledAt ? ` · last synced ${new Date(conn.lastPolledAt).toLocaleString()}` : ''}`
                                : '· Inbox sync pending — imports the last 90 days automatically'}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {conn.provider === 'gmail' && isHealthy && (
                  <button
                    onClick={() => sync.mutate(conn.id)}
                    disabled={sync.isPending}
                    className="flex items-center gap-1.5 px-3 h-8 rounded-full text-[12px] font-semibold border border-border text-text-main hover:bg-surface-hover transition-colors disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${sync.isPending ? 'animate-spin' : ''}`} /> {sync.isPending ? 'Syncing…' : 'Sync now'}
                  </button>
                )}
                {!isHealthy && (
                  <button
                    onClick={() => onReconnect(conn.id)}
                    className="flex items-center gap-1.5 px-3 btn-primary h-8 rounded-full text-[12px] font-semibold transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Reconnect
                  </button>
                )}
                <button
                  onClick={() => setExpandedId(isExpanded ? null : conn.id)}
                  className="p-1.5 text-text-muted hover:text-text-main transition-colors"
                >
                  {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
                <button
                  onClick={() => onDisconnect(conn.id)}
                  className="p-1.5 text-text-muted hover:text-red transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {isExpanded && (
              <div className="border-t border-border p-4 space-y-3 bg-bg">
                {/* All-mail (default on since 2026-12-31): all Gmail inbox
                    mail comes through unless the toggle below is turned
                    off for this account, which restores the old filters.
                    The filtered count is historical. */}
                <div className="rounded-lg bg-surface-hover px-3 py-2.5">
                  <p className="text-[12px] font-semibold text-text-main">Incoming email</p>
                  <p className="text-[11px] text-text-muted mt-0.5">
                    {conn.allowColdInbound === false
                      ? "Filtering is on for this account: only email from people you've emailed first arrives, and promotions, social, and automated mail are excluded."
                      : 'All mail from your Gmail inbox comes through, including new senders, promotions, and automated mail. Spam and trash stay out.'}
                  </p>
                  {(conn.filteredColdCount ?? 0) > 0 && (
                    <p className="text-[11px] text-text-muted mt-1">
                      {conn.filteredColdCount} message{conn.filteredColdCount === 1 ? '' : 's'} filtered before
                      {conn.lastFilteredColdAt ? ` · last ${new Date(conn.lastFilteredColdAt).toLocaleString()}` : ''}
                    </p>
                  )}
                </div>
                {[
                  { key: 'autoReply', label: 'Auto-reply when away', desc: 'Send auto-reply when no one is available' },
                  { key: 'archiveOnReply', label: 'Archive on reply', desc: 'Auto-archive conversations after you reply' },
                  { key: 'allowColdInbound', label: 'Receive email from new senders', desc: 'On by default: all Gmail inbox mail comes through. Turn off to filter new senders, promotions, and automated mail' },
                ].map(opt => (
                  <div key={opt.key} className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-[13px] font-semibold text-text-main">{opt.label}</p>
                      <p className="text-[11px] text-text-muted mt-0.5">{opt.desc}</p>
                    </div>
                    <button
                      onClick={() => update.mutate({ id: conn.id, data: { [opt.key]: !(conn as any)[opt.key] } })}
                      className={`relative w-9 h-5 rounded-full transition-colors shrink-0 mt-0.5 ${
                        (conn as any)[opt.key] ? 'bg-text-main' : 'bg-surface-hover border border-border'
                      }`}
                    >
                      <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full shadow transition-transform ${(conn as any)[opt.key] ? 'translate-x-4 bg-bg' : 'translate-x-0 bg-text-muted'}`} />
                    </button>
                  </div>
                ))}

                {conn.autoReply && (
                  <div>
                    <label className="block text-[11px] font-semibold text-text-muted mb-1">Auto-reply message</label>
                    <textarea
                      defaultValue={conn.autoReplyText ?? ''}
                      onBlur={e => update.mutate({ id: conn.id, data: { autoReplyText: e.target.value } })}
                      rows={2}
                      className="input-luxury resize-none"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-text-muted mb-1">Signature</label>
                  <textarea
                    defaultValue={conn.signature ?? ''}
                    onBlur={e => update.mutate({ id: conn.id, data: { signature: e.target.value } })}
                    rows={3}
                    placeholder="Your email signature…"
                    className="input-luxury resize-none"
                  />
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function ConversationsChannelsSettings() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { connectGmail, connectingGmail } = useConnectGmail();
  const { data: connections = [], isLoading } = useQuery({
    queryKey: queryKeys.conversations.channelConnections(),
    queryFn: channelConnectionsApi.list,
  });

  const disconnect = useMutation({
    mutationFn: (id: string) => channelConnectionsApi.disconnect(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.conversations.channelConnections() }),
    onError: (err: any) => toast('error', err?.response?.data?.error || err?.message || 'Failed to disconnect channel'),
  });

  const gmailConns = connections.filter(c => c.provider === 'gmail' || c.provider === 'outlook');

  if (isLoading) return <div className="flex justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-text-muted" /></div>;

  return (
    <div className="max-w-3xl space-y-10">
      {/* Gmail */}
      <section>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-[16px] font-bold text-text-main">Email — Gmail</h2>
            <p className="text-[13px] text-text-muted mt-0.5">Connected Gmail and Outlook mailboxes.</p>
          </div>
          <button
            onClick={connectGmail}
            disabled={connectingGmail}
            className="flex items-center gap-2 px-4 btn-primary h-8 rounded-full text-[13px] font-semibold transition-colors"
          >
            <Plus className="w-4 h-4" /> {connectingGmail ? 'Connecting…' : 'Connect Gmail'}
          </button>
        </div>
        <GmailSection
          connections={gmailConns}
          onDisconnect={id => { if (confirm('Disconnect this mailbox?')) disconnect.mutate(id); }}
          onReconnect={() => { void connectGmail(); }}
        />
      </section>

    </div>
  );
}
