import React, { useState, useMemo, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  Plus, Filter, ChevronDown, ChevronRight, MoreVertical, LayoutGrid,
  Upload, Download, Sliders, Layers, Tag as TagIcon,
  Bookmark, ArrowUpDown, Trash2, Edit2, User, Building2, Clock, AlertTriangle,
  X, Trophy, XCircle, ArrowRight, GripVertical
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { DragDropContext, Droppable, Draggable, DropResult } from '@hello-pangea/dnd';

import { opportunitiesApi } from '../../lib/api/opportunities';
import { useToast } from '../../components/ui/Toast';

// Modals & Drawers
import { CreateOpportunityModal } from './components/CreateOpportunityModal';
import { RequiredFieldsModal } from './components/RequiredFieldsModal';
import { WonLostReasonModal } from './components/WonLostReasonModal';
import { CustomizeCardModal } from './components/CustomizeCardModal';
import { ImportOpportunitiesModal } from './components/ImportOpportunitiesModal';
import { SavedViewsModal } from './components/SavedViewsModal';
import { FilterSlideOver } from './components/FilterSlideOver';
import {
  PageFrame, Button, SearchInput, Checkbox, SelectField, Tag, BoardCard,
  LoadingState, type MenuGroup,
} from '../../components/shared';

import type {
  Opportunity,
  Pipeline,
  Stage,
  CustomField,
  Tag as OpportunityTag,
  SavedView,
  CardConfig,
  FilterState
} from '../../types/opportunities';

const DEFAULT_CARD_CONFIG: CardConfig = {
  showContact: true,
  showValue: true,
  showTags: true,
  showOwner: true,
  showDaysInStage: true,
  showCustomFields: true,
  visibleCustomFieldIds: [],
};

const STAGE_COLOR_PALETTE = [
  '#818CF8', '#60A5FA', '#38BDF8', '#34D399', '#10B981',
  '#FBBF24', '#F59E0B', '#F472B6', '#EC4899', '#A78BFA',
  '#8B5CF6', '#94A3B8', '#F87171', '#EF4444',
];

export default function OpportunitiesPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { toast } = useToast();

  // ── Navigation / View States ──────────────────────────────────────────────────
  const [viewMode, setViewMode] = useState<'board' | 'list'>('board');
  const [activePipelineId, setActivePipelineId] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<string>('createdAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [oppLimit, setOppLimit] = useState(100);

  // Filters State
  const [filters, setFilters] = useState<FilterState>({
    stages: [],
    owners: [],
    tags: [],
    sources: [],
    customFields: {},
  });

  // Card configuration
  const [cardConfig, setCardConfig] = useState<CardConfig>(DEFAULT_CARD_CONFIG);

  // Selection for Bulk Actions
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Modals & Panels Visibility
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createStageTargetId, setCreateStageTargetId] = useState<string | undefined>();
  const [showFilterDrawer, setShowFilterDrawer] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showSavedViewsModal, setShowSavedViewsModal] = useState(false);
  const [showCustomizeCardModal, setShowCustomizeCardModal] = useState(false);
  const [selectingAll, setSelectingAll] = useState(false);
  const sentinelRef = useRef<HTMLDivElement>(null);

  // Stage transition prompt states
  const [requiredFieldsDeal, setRequiredFieldsDeal] = useState<Opportunity | null>(null);
  const [requiredFieldsTargetStage, setRequiredFieldsTargetStage] = useState<Stage | null>(null);
  const [wonLostPromptDeal, setWonLostPromptDeal] = useState<{ deal: Opportunity; type: 'won' | 'lost'; targetStage?: Stage } | null>(null);

  // Stage Creation / Editing state
  const [isAddingNewStage, setIsAddingNewStage] = useState(false);
  const [newStageName, setNewStageName] = useState('');
  const [newStageColor, setNewStageColor] = useState('#818CF8');
  const [editingStageId, setEditingStageId] = useState<string | null>(null);
  const [activeColorPickerStageId, setActiveColorPickerStageId] = useState<string | null>(null);
  const [collapsedStageIds, setCollapsedStageIds] = useState<string[]>([]);
  const [stageToDelete, setStageToDelete] = useState<Stage | null>(null);
  const [reassignmentStageId, setReassignmentStageId] = useState<string>('');
  const [dealToDelete, setDealToDelete] = useState<Opportunity | null>(null);

  // ── Data Fetching ────────────────────────────────────────────────────────────
  const { data: pipelines = [], isLoading: loadingPipelines } = useQuery<Pipeline[]>({
    queryKey: ['opportunities-pipelines'],
    queryFn: () => opportunitiesApi.listPipelines(),
  });

  // Active pipeline resolution
  const activePipeline = useMemo(() => {
    if (!pipelines.length) return null;
    if (activePipelineId) {
      const found = pipelines.find(p => p.id === activePipelineId);
      if (found) return found;
    }
    const def = pipelines.find(p => p.isDefault) || pipelines[0];
    return def;
  }, [pipelines, activePipelineId]);

  React.useEffect(() => {
    if (activePipeline && !activePipelineId) {
      setActivePipelineId(activePipeline.id);
    }
  }, [activePipeline, activePipelineId]);

  // Phase 2 Slice 4: real stages only. A pipeline with no stages shows an
  // honest empty board with Add Stage — the old DEFAULT_CUSTOMARY_STAGES
  // invented New Lead / Proposal Sent / Closed columns with fake ids that
  // drag-and-drop and create-opportunity then wrote against.
  const stages: Stage[] = activePipeline?.stages || [];

  // Set default reassignment stage whenever stageToDelete is chosen
  React.useEffect(() => {
    if (stageToDelete) {
      const fallback = stages.find(s => s.id !== stageToDelete.id);
      setReassignmentStageId(fallback?.id || '');
    }
  }, [stageToDelete, stages]);

  // Query Opportunities
  const listParams = {
    pipelineId: activePipeline?.id,
    stageId: filters.stages.length === 1 ? filters.stages[0] : undefined,
    status: filters.status,
    ownerId: filters.owners.length > 0 ? filters.owners : undefined,
    tags: filters.tags.length > 0 ? filters.tags : undefined,
    source: filters.sources.length > 0 ? filters.sources : undefined,
    minValue: filters.minValue || undefined,
    maxValue: filters.maxValue || undefined,
    createdStartDate: filters.createdStartDate,
    createdEndDate: filters.createdEndDate,
    closeStartDate: filters.closeStartDate,
    closeEndDate: filters.closeEndDate,
    search: searchQuery || undefined,
    sortBy,
    sortOrder,
    limit: oppLimit,
  };
  const { data: oppsResponse, isLoading: loadingOpps } = useQuery({
    queryKey: [
      'opportunities',
      {
        pipelineId: activePipeline?.id,
        stages: filters.stages,
        owners: filters.owners,
        tags: filters.tags,
        sources: filters.sources,
        minValue: filters.minValue,
        maxValue: filters.maxValue,
        status: filters.status,
        createdStartDate: filters.createdStartDate,
        createdEndDate: filters.createdEndDate,
        closeStartDate: filters.closeStartDate,
        closeEndDate: filters.closeEndDate,
        search: searchQuery,
        sortBy,
        sortOrder,
        oppLimit,
      }
    ],
    queryFn: () => opportunitiesApi.list(listParams),
    enabled: Boolean(activePipeline?.id),
    placeholderData: (prev) => prev,
  });

  const opportunities: Opportunity[] = oppsResponse?.opportunities || [];
  const totalCount = oppsResponse?.total || 0;
  const summary = oppsResponse?.summary || { totalValue: 0, totalCount: 0, wonCount: 0, lostCount: 0 };

  const { data: customFields = [] } = useQuery<CustomField[]>({
    queryKey: ['opportunities-custom-fields', activePipeline?.id],
    queryFn: () => opportunitiesApi.listCustomFields(activePipeline?.id),
    enabled: Boolean(activePipeline?.id),
  });

  const { data: tags = [] } = useQuery<OpportunityTag[]>({
    queryKey: ['opportunities-tags'],
    queryFn: () => opportunitiesApi.listTags(),
  });

  const { data: savedViews = [] } = useQuery<SavedView[]>({
    queryKey: ['opportunities-saved-views', activePipeline?.id],
    queryFn: () => opportunitiesApi.listSavedViews(activePipeline?.id),
    enabled: Boolean(activePipeline?.id),
  });

  // Active filters count
  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (filters.stages.length > 0) count++;
    if (filters.owners.length > 0) count++;
    if (filters.tags.length > 0) count++;
    if (filters.sources.length > 0) count++;
    if (filters.minValue || filters.maxValue) count++;
    if (filters.createdStartDate || filters.createdEndDate) count++;
    if (filters.closeStartDate || filters.closeEndDate) count++;
    if (filters.status) count++;
    return count;
  }, [filters]);

  // ── Stage Management Mutations ───────────────────────────────────────────────
  const createStageMut = useMutation({
    mutationFn: async ({ name, color }: { name: string; color: string }) => {
      if (!activePipeline) throw new Error('No active pipeline');
      return opportunitiesApi.createStage(activePipeline.id, {
        name,
        color,
        probability: Math.min(100, (stages.length + 1) * 25),
        order: stages.length,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['opportunities-pipelines'] });
      setIsAddingNewStage(false);
      setNewStageName('');
      toast('success', 'Stage created successfully');
    },
    onError: (err: any) => toast('error', 'Failed to create stage', err.message),
  });

  const updateStageMut = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<Stage> }) => opportunitiesApi.updateStage(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['opportunities-pipelines'] });
      setEditingStageId(null);
      setActiveColorPickerStageId(null);
      toast('success', 'Stage updated');
    },
    onError: (err: any) => toast('error', 'Failed to update stage', err.message),
  });

  const deleteStageMut = useMutation({
    mutationFn: async ({ id, reassignmentStageId }: { id: string; reassignmentStageId?: string }) => {
      return opportunitiesApi.deleteStage(id, reassignmentStageId);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['opportunities-pipelines'] });
      qc.invalidateQueries({ queryKey: ['opportunities'] });
      setStageToDelete(null);
      toast('success', 'Stage deleted');
    },
    onError: (err: any) => toast('error', 'Failed to delete stage', err.message),
  });

  const deleteDealMut = useMutation({
    mutationFn: (id: string) => opportunitiesApi.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['opportunities'] });
      setDealToDelete(null);
      toast('success', 'Opportunity deleted');
    },
    onError: (err: any) => toast('error', 'Failed to delete opportunity', err.message),
  });

  const [showNewPipelineModal, setShowNewPipelineModal] = useState(false);
  const [newPipelineName, setNewPipelineName] = useState('');
  const [newPipelinePreset, setNewPipelinePreset] = useState('sales');

  const createPipelineMut = useMutation({
    mutationFn: async () => {
      if (!newPipelineName.trim()) throw new Error('Pipeline name is required');
      return opportunitiesApi.createPipeline({
        name: newPipelineName.trim(),
        templatePreset: newPipelinePreset,
      });
    },
    onSuccess: (newPipeline) => {
      qc.invalidateQueries({ queryKey: ['opportunities-pipelines'] });
      setActivePipelineId(newPipeline.id);
      setShowNewPipelineModal(false);
      setNewPipelineName('');
      toast('success', `Created "${newPipeline.name}" pipeline`);
    },
    onError: (err: any) => toast('error', 'Failed to create pipeline', err.message),
  });

  const handleCreateNewStage = () => {
    if (!newStageName.trim()) return;
    createStageMut.mutate({
      name: newStageName.trim(),
      color: newStageColor || STAGE_COLOR_PALETTE[stages.length % STAGE_COLOR_PALETTE.length],
    });
  };

  // ── Drag and Drop Move Handler ───────────────────────────────────────────────
  const handleDragEnd = async (result: DropResult) => {
    const { destination, source, draggableId, type } = result;
    if (!destination) return;
    if (destination.droppableId === source.droppableId && destination.index === source.index) return;

    // ── Handle Stage Column Reordering (type="STAGE") ──
    if (type === 'STAGE') {
      if (!activePipeline) return;
      const reorderedStages = Array.from(stages);
      const [movedStage] = reorderedStages.splice(source.index, 1);
      reorderedStages.splice(destination.index, 0, movedStage);

      const updatedStagesWithOrder = reorderedStages.map((s, idx) => ({ ...s, order: idx }));

      // Optimistic update in React Query cache for instant pickup and drop feel
      qc.setQueryData<Pipeline[]>(['opportunities-pipelines'], old => {
        if (!old) return old;
        return old.map(p => {
          if (p.id === activePipeline.id) {
            return { ...p, stages: updatedStagesWithOrder };
          }
          return p;
        });
      });

      try {
        await opportunitiesApi.reorderStages(
          activePipeline.id,
          updatedStagesWithOrder.map(s => s.id)
        );
      } catch (err: any) {
        qc.invalidateQueries({ queryKey: ['opportunities-pipelines'] });
        toast('error', 'Failed to save stage order', err.message);
      }
      return;
    }

    // ── Handle Deal Movement Between / Within Stages ──
    if (destination.droppableId === source.droppableId) return;

    const targetStage = stages.find(s => s.id === destination.droppableId);
    const deal = opportunities.find(d => d.id === draggableId);
    if (!targetStage || !deal) return;

    // Check if moving to Won or Lost stage
    if (targetStage.isWon) {
      setWonLostPromptDeal({ deal, type: 'won', targetStage });
      return;
    }
    if (targetStage.isLost) {
      setWonLostPromptDeal({ deal, type: 'lost', targetStage });
      return;
    }

    // Check required fields for the destination stage
    const reqFields = parseJsonSafe<string[]>(targetStage.requiredFieldsJson, []);
    if (reqFields.length > 0) {
      const missing: string[] = [];
      const customObj = deal.customFields || {};
      for (const rf of reqFields) {
        if (rf === 'contactId' && !deal.contactId) missing.push('Contact');
        else if (rf === 'amount' && !deal.amount) missing.push('Value');
        else if (rf === 'closeDate' && !deal.closeDate) missing.push('Close Date');
        else if (rf === 'source' && !deal.source) missing.push('Source');
        else if (rf.startsWith('cf_')) {
          const k = rf.replace('cf_', '');
          if (!customObj[k]) missing.push(k);
        }
      }
      if (missing.length > 0) {
        setRequiredFieldsDeal(deal);
        setRequiredFieldsTargetStage(targetStage);
        return;
      }
    }

    // 1. Optimistically update React Query cache immediately for buttery smooth drop
    qc.setQueriesData({ queryKey: ['opportunities'] }, (oldData: any) => {
      if (!oldData) return oldData;
      if (Array.isArray(oldData)) {
        return oldData.map(d => d.id === deal.id ? { ...d, pipelineStageId: targetStage.id } : d);
      }
      if (oldData.opportunities && Array.isArray(oldData.opportunities)) {
        return {
          ...oldData,
          opportunities: oldData.opportunities.map((d: Opportunity) =>
            d.id === deal.id ? { ...d, pipelineStageId: targetStage.id } : d
          )
        };
      }
      return oldData;
    });

    // 2. Execute move in backend
    try {
      await opportunitiesApi.update(deal.id, { pipelineStageId: targetStage.id });
      qc.invalidateQueries({ queryKey: ['opportunities'] });
    } catch (e: any) {
      qc.invalidateQueries({ queryKey: ['opportunities'] });
      toast('error', 'Failed to move opportunity', e.message);
    }
  };

  // ── Bulk Actions ─────────────────────────────────────────────────────────────
  const handleBulkAction = async (action: string, payload?: any) => {
    if (selectedIds.length === 0) return;
    const requested = selectedIds.length;
    try {
      const res = await opportunitiesApi.bulk(action, selectedIds, payload);
      if (action === 'export' && typeof res.csv === 'string') {
        const blob = new Blob([res.csv], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `opportunities-selected.csv`;
        a.click();
        URL.revokeObjectURL(url);
      }
      const affected = typeof res.affected === 'number' ? res.affected : requested;
      const failed = Array.isArray(res.failedIds) ? res.failedIds.length : requested - affected;
      setSelectedIds([]);
      qc.invalidateQueries({ queryKey: ['opportunities'] });
      if (failed > 0) {
        toast('warning', `Bulk action partially completed`, `${affected} of ${requested} opportunities updated; ${failed} failed.`);
      } else {
        toast('success', 'Bulk action completed', `${affected} of ${requested} opportunities updated.`);
      }
    } catch (e: any) {
      toast('error', 'Bulk action failed', e.message);
    }
  };

  const handleExportAll = async () => {
    try {
      const csv = await opportunitiesApi.export({ pipelineId: activePipeline?.id });
      const blob = new Blob([csv], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${activePipeline?.name || 'opportunities'}.csv`;
      a.click();
      toast('success', 'Export completed');
    } catch (e: any) {
      toast('error', 'Export failed', e.message);
    }
  };

  const toggleSelectRow = (id: string) => {
    setSelectedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const toggleSelectStageGroup = (stageDeals: Opportunity[]) => {
    const stageDealIds = stageDeals.map(d => d.id);
    const allSelected = stageDealIds.every(id => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds(prev => prev.filter(id => !stageDealIds.includes(id)));
    } else {
      setSelectedIds(prev => Array.from(new Set([...prev, ...stageDealIds])));
    }
  };

  // Group deals by stage for Kanban and Grouped List
  const dealsByStage = useMemo(() => {
    const map: Record<string, Opportunity[]> = {};
    for (const s of stages) map[s.id] = [];
    for (const opp of opportunities) {
      const sId = opp.pipelineStageId || (stages[0]?.id);
      if (!map[sId]) map[sId] = [];
      map[sId].push(opp);
    }
    return map;
  }, [stages, opportunities]);

  // Infinite scroll (list): sentinel grows the limit as you scroll.
  React.useEffect(() => {
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && opportunities.length < totalCount) {
          setOppLimit((l) => (l < 500 ? Math.min(500, l + 100) : l));
        }
      },
      { rootMargin: '400px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [viewMode, opportunities.length, totalCount]);

  // Board columns need the full set for stage totals/drag, so the board
  // pages the limit up automatically (same 500 cap as the old Load more).
  React.useEffect(() => {
    if (viewMode === 'board' && !loadingOpps && opportunities.length < totalCount && oppLimit < 500) {
      setOppLimit((l) => Math.min(500, Math.max(l + 100, opportunities.length + 100)));
    }
  }, [viewMode, loadingOpps, opportunities.length, totalCount, oppLimit]);

  // Select-all covers every matching opportunity (up to the 500 cap),
  // not only the rows loaded so far.
  const selectAllMatching = async () => {
    if (totalCount === 0 || selectingAll) return;
    setSelectingAll(true);
    try {
      const res = await opportunitiesApi.list({ ...listParams, limit: 500 });
      const ids = (res.opportunities || []).map((o) => o.id);
      setSelectedIds(ids);
      if (totalCount > ids.length) {
        toast('warning', 'Selection capped', `Selected the first ${ids.length.toLocaleString()} of ${totalCount.toLocaleString()} matching opportunities.`);
      }
    } catch (e: any) {
      toast('error', 'Could not select all', e.message);
    } finally {
      setSelectingAll(false);
    }
  };

  const sortOptions = [
    { id: 'value_desc', label: 'Value (High to Low)', field: 'amount', order: 'desc' as const },
    { id: 'value_asc', label: 'Value (Low to High)', field: 'amount', order: 'asc' as const },
    { id: 'created_desc', label: 'Created Date (Newest)', field: 'createdAt', order: 'desc' as const },
    { id: 'created_asc', label: 'Created Date (Oldest)', field: 'createdAt', order: 'asc' as const },
    { id: 'title_asc', label: 'Title (A-Z)', field: 'title', order: 'asc' as const },
    { id: 'title_desc', label: 'Title (Z-A)', field: 'title', order: 'desc' as const },
  ];

  const menuGroups: MenuGroup[] = [
    {
      label: 'View',
      items: [
        ...pipelines.map((pl) => ({
          id: `pipeline-${pl.id}`,
          label: pl.name,
          hint: pl.isDefault ? 'Default' : undefined,
          checked: activePipeline?.id === pl.id,
          onSelect: () => {
            setActivePipelineId(pl.id);
            setSelectedIds([]);
          },
        })),
        {
          id: 'saved-views',
          label: 'Saved Views',
          icon: <Bookmark className="w-4 h-4" aria-hidden />,
          onSelect: () => setShowSavedViewsModal(true),
        },
        {
          id: 'customize-cards',
          label: 'Customize Cards',
          icon: <LayoutGrid className="w-4 h-4" aria-hidden />,
          onSelect: () => setShowCustomizeCardModal(true),
        },
      ],
    },
    {
      label: 'Filter and sort',
      items: [
        {
          id: 'filters',
          label: 'Filters',
          icon: <Filter className="w-4 h-4" aria-hidden />,
          hint: activeFiltersCount > 0 ? `${activeFiltersCount} on` : undefined,
          onSelect: () => setShowFilterDrawer(true),
        },
        ...(activeFiltersCount > 0
          ? [{
              id: 'clear-filters',
              label: 'Clear filters',
              onSelect: () => setFilters({ stages: [], owners: [], tags: [], sources: [], customFields: {} }),
            }]
          : []),
        ...sortOptions.map((opt) => ({
          id: `sort-${opt.id}`,
          label: opt.label,
          icon: <ArrowUpDown className="w-4 h-4" aria-hidden />,
          checked: sortBy === opt.field && sortOrder === opt.order,
          onSelect: () => {
            setSortBy(opt.field);
            setSortOrder(opt.order);
          },
        })),
      ],
    },
    {
      label: 'Data',
      items: [
        {
          id: 'import',
          label: 'Import',
          icon: <Upload className="w-4 h-4" aria-hidden />,
          onSelect: () => setShowImportModal(true),
        },
        {
          id: 'export',
          label: 'Export',
          icon: <Download className="w-4 h-4" aria-hidden />,
          disabled: totalCount === 0,
          onSelect: handleExportAll,
        },
      ],
    },
    {
      label: 'Setup',
      items: [
        {
          id: 'add-stage',
          label: 'Add stage',
          icon: <Plus className="w-4 h-4" aria-hidden />,
          onSelect: () => {
            setViewMode('board');
            setIsAddingNewStage(true);
          },
        },
        {
          id: 'new-pipeline',
          label: 'New pipeline',
          icon: <Plus className="w-4 h-4" aria-hidden />,
          onSelect: () => setShowNewPipelineModal(true),
        },
        {
          id: 'manage-pipelines',
          label: 'Manage Pipelines',
          icon: <Sliders className="w-4 h-4" aria-hidden />,
          onSelect: () => navigate('/crm/opportunities/settings/pipelines'),
        },
        {
          id: 'manage-fields',
          label: 'Manage Custom Fields',
          icon: <Layers className="w-4 h-4" aria-hidden />,
          onSelect: () => navigate('/crm/opportunities/settings/fields'),
        },
        {
          id: 'manage-tags',
          label: 'Manage Tags',
          icon: <TagIcon className="w-4 h-4" aria-hidden />,
          onSelect: () => navigate('/crm/opportunities/settings/tags'),
        },
      ],
    },
  ];

  return (
    <PageFrame
      tabs={[
        { id: 'board', label: 'Board' },
        { id: 'list', label: 'List' },
      ]}
      activeTab={viewMode}
      onTabChange={(id) => setViewMode(id === 'list' ? 'list' : 'board')}
      count={`${totalCount.toLocaleString()} opportunit${totalCount === 1 ? 'y' : 'ies'}`}
      totals={`$${(summary?.totalValue || 0).toLocaleString()} total value`}
      search={
        <SearchInput
          value={searchQuery}
          onChange={setSearchQuery}
          placeholder="Search"
          ariaLabel="Search Opportunities"
          className="w-[96px] sm:w-[220px]"
        />
      }
      mainAction={
        <Button
          variant="primary"
          icon={<Plus className="w-4 h-4" aria-hidden />}
          onClick={() => {
            setCreateStageTargetId(undefined);
            setShowCreateModal(true);
          }}
        >
          <span className="hidden sm:inline">New Opportunity</span>
          <span className="sm:hidden">New</span>
        </Button>
      }
      menuGroups={menuGroups}
      banner={
        selectedIds.length > 0 ? (
          <div className="shrink-0 flex flex-wrap items-center gap-2 px-3 sm:px-4 py-2 bg-[var(--sidebar-bg)] border-b border-[var(--border)] text-body text-[var(--text-main)]">
            <span className="font-semibold tabular-nums">{selectedIds.length.toLocaleString()} selected</span>
            {selectedIds.length < totalCount && (
              <Button variant="quiet" loading={selectingAll} onClick={selectAllMatching}>
                Select all {totalCount.toLocaleString()} matching
              </Button>
            )}
            <SelectField
              aria-label="Change stage for selected opportunities"
              value=""
              onChange={(e) => {
                if (e.target.value) handleBulkAction('change_stage', { stageId: e.target.value });
              }}
              className="w-[180px]"
            >
              <option value="" disabled>Change Stage...</option>
              {stages.map((st) => (
                <option key={st.id} value={st.id}>{st.name}</option>
              ))}
            </SelectField>
            <Button
              variant="secondary"
              icon={<Download className="w-4 h-4" aria-hidden />}
              onClick={() => handleBulkAction('export')}
            >
              Export Selected
            </Button>
            <Button
              variant="danger"
              icon={<Trash2 className="w-4 h-4" aria-hidden />}
              onClick={() => handleBulkAction('delete')}
            >
              Delete Selected
            </Button>
            <Button variant="quiet" onClick={() => setSelectedIds([])}>
              Clear
            </Button>
          </div>
        ) : undefined
      }
    >
      {/* ── Main View Container ──────────────────────────────────────────────── */}
      <div className="flex-1 overflow-hidden flex flex-col relative">
        {loadingOpps || loadingPipelines ? (
          <LoadingState label="Loading opportunities…" />
        ) : viewMode === 'board' ? (
          /* ── Board (Kanban) View with Add Stage on Right ─────────────────────── */
          <div className="flex-1 overflow-x-auto overflow-y-hidden p-4">
            <DragDropContext onDragEnd={handleDragEnd}>
              <Droppable droppableId="board-all-stages" direction="horizontal" type="STAGE">
                {(stageDroppableProvided) => (
                  <div
                    ref={stageDroppableProvided.innerRef}
                    {...stageDroppableProvided.droppableProps}
                    className="flex gap-4 h-full items-start min-w-max pb-2"
                  >
                    {stages.map((stage, stageIndex) => {
                      const stageDeals = dealsByStage[stage.id] || [];
                      const stageTotalVal = stageDeals.reduce((s, d) => s + (d.amount || 0), 0);

                      return (
                        <Draggable key={stage.id} draggableId={stage.id} index={stageIndex}>
                          {(stageDraggableProvided, stageSnapshot) => {
                            const { style: stageStyle, ...stageDraggablePropsWithoutStyle } = stageDraggableProvided.draggableProps;
                            return (
                              <div
                                ref={stageDraggableProvided.innerRef}
                                {...stageDraggablePropsWithoutStyle}
                                style={stageStyle as React.CSSProperties}
                                className={`w-80 h-full flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] overflow-hidden shrink-0 select-none ${
                                  stageSnapshot.isDragging
                                    ? 'ring-2 ring-[var(--text-muted)] shadow-[var(--shadow-luxury)] z-50'
                                    : ''
                                }`}
                              >
                                {/* Column Header (Stage Drag Handle) */}
                                <div
                                  {...stageDraggableProvided.dragHandleProps}
                                  className="px-3 py-2.5 bg-[var(--sidebar-bg)] flex items-center justify-between shrink-0 cursor-grab active:cursor-grabbing"
                                >
                                  <div className="flex items-center gap-2 min-w-0 flex-1">
                                    <GripVertical className="w-3.5 h-3.5 text-[var(--sidebar-text-muted)] shrink-0" aria-hidden />
                                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: stage.color }} />
                                    {editingStageId === stage.id ? (
                                      <input
                                        autoFocus
                                        defaultValue={stage.name}
                                        onClick={e => e.stopPropagation()}
                                        onBlur={e => {
                                          if (e.target.value.trim() && e.target.value !== stage.name) {
                                            updateStageMut.mutate({ id: stage.id, data: { name: e.target.value.trim() } });
                                          }
                                          setEditingStageId(null);
                                        }}
                                        onKeyDown={e => {
                                          if (e.key === 'Enter') {
                                            if (e.currentTarget.value.trim() && e.currentTarget.value !== stage.name) {
                                              updateStageMut.mutate({ id: stage.id, data: { name: e.currentTarget.value.trim() } });
                                            }
                                            setEditingStageId(null);
                                          } else if (e.key === 'Escape') {
                                            setEditingStageId(null);
                                          }
                                        }}
                                        className="text-body font-semibold bg-[var(--bg)] border border-[var(--primary)] rounded-[var(--radius-control)] px-1 py-0.5 focus:outline-none w-28 text-[var(--text-main)]"
                                      />
                                    ) : (
                                      <h3
                                        onClick={e => {
                                          e.stopPropagation();
                                          setEditingStageId(stage.id);
                                        }}
                                        className="text-body font-semibold text-[var(--sidebar-text-main)] truncate cursor-pointer"
                                        title="Click to rename stage"
                                      >
                                        {stage.name}
                                      </h3>
                                    )}
                                    <span className="text-caption text-[var(--sidebar-text-muted)] tabular-nums">
                                      {stageDeals.length}
                                    </span>
                                  </div>

                                  <div className="flex items-center gap-1.5 shrink-0" onClick={e => e.stopPropagation()}>
                                    <span className="text-body font-semibold text-[var(--sidebar-text-main)] tabular-nums mr-0.5">
                                      ${stageTotalVal.toLocaleString()}
                                    </span>
                                    <button
                                      onClick={() => {
                                        setCreateStageTargetId(stage.id);
                                        setShowCreateModal(true);
                                      }}
                                      className="p-1 rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] transition-colors cursor-pointer"
                                      aria-label={`Add opportunity to ${stage.name}`}
                                      title={`Add opportunity to ${stage.name}`}
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                    </button>
                                    {stages.length > 1 && (
                                      <button
                                        type="button"
                                        onMouseDown={e => e.stopPropagation()}
                                        onClick={e => {
                                          e.stopPropagation();
                                          e.preventDefault();
                                          setStageToDelete(stage);
                                        }}
                                        className="p-1 rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] transition-colors cursor-pointer"
                                        aria-label={`Remove stage "${stage.name}"`}
                                        title={`Remove stage "${stage.name}"`}
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </div>

                                {/* Column Droppable Body for Opportunities */}
                                <Droppable droppableId={stage.id} type="DEAL">
                                  {(provided, snapshot) => (
                                    <div
                                      ref={provided.innerRef}
                                      {...provided.droppableProps}
                                      className={`flex-1 overflow-y-auto p-3 space-y-2.5 transition-colors ${
                                        snapshot.isDraggingOver ? 'bg-[var(--ds-selected)]' : ''
                                      }`}
                                    >
                                      {stageDeals.length === 0 ? (
                                        <div className="h-32 border border-dashed border-[var(--border)] rounded-[var(--radius-panel)] flex flex-col items-center justify-center gap-2 text-center p-4">
                                          <span className="text-caption text-[var(--text-muted)]">No opportunities in this stage</span>
                                          <Button
                                            variant="secondary"
                                            onClick={() => {
                                              setCreateStageTargetId(stage.id);
                                              setShowCreateModal(true);
                                            }}
                                          >
                                            Quick Add
                                          </Button>
                                        </div>
                                      ) : (
                                        stageDeals.map((deal, index) => (
                                          <KanbanCard
                                            key={deal.id}
                                            deal={deal}
                                            index={index}
                                            stage={stage}
                                            staleThresholdDays={activePipeline?.staleThresholdDays || 14}
                                            cardConfig={cardConfig}
                                            customFields={customFields}
                                            onNavigate={() => navigate(`/crm/opportunities/${deal.id}`)}
                                            onDelete={() => setDealToDelete(deal)}
                                            onMarkWon={() => setWonLostPromptDeal({ deal, type: 'won' })}
                                            onMarkLost={() => setWonLostPromptDeal({ deal, type: 'lost' })}
                                          />
                                        ))
                                      )}
                                      {provided.placeholder}
                                    </div>
                                  )}
                                </Droppable>
                              </div>
                            );
                          }}
                        </Draggable>
                      );
                    })}
                    {stageDroppableProvided.placeholder}

                {/* ── Add Stage Column (Same size as other columns) ─────────────── */}
                <div className="w-80 h-full shrink-0 flex flex-col bg-[var(--surface)] border border-dashed border-[var(--border)] rounded-[var(--radius-panel)] overflow-hidden">
                  {isAddingNewStage ? (
                    <div className="flex flex-col h-full bg-[var(--surface)]">
                      {/* Column Header */}
                      <div className="px-3 py-2.5 bg-[var(--sidebar-bg)] flex items-center justify-between shrink-0">
                        <div className="flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: newStageColor }} />
                          <h3 className="text-body font-semibold text-[var(--sidebar-text-main)]">New Stage</h3>
                        </div>
                        <button
                          onClick={() => {
                            setIsAddingNewStage(false);
                            setNewStageName('');
                          }}
                          className="p-1 rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] transition-colors cursor-pointer"
                          aria-label="Cancel adding stage"
                        >
                          <X className="w-4 h-4" aria-hidden />
                        </button>
                      </div>

                      {/* Column Body */}
                      <div className="p-4 flex-1 flex flex-col justify-between overflow-y-auto">
                        <div className="space-y-4">
                          <div>
                            <label className="text-caption font-semibold text-[var(--text-muted)] uppercase tracking-[0.06em] block mb-1.5">
                              Stage Name
                            </label>
                            <input
                              type="text"
                              placeholder="e.g. Under Review, Qualified..."
                              value={newStageName}
                              onChange={e => setNewStageName(e.target.value)}
                              onKeyDown={e => {
                                if (e.key === 'Enter' && newStageName.trim()) handleCreateNewStage();
                                if (e.key === 'Escape') setIsAddingNewStage(false);
                              }}
                              autoFocus
                              className="w-full h-[var(--ds-control-h)] px-3 bg-[var(--bg)] border border-[var(--border)] rounded-[var(--radius-control)] text-body text-[var(--text-main)] focus:outline-none focus:border-[var(--primary)]"
                            />
                          </div>

                          <div>
                            <label className="text-caption font-semibold text-[var(--text-muted)] uppercase tracking-[0.06em] block mb-1.5">
                              Stage Color
                            </label>
                            <div className="grid grid-cols-7 gap-2 p-2.5 rounded-[var(--radius-panel)] border border-[var(--border)]">
                              {STAGE_COLOR_PALETTE.map(c => (
                                <button
                                  key={c}
                                  type="button"
                                  onClick={() => setNewStageColor(c)}
                                  className={`w-6 h-6 rounded-full transition-transform mx-auto ${
                                    newStageColor === c ? 'scale-125 ring-2 ring-[var(--text-main)]' : 'hover:scale-110'
                                  }`}
                                  style={{ backgroundColor: c }}
                                />
                              ))}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-4 border-t border-[var(--border)]">
                          <Button
                            variant="secondary"
                            onClick={() => {
                              setIsAddingNewStage(false);
                              setNewStageName('');
                            }}
                          >
                            Cancel
                          </Button>
                          <Button
                            variant="primary"
                            icon={<Plus className="w-4 h-4" aria-hidden />}
                            onClick={handleCreateNewStage}
                            disabled={!newStageName.trim()}
                            loading={createStageMut.isPending}
                          >
                            Create Stage
                          </Button>
                        </div>
                      </div>
                    </div>
                  ) : (
                      <button
                        type="button"
                        onClick={() => setIsAddingNewStage(true)}
                        className="w-full h-full flex flex-col items-center justify-center gap-3 p-6 group cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--ds-focus-ring)]"
                      >
                        <div className="w-12 h-12 rounded-[var(--radius-panel)] bg-[var(--ds-button-bg)] group-hover:bg-[var(--ds-button-hover)] text-[var(--ds-button-text)] flex items-center justify-center transition-colors">
                          <Plus className="w-6 h-6" aria-hidden />
                        </div>
                        <div className="text-center">
                          <span className="text-body-lg font-semibold block text-[var(--text-main)]">Add Stage</span>
                          <span className="text-caption text-[var(--text-muted)] mt-0.5 block">Create a new pipeline column</span>
                        </div>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </Droppable>
          </DragDropContext>
        </div>
      ) : (
          /* ── Grouped-by-stage List View ────────── */
          <div className="flex-1 overflow-y-auto p-4">
            <DragDropContext onDragEnd={handleDragEnd}>
              <div className="space-y-6 w-full pb-8">
                {stages.map(stage => {
                  const stageDeals = dealsByStage[stage.id] || [];
                  const stageTotal = stageDeals.reduce((sum, d) => sum + (d.amount || 0), 0);
                  const isCollapsed = collapsedStageIds.includes(stage.id);

                  return (
                    <div key={stage.id} className="flex flex-col space-y-2.5">
                      {/* Stage Group Header */}
                      <div className="flex items-center justify-between px-1">
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() =>
                              setCollapsedStageIds(prev =>
                                prev.includes(stage.id)
                                  ? prev.filter(id => id !== stage.id)
                                  : [...prev, stage.id]
                              )
                            }
                            className="p-1 rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] transition-colors cursor-pointer"
                            aria-label={isCollapsed ? `Expand ${stage.name}` : `Collapse ${stage.name}`}
                          >
                            {isCollapsed ? (
                              <ChevronRight className="w-4 h-4" />
                            ) : (
                              <ChevronDown className="w-4 h-4" />
                            )}
                          </button>

                          {/* Stage Title in Stage Color with Inline Rename */}
                          {editingStageId === stage.id ? (
                            <input
                              autoFocus
                              defaultValue={stage.name}
                              onBlur={e => {
                                if (e.target.value.trim() && e.target.value !== stage.name) {
                                  updateStageMut.mutate({
                                    id: stage.id,
                                    data: { name: e.target.value.trim() },
                                  });
                                }
                                setEditingStageId(null);
                              }}
                              onKeyDown={e => {
                                if (e.key === 'Enter') {
                                  if (e.currentTarget.value.trim() && e.currentTarget.value !== stage.name) {
                                    updateStageMut.mutate({
                                      id: stage.id,
                                      data: { name: e.currentTarget.value.trim() },
                                    });
                                  }
                                  setEditingStageId(null);
                                } else if (e.key === 'Escape') {
                                  setEditingStageId(null);
                                }
                              }}
                              className="text-body-lg font-semibold bg-[var(--bg)] border border-[var(--primary)] rounded-[var(--radius-control)] px-2 py-0.5 focus:outline-none text-[var(--text-main)]"
                            />
                          ) : (
                            <h3
                              onClick={() => setEditingStageId(stage.id)}
                              className="text-body-lg font-semibold text-[var(--text-main)] cursor-pointer flex items-center gap-2"
                              title="Click to rename stage"
                            >
                              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: stage.color }} />
                              <span>{stage.name}</span>
                              <Edit2 className="w-3.5 h-3.5 text-[var(--text-muted)]" aria-hidden />
                            </h3>
                          )}

                          {/* Deals Count Badge */}
                          <span className="text-caption text-[var(--text-muted)] tabular-nums">
                            {stageDeals.length} opportunit{stageDeals.length === 1 ? 'y' : 'ies'}
                          </span>

                          {/* Stage Color Swatch Button */}
                          <div className="relative">
                            <button
                              type="button"
                              onClick={() =>
                                setActiveColorPickerStageId(
                                  activeColorPickerStageId === stage.id ? null : stage.id
                                )
                              }
                              className="w-3.5 h-3.5 rounded-full border border-[var(--border)] cursor-pointer hover:scale-125 transition-transform"
                              style={{ backgroundColor: stage.color }}
                              title="Change stage color"
                            />

                            {/* Color Popover */}
                            <AnimatePresence>
                              {activeColorPickerStageId === stage.id && (
                                <>
                                  <div
                                    className="fixed inset-0 z-40"
                                    onClick={() => setActiveColorPickerStageId(null)}
                                  />
                                  <motion.div
                                    initial={{ opacity: 0, scale: 0.95, y: 5 }}
                                    animate={{ opacity: 1, scale: 1, y: 0 }}
                                    exit={{ opacity: 0, scale: 0.95 }}
                                    className="absolute left-0 top-full mt-2 bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-luxury)] rounded-[var(--radius-panel)] p-3 z-50 w-[210px]"
                                  >
                                    <div className="text-caption font-semibold text-[var(--text-muted)] uppercase tracking-[0.06em] mb-2">
                                      Stage Color
                                    </div>
                                    <div className="grid grid-cols-5 gap-2">
                                      {STAGE_COLOR_PALETTE.map(color => (
                                        <button
                                          key={color}
                                          type="button"
                                          onClick={() => {
                                            updateStageMut.mutate({ id: stage.id, data: { color } });
                                          }}
                                          className="w-6 h-6 rounded-full cursor-pointer hover:scale-110 transition-transform border border-[var(--border)]"
                                          style={{ backgroundColor: color }}
                                        />
                                      ))}
                                    </div>
                                  </motion.div>
                                </>
                              )}
                            </AnimatePresence>
                          </div>
                        </div>

                        {/* Stage Actions */}
                        <div className="flex items-center gap-2">
                          <Button
                            variant="secondary"
                            icon={<Plus className="w-4 h-4" aria-hidden />}
                            onClick={() => {
                              setCreateStageTargetId(stage.id);
                              setShowCreateModal(true);
                            }}
                          >
                            Add Deal
                          </Button>

                          {stages.length > 1 && (
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                setStageToDelete(stage);
                              }}
                              className="p-1 rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] transition-colors cursor-pointer"
                              aria-label={`Delete stage "${stage.name}"`}
                              title={`Delete stage "${stage.name}"`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Stage table: sidebar header strip, no line under headers */}
                      {!isCollapsed && (
                        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] overflow-hidden">
                          <table className="w-full text-left border-collapse text-body">
                            <thead className="bg-[var(--sidebar-bg)] text-caption font-semibold text-[var(--sidebar-text-muted)] uppercase tracking-[0.06em]">
                              <tr>
                                <th className="py-2.5 px-3 w-8 text-center relative">
                                  <div
                                    className="w-[4px] absolute left-0 top-0 bottom-0"
                                    style={{ backgroundColor: stage.color }}
                                  />
                                </th>
                                <th className="py-2.5 px-3 w-10 text-center">
                                  <span className="flex justify-center">
                                    <Checkbox
                                      checked={
                                        stageDeals.length > 0 &&
                                        stageDeals.every(d => selectedIds.includes(d.id))
                                      }
                                      indeterminate={
                                        stageDeals.some(d => selectedIds.includes(d.id)) &&
                                        !stageDeals.every(d => selectedIds.includes(d.id))
                                      }
                                      onChange={() => toggleSelectStageGroup(stageDeals)}
                                      ariaLabel={`Select all opportunities in ${stage.name}`}
                                    />
                                  </span>
                                </th>
                                <th className="py-2.5 px-4 font-semibold min-w-[200px]">Opportunity</th>
                                <th className="py-2.5 px-4 font-semibold text-center min-w-[130px]">Stage</th>
                                <th className="py-2.5 px-4 font-semibold text-center min-w-[100px]">Owner</th>
                                <th className="py-2.5 px-4 font-semibold text-center min-w-[110px]">Opportunity Value</th>
                                <th className="py-2.5 px-4 font-semibold min-w-[140px]">Contacts</th>
                                <th className="py-2.5 px-4 font-semibold min-w-[140px]">Companies</th>
                                <th className="py-2.5 px-3 text-right w-12"></th>
                              </tr>
                            </thead>

                            <Droppable droppableId={stage.id} type="DEAL">
                              {(provided, snapshot) => (
                                <tbody
                                  ref={provided.innerRef}
                                  {...provided.droppableProps}
                                  className={`transition-colors ${
                                    snapshot.isDraggingOver ? 'bg-[var(--ds-selected)]' : ''
                                  }`}
                                >
                                  {stageDeals.map((deal, index) => {
                                    const isSelected = selectedIds.includes(deal.id);
                                    return (
                                      <Draggable key={deal.id} draggableId={deal.id} index={index}>
                                        {(drag, dragSnapshot) => {
                                          const { style, ...draggablePropsWithoutStyle } = drag.draggableProps;
                                          return (
                                            <tr
                                              ref={drag.innerRef}
                                              {...draggablePropsWithoutStyle}
                                              style={style as React.CSSProperties}
                                              onClick={() => navigate(`/crm/opportunities/${deal.id}`)}
                                              className={`group/row cursor-pointer select-none transition-colors border-b border-[color-mix(in_srgb,var(--border)_55%,transparent)] ${
                                                dragSnapshot.isDragging
                                                  ? 'bg-[var(--surface)] shadow-[var(--shadow-luxury)] ring-2 ring-[var(--text-muted)] z-50'
                                                  : isSelected
                                                  ? 'bg-[var(--ds-selected)]'
                                                  : 'hover:bg-[var(--surface-hover)]'
                                              }`}
                                            >
                                              {/* Left Stage Color Strip + Drag Handle */}
                                              <td
                                                className="py-2.5 px-3 text-center relative"
                                                onClick={e => e.stopPropagation()}
                                              >
                                                <div
                                                  className="w-[4px] absolute left-0 top-0 bottom-0"
                                                  style={{ backgroundColor: stage.color }}
                                                />
                                                <div
                                                  {...drag.dragHandleProps}
                                                  className="flex items-center justify-center cursor-grab active:cursor-grabbing opacity-0 group-hover/row:opacity-70 hover:opacity-100 p-0.5"
                                                >
                                                  <GripVertical className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                                                </div>
                                              </td>

                                              {/* Checkbox */}
                                              <td className="py-2.5 px-3 text-center" onClick={e => e.stopPropagation()}>
                                                <span className="flex justify-center">
                                                  <Checkbox
                                                    checked={isSelected}
                                                    onChange={() => toggleSelectRow(deal.id)}
                                                    ariaLabel={`Select ${deal.title}`}
                                                  />
                                                </span>
                                              </td>

                                              {/* Opportunity Title */}
                                              <td className="py-2.5 px-4 font-medium text-[var(--text-main)]">
                                                <div className="flex items-center gap-2">
                                                  <span className="text-body">
                                                    {deal.title}
                                                  </span>
                                                </div>
                                              </td>

                                              {/* Stage Pill (translucent stage color) */}
                                              <td className="py-2.5 px-4 text-center" onClick={e => e.stopPropagation()}>
                                                <div
                                                  style={{ backgroundColor: `color-mix(in srgb, ${stage.color} 34%, transparent)` }}
                                                  className="text-[var(--text-main)] text-caption font-medium py-1 px-2.5 rounded-full text-center inline-block min-w-[100px] cursor-default"
                                                >
                                                  {stage.name}
                                                </div>
                                              </td>

                                              {/* Owner Avatar */}
                                              <td className="py-2.5 px-4 text-center" onClick={e => e.stopPropagation()}>
                                                <div className="inline-flex items-center justify-center">
                                                  <div className="w-7 h-7 rounded-full bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] text-caption font-semibold flex items-center justify-center" title={deal.ownerId || 'Unassigned'}>
                                                    {deal.ownerId ? deal.ownerId[0].toUpperCase() : <User className="w-3.5 h-3.5 text-[var(--text-muted)]" />}
                                                  </div>
                                                </div>
                                              </td>

                                              {/* Opportunity Value */}
                                              <td className="py-2.5 px-4 text-center font-semibold tabular-nums text-[var(--text-main)] text-body">
                                                ${deal.amount.toLocaleString()}
                                              </td>

                                              {/* Contacts Pill */}
                                              <td className="py-2.5 px-4 text-caption" onClick={e => e.stopPropagation()}>
                                                {deal.contact ? (
                                                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--ds-selected)] text-[var(--text-main)] font-medium">
                                                    <User className="w-3.5 h-3.5 text-[var(--text-muted)]" aria-hidden />
                                                    <span>{deal.contact.firstName} {deal.contact.lastName || ''}</span>
                                                  </div>
                                                ) : (
                                                  <span className="text-[var(--text-muted)]">—</span>
                                                )}
                                              </td>

                                              {/* Company Pill */}
                                              <td className="py-2.5 px-4 text-caption" onClick={e => e.stopPropagation()}>
                                                {deal.company ? (
                                                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--ds-selected)] text-[var(--text-main)] font-medium">
                                                    <Building2 className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                                                    <span>{deal.company.name}</span>
                                                  </div>
                                                ) : deal.source ? (
                                                  <span className="text-[var(--text-muted)]">{deal.source}</span>
                                                ) : (
                                                  <span className="text-[var(--text-muted)]">—</span>
                                                )}
                                              </td>

                                              {/* Row Action Arrow */}
                                              <td className="py-2.5 px-3 text-right" onClick={e => e.stopPropagation()}>
                                                <button
                                                  onClick={() => navigate(`/crm/opportunities/${deal.id}`)}
                                                  className="p-1 rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] transition-colors cursor-pointer opacity-0 group-hover/row:opacity-100"
                                                  aria-label={`Open ${deal.title}`}
                                                >
                                                  <ArrowRight className="w-4 h-4" />
                                                </button>
                                              </td>
                                            </tr>
                                          );
                                        }}
                                      </Draggable>
                                    );
                                  })}
                                  {provided.placeholder}

                                  {/* Inline + Add Opportunity Row */}
                                  <tr
                                    onClick={() => {
                                      setCreateStageTargetId(stage.id);
                                      setShowCreateModal(true);
                                    }}
                                    className="hover:bg-[var(--surface-hover)] cursor-pointer text-caption font-medium text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
                                  >
                                    <td className="py-2.5 px-3 text-center relative">
                                      <div
                                        className="w-[4px] absolute left-0 top-0 bottom-0 opacity-40"
                                        style={{ backgroundColor: stage.color }}
                                      />
                                    </td>
                                    <td className="py-2.5 px-3"></td>
                                    <td colSpan={7} className="py-2.5 px-4">
                                      <div className="flex items-center gap-2">
                                        <Plus className="w-3.5 h-3.5" aria-hidden />
                                        <span className="font-medium">Add deal</span>
                                      </div>
                                    </td>
                                  </tr>
                                </tbody>
                              )}
                            </Droppable>
                          </table>

                          {/* Group Summary Footer Row */}
                          <div className="bg-[var(--sidebar-bg)] px-4 py-2.5 flex items-center justify-between text-caption">
                            <div className="flex items-center gap-3">
                              <div
                                className="h-2 w-28 rounded-full"
                                style={{ backgroundColor: stage.color }}
                              />
                              <span className="text-[var(--sidebar-text-muted)] font-medium">
                                {stageDeals.length} opportunity{stageDeals.length === 1 ? '' : 'ies'}
                              </span>
                            </div>

                            <div className="flex items-center gap-6">
                              <div className="text-right">
                                <div className="text-body font-semibold tabular-nums text-[var(--sidebar-text-main)]">
                                  ${stageTotal.toLocaleString()}
                                </div>
                                <div className="text-caption text-[var(--sidebar-text-muted)] uppercase font-semibold tracking-[0.06em]">
                                  sum
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* Bottom Add Stage Button in List View */}
                <div className="pt-2 flex items-center justify-center">
                  <Button
                    variant="secondary"
                    icon={<Plus className="w-4 h-4" aria-hidden />}
                    onClick={() => {
                      setViewMode('board');
                      setIsAddingNewStage(true);
                    }}
                  >
                    Add New Stage
                  </Button>
                </div>
                <div ref={sentinelRef} className="py-3 text-center text-caption text-[var(--text-muted)] tabular-nums">
                  {opportunities.length < totalCount
                    ? `Showing ${opportunities.length.toLocaleString()} of ${totalCount.toLocaleString()} opportunities`
                    : totalCount > 100
                      ? `Showing all ${totalCount.toLocaleString()} opportunities`
                      : null}
                </div>
              </div>
            </DragDropContext>
          </div>
        )}

      </div>

      {/* ── Modals & Drawers ─────────────────────────────────────────────────── */}
      <CreateOpportunityModal
        isOpen={showCreateModal}
        initialPipelineId={activePipeline?.id}
        initialStageId={createStageTargetId}
        onClose={() => setShowCreateModal(false)}
        onSuccess={() => qc.invalidateQueries({ queryKey: ['opportunities'] })}
      />

      <FilterSlideOver
        isOpen={showFilterDrawer}
        onClose={() => setShowFilterDrawer(false)}
        stages={stages}
        tags={tags}
        customFields={customFields}
        teamMembers={[]}
        filters={filters}
        onFilterChange={setFilters}
        onClearAll={() => setFilters({ stages: [], owners: [], tags: [], sources: [], customFields: {} })}
      />

      <CustomizeCardModal
        isOpen={showCustomizeCardModal}
        config={cardConfig}
        customFields={customFields}
        onClose={() => setShowCustomizeCardModal(false)}
        onSave={setCardConfig}
      />

      <ImportOpportunitiesModal
        isOpen={showImportModal}
        pipelines={pipelines}
        activePipelineId={activePipeline?.id}
        onClose={() => setShowImportModal(false)}
        onSuccess={() => qc.invalidateQueries({ queryKey: ['opportunities'] })}
      />

      <SavedViewsModal
        isOpen={showSavedViewsModal}
        pipelineId={activePipeline?.id}
        currentFilters={filters}
        currentSort={{ field: sortBy, order: sortOrder }}
        currentCardConfig={cardConfig}
        currentViewType={viewMode}
        existingViews={savedViews}
        onClose={() => setShowSavedViewsModal(false)}
        onSelectView={(view) => {
          try {
            const parsedFilters = JSON.parse(view.filtersJson);
            setFilters(parsedFilters);
          } catch { /* ignore — best-effort */ }
          setViewMode(view.viewType === 'list' ? 'list' : 'board');
          toast('success', `Applied view: ${view.name}`);
        }}
        onSavedViewCreated={() => qc.invalidateQueries({ queryKey: ['opportunities-saved-views'] })}
      />

      {/* Required Fields Inline Transition Modal */}
      <RequiredFieldsModal
        isOpen={Boolean(requiredFieldsDeal && requiredFieldsTargetStage)}
        opportunity={requiredFieldsDeal}
        targetStage={requiredFieldsTargetStage}
        customFields={customFields}
        onClose={() => {
          setRequiredFieldsDeal(null);
          setRequiredFieldsTargetStage(null);
        }}
        onConfirm={async (collectedValues) => {
          if (!requiredFieldsDeal || !requiredFieldsTargetStage) return;
          try {
            await opportunitiesApi.update(requiredFieldsDeal.id, {
              pipelineStageId: requiredFieldsTargetStage.id,
              ...collectedValues,
            });
            qc.invalidateQueries({ queryKey: ['opportunities'] });
            setRequiredFieldsDeal(null);
            setRequiredFieldsTargetStage(null);
            toast('success', `Moved to ${requiredFieldsTargetStage.name}`);
          } catch (e: any) {
            toast('error', 'Failed to move opportunity', e.message);
          }
        }}
      />

      {/* Won / Lost Reason Prompt Modal */}
      <WonLostReasonModal
        isOpen={Boolean(wonLostPromptDeal)}
        type={wonLostPromptDeal?.type || 'won'}
        reasons={activePipeline?.wonLostReasons || []}
        opportunityTitle={wonLostPromptDeal?.deal.title}
        onClose={() => setWonLostPromptDeal(null)}
        onConfirm={async ({ reason, notes }) => {
          if (!wonLostPromptDeal) return;
          try {
            const updatePayload: any = {
              status: wonLostPromptDeal.type,
              wonLostReason: reason,
              wonLostNotes: notes,
            };
            if (wonLostPromptDeal.targetStage) {
              updatePayload.pipelineStageId = wonLostPromptDeal.targetStage.id;
            }
            await opportunitiesApi.update(wonLostPromptDeal.deal.id, updatePayload);
            qc.invalidateQueries({ queryKey: ['opportunities'] });
            toast('success', `Opportunity marked as ${wonLostPromptDeal.type}`);
          } catch (e: any) {
            toast('error', 'Failed to update deal', e.message);
          }
        }}
      />
      <AnimatePresence>
        {stageToDelete && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[var(--ds-overlay)]">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="w-full max-w-md bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] shadow-[var(--shadow-luxury)] p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-[var(--ds-danger)]">
                  <Trash2 className="w-5 h-5" />
                  <h3 className="text-body-lg font-semibold text-[var(--text-main)]">Delete Stage</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setStageToDelete(null)}
                  className="text-[var(--text-muted)] hover:text-[var(--text-main)] p-1 rounded-[var(--radius-control)] hover:bg-[var(--surface-hover)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-body text-[var(--text-muted)]">
                Are you sure you want to delete stage <strong className="text-[var(--text-main)]">"{stageToDelete.name}"</strong>?
              </p>

              {(dealsByStage[stageToDelete.id] || []).length > 0 && (
                <div className="space-y-2 p-3 rounded-[var(--radius-control)] bg-[var(--surface-hover)] border border-[var(--border)]">
                  <span className="text-caption font-semibold text-[var(--text-main)] block">
                    Move {dealsByStage[stageToDelete.id].length} opportunity(ies) in this stage to:
                  </span>
                  <select
                    value={reassignmentStageId}
                    onChange={e => setReassignmentStageId(e.target.value)}
                    className="w-full px-3 py-2 bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-control)] text-caption text-[var(--text-main)] focus:outline-none focus:border-[var(--primary)]"
                  >
                    {stages.filter(s => s.id !== stageToDelete.id).map(s => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setStageToDelete(null)}
                  className="h-[var(--ds-control-h)] px-3 rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] text-body font-medium transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const sId = stageToDelete.id;
                    const reassignId = reassignmentStageId || stages.find(s => s.id !== sId)?.id;
                    deleteStageMut.mutate({ id: sId, reassignmentStageId: reassignId });
                  }}
                  disabled={deleteStageMut.isPending}
                  className="h-[var(--ds-control-h)] px-3 rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] text-body font-semibold transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-45"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{deleteStageMut.isPending ? 'Deleting...' : 'Delete Stage'}</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete Opportunity Confirmation Modal */}
      <AnimatePresence>
        {dealToDelete && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[var(--ds-overlay)]">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="w-full max-w-md bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] shadow-[var(--shadow-luxury)] p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-[var(--ds-danger)]">
                  <Trash2 className="w-5 h-5" />
                  <h3 className="text-body-lg font-semibold text-[var(--text-main)]">Delete Opportunity</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setDealToDelete(null)}
                  className="text-[var(--text-muted)] hover:text-[var(--text-main)] p-1 rounded-[var(--radius-control)] hover:bg-[var(--surface-hover)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-body text-[var(--text-muted)]">
                Are you sure you want to permanently delete opportunity <strong className="text-[var(--text-main)]">"{dealToDelete.title}"</strong>?
              </p>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDealToDelete(null)}
                  className="h-[var(--ds-control-h)] px-3 rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] text-body font-medium transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => deleteDealMut.mutate(dealToDelete.id)}
                  disabled={deleteDealMut.isPending}
                  className="h-[var(--ds-control-h)] px-3 rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] text-body font-semibold transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-45"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{deleteDealMut.isPending ? 'Deleting...' : 'Delete Opportunity'}</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Create New Pipeline Modal */}
      <AnimatePresence>
        {showNewPipelineModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[var(--ds-overlay)]">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="w-full max-w-md bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] shadow-[var(--shadow-luxury)] p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-[var(--text-main)]">
                  <Sliders className="w-5 h-5 text-[var(--text-main)]" />
                  <h3 className="text-body-lg font-semibold text-[var(--text-main)]">Create New Pipeline</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowNewPipelineModal(false)}
                  className="text-[var(--text-muted)] hover:text-[var(--text-main)] p-1 rounded-[var(--radius-control)] hover:bg-[var(--surface-hover)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="text-caption font-semibold text-[var(--text-muted)] block mb-1">Pipeline Name</label>
                  <input
                    type="text"
                    placeholder="e.g. Strategic Opportunities, Partnerships, Expansion..."
                    value={newPipelineName}
                    onChange={e => setNewPipelineName(e.target.value)}
                    className="w-full px-3 py-2 bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-control)] text-caption text-[var(--text-main)] focus:outline-none focus:border-[var(--primary)]"
                    autoFocus
                  />
                </div>

                <div>
                  <label className="text-caption font-semibold text-[var(--text-muted)] block mb-1">Pipeline Template</label>
                  <select
                    value={newPipelinePreset}
                    onChange={e => setNewPipelinePreset(e.target.value)}
                    className="w-full px-3 py-2 bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-control)] text-caption text-[var(--text-main)] focus:outline-none focus:border-[var(--primary)]"
                  >
                    <option value="sales">Standard B2B Sales (New Lead, Proposal Sent, Closed)</option>
                    <option value="saas">SaaS Inbound & Expansion (Discovery, Demo, Contract, Won)</option>
                    <option value="consulting">Consulting & Agency (Inquiry, Scoping, Proposal, Signed)</option>
                    <option value="realestate">Real Estate Opportunities (Lead, Tour, Offer, Closing)</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setShowNewPipelineModal(false)}
                  className="h-[var(--ds-control-h)] px-3 rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] text-body font-medium transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => createPipelineMut.mutate()}
                  disabled={!newPipelineName.trim() || createPipelineMut.isPending}
                  className="h-[var(--ds-control-h)] px-3 rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] text-body font-semibold transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-45"
                >
                  <Plus className="w-3.5 h-3.5 text-[var(--text-main)]" />
                  <span>{createPipelineMut.isPending ? 'Creating...' : 'Create Pipeline'}</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

    </PageFrame>
  );
}

// ── Kanban Card Subcomponent ───────────────────────────────────────────────────
// Shared BoardCard (title/meta/footer) inside the Draggable wrapper, since
// BoardCard itself takes no drag props. Tags are strings on the deal, so
// the shared Tag derives its translucent vibrant color from the name.
function KanbanCard({
  deal,
  index,
  staleThresholdDays,
  cardConfig,
  customFields,
  onNavigate,
  onDelete,
  onMarkWon,
  onMarkLost,
}: {
  deal: Opportunity;
  index: number;
  stage: Stage;
  staleThresholdDays: number;
  cardConfig: CardConfig;
  customFields: CustomField[];
  onNavigate: () => void;
  onDelete: () => void;
  onMarkWon: () => void;
  onMarkLost: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const isStale = deal.daysInStage >= staleThresholdDays;
  const menuItem =
    'w-full text-left px-3 min-h-[var(--ds-control-h)] text-body text-[var(--text-main)] hover:bg-[var(--surface-hover)] rounded-[var(--radius-control)] flex items-center gap-2 cursor-pointer';

  return (
    <Draggable draggableId={deal.id} index={index}>
      {(provided, snapshot) => {
        const { style, ...draggablePropsWithoutStyle } = provided.draggableProps;
        return (
          <div
            ref={provided.innerRef}
            {...draggablePropsWithoutStyle}
            {...provided.dragHandleProps}
            style={style as React.CSSProperties}
            className={
              snapshot.isDragging
                ? 'ring-2 ring-[var(--text-muted)] rounded-[var(--radius-panel)] shadow-[var(--shadow-luxury)] z-50'
                : undefined
            }
          >
            <BoardCard
              onClick={onNavigate}
              title={
                <span className="flex items-start justify-between gap-2">
                  <span className="line-clamp-2">{deal.title}</span>
                  <span className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      aria-label={`Actions for ${deal.title}`}
                      aria-haspopup="menu"
                      aria-expanded={menuOpen}
                      onClick={() => setMenuOpen((o) => !o)}
                      className="p-1 rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] transition-colors cursor-pointer"
                    >
                      <MoreVertical className="w-3.5 h-3.5" aria-hidden />
                    </button>
                    <AnimatePresence>
                      {menuOpen && (
                        <motion.div
                          initial={{ opacity: 0, scale: 0.95 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.95 }}
                          className="absolute right-0 top-full mt-1 z-50 bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] shadow-[var(--shadow-luxury)] p-1 min-w-[160px]"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpen(false);
                              onNavigate();
                            }}
                            className={menuItem}
                          >
                            <Edit2 className="w-3.5 h-3.5 text-[var(--text-muted)]" aria-hidden /> View / Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpen(false);
                              onMarkWon();
                            }}
                            className={menuItem}
                          >
                            <Trophy className="w-3.5 h-3.5 text-[var(--text-muted)]" aria-hidden /> Mark Won
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpen(false);
                              onMarkLost();
                            }}
                            className={menuItem}
                          >
                            <XCircle className="w-3.5 h-3.5 text-[var(--text-muted)]" aria-hidden /> Mark Lost
                          </button>
                          <div className="h-px bg-[var(--border)] my-1" />
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpen(false);
                              onDelete();
                            }}
                            className={`${menuItem} font-semibold`}
                          >
                            <Trash2 className="w-3.5 h-3.5 text-[var(--text-muted)]" aria-hidden /> Delete
                          </button>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </span>
                </span>
              }
              meta={
                <>
                  {cardConfig.showValue && (
                    <span className="block text-body-lg font-semibold tabular-nums text-[var(--text-main)]">
                      ${deal.amount.toLocaleString()}
                    </span>
                  )}
                  {cardConfig.showContact && deal.contact && (
                    <span className="flex items-center gap-2 mt-1.5 text-caption text-[var(--text-muted)]">
                      <span className="w-5 h-5 rounded-full bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] font-semibold text-caption flex items-center justify-center shrink-0">
                        {deal.contact.firstName[0]}
                      </span>
                      <span className="truncate">
                        {deal.contact.firstName} {deal.contact.lastName || ''}
                      </span>
                    </span>
                  )}
                  {cardConfig.showTags && deal.tags.length > 0 && (
                    <span className="flex flex-wrap items-center gap-1 mt-2">
                      {deal.tags.slice(0, 3).map((tag) => (
                        <Tag key={tag}>{tag}</Tag>
                      ))}
                      {deal.tags.length > 3 && (
                        <span className="text-caption text-[var(--text-muted)]">+{deal.tags.length - 3}</span>
                      )}
                    </span>
                  )}
                  {cardConfig.showCustomFields &&
                    cardConfig.visibleCustomFieldIds &&
                    cardConfig.visibleCustomFieldIds.length > 0 && (
                      <span className="flex flex-wrap gap-1 mt-2">
                        {cardConfig.visibleCustomFieldIds.map((fId) => {
                          const val = deal.customFields?.[fId];
                          if (!val) return null;
                          const def = customFields.find((f) => f.id === fId);
                          return (
                            <span
                              key={fId}
                              className="px-2 py-0.5 rounded-full bg-[var(--ds-selected)] text-caption text-[var(--text-muted)]"
                            >
                              <strong className="font-semibold text-[var(--text-main)]">{def?.label || fId}:</strong>{' '}
                              {String(val)}
                            </span>
                          );
                        })}
                      </span>
                    )}
                </>
              }
              footer={
                <>
                  {cardConfig.showDaysInStage && (
                    <span
                      className={`inline-flex items-center gap-1.5 text-caption ${
                        isStale ? 'font-medium text-[var(--ds-warning)]' : 'text-[var(--text-muted)]'
                      }`}
                      title={
                        isStale
                          ? `Stale: in stage for ${deal.daysInStage} days (threshold ${staleThresholdDays})`
                          : `In stage for ${deal.daysInStage} days`
                      }
                    >
                      {isStale ? (
                        <AlertTriangle className="w-3.5 h-3.5" aria-hidden />
                      ) : (
                        <Clock className="w-3.5 h-3.5" aria-hidden />
                      )}
                      <span>
                        {deal.daysInStage} days in stage{isStale ? ' · stale' : ''}
                      </span>
                    </span>
                  )}
                  {cardConfig.showOwner && deal.ownerId && (
                    <span className="w-5 h-5 rounded-full bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] font-semibold text-caption flex items-center justify-center ml-auto">
                      {deal.ownerId[0]?.toUpperCase() || 'U'}
                    </span>
                  )}
                </>
              }
            />
          </div>
        );
      }}
    </Draggable>
  );
}

function parseJsonSafe<T>(str: string | null | undefined, fallback: T): T {
  if (!str) return fallback;
  try { return JSON.parse(str) as T; } catch { return fallback; }
}
