# Stone AIO — Integration Matrix (module × module)

> Audited 2026-12-19 on `main` `db7ffed`, from code. Cell = how the row
> module integrates with the column module **today**:
> **✓ verified** (wired in code, mounted, reachable) ·
> **◐ partial** (wired but incomplete, gated, one-directional, or
> unproven live) · **✗ missing** (no wiring; subscribing/calling is a
> no-op or impossible) · **—** not applicable.
> "Verified" means verified in code; live-production proof status is in
> `LAUNCH_READINESS_REPORT.md`.

Modules: **CRM** contacts/deals/tasks · **CAP** Lead Capture Kit ·
**CONV** Conversations inbox · **EML** Email marketing (campaigns) ·
**EMA** Email automations + recipes · **WF** Native workflows ·
**CAL** Calendar/booking · **AI** AI Assistant · **BILL** Billing/plans ·
**ACC** Beta access links · **NTF** Notifications · **FBK** Feedback ·
**DSH** Dashboard/Today · **SET** Settings/team · **EXT** External
(Gmail/Stripe/Clerk/DeepInfra/Exa/Discord).

| ↓ acts on → | CRM | CAP | CONV | EML | EMA | WF | CAL | AI | BILL | ACC | NTF | FBK | DSH | SET | EXT |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **CRM** | — | ◐ | ◐ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — | ✓ | — | ✓ | ✓ | ◐ |
| **CAP** | ✓ | — | ◐ | ◐ | ✓ | ✓ | ✓ | ◐ | — | — | ◐ | — | ✓ | ✓ | ✓ |
| **CONV** | ✓ | — | — | ◐ | ◐ | ◐ | ◐ | ◐¹ | — | — | ◐ | — | ✓ | ✓ | ◐² |
| **EML** | ✓ | — | ◐ | — | ✓ | ◐ | — | ✓ | ✓ | ◐ | ◐ | — | ◐ | ✓ | ◐² |
| **EMA** | ✓ | ◐ | ◐ | ✓ | — | ◐ | ✓ | ◐ | ✓ | ◐ | ◐ | — | ◐ | ✓ | ◐² |
| **WF** | ✓ | ◐ | ◐ | ◐ | ◐ | — | ✗ | ✓ | ✗ | — | ✓ | — | ◐ | ✓ | ◐ |
| **CAL** | ✓ | ✓ | ◐ | ◐ | ✓ | ◐ | — | ✓ | — | — | ◐ | — | ✓ | ✓ | ◐ |
| **AI** | ✓ | ✗ | ◐ | ✓ | ◐ | ✓ | ✓ | — | ◐ | ✗ | ◐ | ✗ | ◐ | ◐ | ◐³ |
| **BILL** | ✓ | — | — | ✓ | ✓ | ✓ | — | ✓ | — | ✓ | ✓ | — | ◐ | ✓ | ◐⁴ |
| **ACC** | — | — | — | ✓ | ✓ | ✓ | — | ✓ | ✓ | — | ◐ | — | ✓ | ✓ | — |
| **NTF** | ◐ | ◐ | ◐ | ◐ | ◐ | ✓ | ◐ | ◐ | ◐ | ◐ | — | ◐ | ✓ | ✓ | ✗ |
| **FBK** | — | — | — | — | — | — | — | ✗ | — | — | ◐ | — | ◐ | ✓ | ◐⁵ |
| **DSH** | ✓ | ✓ | ✓ | ◐ | ◐ | ◐ | ✓ | ◐ | ◐ | ✓ | ✓ | ◐ | — | — | — |
| **SET** | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — | — | ◐² |

¹ Conversation copilot fixed in Unified Slice A (§12.66):
`/api/conversations/copilot/*` mounted outside the legacy-AI flag,
workspace-scoped, honest AI-not-configured error in dev (no DeepInfra key
locally); live Qwen proof still owed in production. ◐ until that proof.
² Gmail-dependent: code-complete, live send/arrival proof owed.
³ Exa key not yet set — web search honestly unavailable.
⁴ Stripe code-complete, live products/webhook/checkout proof owed.
⁵ Discord community external; in-app feedback → admin inbox ✓, Discord
posting is manual/external.

## Reading the matrix — evidence per row

**CRM →** tasks share one view definition everywhere (page + widget:
overdue visible in Due Today/Upcoming, my/team, assignee filter,
deal picker); contact record shows suppression + DND state.
EMA/WF ✓ via trigger spine (`contact.created/tag_added/
tag_removed/updated/deleted`, `deal.*`, `task.*` emitted from
`crm.service.ts`, `opportunities.service.ts`, `crm.routes.ts`).
EML ✓ audience from contacts/lists/segments. CAL ✓ contact appointments
tab + booking creates contact. AI ✓ 22 CRM tools. CAP ◐ contacts can be
source-attributed but CRM doesn't manage capture sources (Settings does).
CONV ◐ contact thread history exists via unified inbox; which store a
thread lives in depends on channel. ContactDetail Email tab now sends for
real via Gmail conversation dispatch (Slice A; honest error, no fake
'Emailed/Texted' log, no SMS option); Cmd-K global search is
workspace-scoped across CRM/CONV/CAL/documents (Slice A). BILL ✓ customer estimates/jobs/invoices per deal (Phase 5, §12.73): Gmail approval/pay links, Stripe hosted invoice when configured, webhook paid → `payment.received`; no subscription state on contact. NTF ✓ producers enumerable in producers.service.ts (Slice F). EXT ◐ Gmail send to contact; SMS/Meta gated.

**CAP →** CRM ✓ creates/dedupes contacts. EMA/WF ✓ emits
`contact.created` + `form.submitted`. CAL ✓ booking entry point.
DSH ✓ new leads on Today. SET ✓ Lead Capture Kit in Settings, admin
role-gated source management, secret rotation. CONV/EML ◐ captured lead
reaches inbox/campaigns only via automation/recipe or manual enrolment —
no automatic conversation thread. AI ◐ finders surface unwelcomed leads;
Assistant has no capture-source tools. EXT ✓ public form/webhook/QR on
the business's own surfaces (by design, no Stone AIO-branded page).
Parked landing/funnel builders + public pages redirect/410 while
`FEATURE_LANDING_FUNNELS` off (Slice G); capture unaffected.

**CONV →** CRM ✓ thread↔contact linking, notes/tasks from thread.
AI ◐¹ copilot mounted (Slice A, above); Assistant tools from the other
direction. EMA ✓ reply can stop sequences (stop-on-reply) and, since
Unified Slice B, `conversation.message_received` is a CONVERSATION_REPLY
automation trigger. WF ◐ same events reach workflow
**CONV →** CRM ✓ thread↔contact linking (incl. create/link from an
unlinked thread, both stores), customer context panel in the live
inbox (timeline/deals/tasks/appointments/notes + contextual actions
+ assign), suppression/DND visible, DND blocks 1:1 Gmail sends.
AI ✗¹ copilot broken (above); ◐ via Assistant tools from the other
direction. EMA ◐ reply can stop sequences (stop-on-reply) and
`conversation.message_received/sent` emit, but email automations don't
consume conversation events as triggers. WF ◐ same events reach workflow
subscriptions; no inbox action nodes (assign, reply, close). EML ◐
shared Gmail mailbox; campaign replies land in inbox (poll), but no
campaign↔thread deep link verified. EXT ◐² Gmail live; widget built
unverified; SMS/Meta/Outlook 410.

**EML →** CRM ✓ recipients/audience/suppression from contacts.
EMA ✓ campaign open/click events emit + automation send-email step uses
same sending path. AI ✓ Create-with-AI + campaign tools + email copilot
(mounted under email-marketing). BILL/ACC ✓ Plus gate via entitlement.
WF ◐ `campaign.opened/clicked` reach workflows; `campaign.sent` was a
never-emitted declaration, deleted in Unified Slice B. CONV ◐ replies via Gmail poll into inbox.
EXT ◐² Gmail-only sending; tracking/unsubscribe public endpoints ✓.

**EMA →** CRM ✓ tag/field/list/task/assign/notify steps mutate contacts
(Slice B; tag/list steps deliberately do not re-emit — no cascade).
EML ✓ sends via campaign machinery. CAL ✓ appointment booked/cancelled/
reminder/no-show triggers + 5m scan cron; deal won/lost + task
created/completed + conversation-reply triggers (Slice B). Parked
enrollments have an owner Retry (Slice B). Spine delivery is via the
Slice E event outbox (row-first, retry/backoff, failed-visible +
manual retry at `/api/outbox/events`) for both EMA and WF. CAP ◐ form-submitted trigger consumes capture;
automations don't create capture sources. WF ◐ both consume spine;
no cross-engine enrolment (recipe installs into EMA only). AI ◐
Assistant can list/create campaigns; no automation-builder tool
verified. BILL/ACC ✓ Plus gate incl. cron runner assert.

**WF →** CRM ✓ 8 CRM nodes, re-emits tag/deal events. EML ◐ send-email
node (single email, not campaign enrolment). EMA ◐ no enrol-into-email-
automation node. CONV ◐ notification node is internal; no reply/assign
node. CAL ✗ no appointment create/cancel node (Assistant has calendar
tools; workflows don't). BILL ✗ billing events emit
(`subscription.*`, `payment.*`, `trial.ending`) so workflows can
*trigger* on them, but no billing action nodes. AI ✓ LLM node (Qwen)
+ Assistant workflow tools (list/create/trigger). EXT ◐ HTTP request
node is the generic escape hatch; webhook trigger ✓.

**CAL →** CRM ✓ booking creates/links contact + appointment. Slice D (2026-12-19): appointments also link deal + company (workspace-validated, optional pickers in booking form); tasks link appointments; documents link contact/company/deal and appear on timelines. Binary document storage still absent — text documents only, honest UI error for PDF/images.
EMA ✓ booked/cancelled/no-show/completed events + reminder automation.
WF ◐ events trigger workflows; no calendar nodes back. AI ✓ 4 calendar
tools. CAP ✓ booking is a capture source. CONV ◐ reminders are email;
no conversation thread per booking. EXT ◐ public booking page live in
code; Google Calendar sync — not found in code (unverified/absent).

**AI →** CRM ✓ 22 tools. EML ✓ campaign tools. CAL ✓. WF ✓.
CONV ◐ list/read/draft/send/reply tools; `send_sms` honest-error.
EMA ◐ campaign-level only. CAP ✗ no capture tools (can't create form/
webhook/QR, can't read capture analytics). ACC ✗ no access-link/beta
tools (admin is UI-only). FBK ✗ Assistant can't read/triage feedback
(dogfood gap). BILL ◐ workspace/plan info tool; no checkout/portal
actions (correctly approval-bound). EXT ◐³ DeepInfra ✓, Exa pending key.

**BILL →** EML/EMA/WF ✓ Plus gate. AI ✓ token budgets + trial caps.
ACC ✓ grant outranks billing-blocked paid plan; conversion path
grant→paid exists. CRM ✓ customer invoices resolve in the webhook before subscription handling (Phase 5); a customer's failed invoice never marks the Stone subscription past_due. EXT ◐⁴ Stripe.
NTF ✓ billing-problem in-app notifications (payment_failed, past_due/unpaid/cancelled) + trial-ending email via Gmail (Slice F).

**ACC →** EML/EMA/WF/AI ✓ Complete features + 2.5M AI cap during grant.
DSH ✓ beta banner/countdown. SET ✓ admin access settings (platform
admin only). BILL ✓ expiry → Free, conversion offers. NTF ✓ expiry
sweep audits + beta-expiry in-app notifications ≤9 days/ended (Slice F).

**NTF →** Read side ✓ (list/unread/SSE/preferences, TopBar, panel on the
API). Producer coverage ✓ (Slice F): new lead/capture, inbox reply, task
due/overdue, appointment booked/cancelled, automation failed, beta
expiry, billing problem, feedback — one `notify()` path with preference
gates, dedupe, workspace-scoped SSE and deep links. EXT ✗ no email/push
delivery of notifications (in-app only).

**FBK →** SET ✓ admin inbox. DSH ◐ entry points. AI ✗ no triage tool.
EXT ◐⁵ Discord external/manual. CRM/EMA ✗ feedback doesn't create
contact/task/automation (dogfood loop is manual).

**DSH →** Reads ✓ CRM/CAP/CONV/CAL/ACC/NTF (Today queue, onboarding
status). Setup checklist ✓ (Phase 6, §12.72): real-state items from
canonical config + live rows on Today/Settings/onboarding, per-item
skip; contextual first-run guides in CRM/campaigns/automation/calendar
empty states; pipeline/email/appointment-type templates install as
editable copies with preview, no send. EML/EMA/WF ◐ summary-level;
analytics truth unverified.

**SET →** Configures everything ✓ (team, mailboxes, capture, billing,
admin access, privacy/GDPR, 2FA). EXT ◐² Gmail OAuth connect here;
live proof owed.

## Top integration gaps (ranked)

1. ~~CONV→AI copilot broken (unmounted route)~~ — fixed Unified Slice A (§12.66); live Qwen proof owed.
2. AI→CAP and AI→FBK/ACC missing — Assistant can't operate capture,
   feedback, or beta admin; dogfooding has manual seams.
3. WF→CAL/BILL action nodes missing; EMA↔WF no cross-enrolment —
   automation story is two half-engines.
4. ~~NTF producers unverified~~ — fixed Unified Slice F (§12.71);
   email/push delivery remains in-app-only.
5. CONV dual-store — every CONV cell above is ◐ partly for this reason.
6. Gmail/Stripe/Exa live proofs — three ◐ columns become ✓ with config
   + proof, no code.

**Slice H update (2026-12-19, Map §12.70):** AI→CRM timeline/documents,
AI→EMA suppression-check + automation list/run-status, AI→CAL slot
availability now ✓ (read-only, workspace-isolated tests). `send_sms`
no longer offered while SMS gated. Background-job failures visible via
`GET /api/jobs/status` with workflow/recipient retry (enrollment retry
pre-existing). CI gates lint (src+server) + server typecheck.

**Final update (2026-12-19, main `2dc0063`, Map §12.62–§12.74):** all
Unified slices merged. Gap 2 (AI→CAP/FBK/ACC) and gap 3 (WF→CAL/BILL
nodes, EMA↔WF cross-enrolment) remain open as roadmap B-3/B-4 — not
beta blockers. Gap 5 (dual conversation store) is Wave C. Gap 6 is
config/proof only: Gmail, Stripe, Exa, plus platform-admin user ID,
www DNS, Sentry DSN, legal, and Jack's AI/full-bleed verdicts. New
since the audit: canonical relations/documents (D), global search (A),
event outbox (E), canonical config + notification producers (F),
estimates/jobs/customer invoices (Phase 5), real-state onboarding
(Phase 6), jobs visibility + AI insight tools (H). Integrated
verification green: 185 files / 1608 tests, both typechecks, build,
lint 0 errors.
