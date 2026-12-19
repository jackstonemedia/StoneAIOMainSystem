# Unified Slice G — Phase 3 UX consistency + parked/dead honesty

Base: main `5f5d3f5`. Branch `agent/unified-slice-g`.
Roadmap: Wave A2 (parked-surface gating) + Wave B-5 (dead-code removal,
partial) + empty-state / nav consistency. Locked: no redesign,
full-bleed + Graphite/Inbox themes, Contacts toolbar and sidebar layout
unchanged, Lead Capture Kit unaffected, landing/funnel data preserved.

## Goal

1. Parked landing-page/funnel surfaces stop being URL-reachable by
   default, using the existing parked patterns (backend 410 like
   SMS/Outlook/Meta; frontend redirect like SDR/Leads/Reputation),
   behind an explicit opt-in flag so un-parking is one env change.
2. Delete only provably-unmounted dead mass named in the audit.
3. Every major module's empty state explains what belongs there and
   offers the next action (and distinguishes "none yet" from
   "no match for search/filters" where that distinction exists).
4. Nav consistency check against the current groups; fix only
   discoverability gaps that don't relocate valuable pages.

## Audit findings (verified in code at 5f5d3f5)

### Parked but reachable
- Frontend: `/p/:slug`, `/f/:slug/:step` (public),
  `/email-marketing/landing-pages[/:id]`, `/email-marketing/funnels[/:id]`
  (builders). Not in sidebar (correct) but routable.
- Backend: `/api/public/pages`, `/api/public/funnels`,
  `/api/landing-pages`, `/api/funnels` always mounted.
- NOT parked, must stay live: Lead Capture Kit — `POST/GET /f/:publicKey`
  (one segment; funnel step is two), `/api/capture`, booking `/book*`.
- One live consumer of the parked API: `AutomationCanvas` queries
  `landingPagesApi.list()` for a page-picker option. When parked the
  query must not fire (410 noise / broken picker); page options = [].

### Dead mass (grep-verified zero importers outside themselves)
- `api/routes/agent.routes.ts` — imported nowhere; its services
  (`api/services/agent/*`: metering, modes, memories, conversations,
  service) ARE live via `assistant.routes.ts` and stay.
- `src/pages/_archived/` — 27 files, imported nowhere, already in
  tsconfig `exclude`.
- `src/data/workflowNodes.ts` (advertises Slack/Stripe/Shopify/Twitter
  nodes) + its only importer `src/components/builder/NodeInspector.tsx`,
  itself imported nowhere. Live builder uses backend catalog +
  `components/builder/native/*`.
- `src/components/crm/ContactFilesTab.tsx` — unmounted fake upload
  (blob URLs, setTimeout, success toast); real `ContactDocumentsTab`
  shipped in Slice D.
- Out of scope (noted, not deleted): `AIBuilderChat`,
  `AgentConfigPanel`, `ExecutionLogsPanel` also appear unmounted;
  legacy Agent*/InboxCampaign/ContactSegment models (prod-data check
  owed, roadmap B-5 remainder).

### Empty states
Already explain + next action: Campaigns, Email Automations, Calendar
(agenda + day detail), Tasks, Companies, Opportunities (per-stage).
Gaps:
- Contacts: explains, no action button in the empty cell.
- Workflows: explains, no action; search-no-match not distinguished;
  dead "Filter" button (no handler) — friction.
- Documents: sidebar list bare "No documents found." (main canvas is
  fine); search-no-match not distinguished.
- Conversations (UnifiedInbox): explains, no next action.

### Nav
Groups: Workspace (Dashboard, CRM[Contacts/Opportunities/Companies/
Tasks/Smart Lists], Inbox, AI Agent?, Calendar, Email Marketing[...])
+ Automation (Workflows[Workflows/Tables/Releases]). Consistent with
spec groups; no relocations. One gap: `/crm/documents` is a real page
with no nav entry anywhere (only reachable by URL / global search).
Adding "Documents" to the existing CRM sub-menu is a consistency fix,
not a redesign or relocation.

## Build steps

1. Flags: `landingFunnels` in `infrastructure/config/features.ts`
   (`FEATURE_LANDING_FUNNELS`) + `src/config/features.ts`
   (`VITE_FEATURE_LANDING_FUNNELS`), default off — same shape as
   ads/sdr/leads.
2. Backend gate: `api/middleware/parked-gate.ts`
   `parkedGate(enabled, label)` → 410 `{error: '<label> is not
   available at launch.'}` when disabled, `next()` when enabled.
   Wire in `server.ts` before the four parked routers. Routers,
   services, models, and their unit tests stay (data + un-park path
   preserved; tests import routers directly).
3. Frontend gate: `src/App.tsx` — public `/p/:slug` + `/f/:slug/:step`
   redirect to `/` when parked; builder routes redirect to
   `/email-marketing`. Lazy imports stay (flag-on build works).
   `AutomationCanvas`: only query landing pages when flag on.
4. Delete the four dead items above; drop `_archived` from tsconfig
   exclude (path gone).
5. Empty states: Contacts (Add Contact + Import buttons in empty cell,
   clear-search when searching), Workflows (Create Workflow action +
   search distinction + remove dead Filter button), Documents sidebar
   (explain + New Document / clear search), Conversations (New email
   action). No toolbar/sidebar-layout changes.
6. Nav: add Documents to CRM sub-items.
7. Tests: `api/__tests__/unified-slice-g-parked-gate.test.ts` —
   gate 410s all methods on the four parked prefixes when off, passes
   through when on, capture-shaped route unaffected; source-level
   assertions that App.tsx redirects parked routes when flag off and
   dead files are gone / unreferenced. Empty-state copy pinned where
   cheap (source assertions, following existing layout-test style).
8. Docs: Software Map §12.67; roadmap A2 + B-5 status; audit §4.9/§4.10
   + matrix parked row updated to gated/deleted reality.

## Acceptance criteria

- Default env: parked APIs 410, parked UI routes redirect, capture
  form + booking + Lead Capture Kit untouched, no data deleted.
- Flag on (`FEATURE_LANDING_FUNNELS=true` +
  `VITE_FEATURE_LANDING_FUNNELS=true`): previous behaviour restored.
- Deleted files have zero references (grep) and suite stays green.
- Empty states above show explanation + working next action.
- Typecheck + build pass; screenshots of empty states + parked
  redirect from the running dev build (Inbox Dark default).

## Out of scope

Un-parking decision itself (Jack's call, roadmap Wave D), model
deletions, other unmounted builder panels, www DNS (A4/B2), redesign.
