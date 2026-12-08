from datetime import datetime, timedelta
from unittest.mock import patch

from jose import jwt

from admin_api_case import AdminApiCase


class AdminLoginTests(AdminApiCase):
    def test_valid_login_can_list_projects_and_faqs(self):
        response = self.client.post("/admin/login", json=self.credentials)
        self.assertEqual(response.status_code, 200)
        token = response.json()["access_token"]
        self.assertEqual(self.auth.decode_token(token)["sub"], "operator")
        headers = {"Authorization": f"Bearer {token}"}
        projects = self.client.get("/admin/projects", headers=headers)
        self.assertEqual((projects.status_code, projects.json()), (200, []))
        faqs = self.client.get("/admin/faqs", headers=headers)
        self.assertEqual((faqs.status_code, faqs.json()), (200, []))

    def test_expired_or_wrong_key_tokens_are_rejected(self):
        expired = jwt.encode(
            {"sub": "operator", "exp": datetime.utcnow() - timedelta(minutes=1)},
            self.auth.SECRET_KEY,
            algorithm=self.auth.ALGORITHM,
        )
        wrong_key = jwt.encode(
            {"sub": "operator", "exp": datetime.utcnow() + timedelta(hours=1)},
            "different-signing-secret-of-at-least-32-bytes",
            algorithm=self.auth.ALGORITHM,
        )
        for token in (expired, wrong_key, "malformed"):
            for path in ("/admin/projects", "/admin/faqs"):
                with self.subTest(path=path, token=token[:12]):
                    response = self.client.get(path, headers={"Authorization": f"Bearer {token}"})
                    self.assertIn(response.status_code, (401, 403))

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
