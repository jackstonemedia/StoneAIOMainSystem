import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, List, Filter, ChevronDown, Search, Plus, Settings, Check } from 'lucide-react';
import { useAdCampaigns, usePauseCampaign, useResumeCampaign, useDuplicateCampaign, useDeleteCampaign, useBulkCampaignAction } from '../../hooks/useAdCampaigns';
import { useAdAccounts } from '../../hooks/useAdAccounts';
import CampaignTable, { ALL_COLUMNS, DEFAULT_VISIBLE, type SortKey, type SortDir } from '../../components/ads/CampaignTable';
import { useDialog } from '../../components/shared/feedback';

const SORT_OPTIONS: Array<{ label: string; key: SortKey; dir: SortDir }> = [
  { label: 'Amount spent (high to low)', key: 'cachedSpend30dCents', dir: 'desc' },
  { label: 'Amount spent (low to high)', key: 'cachedSpend30dCents', dir: 'asc' },
  { label: 'Results (high to low)', key: 'cachedLeads30d', dir: 'desc' },
  { label: 'Impressions (high to low)', key: 'impressions30d', dir: 'desc' },
  { label: 'CTR (high to low)', key: 'cachedCtr30d', dir: 'desc' },
  { label: 'Budget/day (high to low)', key: 'budgetAmountCents', dir: 'desc' },
  { label: 'Name (A–Z)', key: 'name', dir: 'asc' },
  { label: 'Name (Z–A)', key: 'name', dir: 'desc' },
];


export default function AdsCampaigns() {
  const navigate  = useNavigate();
  const dialog = useDialog();
  const { data: accounts = [] } = useAdAccounts();
  const { data: rawCampaigns = [], isLoading, refetch } = useAdCampaigns();

  const [searchQuery, setSearchQuery] = useState('');
  const [platformFilter, setPlatformFilter] = useState<'ALL' | 'GOOGLE' | 'FACEBOOK'>('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [filterDropdownOpen, setFilterDropdownOpen] = useState(false);
  const [sortDropdownOpen, setSortDropdownOpen] = useState(false);
  const [fieldsDropdownOpen, setFieldsDropdownOpen] = useState(false);
  // Sort + visible columns live here so the toolbar menus and the table
  // headers drive the same state.
  const [sortKey, setSortKey] = useState<SortKey>('cachedSpend30dCents');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [visibleCols, setVisibleCols] = useState<Set<string>>(new Set(DEFAULT_VISIBLE));

  const toggleColumn = (key: string) => {
    setVisibleCols(prev => {
      const next = new Set(prev);
      if (next.has(key)) {
        // Keep at least the campaign name reachable: never hide everything.
        if (next.size <= 2) return prev;
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const { mutate: pause }     = usePauseCampaign();
  const { mutate: resume }    = useResumeCampaign();
  const { mutate: duplicate } = useDuplicateCampaign();
  const { mutate: remove }    = useDeleteCampaign();
  const { mutate: bulk }      = useBulkCampaignAction();

  const campaigns = rawCampaigns as any[];

  const googleConnected = accounts.some(a => a.platform === 'GOOGLE' && a.status === 'ACTIVE');
  const fbConnected     = accounts.some(a => a.platform === 'FACEBOOK' && a.status === 'ACTIVE');
  const neitherConnected = !googleConnected && !fbConnected;

  return (
    <div className="flex flex-col h-full w-full relative bg-bg">

      {/* ── Unified Toolbar ────────────────────────────────────────────────── */}
      <div className="px-8 flex items-center justify-between border-b border-border bg-surface relative shadow-[0_4px_16px_rgba(0,0,0,0.03)] h-[73px]">
        <div className="flex items-center justify-between w-full">
          <div className="flex items-center gap-2">
            {/* All tab */}
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg cursor-pointer border transition-colors text-[13px] font-medium text-text-main bg-surface-hover border-border">
              <List className="w-3.5 h-3.5 text-primary" />
              <span>All Campaigns</span>
            </div>

            <div className="w-[1px] h-5 bg-border mx-2"></div>

            <button onClick={() => setFilterDropdownOpen(!filterDropdownOpen)} className="btn-secondary">
              <Filter className="w-4 h-4" /> Advanced filters
            </button>
            
            <div className="relative">
              <button onClick={() => { setSortDropdownOpen(!sortDropdownOpen); setFieldsDropdownOpen(false); }} className="btn-secondary" aria-haspopup="menu" aria-expanded={sortDropdownOpen}>
                <ChevronDown className="w-4 h-4" /> Sort
              </button>
              {sortDropdownOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setSortDropdownOpen(false)} />
                  <div className="absolute left-0 top-full mt-2 w-[240px] bg-surface border border-border shadow-xl rounded-xl overflow-hidden py-1 z-50" role="menu">
                    {SORT_OPTIONS.map(opt => {
                      const active = sortKey === opt.key && sortDir === opt.dir;
                      return (
                        <button
                          key={`${opt.key}-${opt.dir}`}
                          role="menuitem"
                          onClick={() => { setSortKey(opt.key); setSortDir(opt.dir); setSortDropdownOpen(false); }}
                          className={`w-full flex items-center justify-between px-4 py-2 text-[13px] font-medium transition-colors ${active ? 'text-primary' : 'text-text-muted hover:text-text-main hover:bg-surface-hover'}`}
                        >
                          {opt.label}
                          {active && <Check className="w-3.5 h-3.5" />}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
            
            {filterDropdownOpen && (
              <div className="absolute top-[60px] left-[150px] z-50 bg-surface border border-border shadow-xl rounded-xl p-4 w-[280px]">
                <p className="text-[11px] font-bold text-text-muted uppercase tracking-wider mb-3">Quick Filters</p>
                <div className="space-y-4">
                  <div>
                    <label className="text-[12px] font-medium text-text-muted mb-1.5 block">Platform</label>
                    <select value={platformFilter} onChange={e => setPlatformFilter(e.target.value as any)} className="w-full bg-background border border-border rounded-lg px-2.5 h-8 text-[12px] focus:outline-none focus:ring-1 focus:ring-primary">
                      <option value="ALL">All Platforms</option>
                      <option value="GOOGLE">Google Ads</option>
                      <option value="FACEBOOK">Meta Ads</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[12px] font-medium text-text-muted mb-1.5 block">Status</label>
                    <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="w-full bg-background border border-border rounded-lg px-2.5 h-8 text-[12px] focus:outline-none focus:ring-1 focus:ring-primary">
                      <option value="ALL">All Statuses</option>
                      <option value="ACTIVE">Active</option>
                      <option value="PAUSED">Paused</option>
                      <option value="DRAFT">Draft</option>
                    </select>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-3">
            <div className="relative shadow-sm rounded-full flex items-center mr-2">
              <Search className="w-4 h-4 absolute left-3 text-text-muted" />
              <input 
                type="text" 
                placeholder="Search Campaigns" 
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 pr-4 py-1.5 w-[200px] border border-border bg-surface-hover text-text-main rounded-full text-[13px] hover:border-primary/50 focus:outline-none focus:border-primary transition-all placeholder:text-text-muted"
              />
            </div>
            
            <div className="relative flex items-center gap-1">
              <button
                onClick={() => navigate('/ads/campaigns/new')}
                className="btn-primary"
              >
                <Plus className="w-4 h-4" /> Add Campaign
              </button>
            </div>

            <div className="w-[1px] h-5 bg-border mx-1"></div>

            <div className="relative flex items-center gap-2">
              <button onClick={() => { setFieldsDropdownOpen(!fieldsDropdownOpen); setSortDropdownOpen(false); }} className="btn-secondary" aria-haspopup="menu" aria-expanded={fieldsDropdownOpen}>
                <Settings className="w-4 h-4" /> Manage fields
              </button>
              {fieldsDropdownOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setFieldsDropdownOpen(false)} />
                  <div className="absolute right-0 top-full mt-2 w-[220px] bg-surface border border-border shadow-xl rounded-xl overflow-hidden py-1 z-50" role="menu">
                    <p className="px-4 pt-2 pb-1 text-[11px] font-bold text-text-muted uppercase tracking-wider">Visible columns</p>
                    {ALL_COLUMNS.filter(c => c.label).map(col => {
                      const visible = visibleCols.has(col.key);
                      return (
                        <button
                          key={col.key}
                          role="menuitemcheckbox"
                          aria-checked={visible}
                          onClick={() => toggleColumn(col.key)}
                          className="w-full flex items-center justify-between px-4 py-2 text-[13px] font-medium text-text-muted hover:text-text-main hover:bg-surface-hover transition-colors"
                        >
                          {col.label}
                          {visible && <Check className="w-3.5 h-3.5 text-primary" />}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ── No accounts banner ───────────────────────────────────────────── */}
      {neitherConnected && (
        <div className="shrink-0 mx-8 mt-6 flex items-start gap-3 p-4 bg-amber-500/10 border border-amber-500/30 rounded-xl shadow-sm backdrop-blur-md relative z-10">
          <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
          <div>
            <p className="text-[13px] font-semibold text-text-main">No ad accounts connected</p>
            <p className="text-[12px] text-text-muted mt-0.5">
              Connect Google Ads or Meta Ads in{' '}
              <button onClick={() => navigate('/ads/settings')} className="text-primary underline underline-offset-2 hover:text-primary/80">
                Settings
              </button>{' '}
              to start creating and managing campaigns.
            </p>
          </div>
        </div>
      )}

      {/* ── Content Rendering ──────────────────────────────────────────── */}
      <CampaignTable
          campaigns={campaigns}
          isLoading={isLoading}
          searchQuery={searchQuery}
          statusFilter={statusFilter}
          platformFilter={platformFilter}
          sortKey={sortKey}
          sortDir={sortDir}
          onSortChange={(key, dir) => { setSortKey(key); setSortDir(dir); }}
          visibleCols={visibleCols}
          onPause={id => pause(id)}
          onResume={id => resume(id)}
          onDuplicate={id => duplicate(id)}
          onDelete={async id => {
            const confirmed = await dialog.confirm({
              title: 'Delete this campaign?',
              body: "Active campaigns will be paused on the platform first. This can't be undone.",
              confirmLabel: 'Delete campaign',
              danger: true,
            });
            if (confirmed) remove(id);
          }}
          onBulkPause={ids => bulk({ action: 'pause', ids })}
          onBulkResume={ids => bulk({ action: 'resume', ids })}
          onBulkDelete={ids => bulk({ action: 'delete', ids })}
        />
    </div>
  );
}
