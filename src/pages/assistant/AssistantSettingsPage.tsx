import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Shield, Sliders, Brain,
  AlertTriangle, Check, Loader2, Download, Trash2
} from '../../components/shared/icons';
import {
  assistantApi,
  type AssistantSettings,
  type AssistantWorkspaceSettings
} from '../../lib/api/assistant';
import { PageFrame } from '../../components/shared';

export default function AssistantSettingsPage() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<'personal' | 'workspace'>('personal');

  // Personal state
  const [personalSettings, setPersonalSettings] = useState<AssistantSettings>({
    defaultMode: 'ask',
    thinking: 'auto',
    voice: 'default',
    speed: 1.0,
    memoryEnabled: true,
    pastChatSearch: true,
    notify: {
      research: true,
      scheduled: true,
      approvals: true,
    },
  });

  // Workspace state
  const [workspaceSettings, setWorkspaceSettings] = useState<AssistantWorkspaceSettings>({
    id: '',
    workspaceId: '',
    maxMode: 'full',
    fullAutonomyRoles: ['owner', 'admin'],
    requireApprovalFor: {
      email_send: true,
      bulk_change: true,
      destructive_delete: true,
    },
    bulkThreshold: 25,
    dailyLimits: {
      messages: 200,
      deep_research: 20,
    },
    enabled: true,
    createdAt: '',
    updatedAt: '',
  });

  const [loading, setLoading] = useState(true);
  const [savingPersonal, setSavingPersonal] = useState(false);
  const [savingWorkspace, setSavingWorkspace] = useState(false);
  const [personalSaved, setPersonalSaved] = useState(false);
  const [workspaceSaved, setWorkspaceSaved] = useState(false);
  const [workspaceAdminAllowed, setWorkspaceAdminAllowed] = useState(true);
  // Load/save failures are VISIBLE and save stays disabled until the
  // load succeeds (Phase 2 Slice 5) — the old page silently fell back
  // to defaults and let Save overwrite real settings with them.
  const [personalLoadError, setPersonalLoadError] = useState<string | null>(null);
  const [workspaceLoadError, setWorkspaceLoadError] = useState<string | null>(null);
  const [personalSaveError, setPersonalSaveError] = useState<string | null>(null);
  const [workspaceSaveError, setWorkspaceSaveError] = useState<string | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingChats, setDeletingChats] = useState(false);
  // precision-escape: every modal on this page closes on Escape,
  // matching McDialog / inbox modals.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setDeleteConfirmOpen(false); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);


  useEffect(() => {
    async function load() {
      setLoading(true);
      try {
        const p = await assistantApi.getSettings();
        if (p) setPersonalSettings(p);
      } catch (err: any) {
        setPersonalLoadError(err?.response?.data?.error || err?.message || 'Could not load your assistant settings.');
      }

      try {
        const w = await assistantApi.getWorkspaceSettings();
        if (w) {
          setWorkspaceSettings(w);
          setWorkspaceAdminAllowed(true);
        }
      } catch (err: any) {
        if (err?.response?.status === 403 || err?.status === 403) {
          setWorkspaceAdminAllowed(false);
        } else {
          setWorkspaceLoadError(err?.response?.data?.error || err?.message || 'Could not load workspace governance settings.');
        }
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  const handleSavePersonal = async () => {
    setSavingPersonal(true);
    setPersonalSaved(false);
    setPersonalSaveError(null);
    try {
      await assistantApi.updateSettings(personalSettings);
      setPersonalSaved(true);
      setTimeout(() => setPersonalSaved(false), 2500);
    } catch (err: any) {
      setPersonalSaveError(err?.response?.data?.error || err?.message || 'Could not save. Your settings were not changed.');
    } finally {
      setSavingPersonal(false);
    }
  };

  const handleSaveWorkspace = async () => {
    setSavingWorkspace(true);
    setWorkspaceSaved(false);
    setWorkspaceSaveError(null);
    try {
      await assistantApi.updateWorkspaceSettings(workspaceSettings);
      setWorkspaceSaved(true);
      setTimeout(() => setWorkspaceSaved(false), 2500);
    } catch (err: any) {
      setWorkspaceSaveError(err?.response?.data?.error || err?.message || 'Could not save. Governance settings were not changed.');
    } finally {
      setSavingWorkspace(false);
    }
  };

  const handleExportChats = async () => {
    try {
      const convos = await assistantApi.listConversations();
      const blob = new Blob([JSON.stringify(convos, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `stone-ai-chats-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Export chats failed:', err);
    }
  };

  const handleDeleteAllChats = async () => {
    if (deleteConfirmText.trim() !== 'DELETE') return;
    setDeletingChats(true);
    try {
      const convos = await assistantApi.listConversations();
      for (const c of convos.items) {
        await assistantApi.deleteConversation(c.id);
      }
      setDeleteConfirmOpen(false);
      setDeleteConfirmText('');
      navigate('/assistant');
    } catch (err) {
      console.error('Delete all chats failed:', err);
    } finally {
      setDeletingChats(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-bg text-text-muted">
        <Loader2 className="w-6 h-6 animate-spin text-text-main" />
        <span className="ml-2 text-sm">Loading assistant settings...</span>
      </div>
    );
  }

  return (
    <PageFrame
      tabs={[{id:'personal',label:'Personal'},{id:'workspace',label:'Workspace Governance'}]}
      activeTab={activeTab}
      onTabChange={(id)=>setActiveTab(id as typeof activeTab)}
      menuGroups={[{label:'Setup',items:[{id:'back',label:'Back to AI Agent',onSelect:()=>navigate('/assistant')}]}]}
    >
      <div className="flex-1 min-h-0 overflow-y-auto bg-bg text-text-main">

      {/* Body Content */}
      <main className="flex-1 max-w-4xl w-full mx-auto p-6 md:p-8 space-y-8">
        {activeTab === 'personal' ? (
          /* ── PERSONAL SETTINGS TAB ───────────────────────────────────────── */
          <div className="space-y-6">
            <div>
              <h2 className="text-title font-semibold tracking-tight">Personal Preferences</h2>
              <p className="text-xs text-text-muted mt-0.5">
                Configure your default interactions, autonomy, and memory for Stone AI.
              </p>
            </div>

            {/* Default Access Mode */}
            <section className="bg-surface rounded-[var(--radius-panel)] border border-border/60 p-5 space-y-4">
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="text-sm font-medium">Default Access Mode</h3>
                  <p className="text-xs text-text-muted mt-0.5">
                    How much autonomous authority Stone AI has at the start of new conversations.
                  </p>
                </div>
                <Sliders className="w-4 h-4 text-text-muted" />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5">
                {[
                  { id: 'ask', label: 'Ask each time', desc: 'Prompts for confirmation before taking action' },
                  { id: 'read_only', label: 'Read-only', desc: 'Can view contacts & analytics, no changes made' },
                  { id: 'draft', label: 'Draft', desc: 'Prepares items as drafts requiring your approval' },
                  { id: 'full', label: 'Full autonomy', desc: 'Takes direct actions immediately when requested' },
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setPersonalSettings({ ...personalSettings, defaultMode: item.id as any })}
                    aria-pressed={personalSettings.defaultMode === item.id}
                    className={`p-3 rounded-[var(--radius-panel)] border text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 ${
                      personalSettings.defaultMode === item.id
                        ? 'border-white/30 bg-[var(--ds-selected)]'
                        : 'border-border/60 hover:bg-surface-hover/60'
                    }`}
                  >
                    <div className="font-medium text-xs text-text-main">{item.label}</div>
                    <div className="text-caption text-text-muted mt-1 leading-snug">{item.desc}</div>
                  </button>
                ))}
              </div>
            </section>

            {/* Thinking */}
            <section className="bg-surface rounded-[var(--radius-panel)] border border-border/60 p-5 space-y-4">
                <div className="flex items-start justify-between">
                  <h3 className="text-sm font-medium">Thinking Mode</h3>
                  <Brain className="w-4 h-4 text-text-muted" />
                </div>
                <p className="text-xs text-text-muted leading-relaxed">
                  Extended thinking provides deep step-by-step reasoning on complex logic and multi-step plans.
                </p>
                <div className="flex gap-2">
                  {(['auto', 'extended'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setPersonalSettings({ ...personalSettings, thinking: t })}
                      className={`flex-1 h-8 px-3 rounded-[var(--radius-control)] border text-xs font-medium capitalize transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 ${
                        personalSettings.thinking === t
                          ? 'border-transparent bg-[var(--ds-selected)] text-text-main'
                          : 'border-border/60  '
                      }`}
                    >
                      {t} Thinking
                    </button>
                  ))}
                </div>
            </section>

            {/* Memory & Past Chat Search */}
            <section className="bg-surface rounded-[var(--radius-panel)] border border-border/60 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-medium">Memory & Context</h3>
                  <p className="text-xs text-text-muted mt-0.5">
                    Controls whether Stone AI remembers cross-chat details and indexes past conversations.
                  </p>
                </div>
                <Brain className="w-4 h-4 text-text-muted" />
              </div>

              <div className="space-y-3 pt-1">
                <label className="flex items-center justify-between p-3 rounded-[var(--radius-panel)] bg-surface-hover/40 border border-border/40 cursor-pointer">
                  <div>
                    <div className="text-xs font-medium text-text-main">Cross-Session Memory</div>
                    <div className="text-caption text-text-muted">
                      Remember key facts and user preferences across conversations
                    </div>
                  </div>
                  <span className="relative inline-flex shrink-0 items-center">
                    <input
                      type="checkbox"
                      checked={personalSettings.memoryEnabled}
                      onChange={(e) => setPersonalSettings({ ...personalSettings, memoryEnabled: e.target.checked })}
                      className="peer sr-only"
                    />
                    <span aria-hidden className="block h-6 w-11 rounded-full border border-border bg-surface-hover transition-colors peer-checked:bg-white peer-focus-visible:ring-2 peer-focus-visible:ring-white/40 after:absolute after:left-[2px] after:top-[2px] after:h-5 after:w-5 after:rounded-full after:border after:border-border after:bg-[var(--ds-button-bg)] after:transition-all peer-checked:after:translate-x-full peer-checked:after:border-white peer-checked:after:bg-black" />
                  </span>
                </label>

              </div>
            </section>

            {/* Data Controls & Privacy */}
            <section className="bg-surface rounded-[var(--radius-panel)] border border-border/60 p-5 space-y-4">
              <h3 className="text-sm font-medium">Data Controls & Retention</h3>
              <p className="text-xs text-text-muted leading-relaxed">
                Your conversations remain stored securely until you delete them. Deleting a chat permanently deletes its messages and uploaded attachments. Immutable audit logs of executed platform actions are retained for workspace security.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleExportChats}
                  className="flex h-8 items-center gap-2 px-3.5 rounded-[var(--radius-control)] border border-transparent bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export my chats</span>
                </button>

                <button
                  type="button"
                  onClick={() => setDeleteConfirmOpen(true)}
                  className="flex h-8 items-center gap-2 px-3.5 rounded-[var(--radius-control)] bg-[var(--ds-danger-bg)] text-[var(--ds-danger)] border border-transparent text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete all my chats</span>
                </button>
              </div>
            </section>

            {(personalLoadError || personalSaveError) && (
              <div className="rounded-[var(--radius-panel)] border border-transparent bg-[var(--ds-danger-bg)] px-5 py-4">
                <p className="text-xs text-[var(--ds-danger)]">{personalLoadError || personalSaveError}</p>
                {personalLoadError && (
                  <p className="text-caption text-text-muted mt-1">Saving is disabled until your real settings load, so defaults can't overwrite them. Refresh to retry.</p>
                )}
              </div>
            )}

            {/* Save Button */}
            <div className="flex items-center justify-end gap-3 pt-2">
              {personalSaved && (
                <span className="flex items-center gap-1.5 text-xs text-[var(--ds-success)] font-medium animate-in fade-in">
                  <Check className="w-3.5 h-3.5" /> Saved successfully
                </span>
              )}
              <button
                type="button"
                onClick={handleSavePersonal}
                disabled={savingPersonal || !!personalLoadError}
                className="flex items-center gap-2 px-5 py-2 rounded-[var(--radius-panel)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] text-xs font-medium hover:bg-[var(--ds-button-hover)] transition-colors  disabled:opacity-60"
              >
                {savingPersonal ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                <span>Save Preferences</span>
              </button>
            </div>
          </div>
        ) : (
          /* ── WORKSPACE GOVERNANCE TAB ─────────────────────────────────────── */
          <div className="space-y-6">
            <div>
              <div className="flex items-center gap-2">
                <Shield className="w-5 h-5 text-[var(--ds-warning)]" />
                <h2 className="text-title font-semibold tracking-tight">Enterprise Assistant Governance</h2>
              </div>
              <p className="text-xs text-text-muted mt-0.5">
                Set boundaries, maximum autonomous capabilities, and confirmation policies for all workspace members.
              </p>
            </div>

            {!workspaceAdminAllowed ? (
              <div className="p-6 rounded-[var(--radius-panel)] bg-[var(--ds-warning-bg)] border border-transparent text-text-main space-y-2">
                <div className="flex items-center gap-2 font-medium text-sm text-[var(--ds-warning)]">
                  <AlertTriangle className="w-4 h-4" />
                  <span>Admin Access Required</span>
                </div>
                <p className="text-xs text-text-muted leading-relaxed">
                  Only workspace administrators and owners have authorization to modify assistant governance policies.
                  Please reach out to your workspace administrator if changes are required.
                </p>
              </div>
            ) : (
              <>
                {/* Master Assistant Toggle */}
                <section className="bg-surface rounded-[var(--radius-panel)] border border-border/60 p-5 flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-medium">Stone AI Status for Workspace</h3>
                    <p className="text-xs text-text-muted mt-0.5">
                      When turned off, the AI Assistant is hidden and inaccessible for all members in this workspace.
                    </p>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={workspaceSettings.enabled}
                      onChange={(e) => setWorkspaceSettings({ ...workspaceSettings, enabled: e.target.checked })}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-surface-hover border border-border peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-[var(--ds-button-bg)] after:border-border after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:bg-black peer-focus-visible:ring-2 peer-focus-visible:ring-white/40 peer-checked:bg-white"></div>
                  </label>
                </section>

                {/* Maximum Mode Cap */}
                <section className="bg-surface rounded-[var(--radius-panel)] border border-border/60 p-5 space-y-4">
                  <div>
                    <h3 className="text-sm font-medium">Maximum Access Mode Ceiling</h3>
                    <p className="text-xs text-text-muted mt-0.5">
                      Caps the highest access mode any workspace user can ever select.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {[
                      { id: 'read_only', label: 'Read-only Cap', desc: 'No user can ever write or mutate data via AI' },
                      { id: 'draft', label: 'Draft Cap', desc: 'Users can generate drafts, but full autonomy is blocked' },
                      { id: 'full', label: 'Full Autonomy Allowed', desc: 'Allowed users can operate with zero confirmation gates' },
                    ].map((cap) => (
                      <button
                        key={cap.id}
                        type="button"
                        onClick={() => setWorkspaceSettings({ ...workspaceSettings, maxMode: cap.id })}
                        className={`p-3.5 rounded-[var(--radius-panel)] border text-left transition-all ${
                          workspaceSettings.maxMode === cap.id
                            ? 'border-transparent bg-[var(--ds-selected)] '
                            : 'border-border/60 hover:bg-surface-hover/60'
                        }`}
                      >
                        <div className="font-medium text-xs text-text-main">{cap.label}</div>
                        <div className="text-caption text-text-muted mt-1 leading-snug">{cap.desc}</div>
                      </button>
                    ))}
                  </div>
                </section>

                {/* Bulk Threshold */}
                <section className="bg-surface rounded-[var(--radius-panel)] border border-border/60 p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-medium">Bulk Action Threshold</h3>
                      <p className="text-xs text-text-muted mt-0.5">
                        Any operation impacting more than this number of records requires a bulk confirmation card.
                      </p>
                    </div>
                    <span className="font-mono text-sm font-semibold text-text-main px-3 py-1 bg-[var(--ds-selected)] rounded-[var(--radius-control)]">
                      {workspaceSettings.bulkThreshold} records
                    </span>
                  </div>

                  <input
                    type="range"
                    min="5"
                    max="100"
                    step="5"
                    value={workspaceSettings.bulkThreshold || 25}
                    onChange={(e) =>
                      setWorkspaceSettings({
                        ...workspaceSettings,
                        bulkThreshold: parseInt(e.target.value, 10),
                      })
                    }
                    className="w-full accent-white cursor-pointer mt-2"
                  />
                </section>

                {(workspaceLoadError || workspaceSaveError) && (
                  <div className="rounded-[var(--radius-panel)] border border-transparent bg-[var(--ds-danger-bg)] px-5 py-4">
                    <p className="text-xs text-[var(--ds-danger)]">{workspaceLoadError || workspaceSaveError}</p>
                    {workspaceLoadError && (
                      <p className="text-caption text-text-muted mt-1">Saving is disabled until the real governance settings load. Refresh to retry.</p>
                    )}
                  </div>
                )}

                {/* Save Button */}
                <div className="flex items-center justify-end gap-3 pt-2">
                  {workspaceSaved && (
                    <span className="flex items-center gap-1.5 text-xs text-[var(--ds-success)] font-medium animate-in fade-in">
                      <Check className="w-3.5 h-3.5" /> Workspace governance saved
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={handleSaveWorkspace}
                    disabled={savingWorkspace || !!workspaceLoadError}
                    className="flex items-center gap-2 px-5 py-2 rounded-[var(--radius-panel)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] text-xs font-medium hover:bg-[var(--ds-button-hover)] transition-colors  disabled:opacity-60"
                  >
                    {savingWorkspace ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                    <span>Save Governance</span>
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </main>

      {/* Delete All Chats Confirmation Dialog */}
      {deleteConfirmOpen && (
        <div className="fixed inset-0 bg-[var(--ds-overlay)] backdrop-blur-[3px] z-50 flex items-center justify-center p-4 animate-in fade-in" role="dialog" aria-modal="true" aria-label="Delete all conversations" onMouseDown={(e) => { if (e.target === e.currentTarget) setDeleteConfirmOpen(false); }}>
          <div className="w-full max-w-sm rounded-[var(--radius-panel)] bg-surface border border-border p-5  space-y-4">
            <h3 className="text-body-lg font-semibold text-text-main flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-[var(--ds-danger)]" />
              <span>Delete all conversations?</span>
            </h3>
            <p className="text-xs text-text-muted leading-relaxed">
              This will permanently delete all your assistant chat history across all sessions. This action cannot be undone.
            </p>
            <div>
              <label className="text-caption text-text-muted block mb-1">
                Type <strong className="text-[var(--ds-danger)]">DELETE</strong> to confirm:
              </label>
              <input
                type="text"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="DELETE"
                className="h-9 w-full bg-surface-hover border border-border rounded-[var(--radius-control)] px-3 text-xs text-text-main outline-none focus:border-[var(--ds-focus-ring)]"
              />
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  setDeleteConfirmOpen(false);
                  setDeleteConfirmText('');
                }}
                className="h-8 px-3.5 rounded-[var(--radius-control)] border border-border/60 text-text-muted hover:bg-surface-hover hover:text-text-main text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteAllChats}
                disabled={deleteConfirmText.trim() !== 'DELETE' || deletingChats}
                className="flex h-8 items-center gap-1.5 px-3.5 rounded-[var(--radius-control)] bg-[var(--ds-danger-bg)] text-[var(--ds-danger)] text-xs font-semibold transition-colors disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
              >
                {deletingChats ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                <span>Permanently Delete</span>
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
    </PageFrame>
  );
}
