/**
 * CustomFieldValues (Phase 2 Slice 4) — renders and edits the workspace's
 * custom-field DEFINITIONS (GET /api/crm/custom-fields?entityType=…) against
 * a record's customFieldsJson values, saving through the record's own PUT.
 * Definitions are managed in CRM Settings / Opportunity settings; this panel
 * only edits values. Values are keyed by field id (label fallback for legacy
 * rows written before ids were used).
 */
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../../lib/apiClient';
import { useToast } from '../ui/Toast';

interface FieldDef {
  id: string;
  label: string;
  type: string; // text | number | date | select | boolean (+ legacy dropdown/checkbox/url)
  optionsJson?: string | null;
  required?: boolean;
}

function parseValues(raw: unknown): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'object') return raw as Record<string, any>;
  try {
    const p = JSON.parse(String(raw));
    return p && typeof p === 'object' ? p : {};
  } catch {
    return {};
  }
}

function parseOptions(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const p = JSON.parse(raw);
    if (Array.isArray(p)) return p.map(String);
    if (typeof p === 'string') return p.split(',').map((x) => x.trim()).filter(Boolean);
  } catch {
    return String(raw).split(',').map((x) => x.trim()).filter(Boolean);
  }
  return [];
}

export default function CustomFieldValues({
  entityType,
  entityId,
  valuesJson,
  savePath,
  invalidateKeys = [],
}: {
  entityType: 'contact' | 'company' | 'deal';
  entityId: string;
  valuesJson: unknown;
  /** PUT endpoint for the record, e.g. /api/crm/contacts/:id */
  savePath: string;
  invalidateKeys?: unknown[][];
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const values = parseValues(valuesJson);
  const [draft, setDraft] = useState<Record<string, any> | null>(null);
  const current = draft ?? values;

  const { data: defs = [], isLoading, error } = useQuery<FieldDef[]>({
    queryKey: ['custom-field-defs', entityType],
    queryFn: async () => {
      const res = await apiFetch(`/api/crm/custom-fields?entityType=${entityType}`);
      if (!res.ok) throw new Error(`Custom fields failed to load (${res.status})`);
      return res.json();
    },
  });

  const save = useMutation({
    mutationFn: async (next: Record<string, any>) => {
      const res = await apiFetch(savePath, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customFieldsJson: JSON.stringify(next) }),
      });
      if (!res.ok) throw new Error('Failed to save custom fields');
      return res.json();
    },
    onSuccess: () => {
      setDraft(null);
      for (const key of invalidateKeys) qc.invalidateQueries({ queryKey: key });
      toast('success', 'Custom fields saved');
    },
    onError: () => toast('error', 'Failed to save custom fields'),
  });

  if (isLoading) return <div className="skeleton h-16 w-full rounded" />;
  if (error) return <p className="text-[12px] text-[var(--ds-danger)]">{(error as Error).message}</p>;
  if (!defs.length) {
    return (
      <p className="text-[12px] text-text-muted">
        No custom fields defined for {entityType === 'deal' ? 'opportunities' : `${entityType}s`} yet.
        Add them in CRM Settings.
      </p>
    );
  }

  const setValue = (def: FieldDef, value: any) => {
    setDraft({ ...current, [def.id]: value });
  };

  const inputCls =
    'w-full bg-surface border border-border/70 rounded-[var(--radius-control)] text-[13px] font-medium text-text-main py-2 px-3 focus:outline-none focus:border-[var(--primary)] transition-all';

  return (
    <div className="space-y-3">
      {defs.map((def) => {
        const value = current[def.id] ?? current[def.label] ?? '';
        const type = def.type === 'dropdown' ? 'select' : def.type === 'checkbox' ? 'boolean' : def.type;
        return (
          <div key={def.id} className="flex flex-col">
            <label className="text-[12px] font-semibold text-text-muted mb-1.5">
              {def.label}
              {def.required ? ' *' : ''}
            </label>
            {type === 'boolean' ? (
              <button
                type="button"
                onClick={() => setValue(def, !(value === true || value === 'true'))}
                className={`relative w-10 h-5 rounded-full transition-all shrink-0 ${value === true || value === 'true' ? 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] border-transparent' : 'bg-border'}`}
                aria-label={def.label}
              >
                <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-[var(--surface)] shadow-sm transition-all ${value === true || value === 'true' ? 'left-5' : 'left-0.5'}`} />
              </button>
            ) : type === 'select' ? (
              <select value={String(value)} onChange={(e) => setValue(def, e.target.value)} className={inputCls}>
                <option value="">—</option>
                {parseOptions(def.optionsJson).map((opt) => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </select>
            ) : (
              <input
                type={type === 'number' ? 'number' : type === 'date' ? 'date' : type === 'url' ? 'url' : 'text'}
                value={String(value)}
                onChange={(e) => setValue(def, type === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value)}
                placeholder={def.label}
                className={inputCls}
              />
            )}
          </div>
        );
      })}
      {draft && (
        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => setDraft(null)}
            className="px-3 py-1.5 border border-border rounded-[var(--radius-control)] text-[12px] font-semibold text-text-main hover:bg-surface-hover transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={save.isPending}
            onClick={() => save.mutate(current)}
            className="px-4 py-1.5 bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] border-transparent text-[var(--text-main)] rounded-[var(--radius-control)] text-[12px] font-semibold hover:opacity-90 transition-opacity disabled:opacity-50"
          >
            {save.isPending ? 'Saving…' : 'Save custom fields'}
          </button>
        </div>
      )}
      <span className="hidden">{entityId}</span>
    </div>
  );
}
