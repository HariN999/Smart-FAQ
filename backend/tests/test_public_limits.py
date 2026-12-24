import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

from fastapi import HTTPException
from admin_api_case import AdminApiCase
from public_limits import MAX_BODY_BYTES, SearchBudget


class PublicLimitsTests(AdminApiCase):
    def setUp(self):
        self.api.get_best_faq.reset_mock()
        self.budget = SearchBudget()
        self.patch = patch.object(self.api, "search_budget", self.budget)
        self.patch.start()
        self.addCleanup(self.patch.stop)

    def test_size_boundaries_before_search(self):
        for body in [
            {"question": "q" * 1001},
            {"question": "q", "project_id": "p" * 129},
        ]:
            self.assertEqual(self.client.post("/ask", json=body).status_code, 422)
        self.api.get_best_faq.assert_not_called()
        self.assertEqual(self.client.post("/ask", content=b"x" * (MAX_BODY_BYTES + 1)).status_code, 413)
        self.api.get_best_faq.assert_not_called()
        self.api.get_best_faq.return_value = ("answer", 0.9)
        self.assertEqual(self.client.post("/ask", json={"question": "q" * 1000, "project_id": "p" * 128}).status_code, 200)
        raw = b'{"question":"q"}'
        self.assertEqual(self.client.post("/ask", content=raw + b" " * (MAX_BODY_BYTES - len(raw)),
                                          headers={"Content-Type": "application/json"}).status_code, 200)
        self.assertEqual(self.client.post("/ask", content=raw + b" " * MAX_BODY_BYTES,
                                          headers={"Content-Type": "application/json"}).status_code, 413)

    def test_global_window_ignores_forwarded_headers(self):
        clock = [100.0]
        with patch.object(self.api, "search_budget", SearchBudget(limit=2, clock=lambda: clock[0])):
            self.api.get_best_faq.return_value = ("answer", 0.9)
            for address in ["1.1.1.1", "2.2.2.2"]:
                self.assertEqual(self.client.post("/ask", json={"question": "q"},
                    headers={"X-Forwarded-For": address}).status_code, 200)
            response = self.client.post("/ask", json={"question": "q"},
                                        headers={"X-Forwarded-For": "3.3.3.3", "Origin": "https://website.example"})
            self.assertEqual(response.status_code, 429)
            self.assertEqual(response.headers["Retry-After"], "60")
            self.assertEqual(response.headers.get("access-control-allow-origin"), "*")
            self.assertEqual(response.headers.get("access-control-expose-headers"), "Retry-After")
            self.assertEqual(self.api.get_best_faq.call_count, 2)
            clock[0] += 59.5
            self.assertEqual(self.client.post("/ask", json={"question": "q"}).headers["Retry-After"], "1")
            clock[0] += 0.5
            self.assertEqual(self.client.post("/ask", json={"question": "q"}).status_code, 200)

    def test_concurrent_search_burst_and_recovery(self):
        entered = threading.Event()
        release = threading.Event()
        lock = threading.Lock()
        count = [0]

        def search(*args):
            with lock:
                count[0] += 1
                if count[0] == 2:
                    entered.set()
            if not release.wait(10):
                raise RuntimeError("test timed out")
            return "answer", 0.9

        with patch.object(self.api, "get_best_faq", side_effect=search), ThreadPoolExecutor(max_workers=3) as pool:
            first = [pool.submit(self.client.post, "/ask", json={"question": "q"}) for _ in range(2)]
            try:
                self.assertTrue(entered.wait(5))
                blocked = pool.submit(self.client.post, "/ask", json={"question": "q"}).result(timeout=5)
                self.assertEqual(blocked.status_code, 429)
                self.assertEqual(blocked.headers["Retry-After"], "1")
            finally:
                release.set()
            self.assertEqual([f.result().status_code for f in first], [200, 200])
            self.assertEqual(self.client.post("/ask", json={"question": "q"}).status_code, 200)

    def test_capacity_released_after_failure(self):
        budget = SearchBudget(concurrency=1)
        with self.assertRaises(RuntimeError):
            with budget.enter():
                raise RuntimeError("failure")
        with budget.enter():
            self.assertEqual(budget.active, 1)


if __name__ == "__main__":
    unittest.main()
