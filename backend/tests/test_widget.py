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
        self.assertCountEqual(assets.paths, ["widget.js", "widget.css"])
        for path in assets.paths:
            self.assertEqual(self.client.get(urljoin(str(page.url), path)).status_code, 200)
