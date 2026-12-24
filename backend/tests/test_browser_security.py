import unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from browser_security import BrowserSecurityMiddleware, trusted_origins


class BrowserSecurityTests(unittest.TestCase):
    def setUp(self):
        api = FastAPI()

        @api.api_route("/{path:path}", methods=["GET", "POST", "PUT", "DELETE", "PATCH"])
        def echo(path: str):
            return {"path": path}

        with patch("browser_security.config", return_value="https://admin.example,http://localhost:5173"):
            api.add_middleware(BrowserSecurityMiddleware)
            self.client = TestClient(api)
            self.client.__enter__()
        self.addCleanup(self.client.__exit__, None, None, None)

    def test_origin_configuration_rejects_unsafe_values(self):
        for value in ("*", "null", "https://*.example", "https://example/path",
                      "https://user@example.com", "https://example:bad", "https://example/",
                      "https://example?query", "https://example#fragment"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                trusted_origins(value)
        self.assertEqual(trusted_origins(""), [])

    def test_public_widget_origin_is_explicit_https(self):
        from settings import public_widget_origin

        for value, expected in [("", None), ("https://faq.example:8443/", "https://faq.example:8443")]:
            with patch("settings.config", return_value=value):
                self.assertEqual(public_widget_origin(), expected)
        for value in ["http://example.org", "//wrong", "https://user@host", "https://host/admin",
                      "https://host:99999", "https://host?token=secret", "https://*.example"]:
            with self.subTest(value=value), patch("settings.config", return_value=value), self.assertRaises(ValueError):
                public_widget_origin()

    def test_admin_cors_and_preflight(self):
        for origin, allowed in (("https://admin.example", True), ("https://evil.example", False),
                                ("null", False)):
            with self.subTest(origin=origin):
                response = self.client.options("/admin/faqs", headers={
                    "Origin": origin, "Access-Control-Request-Method": "PUT",
                    "Access-Control-Request-Headers": "authorization,content-type"})
                self.assertEqual(response.status_code, 200 if allowed else 400)
                self.assertEqual(response.headers.get("access-control-allow-origin"), origin if allowed else None)
                self.assertNotIn("access-control-allow-credentials", response.headers)
                actual = self.client.get("/admin/faqs", headers={"Origin": origin})
                self.assertEqual(actual.headers.get("access-control-allow-origin"), origin if allowed else None)
        denied = self.client.options("/admin/faqs", headers={
            "Origin": "https://admin.example", "Access-Control-Request-Method": "TRACE"})
        self.assertEqual(denied.status_code, 400)
        # Same-origin and non-browser requests do not need CORS permission.
        self.assertEqual(self.client.get("/admin/faqs").status_code, 200)

    def test_public_cors_and_framing_policies(self):
        for path in ("/ask", "/projects/demo/widget-settings", "/widget/", "/widget/loader.js"):
            with self.subTest(path=path):
                response = self.client.get(path, headers={"Origin": "https://website.example"})
                self.assertEqual(response.headers["access-control-allow-origin"], "*")
                self.assertEqual(response.headers.get("access-control-expose-headers"), "Retry-After")
                self.assertNotIn("x-frame-options", response.headers)
        admin = self.client.get("/admin/faqs", headers={"Origin": "https://admin.example"})
        self.assertNotIn("access-control-expose-headers", admin.headers)
        preflight = self.client.options("/ask", headers={
            "Origin": "https://website.example", "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type"})
        self.assertEqual(preflight.status_code, 200)
        for path in ("/admin", "/admin/", "/admin/index.html", "/admin/faqs"):
            response = self.client.get(path)
            self.assertEqual(response.headers["content-security-policy"], "frame-ancestors 'none'")
            self.assertEqual(response.headers["x-frame-options"], "DENY")
        widget = self.client.get("/widget/")
        self.assertEqual(widget.headers["content-security-policy"], "frame-ancestors http: https:")
