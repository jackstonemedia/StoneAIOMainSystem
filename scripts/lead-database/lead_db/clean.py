"""Row cleaning / normalization for Overture Places records.

Stdlib only. Every function is pure and unit-tested. Cleaning never
invents data: unparseable values become None and set a flag so the
quality report can count them. Raw values are preserved by callers in
staging if needed; the slim search record carries cleaned fields plus
provenance (release, sources string).
"""
from __future__ import annotations

import hashlib
import re
from urllib.parse import urlparse

from .categories import map_category

US_STATES = {
    "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "DC", "FL", "GA",
    "HI", "ID", "IL", "IN", "IA", "KS", "KY", "LA", "ME", "MD", "MA",
    "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ", "NM", "NY",
    "NC", "ND", "OH", "OK", "OR", "PA", "RI", "SC", "SD", "TN", "TX",
    "UT", "VT", "VA", "WA", "WV", "WI", "WY", "PR", "VI", "GU", "AS",
    "MP", "UM",
}

_LEGAL_SUFFIXES = {
    "inc", "llc", "llp", "lp", "corp", "corporation", "co", "company",
    "ltd", "plc", "pc", "pa", "pllc", "dba",
}
_GENERIC_EMAIL_LOCALS = {
    "info", "contact", "office", "hello", "service", "sales", "support",
    "admin", "mail", "inquiries", "enquiries", "team", "help",
}
_FREEMAIL_DOMAINS = {
    "gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "aol.com",
    "icloud.com", "live.com", "msn.com", "comcast.net", "verizon.net",
    "att.net", "sbcglobal.net", "bellsouth.net",
}
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]{2,}$")


def normalize_name(name: str | None) -> str:
    """Lowercase alphanumeric name with legal suffixes stripped."""
    if not name:
        return ""
    tokens = re.sub(r"[^a-z0-9 ]", " ", name.lower()).split()
    while tokens and tokens[-1] in _LEGAL_SUFFIXES:
        tokens.pop()
    return " ".join(tokens)


def clean_phone(raw: str | None) -> tuple[str | None, bool]:
    """Return (E.164-ish phone, is_valid_nanp). US numbers get +1."""
    if not raw:
        return None, False
    digits = re.sub(r"\D", "", str(raw))
    # Strip a trailing extension that survived as extra digits is not
    # safely guessable; only accept clean 10/11-digit NANP or intl.
    if len(digits) == 10:
        digits = "1" + digits
    if len(digits) == 11 and digits.startswith("1"):
        area, exchange = digits[1:4], digits[4:7]
        valid = area[0] not in "01" and exchange[0] not in "01"
        return "+" + digits, valid
    if 7 <= len(digits) <= 15 and str(raw).strip().startswith("+"):
        return "+" + digits, False
    return None, False


def clean_website(raw: str | None) -> tuple[str | None, str | None]:
    """Return (normalized_url, domain). Bare domains get https://."""
    if not raw or not str(raw).strip():
        return None, None
    value = str(raw).strip()
    if "://" not in value:
        value = "https://" + value
    try:
        parsed = urlparse(value)
    except ValueError:
        return None, None
    host = (parsed.hostname or "").lower()
    if not host or "." not in host or " " in host:
        return None, None
    domain = host[4:] if host.startswith("www.") else host
    scheme = parsed.scheme.lower() if parsed.scheme.lower() in ("http", "https") else "https"
    path = parsed.path if parsed.path not in ("", "/") else ""
    return f"{scheme}://{host}{path}", domain


def clean_email(raw: str | None) -> dict:
    """Return dict(email, generic, freemail, valid)."""
    if not raw or not str(raw).strip():
        return {"email": None, "generic": False, "freemail": False, "valid": False}
    email = str(raw).strip().lower()
    if not _EMAIL_RE.match(email):
        return {"email": None, "generic": False, "freemail": False, "valid": False}
    local, _, domain = email.partition("@")
    return {
        "email": email,
        "generic": local.split(".")[0].split("-")[0] in _GENERIC_EMAIL_LOCALS
        or local in _GENERIC_EMAIL_LOCALS,
        "freemail": domain in _FREEMAIL_DOMAINS,
        "valid": True,
    }


def clean_state(raw: str | None) -> tuple[str | None, bool]:
    """'US-CA' -> 'CA'. Returns (state, was_valid)."""
    if not raw:
        return None, False
    value = str(raw).strip().upper()
    if value.startswith("US-"):
        value = value[3:]
    if value in US_STATES:
        return value, True
    return None, False


def clean_zip(raw: str | None) -> tuple[str | None, str | None]:
    """Return (zip5, zip4). Handles ZIP+4 and lost-leading-zero 4-digit."""
    if raw is None or str(raw).strip() == "":
        return None, None
    value = str(raw).strip()
    m = re.match(r"^(\d{5})(?:-(\d{4}))?$", value)
    if m:
        return m.group(1), m.group(2)
    digits = re.sub(r"\D", "", value)
    if len(digits) == 4:  # leading zero lost in a numeric source column
        return digits.zfill(5), None
    if len(digits) >= 5:
        return digits[:5], digits[5:9] or None
    return None, None


def clean_confidence(raw) -> float | None:
    try:
        value = float(raw)
    except (TypeError, ValueError):
        return None
    if value != value:  # NaN
        return None
    return min(1.0, max(0.0, value))


def clean_float(raw) -> float | None:
    try:
        value = float(raw)
    except (TypeError, ValueError):
        return None
    return None if value != value else value


_GEOHASH_ALPHABET = "0123456789bcdefghjkmnpqrstuvwxyz"


def geohash(lat: float | None, lon: float | None, precision: int = 6) -> str | None:
    """Standard geohash. Precision 6 ~= 1.2km x 0.6km cell."""
    if lat is None or lon is None:
        return None
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        return None
    lat_range, lon_range = [-90.0, 90.0], [-180.0, 180.0]
    out, bit_count, current, even = [], 0, 0, True
    while len(out) < precision:
        if even:
            mid = sum(lon_range) / 2
            if lon >= mid:
                current = (current << 1) | 1
                lon_range[0] = mid
            else:
                current = current << 1
                lon_range[1] = mid
        else:
            mid = sum(lat_range) / 2
            if lat >= mid:
                current = (current << 1) | 1
                lat_range[0] = mid
            else:
                current = current << 1
                lat_range[1] = mid
        even = not even
        bit_count += 1
        if bit_count == 5:
            out.append(_GEOHASH_ALPHABET[current])
            bit_count, current = 0, 0
    return "".join(out)


def quality_tier(confidence: float | None, operating_status: str | None,
                 has_phone: bool, has_website: bool) -> str:
    """A = strong, B = usable, C = stored but hidden from search.

    Store-all / flag-quality design (Phase 0 sizing): weak rows are
    kept for answerability, filtered at search time via showable.
    """
    if operating_status == "permanently_closed":
        return "C"
    conf = confidence or 0.0
    if conf >= 0.8 and (has_phone or has_website):
        return "A"
    if conf >= 0.5:
        return "B"
    return "C"


def dedupe_key(record: dict) -> str:
    """Stable location-aware key: normalized name + zip5 + street/phone."""
    street = re.sub(r"[^a-z0-9]", "", (record.get("address") or "").lower())
    basis = "|".join([
        record.get("normalized_name") or "",
        record.get("zip5") or "",
        street or (record.get("phone") or ""),
    ])
    return hashlib.sha1(basis.encode()).hexdigest()


def clean_row(raw: dict, release: str) -> dict:
    """Clean one raw Overture/sample row into the slim search record."""
    name = (raw.get("name") or "").strip() or None
    category = (raw.get("category") or raw.get("taxonomy_primary") or "").strip().lower() or None
    alternates = raw.get("alternates") or raw.get("taxonomy_alternates") or []
    if isinstance(alternates, str):
        alternates = [a.strip() for a in alternates.split(";") if a.strip()]
    mapping = map_category(category, alternates, name)
    phone, phone_valid = clean_phone(raw.get("phone"))
    website, domain = clean_website(raw.get("website"))
    email_info = clean_email(raw.get("email"))
    state, state_valid = clean_state(raw.get("state") or raw.get("region"))
    zip5, zip4 = clean_zip(raw.get("zip") or raw.get("postcode"))
    lat, lon = clean_float(raw.get("lat")), clean_float(raw.get("lon"))
    confidence = clean_confidence(raw.get("confidence"))
    status = (raw.get("operating_status") or "").strip().lower() or None
    city = (raw.get("city") or raw.get("locality") or "").strip() or None
    address = (raw.get("address") or raw.get("freeform") or "").strip() or None
    tier = quality_tier(confidence, status, bool(phone), bool(website))
    record = {
        "gers_id": (raw.get("id") or raw.get("gers_id") or None),
        "name": name,
        "normalized_name": normalize_name(name),
        "category": category,
        "basic_category": (raw.get("basic_category") or None),
        "trade": mapping["trade"],
        "trade_source": mapping["trade_source"],
        "trade_candidate": 1 if mapping["candidate"] else 0,
        "address": address,
        "city": city,
        "state": state,
        "state_valid": 1 if state_valid else 0,
        "zip5": zip5,
        "zip4": zip4,
        "lat": lat,
        "lon": lon,
        "geohash6": geohash(lat, lon, 6),
        "phone": phone,
        "phone_valid": 1 if phone_valid else 0,
        "website": website,
        "domain": domain,
        "email": email_info["email"],
        "email_generic": 1 if email_info["generic"] else 0,
        "email_freemail": 1 if email_info["freemail"] else 0,
        "confidence": confidence,
        "operating_status": status,
        "quality_tier": tier,
        "showable": 1 if (tier in ("A", "B") and name and (state or lat is not None)) else 0,
        "sources": raw.get("sources") or None,
        "release": release,
    }
    record["dedupe_key"] = dedupe_key(record)
    return record
