/**
 * Lists & Segments — Audience Management UI
 *
 * Full layout matching Campaigns section 1-to-1:
 * HeaderPortal search, frosted glass backdrop, permanent bordered table headers,
 * theme filter pills, and member detail modals.
 */

import { useState, useMemo, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useLocation } from 'react-router-dom';
import { apiClient } from '../../lib/apiClient';
import { useToast } from '../../components/ui/Toast';
import { HeaderPortal } from '../../components/layout/HeaderPortal';
import Pagination from '../../components/ui/Pagination';
import { paginate, totalPagesFor } from '../../lib/pagination';

const PAGE_SIZE = 20;
import { Plus, Trash2, X, Check, Shield, Filter, Loader2, AlertCircle, List, Search, Sparkles, RefreshCw, Send, Globe, Copy, CheckCircle2, Clock } from 'lucide-react';

const api = {
  getLists: () => apiClient.get('/email-marketing/lists').then(r => r.data),
  createList: (data: any) => apiClient.post('/email-marketing/lists', data).then(r => r.data),
  deleteList: (id: string) => apiClient.delete(`/email-marketing/lists/${id}`),
  getMembers: (listId: string, page: number) =>
    apiClient.get(`/email-marketing/lists/${listId}/members?page=${page}&pageSize=50`).then(r => r.data),
  importCsv: (listId: string, rows: any[]) =>
    apiClient.post(`/email-marketing/lists/${listId}/import`, { rows }).then(r => r.data),
  exportCsv: (listId: string) =>
    apiClient.get(`/email-marketing/lists/${listId}/export`).then(r => r.data as string),
  getSegments: () => apiClient.get('/email-marketing/segments').then(r => r.data),
  createSegment: (data: any) => apiClient.post('/email-marketing/segments', data).then(r => r.data),
  deleteSegment: (id: string) => apiClient.delete(`/email-marketing/segments/${id}`),
  getSuppression: (page: number, q: string) =>
    apiClient.get(`/email-marketing/suppression?page=${page}&pageSize=${PAGE_SIZE}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ''}`).then(r => r.data),
  addSuppression: (email: string, reason: string) =>
    apiClient.post('/email-marketing/suppression', { email, reason }).then(r => r.data),
  removeSuppression: (email: string) =>
    apiClient.delete(`/email-marketing/suppression/${encodeURIComponent(email)}`),
  getSmartLists: () => apiClient.get('/crm/smart-lists').then(r => r.data),
  syncSmartList: (id: string) => apiClient.post(`/email-marketing/smart-lists/${id}/sync`).then(r => r.data),
  getDomains: () => apiClient.get('/email-marketing/domains').then(r => r.data),
  createDomain: (domain: string) => apiClient.post('/email-marketing/domains', { domain }).then(r => r.data),
  verifyDomain: (id: string) => apiClient.post(`/email-marketing/domains/${id}/verify`).then(r => r.data),
  deleteDomain: (id: string) => apiClient.delete(`/email-marketing/domains/${id}`),
};

type Tab = 'lists' | 'smart-lists' | 'segments' | 'suppression' | 'domains';

export default function ListsAndSegments() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { toast } = useToast();

  const location = useLocation();
  // The route drives the tab: /suppression opens the Suppression tab,
  // /audience opens the lists. (Fixed 2026-11-07: both routes rendered this
  // component with the tab defaulting to 'smart-lists', so /suppression
  // showed the Audience list — the route did nothing.)
  const [tab, setTab] = useState<Tab>(
    location.pathname.endsWith('/suppression') ? 'suppression' : 'smart-lists',
  );
  useEffect(() => {
    setTab(location.pathname.endsWith('/suppression') ? 'suppression' : 'smart-lists');
  }, [location.pathname]);
  const handleTabClick = (key: Tab) => {
    setTab(key);
    if (key === 'suppression' && !location.pathname.endsWith('/suppression')) {
      navigate('/email-marketing/suppression');
    } else if (key !== 'suppression' && location.pathname.endsWith('/suppression')) {
      navigate('/email-marketing/audience');
    }
  };
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedListId, setSelectedListId] = useState<string | null>(null);
  const [membersPage, setMembersPage] = useState(1);
  const [showNewListModal, setShowNewListModal] = useState(false);
  const [newListName, setNewListName] = useState('');
  const [importListId, setImportListId] = useState<string | null>(null);
  const [suppressEmail, setSuppressEmail] = useState('');
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [viewingSmartList, setViewingSmartList] = useState<{ id: string; name: string } | null>(null);
  const [showNewDomainModal, setShowNewDomainModal] = useState(false);
  const [newDomainName, setNewDomainName] = useState('');
  const [viewingDomainDns, setViewingDomainDns] = useState<any | null>(null);
  const [copiedValue, setCopiedValue] = useState<string | null>(null);

  // Queries
  const { data: lists = [], isLoading: listsLoading } = useQuery({
    queryKey: ['email-marketing', 'lists'],
    queryFn: api.getLists,
  });

  const { data: smartLists = [], isLoading: smartListsLoading } = useQuery({
    queryKey: ['crm', 'smart-lists'],
    queryFn: api.getSmartLists,
  });

  const { data: segments = [], isLoading: segLoading } = useQuery({
    queryKey: ['email-marketing', 'segments'],
    queryFn: api.getSegments,
  });

  // Real pagination (footer Prev/Next used to be decorative) and a search
  // box that actually filters. Client tabs page locally; Suppression is
  // server-paged. Tab/search changes return to page 1.
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [tab, searchQuery]);

  const { data: suppression } = useQuery({
    queryKey: ['email-marketing', 'suppression', tab === 'suppression' ? page : 1, searchQuery],
    queryFn: () => api.getSuppression(tab === 'suppression' ? page : 1, searchQuery),
  });

  const { data: domains = [], isLoading: domainsLoading } = useQuery({
    queryKey: ['email-marketing', 'domains'],
    queryFn: api.getDomains,
  });

  // Mutations
  const createDomainMutation = useMutation({
    mutationFn: () => api.createDomain(newDomainName),
    onSuccess: (data: any) => {
      qc.invalidateQueries({ queryKey: ['email-marketing', 'domains'] });
      setShowNewDomainModal(false);
      setNewDomainName('');
      setViewingDomainDns(data);
      toast('success', 'Domain Added', 'Add the generated SPF/DKIM records to your DNS host.');
    },
    onError: (err: any) => {
      toast('error', 'Failed to Add Domain', err?.response?.data?.error || err.message);
    },
  });

  const verifyDomainMutation = useMutation({
    mutationFn: (id: string) => api.verifyDomain(id),
    onSuccess: (data: any) => {
      qc.invalidateQueries({ queryKey: ['email-marketing', 'domains'] });
      if (data.status === 'VERIFIED') {
        toast('success', 'Domain Verified', 'Domain DKIM and SPF records are verified.');
      } else {
        toast('info', 'Verification Checked', 'DNS records are still propagating. Please verify again shortly.');
      }
    },
    onError: (err: any) => {
      toast('error', 'Verification Failed', err?.response?.data?.error || err.message);
    },
  });

  const deleteDomainMutation = useMutation({
    mutationFn: (id: string) => api.deleteDomain(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['email-marketing', 'domains'] });
      toast('success', 'Domain Removed');
    },
  });

  const createListMutation = useMutation({
    mutationFn: () => api.createList({ name: newListName }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['email-marketing', 'lists'] });
      setNewListName('');
      setShowNewListModal(false);
      toast('success', 'List Created');
    },
  });

  const deleteListMutation = useMutation({
    mutationFn: api.deleteList,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['email-marketing', 'lists'] });
      if (selectedListId) setSelectedListId(null);
      toast('success', 'List Deleted');
    },
  });

  const deleteSegmentMutation = useMutation({
    mutationFn: api.deleteSegment,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['email-marketing', 'segments'] });
      toast('success', 'Segment Deleted');
    },
  });

  const addSuppressionMutation = useMutation({
    mutationFn: () => api.addSuppression(suppressEmail, 'Manual addition'),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['email-marketing', 'suppression'] });
      setSuppressEmail('');
      toast('success', 'Email Suppressed');
    },
  });

  const removeSuppressionMutation = useMutation({
    mutationFn: api.removeSuppression,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['email-marketing', 'suppression'] });
      toast('success', 'Suppression Removed');
    },
  });

  const handleSyncSmartList = async (smartList: any) => {
    try {
      setSyncingId(smartList.id);
      await api.syncSmartList(smartList.id);
      qc.invalidateQueries({ queryKey: ['email-marketing', 'lists'] });
      toast('success', 'Smart List Synced', `"${smartList.name}" is up to date.`);
    } catch (err: any) {
      toast('error', 'Sync Failed', err?.message || 'Could not sync smart list.');
    } finally {
      setSyncingId(null);
    }
  };

  const q = searchQuery.trim().toLowerCase();
  const byName = (rows: any[], key = 'name') =>
    q ? rows.filter(r => String(r?.[key] ?? '').toLowerCase().includes(q)) : rows;
  const pagedSmartLists = paginate(byName(smartLists), page, PAGE_SIZE);
  const pagedLists = paginate(byName(lists), page, PAGE_SIZE);
  const pagedSegments = paginate(byName(segments), page, PAGE_SIZE);
  const pagedDomains = paginate(byName(domains, 'domain'), page, PAGE_SIZE);
  const suppressionTotal = suppression?.total ?? 0;
  const footer = tab === 'smart-lists' ? { ...pagedSmartLists, noun: 'Smart Lists' }
    : tab === 'lists' ? { ...pagedLists, noun: 'Lists' }
    : tab === 'segments' ? { ...pagedSegments, noun: 'Segments' }
    : tab === 'domains' ? { ...pagedDomains, noun: 'Domains' }
    : {
        page,
        totalPages: totalPagesFor(suppressionTotal, PAGE_SIZE),
        totalItems: suppressionTotal,
        from: suppressionTotal === 0 ? 0 : (page - 1) * PAGE_SIZE + 1,
        to: Math.min(page * PAGE_SIZE, suppressionTotal),
        noun: 'Suppressed addresses',
      };

  return (
    <div className="flex flex-col h-full w-full relative overflow-hidden z-0 bg-bg text-text-main min-h-screen">
      {/* Full-tab frosted glass backdrop */}

      {/* Header Portal for Top Controls */}
      <HeaderPortal>
        <div className="flex items-center gap-3">
          <div className="relative shadow-sm rounded-full flex items-center mr-2">
            <Search className="w-4 h-4 absolute left-3 text-text-muted" />
            <input 
              type="text" 
              placeholder="Search Audience..." 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 pr-4 py-1.5 w-[200px] border border-border bg-surface-hover text-text-main rounded-full text-[13px] hover:border-primary/50 focus:outline-none focus:border-primary transition-all placeholder:text-text-muted"
            />
          </div>
          
          {tab === 'domains' ? (
            <button 
              onClick={() => setShowNewDomainModal(true)} 
              className="btn-secondary"
            >
              <Plus className="w-4 h-4" /> Add Domain
            </button>
          ) : (
            <button 
              onClick={() => setShowNewListModal(true)} 
              className="btn-secondary"
            >
              <Plus className="w-4 h-4" /> New List
            </button>
          )}
        </div>
      </HeaderPortal>

      {/* Audience Sub-Tabs & Controls */}
      <div className="px-6 pt-5 pb-1 space-y-4 relative z-10">
        <div className="flex items-center justify-between gap-3 pt-1 flex-wrap">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {[
              { key: 'smart-lists', label: 'CRM Smart Lists', icon: Sparkles, count: smartLists.length },
              { key: 'lists', label: 'Email Lists', icon: List, count: lists.length },
              { key: 'segments', label: 'Dynamic Segments', icon: Filter, count: segments.length },
              { key: 'suppression', label: 'Suppression List', icon: Shield, count: suppression?.total ?? 0 },
              { key: 'domains', label: 'Sending Domains', icon: Globe, count: domains.length },
            ].map(t => {
              const Icon = t.icon;
              const isSelected = tab === t.key;
              return (
                <button
                  key={t.key}
                  onClick={() => handleTabClick(t.key as Tab)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                    isSelected
                      ? 'bg-primary text-white shadow-interactive font-bold'
                      : 'bg-surface/60 border border-border/50 text-text-muted hover:text-text-main hover:bg-surface-hover'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                  <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                    isSelected ? 'bg-white/20 text-white' : 'bg-surface border border-border/60 text-text-muted'
                  }`}>
                    {t.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="text-xs text-text-muted font-medium">
            Manage your audience targeting and compliance
          </div>
        </div>
      </div>

      {/* Content Container — matches Campaigns section 1:1 */}
      <div className="flex-1 overflow-auto w-full bg-bg relative z-10 flex flex-col">
        <table className="w-full text-left">
          <thead className="sticky top-0 z-10 border-b border-border/50 bg-surface/80 backdrop-blur-md shadow-sm">
            <tr>
              <th className="w-12 p-3 text-center">
                <span className="w-4 h-4 border border-border bg-bg rounded flex items-center justify-center text-text-muted text-[10px] font-bold">
                  #
                </span>
              </th>
              <th className="p-3 text-[13px] font-semibold whitespace-nowrap text-text-muted">
                Audience Name
              </th>
              <th className="p-3 text-[13px] font-semibold whitespace-nowrap text-text-muted">
                Type / Details
              </th>
              <th className="p-3 text-[13px] font-semibold whitespace-nowrap text-text-muted">
                Member Count
              </th>
              <th className="p-3 text-[13px] font-semibold whitespace-nowrap text-text-muted">
                Last Updated
              </th>
              <th className="p-3 text-[13px] font-semibold whitespace-nowrap text-text-muted text-right">
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {footer.totalItems === 0 && (
              <tr>
                <td colSpan={6} className="p-10 text-center text-[13px] text-text-muted">
                  {searchQuery.trim() ? 'Nothing matches your search.' : 'Nothing here yet.'}
                </td>
              </tr>
            )}
            {/* ── CRM Smart Lists Tab ── */}
            {tab === 'smart-lists' && pagedSmartLists.rows.map((sl: any, idx: number) => (
              <tr 
                key={sl.id}
                className="border-b border-border/50 transition-colors cursor-pointer bg-black/5 hover:bg-black/10"
                onClick={() => setViewingSmartList({ id: sl.id, name: sl.name })}
              >
                <td className="p-3 text-center text-[12px] font-medium text-text-muted opacity-60">
                  {footer.from + idx}
                </td>
                <td className="p-3">
                  <div className="flex items-center gap-3">
                    <div className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold text-primary shadow-sm shrink-0 bg-primary/20 border border-primary/30">
                      <Sparkles className="w-3.5 h-3.5" />
                    </div>
                    <span className="text-[13px] font-medium text-text-main hover:underline">
                      {sl.name}
                    </span>
                  </div>
                </td>
                <td className="p-3 text-[13px] text-text-muted">
                  CRM Smart List Sync
                </td>
                <td className="p-3 text-[13px] font-semibold text-primary">
                  {(sl._count?.contacts ?? 0).toLocaleString()} contacts
                </td>
                <td className="p-3 text-[11px] text-text-muted opacity-60">
                  {sl.updatedAt ? new Date(sl.updatedAt).toLocaleDateString() : 'Auto-synced'}
                </td>
                <td className="p-3 text-right">
                  <div className="flex items-center justify-end gap-2" onClick={e => e.stopPropagation()}>
                    <button
                      onClick={() => handleSyncSmartList(sl)}
                      disabled={syncingId === sl.id}
                      className="px-2.5 py-1 bg-primary text-white hover:bg-primary-hover rounded-[6px] text-[11px] font-semibold flex items-center gap-1 shadow-sm"
                    >
                      <RefreshCw className={`w-3 h-3 ${syncingId === sl.id ? 'animate-spin' : ''}`} /> Sync
                    </button>
                    <button
                      onClick={() => navigate(`/email-marketing/campaigns/new?smartListId=${sl.id}`)}
                      className="px-2.5 py-1 border border-border bg-surface-hover hover:bg-surface text-text-main rounded-[6px] text-[11px] font-semibold flex items-center gap-1 shadow-sm"
                    >
                      <Send className="w-3 h-3 text-primary" /> Send Campaign
                    </button>
                  </div>
                </td>
              </tr>
            ))}

            {/* ── Workspace Lists Tab ── */}
            {tab === 'lists' && pagedLists.rows.map((l: any, idx: number) => (
              <tr 
                key={l.id}
                className="border-b border-border/50 transition-colors cursor-pointer bg-black/5 hover:bg-black/10"
              >
                <td className="p-3 text-center text-[12px] font-medium text-text-muted opacity-60">
                  {footer.from + idx}
                </td>
                <td className="p-3 font-semibold text-text-main">{l.name}</td>
                <td className="p-3 text-[13px] text-text-muted">Static List</td>
                <td className="p-3 text-[13px] font-semibold text-primary">{l._count?.subscribers ?? 0} members</td>
                <td className="p-3 text-[11px] text-text-muted opacity-60">{new Date(l.updatedAt).toLocaleDateString()}</td>
                <td className="p-3 text-right">
                  <div className="flex items-center justify-end gap-2" onClick={e => e.stopPropagation()}>
                    <button
                      onClick={() => setImportListId(l.id)}
                      className="px-2.5 py-1 border border-border bg-surface-hover text-text-main rounded-[6px] text-[11px] font-semibold"
                    >
                      Import CSV
                    </button>
                    <button
                      onClick={() => deleteListMutation.mutate(l.id)}
                      className="p-1 text-text-muted hover:text-red-400 rounded-[6px]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}

            {/* ── Dynamic Segments Tab ── */}
            {tab === 'segments' && pagedSegments.rows.map((seg: any, idx: number) => (
              <tr key={seg.id} className="border-b border-border/50 text-[13px]">
                <td className="p-3 text-center text-text-muted opacity-60">{footer.from + idx}</td>
                <td className="p-3 font-semibold text-text-main">{seg.name}</td>
                <td className="p-3 text-text-muted">Dynamic Filter Rules</td>
                <td className="p-3 font-semibold text-text-main">Dynamic</td>
                <td className="p-3 text-[11px] text-text-muted opacity-60">{new Date(seg.updatedAt).toLocaleDateString()}</td>
                <td className="p-3 text-right">
                  <button
                    onClick={() => deleteSegmentMutation.mutate(seg.id)}
                    className="p-1 text-text-muted hover:text-red-400 rounded-[6px]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </td>
              </tr>
            ))}

            {/* ── Suppression Tab ── */}
            {tab === 'suppression' && (suppression?.entries || []).map((entry: any, idx: number) => (
              <tr key={entry.id} className="border-b border-border/50 text-[13px]">
                <td className="p-3 text-center text-text-muted opacity-60">{footer.from + idx}</td>
                <td className="p-3 font-semibold text-text-main flex items-center gap-2">
                  <Shield className="w-3.5 h-3.5 text-red-400" /> {entry.email}
                </td>
                <td className="p-3 text-text-muted">{entry.reason}</td>
                <td className="p-3 font-semibold text-red-400">Suppressed</td>
                <td className="p-3 text-[11px] text-text-muted opacity-60">{new Date(entry.createdAt).toLocaleDateString()}</td>
                <td className="p-3 text-right">
                  <button
                    onClick={() => removeSuppressionMutation.mutate(entry.email)}
                    className="px-2 py-1 bg-surface-hover text-text-muted hover:text-text-main rounded text-xs"
                  >
                    Remove
                  </button>
                </td>
              </tr>
            ))}

            {/* ── Domains Tab ── */}
            {tab === 'domains' && pagedDomains.rows.map((d: any, idx: number) => {
              const isVerified = d.status === 'VERIFIED';
              const isFailed = d.status === 'FAILED';
              const records = Array.isArray(d.dnsRecords) ? d.dnsRecords : [];
              return (
                <tr key={d.id} className="border-b border-border/50 text-[13px] hover:bg-surface-hover/30 transition-colors">
                  <td className="p-3 text-center text-text-muted opacity-60">{footer.from + idx}</td>
                  <td className="p-3 font-semibold text-text-main flex items-center gap-2">
                    <Globe className="w-4 h-4 text-primary shrink-0" />
                    <span>{d.domain}</span>
                  </td>
                  <td className="p-3 text-text-muted">
                    <button
                      onClick={() => setViewingDomainDns(d)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-surface-hover text-text-main hover:bg-primary/10 hover:text-primary transition-colors border border-border/60"
                    >
                      <Copy className="w-3 h-3" />
                      <span>{records.length} DNS Records</span>
                    </button>
                  </td>
                  <td className="p-3">
                    {isVerified ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                        <CheckCircle2 className="w-3 h-3" /> Verified
                      </span>
                    ) : isFailed ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-red-500/10 text-red-400 border border-red-500/20">
                        <AlertCircle className="w-3 h-3" /> Failed
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/10 text-amber-400 border border-amber-500/20">
                        <Clock className="w-3 h-3" /> Pending Verification
                      </span>
                    )}
                  </td>
                  <td className="p-3 text-[11px] text-text-muted opacity-60">
                    {d.verifiedAt ? `Verified ${new Date(d.verifiedAt).toLocaleDateString()}` : new Date(d.createdAt).toLocaleDateString()}
                  </td>
                  <td className="p-3 text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        onClick={() => verifyDomainMutation.mutate(d.id)}
                        disabled={verifyDomainMutation.isPending}
                        title="Check DNS Verification"
                        className="px-2.5 py-1 bg-primary/10 hover:bg-primary/20 text-primary rounded-md text-xs font-semibold flex items-center gap-1 transition-colors border border-primary/20"
                      >
                        {verifyDomainMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                        <span>Check DNS</span>
                      </button>
                      <button
                        onClick={() => deleteDomainMutation.mutate(d.id)}
                        className="p-1.5 text-text-muted hover:text-red-400 rounded-md transition-colors"
                        title="Delete Domain"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Footer Controls & Paginator */}
      <div 
        className="pr-8 pl-8 py-4 border-t flex items-center justify-between text-[13px] shrink-0 z-10 sticky bottom-0 shadow-[0_-4px_16px_rgba(0,0,0,0.1)]"
        style={{ 
          background: 'var(--sidebar-bg)', 
          borderColor: 'var(--sidebar-border)',
          color: 'var(--sidebar-text-main)',
        } as React.CSSProperties}
      >
        <div className="flex items-center gap-3">
          {/* Audience Filter Pills */}
          <div className="flex items-center gap-1 bg-surface-hover/50 p-1 rounded-lg border border-border/50">
            {[
              { id: 'smart-lists', label: `CRM Smart Lists (${smartLists.length})` },
              { id: 'lists', label: `Workspace Lists (${lists.length})` },
              { id: 'segments', label: `Segments (${segments.length})` },
              { id: 'suppression', label: 'Suppression List' },
              { id: 'domains', label: `Sending Domains (${domains.length})` },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id as any)}
                className={`px-3 py-1 rounded-[6px] text-[11px] font-bold transition-all ${
                  tab === t.id ? 'bg-primary text-white shadow-sm' : 'text-text-muted hover:text-text-main'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Pagination Counter */}
        <div className="flex items-center gap-5">
          <span className="text-[13px] font-medium text-text-muted">
            {footer.totalItems === 0
              ? `0 ${footer.noun}`
              : `Showing ${footer.from}–${footer.to} of ${footer.totalItems} ${footer.noun}`}
          </span>
          <Pagination page={footer.page} totalPages={footer.totalPages} onPageChange={setPage} label="Audience pages" />
        </div>
      </div>

      {/* Create List Modal */}
      {showNewListModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-md z-50 flex items-center justify-center p-4">
          <div className="bg-surface border border-border/60 rounded-2xl w-full max-w-md p-6 shadow-luxury space-y-4">
            <h3 className="font-bold text-text-main text-base">Create New Contact List</h3>
            <input
              value={newListName}
              onChange={e => setNewListName(e.target.value)}
              placeholder="e.g. Q3 VIP Prospects"
              className="w-full bg-surface border border-border/60 rounded-xl px-4 py-2 text-sm text-text-main focus:outline-none focus:border-primary"
            />
            <div className="flex justify-end gap-3 pt-2">
              <button onClick={() => setShowNewListModal(false)} className="btn-secondary">Cancel</button>
              <button
                onClick={() => createListMutation.mutate()}
                disabled={!newListName || createListMutation.isPending}
                className="px-4 py-2 bg-primary text-white rounded-lg text-xs font-bold shadow-interactive"
              >
                Create List
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Sending Domain Modal */}
      {showNewDomainModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-md z-50 flex items-center justify-center p-4">
          <div className="bg-surface border border-border/60 rounded-2xl w-full max-w-md p-6 shadow-luxury space-y-4">
            <div className="flex items-center justify-between border-b border-border/50 pb-3">
              <div className="flex items-center gap-2">
                <Globe className="w-5 h-5 text-primary" />
                <h3 className="font-bold text-text-main text-base">Add Sending Domain</h3>
              </div>
              <button onClick={() => setShowNewDomainModal(false)} className="text-text-muted hover:text-text-main">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-text-muted leading-relaxed">
              Connect your company domain (e.g. <span className="font-mono text-primary font-semibold">mybrand.com</span>) to send marketing emails with verified DKIM and SPF protection.
            </p>
            <div>
              <label className="block text-[11px] font-bold text-text-muted uppercase mb-1">Domain Name</label>
              <input
                value={newDomainName}
                onChange={e => setNewDomainName(e.target.value)}
                placeholder="acme.com"
                className="w-full bg-surface border border-border/60 rounded-xl px-4 py-2.5 text-sm text-text-main focus:outline-none focus:border-primary font-mono"
              />
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button onClick={() => setShowNewDomainModal(false)} className="btn-secondary">Cancel</button>
              <button
                onClick={() => createDomainMutation.mutate()}
                disabled={!newDomainName.trim() || createDomainMutation.isPending}
                className="px-4 py-2 bg-primary hover:bg-primary-hover text-white rounded-lg text-xs font-bold shadow-interactive flex items-center gap-1.5 transition-all"
              >
                {createDomainMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                Add Domain
              </button>
            </div>
          </div>
        </div>
      )}

      {/* View DNS Records Modal */}
      {viewingDomainDns && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-md z-50 flex items-center justify-center p-4">
          <div className="bg-surface border border-border/60 rounded-2xl w-full max-w-2xl p-6 shadow-luxury space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-border/50 pb-3 shrink-0">
              <div className="flex items-center gap-2">
                <Globe className="w-5 h-5 text-primary" />
                <div>
                  <h3 className="font-bold text-text-main text-base flex items-center gap-2">
                    <span>DNS Configuration for</span>
                    <span className="font-mono text-primary">{viewingDomainDns.domain}</span>
                  </h3>
                  <p className="text-[11px] text-text-muted">
                    Add these DNS records at your DNS host (Cloudflare, GoDaddy, Route53, Namecheap) to verify domain ownership.
                  </p>
                </div>
              </div>
              <button onClick={() => setViewingDomainDns(null)} className="text-text-muted hover:text-text-main">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-3 pr-1">
              {(Array.isArray(viewingDomainDns.dnsRecords) && viewingDomainDns.dnsRecords.length > 0) ? (
                viewingDomainDns.dnsRecords.map((rec: any, i: number) => {
                  const recordType = rec.record || rec.type || 'TXT';
                  const recordName = rec.name || '@';
                  const recordValue = rec.value || '';
                  const isCopied = copiedValue === `${i}-${recordValue}`;
                  return (
                    <div key={i} className="bg-surface-hover/70 border border-border/60 rounded-xl p-3.5 space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded font-mono text-[10px] font-bold bg-primary/10 text-primary border border-primary/20">
                            {recordType}
                          </span>
                          <span className="text-xs font-semibold text-text-main">{rec.record || 'DNS Record'}</span>
                        </div>
                        <span className="text-[11px] text-text-muted capitalize">Status: {rec.status || 'pending'}</span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                        <div className="bg-bg/60 p-2 rounded-lg border border-border/40">
                          <div className="text-[10px] uppercase font-bold text-text-muted mb-0.5">Host / Name</div>
                          <div className="font-mono text-[11px] text-text-main truncate select-all">{recordName}</div>
                        </div>

                        <div className="bg-bg/60 p-2 rounded-lg border border-border/40 flex items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="text-[10px] uppercase font-bold text-text-muted mb-0.5">Value / Target</div>
                            <div className="font-mono text-[11px] text-text-main truncate select-all">{recordValue}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(recordValue);
                              setCopiedValue(`${i}-${recordValue}`);
                              setTimeout(() => setCopiedValue(null), 2000);
                            }}
                            className="p-1.5 hover:bg-surface rounded-md text-text-muted hover:text-text-main transition-colors shrink-0"
                            title="Copy Value"
                          >
                            {isCopied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="text-center py-8 text-text-muted text-xs">
                  No DNS records found. Click Check DNS to re-check DNS records.
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-border/50 shrink-0">
              <button
                onClick={() => verifyDomainMutation.mutate(viewingDomainDns.id)}
                disabled={verifyDomainMutation.isPending}
                className="px-4 py-2 bg-primary/10 hover:bg-primary/20 text-primary border border-primary/20 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors"
              >
                {verifyDomainMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                Check DNS Verification
              </button>
              <button onClick={() => setViewingDomainDns(null)} className="btn-secondary">
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
