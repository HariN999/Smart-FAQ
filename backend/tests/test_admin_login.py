import os
import unittest
from unittest.mock import Mock, patch
import sys

from fastapi.testclient import TestClient
from passlib.hash import pbkdf2_sha256


class AdminLoginTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # Exercise FastAPI and real JWT verification without loading the ML model
        # or connecting to the operator's MongoDB.
        from types import ModuleType
        from importlib.util import spec_from_file_location, module_from_spec
        from pathlib import Path

        backend = Path(__file__).resolve().parents[1]

        def load(name):
            spec = spec_from_file_location(name, backend / f"{name}.py")
            module = module_from_spec(spec)
            spec.loader.exec_module(module)
            return module

        password = " test password "
        env = {"ADMIN_USERNAME": "operator", "ADMIN_PASSWORD_HASH": pbkdf2_sha256.hash(password),
               "JWT_SECRET_KEY": "test-only-signing-secret-of-32-bytes"}
        with patch.dict(os.environ, env):
            cls.auth = load("auth")
        database = ModuleType("database")
        database.faq_collection = Mock()
        database.faq_collection.find.return_value = []
        chatbot = ModuleType("chatbot")
        chatbot.get_best_faq = Mock()
        with patch.dict(sys.modules, auth=cls.auth, database=database, chatbot=chatbot):
            cls.api = load("app")
        cls.client = TestClient(cls.api.app)
        cls.addClassCleanup(cls.client.close)
        cls.credentials = {"username": "operator", "password": password}

    def test_valid_login_can_list_faqs(self):
        response = self.client.post("/admin/login", json=self.credentials)
        self.assertEqual(response.status_code, 200)
        token = response.json()["access_token"]
        self.assertEqual(self.auth.decode_token(token)["sub"], "operator")
        faqs = self.client.get("/admin/faqs", headers={"Authorization": f"Bearer {token}"})
        self.assertEqual((faqs.status_code, faqs.json()), (200, []))

    def test_incorrect_credentials(self):
        for key in self.credentials:
            with self.subTest(key=key), patch.object(self.api, "create_token") as issuer:
                response = self.client.post("/admin/login", json={**self.credentials, key: "wrong"})
                self.assertEqual(response.status_code, 401)
                self.assertEqual(response.json(), {"detail": "Invalid username or password"})
                issuer.assert_not_called()

    def test_missing_or_empty_credentials(self):
        for body in (None, {}, {"username": "operator"}, {"password": "p"},
                     {"username": "", "password": "p"}, {"username": "operator", "password": ""}):
            with self.subTest(body=body), patch.object(self.api, "create_token") as issuer:
                response = self.client.post("/admin/login", json=body)
                self.assertEqual(response.status_code, 422)
                self.assertNotIn("access_token", response.json())
                issuer.assert_not_called()
