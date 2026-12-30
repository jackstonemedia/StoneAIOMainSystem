"""Unit tests: clean / category-map / dedupe / quality / download /
extract SQL / SQLite swap / parquet query SQL. Stdlib unittest only.

Run: python3 -m unittest discover -s scripts/lead-database/tests -v
"""
import os
import sqlite3
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from lead_db.categories import classify_name, map_category
from lead_db.clean import (clean_email, clean_phone, clean_row, clean_state,
                           clean_website, clean_zip, geohash, normalize_name)
from lead_db.dedupe import dedupe
from lead_db.download import download_file
from lead_db.extract import category_probe_sql, us_extract_sql
from lead_db.load_sqlite import (ensure_schema, load_staging, rollback,
                                 search, swap_staging_to_live)
from lead_db.name_index import (build_name_index, candidate_rowids,
                                index_meta, normalize_term)
from lead_db.quality import quality_report
from lead_db.query import parquet_search_sql

RELEASE = "2026-12-16.0"


def rec(**over):
    base = {"name": "Acme Painting LLC", "category": "painting",
            "address": "100 Main St", "city": "Austin", "state": "US-TX",
            "zip": "78701", "lat": 30.27, "lon": -97.74,
            "phone": "+15125550100", "website": "https://acmepaint.com",
            "email": "info@acmepaint.com", "confidence": 0.9}
    base.update(over)
    return clean_row(base, RELEASE)


class TestClean(unittest.TestCase):
    def test_phone_formats(self):
        self.assertEqual(clean_phone("(650) 423-0200"), ("+16504230200", True))
        self.assertEqual(clean_phone("1-650-423-0200"), ("+16504230200", True))
        self.assertEqual(clean_phone("+16504230200"), ("+16504230200", True))
        self.assertEqual(clean_phone("123"), (None, False))
        self.assertEqual(clean_phone(""), (None, False))
        # Invalid NANP area code: kept, flagged invalid.
        self.assertEqual(clean_phone("+10105550100"), ("+10105550100", False))

    def test_website_and_domain(self):
        self.assertEqual(clean_website("www.Example.com/"),
                         ("https://www.example.com", "example.com"))
        self.assertEqual(clean_website("http://sub.example.com/path"),
                         ("http://sub.example.com/path", "sub.example.com"))
        self.assertEqual(clean_website("not a url"), (None, None))
        self.assertEqual(clean_website(""), (None, None))

    def test_email_flags(self):
        info = clean_email("Info@Acme.com")
        self.assertEqual(info["email"], "info@acme.com")
        self.assertTrue(info["generic"])
        self.assertFalse(info["freemail"])
        self.assertTrue(clean_email("owner@gmail.com")["freemail"])
        self.assertFalse(clean_email("bogus")["valid"])

    def test_state_and_zip(self):
        self.assertEqual(clean_state("US-CA"), ("CA", True))
        self.assertEqual(clean_state("ca"), ("CA", True))
        self.assertEqual(clean_state("XX"), (None, False))
        self.assertEqual(clean_zip("94306-3314"), ("94306", "3314"))
        self.assertEqual(clean_zip("94306"), ("94306", None))
        self.assertEqual(clean_zip("2101"), ("02101", None))  # lost zero
        self.assertEqual(clean_zip(""), (None, None))

    def test_normalize_name_strips_legal_suffix(self):
        self.assertEqual(normalize_name("Acme Painting, LLC"), "acme painting")
        self.assertEqual(normalize_name("J & R Plumbing Inc"), "j r plumbing")

    def test_geohash_known_value(self):
        # Decodes back to ~(42.605, -5.603).
        self.assertEqual(geohash(42.6, -5.6, 5), "ezs42")
        self.assertIsNone(geohash(None, -5.6))
        self.assertIsNone(geohash(999, 0))

    def test_quality_tier_and_showable(self):
        self.assertEqual(rec()["quality_tier"], "A")
        self.assertEqual(rec()["showable"], 1)
        closed = rec(operating_status="permanently_closed")
        self.assertEqual(closed["quality_tier"], "C")
        self.assertEqual(closed["showable"], 0)  # stored, hidden
        self.assertEqual(rec(confidence=0.3)["quality_tier"], "C")
        self.assertEqual(rec(confidence=0.6)["quality_tier"], "B")


class TestCategories(unittest.TestCase):
    def test_verified_taxonomy_map(self):
        self.assertEqual(map_category("hvac_service")["trade"], "hvac")
        self.assertEqual(map_category("fence_and_gate_sales_service")["trade"],
                         "fence_deck")
        self.assertEqual(map_category("carpet_installation")["trade"], "flooring")

    def test_excluded_retail_never_rescued(self):
        m = map_category("paint_store", name="Acme Painting Supply")
        self.assertIsNone(m["trade"])
        self.assertEqual(m["trade_source"], "excluded")

    def test_generic_contractor_name_rescue(self):
        m = map_category("contractor", name="Sunrise Painting Co")
        self.assertEqual(m["trade"], "painting")
        self.assertEqual(m["trade_source"], "name_signal")
        m = map_category("contractor", name="Generic Builders")
        self.assertEqual(m["trade"], "general_contractor")

    def test_alternate_and_unmapped(self):
        m = map_category("something_else", alternates=["plumbing"])
        self.assertEqual((m["trade"], m["trade_source"]),
                         ("plumbing", "taxonomy_alternate"))
        m = map_category("restaurant", name="Taco Place")
        self.assertEqual((m["trade"], m["trade_source"]), (None, "unmapped"))

    def test_candidate_flagged(self):
        # electrician verified in release 2026-12-16.0 probe 2026-12-29;
        # electrical_contractor remains an unverified candidate.
        m = map_category("electrical_contractor")
        self.assertEqual(m["trade"], "electrical")
        self.assertTrue(m["candidate"])
        self.assertFalse(map_category("electrician")["candidate"])

    def test_classify_name(self):
        self.assertEqual(classify_name("Bay Area Fence Works")[0], "fence_deck")
        self.assertEqual(classify_name("Heating and Air Pros")[0], "hvac")
        self.assertEqual(classify_name("Mystery Holdings"), (None, None))


class TestDedupe(unittest.TestCase):
    def test_same_business_merges_and_fills(self):
        a = rec(id="gers-a", email="")
        b = rec(id="gers-b", confidence=0.6)
        out, stats = dedupe([a, b])
        self.assertEqual(len(out), 1)
        self.assertEqual(out[0]["gers_id"], "gers-a")  # higher confidence
        self.assertEqual(out[0]["email"], "info@acmepaint.com")  # filled
        self.assertEqual(out[0]["merged_gers_ids"], "gers-b")
        self.assertEqual(stats["merged_rows"], 1)

    def test_chain_locations_do_not_merge(self):
        # Same name + same phone, different zip/city = franchise locations.
        a = rec(zip="78701", city="Austin", address="100 Main St")
        b = rec(zip="75201", city="Dallas", address="900 Elm St")
        out, _ = dedupe([a, b])
        self.assertEqual(len(out), 2)

    def test_same_gers_id_merges(self):
        out, stats = dedupe([rec(id="same"), rec(id="same", zip="99999")])
        self.assertEqual(len(out), 1)
        self.assertIn("gers_id", stats["rule_hits"])

    def test_distinct_businesses_kept(self):
        out, _ = dedupe([rec(), rec(name="Beta Plumbing",
                                    category="plumbing")])
        self.assertEqual(len(out), 2)


class TestQuality(unittest.TestCase):
    def test_good_load_passes(self):
        report = quality_report([rec() for _ in range(10)],
                                {"merged_pct": 1.0})
        self.assertEqual(report["verdict"], "pass")

    def test_missing_names_fail(self):
        bad = [rec(name="") for _ in range(10)]
        self.assertEqual(quality_report(bad)["verdict"], "fail")

    def test_big_count_delta_warns_not_fails(self):
        prev = {"rows": 100, "coverage_pct": {"phone": 90, "website": 70,
                                              "email": 25}}
        report = quality_report([rec() for _ in range(113)], previous=prev)
        gates = {g["gate"]: g["status"] for g in report["gates"]}
        self.assertEqual(gates["row_count_delta_pct_abs"], "warn")


class FakeResponse:
    def __init__(self, body, status=200):
        self._body, self.status = body, status

    def read(self, n=-1):
        chunk, self._body = self._body[:n], self._body[n:]
        return chunk

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class TestDownloadResume(unittest.TestCase):
    def test_resume_from_part_file(self):
        with tempfile.TemporaryDirectory() as td:
            dest = os.path.join(td, "part.parquet")
            with open(dest + ".part", "wb") as fh:
                fh.write(b"01234")
            seen_headers = {}

            def opener(req):
                seen_headers.update(req.headers)
                return FakeResponse(b"56789", status=206)

            result = download_file("https://example.invalid/x", dest, 10,
                                   opener=opener, sleep=lambda s: None)
            self.assertEqual(result["status"], "downloaded")
            self.assertEqual(result["resumed_from"], 5)
            self.assertEqual(seen_headers.get("Range"), "bytes=5-")
            with open(dest, "rb") as fh:
                self.assertEqual(fh.read(), b"0123456789")

    def test_complete_file_skipped(self):
        with tempfile.TemporaryDirectory() as td:
            dest = os.path.join(td, "part.parquet")
            with open(dest, "wb") as fh:
                fh.write(b"0123456789")
            result = download_file("https://example.invalid/x", dest, 10,
                                   opener=lambda req: self.fail("no fetch"))
            self.assertEqual(result["status"], "skipped_complete")

    def test_server_ignoring_range_restarts_file(self):
        with tempfile.TemporaryDirectory() as td:
            dest = os.path.join(td, "part.parquet")
            with open(dest + ".part", "wb") as fh:
                fh.write(b"XXXXX")
            result = download_file(
                "https://example.invalid/x", dest, 10,
                opener=lambda req: FakeResponse(b"0123456789", status=200),
                sleep=lambda s: None)
            self.assertEqual(result["resumed_from"], 0)
            with open(dest, "rb") as fh:
                self.assertEqual(fh.read(), b"0123456789")


class TestExtractAndQuerySql(unittest.TestCase):
    def test_us_extract_sql_shape(self):
        sql = us_extract_sql("in.parquet", "out.parquet")
        self.assertIn("country = 'US'", sql)
        self.assertIn("COMPRESSION ZSTD", sql)
        self.assertIn("taxonomy.primary AS category", sql)

    def test_probe_sql(self):
        self.assertIn("GROUP BY 1", category_probe_sql("*.parquet"))

    def test_parquet_search_sql_escapes(self):
        sql = parquet_search_sql("b.parquet", trade="painting", state="tx",
                                 name_contains="o'brien")
        self.assertIn("trade = 'painting'", sql)
        self.assertIn("state = 'TX'", sql)
        self.assertIn("o''brien", sql)
        self.assertIn("showable = 1", sql)


class TestSqliteSwap(unittest.TestCase):
    def test_load_swap_search_rollback(self):
        with tempfile.TemporaryDirectory() as td:
            conn = sqlite3.connect(os.path.join(td, "lead.db"))
            ensure_schema(conn)
            load_staging(conn, [rec()])
            swap_staging_to_live(conn)
            rows = search(conn, trade="painting", state="TX")
            self.assertEqual(len(rows), 1)
            self.assertEqual(rows[0]["name"], "Acme Painting LLC")
            # Second load swaps; prev holds first load; rollback restores.
            load_staging(conn, [rec(name="Beta Painting"),
                                rec(name="Gamma Painting")])
            swap_staging_to_live(conn)
            self.assertEqual(len(search(conn, trade="painting")), 2)
            rollback(conn)
            self.assertEqual(len(search(conn, trade="painting")), 1)
            conn.close()


class TestNameIndex(unittest.TestCase):
    def _db_with_rows(self, td):
        db = os.path.join(td, "lead.db")
        conn = sqlite3.connect(db)
        ensure_schema(conn)
        load_staging(conn, [
            rec(name="Acme Painting LLC", confidence=0.9),
            rec(name="Beta Painting Pros", confidence=0.8),
            rec(name="Painting by Zoe", confidence=0.95, city="Dallas"),
            rec(name="O'Brien Plumbing", confidence=0.7),
            rec(name="The Paint Store", confidence=0.6),
            rec(name="Hidden Painting", confidence=0.99, phone="",
                website="", email=""),
        ])
        # Force one non-showable row regardless of clean_row's tiering.
        conn.execute("UPDATE lead_businesses_staging SET showable=0 "
                     "WHERE name='Hidden Painting'")
        conn.commit()
        swap_staging_to_live(conn)
        conn.close()
        return db

    def test_index_search_matches_like_scan(self):
        with tempfile.TemporaryDirectory() as td:
            db = self._db_with_rows(td)
            before = open(db, "rb").read()
            stats = build_name_index(db)
            # Source DB untouched by the build (rollback = delete sidecar).
            self.assertEqual(open(db, "rb").read(), before)
            self.assertEqual(stats["source_rows"], 6)
            self.assertEqual(stats["indexed_rows"], 6)
            self.assertEqual(index_meta(stats["index_path"])["version"], "2")
            conn = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
            for term in ("painting", "paint", "acme painting", "o'brien",
                         "the paint", "zzqx", "pa", "%", "PAINTING"):
                via_index = search(conn, name_contains=term, limit=50,
                                   name_index_path=stats["index_path"])
                via_like = search(conn, name_contains=term, limit=50)
                self.assertEqual([r["name"] for r in via_index],
                                 [r["name"] for r in via_like], term)
            # Confidence order + showable filter through the index.
            rows = search(conn, name_contains="painting", limit=50,
                          name_index_path=stats["index_path"])
            self.assertEqual([r["name"] for r in rows],
                             ["Painting by Zoe", "Acme Painting LLC",
                              "Beta Painting Pros"])
            # Combined filters still exact (batch refill path).
            rows = search(conn, name_contains="painting", city="Dallas",
                          name_index_path=stats["index_path"])
            self.assertEqual([r["name"] for r in rows], ["Painting by Zoe"])
            # Missing sidecar falls back to LIKE, same answer.
            rows = search(conn, name_contains="painting",
                          name_index_path=os.path.join(td, "nope.db"))
            self.assertEqual(len(rows), 3)
            conn.close()

    def test_normalize_and_short_terms(self):
        self.assertEqual(normalize_term("  O'Brien  Painting! "),
                         "o brien painting")
        self.assertEqual(normalize_term("%_"), "")
        self.assertIsNone(candidate_rowids("/nope.db", "painting", True, 5))
        with tempfile.TemporaryDirectory() as td:
            db = self._db_with_rows(td)
            idx = build_name_index(db)["index_path"]
            # <3 chars cannot use trigrams -> None (LIKE fallback).
            self.assertIsNone(candidate_rowids(idx, "pa", True, 5))
            self.assertTrue(candidate_rowids(idx, "painting", True, 5))


if __name__ == "__main__":
    unittest.main()
