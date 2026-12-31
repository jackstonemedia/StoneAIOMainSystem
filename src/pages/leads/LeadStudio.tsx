import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Search, Zap, Download, Trash2, Clock, CheckCircle, XCircle, Megaphone,
  RefreshCw, Phone, Mail, Globe, MapPin, ChevronDown, ChevronRight,
  TrendingUp, Users, Target, AlertCircle, Copy, ChevronUp,
  Filter, ArrowUpDown, Building2, Loader2, UserPlus
} from '../../components/shared/icons';
import { apiClient } from '../../lib/apiClient';
import { ImportContactsModal } from '../crm/components/ImportContactsModal';
import { Button } from '../../components/shared/Button';
import { SearchInput } from '../../components/shared/fields';

// ── Types ─────────────────────────────────────────────────────────────────────

interface LeadJob {
  id: string;
  status: 'queued' | 'running' | 'expanding' | 'completed' | 'failed';
  niche: string;
  area: string;
  maxLeads: number;
  leadsFound: number;
  leadsReturned: number;
  progressPct: number;
  message?: string;
  errorMessage?: string;
  queuedAt: string;
  startedAt?: string;
  completedAt?: string;
}

interface Lead {
  id: string;
  businessName?: string;
  phone?: string;
  email?: string;
  website?: string;
  address?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  category?: string;
  confidenceScore?: number;
  phoneValidated?: boolean;
  discoveryEngine?: string;
  sourceUrl?: string;
}

interface Quota {
  used: number;
  limit: number;
  remaining: number;
}

// ── API helpers ───────────────────────────────────────────────────────────────

const api = {
  generateLeads: (body: { niche: string; area: string; maxLeads: number }) =>
    apiClient.post('/leads/generate', body).then(r => r.data),
  listJobs: () =>
    apiClient.get('/leads/jobs').then(r => r.data),
  getJob: (id: string) =>
    apiClient.get(`/leads/jobs/${id}`).then(r => r.data),
  deleteJob: (id: string) =>
    apiClient.delete(`/leads/jobs/${id}`).then(r => r.data),
  getQuota: () =>
    apiClient.get('/leads/quota').then(r => r.data),
  exportCsv: (id: string) =>
    window.open(`/api/leads/export/${id}`, '_blank'),
};

// ── Status badge ──────────────────────────────────────────────────────────────

function StatusBadge({ status }: { status: LeadJob['status'] }) {
  const cfg = {
    queued:    { color: 'text-[var(--ds-warning)] bg-[var(--ds-warning-bg)] border-transparent', icon: Clock, label: 'Queued' },
    running:   { color: 'text-text-main bg-[var(--ds-raised)] border-transparent', icon: Loader2, label: 'Running', spin: true },
    expanding: { color: 'text-text-main bg-[var(--ds-raised)] border-transparent', icon: Loader2, label: 'Expanding', spin: true },
    completed: { color: 'text-[var(--ds-success)] bg-[var(--ds-success-bg)] border-transparent', icon: CheckCircle, label: 'Done' },
    failed:    { color: 'text-[var(--ds-danger)] bg-[var(--ds-danger-bg)] border-transparent', icon: XCircle, label: 'Failed' },
  }[status] ?? { color: 'text-text-muted bg-[var(--ds-raised)] border-transparent', icon: Clock, label: status };

  const Icon = cfg.icon;
  return (
    <span className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full text-caption font-medium border ${cfg.color}`}>
      <Icon className={`w-3.5 h-3.5 ${'spin' in cfg && cfg.spin ? 'animate-spin' : ''}`} aria-hidden />
      {cfg.label}
    </span>
  );
}

// ── Confidence pill ───────────────────────────────────────────────────────────

function ConfidencePill({ score }: { score?: number }) {
  if (!score) return <span className="text-text-muted text-body">—</span>;
  const color = score >= 85 ? 'text-[var(--ds-success)]' : 'text-[var(--ds-warning)]';
  return <span className={`text-body font-medium tabular-nums ${color}`}>{score}%</span>;
}

// ── Progress bar ──────────────────────────────────────────────────────────────

function ProgressBar({ pct, status }: { pct: number; status: string }) {
  const isActive = status === 'running' || status === 'expanding' || status === 'queued';
  return (
    <div className="h-1.5 w-full rounded-full overflow-hidden bg-[var(--surface-hover)]">
      <div
        className="h-full rounded-full transition-[width] duration-300"
        style={{
          width: `${pct}%`,
          background: status === 'failed' ? 'var(--ds-danger)' : status === 'completed' ? 'var(--ds-success)' : 'var(--text-muted)',
        }}
      />
    </div>
  );
}

// ── Lead row ──────────────────────────────────────────────────────────────────

function LeadRow({ lead, idx }: { lead: Lead; idx: number }) {
  const [copied, setCopied] = useState(false);

  const copyPhone = () => {
    if (!lead.phone) return;
    navigator.clipboard.writeText(lead.phone);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <tr className="group border-b border-[color-mix(in_srgb,var(--border)_55%,transparent)] hover:bg-[var(--surface-hover)] transition-colors duration-100">
      <td className="pl-4 pr-1 py-2.5 align-middle text-body text-text-muted tabular-nums w-11">{idx + 1}</td>
      <td className="px-4 py-3 align-middle">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-[var(--radius-control)] bg-[var(--surface-hover)] flex items-center justify-center shrink-0">
            <Building2 className="w-4 h-4 text-text-muted" aria-hidden />
          </div>
          <div className="min-w-0">
            <p className="text-body font-medium text-text-main truncate">
              {lead.businessName || <span className="text-text-muted">Unknown</span>}
            </p>
            {lead.category && <p className="text-caption text-text-muted truncate">{lead.category}</p>}
          </div>
        </div>
      </td>
      <td className="px-4 py-3 align-middle">
        {lead.phone ? (
          <button
            onClick={copyPhone}
            className="flex items-center gap-1.5 text-body text-text-main tabular-nums hover:underline underline-offset-4 transition-colors duration-100 cursor-pointer group/phone"
          >
            <Phone className="w-4 h-4 text-text-muted shrink-0" aria-hidden />
            {lead.phone}
            {lead.phoneValidated && <CheckCircle className="w-3.5 h-3.5 text-[var(--ds-success)]" aria-label="Validated" />}
            {copied ? <span className="text-[var(--ds-success)] text-caption">Copied</span> :
              <Copy className="w-3.5 h-3.5 text-text-muted opacity-0 group-hover/phone:opacity-100 transition-opacity duration-100" aria-hidden />}
          </button>
        ) : <span className="text-text-muted text-body">—</span>}
      </td>
      <td className="px-4 py-3 align-middle">
        {lead.email ? (
          <a href={`mailto:${lead.email}`} className="flex items-center gap-1.5 text-body text-text-main hover:underline underline-offset-4 transition-colors duration-100">
            <Mail className="w-4 h-4 text-text-muted shrink-0" aria-hidden />
            <span className="truncate max-w-[180px]">{lead.email}</span>
          </a>
        ) : <span className="text-text-muted text-body">—</span>}
      </td>
      <td className="px-4 py-3 align-middle">
        {lead.city && (
          <div className="flex items-center gap-1.5 text-body text-text-main whitespace-nowrap">
            <MapPin className="w-4 h-4 text-text-muted shrink-0" aria-hidden />
            {[lead.city, lead.state].filter(Boolean).join(', ')}
          </div>
        )}
      </td>
      <td className="px-4 py-3 align-middle">
        {lead.website ? (
          <a href={lead.website} target="_blank" rel="noopener noreferrer"
             className="flex items-center gap-1.5 text-body text-text-muted hover:text-text-main hover:underline underline-offset-4 transition-colors duration-100 truncate max-w-[140px]">
            <Globe className="w-4 h-4 shrink-0" aria-hidden />
            {new URL(lead.website).hostname.replace('www.', '')}
          </a>
        ) : <span className="text-text-muted text-body">—</span>}
      </td>
      <td className="pl-3 pr-4 py-2.5 align-middle text-right">
        <ConfidencePill score={lead.confidenceScore} />
      </td>
    </tr>
  );
}

// ── Job card (collapsed) ──────────────────────────────────────────────────────

function JobCard({ job, onSelect, isSelected }: { job: LeadJob; onSelect: () => void; isSelected: boolean }) {
  const qc = useQueryClient();
  const deleteMutation = useMutation({
    mutationFn: () => api.deleteJob(job.id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['lead-jobs'] }),
  });

  const duration = job.startedAt && job.completedAt
    ? Math.round((new Date(job.completedAt).getTime() - new Date(job.startedAt).getTime()) / 1000)
    : null;

  return (
    <div
      className={`rounded-[var(--radius-card)] border cursor-pointer transition-colors duration-100 ${
        isSelected ? 'border-[var(--border)] bg-[var(--ds-selected)] shadow-[inset_2px_0_0_var(--text-main)]' : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)]'
      }`}
      onClick={onSelect}
    >
      <div className="px-4 py-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <p className="text-body font-medium text-text-main">
                {job.niche} <span className="font-normal text-text-muted">in</span> {job.area}
              </p>
              <StatusBadge status={job.status} />
            </div>
            {job.message && (
              <p className="text-caption text-text-muted mt-0.5 truncate">{job.message}</p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {job.status === 'completed' && (
              <button
                onClick={(e) => { e.stopPropagation(); api.exportCsv(job.id); }}
                className="w-8 h-8 inline-flex items-center justify-center rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] text-text-muted hover:text-text-main hover:bg-[var(--ds-button-bg-hover)] transition-colors duration-100 cursor-pointer"
                title="Export CSV"
              >
                <Download className="w-4 h-4" aria-hidden />
              </button>
            )}
            <button
              onClick={(e) => { e.stopPropagation(); deleteMutation.mutate(); }}
              className="w-8 h-8 inline-flex items-center justify-center rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] text-text-muted hover:text-text-main hover:bg-[var(--ds-button-bg-hover)] transition-colors duration-100 cursor-pointer"
              title="Delete"
            >
              <Trash2 className="w-4 h-4" aria-hidden />
            </button>
            <div className="text-text-muted flex items-center h-8">
              {isSelected ? <ChevronUp className="w-4 h-4" aria-hidden /> : <ChevronDown className="w-4 h-4" aria-hidden />}
            </div>
          </div>
        </div>

        {/* Progress */}
        {(job.status === 'running' || job.status === 'expanding' || job.status === 'queued') && (
          <div className="mt-3">
            <ProgressBar pct={job.progressPct} status={job.status} />
          </div>
        )}

        {/* Stats row */}
        <div className="flex items-center gap-4 mt-3 flex-wrap text-caption text-text-muted tabular-nums">
          <div className="flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5" aria-hidden />
            <span><span className="font-medium text-text-main">{job.leadsReturned}</span> leads</span>
          </div>
          {duration && (
            <div className="flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" aria-hidden />
              <span>{duration}s</span>
            </div>
          )}
          <div>
            {new Date(job.queuedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────

export default function LeadStudio() {
  const qc = useQueryClient();
  const [niche, setNiche] = useState('');
  const [area, setArea] = useState('');
  const [maxLeads, setMaxLeads] = useState(100);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [searchFilter, setSearchFilter] = useState('');
  const [sortBy, setSortBy] = useState<'confidence' | 'name'>('confidence');
  const [importModalOpen, setImportModalOpen] = useState(false);
  const nicheRef = useRef<HTMLInputElement>(null);

  // Auto-poll active jobs
  const { data: jobs = [] } = useQuery<LeadJob[]>({
    queryKey: ['lead-jobs'],
    queryFn: api.listJobs,
    refetchInterval: 3000,
  });

  const { data: quota } = useQuery<Quota>({
    queryKey: ['lead-quota'],
    queryFn: api.getQuota,
    refetchInterval: 30_000,
  });

  const selectedJob = jobs.find(j => j.id === selectedJobId);

  const { data: jobDetail, isLoading: detailLoading } = useQuery({
    queryKey: ['lead-job-detail', selectedJobId],
    queryFn: () => api.getJob(selectedJobId!),
    enabled: !!selectedJobId && selectedJob?.status === 'completed',
    refetchInterval: false,
  });

  const hasActiveJob = jobs.some(j => j.status === 'running' || j.status === 'expanding' || j.status === 'queued');

  const generateMutation = useMutation({
    mutationFn: () => api.generateLeads({ niche: niche.trim(), area: area.trim(), maxLeads }),
    onSuccess: (data: any) => {
      setSelectedJobId(data.jobId);
      setNiche('');
      setArea('');
      qc.invalidateQueries({ queryKey: ['lead-jobs'] });
      qc.invalidateQueries({ queryKey: ['lead-quota'] });
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!niche.trim() || !area.trim()) return;
    generateMutation.mutate();
  };

  // Auto-select first completed job if none selected
  useEffect(() => {
    if (!selectedJobId && jobs.length > 0) {
      setSelectedJobId(jobs[0].id);
    }
  }, [jobs, selectedJobId]);

  // Auto-refresh job detail when job completes
  useEffect(() => {
    if (selectedJob?.status === 'completed') {
      qc.invalidateQueries({ queryKey: ['lead-job-detail', selectedJobId] });
    }
  }, [selectedJob?.status, selectedJobId, qc]);

  const leads: Lead[] = jobDetail?.leads || [];
  const filteredLeads = leads.filter(l => {
    if (!searchFilter) return true;
    const q = searchFilter.toLowerCase();
    return (
      l.businessName?.toLowerCase().includes(q) ||
      l.phone?.includes(q) ||
      l.email?.toLowerCase().includes(q) ||
      l.city?.toLowerCase().includes(q)
    );
  }).sort((a, b) => {
    if (sortBy === 'confidence') return (b.confidenceScore || 0) - (a.confidenceScore || 0);
    return (a.businessName || '').localeCompare(b.businessName || '');
  });

  const activeJob = jobs.find(j => j.status === 'running' || j.status === 'expanding' || j.status === 'queued');

  // Quick niche suggestions
  const nicheSuggestions = ['Plumber', 'Electrician', 'HVAC', 'Roofer', 'Landscaper', 'Dentist', 'Lawyer', 'Restaurant', 'Gym', 'Auto Repair'];

  return (
    <div className="flex h-full">
      {/* ── Left panel: form + jobs (page sidebar) ── */}
      <div className="w-[340px] shrink-0 flex flex-col border-r border-[var(--border)] bg-[var(--ds-app)] overflow-hidden">

        {/* Header — old arrangement inside the left panel (icon tile +
            title/subtitle, quota under it), new Macro style */}
        <div className="px-5 pt-5 pb-4 border-b border-[var(--border)] shrink-0">
          <div className="flex items-center gap-2.5 mb-1">
            <div className="w-8 h-8 rounded-[var(--radius-control)] bg-[var(--ds-selected)] flex items-center justify-center shrink-0 text-text-main">
              <Megaphone className="w-4 h-4" aria-hidden />
            </div>
            <div>
              <h1 className="font-display text-[17px] font-semibold text-text-main leading-tight">Marketing</h1>
              <p className="text-[11px] text-text-muted">AI-powered business lead scraper</p>
            </div>
          </div>

        {/* Quota bar */}
        {quota && (
          <div className="mt-3">
            <div className="p-2.5 rounded-[var(--radius-control)] bg-[var(--surface)] border border-[var(--border)]">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-caption font-medium text-[var(--text-muted)]">Daily quota</span>
                <span className="text-caption font-medium text-text-main tabular-nums">
                  {quota.used} / {quota.limit}
                </span>
              </div>
              <div className="h-1.5 rounded-full overflow-hidden bg-[var(--surface-hover)]">
                <div
                  className="h-full rounded-full transition-[width] duration-300"
                  style={{
                    width: `${(quota.used / quota.limit) * 100}%`,
                    background: quota.remaining < 50 ? 'var(--ds-danger)' : 'var(--text-muted)',
                  }}
                />
              </div>
              <p className="text-caption text-text-muted mt-1.5 tabular-nums">{quota.remaining} leads remaining today</p>
            </div>
          </div>
        )}

        {/* Search form */}
        </div>

        {/* Search form */}
        <form onSubmit={handleSubmit} className="px-5 py-4 border-b border-[var(--border)] shrink-0">
          <div className="space-y-4">
            <div>
              <label className="text-caption font-medium text-[var(--text-muted)] mb-1.5 block">Business type</label>
              <input
                ref={nicheRef}
                type="text"
                value={niche}
                onChange={e => setNiche(e.target.value)}
                placeholder="e.g. Plumber, Electrician, HVAC"
                className="w-full h-[var(--ds-control-h)] px-3 rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-body-lg text-[var(--ds-text)] placeholder:text-[var(--ds-text-muted)] outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)]"
              />
              {/* Quick suggestions */}
              <div className="flex flex-wrap gap-1.5 mt-2">
                {nicheSuggestions.map(s => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setNiche(s)}
                    className={`h-6 inline-flex items-center px-2.5 rounded-full text-caption font-medium transition-colors duration-100 cursor-pointer ${niche === s ? 'bg-[var(--ds-selected)] text-text-main' : 'bg-[var(--ds-raised)] text-text-muted hover:text-text-main'}`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-caption font-medium text-[var(--text-muted)] mb-1.5 block">Location</label>
              <input
                type="text"
                value={area}
                onChange={e => setArea(e.target.value)}
                placeholder="e.g. San Jose CA, Chicago IL"
                className="w-full h-[var(--ds-control-h)] px-3 rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-panel)] text-body-lg text-[var(--ds-text)] placeholder:text-[var(--ds-text-muted)] outline-none transition-colors duration-100 focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)]"
              />
            </div>

            <div>
              <label className="text-caption font-medium text-[var(--text-muted)] mb-1.5 block">Max leads: <span className="text-text-main tabular-nums">{maxLeads}</span></label>
              <input
                type="range"
                min="10"
                max="200"
                step="10"
                value={maxLeads}
                onChange={e => setMaxLeads(Number(e.target.value))}
                className="w-full accent-[var(--text-main)]"
              />
              <div className="flex justify-between text-caption text-text-muted mt-1 tabular-nums">
                <span>10</span><span>100</span><span>200</span>
              </div>
            </div>

            <Button type="submit" variant="primary" className="w-full" disabled={generateMutation.isPending || !niche.trim() || !area.trim()}>
              {generateMutation.isPending ? (
                <><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Queuing…</>
              ) : (
                <><Search className="w-4 h-4" aria-hidden /> Generate leads</>
              )}
            </Button>
          </div>
        </form>

        {/* Live active job status */}
        {activeJob && (
          <div className="px-5 py-3 border-b border-[var(--border)] shrink-0">
            <div className="rounded-[var(--radius-card)] px-4 py-3.5 bg-[var(--surface)] border border-[var(--border)]">
              <div className="flex items-center gap-2 mb-2">
                <Loader2 className="w-4 h-4 animate-spin text-text-muted" aria-hidden />
                <span className="text-body font-medium text-text-main">
                  {activeJob.status === 'expanding' ? 'Expanding search…' : 'Scraping in progress…'}
                </span>
              </div>
              <ProgressBar pct={activeJob.progressPct} status={activeJob.status} />
              <p className="text-caption text-text-muted mt-1.5">{activeJob.message || 'Initializing…'}</p>
            </div>
          </div>
        )}

        {/* Job list */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-2.5">
          {jobs.length === 0 ? (
            <div className="text-center py-10">
              <Target className="w-8 h-8 text-text-muted mx-auto mb-2" aria-hidden />
              <p className="text-body font-medium text-text-main">No searches yet</p>
              <p className="text-body text-text-muted mt-0.5">Run your first search above.</p>
            </div>
          ) : (
            jobs.map(job => (
              <JobCard
                key={job.id}
                job={job}
                onSelect={() => setSelectedJobId(selectedJobId === job.id ? null : job.id)}
                isSelected={selectedJobId === job.id}
              />
            ))
          )}
        </div>
      </div>

      {/* ── Right Panel: Results ── */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {!selectedJobId ? (
          <div className="flex-1 flex items-center justify-center flex-col gap-3 px-4">
            <Megaphone className="w-8 h-8 text-text-muted" aria-hidden />
            <div className="text-center">
              <p className="text-body font-medium text-text-main">Select a search to view leads</p>
              <p className="text-body text-text-muted mt-0.5">Run a search on the left to get started.</p>
            </div>
          </div>
        ) : (
          <>
            {/* Results header */}
            <div className="px-6 py-4 border-b border-[var(--border)] shrink-0 flex items-center justify-between gap-4 flex-wrap">
              <div>
                <p className="text-body-lg font-semibold text-text-main">
                  {selectedJob?.niche} <span className="font-normal text-text-muted">in</span> {selectedJob?.area}
                </p>
                <p className="text-caption text-text-muted tabular-nums">
                  {selectedJob?.status === 'completed'
                    ? `${leads.length} leads found`
                    : selectedJob?.message || 'Working…'}
                </p>
              </div>

              <div className="flex items-center gap-2">
                {/* Search filter */}
                <SearchInput value={searchFilter} onChange={setSearchFilter} placeholder="Filter results" className="w-[118px] sm:w-[220px]" />

                {/* Sort toggle */}
                <Button icon={<ArrowUpDown className="w-4 h-4" aria-hidden />} onClick={() => setSortBy(s => s === 'confidence' ? 'name' : 'confidence')}>{sortBy === 'confidence' ? 'Confidence' : 'Name'}</Button>

                {/* Export & Import */}
                {selectedJob?.status === 'completed' && leads.length > 0 && (
                  <div className="flex items-center gap-2">
                    <Button variant="primary" icon={<UserPlus className="w-4 h-4" aria-hidden />} onClick={() => setImportModalOpen(true)}>Import to contacts</Button>
                    <button
                      onClick={() => api.exportCsv(selectedJobId!)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-all hover:bg-surface-hover"
                      style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text-main)' }}
                    >
                      <Download className="w-4 h-4" aria-hidden />
                      Export CSV
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Stats row */}
            {selectedJob?.status === 'completed' && (
              <div className="px-6 py-3 border-b border-[var(--border)] shrink-0 flex items-center gap-6 flex-wrap">
                {[
                  { label: 'Total leads', value: leads.length, icon: Users },
                  { label: 'With phone', value: leads.filter(l => l.phone).length, icon: Phone },
                  { label: 'With email', value: leads.filter(l => l.email).length, icon: Mail },
                  { label: 'Validated phones', value: leads.filter(l => l.phoneValidated).length, icon: CheckCircle },
                  { label: 'Average confidence', value: leads.length ? `${Math.round(leads.reduce((s, l) => s + (l.confidenceScore || 0), 0) / leads.length)}%` : '—', icon: TrendingUp },
                ].map(({ label, value, icon: Icon }) => (
                  <div key={label} className="flex items-center gap-2">
                    <Icon className="w-4 h-4 text-text-muted" aria-hidden />
                    <div>
                      <p className="text-body-lg font-semibold text-text-main tabular-nums">{value}</p>
                      <p className="text-caption text-text-muted">{label}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Running state */}
            {(selectedJob?.status === 'running' || selectedJob?.status === 'expanding' || selectedJob?.status === 'queued') && (
              <div className="flex-1 flex items-center justify-center flex-col gap-4 px-4 py-10">
                <Loader2 className="w-8 h-8 animate-spin text-text-muted" aria-hidden />
                <div className="text-center max-w-sm">
                  <p className="text-body font-medium text-text-main mb-0.5">
                    {selectedJob?.status === 'expanding' ? 'Expanding to related niches…' : 'Scraping the web…'}
                  </p>
                  <p className="text-body text-text-muted">{selectedJob?.message}</p>
                  <div className="mt-4 w-48 mx-auto">
                    <ProgressBar pct={selectedJob?.progressPct || 0} status={selectedJob?.status || 'running'} />
                    <p className="text-caption text-text-muted mt-1.5 text-center tabular-nums">{selectedJob?.progressPct || 0}% complete</p>
                  </div>
                </div>
                <p className="text-caption text-text-muted">Results will appear automatically when ready.</p>
              </div>
            )}

            {/* Failed state */}
            {selectedJob?.status === 'failed' && (
              <div className="flex-1 flex items-center justify-center flex-col gap-3">
                <XCircle className="w-8 h-8 text-[var(--ds-danger)]" aria-hidden />
                <p className="text-body font-medium text-text-main">Search failed</p>
                <p className="text-body text-text-muted max-w-sm text-center">{selectedJob.errorMessage}</p>
              </div>
            )}

            {/* Loading detail */}
            {detailLoading && selectedJob?.status === 'completed' && (
              <div className="flex-1 flex items-center justify-center">
                <Loader2 className="w-8 h-8 animate-spin text-text-muted" aria-hidden />
              </div>
            )}

            {/* Results table */}
            {selectedJob?.status === 'completed' && !detailLoading && (
              <div className="flex-1 overflow-auto">
                {filteredLeads.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center flex-col gap-2 px-4 py-10">
                    <AlertCircle className="w-8 h-8 text-text-muted" aria-hidden />
                    <p className="text-body text-text-muted">
                      {searchFilter ? 'No leads match your filter.' : 'No leads found for this search.'}
                    </p>
                  </div>
                ) : (
                  <table className="w-full">
                    <thead className="sticky top-0 z-10 bg-[var(--ds-app)]">
                      <tr>
                        {['#', 'Business', 'Phone', 'Email', 'Location', 'Website', 'Score'].map((h, i) => (
                          <th key={h} className={`${i === 0 ? 'pl-4 pr-1 w-11' : i === 6 ? 'pl-3 pr-4 text-right' : 'px-3 text-left'} py-2.5 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--sidebar-text-muted)]`}>
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredLeads.map((lead, i) => (
                        <LeadRow key={lead.id} lead={lead} idx={i} />
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* ── Import contacts modal ── */}
      <ImportContactsModal
        isOpen={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        initialJobTitle={selectedJob ? `${selectedJob.niche} in ${selectedJob.area}` : undefined}
        defaultTags={['Lead Studio', selectedJob?.niche, selectedJob?.area].filter(Boolean) as string[]}
        initialLeads={leads.map(l => ({
          name: l.businessName,
          businessName: l.businessName,
          phone: l.phone,
          email: l.email,
          website: l.website,
          address: l.address,
          city: l.city,
          state: l.state,
          postalCode: l.postalCode,
          category: l.category,
          source: 'Lead Studio',
          notes: `Scraped via Lead Studio (${selectedJob?.niche} in ${selectedJob?.area})`,
          tags: [selectedJob?.niche, selectedJob?.area].filter(Boolean) as string[],
        }))}
      />
    </div>
  );
}
