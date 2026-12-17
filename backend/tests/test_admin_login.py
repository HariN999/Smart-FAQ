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

    def test_required_claims_and_subject_on_all_protected_routes(self):
        from datetime import timezone
        expiry = int((datetime.now(timezone.utc) + timedelta(hours=1)).timestamp())
        tokens = [
            jwt.encode(claims, self.auth.SECRET_KEY, algorithm=self.auth.ALGORITHM)
            for claims in ({"sub": "other", "exp": expiry}, {"sub": "operator"},
                           {"exp": expiry}, {"sub": "operator", "exp": str(expiry)})
        ]
        routes = [
            ("get", "/admin/projects", None), ("post", "/admin/projects", {"name": "test"}),
            ("post", "/admin/faqs", {"question": "Q", "answer": "A"}),
            ("put", "/admin/faqs/123", {"question": "Q", "answer": "A"}),
            ("patch", "/admin/faqs/123/publication", {"published": True}),
            ("delete", "/admin/faqs/123", None),
            ("post", "/admin/unanswered-questions/123/review", {"action": "dismiss"}),
            ("put", "/admin/projects/default/widget-settings", {}),
            ("get", "/admin/unanswered-questions", None),
        ]
        for method, path, body in routes:
            for token in [None, "malformed", *tokens]:
                with self.subTest(method=method, path=path, token_present=token is not None):
                    headers = {"Authorization": f"Bearer {token}"} if token else {}
                    response = self.client.request(method, path, headers=headers, **({"json": body} if body is not None else {}))
                    self.assertEqual(response.status_code, 401)
                    self.assertEqual(response.json(), {"detail": "Invalid or expired session"})
                    self.assertEqual(response.headers["cache-control"], "no-store")

    def test_throttle_and_recovery(self):
        clock = [100.0]
        limiter = self.auth.LoginThrottle(limit=2, window=60, clock=lambda: clock[0])
        with patch.object(self.api, "login_throttle", limiter):
            for _ in range(2):
                self.assertEqual(self.client.post("/admin/login", json={**self.credentials, "password": "wrong"}).status_code, 401)
            blocked = self.client.post("/admin/login", json=self.credentials)
            self.assertEqual(blocked.status_code, 429)
            self.assertEqual(blocked.headers["retry-after"], "60")
            self.assertNotIn("access_token", blocked.json())
            clock[0] += 60
            recovered = self.client.post("/admin/login", json=self.credentials)
            self.assertEqual(recovered.status_code, 200)
            self.assertGreater(recovered.json()["expires_at"], 0)
            self.assertEqual(recovered.headers["cache-control"], "no-store")

    def test_invalid_login_does_not_echo_secrets(self):
        response = self.client.post("/admin/login", json={"username": "operator", "password": ["secret-value"]})
        self.assertEqual(response.status_code, 422)
        self.assertNotIn("secret-value", response.text)
