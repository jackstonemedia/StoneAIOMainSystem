/**
 * Autonomous AI SDR Dashboard & Control Center
 */

import React, { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '../../lib/apiClient';
import { useToast } from '../../components/ui/Toast';
import { NewSdrAgentModal } from '../../components/sdr/NewSdrAgentModal';
import { Button } from '../../components/shared/Button';
import {
  Target, Sparkles, Bot, Play, Pause, Plus,
  RefreshCw, CheckCircle2, Calendar, TrendingUp,
  ExternalLink, Check, X, Send, Terminal,
  Building2, Globe, Flame, Loader2, CheckSquare,
  Square, Eye, ChevronDown,
} from '../../components/shared/icons';

interface SdrAgent {
  id: string;
  name: string;
  targetIcp: any;
  valueProposition: string;
  primaryOffer: string;
  calendarUrl?: string;
  mode: 'COPILOT' | 'AUTOPILOT';
  status: 'ACTIVE' | 'PAUSED';
  dailyLimit: number;
  sequenceConfig: any;
  createdAt: string;
}

interface SdrDossier {
  id: string;
  agentId: string;
  contactId?: string;
  businessName: string;
  websiteUrl?: string;
  contactEmail?: string;
  contactName?: string;
  websiteSummary: string;
  hookAngle: string;
  draftedSubject: string;
  draftedBody: string;
  sequenceSteps: Array<{ stepNumber: number; delayDays: number; subject: string; body: string }>;
  status: 'DRAFTED' | 'APPROVED' | 'SENDING' | 'ENGAGED' | 'MEETING_BOOKED' | 'BOUNCED' | 'DECLINED';
  metrics?: { opens: number; clicks: number; replies: number };
  createdAt: string;
}

/** Extract error message from axios or plain Error */
function getErrMsg(err: any): string {
  return err?.response?.data?.error || err?.response?.data?.message || err?.message || 'An error occurred';
}

export default function AutonomousSdrDashboard() {
  const qc = useQueryClient();
  const { toast } = useToast();

  const [selectedAgentId, setSelectedAgentId] = useState<string>('');
  const [isNewAgentModalOpen, setIsNewAgentModalOpen] = useState(false);
  const [selectedDossier, setSelectedDossier] = useState<SdrDossier | null>(null);
  const [activeStepTab, setActiveStepTab] = useState<number>(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'DRAFTED' | 'APPROVED' | 'ENGAGED' | 'MEETING_BOOKED'>('ALL');

  // ── Fetch Agents
  const { data: agents = [], isLoading: isLoadingAgents } = useQuery<SdrAgent[]>({
    queryKey: ['sdr', 'agents'],
    queryFn: async () => {
      const { data } = await apiClient.get('/sdr/agents');
      return data;
    },
  });

  const activeAgent = useMemo(() => {
    if (!agents.length) return null;
    return agents.find(a => a.id === selectedAgentId) || agents[0];
  }, [agents, selectedAgentId]);

  const activeAgentId = activeAgent?.id;

  // ── Fetch Dossiers & Stats
  const { data: dossierData, isLoading: isLoadingDossiers, refetch } = useQuery({
    queryKey: ['sdr', 'dossiers', activeAgentId],
    queryFn: async () => {
      if (!activeAgentId) return { dossiers: [], stats: null };
      const { data } = await apiClient.get(`/sdr/agents/${activeAgentId}/dossiers`);
      return data;
    },
    enabled: !!activeAgentId,
  });

  const dossiers: SdrDossier[] = dossierData?.dossiers || [];
  const stats = dossierData?.stats || {
    totalResearched: 0,
    pendingApproval: 0,
    approvedAndSending: 0,
    engagedReplies: 0,
    meetingsBooked: 0,
    positiveReplyRate: '0.0',
  };

  const filteredDossiers = useMemo(() => {
    if (statusFilter === 'ALL') return dossiers;
    return dossiers.filter(d => d.status === statusFilter);
  }, [dossiers, statusFilter]);

  // ── Mutations
  const triggerCycleMutation = useMutation({
    mutationFn: async () => {
      if (!activeAgentId) throw new Error('No active agent selected');
      const { data } = await apiClient.post(`/sdr/agents/${activeAgentId}/trigger-cycle`, { limit: 4 });
      return data;
    },
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ['sdr', 'dossiers', activeAgentId] });
      if (data?.mode === 'AUTOPILOT') {
        toast('success', 'Autopilot cycle complete', `Scraped, drafted, and dispatched outreach to ${data?.processedCount ?? 0} leads.`);
      } else {
        toast('success', 'Prospecting cycle complete', `Scraped and drafted personalized sequences for ${data?.processedCount ?? 0} leads.`);
      }
    },
    onError: (err: any) => {
      toast('error', 'Cycle failed', getErrMsg(err));
    },
  });

  const approveBatchMutation = useMutation({
    mutationFn: async (ids?: string[]) => {
      if (!activeAgentId) throw new Error('No active agent selected');
      const { data } = await apiClient.post(`/sdr/agents/${activeAgentId}/approve-batch`, { dossierIds: ids });
      return data;
    },
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ['sdr', 'dossiers', activeAgentId] });
      setSelectedIds([]);
      toast('success', 'Outreach dispatched', `${data?.dispatchedCount ?? data?.approvedCount ?? 0} sequences approved and dispatched.`);
    },
    onError: (err: any) => {
      toast('error', 'Approval failed', getErrMsg(err));
    },
  });

  const toggleModeMutation = useMutation({
    mutationFn: async (newMode: 'COPILOT' | 'AUTOPILOT') => {
      if (!activeAgentId) throw new Error('No active agent selected');
      const { data } = await apiClient.patch(`/sdr/agents/${activeAgentId}`, { mode: newMode });
      return data;
    },
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ['sdr', 'agents'] });
      const label = updated?.mode === 'AUTOPILOT' ? 'Autopilot (full auto)' : 'Copilot (review mode)';
      toast('success', 'Mode updated', `Switched to ${label}.`);
    },
    onError: (err: any) => {
      toast('error', 'Mode switch failed', getErrMsg(err));
    },
  });

  const toggleStatusMutation = useMutation({
    mutationFn: async (newStatus: 'ACTIVE' | 'PAUSED') => {
      if (!activeAgentId) throw new Error('No active agent selected');
      const { data } = await apiClient.patch(`/sdr/agents/${activeAgentId}`, { status: newStatus });
      return data;
    },
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ['sdr', 'agents'] });
      toast('success', 'Status updated', `Agent is now ${updated?.status ?? 'updated'}.`);
    },
    onError: (err: any) => {
      toast('error', 'Status update failed', getErrMsg(err));
    },
  });

  const handleToggleSelectAll = () => {
    if (selectedIds.length === filteredDossiers.length && filteredDossiers.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredDossiers.map(d => d.id));
    }
  };

  const handleToggleSelect = (id: string) => {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  };


  return (
    <div className="flex flex-col h-full w-full relative overflow-hidden">
      <div className="flex-1 overflow-auto p-6 space-y-5">
        {/* Page header — old in-page arrangement (icon tile +
            title/subtitle left, controls right), new Macro style */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-[var(--radius-card)] bg-[var(--ds-selected)] flex items-center justify-center text-text-main shrink-0">
              <Target className="w-5 h-5" aria-hidden />
            </div>
            <div>
              <h1 className="font-display text-xl font-semibold text-text-main tracking-tight">Autonomous AI SDR</h1>
              <p className="text-[11px] text-text-muted">Self-driving outbound prospecting engine</p>
            </div>
          </div>
          <div className="flex items-center gap-2 min-w-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {agents.length > 1 && (
              <div className="relative">
                <select
                  value={activeAgentId || ''}
                  onChange={e => setSelectedAgentId(e.target.value)}
                  className="appearance-none h-[var(--ds-control-h)] bg-[var(--ds-panel)] border border-[var(--ds-border)] text-[var(--ds-text)] rounded-[var(--radius-input)] pl-3 pr-8 text-body-lg outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] cursor-pointer"
                >
                  {agents.map(a => (
                    <option key={a.id} value={a.id} className="bg-surface text-text-main">
                      {a.name}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-4 h-4 text-text-muted absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden />
              </div>
            )}
            <Button iconOnly aria-label="Refresh" title="Refresh" icon={<RefreshCw className={`w-4 h-4 ${isLoadingDossiers ? 'animate-spin' : ''}`} aria-hidden />} onClick={() => refetch()} disabled={isLoadingDossiers} />
            <Button variant="primary" icon={<Plus className="w-4 h-4" aria-hidden />} onClick={() => setIsNewAgentModalOpen(true)}>New agent</Button>
          </div>
        </div>

        {/* Empty State if No Agents Exist */}
        {!isLoadingAgents && agents.length === 0 && (
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] p-12 text-center max-w-xl mx-auto space-y-4">
            <Target className="w-8 h-8 text-text-muted mx-auto" aria-hidden />
            <div className="space-y-1">
              <h2 className="font-display text-xl font-semibold text-text-main">No AI SDR agents yet</h2>
              <p className="text-body text-text-muted">
                Deploy an AI SDR to automatically research prospect websites, craft bespoke 1-to-1 cold outreach sequences, and book qualified meetings on your calendar.
              </p>
            </div>
            <Button variant="primary" icon={<Sparkles className="w-4 h-4" aria-hidden />} onClick={() => setIsNewAgentModalOpen(true)}>Deploy your first AI SDR</Button>
          </div>
        )}

        {/* Active Agent Command Header */}
        {activeAgent && (
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-2 min-w-0">
              <div className="flex items-center gap-2.5">
                <span className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full text-caption font-medium ${activeAgent.status === 'ACTIVE' ? 'bg-[var(--ds-success-bg)] text-[var(--ds-success)]' : 'bg-[var(--ds-raised)] text-text-muted'}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${activeAgent.status === 'ACTIVE' ? 'bg-[var(--ds-success)]' : 'bg-text-muted'}`} />
                  {activeAgent.status === 'ACTIVE' ? 'Active' : 'Paused'}
                </span>

                <span className="inline-flex items-center h-6 px-2.5 rounded-full text-caption font-medium bg-[var(--ds-raised)] text-text-main">
                  {activeAgent.mode === 'AUTOPILOT' ? 'Autopilot mode' : 'Copilot (review queue)'}
                </span>

                <span className="text-body text-text-muted">Target: <span className="text-text-main font-medium">{activeAgent.targetIcp?.niche || 'General'}</span></span>
              </div>

              <h2 className="font-display text-2xl font-semibold text-text-main tracking-tight flex items-center gap-2"><Target className="w-6 h-6 text-text-muted" aria-hidden /> {activeAgent.name}</h2>

              <p className="text-body text-text-muted max-w-2xl">
                Offer: <span className="text-text-main font-medium">{activeAgent.primaryOffer}</span>
              </p>
            </div>

            {/* Controls Bar */}
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {/* Autopilot / Copilot Mode Toggle Button */}
              <div className="flex items-center gap-0.5 p-0.5 bg-[var(--surface-hover)] rounded-[var(--radius-control)]">
                <button
                  onClick={() => toggleModeMutation.mutate('COPILOT')}
                  className={`h-7 px-2.5 rounded-[6px] text-body font-medium transition-colors duration-100 cursor-pointer ${activeAgent.mode === 'COPILOT' ? 'bg-[var(--ds-selected)] text-text-main font-semibold' : 'text-text-muted hover:text-text-main'}`}
                >
                  Copilot
                </button>
                <button
                  onClick={() => toggleModeMutation.mutate('AUTOPILOT')}
                  className={`h-7 px-2.5 rounded-[6px] text-body font-medium transition-colors duration-100 cursor-pointer ${activeAgent.mode === 'AUTOPILOT' ? 'bg-[var(--ds-selected)] text-text-main font-semibold' : 'text-text-muted hover:text-text-main'}`}
                >
                  Autopilot
                </button>
              </div>

              {/* Pause / Resume */}
              <Button iconOnly aria-label={activeAgent.status === 'ACTIVE' ? 'Pause SDR' : 'Resume SDR'} title={activeAgent.status === 'ACTIVE' ? 'Pause SDR' : 'Resume SDR'}
                icon={activeAgent.status === 'ACTIVE' ? <Pause className="w-4 h-4" aria-hidden /> : <Play className="w-4 h-4" aria-hidden />}
                onClick={() => toggleStatusMutation.mutate(activeAgent.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE')} />

              {/* Run Prospecting Cycle Trigger */}
              <Button variant="primary" icon={triggerCycleMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Sparkles className="w-4 h-4" aria-hidden />}
                onClick={() => triggerCycleMutation.mutate()} disabled={triggerCycleMutation.isPending}>
                Run prospecting cycle
              </Button>
            </div>
          </div>
        )}

        {/* ── 4 Top KPI Cards ── */}
        {activeAgent && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] p-5 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-caption font-medium text-text-muted">Prospects researched</span>
                <Globe className="w-4 h-4 text-text-muted" aria-hidden />
              </div>
              <div className="text-2xl font-semibold text-text-main tabular-nums">{stats.totalResearched}</div>
              <p className="text-caption text-text-muted tabular-nums">Deep website dossiers generated</p>
            </div>

            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] p-5 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-caption font-medium text-text-muted">Outreach dispatched</span>
                <Send className="w-4 h-4 text-text-muted" aria-hidden />
              </div>
              <div className="text-2xl font-semibold text-text-main tabular-nums">{stats.approvedAndSending}</div>
              <p className="text-caption text-text-muted tabular-nums">Multi-touch sequences in flight</p>
            </div>

            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] p-5 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-caption font-medium text-text-muted">Positive reply rate</span>
                <TrendingUp className="w-4 h-4 text-text-muted" aria-hidden />
              </div>
              <div className="text-2xl font-semibold text-text-main tabular-nums">{stats.positiveReplyRate}%</div>
              <p className="text-caption text-text-muted tabular-nums">{stats.engagedReplies} engaged prospect conversations</p>
            </div>

            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] p-5 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-caption font-medium text-text-muted">Meetings booked</span>
                <Calendar className="w-4 h-4 text-text-muted" aria-hidden />
              </div>
              <div className="text-2xl font-semibold text-text-main tabular-nums">{stats.meetingsBooked}</div>
              <p className="text-caption text-text-muted tabular-nums">Calendar opportunities secured</p>
            </div>
          </div>
        )}

        {/* ── Main Lead Table & Filter Bar ── */}
        {activeAgent && (
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] overflow-hidden">
            {/* Table Filter Tabs & Batch Bar */}
            <div className="px-4 py-3 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-0.5 bg-[var(--surface-hover)] p-0.5 rounded-[var(--radius-control)] overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {[
                  { id: 'ALL', label: 'All leads', count: dossiers.length },
                  { id: 'DRAFTED', label: 'Review queue', count: stats.pendingApproval },
                  { id: 'APPROVED', label: 'In flight', count: stats.approvedAndSending },
                  { id: 'ENGAGED', label: 'Engaged', count: stats.engagedReplies },
                  { id: 'MEETING_BOOKED', label: 'Booked', count: stats.meetingsBooked },
                ].map(tab => (
                  <button
                    key={tab.id}
                    onClick={() => setStatusFilter(tab.id as any)}
                    className={`h-7 px-2.5 rounded-[6px] text-body font-medium transition-colors duration-100 cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${statusFilter === tab.id ? 'bg-[var(--ds-selected)] text-text-main font-semibold' : 'text-text-muted hover:text-text-main'}`}
                  >
                    <span>{tab.label}</span>
                    <span className="text-caption text-text-muted tabular-nums">{tab.count}</span>
                  </button>
                ))}
              </div>

              {/* Batch Action Bar */}
              {selectedIds.length > 0 && (
                <div className="flex items-center gap-3">
                  <span className="text-body font-medium text-text-main tabular-nums">
                    {selectedIds.length} leads selected
                  </span>
                  <Button variant="primary" icon={<Check className="w-4 h-4" aria-hidden />} onClick={() => approveBatchMutation.mutate(selectedIds)} disabled={approveBatchMutation.isPending}>Approve and dispatch ({selectedIds.length})</Button>
                </div>
              )}
            </div>

            {/* Leads Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="bg-[var(--ds-app)]">
                    <th className="pl-4 pr-1 py-2.5 w-11">
                      <button onClick={handleToggleSelectAll} aria-label="Select all" className="text-text-muted hover:text-text-main transition-colors duration-100 cursor-pointer flex">
                        {selectedIds.length === filteredDossiers.length && filteredDossiers.length > 0 ? (
                          <CheckSquare className="w-4 h-4 text-text-main" aria-hidden />
                        ) : (
                          <Square className="w-4 h-4" aria-hidden />
                        )}
                      </button>
                    </th>
                    <th className="px-3 py-2.5 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)]">Prospect business</th>
                    <th className="px-3 py-2.5 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)]">Value hook</th>
                    <th className="px-3 py-2.5 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)]">Subject line</th>
                    <th className="px-3 py-2.5 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)]">Status</th>
                    <th className="pl-3 pr-4 py-2.5 text-right text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)]">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color-mix(in_srgb,var(--border)_55%,transparent)]">
                  {filteredDossiers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center">
                        <div className="max-w-sm mx-auto space-y-2">
                          <Bot className="w-8 h-8 text-text-muted mx-auto" aria-hidden />
                          <p className="text-body font-medium text-text-main">No leads in this view</p>
                          <p className="text-body text-text-muted">Run a prospecting cycle above to discover and research new leads matching your ICP.</p>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredDossiers.map(dossier => {
                      const isSelected = selectedIds.includes(dossier.id);

                      return (
                        <tr
                          key={dossier.id}
                          className={`transition-colors duration-100 cursor-pointer ${isSelected ? 'bg-[var(--ds-selected)] shadow-[inset_2px_0_0_var(--text-main)]' : 'hover:bg-[var(--surface-hover)]'}`}
                          onClick={() => setSelectedDossier(dossier)}
                        >
                          <td className="pl-4 pr-1 py-2.5 align-middle" onClick={e => e.stopPropagation()}>
                            <button onClick={() => handleToggleSelect(dossier.id)} aria-label="Select lead" className="text-text-muted hover:text-text-main transition-colors duration-100 cursor-pointer flex">
                              {isSelected ? <CheckSquare className="w-4 h-4 text-text-main" aria-hidden /> : <Square className="w-4 h-4" aria-hidden />}
                            </button>
                          </td>

                          {/* Business & Contact */}
                          <td className="px-3 py-2.5 align-middle">
                            <div className="space-y-0.5">
                              <div className="font-medium text-text-main text-body flex items-center gap-1.5">
                                <span>{dossier.businessName}</span>
                                {dossier.websiteUrl && (
                                  <a
                                    href={dossier.websiteUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    onClick={e => e.stopPropagation()}
                                    className="text-text-muted hover:text-text-main transition-colors duration-100"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" aria-hidden />
                                  </a>
                                )}
                              </div>
                              <div className="text-caption text-text-muted">
                                Contact: <span className="text-text-main font-medium">{dossier.contactName || dossier.contactEmail || 'Team'}</span>
                              </div>
                            </div>
                          </td>

                          {/* Detected Hook */}
                          <td className="px-3 py-2.5 align-middle max-w-xs">
                            <div className="truncate text-body text-text-main flex items-center gap-1.5">
                              <Flame className="w-4 h-4 shrink-0 text-text-muted" aria-hidden />
                              <span className="truncate">{dossier.hookAngle}</span>
                            </div>
                          </td>

                          {/* Draft Subject */}
                          <td className="px-3 py-2.5 align-middle max-w-xs truncate">
                            <span className="text-body text-text-main">{dossier.draftedSubject}</span>
                          </td>

                          {/* Status Badge */}
                          <td className="px-3 py-2.5 align-middle whitespace-nowrap">
                            <span className={`inline-flex items-center h-6 px-2.5 rounded-full text-caption font-medium ${dossier.status === 'MEETING_BOOKED' ? 'bg-[var(--ds-warning-bg)] text-[var(--ds-warning)]' : dossier.status === 'ENGAGED' ? 'bg-[var(--ds-success-bg)] text-[var(--ds-success)]' : 'bg-[var(--ds-raised)] text-text-main'}`}>
                              {dossier.status === 'DRAFTED' ? 'Review queue' : dossier.status}
                            </span>
                          </td>

                          {/* Actions */}
                          <td className="pl-3 pr-4 py-2.5 align-middle text-right whitespace-nowrap" onClick={e => e.stopPropagation()}>
                            <div className="flex items-center justify-end gap-2">
                              {dossier.status === 'DRAFTED' && (
                                <Button variant="primary" icon={<Send className="w-4 h-4" aria-hidden />} onClick={() => approveBatchMutation.mutate([dossier.id])} disabled={approveBatchMutation.isPending}>Approve and send</Button>
                              )}
                              <Button iconOnly aria-label="Inspect lead" title="Inspect lead" icon={<Eye className="w-4 h-4" aria-hidden />} onClick={() => setSelectedDossier(dossier)} />
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ── Live Activity Terminal Stream ── */}
        {activeAgent && (
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] p-5 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <span className="text-body-lg font-semibold text-text-main flex items-center gap-2">
                <Terminal className="w-4 h-4 text-text-muted" aria-hidden /> Activity stream
              </span>
              <span className="text-caption text-text-muted flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--ds-success)]" /> Live
              </span>
            </div>

            <div className="bg-[var(--bg)] border border-[var(--border)] rounded-[var(--radius-control)] px-3 py-2.5 font-mono text-caption text-text-muted space-y-1.5 max-h-36 overflow-y-auto">
              <div className="text-text-main">[Autonomous SDR Engine] Listening on ICP target: {activeAgent.targetIcp?.niche || 'All B2B'}…</div>
              <div className="text-text-muted">[Research Bot] Website scraper initialized with dynamic header rotation.</div>
              {dossiers.slice(0, 3).map((d, i) => (
                <div key={i} className="text-[var(--ds-success)]">
                  [Dossier Verified] {d.businessName} &rarr; Hook angle: "{d.hookAngle.slice(0, 45)}…" &rarr; 3-step sequence generated.
                </div>
              ))}
              <div className="text-text-main">[Scheduler] Daily volume cap: {activeAgent.dailyLimit} sends / day. Jitter: 45s-180s randomized.</div>
            </div>
          </div>
        )}
      </div>

      {/* ── Lead dossier drawer ── */}
      {selectedDossier && (
        <div className="fixed inset-0 z-50 flex justify-end bg-[var(--ds-overlay)]">
          <div className="bg-[var(--surface)] border-l border-[var(--border)] w-full max-w-xl h-full shadow-[var(--shadow-luxury)] flex flex-col overflow-hidden">
            {/* Drawer Header */}
            <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <span className="text-caption font-medium text-[var(--text-muted)]">Prospect dossier</span>
                <h3 className="text-body-lg font-semibold text-text-main flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-text-muted" aria-hidden /> {selectedDossier.businessName}
                </h3>
              </div>
              <Button iconOnly aria-label="Close" icon={<X className="w-4 h-4" aria-hidden />} onClick={() => setSelectedDossier(null)} />
            </div>

            {/* Drawer Content */}
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
              {/* Website Breakdown Card */}
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] p-5 space-y-3">
                <div className="flex items-center justify-between gap-4 text-body-lg font-semibold text-text-main">
                  <span className="flex items-center gap-1.5">
                    <Globe className="w-4 h-4 text-text-muted" aria-hidden /> Website research
                  </span>
                  {selectedDossier.websiteUrl && (
                    <a
                      href={selectedDossier.websiteUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-body font-normal text-text-main hover:underline underline-offset-4 flex items-center gap-1 truncate"
                    >
                      {selectedDossier.websiteUrl} <ExternalLink className="w-3.5 h-3.5" aria-hidden />
                    </a>
                  )}
                </div>
                <p className="text-body text-text-muted">
                  {selectedDossier.websiteSummary}
                </p>
                <div className="px-3 py-2.5 bg-[var(--bg)] rounded-[var(--radius-control)] space-y-1">
                  <span className="text-caption font-medium text-[var(--text-muted)] flex items-center gap-1.5">
                    <Flame className="w-3.5 h-3.5 text-text-muted" aria-hidden /> Personalization hook
                  </span>
                  <p className="text-body text-text-main">
                    {selectedDossier.hookAngle}
                  </p>
                </div>
              </div>

              {/* Multi-Touch Sequence Preview */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-body-lg font-semibold text-text-main">3-touch sequence</span>
                  <div className="flex items-center gap-0.5 bg-[var(--surface-hover)] p-0.5 rounded-[var(--radius-control)]">
                    {[1, 2, 3].map(stepNum => (
                      <button
                        key={stepNum}
                        onClick={() => setActiveStepTab(stepNum)}
                        className={`h-7 px-2.5 rounded-[6px] text-body font-medium transition-colors duration-100 cursor-pointer ${activeStepTab === stepNum ? 'bg-[var(--ds-selected)] text-text-main font-semibold' : 'text-text-muted hover:text-text-main'}`}
                      >
                        Step {stepNum}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Active Step Copy Card */}
                {selectedDossier.sequenceSteps && (
                  <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] px-4 py-3.5 space-y-4">
                    <div className="space-y-1">
                      <label className="text-caption font-medium text-[var(--text-muted)] block mb-1.5">Subject line</label>
                      <input
                        value={selectedDossier.sequenceSteps[activeStepTab - 1]?.subject || selectedDossier.draftedSubject}
                        readOnly
                        className="w-full h-[var(--ds-control-h)] px-3 bg-[var(--ds-panel)] border border-[var(--ds-border)] rounded-[var(--radius-input)] text-body-lg text-[var(--ds-text)] outline-none"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-caption font-medium text-[var(--text-muted)] block mb-1.5">Email body</label>
                      <textarea
                        rows={8}
                        value={selectedDossier.sequenceSteps[activeStepTab - 1]?.body || selectedDossier.draftedBody}
                        readOnly
                        className="w-full px-3 py-[5px] bg-[var(--ds-panel)] border border-[var(--ds-border)] rounded-[var(--radius-input)] text-body-lg text-[var(--ds-text)] outline-none resize-none"
                      />
                    </div>

                    <div className="flex items-center justify-between text-caption text-text-muted tabular-nums">
                      <span>Schedule: <strong>Day {selectedDossier.sequenceSteps[activeStepTab - 1]?.delayDays || 0}</strong></span>
                      <span className="text-[var(--ds-success)]">Stops on prospect reply</span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Drawer Footer Actions */}
            <div className="px-4 py-3 border-t border-[var(--border)] flex items-center justify-between gap-4">
              <Button onClick={() => setSelectedDossier(null)}>Close</Button>

              {selectedDossier.status === 'DRAFTED' && (
                <Button variant="primary" icon={<Send className="w-4 h-4" aria-hidden />}
                  onClick={() => { approveBatchMutation.mutate([selectedDossier.id]); setSelectedDossier(null); }}
                  disabled={approveBatchMutation.isPending}>
                  Approve and dispatch email
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Deploy New SDR Modal ── */}
      <NewSdrAgentModal
        isOpen={isNewAgentModalOpen}
        onClose={() => setIsNewAgentModalOpen(false)}
        onSuccess={(newAgent) => {
          if (newAgent?.id) setSelectedAgentId(newAgent.id);
        }}
      />
    </div>
  );
}
