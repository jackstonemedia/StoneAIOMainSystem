"""SQLite load with staging -> live swap (local proof + small deploys).

Same swap discipline as the Postgres design (schema_postgres.sql):
load into staging, run quality gates, then atomically rename
live -> prev and staging -> live inside one transaction. The previous
release stays queryable as lead_businesses_prev for instant rollback
until the next successful swap replaces it.
"""
from __future__ import annotations

import json
import sqlite3
import time

COLUMNS = [
    "gers_id", "name", "normalized_name", "category", "basic_category",
    "trade", "trade_source", "trade_candidate", "address", "city",
    "state", "state_valid", "zip5", "zip4", "lat", "lon", "geohash6",
    "phone", "phone_valid", "website", "domain", "email",
    "email_generic", "email_freemail", "confidence", "operating_status",
    "quality_tier", "showable", "sources", "release", "dedupe_key",
    "merged_count", "merged_gers_ids",
]

_COLUMN_DEFS = """
  gers_id TEXT, name TEXT, normalized_name TEXT, category TEXT,
  basic_category TEXT, trade TEXT, trade_source TEXT,
  trade_candidate INTEGER, address TEXT, city TEXT, state TEXT,
  state_valid INTEGER, zip5 TEXT, zip4 TEXT, lat REAL, lon REAL,
  geohash6 TEXT, phone TEXT, phone_valid INTEGER, website TEXT,
  domain TEXT, email TEXT, email_generic INTEGER, email_freemail INTEGER,
  confidence REAL, operating_status TEXT, quality_tier TEXT,
  showable INTEGER, sources TEXT, release TEXT, dedupe_key TEXT,
  merged_count INTEGER DEFAULT 0, merged_gers_ids TEXT
"""

_INDEXES = [
    ("trade_state", "trade, state"),
    ("state_city", "state, city"),
    ("geohash6", "geohash6"),
    ("phone", "phone"),
    ("domain", "domain"),
    ("normalized_name", "normalized_name"),
    ("showable_trade_state", "showable, trade, state"),
]


def _create_table(conn: sqlite3.Connection, table: str) -> None:
    conn.execute(f"CREATE TABLE IF NOT EXISTS {table} ({_COLUMN_DEFS})")


def _create_indexes(conn: sqlite3.Connection, table: str) -> None:
    for suffix, cols in _INDEXES:
        conn.execute(
            f"CREATE INDEX IF NOT EXISTS idx_{table}_{suffix} ON {table} ({cols})")


def ensure_schema(conn: sqlite3.Connection) -> None:
    _create_table(conn, "lead_businesses_live")
    _create_indexes(conn, "lead_businesses_live")
    conn.execute("""
        CREATE TABLE IF NOT EXISTS lead_ingest_runs (
          run_id INTEGER PRIMARY KEY AUTOINCREMENT,
          release TEXT, started_at TEXT, finished_at TEXT,
          input_rows INTEGER, loaded_rows INTEGER, verdict TEXT,
          report_json TEXT
        )""")
    conn.commit()


def load_staging(conn: sqlite3.Connection, records: list[dict]) -> int:
    conn.execute("DROP TABLE IF EXISTS lead_businesses_staging")
    _create_table(conn, "lead_businesses_staging")
    placeholders = ",".join("?" * len(COLUMNS))
    rows = [tuple(r.get(c) for c in COLUMNS) for r in records]
    conn.executemany(
        f"INSERT INTO lead_businesses_staging ({','.join(COLUMNS)}) "
        f"VALUES ({placeholders})", rows)
    _create_indexes(conn, "lead_businesses_staging")
    conn.commit()
    return len(rows)


def swap_staging_to_live(conn: sqlite3.Connection) -> None:
    """Atomic swap; previous live becomes lead_businesses_prev."""
    with conn:
        conn.execute("DROP TABLE IF EXISTS lead_businesses_prev")
        conn.execute(
            "ALTER TABLE lead_businesses_live RENAME TO lead_businesses_prev")
        conn.execute(
            "ALTER TABLE lead_businesses_staging RENAME TO lead_businesses_live")


def rollback(conn: sqlite3.Connection) -> None:
    """Swap prev back to live (keeps the bad load as prev for forensics)."""
    with conn:
        conn.execute(
            "ALTER TABLE lead_businesses_live RENAME TO lead_businesses_bad")
        conn.execute(
            "ALTER TABLE lead_businesses_prev RENAME TO lead_businesses_live")
        conn.execute(
            "ALTER TABLE lead_businesses_bad RENAME TO lead_businesses_prev")


def record_run(conn: sqlite3.Connection, release: str, input_rows: int,
               loaded_rows: int, report: dict, started_at: str) -> int:
    cur = conn.execute(
        "INSERT INTO lead_ingest_runs "
        "(release, started_at, finished_at, input_rows, loaded_rows, verdict, report_json) "
        "VALUES (?, ?, ?, ?, ?, ?, ?)",
        (release, started_at,
         time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
         input_rows, loaded_rows, report.get("verdict"),
         json.dumps(report)))
    conn.commit()
    return cur.lastrowid


_SEARCH_COLS = ("name, trade, trade_source, city, state, zip5, phone, "
                "website, email, confidence, quality_tier")


def _filter_clauses(trade, state, city, showable_only):
    clauses, params = [], []
    if showable_only:
        clauses.append("showable = 1")
    if trade:
        clauses.append("trade = ?")
        params.append(trade)
    if state:
        clauses.append("state = ?")
        params.append(state.upper())
    if city:
        clauses.append("lower(city) = lower(?)")
        params.append(city)
    return clauses, params


def search(conn: sqlite3.Connection, trade: str | None = None,
           state: str | None = None, city: str | None = None,
           name_contains: str | None = None, showable_only: bool = True,
           limit: int = 20,
           name_index_path: str | None = None) -> list[dict]:
    """Search live rows, best confidence first.

    Name-contains uses the FTS5 trigram sidecar index (name_index.py)
    when name_index_path points at a built sidecar and the normalized
    term is >= 3 chars: candidates come back confidence-ordered in
    batches, each batch is fetched by rowid and re-checked with the
    exact LIKE substring test plus the other filters, so results are
    identical to the plain LIKE scan (which remains the fallback for
    short terms / missing index, and is a full scan on the 20M-row
    file). The search term is normalized the same way stored names
    are (lowercase, punctuation -> space), so "O'Brien" finds the
    stored "o brien"; a term that normalizes to empty matches nothing.
    """
    from .name_index import candidate_rowids, normalize_term

    clauses, params = _filter_clauses(trade, state, city, showable_only)
    conn.row_factory = sqlite3.Row
    term = normalize_term(name_contains) if name_contains else ""
    if name_contains and not term:
        return []
    if term and name_index_path:
        results: list[dict] = []
        batch = max(int(limit) * 8, 256)
        offset = 0
        while len(results) < limit:
            rowids = candidate_rowids(name_index_path, term,
                                      showable_only, batch, offset)
            if rowids is None:
                break  # index unusable -> LIKE fallback below
            if not rowids:
                return results
            offset += len(rowids)
            marks = ",".join("?" * len(rowids))
            where = " AND ".join(
                clauses + [f"rowid IN ({marks})",
                           "normalized_name LIKE ?"])
            # NOT INDEXED: without it the planner prefers the showable
            # index over rowid-IN and scans ~17M rows (measured 3.8 s
            # vs 6.5 ms for a 400-rowid batch on the full-US file).
            fetched = {r["rowid"]: dict(r) for r in conn.execute(
                f"SELECT rowid, {_SEARCH_COLS} "
                f"FROM lead_businesses_live NOT INDEXED WHERE {where}",
                (*params, *rowids, f"%{term}%"))}
            for rid in rowids:  # preserve candidate confidence order
                if rid in fetched:
                    row = fetched[rid]
                    row.pop("rowid")
                    results.append(row)
                    if len(results) >= limit:
                        break
            if len(rowids) < batch:
                return results
        else:
            return results
        # Index became unusable mid-search: discard partial results
        # and answer with the exact LIKE scan below.
    if term:
        clauses.append("normalized_name LIKE ?")
        params.append(f"%{term}%")
    where = (" WHERE " + " AND ".join(clauses)) if clauses else ""
    rows = conn.execute(
        f"SELECT {_SEARCH_COLS} FROM lead_businesses_live"
        f"{where} ORDER BY confidence DESC LIMIT ?", (*params, int(limit)))
    return [dict(r) for r in rows]
