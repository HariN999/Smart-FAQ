"""Route coverage and project isolation for the single-administrator installation."""
import os
import time
import unittest
from datetime import datetime, timezone
from unittest.mock import patch
from uuid import uuid4

from fastapi.routing import APIRoute
import jwt
from pymongo import MongoClient

from admin_api_case import AdminApiCase


class AuthorizationMatrixTests(AdminApiCase):
    def test_route_matrix_and_invalid_tokens(self):
        # Each API route must be classified explicitly when routes change.
        public = {
            ("GET", "/"), ("GET", "/index.html"), ("GET", "/healthz"), ("POST", "/ask"),
            ("POST", "/admin/login"), ("GET", "/projects/{project_id}/widget-settings"),
        }
        protected = {
            ("GET", "/admin/protected"): ("/admin/protected", None),
            ("GET", "/admin/projects"): ("/admin/projects", None),
            ("POST", "/admin/projects"): ("/admin/projects", {"name": "New"}),
            ("DELETE", "/admin/projects/{project_id}"): ("/admin/projects/p", None),
            ("PUT", "/admin/projects/{project_id}/widget-settings"): (
                "/admin/projects/p/widget-settings", {"title": "Help"}),
            ("POST", "/admin/projects/{project_id}/test-search"): (
                "/admin/projects/p/test-search", {"question": "Help?"}),
            ("GET", "/admin/unanswered-questions"): ("/admin/unanswered-questions", None),
            ("POST", "/admin/unanswered-questions/{group_id}/review"): (
                "/admin/unanswered-questions/0123456789abcdef01234567/review", {"action": "dismiss"}),
            ("GET", "/admin/faqs"): ("/admin/faqs", None),
            ("POST", "/admin/faqs"): ("/admin/faqs", {"question": "Q", "answer": "A"}),
            ("PUT", "/admin/faqs/{faq_id}"): ("/admin/faqs/0123456789abcdef01234567",
                                             {"question": "Q", "answer": "A"}),
            ("PATCH", "/admin/faqs/{faq_id}/publication"): (
                "/admin/faqs/0123456789abcdef01234567/publication", {"published": True}),
            ("DELETE", "/admin/faqs/{faq_id}"): ("/admin/faqs/0123456789abcdef01234567", None),
            ("GET", "/admin/system/updates"): ("/admin/system/updates", None),
            ("POST", "/admin/system/updates/check"): ("/admin/system/updates/check", None),
            ("PUT", "/admin/system/updates/preferences"): (
                "/admin/system/updates/preferences", {"auto_check_enabled": False}),
            ("POST", "/admin/system/updates/dismiss"): (
                "/admin/system/updates/dismiss", {"version": "1.1.0"}),
        }
        actual = {(method, route.path) for route in self.api.app.routes
                  if isinstance(route, APIRoute) for method in route.methods}
        self.assertEqual(actual, public | set(protected))
        secret = self.auth.SECRET_KEY
        tokens = [None, "malformed",
                  jwt.encode({"sub": "operator", "exp": int(time.time()) - 10}, secret, algorithm="HS256"),
                  jwt.encode({"sub": "other", "exp": int(time.time()) + 300}, secret, algorithm="HS256"),
                  jwt.encode({"sub": "operator"}, secret, algorithm="HS256"),
                  jwt.encode({"sub": "operator", "exp": int(time.time()) + 300},
                             "wrong-signing-secret-of-at-least-32-bytes!", algorithm="HS256")]
        for (method, route), (path, body) in protected.items():
            for token in tokens:
                with self.subTest(method=method, route=route, token=token):
                    headers = {"Authorization": "Bearer " + token} if token else {}
                    response = self.client.request(method, path, headers=headers,
                                                   **({"json": body} if body is not None else {}))
                    self.assertEqual(response.status_code, 401)
                    self.assertEqual(response.headers["WWW-Authenticate"], "Bearer")


@unittest.skipUnless(os.environ.get("INTELLIFAQ_TEST_MONGO_URI"), "requires a test MongoDB URI")
class ProjectIsolationTests(AdminApiCase):
    def test_admin_mutations_and_public_visibility(self):
        import chatbot
        import inbox

        mongo = MongoClient(os.environ["INTELLIFAQ_TEST_MONGO_URI"], serverSelectionTimeoutMS=3000)
        db = mongo["intellifaq_test_" + uuid4().hex]
        self.addCleanup(mongo.close)
        self.addCleanup(mongo.drop_database, db.name)
        db.projects.insert_many([{"_id": "a", "name": "A"}, {"_id": "b", "name": "B"}])
        headers = {"Authorization": "Bearer " + self.auth.create_token("operator")}

        def admin(method, path, project, body=None):
            return self.client.request(method, path, params={"project_id": project}, headers=headers,
                                       **({"json": body} if body is not None else {}))

        with patch.object(self.api, "project_collection", db.projects), \
             patch.object(self.api, "faq_collection", db.faqs), \
             patch.object(self.api, "unanswered_questions", db.inbox), \
             patch.object(chatbot, "faq_collection", db.faqs), \
             patch.object(self.api, "get_best_faq", chatbot.get_best_faq):
            created = self.client.post("/admin/projects", headers=headers, json={"name": "C"})
            self.assertEqual(created.status_code, 201)
            for project, answer in [("a", "Answer A"), ("b", "Answer B")]:
                self.assertEqual(admin("POST", "/admin/faqs", project,
                                       {"question": "What are opening hours?", "answer": answer}).status_code, 200)
            a = db.faqs.find_one({"project_id": "a"})
            b = db.faqs.find_one({"project_id": "b"})
            for faq in (a, b):
                self.assertEqual(admin("PATCH", f"/admin/faqs/{faq['_id']}/publication",
                                       faq["project_id"], {"published": True}).status_code, 200)
            self.assertEqual(admin("PUT", f"/admin/faqs/{b['_id']}", "a",
                                   {"question": "Changed", "answer": "Changed"}).status_code, 404)
            self.assertEqual(admin("PATCH", f"/admin/faqs/{b['_id']}/publication", "a",
                                   {"published": False}).status_code, 404)
            self.assertEqual(admin("DELETE", f"/admin/faqs/{b['_id']}", "a").status_code, 404)
            self.assertEqual(db.faqs.find_one({"_id": b["_id"]})["answer"], "Answer B")
            self.assertTrue(db.faqs.find_one({"_id": b["_id"]})["published"])

            db.faqs.insert_one({"project_id": "a", "question": "Private draft",
                                "answer": "Secret draft", "published": False})
            db.faqs.insert_one({"project_id": "a", "question": "Malformed draft",
                                "answer": "Invalid flag", "published": None})
            inbox.record(db.inbox, "a", "Private inbox question", datetime.now(timezone.utc))
            inbox.record(db.inbox, "b", "Other inbox question", datetime.now(timezone.utc))
            groups = admin("GET", "/admin/unanswered-questions", "a").json()
            group_id = groups[0]["id"]
            review = f"/admin/unanswered-questions/{group_id}/review"
            self.assertEqual(admin("POST", review, "b", {"action": "dismiss"}).status_code, 404)
            self.assertEqual(admin("POST", review, "a",
                                   {"action": "link", "faq_id": str(b["_id"])}).status_code, 404)
            self.assertEqual(admin("POST", review, "a",
                                   {"action": "link", "faq_id": str(a["_id"])}).status_code, 200)
            self.assertEqual(len(admin("GET", "/admin/unanswered-questions", "b").json()), 1)

            settings = {"title": "Help A", "accent": "#123456", "welcome": "Welcome", "suggestions": []}
            self.assertEqual(self.client.put("/admin/projects/a/widget-settings", headers=headers,
                                             json=settings).status_code, 200)
            public_settings = self.client.get("/projects/a/widget-settings")
            self.assertEqual(public_settings.status_code, 200)
            self.assertEqual(public_settings.json()["title"], "Help A")
            self.assertNotIn("Private", public_settings.text)
            self.assertNotEqual(self.client.get("/projects/b/widget-settings").json()["title"], "Help A")
            for project, expected in [("a", "Answer A"), ("b", "Answer B")]:
                response = self.client.post("/ask", json={"project_id": project, "question": "What are opening hours?"})
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json()["answer"], expected)
            from repository import searchable_faqs
            answers = {row["answer"] for row in searchable_faqs(db.faqs, "a")}
            self.assertEqual(answers, {"Answer A"})
            for path in ["/admin/faqs", "/admin/unanswered-questions", "/admin/projects"]:
                self.assertEqual(self.client.get(path).status_code, 401)
            self.assertEqual(admin("DELETE", f"/admin/faqs/{a['_id']}", "a").status_code, 200)


if __name__ == "__main__":
    unittest.main()
