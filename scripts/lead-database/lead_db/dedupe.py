"""Location-aware deduplication.

Phase 0 measured duplicate-looking rows at 1.26% (name+zip) and 2.71%
(name+phone), with chain/franchise locations inflating name+phone
(e.g. one domain on 40 rows). Rules therefore never merge on phone or
domain alone: every fuzzy key requires geographic agreement (zip5, or
city+state when zip is missing).

Merge policy: keep the highest-confidence record (tie-break: most
contact fields), fill its missing fields from the others in confidence
order, and record merged GERS ids / count for provenance. Nothing is
deleted silently -- stats report exactly what merged and why.

Scale note: this in-memory union-find is sized for sample/trades loads.
For the full 21.2M US load, partition by dedupe_partition_key()
(state, falling back to zip3) and run per partition; duplicates do not
cross state lines under these keys except the GERS-id key, which the
extract step already guarantees unique per release.
"""
from __future__ import annotations

import re
from collections import Counter


def _street_key(address: str | None) -> str:
    if not address:
        return ""
    # House number + first street token: "3508 El Camino Real" -> "3508 el"
    tokens = re.sub(r"[^a-z0-9 ]", " ", address.lower()).split()
    return " ".join(tokens[:2])


def _geo_key(record: dict) -> str:
    if record.get("zip5"):
        return "zip:" + record["zip5"]
    if record.get("city") and record.get("state"):
        return f"city:{record['city'].lower()}|{record['state']}"
    return ""


def merge_keys(record: dict) -> list[tuple[str, tuple]]:
    """All (rule_name, key) pairs under which this record may merge."""
    keys: list[tuple[str, tuple]] = []
    if record.get("gers_id"):
        keys.append(("gers_id", (record["gers_id"],)))
    name = record.get("normalized_name") or ""
    geo = _geo_key(record)
    if not name or not geo:
        return keys
    street = _street_key(record.get("address"))
    if street:
        keys.append(("name_geo_street", (name, geo, street)))
    if record.get("phone"):
        keys.append(("name_phone_geo", (name, record["phone"], geo)))
    if record.get("domain") and record.get("zip5"):
        keys.append(("name_domain_zip", (name, record["domain"], record["zip5"])))
    return keys


def dedupe_partition_key(record: dict) -> str:
    """Partition for partitioned full-load dedupe runs."""
    if record.get("state"):
        return record["state"]
    if record.get("zip5"):
        return "zip3:" + record["zip5"][:3]
    return "unknown"


_FILL_FIELDS = [
    "address", "city", "state", "zip5", "zip4", "lat", "lon", "geohash6",
    "phone", "website", "domain", "email", "category", "trade",
    "operating_status", "sources", "basic_category",
]


def _rank(record: dict) -> tuple:
    contact = sum(1 for f in ("phone", "website", "email", "address")
                  if record.get(f))
    return (record.get("confidence") or 0.0, contact)


def dedupe(records: list[dict]) -> tuple[list[dict], dict]:
    """Return (deduped_records, stats). Input records are not mutated."""
    parent = list(range(len(records)))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    seen: dict[tuple, int] = {}
    rule_hits: Counter = Counter()
    for i, record in enumerate(records):
        for rule, key in merge_keys(record):
            full = (rule, key)
            if full in seen:
                a, b = find(i), find(seen[full])
                if a != b:
                    parent[b] = a
                    rule_hits[rule] += 1
            else:
                seen[full] = i

    clusters: dict[int, list[int]] = {}
    for i in range(len(records)):
        clusters.setdefault(find(i), []).append(i)

    out: list[dict] = []
    merged_rows = 0
    for members in clusters.values():
        ordered = sorted(members, key=lambda i: _rank(records[i]), reverse=True)
        keeper = dict(records[ordered[0]])
        for idx in ordered[1:]:
            other = records[idx]
            for field in _FILL_FIELDS:
                if not keeper.get(field) and other.get(field):
                    keeper[field] = other[field]
        keeper["merged_count"] = len(members) - 1
        keeper["merged_gers_ids"] = ",".join(
            str(records[i]["gers_id"]) for i in ordered[1:]
            if records[i].get("gers_id")) or None
        merged_rows += len(members) - 1
        out.append(keeper)

    stats = {
        "input_rows": len(records),
        "output_rows": len(out),
        "merged_rows": merged_rows,
        "merged_pct": round(100 * merged_rows / len(records), 2) if records else 0.0,
        "clusters_with_merges": sum(1 for m in clusters.values() if len(m) > 1),
        "largest_cluster": max((len(m) for m in clusters.values()), default=0),
        "rule_hits": dict(rule_hits),
    }
    return out, stats
