"""Unit tests for scripts/package_release.py asset generation and validation."""
from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
import package_release


class PackageReleaseTests(unittest.TestCase):
    def test_valid_stable_and_prerelease_tags(self):
        self.assertEqual(package_release.parse_release_tag("v1.0.0"), ("v1.0.0", "1.0.0", False))
        self.assertEqual(package_release.parse_release_tag("v1.0.0-rc.1"), ("v1.0.0-rc.1", "1.0.0-rc.1", True))
        self.assertEqual(package_release.parse_release_tag("v1.2.3-beta.2"), ("v1.2.3-beta.2", "1.2.3-beta.2", True))
        for bad in ("latest", "1.0.0", "v0.0.0", "v0.0.0-rc.1", "v1.0.0-dev", "main", "v1.0"):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                package_release.parse_release_tag(bad)

    def test_package_generates_exact_minimal_assets_and_detects_tampering(self):
        digest = "sha256:" + "a" * 64
        commit = "c8f85fdc83e9c740aead04a9f40874b5111bff04"
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "assets"
            meta = package_release.package_release(out, "v1.0.0-rc.1", commit=commit, digest=digest)
            self.assertEqual(meta["channel"], "prerelease")
            self.assertEqual(
                sorted(p.name for p in out.iterdir()),
                ["LICENSE", "RELEASE-INFO.txt", "SHA256SUMS", "compose.external.yaml", "compose.yaml"],
            )
            compose = (out / "compose.yaml").read_text(encoding="utf-8")
            self.assertIn("ghcr.io/harin999/intellifaq:1.0.0-rc.1", compose)
            self.assertNotIn("intellifaq:2.0.0", compose)
            self.assertNotIn("intellifaq:latest", compose)
            self.assertNotIn("pending PR 3", compose)
            self.assertIn(digest, (out / "RELEASE-INFO.txt").read_text(encoding="utf-8"))
            self.assertIn(commit, (out / "RELEASE-INFO.txt").read_text(encoding="utf-8"))
            package_release.verify_checksums(out)

            # Tampering breaks checksum verification.
            (out / "LICENSE").write_text("tampered\n", encoding="utf-8")
            with self.assertRaises(ValueError):
                package_release.verify_checksums(out)


if __name__ == "__main__":
    unittest.main()
