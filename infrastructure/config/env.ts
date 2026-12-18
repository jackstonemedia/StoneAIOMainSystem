import 'dotenv/config';
import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),

  // Database
  DATABASE_URL: z.string().default('file:./prisma/dev.db'),

  // AI — Qwen single-model launch AI on DeepInfra (packages/ai/qwen-client.ts).
  // All optional at boot: unconfigured AI is an honest AI-unavailable
  // state, never a server crash. QWEN_MODEL/QWEN_BASE_URL default to the
  // pinned DeepInfra model/endpoint; wrong values fail AI calls loudly
  // in the client instead of taking the whole server down.
  DEEPINFRA_API_KEY: z.string().optional(),
  QWEN_API_KEY: z.string().optional(),
  QWEN_BASE_URL: z.string().optional(),
  QWEN_MODEL: z.string().optional(),
  // AI kill switch + daily per-workspace caps (slice 4). Kill switch
  // pauses every AI surface honestly; caps pause AI for one workspace
  // for the rest of the UTC day. Unset cap = no daily cap (monthly
  // plan budget still applies).
  AI_KILL_SWITCH: z.string().optional(),
  AI_DAILY_WORKSPACE_TOKEN_CAP: z.string().optional(),
  AI_DAILY_WORKSPACE_ACTION_CAP: z.string().optional(),
  // Web search (Exa, one provider). Optional at boot: unset =
  // web_search tool answers honest unavailable, never fake results.
  EXA_API_KEY: z.string().optional(),
  WEB_SEARCH_DAILY_WORKSPACE_CAP: z.string().optional(),

  // Messaging
  TWILIO_ACCOUNT_SID: z.string().optional(),
  TWILIO_AUTH_TOKEN: z.string().optional(),
  TWILIO_PHONE_NUMBER: z.string().optional(),

  // Meta (Facebook/Instagram)
  META_CLIENT_ID: z.string().optional(),
  META_CLIENT_SECRET: z.string().optional(),
  META_WEBHOOK_VERIFY_TOKEN: z.string().optional(),

  // App
  VITE_APP_URL: z.string().default('http://localhost:5173'),
  PUBLIC_APP_URL: z.string().optional(),
  ALLOWED_ORIGINS: z.string().optional(),

  // Auth (Clerk)
  CLERK_SECRET_KEY: z.string().optional(),
  VITE_CLERK_PUBLISHABLE_KEY: z.string().optional(),

  // Email
  RESEND_RATE_LIMIT_PER_SECOND: z.coerce.number().default(10),

  // Create with AI — HMAC secret for signed click-tracking tokens (spec §20).
  // Optional in dev (an ephemeral per-boot secret is used when unset, so
  // tokens validate only within the same server run); set it in production
  // so tokens survive restarts. Generate with:
  // node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  TRACKING_SECRET: z.string().optional(),

  // TikTok OAuth
  TIKTOK_CLIENT_KEY: z.string().optional(),
  TIKTOK_CLIENT_SECRET: z.string().optional(),

  // LinkedIn OAuth
  LINKEDIN_CLIENT_ID: z.string().optional(),
  LINKEDIN_CLIENT_SECRET: z.string().optional(),

  // Stripe
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),

  // Gmail OAuth
  GMAIL_CLIENT_ID: z.string().optional(),
  GMAIL_CLIENT_SECRET: z.string().optional(),
  GMAIL_REDIRECT_URI: z.string().optional(),

  // Outlook / Microsoft OAuth
  OUTLOOK_CLIENT_ID: z.string().optional(),
  OUTLOOK_CLIENT_SECRET: z.string().optional(),
  OUTLOOK_REDIRECT_URI: z.string().optional(),

  // Token encryption — generate with:
  // node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  CHANNEL_ENCRYPTION_KEY: z.string().optional(),

  // Sentry error monitoring (B-2) — optional; empty = monitoring disabled (no-op).
  SENTRY_DSN: z.string().optional(),
  SENTRY_ENVIRONMENT: z.string().optional(),

  // Redis — consumed by bullmq and workflow queue
  REDIS_URL: z.string().optional(),
  OAUTH_STATE_SECRET: z.string().optional(),
  PLATFORM_ADMIN_USER_IDS: z.string().optional(),
  ENABLE_SMS: z.string().optional(),
  ENABLE_OUTLOOK: z.string().optional(),
  ENABLE_META: z.string().optional(),
  // Explicit single-instance acknowledgement: without REDIS_URL queues
  // run in-process (email sends included) and realtime is per-instance.
  ALLOW_NO_REDIS: z.string().optional(),
  APP_VERSION: z.string().optional(),
}).superRefine((data, ctx) => {
  if (data.NODE_ENV === 'production') {
    // P0.2 & P0.3: Database in production MUST be PostgreSQL, never SQLite
    if (!data.DATABASE_URL || data.DATABASE_URL.startsWith('file:') || data.DATABASE_URL.includes('sqlite') || data.DATABASE_URL.includes('dev.db')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['DATABASE_URL'],
        message: 'Production DATABASE_URL must be a PostgreSQL connection string (postgresql:// or postgres://), not SQLite or file:.'
      });
    }

    // P0.1: Clerk secret key is required in production to prevent dev-bypass
    if (!data.CLERK_SECRET_KEY || data.CLERK_SECRET_KEY.trim() === '') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CLERK_SECRET_KEY'],
        message: 'CLERK_SECRET_KEY is strictly required in production mode.'
      });
    }

    // P0.7: Channel encryption key is required in production and must be 64-char hex
    if (!data.CHANNEL_ENCRYPTION_KEY || data.CHANNEL_ENCRYPTION_KEY.length !== 64 || !/^[0-9a-fA-F]{64}$/.test(data.CHANNEL_ENCRYPTION_KEY)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CHANNEL_ENCRYPTION_KEY'],
        message: 'CHANNEL_ENCRYPTION_KEY is required in production and must be a 64-character hex string (32 bytes AES-256).'
      });
    }
    if (!data.PUBLIC_APP_URL || !data.PUBLIC_APP_URL.startsWith('https://')) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['PUBLIC_APP_URL'], message: 'PUBLIC_APP_URL must be set to the public https app URL in production.' });
    }
    if (data.STRIPE_SECRET_KEY && !data.STRIPE_WEBHOOK_SECRET) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['STRIPE_WEBHOOK_SECRET'], message: 'STRIPE_WEBHOOK_SECRET is required when STRIPE_SECRET_KEY is set in production.' });
    }
    const pk = data.VITE_CLERK_PUBLISHABLE_KEY || '';
    const sk = data.CLERK_SECRET_KEY || '';
    if (pk && sk && ((pk.includes('_live_') && !sk.includes('_live_')) || (pk.includes('_test_') && !sk.includes('_test_')))) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['VITE_CLERK_PUBLISHABLE_KEY'], message: 'Clerk publishable and secret keys must be from the same instance/mode.' });
    }
    if (!data.OAUTH_STATE_SECRET || data.OAUTH_STATE_SECRET.length < 32) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['OAUTH_STATE_SECRET'], message: 'OAUTH_STATE_SECRET is required in production (min 32 chars) — Gmail/channel connect refuses to issue OAuth state without it.' });
    }
    const gmailParts = [data.GMAIL_CLIENT_ID, data.GMAIL_CLIENT_SECRET, data.GMAIL_REDIRECT_URI].filter(Boolean).length;
    if (gmailParts > 0 && gmailParts < 3) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['GMAIL_CLIENT_ID'], message: 'Gmail OAuth is partially configured: set all of GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REDIRECT_URI or none.' });
    }
    if (data.QWEN_BASE_URL && data.QWEN_BASE_URL.replace(/\/+$/, '') !== 'https://api.deepinfra.com/v1/openai') {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['QWEN_BASE_URL'], message: 'QWEN_BASE_URL must be unset or the pinned DeepInfra endpoint https://api.deepinfra.com/v1/openai in production.' });
    }
    if (!data.TRACKING_SECRET) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['TRACKING_SECRET'], message: 'TRACKING_SECRET is required in production so unsubscribe/tracking tokens survive restarts.' });
    }
  }
});

export type Env = z.infer<typeof envSchema>;

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌ [FATAL] Invalid environment configuration:');
  parsed.error.issues.forEach(issue => {
    console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
  });
  process.exit(1);
}

export const env: Env = parsed.data;

/** Loud boot warnings for launch-critical-but-optional config (Phase 6).
 *  These degrade honestly instead of crashing, but must never be silent. */
export function productionConfigWarnings(e: Env): string[] {
  if (e.NODE_ENV !== 'production') return [];
  const w: string[] = [];
  if (!e.SENTRY_DSN) w.push('SENTRY_DSN unset — server errors are NOT reported to Sentry.');
  if (!e.PLATFORM_ADMIN_USER_IDS) w.push('PLATFORM_ADMIN_USER_IDS empty — nobody can create beta access links or extend grants.');
  if (!e.DEEPINFRA_API_KEY && !e.QWEN_API_KEY) w.push('DEEPINFRA_API_KEY unset — AI surfaces show honest unavailable states.');
  if (!e.EXA_API_KEY) w.push('EXA_API_KEY unset — AI web search answers honest unavailable until the key is added.');
  if (!e.GMAIL_CLIENT_ID) w.push('Gmail OAuth unset — no mailbox can connect; email sending is unavailable.');
  if (!e.REDIS_URL && e.ALLOW_NO_REDIS !== 'true') w.push('REDIS_URL unset — queues/realtime run in-process (single instance only). Set REDIS_URL or ALLOW_NO_REDIS=true to acknowledge.');
  if (!e.STRIPE_SECRET_KEY) w.push('STRIPE_SECRET_KEY unset — checkout/portal answer honest 503; beta access links still work.');
  if (e.ENABLE_SMS === 'true' || e.ENABLE_OUTLOOK === 'true' || e.ENABLE_META === 'true') w.push('A parked channel flag (ENABLE_SMS/OUTLOOK/META) is ON — those channels are not launch-proven.');
  return w;
}

for (const warning of productionConfigWarnings(env)) {
  console.warn(`⚠️ [config] ${warning}`);
}
