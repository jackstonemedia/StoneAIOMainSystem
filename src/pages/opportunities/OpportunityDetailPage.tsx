import React, { useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft, Trophy, XCircle, Copy, Trash2, User, Phone, Mail,
  Plus, X, Check, Edit2, Calendar, DollarSign, Tag as TagIcon, Clock,
  FileText, CheckSquare, Building2,
  Lock, RefreshCw, Send, CheckCircle2, ChevronDown
} from '../../components/shared/icons';
import { motion, AnimatePresence } from 'motion/react';
import { opportunitiesApi } from '../../lib/api/opportunities';
import { apiFetch } from '../../lib/apiClient';
import { useToast } from '../../components/ui/Toast';
import { NotionEditor } from '../../components/editor/NotionEditor';
import { WonLostReasonModal } from './components/WonLostReasonModal';
import { RequiredFieldsModal } from './components/RequiredFieldsModal';
import type { Opportunity, Pipeline, Stage, CustomField, Tag } from '../../types/opportunities';
import CrmTimeline from '../../components/crm/CrmTimeline';
import CustomFieldValues from '../../components/crm/CustomFieldValues';
import CustomerWorkflowsPanel from '../../components/crm/CustomerWorkflowsPanel';
import { Button, PageFrame, Tag as TagPill } from '../../components/shared';
import { ProfileStrip, StageProgress } from '../crm/components/ProfileStrip';

function parseJsonSafe<T>(jsonStr: any, fallback: T): T {
  if (!jsonStr) return fallback;
  if (typeof jsonStr !== 'string') return jsonStr as T;
  try {
    return JSON.parse(jsonStr) as T;
  } catch {
    return fallback;
  }
}

export default function OpportunityDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { toast } = useToast();

  const [hideEmptyFields, setHideEmptyFields] = useState(false);
  const [commsTab, setCommsTab] = useState<'internal'>('internal');
  const [commsText, setCommsText] = useState('');

  // Right panel tabs
  const [rightTab, setRightTab] = useState<'activity' | 'notes' | 'tasks'>('activity');
  const [isRightPanelOpen, setIsRightPanelOpen] = useState(true);

  // Notes state
  const [newNote, setNewNote] = useState('');
  const [newNoteTitle, setNewNoteTitle] = useState('');
  const [isCreatingNote, setIsCreatingNote] = useState(false);
  const [selectedColor, setSelectedColor] = useState('#fef3c7');

  // Tag state
  const [isAddingTag, setIsAddingTag] = useState(false);
  const [newTagText, setNewTagText] = useState('');

  // Modals & prompts
  const [showWonLostModal, setShowWonLostModal] = useState<'won' | 'lost' | null>(null);
  const [linkContactOpen, setLinkContactOpen] = useState(false);
  const [selectedContactToLink, setSelectedContactToLink] = useState('');
  const [contactSearchTerm, setContactSearchTerm] = useState('');
  const [showRequiredFieldsModal, setShowRequiredFieldsModal] = useState(false);
  const [pendingTargetStage, setPendingTargetStage] = useState<Stage | null>(null);

  // ── Queries ──────────────────────────────────────────────────────────────────
  const { data: opp, isLoading, error } = useQuery<Opportunity>({
    queryKey: ['opportunity', id],
    queryFn: () => opportunitiesApi.get(id!),
    enabled: Boolean(id),
  });

  const { data: pipelines = [] } = useQuery<Pipeline[]>({
    queryKey: ['opportunities-pipelines'],
    queryFn: () => opportunitiesApi.listPipelines(),
  });

  const { data: workspaceTags = [] } = useQuery<Tag[]>({
    queryKey: ['opportunities-tags'],
    queryFn: () => opportunitiesApi.listTags(),
  });

  const { data: allContacts = [] } = useQuery<any[]>({
    queryKey: ['contacts'],
    queryFn: () => apiFetch('/api/crm/contacts').then(r => r.ok ? r.json().then(d => d.contacts || d || []) : []),
  });

  // Fetch opportunity events/logs
  const { data: events = [] } = useQuery<any[]>({
    queryKey: ['opportunity-events', id],
    queryFn: async () => {
      try {
        const res = await apiFetch(`/api/opportunities/${id}/logs`);
        if (res.ok) return res.json();
      } catch { /* ignore — best-effort */ }
      return opp?.opportunityLogs || [];
    },
    enabled: Boolean(id),
  });

  const { data: dealTasks = [] } = useQuery<any[]>({
    queryKey: ['tasks', 'deal', id],
    queryFn: () => apiFetch(`/api/crm/tasks?dealId=${id}`).then(r => (r.ok ? r.json() : [])),
    enabled: Boolean(id),
  });

  const pipeline = opp?.pipelineStage?.pipeline || pipelines.find(p => p.stages?.some(s => s.id === opp?.pipelineStageId));
  const stages = pipeline?.stages || [];
  const lineItems = opp?.lineItems || [];

  // ── Mutations ────────────────────────────────────────────────────────────────
  const updateMut = useMutation({
    mutationFn: (data: Partial<Opportunity>) => opportunitiesApi.update(id!, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['opportunity', id] });
      qc.invalidateQueries({ queryKey: ['opportunities'] });
      toast('success', 'Opportunity updated');
    },
    onError: (err: any) => toast('error', 'Failed to update', err.message),
  });

  const deleteMut = useMutation({
    mutationFn: () => opportunitiesApi.delete(id!),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['opportunities'] });
      toast('success', 'Opportunity deleted');
      navigate('/crm/opportunities');
    },
    onError: (err: any) => toast('error', 'Failed to delete', err.message),
  });

  const duplicateMut = useMutation({
    mutationFn: () => opportunitiesApi.duplicate(id!),
    onSuccess: (newOpp) => {
      qc.invalidateQueries({ queryKey: ['opportunities'] });
      toast('success', 'Opportunity duplicated');
      navigate(`/crm/opportunities/${newOpp.id}`);
    },
  });



  const addEventMut = useMutation({
    mutationFn: async ({ type, content, title }: { type: string; content: string; title?: string }) => {
      const res = await apiFetch(`/api/opportunities/${id}/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type,
          title: title || 'Internal Note',
          content,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to log activity');
      }
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['opportunity-events', id] });
      qc.invalidateQueries({ queryKey: ['opportunity', id, 'timeline'] });
      qc.invalidateQueries({ queryKey: ['opportunity', id] });
      setCommsText('');
      toast('success', 'Activity logged');
    },
    onError: (err: any) => toast('error', 'Failed to log activity', err.message),
  });

  const handleSendComms = () => {
    if (!commsText.trim()) return;
    addEventMut.mutate({
      type: commsTab === 'internal' ? 'internal_comment' : commsTab,
      content: commsText,
    });
  };

  // Stage change handler
  const handleStageSelect = (newStage: Stage) => {
    if (newStage.isWon) {
      setShowWonLostModal('won');
      return;
    }
    if (newStage.isLost) {
      setShowWonLostModal('lost');
      return;
    }

    const reqFields = parseJsonSafe<string[]>(newStage.requiredFieldsJson, []);
    if (reqFields.length > 0) {
      const missing: string[] = [];
      const customObj = opp?.customFields || {};
      for (const rf of reqFields) {
        if (rf === 'contactId' && !opp?.contactId) missing.push('Contact');
        else if (rf === 'amount' && !opp?.amount) missing.push('Value');
        else if (rf === 'closeDate' && !opp?.closeDate) missing.push('Close Date');
        else if (rf === 'source' && !opp?.source) missing.push('Source');
        else if (rf.startsWith('cf_')) {
          const k = rf.replace('cf_', '');
          if (!customObj[k]) missing.push(k);
        }
      }
      if (missing.length > 0) {
        setPendingTargetStage(newStage);
        setShowRequiredFieldsModal(true);
        return;
      }
    }

    updateMut.mutate({ pipelineStageId: newStage.id });
  };

  const handleAddTag = (tagName: string) => {
    if (!opp) return;
    const currentTags = opp.tags || [];
    if (!currentTags.includes(tagName)) {
      updateMut.mutate({ tags: [...currentTags, tagName] });
    }
    setNewTagText('');
    setIsAddingTag(false);
  };

  const handleRemoveTag = (tagName: string) => {
    if (!opp) return;
    const updated = (opp.tags || []).filter(t => t !== tagName);
    updateMut.mutate({ tags: updated });
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full text-text-muted text-sm">
        <div className="w-8 h-8 rounded-full border-2 border-[var(--ds-accent)] border-t-transparent animate-spin mr-3" />
        Loading opportunity details...
      </div>
    );
  }

  if (error || !opp) {
    return (
      <div className="p-12 text-center space-y-3">
        <h2 className="text-[18px] font-bold text-text-main">Opportunity Not Found</h2>
        <p className="text-xs text-text-muted">The requested opportunity does not exist or was deleted.</p>
        <Link to="/crm/opportunities" className="inline-block px-4 py-2 bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] border-transparent text-[var(--text-main)] text-xs font-semibold rounded-lg mt-2">
          Back to Opportunities
        </Link>
      </div>
    );
  }

  const currentStage = opp.pipelineStage || stages.find(s => s.id === opp.pipelineStageId) || stages[0];

  const openRight = (tab: typeof rightTab) => { setRightTab(tab); setIsRightPanelOpen(true); };
  return (
    <PageFrame legacyHeader
      title={opp.title}
      totals={`${currentStage?.name || 'In Pipeline'} · $${(opp.amount || 0).toLocaleString()}`}
      mainAction={
        <Button variant="primary" icon={<Trophy className="w-4 h-4" aria-hidden />} onClick={() => setShowWonLostModal('won')}>
          Won
        </Button>
      }
      menuGroups={[
        {
          label: 'View',
          items: [
            { id: 'activity', label: 'Activity', checked: rightTab === 'activity', onSelect: () => openRight('activity') },
            { id: 'notes', label: 'Notes', checked: rightTab === 'notes', onSelect: () => openRight('notes') },
            { id: 'tasks', label: 'Tasks', checked: rightTab === 'tasks', onSelect: () => openRight('tasks') },
          ],
        },
        {
          label: 'Data',
          items: [
            { id: 'lost', label: 'Mark Lost', onSelect: () => setShowWonLostModal('lost') },
            { id: 'duplicate', label: 'Duplicate Opportunity', onSelect: () => duplicateMut.mutate() },
            { id: 'back', label: 'Back to Opportunities', onSelect: () => navigate('/crm/opportunities') },
            {
              id: 'delete',
              label: 'Delete Opportunity',
              danger: true,
              onSelect: () => {
                if (window.confirm('Delete this opportunity permanently?')) deleteMut.mutate();
              },
            },
          ],
        },
      ]}
    >
      {/* Record layout: properties | conversation | context */}
      <div className="flex-1 flex w-full bg-bg min-h-0 overflow-y-auto lg:overflow-hidden">
        <div
          className="flex-1 flex flex-col lg:flex-row w-full bg-bg lg:overflow-hidden min-h-0"
        >
          {/* Column 1: Opportunity Form (~340px) */}
          <div className="w-full lg:w-[340px] flex flex-col shrink-0 bg-transparent lg:border-r border-border lg:overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
            {/* Header */}
            <div className="flex items-center justify-between p-4 border-b border-border gap-2 shrink-0">
              <Link
                to="/crm/opportunities"
                className="flex items-center text-[12px] font-semibold text-text-muted hover:text-[var(--text-main)] transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5 mr-0.5" /> Back
              </Link>

            </div>

            {/* Hide Empty Fields Toggle */}
            <div
              className="p-4 flex items-center gap-2 border-b border-border/50 cursor-pointer hover:bg-surface-hover/30 transition-colors"
              onClick={() => setHideEmptyFields(!hideEmptyFields)}
            >
              <div
                className={`w-4 h-4 rounded border flex items-center justify-center transition-colors ${
                  hideEmptyFields ? 'bg-[var(--ds-button-bg)] border-transparent' : 'bg-transparent border-border'
                }`}
              >
                {hideEmptyFields && <CheckSquare className="w-3.5 h-3.5 text-[var(--ds-button-text)]" />}
              </div>
              <span className="text-[12px] font-medium text-text-main">Hide empty fields</span>
            </div>

            {/* Properties Form */}
            <div className="flex-1 flex flex-col p-5 pb-20 space-y-6">
              {/* Opportunity Details Section */}
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-[var(--text-main)] mb-2">
                  <span className="text-[14px] font-bold">Opportunity Details</span>
                </div>

                {/* Title */}
                <div className="flex flex-col relative group">
                  <label className="text-[12px] font-semibold text-text-muted mb-1.5">Opportunity Name</label>
                  <input
                    type="text"
                    defaultValue={opp.title}
                    onBlur={e => {
                      if (e.target.value !== opp.title && e.target.value.trim()) {
                        updateMut.mutate({ title: e.target.value.trim() });
                      }
                    }}
                    className="w-full bg-surface border border-border/70 rounded-[var(--radius-control)] text-[13px] font-medium text-text-main h-[var(--ds-control-h)] px-3 focus:outline-none focus:border-[var(--ds-accent)] transition-all"
                  />
                </div>

                {/* Amount */}
                <div className="flex flex-col relative group">
                  <label className="text-[12px] font-semibold text-text-muted mb-1.5">Opportunity Value ($)</label>
                  <input
                    type="number"
                    defaultValue={opp.amount}
                    onBlur={e => {
                      const val = parseFloat(e.target.value);
                      if (!isNaN(val) && val !== opp.amount) {
                        updateMut.mutate({ amount: val });
                      }
                    }}
                    className="w-full bg-surface border border-border/70 rounded-[var(--radius-control)] text-[13px] font-medium text-text-main h-[var(--ds-control-h)] px-3 focus:outline-none focus:border-[var(--ds-accent)] transition-all font-mono"
                  />
                </div>

                {/* Pipeline Stage */}
                <div className="flex flex-col relative group">
                  <label className="text-[12px] font-semibold text-text-muted mb-1.5">Stage</label>
                  <select
                    value={currentStage?.id || ''}
                    onChange={e => {
                      const target = stages.find(s => s.id === e.target.value);
                      if (target) handleStageSelect(target);
                    }}
                    className="w-full bg-surface border border-border/70 rounded-[var(--radius-control)] text-[13px] font-medium text-text-main h-[var(--ds-control-h)] px-3 focus:outline-none focus:border-[var(--ds-accent)] transition-all"
                  >
                    {stages.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Close Date */}
                {(!hideEmptyFields || opp.closeDate) && (
                  <div className="flex flex-col relative group">
                    <label className="text-[12px] font-semibold text-text-muted mb-1.5">Expected Close Date</label>
                    <input
                      type="date"
                      defaultValue={opp.closeDate ? new Date(opp.closeDate).toISOString().split('T')[0] : ''}
                      onChange={e => updateMut.mutate({ closeDate: e.target.value ? new Date(e.target.value).toISOString() : undefined })}
                      className="w-full bg-surface border border-border/70 rounded-[var(--radius-control)] text-[13px] font-medium text-text-main h-[var(--ds-control-h)] px-3 focus:outline-none focus:border-[var(--ds-accent)] transition-all"
                    />
                  </div>
                )}

                {/* Probability */}
                {(!hideEmptyFields || opp.probability !== undefined) && (
                  <div className="flex flex-col relative group">
                    <label className="text-[12px] font-semibold text-text-muted mb-1.5">Win Probability (%)</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      defaultValue={opp.probability ?? 50}
                      onBlur={e => {
                        const val = parseInt(e.target.value, 10);
                        if (!isNaN(val)) updateMut.mutate({ probability: val });
                      }}
                      className="w-full bg-surface border border-border/70 rounded-[var(--radius-control)] text-[13px] font-medium text-text-main h-[var(--ds-control-h)] px-3 focus:outline-none focus:border-[var(--ds-accent)] transition-all font-mono"
                    />
                  </div>
                )}

                {/* Source */}
                {(!hideEmptyFields || opp.source) && (
                  <div className="flex flex-col relative group">
                    <label className="text-[12px] font-semibold text-text-muted mb-1.5">Lead Source</label>
                    <input
                      type="text"
                      defaultValue={opp.source || ''}
                      onBlur={e => updateMut.mutate({ source: e.target.value })}
                      placeholder="e.g. Website, Referral"
                      className="w-full bg-surface border border-border/70 rounded-[var(--radius-control)] text-[13px] font-medium text-text-main h-[var(--ds-control-h)] px-3 focus:outline-none focus:border-[var(--ds-accent)] transition-all"
                    />
                  </div>
                )}
              </div>

              {/* Associated Contact & Company */}
              <div className="space-y-4 pt-5 border-t border-border/50 mt-6">
                <div className="flex items-center justify-between text-[var(--text-main)] mb-2">
                  <span className="text-[14px] font-bold">Associated Details</span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedContactToLink(opp.contact?.id || '');
                      setContactSearchTerm('');
                      setLinkContactOpen(true);
                    }}
                    className="text-[12px] font-semibold text-[var(--text-main)] hover:text-[var(--text-main)]/80 flex items-center gap-1 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5 text-[var(--text-main)]" /> {opp.contact ? 'Change Contact' : 'Link Contact'}
                  </button>
                </div>

                {/* Contact Card */}
                {opp.contact ? (
                  <div className="p-3 rounded-lg bg-surface border border-border/70 flex items-center justify-between group">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-full bg-[var(--surface-hover)] text-[var(--text-main)] font-bold text-xs flex items-center justify-center shrink-0">
                        {opp.contact.firstName[0]}
                      </div>
                      <div>
                        <Link
                          to={`/crm/contacts/${opp.contact.id}`}
                          className="text-[13px] font-bold text-text-main hover:text-[var(--text-main)] transition-colors block"
                        >
                          {opp.contact.firstName} {opp.contact.lastName || ''}
                        </Link>
                        <span className="text-[11px] text-text-muted">{opp.contact.email || opp.contact.phone || 'Contact'}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => updateMut.mutate({ contactId: null as any })}
                      className="text-text-muted hover:text-[var(--ds-danger)] p-1 transition-colors opacity-0 group-hover:opacity-100"
                      title="Unlink Contact"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="p-3 rounded-lg bg-surface/40 border border-border/50 flex items-center justify-between">
                    <span className="text-[12px] text-text-muted italic">No contact associated</span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedContactToLink('');
                        setContactSearchTerm('');
                        setLinkContactOpen(true);
                      }}
                      className="text-[12px] font-semibold text-[var(--text-main)] hover:text-[var(--text-main)]/80 flex items-center gap-1 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5 text-[var(--text-main)]" /> Link Contact
                    </button>
                  </div>
                )}

                {/* Company Card */}
                {opp.company ? (
                  <div className="p-3 rounded-lg bg-surface border border-border/70 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-lg bg-surface-hover text-text-muted flex items-center justify-center shrink-0">
                        <Building2 className="w-4 h-4" />
                      </div>
                      <div>
                        <Link
                          to={`/crm/companies/${opp.company.id}`}
                          className="text-[13px] font-bold text-text-main hover:text-[var(--text-main)] transition-colors block"
                        >
                          {opp.company.name}
                        </Link>
                        <span className="text-[11px] text-text-muted">{(opp.company as any)?.industry || 'Company'}</span>
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>

              {/* Tags & Labels */}
              <div className="space-y-3 pt-5 border-t border-border/50 mt-6">
                <div className="flex items-center justify-between text-[var(--text-main)]">
                  <span className="text-[13px] font-bold flex items-center gap-2">
                    <TagIcon className="w-3.5 h-3.5 text-[var(--text-main)]" /> Tags &amp; Labels
                  </span>
                  {!isAddingTag && (
                    <button
                      type="button"
                      onClick={() => setIsAddingTag(true)}
                      className="text-[11px] font-semibold text-[var(--text-main)] hover:text-[var(--text-main)]/80 flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3 text-[var(--text-main)]" /> Add
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {(opp.tags || []).map(tag => (
                    <TagPill key={tag} onRemove={() => handleRemoveTag(tag)} removeLabel={`Remove tag ${tag}`}>
                      {tag}
                    </TagPill>
                  ))}
                  {(opp.tags || []).length === 0 && !isAddingTag && (
                    <span className="text-[11px] text-text-muted italic">No tags added</span>
                  )}
                </div>

                {isAddingTag && (
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="text"
                      autoFocus
                      value={newTagText}
                      onChange={e => setNewTagText(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter' && newTagText.trim()) {
                          handleAddTag(newTagText.trim());
                        } else if (e.key === 'Escape') {
                          setIsAddingTag(false);
                          setNewTagText('');
                        }
                      }}
                      placeholder="Type tag & press Enter..."
                      className="flex-1 bg-surface border border-[var(--ds-accent)] rounded-[var(--radius-control)] text-[12px] font-medium text-text-main py-1 px-2.5 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (newTagText.trim()) handleAddTag(newTagText.trim());
                      }}
                      className="px-2.5 py-1 bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] border-transparent text-[var(--text-main)] rounded text-[11px] font-bold"
                    >
                      Add
                    </button>
                  </div>
                )}
              </div>

              {/* Custom fields — workspace definitions + this opportunity's values */}
              <div className="space-y-3 pt-5 border-t border-border/50 mt-6">
                <div className="flex items-center gap-2 text-[var(--text-main)] mb-2">
                  <span className="text-[13px] font-bold">Custom Fields</span>
                </div>
                {id && (
                  <CustomFieldValues
                    entityType="deal"
                    entityId={id}
                    valuesJson={opp.customFieldsJson ?? opp.customFields}
                    savePath={`/api/opportunities/${id}`}
                    invalidateKeys={[['opportunity', id], ['opportunities']]}
                  />
                )}
              </div>

              {/* Unified Phase 5: estimate → job → customer invoice */}
              {id && <CustomerWorkflowsPanel dealId={id} dealTitle={opp.title} />}
            </div>
          </div>

          {/* Column 2: Activity Canvas & Messaging Area (flex-1) */}
          <div className="flex-1 flex flex-col bg-[var(--bg)] lg:border-r border-border relative min-w-0 min-h-[560px] lg:min-h-0">
            {/* Conversation / Activity Canvas */}
            <div className="flex-1 overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none] px-4 py-4 sm:px-6">
              <div className="flex flex-col gap-4">
                {/* Deal-specific panel: shared profile shell, deal numbers */}
                <ProfileStrip
                  title="Deal"
                  items={[
                    { label: 'Value', value: `$${(opp.amount || 0).toLocaleString()}` },
                    { label: 'Stage', value: currentStage?.name || '—', hint: opp.daysInStage != null ? `${opp.daysInStage} days in stage` : undefined },
                    { label: 'Close date', value: opp.closeDate ? new Date(opp.closeDate).toLocaleDateString() : null, danger: Boolean(opp.closeDate && new Date(opp.closeDate).getTime() < Date.now() && !currentStage?.isWon && !currentStage?.isLost) },
                    { label: 'Probability', value: opp.probability != null ? `${opp.probability}%` : null },
                    { label: 'Weighted value', value: opp.probability != null ? `$${Math.round((opp.amount || 0) * opp.probability / 100).toLocaleString()}` : null },
                    { label: 'Next step', value: dealTasks.find((t: any) => t.status !== 'completed' && t.status !== 'done')?.title || null },
                    { label: 'Contact', value: opp.contact ? `${opp.contact.firstName} ${opp.contact.lastName || ''}`.trim() : null },
                    { label: 'Company', value: opp.company?.name || null },
                  ]}
                >
                  <StageProgress
                    stages={stages}
                    currentId={currentStage?.id}
                    onSelect={(stageId) => { const s = stages.find((x) => x.id === stageId); if (s) handleStageSelect(s); }}
                  />
                </ProfileStrip>
                {/* Stage Banner Event */}
                <div className="p-4 rounded-xl bg-surface/50 border border-border/50 text-[13px] flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: currentStage?.color || '#3b82f6' }}
                    />
                    <span className="text-text-main font-semibold">
                      Currently in <strong className="text-[var(--text-main)]">{currentStage?.name}</strong>
                    </span>
                  </div>
                  {opp.daysInStage != null && (
                    <span className="text-xs text-text-muted">{opp.daysInStage} days in stage</span>
                  )}
                </div>

                {/* Logged Activities & Messages */}
                {events.map((evt: any) => (
                  <div
                    key={evt.id}
                    className="flex flex-col max-w-[85%] mb-2 ml-auto items-end"
                  >
                    <div className="flex items-center gap-2 mb-1.5 flex-row-reverse">
                      <span className="text-[12px] font-bold text-[var(--text-main)]">
                        {evt.title || 'Internal Note'}
                      </span>
                      <span className="text-[11px] text-text-muted/60">
                        {evt.createdAt ? new Date(evt.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                      </span>
                    </div>
                    <div className="p-4 rounded-[8px] bg-surface/40 border border-border/40 text-[13px] text-text-main shadow-sm rounded-tr-sm">
                      <div className="prose prose-sm text-text-main [--tw-prose-body:var(--text-main)] [--tw-prose-headings:var(--text-main)] [--tw-prose-bold:var(--text-main)] [--tw-prose-code:var(--text-main)] [--tw-prose-links:var(--accent-blue)] [--tw-prose-bullets:var(--text-muted)] [--tw-prose-counters:var(--text-muted)] [--tw-prose-quotes:var(--text-muted)] [--tw-prose-hr:var(--border)]" dangerouslySetInnerHTML={{ __html: evt.content }} />
                    </div>
                  </div>
                ))}

                {events.length === 0 && (
                  <div className="py-12 text-center text-text-muted space-y-2">
                    <Clock className="w-8 h-8 mx-auto opacity-30" />
                    <p className="text-[13px] font-medium text-text-main">No activities recorded yet</p>
                    <p className="text-[11px] text-text-muted max-w-xs mx-auto">
                      Log internal notes, emails, and calls with the composer below to track opportunity progress.
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* Composer Anchored at Bottom */}
            <div className="border-t border-border bg-transparent flex flex-col shrink-0">
              <div className="flex items-center border-b border-border px-5 pt-3 gap-6">
                {[
                  { id: 'internal', label: 'Internal Note' },
                ].map(t => (
                  <button
                    key={t.id}
                    onClick={() => setCommsTab(t.id as any)}
                    className={`flex items-center gap-1.5 pb-3 text-[13px] font-bold transition-colors border-b-[2px] -mb-[1px] ${
                      commsTab === t.id
                        ? 'text-[var(--text-main)] border-[var(--ds-accent)]'
                        : 'text-text-muted hover:text-text-main border-transparent'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="p-4 flex flex-col gap-3">
                <NotionEditor
                  content={commsText}
                  onChange={html => setCommsText(html)}
                  minHeight="min-h-[100px]"
                  placeholder={
'Type internal opportunity note...'
                  }
                />

                <div className="flex items-center justify-between pt-2">
                  <span className="text-[11px] text-text-muted">Log records this on the timeline</span>
                  <button
                    type="button"
                    disabled={!commsText.trim() || addEventMut.isPending}
                    onClick={handleSendComms}
                    className="px-4 py-2 bg-[var(--ds-button-bg)] hover:bg-[var(--ds-button-hover)] text-[var(--ds-button-text)] border-transparent text-[var(--text-main)] text-[12px] font-bold rounded-lg flex items-center gap-1.5 transition-colors shadow-sm disabled:opacity-40"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Log Note</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Column 3: Right Collapsible Panel + 52px Icon Rail */}
          <div className="flex flex-col lg:flex-row lg:h-full shrink-0 lg:border-l border-border bg-surface">
            {isRightPanelOpen && (
              <div className="w-full lg:w-[360px] flex flex-col shrink-0 bg-transparent overflow-hidden lg:border-r border-border/50 max-h-[75vh] lg:max-h-none">
                {/* Header */}
                <div className="flex items-center justify-between px-6 py-4 border-b border-border/50 bg-surface shrink-0">
                  <span className="text-[14px] font-bold text-text-main capitalize">
                    {rightTab}
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => setIsRightPanelOpen(false)}
                      className="text-text-muted hover:text-text-main transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Tab Content */}
                <div className="flex-1 overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none] p-6">
                  {/* Activity Tab — unified timeline */}
                  {rightTab === 'activity' && id && (
                    <CrmTimeline endpoint={`/api/opportunities/${id}/timeline`} queryKey={['opportunity', id]} />
                  )}

                  {/* Notes Tab */}
                  {rightTab === 'notes' && (
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <span className="text-caption font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                          Notes
                        </span>
                        {!isCreatingNote && (
                          <button
                            onClick={() => setIsCreatingNote(true)}
                            className="text-xs text-[var(--text-main)] font-bold hover:text-[var(--text-main)]/80 flex items-center gap-1"
                          >
                            <Plus className="w-3.5 h-3.5 text-[var(--text-main)]" /> New Note
                          </button>
                        )}
                      </div>

                      {isCreatingNote && (
                        <div className="p-4 rounded-xl bg-surface border border-border space-y-3">
                          <input
                            type="text"
                            placeholder="Note title..."
                            value={newNoteTitle}
                            onChange={e => setNewNoteTitle(e.target.value)}
                            className="w-full bg-surface-hover border border-border rounded-lg px-3 py-1.5 text-xs text-text-main outline-none"
                          />
                          <NotionEditor
                            content={newNote}
                            onChange={html => setNewNote(html)}
                            minHeight="min-h-[120px]"
                            placeholder="Add note content..."
                          />
                          <div className="flex items-center justify-between pt-2">
                            <button
                              onClick={() => {
                                setIsCreatingNote(false);
                                setNewNote('');
                                setNewNoteTitle('');
                              }}
                              className="text-xs text-text-muted hover:text-text-main"
                            >
                              Cancel
                            </button>
                            <button
                              onClick={() => {
                                if (newNote.trim()) {
                                  addEventMut.mutate({
                                    type: 'note',
                                    title: newNoteTitle || 'Opportunity Note',
                                    content: newNote,
                                  });
                                  setIsCreatingNote(false);
                                  setNewNote('');
                                  setNewNoteTitle('');
                                }
                              }}
                              className="px-3 py-1 bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] border-transparent text-[var(--text-main)] text-xs font-bold rounded-lg"
                            >
                              Save Note
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Tasks Tab */}
                  {rightTab === 'tasks' && (
                    <div className="space-y-3">
                      {dealTasks.map((t: any) => (
                        <div key={t.id} className="p-3 rounded-xl bg-surface border border-border flex items-center justify-between text-xs">
                          <div className="flex items-center gap-2">
                            <CheckSquare className="w-4 h-4 text-[var(--text-main)] shrink-0" />
                            <span className="font-bold text-text-main">{t.title}</span>
                            <span className="text-text-muted">({t.status})</span>
                          </div>
                          {t.dueDate && (
                            <span className="text-[10px] text-text-muted">{new Date(t.dueDate).toLocaleDateString()}</span>
                          )}
                        </div>
                      ))}
                      {dealTasks.length === 0 && (
                        <div className="py-8 text-center text-text-muted text-xs">No tasks linked to this opportunity</div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Vertical Icon Rail */}
            <div className="w-full lg:w-[52px] flex flex-row lg:flex-col items-center justify-center lg:justify-start py-2 lg:py-4 gap-2 bg-surface shrink-0 order-first lg:order-none">
              {[
                { id: 'activity', icon: Clock, label: 'Activity' },
                { id: 'notes', icon: FileText, label: 'Notes' },
                { id: 'tasks', icon: CheckSquare, label: 'Tasks' },
              ].map(tab => (
                <button
                  key={tab.id}
                  onClick={() => {
                    setRightTab(tab.id as any);
                    setIsRightPanelOpen(true);
                  }}
                  title={tab.label}
                  className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all ${
                    rightTab === tab.id && isRightPanelOpen
                      ? 'bg-[var(--surface-hover)] text-[var(--text-main)] shadow-sm border border-[var(--border)]'
                      : 'text-text-muted hover:text-text-main hover:bg-bg border border-transparent'
                  }`}
                >
                  <tab.icon className="w-[18px] h-[18px]" strokeWidth={2} />
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Won / Lost Reason Modal */}
      <WonLostReasonModal
        isOpen={Boolean(showWonLostModal)}
        type={showWonLostModal || 'won'}
        reasons={pipeline?.wonLostReasons || []}
        opportunityTitle={opp.title}
        onClose={() => setShowWonLostModal(null)}
        onConfirm={async ({ reason, notes }) => {
          if (!showWonLostModal) return;
          try {
            await opportunitiesApi.update(id!, {
              status: showWonLostModal,
              wonLostReason: reason,
              wonLostNotes: notes,
            });
            qc.invalidateQueries({ queryKey: ['opportunity', id] });
            setShowWonLostModal(null);
            toast('success', `Marked as ${showWonLostModal}`);
          } catch (err: any) {
            toast('error', 'Update failed', err.message);
          }
        }}
      />

      {/* Required-fields gate: was set on stage change but never rendered,
          so the stage silently never moved. Rendered now (2026-12-23). */}
      <RequiredFieldsModal
        isOpen={showRequiredFieldsModal}
        opportunity={opp}
        targetStage={pendingTargetStage}
        onClose={() => {
          setShowRequiredFieldsModal(false);
          setPendingTargetStage(null);
        }}
        onConfirm={(values) => {
          if (!pendingTargetStage) return;
          const { amount, closeDate, source, ...custom } = values;
          updateMut.mutate({
            pipelineStageId: pendingTargetStage.id,
            ...(amount !== undefined && amount !== '' ? { amount: parseFloat(amount) } : {}),
            ...(closeDate ? { closeDate: new Date(closeDate).toISOString() } : {}),
            ...(source ? { source } : {}),
            ...(Object.keys(custom).length ? { customFields: { ...(opp.customFields || {}), ...custom } } : {}),
          } as Partial<Opportunity>);
          setShowRequiredFieldsModal(false);
          setPendingTargetStage(null);
        }}
      />

      {/* Link Contact Modal */}
      <AnimatePresence>
        {linkContactOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-md bg-surface border border-border rounded-[20px] p-6 space-y-4 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-[var(--text-main)]">Link Contact to Opportunity</h3>
                <button onClick={() => setLinkContactOpen(false)} className="text-text-muted hover:text-[var(--text-main)]">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3">
                <p className="text-xs text-text-muted">
                  Select a contact from your CRM to associate with <strong className="text-[var(--text-main)]">{opp.title}</strong>.
                </p>

                <div className="relative">
                  <input
                    type="text"
                    value={contactSearchTerm}
                    onChange={e => setContactSearchTerm(e.target.value)}
                    placeholder="Search contacts by name or email..."
                    className="w-full bg-surface-hover border border-border rounded-xl px-3 py-2 text-xs text-[var(--text-main)] outline-none focus:border-[var(--ds-accent)] placeholder:text-text-muted/60"
                  />
                </div>

                <div className="max-h-56 overflow-y-auto space-y-1 divide-y divide-border/20 border border-border/50 rounded-xl p-1 bg-surface-hover/30">
                  {allContacts
                    .filter(c => {
                      const name = `${c.firstName || ''} ${c.lastName || ''} ${c.email || ''}`.toLowerCase();
                      return name.includes(contactSearchTerm.toLowerCase());
                    })
                    .map(c => {
                      const isSelected = selectedContactToLink === c.id;
                      return (
                        <div
                          key={c.id}
                          onClick={() => setSelectedContactToLink(c.id)}
                          className={`p-2.5 rounded-lg flex items-center justify-between cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] border-transparent text-[var(--text-main)] font-semibold'
                              : 'text-text-main hover:bg-surface-hover'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-7 h-7 rounded-full bg-[var(--surface-hover)] text-xs font-bold flex items-center justify-center shrink-0">
                              {(c.firstName || c.email || '?')[0]?.toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-semibold truncate">
                                {c.firstName} {c.lastName || ''}
                              </p>
                              <p className={`text-[11px] truncate ${isSelected ? 'text-[var(--text-main)]/80' : 'text-text-muted'}`}>
                                {c.email || c.phone || 'No email'}
                              </p>
                            </div>
                          </div>
                          {isSelected && <Check className="w-4 h-4 shrink-0 text-[var(--text-main)]" />}
                        </div>
                      );
                    })}

                  {allContacts.length === 0 && (
                    <div className="p-4 text-center text-xs text-text-muted">No contacts found in workspace</div>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
                <button
                  type="button"
                  onClick={() => setLinkContactOpen(false)}
                  className="px-3.5 py-2 text-xs text-text-muted hover:text-[var(--text-main)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!selectedContactToLink || updateMut.isPending}
                  onClick={() => {
                    updateMut.mutate({ contactId: selectedContactToLink });
                    setLinkContactOpen(false);
                  }}
                  className="px-4 py-2 bg-[var(--ds-button-bg)] hover:bg-[var(--ds-button-hover)] text-[var(--ds-button-text)] border-transparent text-[var(--text-main)] text-xs font-bold rounded-lg shadow-sm disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {updateMut.isPending ? 'Linking...' : 'Link Contact'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </PageFrame>
  );
}
