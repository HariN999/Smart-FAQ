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
            self.api.unanswered_questions, "update_one", side_effect=AutoReconnect()
        ), self.assertLogs(self.api.__name__, level="WARNING"):
            response = self.client.post("/ask", json={"question": "When?"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"answer": self.api.LOW_CONFIDENCE_MESSAGE, "confidence": 0.0})

    @unittest.skipUnless(os.environ.get("INTELLIFAQ_TEST_MONGO_URI"), "requires a test MongoDB URI")
    def test_only_fallbacks_for_known_projects_create_records(self):
        import chatbot

        mongo = MongoClient(os.environ["INTELLIFAQ_TEST_MONGO_URI"], tz_aware=True, serverSelectionTimeoutMS=3000)
        db = mongo["intellifaq_test_" + uuid4().hex]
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
                self.assertEqual(entry["id"], str(db.unanswered_questions.find_one({"project_id": project})["generation"]))

        records = list(db.unanswered_questions.find())
        self.assertCountEqual([row["project_id"] for row in records], ["default", "research"])
        for row in records:
            self.assertEqual(row["question"], question)
            self.assertLessEqual(start, row["received_at"])
            self.assertLessEqual(row["received_at"], datetime.now(timezone.utc))

    @unittest.skipUnless(os.environ.get("INTELLIFAQ_TEST_MONGO_URI"), "requires a test MongoDB URI")
    def test_review_group_lifecycle(self):
        from bson import ObjectId

        mongo = MongoClient(os.environ["INTELLIFAQ_TEST_MONGO_URI"])
        db = mongo["intellifaq_test_" + uuid4().hex]
        self.addCleanup(mongo.close)
        self.addCleanup(mongo.drop_database, db.name)
        db.projects.insert_many([{"_id": "saaram"}, {"_id": "research"}])
        older = datetime(2026, 1, 1, tzinfo=timezone.utc)
        latest = datetime(2026, 1, 2, tzinfo=timezone.utc)
        for project, question, received in [
            ("saaram", "what is dune", older), ("saaram", " What  is Dune? ", latest),
            ("research", "What is Dune?", older), ("saaram", "Other question", latest),
        ]:
            db.unanswered.insert_one({"project_id": project, "question": question, "received_at": received})

        headers = {"Authorization": "Bearer " + self.auth.create_token("operator")}
        url = "/admin/unanswered-questions"

        def inbox(project):
            return self.client.get(url, params={"project_id": project}, headers=headers).json()

        def review(row, payload, project="saaram"):
            return self.client.post(f"{url}/{row['id']}/review", params={"project_id": project},
                                    headers=headers, json=payload)

        with patch.object(self.api, "project_collection", db.projects), patch.object(
            self.api, "unanswered_questions", db.unanswered
        ), patch.object(self.api, "faq_collection", db.faqs):
            dune, other = inbox("saaram")
            self.assertEqual(dune["count"], 2)
            self.assertEqual(datetime.fromisoformat(dune["received_at"]), latest)
            self.assertEqual(inbox("research")[0]["count"], 1)
            draft = {"action": "draft", "question": "What is Dune?", "answer": "A novel."}
            for action in (draft, {"action": "link", "faq_id": str(ObjectId())}, {"action": "dismiss"}):
                response = self.client.post(f"{url}/{dune['id']}/review", params={"project_id": "saaram"}, json=action)
                self.assertIn(response.status_code, (401, 403))
            self.assertEqual(review(dune, draft, "research").status_code, 404)
            foreign = db.faqs.insert_one({"project_id": "research", "question": "Other", "answer": "B"}).inserted_id
            self.assertEqual(review(dune, {"action": "link", "faq_id": str(foreign)}).status_code, 404)
            self.assertEqual(review(dune, {**draft, "answer": " "}).status_code, 422)
            with patch.object(self.api.faq_collection, "update_one", side_effect=AutoReconnect()):
                self.assertEqual(review(dune, draft).status_code, 503)
            self.assertEqual(inbox("saaram")[0]["count"], 2)
            for _ in range(2):
                self.assertEqual(review(dune, draft).status_code, 200)
            self.assertEqual(db.faqs.count_documents({"project_id": "saaram"}), 1)
            faq = db.faqs.find_one({"project_id": "saaram"})
            self.assertFalse(faq["published"])
            self.assertEqual(inbox("saaram"), [other])
            self.assertEqual(review(other, {"action": "link", "faq_id": str(faq["_id"])}).status_code, 200)
            self.assertEqual(inbox("saaram"), [])
            research, = inbox("research")
            self.assertEqual(review(research, {"action": "dismiss"}, "research").status_code, 200)
            self.assertEqual(inbox("research"), [])
            import chatbot
            with patch.object(chatbot, "faq_collection", db.faqs), patch.object(self.api, "get_best_faq", chatbot.get_best_faq):
                request = {"question": "What is Dune?", "project_id": "saaram"}
                for count in (1, 2):
                    self.assertEqual(self.client.post("/ask", json=request).json()["answer"], self.api.LOW_CONFIDENCE_MESSAGE)
                    reopened, = inbox("saaram")
                    self.assertEqual(reopened["count"], count)
                    self.assertNotEqual(reopened["id"], dune["id"])
                response = self.client.patch(f"/admin/faqs/{faq['_id']}/publication", params={"project_id": "saaram"},
                                             headers=headers, json={"published": True})
                self.assertEqual(response.status_code, 200)
                self.assertEqual(self.client.post("/ask", json=request).json()["answer"], "A novel.")

    @unittest.skipUnless(os.environ.get("INTELLIFAQ_TEST_MONGO_URI"), "requires a test MongoDB URI")
    def test_concurrent_submissions_import_and_draft_retries(self):
        from concurrent.futures import ThreadPoolExecutor
        import inbox

        mongo = MongoClient(os.environ["INTELLIFAQ_TEST_MONGO_URI"])
        db = mongo["intellifaq_test_" + uuid4().hex]
        self.addCleanup(mongo.close)
        self.addCleanup(mongo.drop_database, db.name)
        now = datetime.now(timezone.utc)
        db.inbox.insert_one({"project_id": "p", "question": "Dune?", "received_at": now})

        def submit(_):
            inbox.record(db.inbox, "p", "dune", now)
            inbox.open_groups(db.inbox, "p")

        with ThreadPoolExecutor(max_workers=4) as pool:
            list(pool.map(submit, range(12)))
            group, = inbox.open_groups(db.inbox, "p")
            self.assertEqual(group["count"], 13)
            decision = {"action": "draft", "question": "Dune?", "answer": "A novel."}

            def retry(_):
                return inbox.review(db.inbox, db.faqs, "p", group["id"], decision)

            list(pool.map(retry, range(8)))
        self.assertEqual(db.faqs.count_documents({}), 1)
        self.assertEqual(inbox.open_groups(db.inbox, "p"), [])
