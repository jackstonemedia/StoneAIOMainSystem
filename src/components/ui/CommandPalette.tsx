import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search, Command, X, Users, Briefcase, Plus, Building2, CheckSquare,
  MessageSquare, Calendar, FileText, Loader2,
} from 'lucide-react';
import { apiFetch } from '../../lib/apiClient';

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

  if (!isOpen) return null;

  const choose = (item: PaletteItem) => {
    if (item.url) navigate(item.url);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center pt-[10vh] px-4" style={{ background: 'rgba(0,0,0,0.5)' }} onClick={onClose}>
      <div
        className="w-full max-w-2xl rounded-xl shadow-2xl overflow-hidden flex flex-col"
        style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center px-4 border-b" style={{ borderColor: 'var(--border)' }}>
          <Search className="w-5 h-5 shrink-0" style={{ color: 'var(--text-muted)' }} />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(a + 1, results.length - 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
              if (e.key === 'Enter' && results[active]) choose(results[active]);
            }}
            placeholder="Search contacts, companies, opportunities, tasks, conversations…"
            className="w-full h-14 bg-transparent border-none outline-none px-3 text-lg"
            style={{ color: 'var(--text-main)' }}
          />
          {loading && <Loader2 className="w-5 h-5 animate-spin shrink-0" style={{ color: 'var(--text-muted)' }} />}
          <button onClick={onClose} className="p-2 rounded-lg hover:bg-black/10 transition-colors">
            <X className="w-5 h-5" style={{ color: 'var(--text-muted)' }} />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2">
          {error ? (
            <div className="p-8 text-center" style={{ color: 'var(--text-muted)' }}>
              Search failed: {error}
            </div>
          ) : results.length === 0 && !loading ? (
            <div className="p-8 text-center" style={{ color: 'var(--text-muted)' }}>
              No results found for "{query}"
            </div>
          ) : (
            results.map((item, i) => (
              <button
                key={`${item.type}-${item.url}-${i}`}
                onClick={() => choose(item)}
                onMouseEnter={() => setActive(i)}
                className="w-full flex items-center gap-3 px-3 py-3 rounded-lg text-left transition-colors"
                style={{ background: i === active ? 'var(--surface-hover, rgba(127,127,127,0.12))' : 'transparent' }}
              >
                <div className="w-8 h-8 rounded bg-primary/10 flex items-center justify-center shrink-0" style={{ color: 'var(--primary)' }}>
                  <item.icon className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="font-medium text-sm truncate" style={{ color: 'var(--text-main)' }}>{item.label}</div>
                  <div className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
                    {item.type}{item.subtitle ? ` · ${item.subtitle}` : ''}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>

        <div className="px-4 py-2 text-xs flex items-center gap-4 border-t" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)', background: 'var(--bg)' }}>
          <span className="flex items-center gap-1"><Command className="w-3 h-3" /> K to open</span>
          <span>↑↓ to navigate</span>
          <span>Enter to open</span>
          <span>Esc to close</span>
        </div>
      </div>
    </div>
  );
}
