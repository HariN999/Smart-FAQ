import os
import unittest
from unittest.mock import patch
from uuid import uuid4

from pymongo import MongoClient

from admin_api_case import AdminApiCase


@unittest.skipUnless(os.environ.get("SMARTFAQ_TEST_MONGO_URI"), "requires a test MongoDB URI")
class PublicAskTests(AdminApiCase):
    def test_only_requested_projects_published_answers_are_ranked(self):
        import chatbot

        mongo = MongoClient(os.environ["SMARTFAQ_TEST_MONGO_URI"], serverSelectionTimeoutMS=3000)
        db = mongo["smartfaq_test_" + uuid4().hex]
        self.addCleanup(mongo.close)
        self.addCleanup(mongo.drop_database, db.name)
        question = "How do I get started?"
        db.faqs.insert_many([
            {"project_id": "saaram", "question": question, "answer": "Choose a news article.", "published": True},
            {"project_id": "research", "question": question, "answer": "Choose a paper.", "published": True},
            {"project_id": "default", "question": question, "answer": "Open the dashboard."},
        ])

        def ask(**fields):
            response = self.client.post("/ask", json={"question": question, **fields})
            self.assertEqual(response.status_code, 200)
            return response.json()["answer"]

        with patch.object(chatbot, "faq_collection", db.faqs), patch.object(
            self.api, "get_best_faq", chatbot.get_best_faq
        ):
            self.assertEqual(ask(project_id="saaram"), "Choose a news article.")
            self.assertEqual(ask(project_id="research"), "Choose a paper.")
            self.assertEqual(ask(), "Open the dashboard.")
            db.faqs.update_one({"project_id": "saaram"}, {"$set": {"published": False}})
            self.assertEqual(ask(project_id="saaram"), self.api.LOW_CONFIDENCE_MESSAGE)
            self.assertEqual(ask(project_id="unknown"), self.api.LOW_CONFIDENCE_MESSAGE)
