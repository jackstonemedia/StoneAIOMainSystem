/**
 * Stone AIO — Server Bootstrap
 * Environment config reloaded.
 *
 * Route logic:      api/routes/*.routes.ts
 * Business logic:   api/services/*.service.ts
 * Middleware:       api/middleware/*.ts
 * Webhooks:         api/webhooks/*.handler.ts
 * Infrastructure:   infrastructure/
 */

import 'dotenv/config';
console.log('>>> [server.ts] Loading modules (structured copilot intake v2)...');
import { initSentry } from './api/utils/sentry.js';
import express from 'express';
import cors from 'cors';
import path from 'path';
import helmet from 'helmet';
import compression from 'compression';
import rateLimit from 'express-rate-limit';

// ── Route modules (api/routes/*.routes.ts) ───────────────────────────────────
import crmRouter           from './api/routes/crm.routes.js';
import opportunitiesRouter from './api/routes/opportunities.routes.js';
import customerWorkflowsRouter, { publicCustomerWorkflowsRouter } from './api/routes/customer-workflows.routes.js';
import filesRouter, { publicLogoRouter } from './api/routes/files.routes.js';
import libraryRouter, { publicLibraryRouter } from './api/routes/library.routes.js';
import { requireWriteAccess } from './api/middleware/tenant-guard.js';
import businessRouter      from './api/routes/business.routes.js';
import settingsRouter      from './api/routes/settings.routes.js';
import captureRouter       from './api/routes/capture.routes.js';
import gdprRouter          from './api/routes/gdpr.routes.js';
import onboardingRouter    from './api/routes/onboarding.routes.js';
import feedbackRouter      from './api/routes/feedback.routes.js';
import workspacesRouter    from './api/routes/workspaces.routes.js';
import notificationsRouter from './api/routes/notifications.routes.js';
import billingRouter, { stripeWebhookHandler } from './api/routes/billing.routes.js';
import workflowRouter      from './api/routes/workflows.routes.js';
import tablesRouter        from './api/routes/tables.routes.js';
import workflowAiRouter    from './api/routes/workflow-ai.routes.js';
import aiRouter            from './api/routes/ai.routes.js';
import aiActionsRouter     from './api/routes/ai-actions.routes.js';
import chatRouter          from './api/routes/chat.routes.js';
import assistantRouter     from './api/routes/assistant.routes.js';
import crmActionsRouter    from './api/routes/crm-actions.routes.js';
import integrationsRouter  from './api/routes/integrations.routes.js';
import { releasesRouter }  from './api/routes/releases.routes.js';
import adsRouter           from './api/routes/ads.routes.js';
import leadsRouter         from './api/routes/leads.routes.js';
import { sdrRouter }       from './api/routes/sdr.routes.js';
import { startLeadWorker } from './api/services/leads/lead-worker.service.js';
import { facebookLeadsWebhookVerify, facebookLeadsWebhookPost } from './api/webhooks/facebook-leads.webhook.js';
import { startAdsMetricsSyncJob } from './api/jobs/ads-metrics-sync.job.js';
import { startGoogleLeadPollJob }  from './api/jobs/google-ads-lead-poll.job.js';
import publicBookingRouter from './api/routes/public-booking.routes.js';
import { marketingHostMiddleware } from './api/middleware/marketingHost.js';
import publicLandingRouter from './api/routes/public-landing.routes.js';
import publicFunnelsRouter from './api/routes/public-funnels.routes.js';
import invitesRouter, { publicInvitesRouter } from './api/routes/invites.routes.js';
import { accessRouter, publicAccessRouter } from './api/routes/access.routes.js';

// ── Email Marketing Module ─────────────────────────────────────────────────────
import emailMarketingRouter, { handleUnsubscribeGet, handleUnsubscribePost, handleTrackClick, handleTrackOpen } from './api/routes/email-marketing.routes.js';
import { startEmailSendWorker } from './api/services/email-marketing/email-send-worker.service.js';
import { triggerScheduledCampaigns } from './api/services/email-marketing/campaigns.service.js';
import { runDueScheduledTasks } from './api/services/assistant/scheduled-task-runner.js';

// ── Middleware ────────────────────────────────────────────────────────────────
import { errorHandler }      from './api/middleware/error.js';
import { resolveWorkspace }  from './api/middleware/workspace.js';
import { requireTwoFactorVerified } from './api/middleware/requireTwoFactor.js';
import { parkedGate } from './api/middleware/parked-gate.js';

// ── Inbox ─────────────────────────────────────────────────────────────────────
import inboxRouter from './api/routes/inbox.routes.js';
import inboxWidgetRouter from './api/routes/inbox-widget.routes.js';
import inboxCopilotRouter from './api/routes/inbox-copilot.routes.js';
import conversationCopilotRouter from './api/routes/conversation-copilot.routes.js';
import searchRouter from './api/routes/search.routes.js';
import outboxRouter from './api/routes/outbox.routes.js';
import jobsRouter from './api/routes/jobs.routes.js';

// ── Channel routes + webhook handlers + realtime ─────────────────────────────
import channelsRouter from './api/routes/channels.routes.js';
import landingPagesRouter from './api/routes/landing-pages.routes.js';
import funnelsRouter from './api/routes/funnels.routes.js';
import { twilioSmsHandler } from './api/webhooks/twilio-sms.handler.js';
import { formCaptureWebhook, formCapturePage } from './api/webhooks/forms.webhook.js';
import { outlookWebhookHandler } from './api/webhooks/outlook-messages.handler.js';
import { metaWebhookVerify, metaWebhookPost } from './api/webhooks/meta.handler.js';
import { initRealtime } from './api/services/channels/realtime.service.js';
import cron from 'node-cron';

// ── Infrastructure ────────────────────────────────────────────────────────────
import { db }  from './infrastructure/database/client.js';
import { env } from './infrastructure/config/env.js';
import { productionCspDirectives } from './infrastructure/config/csp.js';
import { FEATURES } from './infrastructure/config/features.js';

// ── Native Engine Services ──────────────────────────────────────────────────
import { schedulerService } from './api/services/workflow-engine/scheduler.service.js';
import { webhookRegistry, webhookHandler } from './api/services/workflow-engine/webhook-registry.js';
import { queueService } from './api/services/workflow-engine/queue.service.js';
import { registerAllNodes, nodeRegistry } from './api/services/workflow-engine/nodes/index.js';

// Phase 6: track cron jobs + HTTP server so shutdown can drain.
const cronJobs: Array<{ stop: () => void }> = [];
function trackCron<T extends { stop: () => void }>(job: T): T { cronJobs.push(job); return job; }
let httpServerRef: import('http').Server | null = null;

async function startServer() {
  console.log('>>> [server.ts] startServer() executing...');
  // B-2: init server Sentry FIRST, before route modules handle anything.
  // No-op when SENTRY_DSN is unset. SDK auto-captures uncaughtException /
  // unhandledRejection once initialized.
  initSentry();
  const app = express();

  // Behind Render/Railway the app sits behind a TLS-terminating proxy:
  // trust X-Forwarded-* so req.protocol / req.ip reflect the real client.
  // (Without this, Twilio/Meta signature URL reconstruction sees http://
  // and rate limiting sees one shared proxy IP.)
  app.set('trust proxy', 1);

  // Marketing hosts (stoneaio.com / www): landing + public pages serve
  // here; auth/app URLs 302 to app.stoneaio.com where Clerk lives.
  app.use(marketingHostMiddleware);

  // Request-id + structured access log (Phase 6): honor inbound
  // x-request-id, echo it back, log one JSON line per request in prod.
  app.use((req, res, next) => {
    const incoming = req.headers['x-request-id'];
    const requestId = (typeof incoming === 'string' && incoming.length <= 128 && incoming) ||
      Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    (req as any).requestId = requestId;
    res.setHeader('x-request-id', requestId);
    if (env.NODE_ENV === 'production' && !req.path.startsWith('/api/health')) {
      const start = Date.now();
      res.on('finish', () => {
        console.log(JSON.stringify({ ts: new Date().toISOString(), requestId, method: req.method, path: req.path, status: res.statusCode, ms: Date.now() - start }));
      });
    }
    next();
  });

  // ── Security + perf middleware ────────────────────────────────────────────
  // CSP: disabled in dev (Vite handles it), re-enabled in production for XSS protection
  app.use(helmet({
    // Directives live in infrastructure/config/csp.ts: Clerk production
    // hosts are derived from the publishable key (clerk.<domain> /
    // accounts.<domain>). The old "https://clerk.*" sources were invalid
    // CSP and ignored, which CSP-blocked clerk-js and blanked the
    // public landing page in production (2026-12-18).
    contentSecurityPolicy: env.NODE_ENV === 'production' ? {
      directives: productionCspDirectives(env.VITE_CLERK_PUBLISHABLE_KEY),
    } : false,
  }));
  // ── CORS configuration ───────────────────────────────────────────────────
  const allowedOrigins = [
    env.VITE_APP_URL,
    env.PUBLIC_APP_URL,
    'https://app.stoneaio.com',
    'https://stoneaio.com',
    'https://www.stoneaio.com',
    'http://localhost:5173',
    'http://localhost:3000',
    'http://localhost:4000',
    ...(env.ALLOWED_ORIGINS ? env.ALLOWED_ORIGINS.split(',').map(s => s.trim()) : []),
  ].filter(Boolean) as string[];

  app.use((req, res, next) => {
    const publicEmbed = req.path.startsWith('/f/') || req.path.startsWith('/api/widget/');
    cors({
      origin: (origin, callback) => {
        if (!origin || publicEmbed) return callback(null, true);
        if (allowedOrigins.includes(origin)) return callback(null, true);
        if (env.NODE_ENV !== 'production') return callback(null, true);
        return callback(new Error(`Origin ${origin} not allowed by CORS policy`));
      },
      credentials: !publicEmbed,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'x-workspace-id', 'x-requested-with', 'x-capture-secret', 'x-capture-signature', 'x-widget-token', 'x-inbox-token'],
    })(req, res, next);
  });

  // SSE streams must never be compressed: the gzip buffer holds events until
  // it fills, so realtime messages never arrive in the browser (curl works
  // because it sends no Accept-Encoding — which is why this hid so long).
  app.use(compression({
    filter: (req, res) => {
      if (req.path.includes('/sse')) return false;
      return compression.filter(req, res);
    },
  }));

  // Raw-body capture for signature-verified webhooks — MUST run before express.json().
  // Stripe (stripe-signature) and Meta + Facebook Leads (X-Hub-Signature-256) are
  // all computed over the raw request bytes; a route-level express.raw() placed
  // after the global json() is a no-op (body-parser skips when req._body is already
  // set — verified empirically), so the raw bytes must be captured here. Only these
  // paths are affected; req.body is re-parsed to the object form so handlers see
  // both (handlers that need the bytes read req.rawBody — Stripe's constructEvent
  // and the Meta/Leads HMAC checks).
  // Fixed 2026-11-07 for Meta (agent/inbox-webhooks); extended 2026-11-07 to
  // Facebook Leads + Stripe (agent/webhook-raw-body-fix) — both were 400ing /
  // dropping signed deliveries in production for the same reason.
  app.use(
    ['/api/hooks/meta', '/api/hooks/facebook-leads', '/api/webhooks/stripe', '/api/stripe/webhook', /^\/f\//],
    express.raw({ type: 'application/json' }),
    (req, _res, next) => {
      (req as any).rawBody = req.body;
      try {
        req.body = JSON.parse((req.body as Buffer).toString('utf8'));
      } catch {
        // Leave req.body as-is; the handler returns 400 on unparseable JSON.
      }
      next();
    },
  );

  app.use(express.json());

  // ── Rate limiting ─────────────────────────────────────────────────────────
  // General API: 300 req/min per IP
  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests, please try again in a minute.' },
  });
  // AI endpoints: 20 req/min (AI calls)
  const aiLimiter = rateLimit({ windowMs: 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false });
  // Webhook receivers: higher limit (Stripe/Twilio burst)
  const webhookLimiter = rateLimit({ windowMs: 60 * 1000, max: 600, standardHeaders: true, legacyHeaders: false });
  // Public lead capture: a real form gets a handful of submits a minute per
  // visitor IP; 30/min stops trigger-spam floods without hurting real leads.
  const captureLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many submissions, please try again in a minute.' },
  });
  app.use('/api', (req, res, next) => {
    if (req.path.startsWith('/health')) return next();
    return apiLimiter(req, res, next);
  });

  // ── Health Endpoints ──────────────────────────────────────────────────────
  // 1. General health check (returns HTTP 200 for Railway deployment checks)
  const healthPayload = async () => {
    const aiReady = !!(process.env.DEEPINFRA_API_KEY || process.env.QWEN_API_KEY) && process.env.AI_KILL_SWITCH !== 'true';
    let dbOk = false;
    try {
      await Promise.race([
        db.$queryRaw`SELECT 1`,
        new Promise((_, reject) => setTimeout(() => reject(new Error('db timeout')), 2000)),
      ]);
      dbOk = true;
    } catch (e) {
      console.error('[HealthCheck] DB check failed:', e);
    }
    return {
      status: dbOk ? 'ok' : 'degraded',
      db: dbOk,
      ai: aiReady,
      redis: !!process.env.REDIS_URL,
      version: process.env.APP_VERSION || 'unknown',
      uptime: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  };
  app.get('/api/health', async (_req, res) => {
    const payload = await healthPayload();
    res.status(payload.db ? 200 : 503).json(payload);
  });
  app.get('/api/health/ready', async (_req, res) => {
    if ((globalThis as any).__stoneaioShuttingDown) {
      return res.status(503).json({ status: 'unready', reason: 'shutting down' });
    }
    const payload = await healthPayload();
    res.status(payload.db ? 200 : 503).json({ ...payload, status: payload.db ? 'ready' : 'unready' });
  });
  app.get('/api/health/live', (_req, res) => {
    res.status(200).json({ status: 'alive', uptime: process.uptime() });
  });

  // ── Dev-only Sentry test route (B-2) ───────────────────────────────────
  // Throws through the normal errorHandler so Jack can verify the Sentry
  // funnel end-to-end with one curl once a DSN is set. 404 in production —
  // never exposed. Mounted BEFORE resolveWorkspace (same pattern as the
  // webhooks below) so the one-command check works without a Clerk JWT.
  if (env.NODE_ENV !== 'production') {
    app.get('/api/_sentry-test', (_req, _res, next) => {
      next(new Error('Sentry test error'));
    });
  }

  // ── All inbound webhooks MUST be registered before resolveWorkspace ───────
  // These routes receive requests from Twilio, Microsoft, and Meta that do NOT
  // carry a Clerk JWT. Workspace is resolved from the payload inside each handler.

  // Twilio inbound SMS — MUST be before the wildcard app.all below.
  // Uses urlencoded body parser (NOT global json parser).
  app.post('/api/hooks/twilio-sms', (req,res,next)=>{ if(process.env.ENABLE_SMS!=='true') return res.status(410).json({error:'This channel is not available at launch.'}); next(); }, express.urlencoded({ extended: false }), twilioSmsHandler);

  // External Form Capture webhook — mounted at /f/:publicKey (outside /api/*).
  // The key is a CaptureSource public key, never the workspace id (legacy
  // workspace-id URLs get a 410 migration message). Outside the /api prefix
  // so resolveWorkspace never runs. Rate-limited; JSON and classic
  // urlencoded form posts both work.
  app.options('/f/:publicKey', (_req, res) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, X-Capture-Secret, X-Capture-Signature');
    res.sendStatus(200);
  });
  app.get('/f/:publicKey', captureLimiter, formCapturePage);
  app.post('/f/:publicKey', captureLimiter, express.urlencoded({ extended: false, limit: '32kb' }), (req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    next();
  }, formCaptureWebhook);

  // Outlook push notifications — MUST be before the wildcard app.all below.
  // POST = events, GET = Microsoft validation challenge.
  app.post('/api/hooks/outlook-messages', (req,res,next)=>{ if(process.env.ENABLE_OUTLOOK!=='true') return res.status(410).json({error:'This channel is not available at launch.'}); next(); }, outlookWebhookHandler);
  app.get('/api/hooks/outlook-messages', (req,res,next)=>{ if(process.env.ENABLE_OUTLOOK!=='true') return res.status(410).json({error:'This channel is not available at launch.'}); next(); }, outlookWebhookHandler);

  // Facebook Lead Ads webhook — BEFORE resolveWorkspace (no JWT from Facebook).
  // Raw body is captured by the pre-json middleware above (route-level raw()
  // after express.json() is a no-op — removed 2026-11-07, agent/webhook-raw-body-fix).
  app.get('/api/hooks/facebook-leads', (req,res,next)=>{ if(process.env.ENABLE_META!=='true') return res.status(410).json({error:'This channel is not available at launch.'}); next(); }, facebookLeadsWebhookVerify);
  app.post('/api/hooks/facebook-leads', (req,res,next)=>{ if(process.env.ENABLE_META!=='true') return res.status(410).json({error:'This channel is not available at launch.'}); next(); }, facebookLeadsWebhookPost);

  // Meta (Facebook/Instagram) webhook
  // FIXED (2026-11-07): this used to sit BELOW the workflow wildcard, which
  // 404s unknown paths without calling next() — so Meta inbound never
  // reached the handler at all. It now sits above the wildcard, next to the
  // other provider hooks. It was also never signature-verified; the handler
  // now checks X-Hub-Signature-256 against META_APP_SECRET (raw body
  // captured before express.json() above).
  app.get('/api/hooks/meta', (req,res,next)=>{ if(process.env.ENABLE_META!=='true') return res.status(410).json({error:'This channel is not available at launch.'}); next(); }, metaWebhookVerify);
  app.post('/api/hooks/meta', (req,res,next)=>{ if(process.env.ENABLE_META!=='true') return res.status(410).json({error:'This channel is not available at launch.'}); next(); }, metaWebhookPost);

  // Native workflow engine webhooks — wildcard MUST come last so specific
  // handlers above are not intercepted and killed with a 404.
  app.all('/api/hooks/*', webhookHandler);

  // ── Stripe webhook — MUST be before resolveWorkspace (no JWT from Stripe) ──
  // Raw body is captured by the pre-json middleware above (route-level raw()
  // after express.json() is a no-op — removed 2026-11-07, agent/webhook-raw-body-fix).
  app.post(
    ['/api/webhooks/stripe', '/api/stripe/webhook'],
    webhookLimiter,
    stripeWebhookHandler,
  );

  // ── Public unsubscribe pages (no JWT) ────────────────────────────────────────
  app.get('/unsubscribe/:token', handleUnsubscribeGet);
  app.post('/unsubscribe/:token', handleUnsubscribePost);

  // ── Public email open & click tracking (no JWT) ──────────────────────────────
  app.get('/api/email-marketing/track/click', handleTrackClick);
  app.get('/api/email-marketing/track/open', handleTrackOpen);

  // ── Public calendar booking & ICS downloads (no JWT) ──────────────────────────
  app.use('/api/public/calendar', publicBookingRouter);

  // ── Public estimate approval / invoice status links (no JWT; hashed token) ──
  app.use('/api/public/customer-workflows', publicCustomerWorkflowsRouter);
  // Public business logo (branding on estimate/invoice/booking pages).
  app.use('/api/public/logo', publicLogoRouter);
  // Public view-only Library share links (hashed token, revocable).
  app.use('/api/public/library', publicLibraryRouter);

  // ── Public landing pages / funnel steps (no JWT) — PARKED for launch ────
  // Customer landing pages + funnels are parked (Lead Capture Kit instead);
  // while FEATURE_LANDING_FUNNELS is off these answer 410 like the SMS/Meta
  // channel gates above. Data + routers stay for a one-flag un-park. The
  // Lead Capture Kit form (/f/:publicKey, one segment) is NOT gated.
  app.use('/api/public/pages', parkedGate(FEATURES.landingFunnels, 'Landing pages'), publicLandingRouter);
  app.use('/api/public/funnels', parkedGate(FEATURES.landingFunnels, 'Funnels'), publicFunnelsRouter);

  // ── Public invite lookup (no JWT — the invitee may not have an account yet) ──
  app.use('/api/invites', publicInvitesRouter);

  // ── Public access-link preview (no JWT — beta invitee may not have an
  // account yet; only GET /:token/preview matches, everything else falls
  // through to resolveWorkspace + the authed access router below) ──
  app.use('/api/access', publicAccessRouter);

  // ── Workspace Resolution (all remaining /api/* routes require JWT) ─────────
  app.use('/api', resolveWorkspace);
  // ── 2FA enforcement (Tranche A fix 17) — after resolveWorkspace, so the
  // gate sees userId/workspaceId. Exempts the 2FA endpoints themselves, the
  // public widget, and requests with no resolved user (see middleware).
  app.use('/api', requireTwoFactorVerified);
  // Team permissions (Step 5.5): viewers are read-only across every
  // mutating handler; admin-only gates layer per-route via requireRole.
  app.use('/api', requireWriteAccess);

  // ── AI / Agent routes (rate-limited more aggressively — AI calls) ──
  if (FEATURES.legacyAi) app.use('/api/ai',             aiLimiter, aiRouter);
  if (FEATURES.legacyAi) app.use('/api/ai/actions',     aiActionsRouter);
  if (FEATURES.legacyAi) app.use('/api/workflow-ai',    aiLimiter, workflowAiRouter);
  // Conversations copilot (Unified Slice A): mounted unconditionally —
  // the in-thread UI calls it regardless of the legacy-AI flag, and it
  // must precede the legacy chat router mounted at /api/conversations.
  app.use('/api/conversations/copilot', aiLimiter, conversationCopilotRouter);
  // Global search (Cmd-K): workspace-scoped, see search.service.ts.
  app.use('/api/search', searchRouter);
  app.use('/api/outbox', outboxRouter); // Slice E event-outbox visibility/retry
  // Background-job visibility + retry (Unified Slice H).
  app.use('/api/jobs', jobsRouter);
  if (FEATURES.legacyAi) app.use('/api/conversations',  aiLimiter, chatRouter);
  app.use('/api/crm/actions',    crmActionsRouter);
  if (FEATURES.assistant) app.use('/api/assistant', aiLimiter, assistantRouter);
  app.use('/api/integrations',   integrationsRouter);
  app.use('/api/releases',       releasesRouter);

  // ── Domain routes ─────────────────────────────────────────────────────────
  app.use('/api/opportunities',  opportunitiesRouter);
  app.use('/api/customer-workflows', customerWorkflowsRouter);
  app.use('/api/files', filesRouter);
  app.use('/api/library', libraryRouter);
  app.use('/api/crm',            crmRouter);
  app.use('/api/business',       businessRouter);
  app.use('/api/landing-pages',  parkedGate(FEATURES.landingFunnels, 'Landing pages'), landingPagesRouter);
  app.use('/api/funnels',       parkedGate(FEATURES.landingFunnels, 'Funnels'), funnelsRouter);
  app.use('/api/settings',       settingsRouter);
  app.use('/api/capture',        captureRouter);
  app.use('/api/gdpr',           gdprRouter);
  app.use('/api/onboarding',     onboardingRouter);
  app.use('/api/feedback',       feedbackRouter);
  app.use('/api/access',         accessRouter); // redeem/status/admin (preview is public, above)
  app.use('/api/workspaces',     workspacesRouter);
  app.use('/api/invites',         invitesRouter); // accept (authed; lookup is public, above)
  app.use('/api/notifications',  notificationsRouter);
  // Billing router paths already carry their prefix (/billing/*,
  // /stripe/*), so it mounts ONCE at /api (Phase 2 Slice 5 — the old
  // extra /api/billing mount only created dead /api/billing/billing/*
  // duplicates; every client call is /api/billing/* via this mount).
  app.use('/api',                billingRouter);
  app.use('/api/workflows',      workflowRouter);
  app.use('/api/tables',         tablesRouter);
  app.use('/api/channels',       channelsRouter);
  if (FEATURES.ads)   app.use('/api/ads',            adsRouter);
  if (FEATURES.leads) app.use('/api/leads',          leadsRouter);
  app.use('/api/inbox',          resolveWorkspace, inboxRouter);
  if (FEATURES.legacyAi) app.use('/api/inbox/copilot',  resolveWorkspace, inboxCopilotRouter);
  app.use('/api/widget',         inboxWidgetRouter);
  app.use('/api/email-marketing', emailMarketingRouter);
  if (FEATURES.sdr)   app.use('/api/sdr',            sdrRouter);

  // ── Dev seed ─────────────────────────────────────────────────────────────
  if (env.NODE_ENV !== 'production') {
    app.post('/api/dev/seed', async (_req, res) => {
      try {
        const { execSync } = await import('child_process');
        execSync('npx tsx prisma/seed.ts', { stdio: 'inherit' });
        res.json({ success: true, message: 'Database seeded successfully' });
      } catch (e) {
        res.status(500).json({ error: String(e) });
      }
    });
  }

  // ── Global error handler (must be last) ──────────────────────────────────
  app.use(errorHandler);

  // ── Serve Public Folder (Widget JS) ───────────────────────────────────────
  // The widget is MEANT to be embedded on third-party websites, so its files
  // must not carry the app's same-origin framing/resource headers: helmet's
  // X-Frame-Options: SAMEORIGIN would block the iframe and
  // Cross-Origin-Resource-Policy: same-origin would block loader.js from
  // loading at all (ERR_BLOCKED_BY_RESPONSE). These overrides apply ONLY to
  // /widget/* — the rest of the app keeps the headers.
  app.use('/widget', express.static(path.join(process.cwd(), 'public/widget'), {
    setHeaders: (res) => {
      res.removeHeader('X-Frame-Options');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    },
  }));
  app.use(express.static(path.join(process.cwd(), 'public')));

  // ── Frontend Routing ──────────────────────────────────────────────────────
  if (env.NODE_ENV === 'production') {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => res.sendFile(path.join(distPath, 'index.html')));
  } else {
    // In development, redirect any non-API browser requests to the Vite dev server
    app.get('*', (req, res) => {
      res.redirect(`http://localhost:5173${req.originalUrl}`);
    });
  }

  const httpServer = httpServerRef = app.listen(env.PORT, '0.0.0.0', async () => {
    console.log(`✅ Stone AIO server running on http://localhost:${env.PORT}`);

    // ── Inbox Snooze Worker ──────────────────────────────────────────────────
    trackCron(cron.schedule('*/5 * * * *', async () => {
      try {
        const { publishInboxEvent } = await import('./api/services/channels/realtime.service.js');
        const now = new Date();
        const toWake = await db.inboxConversation.findMany({
          where: { status: 'snoozed', snoozedUntil: { lte: now } },
          select: { id: true, workspaceId: true }
        });
        if (toWake.length > 0) {
          await db.inboxConversation.updateMany({
            where: { id: { in: toWake.map(c => c.id) } },
            data: { status: 'open', snoozedUntil: null },
          });
          for (const conv of toWake) {
            await publishInboxEvent(conv.workspaceId, { type: 'conversation.updated', workspaceId: conv.workspaceId, conversationId: conv.id, payload: { status: 'open' } });
          }
        }
      } catch (err) { console.error('[Inbox Snooze]', err); }
    }));
    console.log('✅ Inbox snooze poller: active (5-min interval)');

    // ── Access grant expiry sweep (Phase 3) — entitlement already ignores
    // lapsed grants (lazy expiry); this marks them expired + audits hourly.
    trackCron(cron.schedule('17 * * * *', async () => {
      try {
        const { sweepExpiredGrants } = await import('./api/services/billing/access.js');
        const swept = await sweepExpiredGrants(db as any);
        if (swept > 0) console.log(`[Access] Expired ${swept} lapsed grant(s)`);
      } catch (err) { console.error('[Access sweep]', err); }
    }));
    console.log('✅ Access grant expiry sweep: active (hourly)');

    // ── Notification producers sweep (Unified Slice F) — task due/overdue
    // and beta-expiry bells. Hourly; producer dedupe makes repeats safe.
    trackCron(cron.schedule('23 * * * *', async () => {
      try {
        const { sweepTaskDueNotifications, sweepBetaExpiryNotifications } =
          await import('./api/services/notifications/producers.service.js');
        const tasks = await sweepTaskDueNotifications();
        const beta = await sweepBetaExpiryNotifications();
        if (tasks > 0 || beta > 0) {
          console.log(`[Notifications] Swept ${tasks} task-due + ${beta} beta-expiry notification(s)`);
        }
      } catch (err) { console.error('[Notifications sweep]', err); }
    }));
    console.log('✅ Notification producers sweep: active (hourly)');

    // ── Initialize Native Workflow Engine ──────────────────────────────────────
    try {
      registerAllNodes();
      console.log(`✅ Workflow Node Registry: ${nodeRegistry.getAll().length} nodes registered`);
      await queueService.initialize();
      await webhookRegistry.initialize();
      await schedulerService.initialize();
      console.log('✅ Native Workflow Engine Initialized');
    } catch (e: any) {
      console.error('❌ Failed to initialize Native Workflow Engine:', e.message);
    }


    // ── Ad Manager Jobs (Parked) ──────────────────────────────────────────
    if (FEATURES.ads) {
      try {
        startAdsMetricsSyncJob();
        startGoogleLeadPollJob();
      } catch (e: any) {
        console.error('❌ Failed to initialize Ad Manager jobs:', e.message);
      }
    }

    // ── Lead Studio Worker (Parked) ───────────────────────────────────────
    if (FEATURES.leads) {
      try {
        startLeadWorker();
      } catch (e: any) {
        console.error('❌ Failed to initialize Lead Studio worker:', e.message);
      }
    }

    // ── Email Marketing Send Worker ───────────────────────────────────────
    try {
      startEmailSendWorker();
      console.log('✅ Email Marketing send worker: active');
    } catch (e: any) {
      console.error('❌ Failed to initialize Email Marketing send worker:', e.message);
    }

    // ── Email Marketing: Scheduled campaign cron (every minute) ──────────
    trackCron(cron.schedule('* * * * *', async () => {
      try {
        await triggerScheduledCampaigns();
      } catch (err) { console.error('[EmailMarketing Cron]', err); }
    }));
    console.log('✅ Email Marketing campaign scheduler: active (1-min interval)');

    // ── Inbox: Snooze resumer (every minute) ─────────────────────────────
    // Tranche A fix 10: snoozing set status 'snoozed' but nothing ever
    // woke the thread. Due snoozed conversations in both inbox models
    // go back to 'open' when their wake time passes.
    trackCron(cron.schedule('* * * * *', async () => {
      try {
        const { resumeDueSnoozedConversations } = await import('./api/services/inbox/snooze-resumer.service.js');
        const resumed = await resumeDueSnoozedConversations();
        if (resumed.legacy + resumed.inbox > 0) {
          console.log(`[SnoozeResumer] Re-opened ${resumed.legacy} legacy + ${resumed.inbox} inbox snoozed conversation(s).`);
        }
      } catch (err) { console.error('[SnoozeResumer]', err); }
    }));
    console.log('✅ Inbox snooze resumer: active (1-min interval)');

    // ── Email Marketing: Automation runner (every minute + daily) ────────────
    // Complete-platform item 1: Email Automations were CRUD-only — nothing
    // ever evaluated triggers or advanced enrollments. The 1-min cron resumes
    // WAIT-parked enrollments; the daily cron evaluates DATE_BASED triggers.
    trackCron(cron.schedule('* * * * *', async () => {
      try {
        const { resumeDueEnrollments } = await import('./api/services/email-marketing/automation-runner.service.js');
        const resumed = await resumeDueEnrollments();
        if (resumed > 0) {
          console.log(`[AutomationRunner] Resumed ${resumed} WAIT-parked enrollment(s).`);
        }
      } catch (err) { console.error('[AutomationRunner]', err); }
    }));
    trackCron(cron.schedule('5 0 * * *', async () => {
      try {
        const { evaluateDateBasedAutomations } = await import('./api/services/email-marketing/automation-runner.service.js');
        const enrolled = await evaluateDateBasedAutomations();
        if (enrolled > 0) {
          console.log(`[AutomationRunner] DATE_BASED enrolled ${enrolled} contact(s).`);
        }
      } catch (err) { console.error('[AutomationRunner]', err); }
    }));
    trackCron(cron.schedule('*/5 * * * *', async () => {
      try {
        const { scanAppointmentReminders } = await import('./api/services/email-marketing/automation-runner.service.js');
        const r = await scanAppointmentReminders();
        if (r.enrolled > 0 || r.exited > 0) {
          console.log(`[AutomationRunner] Appointment reminders: enrolled ${r.enrolled}, exited ${r.exited}.`);
        }
      } catch (err) { console.error('[AutomationRunner]', err); }
    }));
    console.log('✅ Email Marketing automation runner: active (1-min WAIT resumer + daily DATE_BASED + 5-min appointment reminders)');

    // ── Lead scoring: nightly backfill (complete-platform item 7) ─────────
    // Scores decay as the 90-day windows age, so every contact is
    // recomputed daily even if no hook fired for them. The hooks keep
    // scores fresh intraday; this is the safety net.
    trackCron(cron.schedule('30 0 * * *', async () => {
      try {
        const { recomputeAllLeadScores } = await import('./api/services/crm.service.js');
        const { checked, changed } = await recomputeAllLeadScores();
        if (changed > 0) console.log(`[LeadScoring] Nightly backfill: ${changed}/${checked} score(s) changed.`);
      } catch (err) { console.error('[LeadScoring]', err); }
    }));
    console.log('✅ Lead scoring nightly backfill: active (daily 00:30)');

    // ── Workflow Engine: resume paused runs (every minute) ───────────────
    // Complete-platform item 1, Slice 2: logic.wait pauses a run, but the
    // old BullMQ repeat job fired once per boot on Redis-less deploys
    // (MockQueue ignores `repeat`). The server cron resumes due runs.
    trackCron(cron.schedule('* * * * *', async () => {
      try {
        const { resumeDueWorkflowRuns } = await import('./api/jobs/resume-paused-runs.job.js');
        const resumed = await resumeDueWorkflowRuns();
        if (resumed > 0) {
          console.log(`[WorkflowEngine] Resumed ${resumed} paused workflow run(s).`);
        }
      } catch (err) { console.error('[WorkflowEngine]', err); }
    }));
    console.log('✅ Workflow Engine pause resumer: active (1-min interval)');

    // ── Event outbox drainer (Unified Slice E, every minute) ─────────────
    // emitTrigger kicks delivery immediately; this cron is the retry /
    // crash-recovery path: due pending rows (backoff elapsed) deliver,
    // stale processing rows return to pending, exhausted rows land in
    // failed (visible at GET /api/outbox/events?status=failed).
    trackCron(cron.schedule('* * * * *', async () => {
      try {
        const { drainOutbox } = await import('./api/services/trigger-emitter.service.js');
        const r = await drainOutbox();
        if (r.done + r.retry + r.failed + r.recovered > 0) {
          console.log(`[Outbox] drained: ${r.done} done, ${r.retry} retry-scheduled, ${r.failed} failed, ${r.recovered} recovered`);
        }
      } catch (err) { console.error('[Outbox]', err); }
    }));
    console.log('✅ Event outbox drainer: active (1-min interval)');

    // ── AI Assistant: Scheduled tasks runner (every minute) ───────────────
    // Blueprint 3 Phase 1: the Scheduled page had routes + a manual Run
    // button but nothing ever called executeTask on a schedule. The runner
    // polls for due tasks (status active, nextRunAt passed), claims each
    // one atomically, and executes it. Gated on the assistant flag, like
    // the /api/assistant routes.
    if (FEATURES.assistant) {
      trackCron(cron.schedule('* * * * *', async () => {
        try {
          await runDueScheduledTasks();
        } catch (err) { console.error('[AssistantScheduler]', err); }
      }));
      console.log('✅ AI Assistant scheduled-tasks runner: active (1-min interval)');
    }

    // ── Native Outreach: Daily Quota Reset (Midnight UTC & Startup) ─────────
    trackCron(cron.schedule('0 0 * * *', async () => {
      try {
        const { resetDailyQuotas } = await import('./api/services/email-marketing/mailbox-pool.service.js');
        const { resetCount } = await resetDailyQuotas();
        console.log(`[Native Outreach] Daily quota reset: ${resetCount} mailbox(es) reset.`);
      } catch (err) { console.error('[Native Outreach Quota Reset Cron]', err); }
    }));
    // Check and reset stale quotas on startup
    import('./api/services/email-marketing/mailbox-pool.service.js')
      .then(m => m.resetDailyQuotas())
      .then(res => { if (res.resetCount > 0) console.log(`[Native Outreach] Startup quota reset: ${res.resetCount} mailbox(es) refreshed.`); })
      .catch(() => null);
    console.log('✅ Native Outreach daily quota reset: active (Midnight UTC)');

    // ── Real-time SSE pub/sub ────────────────────────────────────────────────
    initRealtime();

    // ── Gmail polling — every 2 minutes + once on boot ──────────────────────
    // Boot run (2026-12-31): a deploy must immediately reset dead sync
    // claims and import/poll, not wait up to 2 min for the first tick
    // (and a stuck 'syncing' claim previously blocked sync forever).
    // The poller's overlap guard makes boot + tick collisions safe.
    if (process.env.GMAIL_CLIENT_ID) {
      const runGmailPoll = async (trigger: string) => {
        try {
          const { pollAllGmailAccounts } = await import('./api/services/channels/gmail-poller.js');
          await pollAllGmailAccounts();
        } catch (err) { console.error(`[Gmail Poller] ${trigger} run failed:`, err); }
      };
      trackCron(cron.schedule('*/2 * * * *', () => runGmailPoll('cron')));
      const bootTimer = setTimeout(() => {
        console.log('[Gmail Poller] Boot run starting');
        void runGmailPoll('boot');
      }, 5_000);
      bootTimer.unref();
      console.log('✅ Gmail poller: active (2-min interval + boot run)');
    } else {
      console.log('⚠️ Gmail poller: disabled (GMAIL_CLIENT_ID not set) — connected Gmail accounts will not sync');
    }

    // ── Outlook subscription renewal — every 12 hours ────────────────────────
    if (process.env.OUTLOOK_CLIENT_ID) {
      trackCron(cron.schedule('0 */12 * * *', async () => {
        try {
          const { renewOutlookSubscriptions } = await import('./api/services/channels/outlook.service.js');
          await renewOutlookSubscriptions();
        } catch (err) { console.error('[Outlook Renewal]', err); }
      }));
      console.log('✅ Outlook subscription renewal: active (12h interval)');
    }

    // ── OAuth State Cleanup — every 15 minutes ──────────────────────────────
    trackCron(cron.schedule('*/15 * * * *', async () => {
      try {
        await db.adsOAuthState.deleteMany({
          where: { expiresAt: { lt: new Date() } }
        });
      } catch (err) { console.error('[OAuth State Cleanup]', err); }
    }));
    console.log('✅ OAuth state cleanup: active (15-min interval)');

    // ── Facebook Token Refresh — Daily at 8 AM ──────────────────────────────
    trackCron(cron.schedule('0 8 * * *', async () => {
      try {
        const { maybeRefreshFacebookToken } = await import('./api/services/ads/ads-account.service.js');
        const activeAccounts = await db.adAccount.findMany({
          where: { platform: 'FACEBOOK', status: 'ACTIVE' },
          select: { workspaceId: true }
        });
        for (const acc of activeAccounts) {
          await maybeRefreshFacebookToken(acc.workspaceId);
        }
      } catch (err) { console.error('[Facebook Token Refresh]', err); }
    }));
    console.log('✅ Facebook token refresh: active (Daily 8 AM)');


  });
}

startServer().catch(err => {
  console.error('>>> [server.ts] Fatal error during startServer:', err);
  process.exit(1);
});

// ── Graceful shutdown ─────────────────────────────────────────────────────────
// Ensures in-flight workflow runs, Redis connections, and DB pool are closed
// cleanly on SIGTERM (deployment rollover) or SIGINT (Ctrl+C in dev).
async function shutdown(signal: string) {
  if ((globalThis as any).__stoneaioShuttingDown) return;
  (globalThis as any).__stoneaioShuttingDown = true;
  console.log(`[${signal}] Graceful shutdown initiated…`);
  const hardExit = setTimeout(() => { console.error('[shutdown] drain timeout, forcing exit'); process.exit(1); }, 25_000);
  hardExit.unref();
  for (const job of cronJobs) { try { job.stop(); } catch { /* ignore */ } }
  if (httpServerRef) {
    await new Promise<void>((resolve) => httpServerRef!.close(() => resolve()));
  }
  try {
    const { queueService: qs } = await import('./api/services/workflow-engine/queue.service.js');
    if ((qs as any).queue) await (qs as any).queue.close();
  } catch { /* queue may not be initialized */ }
  try {
    const Sentry = await import('@sentry/node');
    await Sentry.flush(2000);
  } catch { /* sentry optional */ }
  try {
    const { db: prisma } = await import('./infrastructure/database/client.js');
    await prisma.$disconnect();
  } catch { /* ignore */ }
  console.log('[shutdown] Done. Exiting.');
  process.exit(0);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT',  () => shutdown('SIGINT'));
