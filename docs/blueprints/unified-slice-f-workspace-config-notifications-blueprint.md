# Unified Slice F Blueprint — workspace config single source + notification producers

Base: main `5f5d3f5`. Branch `agent/unified-slice-f`.

## Goal
One canonical workspace-config read model (business name/type, timezone,
hours, currency, sender, branding/contact) with documented precedence, an
API + Settings UI editing canonical fields without breaking existing saves,
consumers (Today, calendar/metrics, booking, email send window) migrated to
it; and every intended in-app notification producer implemented on the
existing Notification table + SSE, workspace-scoped, deduped, deep-linked,
with preference toggles and a panel that actually reads the API.

## Where it fits (probe findings)
- Config lives in 3 rows: `Workspace` (name, businessType), `BusinessProfile`
  (email profile: businessName, businessType free-text, senderName,
  replyToEmail, timezone, website, phone, address), `CrmSettings` (crmName,
  defaultCurrency, adminEmail — saved, read by nobody; UI removed in Phase 2
  Slice 5). Booking tz/hours live per `CaptureSource` (default booking
  source). Name/type duplicated across Workspace/BusinessProfile; timezone
  only on the email profile, so Today/calendar use browser tz
  (`TodayQueue.tsx` sends `?tz=`; `getTodayQueue`/`getBusinessMetrics` use
  it, else server-local).
- Notifications: read side exists (list/unread/read/SSE/preferences,
  TopBar badge from API) but `NotificationPanel` reads **localStorage**
  (`saio_notifications`), never the API — producers' rows are invisible in
  the panel. Producers today: capture new lead, ad lead, A/B test,
  reaction engine, automation INTERNAL_NOTIFICATION step, workflow node.
  Missing: inbox reply, task due/overdue, appointment booked/cancelled,
  automation failed, beta expiry, billing problem, feedback. Only
  preference key: `new_contact`. No dedupe column; SSE broadcast exists
  (`broadcastSSE`, workspace-scoped) but producers never call it.

## Design
### Config service `api/services/workspace-config.service.ts`
Canonical home for timezone/hours = new nullable `Workspace.timezone` /
`Workspace.businessHoursJson` (idempotent migration) so config works before
an email profile exists. Read precedence (first non-empty wins, `sources`
map reports provenance per field):
- businessName: BusinessProfile.businessName → Workspace.name → CrmSettings.crmName
- businessType: Workspace.businessType (validated) → BusinessProfile.businessType
- timezone: Workspace.timezone → BusinessProfile.timezone → default booking
  source timezone → null (consumers fall back: viewer tz, then defaults)
- hours: Workspace.businessHoursJson → default booking source hoursJson → Mon–Fri 9–17
- currency: CrmSettings.defaultCurrency → USD
- senderName: BusinessProfile.senderName → businessName
- replyToEmail: BusinessProfile.replyToEmail → CrmSettings.adminEmail
- branding/contact: websiteUrl/phone/physicalAddress/serviceArea from
  profile; logoUrl null (no logo storage — honest, unchanged)
Writes (`updateWorkspaceConfig`) go to owning rows and mirror so existing
surfaces stay in sync: name → Workspace.name + profile.businessName (if
profile exists); timezone → Workspace.timezone + profile.timezone (if
exists) + default booking source timezone (if exists); hours →
Workspace.businessHoursJson + default booking source hoursJson (if exists);
currency → CrmSettings upsert; sender/reply-to/website/phone → profile only
(400 honest error if no profile yet — never fabricate a half profile).
Reverse mirrors: `PUT /settings/workspace` name and BusinessProfile upsert
(name/timezone) also update the canonical Workspace fields, so no save path
can re-split the truth. Existing endpoints/shapes unchanged.
API: `GET/PUT /api/settings/config` (PUT admin/owner, same guard as
workspace PUT). Validation: IANA tz, currency code shape, hours shape,
businessType enum, email shape.

### Consumers migrated
- Today (`getTodayQueue`) + metrics/calendar counts (`getBusinessMetrics`):
  configured timezone wins over `?tz=` viewer tz; viewer tz is fallback when
  unconfigured; response carries `timezone` + `timezoneSource`.
- Calendar UI: appointment times render in configured timezone when set.
- Booking: public page title/confirmation/ICS name from canonical
  businessName; slot config with no source uses canonical tz/hours instead
  of hardcoded America/Los_Angeles 9–5. Per-source config remains a
  legitimate per-link override.
- Email: send-window timezone = snapshot tz → canonical config tz → UTC
  (snapshot stays authoritative for in-flight drafts, spec §4).

### Notifications `api/services/notifications/producers.service.ts`
`notify(workspaceId, {key?, type, title, body, link, dedupeKey?,
dedupeWindowMs?})`: preference check → dedupe (same workspace+dedupeKey
inside window; new nullable `Notification.dedupeKey` + index) → create →
SSE `notification` broadcast (workspace-scoped). Never throws into callers.
Preference keys: new_contact (existing), inbox_reply, task_due,
appointment, automation_failed, beta_expiry, billing, feedback — all
default on; Settings toggles for each (only real producers, per fix 11).
Producers (deep links in parentheses):
1. new lead/capture — existing capture + ad-lead, rerouted through notify()
   (contact / ads campaign).
2. inbox reply — Gmail poller + Outlook webhook inbound (`/conversations/:id`),
   deduped per conversation per 15 min so a burst is one bell.
3. task due/overdue — hourly sweep in server.ts (open, due ≤ end of today
   in workspace tz; dedupe per task 20h) (`/crm/tasks` — verify route).
4. appointment booked/cancelled — createAppointment, public booking,
   updateAppointment→cancelled (`/business/calendar`).
5. automation failed — runner failure path (`/email-marketing/automations`),
   dedupe per enrollment+error 6h.
6. beta expiry — sweep alongside grant expiry cron: active grant ≤9 days
   left + recently expired (dedupe 20h) (`/settings?tab=billing`).
7. billing problem — invoice.payment_failed, subscription
   past_due/unpaid/canceled transitions (`/settings?tab=billing`).
8. feedback received — POST /feedback (`/settings?tab=feedback`).
Existing A/B-test/reaction/internal-step/workflow-node creates rerouted
through notify() for SSE (no preference gate — user-configured/system).
Panel rewired to `GET /api/notifications` + read/read-all endpoints,
deep-link navigation, unread state; localStorage path deleted.

## Build steps
1. Schema + idempotent migration (Workspace.timezone/businessHoursJson,
   Notification.dedupeKey+index); apply to dev DB via psql; prisma generate.
2. Config service + API + reverse mirrors.
3. Consumer migration (Today/metrics, calendar UI, booking, email).
4. Settings General "Business" card + notification toggles.
5. Producers service + preference keys + all producer hook-ins + sweeps/crons.
6. NotificationPanel API rewire.
7. Tests, screenshots (Graphite), typecheck/build, Map §12.67 + roadmap
   B-2 + matrix NTF updates. Commit + push branch only.

## Acceptance criteria
- Config GET returns canonical values + sources for mixed-source rows;
  PUT round-trips and mirrors; invalid tz/currency/hours/type → 400;
  cross-workspace never leaks (workspaceId from session only).
- Today with configured tz ≠ viewer tz uses configured tz (proven by test
  with a task/appointment near midnight boundary).
- Each producer creates exactly one deduped, workspace-scoped notification
  with a working deep link; preference off → none; SSE broadcast scoped.
- Panel shows API rows, mark-read persists, click deep-links.
- Existing saves unchanged: workspace PUT, CRM settings PUT, business
  profile upsert, capture-kit booking tz/hours edit.
- Full suite green (or pre-existing failures named), typecheck + build pass.

## Out of scope
One conversation store (C1), logo storage, per-user (vs per-workspace)
notification preferences, email/push notification channels, CrmSettings
field retirement (crmName/adminEmail remain fallbacks), merging to main.
