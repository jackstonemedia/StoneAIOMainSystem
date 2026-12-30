"""Bulk-first owner enrichment tests: fixtures only, zero network, $0.

Run: python3 -m unittest scripts.lead-database.tests.test_owner_bulk
 or: python3 -m unittest discover -s scripts/lead-database/tests -p 'test_owner_bulk.py'
"""
import os
import sqlite3
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from lead_db.owner_bulk import (BULK_SOURCES, CLAIM_GRAPH_DDL,
                                PaidWaterfallGate, assert_bulk_only,
                                classify_email, hash_identifier,
                                infer_owner_emails, localpart_shape,
                                measure_coverage, resolve_claims)


class NoNetworkTest(unittest.TestCase):
    def test_module_imports_no_network_stack(self):
        path = os.path.join(os.path.dirname(__file__), "..", "lead_db",
                            "owner_bulk.py")
        src = open(path).read()
        for banned in ("import socket", "import urllib", "import http",
                       "import requests", "urlopen", "socket."):
            self.assertNotIn(banned, src, f"live-network code banned: {banned}")


class ClassifyTest(unittest.TestCase):
    def test_classes(self):
        self.assertEqual(classify_email(None), "missing")
        self.assertEqual(classify_email("not-an-email"), "invalid")
        self.assertEqual(classify_email("info@acmeplumbing.com",
                                        "acmeplumbing.com"), "generic")
        self.assertEqual(classify_email("estimates@acmeplumbing.com",
                                        "acmeplumbing.com"), "generic")
        self.assertEqual(classify_email("mike@gmail.com",
                                        "acmeplumbing.com"),
                         "freemail_personal_like")
        self.assertEqual(classify_email("mike@acmeplumbing.com",
                                        "acmeplumbing.com"),
                         "own_domain_personal_like")
        self.assertEqual(classify_email("mike@other.com",
                                        "acmeplumbing.com"),
                         "other_domain_personal_like")

    def test_shapes(self):
        self.assertEqual(localpart_shape("john.smith@x.com"), "first.last")
        self.assertEqual(localpart_shape("j.smith@x.com"), "initial.last")
        self.assertEqual(localpart_shape("john@x.com"), "single_token")
        self.assertEqual(localpart_shape("info@x.com"), "generic")


class BulkRegistryTest(unittest.TestCase):
    def test_build_sources_are_bulk_only(self):
        for s in BULK_SOURCES:
            if s.verdict == "build":
                assert_bulk_only(s)  # must not raise

    def test_non_bulk_and_blocked_sources_fail_closed(self):
        for s in BULK_SOURCES:
            if s.verdict not in ("build", "later"):
                with self.assertRaises(ValueError):
                    assert_bulk_only(s)

    def test_common_crawl_is_counsel_gated(self):
        cc = next(s for s in BULK_SOURCES if s.key == "common_crawl")
        self.assertEqual(cc.verdict, "counsel_first")
        with self.assertRaises(ValueError):
            assert_bulk_only(cc)

    def test_cslb_blocked_paid_and_no_names(self):
        cslb = next(s for s in BULK_SOURCES if s.key == "ca_cslb")
        self.assertEqual(cslb.verdict, "blocked_cost")


class InferenceTest(unittest.TestCase):
    def test_labeled_inferred_and_capped(self):
        cands = infer_owner_emails("John", "Smith", "acmeplumbing.com")
        self.assertTrue(cands)
        for c in cands:
            self.assertEqual(c.label, "inferred")
            self.assertLessEqual(c.confidence, 0.85)
            self.assertTrue(c.email.endswith("@acmeplumbing.com"))

    def test_pattern_evidence_reranks(self):
        plain = infer_owner_emails("John", "Smith", "acme.com")
        evidenced = infer_owner_emails(
            "John", "Smith", "acme.com",
            domain_pattern_evidence={"first.last": 9, "single_token": 1})
        fl = next(c for c in evidenced if c.pattern == "{first}.{last}")
        fl_plain = next((c for c in plain if c.pattern == "{first}.{last}"),
                        None)
        self.assertTrue(fl_plain is None or fl.confidence > fl_plain.confidence)

    def test_published_candidate_never_relabeled_inferred(self):
        cands = infer_owner_emails(
            "John", "Smith", "acme.com",
            published_emails_on_domain={"john@acme.com"})
        self.assertNotIn("john@acme.com", [c.email for c in cands])

    def test_freemail_domain_refused(self):
        self.assertEqual(infer_owner_emails("John", "Smith", "gmail.com"), [])


class ClaimGraphTest(unittest.TestCase):
    def test_ddl_creates_tables(self):
        con = sqlite3.connect(":memory:")
        con.executescript(CLAIM_GRAPH_DDL)
        names = {r[0] for r in con.execute(
            "SELECT name FROM sqlite_master WHERE type='table'")}
        self.assertTrue({"owner_claims", "owner_outcomes",
                         "owner_suppressions"} <= names)

    def test_user_claim_beats_bulk_and_suppressed_never_wins(self):
        claims = [
            {"source_key": "fl_sunbiz", "confidence": 0.9,
             "observed_at": "2026-12-01", "status": "active",
             "person_name": "Bulk Officer"},
            {"source_key": "stone_user_claim", "confidence": 0.8,
             "observed_at": "2026-12-02", "status": "active",
             "person_name": "Claimed Owner"},
            {"source_key": "stone_user_claim", "confidence": 1.0,
             "observed_at": "2026-12-03", "status": "suppressed",
             "person_name": "Suppressed"},
        ]
        self.assertEqual(resolve_claims(claims)["person_name"], "Claimed Owner")
        self.assertIsNone(resolve_claims(
            [dict(claims[0], status="disputed")]))

    def test_hash_identifier_stable(self):
        self.assertEqual(hash_identifier(" John@Acme.com "),
                         hash_identifier("john@acme.com"))


class PaidGateTest(unittest.TestCase):
    def test_default_blocked_zero_spend(self):
        result = PaidWaterfallGate().attempt("any", "thing")
        self.assertEqual(result["status"], "blocked")
        self.assertEqual(result["spent_cents"], 0)

    def test_every_gate_must_open_and_still_no_provider(self):
        gate = PaidWaterfallGate(kill_switch_on=False, budget_cap_cents=100,
                                 jack_exact_approval=True,
                                 terms_verified=True)
        self.assertEqual(gate.attempt()["reason"], "NO_PROVIDER_WIRED")


class MeasureTest(unittest.TestCase):
    def test_measure_coverage_on_fixture(self):
        with tempfile.TemporaryDirectory() as td:
            path = os.path.join(td, "lead.db")
            con = sqlite3.connect(path)
            con.execute("""CREATE TABLE lead_businesses_live (
                trade TEXT, showable INTEGER, email TEXT,
                email_generic INTEGER, email_freemail INTEGER,
                phone TEXT, website TEXT, domain TEXT)""")
            con.executemany(
                "INSERT INTO lead_businesses_live VALUES (?,?,?,?,?,?,?,?)",
                [("plumbing", 1, "info@a.com", 1, 0, "555", "https://a.com", "a.com"),
                 ("plumbing", 1, "mike@gmail.com", 0, 1, "555", None, None),
                 ("hvac", 1, None, 0, 0, None, "https://b.com", "b.com"),
                 ("hvac", 0, "x@b.com", 0, 0, "555", "https://b.com", "b.com"),
                 (None, 1, "y@c.com", 0, 0, "555", "https://c.com", "c.com")])
            con.commit(); con.close()
            m = measure_coverage(path)
            self.assertEqual(m["showable_home_services"], 3)
            self.assertEqual(m["email"], 2)
            self.assertEqual(m["no_email_but_domain"], 1)
            self.assertEqual(m["email_classes"]["generic"], 1)
            self.assertEqual(m["email_classes"]["freemail_personal_like"], 1)


if __name__ == "__main__":
    unittest.main()
