import os
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch
from uuid import uuid4

from pymongo import MongoClient

import inbox
from inbox_retention import cleanup
from admin_api_case import AdminApiCase


class PrivacyResponseTests(AdminApiCase):
    def test_validation_never_echoes_input(self):
        for path, body in [
            ("/ask", {"question": ["visitor-secret"], "project_id": "project"}),
            ("/admin/login", {"username": "operator", "password": ["password-secret"]}),
            ("/ask", {"question": "q" * 1001 + "visitor-secret"}),
        ]:
            response = self.client.post(path, json=body)
            self.assertEqual(response.status_code, 422)
            self.assertNotIn("secret", response.text)

    def test_unexpected_errors_do_not_echo_or_log_sensitive_values(self):
        sensitive = "visitor-secret mongodb://user:password-secret@host Bearer token-secret"
        with patch.object(self.api, "get_best_faq", side_effect=ValueError(sensitive)):
            with self.assertLogs("private_errors", level="ERROR") as logs:
                response = self.client.post("/ask", json={"question": "visitor-secret"},
                                            headers={"Authorization": "Bearer token-secret"})
        self.assertEqual(response.status_code, 500)
        self.assertNotIn("secret", response.text + str(logs.output))
        self.assertNotIn("mongodb://", str(logs.output))


@unittest.skipUnless(os.environ.get("INTELLIFAQ_TEST_MONGO_URI"), "requires a test MongoDB URI")
class RetentionTests(unittest.TestCase):
    def setUp(self):
        self.client = MongoClient(os.environ["INTELLIFAQ_TEST_MONGO_URI"], serverSelectionTimeoutMS=3000)
        self.db = self.client["intellifaq_test_" + uuid4().hex]
        self.addCleanup(self.client.close)
        self.addCleanup(self.client.drop_database, self.db.name)
        self.now = datetime(2026, 12, 18, tzinfo=timezone.utc)

    def test_scoped_preview_apply_boundaries_and_review(self):
        coll = self.db.inbox
        old = self.now - timedelta(days=91)
        inbox.record(coll, "a", "Old open", old)
        inbox.record(coll, "b", "Old open", old)
        inbox.record(coll, "a", "Boundary", self.now - timedelta(days=90))
        inbox.record(coll, "a", "Pending", old)
        coll.update_one({"project_id": "a", "question": "Pending"}, {"$set": {"pending_draft": {"action": "draft"}}})
        inbox.record(coll, "a", "Reviewed", old)
        row = coll.find_one({"project_id": "a", "question": "Reviewed"})
        faq = self.db.faqs.insert_one({"project_id": "a", "published": True, "answer": "Keep"}).inserted_id
        inbox.review(coll, self.db.faqs, "a", str(row["generation"]), {"action": "link", "faq_id": str(faq)})
        self.assertIsNotNone(coll.find_one({"_id": row["_id"]})["reviewed_at"])
        coll.update_one({"_id": row["_id"]}, {"$set": {"reviewed_at": self.now - timedelta(days=31)}})
        coll.insert_one({"project_id": "a", "question": "Legacy", "received_at": old})
        coll.insert_one({"project_id": "a", "generation": "legacy", "count": 0, "question": "Old review"})
        self.assertEqual(cleanup(coll, "a", self.now), {"open": 1, "reviewed": 1})
        self.assertEqual(coll.count_documents({}), 7)
        self.assertEqual(cleanup(coll, "a", self.now, apply=True), {"open": 1, "reviewed": 1})
        self.assertEqual(cleanup(coll, "a", self.now, apply=True), {"open": 0, "reviewed": 0})
        self.assertIsNotNone(coll.find_one({"project_id": "b"}))
        self.assertIsNotNone(coll.find_one({"question": "Boundary"}))
        self.assertIsNotNone(coll.find_one({"question": "Pending"}))
        self.assertIsNotNone(coll.find_one({"question": "Legacy"}))
        self.assertIsNotNone(self.db.faqs.find_one({"_id": faq, "published": True}))

    def test_repeat_submission_reopens_and_clears_review_metadata(self):
        coll = self.db.inbox
        inbox.record(coll, "a", "Question?", self.now - timedelta(days=100))
        row = coll.find_one({"project_id": "a"})
        inbox.review(coll, self.db.faqs, "a", str(row["generation"]), {"action": "dismiss"})
        inbox.record(coll, "a", "question", self.now)
        reopened = coll.find_one({"project_id": "a"})
        self.assertEqual(reopened["count"], 1)
        self.assertNotIn("last_decision", reopened)
        self.assertNotIn("reviewed_at", reopened)
        self.assertEqual(cleanup(coll, "a", self.now, apply=True), {"open": 0, "reviewed": 0})

    def test_invalid_policy_rejected(self):
        for project, days in [("", 90), ("a", 0), ("a", -1)]:
            with self.assertRaises(ValueError):
                cleanup(self.db.inbox, project, self.now, open_days=days, apply=True)


if __name__ == "__main__":
    unittest.main()
