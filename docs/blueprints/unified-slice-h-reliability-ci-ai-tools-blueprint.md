# Unified Slice H — Phase 4 reliability/CI + AI tool gaps (Blueprint)

Base: main `5f5d3f5`. Branch `agent/unified-slice-h`.

## Goal
CI actually gates server code; highest-risk write endpoints validate with
Zod; background-job failures are visible/retryable via API; Assistant gains
missing read tools and stops offering gated SMS.

## Baseline (measured 2026-12-19)
- CI (`.github/workflows/ci.yml`): root typecheck + tests + Vite build +
  fresh-DB + docker. **No lint step** despite job name; `lint` script is
  src-only and currently fails (42 errors / 1486 warnings in src).
- `tsconfig.server.json` exists but is unused and broken: Node16 resolution
  rejects extensionless test imports, `noUnusedLocals/Parameters` strict,
  includes `__tests__`. Server code has never been typechecked as its own
  program in CI (root config covers it under bundler resolution).
- ESLint server scope (`api server.ts infrastructure packages types`):
  37 errors / 2859 warnings (mostly `no-explicit-any` + unused-vars warns).
- Validation: `validate()` middleware + schemas exist; only billing, CRM
  creates, opportunities use them. 38/42 route files have no Zod.
- Jobs: workflow runs, automation enrollments (retry endpoint exists,
  Slice B), campaign recipients, scheduled tasks all persist failure state
  in DB, but there is no single workspace-scoped status surface.
- AI tools: 49 registered; no timeline/documents/suppression/slot/
  automation-list/run-status reads. `send_sms` offered to the model while
  SMS is gated off (always errors). Legacy second registry
  (`api/services/agent/tools.ts` + `ai.routes.ts`/`ai-executor.ts`) is
  mounted only behind `FEATURE_LEGACY_AI` (default off) — **not** provably
  unmounted, so flag, do not delete.

## Build steps
1. Fix `tsconfig.server.json` (bundler resolution matching tsx runtime,
   exclude tests, unused-checks off to match root), add
   `typecheck:server` + `lint:server` scripts, ESLint server block (node
   globals), CI steps for lint + lint:server + typecheck:server. Lint
   errors fixed where mechanical; no mass reformat, warnings stay warnings
   (ratchet: `--max-warnings` ceiling set at measured baseline so new
   warnings fail CI).
2. Zod spot-fix highest-risk writes: GDPR delete confirms, settings
   invite/2FA, email campaign create/schedule/send-test/select-winner,
   suppression add, list import (bounded rows), automation
   create/enroll/enroll-bulk, capture source create/patch, feedback
   create/patch. Passthrough schemas — validate known fields, never strip
   unknown ones the handlers may read. Audit list of remaining unvalidated
   writes documented in Software Map §12.67.
3. `GET /api/jobs/status` (workspace-scoped): failed workflow runs,
   errored automation enrollments, failed campaign recipients, failed
   scheduled-task runs, queue mode (redis vs in-memory fallback — honest).
   Retry: enrollment retry already exists; add workflow-run retry
   (re-enqueue same workflow+triggerData) and campaign-recipient retry
   only if existing send path supports single-recipient resend safely —
   otherwise report-only. No new infra.
4. AI read tools (`insights.tools.ts`, risk=read): `get_contact_timeline`,
   `list_documents`, `check_suppression`, `check_slot_availability`,
   `list_automations`, `get_automation_run_status`. All workspace-scoped;
   cross-workspace ids return not-found. Approvals/modes unchanged.
5. `send_sms` removed from Assistant declarations while
   `ENABLE_SMS !== 'true'` (registry filter; executor path kept honest).
   Legacy registry flagged in docs with removal precondition.
6. Error contract: document Sentry coverage honestly (central handler
   captures 500s; routes with local catch returning `String(e)` bypass it —
   spot-fix feedback/gdpr to not leak internals; full sweep out of scope).

## Acceptance
- `npm run typecheck`, `typecheck:server`, `lint`, `lint:server`, build,
  full tests pass locally (CI-equivalent commands).
- New tests: AI tool workspace isolation (each tool, other-workspace id),
  send_sms absent from declarations when gated, jobs status scoping +
  retry, validation rejects bad payloads on spot-fixed endpoints.
- Software Map §12.67 + roadmap/matrix updates.

## Out of scope
Deleting legacy AI registry (flag-gated, needs Jack call), UI for jobs
(API surface only this slice), validating all 609 endpoints, fixing all
lint warnings, Sentry DSN/alerts (B8, config).
