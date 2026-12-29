"""Isolated local query layer over compressed Parquet / DuckDB files.

Architecture (Jack, 2026-12-29): SEPARATE storage, not connected to
the Stone app, Railway, or any production DB. The lead index is plain
files on disk:

  data/lead-db/
    release-2026-12-16.0/
      us-raw/            downloaded Overture snapshot (optional, 13 GB)
      us-extract/        US-only slim parquet shards (DuckDB output)
      businesses.parquet cleaned+deduped slim search records (zstd)
      provenance.parquet gers_id -> sources/license/release
      lead.db            SQLite live/prev tables (point lookups, app-shaped)
      quality-report.json
    current -> release-2026-12-16.0   (symlink flipped after gates pass)

Fail-closed money rule: local files cost $0 and cannot auto-upgrade.
No code path in this package creates an account, attaches a card, or
calls a paid API. Hosted options are documented in
docs/lead-database-ingestion.md and require Jack's explicit approval.

DuckDB queries parquet in place (no server, no import step); SQLite
serves indexed point lookups. Both read the same cleaned records.
"""
from __future__ import annotations

import os

_SEARCH_COLUMNS = ("name, trade, trade_source, city, state, zip5, phone, "
                   "website, email, confidence, quality_tier")


def _quote(path: str) -> str:
    return "'" + path.replace("'", "''") + "'"


def parquet_search_sql(parquet_glob: str, trade: str | None = None,
                       state: str | None = None, city: str | None = None,
                       name_contains: str | None = None,
                       geohash_prefix: str | None = None,
                       showable_only: bool = True, limit: int = 50) -> str:
    """Parameterized-shape search SQL over cleaned parquet.

    Values are escaped literals (DuckDB local file, single operator);
    the future API layer must bind parameters instead.
    """
    def lit(value: str) -> str:
        return "'" + value.replace("'", "''") + "'"

    clauses = []
    if showable_only:
        clauses.append("showable = 1")
    if trade:
        clauses.append(f"trade = {lit(trade)}")
    if state:
        clauses.append(f"state = {lit(state.upper())}")
    if city:
        clauses.append(f"lower(city) = lower({lit(city)})")
    if name_contains:
        clauses.append(f"normalized_name LIKE {lit('%' + name_contains.lower() + '%')}")
    if geohash_prefix:
        clauses.append(f"geohash6 LIKE {lit(geohash_prefix.lower() + '%')}")
    where = (" WHERE " + " AND ".join(clauses)) if clauses else ""
    return (f"SELECT {_SEARCH_COLUMNS} FROM read_parquet({_quote(parquet_glob)})"
            f"{where} ORDER BY confidence DESC LIMIT {int(limit)}")


def parquet_facets_sql(parquet_glob: str) -> str:
    return (f"SELECT trade, state, count(*) AS n FROM "
            f"read_parquet({_quote(parquet_glob)}) WHERE showable = 1 "
            f"GROUP BY trade, state ORDER BY n DESC")


def write_parquet(records: list[dict], output_path: str,
                  columns: list[str] | None = None) -> dict:
    """Write cleaned records to zstd parquet via DuckDB; return size stats."""
    import duckdb

    from .load_sqlite import COLUMNS

    cols = columns or COLUMNS
    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
    # Stage through a temp CSV + DuckDB COPY: row-by-row inserts are
    # ~100x slower and would not survive a 21M-row write.
    import csv as csv_mod
    import tempfile

    numeric = {"lat", "lon", "confidence"}
    integer = {"trade_candidate", "state_valid", "phone_valid",
               "email_generic", "email_freemail", "showable", "merged_count"}
    with tempfile.NamedTemporaryFile(
            "w", suffix=".csv", delete=False, newline="") as fh:
        tmp_csv = fh.name
        writer = csv_mod.DictWriter(fh, fieldnames=cols, extrasaction="ignore")
        writer.writeheader()
        for record in records:
            writer.writerow({c: record.get(c) for c in cols})
    try:
        con = duckdb.connect()
        select = ", ".join(
            f'CAST("{c}" AS DOUBLE) AS "{c}"' if c in numeric else
            f'CAST("{c}" AS INTEGER) AS "{c}"' if c in integer else f'"{c}"'
            for c in cols)
        con.execute(
            f"COPY (SELECT {select} FROM read_csv({_quote(tmp_csv)}, "
            f"header=true, all_varchar=true)) TO {_quote(output_path)} "
            f"(FORMAT PARQUET, COMPRESSION ZSTD)")
    finally:
        os.unlink(tmp_csv)
    size = os.path.getsize(output_path)
    return {"path": output_path, "rows": len(records), "bytes": size,
            "bytes_per_row": round(size / len(records), 1) if records else 0}
