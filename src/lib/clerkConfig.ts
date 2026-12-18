const viteEnv = (import.meta as any).env ?? {};

// Publishable keys are intentionally public — they must be in the client bundle.
//
// Tier 2 Fix 2: there is NO fallback key. The old code silently fell back to
// a baked-in test Clerk app (pk_test_…) when VITE_CLERK_PUBLISHABLE_KEY was
// missing, so a misconfigured deploy ran auth against a test app with no
// visible error. If the key is missing now, auth is unconfigured and the app
// must fail loudly (see CLERK_AUTH_STATE / App.tsx) — never a silent test app.
export const CLERK_PUBLISHABLE_KEY = viteEnv.VITE_CLERK_PUBLISHABLE_KEY ?? '';

export const IS_DEV_AUTH_BYPASS =
  Boolean(viteEnv.DEV && viteEnv.VITE_DEV_AUTH_BYPASS === 'true');

/** How the app must react to the Clerk configuration. Pure — unit-tested. */
export type ClerkAuthState = 'ok' | 'throw-dev' | 'error-screen';

export function resolveClerkAuthState(input: {
  publishableKey?: string;
  devAuthBypass?: boolean;
  isDev?: boolean;
}): ClerkAuthState {
  if (input.publishableKey || input.devAuthBypass) return 'ok';
  // Key missing and no dev bypass: auth is unconfigured. In dev, throw so
  // the failure is loud (Vite error overlay); in the built app, App.tsx
  // renders a plain error screen instead of mounting Clerk with no key.
  return input.isDev ? 'throw-dev' : 'error-screen';
}

export const CLERK_AUTH_STATE = resolveClerkAuthState({
  publishableKey: CLERK_PUBLISHABLE_KEY,
  devAuthBypass: IS_DEV_AUTH_BYPASS,
  isDev: Boolean(viteEnv.DEV),
});

/**
 * Google SSO availability. Clerk dev instances use shared Google
 * credentials, so the button works there. Production instances require
 * custom Google OAuth credentials (redirect
 * https://clerk.<domain>/v1/oauth_callback) — until Jack supplies that
 * client and it is enabled in Clerk, "Continue with Google" would
 * dead-end, so the button is hidden in production. After configuring
 * Google in Clerk, set VITE_GOOGLE_SSO_ENABLED=true and redeploy.
 */
export function resolveGoogleSsoEnabled(input: {
  publishableKey?: string;
  flag?: string;
}): boolean {
  if (input.flag === 'true') return true;
  return Boolean(input.publishableKey?.startsWith('pk_test_'));
}

export const IS_GOOGLE_SSO_ENABLED = resolveGoogleSsoEnabled({
  publishableKey: CLERK_PUBLISHABLE_KEY,
  flag: viteEnv.VITE_GOOGLE_SSO_ENABLED,
});
