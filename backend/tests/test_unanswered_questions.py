import os
import unittest
from datetime import datetime, timezone
from unittest.mock import patch
from uuid import uuid4

from pymongo import MongoClient
from pymongo.errors import AutoReconnect

from admin_api_case import AdminApiCase


class UnansweredQuestionTests(AdminApiCase):
    def test_inbox_write_failure_preserves_fallback(self):
        with patch.object(self.api, "get_best_faq", return_value=("No FAQs available", 0.0)), patch.object(
            self.api.unanswered_questions, "insert_one", side_effect=AutoReconnect()
        ), self.assertLogs(self.api.__name__, level="WARNING"):
            response = self.client.post("/ask", json={"question": "When?"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"answer": self.api.LOW_CONFIDENCE_MESSAGE, "confidence": 0.0})

    @unittest.skipUnless(os.environ.get("SMARTFAQ_TEST_MONGO_URI"), "requires a test MongoDB URI")
    def test_only_fallbacks_for_known_projects_create_records(self):
        import chatbot

        mongo = MongoClient(os.environ["SMARTFAQ_TEST_MONGO_URI"], tz_aware=True, serverSelectionTimeoutMS=3000)
        db = mongo["smartfaq_test_" + uuid4().hex]
        self.addCleanup(mongo.close)
        self.addCleanup(mongo.drop_database, db.name)
        db.projects.insert_many([{"_id": "default"}, {"_id": "research"}])
        question = "When does registration open?"

        def ask(**fields):
            response = self.client.post("/ask", json={"question": question, **fields})
            self.assertEqual(response.status_code, 200)
            return response.json()["answer"]

        with patch.object(chatbot, "faq_collection", db.faqs), patch.object(
            self.api, "get_best_faq", chatbot.get_best_faq
        ), patch.object(self.api, "project_collection", db.projects), patch.object(
            self.api, "unanswered_questions", db.unanswered_questions
        ):
            start = datetime.now(timezone.utc).replace(microsecond=0)
            self.assertEqual(ask(), self.api.LOW_CONFIDENCE_MESSAGE)
            self.assertEqual(ask(project_id="research"), self.api.LOW_CONFIDENCE_MESSAGE)
            self.assertEqual(ask(project_id="missing"), self.api.LOW_CONFIDENCE_MESSAGE)
            db.faqs.insert_one({"project_id": "research", "question": question, "answer": "Monday", "published": True})
            self.assertEqual(ask(project_id="research"), "Monday")

            url = "/admin/unanswered-questions"
            self.assertIn(self.client.get(url).status_code, (401, 403))
            headers = {"Authorization": "Bearer " + self.auth.create_token("operator")}
            for project in ("default", "research"):
                response = self.client.get(url, headers=headers, params={"project_id": project})
                self.assertEqual(response.status_code, 200)
                entry, = response.json()
                self.assertEqual(entry["question"], question)
                self.assertEqual(entry["id"], str(db.unanswered_questions.find_one({"project_id": project})["_id"]))

        records = list(db.unanswered_questions.find())
        self.assertCountEqual([row["project_id"] for row in records], ["default", "research"])
        for row in records:
            self.assertEqual(row["question"], question)
            self.assertLessEqual(start, row["received_at"])
            self.assertLessEqual(row["received_at"], datetime.now(timezone.utc))
