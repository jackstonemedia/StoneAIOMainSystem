import { describe, it, expect } from 'vitest';
import { envSchema, productionConfigWarnings, type Env } from '../env.js';

// Phase 6: test the REAL schema (the old copy drifted from production).
const prodBase = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://u:p@host:5432/db',
  CLERK_SECRET_KEY: 'sk_live_123',
  VITE_CLERK_PUBLISHABLE_KEY: 'pk_live_123',
  CHANNEL_ENCRYPTION_KEY: 'a'.repeat(64),
  PUBLIC_APP_URL: 'https://app.example.com',
  TRACKING_SECRET: 't'.repeat(32),
  OAUTH_STATE_SECRET: 'o'.repeat(32),
};

describe('Production Environment Validation (real schema)', () => {
  it('allows missing keys in development', () => {
    expect(envSchema.safeParse({ NODE_ENV: 'development' }).success).toBe(true);
  });
  it('accepts a complete production config', () => {
    expect(envSchema.safeParse(prodBase).success).toBe(true);
  });
  it('rejects SQLite in production', () => {
    expect(envSchema.safeParse({ ...prodBase, DATABASE_URL: 'file:./prisma/dev.db' }).success).toBe(false);
  });
  it('rejects missing CLERK_SECRET_KEY / bad CHANNEL_ENCRYPTION_KEY in production', () => {
    expect(envSchema.safeParse({ ...prodBase, CLERK_SECRET_KEY: '' }).success).toBe(false);
    expect(envSchema.safeParse({ ...prodBase, CHANNEL_ENCRYPTION_KEY: 'short' }).success).toBe(false);
  });
  it('requires OAUTH_STATE_SECRET (min 32) in production', () => {
    expect(envSchema.safeParse({ ...prodBase, OAUTH_STATE_SECRET: undefined }).success).toBe(false);
    expect(envSchema.safeParse({ ...prodBase, OAUTH_STATE_SECRET: 'short' }).success).toBe(false);
  });
  it('rejects partial Gmail OAuth config', () => {
    expect(envSchema.safeParse({ ...prodBase, GMAIL_CLIENT_ID: 'x' }).success).toBe(false);
    expect(envSchema.safeParse({ ...prodBase, GMAIL_CLIENT_ID: 'x', GMAIL_CLIENT_SECRET: 'y', GMAIL_REDIRECT_URI: 'https://app.example.com/cb' }).success).toBe(true);
  });
  it('rejects non-DeepInfra QWEN_BASE_URL and out-of-range PORT', () => {
    expect(envSchema.safeParse({ ...prodBase, QWEN_BASE_URL: 'http://example.com/v1' }).success).toBe(false);
    expect(envSchema.safeParse({ ...prodBase, QWEN_BASE_URL: 'https://example.com/v1' }).success).toBe(false);
    expect(envSchema.safeParse({ ...prodBase, QWEN_BASE_URL: 'https://api.deepinfra.com/v1/openai' }).success).toBe(true);
    expect(envSchema.safeParse({ ...prodBase, PORT: '99999' }).success).toBe(false);
  });
  it('warns loudly about launch-critical optional config', () => {
    const parsed = envSchema.parse(prodBase) as Env;
    const w = productionConfigWarnings(parsed).join(' ');
    expect(w).toContain('SENTRY_DSN');
    expect(w).toContain('PLATFORM_ADMIN_USER_IDS');
    expect(w).toContain('DEEPINFRA_API_KEY');
    expect(w).toContain('Gmail');
    expect(w).toContain('REDIS_URL');
    expect(w).toContain('EXA_API_KEY');
    const acked = envSchema.parse({ ...prodBase, ALLOW_NO_REDIS: 'true', SENTRY_DSN: 'https://x@sentry.io/1', PLATFORM_ADMIN_USER_IDS: 'user_1', DEEPINFRA_API_KEY: 'k', GMAIL_CLIENT_ID: 'x', GMAIL_CLIENT_SECRET: 'y', GMAIL_REDIRECT_URI: 'https://app.example.com/cb', STRIPE_SECRET_KEY: 'sk', STRIPE_WEBHOOK_SECRET: 'whsec', EXA_API_KEY: 'exa' }) as Env;
    expect(productionConfigWarnings(acked)).toEqual([]);
  });
});
