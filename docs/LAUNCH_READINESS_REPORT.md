# Stone AIO — Launch Readiness Report

> 2026-12-19, main `db7ffed`, from the Phase 0 unified audit
> (`UNIFIED_PLATFORM_AUDIT.md`). Honest version: what is proven, what is
> built-but-unproven, and what blocks what. Production facts marked
> (brief) come from the coordinator's live checks, not this audit's
> code reading.

## Verdict

**Ready for concierge beta invites once Wave A clears; not yet ready
for public paid launch.** The product is one coherent platform in code —
capture → CRM → conversations → email/automations → opportunities →
billing, with a tool-using AI over all of it — and it is live in
production. What stands between here and beta users is mostly
**configuration and proof**, not missing features: one env var
(platform admin), one DNS fix, one API key (Exa), and three live proofs
(Gmail, Stripe, access link). One user-visible bug (Conversations
copilot) should be fixed before anyone clicks it.

## Scorecard

| Area | State | Evidence |
|---|---|---|
| App live in prod | 🟢 | app.stoneaio.com healthy, DB/Redis/AI true (brief) |
| Sign-up / auth | 🟢 | Jack signed up in prod 2026-12-18 (brief); Clerk + 2FA in code |
| CRM / opportunities / tasks | 🟢 | Complete in code; full-bleed UI live (brief) |
| Dashboard / Today / onboarding | 🟢 | Complete in code |
| AI Assistant | 🟡 | Eval 90.8%, zero critical (brief); Jack's personal verdict owed; Exa key missing |
| Email campaigns/automations/recipes | 🟡 | Complete in code; live Gmail send/arrival proof owed |
| Conversations inbox | 🟡 | Unified inbox works; copilot buttons broken (unmounted route) |
| Native workflows | 🟡 | Engine + 23 nodes work; calendar/billing/inbox action nodes missing |
| Lead Capture Kit | 🟢 | Complete in code (form/webhook/QR/booking) |
| Beta access link (30d Complete) | 🟡 | Complete in code; blocked on `PLATFORM_ADMIN_USER_IDS` (Jack's user ID) |
| Billing / Stripe | 🟡 | Complete in code; products/webhook/checkout live proof owed |
| Public website (www) | 🔴 | www/apex do not load (DNS parking) (brief) |
| Legal | 🔴 | Terms/Privacy pages exist; counsel review, support email, refund policy owed |
| Ops (backups/Sentry/alerts) | 🟡 | Code/scripts exist; restore + alert firing unverified; APP_VERSION stale |
| Security | 🟡 | Tenant/role sweep owned by another helper; concerns flagged in audit §6 |
| Tests | 🟢 | 173 test files; last full suite 1,464/1,464 (brief) |
| Dogfooding readiness | 🟡 | Feedback + Discord live; internal workspace + business Gmail not yet connected (brief); Assistant lacks capture/feedback/access tools |

## Blockers, in the order to clear them

1. **Jack's user ID → `PLATFORM_ADMIN_USER_IDS`** (2 minutes of Jack's
   time; unlocks beta links + his own Complete plan). *Blocks beta.*
2. **Conversations copilot fix** (mount route or remove buttons).
   *Blocks beta polish; small code slice.*
3. **www DNS fix** (sheet already written). *Blocks public front door.*
4. **Gmail connect + live send/arrival proof.** *Blocks email reliance.*
5. **Stripe products/webhook/checkout proof.** *Blocks paid conversion.*
6. **`EXA_API_KEY`.** *Blocks AI web search only.*
7. **Legal** (counsel, support email, refund policy). *Blocks public
   paid launch, not concierge beta.*
8. **Jack's AI + full-bleed verdicts.** *Launch gate sign-off.*

## Risks if we launch beta today without Wave A

- Beta users click copilot → error. (Trust cost, trivial fix.)
- Nobody can issue/extend beta access; Jack himself sits on Free with
  email/automations gated. (Beta literally cannot start as designed.)
- Prospects hitting www get a dead page. (Recruitment leak.)
- First real campaign rides an unproven Gmail path. (Deliverability/
  reply-threading surprises in front of testers.)
- Conversion day arrives with an unproven Stripe path. (Money moment
  fails.)

None of these require building features. All are config, proof, or a
one-route fix.

## What is genuinely strong

- Single-model AI enforced in code (rejects other models/hosts), eval
  gate passed, per-tier token budgets with bounded beta cap — cost
  exposure is capped by design.
- Entitlement is one resolver; beta grant, paid plan, past-due
  degradation, and platform-admin all compose correctly in code.
- Automation waits/scheduled tasks/campaigns resume from DB state after
  restarts — no silent job loss on deploy for the core loops.
- Honest gating: SMS/Outlook/Meta/parked modules return explicit 410s
  or honest unavailable states instead of fake success.
- Trigger spine already unifies CRM/capture/calendar/billing/email
  events into both automation engines — the unification foundation
  exists; remaining work is convergence, not invention.

## Recommendation

Clear blockers 1–6 (Wave A in `UNIFIED_PLATFORM_ROADMAP.md`), invite
the first 5–10 service-business beta testers concierge-style, run
Wave B coherence slices during beta, and hold public paid launch until
legal + Stripe proof + Jack's verdicts land. Do not start Wave D
(ads/SDR/SMS/landing-funnels/mobile) on momentum.
