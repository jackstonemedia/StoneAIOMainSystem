/**
 * Lists & Segments — Audience Management UI
 *
 * Full layout matching Campaigns section 1-to-1:
 * HeaderPortal search, frosted glass backdrop, permanent bordered table headers,
 * theme filter pills, and member detail modals.
 */

import { useState, useMemo, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import { apiClient } from '../../lib/apiClient';
import { useToast } from '../../components/ui/Toast';
import { PageFrame } from '../../components/shared/PageFrame';
import { Button } from '../../components/shared/Button';
import { DataTable } from '../../components/shared/DataTable';
import { SearchInput, TextField, HiddenFileInput } from '../../components/shared/fields';
import { EmptyState, Tag } from '../../components/shared/panels';
import Pagination from '../../components/ui/Pagination';
import { paginate, totalPagesFor } from '../../lib/pagination';

const PAGE_SIZE = 20;
import { Plus, Trash2, X, Check, Shield, Loader2, RefreshCw, Send, Globe, Copy } from '../../components/shared/icons';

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

type Tab = 'lists' | 'saved' | 'suppression' | 'domains';

export default function ListsAndSegments() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { toast } = useToast();

  const location = useLocation();
  const [searchParams] = useSearchParams();
  // Suppression is a tab inside Audience (no sidebar page). Legacy
  // /suppression redirects to ?tab=suppression.
  const initialTab: Tab = searchParams.get('tab') === 'suppression' || location.pathname.endsWith('/suppression') ? 'suppression' : 'lists';
  const [tab, setTab] = useState<Tab>(initialTab);
  useEffect(() => { if (searchParams.get('tab') === 'suppression') setTab('suppression'); }, [searchParams]);
  const [searchQuery, setSearchQuery] = useState('');
  const [showNewListModal, setShowNewListModal] = useState(false);
  const [newListName, setNewListName] = useState('');
  const [importListId, setImportListId] = useState<string | null>(null);
  const [suppressEmail, setSuppressEmail] = useState('');
  const [syncingId, setSyncingId] = useState<string | null>(null);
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

  const importMutation = useMutation({
    mutationFn: ({ listId, rows }: { listId: string; rows: any[] }) => api.importCsv(listId, rows),
    onSuccess: (data: any) => {
      qc.invalidateQueries({ queryKey: ['email-marketing', 'lists'] });
      toast('success', 'Import complete', data?.imported != null ? `${data.imported} contacts added to the list.` : 'Contacts added to the list.');
      setImportListId(null);
    },
    onError: (err: any) => toast('error', 'Import failed', err?.response?.data?.error || err?.message || 'Could not import that file.'),
  });
  const handleImportFile = async (file: File) => {
    if (!importListId) return;
    const text = await file.text();
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    const header = (lines[0] || '').toLowerCase();
    const hasHeader = header.includes('email');
    const cols = hasHeader ? header.split(',').map((c) => c.trim()) : ['email'];
    const rows = (hasHeader ? lines.slice(1) : lines).map((line) => {
      const parts = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
      const row: any = {};
      cols.forEach((c, i) => { if (parts[i]) row[c] = parts[i]; });
      if (!row.email) { const found = parts.find((x) => x.includes('@')); if (found) row.email = found; }
      return row;
    }).filter((r) => r.email);
    if (rows.length === 0) { toast('error', 'No emails found', 'That file has no email addresses we can read.'); return; }
    importMutation.mutate({ listId: importListId, rows });
  };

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
  const savedAudiences = [
    ...smartLists.map((sl: any) => ({ ...sl, kind: 'smart' as const, kindLabel: 'Saved audience' })),
    ...segments.map((seg: any) => ({ ...seg, kind: 'segment' as const, kindLabel: 'Saved audience' })),
  ];
  const pagedSaved = paginate(byName(savedAudiences), page, PAGE_SIZE);
  const pagedLists = paginate(byName(lists), page, PAGE_SIZE);
  const pagedDomains = paginate(byName(domains, 'domain'), page, PAGE_SIZE);
  const suppressionTotal = suppression?.total ?? 0;
  const footer = tab === 'saved' ? { ...pagedSaved, noun: 'Saved audiences' }
    : tab === 'lists' ? { ...pagedLists, noun: 'Lists' }
    : tab === 'domains' ? { ...pagedDomains, noun: 'Domains' }
    : { page, totalPages: totalPagesFor(suppressionTotal, PAGE_SIZE), totalItems: suppressionTotal,
        from: suppressionTotal === 0 ? 0 : (page - 1) * PAGE_SIZE + 1,
        to: Math.min(page * PAGE_SIZE, suppressionTotal), noun: 'Suppressed addresses' };

  const rows: any[] = tab === 'lists' ? pagedLists.rows
    : tab === 'saved' ? pagedSaved.rows
    : tab === 'domains' ? pagedDomains.rows
    : (suppression?.entries || []);
  return (
    <PageFrame
      tabs={[
        { id: 'lists', label: `Lists (${lists.length})` },
        { id: 'saved', label: `Saved audiences (${smartLists.length + segments.length})` },
        { id: 'suppression', label: `Suppression (${suppression?.total ?? 0})` },
      ]}
      activeTab={tab === 'domains' ? 'lists' : tab}
      onTabChange={(id) => setTab(id as Tab)}
      count={tab === 'domains' ? `${domains.length} sending domains` : `${footer.totalItems} ${footer.noun.toLowerCase()}`}
      search={<SearchInput value={searchQuery} onChange={setSearchQuery} placeholder="Search audience" className="w-36 sm:w-52" />}
      mainAction={tab === 'domains'
        ? <Button variant="primary" icon={<Plus className="w-4 h-4" aria-hidden />} onClick={() => setShowNewDomainModal(true)}>Add domain</Button>
        : <Button variant="primary" icon={<Plus className="w-4 h-4" aria-hidden />} onClick={() => setShowNewListModal(true)}>New list</Button>}
      menuGroups={[{ label: 'Setup', items: [
        { id: 'domains', label: 'Sending domains', checked: tab === 'domains', onSelect: () => setTab('domains') },
        { id: 'smart-lists', label: 'Manage saved audiences in CRM', onSelect: () => navigate('/crm/smart-lists') },
      ]}]}
    >
      <div className="flex-1 overflow-auto min-h-0 flex flex-col">
        {tab === 'suppression' && (
          <div className="flex items-center gap-2 px-4 py-3 border-b border-[var(--border)] flex-wrap">
            <TextField value={suppressEmail} onChange={(e) => setSuppressEmail(e.target.value)}
              placeholder="Email address to suppress" aria-label="Email address to suppress" className="max-w-xs" />
            <Button disabled={!suppressEmail.includes('@') || addSuppressionMutation.isPending}
              onClick={() => addSuppressionMutation.mutate()}>Suppress address</Button>
            <span className="text-caption text-[var(--text-muted)]">Suppressed addresses never receive campaigns.</span>
          </div>
        )}
        {rows.length === 0 ? (
          <EmptyState
            title={searchQuery.trim() ? 'Nothing matches your search' : tab === 'suppression' ? 'No suppressed addresses' : tab === 'domains' ? 'No sending domains' : 'Nothing here yet'}
            description={tab === 'lists' && !searchQuery.trim() ? 'Create a list, then import contacts into it.' : undefined}
            action={tab === 'lists' && !searchQuery.trim()
              ? <Button variant="primary" icon={<Plus className="w-4 h-4" aria-hidden />} onClick={() => setShowNewListModal(true)}>New list</Button> : undefined}
          />
        ) : (
          <DataTable
            ariaLabel="Audience"
            rows={rows}
            rowKey={(r: any) => r.id || r.email}
            footer={footer.totalPages > 1 ? (
              <div className="flex items-center justify-between px-4 py-3">
                <span className="text-caption text-[var(--text-muted)]">Showing {footer.from}–{footer.to} of {footer.totalItems} {footer.noun.toLowerCase()}</span>
                <Pagination page={footer.page} totalPages={footer.totalPages} onPageChange={setPage} label="Audience pages" />
              </div>
            ) : undefined}
            columns={[
              { key: 'name', label: tab === 'suppression' ? 'Email' : tab === 'domains' ? 'Domain' : 'Name',
                render: (r: any) => <span className="font-medium">{tab === 'domains' ? r.domain : tab === 'suppression' ? r.email : r.name}</span> },
              { key: 'type', label: tab === 'suppression' ? 'Reason' : 'Type', hideBelow: 'md', render: (r: any) => (
                tab === 'lists' ? <Tag>List</Tag>
                : tab === 'saved' ? <Tag>{r.kind === 'smart' ? 'Smart list' : 'Segment'}</Tag>
                : tab === 'suppression' ? <span className="text-[var(--text-muted)]">{r.reason || 'Suppressed'}</span>
                : <Tag>{r.status === 'VERIFIED' ? 'Verified' : r.status === 'FAILED' ? 'Failed' : 'Pending verification'}</Tag>) },
              { key: 'count', label: tab === 'domains' ? 'DNS records' : tab === 'suppression' ? 'Status' : 'Contacts', hideBelow: 'sm',
                render: (r: any) => <span className="tabular-nums">{
                  tab === 'lists' ? `${(r._count?.subscribers ?? r._count?.members ?? r.memberCount ?? 0).toLocaleString()} members`
                  : tab === 'saved' ? (r.kind === 'segment' ? 'Dynamic' : `${(r._count?.contacts ?? r.contactCount ?? 0).toLocaleString()} contacts`)
                  : tab === 'domains' ? `${(Array.isArray(r.dnsRecords) ? r.dnsRecords.length : 0)} records`
                  : 'Suppressed'}</span> },
              { key: 'updated', label: 'Updated', hideBelow: 'lg',
                render: (r: any) => <span className="text-caption text-[var(--text-muted)]">{r.updatedAt || r.createdAt ? new Date(r.updatedAt || r.createdAt).toLocaleDateString() : '—'}</span> },
              { key: 'actions', label: 'Actions', align: 'right', render: (r: any) => (
                <span className="flex items-center justify-end gap-1.5 flex-wrap" onClick={(e) => e.stopPropagation()}>
                  {tab === 'saved' && r.kind === 'smart' && (<>
                    <Button icon={<RefreshCw className={`w-3.5 h-3.5 ${syncingId === r.id ? 'animate-spin' : ''}`} aria-hidden />}
                      disabled={syncingId === r.id} onClick={() => handleSyncSmartList(r)}>Sync</Button>
                    <Button icon={<Send className="w-3.5 h-3.5" aria-hidden />}
                      onClick={() => navigate(`/email-marketing/campaigns/new?smartListId=${r.id}`)}>Send campaign</Button>
                  </>)}
                  {tab === 'saved' && r.kind === 'segment' && (<>
                    <Button icon={<Send className="w-3.5 h-3.5" aria-hidden />}
                      onClick={() => navigate(`/email-marketing/campaigns/new?segmentId=${r.id}`)}>Send campaign</Button>
                    <Button iconOnly aria-label="Delete segment" title="Delete segment" icon={<Trash2 className="w-4 h-4" aria-hidden />}
                      onClick={() => deleteSegmentMutation.mutate(r.id)} />
                  </>)}
                  {tab === 'lists' && (<>
                    <Button onClick={() => { setImportListId(r.id); document.getElementById('audience-import-csv')?.click(); }}>Import CSV</Button>
                    <Button icon={<Send className="w-3.5 h-3.5" aria-hidden />}
                      onClick={() => navigate(`/email-marketing/campaigns/new?listId=${r.id}`)}>Send campaign</Button>
                    <Button iconOnly aria-label="Delete list" title="Delete list" icon={<Trash2 className="w-4 h-4" aria-hidden />}
                      onClick={() => deleteListMutation.mutate(r.id)} />
                  </>)}
                  {tab === 'suppression' && (
                    <Button onClick={() => removeSuppressionMutation.mutate(r.email)}>Remove</Button>
                  )}
                  {tab === 'domains' && (<>
                    <Button icon={<Copy className="w-3.5 h-3.5" aria-hidden />} onClick={() => setViewingDomainDns(r)}>DNS records</Button>
                    <Button icon={<RefreshCw className="w-3.5 h-3.5" aria-hidden />} disabled={verifyDomainMutation.isPending}
                      onClick={() => verifyDomainMutation.mutate(r.id)}>Check DNS</Button>
                    <Button iconOnly aria-label="Delete domain" title="Delete domain" icon={<Trash2 className="w-4 h-4" aria-hidden />}
                      onClick={() => deleteDomainMutation.mutate(r.id)} />
                  </>)}
                </span>) },
            ]}
          />
        )}
      </div>
      <HiddenFileInput
        accept=".csv,text/csv"
        aria-label="Import contacts CSV"
        id="audience-import-csv"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImportFile(f); e.target.value = ''; }}
      />

      {/* Create List Modal */}
      {showNewListModal && (
        <div className="fixed inset-0 bg-[var(--ds-overlay)] z-50 flex items-center justify-center p-4">
          <div className="bg-surface border border-[var(--border)] rounded-[var(--radius-panel)] w-full max-w-md p-6 space-y-4">
            <h3 className="font-semibold text-text-main text-base">Create New Contact List</h3>
            <TextField
              value={newListName}
              onChange={e => setNewListName(e.target.value)}
              placeholder="e.g. Q3 VIP Prospects"
              className="w-full bg-surface border border-[var(--border)] rounded-xl px-4 py-2 text-sm text-text-main focus:outline-none focus:border-[var(--text-muted)]"
            />
            <div className="flex justify-end gap-3 pt-2">
              <Button onClick={() => setShowNewListModal(false)} className="btn-secondary">Cancel</Button>
              <Button
                onClick={() => createListMutation.mutate()}
                disabled={!newListName || createListMutation.isPending}
                className="px-4 py-2 bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] rounded-lg text-xs font-semibold"
              >
                Create List
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Create Sending Domain Modal */}
      {showNewDomainModal && (
        <div className="fixed inset-0 bg-[var(--ds-overlay)] z-50 flex items-center justify-center p-4">
          <div className="bg-surface border border-[var(--border)] rounded-[var(--radius-panel)] w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <div className="flex items-center gap-2">
                <Globe className="w-5 h-5 text-[var(--text-main)]" />
                <h3 className="font-semibold text-text-main text-base">Add Sending Domain</h3>
              </div>
              <Button onClick={() => setShowNewDomainModal(false)} className="text-text-muted hover:text-text-main">
                <X className="w-4 h-4" />
              </Button>
            </div>
            <p className="text-xs text-text-muted leading-relaxed">
              Connect your company domain (e.g. <span className="font-mono text-[var(--text-main)] font-semibold">mybrand.com</span>) to send marketing emails with verified DKIM and SPF protection.
            </p>
            <div>
              <label className="block text-caption font-semibold text-text-muted uppercase mb-1">Domain Name</label>
              <TextField
                value={newDomainName}
                onChange={e => setNewDomainName(e.target.value)}
                placeholder="acme.com"
                className="w-full bg-surface border border-[var(--border)] rounded-xl px-4 py-2.5 text-sm text-text-main focus:outline-none focus:border-[var(--text-muted)] font-mono"
              />
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <Button onClick={() => setShowNewDomainModal(false)} className="btn-secondary">Cancel</Button>
              <Button
                onClick={() => createDomainMutation.mutate()}
                disabled={!newDomainName.trim() || createDomainMutation.isPending}
                className="px-4 py-2 bg-[var(--ds-button-bg)] hover:bg-[var(--ds-button-hover)] text-[var(--ds-button-text)] rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all"
              >
                {createDomainMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                Add Domain
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* View DNS Records Modal */}
      {viewingDomainDns && (
        <div className="fixed inset-0 bg-[var(--ds-overlay)] z-50 flex items-center justify-center p-4">
          <div className="bg-surface border border-[var(--border)] rounded-[var(--radius-panel)] w-full max-w-2xl p-6 space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3 shrink-0">
              <div className="flex items-center gap-2">
                <Globe className="w-5 h-5 text-[var(--text-main)]" />
                <div>
                  <h3 className="font-semibold text-text-main text-base flex items-center gap-2">
                    <span>DNS Configuration for</span>
                    <span className="font-mono text-[var(--text-main)]">{viewingDomainDns.domain}</span>
                  </h3>
                  <p className="text-caption text-text-muted">
                    Add these DNS records at your DNS host (Cloudflare, GoDaddy, Route53, Namecheap) to verify domain ownership.
                  </p>
                </div>
              </div>
              <Button onClick={() => setViewingDomainDns(null)} className="text-text-muted hover:text-text-main">
                <X className="w-4 h-4" />
              </Button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-3 pr-1">
              {(Array.isArray(viewingDomainDns.dnsRecords) && viewingDomainDns.dnsRecords.length > 0) ? (
                viewingDomainDns.dnsRecords.map((rec: any, i: number) => {
                  const recordType = rec.record || rec.type || 'TXT';
                  const recordName = rec.name || '@';
                  const recordValue = rec.value || '';
                  const isCopied = copiedValue === `${i}-${recordValue}`;
                  return (
                    <div key={i} className="bg-[var(--surface-hover)] border border-[var(--border)] rounded-xl p-3.5 space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded font-mono text-caption font-semibold bg-[var(--surface-hover)] text-[var(--text-main)] border border-transparent">
                            {recordType}
                          </span>
                          <span className="text-xs font-semibold text-text-main">{rec.record || 'DNS Record'}</span>
                        </div>
                        <span className="text-caption text-text-muted capitalize">Status: {rec.status || 'pending'}</span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                        <div className="bg-bg/60 p-2 rounded-lg border border-[var(--border)]">
                          <div className="text-caption uppercase font-semibold text-text-muted mb-0.5">Host / Name</div>
                          <div className="font-mono text-caption text-text-main truncate select-all">{recordName}</div>
                        </div>

                        <div className="bg-bg/60 p-2 rounded-lg border border-[var(--border)] flex items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="text-caption uppercase font-semibold text-text-muted mb-0.5">Value / Target</div>
                            <div className="font-mono text-caption text-text-main truncate select-all">{recordValue}</div>
                          </div>
                          <Button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(recordValue);
                              setCopiedValue(`${i}-${recordValue}`);
                              setTimeout(() => setCopiedValue(null), 2000);
                            }}
                            className="p-1.5 hover:bg-surface rounded-md text-text-muted hover:text-text-main transition-colors shrink-0"
                            title="Copy Value"
                          >
                            {isCopied ? <Check className="w-3.5 h-3.5 text-[var(--ds-success)]" /> : <Copy className="w-3.5 h-3.5" />}
                          </Button>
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

            <div className="flex items-center justify-between pt-3 border-t border-[var(--border)] shrink-0">
              <Button
                onClick={() => verifyDomainMutation.mutate(viewingDomainDns.id)}
                disabled={verifyDomainMutation.isPending}
                className="px-4 py-2 bg-[var(--surface-hover)] hover:bg-[var(--surface-hover)] text-[var(--text-main)] border border-transparent rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors"
              >
                {verifyDomainMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                Check DNS Verification
              </Button>
              <Button onClick={() => setViewingDomainDns(null)} className="btn-secondary">
                Done
              </Button>
            </div>
          </div>
        </div>
      )}
    </PageFrame>
  );
}
