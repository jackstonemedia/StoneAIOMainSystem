// Billing Core — plan definitions unit tests.
import { describe, it, expect } from 'vitest';
import {
  PLAN_CONFIGS,
  normalizePlan,
  isKnownPlan,
  planRank,
  meetsPlan,
  qualifiesForTrial,
  TRIAL_DAYS,
  EMAIL_AND_AUTOMATION_PLAN,
} from '../plans.js';

describe('canonical plans', () => {
  it('settled launch prices: $19 / $49 / $99', () => {
    expect(PLAN_CONFIGS.basic.amount).toBe(1900);
    expect(PLAN_CONFIGS.plus.amount).toBe(4900);
    expect(PLAN_CONFIGS.complete.amount).toBe(9900);
    expect(PLAN_CONFIGS.free.amount).toBe(0);
  });

  it('web search daily caps are tiered Free 5 / Basic 20 / Plus 50 / Complete 100', () => {
    expect(PLAN_CONFIGS.free.webSearchDailyCap).toBe(5);
    expect(PLAN_CONFIGS.basic.webSearchDailyCap).toBe(20);
    expect(PLAN_CONFIGS.plus.webSearchDailyCap).toBe(50);
    expect(PLAN_CONFIGS.complete.webSearchDailyCap).toBe(100);
  });

  it('token budgets match Phase 5 metering', () => {
    expect(PLAN_CONFIGS.free.tokenBudget).toBe(100_000);
    expect(PLAN_CONFIGS.basic.tokenBudget).toBe(500_000);
    expect(PLAN_CONFIGS.plus.tokenBudget).toBe(2_500_000);
    expect(PLAN_CONFIGS.complete.tokenBudget).toBe(10_000_000);
  });

  it('legacy aliases normalize to canonical', () => {
    expect(normalizePlan('starter')).toBe('basic');
    expect(normalizePlan('pro')).toBe('plus');
    expect(normalizePlan('ultra')).toBe('complete');
    expect(normalizePlan('team')).toBe('complete');
    expect(normalizePlan('PLUS')).toBe('plus');
    expect(normalizePlan('garbage')).toBe('free');
    expect(normalizePlan(null)).toBe('free');
  });

  it('isKnownPlan rejects garbage', () => {
    expect(isKnownPlan('pro')).toBe(true);
    expect(isKnownPlan('garbage')).toBe(false);
    expect(isKnownPlan(null)).toBe(false);
  });

  it('rank order free < basic < plus < complete', () => {
    expect(planRank('free')).toBeLessThan(planRank('basic'));
    expect(planRank('basic')).toBeLessThan(planRank('plus'));
    expect(planRank('plus')).toBeLessThan(planRank('complete'));
  });

  it('email + automations require Plus (Phase 3 gating flip)', () => {
    expect(EMAIL_AND_AUTOMATION_PLAN).toBe('plus');
    expect(meetsPlan('basic', EMAIL_AND_AUTOMATION_PLAN)).toBe(false);
    expect(meetsPlan('plus', EMAIL_AND_AUTOMATION_PLAN)).toBe(true);
    expect(meetsPlan('complete', EMAIL_AND_AUTOMATION_PLAN)).toBe(true);
    expect(meetsPlan('pro', EMAIL_AND_AUTOMATION_PLAN)).toBe(true); // legacy pro maps to plus
    expect(meetsPlan('starter', EMAIL_AND_AUTOMATION_PLAN)).toBe(false); // legacy starter maps to basic
  });
});

describe('trial qualification', () => {
  it('trial is 7 days', () => {
    expect(TRIAL_DAYS).toBe(7);
  });

  it('qualifies only when never trialed and never subscribed', () => {
    expect(qualifiesForTrial({})).toBe(true);
    expect(qualifiesForTrial({ trialEndsAt: new Date() })).toBe(false);
    expect(qualifiesForTrial({ stripeSubscriptionId: 'sub_123' })).toBe(false);
  });
});
