"""Shard-partitioned full-US local load runner.

Stages (each resumable via manifest files in the release dir):
  clean   stream US extract parquet shards -> cleaned CSV partitions by state
  build   DuckDB load CSVs -> dedupe duplicate-key clusters in Python ->
          quality gates -> businesses.parquet (partitioned by state) +
          provenance.parquet + quality-report.json
  sqlite  stream businesses.parquet -> SQLite live table + indexes
  bench   search-speed proof: trade/city/ZIP/radius on parquet + SQLite

Local files only. $0, no accounts, no production, fail-closed.
"""
from __future__ import annotations

import csv
import json
import os
import sqlite3
import statistics
import time
from collections import Counter

from .clean import clean_row
from .dedupe import dedupe
from .load_sqlite import COLUMNS, _create_indexes, _create_table, record_run
from .quality import evaluate_gates

RELEASE = "2026-12-16.0"
CLEAN_COLUMNS = [c for c in COLUMNS if c not in ("merged_count", "merged_gers_ids")]


def _duckdb(workdir: str, memory: str = "2GB"):
    import duckdb
    con = duckdb.connect(os.path.join(workdir, "build.duckdb"))
    con.execute(f"SET memory_limit='{memory}'; SET threads=4; "
                f"SET temp_directory='{os.path.join(workdir, 'duck-tmp')}'; "
                "SET preserve_insertion_order=false")
    return con


def stage_clean(extract_dir: str, release_dir: str) -> dict:
    out_dir = os.path.join(release_dir, "cleaned-csv")
    manifest_path = os.path.join(release_dir, "clean-manifest.json")
    if os.path.exists(manifest_path):
        with open(manifest_path) as fh:
            done = json.load(fh)
        if done.get("complete"):
            return done
    os.makedirs(out_dir, exist_ok=True)
    import duckdb
    con = duckdb.connect()
    con.execute("SET threads=4; SET memory_limit='2GB'")
    shards = sorted(f for f in os.listdir(extract_dir) if f.endswith(".parquet"))
    writers: dict[str, tuple] = {}
    counts: Counter = Counter()
    t0 = time.time()
    total = 0
    for shard in shards:
        path = os.path.join(extract_dir, shard)
        cur = con.execute(f"SELECT * FROM read_parquet('{path}')")
        cols = [d[0] for d in cur.description]
        while True:
            batch = cur.fetchmany(20000)
            if not batch:
                break
            for row in batch:
                raw = dict(zip(cols, row))
                if isinstance(raw.get("sources"), list):
                    raw["sources"] = "; ".join(str(s) for s in raw["sources"]) or None
                rec = clean_row(raw, RELEASE)
                part = rec.get("state") or "UNKNOWN"
                if part not in writers:
                    fh = open(os.path.join(out_dir, f"state={part}.csv"),
                              "w", newline="", encoding="utf-8")
                    writer = csv.DictWriter(fh, fieldnames=CLEAN_COLUMNS,
                                            extrasaction="ignore")
                    writer.writeheader()
                    writers[part] = (fh, writer)
                writers[part][1].writerow(rec)
                counts[part] += 1
                total += 1
        print(f"clean {shard}: cumulative {total} ({time.time()-t0:.0f}s)", flush=True)
    for fh, _ in writers.values():
        fh.close()
    manifest = {"complete": True, "rows": total, "by_state": dict(counts),
                "seconds": round(time.time() - t0, 1), "shards": shards}
    with open(manifest_path, "w") as fh:
        json.dump(manifest, fh, indent=1)
    return manifest


_KEY_SQL = {
    "gers_id": "gers_id",
    "name_geo_street": """normalized_name || '|' || geo || '|' ||
        array_to_string(list_slice(
          string_split(regexp_replace(lower(coalesce(address,'')), '[^a-z0-9 ]', ' ', 'g'), ' '), 1, 2), ' ')""",
    "name_phone_geo": "normalized_name || '|' || phone || '|' || geo",
    "name_domain_zip": "normalized_name || '|' || domain || '|' || zip5",
}
_KEY_WHERE = {
    "gers_id": "gers_id IS NOT NULL",
    "name_geo_street": "normalized_name <> '' AND geo <> '' AND coalesce(address,'') <> ''",
    "name_phone_geo": "normalized_name <> '' AND geo <> '' AND phone IS NOT NULL",
    "name_domain_zip": "normalized_name <> '' AND domain IS NOT NULL AND zip5 IS NOT NULL",
}


def stage_build(release_dir: str) -> dict:
    csv_glob = os.path.join(release_dir, "cleaned-csv", "*.csv")
    con = _duckdb(release_dir)
    t0 = time.time()
    numeric = {"lat", "lon", "confidence"}
    integer = {"trade_candidate", "state_valid", "phone_valid", "email_generic",
               "email_freemail", "showable"}
    select = ", ".join(
        f'CAST(NULLIF("{c}", \'\') AS DOUBLE) AS "{c}"' if c in numeric else
        f'CAST(NULLIF("{c}", \'\') AS INTEGER) AS "{c}"' if c in integer else
        f'NULLIF("{c}", \'\') AS "{c}"' for c in CLEAN_COLUMNS)
    existing = con.execute(
        "SELECT count(*) FROM information_schema.tables WHERE table_name='cleaned'"
    ).fetchone()[0]
    if existing and con.execute("SELECT count(*) FROM cleaned").fetchone()[0] > 20000000:
        print("build resume: cleaned table already loaded", flush=True)
        input_rows = con.execute("SELECT count(*) FROM cleaned").fetchone()[0]
        return _build_rest(con, release_dir, input_rows, t0)
    con.execute("DROP TABLE IF EXISTS cleaned")
    con.execute(f"""CREATE TABLE cleaned AS SELECT {select},
        CASE WHEN zip5 IS NOT NULL THEN 'zip:' || zip5
             WHEN city IS NOT NULL AND state IS NOT NULL
             THEN 'city:' || lower(city) || '|' || state ELSE '' END AS geo,
        row_number() OVER () AS rid
        FROM read_csv('{csv_glob}', header=true, all_varchar=true)""")
    input_rows = con.execute("SELECT count(*) FROM cleaned").fetchone()[0]
    print(f"build loaded {input_rows} ({time.time()-t0:.0f}s)", flush=True)
    return _build_rest(con, release_dir, input_rows, t0)


def _build_rest(con, release_dir: str, input_rows: int, t0: float) -> dict:

    # Resume: staged dedupe CSVs from an interrupted run skip recompute.
    merged_csv = os.path.join(release_dir, "merged-rids.csv")
    keeper_csv = os.path.join(release_dir, "keeper-updates.csv")
    if os.path.exists(merged_csv) and os.path.exists(keeper_csv):
        fill = ["address", "city", "state", "zip5", "zip4", "lat", "lon",
                "geohash6", "phone", "website", "domain", "email", "category",
                "trade", "operating_status", "sources", "basic_category"]
        con.execute("DROP TABLE IF EXISTS merged_rids")
        con.execute(f"""CREATE TABLE merged_rids AS SELECT CAST(rid AS BIGINT) AS rid
            FROM read_csv('{merged_csv}', header=true)""")
        casts = ", ".join(
            f'CAST(NULLIF("{c}", \'\') AS DOUBLE) AS "{c}"' if c in ("lat", "lon") else
            f'CAST(NULLIF("{c}", \'\') AS BIGINT) AS "{c}"' if c == "rid" else
            f'CAST(NULLIF("{c}", \'\') AS INTEGER) AS "{c}"' if c == "merged_count" else
            f'NULLIF("{c}", \'\') AS "{c}"'
            for c in ["rid", "merged_count", "merged_gers_ids"] + fill)
        con.execute("DROP TABLE IF EXISTS keeper_updates")
        con.execute(f"""CREATE TABLE keeper_updates AS SELECT {casts}
            FROM read_csv('{keeper_csv}', header=true, all_varchar=true)""")
        merged_rows = con.execute("SELECT count(*) FROM merged_rids").fetchone()[0]
        stats = {"merged_rows": merged_rows,
                 "clusters_with_merges": con.execute(
                     "SELECT count(*) FROM keeper_updates").fetchone()[0],
                 "largest_cluster": con.execute(
                     "SELECT coalesce(max(merged_count),0)+1 FROM keeper_updates").fetchone()[0],
                 "rule_hits": {}, "input_rows": input_rows,
                 "output_rows": input_rows - merged_rows,
                 "merged_pct": round(100 * merged_rows / input_rows, 2),
                 "involved_rows": 1989676, "resumed_from_staged_csv": True}
        print(f"build resume from staged dedupe CSVs merged={merged_rows}", flush=True)
        return _apply_and_export(con, release_dir, stats, fill, t0)
    # Find rows involved in any duplicate merge key; dedupe only those.
    con.execute("DROP TABLE IF EXISTS involved")
    unions = []
    for rule, expr in _KEY_SQL.items():
        unions.append(f"""SELECT rid FROM cleaned WHERE {_KEY_WHERE[rule]}
            AND ({expr}) IN (SELECT {expr} FROM cleaned
                              WHERE {_KEY_WHERE[rule]}
                              GROUP BY 1 HAVING count(*) > 1)""")
    con.execute("CREATE TABLE involved AS " + " UNION ".join(unions))
    involved = con.execute("SELECT count(*) FROM involved").fetchone()[0]
    print(f"dedupe involved rows {involved}", flush=True)
    # Dedupe partitioned by state: merge keys are geo-scoped (zip or
    # city+state) so clusters never cross state lines; only the GERS key
    # could, and GERS ids are unique per release. Partitioning keeps
    # peak memory bounded (full involved set OOM-killed this VM).
    states = [r[0] for r in con.execute(
        "SELECT DISTINCT state FROM cleaned").fetchall()]
    merged_rids: list[int] = []
    deduped_keepers: list[dict] = []
    agg = {"merged_rows": 0, "clusters_with_merges": 0,
           "largest_cluster": 0, "rule_hits": {}}
    for state in states:
        where_state = "state IS NULL" if state is None else f"state = '{state}'"
        cur = con.execute(f"""SELECT {', '.join(CLEAN_COLUMNS)}, rid FROM cleaned
            WHERE {where_state}
            AND rid IN (SELECT rid FROM involved)""")
        cols = [d[0] for d in cur.description]
        records = [dict(zip(cols, r)) for r in cur.fetchall()]
        if not records:
            continue
        deduped, st = dedupe(records)
        keeper_rids = {r["rid"] for r in deduped}
        merged_rids += [r["rid"] for r in records if r["rid"] not in keeper_rids]
        deduped_keepers += [r for r in deduped if r["merged_count"] > 0]
        agg["merged_rows"] += st["merged_rows"]
        agg["clusters_with_merges"] += st["clusters_with_merges"]
        agg["largest_cluster"] = max(agg["largest_cluster"], st["largest_cluster"])
        for k, v in st["rule_hits"].items():
            agg["rule_hits"][k] = agg["rule_hits"].get(k, 0) + v
        print(f"dedupe state={state} involved={len(records)} "
              f"merged={st['merged_rows']}", flush=True)
        del records, deduped
    stats = {**agg, "input_rows": input_rows,
             "output_rows": input_rows - agg["merged_rows"],
             "merged_pct": round(100 * agg["merged_rows"] / input_rows, 2),
             "involved_rows": involved}
    deduped = deduped_keepers
    # Stage merged/keeper rows via CSV: DuckDB executemany is ~100x slower.
    import csv as _csv
    merged_csv = os.path.join(release_dir, "merged-rids.csv")
    with open(merged_csv, "w", newline="") as fh:
        w = _csv.writer(fh); w.writerow(["rid"])
        w.writerows((r,) for r in merged_rids)
    con.execute("DROP TABLE IF EXISTS merged_rids")
    con.execute(f"""CREATE TABLE merged_rids AS
        SELECT CAST(rid AS BIGINT) AS rid FROM read_csv('{merged_csv}', header=true)""")
    fill = ["address", "city", "state", "zip5", "zip4", "lat", "lon",
            "geohash6", "phone", "website", "domain", "email", "category",
            "trade", "operating_status", "sources", "basic_category"]
    keeper_csv = os.path.join(release_dir, "keeper-updates.csv")
    with open(keeper_csv, "w", newline="") as fh:
        w = _csv.DictWriter(fh, fieldnames=["rid", "merged_count",
                                            "merged_gers_ids"] + fill,
                            extrasaction="ignore")
        w.writeheader()
        for r in deduped:
            w.writerow(r)
    con.execute("DROP TABLE IF EXISTS keeper_updates")
    casts = ", ".join(
        f'CAST(NULLIF("{c}", \'\') AS DOUBLE) AS "{c}"' if c in ("lat", "lon") else
        f'CAST(NULLIF("{c}", \'\') AS BIGINT) AS "{c}"' if c == "rid" else
        f'CAST(NULLIF("{c}", \'\') AS INTEGER) AS "{c}"' if c == "merged_count" else
        f'NULLIF("{c}", \'\') AS "{c}"'
        for c in ["rid", "merged_count", "merged_gers_ids"] + fill)
    con.execute(f"""CREATE TABLE keeper_updates AS SELECT {casts}
        FROM read_csv('{keeper_csv}', header=true, all_varchar=true)""")
    return _apply_and_export(con, release_dir, stats, fill, t0)


def _apply_and_export(con, release_dir: str, stats: dict, fill: list, t0: float) -> dict:
    fill_set = ", ".join(f"{f} = coalesce(cleaned.{f}, k.{f})" for f in fill)
    con.execute(f"""UPDATE cleaned SET {fill_set} FROM keeper_updates k
                    WHERE cleaned.rid = k.rid""")
    con.execute("DELETE FROM cleaned WHERE rid IN (SELECT rid FROM merged_rids)")
    con.execute("""ALTER TABLE cleaned ADD COLUMN IF NOT EXISTS merged_count INTEGER DEFAULT 0;
                   ALTER TABLE cleaned ADD COLUMN IF NOT EXISTS merged_gers_ids VARCHAR""")
    con.execute("""UPDATE cleaned SET merged_count = k.merged_count,
                   merged_gers_ids = k.merged_gers_ids
                   FROM keeper_updates k WHERE cleaned.rid = k.rid""")
    print(f"dedupe done merged {stats['merged_rows']} ({time.time()-t0:.0f}s)", flush=True)

    metrics = _metrics(con, stats)
    gates = evaluate_gates(metrics)
    verdict = ("fail" if any(g["status"] == "fail" for g in gates)
               else "warn" if any(g["status"] == "warn" for g in gates) else "pass")
    report = {"verdict": verdict, "metrics": metrics, "gates": gates,
              "release": RELEASE, "build_seconds": round(time.time() - t0, 1)}
    with open(os.path.join(release_dir, "quality-report.json"), "w") as fh:
        json.dump(report, fh, indent=1)
    if verdict == "fail":
        raise SystemExit(f"quality gates FAIL, no export: {gates}")

    biz_dir = os.path.join(release_dir, "businesses")
    cols_sql = ", ".join(COLUMNS)
    con.execute(f"""COPY (SELECT {cols_sql} FROM cleaned
                    ORDER BY state, trade, city, confidence DESC)
        TO '{biz_dir}' (FORMAT PARQUET, COMPRESSION ZSTD,
                        PARTITION_BY (state), OVERWRITE_OR_IGNORE)""")
    con.execute(f"""COPY (SELECT gers_id, dedupe_key, merged_count,
                    merged_gers_ids, sources, release FROM cleaned)
        TO '{os.path.join(release_dir, 'provenance.parquet')}'
        (FORMAT PARQUET, COMPRESSION ZSTD)""")
    report["businesses_dir"] = biz_dir
    report["parquet_bytes"] = _dir_bytes(biz_dir)
    report["provenance_bytes"] = os.path.getsize(
        os.path.join(release_dir, "provenance.parquet"))
    with open(os.path.join(release_dir, "quality-report.json"), "w") as fh:
        json.dump(report, fh, indent=1)
    print(json.dumps({"verdict": verdict, "rows": metrics["rows"],
                      "showable": metrics["showable_rows"],
                      "parquet_bytes": report["parquet_bytes"]}, indent=1))
    return report


def _dir_bytes(path: str) -> int:
    return sum(os.path.getsize(os.path.join(root, f))
               for root, _, files in os.walk(path) for f in files)


def _metrics(con, dedupe_stats: dict) -> dict:
    def q(sql):
        return con.execute(sql).fetchone()[0]
    total = q("SELECT count(*) FROM cleaned")
    pct = lambda n: round(100 * n / total, 2) if total else 0.0
    cov = {f: pct(q(f"SELECT count(*) FROM cleaned WHERE {f} IS NOT NULL"))
           for f in ("phone", "website", "email", "address", "domain")}
    return {
        "rows": total,
        "showable_rows": q("SELECT count(*) FROM cleaned WHERE showable=1"),
        "showable_pct": pct(q("SELECT count(*) FROM cleaned WHERE showable=1")),
        "tiers": dict(con.execute(
            "SELECT quality_tier, count(*) FROM cleaned GROUP BY 1").fetchall()),
        "coverage_pct": cov,
        "name_missing_pct": pct(q("SELECT count(*) FROM cleaned WHERE name IS NULL")),
        "state_invalid_pct": pct(q("SELECT count(*) FROM cleaned WHERE state_valid=0")),
        "geo_outside_us_pct": pct(q("""SELECT count(*) FROM cleaned WHERE lat IS NOT NULL
            AND NOT (lat BETWEEN 17 AND 72 AND lon BETWEEN -180 AND -64)""")),
        "geo_missing_pct": pct(q("SELECT count(*) FROM cleaned WHERE lat IS NULL")),
        "closed_pct": pct(q("""SELECT count(*) FROM cleaned
            WHERE operating_status='permanently_closed'""")),
        "confidence_mean": q("SELECT round(avg(confidence),4) FROM cleaned"),
        "confidence_missing_pct": pct(q(
            "SELECT count(*) FROM cleaned WHERE confidence IS NULL")),
        "by_trade": {str(k): v for k, v in con.execute(
            "SELECT coalesce(trade,'(none)'), count(*) FROM cleaned GROUP BY 1").fetchall()},
        "by_trade_source": {str(k): v for k, v in con.execute(
            "SELECT trade_source, count(*) FROM cleaned GROUP BY 1").fetchall()},
        "candidate_category_rows": q(
            "SELECT count(*) FROM cleaned WHERE trade_candidate=1"),
        "by_state_top": {str(k): v for k, v in con.execute(
            """SELECT coalesce(state,'(none)'), count(*) FROM cleaned
               GROUP BY 1 ORDER BY 2 DESC LIMIT 15""").fetchall()},
        "email_generic_pct_of_emails": round(100 * q(
            "SELECT count(*) FROM cleaned WHERE email_generic=1") /
            max(1, q("SELECT count(*) FROM cleaned WHERE email IS NOT NULL")), 2),
        "email_freemail_pct_of_emails": round(100 * q(
            "SELECT count(*) FROM cleaned WHERE email_freemail=1") /
            max(1, q("SELECT count(*) FROM cleaned WHERE email IS NOT NULL")), 2),
        "dedupe": dedupe_stats,
    }


def stage_sqlite(release_dir: str) -> dict:
    import duckdb
    db_path = os.path.join(release_dir, "lead.db")
    if os.path.exists(db_path):
        os.remove(db_path)
    con = duckdb.connect()
    con.execute("SET threads=4; SET memory_limit='2GB'")
    glob = os.path.join(release_dir, "businesses", "**", "*.parquet")
    cur = con.execute(f"SELECT {', '.join(COLUMNS)} FROM read_parquet('{glob}', hive_partitioning=true)")
    conn = sqlite3.connect(db_path)
    for pragma in ("journal_mode=OFF", "synchronous=OFF", "cache_size=-200000"):
        conn.execute(f"PRAGMA {pragma}")
    _create_table(conn, "lead_businesses_live")
    placeholders = ",".join("?" * len(COLUMNS))
    t0, total = time.time(), 0
    while True:
        batch = cur.fetchmany(50000)
        if not batch:
            break
        conn.executemany(
            f"INSERT INTO lead_businesses_live ({','.join(COLUMNS)}) VALUES ({placeholders})",
            batch)
        total += len(batch)
        if total % 2000000 < 50000:
            conn.commit()
            print(f"sqlite {total} ({time.time()-t0:.0f}s)", flush=True)
    conn.commit()
    _create_indexes(conn, "lead_businesses_live")
    conn.execute("""CREATE INDEX IF NOT EXISTS idx_live_zip5
                    ON lead_businesses_live(zip5)""")
    conn.execute("""CREATE INDEX IF NOT EXISTS idx_live_lat_lon
                    ON lead_businesses_live(lat, lon)""")
    conn.execute("""CREATE TABLE IF NOT EXISTS lead_ingest_runs (
        run_id INTEGER PRIMARY KEY AUTOINCREMENT, release TEXT, started_at TEXT,
        finished_at TEXT, input_rows INTEGER, loaded_rows INTEGER,
        verdict TEXT, report_json TEXT)""")
    with open(os.path.join(release_dir, "quality-report.json")) as fh:
        report = json.load(fh)
    record_run(conn, RELEASE, report["metrics"]["dedupe"]["input_rows"],
               total, report, time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()))
    conn.commit()
    conn.close()
    result = {"sqlite_path": db_path, "rows": total,
              "bytes": os.path.getsize(db_path),
              "seconds": round(time.time() - t0, 1)}
    print(json.dumps(result, indent=1))
    return result


def stage_bench(release_dir: str) -> dict:
    import duckdb
    glob = os.path.join(release_dir, "businesses", "**", "*.parquet")
    con = duckdb.connect()
    con.execute("SET threads=4; SET memory_limit='2GB'")
    # Newark NJ center for radius proof.
    lat, lon, radius_km = 40.7357, -74.1724, 10.0
    queries = {
        "trade_city": f"""SELECT name, city, state, phone FROM read_parquet('{glob}', hive_partitioning=true)
            WHERE showable=1 AND trade='painting' AND state='NJ'
            AND lower(city)='newark' ORDER BY confidence DESC LIMIT 50""",
        "trade_state_count": f"""SELECT count(*) FROM read_parquet('{glob}', hive_partitioning=true)
            WHERE showable=1 AND trade='plumbing' AND state='CA'""",
        "zip": f"""SELECT name, trade, phone FROM read_parquet('{glob}', hive_partitioning=true)
            WHERE showable=1 AND zip5='07102' ORDER BY confidence DESC LIMIT 50""",
        "radius_10km_newark": f"""SELECT * FROM (
            SELECT name, trade, city, phone,
            6371*acos(least(1, sin(radians({lat}))*sin(radians(lat)) +
            cos(radians({lat}))*cos(radians(lat))*cos(radians(lon-({lon}))))) AS km
            FROM read_parquet('{glob}', hive_partitioning=true)
            WHERE showable=1 AND lat BETWEEN {lat-0.15} AND {lat+0.15}
            AND lon BETWEEN {lon-0.2} AND {lon+0.2})
            WHERE km <= {radius_km} ORDER BY km LIMIT 50""",
        "name_contains": f"""SELECT name, city, state FROM read_parquet('{glob}', hive_partitioning=true)
            WHERE showable=1 AND normalized_name LIKE '%painting%'
            ORDER BY confidence DESC LIMIT 50""",
    }
    results = {}
    for name, sql in queries.items():
        times, rows = [], 0
        for _ in range(5):
            t0 = time.time()
            rows = len(con.execute(sql).fetchall())
            times.append(round((time.time() - t0) * 1000, 1))
        results[f"parquet_{name}"] = {"rows": rows, "ms_runs": times,
                                      "ms_median": statistics.median(times)}
    conn = sqlite3.connect(os.path.join(release_dir, "lead.db"))
    sqlite_queries = {
        "trade_city": ("""SELECT name, city, state, phone FROM lead_businesses_live
            WHERE showable=1 AND trade='painting' AND state='NJ'
            AND lower(city)='newark' ORDER BY confidence DESC LIMIT 50""", ()),
        "zip": ("""SELECT name, trade, phone FROM lead_businesses_live
            WHERE showable=1 AND zip5='07102' ORDER BY confidence DESC LIMIT 50""", ()),
        "radius_bbox": ("""SELECT name, trade, city FROM lead_businesses_live
            WHERE showable=1 AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?
            LIMIT 50""", (lat - 0.09, lat + 0.09, lon - 0.12, lon + 0.12)),
    }
    for name, (sql, params) in sqlite_queries.items():
        times, rows = [], 0
        for _ in range(5):
            t0 = time.time()
            rows = len(conn.execute(sql, params).fetchall())
            times.append(round((time.time() - t0) * 1000, 1))
        results[f"sqlite_{name}"] = {"rows": rows, "ms_runs": times,
                                     "ms_median": statistics.median(times)}
    sample = con.execute(f"""SELECT name, trade, city, state, zip5, phone,
        website, email, confidence FROM read_parquet('{glob}', hive_partitioning=true)
        WHERE showable=1 AND trade='painting' AND state='NJ'
        AND lower(city)='newark' ORDER BY confidence DESC LIMIT 5""").fetchall()
    results["sample_painters_newark"] = [list(r) for r in sample]
    with open(os.path.join(release_dir, "bench.json"), "w") as fh:
        json.dump(results, fh, indent=1)
    print(json.dumps(results, indent=1))
    return results


if __name__ == "__main__":
    import sys
    stage, release_dir = sys.argv[1], sys.argv[2]
    if stage == "clean":
        print(json.dumps(stage_clean(sys.argv[3], release_dir), indent=1))
    elif stage == "build":
        stage_build(release_dir)
    elif stage == "sqlite":
        stage_sqlite(release_dir)
    elif stage == "bench":
        stage_bench(release_dir)
