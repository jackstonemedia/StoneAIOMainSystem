/**
 * Automation Canvas — Email Marketing Module (Phase 2)
 *
 * Visual nurture workflow builder using @xyflow/react.
 * Each automation is a directed graph starting from a single Trigger node.
 *
 * Custom nodes implement all AutomationStepType enum values:
 *   SEND_EMAIL, WAIT, CONDITION_BRANCH, ADD_TAG, REMOVE_TAG,
 *   UPDATE_FIELD, ADD_TO_LIST, REMOVE_FROM_LIST, WEBHOOK_CALL,
 *   GOAL_CHECK, EXIT_AUTOMATION
 *
 * Edges: standard flow; CONDITION_BRANCH has two output handles: "Yes" / "No".
 */

import { useCallback, useState, useEffect, useMemo } from 'react';
import { Button } from '../../components/shared/Button';
import {
  ReactFlow, Background, Controls, MiniMap, Panel,
  addEdge, useNodesState, useEdgesState,
  type Node, type Edge, type Connection, type NodeTypes,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient, extractApiError } from '../../lib/apiClient';
import { useToast } from '../../components/ui/Toast';
import { nanoid } from 'nanoid';
import {
  defaultStepConfig, defaultTriggerConfig, configSummary,
  FIREABLE_TRIGGER_TYPES, RUNNABLE_STEP_TYPES,
} from '../../lib/automationCanvas';
import { crmApi } from '../../lib/api/crm';
import { landingPagesApi } from '../../lib/api/landingPages';
import { FEATURES } from '../../config/features';
import AutomationConfigPanel from './AutomationConfigPanel';
import {
  Mail, Clock, GitBranch, Tag, Target, Globe,
  LogOut, Plus, Save, ArrowLeft, Zap, List,
  UserMinus, UserPlus, Edit3, Loader2, Check, ClipboardList, UserCheck, Bell
} from '../../components/shared/icons';

// ── Custom Node styles ────────────────────────────────────────────────────────

const NODE_STYLES: Record<string, { bg: string; border: string; icon: any; label: string }> = {
  TRIGGER:          { bg: 'bg-[var(--ds-accent-soft)]',  border: 'border-[var(--ds-accent-soft)]',  icon: Zap,         label: 'Trigger' },
  SEND_EMAIL:       { bg: 'bg-[var(--surface-hover)]',    border: 'border-transparent',    icon: Mail,        label: 'Send Email' },
  WAIT:             { bg: 'bg-[var(--ds-warning-bg)]',   border: 'border-transparent',   icon: Clock,       label: 'Wait Delay' },
  CONDITION_BRANCH: { bg: 'bg-[var(--ds-warning-bg)]',  border: 'border-[var(--ds-warning-bg)]',  icon: GitBranch,   label: 'If / Else' },
  ADD_TAG:          { bg: 'bg-[var(--ds-success-bg)]', border: 'border-transparent', icon: Tag,         label: 'Add Tag' },
  REMOVE_TAG:       { bg: 'bg-[var(--ds-danger-bg)]',    border: 'border-[var(--ds-danger-bg)]',    icon: Tag,         label: 'Remove Tag' },
  UPDATE_FIELD:     { bg: 'bg-[var(--ds-accent-soft)]',  border: 'border-[var(--ds-accent-soft)]',  icon: Edit3,       label: 'Update Field' },
  ADD_TO_LIST:      { bg: 'bg-[var(--ds-accent-soft)]',    border: 'border-[var(--ds-accent-soft)]',    icon: UserPlus,    label: 'Add to List' },
  REMOVE_FROM_LIST: { bg: 'bg-[var(--ds-danger-bg)]',    border: 'border-[var(--ds-danger-bg)]',    icon: UserMinus,   label: 'Remove from List' },
  CREATE_TASK:      { bg: 'bg-[var(--ds-accent-soft)]',     border: 'border-[var(--ds-accent-soft)]',     icon: ClipboardList, label: 'Create Task' },
  ASSIGN_OWNER:     { bg: 'bg-[var(--ds-accent-soft)]',  border: 'border-[var(--ds-accent-soft)]',  icon: UserCheck,   label: 'Assign Owner' },
  INTERNAL_NOTIFICATION: { bg: 'bg-[var(--ds-warning-bg)]', border: 'border-transparent', icon: Bell,    label: 'Notify Team' },
  WEBHOOK_CALL:     { bg: 'bg-[var(--ds-accent-soft)]',    border: 'border-[var(--ds-accent-soft)]',    icon: Globe,       label: 'Webhook' },
  GOAL_CHECK:       { bg: 'bg-[var(--ds-success-bg)]', border: 'border-transparent', icon: Target,      label: 'Goal Check' },
  EXIT_AUTOMATION:  { bg: 'bg-surface/90',     border: 'border-border/80',      icon: LogOut,      label: 'Exit' },
};

// ── Custom Node Component ─────────────────────────────────────────────────────

import { Handle, Position } from '@xyflow/react';

function AutomationNode({ data, selected }: { data: any; selected?: boolean }) {
  const cfg = NODE_STYLES[data.stepType] || NODE_STYLES.TRIGGER;
  const Icon = cfg.icon;
  const isBranch = data.stepType === 'CONDITION_BRANCH';

  return (
    <div className={`min-w-52 rounded-[var(--radius-panel)] border-2 ${cfg.border} ${cfg.bg} ${selected ? 'ring-2 ring-primary' : ''} overflow-hidden transition-all hover:border-[var(--text-muted)]`}>
      {/* Input handle */}
      {data.stepType !== 'TRIGGER' && (
        <Handle type="target" position={Position.Top} className="!bg-[var(--ds-button-bg)] !border-white/60 !w-3 !h-3" />
      )}

      <div className="px-4 py-3.5">
        <div className="flex items-center gap-2 mb-1.5">
          <div className="w-5 h-5 rounded-md bg-white/10 flex items-center justify-center">
            <Icon className="w-3.5 h-3.5 text-white" />
          </div>
          <span className="text-caption font-semibold text-white/70 uppercase tracking-wider">{cfg.label}</span>
        </div>
        <div className="text-white font-semibold text-xs leading-snug">{data.label || cfg.label}</div>
        {data.description && <div className="text-white/60 text-caption mt-1 leading-relaxed">{data.description}</div>}
        {data.stepType !== 'TRIGGER' && configSummary(data.stepType, data.config) && (
          <div className="text-white/80 text-caption mt-1 leading-relaxed">{configSummary(data.stepType, data.config)}</div>
        )}
      </div>

      {/* Output handles */}
      {isBranch ? (
        <>
          <div className="flex justify-between px-4 pb-2.5 pt-1 border-t border-white/10">
            <span className="text-caption font-semibold text-[var(--ds-success)]">Yes (True)</span>
            <span className="text-caption font-semibold text-[var(--ds-danger)]">No (False)</span>
          </div>
          <Handle id="TRUE_PATH"  type="source" position={Position.Bottom} style={{ left: '30%' }}  className="!bg-[var(--ds-success)] !border-white !w-3 !h-3" />
          <Handle id="FALSE_PATH" type="source" position={Position.Bottom} style={{ left: '70%' }}  className="!bg-[var(--ds-danger)] !border-white !w-3 !h-3" />
        </>
      ) : data.stepType !== 'EXIT_AUTOMATION' ? (
        <Handle type="source" position={Position.Bottom} className="!bg-[var(--ds-button-bg)] !border-white !w-3 !h-3" />
      ) : null}
    </div>
  );
}

const nodeTypes: NodeTypes = { automationNode: AutomationNode };

// ── Step type palette ─────────────────────────────────────────────────────────

// Only steps the runner can execute (see src/lib/automationCanvas.ts).
const STEP_PALETTE = [...RUNNABLE_STEP_TYPES] as const;

// ── API ───────────────────────────────────────────────────────────────────────

const TRIGGER_LABELS: Record<string, string> = {
  CONTACT_CREATED: 'Contact Created', TAG_ADDED: 'Tag Added', TAG_REMOVED: 'Tag Removed',
  FORM_SUBMITTED: 'Form Submitted', LIST_JOINED: 'List Joined', DEAL_STAGE_CHANGED: 'Deal Stage Changed',
  CUSTOM_FIELD_CHANGED: 'Custom Field Changed', DATE_BASED: 'Date Based',
  EMAIL_OPENED: 'Email Opened', EMAIL_LINK_CLICKED: 'Link Clicked',
  MANUAL_ENROLLMENT: 'Manual Enrollment', API_EVENT: 'API Event',
  APPOINTMENT_REMINDER: 'Appointment Reminder', APPOINTMENT_NO_SHOW: 'Appointment No-Show',
  APPOINTMENT_BOOKED: 'Appointment Booked', APPOINTMENT_CANCELLED: 'Appointment Cancelled',
  DEAL_WON: 'Deal Won', DEAL_LOST: 'Deal Lost',
  TASK_CREATED: 'Task Created', TASK_COMPLETED: 'Task Completed',
  CONVERSATION_REPLY: 'Conversation Reply',
};

async function fetchAutomation(id: string) {
  const { data } = await apiClient.get(`/email-marketing/automations/${id}`);
  return data;
}

async function saveAutomation(id: string, payload: any) {
  await apiClient.patch(`/email-marketing/automations/${id}`, payload);
}

async function createAutomation(payload: any) {
  const { data } = await apiClient.post('/email-marketing/automations', payload);
  return data;
}

// ── Helper: Build initial XY Flow nodes from canvasJson ──────────────────────

function buildInitialNodes(automation: any): Node[] {
  try {
    const canvas = automation.canvasJson as { nodes?: any[] };
    if (canvas?.nodes?.length) return canvas.nodes;
  } catch { /* ignore — best-effort */ }
  return [{
    id: 'trigger',
    type: 'automationNode',
    position: { x: 300, y: 60 },
    data: {
      stepType: 'TRIGGER',
      label: TRIGGER_LABELS[automation.triggerType] || automation.triggerType,
      description: 'Automation workflow entry point',
    },
  }];
}

function buildInitialEdges(automation: any): Edge[] {
  try {
    const canvas = automation.canvasJson as { edges?: Edge[] };
    if (canvas?.edges?.length) return canvas.edges;
  } catch { /* ignore — best-effort */ }
  return [];
}

// ── Canvas ────────────────────────────────────────────────────────────────────

export default function AutomationCanvas() {
  const { automationId } = useParams<{ automationId?: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { toast } = useToast();
  const isNew = !automationId || automationId === 'new';

  const [automationName, setAutomationName] = useState('New Automation');
  const [triggerType, setTriggerType] = useState('CONTACT_CREATED');
  const [triggerConfig, setTriggerConfig] = useState<Record<string, unknown>>({});
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  // Option lists for trigger config (pipelines -> stages, campaigns, landing pages).
  const { data: pipelines } = useQuery({
    queryKey: ['crm', 'pipelines'],
    queryFn: () => crmApi.getPipelines(),
  });
  const { data: campaignsData } = useQuery({
    queryKey: ['email-marketing', 'campaigns'],
    queryFn: () => apiClient.get('/email-marketing/campaigns').then((r) => r.data),
  });
  // Landing pages are parked for launch (API 410s): don't query them
  // unless explicitly un-parked — the page picker just stays empty.
  const { data: landingPages } = useQuery({
    queryKey: ['email-marketing', 'landing-pages'],
    queryFn: () => landingPagesApi.list(),
    enabled: FEATURES.landingFunnels,
  });
  const stageOptions = useMemo(
    () =>
      (pipelines || []).flatMap((p: any) =>
        (p.stages || []).map((s: any) => ({ id: s.id, label: `${p.name} / ${s.name}` })),
      ),
    [pipelines],
  );
  const campaignOptions = Array.isArray(campaignsData)
    ? campaignsData
    : (campaignsData as any)?.campaigns || [];
  const pageOptions: { id: string; name: string; slug: string }[] = Array.isArray(landingPages)
    ? landingPages
    : [];
  // Option lists for step config (email lists, workspace members).
  const { data: listsData } = useQuery({
    queryKey: ['email-marketing', 'lists'],
    queryFn: () => apiClient.get('/email-marketing/lists').then((r) => r.data),
  });
  // Static email lists only: CRM smart lists are filter-based and have no
  // membership rows to add/remove (the runner would honestly fail on them).
  const listOptions: { id: string; name: string }[] = (Array.isArray(listsData)
    ? listsData
    : (listsData as any)?.lists || []
  ).filter((l: any) => !l.isSmartList);
  const { data: membersData } = useQuery({
    queryKey: ['inbox', 'unified-members'],
    queryFn: () => apiClient.get('/inbox/unified/members').then((r) => r.data),
  });
  const memberOptions: { id: string; label: string }[] = ((membersData as any)?.members || []).map(
    (m: any) => ({ id: m.userId, label: m.displayName || m.userId }),
  );
  const selectedNode = nodes.find((n) => n.id === selectedNodeId) || null;
  const updateSelectedNodeData = (patch: Record<string, unknown>) => {
    if (!selectedNodeId) return;
    setNodes((nds) => nds.map((n) => (n.id === selectedNodeId ? { ...n, data: { ...n.data, ...patch } } : n)));
  };
  const deleteSelectedNode = () => {
    if (!selectedNodeId || selectedNode?.data?.stepType === 'TRIGGER') return;
    setNodes((nds) => nds.filter((n) => n.id !== selectedNodeId));
    setEdges((eds) => eds.filter((e) => e.source !== selectedNodeId && e.target !== selectedNodeId));
    setSelectedNodeId(null);
  };

  const { isLoading, data: automationData } = useQuery({
    queryKey: ['email-marketing', 'automation', automationId],
    queryFn: () => fetchAutomation(automationId!),
    enabled: !isNew,
  });

  // Populate form state when automation data loads
  useEffect(() => {
    if (!automationData) return;
    setAutomationName(automationData.name);
    setTriggerType(automationData.triggerType);
    setTriggerConfig({ ...defaultTriggerConfig(automationData.triggerType), ...(automationData.triggerConfig || {}) });
    setNodes(buildInitialNodes(automationData));
    setEdges(buildInitialEdges(automationData));
  }, [automationData]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const canvasJson = { nodes, edges };
      if (isNew) {
        const created = await createAutomation({
          name: automationName,
          triggerType,
          triggerConfig,
          canvasJson,
          status: 'DRAFT',
        });
        return created.id as string;
      }
      await saveAutomation(automationId!, { name: automationName, canvasJson, triggerConfig });
      return automationId!;
    },
    onSuccess: (id: string) => {
      qc.invalidateQueries({ queryKey: ['email-marketing', 'automations'] });
      toast('success', 'Workflow Saved', 'Automation changes saved successfully.');
      if (isNew) navigate(`/email-marketing/automations/${id}`, { replace: true });
    },
    onError: (err: any) => {
      toast('error', 'Save Failed', extractApiError(err));
    }
  });

  const onConnect = useCallback((params: Connection) => {
    const edgeDefaults: Partial<Edge> = { animated: true, style: { stroke: 'var(--primary, #6366f1)', strokeWidth: 2 } };
    setEdges(eds => addEdge({ ...params, ...edgeDefaults } as Edge, eds));
  }, [setEdges]);

  const addStepNode = (stepType: string) => {
    const cfg = NODE_STYLES[stepType];
    const newNode: Node = {
      id: nanoid(),
      type: 'automationNode',
      position: { x: 300 + (Math.random() * 80 - 40), y: 160 + nodes.length * 110 },
      data: { stepType, label: cfg.label, description: '', config: defaultStepConfig(stepType) },
    };
    setNodes(nds => [...nds, newNode]);
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full py-24 text-text-muted">
        <Loader2 className="w-6 h-6 animate-spin mr-3 text-[var(--text-main)]" /> Loading workflow canvas…
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full w-full bg-bg text-text-main">
      {/* Top Bar / Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 min-h-[var(--ds-topbar-h)] py-1.5 bg-[var(--ds-app)] border-b border-[var(--border)] shrink-0 z-20">
        <div className="flex items-center gap-4">
          <Button
            onClick={() => navigate('/email-marketing/automations')}
            className="p-1.5 rounded-lg border border-[var(--border)] hover:bg-surface text-text-muted hover:text-text-main transition-colors"
            title="Back to Automations"
          >
            <ArrowLeft className="w-4 h-4" />
          </Button>

          <div>
            <input
              value={automationName}
              onChange={e => setAutomationName(e.target.value)}
              className="bg-transparent text-text-main font-semibold text-base border-b border-transparent hover:border-[var(--border)] focus:border-[var(--text-muted)] outline-none px-1 transition-all"
              placeholder="Automation Name"
            />
          </div>

          <div className="flex items-center gap-2 text-xs font-semibold text-text-muted bg-[var(--surface-hover)] px-3 py-1.5 rounded-full border border-[var(--border)]">
            <Zap className="w-3.5 h-3.5 text-[var(--text-main)]" />
            <span>Trigger:</span>
            <select
              value={triggerType}
              onChange={e => setTriggerType(e.target.value)}
              disabled={!isNew}
              className="bg-transparent text-text-main font-semibold focus:outline-none cursor-pointer"
            >
              {FIREABLE_TRIGGER_TYPES.map((k) => (
                <option key={k} value={k} className="bg-surface text-text-main">{TRIGGER_LABELS[k]}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <Button
            onClick={() => saveMutation.mutate()}
            disabled={saveMutation.isPending}
            className="flex items-center gap-1.5 px-4 py-1.5 bg-[var(--ds-button-bg)] hover:bg-[var(--ds-button-hover)] text-[var(--ds-button-text)] rounded-full text-xs font-semibold transition-all cursor-pointer"
          >
            {saveMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Save Automation
          </Button>
        </div>
      </div>

      {/* Visual Canvas Area */}
      <div className="flex-1 overflow-hidden relative">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onNodeClick={(_, node) => setSelectedNodeId(node.id)}
          onPaneClick={() => setSelectedNodeId(null)}
          nodeTypes={nodeTypes}
          fitView
          className="bg-bg"
        >
          <Background color="rgba(255,255,255,0.08)" gap={24} size={1} />
          <Controls className="!bg-surface !border-[var(--border)] !shadow-luxury !rounded-xl overflow-hidden" />
          <MiniMap className="!bg-surface !border-[var(--border)] !rounded-xl" nodeColor="var(--text-muted)" />

          {/* Step type palette panel */}
          <Panel position="top-left" className="!left-5 !top-5">
            <div className="bg-surface/90 border border-[var(--border)] rounded-[var(--radius-panel)] p-4 w-56">
              <div className="text-caption font-semibold text-text-muted uppercase tracking-wider mb-2.5 flex items-center justify-between">
                <span>Add Node Step</span>
                
              </div>
              <div className="space-y-1 max-h-[60vh] overflow-y-auto pr-1">
                {STEP_PALETTE.map(stepType => {
                  const cfg = NODE_STYLES[stepType];
                  const Icon = cfg.icon;
                  return (
                    <Button
                      key={stepType}
                      onClick={() => addStepNode(stepType)}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-text-muted hover:bg-surface-hover hover:text-text-main transition-all text-left font-medium border border-transparent hover:border-[var(--border)]"
                    >
                      <Plus className="w-3 h-3 text-[var(--text-main)]" />
                      <Icon className="w-3.5 h-3.5 text-text-muted" />
                      <span>{cfg.label}</span>
                    </Button>
                  );
                })}
              </div>
            </div>
          </Panel>
        </ReactFlow>

        <AutomationConfigPanel
          node={selectedNode}
          triggerType={triggerType}
          triggerConfig={triggerConfig}
          onTriggerConfigChange={(patch) => setTriggerConfig((c) => ({ ...c, ...patch }))}
          onNodeDataChange={updateSelectedNodeData}
          onDeleteNode={deleteSelectedNode}
          onClose={() => setSelectedNodeId(null)}
          stageOptions={stageOptions}
          campaignOptions={campaignOptions}
          pageOptions={pageOptions}
          listOptions={listOptions}
          memberOptions={memberOptions}
        />
      </div>
    </div>
  );
}
