import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  Buildings,
  CalendarBlank,
  ChatCircle,
  Check,
  CheckSquare,
  Copy,
  CreditCard,
  DotsThree,
  DownloadSimple,
  EnvelopeSimple,
  FolderSimple,
  GearSix,
  House,
  Lightning,
  ListBullets,
  MagnifyingGlass,
  PhIcon,
  Plug,
  Plus,
  Question,
  SignOut,
  Sparkle,
  type StoneIcon,
} from '../shared/icons';
import { SectionHeader } from '../shared/shell';
import { apiFetch } from '../../lib/apiClient';
import { setSelectedWorkspaceId } from '../../lib/workspaceSelection';
import { IS_DEV_AUTH_BYPASS } from '../../lib/clerkConfig';
import { FEATURES } from '../../config/features';
import { SUPPORT_URL } from '../../lib/community';
import { useUnreadNotificationsCount } from '../../hooks/useUnreadNotificationsCount';

/**
 * The one main nav: a 56px icon rail, identical on every screen
 * (Macro-audit foundation, Jack 2026-12-31 — replaces the 200px
 * labeled sidebar and the Agents-screen 60px collapse; no top bar).
 *
 * Measured from Jack's reference screenshots (1920px wide, clean-room):
 * rail 56px on #0E0E0E, 40px items on a 44px pitch, active item a
 * #161616 tile with the FILLED Phosphor glyph, unread = small white
 * dot at the icon's top-right. Order/controls follow the refs;
 * destinations are Stone's:
 *
 *   top     + New (create menu) · Search (command palette, ⌘K)
 *   nav     Dashboard · Notifications · CRM · Inbox (unread dot) ·
 *           Conversations · Sales · Calendar · AI Agent ·
 *           Workflows · Email Marketing · Ad Manager · … More
 *   bottom  Download (export menu) · Support · Settings + avatar
 *           (profile / workspace panel)
 *
 * Items with sub-pages open a flyout on hover/focus; every Stone
 * destination from the old sidebar stays reachable (rail, flyout,
 * More menu, or profile panel). Labels live in tooltips + aria-labels.
 */

interface RailSubItem {
  name: string;
  path: string;
}

interface RailItemDef {
  name: string;
  path: string;
  icon: StoneIcon;
  subItems?: RailSubItem[];
}

interface SidebarProps {
  mobileOpen?: boolean;
  setMobileOpen?: (open: boolean) => void;
}

const NEW_MENU: RailSubItem[] = [
  { name: 'New contact', path: '/crm/contacts?new=true' },
  { name: 'New opportunity', path: '/crm/opportunities?new=true' },
  { name: 'New estimate', path: '/sales/estimates?new=1' },
  { name: 'New job', path: '/sales/jobs?new=1' },
  { name: 'New invoice', path: '/sales/invoices?new=1' },
  { name: 'New email with AI', path: '/email-marketing/create-with-ai' },
  { name: 'New workflow', path: '/automations' },
];

const EXPORT_MENU: RailSubItem[] = [
  { name: 'Export contacts', path: '/crm/contacts' },
  { name: 'Export invoices', path: '/sales/invoices' },
  { name: 'Export estimates', path: '/sales/estimates' },
];

export default function Sidebar({ setMobileOpen }: SidebarProps = {}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { count: unreadCount } = useUnreadNotificationsCount();

  const [openPanel, setOpenPanel] = useState<'new' | 'more' | 'export' | 'profile' | null>(null);
  const [flyout, setFlyout] = useState<{ name: string; top: number } | null>(null);
  const [tooltip, setTooltip] = useState<{ label: string; top: number } | null>(null);
  const railRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!openPanel) return;
    const onDown = (e: MouseEvent) => {
      if (railRef.current && !railRef.current.contains(e.target as Node)) setOpenPanel(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenPanel(null);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [openPanel]);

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
  const initials = fullName.split(/\s+/).map((w: string) => w[0]).slice(0, 2).join('').toUpperCase();

  // ── Workspaces (complete-platform item 4) ────────────────────────────────
  const { data: workspaces } = useQuery({
    queryKey: ['workspaces'],
    queryFn: async () => {
      const r = await apiFetch('/api/workspaces');
      return (await r.json()) as Array<{ id: string; name: string; plan: string; effectivePlan?: string; entitlementSource?: string; role: string; isCurrent: boolean }>;
    },
    staleTime: 60_000,
  });
  const currentWorkspace = workspaces?.find((w) => w.isCurrent) ?? workspaces?.[0] ?? null;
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
    setOpenPanel(null);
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

  const navItems: RailItemDef[] = [
    { name: 'Dashboard', path: '/dashboard', icon: House },
    {
      name: 'CRM',
      path: '/crm/contacts',
      icon: FolderSimple,
      subItems: [
        { name: 'Contacts', path: '/crm/contacts' },
        { name: 'Opportunities', path: '/crm/opportunities' },
        { name: 'Companies', path: '/crm/companies' },
        { name: 'Tasks', path: '/crm/tasks' },
        { name: 'Documents', path: '/crm/documents' },
        { name: 'Smart Lists', path: '/crm/smart-lists' },
      ],
    },
    { name: 'Inbox', path: '/conversations', icon: EnvelopeSimple },
    { name: 'Conversations', path: '/team-conversations', icon: ChatCircle },
    {
      name: 'Sales',
      path: '/sales/estimates',
      icon: CheckSquare,
      subItems: [
        { name: 'Estimates', path: '/sales/estimates' },
        { name: 'Jobs', path: '/sales/jobs' },
        { name: 'Invoices', path: '/sales/invoices' },
      ],
    },
    {
      name: 'Calendar',
      path: '/business/calendar',
      icon: CalendarBlank,
      subItems: [
        { name: 'Schedule', path: '/business/calendar?view=month' },
        { name: 'Appointments', path: '/business/calendar?view=agenda' },
        { name: 'Sync & Channels', path: '/settings?tab=outreach' },
      ],
    },
    ...(FEATURES.assistant
      ? [{ name: 'AI Agent', path: '/assistant', icon: Sparkle } as RailItemDef]
      : []),
    {
      name: 'Workflows',
      path: '/automations',
      icon: Lightning,
      subItems: [
        { name: 'Workflows', path: '/automations' },
        { name: 'Tables', path: '/automations/tables' },
        { name: 'Releases', path: '/automations/releases' },
      ],
    },
    {
      name: 'Email Marketing',
      path: '/email-marketing',
      icon: Buildings,
      subItems: [
        { name: 'Campaigns', path: '/email-marketing/campaigns' },
        { name: 'Create with AI', path: '/email-marketing/create-with-ai' },
        { name: 'Audience', path: '/email-marketing/audience' },
        { name: 'Automations', path: '/email-marketing/automations' },
        { name: 'Analytics', path: '/email-marketing/analytics' },
        { name: 'Templates', path: '/email-marketing/templates' },
        { name: 'Profile', path: '/email-marketing/profile' },
        { name: 'Outreach Mailboxes', path: '/settings?tab=outreach' },
      ],
    },
    ...(FEATURES.ads
      ? [{
          name: 'Ad Manager',
          path: '/ads/overview',
          icon: Plug,
          subItems: [
            { name: 'Overview', path: '/ads/overview' },
            { name: 'Campaigns', path: '/ads/campaigns' },
            { name: 'Reports', path: '/ads/reports' },
          ],
        } as RailItemDef]
      : []),
  ];

  const isActive = (item: RailItemDef) => {
    const [itemPath, itemQuery] = item.path.split('?');
    if (itemQuery) {
      const params = new URLSearchParams(itemQuery);
      const paramKey = Array.from(params.keys())[0];
      return location.pathname === itemPath && searchParams.get(paramKey!) === params.get(paramKey!);
    }
    if (itemPath.startsWith('/crm/')) return location.pathname.startsWith('/crm/');
    if (itemPath.startsWith('/sales/')) return location.pathname.startsWith('/sales/');
    if (itemPath.startsWith('/email-marketing')) return location.pathname.startsWith('/email-marketing');
    if (itemPath === '/ads/overview') return location.pathname.startsWith('/ads');
    if (itemPath === '/conversations') return location.pathname.startsWith('/conversations');
    return location.pathname.startsWith(itemPath);
  };

  const isSubActive = (sub: RailSubItem) => {
    const [subPath, subQuery] = sub.path.split('?');
    if (subQuery) {
      const params = new URLSearchParams(subQuery);
      return location.pathname === subPath
        && Array.from(params.entries()).every(([k, v]) => searchParams.get(k) === v);
    }
    return location.pathname === subPath || location.pathname.startsWith(`${subPath}/`);
  };

  const go = (path: string) => {
    setOpenPanel(null);
    setFlyout(null);
    setMobileOpen?.(false);
    navigate(path);
  };

  const itemClass = (active: boolean) =>
    `relative flex h-[var(--ds-rail-item)] w-[var(--ds-rail-item)] shrink-0 items-center justify-center rounded-[10px] transition-colors duration-100 ${
      active
        ? 'bg-[var(--ds-rail-active)] text-[var(--sidebar-text-main)]'
        : 'text-[var(--sidebar-text-muted)] hover:bg-[var(--ds-rail-active)] hover:text-[var(--sidebar-text-main)]'
    }`;

  const showTip = (label: string) => (e: { currentTarget: HTMLElement }) => {
    const r = e.currentTarget.getBoundingClientRect();
    setTooltip({ label, top: r.top + r.height / 2 });
  };
  const hideTip = () => setTooltip(null);

  const RailLink = ({ item }: { item: RailItemDef }) => {
    const active = isActive(item);
    const unread = item.name === 'Inbox' && unreadCount > 0;
    return (
      <NavLink
        to={item.path}
        onClick={() => { setMobileOpen?.(false); setFlyout(null); }}
        onMouseEnter={(e) => {
          if (item.subItems) {
            const r = e.currentTarget.getBoundingClientRect();
            setFlyout({ name: item.name, top: Math.min(r.top, window.innerHeight - item.subItems.length * 36 - 72) });
            hideTip();
          } else {
            showTip(item.name)(e);
          }
        }}
        onMouseLeave={() => { hideTip(); }}
        onFocus={(e) => { if (!item.subItems) showTip(item.name)(e); }}
        onBlur={hideTip}
        aria-label={unread ? `${item.name}, ${unreadCount} unread` : item.name}
        aria-current={active ? 'page' : undefined}
        className={itemClass(active)}
      >
        <PhIcon icon={item.icon} active={active} size={20} />
        {unread && (
          <span aria-hidden className="absolute right-[7px] top-[7px] h-[7px] w-[7px] rounded-full bg-[var(--ds-text)]" />
        )}
      </NavLink>
    );
  };

  const RailButton = ({
    label, icon, onClick, active = false, children,
  }: {
    label: string;
    icon: StoneIcon;
    onClick: () => void;
    active?: boolean;
    children?: ReactNode;
  }) => (
    <button
      type="button"
      onClick={onClick}
      onMouseEnter={showTip(label)}
      onMouseLeave={hideTip}
      onFocus={showTip(label)}
      onBlur={hideTip}
      aria-label={label}
      aria-expanded={active || undefined}
      className={itemClass(active)}
    >
      <PhIcon icon={icon} active={active} size={20} />
      {children}
    </button>
  );

  const MenuPanel = ({
    title, items, className = '', style,
  }: {
    title: string;
    items: RailSubItem[];
    className?: string;
    style?: React.CSSProperties;
  }) => (
    <div
      role="menu"
      aria-label={title}
      className={`fixed left-[calc(var(--ds-rail-w)+8px)] z-[90] w-60 rounded-[var(--radius-menu)] border border-[var(--ds-border)] bg-[var(--ds-panel)] p-1.5 shadow-[var(--shadow-luxury)] animate-menu-in ${className}`}
      style={style}
      onMouseLeave={() => setFlyout(null)}
    >
      <SectionHeader label={title} className="px-2.5 pt-1.5 pb-1" />
      {items.map((sub) => (
        <button
          key={sub.path + sub.name}
          type="button"
          role="menuitem"
          aria-current={isSubActive(sub) ? 'page' : undefined}
          onClick={() => go(sub.path)}
          className={`flex h-9 w-full items-center rounded-[var(--radius-row)] px-2.5 text-left text-body-lg transition-colors duration-100 ${
            isSubActive(sub)
              ? 'bg-[var(--ds-selected)] font-semibold text-[var(--ds-text)]'
              : 'font-medium text-[var(--ds-text-secondary)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-text)]'
          }`}
        >
          <span className="truncate">{sub.name}</span>
        </button>
      ))}
    </div>
  );

  const flyoutItem = flyout ? navItems.find((i) => i.name === flyout.name) : undefined;

  return (
    <aside
      ref={railRef}
      aria-label="Main"
      className="relative z-50 flex h-full w-[var(--ds-rail-w)] shrink-0 flex-col items-center"
      style={{ background: 'var(--ds-rail)' }}
    >
      {/* Top controls: New, then Search on the darker rail. */}
      <div className="flex shrink-0 flex-col items-center gap-1 pt-[10px]">
        <RailButton
          label="New"
          icon={Plus}
          active={openPanel === 'new'}
          onClick={() => setOpenPanel(openPanel === 'new' ? null : 'new')}
        />
        <RailButton
          label="Search (⌘K)"
          icon={MagnifyingGlass}
          onClick={() => { setMobileOpen?.(false); document.dispatchEvent(new CustomEvent('open-command-palette')); }}
        />
      </div>

      {/* Main nav: 40px items, 44px pitch, 20px break after Search. */}
      <nav aria-label="Workspace" className="mt-4 flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto overflow-x-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <RailLink item={navItems[0]} />
        <RailButton
          label="Notifications"
          icon={Bell}
          onClick={() => document.dispatchEvent(new CustomEvent('open-notifications'))}
        />
        {navItems.slice(1).map((item) => <RailLink key={item.name} item={item} />)}
        <RailButton
          label="More"
          icon={DotsThree}
          active={openPanel === 'more'}
          onClick={() => setOpenPanel(openPanel === 'more' ? null : 'more')}
        />
      </nav>

      {/* Bottom controls: export, support, settings + avatar. */}
      <div className="flex shrink-0 flex-col items-center gap-1 pb-2 pt-2">
        <RailButton
          label="Export"
          icon={DownloadSimple}
          active={openPanel === 'export'}
          onClick={() => setOpenPanel(openPanel === 'export' ? null : 'export')}
        />
        <a
          href={SUPPORT_URL}
          target="_blank"
          rel="noreferrer"
          aria-label="Support"
          onMouseEnter={showTip('Support')}
          onMouseLeave={hideTip}
          onFocus={showTip('Support')}
          onBlur={hideTip}
          className={itemClass(false)}
        >
          <PhIcon icon={Question} size={20} />
        </a>
        <RailButton
          label="Settings and profile"
          icon={GearSix}
          active={openPanel === 'profile'}
          onClick={() => setOpenPanel(openPanel === 'profile' ? null : 'profile')}
        >
          <span
            aria-hidden
            className="absolute -bottom-0.5 -right-0.5 flex h-[18px] w-[18px] items-center justify-center overflow-hidden rounded-full bg-[var(--ds-selected)] text-[8px] font-bold text-[var(--ds-text)] ring-2 ring-[var(--ds-rail)]"
          >
            {user?.imageUrl
              ? <img src={user.imageUrl} alt="" className="h-full w-full object-cover" />
              : initials}
          </span>
        </RailButton>
      </div>

      {/* Tooltip (rail labels) */}
      {tooltip && !openPanel && (
        <span
          aria-hidden
          className="pointer-events-none fixed left-[calc(var(--ds-rail-w)+10px)] z-[95] -translate-y-1/2 whitespace-nowrap rounded-md border border-[var(--ds-border)] bg-[var(--ds-raised)] px-2 py-1 text-caption font-medium text-[var(--ds-text)] shadow-[var(--shadow-card)]"
          style={{ top: tooltip.top }}
        >
          {tooltip.label}
        </span>
      )}

      {/* Sub-page flyout on hover */}
      {flyoutItem?.subItems && !openPanel && (
        <MenuPanel title={flyoutItem.name} items={flyoutItem.subItems} style={{ top: Math.max(8, flyout!.top) }} />
      )}

      {openPanel === 'new' && (
        <MenuPanel title="New" items={NEW_MENU} style={{ top: 10 }} />
      )}
      {openPanel === 'export' && (
        <MenuPanel title="Export" items={EXPORT_MENU} style={{ bottom: 104 }} />
      )}
      {openPanel === 'more' && (
        <div
          role="menu"
          aria-label="More"
          className="fixed bottom-2 left-[calc(var(--ds-rail-w)+8px)] z-[90] w-60 rounded-[var(--radius-menu)] border border-[var(--ds-border)] bg-[var(--ds-panel)] p-1.5 shadow-[var(--shadow-luxury)] animate-menu-in"
        >
          <SectionHeader label="More" className="px-2.5 pt-1.5 pb-1" />
          {[
            { name: 'Tasks', path: '/crm/tasks' },
            { name: 'Smart Lists', path: '/crm/smart-lists' },
            { name: 'Companies', path: '/crm/companies' },
            { name: 'Documents', path: '/crm/documents' },
            { name: 'Billing & Plans', path: '/settings?tab=billing' },
            { name: 'Settings', path: '/settings' },
          ].map((sub) => (
            <button
              key={sub.path}
              type="button"
              role="menuitem"
              onClick={() => go(sub.path)}
              className="flex h-9 w-full items-center rounded-[var(--radius-row)] px-2.5 text-left text-body-lg font-medium text-[var(--ds-text-secondary)] transition-colors duration-100 hover:bg-[var(--ds-hover)] hover:text-[var(--ds-text)]"
            >
              {sub.name}
            </button>
          ))}
          <a
            href={SUPPORT_URL}
            target="_blank"
            rel="noreferrer"
            role="menuitem"
            onClick={() => setOpenPanel(null)}
            className="flex h-9 w-full items-center rounded-[var(--radius-row)] px-2.5 text-left text-body-lg font-medium text-[var(--ds-text-secondary)] transition-colors duration-100 hover:bg-[var(--ds-hover)] hover:text-[var(--ds-text)]"
          >
            Support
          </a>
        </div>
      )}

      {/* Profile / workspace panel */}
      {openPanel === 'profile' && (
        <div
          role="menu"
          aria-label="Profile"
          className="fixed bottom-2 left-[calc(var(--ds-rail-w)+8px)] z-[90] max-h-[calc(100dvh-16px)] w-[280px] overflow-y-auto rounded-[var(--radius-menu)] border border-[var(--ds-border)] bg-[var(--ds-panel)] p-1.5 shadow-[var(--shadow-luxury)] animate-menu-in"
        >
          <div className="px-2.5 pb-2 pt-2" style={{ borderBottom: '1px solid var(--ds-border)' }}>
            <p className="truncate text-body-lg font-semibold text-[var(--ds-text)]">{fullName}</p>
            <p className="truncate text-caption text-[var(--ds-text-muted)]">{user?.emailAddresses?.[0]?.emailAddress ?? ''}</p>
            <p className="mt-0.5 text-caption font-semibold text-[var(--ds-text-secondary)]">{planLabel}</p>
            {user?.id && (
              <button
                type="button"
                onClick={copyUserId}
                className="mt-1 flex items-center gap-1.5 text-caption font-medium text-[var(--ds-text-muted)] transition-colors hover:text-[var(--ds-text)]"
                title="Copy your user ID (for platform admin setup)"
              >
                {copiedUserId ? <Check size={12} weight="bold" aria-hidden /> : <Copy size={12} aria-hidden />}
                {copiedUserId ? 'User ID copied' : 'Copy user ID'}
              </button>
            )}
          </div>

          <div className="px-1 pb-1" style={{ borderBottom: '1px solid var(--ds-border)' }}>
            <SectionHeader label="Workspaces" className="px-1.5 pt-2.5 pb-1" />
            {workspaces?.map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => { if (!w.isCurrent) switchWorkspace(w.id); }}
                className="flex h-9 w-full items-center gap-2 rounded-[var(--radius-row)] px-2 text-left text-body-lg font-medium text-[var(--ds-text)] transition-colors duration-100 hover:bg-[var(--ds-hover)]"
              >
                <span className="flex w-4 shrink-0 justify-center">
                  {w.isCurrent && <Check size={14} weight="bold" aria-hidden />}
                </span>
                <span className="min-w-0 flex-1 truncate">{w.name}</span>
                <span className="shrink-0 text-caption text-[var(--ds-text-muted)]">{w.role}</span>
              </button>
            ))}
            {creatingWorkspace ? (
              <div className="px-1.5 pb-1.5 pt-1">
                <input
                  autoFocus
                  value={newWorkspaceName}
                  onChange={(e) => setNewWorkspaceName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') createWorkspace(); if (e.key === 'Escape') setCreatingWorkspace(false); }}
                  placeholder="New workspace name…"
                  className="w-full rounded-[var(--radius-input)] border border-[var(--ds-border)] bg-[var(--ds-raised)] px-2.5 py-1.5 text-body-lg text-[var(--ds-text)] outline-none placeholder:text-[var(--ds-text-muted)]"
                />
                {createWorkspaceError && <p className="mt-1 text-caption text-red-400">{createWorkspaceError}</p>}
                <div className="mt-1.5 flex gap-2">
                  <button type="button" onClick={createWorkspace} className="rounded-[var(--radius-pill)] bg-[var(--ds-primary-bg)] px-3 py-1 text-body font-semibold text-[var(--ds-primary-text)]">
                    Create
                  </button>
                  <button
                    type="button"
                    onClick={() => { setCreatingWorkspace(false); setNewWorkspaceName(''); setCreateWorkspaceError(''); }}
                    className="rounded-[var(--radius-pill)] px-3 py-1 text-body font-medium text-[var(--ds-text-secondary)] hover:bg-[var(--ds-hover)]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setCreatingWorkspace(true)}
                className="flex h-9 w-full items-center gap-2 rounded-[var(--radius-row)] px-2 text-left text-body-lg font-medium text-[var(--ds-text-secondary)] transition-colors duration-100 hover:bg-[var(--ds-hover)] hover:text-[var(--ds-text)]"
              >
                <Plus size={14} aria-hidden /> Create new workspace
              </button>
            )}
          </div>

          {[
            { name: 'Smart Lists', path: '/crm/smart-lists', icon: ListBullets },
            { name: 'Billing & Plans', path: '/settings?tab=billing', icon: CreditCard },
            { name: 'Settings', path: '/settings', icon: GearSix },
          ].map((row) => (
            <button
              key={row.path}
              type="button"
              role="menuitem"
              onClick={() => go(row.path)}
              className="flex h-9 w-full items-center gap-2.5 rounded-[var(--radius-row)] px-2.5 text-left text-body-lg font-medium text-[var(--ds-text-secondary)] transition-colors duration-100 hover:bg-[var(--ds-hover)] hover:text-[var(--ds-text)]"
            >
              <PhIcon icon={row.icon} size={16} /> {row.name}
            </button>
          ))}
          <a
            href={SUPPORT_URL}
            target="_blank"
            rel="noreferrer"
            role="menuitem"
            onClick={() => setOpenPanel(null)}
            className="flex h-9 w-full items-center gap-2.5 rounded-[var(--radius-row)] px-2.5 text-left text-body-lg font-medium text-[var(--ds-text-secondary)] transition-colors duration-100 hover:bg-[var(--ds-hover)] hover:text-[var(--ds-text)]"
          >
            <PhIcon icon={Question} size={16} /> Support
          </a>
          <div className="mx-2 my-1 h-px bg-[var(--ds-border)]" aria-hidden />
          <button
            type="button"
            role="menuitem"
            onClick={async () => {
              setOpenPanel(null);
              queryClient.clear();
              await signOut({ redirectUrl: window.location.origin.replace(':4000', ':5173') + '/login' });
            }}
            className="flex h-9 w-full items-center gap-2.5 rounded-[var(--radius-row)] px-2.5 text-left text-body-lg font-medium text-red-400 transition-colors duration-100 hover:bg-[var(--ds-hover)] hover:text-red-300"
          >
            <PhIcon icon={SignOut} size={16} /> Sign out
          </button>
        </div>
      )}
    </aside>
  );
}
