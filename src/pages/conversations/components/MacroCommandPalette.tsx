/**
 * Row command palette (CmdK / row command button) — context-first:
 * the caller orders groups so the open/selected conversation's actions
 * come first, then triage, AI, labels, assignment, creation, and the
 * Texts design actions last. Type to filter, ↑/↓ + Enter, Esc closes.
 * Motion: modal 160ms ease-out, no bounce (macro-inbox.css).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Search } from 'lucide-react';
import { Button, TextField } from '../../../components/shared';
import { commandMatches } from './macroInboxModel';

export interface PaletteItem {
  id: string;
  label: string;
  hint?: string;
  shortcut?: string;
  icon?: ReactNode;
  disabled?: boolean;
  onSelect: () => void;
}
export interface PaletteGroup {
  label: string;
  items: PaletteItem[];
}

export default function MacroCommandPalette({
  title,
  groups,
  onClose,
}: {
  title: string;
  groups: PaletteGroup[];
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const visible = useMemo(
    () =>
      groups
        .map((g) => ({
          label: g.label,
          items: g.items.filter((i) => commandMatches(i.label, g.label, query)),
        }))
        .filter((g) => g.items.length > 0),
    [groups, query],
  );
  const flat = useMemo(() => visible.flatMap((g) => g.items), [visible]);

  useEffect(() => { inputRef.current?.focus(); }, []);
  useEffect(() => { setActive(0); }, [query]);
  useEffect(() => {
    listRef.current
      ?.querySelector('[data-active="true"]')
      ?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const run = (item: PaletteItem) => {
    if (item.disabled) return;
    onClose();
    item.onSelect();
  };

  return (
    <div className="mi-palette-overlay" role="presentation" onClick={onClose}>
      <div
        className="mi-palette"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { e.preventDefault(); onClose(); }
          else if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(flat.length - 1, a + 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(0, a - 1));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            const item = flat[active];
            if (item) run(item);
          }
        }}
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--mi-border)] px-4">
          <Search className="h-4 w-4 shrink-0 text-[var(--mi-muted)]" aria-hidden />
          <TextField
            ref={inputRef}
            className="mi-borderless flex-1"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={title}
            aria-label={title}
          />
          <span className="mi-kbd">esc</span>
        </div>
        <div ref={listRef} className="max-h-[52vh] overflow-y-auto p-1.5" role="listbox" aria-label="Actions">
          {flat.length === 0 && (
            <p className="px-3 py-6 text-center text-[13px] text-[var(--mi-muted)]">
              No actions match “{query}”.
            </p>
          )}
          {visible.map((group) => (
            <div key={group.label} className="mb-1">
              <p className="px-3 pb-1 pt-2.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--mi-muted)]">
                {group.label}
              </p>
              {group.items.map((item) => {
                const idx = flat.indexOf(item);
                return (
                  <Button
                    key={item.id}
                    className="mi-palette-item"
                    data-active={idx === active || undefined}
                    role="option"
                    aria-selected={idx === active}
                    disabled={item.disabled}
                    title={item.hint}
                    onMouseEnter={() => setActive(idx)}
                    onClick={() => run(item)}
                  >
                    <span className="flex w-5 shrink-0 items-center justify-center text-[var(--mi-muted)]">
                      {item.icon}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-left">{item.label}</span>
                    {item.hint && (
                      <span className="shrink-0 text-[12px] text-[var(--mi-muted)]">{item.hint}</span>
                    )}
                    {item.shortcut && <span className="mi-kbd shrink-0">{item.shortcut}</span>}
                  </Button>
                );
              })}
            </div>
          ))}
        </div>
        <div className="flex items-center gap-4 border-t border-[var(--mi-border)] px-4 py-2.5 text-[12px] text-[var(--mi-muted)]">
          <span><span className="mi-kbd">↑↓</span> navigate</span>
          <span><span className="mi-kbd">↵</span> run</span>
          <span><span className="mi-kbd">esc</span> close</span>
          <span className="ml-auto hidden sm:inline">J/K move · X select · ⌘K actions</span>
        </div>
      </div>
    </div>
  );
}
