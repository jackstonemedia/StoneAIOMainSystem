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
