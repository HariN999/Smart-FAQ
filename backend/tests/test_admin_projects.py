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
        self.assertEqual(get("a").json()["title"], "Help A")
