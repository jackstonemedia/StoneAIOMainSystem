# Lead Finder — UI ↔ API contract

Updated 2026-12-29 (step 3): wired to the real isolated file database
locally. Flags OFF by default; nothing live, nothing merged, $0 spent.

## What the UI calls (base `/api/lead-database`)

| UI action | Call | Notes |
|---|---|---|
| Search | `GET /search?trade&city&state&zip&radiusMi&hasWebsite&hasEmail&ownerIdentified&limit=25&offset` | Real index rows; `total` is a real COUNT. Radius centers server-side on the index's own businesses in that city/ZIP (no geocoder). |
| Preview | `GET /businesses/:id/preview?name=<normalizedName>` | Masked; provenance/address/tier/release. Name hint required until the index build adds a `gers_id` index (unhinted lookup fails closed, never full-scans). |
| Quote | `POST /unlocks/quote { businessId, kind, normalizedName }` | Server-authoritative cost/balance; charges nothing. Route-less paid unlocks return `paidBlockedReason` (mocked/blocked, $0 rule) and the UI refuses. |
| Unlock | `POST /unlocks { businessId, kind, idempotencyKey, normalizedName }` | Published generic/unknown email unlocks as business email, never owner. Mobile only when a verified mobile exists (none in the real load yet). |
| Save | `POST /unlocks/:id/save {}` | Contact+company, deduped, workspace-scoped. No deal creation. |
| Credits | `GET /credits` | `{ balance, ledger }` |
| Suppress | `POST /suppression { kind: "business", value: businessId }` | Workspace-scoped |
| Errors | `{ error, code }` | 410 `LEAD_DATABASE_DISABLED` / 503 `LEAD_INDEX_UNAVAILABLE` ⇒ honest blocked state |

## Honesty rules in force

- Owner not identified yet in the real load: cards/detail say so.
  `ownerIdentified` filter returns an honest zero until enrichment.
- No owner email/mobile values pre-unlock; mainline masked, never
  relabeled mobile; generic/unknown published email = "Business email".
- Provenance per record: source(s), license, dataset release,
  confidence, quality tier.
- Trades offered = exactly the 12 trades the index carries.

## Remaining gaps

1. No report endpoint: Wrong info / Closed / Opted out return an
   honest unavailable error in real mode (demo mode accepts).
2. No `gers_id` index in the file yet (search-index stream): detail /
   quote / unlock need the normalized-name hint from the search row.
3. Name-contains search not offered (full scan ~3.2s until FTS lands).
4. City without state has no good index (state/city leading column);
   trade/ZIP/radius searches are fast, city-only can scan.
5. Route is `/lead-finder`, not `/crm/lead-finder` (CrmLayout set).
6. Full `server.ts` local run needs a Prisma client generated from
   this branch (engine download); local proof used
   `scripts/lead-database/local-dev-server.ts` (real service + real
   index, in-memory workspace state, localhost only).

## Flags (all OFF by default)

- `LEAD_DATABASE_ENABLED=true` + `LEAD_INDEX_SQLITE_PATH=<file>` (API)
- `VITE_FEATURE_LEAD_FINDER=true` (UI route + sidebar)
- Paid: `LEAD_DATABASE_PAID_PROVIDERS_ENABLED` unset + kill switch +
  `LEAD_DATABASE_GLOBAL_BUDGET_CAP_CENTS=0` ⇒ blocked. Mock is
  dev/test only, never production.
- Demo data: `VITE_LEAD_FINDER_DEMO_DATA=true` (dev builds only,
  fictional banner; production builds can never reach it).
