import React, { useState, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useUser } from '@clerk/clerk-react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { motion, AnimatePresence } from 'motion/react';
import {
  Palette, Bell, Users, Shield, Save, Check, Building2,
  Plug, Globe, Phone, Mail, Copy, Plus,
  ChevronRight, RefreshCw, CheckCircle2, X, Loader2,
  QrCode, Monitor, Trash2, ExternalLink, Unlink, CreditCard, Database,
  MessageSquare, KeyRound
} from 'lucide-react';
import Billing from './Billing';
import DataPrivacySettings from './settings/DataPrivacySettings';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../components/ui/Toast';
import { apiFetch } from '../lib/apiClient';
import { channelConnectionsApi } from '../lib/api/conversations';
import { OutreachMailboxesSettings } from '../components/settings/OutreachMailboxesSettings';
import LeadCaptureKit from '../components/settings/LeadCaptureKit';
import AdminAccessSettings from '../components/settings/AdminAccessSettings';
import FeedbackSettings from '../components/settings/FeedbackSettings';
import { accessFetch, type AccessStatus } from '../lib/accessApi';

const TABS = [
  { id: 'general', label: 'General', icon: Building2 },
  { id: 'billing', label: 'Billing & Plans', icon: CreditCard },
  { id: 'outreach', label: 'Email Outreach', icon: Mail },
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'integrations', label: 'Integrations', icon: Plug },
  { id: 'capture', label: 'Lead Capture', icon: QrCode },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'team', label: 'Team', icon: Users },
  { id: 'security', label: 'Security', icon: Shield },
  { id: 'privacy', label: 'Data & Privacy', icon: Database },
  { id: 'feedback', label: 'Feedback', icon: MessageSquare },
];

const ADMIN_TAB = { id: 'admin-access', label: 'Beta Access (Admin)', icon: KeyRound };

const INTEGRATIONS = [
  {
    id: 'google',
    label: 'Google & Gmail',
    desc: 'Connect your Gmail account to send & receive customer emails and sync Google services',
    icon: Globe,
    color: 'text-red-400',
    bg: 'bg-red-400/10',
    isChannelOAuth: 'gmail',
  },
  {
    id: 'outlook',
    label: 'Microsoft Outlook',
    desc: 'Connect your Outlook / Microsoft 365 inbox for direct email synchronization',
    icon: Mail,
    color: 'text-blue-400',
    bg: 'bg-blue-400/10',
    isChannelOAuth: 'outlook',
  },
];

// Only events with a real producer belong here (Tranche A fix 11).
// The old list had eight toggles; seven promised notifications no code
// ever sends (deal won, task overdue, campaign sent, appointment booked,
// inbound SMS, new review, weekly summary), so they are gone. When a
// producer is built for an event, its toggle comes back with it.
const NOTIF_PREFS = [
  { key: 'new_contact', label: 'New Contact Added', desc: 'When an ad campaign brings in a new lead' },
];

export default function SettingsPage() {
  const { theme, setTheme, themes } = useTheme();
  const { toast } = useToast();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState(() => { const t = searchParams.get('tab'); return t === 'api' ? 'capture' : t === 'agent' ? 'general' : t || 'general'; });
  const [wsName, setWsName] = useState('');
  const [wsNameEdited, setWsNameEdited] = useState(false);
  // Notification preferences load from the API (Tranche A fix 11) — the old
  // all-true useState init was a hardcoded default, and Save only toasted.
  // notifEdits holds unsaved changes over the loaded values.
  const { data: savedNotifPrefs } = useQuery<{ preferences: Record<string, boolean> }>({
    queryKey: ['settings', 'notification-preferences'],
    queryFn: () => apiFetch('/api/notifications/preferences').then(r => r.ok ? r.json() : null),
  });
  const [notifEdits, setNotifEdits] = useState<Record<string, boolean> | null>(null);
  const notifPrefs: Record<string, boolean> = { ...(savedNotifPrefs?.preferences ?? {}), ...(notifEdits ?? {}) };
  const setNotifPrefs = (updater: (p: Record<string, boolean>) => Record<string, boolean>) =>
    setNotifEdits(edits => updater({ ...(savedNotifPrefs?.preferences ?? {}), ...(edits ?? {}) }));
  const saveNotifPrefs = useMutation({
    mutationFn: () => apiFetch('/api/notifications/preferences', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ preferences: notifPrefs }) }).then(async r => { if (!r.ok) throw new Error('Failed to save'); return r.json(); }),
    onSuccess: () => { setNotifEdits(null); qc.invalidateQueries({ queryKey: ['settings', 'notification-preferences'] }); toast('success', 'Notification preferences saved!'); },
    onError: () => toast('error', 'Could not save notification preferences. Please try again.'),
  });
  const [expandedIntegration, setExpandedIntegration] = useState<string | null>(null);

  useEffect(() => {
    const tabParam = searchParams.get('tab');
    const normalizedTab = tabParam === 'api' ? 'capture' : tabParam === 'agent' ? 'general' : tabParam;
    if (normalizedTab && normalizedTab !== activeTab) {
      setActiveTab(normalizedTab);
    }
    const connected = searchParams.get('channel_connected');
    if (connected) {
      toast('success', `${connected === 'gmail' ? 'Gmail' : connected === 'outlook' ? 'Outlook' : connected} connected successfully!`);
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('channel_connected');
      setSearchParams(nextParams, { replace: true });
    }
    const errorParam = searchParams.get('error');
    if (errorParam) {
      toast('error', errorParam);
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('error');
      setSearchParams(nextParams, { replace: true });
    }
  }, [searchParams]);

  // Invite modal
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('member');

  // Security modals
  // useUser() throws when there is no <ClerkProvider /> — in dev auth bypass
  // the app mounts no provider, so fall back to null (the password mutation
  // already refuses honestly with "Not signed in" when user is null).
  let user: ReturnType<typeof useUser>['user'] | null = null;
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    user = useUser().user;
  } catch {
    user = null;
  }
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [showTwoFAModal, setShowTwoFAModal] = useState(false);
  const [showSessionsModal, setShowSessionsModal] = useState(false);
  const [pwForm, setPwForm] = useState({ current: '', next: '', confirm: '' });
  const [twoFACode, setTwoFACode] = useState('');
  const [twoFAMode, setTwoFAMode] = useState<'enable' | 'disable'>('enable');
  const [twoFASetup, setTwoFASetup] = useState<{ qrCodeUrl: string; secret: string } | null>(null);
  const [sessions, setSessions] = useState<any[]>([]);

  const { data: twoFAStatus } = useQuery<{ enabled: boolean; configured: boolean }>({
    queryKey: ['settings', '2fa-status'],
    queryFn: () => apiFetch('/api/settings/2fa/status').then(r => r.ok ? r.json() : { enabled: false, configured: false }),
  });

  const { data: workspaceData } = useQuery<any>({
    queryKey: ['settings', 'workspace'],
    queryFn: () => apiFetch('/api/settings/workspace').then(async r => {
      if (!r.ok) throw new Error('Failed to load workspace');
      return r.json();
    }),
  });
  // Derived from the query (useQuery onSuccess no longer exists in
  // react-query v5 — the old derivation silently never ran, leaving a
  // placeholder workspace id in the webhook URL).
  const wsId: string = workspaceData?.id ?? '';
  useEffect(() => {
    if (workspaceData?.name && !wsNameEdited) setWsName(workspaceData.name);
  }, [workspaceData?.name, wsNameEdited]);

  // Beta access status: drives the platform-admin tab (Phase 3 Slice 3).
  // The server re-checks admin rights on every /admin/* call — hiding
  // the tab is convenience, not the security boundary.
  const { data: accessStatus } = useQuery<AccessStatus | null>({
    queryKey: ['access', 'status'],
    queryFn: async () => {
      const r = await accessFetch<AccessStatus>('/api/access/status');
      return r.ok ? r.data : null;
    },
  });
  const isPlatformAdmin = accessStatus?.isPlatformAdmin === true;
  const visibleTabs = isPlatformAdmin ? [...TABS, ADMIN_TAB] : TABS;

  const { data: channelConnections = [] } = useQuery<any[]>({
    queryKey: ['channel-connections'],
    queryFn: () => channelConnectionsApi.list(),
  });

  const disconnectChannel = useMutation({
    mutationFn: (id: string) => channelConnectionsApi.disconnect(id),
    onSuccess: () => {
      toast('info', 'Channel disconnected.');
      qc.invalidateQueries({ queryKey: ['channel-connections'] });
    },
    onError: (err: any) => toast('error', err?.message || 'Failed to disconnect channel'),
  });

  const { data: members = [] } = useQuery<any[]>({
    queryKey: ['settings', 'team'],
    queryFn: () => apiFetch('/api/settings/team').then(r => r.ok ? r.json() : []),
  });

  const { data: pendingInvites = [] } = useQuery<any[]>({
    queryKey: ['settings', 'team-invites'],
    queryFn: () => apiFetch('/api/settings/team/invites').then(r => r.ok ? r.json() : []),
  });

  const saveWorkspace = useMutation({
    mutationFn: () => apiFetch('/api/settings/workspace', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: wsName }) }).then(async r => { if (!r.ok) throw new Error('Failed to save'); return r.json(); }),
    onSuccess: () => { toast('success', 'Settings saved!'); qc.invalidateQueries({ queryKey: ['settings'] }); },
    onError: () => toast('error', 'Failed to save settings'),
  });

  // Workspace 2FA requirement (Tranche A fix 17) — admin/owner only, enforced
  // server-side by the PUT route's requireRole guard.
  const toggleRequire2FA = useMutation({
    mutationFn: (next: boolean) => apiFetch('/api/settings/workspace', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requireTwoFactor: next }) }).then(async r => { if (!r.ok) throw new Error('Failed'); return r.json(); }),
    onSuccess: (_d, next) => { toast('success', next ? 'Two-factor authentication is now required for all members' : 'Workspace 2FA requirement turned off'); qc.invalidateQueries({ queryKey: ['settings', 'workspace'] }); qc.invalidateQueries({ queryKey: ['settings', '2fa-status'] }); },
    onError: () => toast('error', 'Could not change the workspace 2FA requirement (admins only)'),
  });

  const inviteMember = useMutation({
    mutationFn: ({ email, role }: { email: string; role: string }) =>
      apiFetch('/api/settings/team/invite', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, role }) }).then(async r => {
        const d = await r.json().catch(() => null);
        if (!r.ok) throw new Error(d?.error || 'Failed to send invitation');
        return d;
      }),
    onSuccess: () => { toast('success', 'Invitation sent!'); qc.invalidateQueries({ queryKey: ['settings', 'team'] }); qc.invalidateQueries({ queryKey: ['settings', 'team-invites'] }); setShowInviteModal(false); setInviteEmail(''); },
    onError: (err: any) => toast('error', 'Failed to send invitation', err?.message),
  });

  const revokeInvite = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/settings/team/invites/${id}`, { method: 'DELETE' }).then(async r => {
        if (!r.ok) { const d = await r.json().catch(() => null); throw new Error(d?.error || 'Failed to revoke invite'); }
        return r.json();
      }),
    onSuccess: () => { toast('success', 'Invite revoked'); qc.invalidateQueries({ queryKey: ['settings', 'team-invites'] }); },
    onError: (err: any) => toast('error', 'Failed to revoke invite', err?.message),
  });

  const changePassword = useMutation({
    // Passwords are owned by Clerk: change them through Clerk's own API.
    // (The old backend PUT /settings/password returned success without
    // changing anything — it was deleted in Tier 1 Fix 1.)
    mutationFn: async ({ currentPassword, newPassword }: { currentPassword: string; newPassword: string }) => {
      if (!user) throw new Error('Not signed in');
      await user.updatePassword({ currentPassword, newPassword });
    },
    onSuccess: () => { toast('success', 'Password updated!'); setShowPasswordModal(false); setPwForm({ current: '', next: '', confirm: '' }); },
    onError: (err: any) => toast('error', 'Failed to update password', err?.errors?.[0]?.longMessage || err?.errors?.[0]?.message || err?.message),
  });

  // Connected = a real channel connection exists. (Tranche A fix 14: the old
  // check read the orphan ApiKey store, so pasting any credential marked the
  // integration "Connected" even though nothing ever used the key.)
  const isConnected = (id: string) => (channelConnections || []).some((c: any) => c.provider === id);

  const tabContent: Record<string, React.ReactNode> = {
    billing: <Billing />,
    feedback: <FeedbackSettings />,
    ...(isPlatformAdmin ? { 'admin-access': <AdminAccessSettings /> } : {}),
    outreach: <OutreachMailboxesSettings />,
    general: (
      <div className="space-y-6">
        <div>
          <h2 className="text-[18px] font-bold text-text-main mb-0.5">General</h2>
          <p className="text-[13px] text-text-muted">Workspace name and basic configuration.</p>
        </div>
        <div className="bg-surface border border-border rounded-[12px] overflow-hidden">
          <div className="px-6 py-5 border-b border-border bg-surface-hover/20">
            <h3 className="text-[13px] font-bold text-text-main">Workspace</h3>
          </div>
          <div className="p-6 space-y-5">
            {/* No logo upload: there is no logo storage yet, and the old
                control previewed locally + toasted "Logo updated!"
                without persisting anything (Phase 2 Slice 5). The
                initial avatar is the honest placeholder until storage
                exists. */}
            <div className="flex items-center gap-5">
              <div className="w-16 h-16 rounded-full bg-primary/20 flex items-center justify-center text-2xl font-bold text-primary shrink-0 select-none overflow-hidden">
                {wsName.charAt(0)}
              </div>
            </div>
            <div>
              <label className="text-[11px] font-bold text-text-muted uppercase tracking-wider block mb-1.5">Workspace Name</label>
              <input value={wsName} onChange={e => setWsName(e.target.value)}
                className="w-full px-3 py-2 bg-bg border border-border rounded-[6px] text-[13px] text-text-main focus:outline-none focus:border-primary" />
            </div>
            <div>
              <label className="text-[11px] font-bold text-text-muted uppercase tracking-wider block mb-1.5">Workspace ID</label>
              <div className="flex items-center gap-2">
                <input readOnly value={wsId}
                  className="flex-1 px-3 py-2 bg-surface-hover border border-border rounded-[6px] text-[12px] text-text-muted font-mono" />
                <button onClick={() => { navigator.clipboard?.writeText(wsId); toast('success', 'Copied!'); }}
                  className="w-8 h-8 flex items-center justify-center rounded-[6px] border border-border text-text-muted hover:text-primary hover:border-primary/40 transition-colors">
                  <Copy className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div className="pt-2">
              <button onClick={() => saveWorkspace.mutate()} disabled={saveWorkspace.isPending}
                className="flex items-center gap-2 px-5 py-2.5 bg-primary text-white rounded-[8px] text-[13px] font-semibold hover:opacity-90 disabled:opacity-50 transition-opacity shadow-sm shadow-primary/20">
                {saveWorkspace.isPending ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                Save Changes
              </button>
            </div>
          </div>
        </div>
      </div>
    ),

    appearance: (
      <div className="space-y-6">
        <div>
          <h2 className="text-[18px] font-bold text-text-main mb-0.5">Appearance</h2>
          <p className="text-[13px] text-text-muted">Choose how Stone AIO looks for you.</p>
        </div>
        <div className="bg-surface border border-border rounded-[12px] overflow-hidden">
          <div className="px-6 py-5 border-b border-border bg-surface-hover/20">
            <h3 className="text-[13px] font-bold text-text-main">Theme</h3>
          </div>
          <div className="p-6">
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
              {themes.map((t: any) => (
                <button key={t.id} onClick={() => setTheme(t.id)}
                  className={`p-4 rounded-[10px] border-2 transition-all text-left ${theme === t.id ? 'border-primary ring-1 ring-primary/30' : 'border-border hover:border-text-muted/50'}`}>
                  <div className="flex gap-1 mb-3">
                    <div className="w-full h-14 rounded-[6px] overflow-hidden flex" style={{ background: t.preview.bg }}>
                      <div className="w-1/4 h-full" style={{ background: t.preview.surface }} />
                      <div className="flex-1 p-2">
                        <div className="h-2 rounded-full w-3/4 mb-1.5" style={{ background: t.preview.primary, opacity: 0.7 }} />
                        <div className="h-1.5 rounded-full w-1/2" style={{ background: t.preview.accent, opacity: 0.5 }} />
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-semibold text-text-main">{t.name}</span>
                    {theme === t.id && (
                      <div className="w-4 h-4 rounded-full bg-primary flex items-center justify-center">
                        <Check className="w-2.5 h-2.5 text-white" />
                      </div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    ),

    integrations: (
      <div className="space-y-6">
        <div>
          <h2 className="text-[18px] font-bold text-text-main mb-0.5">Integrations</h2>
          <p className="text-[13px] text-text-muted">Connect third-party services and email accounts to power your platform.</p>
        </div>
        <div className="space-y-3">
          {INTEGRATIONS.map(intg => {
            const isOAuthProvider = Boolean((intg as any).isChannelOAuth);
            const providerType = (intg as any).isChannelOAuth as string | undefined;
            const activeConns = providerType ? (channelConnections || []).filter((c: any) => c.provider === providerType) : [];
            const connected = isConnected(intg.id) || activeConns.length > 0;
            const isOpen = expandedIntegration === intg.id;
            const Icon = intg.icon;

            return (
              <motion.div key={intg.id} className="bg-surface border border-border rounded-[12px] overflow-hidden"
                animate={{ borderColor: isOpen ? 'var(--primary-border, rgba(82,103,125,0.5))' : 'var(--border)' }}>
                <div
                  className="flex items-center gap-4 px-5 py-4 cursor-pointer hover:bg-surface-hover/30 transition-colors"
                  onClick={() => setExpandedIntegration(isOpen ? null : intg.id)}
                >
                  <div className={`w-9 h-9 rounded-[8px] flex items-center justify-center shrink-0 ${intg.bg}`}>
                    <Icon className={`w-4.5 h-4.5 ${intg.color}`} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[14px] font-bold text-text-main">{intg.label}</span>
                      {connected && (
                        <span className="flex items-center gap-1 text-[10px] font-bold text-emerald-400 bg-emerald-400/10 px-2 py-0.5 rounded-full">
                          <CheckCircle2 className="w-2.5 h-2.5" /> {activeConns.length > 0 ? `${activeConns.length} Connected` : 'Connected'}
                        </span>
                      )}
                    </div>
                    <p className="text-[12px] text-text-muted mt-0.5">
                      {activeConns.length > 0
                        ? `Connected as ${activeConns.map((c: any) => c.email || c.label).join(', ')}`
                        : intg.desc}
                    </p>
                  </div>
                  <ChevronRight className={`w-4 h-4 text-text-muted transition-transform ${isOpen ? 'rotate-90' : ''}`} />
                </div>

                <AnimatePresence>
                  {isOpen && (
                    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }}>
                      <div className="px-5 pb-5 pt-0 border-t border-border space-y-5 mt-0 pt-4">
                        {isOAuthProvider ? (
                          <div className="space-y-4">
                            {/* Connected Accounts List */}
                            {activeConns.length > 0 ? (
                              <div className="space-y-2">
                                <p className="text-[11px] font-bold text-text-muted uppercase tracking-wider">Connected Accounts</p>
                                {activeConns.map((conn: any) => (
                                  <div key={conn.id} className="flex items-center justify-between p-3.5 rounded-xl border border-border/60 bg-bg shadow-sm">
                                    <div className="flex items-center gap-3">
                                      <div className="w-3 h-3 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.5)]" />
                                      <div>
                                        <div className="text-[13px] font-bold text-text-main">{conn.email || conn.label || 'Connected Account'}</div>
                                        <div className="text-[11px] text-emerald-400 font-semibold">Active & Ready (Sending & Receiving)</div>
                                      </div>
                                    </div>
                                    <button
                                      onClick={() => disconnectChannel.mutate(conn.id)}
                                      disabled={disconnectChannel.isPending}
                                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-bold border border-red-500/30 text-red-400 hover:bg-red-500/10 transition-colors"
                                    >
                                      <Unlink className="w-3.5 h-3.5" /> Disconnect
                                    </button>
                                  </div>
                                ))}

                                <div className="pt-2">
                                  <button
                                    onClick={() => providerType === 'gmail' ? channelConnectionsApi.connectGmail() : channelConnectionsApi.connectOutlook()}
                                    className="flex items-center gap-2 px-4 py-2 bg-surface hover:bg-surface-hover border border-border text-text-main rounded-lg text-[12px] font-bold transition-all shadow-sm"
                                  >
                                    <Plus className="w-3.5 h-3.5" /> Connect Another {providerType === 'gmail' ? 'Gmail' : 'Outlook'} Account
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="p-5 rounded-xl border border-border bg-bg/60 flex flex-col sm:flex-row items-center justify-between gap-4">
                                <div className="flex items-center gap-3.5">
                                  <div className={`w-11 h-11 rounded-xl ${intg.bg} flex items-center justify-center shrink-0`}>
                                    <Icon className={`w-5 h-5 ${intg.color}`} />
                                  </div>
                                  <div>
                                    <div className="text-[14px] font-bold text-text-main">Connect your {providerType === 'gmail' ? 'Gmail' : 'Outlook'} Account</div>
                                    <div className="text-[12px] text-text-muted mt-0.5">Authorizes Stone AIO to send & receive customer emails securely.</div>
                                  </div>
                                </div>
                                <button
                                  onClick={() => providerType === 'gmail' ? channelConnectionsApi.connectGmail() : channelConnectionsApi.connectOutlook()}
                                  className="flex items-center gap-2 px-5 py-2.5 bg-primary hover:bg-primary-hover text-white rounded-xl text-[13px] font-bold shadow-md transition-all shrink-0 cursor-pointer"
                                >
                                  <Mail className="w-4 h-4" /> Connect {providerType === 'gmail' ? 'Gmail' : 'Outlook'}
                                </button>
                              </div>
                            )}

                          </div>
                        ) : (
                          <div className="p-5 rounded-xl border border-border bg-bg/60 flex flex-col sm:flex-row items-center justify-between gap-4">
                            <div>
                              <div className="text-[14px] font-bold text-text-main">Manage SMS numbers</div>
                              <div className="text-[12px] text-text-muted mt-0.5">Twilio numbers are provisioned and managed in Conversations settings.</div>
                            </div>
                            <button
                              onClick={() => navigate('/conversations/settings/channels')}
                              className="flex items-center gap-2 px-5 py-2.5 bg-primary hover:bg-primary-hover text-white rounded-xl text-[13px] font-bold shadow-md transition-all shrink-0 cursor-pointer"
                            >
                              <Phone className="w-4 h-4" /> Manage SMS Numbers
                            </button>
                          </div>
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            );
          })}
        </div>
      </div>
    ),

    capture: <LeadCaptureKit />,

    notifications: (
      <div className="space-y-6">
        <div>
          <h2 className="text-[18px] font-bold text-text-main mb-0.5">Notifications</h2>
          <p className="text-[13px] text-text-muted">Control which platform events create notifications.</p>
        </div>
        <div className="bg-surface border border-border rounded-[12px] overflow-hidden">
          <div className="px-6 py-4 border-b border-border bg-surface-hover/20 flex items-center justify-between">
            <h3 className="text-[13px] font-bold text-text-main">In-App Notifications</h3>
            <button onClick={() => setNotifPrefs(p => Object.fromEntries(Object.keys(p).map(k => [k, true])))}
              className="text-[11px] text-primary hover:opacity-80 font-semibold">Enable all</button>
          </div>
          <div className="divide-y divide-border/40">
            {NOTIF_PREFS.map(item => (
              <div key={item.key} className="flex items-center justify-between px-6 py-4 hover:bg-surface-hover/20 transition-colors group">
                <div>
                  <div className="text-[13px] font-semibold text-text-main">{item.label}</div>
                  <div className="text-[11px] text-text-muted mt-0.5">{item.desc}</div>
                </div>
                <label className="relative inline-flex items-center cursor-pointer shrink-0">
                  <input type="checkbox" checked={notifPrefs[item.key] ?? true}
                    onChange={e => setNotifPrefs(p => ({ ...p, [item.key]: e.target.checked }))} className="sr-only peer" />
                  <div className="w-9 h-5 bg-border rounded-full peer peer-checked:bg-primary peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-surface after:rounded-full after:h-4 after:w-4 after:transition-all" />
                </label>
              </div>
            ))}
          </div>
          <div className="px-6 py-4 border-t border-border bg-surface-hover/20">
            <button onClick={() => saveNotifPrefs.mutate()} disabled={saveNotifPrefs.isPending}
              className="flex items-center gap-2 px-4 py-2 bg-primary text-white rounded-[6px] text-[13px] font-semibold hover:opacity-90 transition-opacity disabled:opacity-50">
              <Save className="w-3.5 h-3.5" /> Save Preferences
            </button>
          </div>
        </div>
      </div>
    ),

    team: (
      <div className="space-y-6">
        <div>
          <h2 className="text-[18px] font-bold text-text-main mb-0.5">Team</h2>
          <p className="text-[13px] text-text-muted">Manage workspace members and their roles.</p>
        </div>
        <div className="bg-surface border border-border rounded-[12px] overflow-hidden">
          <div className="px-6 py-4 border-b border-border bg-surface-hover/20 flex items-center justify-between">
            <h3 className="text-[13px] font-bold text-text-main">Members ({members.length})</h3>
            <button onClick={() => setShowInviteModal(true)} className="flex items-center gap-1.5 px-3 py-1.5 bg-primary text-white rounded-[6px] text-[12px] font-semibold hover:opacity-90 transition-opacity">
              <Plus className="w-3.5 h-3.5" /> Invite Member
            </button>
          </div>
          <div className="divide-y divide-border/40">
            {members.map((m: any) => (
              <div key={m.userId} className="flex items-center gap-4 px-6 py-4 hover:bg-surface-hover/20 transition-colors">
                <div className="w-9 h-9 rounded-full bg-primary/20 flex items-center justify-center text-sm font-bold text-primary shrink-0">
                  {(m.userId || '?').slice(0, 2).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] font-semibold text-text-main truncate">{m.userId}</div>
                  <div className="text-[11px] text-text-muted">Joined {m.createdAt ? new Date(m.createdAt).toLocaleDateString() : ''}</div>
                </div>
                <span className="px-2 py-0.5 text-[10px] font-bold bg-primary/10 text-primary rounded-full capitalize">{m.role}</span>
              </div>
            ))}
            {members.length === 0 && (
              <div className="px-6 py-12 text-center">
                <div className="w-12 h-12 bg-surface-hover rounded-full flex items-center justify-center mx-auto mb-3">
                  <Users className="w-6 h-6 text-text-muted" />
                </div>
                <p className="text-[14px] font-semibold text-text-main mb-1">Just you for now</p>
                <p className="text-[12px] text-text-muted">Invite team members to collaborate.</p>
              </div>
            )}
          </div>
        </div>
        {pendingInvites.length > 0 && (
          <div className="bg-surface border border-border rounded-[12px] overflow-hidden">
            <div className="px-6 py-4 border-b border-border bg-surface-hover/20">
              <h3 className="text-[13px] font-bold text-text-main">Pending invites ({pendingInvites.length})</h3>
            </div>
            <div className="divide-y divide-border/40">
              {pendingInvites.map((inv: any) => (
                <div key={inv.id} className="flex items-center gap-4 px-6 py-4 hover:bg-surface-hover/20 transition-colors">
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] font-semibold text-text-main truncate">{inv.email}</div>
                    <div className="text-[11px] text-text-muted">Expires {inv.expiresAt ? new Date(inv.expiresAt).toLocaleDateString() : ''}</div>
                  </div>
                  <span className="px-2 py-0.5 text-[10px] font-bold bg-amber-500/10 text-amber-400 rounded-full capitalize">{inv.role}</span>
                  <button
                    onClick={() => revokeInvite.mutate(inv.id)}
                    disabled={revokeInvite.isPending}
                    className="px-2.5 py-1 border border-border rounded-[6px] text-[11px] font-semibold text-text-muted hover:text-red-400 hover:border-red-400/40 transition-colors"
                  >
                    Revoke
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    ),

    security: (
      <div className="space-y-6">
        <div>
          <h2 className="text-[18px] font-bold text-text-main mb-0.5">Security</h2>
          <p className="text-[13px] text-text-muted">Manage password, 2FA, and active sessions.</p>
        </div>
        <div className="bg-surface border border-border rounded-[12px] overflow-hidden">
          <div className="divide-y divide-border/40">
            <div className="flex items-center justify-between px-6 py-5 hover:bg-surface-hover/20 transition-colors">
              <div>
                <div className="text-[13px] font-semibold text-text-main">Change Password</div>
                <div className="text-[11px] text-text-muted mt-0.5">Update your account password</div>
              </div>
              <button onClick={() => setShowPasswordModal(true)} className="px-3 py-1.5 border border-border rounded-[6px] text-[12px] font-semibold text-text-muted hover:text-text-main hover:border-primary/40 transition-colors">Change</button>
            </div>
            <div className="flex items-center justify-between px-6 py-5 hover:bg-surface-hover/20 transition-colors">
              <div>
                <div className="text-[13px] font-semibold text-text-main">Two-Factor Authentication {twoFAStatus?.enabled && <span className="text-[10px] font-bold text-green bg-green/10 px-2 py-0.5 rounded-full ml-1">Enabled</span>}</div>
                <div className="text-[11px] text-text-muted mt-0.5">2FA adds an extra layer of security</div>
              </div>
              {twoFAStatus?.enabled ? (
                <button onClick={() => { setTwoFAMode('disable'); setTwoFACode(''); setTwoFASetup(null); setShowTwoFAModal(true); }} className="px-3 py-1.5 border border-border rounded-[6px] text-[12px] font-semibold text-text-muted hover:text-text-main hover:border-primary/40 transition-colors">Disable</button>
              ) : (
                <button onClick={() => { setTwoFAMode('enable'); apiFetch('/api/settings/2fa/setup').then(r => r.json()).then(d => { setTwoFASetup(d); setShowTwoFAModal(true); }); }} className="px-3 py-1.5 border border-border rounded-[6px] text-[12px] font-semibold text-text-muted hover:text-text-main hover:border-primary/40 transition-colors">Enable</button>
              )}
            </div>
            <div className="flex items-center justify-between px-6 py-5 hover:bg-surface-hover/20 transition-colors">
              <div>
                <div className="text-[13px] font-semibold text-text-main">Require two-factor authentication</div>
                <div className="text-[11px] text-text-muted mt-0.5">Every member must set up 2FA before they can use the workspace</div>
              </div>
              <button
                onClick={() => toggleRequire2FA.mutate(!workspaceData?.requireTwoFactor)}
                disabled={toggleRequire2FA.isPending}
                className={`relative w-11 h-6 rounded-full transition-colors shrink-0 disabled:opacity-50 ${workspaceData?.requireTwoFactor ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'}`}
                aria-label={workspaceData?.requireTwoFactor ? 'Turn off workspace 2FA requirement' : 'Require 2FA for all members'}
              >
                <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${workspaceData?.requireTwoFactor ? 'translate-x-5' : 'translate-x-0'}`} />
              </button>
            </div>
            <div className="flex items-center justify-between px-6 py-5 hover:bg-surface-hover/20 transition-colors">
              <div>
                <div className="text-[13px] font-semibold text-text-main">Active Sessions</div>
                <div className="text-[11px] text-text-muted mt-0.5">Manage where you are logged in</div>
              </div>
              <button onClick={() => { apiFetch('/api/settings/sessions').then(async r => { const d = await r.json().catch(() => null); if (!r.ok) { toast('error', 'Could not load sessions', d?.error || 'Sessions are unavailable'); return; } setSessions(Array.isArray(d) ? d : []); setShowSessionsModal(true); }); }} className="px-3 py-1.5 border border-border rounded-[6px] text-[12px] font-semibold text-text-muted hover:text-text-main hover:border-primary/40 transition-colors">View</button>
            </div>
          </div>
        </div>
      </div>
    ),
    // Data & Privacy (complete-platform item 5 — GDPR).
    privacy: <DataPrivacySettings workspaceName={workspaceData?.name} />,
  };

  // ── Modals ────────────────────────────────────────────────────────────────
  const modalBase = 'fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4';
  const card = 'bg-surface border border-border rounded-[16px] w-full max-w-md p-6 shadow-2xl';

  return (
    <>
      {/* Invite Member Modal */}
      {showInviteModal && (
        <div className={modalBase} onClick={() => setShowInviteModal(false)}>
          <div className={card} onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-[16px] font-bold text-text-main">Invite Team Member</h3>
              <button onClick={() => setShowInviteModal(false)} className="text-text-muted hover:text-text-main"><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-4">
              <div>
                <label className="text-[11px] font-bold text-text-muted uppercase tracking-wider block mb-1.5">Email Address</label>
                <input type="email" value={inviteEmail} onChange={e => setInviteEmail(e.target.value)} placeholder="colleague@company.com"
                  className="w-full px-3 py-2 bg-bg border border-border rounded-[6px] text-[13px] focus:outline-none focus:border-primary" />
              </div>
              <div>
                <label className="text-[11px] font-bold text-text-muted uppercase tracking-wider block mb-1.5">Role</label>
                <select value={inviteRole} onChange={e => setInviteRole(e.target.value)} className="w-full px-3 py-2 bg-bg border border-border rounded-[6px] text-[13px] focus:outline-none focus:border-primary">
                  <option value="member">Member</option>
                  <option value="admin">Admin</option>
                  <option value="viewer">Viewer</option>
                </select>
              </div>
            </div>
            <div className="flex gap-3 mt-6">
              <button onClick={() => setShowInviteModal(false)} className="flex-1 px-4 py-2 border border-border rounded-[8px] text-[13px] font-semibold text-text-muted hover:bg-surface-hover">Cancel</button>
              <button onClick={() => { if (inviteEmail) inviteMember.mutate({ email: inviteEmail, role: inviteRole }); }} disabled={!inviteEmail || inviteMember.isPending}
                className="flex-1 px-4 py-2 bg-primary text-white rounded-[8px] text-[13px] font-semibold hover:opacity-90 disabled:opacity-50 flex items-center justify-center gap-2">
                {inviteMember.isPending ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Sending...</> : 'Send Invite'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Change Password Modal */}
      {showPasswordModal && (
        <div className={modalBase} onClick={() => setShowPasswordModal(false)}>
          <div className={card} onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-[16px] font-bold text-text-main">Change Password</h3>
              <button onClick={() => setShowPasswordModal(false)} className="text-text-muted hover:text-text-main"><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-4">
              {(['current', 'next', 'confirm'] as const).map(k => (
                <div key={k}>
                  <label className="text-[11px] font-bold text-text-muted uppercase tracking-wider block mb-1.5">
                    {k === 'current' ? 'Current Password' : k === 'next' ? 'New Password' : 'Confirm New Password'}
                  </label>
                  <input type="password" value={pwForm[k]} onChange={e => setPwForm(p => ({ ...p, [k]: e.target.value }))}
                    className="w-full px-3 py-2 bg-bg border border-border rounded-[6px] text-[13px] focus:outline-none focus:border-primary" />
                </div>
              ))}
            </div>
            <div className="flex gap-3 mt-6">
              <button onClick={() => setShowPasswordModal(false)} className="flex-1 px-4 py-2 border border-border rounded-[8px] text-[13px] font-semibold text-text-muted hover:bg-surface-hover">Cancel</button>
              <button
                onClick={() => {
                  if (pwForm.next !== pwForm.confirm) { toast('error', 'Passwords do not match'); return; }
                  changePassword.mutate({ currentPassword: pwForm.current, newPassword: pwForm.next });
                }}
                disabled={!pwForm.current || !pwForm.next || changePassword.isPending}
                className="flex-1 px-4 py-2 bg-primary text-white rounded-[8px] text-[13px] font-semibold hover:opacity-90 disabled:opacity-50 flex items-center justify-center gap-2">
                {changePassword.isPending ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Updating...</> : 'Update Password'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2FA Setup / Disable Modal */}
      {showTwoFAModal && (twoFAMode === 'disable' || twoFASetup) && (
        <div className={modalBase} onClick={() => setShowTwoFAModal(false)}>
          <div className={card} onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-[16px] font-bold text-text-main">{twoFAMode === 'disable' ? 'Disable Two-Factor Auth' : 'Enable Two-Factor Auth'}</h3>
              <button onClick={() => setShowTwoFAModal(false)} className="text-text-muted hover:text-text-main"><X className="w-4 h-4" /></button>
            </div>
            {twoFAMode === 'enable' && twoFASetup ? (
              <>
                <p className="text-[12px] text-text-muted mb-4">Scan this QR code with your authenticator app (Google Authenticator, Authy, etc.).</p>
                <div className="flex justify-center mb-4">
                  <img src={twoFASetup.qrCodeUrl} alt="2FA QR Code" className="w-48 h-48 rounded-lg border border-border" />
                </div>
                <p className="text-[11px] text-text-muted text-center mb-4">Manual key: <code className="font-mono text-primary">{twoFASetup.secret}</code></p>
              </>
            ) : (
              <p className="text-[12px] text-text-muted mb-4">Enter the current code from your authenticator app to disable two-factor authentication.</p>
            )}
            <div>
              <label className="text-[11px] font-bold text-text-muted uppercase tracking-wider block mb-1.5">Verification Code</label>
              <input type="text" maxLength={6} value={twoFACode} onChange={e => setTwoFACode(e.target.value.replace(/\D/g, ''))}
                placeholder="000000" className="w-full px-3 py-2 bg-bg border border-border rounded-[6px] text-[13px] font-mono tracking-widest text-center focus:outline-none focus:border-primary" />
            </div>
            <div className="flex gap-3 mt-6">
              <button onClick={() => setShowTwoFAModal(false)} className="flex-1 px-4 py-2 border border-border rounded-[8px] text-[13px] font-semibold text-text-muted hover:bg-surface-hover">Cancel</button>
              {twoFAMode === 'disable' ? (
                <button
                  onClick={() => apiFetch('/api/settings/2fa', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: twoFACode }) }).then(async r => { const d = await r.json().catch(() => null); if (r.ok && d?.success) { toast('success', '2FA disabled'); setShowTwoFAModal(false); qc.invalidateQueries({ queryKey: ['settings', '2fa-status'] }); } else toast('error', 'Could not disable 2FA', d?.error || 'Invalid code'); })}
                  disabled={twoFACode.length !== 6}
                  className="flex-1 px-4 py-2 bg-primary text-white rounded-[8px] text-[13px] font-semibold hover:opacity-90 disabled:opacity-50">
                  Disable 2FA
                </button>
              ) : (
                <button
                  onClick={() => apiFetch('/api/settings/2fa/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: twoFACode }) }).then(async r => { const d = await r.json().catch(() => null); if (r.ok && d?.success) { toast('success', '2FA enabled!'); setShowTwoFAModal(false); qc.invalidateQueries({ queryKey: ['settings', '2fa-status'] }); } else toast('error', 'Invalid code', d?.error || 'Check your authenticator app and try again'); })}
                  disabled={twoFACode.length !== 6}
                  className="flex-1 px-4 py-2 bg-primary text-white rounded-[8px] text-[13px] font-semibold hover:opacity-90 disabled:opacity-50">
                  Verify & Enable
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Active Sessions Modal */}
      {showSessionsModal && (
        <div className={modalBase} onClick={() => setShowSessionsModal(false)}>
          <div className={card} onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-[16px] font-bold text-text-main">Active Sessions</h3>
              <button onClick={() => setShowSessionsModal(false)} className="text-text-muted hover:text-text-main"><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-3">
              {sessions.length === 0 && (
                <p className="text-[12px] text-text-muted text-center py-4">No active sessions found.</p>
              )}
              {sessions.map((s: any) => (
                <div key={s.id} className="flex items-center gap-3 p-3 bg-bg border border-border rounded-[8px]">
                  <Monitor className="w-4 h-4 text-text-muted shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] font-semibold text-text-main flex items-center gap-2">
                      Session {String(s.id).slice(0, 8)}… {s.isCurrent && <span className="text-[10px] font-bold text-green bg-green/10 px-2 py-0.5 rounded-full">Current</span>}
                    </div>
                    <div className="text-[11px] text-text-muted">{s.lastActiveAt ? `Last active ${new Date(s.lastActiveAt).toLocaleString()}` : `Status: ${s.status || 'active'}`}</div>
                  </div>
                  {!s.isCurrent && (
                    <button onClick={() => apiFetch(`/api/settings/sessions/${s.id}`, { method: 'DELETE' }).then(async r => { const d = await r.json().catch(() => null); if (!r.ok) { toast('error', 'Could not revoke session', d?.error || 'Failed'); return; } setSessions(p => p.filter(x => x.id !== s.id)); toast('success', 'Session revoked'); })} className="text-red hover:bg-red/10 p-1.5 rounded-lg transition-colors">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <button onClick={() => setShowSessionsModal(false)} className="w-full mt-4 px-4 py-2 border border-border rounded-[8px] text-[13px] font-semibold text-text-muted hover:bg-surface-hover">Close</button>
          </div>
        </div>
      )}

      <div className="flex-1 flex overflow-hidden bg-bg">
        {/* Left sidebar */}
        <div className="w-[220px] shrink-0 border-r border-border bg-surface/30 flex flex-col overflow-y-auto">
          <div className="p-4 border-b border-border">
            <h2 className="text-[15px] font-bold text-text-main">Settings</h2>
            <p className="text-[11px] text-text-muted mt-0.5">Manage workspace preferences</p>
          </div>
          <nav className="p-3 space-y-0.5">
            {visibleTabs.map(tab => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  onClick={() => {
                    setActiveTab(tab.id);
                    setSearchParams({ tab: tab.id }, { replace: true });
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-[7px] text-[13px] transition-all text-left ${
                    activeTab === tab.id
                      ? 'bg-primary/10 text-primary font-semibold border border-primary/20'
                      : 'text-text-muted hover:bg-surface-hover hover:text-text-main'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 sm:p-8">
          <div className={activeTab === 'billing' || activeTab === 'outreach' || activeTab === 'admin-access' || activeTab === 'feedback' ? 'w-full max-w-5xl mx-auto' : 'max-w-[680px]'}>
            <AnimatePresence mode="wait">
              <motion.div
                key={activeTab}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18 }}
              >
                {tabContent[activeTab]}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </>
  );
}
