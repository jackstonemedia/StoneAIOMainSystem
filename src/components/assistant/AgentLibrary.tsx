import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bot, Mail, TrendingUp, Search, ShieldCheck, CalendarClock, Plus, X,
  KeyRound, Archive, Globe, Lock, Check, Loader2, Pencil, TerminalSquare, Box,
} from 'lucide-react';
import {
  assistantApi,
  type AssistantProject,
  type AssistantWorkspaceSettings,
} from '../../lib/api/assistant';
import type { AccessMode } from './AssistantComposer';

/**
 * Agents library (Macro-standard layout, Stone data).
 *
 * Honest wiring, traced 2026-12-30 against src/lib/api/assistant.ts:
 * - "Stone agents" are built-in presets. Using one sets the real access
 *   mode + thinking tier and prefills the composer — there is no separate
 *   agents backend, so nothing here pretends to persist an agent record.
 * - "Your agents" are AssistantProjects (the real persisted entity with
 *   name / description / instructions / visibility / archivedAt). Create,
 *   visibility, and archive/restore go through the live projects API.
 * - Auto-approve toggles are the inverse of the real workspace
 *   `requireApprovalFor` settings. Turning one ON (dropping an approval
 *   gate) always asks for confirmation first.
 * - Bring-your-own-key has no backend yet: rows are shown disabled with
 *   that stated plainly instead of a fake save.
 */

export interface StoneAgentPreset {
  id: string;
  name: string;
  description: string;
  icon: React.ReactNode;
  mode: AccessMode;
  thinking: 'auto' | 'extended';
  prompt: string;
}

export const STONE_AGENT_PRESETS: StoneAgentPreset[] = [
  {
    id: 'ai-agent',
    name: 'AI Agent',
    description: 'Your general operator across contacts, deals, inbox, and tasks. Asks before it sends or changes anything.',
    icon: <Bot className="w-5 h-5" />,
    mode: 'draft',
    thinking: 'auto',
    prompt: '',
  },
  {
    id: 'follow-up',
    name: 'Follow-Up Writer',
    description: 'Drafts personal follow-ups for quiet leads and open deals. Drafts only — you approve every send.',
    icon: <Mail className="w-5 h-5" />,
    mode: 'draft',
    thinking: 'auto',
    prompt: 'Draft personalized follow-ups for my quietest open leads. Show me each draft before anything is sent.',
  },
  {
    id: 'pipeline-auditor',
    name: 'Pipeline Auditor',
    description: 'Read-only review of pipeline health, stale deals, and revenue at risk. Never changes records.',
    icon: <TrendingUp className="w-5 h-5" />,
    mode: 'read_only',
    thinking: 'extended',
    prompt: 'Audit my active pipeline: stale deals, revenue at risk, and the three moves that matter most this week.',
  },
  {
    id: 'lead-finder',
    name: 'Lead Planning',
    description: 'A prompt starter that helps you plan who to look for and how to qualify leads you bring in. It does not find new leads for you.',
    icon: <Search className="w-5 h-5" />,
    mode: 'draft',
    thinking: 'auto',
    prompt: 'Help me plan which new leads to look for based on my best current customers: describe the profile to target and how to qualify them. I will bring in the actual leads.',
  },
  {
    id: 'approvals-reviewer',
    name: 'Approvals Reviewer',
    description: 'Walks pending approvals and scheduled work, flagging anything risky before you decide.',
    icon: <ShieldCheck className="w-5 h-5" />,
    mode: 'read_only',
    thinking: 'auto',
    prompt: 'Review my pending approvals and flag anything I should look at closely before deciding.',
  },
  {
    id: 'daily-brief',
    name: 'Daily Brief',
    description: 'A morning summary of new leads, replies, tasks due, and money movement.',
    icon: <CalendarClock className="w-5 h-5" />,
    mode: 'read_only',
    thinking: 'auto',
    prompt: 'Give me today’s brief: new leads, replies waiting, tasks due, and anything overdue.',
  },
];

const AUTO_APPROVE_ROWS: Array<{ key: string; title: string; desc: string }> = [
  { key: 'email_send', title: 'Auto-approve email sends', desc: 'Let the agent send email without asking first. Off means every send waits for your exact approval.' },
  { key: 'bulk_change', title: 'Auto-approve bulk changes', desc: 'Let the agent update many records at once without a confirmation card.' },
  { key: 'destructive_delete', title: 'Auto-approve deletes', desc: 'Let the agent delete records without asking. Deletes usually can’t be undone.' },
];

const BYO_ROWS = [
  { id: 'anthropic', name: 'Anthropic API key', placeholder: 'sk-ant-…' },
  { id: 'openai', name: 'OpenAI API key', placeholder: 'sk-…' },
  { id: 'fireworks', name: 'Fireworks API key', placeholder: 'fw_…' },
];

const ENABLED_KEY = 'stone-agent-presets-enabled';

function loadEnabled(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(ENABLED_KEY) || '{}');
  } catch {
    return {};
  }
}

interface AgentLibraryProps {
  onUsePreset: (preset: StoneAgentPreset) => void;
  onUseProject: (project: AssistantProject) => void;
}

export function AgentLibrary({ onUsePreset, onUseProject }: AgentLibraryProps) {
  const navigate = useNavigate();
  const [enabled, setEnabled] = useState<Record<string, boolean>>(loadEnabled);
  const [projects, setProjects] = useState<AssistantProject[]>([]);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<AssistantWorkspaceSettings | null>(null);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [confirmGate, setConfirmGate] = useState<string | null>(null);
  const [savingGate, setSavingGate] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [draft, setDraft] = useState({ name: '', description: '', instructions: '', visibility: 'private' });
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const loadProjects = () => {
    assistantApi.listProjects()
      .then((p) => { setProjects(p); setProjectsError(null); })
      .catch(() => setProjectsError('Couldn’t load your agents. Refresh to retry.'));
  };

  useEffect(() => {
    loadProjects();
    assistantApi.getWorkspaceSettings()
      .then(setWorkspace)
      .catch(() => setWorkspaceError('Couldn’t load workspace approval settings.'));
  }, []);

  const togglePreset = (id: string) => {
    setEnabled((prev) => {
      const next = { ...prev, [id]: prev[id] === false ? true : false };
      try { localStorage.setItem(ENABLED_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  };

  const activeProjects = projects.filter((p) => !p.archivedAt);
  const archivedProjects = projects.filter((p) => !!p.archivedAt);

  const setProjectVisibility = async (project: AssistantProject) => {
    const visibility = project.visibility === 'workspace' ? 'private' : 'workspace';
    setProjects((prev) => prev.map((p) => (p.id === project.id ? { ...p, visibility } : p)));
    try {
      await assistantApi.updateProject(project.id, { visibility });
    } catch {
      loadProjects();
    }
  };

  const setProjectArchived = async (project: AssistantProject, archived: boolean) => {
    try {
      await assistantApi.updateProject(project.id, { archived });
      loadProjects();
    } catch {
      setProjectsError('Couldn’t update that agent. Try again.');
    }
  };

  const handleCreate = async () => {
    if (!draft.name.trim() || creating) return;
    setCreating(true);
    setCreateError(null);
    try {
      await assistantApi.createProject({
        name: draft.name.trim(),
        description: draft.description.trim() || undefined,
        instructions: draft.instructions.trim() || undefined,
        visibility: draft.visibility,
      });
      setDraft({ name: '', description: '', instructions: '', visibility: 'private' });
      setCreateOpen(false);
      loadProjects();
    } catch {
      setCreateError('Couldn’t create that agent. Try again.');
    } finally {
      setCreating(false);
    }
  };

  /** Auto-approve ON = requireApprovalFor[key] false. Enabling needs the gate. */
  const applyAutoApprove = async (key: string, autoApprove: boolean) => {
    if (!workspace) return;
    setSavingGate(key);
    const next = {
      ...workspace,
      requireApprovalFor: { ...workspace.requireApprovalFor, [key]: !autoApprove },
    };
    try {
      const saved = await assistantApi.updateWorkspaceSettings({
        requireApprovalFor: next.requireApprovalFor,
      });
      setWorkspace(saved);
      setConfirmGate(null);
    } catch {
      setWorkspaceError('Couldn’t save that approval setting. Try again.');
    } finally {
      setSavingGate(null);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto ma-scroll">
      <div className="max-w-[912px] mx-auto px-4 sm:px-6 pt-[31px] pb-16">
        <h1 className="text-[26px] leading-[42px] font-semibold ma-text mb-[18px]">Agents</h1>

        {/* Bring your own API key — no backend yet, stated plainly.
            Inputs + Save are disabled; nothing is fake-saved. */}
        <h2 className="text-[15px] font-semibold ma-text">Bring your own API key</h2>
        <p className="text-[14px] ma-secondary mt-1.5 mb-[11px]">
          Agent turns on these providers’ models would bill your own key instead of Stone.
        </p>
        <div className="ma-byok-card mb-3">
          {BYO_ROWS.map((row, i) => (
            <div
              key={row.id}
              className="flex flex-wrap items-center gap-3 px-5 py-[18px]"
              style={i > 0 ? { borderTop: '1px solid #202020' } : undefined}
            >
              <div className="flex-1 min-w-[160px]">
                <div className="text-[15px] font-medium ma-text">{row.name}</div>
                <div className="text-[13px] ma-muted mt-0.5">Not set</div>
              </div>
              <label className="ma-byok-input flex items-center gap-2 px-3.5 h-[30px] w-[212px] max-w-full">
                <KeyRound className="w-3.5 h-3.5 shrink-0" />
                <input
                  disabled
                  placeholder={row.placeholder}
                  aria-label={row.name}
                  className="bg-transparent outline-none text-[13px] w-full cursor-not-allowed"
                />
              </label>
              <button type="button" disabled className="ma-btn-ghost opacity-50 cursor-not-allowed" style={{ background: '#232323', borderColor: 'transparent' }}>
                Save
              </button>
            </div>
          ))}
        </div>
        <p className="text-[14px] ma-secondary mb-[30px]">
          Bring-your-own-key isn’t available in Stone yet. All agent chats run on Stone’s included model — nothing to paste or pay for here.
        </p>

        {/* Your agents */}
        <div className="flex items-center justify-between gap-4 mb-3">
          <h2 className="text-[15px] font-semibold ma-text">Your agents</h2>
          <button type="button" className="ma-btn-primary" onClick={() => setCreateOpen(true)}>
            <Plus className="w-4 h-4" /> Add agent
          </button>
        </div>
        <div className="ma-byok-card mb-10">
          <div className="flex items-center gap-4 px-5 py-[12px]">
            <span className="ma-avatar" style={{ borderRadius: 10, width: 36, height: 36 }}><TerminalSquare className="w-4 h-4" /></span>
            <div className="flex-1 min-w-0">
              <div className="text-[14px] font-medium ma-text">Bring your own agent</div>
              <div className="text-[13px] ma-muted mt-0.5">Create an agent with its own instructions for a job you repeat.</div>
            </div>
            <button type="button" className="ma-btn-ghost" style={{ background: '#232323', borderColor: 'transparent' }} onClick={() => setCreateOpen(true)}>
              Set up
            </button>
          </div>
          <div className="flex items-center gap-4 px-5 py-[12px]" style={{ borderTop: '1px solid #202020' }}>
            <span className="ma-avatar text-[13px] font-bold" style={{ borderRadius: 10, width: 36, height: 36 }}>S</span>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[14px] font-medium ma-text">AI Agent</span>
                <span className="text-[12.5px] ma-muted">@stone</span>
                <span className="ma-chip" style={{ fontSize: 10.5, letterSpacing: '.04em' }}>TEAM</span>
              </div>
              <div className="text-[13px] ma-muted mt-0.5">In Stone · Auto · All channels</div>
            </div>
            <button type="button" aria-label="Agent settings" title="Agent settings" className="ma-icon-btn"
              onClick={() => navigate('/assistant/settings')}>
              <Pencil className="w-4 h-4" />
            </button>
          </div>
          {projectsError && <p className="px-5 py-3 text-[13px] ma-muted" style={{ borderTop: '1px solid #202020' }}>{projectsError}</p>}
          {activeProjects.map((project) => (
            <div key={project.id} className="flex items-center gap-4 px-5 py-[12px]" style={{ borderTop: '1px solid #202020' }}>
              <span className="ma-avatar text-[14px] font-semibold" style={{ borderRadius: 10, width: 36, height: 36 }}>
                {(project.name || 'A').trim().charAt(0).toUpperCase()}
              </span>
              <div className="flex-1 min-w-0">
                <div className="text-[14px] font-medium ma-text truncate">{project.name}</div>
                <div className="text-[13px] ma-muted mt-0.5 truncate">{project.description || project.instructions || 'Custom agent with its own instructions.'}</div>
              </div>
              <button type="button" className="ma-chip" style={{ cursor: 'pointer' }}
                onClick={() => setProjectVisibility(project)} title="Toggle visibility">
                {project.visibility === 'workspace'
                  ? <><Globe className="w-3 h-3" /> Workspace</>
                  : <><Lock className="w-3 h-3" /> Private</>}
              </button>
              <button type="button" className="ma-btn-ghost" onClick={() => onUseProject(project)}>Use agent</button>
              <button type="button" className="ma-btn-ghost" onClick={() => setProjectArchived(project, true)}>Archive</button>
            </div>
          ))}
        </div>

        {/* Coding agents — not a Stone feature yet, stated plainly */}
        <h2 className="text-[15px] font-semibold ma-text">Coding agents</h2>
        <p className="text-[14px] ma-secondary mt-1.5 mb-4">
          The coding harnesses your sessions can run on.
        </p>
        <div className="ma-byok-card mb-10">
          <div className="flex items-center gap-4 px-5 py-[14px] opacity-70">
            <span className="ma-avatar" style={{ borderRadius: 10, width: 36, height: 36 }}><TerminalSquare className="w-4 h-4" /></span>
            <div className="flex-1 min-w-0">
              <div className="text-[14px] font-medium ma-text">Claude Code, Codex and more</div>
              <div className="text-[13px] ma-muted mt-0.5">Pair a machine that runs them — not available in Stone yet.</div>
            </div>
            <span className="ma-chip">Not available</span>
          </div>
          <div className="flex items-center gap-4 px-5 py-[14px] opacity-70" style={{ borderTop: '1px solid #202020' }}>
            <span className="ma-avatar" style={{ borderRadius: 10, width: 36, height: 36 }}><Box className="w-4 h-4" /></span>
            <div className="flex-1 min-w-0">
              <div className="text-[14px] font-medium ma-text">Grok Build</div>
              <div className="text-[13px] ma-muted mt-0.5">Connect Grok Build — not available in Stone yet.</div>
            </div>
            <span className="ma-chip">Not available</span>
          </div>
        </div>

        {/* Stone agents */}
        <h2 className="text-[15px] font-semibold ma-text mb-3">Stone agents</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-10">
          {STONE_AGENT_PRESETS.map((preset) => {
            const isOn = enabled[preset.id] !== false;
            return (
              <div key={preset.id} className="ma-card" style={{ opacity: isOn ? 1 : 0.55 }}>
                <div className="flex items-start justify-between gap-3">
                  <span className="ma-avatar">{preset.icon}</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isOn}
                    aria-label={`${preset.name} enabled`}
                    className="ma-toggle"
                    onClick={() => togglePreset(preset.id)}
                  />
                </div>
                <div className="mt-3 text-[14px] font-medium ma-text">{preset.name}</div>
                <p className="mt-1 text-[13px] ma-muted leading-relaxed min-h-[54px]">{preset.description}</p>
                <div className="mt-3 flex items-center justify-between">
                  <span className="ma-chip"><Globe className="w-3 h-3" /> Workspace</span>
                  <button
                    type="button"
                    className="ma-btn-ghost"
                    disabled={!isOn}
                    style={!isOn ? { opacity: 0.4, cursor: 'default' } : undefined}
                    onClick={() => onUsePreset(preset)}
                  >
                    Use agent
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Archived */}
        {archivedProjects.length > 0 && (
          <>
            <h2 className="text-[15px] font-semibold ma-text mb-3">Archived</h2>
            <div className="ma-panel rounded-2xl divide-y mb-10" style={{ borderRadius: 16 }}>
              {archivedProjects.map((project) => (
                <div key={project.id} className="flex items-center gap-3 px-4 py-3" style={{ borderColor: 'var(--ma-border)' }}>
                  <Archive className="w-4 h-4 ma-muted shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] ma-text truncate">{project.name}</div>
                    <div className="text-[12px] ma-muted truncate">{project.description || 'Archived agent'}</div>
                  </div>
                  <button type="button" className="ma-btn-ghost" onClick={() => setProjectArchived(project, false)}>
                    Restore
                  </button>
                </div>
              ))}
            </div>
          </>
        )}

        {/* Auto-approve (real workspace approval gates) */}
        <h2 className="text-[15px] font-semibold ma-text mb-3">Auto-approve</h2>
        <div className="ma-panel mb-10" style={{ borderRadius: 16 }}>
          {workspaceError && <p className="px-4 py-3 text-[13px] ma-muted">{workspaceError}</p>}
          {AUTO_APPROVE_ROWS.map((row, i) => {
            const autoApprove = workspace ? workspace.requireApprovalFor?.[row.key] === false : false;
            return (
              <div
                key={row.key}
                className="flex items-center gap-4 px-4 py-3.5"
                style={i > 0 ? { borderTop: '1px solid var(--ma-border)' } : undefined}
              >
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] font-medium ma-text">{row.title}</div>
                  <div className="text-[12px] ma-muted leading-relaxed">{row.desc}</div>
                </div>
                {savingGate === row.key && <Loader2 className="w-4 h-4 animate-spin ma-muted" />}
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoApprove}
                  aria-label={row.title}
                  className="ma-toggle"
                  disabled={!workspace || savingGate === row.key}
                  onClick={() => {
                    // Dropping an approval gate always confirms first;
                    // restoring the gate applies immediately.
                    if (!autoApprove) setConfirmGate(row.key);
                    else applyAutoApprove(row.key, false);
                  }}
                />
              </div>
            );
          })}
          <p className="px-4 py-3 text-[12px] ma-muted" style={{ borderTop: '1px solid var(--ma-border)' }}>
            Workspace-wide setting. Even with auto-approve on, the agent never touches another workspace’s data.
          </p>
        </div>

      </div>

      {/* Create agent dialog */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,.6)' }}>
          <div role="dialog" aria-modal="true" aria-label="Create agent" className="ma-panel ma-modal w-full max-w-[440px] p-5" style={{ borderRadius: 16, background: 'var(--ma-raised)' }}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-[15px] font-semibold ma-text">Create agent</h3>
              <button type="button" className="ma-icon-btn" aria-label="Close" onClick={() => setCreateOpen(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <label className="block text-[12px] ma-muted mb-1">Name</label>
            <input
              className="ma-input w-full px-3.5 py-2 mb-3"
              style={{ borderRadius: 10 }}
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              placeholder="e.g. Estimate Chaser"
              maxLength={80}
            />
            <label className="block text-[12px] ma-muted mb-1">Description</label>
            <input
              className="ma-input w-full px-3.5 py-2 mb-3"
              style={{ borderRadius: 10 }}
              value={draft.description}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              placeholder="What this agent is for"
              maxLength={160}
            />
            <label className="block text-[12px] ma-muted mb-1">Instructions</label>
            <textarea
              className="ma-input w-full px-3.5 py-2 mb-3 resize-none"
              style={{ borderRadius: 10 }}
              rows={4}
              value={draft.instructions}
              onChange={(e) => setDraft({ ...draft, instructions: e.target.value })}
              placeholder="How it should work, what to check, what never to do without asking…"
            />
            <label className="block text-[12px] ma-muted mb-1">Visibility</label>
            <div className="flex gap-2 mb-4">
              {(['private', 'workspace'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  className="ma-pill"
                  data-active={draft.visibility === v}
                  style={draft.visibility === v ? { background: 'var(--ma-selected)', color: 'var(--ma-text)' } : undefined}
                  onClick={() => setDraft({ ...draft, visibility: v })}
                >
                  {v === 'private' ? <Lock className="w-3.5 h-3.5" /> : <Globe className="w-3.5 h-3.5" />}
                  {v === 'private' ? 'Private' : 'Workspace'}
                  {draft.visibility === v && <Check className="w-3.5 h-3.5" />}
                </button>
              ))}
            </div>
            {createError && <p className="text-[12px] ma-muted mb-3">{createError}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" className="ma-btn-ghost" onClick={() => setCreateOpen(false)}>Cancel</button>
              <button type="button" className="ma-btn-primary" disabled={!draft.name.trim() || creating} onClick={handleCreate}>
                {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                Create agent
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Approval-gate confirmation */}
      {confirmGate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,.6)' }}>
          <div role="dialog" aria-modal="true" aria-label="Confirm auto-approve" className="ma-panel ma-modal w-full max-w-[420px] p-5" style={{ borderRadius: 16, background: 'var(--ma-raised)' }}>
            <h3 className="text-[15px] font-semibold ma-text mb-2">
              {AUTO_APPROVE_ROWS.find((r) => r.key === confirmGate)?.title}?
            </h3>
            <p className="text-[13px] ma-secondary leading-relaxed mb-1">
              {AUTO_APPROVE_ROWS.find((r) => r.key === confirmGate)?.desc}
            </p>
            <p className="text-[13px] ma-muted leading-relaxed mb-5">
              This applies to the whole workspace. You can turn the approval gate back on here any time.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" className="ma-btn-ghost" onClick={() => setConfirmGate(null)}>Keep asking me</button>
              <button
                type="button"
                className="ma-btn-primary"
                disabled={savingGate === confirmGate}
                onClick={() => applyAutoApprove(confirmGate, true)}
              >
                {savingGate === confirmGate ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                Turn on auto-approve
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
