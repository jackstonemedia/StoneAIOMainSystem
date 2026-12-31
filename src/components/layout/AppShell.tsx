import { useState, useEffect, useRef, Suspense } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import Sidebar from './Sidebar';
import { ThemeProvider } from '../../context/ThemeContext';
import { Show, RedirectToSignIn } from '@clerk/react';
import { IS_DEV_AUTH_BYPASS } from '../../lib/clerkConfig';
import BetaAccessBanner from './BetaAccessBanner';
import CommandPalette from '../ui/CommandPalette';
import NotificationPanel from '../ui/NotificationPanel';

import { ToastProvider } from '../ui/Toast';
import TwoFactorGate from '../auth/TwoFactorGate';
import { apiFetch } from '../../lib/apiClient';
import { PageSkeleton, ShortcutsDialog } from '../shared/shell';
import { GO_WINDOW_MS, goShortcutFor, isTypingTarget } from '../../lib/shortcuts';
import { getSelectedWorkspaceId } from '../../lib/workspaceSelection';

function ContentFallback() {
  return <PageSkeleton />;
}

export default function AppShell() {
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [notificationPanelOpen, setNotificationPanelOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const goPendingAt = useRef(0);
  const isDevBypass = IS_DEV_AUTH_BYPASS;
  const location = useLocation();
  const navigate = useNavigate();

  // ── Onboarding first-login redirect (complete-platform item 6) ────────────
  // The server decides (GET /api/onboarding/status: owner + flag unset);
  // the shell just navigates. Once per tab session per selected workspace,
  // so leaving onboarding mid-flow doesn't bounce the user back on the next
  // page load; closing the tab re-arms it. /onboarding itself is outside
  // this shell, so the redirect cannot loop.
  useEffect(() => {
    const key = `onboarding-checked-${getSelectedWorkspaceId() ?? 'default'}`;
    if (sessionStorage.getItem(key)) return;
    let cancelled = false;
    apiFetch('/api/onboarding/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((s: { shouldRedirect?: boolean } | null) => {
        if (cancelled) return;
        sessionStorage.setItem(key, '1');
        if (s?.shouldRedirect) navigate('/onboarding', { replace: true });
      })
      .catch(() => {
        // Onboarding is a nicety, never a blocker: a failed status check
        // must not break the app. The check re-arms next session.
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onOpenCmd   = () => setCommandPaletteOpen(true);
    const onOpenNotif = () => setNotificationPanelOpen(true);
    document.addEventListener('open-command-palette', onOpenCmd);
    document.addEventListener('open-notifications', onOpenNotif);
    return () => {
      document.removeEventListener('open-command-palette', onOpenCmd);
      document.removeEventListener('open-notifications', onOpenNotif);
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
      if (e.key === '?' && !commandPaletteOpen) { setShortcutsOpen(true); return; }
      if (e.key === 'Escape') { setShortcutsOpen(false); goPendingAt.current = 0; return; }
      const now = Date.now();
      if (goPendingAt.current && now - goPendingAt.current <= GO_WINDOW_MS) {
        const target = goShortcutFor(e.key);
        goPendingAt.current = 0;
        if (target) { e.preventDefault(); navigate(target.path); }
        return;
      }
      if (e.key.toLowerCase() === 'g' && !commandPaletteOpen && !shortcutsOpen) {
        goPendingAt.current = now;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate, commandPaletteOpen, shortcutsOpen]);

  const content = (
    <ToastProvider>
      <ThemeProvider>
          {/* Macro-audit shell (Jack 2026-12-31): darkest rail surface
              (--ds-rail #0E0E0E) with the 56px icon rail, then ONE inset
              rounded bordered workspace panel (--ds-app #121212, 8px
              inset top/right/bottom, flush to the rail, 12px radius,
              #262626 border) holding every screen. No global top bar
              on any screen size — the rail is always visible, Search
              and notifications are rail items. Page lanes render
              inside the panel and must not add their own outer inset,
              border, or top bar. */}
          <div
            className="flex h-dvh overflow-hidden relative"
            style={{ background: 'var(--ds-rail)' }}
          >
          <Sidebar />

          <main
            className="flex-1 flex flex-col min-w-0 overflow-hidden border border-[var(--ds-border)] rounded-[var(--radius-shell)] my-[var(--ds-shell-inset)] mr-[var(--ds-shell-inset)]"
            style={{ background: 'var(--ds-app)' }}
          >
            <BetaAccessBanner />
            <Suspense fallback={<ContentFallback />}>
              <div key={location.pathname.split('/').slice(0, 2).join('/')} className="flex flex-col h-full w-full min-h-0" style={{ animation: 'appShellFadeIn 0.18s cubic-bezier(0.16,1,0.3,1) both' }}>
                {/* 2FA gate (Tranche A fix 17): blocks the shell until this
                    sign-in session passes the TOTP challenge, when 2FA is
                    enabled or the workspace requires it. */}
                <TwoFactorGate>
                  <Outlet />
                </TwoFactorGate>
              </div>
            </Suspense>
          </main>
        </div>

        <CommandPalette isOpen={commandPaletteOpen} onClose={() => setCommandPaletteOpen(false)} />
        <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
        <NotificationPanel isOpen={notificationPanelOpen} onClose={() => setNotificationPanelOpen(false)} />
      </ThemeProvider>
    </ToastProvider>
  );

  if (isDevBypass) return content;

  return (
    <>
      <Show when="signed-in">{content}</Show>
      <Show when="signed-out"><RedirectToSignIn /></Show>
    </>
  );
}
