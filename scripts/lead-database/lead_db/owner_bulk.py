"""Bulk-first owner enrichment: OFFLINE ONLY. Zero approval, zero spend.

Hard rules (Jack, 2026-12-29, after >=30 per-site approval prompts):
  * Live per-website crawling is PERMANENTLY BANNED. This module imports no
    network stack at all (no socket/urllib/http) and a test asserts that.
  * $0: no accounts, keys, paid providers, production writes, or merges.
  * Only single bulk-file sources (one download per source per refresh,
    from an allowlisted publisher host) may ever feed this layer, and even
    those downloads are a separate, explicitly-approved step. This module
    only *registers* sources and processes files already on disk.
  * Paid waterfall on unlock: mocked/blocked, kill switch ON, cap $0
    (mirrors api/services/lead-database/provider-gate.ts). Enabling it
    requires Jack's exact approval of provider + amount + terms, later.

Layers (see docs/lead-database-owner-enrichment-bulk.md):
  L0 published contacts already in Overture (measured locally)
  L1 bulk public files: state registries / license boards / permits /
     NPPES / FMCSA / SAM (officer/owner/POC names)
  L2 Common Crawl offline extraction -- BLOCKED pending counsel: CC Terms
     of Use s2(l) prohibit harvesting personal information for use
     separately from the crawled content. Design only; do not build.
  L3 email pattern inference + offline verification, always labeled
     "inferred", never presented as published/verified-deliverable
  L4 claimed-owner / outcome graph (Stone users confirm/correct owners;
     outcomes feed confidence) -- the compounding owned asset
  L5 paid waterfall on unlock only, after exact approval (blocked, $0)
"""
from __future__ import annotations

import hashlib
import re
import sqlite3
from dataclasses import dataclass, field

# ---------------------------------------------------------------- L0 classify

GENERIC_LOCALPARTS = frozenset({
    "info", "contact", "sales", "office", "admin", "support", "hello",
    "service", "services", "estimates", "estimate", "quotes", "quote",
    "booking", "bookings", "scheduling", "dispatch", "team", "mail",
    "inquiries", "inquiry", "customerservice", "customer-service", "help",
    "billing", "jobs", "careers", "hr", "orders", "reservations",
    "appointments", "noreply", "no-reply", "webmaster", "owner", "manager",
    "reception", "frontdesk", "front-desk", "general", "enquiries",
})

FREEMAIL_DOMAINS = frozenset({
    "gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "aol.com",
    "icloud.com", "live.com", "msn.com", "comcast.net", "att.net",
    "verizon.net", "sbcglobal.net", "cox.net", "charter.net", "earthlink.net",
    "protonmail.com", "proton.me", "ymail.com", "rocketmail.com",
})

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def classify_email(email: str | None, business_domain: str | None = None) -> str:
    """One of: missing, invalid, generic, freemail_personal_like,
    own_domain_personal_like, other_domain_personal_like.

    "Personal-like" is a shape heuristic only (local-part is not a known
    generic mailbox). It does NOT prove the mailbox belongs to the owner.
    """
    if not email or not email.strip():
        return "missing"
    email = email.strip().lower()
    if not _EMAIL_RE.match(email):
        return "invalid"
    local, _, domain = email.partition("@")
    base = local.split("+")[0]
    if base in GENERIC_LOCALPARTS:
        return "generic"
    if domain in FREEMAIL_DOMAINS:
        return "freemail_personal_like"
    if business_domain and domain == business_domain.strip().lower():
        return "own_domain_personal_like"
    return "other_domain_personal_like"


def localpart_shape(email: str | None) -> str:
    """Pattern shape of a local-part, for pattern-evidence counting."""
    if not email or "@" not in email:
        return "missing"
    local = email.strip().lower().split("@")[0].split("+")[0]
    if local in GENERIC_LOCALPARTS:
        return "generic"
    if re.fullmatch(r"[a-z]\.[a-z]+", local):
        return "initial.last"
    if re.fullmatch(r"[a-z]+\.[a-z]+", local):
        return "first.last"
    if re.fullmatch(r"[a-z]+_[a-z]+", local):
        return "underscore_name"
    if re.fullmatch(r"[a-z]{2,}", local):
        return "single_token"
    if re.fullmatch(r"[a-z]+[0-9]+", local):
        return "alpha_digits"
    return "other"


# ------------------------------------------------------- L1 bulk source registry

@dataclass(frozen=True)
class BulkSource:
    key: str
    publisher: str
    access_mode: str          # bulk_file | bulk_sftp | socrata_export | api_key_required | per_record_only | paid_order
    owner_fields: str         # officer/owner/POC fields present, or "none"
    terms: str
    size_note: str
    verdict: str              # build | later | blocked_terms | blocked_cost | blocked_no_owner_fields | counsel_first
    notes: str = ""


# Inventory measured from publisher docs/search 2026-12-29; NOTHING was
# downloaded for this redesign (any fetch risking approval prompts is out).
BULK_SOURCES: tuple[BulkSource, ...] = (
    BulkSource("overture_places", "Overture Maps Foundation",
               "bulk_file", "none (business contacts only)",
               "CDLA-Permissive-2.0 / Apache-2.0 (places theme); attribution",
               "already local: 20,093,995 US rows",
               "build", "L0. Already loaded; zero new fetch."),
    BulkSource("fl_sunbiz", "Florida Div. of Corporations (Sunbiz)",
               "bulk_sftp", "up to 6 officers/managers + registered agent",
               "public records; free public SFTP, no account",
               "quarterly cordata.zip ~1.8GB / ~13M records + daily files (unverified)",
               "build", "Best state registry: officers at scale, one bulk file."),
    BulkSource("ct_business", "Connecticut SOTS (data.ct.gov)",
               "socrata_export", "principals (officers/directors) + agents",
               "state open-data terms; check before redistribution",
               "4 joined datasets, daily (unverified size)",
               "build", "Principals file joins on business_id."),
    BulkSource("il_business", "Illinois SOS (Business Data Transparency Act)",
               "bulk_file", "managers + agents",
               "statutory free daily files (verify terms)",
               "daily corp + LLC files (unverified size)",
               "build", ""),
    BulkSource("pa_business", "Pennsylvania Dept. of State (data.pa.gov)",
               "socrata_export", "listed parties/officers",
               "state open-data terms; check before redistribution",
               "unverified size", "later", "No status field reported."),
    BulkSource("ny_corporations", "New York DOS (data.ny.gov)",
               "socrata_export", "chairman/CEO + agent only (partial)",
               "NY open-data terms",
               "~4.3M active corporations (unverified)",
               "later", "Active only; thin officer data."),
    BulkSource("co_business", "Colorado SOS (data.colorado.gov)",
               "socrata_export", "none (registered agent only)",
               "state open-data terms", "~3.2M entities (unverified)",
               "blocked_no_owner_fields", "Useful for entity match, not owners."),
    BulkSource("or_business", "Oregon Corporation Division (data.oregon.gov)",
               "socrata_export", "authorized representative + agent",
               "state open-data terms", "~1.6M active (unverified)",
               "later", "One row per associated name; group by registry_number."),
    BulkSource("tx_franchise", "Texas Comptroller (data.texas.gov)",
               "socrata_export", "none (franchise-tax holders, not SOS)",
               "state open-data terms", "~3.6M holders (unverified)",
               "blocked_no_owner_fields", "Entity match only."),
    BulkSource("ca_bizfile", "California SOS bizfile",
               "paid_order", "managers/members in statements of information; SOS collects no ownership info",
               "bulk order via portal; fees unverified",
               "unverified", "blocked_cost",
               "$0 rule: no paid bulk order without Jack exact approval."),
    BulkSource("de_corporations", "Delaware Div. of Corporations",
               "per_record_only", "agent only for most LLCs",
               "paid subscription / approved-vendor bulk",
               "n/a", "blocked_cost", "No free bulk product."),
    BulkSource("fl_dbpr_construction", "Florida DBPR Construction Industry Licensing Board",
               "bulk_file", "licensee name (individual) + DBA; some files include email/phone",
               "FL ch.119 public records; free weekly download files",
               "construction file ~47MB / ~280k records (unverified)",
               "build", "Qualifier != owner; label as licensee/qualifier."),
    BulkSource("az_roc", "Arizona Registrar of Contractors",
               "bulk_file", "qualifying party name",
               "public posting list CSV, daily",
               "~58.8k active contractors / ~12MB (unverified)",
               "build", "Contractors only."),
    BulkSource("tx_tdlr", "Texas Dept. of Licensing & Regulation",
               "bulk_file", "licensee name (individuals last-name-first)",
               "free daily license data downloads",
               "all-licenses file ~1.01M rows (unverified)",
               "build", "Covers electrical/HVAC etc. licensees."),
    BulkSource("ca_cslb", "California Contractors State License Board",
               "paid_order", "NONE in bulk file: 'NO BUSINESS PERSONNEL NAMES OR EMAIL ADDRESSES ARE PROVIDED'",
               "$245 non-refundable custom order (form rev. 06/2026)",
               "Excel delivery, up to 30 working days",
               "blocked_cost",
               "Paid AND no personnel names: worst of both. Per-record lookup is banned live crawling."),
    BulkSource("nppes", "CMS NPPES",
               "bulk_file", "authorized official name/title/phone (Type 2 orgs); individual provider name (Type 1); NO email column",
               "FOIA public dissemination; free monthly full + weekly incremental",
               "monthly V2 zip ~1.1GB, ~9.95M rows x 330 cols (unverified)",
               "later", "Healthcare vertical only; zero home-services value."),
    BulkSource("fmcsa_census", "FMCSA Company Census (DOT Data Portal)",
               "bulk_file", "company officer names (2), phone, email",
               "free open data, daily full file; Socrata export",
               "~4.54M USDOT rows x 147 cols (unverified)",
               "later", "Trucking/moving vertical; officer+email is gold there."),
    BulkSource("sam_public_extract", "GSA SAM.gov public entity extract",
               "api_key_required", "govt business POC + alt POC name/title/phone/email; NAICS",
               "FOIA public extract, monthly; download needs SAM.gov account + API key",
               "monthly zip ~149MB (unverified)",
               "blocked_cost",
               "Account/key creation is out under $0/no-accounts rule until Jack approves. GovCon vertical only."),
    BulkSource("city_permits_socrata", "City/county open-data permit feeds (Socrata)",
               "socrata_export", "contractor company name; sometimes applicant/owner names (do NOT harvest homeowner names)",
               "per-city terms; some forbid commercial use of individual lists (e.g. Seattle)",
               "per-city, daily; dozens of feeds to normalize",
               "counsel_first",
               "Activity signal + contractor-name match only; per-city terms review required before any ingest."),
    BulkSource("common_crawl", "Common Crawl Foundation",
               "bulk_file", "published emails/owner names in archived pages (WAT/WET/WARC)",
               "ToU s2(l): no collecting/harvesting personal information for use separately from crawled content; rights stay with site owners; counsel recommended",
               "monthly crawl ~2.2B pages; WAT ~14TiB compressed; columnar URL index ~0.21TiB",
               "counsel_first",
               "BLOCKED for owner-email extraction until counsel clears s2(l). Design documented, not built."),
)

ALLOWED_ACCESS_MODES = frozenset({"bulk_file", "bulk_sftp", "socrata_export"})


def assert_bulk_only(source: BulkSource) -> None:
    """Fail closed: anything that is not a single bulk download is banned.

    Per-record lookups, search-UI scraping and live website crawling are
    permanently banned (approval-prompt flood, 2026-12-29).
    """
    if source.access_mode not in ALLOWED_ACCESS_MODES:
        raise ValueError(
            f"{source.key}: access_mode={source.access_mode!r} is not bulk; "
            "per-record/live access is permanently banned")
    if source.verdict not in ("build", "later"):
        raise ValueError(f"{source.key}: verdict={source.verdict!r}; not cleared to ingest")


# ------------------------------------------------- L3 pattern inference (offline)

# Ranked by observed prevalence in small-business domains generally;
# local shape evidence (2026-12-29, showable home-services emails):
# single_token dominates, first.last is rare (1.8% own-domain). Priors are
# therefore weak -- inference is a labeled guess, never a verified contact.
PATTERN_TEMPLATES: tuple[tuple[str, float], ...] = (
    ("{first}", 0.30),
    ("{first}.{last}", 0.22),
    ("{f}{last}", 0.16),
    ("{first}{last}", 0.10),
    ("{f}.{last}", 0.07),
    ("{last}", 0.05),
    ("{first}_{last}", 0.04),
    ("{first}{l}", 0.03),
    ("{last}.{first}", 0.03),
)


def _clean_name_token(token: str) -> str:
    return re.sub(r"[^a-z]", "", (token or "").lower())


@dataclass
class InferredEmail:
    email: str
    pattern: str
    confidence: float
    label: str = "inferred"          # NEVER "published" or "verified"
    evidence: list[str] = field(default_factory=list)


def infer_owner_emails(first: str, last: str, domain: str,
                       domain_pattern_evidence: dict[str, int] | None = None,
                       published_emails_on_domain: set[str] | None = None,
                       limit: int = 3) -> list[InferredEmail]:
    """Rank candidate owner emails from a known owner name + business domain.

    Offline verification only (no DNS/SMTP/network -- that would be live
    probing and is banned):
      * candidate already in the published corpus -> it is published, not
        inferred; caller must use the published record instead (skipped here)
      * domain has published personal-like emails whose shape matches a
        template -> that template's confidence rises (pattern evidence)
      * generic-only domain -> confidence capped low (no personal pattern seen)
    Confidence is a ranking score, NOT a deliverability probability.
    """
    first_c, last_c = _clean_name_token(first), _clean_name_token(last)
    domain = (domain or "").strip().lower()
    if not first_c or not last_c or "." not in domain or domain in FREEMAIL_DOMAINS:
        return []
    evidence = domain_pattern_evidence or {}
    published = {e.lower() for e in (published_emails_on_domain or set())}
    total_evidence = sum(evidence.values())
    out: list[InferredEmail] = []
    for template, prior in PATTERN_TEMPLATES:
        local = template.format(first=first_c, last=last_c,
                                f=first_c[0], l=last_c[0])
        email = f"{local}@{domain}"
        if email in published:
            continue  # published beats inferred; never relabel
        shape = localpart_shape(email)
        hits = evidence.get(shape, 0)
        conf = prior
        notes = [f"prior:{template}"]
        if total_evidence:
            # Laplace-smoothed share of this shape among domain's published
            # personal-like emails; blends with prior, never reaches 1.
            share = (hits + 1) / (total_evidence + len(PATTERN_TEMPLATES))
            conf = 0.5 * prior + 0.5 * share
            notes.append(f"domain_pattern_evidence:{shape}={hits}/{total_evidence}")
        else:
            conf *= 0.6
            notes.append("no_domain_pattern_evidence:confidence_discounted")
        out.append(InferredEmail(email=email, pattern=template,
                                 confidence=round(min(conf, 0.85), 4),
                                 evidence=notes))
    out.sort(key=lambda c: -c.confidence)
    return out[:limit]


# ------------------------------------------- L4 claimed-owner / outcome graph

CLAIM_GRAPH_DDL = """
CREATE TABLE IF NOT EXISTS owner_claims (
  claim_id TEXT PRIMARY KEY,
  gers_id TEXT NOT NULL,
  person_name TEXT NOT NULL,
  role TEXT NOT NULL,               -- owner|officer|manager|qualifier|poc|authorized_official|claimed_owner
  email TEXT,
  email_label TEXT,                 -- published|inferred|claimed|provider_licensed
  phone TEXT,
  source_key TEXT NOT NULL,         -- BULK_SOURCES key, or stone_user_claim, or outcome
  source_record_id TEXT,
  observed_at TEXT NOT NULL,
  confidence REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'active'  -- active|superseded|suppressed|disputed
);
CREATE INDEX IF NOT EXISTS idx_owner_claims_gers ON owner_claims(gers_id, status);
CREATE TABLE IF NOT EXISTS owner_outcomes (
  outcome_id TEXT PRIMARY KEY,
  claim_id TEXT NOT NULL REFERENCES owner_claims(claim_id),
  workspace_id TEXT NOT NULL,
  outcome TEXT NOT NULL,  -- confirmed_owner|wrong_person|bounced|replied|booked|opted_out|corrected
  corrected_name TEXT,
  corrected_email TEXT,
  reported_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS owner_suppressions (
  identifier_hash TEXT PRIMARY KEY,  -- sha256 of normalized email/phone/person+business
  scope TEXT NOT NULL,               -- global|workspace:<id>
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);
"""

# Source trust weights for resolving competing claims about the same person.
# A Stone user's confirmed claim/outcome outranks every bulk file; a bulk
# registry officer outranks pattern inference (which never creates a claim
# about identity, only about a mailbox guess).
SOURCE_TRUST = {
    "stone_user_claim": 1.00,
    "outcome": 0.95,
    "fl_sunbiz": 0.80, "ct_business": 0.80, "il_business": 0.80,
    "fl_dbpr_construction": 0.70, "az_roc": 0.70, "tx_tdlr": 0.70,
    "nppes": 0.75, "fmcsa_census": 0.75, "sam_public_extract": 0.75,
    "overture_places": 0.50,
    "pattern_inference": 0.25,
}


def hash_identifier(value: str) -> str:
    return hashlib.sha256(value.strip().lower().encode()).hexdigest()


def resolve_claims(claims: list[dict]) -> dict | None:
    """Pick the winning active claim: trust x confidence, newest breaks ties.

    Suppressed/disputed claims never win. Returns None if none are active.
    """
    active = [c for c in claims if c.get("status", "active") == "active"]
    if not active:
        return None
    def score(c):
        return (SOURCE_TRUST.get(c.get("source_key", ""), 0.4)
                * float(c.get("confidence", 0.5)),
                c.get("observed_at", ""))
    return max(active, key=score)


# ------------------------------------------------- L5 paid waterfall (blocked)

@dataclass(frozen=True)
class PaidWaterfallGate:
    """Mocked/blocked kill switch. $0 until Jack approves exact provider,
    amount, and signed terms allowing the intended use. No provider code
    exists behind this gate; attempt() always refuses."""
    kill_switch_on: bool = True
    budget_cap_cents: int = 0
    jack_exact_approval: bool = False
    terms_verified: bool = False

    def attempt(self, *_args, **_kwargs) -> dict:
        if self.kill_switch_on:
            return {"status": "blocked", "reason": "KILL_SWITCH_ON", "spent_cents": 0}
        if not self.jack_exact_approval:
            return {"status": "blocked", "reason": "NO_JACK_EXACT_APPROVAL", "spent_cents": 0}
        if not self.terms_verified:
            return {"status": "blocked", "reason": "TERMS_NOT_VERIFIED", "spent_cents": 0}
        if self.budget_cap_cents <= 0:
            return {"status": "blocked", "reason": "NO_GLOBAL_BUDGET_CAP", "spent_cents": 0}
        return {"status": "blocked", "reason": "NO_PROVIDER_WIRED", "spent_cents": 0}


# ------------------------------------------------------------- L0 measurement

def measure_coverage(db_path: str) -> dict:
    """Exact home-services coverage from the local lead index (read-only)."""
    con = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    try:
        con.execute("PRAGMA query_only=1")
        row = con.execute(
            """SELECT count(*),
                 sum(email IS NOT NULL AND email<>''),
                 sum(email_generic=1), sum(email_freemail=1),
                 sum(phone IS NOT NULL AND phone<>''),
                 sum(website IS NOT NULL AND website<>''),
                 sum((email IS NULL OR email='') AND domain IS NOT NULL AND domain<>'')
               FROM lead_businesses_live
               WHERE trade IS NOT NULL AND showable=1""").fetchone()
        classes: dict[str, int] = {}
        for email, domain in con.execute(
                """SELECT email, domain FROM lead_businesses_live
                   WHERE trade IS NOT NULL AND showable=1
                     AND email IS NOT NULL AND email<>''"""):
            cls = classify_email(email, domain)
            classes[cls] = classes.get(cls, 0) + 1
        n = row[0]
        pct = lambda v: round(100.0 * v / n, 2) if n else 0.0
        return {
            "showable_home_services": n,
            "email": row[1], "email_pct": pct(row[1]),
            "email_generic_flag": row[2], "email_freemail_flag": row[3],
            "phone": row[4], "phone_pct": pct(row[4]),
            "website": row[5], "website_pct": pct(row[5]),
            "no_email_but_domain": row[6],
            "email_classes": classes,
        }
    finally:
        con.close()
