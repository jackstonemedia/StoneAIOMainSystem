# Lead Finder — Stream 3 UI ↔ Stream 2 API alignment

Updated 2026-12-29 after Stream 2's routes landed in this worktree
(`api/routes/lead-database.routes.ts`). `api.ts` is aligned to them;
remaining gaps are handled honestly in the UI, listed below.

## What the UI calls (base `/api/lead-database`, per mount note)

| UI action | Call | Notes |
|---|---|---|
| Search | `GET /search?trade&city&state&zip&limit=25&offset` | `results[]` = previewBusiness rows; mapped in `normalizeSummary` |
| Credits | `GET /credits` | `{ balance, ledger }`; no reset date / mobile subcap yet |
| Unlock | `POST /unlocks { businessId, kind, idempotencyKey }` | kind email\|mobile; `{ unlock, snapshot, charged, replayed }` |
| Save | `POST /unlocks/:id/save {}` | `{ unlock, contact, company, created }`; no deal creation yet |
| Suppress | `POST /suppression { kind: "business", value: businessId }` | workspace-scoped |
| Errors | `{ error, code }` | 410 `LEAD_DATABASE_DISABLED` ⇒ UI "not available yet" blocked state |

## Gaps Stream 2 / integration should close (UI workarounds in place)

1. **Mount + flags**: router not yet mounted in `server.ts` (integration
   stream). Server flag `LEAD_DATABASE_ENABLED`, UI flag
   `VITE_FEATURE_LEAD_FINDER` — both must be on.
2. **No preview endpoint**: UI synthesizes preview from the search row.
   Owner name, route method, and verification are withheld pre-unlock,
   so the drawer says "shown after unlock" instead of guessing. A real
   `GET /businesses/:id/preview` with provenance would fix this.
3. **No quote endpoint**: UI quote mirrors `UNLOCK_CREDIT_COST`
   (email 1, mobile 8 total) + live balance. Server charge is
   authoritative; if costs change server-side, update `UNLOCK_COST`
   in `api.ts` or add `POST /unlocks/quote`.
4. **No report endpoint**: Wrong info / Closed / Opted out buttons
   return an honest "not available yet" error in real mode (demo mode
   accepts). Add `POST /businesses/:id/report` or remove buttons.
5. **Radius**: API requires lat/lng (`RADIUS_NEEDS_CENTER`); UI radius
   select is not sent until geocoding exists. Demo mode filters by it.
6. **Filters**: `hasWebsite/hasEmail/ownerIdentified` not in the search
   query yet; UI filters the returned page only (total is pre-filter).
7. **Search row lacks** `alreadyInCrm/crmContactId/unlockId/savedToCrm`:
   UI shows Unlocked from `unlockedEmail/Mobile`, replays unlock
   (0 charge) to get the unlock id before save, and cannot show
   Already-in-CRM / Saved state from search yet.
8. **Save createDeal**: not supported; checkbox renders in demo only.
9. **Route**: UI at `/lead-finder`, not blueprint's `/crm/lead-finder`,
   because `CrmLayout`'s migrated-route set is outside Stream 3
   ownership and would double the header. Move later = add
   `'/crm/lead-finder'` to that set + change path in App.tsx/Sidebar.tsx.
10. **Demo data**: `VITE_LEAD_FINDER_DEMO_DATA=true` (dev builds only)
    swaps in fictional data with a permanent banner. Production builds
    can never reach it.

## Flags

- `VITE_FEATURE_LEAD_FINDER=true` → route + CRM sidebar item (default
  off, feature invisible). Never reuse `VITE_FEATURE_LEADS` (parked
  Lead Studio). Flag lives in `featureFlag.ts` because Stream 3 owns
  only this folder + App/Sidebar wiring; fold into
  `src/config/features.ts` at graduation.
