import os
import unittest
from unittest.mock import Mock, patch
import sys

from fastapi.testclient import TestClient
from passlib.hash import pbkdf2_sha256


class AdminApiCase(unittest.TestCase):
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
        database.unanswered_questions = Mock()
        database.project_collection = Mock()
        database.project_collection.find.return_value.sort.return_value = []
        database.faq_collection = Mock()
        database.faq_collection.find.return_value = []
        database.system_settings_collection = Mock()
        database.system_settings_collection.find_one.return_value = None
        chatbot = ModuleType("chatbot")
        chatbot.get_best_faq = Mock()
        chatbot.match_best_faq = Mock(return_value=(None, 0.0))
        with patch.dict(sys.modules, auth=cls.auth, database=database, chatbot=chatbot):
            cls.api = load("app")
        cls.client = TestClient(cls.api.app)
        cls.addClassCleanup(cls.client.close)
        cls.credentials = {"username": "operator", "password": password}
