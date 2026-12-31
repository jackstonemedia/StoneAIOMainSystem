import React, { useState } from 'react';
import { useSignUp, useClerk } from '@clerk/react';
import { useNavigate, Link } from 'react-router-dom';
import { Loader2, Eye, EyeOff, AlertCircle, ArrowLeft } from '../components/shared/icons';
import EnterpriseAuthLayout from '../components/layout/EnterpriseAuthLayout';
import { Button, TextField } from '../components/shared';
import { postAuthDestination } from '../lib/accessApi';
import { IS_GOOGLE_SSO_ENABLED } from '../lib/clerkConfig';

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-[18px] h-[18px]" aria-hidden="true">
      <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
      <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
      <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
      <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
    </svg>
  );
}

export default function Signup() {
  const { signUp, fetchStatus } = useSignUp();
  const isLoaded = fetchStatus !== 'fetching';
  const clerk = useClerk();
  const navigate = useNavigate();

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [step, setStep] = useState<'form' | 'verify'>('form');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(false);

  const handleGoogleSignUp = async () => {
    if (!signUp) return;
    setOauthLoading(true);
    setError('');
    try {
      // Sign out any existing session so Google always shows account picker
      await clerk.signOut();
      const result = await signUp.sso({
        strategy: 'oauth_google',
        redirectUrl: `${window.location.origin}${postAuthDestination(window.location.search)}`,
        redirectCallbackUrl: `${window.location.origin}/sso-callback`,
        oidcPrompt: 'select_account',
      });
      if (result.error) throw result.error;
    } catch (err: any) {
      setOauthLoading(false);
      setError(err?.errors?.[0]?.longMessage || err?.message || 'Google sign-up failed. Please try again.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLoaded) return;
    setLoading(true);
    setError('');
    try {
      const result = await signUp.password({ firstName, lastName, emailAddress: email, password });
      if (result.error) throw result.error;
      if (signUp.status === 'complete') {
        const finalized = await signUp.finalize();
        if (finalized.error) throw finalized.error;
        navigate(postAuthDestination(window.location.search));
        return;
      }
      // Email verification required
      const sent = await signUp.verifications.sendEmailCode();
      if (sent.error) throw sent.error;
      setStep('verify');
    } catch (err: any) {
      setError(err.errors?.[0]?.longMessage || err.errors?.[0]?.message || err.longMessage || err.message || 'Failed to create account.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLoaded) return;
    setLoading(true);
    setError('');
    try {
      const result = await signUp.verifications.verifyEmailCode({ code });
      if (result.error) throw result.error;
      if (signUp.status === 'complete') {
        const finalized = await signUp.finalize();
        if (finalized.error) throw finalized.error;
        navigate(postAuthDestination(window.location.search));
      } else {
        setError('Verification incomplete. Please try again.');
      }
    } catch (err: any) {
      setError(err.errors?.[0]?.longMessage || err.errors?.[0]?.message || err.longMessage || err.message || 'Invalid verification code.');
    } finally {
      setLoading(false);
    }
  };

  // ── Step 2: OTP Verification ──────────────────────────────────────────────
  if (step === 'verify') {
    return (
      <EnterpriseAuthLayout>
        <div className="w-full max-w-[400px]">
          <Button
            variant="link"
            onClick={() => { setStep('form'); setError(''); }}
            className="h-auto px-0 text-body mb-8"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back
          </Button>

          <div className="mb-8">
            <h1 className="font-display text-page font-semibold tracking-tight text-[var(--text-main)] mb-1.5">Check your email</h1>
            <p className="text-body-lg text-[var(--text-muted)]">
              We sent a 6-digit code to <span className="text-[var(--text-main)] font-medium">{email}</span>
            </p>
          </div>

          {error && (
            <div role="alert" className="flex items-start gap-2.5 p-3 mb-5 rounded-[var(--radius-control)] bg-[var(--ds-danger-bg)]">
              <AlertCircle className="w-4 h-4 text-[var(--ds-danger)] shrink-0 mt-0.5" />
              <p className="text-body text-[var(--ds-danger)] leading-snug">{error}</p>
            </div>
          )}

          <form onSubmit={handleVerify} className="space-y-4">
            <div>
              <label htmlFor="signup-otp" className="block text-caption font-medium text-[var(--text-muted)] mb-1.5">
                Verification code
              </label>
              <TextField
                id="signup-otp" autoComplete="one-time-code"
                type="text"
                inputMode="numeric"
                required
                value={code}
                onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                className="h-14 px-3.5 text-page font-mono text-center tracking-[0.4em] indent-[0.4em]"
              />
            </div>
            <Button
              variant="primary"
              id="signup-verify-btn"
              type="submit"
              disabled={loading || code.length !== 6}
              className="w-full h-11 text-body-lg"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Verify & Continue'}
            </Button>
          </form>
        </div>
      </EnterpriseAuthLayout>
    );
  }

  // ── Step 1: Registration Form ─────────────────────────────────────────────
  return (
    <EnterpriseAuthLayout>
      <div className="w-full max-w-[400px]">

        {/* Header */}
        <div className="mb-8">
          <h1 className="font-display text-page font-semibold tracking-tight text-[var(--text-main)] mb-1.5">Create an account</h1>
          <p className="text-body-lg text-[var(--text-muted)]">Start running the customer side of your business in one place.</p>
        </div>

        {/*
          IMPORTANT: Required by Clerk SDK (v5+) for headless flows.
          Clerk auto-mounts the Cloudflare Turnstile bot-protection widget here.
          data-cl-theme="dark" styles it to match our dark UI.
        */}
        <div id="clerk-captcha" data-cl-theme="dark" />

        {/* Google SSO: hidden until custom Google OAuth credentials are
            configured in Clerk production (see clerkConfig.ts). */}
        {IS_GOOGLE_SSO_ENABLED && (
          <>
          {/* Google OAuth */}
          <Button
            variant="secondary"
            id="signup-google-btn"
            onClick={handleGoogleSignUp}
            disabled={oauthLoading || !isLoaded}
            className="w-full h-11 px-4 mb-5 text-body-lg"
          >
            {oauthLoading
              ? <Loader2 className="w-4 h-4 animate-spin" />
              : <GoogleIcon />
            }
            <span>Continue with Google</span>
          </Button>

          {/* Divider */}
          <div className="flex items-center gap-3 mb-5">
            <div className="flex-1 h-px bg-[var(--border)]" />
            <span className="text-caption uppercase tracking-[0.06em] font-medium text-[var(--text-muted)]">or</span>
            <div className="flex-1 h-px bg-[var(--border)]" />
          </div>
          </>
        )}

        {/* Error alert */}
        {error && (
          <div role="alert" className="flex items-start gap-2.5 p-3 mb-5 rounded-[var(--radius-control)] bg-[var(--ds-danger-bg)]">
            <AlertCircle className="w-4 h-4 text-[var(--ds-danger)] shrink-0 mt-0.5" />
            <p className="text-body text-[var(--ds-danger)] leading-snug">{error}</p>
          </div>
        )}

        {/* Registration form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="signup-first" className="block text-caption font-medium text-[var(--text-muted)] mb-1.5">
                First name
              </label>
              <TextField
                id="signup-first" autoComplete="given-name"
                type="text"
                required
                value={firstName}
                onChange={e => setFirstName(e.target.value)}
                placeholder="Jane"
                className="h-11 px-3.5 text-body-lg"
              />
            </div>
            <div>
              <label htmlFor="signup-last" className="block text-caption font-medium text-[var(--text-muted)] mb-1.5">
                Last name
              </label>
              <TextField
                id="signup-last" autoComplete="family-name"
                type="text"
                required
                value={lastName}
                onChange={e => setLastName(e.target.value)}
                placeholder="Doe"
                className="h-11 px-3.5 text-body-lg"
              />
            </div>
          </div>

          <div>
            <label htmlFor="signup-email" className="block text-caption font-medium text-[var(--text-muted)] mb-1.5">
              Email address
            </label>
            <TextField
              id="signup-email" autoComplete="email"
              type="email"
              required
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="you@company.com"
              className="h-11 px-3.5 text-body-lg"
            />
          </div>

          <div>
            <label htmlFor="signup-password" className="block text-caption font-medium text-[var(--text-muted)] mb-1.5">
              Password
            </label>
            <div className="relative">
              <TextField
                id="signup-password" autoComplete="new-password"
                type={showPassword ? 'text' : 'password'}
                required
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="Min. 8 characters"
                className="h-11 pl-3.5 pr-10 text-body-lg"
              />
              <Button
                variant="link"
                iconOnly
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword(!showPassword)}
                icon={showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 h-8 w-8 text-[var(--text-muted)] hover:text-[var(--text-main)] hover:no-underline"
              />
            </div>
          </div>

          <Button
            variant="primary"
            id="signup-submit-btn"
            type="submit"
            disabled={loading || !isLoaded}
            className="w-full h-11 mt-1 text-body-lg"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Create Account'}
          </Button>
        </form>

        <p className="mt-6 text-center text-body text-[var(--text-muted)]">
          Already have an account?{' '}
          <Link to="/login" className="text-[var(--text-main)] font-semibold underline-offset-4 hover:underline">Log in</Link>
        </p>
      </div>
    </EnterpriseAuthLayout>
  );
}
