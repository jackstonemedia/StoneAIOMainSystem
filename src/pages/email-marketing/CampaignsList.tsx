import { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { apiClient } from '../../lib/apiClient';
import { useToast } from '../../components/ui/Toast';
import { PageFrame } from '../../components/shared/PageFrame';
import { Button } from '../../components/shared/Button';
import { DataTable } from '../../components/shared/DataTable';
import { SearchInput } from '../../components/shared/fields';
import { ConfirmDialog, EmptyState, Tag } from '../../components/shared/panels';
import { Plus, Send, BarChart2, Trash2, Copy } from '../../components/shared/icons';

/**
 * Campaigns — Contacts standard (Jack 2026-12-23): shared PageFrame
 * (status tabs = true in-page sections, count left, Search + Create +
 * one Menu right, no AI header button), DataTable with sidebar-color
 * header strip, solid borderless buttons, translucent status tags, no
 * bottom bar/pagination. The always-closed AI Copilot modal (dead
 * control) was removed; Create with AI stays its own sidebar page.
 */
interface Campaign {
  id: string;
  name: string;
  subject: string;
  status: 'DRAFT' | 'SCHEDULED' | 'SENDING' | 'SENT' | 'PAUSED' | 'CANCELLED';
  blockJson?: any;
  abTestConfig?: any;
  scheduledAtUtc?: string | null;
  blockedReason?: string | null;
  sentAtUtc?: string | null;
  createdAt: string;
  updatedAt: string;
  _count?: { recipients: number };
  stats?: { sent: number; uniqueOpens: number; uniqueClicks: number; openRate: number; clickRate: number };
}

const STATUS_LABEL: Record<Campaign['status'], string> = {
  DRAFT: 'Draft', SCHEDULED: 'Scheduled', SENDING: 'Sending',
  SENT: 'Sent', PAUSED: 'Paused', CANCELLED: 'Cancelled',
};

async function fetchCampaigns(): Promise<Campaign[]> {
  const { data } = await apiClient.get('/email-marketing/campaigns');
  return data;
}

function fmtDate(iso: string | null | undefined) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

const isDrip = (c: Campaign) =>
  c.blockJson?.campaignType === 'drip' || (Array.isArray(c.blockJson?.dripSteps) && c.blockJson.dripSteps.length > 0);

export default function CampaignsList() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [searchQuery, setSearchQuery] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [typeFilter, setTypeFilter] = useState<'all' | 'broadcast' | 'drip' | 'ab'>('all');
  const [sortConfig, setSortConfig] = useState<{ field: 'name' | 'createdAt'; direction: 'asc' | 'desc' }>({ field: 'createdAt', direction: 'desc' });
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [campaignToDelete, setCampaignToDelete] = useState<string | null>(null);

  const { data: rawCampaigns = [], isLoading, error, refetch } = useQuery({
    queryKey: ['email-marketing', 'campaigns'],
    queryFn: fetchCampaigns,
    staleTime: 15_000,
  });
  const campaigns = Array.isArray(rawCampaigns) ? rawCampaigns : [];

  const invalidate = () => qc.invalidateQueries({ queryKey: ['email-marketing', 'campaigns'] });
  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/email-marketing/campaigns/${id}`),
    onSuccess: () => { invalidate(); toast('success', 'Campaign deleted', 'The campaign has been removed.'); },
    onError: (err: any) => toast('error', 'Delete failed', err?.message || 'Could not delete campaign.'),
  });
  const sendMutation = useMutation({
    mutationFn: (id: string) => apiClient.post(`/email-marketing/campaigns/${id}/send`),
    onSuccess: () => { invalidate(); toast('success', 'Campaign sending', 'Email send process started.'); },
    onError: (err: any) => toast('error', 'Send failed', err?.response?.data?.error || err?.message || 'Failed to send campaign.'),
  });
  const cloneMutation = useMutation({
    mutationFn: async (campaign: Campaign) => {
      const { data } = await apiClient.post('/email-marketing/campaigns', {
        name: `${campaign.name} (Copy)`,
        subject: campaign.subject,
        blockJson: campaign.blockJson,
        abTestConfig: campaign.abTestConfig,
        status: 'DRAFT',
      });
      return data;
    },
    onSuccess: (newCampaign: any) => {
      invalidate();
      toast('success', 'Campaign duplicated', 'Created a draft duplicate — pick its audience before sending.');
      if (newCampaign?.id) navigate(`/email-marketing/campaigns/${newCampaign.id}`);
    },
    onError: (err: any) => toast('error', 'Duplicate failed', err?.message || 'Could not duplicate campaign.'),
  });

  const processedCampaigns = useMemo(() => {
    let result = [...campaigns];
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter((c) => c.name.toLowerCase().includes(q) || (c.subject || '').toLowerCase().includes(q));
    }
    if (statusFilter !== 'ALL') result = result.filter((c) => c.status === statusFilter);
    if (typeFilter === 'drip') result = result.filter(isDrip);
    else if (typeFilter === 'ab') result = result.filter((c) => !!c.abTestConfig?.enabled);
    else if (typeFilter === 'broadcast') result = result.filter((c) => !isDrip(c) && !c.abTestConfig?.enabled);
    result.sort((a, b) => {
      const va = sortConfig.field === 'name' ? a.name.toLowerCase() : a.createdAt;
      const vb = sortConfig.field === 'name' ? b.name.toLowerCase() : b.createdAt;
      return (va < vb ? -1 : va > vb ? 1 : 0) * (sortConfig.direction === 'asc' ? 1 : -1);
    });
    return result;
  }, [campaigns, searchQuery, statusFilter, typeFilter, sortConfig]);

  const toggleSelect = (id: string) =>
    setSelected((prev) => { const s = new Set(prev); if (s.has(id)) s.delete(id); else s.add(id); return s; });
  const toggleAll = () =>
    setSelected(selected.size === processedCampaigns.length ? new Set() : new Set(processedCampaigns.map((c) => c.id)));

  const handleConfirmDelete = async () => {
    if (campaignToDelete) await deleteMutation.mutateAsync(campaignToDelete);
    else { for (const id of Array.from(selected)) await deleteMutation.mutateAsync(id); setSelected(new Set()); }
    setDeleteConfirmOpen(false);
    setCampaignToDelete(null);
  };

  const countFor = (status: string) => status === 'ALL' ? campaigns.length : campaigns.filter((c) => c.status === status).length;

  return (
    <PageFrame
      tabs={[
        { id: 'ALL', label: `All (${countFor('ALL')})` },
        { id: 'DRAFT', label: `Drafts (${countFor('DRAFT')})` },
        { id: 'SCHEDULED', label: `Scheduled (${countFor('SCHEDULED')})` },
        { id: 'SENDING', label: `Sending (${countFor('SENDING')})` },
        { id: 'SENT', label: `Sent (${countFor('SENT')})` },
      ]}
      activeTab={statusFilter}
      onTabChange={setStatusFilter}
      count={`${processedCampaigns.length} of ${campaigns.length} campaigns`}
      search={<SearchInput value={searchQuery} onChange={setSearchQuery} placeholder="Search campaigns" className="w-[118px] sm:w-[220px]" />}
      mainAction={
        <Button variant="primary" icon={<Plus className="w-4 h-4" aria-hidden />} onClick={() => navigate('/email-marketing/campaigns/new')}>
          Create campaign
        </Button>
      }
      menuGroups={[
        { label: 'Create', items: [
          { id: 'sequence', label: 'Sequence', hint: 'Multi-step', onSelect: () => navigate('/email-marketing/campaigns/new?type=drip') },
          { id: 'template', label: 'From template', onSelect: () => navigate('/email-marketing/templates') },
          { id: 'ai', label: 'Create with AI', onSelect: () => navigate('/email-marketing/create-with-ai') },
        ]},
        { label: 'Filter and sort', items: [
          ...(['all', 'broadcast', 'drip', 'ab'] as const).map((t) => ({
            id: `type-${t}`, label: `Type: ${t === 'all' ? 'All' : t === 'broadcast' ? 'Single email' : t === 'drip' ? 'Sequence' : 'A/B test'}`,
            checked: typeFilter === t, onSelect: () => setTypeFilter(t),
          })),
          { id: 'sort-name', label: 'Sort by name', checked: sortConfig.field === 'name', onSelect: () => setSortConfig({ field: 'name', direction: 'asc' }) },
          { id: 'sort-new', label: 'Sort newest first', checked: sortConfig.field === 'createdAt' && sortConfig.direction === 'desc', onSelect: () => setSortConfig({ field: 'createdAt', direction: 'desc' }) },
          { id: 'sort-old', label: 'Sort oldest first', checked: sortConfig.field === 'createdAt' && sortConfig.direction === 'asc', onSelect: () => setSortConfig({ field: 'createdAt', direction: 'asc' }) },
        ]},
      ]}
      banner={selected.size > 0 ? (
        <div className="flex items-center justify-between gap-3 px-4 py-2 bg-[var(--surface)] border-b border-[var(--border)]">
          <span className="text-body font-medium text-[var(--text-main)]">{selected.size} selected</span>
          <span className="flex items-center gap-2">
            <Button onClick={() => setSelected(new Set())}>Clear</Button>
            <Button variant="danger" icon={<Trash2 className="w-4 h-4" aria-hidden />} onClick={() => setDeleteConfirmOpen(true)}>Delete selected</Button>
          </span>
        </div>
      ) : undefined}
    >
      {error ? (
        <EmptyState
          title="Could not load campaigns"
          description={(error as any)?.message || 'Please try again.'}
          action={<Button onClick={() => refetch()}>Retry</Button>}
        />
      ) : isLoading ? (
        <p className="px-4 py-10 text-body text-[var(--text-muted)]">Loading campaigns…</p>
      ) : processedCampaigns.length === 0 ? (
        <EmptyState
          title={searchQuery.trim() || statusFilter !== 'ALL' || typeFilter !== 'all' ? 'No campaigns match' : 'No campaigns yet'}
          description={searchQuery.trim() || statusFilter !== 'ALL' || typeFilter !== 'all'
            ? 'Try a different search or filter.'
            : 'Create your first campaign — pick an audience, design the email, review and send.'}
          action={searchQuery.trim() || statusFilter !== 'ALL' || typeFilter !== 'all'
            ? <Button onClick={() => { setSearchQuery(''); setStatusFilter('ALL'); setTypeFilter('all'); }}>Clear filters</Button>
            : <Button variant="primary" icon={<Plus className="w-4 h-4" aria-hidden />} onClick={() => navigate('/email-marketing/campaigns/new')}>Create campaign</Button>}
        />
      ) : (
        <DataTable
          ariaLabel="Campaigns"
          rows={processedCampaigns}
          rowKey={(c) => c.id}
          selectedIds={selected}
          onToggleRow={toggleSelect}
          onToggleAll={toggleAll}
          selectAllState={selected.size === 0 ? 'none' : selected.size === processedCampaigns.length ? 'all' : 'some'}
          onRowClick={(c) => navigate(c.status === 'SENT' || c.status === 'SENDING'
            ? `/email-marketing/analytics?campaign=${c.id}`
            : `/email-marketing/campaigns/${c.id}`)}
          columns={[
            { key: 'name', label: 'Campaign', sortable: true,
              sortDirection: sortConfig.field === 'name' ? sortConfig.direction : null,
              onSort: () => setSortConfig({ field: 'name', direction: sortConfig.field === 'name' && sortConfig.direction === 'asc' ? 'desc' : 'asc' }),
              render: (c) => (
                <span className="flex items-center gap-2 min-w-0 flex-wrap">
                  <span className="font-medium truncate">{c.name}</span>
                  {c.abTestConfig?.enabled && <Tag>{c.abTestConfig.winnerVariant ? `Winner ${c.abTestConfig.winnerVariant}` : 'A/B test'}</Tag>}
                  {isDrip(c) && <Tag>{`Sequence · ${c.blockJson?.dripSteps?.length || 0} steps`}</Tag>}
                </span>
              ) },
            { key: 'subject', label: 'Subject', hideBelow: 'md',
              render: (c) => <span className="text-[var(--text-muted)] truncate block max-w-[260px]">{c.subject || '(no subject)'}</span> },
            { key: 'status', label: 'Status', render: (c) => <Tag>{STATUS_LABEL[c.status] || c.status}</Tag> },
            { key: 'recipients', label: 'Recipients', hideBelow: 'sm',
              render: (c) => <span className="tabular-nums">{(c._count?.recipients ?? 0).toLocaleString()}</span> },
            { key: 'opens', label: 'Opened', hideBelow: 'lg',
              render: (c) => c.status === 'SENT' || c.status === 'SENDING'
                ? <span className="tabular-nums">{(c.stats?.uniqueOpens ?? 0).toLocaleString()} <span className="text-[var(--text-muted)]">({((c.stats?.openRate || 0) * 100).toFixed(1)}%)</span></span>
                : <span className="text-[var(--text-muted)]">—</span> },
            { key: 'clicks', label: 'Clicked', hideBelow: 'lg',
              render: (c) => c.status === 'SENT' || c.status === 'SENDING'
                ? <span className="tabular-nums">{(c.stats?.uniqueClicks ?? 0).toLocaleString()} <span className="text-[var(--text-muted)]">({((c.stats?.clickRate || 0) * 100).toFixed(1)}%)</span></span>
                : <span className="text-[var(--text-muted)]">—</span> },
            { key: 'date', label: 'Date', hideBelow: 'md', sortable: true,
              sortDirection: sortConfig.field === 'createdAt' ? sortConfig.direction : null,
              onSort: () => setSortConfig({ field: 'createdAt', direction: sortConfig.direction === 'desc' ? 'asc' : 'desc' }),
              render: (c) => (
                <span className="text-caption text-[var(--text-muted)] whitespace-nowrap">
                  {c.status === 'SENT' ? fmtDate(c.sentAtUtc) : c.status === 'SCHEDULED' ? fmtDate(c.scheduledAtUtc) : fmtDate(c.createdAt)}
                  {c.status === 'SCHEDULED' && c.blockedReason && (
                    <span className="block mt-1 max-w-[260px] whitespace-normal text-[var(--text-main)]">Blocked: {c.blockedReason}</span>
                  )}
                </span>
              ) },
            { key: 'actions', label: 'Actions', align: 'right', render: (c) => (
              <span className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
                {c.status === 'DRAFT' && (
                  <Button icon={<Send className="w-3.5 h-3.5" aria-hidden />} disabled={sendMutation.isPending}
                    onClick={() => navigate(`/email-marketing/campaigns/${c.id}`)}>Review &amp; send</Button>
                )}
                {(c.status === 'SENT' || c.status === 'SENDING') && (
                  <Button icon={<BarChart2 className="w-3.5 h-3.5" aria-hidden />}
                    onClick={() => navigate(`/email-marketing/analytics?campaign=${c.id}`)}>Results</Button>
                )}
                <Button iconOnly aria-label="Duplicate campaign" title="Duplicate campaign"
                  icon={<Copy className="w-4 h-4" aria-hidden />} disabled={cloneMutation.isPending}
                  onClick={() => cloneMutation.mutate(c)} />
                {(c.status === 'DRAFT' || c.status === 'SCHEDULED') && (
                  <Button iconOnly aria-label="Delete campaign" title="Delete campaign"
                    icon={<Trash2 className="w-4 h-4" aria-hidden />}
                    onClick={() => { setCampaignToDelete(c.id); setDeleteConfirmOpen(true); }} />
                )}
              </span>
            ) },
          ]}
        />
      )}
      <ConfirmDialog
        open={deleteConfirmOpen}
        title="Delete campaign"
        body={`Delete ${campaignToDelete ? 'this campaign' : `${selected.size} selected campaign(s)`}? This cannot be undone.`}
        confirmLabel="Delete" danger
        onCancel={() => { setDeleteConfirmOpen(false); setCampaignToDelete(null); }}
        onConfirm={handleConfirmDelete}
      />
    </PageFrame>
  );
}
