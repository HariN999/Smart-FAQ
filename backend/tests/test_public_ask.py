import os
import unittest
from unittest.mock import patch
from uuid import uuid4

from pymongo import MongoClient

from admin_api_case import AdminApiCase


class AskValidationTests(AdminApiCase):
    def test_invalid_inputs_skip_retrieval_and_capture(self):
        invalid = [
            {}, {"question": None}, {"question": ""}, {"question": "  \t"},
            {"question": " ? ? "}, {"question": "Hello", "project_id": ""},
            {"question": "Hello", "project_id": " \n "},
        ]
        for body in invalid:
            with self.subTest(body=body):
                response = self.client.post("/ask", json=body)
                self.assertEqual(response.status_code, 422)
        self.api.get_best_faq.assert_not_called()
        self.api.unanswered_questions.update_one.assert_not_called()

    def test_valid_questions_and_project_ids_are_preserved(self):
        with patch.object(self.api, "get_best_faq", return_value=("answer", 0.9)) as search:
            for question, fields in [("నా తెలుగు వార్తను చిన్నగా చేసి ఇస్తుందా?", {}),
                                     ("C++?", {"project_id": "project-A"})]:
                response = self.client.post("/ask", json={"question": question, **fields})
                self.assertEqual(response.status_code, 200)
                search.assert_called_with(question, fields.get("project_id", "default"))


@unittest.skipUnless(os.environ.get("INTELLIFAQ_TEST_MONGO_URI"), "requires a test MongoDB URI")
class PublicAskTests(AdminApiCase):
    def test_only_requested_projects_published_answers_are_ranked(self):
        import chatbot

        mongo = MongoClient(os.environ["INTELLIFAQ_TEST_MONGO_URI"], serverSelectionTimeoutMS=3000)
        db = mongo["intellifaq_test_" + uuid4().hex]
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
