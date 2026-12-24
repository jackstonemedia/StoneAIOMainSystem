import React, { useState, useEffect } from 'react';
import {
  ShieldAlert, Check, X, ExternalLink, Loader2, Sparkles, CheckCircle2, AlertTriangle
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { assistantApi, type AssistantToolCall } from '../../lib/api/assistant';

export function AssistantApprovalsCard() {
  const navigate = useNavigate();
  const [pendingCalls, setPendingCalls] = useState<AssistantToolCall[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);

  const loadPending = async () => {
    try {
      const { items, total: trueTotal } = await assistantApi.listPendingApprovals(5);
      setPendingCalls(items);
      setTotal(trueTotal);
      setLoadError(false);
    } catch (err) {
      // Error is NOT empty: never render "all authorized" on a failed load.
      console.error('[ApprovalsCard] Failed to load pending tool calls:', err);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPending();
    const interval = setInterval(loadPending, 15000);
    return () => clearInterval(interval);
  }, []);

  const handleApprove = async (id: string) => {
    setActionLoadingId(id);
    try {
      await assistantApi.approveToolCall(id);
      await loadPending();
    } catch (err) {
      console.error('[ApprovalsCard] Approve failed:', err);
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleReject = async (id: string) => {
    setActionLoadingId(id);
    try {
      await assistantApi.rejectToolCall(id);
      await loadPending();
    } catch (err) {
      console.error('[ApprovalsCard] Reject failed:', err);
    } finally {
      setActionLoadingId(null);
    }
  };

  return (
    <div className="rounded-[var(--radius-panel)] border border-border/60 bg-surface p-5 space-y-4 ">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-[var(--radius-control)] bg-[var(--ds-warning-bg)] text-[var(--ds-warning)] flex items-center justify-center">
            <ShieldAlert className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-text-main flex items-center gap-2">
              <span>Assistant Approvals</span>
              {!loadError && total != null && total > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-[var(--ds-warning-bg)] text-[var(--ds-warning)] text-caption font-mono font-semibold">
                  {total}
                </span>
              )}
            </h3>
            <p className="text-caption text-text-muted mt-0.5">
              Review and authorize high-risk actions requested by Stone AI
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => navigate('/assistant')}
          className="text-xs text-text-main hover:underline flex items-center gap-1 font-medium"
        >
          <span>Open Assistant</span>
          <ExternalLink className="w-3 h-3" />
        </button>
      </div>

      {loading ? (
        <div className="py-6 flex items-center justify-center text-text-muted gap-2 text-xs">
          <Loader2 className="w-4 h-4 animate-spin text-text-main" />
          <span>Checking pending approvals...</span>
        </div>
      ) : loadError ? (
        <div className="py-6 rounded-[var(--radius-panel)] bg-[var(--ds-danger-bg)] border border-transparent flex flex-col items-center justify-center text-center p-4">
          <AlertTriangle className="w-6 h-6 text-[var(--ds-danger)] mb-2" />
          <p className="text-xs font-medium text-text-main">Approvals could not be loaded</p>
          <p className="text-caption text-text-muted mt-0.5">
            There may be actions waiting — this is an error, not an all-clear.
          </p>
          <button
            type="button"
            onClick={() => { setLoading(true); loadPending(); }}
            className="mt-3 text-xs font-semibold text-text-main hover:underline"
          >
            Retry
          </button>
        </div>
      ) : pendingCalls.length === 0 ? (
        <div className="py-6 rounded-[var(--radius-panel)] bg-surface-hover/30 border border-border/40 flex flex-col items-center justify-center text-center p-4">
          <CheckCircle2 className="w-6 h-6 text-[var(--ds-success)] mb-2" />
          <p className="text-xs font-medium text-text-main">All actions authorized</p>
          <p className="text-caption text-text-muted mt-0.5">
            No pending action approvals require your attention right now.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {pendingCalls.map((call) => {
            const isLoadingThis = actionLoadingId === call.id;
            return (
              <div
                key={call.id}
                className="p-3 rounded-[var(--radius-panel)] border border-border/60 bg-surface-hover/40 flex items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-text-main flex items-center gap-1.5 truncate">
                    <Sparkles className="w-3 h-3 text-text-main shrink-0" />
                    <span className="capitalize">{call.toolName.replace(/_/g, ' ')}</span>
                    <span className="text-caption uppercase font-mono px-1 rounded bg-[var(--ds-warning-bg)] text-[var(--ds-warning)]">
                      {call.risk}
                    </span>
                  </div>
                  <div className="text-caption text-text-muted truncate mt-0.5 font-mono">
                    {JSON.stringify(call.args)}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleReject(call.id)}
                    disabled={isLoadingThis}
                    className="p-1.5 rounded-[var(--radius-control)] border border-border/60 hover:bg-[var(--ds-danger-bg)] text-text-muted hover:text-[var(--ds-danger)] transition-colors disabled:opacity-50"
                    title="Reject"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApprove(call.id)}
                    disabled={isLoadingThis}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] hover:bg-[var(--ds-button-hover)] text-[var(--ds-button-text)] text-xs font-medium transition-colors  disabled:opacity-50"
                  >
                    {isLoadingThis ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Check className="w-3 h-3" />
                    )}
                    <span>Authorize</span>
                  </button>
                </div>
              </div>
            );
          })}
          {total != null && total > pendingCalls.length && (
            <button
              type="button"
              onClick={() => navigate('/assistant')}
              className="text-xs font-semibold text-text-main hover:underline"
            >
              And {total - pendingCalls.length} more waiting — review all {total}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
