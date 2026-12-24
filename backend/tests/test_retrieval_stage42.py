"""Focused Stage 4.2 regression tests: qa_v1 embeddings, margin, races, long FAQs, and upgrade/rollback."""
import os
import unittest
from unittest.mock import patch
from uuid import uuid4

from pymongo import MongoClient

from admin_api_case import AdminApiCase


class RetrievalDecisionTests(unittest.TestCase):
    def setUp(self):
        import chatbot

        self.select = chatbot.select_best_faq

    def test_empty_and_single_faq_boundaries(self):
        self.assertEqual(self.select([], []), (None, 0.0))
        single = [{"_id": "f1", "question": "Q", "answer": "A"}]
        # Exact threshold 0.425 and 0.4249 rounded up bypass margin for single FAQ.
        self.assertEqual(self.select([0.425], single)[0]["_id"], "f1")
        self.assertEqual(self.select([0.4249], single), (single[0], 0.425))
        # Immediately below acceptance boundary rejected.
        self.assertEqual(self.select([0.424], single), (None, 0.424))

    def test_margin_boundaries_and_deterministic_ties(self):
        faqs = [
            {"_id": "b", "question": "Q", "answer": "B"},
            {"_id": "a", "question": "Q", "answer": "A"},
        ]
        # Exact 0.060 margin (0.485 - 0.425) accepted.
        self.assertEqual(self.select([0.485, 0.425], faqs), (faqs[0], 0.485))
        # Margin 0.059 (0.484 - 0.425) rejected.
        self.assertEqual(self.select([0.484, 0.425], faqs), (None, 0.484))
        # Exact score tie and near tie after rounding rejected with default margin 0.06.
        self.assertEqual(self.select([0.600, 0.600], faqs), (None, 0.6))
        self.assertEqual(self.select([0.6004, 0.5996], faqs), (None, 0.6))
        # With margin 0.0, tie breaks deterministically by ascending str(_id).
        self.assertEqual(self.select([0.600, 0.600], faqs, min_margin=0.0), (faqs[1], 0.6))


@unittest.skipUnless(os.environ.get("INTELLIFAQ_TEST_MONGO_URI"), "requires a test MongoDB URI")
class Stage42IntegrationTests(AdminApiCase):
    def setUp(self):
        import chatbot
        import repository

        self.chatbot = chatbot
        self.repo = repository
        self.mongo = MongoClient(os.environ["INTELLIFAQ_TEST_MONGO_URI"], serverSelectionTimeoutMS=3000)
        self.addCleanup(self.mongo.close)
        self.db = self.mongo["intellifaq_s42_" + uuid4().hex]
        self.addCleanup(self.mongo.drop_database, self.db.name)
        self.headers = {"Authorization": "Bearer " + self.auth.create_token("operator")}

    def test_concurrent_answer_edit_unpublish_and_delete_races(self):
        faq_id = self.db.faqs.insert_one({
            "project_id": "demo", "question": "Refund?", "answer": "Original 30 days", "published": True,
        }).inserted_id
        stale = self.db.faqs.find_one({"_id": faq_id})

        # 1. Answer edit invalidates and blocks stale embedding write.
        self.repo.update_faq(self.db.faqs, "demo", faq_id, {"answer": "Updated 14 days"})
        self.repo.store_embeddings(self.db.faqs, "demo", self.chatbot.MODEL_KEY, [stale], [[0.1] * 384],
                                   embedding_format=self.chatbot.EMBEDDING_FORMAT)
        doc = self.db.faqs.find_one({"_id": faq_id})
        self.assertEqual(doc["answer"], "Updated 14 days")
        self.assertNotIn("embedding", doc)

        # 2. Unpublish blocks stale embedding write from attaching to a draft.
        snap = self.db.faqs.find_one({"_id": faq_id})
        self.repo.update_faq(self.db.faqs, "demo", faq_id, {"published": False})
        self.repo.store_embeddings(self.db.faqs, "demo", self.chatbot.MODEL_KEY, [snap], [[0.2] * 384],
                                   embedding_format=self.chatbot.EMBEDDING_FORMAT)
        self.assertNotIn("embedding", self.db.faqs.find_one({"_id": faq_id}))

        # 3. Delete blocks stale embedding write and never recreates FAQ.
        self.repo.delete_faq(self.db.faqs, "demo", faq_id)
        self.repo.store_embeddings(self.db.faqs, "demo", self.chatbot.MODEL_KEY, [snap], [[0.3] * 384],
                                   embedding_format=self.chatbot.EMBEDDING_FORMAT)
        self.assertIsNone(self.db.faqs.find_one({"_id": faq_id}))

    def test_publication_toggle_preserves_compatible_embedding(self):
        faq_id = self.db.faqs.insert_one({
            "project_id": "demo", "question": "Hours?", "answer": "Open daily 9 to 5", "published": True,
        }).inserted_id
        with patch.object(self.chatbot, "faq_collection", self.db.faqs):
            self.chatbot.get_best_faq("Hours?", "demo")
            before = self.db.faqs.find_one({"_id": faq_id})["embedding"]
            self.repo.update_faq(self.db.faqs, "demo", faq_id, {"published": False})
            self.repo.update_faq(self.db.faqs, "demo", faq_id, {"published": True})
            after = self.db.faqs.find_one({"_id": faq_id})["embedding"]
            self.assertEqual(before, after)

    def test_long_unicode_faq_no_error_full_answer_and_tail_edit_invalidates(self):
        long_q = "ప్రశ్న 😀 How do I configure enterprise SSO? " + ("details " * 110)
        long_q = long_q[:1000]
        long_a = "Follow Security Settings > SAML 2.0. " + ("x" * 3950) + "TAIL_V1"
        long_a = long_a[:4000]
        faq_id = self.db.faqs.insert_one({
            "project_id": "demo", "question": long_q, "answer": long_a, "published": True,
        }).inserted_id
        with patch.object(self.chatbot, "faq_collection", self.db.faqs):
            ans, score = self.chatbot.get_best_faq("How do I configure enterprise SSO?", "demo")
            self.assertGreaterEqual(score, self.chatbot.MIN_SIMILARITY)
            self.assertEqual(ans, long_a)
            self.assertIn("embedding", self.db.faqs.find_one({"_id": faq_id}))
            # Editing only the tail past token 256 still invalidates cached embedding atomically.
            edited_a = long_a[:-2] + "V2"
            self.repo.update_faq(self.db.faqs, "demo", faq_id, {"answer": edited_a})
            self.assertNotIn("embedding", self.db.faqs.find_one({"_id": faq_id}))

    def test_upgrade_rollback_parity_and_margin_inbox_capture(self):
        old_model_key = f"{self.chatbot.MODEL_NAME}@{self.chatbot.MODEL_REVISION}"
        self.db.projects.insert_many([
            {"_id": "p1", "name": "Project 1", "widget_settings": {"title": "Help"}},
            {"_id": "p2", "name": "Project 2"},
        ])
        self.db.faqs.insert_many([
            {
                "project_id": "p1", "question": "Opening hours?", "answer": "Open 9 AM.", "published": True,
                "embedding": {"model": old_model_key, "question": "Opening hours?", "vector": [0.1] * 384},
            },
            {
                "project_id": "p1", "question": "Weekend hours?", "answer": "Open 10 AM.", "published": True,
                "embedding": {"model": old_model_key, "question": "Weekend hours?", "vector": [0.1] * 384},
            },
            {
                "project_id": "p1", "question": "Secret draft?", "answer": "Never leak.", "published": False,
            },
            {
                "project_id": "p2", "question": "Opening hours?", "answer": "P2 opens noon.", "published": True,
            },
        ])
        self.db.unanswered.insert_one({
            "_id": {"project": "p1", "question": "old question"}, "project_id": "p1", "count": 1,
        })

        with patch.object(self.api, "project_collection", self.db.projects), \
             patch.object(self.api, "faq_collection", self.db.faqs), \
             patch.object(self.api, "unanswered_questions", self.db.unanswered), \
             patch.object(self.chatbot, "faq_collection", self.db.faqs), \
             patch.object(self.api, "match_best_faq", self.chatbot.match_best_faq), \
             patch.object(self.api, "get_best_faq", self.chatbot.get_best_faq):
            # Read-only admin test-search rejects old Q-only vectors internally without overwriting DB.
            res_admin = self.client.post(
                "/admin/projects/p1/test-search", headers=self.headers, json={"question": "hours?"},
            )
            self.assertEqual(res_admin.status_code, 200)
            self.assertFalse(res_admin.json()["matched"])  # ambiguous between opening/weekend hours
            self.assertEqual(self.db.faqs.find_one({"project_id": "p1", "question": "Opening hours?"})["embedding"]["model"], old_model_key)
            self.assertEqual(self.db.unanswered.count_documents({}), 1)

            # Public /ask returns identical fallback, regenerates qa_v1 embeddings, and records inbox entry.
            res_pub = self.client.post("/ask", json={"project_id": "p1", "question": "hours?"})
            self.assertEqual(res_pub.status_code, 200)
            self.assertEqual(res_pub.json()["answer"], self.api.LOW_CONFIDENCE_MESSAGE)
            self.assertEqual(res_pub.json()["confidence"], res_admin.json()["confidence"])
            self.assertEqual(self.db.unanswered.count_documents({}), 2)

            # Verify stored embeddings use qa_v1 format tag and rollback key rejects them cleanly.
            upgraded = self.db.faqs.find_one({"project_id": "p1", "question": "Opening hours?"})["embedding"]
            self.assertEqual(upgraded["model"], self.chatbot.MODEL_KEY)
            self.assertEqual(upgraded["format"], "qa_v1")
            self.assertEqual(upgraded["answer"], "Open 9 AM.")
            # Previous version check: entry.get("model") != old_model_key -> incompatible (safe rollback!).
            self.assertNotEqual(upgraded["model"], old_model_key)

            # Cross-project isolation & draft exclusion intact.
            self.assertEqual(self.client.post("/ask", json={"project_id": "p2", "question": "Opening hours?"}).json()["answer"], "P2 opens noon.")
            self.assertEqual(self.client.post("/ask", json={"project_id": "p1", "question": "Secret draft?"}).json()["answer"], self.api.LOW_CONFIDENCE_MESSAGE)


if __name__ == "__main__":
    unittest.main()
