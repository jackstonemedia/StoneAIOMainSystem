import type { ReactNode } from 'react';

/**
 * Shared profile shell strip (Jack 2027-01-01): contact, deal, and
 * company profiles share the same identity/property/composer/timeline
 * elements; each type adds ONE section-specific strip with the numbers
 * that matter for that use case. Real data only — callers omit items
 * with no value instead of faking them.
 */
export interface ProfileStripItem {
  label: string;
  value: ReactNode;
  hint?: string;
  danger?: boolean;
}

export function ProfileStrip({ title, items, children }: { title: string; items: ProfileStripItem[]; children?: ReactNode }) {
  const shown = items.filter((i) => i.value !== null && i.value !== undefined && i.value !== '');
  if (shown.length === 0 && !children) return null;
  return (
    <section aria-label={title} className="rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
      <p className="text-caption font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">{title}</p>
      {shown.length > 0 && (
        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 lg:grid-cols-4">
          {shown.map((item) => (
            <div key={item.label} className="min-w-0">
              <dt className="text-caption text-[var(--text-muted)]">{item.label}</dt>
              <dd title={typeof item.value==='string'?item.value:undefined} className={`truncate text-body-lg font-semibold tabular-nums ${item.danger ? 'text-[var(--ds-danger)]' : 'text-[var(--text-main)]'}`}>
                {item.value}
              </dd>
              {item.hint && <dd className="truncate text-caption text-[var(--text-muted)]">{item.hint}</dd>}
            </div>
          ))}
        </dl>
      )}
      {children}
    </section>
  );
}

/** Stage progress: one segment per pipeline stage, filled up to current. */
export function StageProgress({
  stages,
  currentId,
  onSelect,
}: {
  stages: { id: string; name: string; color?: string }[];
  currentId?: string;
  onSelect?: (stageId: string) => void;
}) {
  if (stages.length === 0) return null;
  const currentIndex = Math.max(0, stages.findIndex((s) => s.id === currentId));
  return (
    <div className="mt-3">
      <div className="flex gap-1" role="list" aria-label="Pipeline progress">
        {stages.map((stage, i) => (
          <button
            key={stage.id}
            type="button"
            role="listitem"
            disabled={!onSelect}
            onClick={() => onSelect?.(stage.id)}
            title={stage.name}
            aria-label={`Move to ${stage.name}`}
            aria-current={i === currentIndex || undefined}
            className={`h-1.5 flex-1 rounded-full transition-colors ${onSelect ? 'cursor-pointer hover:opacity-80' : 'cursor-default'}`}
            style={{ backgroundColor: i <= currentIndex ? stage.color || 'var(--text-main)' : 'var(--border)' }}
          />
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-caption text-[var(--text-muted)]">
        <span className="truncate">{stages[0]?.name}</span>
        <span className="font-medium text-[var(--text-main)]">{stages[currentIndex]?.name}</span>
        <span className="truncate">{stages[stages.length - 1]?.name}</span>
      </div>
    </div>
  );
}
