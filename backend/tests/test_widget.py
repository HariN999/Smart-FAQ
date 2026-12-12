from html.parser import HTMLParser
from urllib.parse import urljoin

from admin_api_case import AdminApiCase


class WidgetAssets(HTMLParser):
    def __init__(self):
        super().__init__()
        self.paths = []

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        if tag == "script":
            self.paths.append(attributes["src"])
        if tag == "link" and attributes.get("rel") == "stylesheet":
            self.paths.append(attributes["href"])


class WidgetTests(AdminApiCase):
    def test_embed_page_and_its_assets_load_without_admin_credentials(self):
        page = self.client.get("/widget/?project_id=example")
        self.assertEqual(page.status_code, 200)
        assets = WidgetAssets()
        assets.feed(page.text)
        self.assertCountEqual(assets.paths, ["widget.js?v=2", "widget.css?v=2"])
        for path in assets.paths:
            self.assertEqual(self.client.get(urljoin(str(page.url), path)).status_code, 200)

    def test_floating_assets_are_public_and_have_browser_content_types(self):
        for path, mime in (("loader.js", "javascript"), ("loader.css", "text/css")):
            with self.subTest(path=path):
                response = self.client.get(f"/widget/{path}")
                self.assertEqual(response.status_code, 200)
                self.assertIn(mime, response.headers["content-type"])

    def test_widget_documents_and_dependencies_revalidate_after_upgrades(self):
        for path in ("?project_id=default", "loader.js", "loader.css?v=2",
                     "widget.js?v=2", "widget.css?v=2", "tokens.css"):
            with self.subTest(path=path):
                response = self.client.get("/widget/" + path)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.headers["cache-control"], "no-cache")
                checked = self.client.get("/widget/" + path, headers={"If-None-Match": response.headers["etag"]})
                self.assertEqual(checked.status_code, 304)
                self.assertEqual(checked.headers["cache-control"], "no-cache")
