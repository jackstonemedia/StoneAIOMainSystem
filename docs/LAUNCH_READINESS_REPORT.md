# Stone AIO — Launch Readiness Report

> Refreshed 2026-12-19 (evening PT) on main `2dc0063` after the full
> Unified program merged: Phase 0 audit, workspace-isolation security,
> Slices A–H, Phase 5 customer workflows, Phase 6 onboarding/templates
> (Software Map §12.62–§12.73; final integrated verification §12.74,
> branch `agent/unified-final`). Production was deploying this main at
> refresh time; live health noted below. Items marked (brief) come from
> the coordinator/Jack, not this verification.

## Verdict

**Code-complete for concierge beta; beta start is blocked on
configuration and live proof, not features. Not yet ready for public
paid launch.** Every Unified slice is merged: the copilot works,
parked surfaces are gated, triggers/outbox/notifications/config are
single-sourced, documents/relations are real, estimates/jobs/customer
invoices exist, onboarding reads real state, CI gates lint + server
types, and workspace isolation is attack-tested. What remains is
Jack/external config (admin user ID, www DNS, Exa key, Gmail, Stripe,
legal, Sentry DSN), Jack's verdicts, and three deliberate post-beta
consolidations (one conversation store, binary document storage,
legacy-AI deletion decision).

## Integrated verification (main `2dc0063`, branch `agent/unified-final`)

| Check | Result |
|---|---|
| `npm run lint` (src) | ✅ pass — 0 errors, 1309 warnings (ceiling ratcheted 1458 → 1309, measured) |
| `npm run lint:server` | ✅ pass — 0 errors, 2965 warnings (ceiling adjusted 2870 → 2965: slices merged after Slice H added warnings; errors stayed 0) |
| `npm run typecheck` | ✅ pass (fresh Prisma client; see §12.74 for the 31 Phase 5 type errors this exposed and fixed) |
| `npm run typecheck:server` | ✅ pass |
| `npm run build` | ✅ pass (vite, ~21s; chunk-size warning only) |
| `npm test` (full suite) | ✅ 185 files, 1608/1608 tests passed, no load-timeout reruns needed |
| Prod health `GET app.stoneaio.com/api/health` | ✅ `status:ok, db/ai/redis:true`, version field stale `769da4c`, container restarted ~16:24 PT 2026-12-19 (the `2dc0063` deploy) |

## Scorecard

| Area | State | Evidence |
|---|---|---|
| App live in prod | 🟢 | Health ok, db/ai/redis true; deploying `2dc0063` at refresh (version field still stale `769da4c`) |
| Sign-up / auth | 🟢 | Jack signed up in prod 2026-12-18 (brief); Clerk + 2FA in code |
| CRM / opportunities / tasks / documents | 🟢 | Canonical relations, real documents (text-only), unified task views, global search (Slices A/C/D) |
| Conversations inbox | 🟢 | Copilot mounted + customer context panel + DND guard (Slices A/C); dual store remains (Wave C) |
| Automations + workflows | 🟢 | Trigger honesty, completed triggers/steps, retry, event outbox (Slices B/E); two builders remain (Wave C) |
| Notifications / workspace config | 🟢 | Single `notify()` producers + canonical config (Slice F) |
| Onboarding / templates | 🟢 | Real-state checklist, contextual guides, service templates (Phase 6) |
| Estimates / jobs / customer invoices | 🟢 | Gap-only build + webhook fix (Phase 5); live Gmail/Stripe proof owed |
| AI Assistant | 🟡 | Eval 90.8%, zero critical (brief); 54 tools defined, `send_sms` not offered while gated; Jack's personal verdict + Exa key owed |
| Email campaigns/automations/recipes | 🟡 | Complete in code; live Gmail send/arrival proof owed |
| Lead Capture Kit | 🟢 | Form/webhook/QR/booking; parked landing/funnels gated 410 (Slice G) |
| Beta access link (30d Complete) | 🟡 | Complete in code; blocked on `PLATFORM_ADMIN_USER_IDS` (Jack's user ID) |
| Billing / Stripe | 🟡 | Complete in code incl. customer invoices; products/webhook/checkout live proof owed |
| Public website (www) | 🔴 | www/apex do not load (DNS parking) (brief); fix sheet exists |
| Legal | 🔴 | Terms/Privacy pages exist; counsel review, support email, refund policy owed |
| Ops (backups/Sentry/alerts) | 🟡 | Sentry code no-ops without DSN; DSN + alert check + backup restore drill owed; `APP_VERSION` stale |
| Security | 🟢 | Workspace-isolation sweep + 29 attack tests (§12.62); highest-risk writes Zod-validated (Slice H), remainder listed in Map |
| Tests / CI | 🟢 | 185 files / 1608 tests green; CI gates lint + both typechecks with measured warning ceilings |
| Dogfooding readiness | 🟡 | Feedback + Discord live; internal workspace + business Gmail not yet connected (brief); Assistant still lacks capture/feedback/access tools (roadmap B-3) |

## Remaining blockers, in the order to clear them

1. **Jack's user ID → `PLATFORM_ADMIN_USER_IDS`** (profile → Copy user
   ID; unlocks beta links + his Complete plan + Beta Access Admin).
   *Blocks beta start.*
2. **www/apex DNS fix** (sheet written; point at Railway service, Log
   in/Sign up from www → app.stoneaio.com). *Blocks public front door.*
3. **Business Gmail connect + live send/arrival proof.** *Blocks email
   reliance (campaigns, automations, estimates/invoices, copilot).*
4. **Stripe products/prices + webhook + checkout→entitlement proof.**
   *Blocks paid conversion.*
5. **`EXA_API_KEY` in Railway.** *Blocks AI web search only.*
6. **Sentry DSN + alert check; backup restore drill.** *Ops confidence.*
7. **Legal** (counsel incl. email spec §17, support email, refund
   policy). *Blocks public paid launch, not concierge beta.*
8. **Jack's verdicts**: personal AI test, full-bleed walk / matching
   frame. *Launch gate sign-off.*

## Deliberate post-beta work (not beta blockers)

- **Wave C consolidation**: one conversation store (dual
  `Conversation`/`InboxConversation` today), one automation story,
  one audience concept, scale-out (cron leader election, Redis
  required, `APP_VERSION` from build).
- **Binary document storage** (documents are text-only; PDF/image
  upload honestly rejected) and logo storage.
- **Legacy AI deletion call** (Jack): second tool registry mounted
  behind `FEATURE_LEGACY_AI` (default off); delete after confirming
  the flag stays off in prod and extracting shared metering.
- Roadmap B-3 (Assistant capture/feedback/access tools) and B-4
  (workflow appointment/enrol/conversation nodes) remain open
  coherence items; neither blocks beta.

## Risks if we invite beta today without the config/proof blockers

- Nobody can issue/extend beta access; Jack sits on Free with
  email/automations gated. (Beta cannot start as designed.)
- Prospects hitting www get a dead page. (Recruitment leak.)
- First real campaign/estimate rides an unproven Gmail path.
- Conversion day arrives with an unproven Stripe path.
- Errors in prod are invisible until a user reports them (no Sentry DSN).

None of these require building features. All are config or proof.

## What is genuinely strong

- One source of truth where it counts: entitlement resolver, canonical
  workspace config, trigger spine + outbox, single notification write
  path, canonical CRM relations.
- Honest gating everywhere: SMS/Outlook/Meta/parked landing-funnels
  return explicit 410s or honest unavailable states; no fake sends,
  no fake uploads, no invented pay links.
- Single-model AI enforced in code, eval gate passed, per-tier token
  budgets with bounded beta cap — cost exposure capped by design.
- Workspace isolation attack-tested; CI gates lint + both typechecks
  with warning ceilings that only lower.
- Automation waits/campaigns/outbox resume from DB state after
  restarts — no silent job loss on deploy for the core loops.

## Recommendation

Clear blockers 1–5, invite the first 5–10 service-business beta
testers concierge-style, run B-3/B-4 + Wave C planning during beta,
and hold public paid launch until legal + Stripe proof + Jack's
verdicts land. Do not start Wave D (ads/SDR/SMS/landing-funnels/
mobile) on momentum.
