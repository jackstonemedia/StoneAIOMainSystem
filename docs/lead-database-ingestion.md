# Lead Database Ingestion — Isolated Local Architecture + Runbook

**Stream 1, 2026-12-29.** Code: `scripts/lead-database/` (branch
`agent/lead-database-mvp`). Inputs: Phase 0 results (Overture sample,
sizing, Blueprint) in `~/workspace/launch/lead-database-phase0/`.

## Governing rule (Jack, 2026-12-29)

**Separate storage for now, not connected to other stuff, zero risk of
money/upgrades.** Isolated local DuckDB/Parquet/SQLite files. No
Railway, no production DB, no card, no accounts. Fail closed, never
auto-upgrade, never spend. Anything hosted requires Jack's explicit
approval of the exact service and terms first.

## Architecture

```
Overture Places release (free public GeoParquet, monthly)
  │  download.py — resumable, .part + HTTP Range, size-verified, state file
  ▼
data/lead-db/release-<YYYY-MM-DD.N>/
  us-raw/            optional local snapshot of the 16 release files (13.04 GB)
  us-extract/        DuckDB US-only slim parquet shards, resumable per part
  businesses.parquet cleaned + deduped slim records, zstd (~88 B/row measured)
  provenance.parquet gers_id/dedupe_key -> sources + license + release
  lead.db            SQLite: lead_businesses_live / _prev / _staging + ingest runs
  quality-report.json
data/lead-db/current -> release-<...>   symlink flipped only after gates pass
```

Query layer, both local, no server:
- **DuckDB over Parquet** (`lead_db/query.py`) — scans/facets/search in
  place; row-group pruning on sorted shards at full scale.
- **SQLite indexed lookups** (`lead_db/load_sqlite.py:search`) —
  trade+state, state+city, geohash6, phone, domain, normalized name.

Design choices carried from Phase 0:
- **Store all ~21.2M US rows, flag quality, filter at search time**
  (`quality_tier` A/B/C + `showable`). Weak rows stay answerable
  ("why is this business missing?") instead of being deleted at ingest.
- **Monthly full reload + swap, not diff** (attribute churn is 60–90%
  in normalization months; diffing saves little, adds bug classes).
- **Location-aware dedupe**: never merge on phone/domain alone
  (franchise locations share both). Every fuzzy key needs geographic
  agreement. Keeper = highest confidence; missing fields filled from
  merged rows; merged GERS ids recorded.
- **Trade mapping with provenance**: `trade_source` is
  `taxonomy_primary | taxonomy_alternate | name_signal | excluded |
  unmapped`. Name-signal trades (generic `contractor` pool rescue —
  Phase 0 measured that pool at 1.7–2× the classified pool, alternates
  rescued 0) are inference and must be labeled as such in any UI.
  Retail/supply categories (`paint_store`, …) are stored, never rescued.
- **Candidate taxonomy names** for electrical/roofing/landscaping/
  cleaning were not observed in Phase 0; they are flagged
  `trade_candidate=1`, counted by a WARN gate, and must be confirmed
  with the category probe before trade counts are trusted.

## Measured sample proof (2026-12-29, this VM)

Phase 0 sample CSV: 4,686 rows, 1,408,309 bytes. Full report:
`scripts/lead-database/proof/sample-proof.json` (reproduce:
`proof/run_sample_proof.py`). DuckDB 2.0.1, zstd parquet.

| Measure | Result |
|---|---|
| Clean + dedupe wall time | 0.39 s |
| Dedupe | 4,686 → 4,598 rows; 88 merged (1.88%), 84 clusters, largest 4 |
| Showable (tier A/B) | 3,906 (85.0%); tiers A 2,587 / B 1,319 / C 692 |
| Coverage after clean | phone 98.5%, website 73.7%, email 25.3%, address 98.8% |
| Quality verdict (trades floors) | **pass** (all 10 gates) |
| Parquet slim (no sources) | 405,482 B = **88.2 B/row** |
| Parquet full (with sources/license) | 408,084 B = 88.8 B/row (sources compress to ~nothing) |
| Provenance-only parquet | 115,867 B = 25.2 B/row |
| SQLite (live + 7 indexes) | 2,674,688 B = 581.7 B/row; load+swap 0.08 s |
| SQLite query median (21 runs) | trade+state 0.16 ms, name-contains 1.8 ms, facets 0.45 ms |
| DuckDB parquet query median | trade+state 6.5 ms, name-contains 7.6 ms, facets 2.2 ms |

Query times are sample-scale (4.6k rows, warm cache) — they prove the
query layer works, **not** full-US latency. Full-US speed is
unverified until the real load; the design answer is parquet
row-group pruning (sort shards by state/trade) + SQLite indexes.

### Full-US size estimate (extrapolated from measured B/row)

| Scope | Rows | Parquet slim | SQLite |
|---|---:|---:|---:|
| All US raw | 21,194,968 | **~1.87 GB** | ~12.3 GB |
| Cleaned usable (est.) | ~10.5M | ~0.93 GB | ~6.1 GB |
| Home services | ~1.1M | ~0.10 GB | ~0.64 GB |
| Named trades (est.) | ~200k | ~0.02 GB | ~0.12 GB |

Caveats: the trades sample is contact-richer than all-US average
(phone 98.5% vs 85.9% third-party), and small-file parquet overhead
inflates B/row — treat 1.87 GB as an upper bound. Monthly swap needs
~2× live size on disk. This VM today: 144 GB free, 8 GB RAM, 4 cores —
the full local load fits on disk; dedupe must run partitioned by state
(`dedupe_partition_key`) to fit RAM.

**Headline: the entire US business index is a ~2 GB compressed file.**
That is why local-first works and hosted storage is not urgent.

## Quality gates (FAIL blocks swap)

Rows non-empty; name-missing ≤1%; invalid-state ≤10%; geo-outside-US
≤2%; permanently-closed ≤25%; confidence-missing ≤5%; coverage floors
(all-US: phone ≥50%, website ≥30%, email ≥5%; trades preset:
90/60/10 with WARN bands above); merged-duplicates ≤15%; vs previous
release: row-count delta >25% FAILs, >10% WARNs (Dec 2026's +12.7%
Foursquare filter change is exactly the WARN-to-explain case);
coverage delta >15 pts FAILs. Candidate-category rows always WARN.
Exit code 2 = gate FAIL, no swap performed, staging kept for forensics.

## Full-load runbook (exact, local, $0)

Prereqs: Python 3.12+, free DuckDB package in a venv, ~40 GB free disk
(raw snapshot 13 GB + extract + parquet + SQLite live/prev), no
accounts/keys/cards at any step.

```bash
cd scripts/lead-database
python3 -m venv .venv && .venv/bin/pip install duckdb   # free, local only
mkdir -p data/lead-db/release-2026-12-16.0

# 1. Plan (transfers nothing; verified live 2026-12-29:
#    16 files, 13,038,027,426 bytes)
.venv/bin/python -m lead_db plan-download --dest data/lead-db/overture

# 2. Download the release snapshot (resumable; rerun after any
#    interruption — completed files skip, partials Range-resume).
#    ~25 min @100 Mbps, ~2.5 min @gigabit (Phase 0 estimate).
.venv/bin/python -m lead_db download --dest data/lead-db/overture

# 3. VERIFY SCHEMA + TAXONOMY before trusting extraction (schema
#    changed Sep 2026; candidate trade categories are unverified):
.venv/bin/python -m lead_db extract-sql describe \
  --input 'data/lead-db/overture/2026-12-16.0/part-00000-*.parquet'
.venv/bin/python -m lead_db extract-sql probe \
  --input 'data/lead-db/overture/2026-12-16.0/*.parquet'
#    Run both in DuckDB; confirm addresses[].country exists and check
#    electrician/roofing/landscaping/cleaning category names + US counts.
#    Fix lead_db/categories.py if names differ. STOP if country is gone.

# 4. Extract US shards (resumable per input part; rerun skips done shards)
.venv/bin/python -m lead_db extract data/lead-db/overture/2026-12-16.0 \
  --output-dir data/lead-db/release-2026-12-16.0/us-extract

# 5. Clean + dedupe + quality-gate + load SQLite staging, swap on pass.
#    Sample-scale CSV path today; full-scale runs the same clean/dedupe
#    code partitioned by state over the extract shards (see Blockers).
.venv/bin/python -m lead_db load-csv <cleaned-input.csv> \
  --db data/lead-db/release-2026-12-16.0/lead.db \
  --previous-report data/lead-db/current/quality-report.json \
  --report data/lead-db/release-2026-12-16.0/quality-report.json
#    Exit 2 = gate FAIL: do not flip, investigate staging + report.

# 6. Flip current only after verdict pass/warn-explained, then smoke-test
ln -sfn release-2026-12-16.0 data/lead-db/current
.venv/bin/python -m lead_db search --db data/lead-db/current/lead.db \
  --trade painting --state CA --limit 5
```

### Name search index (sidecar, 2026-12-29)

`normalized_name LIKE '%term%'` is a full scan (SQLite median 78.0 s,
Parquet 3.2 s on the 20,093,995-row file). Fix: FTS5 trigram sidecar
`lead-name-index.db` next to `lead.db` (`lead_db/name_index.py`),
built read-only from `lead.db`, atomic tmp+rename, rollback = delete
the sidecar. Sidecar rowid = confidence rank; query = trigram-AND
candidates + exact LIKE post-filter, so semantics match the scan.
Measured: index 1,247,989,760 B, build 508.42 s, `painting` top-50
78,037.75 ms -> 18.60 ms median, top-50 identical. Rebuild after
every load/swap:

```bash
python3 -m lead_db build-name-index --db <release>/lead.db
python3 -m lead_db search --db <release>/lead.db --name painting
# search auto-uses the sidecar; --no-name-index forces the LIKE scan.
# Terms <3 chars fall back to the scan (trigram floor).
```

Evidence: `workspace/launch/lead-database-full/evidence-name-index-2026-12-29.md`.

Rollback: `lead_businesses_prev` holds the prior release inside the
same SQLite file (`load_sqlite.rollback()`); parquet releases are
immutable directories — repoint the `current` symlink back. Keep the
raw snapshot: old Overture releases leave the public bucket
(retention window unverified, ~60 days per secondary sources).

### Monthly refresh

Repeat steps 1–6 with the new release id. Compare quality report vs
previous (`--previous-report`): explain every WARN (filter changes
like Dec 2026 are expected), never swap on FAIL. Owner/enrichment
layers (other streams) key off GERS id + domain and survive the swap;
only new/changed-domain businesses need re-enrichment. Delete the
oldest raw snapshot only after the new release passes gates and one
rollback window has elapsed.

## Free-tier / hosted options — verified terms, fail-closed verdict

Checked 2026-12-29 against official pricing pages. **None is adopted;
local files are the architecture.** Account creation itself needs
Jack's approval.

| Option | Free allowance | Card? | At the cap | Verdict |
|---|---|---|---|---|
| **Local files (this design)** | Disk-bound; full US parquet ~1.9 GB | No | Disk full = writes fail, nothing bills | **Adopted. Only truly zero-risk option.** |
| Turso Free (hosted SQLite) | 5 GB, 500M row-reads/mo, 10M row-writes/mo | No | Databases blocked until next month — hard stop, no auto-upgrade | Fail-closed, but too small: full-US SQLite ~12.3 GB and a 21M-row load exceeds 10M writes/mo. Fits trades/home-services subset only. ([turso.tech/pricing](https://turso.tech/pricing?frequency=monthly)) |
| Neon Free (hosted Postgres) | 1 GB/project (20 GB account), 100 CU-hrs/project/mo | No | Compute suspends; storage-increasing ops fail | Fail-closed, far too small for the index. ([neon.com](https://neon.com/faqs/managed-postgres-databases-free-tier)) |
| MotherDuck Lite (hosted DuckDB) | 10 GB storage, 10 Pulse hrs/mo | No (some features card-gated) | Overage billing exists ($0.04/GB-mo, $0.60/CU-hr) if a card is attached; hard-cap behavior without card unverified; next tier $250/mo | **Rejected for now**: ambiguous fail-closed behavior + cliff pricing. ([motherduck.com/product/pricing](https://motherduck.com/product/pricing/)) |
| Cloudflare R2 | 10 GB-mo, 1M writes, 10M reads, free egress | **Yes — payment method required to enable** | **Auto-bills** past free tier, no hard cap | **Rejected**: violates no-card / never-auto-spend. ([developers.cloudflare.com/r2/pricing](https://developers.cloudflare.com/r2/pricing/)) |
| Railway / production DB | — | Yes | Usage-billed | **Rejected by Jack's rule** (separate storage, no production load). Phase 0 estimate was $75–200/mo — not incurred, not pursued. |

Rule for any future hosted move: no card on file, hard cap that
blocks rather than bills, Jack approves exact service + terms, and
the local files remain the source of truth that can re-seed it.

## Migration path to hosted Postgres (later, only on Jack's approval)

1. `schema_postgres.sql` in this directory is the target DDL (separate
   database, never the app OLTP): live/staging/prev tables, partial
   showable indexes, geohash/phone/domain/GERS indexes, optional
   `pg_trgm` fuzzy name index, ingest-runs audit table.
2. Load path: cleaned parquet → CSV/`COPY` into staging (or DuckDB
   `postgres` extension attach), same quality gates, same rename swap.
   Slim size estimate from Phase 0: 15–21 GB raw / 7–11 GB cleaned
   with indexes; provision 40–60 GB for swap headroom. Costs at that
   point are whatever Jack approves then — nothing here pre-commits.
3. The app would read via a new flagged API (`FEATURE_LEAD_FINDER`,
   per Blueprint) with masked previews; unlock/credit/suppression
   tables are other streams' scope, not ingestion's.
4. Exit path stays open: parquet + SQLite files re-seed any host;
   no provider lock-in is created by this design.

## License / provenance

Overture Places: CDLA-Permissive-2.0 (most sources), Apache-2.0
(Foursquare), CC0-1.0 (AllThePlaces); no OSM share-alike. Per-record
`sources` (dataset/provider/license) is preserved through extract →
clean → parquet/SQLite. Exact attribution text for a shipped product
is **unverified** — counsel/docs check owed before launch.

## Blockers / unverified (honest list)

- **Full-US load DONE 2026-12-29** via `lead_db/full_load.py`
  (clean/build/sqlite/bench stages, resumable): 21,194,888 US rows
  extracted remotely with bbox row-group pruning → 20,093,995 saved,
  17,207,456 showable, quality verdict warn (merged 5.19% only).
  Evidence: `workspace/launch/lead-database-full/evidence-full-load-2026-12-29.md`.
  Dedupe must stay state-partitioned (full involved set OOM-killed
  this VM once); DuckDB executemany must stay CSV-staged.
- **`addresses[].country` field** verified in release 2026-12-16.0
  schema 2026-12-29. Region fallback (`US-%`) remains in the SQL.
- **Candidate taxonomy names**: electrician, roofing, landscaping,
  cleaning_service verified in US rows 2026-12-29; electrical_contractor,
  roofing_contractor, landscape_contractor, house_cleaning not observed,
  remain flagged candidate (0 rows mapped via them in full load).
- **Attribution text** for CDLA/Apache sources unverified (above).
- **Release retention window** on the public bucket unverified —
  hence the local snapshot.
- Sample CSV has no GERS id / operating_status / alternates, so
  closed-filtering and alternate-rescue are unit-tested but not
  sample-measured; both arrive with the real extract.
- No Postgres on this VM; SQLite is the local proof. Postgres DDL is
  paper until a hosted move is approved.
