# Stone AIO — Unified Platform Roadmap

> Phase 0 audit output, 2026-12-19, from `UNIFIED_PLATFORM_AUDIT.md`
> (main `db7ffed`). Phases 0–6 of the previous launch program are done;
> this roadmap sequences the **unification** work that remains, in
> dependency order. Locked decisions hold throughout: no SMS, Gmail-only,
> landing/funnels parked (Lead Capture Kit), one Qwen/DeepInfra + Exa,
> Graphite/Inbox themes, full-bleed, 30-day Complete beta, $0/$19/$49/$99.
> Nothing here redoes shipped work (audit §3 lists what already satisfies
> the spec).

> **Final status 2026-12-19 (main `2dc0063`, Map §12.62–§12.74):**
> Phase 0 audit, security sweep, Slices A–H, Phase 5 and Phase 6 are
> all DONE and merged. Integrated verification green: lint src
> 0 errors/1309 warnings, lint server 0/2965 (ceilings set to measured),
> both typechecks pass, build passes, 185 test files / 1608 tests pass.
> Remaining: blockers B1–B8 below (Jack/external config + live proofs),
> open coherence items B-3/B-4, Wave C consolidation (one conversation
> store, one automation story, one audience), binary document storage,
> and Jack's legacy-AI deletion call. Wave D unchanged: Jack's call only.

## Blockers only Jack / external config can clear

These gate slices below; none need code. Order = unlock value.

| # | Blocker | Unlocks | Owner |
|---|---|---|---|
| B1 | Jack pastes production user ID (profile → Copy user ID) → set `PLATFORM_ADMIN_USER_IDS` in Railway | Beta access links, Jack's Complete entitlement, automations/email for Jack, Beta Access Admin | Jack + Azareth sets env |
| B2 | www/apex DNS → Railway service (fix sheet exists; Log in/Sign up from www → app.stoneaio.com) | Public front door, beta recruitment links | Jack decision + Azareth |
| B3 | `EXA_API_KEY` in Railway | AI web search live | Jack supplies key |
| B4 | Connect business Gmail + live send/arrival proof | Email channel proof, dogfood inbox/campaigns | Jack connects, Azareth proves |
| B5 | Stripe products/prices + webhook + test checkout→entitlement | Paid conversion proof | Jack/Azareth in Stripe+Railway |
| B6 | Legal: counsel review (Terms/Privacy, email spec §17), support email, refund policy | Public paid launch | Jack + counsel |
| B7 | Jack's personal AI test verdict + full-bleed walk verdict | AI launch gate sign-off | Jack |
| B8 | Sentry DSN + alert check; backup restore drill | Ops confidence | Azareth (Jack approves spend if any) |

## Slice order

Slices are sized as one branch each (`agent/<slug>`), Blueprint →
build → evidence → merge, per house rules. Dependencies are hard unless
noted.

### Wave A — unbreak + prove (before inviting beta users)

**A1. Conversations copilot fix — DONE (Unified Slice A,
`agent/unified-slice-a`, Software Map §12.66).** Mounted
`conversation-copilot.routes.ts` at `/api/conversations/copilot` outside
the legacy-AI flag, before the legacy chat router; cross-workspace reads
404. Same slice also un-broke the ContactDetail fake composer (real Gmail
conversation send + honest no-Gmail error, no SMS option; header Schedule
opens the prefilled appointment modal) and replaced the dead localStorage
Cmd-K with workspace-scoped `GET /api/search` (contacts/companies/
opportunities/tasks/conversations/appointments/documents).

**A2. Parked-surface gating — DONE (Unified Slice G,
`agent/unified-slice-g`, Software Map §12.69).** Landing-page/funnel
builders + public `/p/*`, `/f/:slug/:step` redirect in the UI and their
APIs (`/api/landing-pages`, `/api/funnels`, `/api/public/pages`,
`/api/public/funnels`) answer 410 while `FEATURE_LANDING_FUNNELS` /
`VITE_FEATURE_LANDING_FUNNELS` are off (launch default), same pattern as
SMS/Meta. Data, routers, and tests preserved — un-parking is one flag
flip and remains Jack's Wave D call. Lead Capture Kit (`/f/:publicKey`,
`/api/capture`) untouched.

**A3. Live proofs pack.** Gmail send + inbound arrival; Stripe checkout
→ webhook → entitlement → portal; beta access link create → redeem →
Complete → expiry (needs B1); Exa search answer with citations (needs
B3); widget embed on a test page. Each proof = screenshot/log evidence
in Software Map. *Depends: B1, B3, B4, B5. No code expected; fix what
proofs expose.*

**A4. www front door.** Execute DNS fix (B2) + verify landing/pricing/
login/signup path from www. *Depends: B2.*

### Wave B — coherence debts (during concierge beta, before broad launch)

**B-0. Canonical relations + real documents — DONE 2026-12-19 (Slice D,
branch `agent/unified-slice-d`).** Task→appointment, appointment→deal/
company, document→contact/company/deal nullable FKs (idempotent
migration, SetNull), workspace-validated writes, real ContactDocumentsTab
mounted, timeline document kind. Remaining: binary file storage for
documents (text-only until then); fake ContactFilesTab deleted in Slice G.

**B-1. Trigger spine honesty.** ✅ Done in Unified Slice B
(`agent/unified-slice-b`, Software Map §12.64): voice-era + never-emitted
events deleted (`contact.health_score_changed`, `review.received`,
`campaign.sent`, `sequence.enrolled/completed`); emit-site test added;
duplicate emit sites removed + dispatch dedupe guard + deterministic
queue `jobId`; email-automation triggers/steps completed (booked/won/
task/reply, create-task/assign/notify/list) with enrollment retry;
SMS node/templates hidden from surfacing. Remainder closed in Unified
Slice E (`agent/unified-slice-e`, Software Map §12.68): transactional
event outbox — `emitTrigger` writes an `OutboxEvent` row (unique
dedupeKey) before delivery; immediate kick + 1-min cron drainer deliver
to native workflows + email automations with retry/backoff (5 attempts),
stale-processing recovery, poison events failed-visible at
`GET /api/outbox/events?status=failed` with manual retry. Honest limit:
callers emit after their own commit, so the row is not in the entity's
transaction; outbox-write failure falls back to one direct dispatch.

**B-2. Notification producers — DONE 2026-12-19 (Slice F, branch
`agent/unified-slice-f`, Software Map §12.71).** All intended producers
(new lead/capture, inbox reply, task due/overdue, appointment
booked/cancelled, automation failed, beta expiry, billing problem,
feedback) implemented through one `notify()` write path (preference →
dedupe → workspace-scoped SSE → deep link); panel rewired from
localStorage to the API. Slice F also delivered the workspace-config
single source (canonical name/type/timezone/hours/currency/sender with
documented precedence; Today/calendar/booking/email consumers migrated)
— the Phase 1/2 config debt behind audit P1/P2. Remainder: email/push
notification delivery (in-app only today).

**Phase 6 onboarding/templates/guidance — DONE 2026-12-19 (branch
`agent/unified-phase6`, Software Map §12.72).** Real-state guided setup
checklist (canonical config + live rows; "later" answers never tick a
box; per-item reversible skip; honest branding placeholder) on Today,
Settings and onboarding final step; onboarding asks timezone into
canonical config; contextual first-run guides in CRM/campaigns/
automation/calendar empty states; service-business pipeline presets
with install preview, email starters, and appointment-type templates
(all editable installs, preview/no-send).
**Phase 5. Essential customer workflows — DONE 2026-12-19 (branch
`agent/unified-phase5`, Software Map §12.73).** Gap-only: estimates
(from deal line items, Gmail send, public approval link, auto-job on
approval), job lifecycle (deal/contact/appointment/assignees/tasks,
completion), customer invoices (local record, Gmail + Stripe hosted
when configured, honest no-key, overdue derived, receipt) — reusing
documents/timeline/notifications/outbox. Fixed the webhook
misattribution that kept `payment.received` from ever firing for CRM
invoices. Remainder: live Gmail/Stripe proof (B4/B5), partial/
recurring invoices and PDF generation only if beta asks.

**B-3. Assistant dogfood tools — OPEN (not a beta blocker).** Capture tools (create/list sources,
analytics), feedback read/triage tool, access-link admin tools
(platform-admin only, approval-bound). Closes AI→CAP/FBK/ACC matrix
gaps; makes Stone AIO operable by its own AI as sold. *Depends: B1 for
access tools' live use; code independent.*

**B-4. Workflow node completion — OPEN (not a beta blocker).** Appointment create/cancel/reschedule
nodes, enrol-in-email-automation node, conversation reply/assign nodes.
(SMS node hidden from catalog when SMS off — done in Unified Slice B.)
*Depends: nothing; catalog is registry-served so UI follows automatically.*

**Slice C (done 2026-12-19, branch `agent/unified-slice-c`).**
Conversations context + tasks everywhere: customer context panel
(timeline/deals/tasks/appointments/notes, contextual actions,
assign, create/link identity) mounted in the live UnifiedInbox;
suppression/DND visible in panel + contact record; DND blocks 1:1
Gmail sends honestly on every path; task views unified
(overdue/today/upcoming/my/team/assignee/deal picker) across the
Tasks page and dashboard widget. Blueprint:
`docs/blueprints/unified-slice-c-conversations-context-tasks-blueprint.md`.

**B-5. Dead-code removal — PARTIAL (Slices G+H); remainder is Jack's legacy-AI deletion call + prod-data check.** Deleted,
grep-verified unmounted: `agent.routes.ts` (live `services/agent/*`
metering/assistant kept), `_archived/` inbox (27 files), dead node
catalog (`workflowNodes.ts`, Slack/Stripe/Shopify/Twitter) +
NodeInspector, fake `ContactFilesTab` — 31 files, ~6.1k lines.
Remaining: legacy Agent* surfaces + zero-call-site models
(`InboxCampaign`, `ContactSegment`) after prod-data check; also
unmounted `AIBuilderChat`/`AgentConfigPanel`/`ExecutionLogsPanel`
(noted in Slice G Blueprint). Refresh Software Map header (§1–§9)
still owed.
**Slice H (done 2026-12-19, branch `agent/unified-slice-h`, Map §12.70).**
Phase 4 reliability/CI + AI tool gaps: CI now lints src+server and
typechecks the server program (errors fixed, warnings ratcheted);
highest-risk writes Zod-validated (remaining audit list in Map);
`GET /api/jobs/status` + workflow-run/campaign-recipient retry;
Assistant read tools timeline/documents/suppression/slot/automations/
run-status; `send_sms` not offered while gated; dead NodeInspector +
workflowNodes deleted; legacy second tool registry flagged (mounted
behind `FEATURE_LEGACY_AI`, deletion is B-5/Jack call); Sentry local-
catch bypass spot-fixed (DSN/alerts still B8).

### Wave C — consolidation (post-beta-proof, pre-scale)

**C1. One conversation store.** Migrate writes to a single model
(decide Inbox* vs Conversation by channel coverage), backfill, retire
dual snooze resumers, keep unified read API stable for UI/AI tools.
*Largest slice; needs its own Blueprint + data migration plan.
Depends: A1, B-4 conversation nodes designed against target store.*

**C2. One automation story.** Converge email automations + native
workflows: shared trigger/action vocabulary, recipes installable into
either, cross-enrolment, one runs/activity view. Engine merge only if
vocabulary convergence proves insufficient. *Depends: B-1, B-4.*

**C3. One audience concept.** Collapse Segment/ContactSegment/SmartList
into one definition used by CRM, campaigns, automations, Assistant
finders. *Depends: C2 vocabulary.*

**C4. Scale-out readiness.** Cron leader election or external scheduler,
require Redis in prod (drop MockQueue silently-degrading path),
`APP_VERSION` from build, backup restore drill + Sentry alerts verified
(B8), workspace-row settings extraction only if a concrete need appears.
*Depends: B8.*

### Wave D — growth (only after beta conversion proof)

Ads/Lead Studio/SDR/Help Center un-parking (each its own Blueprint +
Jack decision), SMS (explicitly not now), customer landing/funnels
revisit (custom-domain question), native mobile (held off), enterprise
(SSO/audit) when a prospect asks. **None of these start on spec
momentum; each needs Jack's call.**

## Dependency graph (text)

```
B1 ──► A3 (access proof) ──► beta invites
B3 ──► A3 (Exa proof)
B4 ──► A3 (Gmail proof) ──► beta email reliance
B5 ──► A3 (Stripe proof) ──► paid conversion
B2 ──► A4 ──► public recruitment
A1, A2 ──► beta-ready surface
B-1 ──► B-2 ──► (notifications trustworthy)
B-3 ──► dogfood completeness
B-4 + B-1 ──► C2;  A1 + B-4 ──► C1;  C2 ──► C3
B6, B7 ──► public paid launch gate (not concierge beta)
```

## What "done" means per slice

House standard: Blueprint before code, baseline recorded, tests green,
screenshots from the running build, What Changed + test script for
Jack, Software Map updated (repo + Notion), completion update before
Done. Live-proof slices (A3/A4) are done only with production evidence,
not code inspection.
