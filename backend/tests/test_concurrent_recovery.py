"""Bounded real-MongoDB concurrency and recovery tests."""
import os
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from fastapi import HTTPException
from pymongo import MongoClient
from pymongo.errors import AutoReconnect

import inbox
import repository
from inbox_retention import cleanup

TIMEOUT = 8


class CollectionProxy:
    def __init__(self, collection):
        self.collection = collection

    def __getattr__(self, name):
        return getattr(self.collection, name)


@unittest.skipUnless(os.environ.get("INTELLIFAQ_TEST_MONGO_URI"), "requires a test MongoDB URI")
class ConcurrentRecoveryTests(unittest.TestCase):
    def setUp(self):
        self.client = MongoClient(os.environ["INTELLIFAQ_TEST_MONGO_URI"], serverSelectionTimeoutMS=3000,
                                  connectTimeoutMS=3000, socketTimeoutMS=5000)
        self.db = self.client["intellifaq_test_" + uuid4().hex]
        self.addCleanup(self.client.close)
        self.addCleanup(self.client.drop_database, self.db.name)
        self.now = datetime.now(timezone.utc)

    def test_submission_during_review_preserves_count(self):
        for decision in [{"action": "dismiss"},
                         {"action": "draft", "question": "Question?", "answer": "Answer"}]:
            with self.subTest(decision=decision["action"]):
                coll = self.db.inbox
                question = "Question " + decision["action"]
                inbox.record(coll, "a", question, self.now)
                row = coll.find_one({"project_id": "a", "question": question})
                ready, resume = threading.Event(), threading.Event()

                class PausedFinalWrite(CollectionProxy):
                    def update_one(self, selector, update, **kwargs):
                        if update.get("$set", {}).get("count") == 0:
                            ready.set()
                            if not resume.wait(TIMEOUT):
                                raise TimeoutError("review synchronization timed out")
                        return self.collection.update_one(selector, update, **kwargs)

                with ThreadPoolExecutor(max_workers=1) as pool:
                    future = pool.submit(inbox.review, PausedFinalWrite(coll), self.db.faqs,
                                         "a", str(row["generation"]), decision)
                    try:
                        self.assertTrue(ready.wait(TIMEOUT))
                        inbox.record(coll, "a", question, self.now)
                        inbox.record(coll, "b", question, self.now)
                    finally:
                        resume.set()
                    with self.assertRaises(HTTPException) as error:
                        future.result(timeout=TIMEOUT)
                    self.assertEqual(error.exception.status_code, 409)
                current = coll.find_one({"_id": row["_id"]})
                self.assertEqual(current["count"], 2)
                self.assertEqual(coll.find_one({"project_id": "b", "question": question})["count"], 1)
                inbox.review(coll, self.db.faqs, "a", str(row["generation"]), decision)
                if decision["action"] == "draft":
                    self.assertEqual(self.db.faqs.count_documents({"_id": row["generation"]}), 1)

    def test_concurrent_draft_retries_and_interrupted_final_write(self):
        coll = self.db.inbox
        inbox.record(coll, "a", "Draft?", self.now)
        row = coll.find_one({"project_id": "a"})
        decision = {"action": "draft", "question": "Draft?", "answer": "Answer"}

        class FailFinalWrite(CollectionProxy):
            def update_one(self, selector, update, **kwargs):
                if update.get("$set", {}).get("count") == 0:
                    raise AutoReconnect("simulated interruption")
                return self.collection.update_one(selector, update, **kwargs)

        with self.assertRaises(AutoReconnect):
            inbox.review(FailFinalWrite(coll), self.db.faqs, "a", str(row["generation"]), decision)
        self.assertEqual(coll.find_one({"_id": row["_id"]})["pending_draft"], decision)
        barrier = threading.Barrier(6, timeout=TIMEOUT)

        def retry():
            barrier.wait()
            return inbox.review(coll, self.db.faqs, "a", str(row["generation"]), decision)

        with ThreadPoolExecutor(max_workers=6) as pool:
            futures = [pool.submit(retry) for _ in range(6)]
            for future in futures:
                self.assertEqual(future.result(timeout=TIMEOUT)["message"], "Question reviewed")
        self.assertEqual(self.db.faqs.count_documents({"project_id": "a"}), 1)
        self.assertEqual(coll.find_one({"_id": row["_id"]})["count"], 0)

    def test_parallel_submissions_and_failed_write_retry(self):
        coll = self.db.inbox
        barrier = threading.Barrier(8, timeout=TIMEOUT)

        def submit(project):
            barrier.wait()
            for _ in range(5):
                inbox.record(coll, project, "Same question?", self.now)

        with ThreadPoolExecutor(max_workers=8) as pool:
            futures = [pool.submit(submit, "a" if i % 2 else "b") for i in range(8)]
            for future in futures:
                future.result(timeout=TIMEOUT)
        for project in ("a", "b"):
            self.assertEqual(coll.find_one({"project_id": project})["count"], 20)

        class FailBeforeWrite(CollectionProxy):
            def update_one(self, *args, **kwargs):
                raise AutoReconnect("simulated outage")

        with self.assertRaises(AutoReconnect):
            inbox.record(FailBeforeWrite(coll), "a", "Same question?", self.now)
        inbox.record(coll, "a", "Same question?", self.now)
        self.assertEqual(coll.find_one({"project_id": "a"})["count"], 21)

    def test_edit_embedding_and_delete_races(self):
        faqs = self.db.faqs
        faq_id = faqs.insert_one({"project_id": "a", "question": "Old", "answer": "A",
                                  "published": True}).inserted_id
        foreign = faqs.insert_one({"project_id": "b", "question": "Other", "answer": "B"}).inserted_id
        for i in range(8):
            old = faqs.find_one({"_id": faq_id})
            barrier = threading.Barrier(2, timeout=TIMEOUT)
            question = "Edited " + str(i)

            def edit():
                barrier.wait()
                return repository.update_faq(faqs, "a", faq_id, {"question": question})

            def embed():
                barrier.wait()
                repository.store_embeddings(faqs, "a", "model", [old], [[0.5]])

            with ThreadPoolExecutor(max_workers=2) as pool:
                a, b = pool.submit(edit), pool.submit(embed)
                self.assertTrue(a.result(timeout=TIMEOUT))
                b.result(timeout=TIMEOUT)
            updated = faqs.find_one({"_id": faq_id})
            self.assertEqual(updated["question"], question)
            self.assertNotIn("embedding", updated)
        old = faqs.find_one({"_id": faq_id})
        barrier = threading.Barrier(2, timeout=TIMEOUT)

        def delete():
            barrier.wait()
            return repository.delete_faq(faqs, "a", faq_id)

        def late_embedding():
            barrier.wait()
            repository.store_embeddings(faqs, "a", "model", [old], [[0.5]])

        with ThreadPoolExecutor(max_workers=2) as pool:
            a, b = pool.submit(delete), pool.submit(late_embedding)
            self.assertTrue(a.result(timeout=TIMEOUT))
            b.result(timeout=TIMEOUT)
        self.assertIsNone(faqs.find_one({"_id": faq_id}))
        self.assertFalse(repository.update_faq(faqs, "a", faq_id, {"question": "New"}))
        self.assertFalse(repository.delete_faq(faqs, "a", foreign))
        self.assertIsNotNone(faqs.find_one({"_id": foreign}))

    def test_cleanup_rechecks_age_and_preserves_legacy_import_marker(self):
        coll = self.db.inbox
        old = self.now - timedelta(days=100)
        inbox.record(coll, "a", "Old", old)
        inbox.record(coll, "a", "Imported", old)
        coll.update_one({"project_id": "a", "question": "Imported"}, {"$set": {"legacy_loaded": True}})
        ready, resume = threading.Event(), threading.Event()

        class PausedCleanup(CollectionProxy):
            def delete_many(self, query):
                if "received_at" in query:
                    ready.set()
                    if not resume.wait(TIMEOUT):
                        raise TimeoutError("cleanup synchronization timed out")
                return self.collection.delete_many(query)

        with ThreadPoolExecutor(max_workers=1) as pool:
            future = pool.submit(cleanup, PausedCleanup(coll), "a", self.now, apply=True)
            try:
                self.assertTrue(ready.wait(TIMEOUT))
                inbox.record(coll, "a", "Old", self.now)
            finally:
                resume.set()
            self.assertEqual(future.result(timeout=TIMEOUT), {"open": 0, "reviewed": 0})
        self.assertEqual(coll.count_documents({"project_id": "a"}), 2)


if __name__ == "__main__":
    unittest.main()
