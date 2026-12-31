import { useState, useEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  MagnifyingGlass as Search, Command, X, Users, FolderSimple as Briefcase, Plus,
  Buildings as Building2, CheckSquare, ChatCircle as MessageSquare,
  CalendarBlank as Calendar, FileText, CircleNotch as Loader2,
} from '../shared/icons';
import { apiFetch } from '../../lib/apiClient';

interface PaletteItem {
  type: string;
  label: string;
  subtitle?: string;
  url?: string;
  icon: any;
  hint?: string;
  group?: string;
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
  { type: 'Navigation', label: 'Go to Dashboard', url: '/dashboard', icon: FileText, hint: 'G D' },
  { type: 'Navigation', label: 'Go to Inbox', url: '/conversations', icon: MessageSquare, hint: 'G I' },
  { type: 'Navigation', label: 'Go to Email Marketing', url: '/email-marketing', icon: FileText, hint: 'G E' },
  { type: 'Navigation', label: 'Go to Workflows', url: '/automations', icon: FileText, hint: 'G W' },
  { type: 'Navigation', label: 'Go to Settings', url: '/settings', icon: FileText, hint: 'G S' },
  { type: 'Action', label: 'Create new Contact', url: '/crm/contacts?new=true', icon: Plus },
  { type: 'Action', label: 'Create new Opportunity', url: '/crm/opportunities?new=true', icon: Plus },
  { type: 'Action', label: 'Create new Estimate', url: '/sales/estimates?new=1', icon: Plus },
  { type: 'Action', label: 'Create new Job', url: '/sales/jobs?new=1', icon: Plus },
  { type: 'Action', label: 'Create new Invoice', url: '/sales/invoices?new=1', icon: Plus },
  { type: 'Navigation', label: 'Go to Estimates', url: '/sales/estimates', icon: FileText },
  { type: 'Navigation', label: 'Go to Jobs', url: '/sales/jobs', icon: Briefcase, hint: 'G J' },
  { type: 'Navigation', label: 'Go to Invoices', url: '/sales/invoices', icon: FileText },
  { type: 'Navigation', label: 'Go to Contacts', url: '/crm/contacts', icon: Users, hint: 'G C' },
  { type: 'Navigation', label: 'Go to Opportunities', url: '/crm/opportunities', icon: Briefcase, hint: 'G O' },
  { type: 'Navigation', label: 'Go to Conversations', url: '/conversations', icon: MessageSquare },
  { type: 'Navigation', label: 'Go to Calendar', url: '/business/calendar', icon: Calendar, hint: 'G L' },
  { type: 'Navigation', label: 'Go to AI Agent', url: '/assistant', icon: MessageSquare, hint: 'G A' },
  { type: 'Navigation', label: 'Go to Campaigns', url: '/email-marketing/campaigns', icon: FileText },
  { type: 'Navigation', label: 'Go to Audience', url: '/email-marketing/audience', icon: Users },
  { type: 'Navigation', label: 'Go to Templates', url: '/email-marketing/templates', icon: FileText },
  { type: 'Navigation', label: 'Go to Tables', url: '/automations/tables', icon: FileText },
  { type: 'Navigation', label: 'Go to Billing & Plans', url: '/settings?tab=billing', icon: FileText },
];

/**
 * Context-first palette (Phase 1): with no query, actions for the
 * page you are on come first ("For this page"), then remaining
 * create actions, then navigation (current page excluded).
 */
const CONTEXT_LABELS: Array<[RegExp, string[]]> = [
  [/^\/crm\/opportunities/, ['Create new Opportunity', 'Create new Contact', 'Go to Contacts']],
  [/^\/crm/, ['Create new Contact', 'Create new Opportunity', 'Go to Opportunities']],
  [/^\/sales\/jobs/, ['Create new Job', 'Create new Invoice', 'Create new Estimate']],
  [/^\/sales\/invoices/, ['Create new Invoice', 'Create new Job', 'Create new Estimate']],
  [/^\/sales/, ['Create new Estimate', 'Create new Job', 'Create new Invoice']],
  [/^\/(conversations|inbox)/, ['Go to Contacts', 'Create new Contact', 'Go to Dashboard']],
  [/^\/email-marketing/, ['Go to Campaigns', 'Go to Audience', 'Go to Templates']],
  [/^\/automations/, ['Go to Workflows', 'Go to Tables', 'Create new Contact']],
  [/^\/business\/calendar/, ['Go to Contacts', 'Create new Contact', 'Go to Dashboard']],
  [/^\/assistant/, ['Go to Dashboard', 'Go to Inbox', 'Create new Contact']],
  [/^\/settings/, ['Go to Billing & Plans', 'Go to Dashboard']],
  [/^\/dashboard/, ['Create new Contact', 'Create new Estimate', 'Go to Inbox']],
];

export function paletteItemsForPath(pathname: string): PaletteItem[] {
  const byLabel = new Map(QUICK_ACTIONS.map((i) => [i.label, i]));
  const contextLabels =
    CONTEXT_LABELS.find(([re]) => re.test(pathname))?.[1] ??
    ['Create new Contact', 'Create new Estimate', 'Go to Dashboard'];
  const used = new Set<string>();
  const take = (labels: string[], group: string) =>
    labels
      .map((l) => byLabel.get(l))
      .filter((i): i is PaletteItem => !!i && !used.has(i.label))
      .map((i) => { used.add(i.label); return { ...i, group }; });
  const context = take(contextLabels, 'For this page');
  const actions = take(
    QUICK_ACTIONS.filter((i) => i.type === 'Action').map((i) => i.label),
    'Actions',
  );
  const nav = QUICK_ACTIONS
    .filter((i) => i.type === 'Navigation' && !used.has(i.label) && i.url?.split('?')[0] !== pathname)
    .map((i) => ({ ...i, group: 'Go to' }));
  return [...context, ...actions, ...nav];
}

export default function CommandPalette({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const location = useLocation();
  const defaultItems = useMemo(() => paletteItemsForPath(location.pathname), [location.pathname]);
  const [results, setResults] = useState<PaletteItem[]>(defaultItems);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const navigate = useNavigate();
  const requestSeq = useRef(0);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        if (isOpen) { onClose(); } else { document.dispatchEvent(new CustomEvent('open-command-palette')); }
      }
      if (e.key === 'Escape' && isOpen) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    setActive(0);
    const q = query.trim();
    if (q.length < 2) {
      setResults(defaultItems);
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
  }, [query, isOpen, defaultItems]);

  if (!isOpen) return null;

  const choose = (item: PaletteItem) => {
    if (item.url) navigate(item.url);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center pt-[10vh] px-4 bg-[var(--ds-overlay)]" onClick={onClose} role="dialog" aria-modal="true" aria-label="Command palette">
      <div
        className="animate-modal-in w-full max-w-2xl rounded-[var(--radius-modal)] shadow-[var(--shadow-luxury)] overflow-hidden flex flex-col bg-[var(--ds-panel)] border border-[var(--ds-border)]"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center px-4 h-[var(--ds-header-h)] border-b border-[var(--ds-border)] shrink-0">
          <Search className="w-[18px] h-[18px] shrink-0 text-[var(--ds-text-muted)]" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => results.length ? (a + 1) % results.length : 0); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => results.length ? (a - 1 + results.length) % results.length : 0); }
              if (e.key === 'Home') { e.preventDefault(); setActive(0); }
              if (e.key === 'End') { e.preventDefault(); setActive(Math.max(0, results.length - 1)); }
              if (e.key === 'Enter' && results[active]) choose(results[active]);
            }}
            placeholder="Search contacts, companies, opportunities, tasks, conversations…"
            aria-label="Search"
            className="w-full h-full bg-transparent border-none outline-none px-3 text-body-lg text-[var(--ds-text)] placeholder:text-[var(--ds-text-muted)]"
          />
          {loading && <Loader2 className="w-4 h-4 animate-spin shrink-0 text-[var(--ds-text-muted)]" />}
          <button onClick={onClose} aria-label="Close" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--ds-text-secondary)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-text)] transition-colors duration-100 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ds-focus-ring)]">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-1.5" role="listbox" aria-label="Results">
          {loading && results.length === 0 ? (
            <div aria-hidden>
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="flex min-h-[44px] items-center gap-2.5 px-2.5">
                  <div className="skeleton h-4 w-4 shrink-0" />
                  <div className="skeleton h-3.5 w-48 max-w-[60%]" />
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="p-8 text-center text-body text-[var(--ds-text-muted)]">
              Search failed: {error}
            </div>
          ) : results.length === 0 && !loading ? (
            <div className="p-8 text-center text-body text-[var(--ds-text-muted)]">
              No results found for "{query}"
            </div>
          ) : (
            results.map((item, i) => (
              <div key={`${item.type}-${item.url}-${i}`}>
              {item.group && item.group !== results[i - 1]?.group && (
                <p className="px-2.5 pt-[18px] pb-1.5 text-body font-medium leading-5 tracking-[0.02em] text-[var(--ds-text-secondary)] first:pt-2">{item.group}</p>
              )}
              <button
                onClick={() => choose(item)}
                onMouseEnter={() => setActive(i)}
                role="option"
                aria-selected={i === active}
                className={`w-full flex items-center gap-2.5 px-2.5 min-h-[44px] py-1 rounded-[var(--radius-row)] text-left transition-colors duration-100 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ds-focus-ring)] ${i === active ? 'bg-[var(--ds-selected)]' : 'hover:bg-[var(--ds-hover)]'}`}
              >
                <span className="flex w-4 shrink-0 items-center justify-center text-[var(--ds-text-muted)]">
                  <item.icon className="w-4 h-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-row ${i === active ? 'font-medium text-[var(--ds-text)]' : 'font-medium text-[var(--ds-text-secondary)]'}`}>{item.label}</span>
                  <span className="block truncate text-caption text-[var(--ds-text-muted)]">
                    {item.type}{item.subtitle ? ` · ${item.subtitle}` : ''}
                  </span>
                </span>
                {item.hint && <span aria-hidden className="shrink-0 pl-4 text-caption text-[var(--ds-text-muted)]">{item.hint}</span>}
              </button>
              </div>
            ))
          )}
        </div>

        <div className="px-4 h-9 flex items-center gap-4 border-t border-[var(--ds-border)] text-caption text-[var(--ds-text-muted)] shrink-0">
          <span className="flex items-center gap-1"><Command className="w-3 h-3" /> K to open</span>
          <span>↑↓ to navigate</span>
          <span>Enter to open</span>
          <span>Esc to close</span>
        </div>
      </div>
    </div>
  );
}
