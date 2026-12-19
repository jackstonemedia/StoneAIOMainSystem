# Blueprint — Unified slice C: conversations context + tasks everywhere

Base: main `3ec3609`, branch `agent/unified-slice-c`.
Locked decisions hold: no SMS, Gmail-only, Graphite Silver + Inbox Dark,
full-bleed, one Qwen/DeepInfra, beta/pricing unchanged.

## Goal

A conversation thread carries its customer context with it (timeline,
deals, tasks, appointments, notes, assign, create/link identity,
suppression/DND), tasks behave the same everywhere they appear, and a
do-not-contact contact cannot be emailed 1:1 through Gmail by accident.

## Where it fits (verified in code, 2026-12-19)

- Live conversations UI is `UnifiedInbox` (one list over legacy
  `Conversation` + live `InboxConversation` stores). It has NO customer
  context panel. `ThreadInfoPanel` exists but is mounted only by
  `ThreadPane`, which `ConversationsInbox` no longer renders — so the
  panel is dead code today. Slice C mounts an extended
  `ThreadInfoPanel` in the live `UnifiedInbox`.
- `UnifiedThread` (api + client) carries no `contactId`/email, so the
  panel cannot know the linked customer. Legacy rows have
  `contactId`; live rows have `crmContactId` /
  `inboxContact.crmContactId`. Both stores support linking; the unified
  PATCH does not accept `contactId` yet.
- Existing contact components to reuse as-is: `CrmTimeline`
  (`/api/crm/contacts/:id/timeline`), `ContactDealsTab` (incl.
  `CreateOpportunityModal`), `ContactTasksTab`,
  `ContactAppointmentsTab`. They are wide; they get an optional
  `compact` prop for the 360px panel, default unchanged.
- Tasks page (`CrmTasks`): Today = due exactly today (overdue tasks
  vanish), Upcoming = due after today (overdue vanish), no
  overdue/mine/team views, no assignee filter or picker, no deal
  picker even though `Task.dealId` + API support exist. Dashboard
  `TasksWidget` Today = `isToday || status==='pending'` (every pending
  task) and its Overdue includes completed tasks. Today-queue backend
  already includes overdue in "due today" (`dueDate <= endOfToday`) —
  the frontend definitions align to that.
- `Contact.dndEnabled` is visible/toggleable on the contact record;
  email suppression (`SuppressionEntry`, by email) is NOT shown on the
  contact record or in conversations. No 1:1 Gmail path checks DND:
  `dispatchOutboundMessage` (conversations), `POST /api/crm/actions/email`,
  assistant `send_email` / `reply_to_conversation` all send regardless.
  (Assistant `send_sms` already refuses DND; SMS is gated off anyway.)

## Build steps

1. **Unified thread identity (api)**: `UnifiedThread` gains
   `contactId`, `contactEmail`. `patchUnifiedThread` accepts
   `contactId` (workspace-validated, null unlinks; live store writes
   `crmContactId` and mirrors `inboxContact.crmContactId`). Legacy
   `PATCH /business/conversations/:id` accepts `contactId` the same way.
2. **Contact suppression (api)**: `getContact` returns
   `suppression: { email, reason, createdAt } | null` + `isSuppressed`
   (case-insensitive email match in workspace).
3. **DND guard (api)**: shared `assertEmailRecipientNotDnd` in
   `api/services/contact-guard.service.ts`; wired into
   `dispatchOutboundMessage` email branch (message marked failed with
   the reason + throw, existing contract), `crm-actions /email`
   (400, nothing sent/recorded), assistant `send_email` +
   `reply_to_conversation` (throw before Gmail). Suppression does NOT
   block 1:1 (it is a marketing unsubscribe); it is shown as a warning.
4. **ThreadInfoPanel**: normalized props (legacy `conv` OR unified
   `thread` + members + assign/link callbacks). Tabs: Customer,
   Timeline, Deals, Tasks, Appointments, Notes (+ AI only for the
   legacy pane, whose composer it drafts into). Contextual actions:
   Open customer, Create task, Create opportunity, Assign (member
   select), Add note. DND + suppression banners. Unlinked state:
   search-and-link existing contact, or create-and-link (prefilled
   from thread email/label). Mounted in `UnifiedInbox` with a
   Customer toggle; DND banner + disabled Send above the composer.
5. **Contact record**: suppression status visible next to the DND
   toggle in `ContactDetail` (reason + link to suppression list).
6. **Tasks**: shared definitions in `src/lib/taskFilters.ts`
   (open = not completed; overdue = open + due before today; today =
   open + due on/before end of today, overdue included; upcoming =
   open + dated, overdue first; completed). `CrmTasks` views:
   All / Overdue / Due Today / Upcoming / Completed with matching
   counts, My tasks / Team scope, assignee filter, assignee picker +
   deal picker in create/edit form, Deal + Assignee columns, overdue
   badge on rows. `listTasks` includes company/deal and supports
   `assigneeId` filter. `TasksWidget` uses the same helpers.
7. **Docs**: Software Map §12 entry, roadmap + integration matrix
   notes. Screenshots: conversations panel + tasks in Graphite Silver
   Dark and Inbox Dark.

## Expected change areas

`api/services/inbox/unified-inbox.service.ts`,
`api/services/contact-guard.service.ts` (new),
`api/routes/business.routes.ts`, `api/routes/crm-actions.routes.ts`,
`api/services/assistant/tools/communication.tools.ts`,
`api/services/crm.service.ts` (getContact, listTasks),
`src/lib/api/unified-inbox.ts`, `src/lib/taskFilters.ts` (new),
`src/pages/conversations/components/{ThreadInfoPanel,UnifiedInbox}.tsx`,
`src/components/crm/{ContactDealsTab,ContactTasksTab,ContactAppointmentsTab}.tsx`
(compact prop), `src/pages/crm/{CrmTasks,ContactDetail}.tsx`,
`src/components/dashboard/widgets/TasksWidget.tsx`, types, tests, docs.
`vite.config.ts`: proxy target env override (parallel slices share the
VM; default unchanged).

## Build rules

- Reuse existing components/APIs; no new store, no schema migration.
- Workspace isolation on every new write (contact link, assignee is a
  member id from the picker; deal/contact/company FKs already asserted
  server-side).
- Honest failure: a blocked send says why and never looks sent.
- No SMS surface added; no copilot route work (slice A territory).

## Acceptance criteria

- Opening a linked thread shows customer + timeline/deals/tasks/
  appointments/notes for that contact; actions work in place.
- Unlinked thread can link an existing contact or create-and-link;
  panel then shows that customer's context. Cross-workspace contact
  id is rejected.
- DND contact: banner in panel + composer, Send disabled in UI, and
  every 1:1 Gmail API path refuses with a plain reason.
- Suppressed email: visible on contact record and in panel with reason.
- Tasks: overdue task appears in Overdue, Due Today, and Upcoming;
  counts match lists; My/Team + assignee filter + deal picker work;
  widget Today/Overdue match the same definitions.
- Tests, typecheck, build green; screenshots both themes.

## Evidence required

Targeted + full test run, typecheck, build output; screenshots
(Graphite + Inbox) of conversations panel and tasks; What Changed +
test script in the completion report. Notion Software Map sync is the
parent's merge step (branch-only slice; repo map updated here).

## Test script for Jack

1. Conversations → open a thread → Customer panel on the right:
   Timeline/Deals/Tasks/Appointments/Notes tabs; Create task and
   Create opportunity from the action row; change Assign.
2. Open an unlinked thread → link an existing contact (or create one)
   → context appears.
3. Contacts → a contact → turn on Do not contact → back in
   Conversations the thread shows the DND banner and Send is disabled.
4. Tasks → Overdue/Due Today/Upcoming all contain the overdue task;
   switch My tasks/Team; filter by assignee; create a task with a
   deal + assignee; it shows in the table.

## Out of scope

One conversation store (roadmap C1), copilot route mounting (A1),
SMS, suppression blocking 1:1 replies, task notifications (B-2).
