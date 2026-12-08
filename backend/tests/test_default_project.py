import os
import unittest
from uuid import uuid4

from pymongo import MongoClient

from migrate_default_project import DEFAULT_PROJECT_ID, migrate_default_project


@unittest.skipUnless(os.environ.get("SMARTFAQ_TEST_MONGO_URI"), "requires a test MongoDB URI")
class DefaultProjectTests(unittest.TestCase):
    def setUp(self):
        client = MongoClient(os.environ["SMARTFAQ_TEST_MONGO_URI"], serverSelectionTimeoutMS=3000)
        self.db = client["smartfaq_test_" + uuid4().hex]
        self.addCleanup(client.close)
        self.addCleanup(client.drop_database, self.db.name)

    def test_empty_database_and_repeat_run(self):
        self.assertEqual(migrate_default_project(self.db), 0)
        self.assertEqual(migrate_default_project(self.db), 0)
        self.assertEqual(self.db.projects.count_documents({}), 1)
        self.assertIsNotNone(self.db.projects.find_one({"_id": DEFAULT_PROJECT_ID}))

    def test_only_unassigned_faqs_change(self):
        faqs = [
            {"question": "When?", "answer": "Today"},
            {"question": "Where?", "answer": "Here", "published": False},
            {"question": "Who?", "answer": "Us", "published": True},
            {"question": "Why?", "answer": "Testing", "project_id": "another"},
        ]
        self.db.faqs.insert_many(faqs)
        self.assertEqual(migrate_default_project(self.db), 3)
        self.assertEqual(migrate_default_project(self.db), 0)
        for faq in faqs:
            expected = dict(faq)
            expected.setdefault("project_id", DEFAULT_PROJECT_ID)
            self.assertEqual(self.db.faqs.find_one({"_id": faq["_id"]}), expected)
