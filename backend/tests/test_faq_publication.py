from bson import ObjectId

from admin_api_case import AdminApiCase


class FAQPublicationTests(AdminApiCase):
    def setUp(self):
        token = self.auth.create_token("operator")
        self.headers = {"Authorization": f"Bearer {token}"}
        self.id = ObjectId()
        self.collection = self.api.faq_collection
        self.collection.update_one.reset_mock()

    def test_new_faq_is_created_as_draft(self):
        response = self.client.post(
            "/admin/faqs",
            headers=self.headers,
            json={"question": "Hours?", "answer": "Open daily"},
        )
        self.assertEqual(response.status_code, 200)
        self.collection.insert_one.assert_called_once_with({
            "question": "Hours?",
            "answer": "Open daily",
            "published": False,
            "project_id": "default",
        })

    def test_admin_can_publish_and_unpublish_faq(self):
        self.collection.update_one.return_value.matched_count = 1
        for published in (True, False):
            with self.subTest(published=published):
                response = self.client.patch(
                    f"/admin/faqs/{self.id}/publication",
                    headers=self.headers,
                    json={"published": published},
                )
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json()["published"], published)
                self.collection.update_one.assert_called_with(
                    {"_id": self.id, "project_id": "default"}, {"$set": {"published": published}}
                )

    def test_publication_requires_admin_token(self):
        response = self.client.patch(
            f"/admin/faqs/{self.id}/publication", json={"published": True}
        )
        self.assertIn(response.status_code, (401, 403))
        self.collection.update_one.assert_not_called()

    def test_invalid_or_missing_faq_cannot_be_published(self):
        invalid = self.client.patch(
            "/admin/faqs/invalid/publication",
            headers=self.headers,
            json={"published": True},
        )
        self.assertEqual(invalid.status_code, 400)
        self.collection.update_one.assert_not_called()

        self.collection.update_one.return_value.matched_count = 0
        missing = self.client.patch(
            f"/admin/faqs/{self.id}/publication",
            headers=self.headers,
            json={"published": True},
        )
        self.assertEqual(missing.status_code, 404)

    def test_admin_list_treats_legacy_faq_as_published(self):
        self.collection.find.return_value = [{
            "_id": self.id,
            "question": "Hours?",
            "answer": "Open daily",
        }]
        response = self.client.get("/admin/faqs", headers=self.headers)
        self.assertEqual(response.status_code, 200)
        self.assertIs(response.json()[0]["published"], True)


if __name__ == "__main__":
    import unittest

    unittest.main()
