"""Quality gates for an ingestion run.

A load may only swap into `live` when no gate FAILs. WARNs are
recorded and must be eyeballed (e.g. Overture's Dec 2026 Foursquare
filter change moved US counts +12.7% month over month -- that is a
WARN to explain, not a FAIL to block on). Thresholds are defaults for
the all-US load; trade-only loads run stricter coverage floors via
the CLI flags.
"""
from __future__ import annotations

from collections import Counter

# Generous US bounding box incl. AK/HI/PR/territories.
US_LAT = (17.0, 72.0)
US_LON = (-180.0, -64.0)


def _pct(n: int, total: int) -> float:
    return round(100 * n / total, 2) if total else 0.0


def compute_metrics(records: list[dict], dedupe_stats: dict | None = None) -> dict:
    total = len(records)
    conf = [r["confidence"] for r in records if r.get("confidence") is not None]
    metrics = {
        "rows": total,
        "showable_rows": sum(1 for r in records if r.get("showable")),
        "showable_pct": _pct(sum(1 for r in records if r.get("showable")), total),
        "tiers": dict(Counter(r.get("quality_tier") for r in records)),
        "coverage_pct": {
            field: _pct(sum(1 for r in records if r.get(field)), total)
            for field in ("phone", "website", "email", "address", "domain")
        },
        "name_missing_pct": _pct(sum(1 for r in records if not r.get("name")), total),
        "state_invalid_pct": _pct(
            sum(1 for r in records if not r.get("state_valid")), total),
        "geo_outside_us_pct": _pct(sum(
            1 for r in records
            if r.get("lat") is not None and r.get("lon") is not None
            and not (US_LAT[0] <= r["lat"] <= US_LAT[1]
                     and US_LON[0] <= r["lon"] <= US_LON[1])), total),
        "geo_missing_pct": _pct(
            sum(1 for r in records if r.get("lat") is None), total),
        "closed_pct": _pct(sum(
            1 for r in records
            if r.get("operating_status") == "permanently_closed"), total),
        "confidence_mean": round(sum(conf) / len(conf), 4) if conf else None,
        "confidence_missing_pct": _pct(total - len(conf), total),
        "by_trade": dict(Counter(r.get("trade") or "(none)" for r in records)),
        "by_trade_source": dict(Counter(r.get("trade_source") for r in records)),
        "candidate_category_rows": sum(
            1 for r in records if r.get("trade_candidate")),
        "by_state_top": dict(Counter(
            r.get("state") or "(none)" for r in records).most_common(15)),
        "email_generic_pct_of_emails": _pct(
            sum(1 for r in records if r.get("email_generic")),
            sum(1 for r in records if r.get("email"))),
        "email_freemail_pct_of_emails": _pct(
            sum(1 for r in records if r.get("email_freemail")),
            sum(1 for r in records if r.get("email"))),
    }
    if dedupe_stats:
        metrics["dedupe"] = dedupe_stats
    return metrics


def evaluate_gates(metrics: dict, previous: dict | None = None,
                   coverage_floors: dict | None = None) -> list[dict]:
    floors = coverage_floors or {"phone": (50.0, 75.0),
                                 "website": (30.0, 50.0), "email": (5.0, 15.0)}
    gates: list[dict] = []

    def gate(name, value, warn, fail, invert=False):
        """invert=True means low values are bad (coverage floors)."""
        if invert:
            status = "fail" if value < fail else "warn" if value < warn else "pass"
        else:
            status = "fail" if value > fail else "warn" if value > warn else "pass"
        gates.append({"gate": name, "value": value, "warn_at": warn,
                      "fail_at": fail, "status": status})

    gate("rows_nonempty", metrics["rows"], warn=1, fail=0, invert=True)
    gate("name_missing_pct", metrics["name_missing_pct"], warn=0.1, fail=1.0)
    gate("state_invalid_pct", metrics["state_invalid_pct"], warn=2.0, fail=10.0)
    gate("geo_outside_us_pct", metrics["geo_outside_us_pct"], warn=0.5, fail=2.0)
    gate("closed_pct", metrics["closed_pct"], warn=10.0, fail=25.0)
    gate("confidence_missing_pct", metrics["confidence_missing_pct"],
         warn=1.0, fail=5.0)
    for field, (fail_floor, warn_floor) in floors.items():
        gate(f"coverage_{field}_pct", metrics["coverage_pct"][field],
             warn=warn_floor, fail=fail_floor, invert=True)
    if metrics.get("dedupe"):
        gate("merged_pct", metrics["dedupe"]["merged_pct"], warn=5.0, fail=15.0)
    if metrics["candidate_category_rows"]:
        gates.append({
            "gate": "candidate_categories_unverified",
            "value": metrics["candidate_category_rows"],
            "warn_at": 0, "fail_at": None, "status": "warn",
            "note": "Rows mapped via unverified taxonomy names; confirm "
                    "with category probe before trusting trade counts.",
        })
    if previous and previous.get("rows"):
        delta_pct = round(100 * (metrics["rows"] - previous["rows"])
                          / previous["rows"], 2)
        gate("row_count_delta_pct_abs", abs(delta_pct), warn=10.0, fail=25.0)
        for field in ("phone", "website", "email"):
            prev_cov = previous.get("coverage_pct", {}).get(field)
            if prev_cov is not None:
                gate(f"coverage_delta_{field}_pts",
                     round(abs(metrics["coverage_pct"][field] - prev_cov), 2),
                     warn=5.0, fail=15.0)
    return gates


def quality_report(records: list[dict], dedupe_stats: dict | None = None,
                   previous: dict | None = None,
                   coverage_floors: dict | None = None) -> dict:
    metrics = compute_metrics(records, dedupe_stats)
    gates = evaluate_gates(metrics, previous, coverage_floors)
    verdict = ("fail" if any(g["status"] == "fail" for g in gates)
               else "warn" if any(g["status"] == "warn" for g in gates)
               else "pass")
    return {"verdict": verdict, "metrics": metrics, "gates": gates}
