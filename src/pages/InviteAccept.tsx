/**
 * Public invite accept page — Tier 1 Fix 9.
 * Opened from the invite email link (/invite/:token). The lookup is public
 * (the invitee may not have an account yet); accepting requires being
 * signed in, and the accept call creates the real WorkspaceMember.
 */
import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { apiFetch } from '../lib/apiClient';
import { setSelectedWorkspaceId } from '../lib/workspaceSelection';
import { useUser } from '@clerk/react';
import { IS_DEV_AUTH_BYPASS } from '../lib/clerkConfig';
import { appAuthUrl } from '../lib/appHost';
import { Button } from '../components/shared';
import { PublicBrand, PublicHeading, PublicShell, PublicSub, publicBtnClass, publicLinkClass } from './public/publicUi';

interface InviteInfo {
  email: string;
  role: string;
  workspaceName: string;
  expiresAt: string;
}

type PageState =
  | { kind: 'loading' }
  | { kind: 'invite'; info: InviteInfo }
  | { kind: 'error'; message: string }
  | { kind: 'accepted' }
  | { kind: 'already-member' }
  | { kind: 'needs-signin' };

export default function InviteAcceptPage() {
  const { token } = useParams<{ token: string }>();
  // useUser() throws when there is no <ClerkProvider /> — in dev auth bypass
  // the app mounts no provider, so fall back to the bypass state (the dev
  // user is signed in). In production the provider is always mounted.
  let isSignedIn = false;
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    isSignedIn = useUser().isSignedIn ?? false;
  } catch {
    isSignedIn = IS_DEV_AUTH_BYPASS;
  }
  const [state, setState] = useState<PageState>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) {
      setState({ kind: 'error', message: 'This invite link is not valid.' });
      return;
    }
    apiFetch(`/api/invites/${token}`)
      .then(async (r) => {
        const d = await r.json().catch(() => null);
        if (!r.ok) throw new Error(d?.error || 'This invite link is not valid.');
        setState({ kind: 'invite', info: d as InviteInfo });
      })
      .catch((err: any) => setState({ kind: 'error', message: err?.message || 'This invite link is not valid.' }));
  }, [token]);

  const handleAccept = async () => {
    if (!token) return;
    setBusy(true);
    try {
      const r = await apiFetch(`/api/invites/${token}/accept`, { method: 'POST' });
      const d = await r.json().catch(() => null);
      if (r.status === 401) {
        setState({ kind: 'needs-signin' });
        return;
      }
      if (r.status === 409) {
        setState({ kind: 'already-member' });
        return;
      }
      if (!r.ok) throw new Error(d?.error || 'Could not accept this invite.');
      // Complete-platform item 4: land the invitee in the invited workspace,
      // not whichever workspace findFirst would have returned.
      if (d?.workspaceId) setSelectedWorkspaceId(d.workspaceId);
      setState({ kind: 'accepted' });
    } catch (err: any) {
      setState({ kind: 'error', message: err?.message || 'Could not accept this invite.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <PublicShell>
      <div className="text-center">
        <PublicBrand />
        {state.kind === 'loading' && <p className="text-body-lg text-[var(--text-muted)] mt-6">Checking your invite…</p>}

        {state.kind === 'error' && (
          <>
            <PublicHeading>Invite unavailable</PublicHeading>
            <PublicSub>{state.message}</PublicSub>
            <Link to="/" className={`${publicBtnClass} mt-6 w-full`}>Go to Stone AIO</Link>
          </>
        )}

        {state.kind === 'invite' && (
          <>
            <PublicHeading>You've been invited to join</PublicHeading>
            <p className="text-page font-semibold mt-1">{state.info.workspaceName}</p>
            <p className="text-body-lg text-[var(--text-muted)] mt-2 leading-relaxed">
              Invited as <span className="font-semibold text-[var(--text-main)]">{state.info.email}</span> · role{' '}
              <span className="font-semibold text-[var(--text-main)]">{state.info.role}</span>
            </p>
            <p className="text-body text-[var(--text-muted)] mt-1">
              Expires {new Date(state.info.expiresAt).toLocaleDateString()}
            </p>
            {!isSignedIn && (
              <p className="text-body text-[var(--ds-warning)] mt-4 leading-relaxed">
                You'll need a Stone AIO account — sign up, then open this link again to join.
              </p>
            )}
            <Button variant="primary" onClick={handleAccept} disabled={busy || !isSignedIn} className="mt-6 h-11 px-5 text-body-lg w-full whitespace-normal">
              {busy ? 'Joining…' : `Accept invite & join ${state.info.workspaceName}`}
            </Button>
            {!isSignedIn && (
              <div className="mt-4 flex items-center justify-center gap-5 text-body-lg">
                <a href={appAuthUrl('/signup')} className={publicLinkClass}>Sign up</a>
                <a href={appAuthUrl('/login')} className={publicLinkClass}>Log in</a>
              </div>
            )}
          </>
        )}

        {state.kind === 'needs-signin' && (
          <>
            <PublicHeading>Sign in to accept</PublicHeading>
            <PublicSub>
              You're not signed in. Sign in (or sign up), then open this invite link again to join.
            </PublicSub>
            <div className="mt-6 space-y-3">
              <a href={appAuthUrl('/login')} className={`${publicBtnClass} w-full`}>Log in</a>
              <p className="text-body-lg"><a href={appAuthUrl('/signup')} className={publicLinkClass}>Sign up</a></p>
            </div>
          </>
        )}

        {state.kind === 'already-member' && (
          <>
            <PublicHeading>You're already a member</PublicHeading>
            <PublicSub>This account already belongs to the workspace.</PublicSub>
            <Link to="/dashboard" className={`${publicBtnClass} mt-6 w-full`}>Go to the workspace</Link>
          </>
        )}

        {state.kind === 'accepted' && (
          <>
            <PublicHeading>Welcome aboard</PublicHeading>
            <PublicSub>You've joined the workspace.</PublicSub>
            <Link to="/dashboard" className={`${publicBtnClass} mt-6 w-full`}>Open the workspace</Link>
          </>
        )}
      </div>
    </PublicShell>
  );
}
