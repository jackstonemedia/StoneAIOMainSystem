import { useState, useEffect } from 'react';
import { Button } from '../../components/shared/Button';
import { useSearchParams } from 'react-router-dom';
import { Bell, BellOff, Wand2 } from '../../components/shared/icons';
import { useAdAccounts, useInitAdOAuth, useDisconnectAdAccount, useCompleteAdOAuth } from '../../hooks/useAdAccounts';
import { useAdSettings, useUpdateAdSettings } from '../../hooks/useAdSettings';
import AdAccountCard from '../../components/ads/AdAccountCard';

export default function AdsSettings() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: accounts = [], isLoading: isLoadingAccounts } = useAdAccounts();
  const { data: settings, isLoading: isLoadingSettings } = useAdSettings();
  
  const { mutate: initOAuth, isPending: isOAuthPending } = useInitAdOAuth();
  const { mutate: disconnect, isPending: isDisconnecting } = useDisconnectAdAccount();
  const { mutate: updateSettings } = useUpdateAdSettings();

  const [notifEnabled, setNotifEnabled] = useState(true);
  const [notifMode, setNotifMode] = useState('IN_APP');
  const [aiEnabled, setAiEnabled] = useState(true);

  useEffect(() => {
    if (settings) {
      setNotifEnabled(settings.leadNotificationsEnabled);
      setNotifMode(settings.leadNotificationMode);
      setAiEnabled(settings.aiAssistedCreativeDefault);
    }
  }, [settings]);

  // Handle OAuth query params
  const { mutate: completeOAuth, isPending: isCompletingOAuth } = useCompleteAdOAuth();
  const [oauthPicker, setOauthPicker] = useState<{ platform: string; accounts: any[]; tokens: any; pages?: any[] } | null>(null);

  useEffect(() => {
    const error = searchParams.get('oauth_error');
    if (error) {
      alert(`OAuth Error: ${error}`);
      setSearchParams({});
    }
    const step = searchParams.get('oauth_step');
    if (step === 'pick_account') {
      const platform = searchParams.get('platform');
      const accountsStr = searchParams.get('accounts');
      const tokensStr = searchParams.get('tokens');
      const pagesStr = searchParams.get('pages');
      if (platform && accountsStr && tokensStr) {
        setOauthPicker({
          platform,
          accounts: JSON.parse(accountsStr),
          tokens: JSON.parse(tokensStr),
          pages: pagesStr ? JSON.parse(pagesStr) : undefined,
        });
      }
      setSearchParams({});
    }
  }, [searchParams, setSearchParams]);

  const handleSaveSettings = (updates: any) => {
    updateSettings(updates);
  };

  if (isLoadingAccounts || isLoadingSettings) {
    return <div className="px-4 py-10 text-center text-body text-text-muted">Loading settings…</div>;
  }

  const googleAccount = accounts.find(a => a.platform === 'GOOGLE');
  const fbAccount = accounts.find(a => a.platform === 'FACEBOOK');

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-8 pb-20">
      <div>
        <h2 className="font-display text-xl font-semibold text-text-main">Connected accounts</h2>
        <p className="text-body text-text-muted mt-0.5">Connect your ad platforms to launch campaigns and track performance.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {googleAccount && googleAccount.status !== 'DISCONNECTED' ? (
          <AdAccountCard account={googleAccount} onDisconnect={disconnect} isDisconnecting={isDisconnecting} />
        ) : (
          <div className="px-4 py-3.5 border border-[var(--border)] border-dashed rounded-[var(--radius-card)] flex flex-col items-center justify-center text-center space-y-3 bg-[var(--surface)]">
            <div className="w-10 h-10 rounded-full bg-[var(--surface-hover)] flex items-center justify-center text-text-main font-semibold text-body-lg" aria-hidden>G</div>
            <div>
              <h3 className="text-body-lg font-semibold text-text-main">Google Ads</h3>
              <p className="text-body text-text-muted mt-0.5">Connect to launch search and display ads.</p>
            </div>
            <Button onClick={() => initOAuth('google')} disabled={isOAuthPending}>
              {isOAuthPending ? 'Connecting…' : 'Connect Google'}
            </Button>
          </div>
        )}

        {fbAccount && fbAccount.status !== 'DISCONNECTED' ? (
          <AdAccountCard account={fbAccount} onDisconnect={disconnect} isDisconnecting={isDisconnecting} />
        ) : (
          <div className="px-4 py-3.5 border border-[var(--border)] border-dashed rounded-[var(--radius-card)] flex flex-col items-center justify-center text-center space-y-3 bg-[var(--surface)]">
            <div className="w-10 h-10 rounded-full bg-[var(--surface-hover)] flex items-center justify-center text-text-main font-semibold text-body-lg" aria-hidden>f</div>
            <div>
              <h3 className="text-body-lg font-semibold text-text-main">Meta Ads</h3>
              <p className="text-body text-text-muted mt-0.5">Connect to launch Facebook and Instagram ads.</p>
            </div>
            <Button onClick={() => initOAuth('facebook')} disabled={isOAuthPending}>
              {isOAuthPending ? 'Connecting…' : 'Connect Meta'}
            </Button>
          </div>
        )}
      </div>

      <hr className="border-[var(--border)]" />

      <div>
        <h2 className="font-display text-xl font-semibold text-text-main mb-6">Preferences</h2>
        
        <div className="space-y-4">
          <div className="px-4 py-3.5 border border-[var(--border)] rounded-[var(--radius-card)] bg-[var(--surface)] flex items-start justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-8 h-8 rounded-[var(--radius-control)] bg-[var(--surface-hover)] text-text-muted flex items-center justify-center shrink-0">
                {notifEnabled ? <Bell className="w-5 h-5" /> : <BellOff className="w-5 h-5" />}
              </div>
              <div>
                <h4 className="text-body font-medium text-text-main">Lead notifications</h4>
                <p className="text-body text-text-muted mt-0.5">Receive alerts when new ad leads are captured.</p>
                {notifEnabled && (
                  <select 
                    value={notifMode}
                    onChange={(e) => { 
                      setNotifMode(e.target.value); 
                      handleSaveSettings({ leadNotificationMode: e.target.value }); 
                    }}
                    className="mt-3 h-[var(--ds-control-h)] px-3 rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-body-lg text-[var(--ds-text)] outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)]"
                  >
                    <option value="IN_APP">In-app only</option>
                    <option value="EMAIL">Email</option>
                    <option value="SMS">SMS</option>
                    <option value="ALL">All channels</option>
                  </select>
                )}
              </div>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input 
                type="checkbox" 
                className="sr-only peer" 
                checked={notifEnabled} 
                onChange={(e) => { 
                  setNotifEnabled(e.target.checked); 
                  handleSaveSettings({ leadNotificationsEnabled: e.target.checked }); 
                }} 
              />
              <div className="w-11 h-6 bg-[var(--ds-selected)] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-transform duration-100 peer-checked:bg-[var(--ds-primary)]"></div>
            </label>
          </div>

          <div className="px-4 py-3.5 border border-[var(--border)] rounded-[var(--radius-card)] bg-[var(--surface)] flex items-start justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-8 h-8 rounded-[var(--radius-control)] bg-[var(--surface-hover)] text-text-muted flex items-center justify-center shrink-0">
                <Wand2 className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-body font-medium text-text-main">AI-assisted creative</h4>
                <p className="text-body text-text-muted mt-0.5">Use Stone AIO AI for ad copy generation.</p>
              </div>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input 
                type="checkbox" 
                className="sr-only peer" 
                checked={aiEnabled} 
                onChange={(e) => { 
                  setAiEnabled(e.target.checked); 
                  handleSaveSettings({ aiAssistedCreativeDefault: e.target.checked }); 
                }} 
              />
              <div className="w-11 h-6 bg-[var(--ds-selected)] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-transform duration-100 peer-checked:bg-[var(--ds-primary)]"></div>
            </label>
          </div>
        </div>
      </div>

      {oauthPicker && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--ds-overlay)] p-4">
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-modal)] shadow-[var(--shadow-luxury)] animate-modal-in w-full max-w-md p-4 space-y-4">
            <h3 className="text-body-lg font-semibold text-text-main">Select {oauthPicker.platform === 'google' ? 'Google' : 'Facebook'} ad account</h3>
            <p className="text-body text-text-muted">Choose the ad account you want to connect to Stone AIO.</p>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {oauthPicker.accounts.map(acc => (
                <button
                  key={acc.id}
                  onClick={() => {
                    completeOAuth({
                      platform: oauthPicker.platform as 'google' | 'facebook',
                      tokens: oauthPicker.tokens,
                      accountId: acc.id,
                      accountName: acc.name,
                      pages: oauthPicker.pages,
                    }, {
                      onSuccess: () => setOauthPicker(null)
                    });
                  }}
                  disabled={isCompletingOAuth}
                  className="w-full text-left px-3 py-2.5 rounded-[var(--radius-row)] bg-transparent hover:bg-[var(--ds-hover)] transition-colors duration-100 cursor-pointer flex flex-col disabled:opacity-45"
                >
                  <span className="text-body font-medium text-text-main">{acc.name}</span>
                  <span className="text-caption text-text-muted tabular-nums">ID: {acc.id}</span>
                </button>
              ))}
              {oauthPicker.accounts.length === 0 && (
                <div className="px-4 py-3.5 text-center text-body text-text-muted border border-dashed border-[var(--border)] rounded-[var(--radius-card)]">
                  No ad accounts found.
                </div>
              )}
            </div>
            <div className="flex justify-end">
              <Button onClick={() => setOauthPicker(null)}>Cancel</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
