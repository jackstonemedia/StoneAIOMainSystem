import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search, Command, X, Users, Briefcase, Plus, Building2, CheckSquare,
  MessageSquare, Calendar, FileText, Loader2,
} from 'lucide-react';
import { apiFetch } from '../../lib/apiClient';
import { useEscapeClose, useFocusTrap, useOverlayPresence, useScrollLock } from '../shared/overlay';
import { cn } from '../../lib/utils';

interface PaletteItem {
  type: string;
  label: string;
  subtitle?: string;
  url?: string;
  icon: any;
}

const TYPE_META: Record<string, { label: string; icon: any }> = {
  contact: { label: 'Contact', icon: Users },
  company: { label: 'Company', icon: Building2 },
  opportunity: { label: 'Opportunity', icon: Briefcase },
  task: { label: 'Task', icon: CheckSquare },
  conversation: { label: 'Conversation', icon: MessageSquare },
  appointment: { label: 'Appointment', icon: Calendar },
  document: { label: 'Document', icon: FileText },
};

const QUICK_ACTIONS: PaletteItem[] = [
  { type: 'Action', label: 'Create new Contact', url: '/crm/contacts?new=true', icon: Plus },
  { type: 'Action', label: 'Create new Opportunity', url: '/crm/opportunities?new=true', icon: Plus },
  { type: 'Action', label: 'Create new Estimate', url: '/sales/estimates?new=1', icon: Plus },
  { type: 'Action', label: 'Create new Job', url: '/sales/jobs?new=1', icon: Plus },
  { type: 'Action', label: 'Create new Invoice', url: '/sales/invoices?new=1', icon: Plus },
  { type: 'Navigation', label: 'Go to Estimates', url: '/sales/estimates', icon: FileText },
  { type: 'Navigation', label: 'Go to Jobs', url: '/sales/jobs', icon: Briefcase },
  { type: 'Navigation', label: 'Go to Invoices', url: '/sales/invoices', icon: FileText },
  { type: 'Navigation', label: 'Go to Contacts', url: '/crm/contacts', icon: Users },
  { type: 'Navigation', label: 'Go to Opportunities', url: '/crm/opportunities', icon: Briefcase },
  { type: 'Navigation', label: 'Go to Conversations', url: '/conversations', icon: MessageSquare },
  { type: 'Navigation', label: 'Go to Calendar', url: '/business/calendar', icon: Calendar },
];

export default function CommandPalette({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PaletteItem[]>(QUICK_ACTIONS);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const navigate = useNavigate();
  const requestSeq = useRef(0);
  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const { mounted, closing } = useOverlayPresence(isOpen, 120);
  useEscapeClose(isOpen, onClose);
  useFocusTrap(panelRef, isOpen);
  useScrollLock(isOpen);
  useEffect(() => { if (isOpen) { setQuery(''); setActive(0); } }, [isOpen]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-palette-idx="${active}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        if (isOpen) { onClose(); } else { document.dispatchEvent(new CustomEvent('open-command-palette')); }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    setActive(0);
    const q = query.trim();
    if (q.length < 2) {
      setResults(QUICK_ACTIONS);
      setLoading(false);
      setError(null);
      return;
    }
    const seq = ++requestSeq.current;
    setLoading(true);
    const debounce = setTimeout(async () => {
      try {
        const res = await apiFetch(`/api/search?q=${encodeURIComponent(q)}`);
        const body = await res.json();
        if (seq !== requestSeq.current) return;
        setResults((body.results ?? []).map((r: any) => ({
          type: TYPE_META[r.type]?.label ?? r.type,
          label: r.title,
          subtitle: r.subtitle,
          url: r.url,
          icon: TYPE_META[r.type]?.icon ?? Search,
        })));
        setError(null);
      } catch (err: any) {
        if (seq !== requestSeq.current) return;
        setResults([]);
        setError(err?.message || 'Search failed');
      } finally {
        if (seq === requestSeq.current) setLoading(false);
      }
    }, 200);
    return () => clearTimeout(debounce);
  }, [query, isOpen]);

  if (!mounted) return null;

  const choose = (item: PaletteItem) => {
    if (item.url) navigate(item.url);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center pt-[10vh] px-4 bg-[var(--ds-overlay)]" onClick={onClose}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Search everything"
        tabIndex={-1}
        className={cn('w-full max-w-2xl rounded-[var(--radius-panel)] shadow-[var(--shadow-luxury)] overflow-hidden flex flex-col bg-[var(--surface)] border border-[var(--border)] outline-none',
          closing ? 'animate-scale-out' : 'animate-scale-in')}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center px-4 border-b border-[var(--border)]">
          <Search className="w-4 h-4 shrink-0 text-[var(--text-muted)]" aria-hidden />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(a + 1, results.length - 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
              if (e.key === 'Home') { e.preventDefault(); setActive(0); }
              if (e.key === 'End') { e.preventDefault(); setActive(Math.max(results.length - 1, 0)); }
              if (e.key === 'Enter' && results[active]) choose(results[active]);
            }}
            placeholder="Search contacts, companies, opportunities, tasks, conversations…"
            aria-label="Search everything"
            role="combobox"
            aria-expanded={results.length > 0}
            aria-controls="command-palette-list"
            aria-activedescendant={results[active] ? `command-palette-item-${active}` : undefined}
            className="w-full h-12 bg-transparent border-none outline-none px-3 text-[length:var(--text-body-lg)] text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
          />
          {loading && <Loader2 className="w-4 h-4 animate-spin shrink-0 text-[var(--text-muted)]" aria-hidden />}
          <button type="button" aria-label="Close search" onClick={onClose} className="p-1.5 rounded-[var(--radius-control)] text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--surface-hover)] transition-colors duration-100 cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--ds-focus-ring)]">
            <X className="w-4 h-4" aria-hidden />
          </button>
        </div>

        <div ref={listRef} id="command-palette-list" role="listbox" aria-label="Results" className="max-h-[60vh] overflow-y-auto p-1.5">
          {error ? (
            <div role="alert" className="p-8 text-center text-body text-[var(--text-muted)]">
              Search failed: {error}
            </div>
          ) : results.length === 0 && !loading ? (
            <div className="p-8 text-center text-body text-[var(--text-muted)]">
              No results found for "{query}"
            </div>
          ) : (
            results.map((item, i) => (
              <button
                key={`${item.type}-${item.url}-${i}`}
                id={`command-palette-item-${i}`}
                data-palette-idx={i}
                role="option"
                aria-selected={i === active}
                tabIndex={-1}
                onClick={() => choose(item)}
                onMouseEnter={() => setActive(i)}
                className={cn('w-full flex items-center gap-3 px-3 py-2 rounded-[var(--radius-control)] text-left transition-colors duration-100 cursor-pointer',
                  i === active ? 'bg-[var(--surface-hover)] shadow-[inset_2px_0_0_var(--text-main)]' : 'bg-transparent')}
              >
                <div className="w-7 h-7 rounded-[var(--radius-control)] bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] flex items-center justify-center shrink-0">
                  <item.icon className="w-4 h-4" aria-hidden />
                </div>
                <div className="min-w-0">
                  <div className="font-medium text-body truncate text-[var(--text-main)]">{item.label}</div>
                  <div className="text-caption truncate text-[var(--text-muted)]">
                    {item.type}{item.subtitle ? ` · ${item.subtitle}` : ''}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>

        <div className="px-4 py-2 text-caption flex items-center gap-4 border-t border-[var(--border)] text-[var(--text-muted)] bg-[var(--bg)]">
          <span className="flex items-center gap-1"><Command className="w-3 h-3" aria-hidden /> K to open</span>
          <span>↑↓ to navigate</span>
          <span>Enter to open</span>
          <span>Esc to close</span>
        </div>
      </div>
    </div>
  );
}
