# Lead Database Ingestion (Stream 1)

Isolated, local-only ingestion for the Stone AIO lead index. **Separate
storage, not connected to the Stone app, Railway, or any production
database. Zero spending, zero accounts, zero keys, zero paid APIs.**
Local files cannot auto-upgrade or bill anyone — fail-closed by design
(Jack, 2026-12-29).

Full design + runbook: [`docs/lead-database-ingestion.md`](../../docs/lead-database-ingestion.md)

## Layout

```
lead_db/
  categories.py   Overture taxonomy -> Stone trade map (+ name rescue)
  clean.py        phone/website/email/state/zip/name/geohash/quality tier
  dedupe.py       location-aware dedupe (chains never merge on phone alone)
  quality.py      quality gates: FAIL blocks the swap, WARN must be eyeballed
  download.py     resumable release download (.part + Range + state file)
  extract.py      DuckDB US extraction, resumable per input part
  query.py        DuckDB-over-Parquet query layer + parquet writer
  load_sqlite.py  SQLite staging -> live swap, prev kept for rollback
  cli.py          python3 -m lead_db <command>
tests/test_ingestion.py   27 stdlib unit tests
proof/run_sample_proof.py measured sample proof -> proof/sample-proof.json
schema_postgres.sql       FUTURE hosted migration target (not applied)
```

Core pipeline is stdlib-only. DuckDB (free, no account) is needed only
for parquet extraction/query; it is imported lazily with an honest
error if missing.

## Quickstart (sample, $0)

```bash
cd scripts/lead-database
python3 -m unittest discover -s tests -v
python3 -m lead_db plan-download            # list release, transfer nothing
python3 -m lead_db load-csv <sample.csv> --db /tmp/lead.db --trades-floors
python3 -m lead_db search --db /tmp/lead.db --trade painting --state CA
```

Data files (`data/`, `*.db`, `*.parquet`) are gitignored — the index
lives on disk, never in the repo.
