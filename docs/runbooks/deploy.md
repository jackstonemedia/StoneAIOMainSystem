# Deploy runbook (canonical: Railway + Dockerfile)

One canonical path: Railway builds `Dockerfile` (railway.json,
healthcheck /api/health). render.yaml / railpack.toml / Procfile are
legacy fallbacks — do not deploy from them without re-verifying;
they do not copy public/ or pin tooling the same way.

## Pre-deploy checklist
1. CI green: tests, typecheck, build, fresh-db, docker-build.
2. Existing prod DB only, first baseline deploy:
   `npx prisma migrate resolve --applied 00000000000000_baseline`
3. Env set per prod-env checklist (Phase 3 doc + Phase 6 additions:
   OAUTH_STATE_SECRET required, Gmail trio all-or-none, REDIS_URL or
   ALLOW_NO_REDIS=true, APP_VERSION=<git sha>).
4. Build args set: VITE_CLERK_PUBLISHABLE_KEY (live), VITE_APP_URL,
   VITE_DISCORD_INVITE_URL, VITE_SENTRY_DSN, VITE_FEATURE_ASSISTANT=true.
   VITE_* are baked at build time — changing one needs a rebuild.
5. AI kill switch ON for first deploy (AI_KILL_SWITCH=true), verify
   core product + honest AI-paused states, then OFF + AI smoke.

## Deploy
Push/merge to main -> Railway builds image -> container runs
`prisma migrate deploy && exec tsx server.ts` -> healthcheck
/api/health (DB probe, 503 when degraded) -> traffic.

## Rollback
- App: redeploy previous image/commit in Railway. Migrations are
  additive-by-policy; a rollback does not undo schema — check the
  release's migrations before rolling back across one.
- AI only: AI_KILL_SWITCH=true + restart (no deploy rollback needed).
- Data: restore per backup-restore.md into scratch, verify, swap.

## Post-deploy smoke (5 min)
Health ready/live, login, Today loads, capture test lead, booking
link logged-out, billing page state honest, Discord link renders,
Sentry test error arrives (dev route is prod-404; use a real 500
path or Sentry dashboard test), logs show request-id JSON lines.

## Railway live state (Jack screenshots, 2026-12-17 evening EST)

Production is NOT live. Current main is not deployed or publicly
reachable. Verified from Jack's screenshots; no secrets shown.

| Project | Contents | State |
|---|---|---|
| `lavish-rejoicing` / production | StoneAIOMainSystem from `jackstonemedia/StoneAIOMainSystem` branch `main`, auto-deploy, Dockerfile via `/railway.json`, healthcheck `/api/health`, region sfo (US West), 1 replica, private networking only, **no public or custom domain generated**, **0 Variables** | Active deployment is ~4 months old (`feat(email-marketing)`). Phase 5 merge deployment FAILED: build/deploy succeeded, Network Healthcheck failed after 1:31 |
| `charismatic-caring` / production | Postgres + `postgres-volume` only | Online, alone in a separate project. **Jack confirmed 2026-12-17 evening EST: no real users/data yet, fresh production DB is fine; this Postgres does not need preservation for launch. Do not delete it yet** — leave untouched until the consolidated deploy is verified, then Jack decides |
| `insightful-joy` | Activepieces + Redis | Online; Jack does not know why it is still there. Do NOT delete until confirmed unused |
| `precious-nature` | Activepieces monorepo, many "New" services, **Apply 97 changes staged** | **DO NOT deploy / do not click Apply** |

Other live facts: Jack pays Railway. Domain `stoneaio.com` is on
Squarespace and Jack controls DNS. Stripe is live-active, Customer
Portal saved, plan switching OFF pending products (exact product
spec comes later; do not create random products).

### Why the Phase 5 deployment failed (diagnosed, Railway + Jack)

0 Variables on the service. Container CMD runs
`prisma migrate deploy` at startup; with `DATABASE_URL` missing
Prisma exits **P1012**, the server never starts, `/api/health`
never answers, healthcheck fails, restart-on-failure retries 3x.
This is a configuration failure, not a code failure. Phase 6 adds
a loud `FATAL: DATABASE_URL is not set...` guard before migrate so
the deploy log says exactly this instead of a bare P1012.

**Merge warning:** auto-deploy on `main` means merging Phase 6 (or
anything) immediately triggers a Railway deployment, which will
fail the same way until Variables are set. The old deployment
keeps running and nothing public breaks (no domain), but expect a
failed-deployment notification. Set Variables first when possible.

### Consolidation: one project (exact steps, Jack in Railway UI)

Railway private networking (`*.railway.internal`) works only
**within one project/environment**. The app in `lavish-rejoicing`
cannot reach Postgres in `charismatic-caring` over private
networking. Consolidate into `lavish-rejoicing`:

1. **Data question DECIDED (Jack, 2026-12-17 evening EST):** no
   real users/data yet; a fresh production DB is fine and
   `charismatic-caring` Postgres does not need preservation for
   launch. Still do not delete it yet — leave it untouched until
   the consolidated deploy is verified live, then Jack decides.
   Clean target: **app + fresh Postgres + Redis, all inside
   `lavish-rejoicing`** (rename the project later, cosmetic only).
2. In `lavish-rejoicing` / production: **+ New → Database →
   PostgreSQL**. This creates Postgres + volume in the app project.
3. No data move needed (Jack confirmed fresh is fine). First
   deploy runs `prisma migrate deploy` against the fresh Postgres
   and builds everything from the Phase 6 baseline (133 tables,
   drift-free). The one-time `migrate resolve --applied
   00000000000000_baseline` step applies ONLY to a pre-existing DB
   being reused — not this fresh one; skip it.
4. Add Redis in the same project (**+ New → Database → Redis**)
   for queues/realtime — part of the clean target, not optional.
   (`ALLOW_NO_REDIS=true` in-process mode remains the fallback if
   Redis provisioning stalls; single replica only.) Do not reuse
   the `insightful-joy` Redis across projects.
5. Enable Postgres backups in the new service settings (Railway
   daily backups) and note the retention; manual dumps via
   `npm run db:backup` remain the belt-and-suspenders path.
   Verify one restore into scratch before beta users (drill log in
   backup-restore.md).

### Variables to set on StoneAIOMainSystem (lavish-rejoicing)

Service → Variables. Reference variables use `${{Service.VAR}}`
syntax so secrets never get copy-pasted. Do NOT set `PORT`
(Railway injects it; server binds `0.0.0.0:$PORT`).

Required to boot in production (boot fails loudly without these):
- `DATABASE_URL=${{Postgres.DATABASE_URL}}` (in-project reference)
- `NODE_ENV=production`
- `PUBLIC_APP_URL=https://app.stoneaio.com` (https, required)
- `OAUTH_STATE_SECRET` — random, min 32 chars (Phase 6 required)
- Clerk: `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` (live pair;
  mode mismatch fails boot)

Required for features (boot warns loudly if missing):
- `DEEPINFRA_API_KEY` (DeepInfra direct, Qwen/Qwen4-35B-A3B);
  `QWEN_BASE_URL` unset (defaults to https://api.deepinfra.com/v1/openai)
  or exactly that URL; optional `QWEN_MODEL=Qwen/Qwen4-35B-A3B`;
  `AI_KILL_SWITCH=true` until live proof/eval pass. Railway migration
  from Alibaba vars: add DEEPINFRA_API_KEY, delete QWEN_BASE_URL,
  update QWEN_MODEL, delete old QWEN_API_KEY.
- Stripe: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`,
  price IDs per prod-env checklist (products not yet created;
  portal plan switching stays off until they exist)
- Gmail trio all-or-none: `GMAIL_CLIENT_ID`,
  `GMAIL_CLIENT_SECRET`, `GMAIL_REDIRECT_URI`
  (`https://app.stoneaio.com/...` exact path per checklist)
- `REDIS_URL=${{Redis.REDIS_URL}}` (clean target; fallback
  `ALLOW_NO_REDIS=true` only if Redis stalls)
- `PLATFORM_ADMIN_USER_IDS`, `SENTRY_DSN`, `APP_VERSION=<git sha>`
- `TRACKING_SECRET`, `CHANNEL_ENCRYPTION_KEY` per checklist

Build-time (baked into the client; Railway passes service
Variables matching Dockerfile `ARG` names as build args — changing
one requires a rebuild/redeploy):
- `VITE_CLERK_PUBLISHABLE_KEY` (live), `VITE_APP_URL=https://app.stoneaio.com`,
  `VITE_FEATURE_ASSISTANT=true`, `VITE_DISCORD_INVITE_URL`,
  `VITE_SENTRY_DSN`, `VITE_APP_VERSION=<same git sha>`

Full list + order: `workspace/launch/phase-3-access-billing/prod-env-checklist.md`
(Phase 6 additions appended there).

### Domain (Squarespace DNS, Jack controls)

1. First: service → Settings → Networking → **Generate Domain**
   (temporary `*.up.railway.app`) and smoke-test the deploy there
   before touching DNS.
2. Then Settings → Networking → **Custom Domain** →
   `app.stoneaio.com`. Railway shows a CNAME target.
3. Squarespace → stoneaio.com → DNS Settings → add **CNAME**,
   Host `app`, Value = the Railway target. Leave apex/`www`
   records untouched (marketing site stays as-is for now).
4. Wait for Railway domain verification + TLS issuance, then set
   `PUBLIC_APP_URL`/`VITE_APP_URL` to `https://app.stoneaio.com`
   and redeploy (VITE_ change = rebuild). Update Clerk allowed
   origins/redirects and Gmail redirect URI to the same host.
5. Stripe webhook endpoint: `https://app.stoneaio.com/<webhook path
   per checklist>`; signing secret into Variables, never chat.

### First successful deploy sequence

1. Fresh Postgres + Redis added inside `lavish-rejoicing`
   (clean target; rename project later). `charismatic-caring`
   left untouched, not deleted.
2. No data move, no baseline resolve (fresh DB; Jack confirmed
   2026-12-17 no real data to preserve).
3. All Variables above set; `AI_KILL_SWITCH=true`.
4. Redeploy latest `main` (or merge — auto-deploy). Watch logs:
   migrate deploy → server listening → healthcheck `/api/health`
   200 (timeout now 300s in railway.json for first baseline).
5. Generate Railway domain, run post-deploy smoke (above).
6. Custom domain + DNS + URL variables + redeploy; re-smoke.
7. `AI_KILL_SWITCH=false` only after Qwen live proof; Stripe
   webhook test event; Sentry test error; backup restore drill.
