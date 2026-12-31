import { AlertCircle, CheckCircle2, RefreshCw, Unplug } from '../shared/icons';
import type { AdAccount } from '../../types/ads';

interface AdAccountCardProps {
  account: AdAccount;
  onDisconnect: (platform: string) => void;
  isDisconnecting?: boolean;
}

export default function AdAccountCard({ account, onDisconnect, isDisconnecting }: AdAccountCardProps) {
  const isGoogle = account.platform === 'GOOGLE';
  
  return (
    <div className="px-4 py-3.5 border border-[var(--border)] rounded-[var(--radius-card)] bg-[var(--surface)]">
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-[var(--radius-control)] bg-[var(--surface-hover)] text-text-main flex items-center justify-center shrink-0">
            {isGoogle ? <span className="font-semibold text-body-lg">G</span> : <span className="font-semibold text-body-lg">f</span>}
          </div>
          <div>
            <h3 className="text-body-lg font-semibold text-text-main">{isGoogle ? 'Google Ads' : 'Meta Ads'}</h3>
            <p className="text-body text-text-muted">{account.accountName || 'Unknown account'}</p>
          </div>
        </div>
        
        <button 
          onClick={() => onDisconnect(account.platform)}
          disabled={isDisconnecting}
          className="w-8 h-8 inline-flex items-center justify-center text-text-muted hover:text-text-main bg-[var(--ds-button-bg)] hover:bg-[var(--ds-button-bg-hover)] rounded-[var(--radius-control)] transition-colors duration-100 cursor-pointer disabled:opacity-45"
          title="Disconnect Account"
        >
          {isDisconnecting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Unplug className="w-4 h-4" />}
        </button>
      </div>

      <div className="mt-4 space-y-2 text-body">
        <div className="flex items-center justify-between">
          <span className="text-text-muted">Status</span>
          {account.status === 'ACTIVE' ? (
            <span className="flex items-center gap-1.5 text-[var(--ds-success)] font-medium">
              <CheckCircle2 className="w-4 h-4" /> Active
            </span>
          ) : account.status === 'NEEDS_ATTENTION' ? (
            <span className="flex items-center gap-1.5 text-[var(--ds-warning)] font-medium">
              <AlertCircle className="w-4 h-4" /> Needs attention
            </span>
          ) : (
            <span className="text-text-muted">Disconnected</span>
          )}
        </div>
        
        <div className="flex items-center justify-between">
          <span className="text-text-muted">Account ID</span>
          <span className="text-text-main tabular-nums">{account.externalAccountId || '—'}</span>
        </div>
        
        <div className="flex items-center justify-between">
          <span className="text-text-muted">Last sync</span>
          <span className="text-text-main tabular-nums">
            {(account as any).isSyncing ? (
              <span className="flex items-center gap-1.5 text-text-main">
                <RefreshCw className="w-4 h-4 animate-spin" aria-hidden />
                Syncing metrics...
              </span>
            ) : (account as any).lastSyncedAt ? (
              <span>
                {new Date((account as any).lastSyncedAt).toLocaleString()}
              </span>
            ) : (
              'Never'
            )}
          </span>
        </div>
        
        <div className="flex items-center justify-between">
          <span className="text-text-muted">Connected</span>
          <span className="text-text-main">
            {account.connectedAt ? new Date(account.connectedAt).toLocaleDateString() : '—'}
          </span>
        </div>
      </div>
    </div>
  );
}
