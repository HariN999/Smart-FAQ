"""Unit tests for scripts/package_release.py asset generation and release guards."""
from __future__ import annotations

import hashlib
import io
import json
import os
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
import package_release

VALID_SHA = "c8f85fdc83e9c740aead04a9f40874b5111bff04"
OTHER_SHA = "d1cc256aa21d2067a39011343c82ad64d3733b11"
VALID_DIGEST = "sha256:" + "a" * 64
CONFIG_DIGEST = "sha256:" + "b" * 64
LAYER_DIGEST = "sha256:" + "c" * 64


def make_oci_manifest_bytes(
    *,
    media_type: str = package_release.OCI_IMAGE_MANIFEST_MEDIA_TYPE,
    config_digest: str = CONFIG_DIGEST,
    layers: list[dict] | None = None,
    extra: dict | None = None,
) -> bytes:
    payload: dict = {
        "schemaVersion": 2,
        "mediaType": media_type,
        "config": {
            "mediaType": "application/vnd.oci.image.config.v1+json",
            "digest": config_digest,
            "size": 123,
        },
        "layers": [
            {
                "mediaType": "application/vnd.oci.image.layer.v1.tar+gzip",
                "digest": LAYER_DIGEST,
                "size": 456,
            }
        ]
        if layers is None
        else layers,
    }
    if extra:
        payload.update(extra)
    return json.dumps(payload, sort_keys=True).encode("utf-8")


class PackageReleaseTests(unittest.TestCase):
    def test_valid_stable_and_prerelease_tags_and_noncanonical_rejection(self):
        self.assertEqual(package_release.parse_release_tag("v1.0.0"), ("v1.0.0", "1.0.0", False))
        self.assertEqual(package_release.parse_release_tag("v1.0.0-rc.1"), ("v1.0.0-rc.1", "1.0.0-rc.1", True))
        self.assertEqual(package_release.parse_release_tag("v1.2.3-beta.2"), ("v1.2.3-beta.2", "1.2.3-beta.2", True))
        for bad in (
            "",
            "latest",
            "1.0.0",
            "v0.0.0",
            "v0.0.0-rc.1",
            "v1.0.0-dev",
            "v1.0.0-rc.0",
            "v1.0.0+build.1",
            "v01.0.0",
            " v1.0.0",
            "v1.0.0-rc.1 ",
            "v1.0.0\n",
            "main",
            "v1.0",
        ):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                package_release.parse_release_tag(bad)

    def test_package_prerelease_and_stable_assets_and_tamper_detection(self):
        for tag, image_tag, channel in (
            ("v1.0.0-rc.1", "1.0.0-rc.1", "prerelease"),
            ("v1.0.0", "1.0.0", "stable"),
        ):
            with self.subTest(tag=tag), tempfile.TemporaryDirectory() as tmp:
                out = Path(tmp) / "assets"
                meta = package_release.package_release(out, tag, commit=VALID_SHA, digest=VALID_DIGEST)
                self.assertEqual(meta["channel"], channel)
                self.assertEqual(
                    sorted(p.name for p in out.iterdir()),
                    ["LICENSE", "RELEASE-INFO.txt", "SHA256SUMS", "compose.external.yaml", "compose.yaml"],
                )
                compose = (out / "compose.yaml").read_text(encoding="utf-8")
                self.assertIn(f"ghcr.io/harin999/intellifaq:{image_tag}", compose)
                self.assertNotIn("intellifaq:2.0.0", compose)
                self.assertNotIn("intellifaq:latest", compose)
                self.assertNotIn("pending PR 3", compose)
                info = (out / "RELEASE-INFO.txt").read_text(encoding="utf-8")
                self.assertIn(f"Channel: {channel}", info)
                self.assertIn(f"Image Digest: {VALID_DIGEST}", info)
                self.assertIn(f"Source Commit: {VALID_SHA}", info)
                package_release.verify_checksums(out)

                # Tampering breaks verification.
                (out / "LICENSE").write_text("tampered\n", encoding="utf-8")
                with self.assertRaises(ValueError):
                    package_release.verify_checksums(out)

    def test_package_rejects_invalid_commit_or_digest(self):
        with tempfile.TemporaryDirectory() as tmp:
            for bad_commit in ("not-hex", VALID_SHA.upper(), "abc123"):
                with self.subTest(commit=bad_commit), self.assertRaises(ValueError):
                    package_release.package_release(Path(tmp) / "a", "v1.0.0", commit=bad_commit)
            for bad_digest in ("sha256:bad", VALID_DIGEST.upper(), "a" * 64):
                with self.subTest(digest=bad_digest), self.assertRaises(ValueError):
                    package_release.package_release(Path(tmp) / "b", "v1.0.0", digest=bad_digest)

    def test_verify_checksums_rejects_malformed_duplicate_extra_and_unsafe_entries(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "assets"
            package_release.package_release(out, "v1.0.0", commit=VALID_SHA, digest=VALID_DIGEST)
            valid_sums = (out / "SHA256SUMS").read_text(encoding="utf-8")

            # Unexpected extra file.
            extra = out / "unexpected.txt"
            extra.write_text("surprise", encoding="utf-8")
            with self.assertRaises(ValueError):
                package_release.verify_checksums(out)
            extra.unlink()

            # Unsafe paths, malformed lines, invalid digest, duplicate entry.
            license_sha = package_release.sha256_file(out / "LICENSE")
            for bad_sums in (
                valid_sums.replace("  ", " ", 1),
                f"{'Z' * 64}  LICENSE\n",
                f"{license_sha}  ../LICENSE\n",
                f"{license_sha}  sub/LICENSE\n",
                f"{license_sha}  sub\\LICENSE\n",
                f"{license_sha}  .hidden\n",
                valid_sums + f"{license_sha}  LICENSE\n",
            ):
                with self.subTest(bad_sums=bad_sums.splitlines()[0]):
                    (out / "SHA256SUMS").write_text(bad_sums, encoding="utf-8")
                    with self.assertRaises(ValueError):
                        package_release.verify_checksums(out)

    def test_render_compose_rejects_wrong_placeholders_and_latest(self):
        with self.assertRaises(ValueError):
            package_release.render_compose("services: {}", "ghcr.io/harin999/intellifaq:1.0.0", "v1.0.0", False)
        bad = (
            "image: ${INTELLIFAQ_IMAGE:-ghcr.io/harin999/intellifaq:1.0.0}\n"
            "image: ${INTELLIFAQ_IMAGE:-ghcr.io/harin999/intellifaq:1.0.0}\n"
        )
        with self.assertRaises(ValueError):
            package_release.render_compose(bad, "ghcr.io/harin999/intellifaq:latest", "v1.0.0", False)


class ReleaseAuthorizationAndChecksTests(unittest.TestCase):
    def test_source_ref_and_mode_validation(self):
        self.assertEqual(package_release.validate_source_ref(VALID_SHA, "publish-prerelease"), VALID_SHA)
        self.assertEqual(package_release.validate_source_ref(VALID_SHA, "publish-stable"), VALID_SHA)
        self.assertEqual(package_release.validate_source_ref("main", "dry-run"), "main")
        for bad in ("main", "refs/heads/main", VALID_SHA[:12], VALID_SHA.upper(), f" {VALID_SHA}", f"{VALID_SHA} "):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                package_release.validate_source_ref(bad, "publish-stable")
        with self.assertRaises(ValueError):
            package_release.validate_source_ref("bad..ref", "dry-run")
        with self.assertRaises(ValueError):
            package_release.validate_source_ref("--upload-pack=evil", "dry-run")

        self.assertEqual(package_release.validate_release_mode("publish-prerelease", "v1.0.0-rc.1", True, "v1.0.0-rc.1", "main"), "prerelease")
        self.assertEqual(package_release.validate_release_mode("publish-stable", "v1.0.0", False, "v1.0.0", "main"), "release")
        with self.assertRaises(ValueError):
            package_release.validate_release_mode("publish-prerelease", "v1.0.0", False, "v1.0.0", "main")
        with self.assertRaises(ValueError):
            package_release.validate_release_mode("publish-stable", "v1.0.0-rc.1", True, "v1.0.0-rc.1", "main")
        with self.assertRaises(ValueError):
            package_release.validate_release_mode("publish-stable", "v1.0.0", False, " v1.0.0", "main")
        with self.assertRaises(ValueError):
            package_release.validate_release_mode("publish-stable", "v1.0.0", False, "v1.0.0", "feature")

    def test_verify_source_on_main_accepts_ancestors_and_fails_closed(self):
        # dry-run skips main ancestry check.
        package_release.verify_source_on_main(
            "main",
            OTHER_SHA,
            "dry-run",
            api_get_fn=lambda *_: (_ for _ in ()).throw(AssertionError("must not call API in dry-run")),
        )
        # identical and ahead (behind_by == 0) succeed.
        for status in ("identical", "ahead"):
            package_release.verify_source_on_main(
                VALID_SHA,
                VALID_SHA,
                "publish-stable",
                api_get_fn=lambda *_, s=status: (200, {}, json.dumps({"status": s, "behind_by": 0})),
            )
        # mismatched resolved SHA rejected.
        with self.assertRaises(ValueError):
            package_release.verify_source_on_main(VALID_SHA, OTHER_SHA, "publish-stable")
        # behind, diverged, non-zero behind_by, non-200, malformed JSON all fail closed.
        for resp in (
            (200, {}, json.dumps({"status": "behind", "behind_by": 1})),
            (200, {}, json.dumps({"status": "diverged", "behind_by": 2})),
            (200, {}, json.dumps({"status": "ahead", "behind_by": 1})),
            (404, {}, "{}"),
            (403, {}, "{}"),
            (500, {}, "{}"),
            (200, {}, "{bad-json"),
        ):
            with self.subTest(resp=resp), self.assertRaises(ValueError):
                package_release.verify_source_on_main(VALID_SHA, VALID_SHA, "publish-prerelease", api_get_fn=lambda *_, r=resp: r)

    def test_check_github_release_absent_paginates_drafts_and_fails_closed(self):
        calls: list[str] = []

        def api_ok(url: str, _token: str):
            calls.append(url)
            if "/releases/tags/" in url:
                return 404, {}, "{}"
            if "&page=1" in url:
                return 200, {"link": '<https://api.github.com/repos/HariN999/IntelliFAQ/releases?per_page=100&page=2>; rel="next"'}, json.dumps(
                    [{"tag_name": "v0.9.0", "draft": False, "id": 1}]
                )
            return 200, {}, json.dumps([{"tag_name": "v1.0.0-rc.1", "draft": True, "id": 2}])

        # Finds draft release on page 2!
        with self.assertRaises(ValueError) as ctx:
            package_release.check_github_release_absent("v1.0.0-rc.1", api_get_fn=api_ok)
        self.assertIn("draft", str(ctx.exception))
        self.assertEqual(len(calls), 3)

        # Clean absence across empty page.
        package_release.check_github_release_absent(
            "v1.0.0",
            api_get_fn=lambda url, _t: (404, {}, "{}") if "/releases/tags/" in url else (200, {}, "[]"),
        )
        # Published release at /releases/tags/{tag} rejected immediately.
        with self.assertRaises(ValueError):
            package_release.check_github_release_absent("v1.0.0", api_get_fn=lambda *_: (200, {}, "{}"))
        # Unexpected errors fail closed.
        for code in (401, 403, 500, 502):
            with self.subTest(code=code), self.assertRaises(ValueError):
                package_release.check_github_release_absent("v1.0.0", api_get_fn=lambda *_, c=code: (c, {}, "{}"))
        with self.assertRaises(ValueError):
            package_release.check_github_release_absent(
                "v1.0.0",
                api_get_fn=lambda url, _t: (404, {}, "{}") if "/releases/tags/" in url else (500, {}, "{}"),
            )
        with self.assertRaises(ValueError):
            package_release.check_github_release_absent(
                "v1.0.0",
                api_get_fn=lambda url, _t: (404, {}, "{}") if "/releases/tags/" in url else (200, {}, "{bad"),
            )

    def test_verify_remote_image_absent_fails_closed(self):
        # Exit 0 means image already exists.
        with self.assertRaises(ValueError):
            package_release.verify_remote_image_absent(0, "", "ghcr.io/harin999/intellifaq:1.0.0")
        # Confirmed absence messages pass.
        for msg in (
            "time=... level=fatal msg=\"Error parsing image name: reading manifest 1.0.0 in ghcr.io/harin999/intellifaq: manifest unknown\"",
            "FATA[0000] Error reading manifest: name unknown",
            "Error: Status 404 Not Found",
        ):
            package_release.verify_remote_image_absent(1, msg, "ghcr.io/harin999/intellifaq:1.0.0")
        # Auth, permission, network, server, or ambiguous errors MUST fail closed.
        for err in (
            "requested access to the resource is denied",
            "unauthorized: authentication required",
            "manifest unknown: 403 forbidden",
            "Status 500 Internal Server Error",
            "dial tcp: i/o timeout",
            "connection refused",
            "some unexpected registry error",
            "",
        ):
            with self.subTest(err=err), self.assertRaises(ValueError):
                package_release.verify_remote_image_absent(1, err, "ghcr.io/harin999/intellifaq:1.0.0")

    def test_oci_manifest_and_label_validation(self):
        raw = make_oci_manifest_bytes()
        expected = f"sha256:{hashlib.sha256(raw).hexdigest()}"
        manifest_digest, config_digest = package_release.parse_and_validate_oci_manifest(raw, expected_digest=expected)
        self.assertEqual(manifest_digest, expected)
        self.assertEqual(config_digest, CONFIG_DIGEST)
        self.assertNotEqual(manifest_digest, config_digest)

        # Reject wrong digest, image index, docker v2s2 manifest, empty layers, malformed JSON.
        with self.assertRaises(ValueError):
            package_release.parse_and_validate_oci_manifest(raw, expected_digest=CONFIG_DIGEST)
        with self.assertRaises(ValueError):
            package_release.parse_and_validate_oci_manifest(
                make_oci_manifest_bytes(media_type="application/vnd.oci.image.index.v1+json")
            )
        with self.assertRaises(ValueError):
            package_release.parse_and_validate_oci_manifest(
                make_oci_manifest_bytes(media_type="application/vnd.docker.distribution.manifest.v2+json")
            )
        with self.assertRaises(ValueError):
            package_release.parse_and_validate_oci_manifest(make_oci_manifest_bytes(layers=[]))
        with self.assertRaises(ValueError):
            package_release.parse_and_validate_oci_manifest(b"{not-json")

        good_labels = {
            "org.opencontainers.image.title": "IntelliFAQ",
            "org.opencontainers.image.version": "1.0.0-rc.1",
            "org.opencontainers.image.revision": VALID_SHA,
            "org.opencontainers.image.licenses": "MIT",
            "org.opencontainers.image.source": "https://github.com/HariN999/IntelliFAQ",
        }
        package_release.verify_oci_labels(good_labels, expected_version="1.0.0-rc.1", expected_commit=VALID_SHA)
        for key in good_labels:
            bad = dict(good_labels)
            bad[key] = "wrong"
            with self.subTest(key=key), self.assertRaises(ValueError):
                package_release.verify_oci_labels(bad, expected_version="1.0.0-rc.1", expected_commit=VALID_SHA)

    def test_cli_behaviors_and_non_zero_errors(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            manifest_path = root / "manifest.json"
            manifest_path.write_bytes(make_oci_manifest_bytes())
            env_out = root / "out.env"
            with redirect_stdout(io.StringIO()):
                package_release.main(["--verify-manifest", str(manifest_path), "--out-env", str(env_out)])
            written = env_out.read_text(encoding="utf-8")
            self.assertIn("image_digest=sha256:", written)
            self.assertIn(f"config_digest={CONFIG_DIGEST}", written)

            labels_path = root / "labels.json"
            labels_path.write_text(
                json.dumps({
                    "org.opencontainers.image.title": "IntelliFAQ",
                    "org.opencontainers.image.version": "1.0.0",
                    "org.opencontainers.image.revision": VALID_SHA,
                    "org.opencontainers.image.licenses": "MIT",
                    "org.opencontainers.image.source": "https://github.com/HariN999/IntelliFAQ",
                }),
                encoding="utf-8",
            )
            with redirect_stdout(io.StringIO()):
                package_release.main(["--verify-labels", str(labels_path), "--version", "1.0.0", "--commit", VALID_SHA])

            err_file = root / "skopeo.err"
            err_file.write_text("403 forbidden", encoding="utf-8")
            with redirect_stderr(io.StringIO()), self.assertRaises(SystemExit) as ctx:
                package_release.main([
                    "--classify-skopeo-absence",
                    "--image-ref", "ghcr.io/harin999/intellifaq:1.0.0",
                    "--exit-code", "1",
                    "--stderr-file", str(err_file),
                ])
            self.assertEqual(ctx.exception.code, 1)

            inputs_out = root / "inputs.env"
            with patch.dict(os.environ, {
                "INPUT_VERSION": "v1.0.0-rc.1",
                "INPUT_MODE": "publish-prerelease",
                "INPUT_CONFIRM": "v1.0.0-rc.1",
                "INPUT_SOURCE_REF": VALID_SHA,
                "REF_NAME": "main",
            }), redirect_stdout(io.StringIO()):
                package_release.main(["--validate-inputs", "--out-env", str(inputs_out)])
            self.assertIn("tag=v1.0.0-rc.1", inputs_out.read_text(encoding="utf-8"))

            with redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
                package_release.main(["--verify-only", "--out", str(root / "missing")])

    def test_release_workflow_initializes_authfile_json_before_skopeo_login(self):
        workflow = (ROOT / ".github" / "workflows" / "release.yml").read_text(encoding="utf-8")
        self.assertIn('chmod 600 "$authfile"', workflow)
        self.assertIn("""printf '{"auths":{}}\\n' > "$authfile\"""", workflow)
        init_pos = workflow.index("""printf '{"auths":{}}\\n' > "$authfile\"""")
        env_pos = workflow.index('echo "REGISTRY_AUTH_FILE=$authfile" >> "$GITHUB_ENV"')
        login_pos = workflow.index("skopeo login --authfile")
        self.assertLess(init_pos, login_pos)
        self.assertLess(env_pos, login_pos)
        self.assertIn("--password-stdin", workflow)
        self.assertIn("if: always()", workflow)
        self.assertIn('rm -f "$REGISTRY_AUTH_FILE"', workflow)
        self.assertNotIn("--dest-creds", workflow)
        self.assertNotIn("--creds ", workflow)


if __name__ == "__main__":
    unittest.main()
