from bson import ObjectId

from admin_api_case import AdminApiCase


class FAQEditTests(AdminApiCase):
    def setUp(self):
        self.id = ObjectId()
        self.url = f"/admin/faqs/{self.id}"
        token = self.auth.create_token("operator")
        self.headers = {"Authorization": f"Bearer {token}"}
        self.body = {"question": " Hours? ", "answer": " Open daily "}
        self.update = self.api.faq_collection.update_one
        self.update.reset_mock()

    def test_save_and_repeat_preserve_id(self):
        self.update.return_value.matched_count = 1
        for modified in (1, 0):
            self.update.return_value.modified_count = modified
            response = self.client.put(self.url, headers=self.headers, json=self.body)
            self.assertEqual(response.status_code, 200)
            self.update.assert_called_with(
                {"_id": self.id, "project_id": "default"}, {"$set": {"question": "Hours?", "answer": "Open daily"}, "$unset": {"embedding": ""}}
            )

    def test_unknown_id(self):
        self.update.return_value.matched_count = 0
        response = self.client.put(self.url, headers=self.headers, json=self.body)
        self.assertEqual(response.status_code, 404)

    def test_invalid_id(self):
        response = self.client.put("/admin/faqs/invalid", headers=self.headers, json=self.body)
        self.assertEqual(response.status_code, 400)
        self.update.assert_not_called()

    def test_invalid_fields(self):
        for field in self.body:
            for invalid in ("  ", None):
                body = dict(self.body)
                if invalid is None:
                    del body[field]
                else:
                    body[field] = invalid
                with self.subTest(body=body):
                    response = self.client.put(self.url, headers=self.headers, json=body)
                    self.assertEqual(response.status_code, 422)
        self.update.assert_not_called()

    def test_requires_admin_token(self):
        for headers in ({}, {"Authorization": "Bearer invalid"}):
            response = self.client.put(self.url, headers=headers, json=self.body)
            self.assertIn(response.status_code, (401, 403))
        self.update.assert_not_called()
