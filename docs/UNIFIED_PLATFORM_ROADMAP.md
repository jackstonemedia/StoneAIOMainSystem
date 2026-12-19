# Stone AIO — Unified Platform Roadmap

> Phase 0 audit output, 2026-12-19, from `UNIFIED_PLATFORM_AUDIT.md`
> (main `db7ffed`). Phases 0–6 of the previous launch program are done;
> this roadmap sequences the **unification** work that remains, in
> dependency order. Locked decisions hold throughout: no SMS, Gmail-only,
> landing/funnels parked (Lead Capture Kit), one Qwen/DeepInfra + Exa,
> Graphite/Inbox themes, full-bleed, 30-day Complete beta, $0/$19/$49/$99.
> Nothing here redoes shipped work (audit §3 lists what already satisfies
> the spec).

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
`agent/unified-slice-a`, Software Map §12.64).** Mounted
`conversation-copilot.routes.ts` at `/api/conversations/copilot` outside
the legacy-AI flag, before the legacy chat router; cross-workspace reads
404. Same slice also un-broke the ContactDetail fake composer (real Gmail
conversation send + honest no-Gmail error, no SMS option; header Schedule
opens the prefilled appointment modal) and replaced the dead localStorage
Cmd-K with workspace-scoped `GET /api/search` (contacts/companies/
opportunities/tasks/conversations/appointments/documents).

**A2. Parked-surface gating.** Gate landing-page/funnel builders +
public `/p/*`, `/f/:slug/:step` behind the same 410/redirect pattern as
SMS/Meta (keep data, hide reachability), **or** record Jack's explicit
acceptance of URL-reachability. *Depends: Jack call (one question). Small.*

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
documents (text-only until then); delete/rebuild unmounted fake
ContactFilesTab.

**B-1. Trigger spine honesty.** ✅ Done in Unified Slice B
(`agent/unified-slice-b`, Software Map §12.64): voice-era + never-emitted
events deleted (`contact.health_score_changed`, `review.received`,
`campaign.sent`, `sequence.enrolled/completed`); emit-site test added;
duplicate emit sites removed + dispatch dedupe guard + deterministic
queue `jobId`; email-automation triggers/steps completed (booked/won/
task/reply, create-task/assign/notify/list) with enrollment retry;
SMS node/templates hidden from surfacing. Remainder: event outbox
(probe §2) is still open — dispatch remains fire-and-forget.

**B-2. Notification producers.** Enumerate intended producers (new lead,
inbox reply, task due/overdue, beta expiry approaching, billing
problem, feedback received), implement missing ones on the spine,
document in Software Map. *Depends: B-1 (events to hang off).*

**B-3. Assistant dogfood tools.** Capture tools (create/list sources,
analytics), feedback read/triage tool, access-link admin tools
(platform-admin only, approval-bound). Closes AI→CAP/FBK/ACC matrix
gaps; makes Stone AIO operable by its own AI as sold. *Depends: B1 for
access tools' live use; code independent.*

**B-4. Workflow node completion.** Appointment create/cancel/reschedule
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

**Slice H (done 2026-12-19, branch `agent/unified-slice-h`, Map §12.67).**
Phase 4 reliability/CI + AI tool gaps: CI now lints src+server and
typechecks the server program (errors fixed, warnings ratcheted);
highest-risk writes Zod-validated (remaining audit list in Map);
`GET /api/jobs/status` + workflow-run/campaign-recipient retry;
Assistant read tools timeline/documents/suppression/slot/automations/
run-status; `send_sms` not offered while gated; dead NodeInspector +
workflowNodes deleted; legacy second tool registry flagged (mounted
behind `FEATURE_LEGACY_AI`, deletion is B-5/Jack call); Sentry local-
catch bypass spot-fixed (DSN/alerts still B8).

**B-5. Dead-code removal.** Delete `agent.routes.ts` + legacy Agent*
surfaces (keep metering), `_archived/` inbox, dead node catalog +
NodeInspector, zero-call-site models (`InboxCampaign`,
`ContactSegment`) after prod-data check. Refresh Software Map header
(§1–§9) to current stack. *Depends: security helper's tenant sweep
landing first if it touches these files — coordinate, don't collide.*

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
