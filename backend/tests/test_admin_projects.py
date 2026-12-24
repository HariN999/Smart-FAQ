import os
import unittest
from unittest.mock import patch
from uuid import uuid4

from pymongo import MongoClient

from admin_api_case import AdminApiCase
from migrate_default_project import migrate_default_project


@unittest.skipUnless(os.environ.get("INTELLIFAQ_TEST_MONGO_URI"), "requires a test MongoDB URI")
class AdminProjectTests(AdminApiCase):
    def setUp(self):
        client = MongoClient(os.environ["INTELLIFAQ_TEST_MONGO_URI"], serverSelectionTimeoutMS=3000)
        self.db = client["intellifaq_test_" + uuid4().hex]
        self.addCleanup(client.close)
        self.addCleanup(client.drop_database, self.db.name)
        for attr, collection in (("faq_collection", self.db.faqs), ("project_collection", self.db.projects)):
            binding = patch.object(self.api, attr, collection)
            binding.start()
            self.addCleanup(binding.stop)
        self.headers = {"Authorization": "Bearer " + self.auth.create_token("operator")}

    def test_migrated_project_and_unauthenticated_requests(self):
        self.db.faqs.insert_one({"question": "When?", "answer": "Today"})
        migrate_default_project(self.db)
        projects = self.client.get("/admin/projects", headers=self.headers).json()
        self.assertEqual(projects, [{"_id": "default", "name": "Default project"}])
        faq, = self.client.get("/admin/faqs?project_id=default", headers=self.headers).json()
        self.assertEqual(faq["answer"], "Today")
        for path, body in (("/admin/projects", {"name": "Other"}),
                           ("/admin/faqs?project_id=default", {"question": "Q", "answer": "A"})):
            self.assertIn(self.client.post(path, json=body).status_code, (401, 403))
        self.assertEqual(self.db.projects.count_documents({}), 1)
        self.assertEqual(self.db.faqs.count_documents({}), 1)

    def test_split_host_origin_is_dashboard_metadata_only(self):
        with patch.object(self.api, "PUBLIC_WIDGET_ORIGIN", "https://public.example"):
            created = self.client.post("/admin/projects", headers=self.headers, json={"name": "Docs"}).json()
            self.assertEqual(created["public_widget_origin"], "https://public.example")
            self.assertEqual(self.client.get("/admin/projects", headers=self.headers).json(), [created])
            self.assertNotIn("public_widget_origin", self.db.projects.find_one({"_id": created["_id"]}))
            self.assertEqual(self.client.get("/admin/projects").status_code, 401)

    def test_identical_questions_are_isolated_across_all_admin_operations(self):
        question = "How do I get started?"
        records = []
        for name in ("Saaram", "ResearchCompass"):
            project = self.client.post("/admin/projects", headers=self.headers, json={"name": name})
            self.assertEqual(project.status_code, 201)
            params = {"project_id": project.json()["_id"]}
            body = {"question": question, "answer": name}
            response = self.client.post("/admin/faqs", params=params, headers=self.headers, json=body)
            self.assertEqual(response.status_code, 200)
            faq, = self.client.get("/admin/faqs", params=params, headers=self.headers).json()
            self.assertEqual((faq["question"], faq["answer"]), (question, name))
            records.append((params, faq))
        first, _ = records[0]
        second, other = records[1]
        path = "/admin/faqs/" + other["_id"]
        edit = {"question": question, "answer": "Updated"}
        for method, suffix, body in (("PUT", "", edit), ("PATCH", "/publication", {"published": True}),
                                     ("PATCH", "/publication", {"published": False}), ("DELETE", "", None)):
            response = self.client.request(method, path + suffix, params=first, headers=self.headers, json=body)
            self.assertEqual(response.status_code, 404)
        self.assertEqual(self.client.get("/admin/faqs", params=second, headers=self.headers).json(), [other])
        self.assertEqual(self.client.put(path, params=second, headers=self.headers, json=edit).status_code, 200)
        self.assertEqual(self.client.delete(path, params=second, headers=self.headers).status_code, 200)
        self.assertEqual(self.client.get("/admin/faqs", params=first, headers=self.headers).json(), [records[0][1]])
        missing = self.client.post("/admin/faqs?project_id=missing", headers=self.headers, json=edit)
        self.assertEqual(missing.status_code, 404)
        self.assertEqual(self.db.faqs.count_documents({}), 1)

    def test_widget_settings_are_authenticated_persistent_and_scoped(self):
        projects = self.db.projects
        projects.insert_many([{"_id": "a", "name": "A", "private": "hidden"},
                              {"_id": "b", "name": "B"}])
        get = lambda key: self.client.get(f"/projects/{key}/widget-settings")
        url = "/admin/projects/a/widget-settings"
        default_response = get("b")
        self.assertEqual(default_response.headers.get("cache-control"), "no-store")
        self.assertEqual(default_response.headers.get("x-content-type-options"), "nosniff")
        defaults = default_response.json()
        self.assertEqual(defaults["suggestions"], [])
        self.assertEqual(defaults["title"], "")
        self.assertNotIn("widget_settings", projects.find_one({"_id": "b"}))
        custom = {"title": "Help A", "accent": "#eeeeee", "welcome": "Hello A",
                  "suggestions": ["First question?", "Second question?"]}
        self.assertIn(self.client.put(url, json=custom).status_code, (401, 403))
        self.assertEqual(self.client.put(url, json=custom, headers=self.headers).status_code, 200)
        self.assertEqual(projects.find_one({"_id": "a"})["widget_settings"], custom)
        self.assertEqual(get("a").json(), {**custom, "foreground": "#000000"})
        self.assertEqual(get("b").json(), defaults)
        self.assertEqual(get("missing").status_code, 404)
        self.assertEqual(self.client.put("/admin/projects/missing/widget-settings",
                                        headers=self.headers, json=custom).status_code, 404)
        for invalid in ({"accent": "red"}, {"suggestions": ["  "]}, {"suggestions": ["q"] * 6},
                        {"title": "x" * 81}, {"project_id": "b"}):
            self.assertEqual(self.client.put(url, json=invalid, headers=self.headers).status_code, 422)

    def test_delete_project_cascades_safely_and_preserves_other_projects(self):
        from pymongo.errors import AutoReconnect

        unanswered = self.db.unanswered
        with patch.object(self.api, "unanswered_questions", unanswered):
            self.db.projects.insert_many([
                {"_id": "site-a", "name": "Site A", "widget_settings": {"title": "Help A"}},
                {"_id": "site-b", "name": "Site B", "widget_settings": {"title": "Help B"}},
                {"_id": "default", "name": "Default project"},
            ])
            self.db.faqs.insert_many([
                {"project_id": "site-a", "question": "Q1", "answer": "A1", "published": True,
                 "embedding": {"model": "m", "question": "Q1", "vector": [0.1, 0.2]}},
                {"project_id": "site-a", "question": "Draft Q", "answer": "Draft A", "published": False},
                {"project_id": "site-b", "question": "Q2", "answer": "A2", "published": True,
                 "embedding": {"model": "m", "question": "Q2", "vector": [0.3, 0.4]}},
            ])
            unanswered.insert_many([
                {"_id": {"project": "site-a", "question": "u1"}, "project_id": "site-a", "question": "U1", "count": 2},
                {"_id": {"project": "site-a", "question": "legacy"}, "question": "Legacy U"},
                {"_id": {"project": "site-b", "question": "u2"}, "project_id": "site-b", "question": "U2", "count": 1},
            ])

            # Unauthenticated rejection
            self.assertEqual(self.client.delete("/admin/projects/site-a").status_code, 401)
            self.assertEqual(self.db.projects.count_documents({}), 3)

            # Nonexistent project returns 404
            self.assertEqual(self.client.delete("/admin/projects/missing", headers=self.headers).status_code, 404)

            # Partial DB failure leaves the project intact so retry can succeed cleanly.
            with patch.object(unanswered, "delete_many", side_effect=AutoReconnect("boom")):
                res = self.client.delete("/admin/projects/site-a", headers=self.headers)
                self.assertEqual(res.status_code, 503)
            self.assertIsNotNone(self.db.projects.find_one({"_id": "site-a"}))

            # Successful cascade delete cleans project, drafts, published FAQs, embeddings, and inbox records.
            res = self.client.delete("/admin/projects/site-a", headers=self.headers)
            self.assertEqual(res.status_code, 200)
            self.assertEqual(res.json()["project_id"], "site-a")
            self.assertEqual(res.json()["deleted_unanswered_questions"], 2)
            self.assertIsNone(self.db.projects.find_one({"_id": "site-a"}))
            self.assertEqual(self.db.faqs.count_documents({"project_id": "site-a"}), 0)
            self.assertEqual(unanswered.count_documents({"$or": [{"project_id": "site-a"}, {"_id.project": "site-a"}]}), 0)

            # Other project's data is untouched.
            self.assertIsNotNone(self.db.projects.find_one({"_id": "site-b"}))
            self.assertEqual(self.db.faqs.count_documents({"project_id": "site-b"}), 1)
            self.assertEqual(unanswered.count_documents({"project_id": "site-b"}), 1)

            # No system/default project is required on clean installs, so deleting "default" is permitted.
            default_res = self.client.delete("/admin/projects/default", headers=self.headers)
            self.assertEqual(default_res.status_code, 200)
            self.assertIsNone(self.db.projects.find_one({"_id": "default"}))
            self.assertEqual(self.db.projects.count_documents({}), 1)

    def test_admin_input_length_and_unicode_boundaries(self):
        # Project name boundaries: min=1, max=100, Unicode allowed, whitespace-only & 101 rejected
        self.assertEqual(self.client.post("/admin/projects", headers=self.headers, json={"name": "   "}).status_code, 422)
        self.assertEqual(self.client.post("/admin/projects", headers=self.headers, json={"name": "p" * 101}).status_code, 422)
        ok_proj = self.client.post("/admin/projects", headers=self.headers, json={"name": "సారం " + "a" * 95})
        self.assertEqual(ok_proj.status_code, 201)
        pid = ok_proj.json()["_id"]

        # FAQ question (max=1000) and answer (max=4000) boundaries on POST and PUT
        for bad in (
            {"question": "   ", "answer": "Valid"},
            {"question": "Valid", "answer": "   "},
            {"question": "q" * 1001, "answer": "Valid"},
            {"question": "Valid", "answer": "a" * 4001},
        ):
            self.assertEqual(self.client.post("/admin/faqs", params={"project_id": pid},
                                              headers=self.headers, json=bad).status_code, 422)
        max_faq = {"question": "ప్రశ్న" + "q" * 994, "answer": "సమాధానం" + "a" * 3992}
        self.assertEqual(self.client.post("/admin/faqs", params={"project_id": pid},
                                          headers=self.headers, json=max_faq).status_code, 200)
        created, = self.client.get("/admin/faqs", params={"project_id": pid}, headers=self.headers).json()
        self.assertEqual(self.client.put(f"/admin/faqs/{created['_id']}", params={"project_id": pid},
                                         headers=self.headers, json={"question": "q" * 1001, "answer": "ok"}).status_code, 422)
        self.assertEqual(self.client.put(f"/admin/faqs/{created['_id']}", params={"project_id": pid},
                                         headers=self.headers, json={"question": "ok", "answer": "a" * 4001}).status_code, 422)

        # Draft review enforces the same question/answer bounds
        for bad in (
            {"action": "draft", "question": "q" * 1001, "answer": "ok"},
            {"action": "draft", "question": "ok", "answer": "a" * 4001},
        ):
            res = self.client.post("/admin/unanswered-questions/0123456789abcdef01234567/review",
                                   params={"project_id": pid}, headers=self.headers, json=bad)
            self.assertEqual(res.status_code, 422)
