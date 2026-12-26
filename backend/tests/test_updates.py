"""Unit and API tests for version metadata and optional GitHub Releases update discovery."""
from __future__ import annotations

import json
import os
import sys
import tempfile
import threading
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

from pymongo import MongoClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import updates
import version
from admin_api_case import AdminApiCase


class FakeCollection:
    """Minimal in-memory Mongo-like single-document collection for deterministic tests."""

    def __init__(self, initial: dict | None = None):
        self._doc = dict(initial) if initial else None

    def find_one(self, query):
        if self._doc and self._doc.get("_id") == query.get("_id"):
            return dict(self._doc)
        return None

    def update_one(self, query, update, upsert=False):
        if self._doc is None:
            if not upsert:
                return
            self._doc = {"_id": query["_id"]}
        if "$set" in update:
            self._doc.update(update["$set"])


def rel_info(ver: str, *, is_dev: bool = False, commit: str | None = None) -> dict:
    return {
        "version": ver,
        "display_version": ver if is_dev else f"v{ver}",
        "build_type": "development" if is_dev else "release",
        "is_development": is_dev,
        "commit": commit,
    }


def gh_release(tag: str, *, draft=False, prerelease=False, body="", url=None, published_at="2026-12-26T00:00:00Z"):
    return {
        "tag_name": tag,
        "draft": draft,
        "prerelease": prerelease,
        "body": body,
        "html_url": url or f"https://github.com/HariN999/IntelliFAQ/releases/tag/{tag}",
        "published_at": published_at,
    }


class VersionTests(unittest.TestCase):
    def test_semver_comparison_handles_multidigit_and_prerelease(self):
        self.assertTrue(version.is_newer_stable(version.parse_stable_semver("v1.10.0"), version.parse_semver("1.9.0")))
        self.assertFalse(version.is_newer_stable(version.parse_stable_semver("v1.9.0"), version.parse_semver("1.10.0")))
        self.assertTrue(version.is_newer_stable(version.parse_stable_semver("v1.0.0"), version.parse_semver("1.0.0-rc.1")))
        self.assertFalse(version.is_newer_stable(version.parse_stable_semver("v1.0.0"), version.parse_semver("1.0.0")))
        self.assertIsNone(version.parse_stable_semver("v1.0.0-beta.1"))
        self.assertIsNone(version.parse_stable_semver("nightly"))

    def test_dev_build_metadata_never_reports_official_release(self):
        with tempfile.TemporaryDirectory() as tmp:
            info_file = Path(tmp) / "build_info.json"
            info_file.write_text(json.dumps({"version": "0.0.0-dev", "commit": "abcdef123456", "build_type": ""}))
            with patch.object(version, "BUILD_INFO_FILE", info_file):
                info = version.get_build_info()
            self.assertTrue(info["is_development"])
            self.assertEqual(info["build_type"], "development")
            self.assertEqual(info["version"], "0.0.0-dev")
            self.assertEqual(info["display_version"], "0.0.0-dev (abcdef1)")

            # Prerelease reports build_type='prerelease', is_prerelease=True, and stays is_development=True.
            info_file.write_text(json.dumps({"version": "1.0.0-rc.1", "commit": "", "build_type": "release"}))
            with patch.object(version, "BUILD_INFO_FILE", info_file):
                info = version.get_build_info()
            self.assertEqual(info["build_type"], "prerelease")
            self.assertTrue(info["is_prerelease"])
            self.assertTrue(info["is_development"])
            self.assertEqual(info["display_version"], "v1.0.0-rc.1")

            # Valid stable release build reports official release.
            info_file.write_text(json.dumps({"version": "v1.0.0", "commit": "1234567", "build_type": ""}))
            with patch.object(version, "BUILD_INFO_FILE", info_file):
                info = version.get_build_info()
            self.assertEqual(info["build_type"], "release")
            self.assertFalse(info["is_prerelease"])
            self.assertFalse(info["is_development"])
            self.assertEqual(info["display_version"], "v1.0.0")

    def test_repo_version_file_reports_development(self):
        with patch.object(version, "BUILD_INFO_FILE", Path("/nonexistent/build_info.json")):
            info = version.get_build_info()
        self.assertTrue(info["is_development"])
        self.assertNotEqual(info["display_version"], "v1.0.0")


class UpdatePolicyTests(unittest.TestCase):
    def setUp(self):
        self.now = datetime(2026, 12, 26, 12, 0, 0, tzinfo=timezone.utc)

    def test_excludes_drafts_prereleases_and_invalid_urls(self):
        parsed = updates.parse_eligible_releases([
            gh_release("v1.0.0", draft=True),
            gh_release("v1.1.0", prerelease=True),
            gh_release("v1.2.0-rc.1"),
            gh_release("v1.3.0-alpha.2"),
            gh_release("untagged"),
            gh_release("v1.0.1", url="https://evil.example/releases/tag/v1.0.1"),
        ])
        self.assertEqual([r["version"] for r in parsed], ["1.0.1"])
        self.assertIsNone(parsed[0]["release_url"])

    def test_explicit_metadata_only_ignores_prose_and_malformed_json(self):
        self.assertEqual(updates.extract_release_severity("Critical security fix! Important update."), "normal")
        self.assertEqual(updates.extract_release_severity('<!-- intellifaq-update: {bad json} -->'), "normal")
        self.assertEqual(updates.extract_release_severity('<!-- intellifaq-update: {"severity": "urgent"} -->'), "normal")
        self.assertEqual(updates.extract_release_severity('<!-- intellifaq-update: {"severity": "important"} -->'), "important")
        self.assertEqual(
            updates.extract_release_severity(
                '<!-- intellifaq-update: {"severity": "important"} -->\n<!-- intellifaq-update: {"severity": "security"} -->'
            ),
            "security",
        )

    def test_classification_policy_patch_minor_major_and_security_preservation(self):
        # No published stable release (e.g. only prereleases exist): MUST NOT report up_to_date.
        rc_info = {
            "version": "1.0.0-rc.1",
            "display_version": "v1.0.0-rc.1",
            "build_type": "prerelease",
            "is_development": True,
            "is_prerelease": True,
            "commit": "abcdef123456",
        }
        empty_col = FakeCollection()
        no_stable = updates.check_for_updates(
            empty_col,
            fetcher=lambda: updates.parse_eligible_releases([gh_release("v1.0.0-rc.1", prerelease=True)]),
            now_fn=lambda: self.now,
            build_info_fn=lambda: rc_info,
        )
        self.assertEqual(no_stable["status"], "no_stable_release")
        self.assertIsNone(no_stable["latest_stable"])
        self.assertFalse(no_stable["update_available"])
        self.assertFalse(no_stable["show_banner"])

        # Legacy cached doc with last_status='up_to_date' and no cached stable releases still reports no_stable_release.
        legacy = updates.evaluate_updates(
            rc_info,
            {"last_success_at": "2026-12-26T12:00:00Z", "last_status": "up_to_date", "cached_releases": []},
        )
        self.assertEqual(legacy["status"], "no_stable_release")

        # When v1.0.0 stable IS published, an installed RC sees the stable upgrade.
        rc_to_stable = updates.check_for_updates(
            empty_col,
            fetcher=lambda: updates.parse_eligible_releases([gh_release("v1.0.0")]),
            now_fn=lambda: self.now + timedelta(hours=1),
            build_info_fn=lambda: rc_info,
        )
        self.assertEqual(rc_to_stable["status"], "update_available")
        self.assertEqual(rc_to_stable["available_version"], "1.0.0")
        self.assertTrue(rc_to_stable["show_banner"])

        # Up to date (equal and older)
        col = FakeCollection()
        res = updates.check_for_updates(
            col,
            fetcher=lambda: updates.parse_eligible_releases([gh_release("v1.0.0"), gh_release("v0.9.0")]),
            now_fn=lambda: self.now,
            build_info_fn=lambda: rel_info("1.0.0"),
        )
        self.assertEqual(res["status"], "up_to_date")
        self.assertFalse(res["update_available"])
        self.assertFalse(res["show_banner"])

        # Routine patch: visible in settings only (NO banner)
        res = updates.check_for_updates(
            col,
            fetcher=lambda: updates.parse_eligible_releases([gh_release("v1.0.1"), gh_release("v1.0.0")]),
            now_fn=lambda: self.now,
            build_info_fn=lambda: rel_info("1.0.0"),
        )
        self.assertTrue(res["update_available"])
        self.assertEqual(res["classification"], "patch")
        self.assertFalse(res["show_banner"])

        # Minor: compact dismissible banner
        res = updates.check_for_updates(
            col,
            fetcher=lambda: updates.parse_eligible_releases([gh_release("v1.1.0")]),
            now_fn=lambda: self.now,
            build_info_fn=lambda: rel_info("1.0.0"),
        )
        self.assertEqual(res["classification"], "minor")
        self.assertTrue(res["show_banner"])

        # Major: banner advising compatibility review
        res = updates.check_for_updates(
            col,
            fetcher=lambda: updates.parse_eligible_releases([gh_release("v2.0.0")]),
            now_fn=lambda: self.now,
            build_info_fn=lambda: rel_info("1.0.0"),
        )
        self.assertEqual(res["classification"], "major")
        self.assertTrue(res["show_banner"])

        # Security release followed by a later routine patch: security MUST NOT be hidden!
        res = updates.check_for_updates(
            col,
            fetcher=lambda: updates.parse_eligible_releases([
                gh_release("v1.0.2", body="Routine wording polish."),
                gh_release("v1.0.1", body='<!-- intellifaq-update: {"severity": "security"} -->\nFixes auth.'),
            ]),
            now_fn=lambda: self.now,
            build_info_fn=lambda: rel_info("1.0.0"),
        )
        self.assertEqual(res["available_version"], "1.0.2")
        self.assertEqual(res["classification"], "security")
        self.assertEqual(res["important_release"]["version"], "1.0.1")
        self.assertTrue(res["show_banner"])

    def test_dismissal_and_banner_removal_after_upgrade(self):
        col = FakeCollection()
        updates.check_for_updates(
            col,
            fetcher=lambda: updates.parse_eligible_releases([gh_release("v1.1.0")]),
            now_fn=lambda: self.now,
            build_info_fn=lambda: rel_info("1.0.0"),
        )
        dismissed = updates.dismiss_update_version(col, "1.1.0", build_info_fn=lambda: rel_info("1.0.0"))
        self.assertTrue(dismissed["dismissed"])
        self.assertFalse(dismissed["show_banner"])

        # Newer eligible release re-shows banner
        newer = updates.check_for_updates(
            col,
            fetcher=lambda: updates.parse_eligible_releases([gh_release("v1.2.0"), gh_release("v1.1.0")]),
            now_fn=lambda: self.now + timedelta(hours=1),
            build_info_fn=lambda: rel_info("1.0.0"),
        )
        self.assertFalse(newer["dismissed"])
        self.assertTrue(newer["show_banner"])

        # Upgrading to v1.2.0 removes banner immediately even from cache
        upgraded = updates.evaluate_updates(rel_info("1.2.0"), col.find_one({"_id": updates.SETTINGS_DOC_ID}))
        self.assertFalse(upgraded["update_available"])
        self.assertFalse(upgraded["show_banner"])

    def test_cache_interval_disabled_auto_check_and_manual_check(self):
        col = FakeCollection()
        calls = []

        def fake_fetch():
            calls.append(1)
            return updates.parse_eligible_releases([gh_release("v1.0.0")])

        updates.get_update_status(col, fetcher=fake_fetch, now_fn=lambda: self.now, build_info_fn=lambda: rel_info("1.0.0"))
        self.assertEqual(len(calls), 1)
        # Cached within 24h
        cached = updates.get_update_status(
            col, fetcher=fake_fetch, now_fn=lambda: self.now + timedelta(hours=23), build_info_fn=lambda: rel_info("1.0.0")
        )
        self.assertEqual(len(calls), 1)
        self.assertTrue(cached["from_cache"])

        # After 24h, automatic check runs again
        updates.get_update_status(
            col, fetcher=fake_fetch, now_fn=lambda: self.now + timedelta(hours=25), build_info_fn=lambda: rel_info("1.0.0")
        )
        self.assertEqual(len(calls), 2)

        # Disabled automatic checks prevent outbound calls on GET, while manual check still runs
        updates.set_auto_check_enabled(col, False, build_info_fn=lambda: rel_info("1.0.0"))
        updates.get_update_status(
            col, fetcher=fake_fetch, now_fn=lambda: self.now + timedelta(days=10), build_info_fn=lambda: rel_info("1.0.0")
        )
        self.assertEqual(len(calls), 2)
        manual = updates.check_for_updates(
            col, fetcher=fake_fetch, now_fn=lambda: self.now + timedelta(days=10), build_info_fn=lambda: rel_info("1.0.0")
        )
        self.assertEqual(len(calls), 3)
        self.assertFalse(manual["from_cache"])

    def test_concurrent_checks_only_trigger_one_fetch(self):
        col = FakeCollection()
        started = threading.Event()
        release = threading.Event()
        calls = []
        results = []

        def slow_fetch():
            calls.append(1)
            started.set()
            release.wait(timeout=3)
            return updates.parse_eligible_releases([gh_release("v1.0.0")])

        t1 = threading.Thread(
            target=lambda: results.append(
                updates.check_for_updates(col, fetcher=slow_fetch, now_fn=lambda: self.now, build_info_fn=lambda: rel_info("1.0.0"))
            )
        )
        t1.start()
        self.assertTrue(started.wait(timeout=2))
        r2 = updates.check_for_updates(col, fetcher=slow_fetch, now_fn=lambda: self.now, build_info_fn=lambda: rel_info("1.0.0"))
        self.assertTrue(r2["checking"])
        release.set()
        t1.join(timeout=3)
        self.assertEqual(len(calls), 1)

    def test_offline_rate_limit_and_backoff_preserve_cached_releases(self):
        col = FakeCollection()
        updates.check_for_updates(
            col,
            fetcher=lambda: updates.parse_eligible_releases([gh_release("v1.1.0")]),
            now_fn=lambda: self.now,
            build_info_fn=lambda: rel_info("1.0.0"),
        )

        def fail_offline():
            raise updates.UpdateFetchError("offline", "Offline", retry_after_seconds=900)

        offline = updates.check_for_updates(
            col, fetcher=fail_offline, now_fn=lambda: self.now + timedelta(hours=25), build_info_fn=lambda: rel_info("1.0.0")
        )
        self.assertEqual(offline["status"], "offline")
        self.assertTrue(offline["stale"])
        self.assertEqual(offline["latest_stable"]["version"], "1.1.0")

        # Backoff blocks immediate retry
        called = []
        def fail_called():
            called.append(1)
            raise updates.UpdateFetchError("rate_limited", "Limited", retry_after_seconds=3600)

        updates.check_for_updates(
            col, fetcher=fail_called, now_fn=lambda: self.now + timedelta(hours=25, minutes=1), build_info_fn=lambda: rel_info("1.0.0")
        )
        self.assertEqual(called, [])

    def test_fetch_github_releases_sends_no_sensitive_headers_and_handles_errors(self):
        import io
        import urllib.error

        captured = {}

        class FakeResp:
            status = 200
            def __init__(self, body):
                self._buf = io.BytesIO(body)
            def read(self, n=-1):
                return self._buf.read(n)
            def __enter__(self):
                return self
            def __exit__(self, *args):
                return False

        class FakeOpener:
            def __init__(self, outcome):
                self.outcome = outcome
            def open(self, req, timeout=None):
                captured["url"] = req.full_url
                captured["headers"] = dict(req.header_items())
                captured["timeout"] = timeout
                if isinstance(self.outcome, Exception):
                    raise self.outcome
                return self.outcome

        with patch("urllib.request.build_opener", return_value=FakeOpener(FakeResp(b"[]"))):
            self.assertEqual(updates.fetch_github_releases(), [])
        self.assertEqual(captured["url"], updates.RELEASES_API_URL)
        self.assertEqual(captured["timeout"], updates.REQUEST_TIMEOUT_SECONDS)
        self.assertEqual(set(k.lower() for k in captured["headers"]), {"accept", "user-agent"})
        self.assertEqual(captured["headers"]["User-agent"], "IntelliFAQ-Update-Check")

        # Malformed JSON
        with patch("urllib.request.build_opener", return_value=FakeOpener(FakeResp(b"{not-json"))):
            with self.assertRaises(updates.UpdateFetchError) as ctx:
                updates.fetch_github_releases()
            self.assertEqual(ctx.exception.status, "error")

        # HTTP 429 rate limit
        err_429 = urllib.error.HTTPError(updates.RELEASES_API_URL, 429, "Too Many Requests", {"Retry-After": "120"}, io.BytesIO(b""))
        with patch("urllib.request.build_opener", return_value=FakeOpener(err_429)):
            with self.assertRaises(updates.UpdateFetchError) as ctx:
                updates.fetch_github_releases()
            self.assertEqual(ctx.exception.status, "rate_limited")
            self.assertEqual(ctx.exception.retry_after_seconds, 120)

        # Offline URLError
        with patch("urllib.request.build_opener", return_value=FakeOpener(urllib.error.URLError("offline"))):
            with self.assertRaises(updates.UpdateFetchError) as ctx:
                updates.fetch_github_releases()
            self.assertEqual(ctx.exception.status, "offline")


class UpdatesApiAuthTests(AdminApiCase):
    def setUp(self):
        self.headers = {"Authorization": "Bearer " + self.auth.create_token("operator")}

    def test_all_update_endpoints_require_admin_jwt(self):
        self.assertEqual(self.client.get("/admin/system/updates").status_code, 401)
        self.assertEqual(self.client.post("/admin/system/updates/check").status_code, 401)
        self.assertEqual(self.client.put("/admin/system/updates/preferences", json={"auto_check_enabled": False}).status_code, 401)
        self.assertEqual(self.client.post("/admin/system/updates/dismiss", json={"version": "1.1.0"}).status_code, 401)

    def test_dismiss_rejects_invalid_semver(self):
        resp = self.client.post("/admin/system/updates/dismiss", headers=self.headers, json={"version": "not-semver"})
        self.assertEqual(resp.status_code, 422)

    def test_preferences_and_get_use_persisted_collection(self):
        fake = FakeCollection()
        with patch.object(self.api, "system_settings_collection", fake), \
             patch.object(self.api.updates, "fetch_github_releases", side_effect=AssertionError("Must not call GitHub when disabled")):
            pref = self.client.put("/admin/system/updates/preferences", headers=self.headers, json={"auto_check_enabled": False})
            self.assertEqual(pref.status_code, 200)
            self.assertFalse(pref.json()["auto_check_enabled"])
            status = self.client.get("/admin/system/updates", headers=self.headers)
            self.assertEqual(status.status_code, 200)
            self.assertEqual(status.json()["status"], "disabled")
            self.assertFalse(status.json()["show_banner"])


@unittest.skipUnless(os.environ.get("INTELLIFAQ_TEST_MONGO_URI"), "requires a test MongoDB URI")
class UpdatesPersistenceIntegrationTests(unittest.TestCase):
    def test_preferences_cache_and_dismissal_persist_in_mongodb(self):
        client = MongoClient(os.environ["INTELLIFAQ_TEST_MONGO_URI"], serverSelectionTimeoutMS=3000)
        self.addCleanup(client.close)
        db = client["intellifaq_updates_test_" + uuid4().hex]
        self.addCleanup(client.drop_database, db.name)
        col = db["system_settings"]
        now = datetime(2026, 12, 26, 12, 0, 0, tzinfo=timezone.utc)

        updates.check_for_updates(
            col,
            fetcher=lambda: updates.parse_eligible_releases([gh_release("v1.1.0")]),
            now_fn=lambda: now,
            build_info_fn=lambda: rel_info("1.0.0"),
        )
        updates.set_auto_check_enabled(col, False, build_info_fn=lambda: rel_info("1.0.0"))
        updates.dismiss_update_version(col, "1.1.0", build_info_fn=lambda: rel_info("1.0.0"))

        # Simulate process restart with a fresh MongoClient pointing to the same database.
        restarted = MongoClient(os.environ["INTELLIFAQ_TEST_MONGO_URI"], serverSelectionTimeoutMS=3000)
        self.addCleanup(restarted.close)
        restarted_col = restarted[db.name]["system_settings"]
        state = updates.get_update_status(
            restarted_col,
            fetcher=lambda: (_ for _ in ()).throw(AssertionError("Must not call GitHub when disabled")),
            now_fn=lambda: now + timedelta(days=5),
            build_info_fn=lambda: rel_info("1.0.0"),
        )
        self.assertFalse(state["auto_check_enabled"])
        self.assertTrue(state["dismissed"])
        self.assertFalse(state["show_banner"])
        self.assertEqual(state["latest_stable"]["version"], "1.1.0")


if __name__ == "__main__":
    unittest.main()
