# Blueprint — Unified Phase 6: onboarding / templates / contextual guidance

Branch `agent/unified-phase6` off main `4b49a4e`. Gaps only; nothing below
redoes shipped work.

## Verified existing (do not rebuild)

- **First-win onboarding** (`src/pages/Onboarding.tsx`, 6 steps: basics →
  customers → Gmail connect/skip → recipe → Discord/feedback → done):
  owner-only server redirect, progress saved per step, honest skip that
  keeps progress, failed save never marks complete. Recipe suggestion from
  business type/goal (`api/services/onboarding.service.ts`).
- **Canonical workspace config** (Slice F): `getWorkspaceConfig` /
  `GET|PUT /api/settings/config`, Settings → General business card
  (name/type/timezone/hours/currency/sender), honest no-logo placeholder
  (`logoUrl: null`, initial avatar; no logo storage exists).
- **Recipes** (`api/services/email-marketing/recipes.ts` + RecipesLibrary):
  preview renders with sample data and sends nothing, labeled test send,
  preflight (plan + mailbox), installed = normal editable Automation
  (`triggerConfig.recipeKey`), beta-onboarding recipe exists for dogfood.
- **Pipeline presets** (`PIPELINE_TEMPLATES`: sales/saas/consulting/
  realestate) installable from Pipeline Settings; stages editable after.
  Default pipeline auto-seeded; deleting a stage sticks.
- **Email starter templates** (TemplatesList): preview/edit modal, "Use"
  installs an editable workspace copy, no send on install.
- **Appointment types** = booking CaptureSources (title/description/
  durations/hours/timezone editable in Lead Capture kit); default booking
  link auto-provisioned.
- **Empty states** (Slice G): Contacts/Campaigns/Automations/Calendar
  explain + one next action. Discord invite is env config
  (`VITE_DISCORD_INVITE_URL`), never hardcoded; feedback API + Settings
  feedback tab exist.

## Gaps this slice fills

1. **Today checklist is answer-derived, not real state.** Choosing
   "later" for customers/Gmail/recipe ticks the box. No team, hours/tz,
   pipeline, or booking item; onboarding never asks timezone, so canonical
   config stays unset and Today/calendar fall back to browser tz.
2. **No guided setup checklist** covering business info/branding, team,
   hours/tz, import, Gmail, pipeline, booking, recipe, community with
   per-item skip/resume and real progress.
3. **Contextual guidance is one generic line** in CRM/campaigns/
   automation/calendar empty states — no prerequisite chain (e.g.
   campaigns need contacts + Gmail; automations should start from a
   recipe preview; calendar needs hours/booking link).
4. **Templates**: pipeline preset picker has no stage preview and a wrong
   stage count (sales labeled 6, has 4); no service-business pipeline
   presets; email starters are generic SaaS/emoji copy, none for service
   businesses; no appointment-type templates (booking link starts blank);
   capture-source create cannot set booking title/durations in one call.

## Build

- `api/services/setup-checklist.service.ts`: real-state checklist from
  canonical config + live counts (members/invites, contacts, Gmail
  connection, pipeline+stages, booking source with a title, active
  recipe automation, feedback). Branding is an honest `info` row (initial
  avatar, no logo storage) and never counted. Per-item skip persisted in
  onboarding progress answers (`checklistSkips`, allowlisted ids);
  progress = done / (counted − skipped). `GET /api/onboarding/checklist`,
  `POST /api/onboarding/checklist/skip` (owner-only write).
- `SetupChecklist` component reused on Today (replaces answer-derived
  checklist; stays until real setup is done/skipped, even after the
  onboarding flow completes), Settings → General (resumable any time),
  and onboarding final step (real summary, not answers).
- Onboarding step 1 gains timezone (browser-prefilled) written to
  canonical config; status payload carries configured timezone.
- `ContextualGuide` first-run strips in Contacts/Campaigns/Automations/
  Calendar empty states: prerequisite chain with deep links, dismissible
  per workspace, only when truly empty (not search/filter-empty).
- Templates: home-services + local-appointment pipeline presets with
  stage preview before install and corrected labels; five service-business
  email starters (plain, editable placeholders, install = editable copy,
  no send); appointment-type templates in Lead Capture kit (preview →
  add booking link with title/durations/hours/tz from canonical config,
  editable after, sends nothing); capture create accepts
  bookingTitle/bookingDescription/durations/hours.
- Dogfood/beta coherence: checklist community item (Discord when
  configured + in-app feedback), existing beta recipe/feedback unchanged.

## Build rules / acceptance

- Progress from real rows only; "later" answers never tick a box.
- Skip is per-item, reversible, owner-only; invitees never forced.
- Template install never sends email and never activates anything;
  installed copies are editable in their existing editors.
- No logo storage invented; branding row says so plainly.
- Workspace isolation on every new query; checklist reads scoped by
  `req.workspaceId`.
- Tests: checklist state transitions/skip/progress/branding, presets,
  capture create booking fields, onboarding timezone. Typecheck + build.
  Screenshots Graphite Silver + Inbox Dark (onboarding/settings).
- Software Map §12.72 + roadmap/matrix notes. Branch only, no merge.
