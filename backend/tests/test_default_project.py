import os
import subprocess
import sys
import unittest
from uuid import uuid4

from pymongo import MongoClient

from migrate_default_project import (
    DEFAULT_PROJECT_ID,
    FAQ_PROJECT_INDEX,
    INBOX_PROJECT_INDEX,
    ensure_indexes,
    migrate_default_project,
)


@unittest.skipUnless(os.environ.get("INTELLIFAQ_TEST_MONGO_URI"), "requires a test MongoDB URI")
class DefaultProjectTests(unittest.TestCase):
    def setUp(self):
        client = MongoClient(os.environ["INTELLIFAQ_TEST_MONGO_URI"], serverSelectionTimeoutMS=3000)
        self.db = client["intellifaq_test_" + uuid4().hex]
        self.addCleanup(client.close)
        self.addCleanup(client.drop_database, self.db.name)

    def test_empty_database_and_repeat_run(self):
        for _ in range(2):
            ensure_indexes(self.db)
        self.assertEqual(self.db.projects.count_documents({}), 0)
        self.assertEqual(self.db.faqs.count_documents({}), 0)
        self.assertEqual(self.db.unanswered_questions.count_documents({}), 0)
        self.assertIn(FAQ_PROJECT_INDEX, self.db.faqs.index_information())
        self.assertIn(INBOX_PROJECT_INDEX, self.db.unanswered_questions.index_information())

        self.assertEqual(migrate_default_project(self.db), 0)
        self.assertEqual(migrate_default_project(self.db), 0)
        self.assertEqual(self.db.projects.count_documents({}), 0)
        self.assertEqual(self.db.faqs.count_documents({}), 0)
        self.assertIsNone(self.db.projects.find_one({"_id": DEFAULT_PROJECT_ID}))

    def test_indexes_only_cli_creates_no_projects(self):
        env = dict(os.environ, MONGODB_URI=os.environ["INTELLIFAQ_TEST_MONGO_URI"] + "/" + self.db.name)
        result = subprocess.run(
            [sys.executable, "migrate_default_project.py", "--indexes-only"],
            env=env,
            capture_output=True,
            text=True,
            check=True,
        )
        self.assertIn("without creating projects", result.stdout)
        self.assertEqual(self.db.projects.count_documents({}), 0)
        self.assertEqual(self.db.faqs.count_documents({}), 0)
        self.assertIn(FAQ_PROJECT_INDEX, self.db.faqs.index_information())
        self.assertIn(INBOX_PROJECT_INDEX, self.db.unanswered_questions.index_information())

    def test_populated_database_without_legacy_faqs_creates_no_default_project(self):
        self.db.projects.insert_one({"_id": "site-a", "name": "Site A"})
        self.db.faqs.insert_one({"project_id": "site-a", "question": "When?", "answer": "Today", "published": True})
        self.assertEqual(migrate_default_project(self.db), 0)
        ensure_indexes(self.db)
        self.assertEqual(list(self.db.projects.find()), [{"_id": "site-a", "name": "Site A"}])
        self.assertEqual(self.db.faqs.count_documents({"project_id": "site-a"}), 1)
        self.assertIsNone(self.db.projects.find_one({"_id": DEFAULT_PROJECT_ID}))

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
        self.assertEqual(self.db.projects.find_one({"_id": DEFAULT_PROJECT_ID}),
                         {"_id": DEFAULT_PROJECT_ID, "name": "Default project"})
        for faq in faqs:
            expected = dict(faq)
            expected.setdefault("project_id", DEFAULT_PROJECT_ID)
            self.assertEqual(self.db.faqs.find_one({"_id": faq["_id"]}), expected)

    def test_project_query_indexes_and_plans(self):
        # Multiple projects make project equality selective for the query planner.
        faqs = []
        inbox = []
        for project in range(40):
            for item in range(20):
                faq = {"project_id": str(project), "question": str(item), "answer": "example"}
                if item:
                    faq["published"] = item % 2 == 0
                faqs.append(faq)
                inbox.append({"project_id": str(project), "count": item % 3,
                              "received_at": item, "generation": item})
        self.db.faqs.insert_many(faqs)
        self.db.unanswered_questions.insert_many(inbox)

        for _ in range(2):
            ensure_indexes(self.db)

        def assert_indexed(cursor, index_name):
            plan = cursor.explain()["queryPlanner"]["winningPlan"]
            pending = [plan.get("queryPlan", plan)]
            stages = []
            indexes = []
            while pending:
                node = pending.pop()
                stages.append(node["stage"])
                indexes.append(node.get("indexName"))
                if "inputStage" in node:
                    pending.append(node["inputStage"])
                pending.extend(node.get("inputStages", []))
            self.assertIn(index_name, indexes)
            self.assertNotIn("COLLSCAN", stages)
            self.assertNotIn("SORT", stages)

        for query in ({"project_id": "7"}, {"project_id": "7", "published": {"$ne": False}}):
            assert_indexed(self.db.faqs.find(query), "project_id_1_published_1")
        self.assertEqual(self.db.faqs.count_documents(query), 10)
        groups = self.db.unanswered_questions.find({"project_id": "7", "count": {"$gt": 0}}).sort(
            [("count", -1), ("received_at", -1), ("generation", 1)])
        assert_indexed(groups, "project_id_1_count_-1_received_at_-1_generation_1")
