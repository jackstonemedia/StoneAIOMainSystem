"""Overture taxonomy -> Stone trade mapping.

Verified category names come from the Phase 0 sample extract
(2026-12-16.0 release, 4,686 rows). Candidate names were probed against release 2026-12-16.0 part-00000
on 2026-12-29: electrician, roofing, landscaping, cleaning_service
observed in US rows (verified=True); electrical_contractor,
roofing_contractor, landscape_contractor, house_cleaning not observed
in that part and remain flagged verified=False. Unmapped categories are stored as-is (trade=None) and
counted by the quality report -- never silently dropped.
"""
from __future__ import annotations

import re

# trade -> list of (overture taxonomy.primary, verified_in_phase0)
TRADE_CATEGORIES: dict[str, list[tuple[str, bool]]] = {
    "painting": [("painting", True)],
    "fence_deck": [
        ("fence_and_gate_sales_service", True),
        ("deck_and_railing_sales_service", True),
    ],
    "flooring": [("flooring_contractor", True), ("carpet_installation", True)],
    "plumbing": [("plumbing", True)],
    "hvac": [("hvac_service", True)],
    "remodeling": [
        ("kitchen_remodeling", True),
        ("bathroom_remodeling", True),
        ("altering_and_remodeling_contractor", True),
    ],
    "cleaning": [("carpet_cleaning", True), ("house_cleaning", False),
                 ("cleaning_service", True)],
    "general_contractor": [("contractor", True), ("building_contractor", True)],
    "handyman": [("handyman", True)],
    # Candidate home-service categories: verify against release taxonomy.
    "electrical": [("electrician", True), ("electrical_contractor", False)],
    "roofing": [("roofing_contractor", False), ("roofing", True)],
    "landscaping": [("landscaping", True), ("landscape_contractor", False)],
}

CATEGORY_TO_TRADE: dict[str, str] = {}
CANDIDATE_CATEGORIES: set[str] = set()
for _trade, _cats in TRADE_CATEGORIES.items():
    for _cat, _verified in _cats:
        CATEGORY_TO_TRADE[_cat] = _trade
        if not _verified:
            CANDIDATE_CATEGORIES.add(_cat)

# Retail / supply / generic categories Phase 0 deliberately excluded from
# the trade pool. Rows are still stored (store-all design); they simply
# get no Stone trade tag and are not name-rescued.
EXCLUDED_CATEGORIES = {
    "paint_store", "flooring_store", "carpet_store", "tile_store",
    "hvac_supplier", "home_improvement_store",
}

# Generic buckets where a name signal may rescue a specific trade.
# Phase 0 measured this pool at 1.7-2x the classified trade pool and
# taxonomy.alternates rescued 0 rows, so name is the only signal.
NAME_RESCUE_CATEGORIES = {
    "contractor", "building_contractor", "handyman",
    "altering_and_remodeling_contractor", "", None,
}

# Conservative keyword rules, checked in order. Word-boundary matched
# against the normalized business name.
_NAME_RULES: list[tuple[str, re.Pattern]] = [
    ("painting", re.compile(r"\b(painting|painters?|paint)\b")),
    ("fence_deck", re.compile(r"\b(fence|fencing|deck|decks|railing)\b")),
    ("flooring", re.compile(r"\b(flooring|floors?|hardwood|tile|carpet)\b")),
    ("plumbing", re.compile(r"\b(plumbing|plumbers?|drain|sewer)\b")),
    ("hvac", re.compile(r"\b(hvac|heating|furnace|air conditioning|cooling)\b")),
    ("electrical", re.compile(r"\b(electric|electrical|electricians?)\b")),
    ("roofing", re.compile(r"\b(roofing|roofers?|roofs?)\b")),
    ("landscaping", re.compile(r"\b(landscaping|landscape|lawn)\b")),
    ("cleaning", re.compile(r"\b(cleaning|maid|janitorial|pressure washing)\b")),
]


def classify_name(name: str | None) -> tuple[str | None, str | None]:
    """Return (trade, matched_keyword) from a business name, or (None, None)."""
    if not name:
        return None, None
    lowered = name.lower()
    for trade, pattern in _NAME_RULES:
        m = pattern.search(lowered)
        if m:
            return trade, m.group(1)
    return None, None


def map_category(
    category: str | None,
    alternates: list[str] | None = None,
    name: str | None = None,
) -> dict:
    """Map an Overture category to a Stone trade.

    Returns dict(trade, trade_source, candidate) where trade_source is
    one of: taxonomy_primary, taxonomy_alternate, name_signal,
    excluded, unmapped. Name-signal trades are inference and must be
    labeled as such anywhere they are displayed.
    """
    cat = (category or "").strip().lower() or None
    if cat in EXCLUDED_CATEGORIES:
        return {"trade": None, "trade_source": "excluded", "candidate": False}
    if cat in CATEGORY_TO_TRADE:
        trade = CATEGORY_TO_TRADE[cat]
        # Generic buckets still get a chance at a specific name rescue,
        # but the generic tag is kept if no signal fires.
        if cat in NAME_RESCUE_CATEGORIES:
            named, _kw = classify_name(name)
            if named:
                return {"trade": named, "trade_source": "name_signal",
                        "candidate": False}
        return {"trade": trade, "trade_source": "taxonomy_primary",
                "candidate": cat in CANDIDATE_CATEGORIES}
    for alt in alternates or []:
        alt = (alt or "").strip().lower()
        if alt in CATEGORY_TO_TRADE and alt not in NAME_RESCUE_CATEGORIES:
            return {"trade": CATEGORY_TO_TRADE[alt],
                    "trade_source": "taxonomy_alternate",
                    "candidate": alt in CANDIDATE_CATEGORIES}
    if cat in NAME_RESCUE_CATEGORIES:
        named, _kw = classify_name(name)
        if named:
            return {"trade": named, "trade_source": "name_signal",
                    "candidate": False}
    return {"trade": None, "trade_source": "unmapped", "candidate": False}
