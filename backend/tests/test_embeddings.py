import os
import subprocess
import sys
import unittest
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

from pymongo import MongoClient
from pymongo.errors import AutoReconnect


@unittest.skipUnless(os.environ.get("INTELLIFAQ_TEST_MONGO_URI"), "requires a test MongoDB URI")
class EmbeddingTests(unittest.TestCase):
    def setUp(self):
        import chatbot

        self.search = chatbot
        client = MongoClient(os.environ["INTELLIFAQ_TEST_MONGO_URI"], serverSelectionTimeoutMS=3000)
        self.addCleanup(client.close)
        db = client["intellifaq_test_" + uuid4().hex]
        self.addCleanup(client.drop_database, db.name)
        self.faqs = db.faqs
        self.enterContext(patch.object(chatbot, "faq_collection", self.faqs))
        self.ids = self.faqs.insert_many([
            {"project_id": "demo", "question": "Opening hours?", "answer": "9 AM"},
            {"project_id": "demo", "question": "Refund policy?", "answer": "30 days"},
        ]).inserted_ids

    def ask(self):
        return self.search.get_best_faq("Opening hours?", "demo")

    def test_batch_reuse_and_invalidation(self):
        from repository import list_faqs

        with patch.object(self.search.model, "encode", wraps=self.search.model.encode) as encode:
            answer, score = self.ask()
            self.assertEqual(answer, "9 AM")
            self.assertEqual(score, 0.871)
            self.assertEqual([c.args[0] for c in encode.call_args_list],
                             [["Opening hours? 9 AM", "Refund policy? 30 days"], "Opening hours?"])
            # Answer change invalidates cached Q+A embedding and rebuilds only that FAQ.
            self.faqs.update_one({"_id": self.ids[0]}, {"$set": {"answer": "10 AM"}})
            encode.reset_mock()
            answer2, _ = self.ask()
            self.assertEqual(answer2, "10 AM")
            self.assertEqual([c.args[0] for c in encode.call_args_list],
                             [["Opening hours? 10 AM"], "Opening hours?"])
            # Question change invalidates cached Q+A embedding and rebuilds only that FAQ.
            self.faqs.update_one({"_id": self.ids[1]}, {"$set": {"question": "Returns?"}})
            encode.reset_mock()
            self.ask()
            self.assertEqual([c.args[0] for c in encode.call_args_list],
                             [["Returns? 30 days"], "Opening hours?"])
            # Old model/format key forces full rebuild.
            self.faqs.update_many({}, {"$set": {"embedding.model": "old-revision"}})
            encode.reset_mock()
            self.ask()
            self.assertEqual(encode.call_args_list[0].args[0],
                             ["Opening hours? 10 AM", "Returns? 30 days"])
            self.assertTrue(all("embedding" not in faq for faq in list_faqs(self.faqs, "demo")))

    def test_malformed_vector_is_rebuilt(self):
        self.ask()
        self.faqs.update_one({"_id": self.ids[1]}, {"$set": {"embedding.vector": [1.0]}})
        with patch.object(self.search.model, "encode", wraps=self.search.model.encode) as encode:
            self.assertEqual(self.ask(), ("9 AM", 0.871))
            self.assertEqual([c.args[0] for c in encode.call_args_list],
                             [["Refund policy? 30 days"], "Opening hours?"])

    def test_old_question_cannot_overwrite_concurrent_edit(self):
        from repository import store_embeddings

        old = self.faqs.find_one({"_id": self.ids[0]})
        self.faqs.update_one({"_id": old["_id"]}, {"$set": {"question": "New hours?"}})
        store_embeddings(self.faqs, "demo", "old", [old], [[0.5]])
        self.assertNotIn("embedding", self.faqs.find_one({"_id": old["_id"]}))

    def test_cache_write_failure_still_returns_answer(self):
        with patch.object(self.search, "store_embeddings", side_effect=AutoReconnect("test")):
            with self.assertLogs("chatbot", level="WARNING"):
                self.assertEqual(self.ask(), ("9 AM", 0.871))
        self.assertEqual(self.ask(), ("9 AM", 0.871))
        self.assertEqual(self.faqs.count_documents({"embedding": {"$exists": True}}), 2)

    def test_warm_lookup_in_new_python_process(self):
        self.ask()
        script = """
import os
import sys
from unittest.mock import patch
from pymongo import MongoClient
import chatbot

with MongoClient(os.environ["INTELLIFAQ_TEST_MONGO_URI"]) as client:
    chatbot.faq_collection = client[sys.argv[1]].faqs
    with patch.object(chatbot.model, "encode", wraps=chatbot.model.encode) as encode:
        assert chatbot.get_best_faq("Opening hours?", "demo") == ("9 AM", 0.871)
        encode.assert_called_once_with("Opening hours?", convert_to_tensor=True)
"""
        subprocess.run([sys.executable, "-c", script, self.faqs.database.name], check=True,
                       cwd=Path(__file__).resolve().parents[1], timeout=120)
