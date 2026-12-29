"""DuckDB extraction of US rows from Overture Places GeoParquet.

Two modes, same SQL:
  remote -- read the public Azure files in place (Phase 0 proved bbox
            pushdown works; a full-US scan transfer size is unverified)
  local  -- read a downloaded release snapshot (preferred for monthly
            refresh: old releases leave the public bucket, so we keep
            our own copy)

Resumable per input file: 16 input parts -> 16 output shards, each
recorded in a manifest; rerunning skips finished shards.

DuckDB is imported lazily: the rest of the pipeline (clean/dedupe/
quality/SQLite load/tests) is stdlib-only. Install the free duckdb
package only on the box that runs extraction.
"""
from __future__ import annotations

import json
import os

# Slim column set for the search index (Phase 0 sizing: slim rows for
# all ~21.2M, rich/provenance only where enriched). First phone /
# website / email plus counts; sources flattened with license text so
# provenance + attribution survive into the index.
SELECT_COLUMNS = """
  id,
  names.primary AS name,
  taxonomy.primary AS category,
  taxonomy.alternates AS alternates,
  taxonomy.hierarchy AS hierarchy,
  basic_category,
  addresses[1].freeform AS address,
  addresses[1].locality AS city,
  addresses[1].region AS state,
  addresses[1].postcode AS zip,
  addresses[1].country AS country,
  bbox.ymin AS lat,
  bbox.xmin AS lon,
  phones[1] AS phone,
  len(coalesce(phones, [])) AS phone_count,
  websites[1] AS website,
  len(coalesce(websites, [])) AS website_count,
  emails[1] AS email,
  len(coalesce(emails, [])) AS email_count,
  confidence,
  operating_status,
  brand.names.primary AS brand,
  list_transform(sources, lambda s: s.dataset || '/' || coalesce(s.provider, '')
                 || ' (' || coalesce(s.license, '?') || ')') AS sources
"""

# US filter. addresses[].country is the documented field; the region
# fallback covers rows where country is missing but region is 'US-XX'.
# VERIFY with describe_sql() on first run against a new release --
# schema changed as recently as Sep 2026 (categories removed).
US_WHERE = ("(addresses[1].country = 'US' OR addresses[1].region LIKE 'US-%') "
            "AND bbox.xmin BETWEEN -180 AND -64 AND bbox.ymin BETWEEN 17 AND 72")
# bbox clause enables parquet row-group pruning on remote reads (parts are
# geographically clustered); verified 2026-12-29 part-00000: all 1,539,015
# US rows inside the bbox, none lost.


def _quote(path: str) -> str:
    return "'" + path.replace("'", "''") + "'"


def describe_sql(input_path: str) -> str:
    return f"DESCRIBE SELECT * FROM read_parquet({_quote(input_path)}) LIMIT 1"


def category_probe_sql(input_glob: str, limit: int = 200) -> str:
    """Confirm taxonomy values (incl. candidate trade categories) + US counts."""
    return f"""
SELECT taxonomy.primary AS category, count(*) AS us_rows
FROM read_parquet({_quote(input_glob)}, hive_partitioning = true)
WHERE {US_WHERE}
GROUP BY 1 ORDER BY 2 DESC LIMIT {int(limit)}
""".strip()


def us_extract_sql(input_path: str, output_path: str) -> str:
    """COPY one input part's US rows to a slim parquet shard."""
    return f"""
COPY (
  SELECT {SELECT_COLUMNS}
  FROM read_parquet({_quote(input_path)}, hive_partitioning = true)
  WHERE {US_WHERE}
) TO {_quote(output_path)} (FORMAT PARQUET, COMPRESSION ZSTD)
""".strip()


def connect_duckdb(threads: int = 4):
    """Connect DuckDB with this VM's proxy handling (from Phase 0)."""
    try:
        import duckdb
    except ImportError as exc:
        raise RuntimeError(
            "duckdb is not installed on this box. It is free: "
            "`python3 -m venv .venv && .venv/bin/pip install duckdb`, "
            "then rerun. No account or key is needed for Overture data."
        ) from exc
    import urllib.parse
    con = duckdb.connect()
    raw = os.environ.get("http_proxy") or os.environ.get("HTTP_PROXY")
    if raw:
        parsed = urllib.parse.urlparse(raw)
        if parsed.hostname:
            con.execute("SET http_proxy=?", [f"{parsed.hostname}:{parsed.port}"])
            if parsed.username:
                con.execute("SET http_proxy_username=?",
                            [urllib.parse.unquote(parsed.username)])
            if parsed.password:
                con.execute("SET http_proxy_password=?",
                            [urllib.parse.unquote(parsed.password)])
    con.execute(
        "INSTALL httpfs; LOAD httpfs; SET s3_region='us-west-2';"
        " SET enable_http_metadata_cache=true;"
        " SET parquet_metadata_cache=true;"
        f" SET threads={int(threads)}; SET http_retries=10;"
        " SET http_retry_wait_ms=1000; SET http_timeout=180;")
    return con


def extract_shards(input_paths: list[str], output_dir: str,
                   threads: int = 4) -> dict:
    """Extract US shards resumably; returns manifest summary."""
    os.makedirs(output_dir, exist_ok=True)
    manifest_path = os.path.join(output_dir, "extract-manifest.json")
    manifest = {"shards": {}}
    if os.path.exists(manifest_path):
        with open(manifest_path) as fh:
            manifest = json.load(fh)
    con = None
    for input_path in input_paths:
        shard_name = "us-" + os.path.basename(input_path)
        shard_path = os.path.join(output_dir, shard_name)
        done = manifest["shards"].get(shard_name)
        if done and os.path.exists(shard_path) and done.get("rows") is not None:
            continue  # resumable: finished shard, skip
        if con is None:
            con = connect_duckdb(threads)
        con.execute(us_extract_sql(input_path, shard_path))
        rows = con.execute(
            f"SELECT count(*) FROM read_parquet({_quote(shard_path)})"
        ).fetchone()[0]
        manifest["shards"][shard_name] = {
            "input": input_path, "output": shard_path, "rows": rows,
            "bytes": os.path.getsize(shard_path),
        }
        with open(manifest_path, "w") as fh:
            json.dump(manifest, fh, indent=1)
    manifest["total_rows"] = sum(s["rows"] for s in manifest["shards"].values())
    manifest["manifest_file"] = manifest_path
    return manifest
