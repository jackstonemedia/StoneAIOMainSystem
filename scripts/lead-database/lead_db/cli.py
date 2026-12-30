"""Lead-database ingestion CLI.

Local-only by design: no accounts, keys, paid APIs, or production
load. Subcommands:

  plan-download   list a release's files/sizes, transfer nothing
  download        resumable release download into a local snapshot dir
  extract-sql     print DuckDB SQL (describe / category probe / US extract)
  extract         run DuckDB US extraction into resumable shards
  clean-csv       clean + dedupe a CSV, write cleaned CSV + quality JSON
  load-csv        clean + dedupe + quality-gate + SQLite staging/swap
  search          query the SQLite live table (proof / debugging)

Exit codes: 0 ok, 2 quality gate FAIL (no swap performed), 1 error.
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import sqlite3
import sys
import time

from . import download as download_mod
from . import extract as extract_mod
from .clean import clean_row
from .dedupe import dedupe
from .load_sqlite import (ensure_schema, load_staging, record_run, search,
                          swap_staging_to_live)
from .quality import quality_report


def _read_csv(path: str) -> list[dict]:
    with open(path, newline="", encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


def _clean_and_dedupe(raw_rows: list[dict], release: str):
    cleaned = [clean_row(r, release) for r in raw_rows]
    deduped, stats = dedupe(cleaned)
    return deduped, stats


def _floors(args) -> dict | None:
    if getattr(args, "trades_floors", False):
        # Phase 0 trades sample measured phone 98.5 / website 73.8 /
        # email 25.0; floors sit well below measured, above junk.
        return {"phone": (90.0, 95.0), "website": (60.0, 70.0), "email": (10.0, 20.0)}
    return None


def cmd_plan_download(args) -> int:
    plan = download_mod.download_release(
        args.release, args.dest, dry_run=True)
    print(json.dumps(plan, indent=1))
    return 0


def cmd_download(args) -> int:
    plan = download_mod.download_release(
        args.release, args.dest, max_files=args.max_files)
    print(json.dumps(plan, indent=1))
    return 0


def cmd_extract_sql(args) -> int:
    if args.kind == "describe":
        print(extract_mod.describe_sql(args.input))
    elif args.kind == "probe":
        print(extract_mod.category_probe_sql(args.input))
    else:
        print(extract_mod.us_extract_sql(args.input, args.output))
    return 0


def cmd_extract(args) -> int:
    inputs = []
    for item in args.inputs:
        if os.path.isdir(item):
            inputs += sorted(os.path.join(item, f) for f in os.listdir(item)
                             if f.endswith(".parquet"))
        else:
            inputs.append(item)
    manifest = extract_mod.extract_shards(inputs, args.output_dir,
                                          threads=args.threads)
    print(json.dumps(manifest, indent=1))
    return 0


def cmd_clean_csv(args) -> int:
    raw = _read_csv(args.input)
    deduped, stats = _clean_and_dedupe(raw, args.release)
    report = quality_report(deduped, stats, coverage_floors=_floors(args))
    if args.output:
        fields = list(deduped[0].keys()) if deduped else []
        with open(args.output, "w", newline="", encoding="utf-8") as fh:
            writer = csv.DictWriter(fh, fieldnames=fields)
            writer.writeheader()
            writer.writerows(deduped)
    print(json.dumps(report, indent=1))
    return 2 if report["verdict"] == "fail" else 0


def cmd_load_csv(args) -> int:
    started = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    t0 = time.time()
    raw = _read_csv(args.input)
    deduped, stats = _clean_and_dedupe(raw, args.release)
    previous = None
    if args.previous_report and os.path.exists(args.previous_report):
        with open(args.previous_report) as fh:
            previous = json.load(fh).get("metrics")
    report = quality_report(deduped, stats, previous=previous,
                            coverage_floors=_floors(args))
    report["release"] = args.release
    report["input_rows"] = len(raw)
    conn = sqlite3.connect(args.db)
    ensure_schema(conn)
    loaded = load_staging(conn, deduped)
    swapped = False
    if report["verdict"] != "fail" and not args.no_swap:
        swap_staging_to_live(conn)
        swapped = True
    run_id = record_run(conn, args.release, len(raw), loaded, report, started)
    live_rows = conn.execute(
        "SELECT count(*) FROM lead_businesses_live").fetchone()[0]
    report["load"] = {
        "db": args.db, "run_id": run_id, "staging_rows": loaded,
        "swapped_to_live": swapped, "live_rows": live_rows,
        "db_bytes": os.path.getsize(args.db),
        "wall_s": round(time.time() - t0, 2),
    }
    conn.close()
    if args.report:
        with open(args.report, "w") as fh:
            json.dump(report, fh, indent=1)
    print(json.dumps(report, indent=1))
    return 2 if report["verdict"] == "fail" else 0


def cmd_search(args) -> int:
    from .name_index import default_index_path
    index_path = None
    if not args.no_name_index:
        index_path = args.name_index or default_index_path(args.db)
    conn = sqlite3.connect(f"file:{args.db}?mode=ro", uri=True)
    rows = search(conn, trade=args.trade, state=args.state, city=args.city,
                  name_contains=args.name, limit=args.limit,
                  name_index_path=index_path)
    print(json.dumps(rows, indent=1))
    return 0


def cmd_build_name_index(args) -> int:
    from .name_index import build_name_index
    stats = build_name_index(args.db, args.output)
    print(json.dumps(stats, indent=1))
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="lead-db-ingest")
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("plan-download")
    p.add_argument("--release", default=download_mod.DEFAULT_RELEASE)
    p.add_argument("--dest", default="data/overture")
    p.set_defaults(fn=cmd_plan_download)

    p = sub.add_parser("download")
    p.add_argument("--release", default=download_mod.DEFAULT_RELEASE)
    p.add_argument("--dest", default="data/overture")
    p.add_argument("--max-files", type=int, default=None)
    p.set_defaults(fn=cmd_download)

    p = sub.add_parser("extract-sql")
    p.add_argument("kind", choices=["describe", "probe", "us"])
    p.add_argument("--input", required=True)
    p.add_argument("--output", default="us-shard.parquet")
    p.set_defaults(fn=cmd_extract_sql)

    p = sub.add_parser("extract")
    p.add_argument("inputs", nargs="+", help="parquet files, URLs, or a dir")
    p.add_argument("--output-dir", required=True)
    p.add_argument("--threads", type=int, default=4)
    p.set_defaults(fn=cmd_extract)

    p = sub.add_parser("clean-csv")
    p.add_argument("input")
    p.add_argument("--output", default=None)
    p.add_argument("--release", default=download_mod.DEFAULT_RELEASE)
    p.add_argument("--trades-floors", action="store_true")
    p.set_defaults(fn=cmd_clean_csv)

    p = sub.add_parser("load-csv")
    p.add_argument("input")
    p.add_argument("--db", required=True)
    p.add_argument("--release", default=download_mod.DEFAULT_RELEASE)
    p.add_argument("--report", default=None)
    p.add_argument("--previous-report", default=None)
    p.add_argument("--trades-floors", action="store_true")
    p.add_argument("--no-swap", action="store_true")
    p.set_defaults(fn=cmd_load_csv)

    p = sub.add_parser("search")
    p.add_argument("--db", required=True)
    p.add_argument("--trade")
    p.add_argument("--state")
    p.add_argument("--city")
    p.add_argument("--name")
    p.add_argument("--limit", type=int, default=20)
    p.add_argument("--name-index", default=None,
                   help="sidecar FTS index path (default: "
                        "lead-name-index.db next to --db)")
    p.add_argument("--no-name-index", action="store_true",
                   help="force the plain LIKE scan")
    p.set_defaults(fn=cmd_search)

    p = sub.add_parser("build-name-index")
    p.add_argument("--db", required=True)
    p.add_argument("--output", default=None,
                   help="default: lead-name-index.db next to --db; "
                        "lead.db itself is opened read-only, never "
                        "modified (rollback = delete the sidecar)")
    p.set_defaults(fn=cmd_build_name_index)

    args = parser.parse_args(argv)
    try:
        return args.fn(args)
    except RuntimeError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
