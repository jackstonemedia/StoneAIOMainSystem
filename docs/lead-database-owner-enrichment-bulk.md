# Lead Database — Owner Enrichment REDESIGN (bulk-first, zero-approval, zero-spend)

Status: design + measured local coverage + offline code/tests. **$0 spent, zero
approval prompts generated, nothing downloaded, no accounts/keys/paid
providers, no production/merge.** Branch `agent/lead-database-mvp`.
Code: `scripts/lead-database/lead_db/owner_bulk.py` (imports **no network
stack**; a test asserts it) + `scripts/lead-database/tests/test_owner_bulk.py`
(17/17 pass, fixtures only).

## Why this replaces the crawl design

Live per-website crawling generated ≥30 per-site approval prompts for Jack.
That is **permanently banned**. The earlier swarm-crawl design
(`docs/lead-database-enrichment.md`, `api/services/lead-enrichment/`, and the
untracked `scripts/lead-database/lead_db/enrich.py` + `test_enrichment.py`
found in the worktree) must **not be run** — recommend deleting `enrich.py`
or quarantining it behind a hard `LIVE_CRAWL_BANNED` guard. This redesign
gets owner contacts only from: data already on disk, single bulk files from
allowlisted publishers, offline inference (labeled), Stone's own claimed/
outcome graph, and — only after Jack's exact approval later — a paid
waterfall on unlock (currently mocked/blocked, kill switch on, cap $0).

## Answer first: how many owner contacts at start?

Denominators (measured, local index `lead.db`, read-only 2026-12-29):
20,093,995 businesses; 17,207,456 showable; 670,857 home-services (HS);
**551,955 showable HS** (the sellable HS denominator below).

### Measured today (L0, already in Overture — zero new fetch)

| Contact | Showable HS (551,955) | % | All showable (17,207,456) |
|---|---:|---:|---:|
| Phone | 516,751 | 93.6% | 85.11% of all 20.09M (quality report) |
| Website (form upper bound; no form field exists) | 384,394 | 69.6% | 68.32% of all |
| Any published email | 138,939 | 25.2% | 29.98% of all |
| — generic mailbox (info/estimates/…) | 29,991 classified (26,567 by stored flag) | 5.4% | generic = 19.77% of emails (all) |
| — personal-like, freemail (gmail etc.) | 70,327 | 12.7% | freemail = 45.69% of emails (all) |
| — personal-like, own domain | 22,003 | 4.0% | — |
| — personal-like, other domain | 16,618 | 3.0% | — |
| **Personal-like email total** | **108,948** | **19.7%** | — |
| Email **or** phone | 517,017 | 93.7% | — |
| No email/phone/website | 18,807 | 3.4% | — |
| Owner **name** | **0** (no owner field in Overture) | 0% | 0 |
| Contact **form** | **0 measured** (not in data; website 384,394 is the ceiling) | — | 0 measured |
| No email but has domain (inference-eligible pool) | 276,311 | 50.1% | — |

"Personal-like" = local-part is not a known generic mailbox. It does **not**
prove the mailbox is the owner's. Local-part shapes (HS emails): single
token dominates (79,612), `first.last` is rare (6,211; 1.8% own-domain) —
small-business email patterns are weak priors, which caps L3 confidence.
Per-trade HS email ranges 20.1% (cleaning) to 50.4% (landscaping); phone
93–99% per trade. Full per-trade table in the evidence file.

### Estimated at start after L1 bulk ingest (UNVERIFIED — nothing downloaded)

Match-rate method (to be replaced by measured rates after first ingest):
`in-state showable businesses (measured) × entity-match rate (assumed) ×
officer/qualifier-present rate (assumed)`, deduped by `gers_id` across
sources (a business counts once; claims stack in the graph, §L4).

| Source (single bulk file) | HS in-scope (measured) | Assumed match × named | Owner/qualifier names (est.) |
|---|---:|---:|---:|
| FL Sunbiz + CT principals + IL managers (officers) | 75,375 (13.7% HS) | 40–65% × 70–90% | **21,100–44,100** |
| FL DBPR + AZ ROC + TX TDLR license boards (qualifier/licensee) | 110,167 in FL/AZ/TX; 81,342 in licensed trades | 35–60% × ~90% | 25,600–43,900 gross; **~14,000–31,000 incremental** after FL-registry overlap |
| **L1 unique HS businesses with an owner/qualifier name** | | | **~35,000–65,000 (6–12% of showable HS), mid ≈50k** |
| Later: PA + NY (chairman only) + OR registries | +54,944 HS in-state | 20–40% combined | +11,000–22,000 |
| L1 email / phone added | registries carry ~no email; DBPR some | — | email +0–5,000; phone mostly duplicates L0 |
| L3 inferred owner email (name × domain × no personal email) | from L1 names | 69.6% domain × ~80% no personal email | **~15,000–40,000 candidates labeled `inferred`**; correctness unknown (guess 30–50%, unverified) |
| L2 Common Crawl | 384,394 HS websites | — | **0 at start — blocked pending counsel** (below) |
| L4 claimed-owner graph | — | — | 0 at start; grows with Stone users |
| L5 paid waterfall | — | — | 0 — blocked, $0 |

All-business scale (same assumptions, unverified): FL+CT+IL registries cover
2,150,856 showable businesses in-state → **~600k–1.26M owner/officer names**
across all verticals; with license boards ~0.65–1.35M unique (4–8% of
showable). NPPES/FMCSA/SAM add healthcare/trucking/govcon verticals later,
~0 home-services value.

### Total unique HS businesses with an "owner contact" at start

By definition tier (do not blur these in product copy):
- **Any business contact (email or phone): 517,017 / 551,955 = 93.7%** — measured.
- **Personal-like email: 108,948 = 19.7%** — measured, owner unproven.
- **Named owner/qualifier: ~35k–65k = 6–12%** — estimated, unverified.
- **Named owner + phone: ~33k–61k** (93.6% phone overlap assumed) — estimated.
- **Named owner + personal-like email: ~7k–13k** — estimated; plus ~15k–40k
  inferred-email candidates that must be labeled as guesses.
- **Contact form: 0 known** (website ceiling 384,394).

Honest Apollo comparison: at start Stone is **business-contact strong,
owner-name thin**. Apollo/Hunter sell verified person-level contacts; we
cannot claim parity until the 200-business benchmark measures owner-name +
owner-email hit rates. The bulk plan's edge is cost ($0), scale of business
coverage, and the L4 graph compounding — not day-one owner depth.

## Architecture by layer

**L0 — Published contacts already owned.** Overture places (CDLA-Permissive-
2.0/Apache-2.0, attribution; commercial use permitted). Classify every email
generic vs personal-like (`classify_email`), keep provenance, suppress
opt-outs. Already loaded; zero fetch, zero prompts.

**L1 — Bulk public files (the owner-name engine).** One download per source
per refresh from an allowlisted publisher; ingest offline; match to
`gers_id` by normalized legal/DBA name + city/ZIP (+ phone/address where
present); every match becomes a claim with source, record id, observed-at,
confidence. Registry in code (`BULK_SOURCES`, `assert_bulk_only` fails
closed on anything not bulk). Inventory (docs/search only, 2026-12-29;
sizes unverified, nothing downloaded):

- **Build first:** FL Sunbiz (free public SFTP, quarterly ~1.8GB/~13M records
  + daily; up to 6 officers/managers — best state file), CT principals,
  IL managers/agents (statutory daily files), FL DBPR construction
  (~47MB/~280k, weekly, licensee+DBA, some email/phone), AZ ROC posting list
  (~58.8k contractors, daily CSV, qualifying party), TX TDLR (daily, ~1.01M
  all-license rows). Qualifier ≠ owner — label role honestly.
- **Later:** PA/NY/OR registries (thin officers), NPPES (monthly ~1.1GB zip,
  ~9.95M rows, authorized-official name/title/phone, **no email** —
  healthcare only), FMCSA census (daily, ~4.54M rows, officer names + email
  + phone — trucking/moving only), SAM public extract (monthly ~149MB, POC
  name/title/phone/email — but download needs a SAM.gov account + API key,
  so blocked under no-accounts until Jack approves; govcon only).
- **Blocked:** CA CSLB bulk ($245/order **and** "NO BUSINESS PERSONNEL NAMES
  OR EMAIL ADDRESSES ARE PROVIDED" — paid and useless for owners), CA
  bizfile bulk / DE (paid), CO/TX-franchise (bulk but no officers — entity
  match only). City permit Socrata feeds: contractor-name/activity signal
  only, per-city terms (some forbid commercial use of individual lists),
  never harvest homeowner names — counsel/terms review per city first.
- Only ~10 states publish free full bulk registries and ~22/51 give officers
  at scale (third-party audit, unverified) — hence 6–12% HS owner-name
  coverage at start, not 80%. Closing the gap is L4 + (approved) L5, or
  per-state public-records requests (slow, some paid — Jack approval each).

**L2 — Common Crawl offline extraction: BLOCKED pending counsel.** Design
only: columnar URL index (Parquet, ~0.21TiB/crawl) → filter to our 320,331
HS domains (measured distinct) → range-read only matching WAT/WET records
from S3 (no live site contact, no prompts) → deterministic email/owner-title
extraction with provenance. **Terms problem:** Common Crawl ToU §2(l)
prohibits "collecting or harvesting any personally identifiable information
or personal information for use separately from the Crawled Content";
rights in pages stay with site owners; CC recommends counsel before
commercial use. Extracting owner emails into our database is exactly what
§2(l) appears to bar. **Do not build until counsel clears it in writing.**
Speculative upside if cleared (unverified): +40k–90k HS emails, +10k–20k
owner names. Zero at start.

**L3 — Pattern inference + offline verification (labeled `inferred`).**
Input: L1/L4 owner name + business domain. Ranked templates with priors,
re-ranked by the domain's own published-email shapes (pattern evidence;
measured transfer pool: 12,182 no-email HS businesses sit on a domain that
already publishes a personal-like own-domain email — mostly chains).
Offline verification only: syntax, domain match, pattern evidence,
published-corpus collision (a candidate already published is published,
never relabeled). **No DNS/SMTP probing** (live probing = banned pattern,
and catch-all domains make it unreliable anyway). Confidence capped 0.85,
UI must say "guessed from name + domain — not verified." Never send to an
inferred address without the workspace user's explicit per-send approval.

**L4 — Claimed-owner / outcome graph (the compounding asset).** DDL +
resolution logic in code: `owner_claims` (every source's assertion, role,
label, provenance, confidence, status), `owner_outcomes` (confirmed owner /
wrong person / bounced / replied / booked / opted out / corrected, per
workspace), `owner_suppressions` (hashed, global + workspace). Resolution:
trust × confidence (Stone user claim 1.0 > outcome 0.95 > registry officer
0.80 > license qualifier 0.70 > Overture 0.50 > inference 0.25);
suppressed/disputed never win. When a Stone user claims/corrects an owner
or an outreach outcome lands, that beats every bulk file — this is how
coverage and accuracy grow past Apollo in our verticals without buying
data. Privacy: workspace-private corrections stay private unless the user
opts to share the *business-level* fact; opt-outs suppress globally.

**L5 — Paid waterfall on unlock only.** Mocked/blocked in code
(`PaidWaterfallGate`: kill switch on, cap $0, no provider wired — mirrors
`provider-gate.ts`). Later, only with Jack's exact approval of provider +
amount + signed terms permitting supply to Stone customers: unlock-time
waterfall (e.g. Icypeas/Findymail-class), per-workspace containment unless
terms allow pooling, reserve/commit/release spend guard, suppression
re-check. No upfront paid fill at any price until terms verified.

## Build sequence (each step $0, zero prompts, flag-off)

1. L0 classification backfill on local index + UI labels (generic /
   personal-like / inferred) — measured numbers above become product truth.
2. L1 ingest framework (allowlisted bulk fetch = one file per source,
   checksum + snapshot, offline parse/match/claim-write) + FL Sunbiz first
   (biggest officer yield), then CT/IL, then FL DBPR/AZ ROC/TX TDLR.
   **First bulk download of each source is a single explicit step for Jack
   to approve once** (not per-site prompts); measure real match rates and
   replace every estimate in this doc.
3. L4 claim graph tables + claim/correct/outcome capture in Lead Finder.
4. L3 inference behind labels, only where an L1/L4 name + domain exist.
5. Benchmark: re-run 200-business scorecard for owner-name/email hit rate
   vs Apollo/Hunter before any parity claim or paid spend.
6. Counsel packet: Common Crawl §2(l), permit-feed terms, registry
   redistribution terms, inferred-email sending policy. L2/permit ingest
   only on written clearance.
7. L5 only on Jack's exact approval (provider, amount, terms).

## Risks / honest limits

- Owner-name coverage at start is ~6–12% of HS (est.), not Apollo-class.
  Anyone claiming otherwise is guessing.
- Officer/qualifier/POC ≠ owner; roles are labeled, never upgraded silently.
- Registry data is stale by filing cycle (annual reports); outcomes (L4)
  are the freshness mechanism.
- Sole proprietors (much of home services) often have no registry record;
  their personal-like freemail (70,327 measured) is the contact, name unknown.
- All L1+ numbers are unverified estimates until first ingest measures
  match rates. L0 numbers are exact counts from the local index.
