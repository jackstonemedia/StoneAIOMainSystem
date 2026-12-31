/**
 * Public beta access page (Phase 3 Slice 3) — /access/:token.
 *
 * The preview is public (the tester may not have an account yet) and
 * reveals only feature level / duration / AI cap. Redeeming requires
 * being signed in; the signup/login CTAs carry the token through the
 * auth round-trip (redirect param + sessionStorage) so it is never lost.
 * Invalid / expired / revoked / exhausted links say so plainly.
 */
import { useEffect, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useUser } from '@clerk/react';
import { Check, Loader2 } from '../components/shared/icons';
import { Button, Radio, TextField } from '../components/shared';
import { PublicBrand, PublicHeading, PublicShell, PublicSub, publicBtnClass, publicLinkClass } from './public/publicUi';
import { IS_DEV_AUTH_BYPASS } from '../lib/clerkConfig';
import { DISCORD_INVITE_URL } from '../lib/community';
import { appAuthUrl } from '../lib/appHost';
import { setSelectedWorkspaceId } from '../lib/workspaceSelection';
import {
  accessFetch,
  accessErrorHeadline,
  aiCapPlainLanguage,
  clearPendingAccess,
  planLabel,
  rememberPendingAccess,
  type AccessPreview,
} from '../lib/accessApi';

type PageState =
  | { kind: 'loading' }
  | { kind: 'preview'; preview: AccessPreview }
  | { kind: 'error'; headline: string; message: string }
  | { kind: 'redeemed'; endsAt: string | null };

export default function AccessPage() {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();
  // useUser() throws without <ClerkProvider /> (dev auth bypass) — same
  // fallback as InviteAccept.
  let isSignedIn = false;
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    isSignedIn = useUser().isSignedIn ?? false;
  } catch {
    isSignedIn = IS_DEV_AUTH_BYPASS;
  }
  const [state, setState] = useState<PageState>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);
  const [redeemError, setRedeemError] = useState<string | null>(null);
  const [target, setTarget] = useState<'current' | 'new'>('current');
  const [workspaceName, setWorkspaceName] = useState('');

  useEffect(() => {
    if (!token) {
      setState({ kind: 'error', headline: accessErrorHeadline('LINK_NOT_FOUND'), message: 'This access link is not valid.' });
      return;
    }
    rememberPendingAccess(token);
    let cancelled = false;
    accessFetch<AccessPreview>(`/api/access/${encodeURIComponent(token)}/preview`).then((r) => {
      if (cancelled) return;
      if (r.ok && r.data) {
        setState({ kind: 'preview', preview: r.data });
      } else {
        setState({
          kind: 'error',
          headline: accessErrorHeadline(r.code),
          message: r.error || 'This access link is not valid.',
        });
      }
    });
    return () => { cancelled = true; };
  }, [token]);

  const handleRedeem = async () => {
    if (!token || busy) return;
    setBusy(true);
    setRedeemError(null);
    const r = await accessFetch<{ grant: { endsAt: string }; workspaceId: string; createdWorkspace: boolean }>(
      '/api/access/redeem',
      {
        method: 'POST',
        body: JSON.stringify({
          token,
          createWorkspace: target === 'new',
          workspaceName: target === 'new' ? workspaceName.trim() || undefined : undefined,
        }),
      },
    );
    setBusy(false);
    if (r.ok && r.data) {
      clearPendingAccess();
      if (r.data.workspaceId) setSelectedWorkspaceId(r.data.workspaceId);
      setState({ kind: 'redeemed', endsAt: r.data.grant?.endsAt ?? null });
      // Land in onboarding so the first win happens with access active.
      navigate('/onboarding');
      return;
    }
    if (r.code === 'LINK_EXPIRED' || r.code === 'LINK_REVOKED' || r.code === 'LINK_EXHAUSTED' || r.code === 'LINK_NOT_FOUND') {
      setState({ kind: 'error', headline: accessErrorHeadline(r.code), message: r.error || 'This access link is unavailable.' });
      return;
    }
    setRedeemError(r.error || 'Could not redeem this access link. Please try again.');
  };

  const redirectParam = token ? `?redirect=${encodeURIComponent(`/access/${token}`)}` : '';

  return (
    <PublicShell>
        <PublicBrand />

        {state.kind === 'loading' && (
          <p className="text-body-lg text-[var(--text-muted)] mt-6 text-center flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> Checking your access link…
          </p>
        )}

        {state.kind === 'error' && (
          <div className="text-center">
            <PublicHeading>{state.headline}</PublicHeading>
            <PublicSub>{state.message}</PublicSub>
            <PublicSub>
              You can still start on the free plan, and ask whoever sent you this link for a fresh one.
            </PublicSub>
            <a href={appAuthUrl('/signup')} className={`${publicBtnClass} mt-6 w-full`}>Start free</a>
            <div className="mt-4">
              <Link to="/" className={`text-body-lg ${publicLinkClass}`}>Go to Stone AIO</Link>
            </div>
          </div>
        )}

        {state.kind === 'preview' && (
          <>
            <PublicHeading>You have beta access to Stone AIO</PublicHeading>
            <PublicSub>
              {state.preview.durationDays} days of {planLabel(state.preview.featurePlan)}-level features, free.
              No card required, and nothing is charged when it ends.
            </PublicSub>

            <ul className="mt-5 space-y-2.5 text-body-lg leading-relaxed">
              <li className="flex items-start gap-2">
                <Check className="w-4 h-4 text-[var(--ds-success)] shrink-0 mt-1" />
                <span>Every {planLabel(state.preview.featurePlan)} feature unlocked — CRM, inbox, calendar, email campaigns, automations, and the AI Agent.</span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="w-4 h-4 text-[var(--ds-success)] shrink-0 mt-1" />
                <span>AI allowance: {aiCapPlainLanguage(state.preview.aiTokenCap)}</span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="w-4 h-4 text-[var(--ds-success)] shrink-0 mt-1" />
                <span>
                  On day {state.preview.durationDays} your workspace moves to the Free plan unless you pick a paid
                  plan. Your data stays intact either way — nothing is deleted.
                </span>
              </li>
              {state.preview.restricted && (
                <li className="flex items-start gap-2">
                  <Check className="w-4 h-4 text-[var(--ds-success)] shrink-0 mt-1" />
                  <span>This link is restricted to a specific email — sign in with the invited email to redeem it.</span>
                </li>
              )}
            </ul>

            {DISCORD_INVITE_URL && (
              <p className="text-body-lg text-[var(--text-muted)] mt-4 text-center leading-relaxed">
                Join the beta community on{' '}
                <a href={DISCORD_INVITE_URL} target="_blank" rel="noreferrer" className={publicLinkClass}>
                  Discord
                </a>{' '}
                to share feedback and shape what gets built next.
              </p>
            )}

            {isSignedIn ? (
              <div className="mt-6">
                <div className="space-y-2.5 text-body-lg">
                  <label className="flex items-center gap-2.5 cursor-pointer min-h-11">
                    <Radio name="access-target" checked={target === 'current'} onChange={() => setTarget('current')} ariaLabel="Apply beta access to my current workspace" />
                    <span>Apply beta access to my current workspace</span>
                  </label>
                  <label className="flex items-center gap-2.5 cursor-pointer min-h-11">
                    <Radio name="access-target" checked={target === 'new'} onChange={() => setTarget('new')} ariaLabel="Create a new workspace for it" />
                    <span>Create a new workspace for it</span>
                  </label>
                  {target === 'new' && (
                    <TextField
                      value={workspaceName}
                      onChange={(e) => setWorkspaceName(e.target.value)}
                      placeholder="Workspace name (e.g. your business name)"
                      aria-label="Workspace name"
                      autoComplete="organization"
                      className="h-11 px-3.5 text-body-lg mt-1"
                      maxLength={200}
                    />
                  )}
                </div>
                {redeemError && <p role="alert" className="text-body text-[var(--ds-danger)] mt-3">{redeemError}</p>}
                <Button
                  variant="primary"
                  onClick={handleRedeem}
                  disabled={busy}
                  className="mt-4 h-11 px-5 text-body-lg w-full whitespace-normal"
                >
                  {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                  {busy ? 'Activating…' : `Activate my ${state.preview.durationDays} days of beta access`}
                </Button>
              </div>
            ) : (
              <div className="mt-6">
                <a href={appAuthUrl(`/signup${redirectParam}`)} className={`${publicBtnClass} w-full`}>
                  Create your account to activate
                </a>
                <p className="text-body text-[var(--text-muted)] mt-3 text-center">
                  Already have an account?{' '}
                  <a href={appAuthUrl(`/login${redirectParam}`)} className={publicLinkClass}>Log in</a>
                  {' '}— we will bring you back to this link.
                </p>
              </div>
            )}
          </>
        )}

        {state.kind === 'redeemed' && (
          <div className="text-center">
            <PublicHeading>Beta access is active</PublicHeading>
            <PublicSub>
              {state.endsAt
                ? `Your workspace has full access until ${new Date(state.endsAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}.`
                : 'Your workspace now has full beta access.'}
            </PublicSub>
            <Link to="/onboarding" className={`${publicBtnClass} mt-6 w-full`}>Get started</Link>
          </div>
        )}
    </PublicShell>
  );
}
