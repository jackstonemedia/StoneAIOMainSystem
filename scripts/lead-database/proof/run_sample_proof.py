"""Sample-load proof on the Phase 0 CSV (4,686 rows). Local only, $0.

Measures: clean/dedupe/quality outcome, SQLite size + query speed,
zstd Parquet size (slim vs with-provenance) + DuckDB query speed, and
full-US size extrapolations. Binaries go to /tmp; only the JSON
report is kept in the repo.

Run with a Python that has the free duckdb package for parquet numbers:
  python3 -m venv /tmp/lead-db-venv && /tmp/lead-db-venv/bin/pip install duckdb
  /tmp/lead-db-venv/bin/python scripts/lead-database/proof/run_sample_proof.py \
      --input ~/workspace/launch/lead-database-phase0/data/sample-businesses.csv
Without duckdb, parquet sections report unavailable (honest, not faked).
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import sqlite3
import statistics
import sys
import time

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from lead_db.clean import clean_row
from lead_db.dedupe import dedupe
from lead_db.load_sqlite import (COLUMNS, ensure_schema, load_staging,
                                 search, swap_staging_to_live)
from lead_db.quality import quality_report
from lead_db.query import parquet_facets_sql, parquet_search_sql, write_parquet

RELEASE = "2026-12-16.0"
TRADES_FLOORS = {"phone": (90.0, 95.0), "website": (60.0, 70.0), "email": (10.0, 20.0)}


def timed(fn, repeats=21):
    samples = []
    result = None
    for _ in range(repeats):
        t0 = time.perf_counter()
        result = fn()
        samples.append((time.perf_counter() - t0) * 1000)
    return result, {"median_ms": round(statistics.median(samples), 3),
                    "min_ms": round(min(samples), 3), "repeats": repeats}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--workdir", default="/tmp/lead-db-proof")
    parser.add_argument("--report", default=os.path.join(
        os.path.dirname(__file__), "sample-proof.json"))
    args = parser.parse_args()
    os.makedirs(args.workdir, exist_ok=True)

    t0 = time.time()
    with open(args.input, newline="", encoding="utf-8") as fh:
        raw = list(csv.DictReader(fh))
    cleaned = [clean_row(r, RELEASE) for r in raw]
    deduped, dedupe_stats = dedupe(cleaned)
    report = quality_report(deduped, dedupe_stats,
                            coverage_floors=TRADES_FLOORS)
    clean_wall = round(time.time() - t0, 3)

    # --- SQLite ---
    db_path = os.path.join(args.workdir, "lead.db")
    if os.path.exists(db_path):
        os.remove(db_path)
    conn = sqlite3.connect(db_path)
    ensure_schema(conn)
    t0 = time.time()
    load_staging(conn, deduped)
    swap_staging_to_live(conn)
    sqlite_load_s = round(time.time() - t0, 3)
    _, q_trade_state = timed(lambda: search(conn, trade="painting", state="CA"))
    _, q_name = timed(lambda: search(conn, name_contains="painting"))
    facets, q_facets = timed(lambda: conn.execute(
        "SELECT trade, state, count(*) FROM lead_businesses_live "
        "WHERE showable=1 GROUP BY trade, state").fetchall())
    conn.close()
    sqlite_bytes = os.path.getsize(db_path)

    proof = {
        "release": RELEASE,
        "input": {"path": args.input, "rows": len(raw),
                  "csv_bytes": os.path.getsize(args.input)},
        "clean_dedupe_wall_s": clean_wall,
        "dedupe": dedupe_stats,
        "quality_verdict": report["verdict"],
        "metrics": report["metrics"],
        "gates": report["gates"],
        "sqlite": {
            "bytes": sqlite_bytes,
            "bytes_per_row": round(sqlite_bytes / len(deduped), 1),
            "load_swap_s": sqlite_load_s,
            "queries": {"trade_state": q_trade_state, "name_contains": q_name,
                        "facets": q_facets, "facet_groups": len(facets)},
        },
    }

    # --- Parquet via DuckDB (exact compressed size + query speed) ---
    try:
        import duckdb
        slim_cols = [c for c in COLUMNS if c != "sources"]
        slim = write_parquet(deduped, os.path.join(
            args.workdir, "businesses-slim.parquet"), columns=slim_cols)
        full = write_parquet(deduped, os.path.join(
            args.workdir, "businesses-full.parquet"))
        prov = write_parquet(
            deduped, os.path.join(args.workdir, "provenance.parquet"),
            columns=["gers_id", "dedupe_key", "sources", "release"])
        con = duckdb.connect()
        glob = slim["path"]
        _, pq_trade = timed(lambda: con.execute(parquet_search_sql(
            glob, trade="painting", state="CA")).fetchall())
        _, pq_name = timed(lambda: con.execute(parquet_search_sql(
            glob, name_contains="painting")).fetchall())
        _, pq_facets = timed(lambda: con.execute(
            parquet_facets_sql(glob)).fetchall())
        proof["parquet"] = {
            "duckdb_version": duckdb.__version__,
            "compression": "zstd",
            "slim_no_sources": slim, "full_with_sources": full,
            "provenance_only": prov,
            "queries": {"trade_state": pq_trade, "name_contains": pq_name,
                        "facets": pq_facets},
        }
        # --- Full-US extrapolation from measured bytes/row ---
        scales = {"all_us_raw_21.19m": 21_194_968,
                  "cleaned_usable_10.5m_est": 10_500_000,
                  "home_services_1.1m": 1_100_000,
                  "named_trades_200k_est": 200_000}
        proof["extrapolation"] = {
            name: {
                "rows": rows,
                "parquet_slim_gb": round(
                    slim["bytes_per_row"] * rows / 1e9, 2),
                "parquet_full_gb": round(
                    full["bytes_per_row"] * rows / 1e9, 2),
                "sqlite_gb": round(
                    proof["sqlite"]["bytes_per_row"] * rows / 1e9, 2),
            } for name, rows in scales.items()
        }
        proof["extrapolation_caveats"] = [
            "Sample is 5 trades x 3 metros: contact-field richness is "
            "above all-US average (phone 98.5% vs 85.9% third-party), so "
            "bytes/row likely overstates all-US slim size.",
            "Small-file parquet overhead inflates bytes/row vs 21M rows; "
            "dictionary encoding improves with scale. Treat as upper bound.",
            "SQLite bytes include 7 indexes + live table only (no prev). "
            "Monthly swap needs ~2x live size on disk.",
            "Query times are sample-scale (4.6k rows, warm cache, this VM). "
            "Full-US query speed is unverified until the real load; "
            "parquet row-group pruning + SQLite indexes are the design, "
            "not a measured guarantee.",
        ]
    except ImportError:
        proof["parquet"] = {"status": "unavailable: duckdb not installed "
                            "in this Python; rerun with the venv in the "
                            "module docstring"}

    with open(args.report, "w") as fh:
        json.dump(proof, fh, indent=1)
    print(json.dumps(proof, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
