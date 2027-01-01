import { useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import {
  ChevronLeft, Building2, Globe, MapPin, Users, DollarSign,
  Edit2, Trash2, Plus, Mail, Phone, Calendar, Clock,
  CheckCircle2, Sparkles, CheckSquare, Folder, X, ExternalLink,
  Tag, Send, Check, Briefcase, FileText, Search
} from '../../components/shared/icons';
import { motion, AnimatePresence } from 'motion/react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../../lib/apiClient';
import { useToast } from '../../components/ui/Toast';
import { NotionEditor } from '../../components/editor/NotionEditor';
import LeadScoreRing from '../../components/crm/LeadScoreRing';
import { SalesQuickActions } from '../sales/SalesQuickActions';
import CrmTimeline from '../../components/crm/CrmTimeline';
import CustomFieldValues from '../../components/crm/CustomFieldValues';
import { Button, PageFrame, Tag as TagPill } from '../../components/shared';
import { ProfileStrip } from './components/ProfileStrip';

interface Company {
  id: string;
  name: string;
  website?: string;
  industry?: string;
  location?: string;
  employees?: string;
  revenue?: string;
  description?: string;
  logoUrl?: string;
  createdAt: string;
  updatedAt?: string;
  tagsJson?: string;
  /** Company health, Option A (item 7) — computed on read by GET /companies/:id; null renders "—" */
  healthScore?: number | null;
  healthDetail?: { contactCount: number; openDealCount: number };
  customFieldsJson?: string | null;
  contacts?: Contact[];
  deals?: Deal[];
}

interface Contact {
  id: string;
  firstName: string;
  lastName: string;
  title?: string;
  email?: string;
  phone?: string;
  companyId?: string;
}

interface Deal {
  id: string;
  title: string;
  amount: number;
  priority?: string;
  pipelineStage?: { id: string; name: string; color: string };
  closeDate?: string;
  companyId?: string;
}

interface Task {
  id: string;
  title: string;
  description?: string;
  dueDate?: string;
  status: string;
  priority: string;
  companyId?: string;
}

export default function CompanyDetail() {
  const { id } = useParams();
  const qc = useQueryClient();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [hideEmptyFields, setHideEmptyFields] = useState(false);
  const [commsTab, setCommsTab] = useState<'internal' | 'email' | 'call'>('internal');
  const [commsText, setCommsText] = useState('');

  // Right panel tab
  const [rightTab, setRightTab] = useState<'contacts' | 'deals' | 'tasks' | 'notes' | 'activity'>('contacts');
  const [isRightPanelOpen, setIsRightPanelOpen] = useState(true);

  // Notes state
  const [newNote, setNewNote] = useState('');
  const [newNoteTitle, setNewNoteTitle] = useState('');
  const [isCreatingNote, setIsCreatingNote] = useState(false);
  const [selectedColor, setSelectedColor] = useState('#fef3c7');

  // Tag state
  const [isAddingTag, setIsAddingTag] = useState(false);
  const [newTagInput, setNewTagInput] = useState('');

  // Modals state
  const [linkContactOpen, setLinkContactOpen] = useState(false);
  const [selectedContactToLink, setSelectedContactToLink] = useState('');
  const [contactSearchQuery, setContactSearchQuery] = useState('');
  const [newDealOpen, setNewDealOpen] = useState(false);
  const [newDealForm, setNewDealForm] = useState({ title: '', amount: '', stageId: '' });

  // ── Fetch Company ──────────────────────────────────────────────────────────
  // Phase 2 Slice 4: contacts + opportunities come from the detail
  // response's included relations. The old page filtered the paginated
  // contact list by a companyId the list select never returned, so
  // Contacts (0) showed for every company.
  const { data: company, isLoading, error: companyError } = useQuery<Company | null>({
    queryKey: ['company', id],
    queryFn: async () => {
      const r = await apiFetch(`/api/crm/companies/${id}`);
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`Company failed to load (${r.status})`);
      return r.json();
    },
    enabled: Boolean(id),
  });
  const companyContacts: Contact[] = company?.contacts || [];
  const companyDeals: Deal[] = company?.deals || [];

  // All contacts only for the link-contact picker (searchable, capped).
  const { data: allContacts = [] } = useQuery<Contact[]>({
    queryKey: ['contacts', 'link-picker'],
    queryFn: () => apiFetch('/api/crm/contacts?limit=50').then(r => (r.ok ? r.json().then(d => d.contacts || d || []) : [])),
    enabled: linkContactOpen,
  });

  // Fetch pipelines for stages
  const { data: pipelines = [] } = useQuery<any[]>({
    queryKey: ['pipelines'],
    queryFn: () => apiFetch('/api/crm/pipelines').then(r => (r.ok ? r.json() : [])),
  });
  const allStages = pipelines.flatMap(p => p.stages || []);

  // Fetch tasks
  const { data: companyTasks = [] } = useQuery<Task[]>({
    queryKey: ['tasks', 'company', id],
    queryFn: () => apiFetch(`/api/crm/tasks?companyId=${id}`).then(r => (r.ok ? r.json() : [])),
    enabled: Boolean(id),
  });

  // Fetch workspace tags
  const { data: workspaceTags = [] } = useQuery<string[]>({
    queryKey: ['workspace-tags'],
    queryFn: () => apiFetch('/api/crm/tags').then(r => (r.ok ? r.json() : [])),
  });

  // Fetch events / activity
  const { data: events = [] } = useQuery<any[]>({
    queryKey: ['company-events', id],
    queryFn: async () => {
      try {
        const res = await apiFetch(`/api/crm/companies/${id}/events`);
        if (res.ok) return res.json();
      } catch { /* ignore — best-effort */ }
      return [];
    },
    enabled: Boolean(id),
  });

  // ── Mutations ──────────────────────────────────────────────────────────────
  const updateCompany = useMutation({
    mutationFn: async (data: Partial<Company>) => {
      const res = await apiFetch(`/api/crm/companies/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error('Failed to update company');
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['company', id] });
      qc.invalidateQueries({ queryKey: ['companies'] });
      toast('success', 'Company updated');
    },
    onError: () => toast('error', 'Failed to update'),
  });

  const linkContactMutation = useMutation({
    mutationFn: async (contactId: string) => {
      const res = await apiFetch(`/api/crm/contacts/${contactId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId: id }),
      });
      if (!res.ok) throw new Error('Failed to link contact');
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['contacts'] });
      qc.invalidateQueries({ queryKey: ['company', id] });
      setLinkContactOpen(false);
      setSelectedContactToLink('');
      toast('success', 'Contact linked to company');
    },
  });

  const unlinkContact = async (contactId: string) => {
    try {
      await apiFetch(`/api/crm/contacts/${contactId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId: null }),
      });
      qc.invalidateQueries({ queryKey: ['contacts'] });
      qc.invalidateQueries({ queryKey: ['company', id] });
      toast('success', 'Contact unlinked');
    } catch { /* ignore — best-effort */ }
  };

  const createDealMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await apiFetch('/api/crm/deals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...data,
          companyId: id,
          amount: parseFloat(data.amount) || 0,
        }),
      });
      if (!res.ok) throw new Error('Failed to create deal');
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['deals'] });
      qc.invalidateQueries({ queryKey: ['company', id] });
      setNewDealOpen(false);
      setNewDealForm({ title: '', amount: '', stageId: '' });
      toast('success', 'Opportunity created for company');
    },
  });

  const addEventMut = useMutation({
    mutationFn: async ({ type, content, title }: { type: string; content: string; title?: string }) => {
      const res = await apiFetch(`/api/crm/companies/${id}/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type,
          title: title || (type === 'internal_comment' ? 'Internal Note' : type === 'email' ? 'Email (logged)' : 'Call Log'),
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
      qc.invalidateQueries({ queryKey: ['company-events', id] });
      qc.invalidateQueries({ queryKey: ['company', id, 'timeline'] });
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

  const handleSaveField = (key: keyof Company, val: string) => {
    updateCompany.mutate({ [key]: val });
  };

  const parsedTags: string[] = company?.tagsJson
    ? typeof company.tagsJson === 'string'
      ? JSON.parse(company.tagsJson || '[]')
      : company.tagsJson
    : [];

  const handleAddTag = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && newTagInput.trim()) {
      if (!parsedTags.includes(newTagInput.trim())) {
        updateCompany.mutate({ tagsJson: JSON.stringify([...parsedTags, newTagInput.trim()]) });
      }
      setNewTagInput('');
      setIsAddingTag(false);
    } else if (e.key === 'Escape') {
      setIsAddingTag(false);
      setNewTagInput('');
    }
  };

  const handleRemoveTag = (t: string) => {
    const updated = parsedTags.filter(x => x !== t);
    updateCompany.mutate({ tagsJson: JSON.stringify(updated) });
  };

  if (isLoading) {
    return (
      <div className="h-full flex items-center justify-center bg-bg">
        <div className="w-8 h-8 rounded-full border-2 border-[var(--ds-accent)] border-t-transparent animate-spin" />
      </div>
    );
  }

  if (companyError || !company) {
    return (
      <div className="flex flex-col items-center justify-center h-full w-full bg-bg space-y-3 p-12 text-center">
        <h2 className="text-[18px] font-bold text-text-main">
          {companyError ? 'Company failed to load' : 'Company not found'}
        </h2>
        <p className="text-[13px] text-text-muted">
          {companyError ? (companyError as Error).message : 'This company does not exist in your workspace, or was deleted.'}
        </p>
        <Link to="/crm/companies" className="px-4 py-2 bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] border-transparent text-[var(--text-main)] text-[12px] font-semibold rounded-[var(--radius-control)]">
          Back to Companies
        </Link>
      </div>
    );
  }

  const openRight = (tab: typeof rightTab) => { setRightTab(tab); setIsRightPanelOpen(true); };
  return (
    <PageFrame legacyHeader
      title={company.name}
      totals={company.industry || undefined}
      mainAction={
        <Button variant="primary" icon={<Plus className="w-4 h-4" aria-hidden />} onClick={() => setNewDealOpen(true)}>
          <span className="hidden sm:inline">New Opportunity</span>
          <span className="sm:hidden">New</span>
        </Button>
      }
      menuGroups={[
        {
          label: 'View',
          items: [
            { id: 'contacts', label: 'Contacts', checked: rightTab === 'contacts', onSelect: () => openRight('contacts') },
            { id: 'deals', label: 'Opportunities', checked: rightTab === 'deals', onSelect: () => openRight('deals') },
            { id: 'tasks', label: 'Tasks', checked: rightTab === 'tasks', onSelect: () => openRight('tasks') },
            { id: 'notes', label: 'Notes', checked: rightTab === 'notes', onSelect: () => openRight('notes') },
            { id: 'activity', label: 'Activity', checked: rightTab === 'activity', onSelect: () => openRight('activity') },
          ],
        },
        {
          label: 'Data',
          items: [
            { id: 'link', label: 'Link Contact', onSelect: () => { openRight('contacts'); setLinkContactOpen(true); } },
            { id: 'call', label: 'Log Call', onSelect: () => { openRight('activity'); setCommsTab('call'); } },
            ...(company.website
              ? [{ id: 'website', label: 'Visit Website', onSelect: () => window.open(company.website!.startsWith('http') ? company.website! : `https://${company.website}`, '_blank', 'noreferrer') }]
              : []),
            { id: 'back', label: 'Back to Companies', onSelect: () => navigate('/crm/companies') },
          ],
        },
      ]}
    >
      {/* Record layout: properties | conversation | context */}
      <div className="flex-1 flex w-full bg-bg min-h-0 overflow-y-auto lg:overflow-hidden">
        <div
          className="flex-1 flex flex-col lg:flex-row w-full bg-bg lg:overflow-hidden min-h-0"
        >
          {/* Column 1: Company Properties Panel (~340px) */}
          <div className="w-full lg:w-[340px] flex flex-col shrink-0 bg-transparent lg:border-r border-border lg:overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
            {/* Header: Chevron Back + Company Name (Logo/letter icon removed completely) */}
            <div className="flex items-center justify-between p-4 border-b border-border gap-2 shrink-0">
              <Link
                to="/crm/companies"
                className="flex items-center text-[12px] font-semibold text-text-muted hover:text-[var(--text-main)] transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5 mr-0.5" /> Back
              </Link>

            </div>

            {/* Company health (item 7, Option A): average lead score of its
                contacts, or the pipeline component of its open opportunities when it
                has no contacts. Null / 0 renders as "—": no signal yet. */}
            <div className="px-4 py-3 flex items-center gap-3 border-b border-border/50">
              <LeadScoreRing score={company.healthScore ?? 0} size={38} strokeWidth={3} />
              <div className="flex flex-col">
                <span className="text-[12px] font-bold text-[var(--text-main)]">Health</span>
                <span className="text-[11px] text-text-muted">
                  {company.healthScore == null || company.healthScore === 0
                    ? 'No signals yet'
                    : company.healthDetail?.contactCount
                      ? `Average lead score across ${company.healthDetail.contactCount} contact${company.healthDetail.contactCount !== 1 ? 's' : ''}`
                      : `From ${company.healthDetail?.openDealCount ?? 0} open opportunit${(company.healthDetail?.openDealCount ?? 0) !== 1 ? 'ies' : 'y'}`}
                </span>
              </div>
            </div>

            <div className="px-4 py-3 border-b border-border/50">
              <SalesQuickActions companyId={id} />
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
              <span className="text-[12px] font-medium text-[var(--text-main)]">Hide empty fields</span>
            </div>

            {/* Company Details Form */}
            <div className="flex-1 flex flex-col p-5 pb-20 space-y-6">
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-[var(--text-main)] mb-2">
                  <span className="text-[14px] font-bold">Company Overview</span>
                </div>

                {/* Company Name */}
                <div className="flex flex-col relative group">
                  <label className="text-[12px] font-semibold text-[var(--text-muted)] mb-1.5">Company Name</label>
                  <input
                    type="text"
                    defaultValue={company.name}
                    onBlur={e => {
                      if (e.target.value.trim() && e.target.value !== company.name) {
                        handleSaveField('name', e.target.value.trim());
                      }
                    }}
                    className="w-full bg-surface border border-border/70 rounded-[var(--radius-control)] text-[13px] font-medium text-[var(--text-main)] h-[var(--ds-control-h)] px-3 focus:outline-none focus:border-[var(--ds-accent)] transition-all"
                  />
                </div>

                {/* Industry */}
                {(!hideEmptyFields || company.industry) && (
                  <div className="flex flex-col relative group">
                    <label className="text-[12px] font-semibold text-[var(--text-muted)] mb-1.5">Industry</label>
                    <input
                      type="text"
                      defaultValue={company.industry || ''}
                      onBlur={e => handleSaveField('industry', e.target.value)}
                      placeholder="e.g. Technology, Retail"
                      className="w-full bg-surface border border-border/70 rounded-[var(--radius-control)] text-[13px] font-medium text-[var(--text-main)] h-[var(--ds-control-h)] px-3 focus:outline-none focus:border-[var(--ds-accent)] transition-all placeholder:text-text-muted/50"
                    />
                  </div>
                )}

                {/* Website */}
                {(!hideEmptyFields || company.website) && (
                  <div className="flex flex-col relative group">
                    <label className="text-[12px] font-semibold text-[var(--text-muted)] mb-1.5">Website</label>
                    <input
                      type="text"
                      defaultValue={company.website || ''}
                      onBlur={e => handleSaveField('website', e.target.value)}
                      placeholder="e.g. acme.com"
                      className="w-full bg-surface border border-border/70 rounded-[var(--radius-control)] text-[13px] font-medium text-[var(--text-main)] h-[var(--ds-control-h)] px-3 focus:outline-none focus:border-[var(--ds-accent)] transition-all placeholder:text-text-muted/50"
                    />
                  </div>
                )}

                {/* Location */}
                {(!hideEmptyFields || company.location) && (
                  <div className="flex flex-col relative group">
                    <label className="text-[12px] font-semibold text-[var(--text-muted)] mb-1.5">Location</label>
                    <input
                      type="text"
                      defaultValue={company.location || ''}
                      onBlur={e => handleSaveField('location', e.target.value)}
                      placeholder="e.g. New York, NY"
                      className="w-full bg-surface border border-border/70 rounded-[var(--radius-control)] text-[13px] font-medium text-[var(--text-main)] h-[var(--ds-control-h)] px-3 focus:outline-none focus:border-[var(--ds-accent)] transition-all placeholder:text-text-muted/50"
                    />
                  </div>
                )}

                {/* Employees */}
                {(!hideEmptyFields || company.employees) && (
                  <div className="flex flex-col relative group">
                    <label className="text-[12px] font-semibold text-[var(--text-muted)] mb-1.5">Employees</label>
                    <input
                      type="text"
                      defaultValue={company.employees || ''}
                      onBlur={e => handleSaveField('employees', e.target.value)}
                      placeholder="e.g. 50-100"
                      className="w-full bg-surface border border-border/70 rounded-[var(--radius-control)] text-[13px] font-medium text-[var(--text-main)] h-[var(--ds-control-h)] px-3 focus:outline-none focus:border-[var(--ds-accent)] transition-all placeholder:text-text-muted/50"
                    />
                  </div>
                )}

                {/* Revenue */}
                {(!hideEmptyFields || company.revenue) && (
                  <div className="flex flex-col relative group">
                    <label className="text-[12px] font-semibold text-[var(--text-muted)] mb-1.5">Annual Revenue</label>
                    <input
                      type="text"
                      defaultValue={company.revenue || ''}
                      onBlur={e => handleSaveField('revenue', e.target.value)}
                      placeholder="e.g. $2.5M"
                      className="w-full bg-surface border border-border/70 rounded-[var(--radius-control)] text-[13px] font-medium text-[var(--ds-success)] font-mono h-[var(--ds-control-h)] px-3 focus:outline-none focus:border-[var(--ds-accent)] transition-all placeholder:text-text-muted/50"
                    />
                  </div>
                )}

                {/* Description */}
                {(!hideEmptyFields || company.description) && (
                  <div className="flex flex-col relative group">
                    <label className="text-[12px] font-semibold text-[var(--text-muted)] mb-1.5">About Company</label>
                    <textarea
                      rows={3}
                      defaultValue={company.description || ''}
                      onBlur={e => handleSaveField('description', e.target.value)}
                      placeholder="Company notes and summary..."
                      className="w-full bg-surface border border-border/70 rounded-[var(--radius-control)] text-[13px] font-medium text-[var(--text-main)] py-2 px-3 focus:outline-none focus:border-[var(--ds-accent)] transition-all placeholder:text-text-muted/50 resize-none"
                    />
                  </div>
                )}
              </div>

              {/* Tags & Labels */}
              <div className="space-y-3 pt-5 border-t border-border/50 mt-6">
                <div className="flex items-center justify-between text-[var(--text-main)]">
                  <span className="text-[13px] font-bold flex items-center gap-2">
                    <Tag className="w-3.5 h-3.5 text-text-muted" /> Tags &amp; Labels
                  </span>
                  {!isAddingTag && (
                    <button
                      type="button"
                      onClick={() => setIsAddingTag(true)}
                      className="text-[11px] font-semibold text-text-main hover:text-text-main flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3" /> Add
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {parsedTags.map(tag => (
                    <TagPill key={tag} onRemove={() => handleRemoveTag(tag)} removeLabel={`Remove tag ${tag}`}>
                      {tag}
                    </TagPill>
                  ))}
                  {parsedTags.length === 0 && !isAddingTag && (
                    <span className="text-[11px] text-[var(--text-muted)] italic">No tags added</span>
                  )}
                </div>

                {isAddingTag && (
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="text"
                      autoFocus
                      value={newTagInput}
                      onChange={e => setNewTagInput(e.target.value)}
                      onKeyDown={handleAddTag}
                      placeholder="Type tag & press Enter..."
                      className="flex-1 bg-surface border border-[var(--ds-accent)] rounded-[var(--radius-control)] text-[12px] font-medium text-[var(--text-main)] py-1 px-2.5 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (newTagInput.trim()) {
                          if (!parsedTags.includes(newTagInput.trim())) {
                            updateCompany.mutate({ tagsJson: JSON.stringify([...parsedTags, newTagInput.trim()]) });
                          }
                          setNewTagInput('');
                          setIsAddingTag(false);
                        }
                      }}
                      className="px-2.5 py-1 bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] border-transparent text-[var(--text-main)] rounded text-[11px] font-bold"
                    >
                      Add
                    </button>
                  </div>
                )}
              </div>

              {/* Custom fields — workspace definitions + this company's values */}
              <div className="space-y-3 pt-5 border-t border-border/50 mt-6">
                <div className="flex items-center gap-2 text-[var(--text-main)] mb-2">
                  <span className="text-[13px] font-bold">Custom Fields</span>
                </div>
                {id && (
                  <CustomFieldValues
                    entityType="company"
                    entityId={id}
                    valuesJson={company.customFieldsJson}
                    savePath={`/api/crm/companies/${id}`}
                    invalidateKeys={[['company', id], ['companies']]}
                  />
                )}
              </div>
            </div>
          </div>

          {/* Column 2: Messaging / Activity Canvas (flex-1) */}
          <div className="flex-1 flex flex-col bg-[var(--bg)] lg:border-r border-border relative min-w-0 min-h-[560px] lg:min-h-0">
            {/* Conversation Canvas */}
            <div className="flex-1 overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none] px-4 py-4 sm:px-6">
              <div className="flex flex-col gap-4">
                {/* Company-specific panel: shared profile shell, company numbers */}
                <ProfileStrip
                  title="Company"
                  items={[
                    { label: 'Contacts', value: companyContacts.length.toLocaleString() },
                    { label: 'Open deals', value: companyDeals.length.toLocaleString(), hint: companyDeals.length ? `$${companyDeals.reduce((s, d) => s + (d.amount || 0), 0).toLocaleString()} total` : undefined },
                    { label: 'Open tasks', value: companyTasks.filter((t) => t.status !== 'completed' && t.status !== 'done').length.toLocaleString() },
                    { label: 'Website', value: company.website ? company.website.replace(/^https?:\/\//, '').replace(/\/$/, '') : null },
                    { label: 'Industry', value: company.industry || null },
                    { label: 'Location', value: company.location || null },
                    { label: 'Health', value: company.healthScore != null ? `${company.healthScore}` : null },
                    { label: 'Next step', value: companyTasks.find((t) => t.status !== 'completed' && t.status !== 'done')?.title || null },
                  ]}
                />
                {events.map((evt: any) => {
                  let meta: any = {};
                  if (typeof evt.metadataJson === 'string') {
                    try { meta = JSON.parse(evt.metadataJson); } catch { /* ignore — best-effort */ }
                  } else if (evt.metadata && typeof evt.metadata === 'object') {
                    meta = evt.metadata;
                  }
                  const isAssistant = Boolean(
                    meta.createdByAssistant ||
                    meta.source === 'assistant' ||
                    (evt.title && /ai assistant/i.test(evt.title))
                  );
                  return (
                    <div key={evt.id} className="flex flex-col max-w-[85%] mb-2 ml-auto items-end">
                      <div className="flex items-center gap-2 mb-1.5 flex-row-reverse">
                        <span className="text-[12px] font-bold text-[var(--text-main)]">
                          {evt.title || 'Internal Note'}
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)]">
                          {evt.createdAt ? new Date(evt.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                        </span>
                        {isAssistant && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[var(--ds-success)] bg-[var(--ds-success-bg)] border border-transparent px-1.5 py-0.5 rounded-[4px]">
                            Created by AI Assistant{meta.createdForUserName ? ` for ${meta.createdForUserName}` : ''}
                          </span>
                        )}
                      </div>
                      <div className="p-4 rounded-[8px] bg-surface/40 border border-border/40 text-[13px] text-[var(--text-main)] shadow-sm rounded-tr-sm">
                        <div className="prose prose-sm text-text-main [--tw-prose-body:var(--text-main)] [--tw-prose-headings:var(--text-main)] [--tw-prose-bold:var(--text-main)] [--tw-prose-code:var(--text-main)] [--tw-prose-links:var(--accent-blue)] [--tw-prose-bullets:var(--text-muted)] [--tw-prose-counters:var(--text-muted)] [--tw-prose-quotes:var(--text-muted)] [--tw-prose-hr:var(--border)]" dangerouslySetInnerHTML={{ __html: evt.content }} />
                      </div>
                    </div>
                  );
                })}

                {events.length === 0 && (
                  <div className="py-12 text-center text-[var(--text-muted)] space-y-2">
                    <Clock className="w-8 h-8 mx-auto opacity-30 text-[var(--text-main)]" />
                    <p className="text-[14px] font-bold text-[var(--text-main)]">No communications logged yet</p>
                    <p className="text-[12px] text-[var(--text-muted)] max-w-xs mx-auto leading-relaxed">
                      Use the composer below to record internal company notes, emails, and call logs.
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
                  { id: 'email', label: 'Log Email' },
                  { id: 'call', label: 'Call Log' },
                ].map(t => (
                  <button
                    key={t.id}
                    onClick={() => setCommsTab(t.id as any)}
                    className={`flex items-center gap-1.5 pb-3 text-[13px] font-bold transition-colors border-b-[2px] -mb-[1px] ${
                      commsTab === t.id
                        ? 'text-[var(--text-main)] border-[var(--ds-accent)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-main)] border-transparent'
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
                    commsTab === 'internal'
                      ? 'Type internal note for this company...'
                      : commsTab === 'email'
                      ? 'Log an email you sent or received (this does not send)...'
                      : 'Log call notes...'
                  }
                />

                <div className="flex items-center justify-between pt-2">
                  <span className="text-[11px] text-[var(--text-muted)]">Log records this on the timeline</span>
                  <button
                    type="button"
                    disabled={!commsText.trim() || addEventMut.isPending}
                    onClick={handleSendComms}
                    className="px-4 py-2 bg-[var(--ds-button-bg)] hover:bg-[var(--ds-button-hover)] text-[var(--ds-button-text)] border-transparent text-[var(--text-main)] text-[12px] font-bold rounded-lg flex items-center gap-1.5 transition-colors shadow-sm disabled:opacity-40"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{commsTab === 'internal' ? 'Log Note' : commsTab === 'call' ? 'Save Call' : 'Log Email'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Column 3: Right Collapsible Panel + 52px Vertical Rail */}
          <div className="flex flex-col lg:flex-row lg:h-full shrink-0 lg:border-l border-border bg-surface">
            {isRightPanelOpen && (
              <div className="w-full lg:w-[360px] flex flex-col shrink-0 bg-transparent overflow-hidden lg:border-r border-border/50 max-h-[75vh] lg:max-h-none">
                {/* Header */}
                <div className="flex items-center justify-between px-6 py-4 border-b border-border/50 bg-surface shrink-0">
                  <span className="text-[14px] font-bold text-[var(--text-main)] capitalize">
                    {rightTab === 'contacts'
                      ? `Contacts (${companyContacts.length})`
                      : rightTab === 'deals'
                      ? `Opportunities (${companyDeals.length})`
                      : rightTab === 'tasks'
                      ? `Tasks (${companyTasks.length})`
                      : rightTab}
                  </span>
                  <div className="flex items-center gap-3">
                    {rightTab === 'contacts' && (
                      <button
                        onClick={() => setLinkContactOpen(true)}
                        className="flex items-center gap-1 text-[12px] font-semibold text-[var(--text-main)] hover:text-[var(--text-main)]/80 transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5 text-[var(--text-main)]" /> Link Contact
                      </button>
                    )}
                    {rightTab === 'deals' && (
                      <button
                        onClick={() => setNewDealOpen(true)}
                        className="flex items-center gap-1 text-[12px] font-semibold text-[var(--text-main)] hover:text-[var(--text-main)]/80 transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5 text-[var(--text-main)]" /> New Opportunity
                      </button>
                    )}
                    <button
                      onClick={() => setIsRightPanelOpen(false)}
                      className="text-text-muted hover:text-[var(--text-main)] transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Tab Content */}
                <div className="flex-1 overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none] p-6 space-y-4">
                  {/* Contacts Tab */}
                  {rightTab === 'contacts' && (
                    <div className="space-y-3">
                      {companyContacts.map(c => (
                        <div
                          key={c.id}
                          className="p-3 rounded-xl bg-surface-hover/40 border border-border flex items-center justify-between group"
                        >
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-full bg-[var(--surface-hover)] text-[var(--text-main)] font-bold text-xs flex items-center justify-center shrink-0">
                              {c.firstName[0]}
                            </div>
                            <div>
                              <Link
                                to={`/crm/contacts/${c.id}`}
                                className="text-[13px] font-bold text-[var(--text-main)] hover:text-[var(--text-main)] transition-colors block"
                              >
                                {c.firstName} {c.lastName}
                              </Link>
                              <span className="text-[11px] text-[var(--text-muted)] block">{c.title || c.email || 'Contact'}</span>
                            </div>
                          </div>
                          <button
                            onClick={() => unlinkContact(c.id)}
                            className="p-1 text-[var(--text-muted)] hover:text-[var(--ds-danger)] opacity-0 group-hover:opacity-100 transition-opacity"
                            title="Unlink Contact"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                      {companyContacts.length === 0 && (
                        <div className="py-8 text-center text-[var(--text-muted)] text-xs">No contacts linked</div>
                      )}
                    </div>
                  )}

                  {/* Opportunities Tab */}
                  {rightTab === 'deals' && (
                    <div className="space-y-3">
                      {companyDeals.map(d => (
                        <div
                          key={d.id}
                          className="p-3 rounded-xl bg-surface-hover/40 border border-border flex items-center justify-between"
                        >
                          <div>
                            <Link
                              to={`/crm/opportunities/${d.id}`}
                              className="text-[13px] font-bold text-[var(--text-main)] hover:text-[var(--text-main)] transition-colors block"
                            >
                              {d.title}
                            </Link>
                            <span className="text-[11px] text-[var(--text-muted)]">
                              {d.pipelineStage?.name || 'In Pipeline'}
                            </span>
                          </div>
                          <span className="text-xs font-bold font-mono text-[var(--ds-success)]">
                            ${(d.amount || 0).toLocaleString()}
                          </span>
                        </div>
                      ))}
                      {companyDeals.length === 0 && (
                        <div className="py-8 text-center text-[var(--text-muted)] text-xs">No opportunities yet</div>
                      )}
                    </div>
                  )}

                  {/* Tasks Tab */}
                  {rightTab === 'tasks' && (
                    <div className="space-y-3">
                      {companyTasks.map(t => (
                        <div
                          key={t.id}
                          className="p-3 rounded-xl bg-surface-hover/40 border border-border flex items-center justify-between"
                        >
                          <div className="flex items-center gap-2">
                            <CheckSquare className="w-4 h-4 text-[var(--text-main)] shrink-0" />
                            <span className="text-xs font-bold text-[var(--text-main)]">{t.title}</span>
                          </div>
                          {t.dueDate && (
                            <span className="text-[10px] text-[var(--text-muted)]">
                              {new Date(t.dueDate).toLocaleDateString()}
                            </span>
                          )}
                        </div>
                      ))}
                      {companyTasks.length === 0 && (
                        <div className="py-8 text-center text-[var(--text-muted)] text-xs">No tasks scheduled</div>
                      )}
                    </div>
                  )}

                  {/* Notes Tab */}
                  {rightTab === 'notes' && (
                    <div className="space-y-4">
                      {!isCreatingNote ? (
                        <button
                          onClick={() => setIsCreatingNote(true)}
                          className="w-full py-2 bg-[var(--ds-button-bg)] hover:bg-[var(--ds-button-hover)] text-[var(--ds-button-text)] border-transparent text-[var(--text-main)] text-xs font-bold rounded-lg transition-colors flex items-center justify-center gap-1.5"
                        >
                          <Plus className="w-3.5 h-3.5" /> Add Note
                        </button>
                      ) : (
                        <div className="p-4 rounded-xl bg-surface border border-border space-y-3">
                          <input
                            type="text"
                            placeholder="Note title..."
                            value={newNoteTitle}
                            onChange={e => setNewNoteTitle(e.target.value)}
                            className="w-full bg-surface-hover border border-border rounded-lg px-3 py-1.5 text-xs text-[var(--text-main)] outline-none"
                          />
                          <NotionEditor
                            content={newNote}
                            onChange={html => setNewNote(html)}
                            minHeight="min-h-[120px]"
                            placeholder="Add company note content..."
                          />
                          <div className="flex items-center justify-between pt-2">
                            <button
                              onClick={() => {
                                setIsCreatingNote(false);
                                setNewNote('');
                                setNewNoteTitle('');
                              }}
                              className="text-xs text-[var(--text-muted)] hover:text-[var(--text-main)]"
                            >
                              Cancel
                            </button>
                            <button
                              onClick={() => {
                                if (newNote.trim()) {
                                  addEventMut.mutate({
                                    type: 'note',
                                    title: newNoteTitle || 'Company Note',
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

                  {/* Activity Tab — unified timeline */}
                  {rightTab === 'activity' && id && (
                    <CrmTimeline endpoint={`/api/crm/companies/${id}/timeline`} queryKey={['company', id]} />
                  )}
                </div>
              </div>
            )}

            {/* Vertical Icon Rail */}
            <div className="w-full lg:w-[52px] flex flex-row lg:flex-col items-center justify-center lg:justify-start py-2 lg:py-4 gap-2 bg-surface shrink-0 order-first lg:order-none">
              {[
                { id: 'contacts', icon: Users, label: 'Contacts' },
                { id: 'deals', icon: Briefcase, label: 'Opportunities' },
                { id: 'tasks', icon: CheckSquare, label: 'Tasks' },
                { id: 'notes', icon: FileText, label: 'Notes' },
                { id: 'activity', icon: Clock, label: 'Activity' },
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
                      : 'text-text-muted hover:text-[var(--text-main)] hover:bg-bg border border-transparent'
                  }`}
                >
                  <tab.icon className="w-[18px] h-[18px]" strokeWidth={2} />
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* New Opportunity Modal */}
      <AnimatePresence>
        {newDealOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-md bg-surface border border-border rounded-[20px] p-6 space-y-4 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-[var(--text-main)]">New Opportunity for {company.name}</h3>
                <button onClick={() => setNewDealOpen(false)} className="text-text-muted hover:text-[var(--text-main)]">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">Opportunity Title *</label>
                  <input
                    type="text"
                    value={newDealForm.title}
                    onChange={e => setNewDealForm(f => ({ ...f, title: e.target.value }))}
                    placeholder="e.g. Q4 Platform License"
                    className="w-full bg-surface-hover border border-border rounded-xl px-3 py-2 text-xs text-[var(--text-main)] outline-none focus:border-[var(--ds-accent)]"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">Opportunity Value ($)</label>
                  <input
                    type="number"
                    value={newDealForm.amount}
                    onChange={e => setNewDealForm(f => ({ ...f, amount: e.target.value }))}
                    placeholder="5000"
                    className="w-full bg-surface-hover border border-border rounded-xl px-3 py-2 text-xs text-[var(--text-main)] outline-none font-mono"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">Pipeline Stage</label>
                  <select
                    value={newDealForm.stageId}
                    onChange={e => setNewDealForm(f => ({ ...f, stageId: e.target.value }))}
                    className="w-full bg-surface-hover border border-border rounded-xl px-3 py-2 text-xs text-[var(--text-main)] outline-none focus:border-[var(--ds-accent)]"
                  >
                    <option value="">Select a stage...</option>
                    {allStages.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
                <button
                  type="button"
                  onClick={() => setNewDealOpen(false)}
                  className="px-3.5 py-2 text-xs text-[var(--text-muted)] hover:text-[var(--text-main)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!newDealForm.title.trim() || createDealMutation.isPending}
                  onClick={() => createDealMutation.mutate(newDealForm)}
                  className="px-4 py-2 bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] border-transparent text-[var(--text-main)] text-xs font-bold rounded-lg shadow-sm disabled:opacity-50"
                >
                  Create Opportunity
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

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
                <h3 className="text-base font-bold text-[var(--text-main)]">Link Existing Contact</h3>
                <button onClick={() => setLinkContactOpen(false)} className="text-text-muted hover:text-[var(--text-main)]">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-[var(--text-muted)] block">Search & Select Contact</label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={contactSearchQuery}
                    onChange={e => setContactSearchQuery(e.target.value)}
                    placeholder="Search by name or email..."
                    className="w-full bg-surface-hover border border-border rounded-xl pl-9 pr-3 py-2 text-xs text-[var(--text-main)] placeholder:text-text-muted outline-none focus:border-[var(--ds-accent)] transition-colors"
                  />
                  {contactSearchQuery && (
                    <button
                      onClick={() => setContactSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-muted hover:text-[var(--text-main)]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="max-h-52 overflow-y-auto custom-scrollbar border border-border rounded-xl bg-surface-hover/40 divide-y divide-border/40">
                  {allContacts
                    .filter(c => c.companyId !== id)
                    .filter(c => {
                      if (!contactSearchQuery.trim()) return true;
                      const q = contactSearchQuery.toLowerCase();
                      const fullName = `${c.firstName || ''} ${c.lastName || ''}`.toLowerCase();
                      const email = (c.email || '').toLowerCase();
                      return fullName.includes(q) || email.includes(q);
                    })
                    .map(c => {
                      const isChosen = selectedContactToLink === c.id;
                      const name = `${c.firstName || ''} ${c.lastName || ''}`.trim() || c.email || 'Unnamed';
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setSelectedContactToLink(c.id)}
                          className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between text-xs transition-colors ${
                            isChosen ? 'bg-[var(--surface-hover)] text-[var(--text-main)] font-semibold' : 'text-[var(--text-muted)] hover:bg-surface-hover hover:text-[var(--text-main)]'
                          }`}
                        >
                          <div className="min-w-0 pr-2">
                            <p className="truncate font-medium">{name}</p>
                            {c.email && <p className="text-[11px] text-text-muted truncate">{c.email}</p>}
                          </div>
                          {isChosen && <Check className="w-3.5 h-3.5 text-[var(--text-main)] shrink-0" />}
                        </button>
                      );
                    })}
                  {allContacts.filter(c => c.companyId !== id).filter(c => {
                    if (!contactSearchQuery.trim()) return true;
                    const q = contactSearchQuery.toLowerCase();
                    const fullName = `${c.firstName || ''} ${c.lastName || ''}`.toLowerCase();
                    const email = (c.email || '').toLowerCase();
                    return fullName.includes(q) || email.includes(q);
                  }).length === 0 && (
                    <div className="p-4 text-center text-text-muted text-xs">
                      No matching contacts found.
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
                <button
                  type="button"
                  onClick={() => setLinkContactOpen(false)}
                  className="px-3.5 py-2 text-xs text-[var(--text-muted)] hover:text-[var(--text-main)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!selectedContactToLink || linkContactMutation.isPending}
                  onClick={() => linkContactMutation.mutate(selectedContactToLink)}
                  className="px-4 py-2 bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] border-transparent text-[var(--text-main)] text-xs font-bold rounded-lg shadow-sm disabled:opacity-50"
                >
                  Link to {company.name}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </PageFrame>
  );
}
