"""Tests for root login redirect and administrator FAQ test-search endpoint."""
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

from pymongo import MongoClient

from admin_api_case import AdminApiCase


class RootRedirectTests(AdminApiCase):
    def test_root_and_index_redirect_to_admin_when_frontend_built(self):
        with tempfile.TemporaryDirectory() as dist:
            (Path(dist) / "index.html").write_text("<html>stale search</html>")
            admin_dir = Path(dist) / "admin"
            admin_dir.mkdir()
            (admin_dir / "index.html").write_text("<html>admin login</html>")
            with patch.object(self.api, "FRONTEND_DIST", Path(dist)):
                for path in ("/", "/index.html"):
                    with self.subTest(path=path):
                        response = self.client.get(path, follow_redirects=False)
                        self.assertEqual(response.status_code, 302)
                        self.assertEqual(response.headers["location"], "/admin/")

    def test_root_returns_status_json_without_frontend_dist(self):
        with patch.object(self.api, "FRONTEND_DIST", Path("/nonexistent-intellifaq-dist")):
            response = self.client.get("/", follow_redirects=False)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json(), {"message": "IntelliFAQ FastAPI running"})


class TestSearchApiTests(AdminApiCase):
    def setUp(self):
        self.headers = {"Authorization": "Bearer " + self.auth.create_token("operator")}

    def test_requires_admin_token(self):
        response = self.client.post("/admin/projects/site-a/test-search", json={"question": "Hours?"})
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.headers["www-authenticate"], "Bearer")

    def test_invalid_project_returns_404(self):
        self.api.project_collection.find_one.return_value = None
        response = self.client.post(
            "/admin/projects/missing/test-search",
            headers=self.headers,
            json={"question": "When do you open?"},
        )
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {"detail": "Project not found"})

    def test_invalid_questions_return_422_without_searching(self):
        self.api.project_collection.find_one.return_value = {"_id": "site-a"}
        self.api.match_best_faq.reset_mock()
        for body in ({}, {"question": ""}, {"question": "   "}, {"question": "???"}, {"question": "x" * 1001}):
            with self.subTest(body=body):
                response = self.client.post(
                    "/admin/projects/site-a/test-search",
                    headers=self.headers,
                    json=body,
                )
                self.assertEqual(response.status_code, 422)
        self.api.match_best_faq.assert_not_called()

    def test_low_confidence_and_empty_kb_return_fallback_without_inbox_write(self):
        self.api.project_collection.find_one.return_value = {"_id": "site-a"}
        self.api.unanswered_questions.update_one.reset_mock()
        cases = [
            ((None, 0.0), 0.0),
            (({"question": "Refund policy?", "answer": "30 days."}, 0.25), 0.25),
        ]
        for mocked, expected_score in cases:
            with self.subTest(mocked=mocked), patch.object(self.api, "match_best_faq", return_value=mocked) as matcher:
                response = self.client.post(
                    "/admin/projects/site-a/test-search",
                    headers=self.headers,
                    json={"question": "Unrelated question"},
                )
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json(), {
                    "answer": self.api.LOW_CONFIDENCE_MESSAGE,
                    "confidence": expected_score,
                    "matched": False,
                    "matched_question": None,
                })
                matcher.assert_called_once_with("Unrelated question", "site-a", persist_embeddings=False)
        self.api.unanswered_questions.update_one.assert_not_called()

    def test_valid_match_returns_answer_question_and_confidence(self):
        self.api.project_collection.find_one.return_value = {"_id": "site-a"}
        faq = {"question": "Opening hours?", "answer": "9 AM to 5 PM."}
        with patch.object(self.api, "match_best_faq", return_value=(faq, 0.912)) as matcher:
            response = self.client.post(
                "/admin/projects/site-a/test-search",
                headers=self.headers,
                json={"question": "When are you open?"},
            )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {
            "answer": "9 AM to 5 PM.",
            "confidence": 0.912,
            "matched": True,
            "matched_question": "Opening hours?",
        })
        matcher.assert_called_once_with("When are you open?", "site-a", persist_embeddings=False)


@unittest.skipUnless(os.environ.get("INTELLIFAQ_TEST_MONGO_URI"), "requires a test MongoDB URI")
class TestSearchIntegrationTests(AdminApiCase):
    def test_isolation_published_only_and_zero_side_effects(self):
        import chatbot

        client = MongoClient(os.environ["INTELLIFAQ_TEST_MONGO_URI"], serverSelectionTimeoutMS=3000)
        self.addCleanup(client.close)
        db = client["intellifaq_test_" + uuid4().hex]
        self.addCleanup(client.drop_database, db.name)

        db.projects.insert_many([
            {"_id": "site-a", "name": "Site A", "widget_settings": {"title": "Help A", "accent": "#1a4d52", "welcome": "Hi", "suggestions": []}},
            {"_id": "site-b", "name": "Site B"},
            {"_id": "empty-site", "name": "Empty"},
        ])
        db.faqs.insert_many([
            {"project_id": "site-a", "question": "When does the library open?", "answer": "Site A opens at 9 AM.", "published": True},
            {"project_id": "site-a", "question": "What is the secret draft?", "answer": "Draft only.", "published": False},
            {"project_id": "site-b", "question": "When does the library open?", "answer": "Site B opens at 11 AM.", "published": True},
        ])
        headers = {"Authorization": "Bearer " + self.auth.create_token("operator")}

        with patch.object(self.api, "project_collection", db.projects), \
             patch.object(self.api, "faq_collection", db.faqs), \
             patch.object(self.api, "unanswered_questions", db.unanswered), \
             patch.object(chatbot, "faq_collection", db.faqs), \
             patch.object(self.api, "match_best_faq", chatbot.match_best_faq), \
             patch.object(self.api, "get_best_faq", chatbot.get_best_faq):
            projects_before = list(db.projects.find().sort("_id", 1))
            faqs_before = list(db.faqs.find().sort("_id", 1))

            # Project A retrieves only A's published FAQ.
            res_a = self.client.post(
                "/admin/projects/site-a/test-search",
                headers=headers,
                json={"question": "When does the library open?"},
            )
            self.assertEqual(res_a.status_code, 200)
            self.assertEqual(res_a.json()["matched"], True)
            self.assertEqual(res_a.json()["matched_question"], "When does the library open?")
            self.assertEqual(res_a.json()["answer"], "Site A opens at 9 AM.")
            self.assertGreaterEqual(res_a.json()["confidence"], self.api.LOW_CONFIDENCE_THRESHOLD)

            # Project B retrieves only B's published FAQ.
            res_b = self.client.post(
                "/admin/projects/site-b/test-search",
                headers=headers,
                json={"question": "When does the library open?"},
            )
            self.assertEqual(res_b.status_code, 200)
            self.assertEqual(res_b.json()["answer"], "Site B opens at 11 AM.")

            # Draft FAQs are excluded.
            res_draft = self.client.post(
                "/admin/projects/site-a/test-search",
                headers=headers,
                json={"question": "What is the secret draft?"},
            )
            self.assertEqual(res_draft.status_code, 200)
            self.assertFalse(res_draft.json()["matched"])
            self.assertEqual(res_draft.json()["answer"], self.api.LOW_CONFIDENCE_MESSAGE)
            self.assertIsNone(res_draft.json()["matched_question"])

            # Empty knowledge base returns fallback with score 0.0.
            res_empty = self.client.post(
                "/admin/projects/empty-site/test-search",
                headers=headers,
                json={"question": "When does the library open?"},
            )
            self.assertEqual(res_empty.status_code, 200)
            self.assertEqual(res_empty.json(), {
                "answer": self.api.LOW_CONFIDENCE_MESSAGE,
                "confidence": 0.0,
                "matched": False,
                "matched_question": None,
            })

            # Low-confidence question returns fallback.
            res_low = self.client.post(
                "/admin/projects/site-a/test-search",
                headers=headers,
                json={"question": "Are lunar telescopes available for rent?"},
            )
            self.assertEqual(res_low.status_code, 200)
            self.assertFalse(res_low.json()["matched"])
            self.assertEqual(res_low.json()["answer"], self.api.LOW_CONFIDENCE_MESSAGE)

            # Zero side effects across inbox, FAQs, embeddings, and project settings.
            self.assertEqual(db.unanswered.count_documents({}), 0)
            self.assertEqual(list(db.faqs.find().sort("_id", 1)), faqs_before)
            self.assertEqual(db.faqs.count_documents({"embedding": {"$exists": True}}), 0)
            self.assertEqual(list(db.projects.find().sort("_id", 1)), projects_before)

            # Public /ask still works identically and persists embeddings.
            public_res = self.client.post("/ask", json={"project_id": "site-a", "question": "When does the library open?"})
            self.assertEqual(public_res.status_code, 200)
            self.assertEqual(public_res.json()["answer"], "Site A opens at 9 AM.")
            self.assertEqual(db.faqs.count_documents({"project_id": "site-a", "embedding": {"$exists": True}}), 1)
            self.assertEqual(db.unanswered.count_documents({}), 0)


if __name__ == "__main__":
    unittest.main()
