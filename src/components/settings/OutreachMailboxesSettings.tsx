import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Mail, Shield, Plus, AlertCircle, CheckCircle2,
  RefreshCw, PauseCircle, PlayCircle, Unlink, Settings2,
  Info, Sparkles, Check, Globe
} from '../shared/icons';
import { channelConnectionsApi } from '../../lib/api/conversations';
import { apiClient } from '../../lib/apiClient';
import { useToast } from '../ui/Toast';
import { useConnectGmail } from '../../hooks/useConnectGmail';
import type { ChannelConnection } from '../../types/conversation';

export function OutreachMailboxesSettings() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { connectGmail, connectingGmail } = useConnectGmail();

  const [editingLimitId, setEditingLimitId] = useState<string | null>(null);
  const [editingLimitVal, setEditingLimitVal] = useState<number>(40);
  const [confirmDisconnectId, setConfirmDisconnectId] = useState<string | null>(null);

  // Queries
  const { data: connections = [], isLoading: loadingConns } = useQuery<ChannelConnection[]>({
    queryKey: ['channel-connections'],
    queryFn: () => channelConnectionsApi.list(),
  });

  const { data: capacityData, isLoading: loadingCapacity } = useQuery({
    queryKey: ['email-marketing', 'outreach-capacity'],
    queryFn: () => apiClient.get('/email-marketing/outreach/capacity').then(r => r.data),
  });

  // Filter email inboxes only (Gmail & Outlook)
  const mailboxes = connections.filter(
    c => c.provider === 'gmail'
  );

  // Mutations
  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<ChannelConnection> }) =>
      channelConnectionsApi.update(id, data),
    onSuccess: () => {
      toast('success', 'Mailbox settings updated');
      qc.invalidateQueries({ queryKey: ['channel-connections'] });
      qc.invalidateQueries({ queryKey: ['email-marketing', 'outreach-capacity'] });
      setEditingLimitId(null);
    },
    onError: (err: any) => {
      toast('error', err?.response?.data?.error || err?.message || 'Failed to update mailbox');
    },
  });

  const disconnectMutation = useMutation({
    mutationFn: (id: string) => channelConnectionsApi.disconnect(id),
    onSuccess: () => {
      toast('info', 'Mailbox disconnected');
      qc.invalidateQueries({ queryKey: ['channel-connections'] });
      qc.invalidateQueries({ queryKey: ['email-marketing', 'outreach-capacity'] });
      setConfirmDisconnectId(null);
    },
    onError: (err: any) => {
      toast('error', err?.response?.data?.error || err?.message || 'Failed to disconnect mailbox');
    },
  });

  const activeCount = capacityData?.activeMailboxes ?? mailboxes.filter(m => m.isActive && m.status !== 'PAUSED').length;
  const totalCapacity = capacityData?.totalDailyLimit ?? mailboxes.reduce((acc, m) => acc + (m.dailySendLimit || 40), 0);
  const sentToday = capacityData?.sentToday ?? mailboxes.reduce((acc, m) => acc + (m.sentTodayCount || 0), 0);
  const remainingToday = capacityData?.remainingToday ?? Math.max(0, totalCapacity - sentToday);
  const capacityPct = totalCapacity > 0 ? Math.min(100, Math.round((sentToday / totalCapacity) * 100)) : 0;

  const handleSaveLimit = (id: string) => {
    const val = Number(editingLimitVal);
    if (isNaN(val) || val < 1 || val > 50) {
      toast('error', 'Daily send limit must be between 1 and 50 emails');
      return;
    }
    updateMutation.mutate({ id, data: { dailySendLimit: val } });
  };

  const handleToggleStatus = (mailbox: ChannelConnection) => {
    const isCurrentlyActive = mailbox.isActive && mailbox.status !== 'PAUSED';
    const nextStatus = isCurrentlyActive ? 'PAUSED' : 'ACTIVE';
    updateMutation.mutate({
      id: mailbox.id,
      data: { status: nextStatus, isActive: !isCurrentlyActive }
    });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <div className="flex items-center gap-2 mb-1">
          <h2 className="text-title font-semibold text-text-main mb-0.5">Email Outreach Mailboxes</h2>
          <span className="text-caption font-medium px-2 py-0.5 rounded-full bg-[var(--ds-success-bg)] text-[var(--ds-success)] border border-transparent">
            Native Outreach Engine
          </span>
        </div>
        <p className="text-body text-text-muted leading-relaxed">
          Connect your Google Workspace / Gmail inbox. Campaigns send from your connected Gmail mailbox with daily limits and stop-on-reply.
        </p>
      </div>

      {/* Aggregate Capacity & Performance Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total Capacity */}
        <div className="p-6 rounded-[var(--radius-panel)] border border-border bg-surface">
          <div className="flex items-center justify-between mb-2">
            <span className="text-caption font-semibold text-text-muted">Total Daily Capacity</span>
            <div className="w-7 h-7 rounded-[var(--radius-control)] bg-[var(--ds-selected)] flex items-center justify-center text-text-main">
              <Mail className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-page font-semibold text-text-main tabular-nums">
            {totalCapacity} <span className="text-body font-normal text-text-muted">emails/day</span>
          </div>
          <div className="text-caption text-text-muted mt-1">
            {activeCount > 0 ? `Across ${activeCount} active mailbox${activeCount === 1 ? '' : 'es'}` : 'No active mailboxes'}
          </div>
        </div>

        {/* Sent Today */}
        <div className="p-6 rounded-[var(--radius-panel)] border border-border bg-surface">
          <div className="flex items-center justify-between mb-2">
            <span className="text-caption font-semibold text-text-muted">Sent Today</span>
            <div className="w-7 h-7 rounded-[var(--radius-control)] bg-[var(--ds-selected)] flex items-center justify-center text-text-main">
              <RefreshCw className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-page font-semibold text-text-main tabular-nums">
            {sentToday} <span className="text-body font-normal text-text-muted">/ {totalCapacity}</span>
          </div>
          <div className="w-full bg-surface-hover h-1.5 rounded-full overflow-hidden mt-2">
            <div
              className="bg-[var(--ds-button-bg)] h-full transition-all duration-300"
              style={{ width: `${capacityPct}%` }}
            />
          </div>
          <div className="text-caption text-text-muted mt-1.5 flex justify-between">
            <span>{capacityPct}% used</span>
            <span>{remainingToday} remaining</span>
          </div>
        </div>

        {/* Active Inboxes */}
        <div className="p-6 rounded-[var(--radius-panel)] border border-border bg-surface">
          <div className="flex items-center justify-between mb-2">
            <span className="text-caption font-semibold text-text-muted">Active Inboxes</span>
            <div className="w-7 h-7 rounded-[var(--radius-control)] bg-[var(--ds-selected)] flex items-center justify-center text-text-main">
              <CheckCircle2 className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-page font-semibold text-text-main tabular-nums">
            {activeCount}
          </div>
          <div className="text-caption text-text-muted mt-1">
            {mailboxes.length > activeCount ? `${mailboxes.length - activeCount} paused or disconnected` : 'All mailboxes healthy'}
          </div>
        </div>

        {/* Deliverability Mode */}
        <div className="p-6 rounded-[var(--radius-panel)] border border-border bg-surface">
          <div className="flex items-center justify-between mb-2">
            <span className="text-caption font-semibold text-text-muted">Outreach Protection</span>
            <div className="w-7 h-7 rounded-[var(--radius-control)] bg-[var(--ds-selected)] flex items-center justify-center text-text-main">
              <Shield className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-body-lg font-semibold text-[var(--ds-success)] flex items-center gap-1.5 mt-1">
            <Check className="w-4 h-4" /> Gmail sending
          </div>
          <div className="text-caption text-text-muted mt-1">
            Daily limits • Stop-on-reply • Unsubscribe link included
          </div>
        </div>
      </div>

      {/* Connected Mailboxes List */}
      <div className="bg-surface border border-border rounded-[var(--radius-panel)] overflow-hidden">
        <div className="px-6 py-4 border-b border-border bg-surface-hover/20 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="text-body font-semibold text-text-main">Connected Mailboxes</h3>
            <p className="text-caption text-text-muted">Manage daily send limits and monitor individual inbox quota usage.</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={connectGmail}
              disabled={connectingGmail}
              className="flex items-center gap-1.5 px-3 h-[var(--ds-control-h)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] rounded-[var(--radius-control)] text-body font-semibold hover:opacity-90 transition-opacity"
            >
              <Plus className="w-3.5 h-3.5" /> {connectingGmail ? 'Connecting…' : 'Connect Gmail'}
            </button>
          </div>
        </div>

        <div className="divide-y divide-border">
          {loadingConns || loadingCapacity ? (
            <div className="p-8 text-center text-text-muted flex items-center justify-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin" /> Loading connected mailboxes...
            </div>
          ) : mailboxes.length === 0 ? (
            <div className="px-6 py-16 text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-[var(--ds-selected)] text-text-main mx-auto flex items-center justify-center">
                <Mail className="w-6 h-6" />
              </div>
              <div className="text-body-lg font-semibold text-text-main">No outreach mailboxes connected yet</div>
              <p className="text-caption text-text-muted max-w-md mx-auto">
                Connect your Google Workspace / Gmail account to send campaigns and automations.
              </p>
              <div className="pt-2 flex items-center justify-center gap-3">
                <button
                  onClick={connectGmail}
                  disabled={connectingGmail}
                  className="inline-flex items-center justify-center px-4 h-[var(--ds-control-h)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] text-body font-semibold rounded-[var(--radius-control)] hover:opacity-90 transition-opacity"
                >
                  {connectingGmail ? 'Connecting…' : 'Connect Google Workspace / Gmail'}
                </button>
              </div>
            </div>
          ) : (
            mailboxes.map(conn => {
              const isGmail = conn.provider === 'gmail';
              const limit = conn.dailySendLimit ?? 40;
              const sent = conn.sentTodayCount ?? 0;
              const remaining = Math.max(0, limit - sent);
              const isPaused = conn.status === 'PAUSED' || !conn.isActive;
              const isError = conn.status === 'ERROR' || conn.status === 'DISCONNECTED';
              const isWarmup = conn.status === 'WARMUP';
              const isEditingLimit = editingLimitId === conn.id;

              return (
                <div key={conn.id} className="px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  {/* Mailbox Info */}
                  <div className="flex items-start sm:items-center gap-3.5 min-w-[260px]">
                    <div className={`w-10 h-10 rounded-[var(--radius-panel)] flex items-center justify-center shrink-0 ${
                      isGmail ? 'bg-[var(--ds-danger-bg)] text-[var(--ds-danger)]' : 'bg-[var(--primary-light)] text-[var(--accent-blue)]'
                    }`}>
                      {isGmail ? <Globe className="w-5 h-5" /> : <Mail className="w-5 h-5" />}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-body font-semibold text-text-main">
                          {conn.email || conn.label || 'Connected Account'}
                        </span>
                        {/* Status Badge */}
                        {isError ? (
                          <span className="text-caption font-medium px-2 py-0.5 rounded-full bg-[var(--ds-danger-bg)] text-[var(--ds-danger)] border border-transparent flex items-center gap-1">
                            <AlertCircle className="w-2.5 h-2.5" /> Reconnect Required
                          </span>
                        ) : isPaused ? (
                          <span className="text-caption font-medium px-2 py-0.5 rounded-full bg-[var(--ds-warning-bg)] text-[var(--ds-warning)] border border-transparent flex items-center gap-1">
                            <PauseCircle className="w-2.5 h-2.5" /> Paused
                          </span>
                        ) : isWarmup ? (
                          <span className="text-caption font-medium px-2 py-0.5 rounded-full bg-[var(--ds-warning-bg)] text-[var(--ds-warning)] border border-transparent flex items-center gap-1">
                            <Sparkles className="w-2.5 h-2.5" /> Warmup Mode
                          </span>
                        ) : (
                          <span className="text-caption font-medium px-2 py-0.5 rounded-full bg-[var(--ds-success-bg)] text-[var(--ds-success)] border border-transparent flex items-center gap-1">
                            <CheckCircle2 className="w-2.5 h-2.5" /> Active & Healthy
                          </span>
                        )}
                      </div>
                      <div className="text-caption text-text-muted mt-0.5 flex items-center gap-2">
                        <span>{isGmail ? 'Google Workspace / Gmail' : 'Microsoft 365 / Outlook'}</span>
                        <span>•</span>
                        <span>{conn.consecutiveBounces ?? 0} bounces recorded</span>
                      </div>
                    </div>
                  </div>

                  {/* Quota & Progress */}
                  <div className="flex-1 max-w-sm">
                    <div className="flex items-center justify-between text-caption mb-1">
                      <span className="font-semibold text-text-main">Daily Volume: {sent} / {limit} sent</span>
                      <span className="text-text-muted">{remaining} remaining today</span>
                    </div>
                    <div className="w-full bg-surface-hover h-1.5 rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${isPaused ? 'bg-text-muted' : 'bg-[var(--ds-button-bg)]'}`}
                        style={{ width: `${limit > 0 ? Math.min(100, Math.round((sent / limit) * 100)) : 0}%` }}
                      />
                    </div>
                    <div className="text-caption text-text-muted mt-1 flex items-center gap-2">
                      <span>Daily limit applies</span>
                      <span>•</span>
                      <span>Resets nightly at 00:00 UTC</span>
                    </div>
                  </div>

                  {/* Settings & Actions */}
                  <div className="flex items-center gap-2 shrink-0">
                    {/* Daily Limit Config */}
                    {isEditingLimit ? (
                      <div className="flex items-center gap-1.5 bg-bg p-1 rounded-[var(--radius-control)] border border-border">
                        <input
                          type="number"
                          min={1}
                          max={50}
                          value={editingLimitVal}
                          onChange={e => setEditingLimitVal(Number(e.target.value))}
                          className="w-14 px-2 h-[var(--ds-control-h)] bg-[var(--ds-panel)] border border-[var(--ds-border)] rounded-[var(--radius-input)] text-body-lg leading-5 text-text-main text-center tabular-nums outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)]"
                        />
                        <button
                          onClick={() => handleSaveLimit(conn.id)}
                          disabled={updateMutation.isPending}
                          className="inline-flex items-center justify-center px-2.5 h-[var(--ds-control-h)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] rounded-[var(--radius-control)] text-body font-semibold hover:opacity-90"
                        >
                          Save
                        </button>
                        <button
                          onClick={() => setEditingLimitId(null)}
                          className="inline-flex items-center justify-center px-2.5 h-[var(--ds-control-h)] rounded-[var(--radius-control)] hover:text-text-main text-body font-medium"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => {
                          setEditingLimitId(conn.id);
                          setEditingLimitVal(limit);
                        }}
                        className="flex items-center gap-1 px-2.5 h-[var(--ds-control-h)] rounded-[var(--radius-control)] border border-transparent bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] bg-bg text-body font-semibold text-text-main transition-colors"
                        title="Configure safe daily limit (1-50)"
                      >
                        <Settings2 className="w-3.5 h-3.5 text-text-muted" /> {limit}/day limit
                      </button>
                    )}

                    {/* Pause / Resume Button */}
                    <button
                      onClick={() => handleToggleStatus(conn)}
                      disabled={updateMutation.isPending}
                      className={`flex items-center gap-1.5 px-3 h-[var(--ds-control-h)] rounded-[var(--radius-control)] border text-body font-semibold transition-colors ${
                        isPaused
                          ? 'border-transparent text-[var(--ds-success)] hover:bg-[var(--ds-success-bg)]'
                          : 'border-transparent text-[var(--ds-warning)] hover:bg-[var(--ds-warning-bg)]'
                      }`}
                    >
                      {isPaused ? (
                        <>
                          <PlayCircle className="w-3.5 h-3.5" /> Resume
                        </>
                      ) : (
                        <>
                          <PauseCircle className="w-3.5 h-3.5" /> Pause
                        </>
                      )}
                    </button>

                    {/* Disconnect Button */}
                    {confirmDisconnectId === conn.id ? (
                      <div className="flex items-center gap-1 bg-[var(--ds-danger-bg)] p-1 rounded-[var(--radius-control)] border border-transparent">
                        <span className="text-caption text-[var(--ds-danger)] font-semibold px-1">Disconnect?</span>
                        <button
                          onClick={() => disconnectMutation.mutate(conn.id)}
                          disabled={disconnectMutation.isPending}
                          className="inline-flex items-center justify-center px-2 h-[var(--ds-control-h)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] rounded-[var(--radius-control)] text-body font-semibold hover:bg-[var(--ds-button-bg)]"
                        >
                          Yes
                        </button>
                        <button
                          onClick={() => setConfirmDisconnectId(null)}
                          className="inline-flex items-center justify-center px-2.5 h-[var(--ds-control-h)] rounded-[var(--radius-control)] hover:text-text-main text-body font-medium"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setConfirmDisconnectId(conn.id)}
                        className="w-[var(--ds-control-h)] h-[var(--ds-control-h)] flex items-center justify-center rounded-[var(--radius-control)] text-text-muted hover:text-[var(--ds-danger)] hover:bg-[var(--ds-danger-bg)] transition-colors" aria-label="Disconnect mailbox"
                        title="Disconnect mailbox"
                      >
                        <Unlink className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Educational Architecture Callout */}
      <div className="p-6 rounded-[var(--radius-panel)] border border-transparent bg-[var(--ds-selected)] space-y-3">
        <div className="flex items-center gap-2">
          <Info className="w-4 h-4 text-text-main shrink-0" />
          <h4 className="text-body font-semibold text-text-main">
            How Gmail sending works
          </h4>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-caption text-text-muted">
          <div className="p-3 rounded-[var(--radius-control)] bg-surface/50 border border-border/50 space-y-1">
            <div className="font-semibold text-text-main flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[var(--ds-success)]" /> Sent from your Gmail
            </div>
            <p>
              Sent through your connected Gmail account. Inbox placement depends on your domain authentication and recipient filters.
            </p>
          </div>
          <div className="p-3 rounded-[var(--radius-control)] bg-surface/50 border border-border/50 space-y-1">
            <div className="font-semibold text-text-main flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[var(--ds-success)]" /> Daily send limit
            </div>
            <p>
              Each mailbox has a daily limit you can adjust. Sends stop at the limit and remaining recipients stay queued for resume.
            </p>
          </div>
          <div className="p-3 rounded-[var(--radius-control)] bg-surface/50 border border-border/50 space-y-1">
            <div className="font-semibold text-text-main flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[var(--ds-success)]" /> Multiple Gmail mailboxes
            </div>
            <p>
              Connect more than one Gmail mailbox to increase total daily capacity. Stone AIO selects an available healthy mailbox for each send.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
