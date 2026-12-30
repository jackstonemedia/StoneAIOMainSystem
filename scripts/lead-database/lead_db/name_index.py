"""FTS5 trigram name index for lead.db, as a SEPARATE sidecar file.

Why a sidecar (lead-name-index.db next to lead.db) instead of an FTS
table inside lead.db:
  - lead.db (13.2 GB, 20,093,995 rows) is never opened for writing by
    this module. Rollback = delete the sidecar; the original data file
    is byte-identical before and after.
  - The sidecar is a derived artifact: rebuild it from lead.db after
    every load/swap, discard it freely. It is never a source of truth.
  - Building writes a temp file and atomically renames it into place,
    so a crashed/partial build never replaces a good index.

Index shape: one FTS5 table, trigram tokenizer over normalized_name
(substring search, matching the old `normalized_name LIKE '%term%'`
semantics), plus UNINDEXED lead_rowid/showable columns. Rows are
inserted in confidence-DESC order so the sidecar rowid IS the
confidence rank: `ORDER BY rowid LIMIT n` then walks the FTS doclist
in best-first order and stops after n candidates. (v1 ordered by an
UNINDEXED confidence column instead, which forced a content-table
fetch for every candidate: measured 95 s for 'auto', 364k candidates,
on the full-US file. Rank-ordered rowids measured 4-282 ms for the
same first-400-candidates query.) Only the final n lead rowids are
fetched from lead.db. detail=none: no positions stored (phrase queries are then
rejected by FTS5, so fts_match_query ANDs the term's trigrams), and
every candidate is re-checked with an exact LIKE post-filter in
load_sqlite.search(), so result semantics cannot drift.

Terms shorter than 3 characters cannot use a trigram index; search()
falls back to the LIKE scan for those (documented, unchanged).
"""
from __future__ import annotations

import os
import re
import sqlite3
import time

INDEX_FILENAME = "lead-name-index.db"
INDEX_VERSION = 2
_MIN_TERM = 3

_CREATE_FTS = """
CREATE VIRTUAL TABLE name_fts USING fts5(
  normalized_name,
  lead_rowid UNINDEXED,
  showable UNINDEXED,
  tokenize='trigram',
  detail=none,
  columnsize=0
)"""


def default_index_path(lead_db_path: str) -> str:
    return os.path.join(os.path.dirname(os.path.abspath(lead_db_path)),
                        INDEX_FILENAME)


def normalize_term(term: str) -> str:
    """Same normalization clean.normalize_name applies to stored names
    (lowercase, non-alphanumeric -> space, collapse), minus legal-
    suffix stripping: a search term is a substring, not a full name."""
    return " ".join(re.sub(r"[^a-z0-9 ]", " ", term.lower()).split())


def fts_match_query(normalized_term: str) -> str:
    """FTS5 query for a substring: AND of the term's trigrams.

    detail=none stores no positions, and FTS5 rejects phrase queries
    unless detail=full ("fts5: phrase queries are not supported
    (detail!=full)", verified on SQLite 3.45). AND-of-trigrams is the
    standard workaround: candidates are a superset of true substring
    matches (a name holding every trigram separately also matches),
    and search() re-checks each candidate with exact LIKE, so final
    semantics are identical to the LIKE scan. Space-crossing trigrams
    ("o p", " pa") are indexed by the trigram tokenizer, so multiword
    terms work.
    """
    trigrams = {normalized_term[i:i + 3]
                for i in range(len(normalized_term) - 2)}
    return " AND ".join(
        '"' + g.replace('"', '""') + '"' for g in sorted(trigrams))


def build_name_index(lead_db_path: str, index_path: str | None = None) -> dict:
    """Build (or rebuild) the sidecar index from lead.db, read-only.

    Returns stats: rows indexed, bytes, build seconds. The source DB
    is opened with mode=ro and never modified.
    """
    index_path = index_path or default_index_path(lead_db_path)
    tmp_path = index_path + ".tmp"
    for stale in (tmp_path, tmp_path + "-journal", tmp_path + "-wal"):
        if os.path.exists(stale):
            os.unlink(stale)
    t0 = time.time()
    src_stat = os.stat(lead_db_path)
    conn = sqlite3.connect(tmp_path)
    try:
        conn.execute("PRAGMA journal_mode=OFF")
        conn.execute("PRAGMA synchronous=OFF")
        conn.execute("PRAGMA cache_size=-262144")  # 256 MB page cache
        conn.execute("ATTACH DATABASE ? AS src",
                     (f"file:{lead_db_path}?mode=ro",))
        conn.execute(_CREATE_FTS)
        # rowid = confidence rank (1 = best). Explicit ROW_NUMBER so
        # the rank is stable regardless of insert internals; lead
        # rowid breaks confidence ties deterministically.
        conn.execute("""
            INSERT INTO name_fts(rowid, normalized_name, lead_rowid, showable)
            SELECT ROW_NUMBER() OVER (ORDER BY confidence DESC, rowid),
                   normalized_name, rowid, showable
            FROM src.lead_businesses_live
            WHERE normalized_name IS NOT NULL AND normalized_name != ''""")
        rows = conn.execute("SELECT count(*) FROM name_fts").fetchone()[0]
        source_rows = conn.execute(
            "SELECT count(*) FROM src.lead_businesses_live").fetchone()[0]
        conn.commit()  # DETACH is illegal inside a transaction
        conn.execute("DETACH DATABASE src")
        conn.execute("""
            CREATE TABLE name_index_meta (
              key TEXT PRIMARY KEY, value TEXT)""")
        meta = {
            "version": str(INDEX_VERSION),
            "built_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "source_path": os.path.abspath(lead_db_path),
            "source_bytes": str(src_stat.st_size),
            "source_mtime": str(int(src_stat.st_mtime)),
            "source_rows": str(source_rows),
            "indexed_rows": str(rows),
            "tokenizer": "trigram detail=none columnsize=0",
        }
        conn.executemany("INSERT INTO name_index_meta VALUES (?, ?)",
                         sorted(meta.items()))
        conn.execute("INSERT INTO name_fts(name_fts) VALUES('optimize')")
        conn.commit()
    finally:
        conn.close()
    os.replace(tmp_path, index_path)  # atomic; old index replaced whole
    return {
        "index_path": index_path,
        "indexed_rows": rows,
        "source_rows": source_rows,
        "index_bytes": os.path.getsize(index_path),
        "build_seconds": round(time.time() - t0, 2),
    }


def index_meta(index_path: str) -> dict | None:
    """Meta dict if a readable sidecar exists at index_path, else None."""
    if not os.path.exists(index_path):
        return None
    try:
        conn = sqlite3.connect(f"file:{index_path}?mode=ro", uri=True)
        try:
            return dict(conn.execute(
                "SELECT key, value FROM name_index_meta").fetchall())
        finally:
            conn.close()
    except sqlite3.Error:
        return None


def candidate_rowids(index_path: str, normalized_term: str,
                     showable_only: bool, limit: int,
                     offset: int = 0) -> list[int] | None:
    """Best-confidence candidate rowids for a substring term.

    Returns None when the index cannot answer (missing/unreadable
    sidecar, term too short) so the caller falls back to LIKE.
    Candidates are a superset of true substring matches only in the
    trigram sense; callers MUST post-filter with exact LIKE.
    """
    if len(normalized_term) < _MIN_TERM or not os.path.exists(index_path):
        return None
    try:
        conn = sqlite3.connect(f"file:{index_path}?mode=ro", uri=True)
        try:
            where = "name_fts MATCH ?"
            params: list = [fts_match_query(normalized_term)]
            if showable_only:
                where += " AND showable = 1"
            conn.execute("PRAGMA cache_size=-65536")
            conn.execute("PRAGMA mmap_size=268435456")
            rows = conn.execute(
                f"SELECT lead_rowid FROM name_fts WHERE {where} "
                f"ORDER BY rowid LIMIT ? OFFSET ?",
                (*params, int(limit), int(offset))).fetchall()
            return [r[0] for r in rows]
        finally:
            conn.close()
    except sqlite3.Error:
        return None
