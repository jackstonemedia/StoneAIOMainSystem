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
  Shield, History, Package, Bot, Receipt, Network, Lock, PaintBucket, Key, Link2, Table2, GitMerge, Play, Target, MailOpen, CreditCard, Check, Plus, Copy, LifeBuoy, Search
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

  // Jack (2026-12-31): the main sidebar does NOT auto-fold on the AI home /
  // main part of the AI page — it folds only inside an open thread
  // (/assistant/c/:id) for focused width, and restores on leaving the thread.
  const isAssistantThread = /^\/assistant\/c\/[^/]+/.test(location.pathname);
  const [collapsed, setCollapsed] = useState(() => isAssistantThread);
  const prevIsAssistantThreadRef = useRef(isAssistantThread);
  const userCollapsedOutsideAssistantRef = useRef(false);

  useEffect(() => {
    if (isAssistantThread && !prevIsAssistantThreadRef.current) {
      setCollapsed(true);
    } else if (!isAssistantThread && prevIsAssistantThreadRef.current) {
      setCollapsed(userCollapsedOutsideAssistantRef.current);
    }
    prevIsAssistantThreadRef.current = isAssistantThread;
  }, [isAssistantThread]);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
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
          path: '/dashboard',
          icon: LayoutDashboard,
        },
        { 
          name: 'CRM',          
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
          path: '/conversations',      
          icon: MessageSquare,
        },
        {
          name: 'Conversations',
          path: '/team-conversations',
          icon: MessageSquareText,
        },
        ...(FEATURES.assistant ? [{
          name: 'AI Agent',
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
  const NavItem = ({ item }: { item: { name: string; path: string; icon: any; subItems?: any[] } }) => {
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

    if (collapsed) {
      // Collapsed rail only (structure/labels untouched): 32px highlight
      // on a 44px pitch (--ds-rail-pitch), per Jack's Agents audit.
      return (
        <NavLink
          to={item.path}
          onClick={() => setMobileOpen?.(false)}
          title={item.name}
          className={`flex items-center justify-center w-8 h-8 mx-auto mb-3 rounded-[var(--radius-control)] transition-colors duration-100 ${
            isActive
              ? 'bg-[var(--sidebar-active)] text-[var(--sidebar-active-text)]'
              : 'text-[var(--sidebar-text-muted)] hover:text-[var(--sidebar-text-main)] hover:bg-[var(--sidebar-active)]'
          }`}
        >
          <item.icon className="w-4 h-4" strokeWidth={2} style={isActive ? undefined : { color: 'var(--sidebar-icon, var(--sidebar-text-muted))' }} />
        </NavLink>
      );
    }

    const expanded = isActive && !!item.subItems?.length;
    return (
      <>
        <NavLink
          to={item.path}
          onClick={() => setMobileOpen?.(false)}
          aria-expanded={item.subItems ? expanded : undefined}
          className={`group relative flex items-center justify-between px-2.5 h-8 mx-2 mb-0.5 rounded-[var(--radius-control)] text-body transition-colors duration-100 ${
            isActive
              ? 'text-[var(--sidebar-text-main)] font-semibold'
              : 'text-[var(--sidebar-text-muted)] hover:text-[var(--sidebar-text-main)] hover:bg-[var(--sidebar-active)] font-medium'
          } ${isActive && !item.subItems ? 'bg-[var(--sidebar-active)]' : ''}`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <item.icon className="w-4 h-4 shrink-0" strokeWidth={2} style={isActive ? undefined : { color: 'var(--sidebar-icon, var(--sidebar-text-muted))' }} />
            <span className="truncate">{item.name}</span>
          </div>
          {item.subItems && (
            <ChevronDown
              className={`w-3.5 h-3.5 opacity-50 shrink-0 transition-transform duration-150 ${expanded ? 'rotate-0' : '-rotate-90'}`}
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
                  className={`flex items-center h-8 pl-[38px] pr-2.5 mx-2 mb-0.5 rounded-[var(--radius-control)] text-body transition-colors duration-100 ${
                    subActive
                      ? 'bg-[var(--sidebar-active)] text-[var(--sidebar-text-main)] font-semibold'
                      : 'text-[var(--sidebar-text-muted)] hover:text-[var(--sidebar-text-main)] hover:bg-[var(--sidebar-active)] font-medium'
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

      <aside
        className={`flex flex-col h-full shrink-0 transition-all duration-300 z-50
          fixed md:relative top-0 bottom-0 left-0
          ${collapsed ? 'w-[60px]' : 'w-[200px]'}
          ${mobileOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}
        `}
        style={{
          background: 'var(--sidebar-bg)',
          // Jack (2026-12-31): in an AI thread the Agents panel is closed,
          // so the folded rail sits directly against the same-color chat
          // background — give it the brighter separating line. AI home
          // keeps no line between main sidebar and Agents panel.
          ...(isAssistantThread
            ? { borderRight: '1px solid var(--ds-page-sidebar-border)' }
            : {}),
        }}
      >
        {/* ── Header — same height + divider as PageFrame top bar, so
            the horizontal line is seamless across sidebar and page
            (Jack 2026-12-23 alignment fix). ── */}
        <div
          className={`h-[var(--ds-topbar-h)] shrink-0 flex items-center transition-all ${
            collapsed ? 'justify-center px-0' : 'px-4 justify-between'
          }`}
        >
          {!collapsed && (
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="min-w-0">
                <p className="text-[14px] font-bold tracking-tight leading-tight truncate" style={{ color: 'var(--sidebar-text-main)' }}>Stone AIO</p>
              </div>
            </div>
          )}
          <button
            onClick={() => { const next = !collapsed; setCollapsed(next); if (!isAssistantThread) { userCollapsedOutsideAssistantRef.current = next; } }}
            className="w-7 h-7 rounded-lg flex items-center justify-center transition-colors hover:bg-[var(--sidebar-active)] shrink-0"
            style={{ color: 'var(--sidebar-text-muted)' }}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed
              ? <PanelLeftOpen className="w-[15px] h-[15px]" strokeWidth={1.75} />
              : <PanelLeftClose className="w-[15px] h-[15px]" strokeWidth={1.75} />}
          </button>
        </div>

        {/* Search opens the command palette (Cmd/Ctrl+K). Restored
            exactly as in the preview before the shell-fix adjustment
            removed it (Jack, 2026-12-30). Icon-only when collapsed. */}
        {collapsed ? (
          <div className="px-2 pt-2 pb-1 shrink-0 flex justify-center">
            <button
              onClick={() => { setMobileOpen?.(false); document.dispatchEvent(new CustomEvent('open-command-palette')); }}
              className="flex w-8 h-8 items-center justify-center rounded-[var(--radius-row)] bg-[var(--ds-panel)] border border-[var(--ds-border)] text-[var(--ds-text-muted)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-text)] transition-colors duration-100"
              aria-label="Search (Command K)"
              title="Search (⌘K)"
            >
              <Search className="w-4 h-4 shrink-0" strokeWidth={1.75} />
            </button>
          </div>
        ) : (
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
        )}

        {/* ── Scrollable Nav Body ── */}
        <nav className="flex-1 overflow-y-auto overflow-x-hidden flex flex-col">
          {/* ── Navigation groups ── */}
          <div className="flex-1 pb-2 pt-1">
            {navGroups.map((group, idx) => (
              <div key={group.label}>
                {!collapsed && (
                  <div className={`px-4 pb-1 shrink-0 ${idx === 0 ? 'pt-0' : 'pt-4'}`}>
                    <span className="text-[10px] font-bold tracking-widest uppercase" style={{ color: 'var(--sidebar-text-muted)', opacity: 0.45 }}>
                      {group.label}
                    </span>
                  </div>
                )}
                {collapsed && idx !== 0 && (
                  <div className="my-2.5 mx-3" style={{ height: '1px', background: 'var(--sidebar-border)', opacity: 0.6 }} />
                )}
                {group.items.map((item) => <NavItem key={item.name} item={item} />)}
              </div>
            ))}
          </div>
        </nav>

        {/* ── Bottom Footer ── */}
        <div className="shrink-0 flex flex-col" style={{ borderTop: '1px solid var(--ds-page-sidebar-border)' }}>

          {collapsed && (
            <div className="pb-2 flex flex-col items-center gap-1">
              <button
                onClick={() => navigate('/settings')}
                className="w-8 h-8 rounded-lg flex items-center justify-center transition-colors hover:bg-[var(--sidebar-active)]"
                style={{ color: 'var(--sidebar-text-muted)' }}
                title="Settings"
              >
                <Settings className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </div>
          )}

          {/* ── Profile ── */}
          <div className="relative" style={{ padding: collapsed ? '0 0 8px' : '0 8px 8px' }}>
            {profileMenuOpen && !collapsed && (
              <div
                className="absolute bottom-[calc(100%+6px)] left-0 right-0 rounded-xl overflow-hidden py-1 z-50"
                style={{
                  background: 'var(--surface)',
                  border: '1px solid var(--border)',
                  boxShadow: '0 -8px 32px rgba(0,0,0,0.12), 0 2px 8px rgba(0,0,0,0.08)',
                }}
              >
                <div className="px-3 py-2 mb-1" style={{ borderBottom: '1px solid var(--border)' }}>
                  <p className="text-[12px] font-semibold" style={{ color: 'var(--sidebar-text-main)' }}>{fullName}</p>
                  <p className="text-[11px]" style={{ color: 'var(--sidebar-text-muted)', opacity: 0.7 }}>{user?.emailAddresses?.[0]?.emailAddress ?? ''}</p>
                  <p className="text-[11px] font-semibold mt-0.5" style={{ color: 'var(--sidebar-text-muted)' }}>{planLabel}</p>
                  {user?.id && (
                    <button onClick={copyUserId} className="flex items-center gap-1.5 mt-1 text-[11px] font-medium transition-colors hover:opacity-80" style={{ color: 'var(--sidebar-text-muted)', opacity: 0.7 }} title="Copy your user ID (for platform admin setup)">
                      {copiedUserId ? <Check className="w-3 h-3" strokeWidth={2.5} /> : <Copy className="w-3 h-3" strokeWidth={2} />}
                      {copiedUserId ? 'User ID copied' : 'Copy user ID'}
                    </button>
                  )}
                </div>
                {/* Workspaces (complete-platform item 4) */}
                <div className="px-3 py-2" style={{ borderBottom: '1px solid var(--border)' }}>
                  <p className="text-[10px] font-bold uppercase tracking-wide mb-1" style={{ color: 'var(--sidebar-text-muted)', opacity: 0.7 }}>Workspaces</p>
                  {workspaces?.map((w) => (
                    <button
                      key={w.id}
                      onClick={() => { if (!w.isCurrent) switchWorkspace(w.id); }}
                      className="w-full flex items-center gap-2 px-1 py-1.5 text-[13px] font-medium text-left rounded-lg transition-colors hover:bg-[var(--sidebar-active)]"
                      style={{ color: 'var(--sidebar-text-main)' }}
                    >
                      <span className="w-4 shrink-0 flex justify-center">
                        {w.isCurrent && <Check className="w-3.5 h-3.5" strokeWidth={2.5} />}
                      </span>
                      <span className="truncate flex-1">{w.name}</span>
                      <span className="text-[10px] shrink-0" style={{ color: 'var(--sidebar-text-muted)', opacity: 0.7 }}>{w.role}</span>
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
                          className="px-2.5 py-1 text-[12px] font-semibold rounded-lg bg-[var(--ds-button-bg)] text-[var(--ds-button-text)]"
                        >
                          Create
                        </button>
                        <button
                          onClick={() => { setCreatingWorkspace(false); setNewWorkspaceName(''); setCreateWorkspaceError(''); }}
                          className="px-2.5 py-1 text-[12px] font-medium rounded-lg"
                          style={{ color: 'var(--sidebar-text-muted)' }}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      onClick={() => setCreatingWorkspace(true)}
                      className="w-full flex items-center gap-2 px-1 py-1.5 text-[13px] font-medium rounded-lg transition-colors hover:bg-[var(--sidebar-active)]"
                      style={{ color: 'var(--sidebar-text-muted)' }}
                    >
                      <Plus className="w-3.5 h-3.5 shrink-0" strokeWidth={2} /> Create new workspace
                    </button>
                  )}
                </div>
                <button
                  onClick={() => { setProfileMenuOpen(false); navigate('/crm/smart-lists'); }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium transition-colors hover:bg-[var(--sidebar-active)]"
                  style={{ color: 'var(--sidebar-text-muted)' }}
                >
                  <List className="w-[14px] h-[14px] shrink-0" strokeWidth={2} /> Smart Lists
                </button>
                <button
                  onClick={() => { setProfileMenuOpen(false); navigate('/settings?tab=billing'); }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium transition-colors hover:bg-[var(--sidebar-active)]"
                  style={{ color: 'var(--sidebar-text-muted)' }}
                >
                  <CreditCard className="w-[14px] h-[14px] shrink-0" strokeWidth={2} /> Billing & Plans
                </button>
                <a
                  href={SUPPORT_URL}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => setProfileMenuOpen(false)}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium transition-colors hover:bg-[var(--sidebar-active)]"
                  style={{ color: 'var(--sidebar-text-muted)' }}
                >
                  <LifeBuoy className="w-[14px] h-[14px] shrink-0" strokeWidth={2} /> Support
                </a>
                <button
                  onClick={() => { setProfileMenuOpen(false); navigate('/settings'); }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium transition-colors hover:bg-[var(--sidebar-active)]"
                  style={{ color: 'var(--sidebar-text-muted)' }}
                >
                  <Settings className="w-[14px] h-[14px] shrink-0" strokeWidth={2} /> Settings
                </button>
                <div className="my-1" style={{ height: '1px', background: 'var(--border)' }} />
                <button
                  onClick={async () => {
                    setProfileMenuOpen(false);
                    queryClient.clear();
                    await signOut({ redirectUrl: window.location.origin.replace(':4000', ':5173') + '/login' });
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium text-red-400 hover:text-red-300 transition-colors hover:bg-[var(--sidebar-active)]"
                >
                  <LogOut className="w-[14px] h-[14px] shrink-0" strokeWidth={2} /> Sign out
                </button>
              </div>
            )}

            {collapsed ? (
              <button
                type="button"
                onClick={() => { setCollapsed(false); if (!isAssistantThread) userCollapsedOutsideAssistantRef.current = false; setProfileMenuOpen(true); }}
                className="flex items-center justify-center w-10 h-9 mx-auto rounded-[var(--radius-control)] transition-colors hover:bg-[var(--sidebar-active)]"
                style={{ color: 'var(--sidebar-text-muted)' }}
                title="Profile"
                aria-label="Open profile menu"
              >
                <ChevronsUpDown className="w-4 h-4 shrink-0" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setProfileMenuOpen(!profileMenuOpen)}
                aria-expanded={profileMenuOpen}
                className="flex items-center gap-2 w-full text-left px-3 py-2.5 rounded-[var(--radius-control)] transition-colors hover:bg-[var(--sidebar-active)]"
              >
                <span className="flex flex-col justify-center min-w-0 flex-1">
                  <span className="text-[13px] font-semibold leading-[18px] truncate" style={{ color: 'var(--sidebar-text-main)' }}>{fullName}</span>
                  <span className="text-[12px] leading-[16px] truncate" style={{ color: 'var(--sidebar-text-muted)' }}>{planLabel}</span>
                </span>
                <ChevronsUpDown className="w-4 h-4 shrink-0" style={{ color: 'var(--sidebar-text-muted)' }} />
              </button>
            )}
          </div>
        </div>
      </aside>
    </>
  );
}
