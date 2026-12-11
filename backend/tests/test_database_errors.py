from unittest.mock import patch

from pymongo.errors import AutoReconnect, OperationFailure, ServerSelectionTimeoutError

from admin_api_case import AdminApiCase


class DatabaseErrorTests(AdminApiCase):
    def setUp(self):
        self.headers = {"Authorization": "Bearer " + self.auth.create_token("operator")}

    def test_search_outage_is_not_an_unanswered_question(self):
        error = ServerSelectionTimeoutError("mongodb://user:private-password@host")
        with patch.object(self.api, "get_best_faq", side_effect=[error, ("Recovered", 0.9)]):
            with self.assertLogs("app", level="ERROR") as logs:
                response = self.client.post("/ask", json={"question": "private-question"})
            self.assertEqual(response.status_code, 503)
            self.assertEqual(response.json(), {"detail": "Database temporarily unavailable."})
            self.assertIn("ask_question", logs.output[0])
            self.assertIn("ServerSelectionTimeoutError", logs.output[0])
            self.assertNotIn("private-password", str(logs.output))
            self.assertNotIn("private-question", str(logs.output))
            self.api.unanswered_questions.update_one.assert_not_called()
            recovered = self.client.post("/ask", json={"question": "Another question"})
            self.assertEqual(recovered.json(), {"answer": "Recovered", "confidence": 0.9})

    def test_admin_lookup_and_write_outages(self):
        with patch.object(self.api.project_collection, "find_one", side_effect=AutoReconnect()):
            with self.assertLogs("app", level="ERROR"):
                response = self.client.get("/admin/faqs", headers=self.headers)
            self.assertEqual(response.status_code, 503)
        with patch.object(self.api.faq_collection, "insert_one", side_effect=AutoReconnect()) as write:
            with self.assertLogs("app", level="ERROR") as logs:
                response = self.client.post("/admin/faqs", headers=self.headers,
                                            json={"question": "When?", "answer": "Tomorrow"})
            self.assertEqual(response.status_code, 503)
            self.assertNotIn(self.headers["Authorization"], str(logs.output))
            write.assert_called_once()

    def test_review_keeps_retry_message_without_exception_text(self):
        with patch.object(self.api.inbox, "review", side_effect=AutoReconnect("private-details")):
            with self.assertLogs("app", level="ERROR") as logs:
                response = self.client.post("/admin/unanswered-questions/group/review",
                                            headers=self.headers, json={"action": "dismiss"})
            self.assertEqual(response.status_code, 503)
            self.assertEqual(response.json(), {"detail": "Could not complete review. Retry this action."})
            self.assertNotIn("private-details", str(logs.output))

    def test_permanent_database_error_is_not_reported_as_an_outage(self):
        with patch.object(self.api, "get_best_faq", side_effect=OperationFailure("private-details")):
            with self.assertLogs("app", level="ERROR") as logs:
                response = self.client.post("/ask", json={"question": "When?"})
            self.assertEqual(response.status_code, 500)
            self.assertNotIn("private-details", response.text + str(logs.output))
