import React, { useState } from 'react';
import {
  Check, X, Loader2, ChevronDown, ShieldAlert, Users, Briefcase,
  Building2, CheckSquare, Mail, Megaphone, Wrench,
} from 'lucide-react';

/**
 * Tool work log: what the agent actually did, how long it took, and what
 * changed — expandable per step, with entity chips for the records touched.
 * Entries come from the real tool_start / tool_result / proposal /
 * needs_approval stream events; durations are server-measured when sent.
 */

export interface WorkLogEntry {
  id: string;
  toolName: string;
  status: 'running' | 'done' | 'failed' | 'waiting_approval' | 'proposed';
  args?: Record<string, unknown>;
  result?: unknown;
  error?: string;
  durationMs?: number;
  startedAt?: number;
}

const TOOL_LABELS: Record<string, string> = {
  create_contact: 'Created contact',
  update_contact: 'Updated contact',
  create_deal: 'Created deal',
  update_deal: 'Updated deal',
  create_task: 'Created task',
  update_task: 'Updated task',
  complete_task: 'Completed task',
  create_company: 'Created company',
  update_company: 'Updated company',
  add_contact_note: 'Added note',
  draft_email: 'Drafted email',
  send_email: 'Send email',
  reply_to_conversation: 'Reply to conversation',
  create_campaign: 'Created campaign draft',
  send_campaign: 'Send campaign',
  delete_contact: 'Delete contact',
  book_appointment: 'Booked appointment',
  cancel_appointment: 'Cancel appointment',
  create_estimate_draft: 'Create estimate draft',
  create_invoice_draft: 'Create invoice draft',
  create_job: 'Create job',
  search_contacts: 'Searched contacts',
  list_deals: 'Listed deals',
  list_tasks: 'Listed tasks',
};

export function toolLabel(toolName: string): string {
  return TOOL_LABELS[toolName]
    || toolName.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

export function formatDuration(ms?: number): string | null {
  if (ms === undefined || ms === null || Number.isNaN(ms)) return null;
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

interface EntityChip { kind: string; label: string; href?: string }

const ENTITY_KEYS: Array<{ key: string; kind: string; icon: React.ReactNode }> = [
  { key: 'contact', kind: 'Contact', icon: <Users className="w-3 h-3" /> },
  { key: 'deal', kind: 'Deal', icon: <Briefcase className="w-3 h-3" /> },
  { key: 'company', kind: 'Company', icon: <Building2 className="w-3 h-3" /> },
  { key: 'task', kind: 'Task', icon: <CheckSquare className="w-3 h-3" /> },
  { key: 'campaign', kind: 'Campaign', icon: <Megaphone className="w-3 h-3" /> },
  { key: 'email', kind: 'Email', icon: <Mail className="w-3 h-3" /> },
];

export function entityChips(entry: WorkLogEntry): EntityChip[] {
  const chips: EntityChip[] = [];
  const result = (entry.result && typeof entry.result === 'object')
    ? entry.result as Record<string, any>
    : {};
  for (const { key, kind } of ENTITY_KEYS) {
    const entity = result[key];
    if (entity && typeof entity === 'object') {
      const label = entity.name || entity.title || entity.email || entity.subject;
      if (label) {
        chips.push({
          kind,
          label: String(label),
          href: key === 'deal' && entity.id ? `/crm/opportunities/${entity.id}` : undefined,
        });
      }
    }
  }
  if (chips.length === 0 && entry.args) {
    const name = entry.args.name || entry.args.title || entry.args.recipientEmail;
    if (typeof name === 'string' && name) chips.push({ kind: 'Record', label: name });
  }
  return chips.slice(0, 4);
}

/** Human change lines from args (what was set) — no raw JSON dump. */
export function changeLines(entry: WorkLogEntry): string[] {
  const lines: string[] = [];
  const result = (entry.result && typeof entry.result === 'object')
    ? entry.result as Record<string, any>
    : {};
  if (typeof result.message === 'string') lines.push(result.message);
  if (entry.args) {
    for (const [key, value] of Object.entries(entry.args)) {
      if (value === undefined || value === null || value === '') continue;
      if (/id$/i.test(key) && typeof value === 'string' && value.length > 20) continue;
      const label = key.replace(/([A-Z])/g, ' $1').replace(/^\w/, (c) => c.toUpperCase());
      const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
      lines.push(`${label}: ${text.length > 140 ? `${text.slice(0, 140)}…` : text}`);
    }
  }
  return lines.slice(0, 8);
}

function StatusIcon({ status }: { status: WorkLogEntry['status'] }) {
  if (status === 'running') return <Loader2 className="w-3.5 h-3.5 animate-spin ma-muted" />;
  if (status === 'done') return <Check className="w-3.5 h-3.5 ma-secondary" />;
  if (status === 'failed') return <X className="w-3.5 h-3.5" style={{ color: '#f87171' }} />;
  return <ShieldAlert className="w-3.5 h-3.5 ma-muted" />;
}

const STATUS_TEXT: Record<WorkLogEntry['status'], string> = {
  running: 'Working…',
  done: 'Done',
  failed: 'Failed',
  waiting_approval: 'Waiting for your approval',
  proposed: 'Proposed — waiting for you',
};

export function WorkLog({ entries }: { entries: WorkLogEntry[] }) {
  const [openId, setOpenId] = useState<string | null>(null);
  if (entries.length === 0) return null;
  const totalMs = entries.reduce((sum, e) => sum + (e.durationMs || 0), 0);

  return (
    <section aria-label="Work log" className="ma-panel" style={{ borderRadius: 16 }}>
      <div className="flex items-center gap-2 px-4 py-3">
        <Wrench className="w-4 h-4 ma-muted" />
        <span className="text-[13px] font-medium ma-text">Work log</span>
        <span className="text-[12px] ma-muted">
          {entries.length} step{entries.length === 1 ? '' : 's'}
          {totalMs > 0 ? ` · ${formatDuration(totalMs)}` : ''}
        </span>
      </div>
      <div>
        {entries.map((entry) => {
          const open = openId === entry.id;
          const chips = entityChips(entry);
          const changes = changeLines(entry);
          const duration = formatDuration(entry.durationMs);
          return (
            <div key={entry.id} style={{ borderTop: '1px solid var(--ma-border)' }}>
              <button
                type="button"
                className="w-full flex items-center gap-2.5 px-4 py-2.5 text-left cursor-pointer"
                aria-expanded={open}
                onClick={() => setOpenId(open ? null : entry.id)}
              >
                <StatusIcon status={entry.status} />
                <span className="text-[13px] ma-text">{toolLabel(entry.toolName)}</span>
                {chips.map((chip) => chip.href ? (
                  <a
                    key={`${chip.kind}-${chip.label}`}
                    href={chip.href}
                    className="ma-chip"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {chip.kind}: {chip.label}
                  </a>
                ) : (
                  <span key={`${chip.kind}-${chip.label}`} className="ma-chip">
                    {chip.kind}: {chip.label}
                  </span>
                ))}
                <span className="flex-1" />
                <span className="text-[12px] ma-muted">{STATUS_TEXT[entry.status]}</span>
                {duration && <span className="text-[12px] ma-muted font-mono">{duration}</span>}
                <ChevronDown
                  className="w-3.5 h-3.5 ma-muted"
                  style={{ transform: open ? 'rotate(180deg)' : undefined, transition: 'transform 100ms ease-out' }}
                />
              </button>
              {open && (
                <div className="px-4 pb-3 pl-[42px] space-y-1">
                  {entry.error && (
                    <p className="text-[12px]" style={{ color: '#f87171' }}>{entry.error}</p>
                  )}
                  {changes.length > 0 ? changes.map((line, i) => (
                    <p key={i} className="text-[12px] ma-secondary leading-relaxed">{line}</p>
                  )) : (
                    <p className="text-[12px] ma-muted">No recorded changes for this step.</p>
                  )}
                  {(entry.status === 'waiting_approval' || entry.status === 'proposed') && (
                    <p className="text-[12px] ma-muted">
                      Nothing has run yet — this waits for your approval below.
                    </p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
