import { describe, it, expect, beforeEach } from 'vitest';
import {
  accessErrorHeadline,
  aiCapPlainLanguage,
  bannerDismissalKey,
  daysLeftLabel,
  daysRemainingUntil,
  planLabel,
  postAuthDestination,
  rememberPendingAccess,
  clearPendingAccess,
  safeInternalRedirect,
  shouldShowBetaBanner,
  type GrantReminder,
} from '../accessApi';

// Phase 3 Slice 3 — client copy/state helpers for beta access.
describe('accessApi helpers', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  it('AI cap is plain language with the no-charge promise', () => {
    const copy = aiCapPlainLanguage(2_500_000);
    expect(copy).toContain('bounded daily AI allowance');
    expect(copy).not.toContain('million');
    expect(copy).toContain('nothing is charged');
    expect(aiCapPlainLanguage(10_000_000)).not.toContain('million');
  });

  it('plan labels normalize, unknown reads Free', () => {
    expect(planLabel('complete')).toBe('Complete');
    expect(planLabel('plus')).toBe('Plus');
    expect(planLabel('garbage')).toBe('Free');
    expect(planLabel(null)).toBe('Free');
  });

  it('days remaining ceils like the server and never goes negative', () => {
    const now = new Date('2026-12-17T12:00:00Z');
    expect(daysRemainingUntil('2027-01-16T12:00:00Z', now)).toBe(30);
    expect(daysRemainingUntil('2026-12-18T11:00:00Z', now)).toBe(1);
    expect(daysRemainingUntil('2026-12-01T00:00:00Z', now)).toBe(0);
    expect(daysRemainingUntil('not-a-date', now)).toBe(0);
    expect(daysLeftLabel(0)).toBe('ends today');
    expect(daysLeftLabel(1)).toBe('1 day left');
    expect(daysLeftLabel(9)).toBe('9 days left');
  });

  it('error headlines distinguish invalid/expired/revoked/exhausted', () => {
    expect(accessErrorHeadline('LINK_EXPIRED')).toMatch(/expired/);
    expect(accessErrorHeadline('LINK_REVOKED')).toMatch(/revoked/);
    expect(accessErrorHeadline('LINK_EXHAUSTED')).toMatch(/already been used/);
    expect(accessErrorHeadline('LINK_NOT_FOUND')).toMatch(/not valid/);
    expect(accessErrorHeadline(null)).toMatch(/unavailable/);
  });

  it('redirect validation rejects open-redirect shapes', () => {
    expect(safeInternalRedirect('/access/sa_abc')).toBe('/access/sa_abc');
    expect(safeInternalRedirect('https://evil.example')).toBeNull();
    expect(safeInternalRedirect('//evil.example')).toBeNull();
    expect(safeInternalRedirect('/\\evil.example')).toBeNull();
    expect(safeInternalRedirect(null)).toBeNull();
    expect(safeInternalRedirect('')).toBeNull();
  });

  it('post-auth destination preserves the access token, else dashboard', () => {
    expect(postAuthDestination('?redirect=%2Faccess%2Fsa_tok')).toBe('/access/sa_tok');
    expect(postAuthDestination('?redirect=https%3A%2F%2Fevil.example')).toBe('/dashboard');
    expect(postAuthDestination('')).toBe('/dashboard');
    rememberPendingAccess('sa_pending');
    expect(postAuthDestination('')).toBe('/access/sa_pending');
    // Explicit redirect param wins over the pending link.
    expect(postAuthDestination('?redirect=%2Faccess%2Fsa_other')).toBe('/access/sa_other');
    clearPendingAccess();
    expect(postAuthDestination('')).toBe('/dashboard');
  });

  const reminder = (over: Partial<GrantReminder> = {}): GrantReminder => ({
    state: 'active',
    grantId: 'grant-1',
    featurePlan: 'complete',
    aiTokenCap: 2_500_000,
    startsAt: '2026-12-17T00:00:00Z',
    endsAt: '2027-01-16T00:00:00Z',
    daysRemaining: 9,
    milestone: 'day21',
    message: 'Your beta access ends in 9 days.',
    ...over,
  });

  it('banner shows only with a server milestone message, dismissal is per-milestone', () => {
    expect(shouldShowBetaBanner(reminder(), new Set())).toBe(true);
    expect(shouldShowBetaBanner(reminder({ milestone: null, message: null }), new Set())).toBe(false);
    expect(shouldShowBetaBanner(null, new Set())).toBe(false);

    const day21Key = bannerDismissalKey(reminder())!;
    expect(shouldShowBetaBanner(reminder(), new Set([day21Key]))).toBe(false);
    // Dismissing day21 must not hide day25.
    expect(shouldShowBetaBanner(reminder({ milestone: 'day25' }), new Set([day21Key]))).toBe(true);
    expect(bannerDismissalKey(reminder({ message: null }))).toBeNull();
  });
});
