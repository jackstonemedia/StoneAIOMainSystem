import { useState, useRef, useEffect } from 'react';
import { NavLink, useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import {
  LayoutDashboard, Bell,
  BarChart3, Reply, FileText,
  Settings, ChevronDown, Zap,
  Users, Calendar, Star, MessageSquare,
  LogOut, ChevronsUpDown, List, PanelLeftClose, PanelLeftOpen,
  Building2, Briefcase, AlignEndVertical, ListFilter, Mail, MessageSquareText,
  AppWindow, Share2, CheckSquare, LayoutList, Sparkles, Megaphone,
  Shield, History, Package, Bot, Receipt, Network, Lock, PaintBucket, Key, Link2, Table2, GitMerge, Play, Target, MailOpen, CreditCard, Check, Plus, Copy, LifeBuoy , Search
} from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../../lib/apiClient';
import { getSelectedWorkspaceId, setSelectedWorkspaceId } from '../../lib/workspaceSelection';
import { IS_DEV_AUTH_BYPASS } from '../../lib/clerkConfig';
import { FEATURES } from '../../config/features';
import { SUPPORT_URL } from '../../lib/community';

interface SidebarProps {
  mobileOpen?: boolean;
  setMobileOpen?: (open: boolean) => void;
}

export default function Sidebar({ mobileOpen, setMobileOpen }: SidebarProps = {}) {
  const navigate = useNavigate();
  const location = useLocation();

  const isAssistant = location.pathname.startsWith('/assistant');
  const [collapsed, setCollapsed] = useState(() => isAssistant);
  const prevIsAssistantRef = useRef(isAssistant);
  const userCollapsedOutsideAssistantRef = useRef(false);

  useEffect(() => {
    if (isAssistant && !prevIsAssistantRef.current) {
      setCollapsed(true);
    } else if (!isAssistant && prevIsAssistantRef.current) {
      setCollapsed(userCollapsedOutsideAssistantRef.current);
    }
    prevIsAssistantRef.current = isAssistant;
  }, [isAssistant]);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  // Phase 1 shell: 220px sidebar, drag-resizable 180-320, persisted.
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    try {
      const v = Number(localStorage.getItem('stone-sidebar-w'));
      return v >= 180 && v <= 320 ? v : 220;
    } catch { return 220; }
  });
  const setWidth = (w: number) => {
    const clamped = Math.min(320, Math.max(180, Math.round(w)));
    setSidebarWidth(clamped);
    try { localStorage.setItem('stone-sidebar-w', String(clamped)); } catch { /* best-effort */ }
  };
  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sidebarWidth;
    const onMove = (ev: PointerEvent) => setWidth(startW + ev.clientX - startX);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };
  const [upgradeExpanded, setUpgradeExpanded] = useState(false);
  const [searchParams] = useSearchParams();
  
  const queryClient = useQueryClient();

  // Access Clerk without hooks so this works both inside and outside ClerkProvider
  const clerkInstance = (window as any).Clerk;
  const user = IS_DEV_AUTH_BYPASS
    ? { id: 'test_user_new', firstName: 'Dev', fullName: 'Dev User', emailAddresses: [{ emailAddress: 'dev@stoneaio.com' }], imageUrl: null as string | null }
    : clerkInstance?.user ?? null;

  const signOut = async (opts?: any) => {
    if (IS_DEV_AUTH_BYPASS) { window.location.href = '/login'; return; }
    await clerkInstance?.signOut(opts);
  };

  const fullName = user?.fullName || user?.emailAddresses?.[0]?.emailAddress || 'User';

  // ── Workspaces (complete-platform item 4) ────────────────────────────────
  // The list comes from the server (isCurrent = the middleware-resolved id,
  // which honours the selection header this fetch itself sends).
  const { data: workspaces } = useQuery({
    queryKey: ['workspaces'],
    queryFn: async () => {
      const r = await apiFetch('/api/workspaces');
      return (await r.json()) as Array<{ id: string; name: string; plan: string; effectivePlan?: string; entitlementSource?: string; role: string; isCurrent: boolean }>;
    },
    staleTime: 60_000,
  });
  const currentWorkspace = workspaces?.find((w) => w.isCurrent) ?? workspaces?.[0] ?? null;
  // Profile sublabel = the plan they're actually on (real entitlement:
  // paid vs beta grant vs platform-admin Complete), not workspace name.
  const planLabel = (() => {
    const plan = (currentWorkspace?.effectivePlan ?? currentWorkspace?.plan ?? 'free').toLowerCase();
    const name = plan === 'complete' || plan === 'ultra' || plan === 'team' ? 'Complete'
      : plan === 'plus' || plan === 'pro' ? 'Plus'
      : plan === 'basic' || plan === 'starter' ? 'Basic' : 'Free';
    return `${name} Plan`;
  })();
  const [copiedUserId, setCopiedUserId] = useState(false);
  const copyUserId = async () => {
    if (!user?.id) return;
    try { await navigator.clipboard.writeText(user.id); setCopiedUserId(true); setTimeout(() => setCopiedUserId(false), 2000); } catch { /* clipboard unavailable */ }
  };
  const [creatingWorkspace, setCreatingWorkspace] = useState(false);
  const [newWorkspaceName, setNewWorkspaceName] = useState('');
  const [createWorkspaceError, setCreateWorkspaceError] = useState('');

  const switchWorkspace = (id: string) => {
    setSelectedWorkspaceId(id);
    setProfileMenuOpen(false);
    // Full reload: every query re-resolves against the new workspace.
    window.location.reload();
  };

  const createWorkspace = async () => {
    const name = newWorkspaceName.trim();
    if (!name) return;
    setCreateWorkspaceError('');
    try {
      const r = await apiFetch('/api/workspaces', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      const created = await r.json();
      setSelectedWorkspaceId(created.id);
      window.location.reload();
    } catch (err: any) {
      setCreateWorkspaceError(err?.message || 'Could not create workspace');
    }
  };

  const navGroups = [
    {
      label: 'Workspace',
      items: [
        {
          name: 'Dashboard',
          hint: 'G D',
          path: '/dashboard',
          icon: LayoutDashboard,
        },
        { 
          name: 'CRM',
          hint: 'G C',          
          path: '/crm/contacts',       
          icon: Users,
          subItems: [
            { name: 'Contacts', path: '/crm/contacts' },
            { name: 'Opportunities', path: '/crm/opportunities' },
            { name: 'Companies', path: '/crm/companies' },
            { name: 'Tasks', path: '/crm/tasks' },
            { name: 'Documents', path: '/crm/documents' },
            { name: 'Smart Lists', path: '/crm/smart-lists' }
          ]
        },
        {
          name: 'Sales',
          path: '/sales/estimates',
          icon: Receipt,
          subItems: [
            { name: 'Estimates', path: '/sales/estimates' },
            { name: 'Jobs', path: '/sales/jobs' },
            { name: 'Invoices', path: '/sales/invoices' }
          ]
        },
        { 
          name: 'Inbox',
          hint: 'G I',
          path: '/conversations',      
          icon: MessageSquare,
        },
        ...(FEATURES.assistant ? [{
          name: 'AI Agent',
          hint: 'G A',
          path: '/assistant',
          icon: Bot,
        }] : []),
        ...(FEATURES.ads ? [{ 
          name: 'Ad Manager',   
          path: '/ads/overview',       
          icon: Megaphone,
          subItems: [
            { name: 'Overview', path: '/ads/overview' },
            { name: 'Campaigns', path: '/ads/campaigns' },
            { name: 'Reports', path: '/ads/reports' }
          ]
        }] : []),
        { 
          name: 'Calendar',
          hint: 'G L',     
          path: '/business/calendar',    
          icon: Calendar,
          subItems: [
            { name: 'Schedule',      path: '/business/calendar?view=month' },
            { name: 'Appointments',  path: '/business/calendar?view=agenda' },
            { name: 'Sync & Channels', path: '/settings?tab=outreach' },
          ]
        },
        { 
          name: 'Email Marketing',
          hint: 'G E',
          path: '/email-marketing',
          icon: MailOpen,
          subItems: [
            { name: 'Campaigns',   path: '/email-marketing/campaigns' },
            { name: 'Create with AI', path: '/email-marketing/create-with-ai' },
            { name: 'Audience',    path: '/email-marketing/audience' },
            { name: 'Automations', path: '/email-marketing/automations' },
            { name: 'Analytics',   path: '/email-marketing/analytics' },
            { name: 'Templates',   path: '/email-marketing/templates' },
            { name: 'Profile',     path: '/email-marketing/profile' },
            { name: 'Outreach Mailboxes', path: '/settings?tab=outreach' },
          ]
        },
        {
          name: 'Workflows',
          hint: 'G W',
          path: '/automations',
          icon: Zap,
          subItems: [
            { name: 'Workflows', path: '/automations' },
            { name: 'Tables', path: '/automations/tables' },
            { name: 'Releases', path: '/automations/releases' },
          ]
        },
      ]
    },
  ];

  // Page frame (Outline Step 2.4): the side menu opens the current
  // section's pages underneath it and highlights the one you are on.
  // No flyout, no extra click to reach a sub-page.
  const NavItem = ({ item }: { item: { name: string; path: string; icon: any; hint?: string; subItems?: any[] } }) => {
    const isActive = (() => {
      const [itemPath, itemQuery] = item.path.split('?');
      if (itemQuery) {
        const params = new URLSearchParams(itemQuery);
        const paramKey = Array.from(params.keys())[0];
        const paramValue = params.get(paramKey);
        return location.pathname === itemPath && searchParams.get(paramKey!) === paramValue;
      }
      if (itemPath === '/agents') return location.pathname === '/agents' && !searchParams.get('type');
      if (itemPath === '/business') return location.pathname === itemPath;
      if (itemPath === '#') return false;
      if (itemPath.startsWith('/crm/')) return location.pathname.startsWith('/crm/');
      if (itemPath.startsWith('/sales/')) return location.pathname.startsWith('/sales/');
      if (itemPath.startsWith('/email-marketing')) return location.pathname.startsWith('/email-marketing');
      if (itemPath === '/ads/overview') return location.pathname.startsWith('/ads');
      if (itemPath === '/conversations') return location.pathname.startsWith('/conversations');
      return location.pathname.startsWith(itemPath);
    })();

    const isSubActive = (sub: { name: string; path: string }) => {
      const [subPath, subQuery] = sub.path.split('?');
      if (subQuery) {
        const params = new URLSearchParams(subQuery);
        return (
          location.pathname === subPath &&
          Array.from(params.entries()).every(([k, v]) => searchParams.get(k) === v)
        );
      }
      return location.pathname === subPath || location.pathname.startsWith(`${subPath}/`);
    };

    const expanded = isActive && !!item.subItems?.length;
    return (
      <>
        <NavLink
          to={item.path}
          onClick={() => setMobileOpen?.(false)}
          aria-expanded={item.subItems ? expanded : undefined}
          className={`group relative flex items-center justify-between px-2.5 h-[var(--ds-row-h)] mx-2 mb-0.5 rounded-[var(--radius-row)] text-body-lg transition-colors duration-100 ${
            isActive
              ? 'text-[var(--ds-text)] font-semibold'
              : 'text-[var(--ds-text-secondary)] hover:text-[var(--ds-text)] hover:bg-[var(--ds-hover)] font-medium'
          } ${isActive && !item.subItems ? 'bg-[var(--ds-selected)]' : ''}`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <item.icon className="w-4 h-4 shrink-0" strokeWidth={isActive ? 2 : 1.75} />
            <span className="truncate">{item.name}</span>
          </div>
          {item.hint && !item.subItems && (
            <span aria-hidden className="text-caption text-[var(--ds-text-muted)] opacity-0 group-hover:opacity-100 transition-opacity duration-100 shrink-0">{item.hint}</span>
          )}
          {item.subItems && (
            <ChevronDown
              className={`w-3.5 h-3.5 text-[var(--ds-text-muted)] shrink-0 transition-transform duration-150 ${expanded ? 'rotate-0' : '-rotate-90'}`}
            />
          )}
        </NavLink>

        {expanded && (
          <div className="mb-1.5">
            {item.subItems!.map((sub: any) => {
              const subActive = isSubActive(sub);
              return (
                <NavLink
                  key={sub.path}
                  to={sub.path}
                  onClick={() => setMobileOpen?.(false)}
                  aria-current={subActive ? 'page' : undefined}
                  className={`flex items-center h-[var(--ds-row-h)] pl-[38px] pr-2.5 mx-2 mb-0.5 rounded-[var(--radius-row)] text-body transition-colors duration-100 ${
                    subActive
                      ? 'bg-[var(--ds-selected)] text-[var(--ds-text)] font-semibold'
                      : 'text-[var(--ds-text-secondary)] hover:text-[var(--ds-text)] hover:bg-[var(--ds-hover)] font-medium'
                  }`}
                >
                  <span className="truncate">{sub.name}</span>
                </NavLink>
              );
            })}
          </div>
        )}
      </>
    );
  };

  return (
    <>
      {/* Mobile overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm md:hidden"
          onClick={() => setMobileOpen?.(false)}
        />
      )}

      {/* ── Icon rail (50px, desktop): Stone mark, sections, utilities.
          Active section = selected fill + accent indicator (the one
          accent use in the shell besides focus/unread). ── */}
      <div
        className="hidden md:flex w-[var(--ds-rail-w)] shrink-0 flex-col items-center gap-1 py-2 border-r z-50"
        style={{ background: 'var(--ds-rail)', borderColor: 'var(--ds-border)' }}
        aria-label="Sections"
      >
        <button
          onClick={() => navigate('/dashboard')}
          className="stone-logo w-8 h-8 text-[14px] mb-2 shrink-0"
          title="Stone AIO"
          aria-label="Stone AIO — Dashboard"
        >
          S
        </button>
        {navGroups[0].items.map((item: any) => {
          const active = location.pathname.startsWith(item.path.split('?')[0].replace(/\/(contacts|estimates|overview)$/, ''));
          return (
            <NavLink
              key={item.name}
              to={item.path}
              title={item.hint ? `${item.name} (${item.hint})` : item.name}
              aria-label={item.name}
              aria-current={active ? 'page' : undefined}
              className={`relative flex items-center justify-center w-9 h-9 rounded-[var(--radius-row)] transition-colors duration-100 ${
                active
                  ? 'bg-[var(--ds-selected)] text-[var(--ds-text)]'
                  : 'text-[var(--ds-text-muted)] hover:text-[var(--ds-text)] hover:bg-[var(--ds-hover)]'
              }`}
            >
              {active && <span aria-hidden className="absolute left-[-5px] top-1/2 -translate-y-1/2 w-[3px] h-5 rounded-full bg-[var(--ds-accent)]" />}
              <item.icon className="w-[18px] h-[18px]" strokeWidth={active ? 2 : 1.75} />
            </NavLink>
          );
        })}
        <div className="mt-auto flex flex-col items-center gap-1">
          <button
            onClick={() => document.dispatchEvent(new CustomEvent('open-command-palette'))}
            className="flex items-center justify-center w-9 h-9 rounded-[var(--radius-row)] text-[var(--ds-text-muted)] hover:text-[var(--ds-text)] hover:bg-[var(--ds-hover)] transition-colors duration-100"
            title="Search (⌘K)"
            aria-label="Search"
          >
            <Search className="w-[18px] h-[18px]" strokeWidth={1.75} />
          </button>
          <button
            onClick={() => document.dispatchEvent(new CustomEvent('open-notifications'))}
            className="flex items-center justify-center w-9 h-9 rounded-[var(--radius-row)] text-[var(--ds-text-muted)] hover:text-[var(--ds-text)] hover:bg-[var(--ds-hover)] transition-colors duration-100"
            title="Notifications"
            aria-label="Notifications"
          >
            <Bell className="w-[18px] h-[18px]" strokeWidth={1.75} />
          </button>
          <button
            onClick={() => navigate('/settings')}
            className="flex items-center justify-center w-9 h-9 rounded-[var(--radius-row)] text-[var(--ds-text-muted)] hover:text-[var(--ds-text)] hover:bg-[var(--ds-hover)] transition-colors duration-100"
            title="Settings (G S)"
            aria-label="Settings"
          >
            <Settings className="w-[18px] h-[18px]" strokeWidth={1.75} />
          </button>
          <button
            onClick={() => { const next = !collapsed; setCollapsed(next); if (!isAssistant) userCollapsedOutsideAssistantRef.current = next; }}
            className="flex items-center justify-center w-9 h-9 rounded-[var(--radius-row)] text-[var(--ds-text-muted)] hover:text-[var(--ds-text)] hover:bg-[var(--ds-hover)] transition-colors duration-100"
            title={collapsed ? 'Show sidebar' : 'Hide sidebar'}
            aria-label={collapsed ? 'Show sidebar' : 'Hide sidebar'}
          >
            {collapsed
              ? <PanelLeftOpen className="w-[18px] h-[18px]" strokeWidth={1.75} />
              : <PanelLeftClose className="w-[18px] h-[18px]" strokeWidth={1.75} />}
          </button>
        </div>
      </div>

      <aside
        className={`relative flex flex-col h-full shrink-0 z-50
          fixed md:relative top-0 bottom-0 left-0
          border-r w-[280px] max-w-[85vw] md:max-w-none md:w-[var(--sbw)]
          ${collapsed ? 'md:hidden' : ''}
          ${mobileOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}
          transition-transform duration-200 md:transition-none
        `}
        style={{
          background: 'var(--ds-sidebar)',
          borderColor: 'var(--ds-border)',
          ['--sbw' as any]: `${sidebarWidth}px`,
        }}
      >
        {/* ── Header: 50px, same height/divider as the page header. ── */}
        <div className="h-[var(--ds-header-h)] border-b border-[var(--ds-border)] shrink-0 flex items-center px-3 justify-between">
          <p className="text-body-lg font-semibold tracking-tight truncate text-[var(--ds-text)]">Stone AIO</p>
          <button
            onClick={() => { setCollapsed(true); if (!isAssistant) userCollapsedOutsideAssistantRef.current = true; setMobileOpen?.(false); }}
            className="hidden md:flex w-8 h-8 rounded-[var(--radius-row)] items-center justify-center transition-colors duration-100 hover:bg-[var(--ds-hover)] shrink-0 text-[var(--ds-text-muted)] hover:text-[var(--ds-text)]"
            title="Hide sidebar"
            aria-label="Hide sidebar"
          >
            <PanelLeftClose className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* Search opens the command palette (Cmd/Ctrl+K). */}
        <div className="px-2 pt-2 pb-1 shrink-0">
          <button
            onClick={() => { setMobileOpen?.(false); document.dispatchEvent(new CustomEvent('open-command-palette')); }}
            className="flex w-full items-center gap-2.5 h-[var(--ds-row-h)] px-2.5 rounded-[var(--radius-row)] bg-[var(--ds-panel)] border border-[var(--ds-border)] text-body-lg text-[var(--ds-text-muted)] hover:bg-[var(--ds-hover)] transition-colors duration-100"
            aria-label="Search (Command K)"
          >
            <Search className="w-4 h-4 shrink-0" strokeWidth={1.75} />
            <span className="flex-1 text-left">Search</span>
            <span aria-hidden className="text-caption text-[var(--ds-text-muted)]">⌘K</span>
          </button>
        </div>

        {/* ── Scrollable Nav Body ── */}
        <nav className="flex-1 overflow-y-auto overflow-x-hidden flex flex-col">
          {/* ── Navigation groups ── */}
          <div className="flex-1 pb-2 pt-1">
            {navGroups.map((group, idx) => (
              <div key={group.label}>
                <div className={`px-4 pb-1 shrink-0 ${idx === 0 ? 'pt-2' : 'pt-4'}`}>
                  <span className="text-caption font-medium text-[var(--ds-text-muted)]">
                    {group.label}
                  </span>
                </div>
                {group.items.map((item) => <NavItem key={item.name} item={item} />)}
              </div>
            ))}
          </div>
        </nav>

        {/* ── Bottom Footer ── */}
        <div className="shrink-0 flex flex-col border-t border-[var(--ds-border)]">

          {/* ── Profile ── */}
          <div className="relative p-2">
            {profileMenuOpen && (
              <div
                className="absolute bottom-[calc(100%+2px)] left-0 right-0 rounded-[var(--radius-menu)] overflow-hidden p-1.5 z-50 animate-menu-in origin-bottom bg-[var(--ds-panel)] border border-[var(--ds-border)] shadow-[var(--shadow-luxury)]"
                role="menu"
                aria-label="Profile"
                onKeyDown={(e) => { if (e.key === 'Escape') setProfileMenuOpen(false); }}
              >
                <div className="px-3 py-2 mb-1" style={{ borderBottom: '1px solid var(--ds-border)' }}>
                  <p className="text-[12px] font-semibold" style={{ color: 'var(--ds-text)' }}>{fullName}</p>
                  <p className="text-[11px]" style={{ color: 'var(--ds-text-muted)' }}>{user?.emailAddresses?.[0]?.emailAddress ?? ''}</p>
                  <p className="text-[11px] font-semibold mt-0.5" style={{ color: 'var(--ds-text-secondary)' }}>{planLabel}</p>
                  {user?.id && (
                    <button onClick={copyUserId} className="flex items-center gap-1.5 mt-1 text-[11px] font-medium transition-colors hover:opacity-80" style={{ color: 'var(--ds-text-muted)' }} title="Copy your user ID (for platform admin setup)">
                      {copiedUserId ? <Check className="w-3 h-3" strokeWidth={2.5} /> : <Copy className="w-3 h-3" strokeWidth={2} />}
                      {copiedUserId ? 'User ID copied' : 'Copy user ID'}
                    </button>
                  )}
                </div>
                {/* Workspaces (complete-platform item 4) */}
                <div className="px-3 py-2" style={{ borderBottom: '1px solid var(--ds-border)' }}>
                  <p className="text-[10px] font-bold uppercase tracking-wide mb-1" style={{ color: 'var(--ds-text-muted)' }}>Workspaces</p>
                  {workspaces?.map((w) => (
                    <button
                      key={w.id}
                      onClick={() => { if (!w.isCurrent) switchWorkspace(w.id); }}
                      className="w-full flex items-center gap-2 px-2 h-[var(--ds-row-h)] text-body font-medium text-left rounded-[var(--radius-row)] transition-colors hover:bg-[var(--ds-hover)]"
                      style={{ color: 'var(--ds-text)' }}
                    >
                      <span className="w-4 shrink-0 flex justify-center">
                        {w.isCurrent && <Check className="w-3.5 h-3.5" strokeWidth={2.5} />}
                      </span>
                      <span className="truncate flex-1">{w.name}</span>
                      <span className="text-[10px] shrink-0" style={{ color: 'var(--ds-text-muted)' }}>{w.role}</span>
                    </button>
                  ))}
                  {creatingWorkspace ? (
                    <div className="mt-1">
                      <input
                        autoFocus
                        value={newWorkspaceName}
                        onChange={(e) => setNewWorkspaceName(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') createWorkspace(); if (e.key === 'Escape') setCreatingWorkspace(false); }}
                        placeholder="New workspace name…"
                        className="w-full px-2 py-1.5 text-[13px] rounded-lg border border-border bg-surface text-text-main focus:outline-none"
                      />
                      {createWorkspaceError && <p className="text-[11px] text-red-500 mt-1">{createWorkspaceError}</p>}
                      <div className="flex gap-2 mt-1.5">
                        <button
                          onClick={createWorkspace}
                          className="px-2.5 py-1 text-[12px] font-semibold rounded-lg bg-primary text-white"
                        >
                          Create
                        </button>
                        <button
                          onClick={() => { setCreatingWorkspace(false); setNewWorkspaceName(''); setCreateWorkspaceError(''); }}
                          className="px-2.5 py-1 text-[12px] font-medium rounded-lg"
                          style={{ color: 'var(--ds-text-secondary)' }}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      onClick={() => setCreatingWorkspace(true)}
                      className="w-full flex items-center gap-2 px-2 h-[var(--ds-row-h)] text-body font-medium rounded-[var(--radius-row)] transition-colors hover:bg-[var(--ds-hover)]"
                      style={{ color: 'var(--ds-text-secondary)' }}
                    >
                      <Plus className="w-3.5 h-3.5 shrink-0" strokeWidth={2} /> Create new workspace
                    </button>
                  )}
                </div>
                <button
                  onClick={() => { setProfileMenuOpen(false); navigate('/crm/smart-lists'); }}
                  className="w-full flex items-center gap-2.5 px-2.5 h-[var(--ds-row-h)] rounded-[var(--radius-row)] text-body-lg font-medium transition-colors hover:bg-[var(--ds-hover)]"
                  style={{ color: 'var(--ds-text-secondary)' }}
                >
                  <List className="w-[14px] h-[14px] shrink-0" strokeWidth={2} /> Smart Lists
                </button>
                <button
                  onClick={() => { setProfileMenuOpen(false); navigate('/settings?tab=billing'); }}
                  className="w-full flex items-center gap-2.5 px-2.5 h-[var(--ds-row-h)] rounded-[var(--radius-row)] text-body-lg font-medium transition-colors hover:bg-[var(--ds-hover)]"
                  style={{ color: 'var(--ds-text-secondary)' }}
                >
                  <CreditCard className="w-[14px] h-[14px] shrink-0" strokeWidth={2} /> Billing & Plans
                </button>
                <a
                  href={SUPPORT_URL}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => setProfileMenuOpen(false)}
                  className="w-full flex items-center gap-2.5 px-2.5 h-[var(--ds-row-h)] rounded-[var(--radius-row)] text-body-lg font-medium transition-colors hover:bg-[var(--ds-hover)]"
                  style={{ color: 'var(--ds-text-secondary)' }}
                >
                  <LifeBuoy className="w-[14px] h-[14px] shrink-0" strokeWidth={2} /> Support
                </a>
                <button
                  onClick={() => { setProfileMenuOpen(false); navigate('/settings'); }}
                  className="w-full flex items-center gap-2.5 px-2.5 h-[var(--ds-row-h)] rounded-[var(--radius-row)] text-body-lg font-medium transition-colors hover:bg-[var(--ds-hover)]"
                  style={{ color: 'var(--ds-text-secondary)' }}
                >
                  <Settings className="w-4 h-4 shrink-0" strokeWidth={1.75} /> Settings
                  <span aria-hidden className="ml-auto text-caption text-[var(--ds-text-muted)]">G S</span>
                </button>
                <div className="my-1" style={{ height: '1px', background: 'var(--ds-border)' }} />
                <button
                  onClick={async () => {
                    setProfileMenuOpen(false);
                    queryClient.clear();
                    await signOut({ redirectUrl: window.location.origin.replace(':4000', ':5173') + '/login' });
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 h-[var(--ds-row-h)] rounded-[var(--radius-row)] text-body-lg font-medium text-red-400 hover:text-red-300 transition-colors hover:bg-[var(--ds-hover)]"
                >
                  <LogOut className="w-[14px] h-[14px] shrink-0" strokeWidth={2} /> Sign out
                </button>
              </div>
            )}

            <button
                type="button"
                onClick={() => setProfileMenuOpen(!profileMenuOpen)}
                aria-expanded={profileMenuOpen}
                className="flex items-center gap-2 w-full text-left px-2.5 min-h-[var(--ds-row-h-lg)] py-1 rounded-[var(--radius-row)] transition-colors duration-100 hover:bg-[var(--ds-hover)]"
              >
                <span className="flex flex-col justify-center min-w-0 flex-1">
                  <span className="text-body-lg font-semibold leading-5 truncate" style={{ color: 'var(--ds-text)' }}>{fullName}</span>
                  <span className="text-body leading-[18px] truncate" style={{ color: 'var(--ds-text-muted)' }}>{planLabel}</span>
                </span>
                <ChevronsUpDown className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-text-muted)' }} />
              </button>
          </div>
        </div>
        {/* Drag to resize (180-320px, persisted); double-click resets. */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize sidebar"
          aria-valuenow={sidebarWidth}
          tabIndex={0}
          onPointerDown={startResize}
          onDoubleClick={() => setWidth(220)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') { e.preventDefault(); setWidth(sidebarWidth - 8); }
            if (e.key === 'ArrowRight') { e.preventDefault(); setWidth(sidebarWidth + 8); }
          }}
          className="hidden md:block absolute right-0 top-0 bottom-0 w-1.5 -mr-[3px] cursor-col-resize z-50 hover:bg-[var(--ds-accent-soft)] focus-visible:bg-[var(--ds-accent-soft)]"
        />
      </aside>
    </>
  );
}
