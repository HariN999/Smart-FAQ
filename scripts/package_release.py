"""Generate and verify minimal version-pinned IntelliFAQ Docker release assets.

Produces:
  - compose.yaml           (pinned to ghcr.io/harin999/intellifaq:<version>)
  - compose.external.yaml  (advanced external MongoDB overlay)
  - LICENSE
  - RELEASE-INFO.txt       (non-secret release metadata and install summary)
  - SHA256SUMS             (verified checksums for all release assets)
"""
from __future__ import annotations

import argparse
import hashlib
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPO = "HariN999/IntelliFAQ"
GHCR_REPO = "ghcr.io/harin999/intellifaq"
RELEASE_COMPOSE_SRC = ROOT / "deploy" / "release" / "compose.yaml"
EXTERNAL_COMPOSE_SRC = ROOT / "deploy" / "release" / "compose.external.yaml"
LICENSE_SRC = ROOT / "LICENSE"

STABLE_TAG_RE = re.compile(r"v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)\Z")
PRERELEASE_TAG_RE = re.compile(
    r"v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)-(alpha|beta|rc)\.([1-9]\d*)\Z"
)
SHA256_RE = re.compile(r"sha256:[0-9a-f]{64}\Z")
COMMIT_RE = re.compile(r"[0-9a-f]{7,40}\Z")
PLACEHOLDER_IMAGE_RE = re.compile(r"\$\{INTELLIFAQ_IMAGE:-ghcr\.io/harin999/intellifaq:[^}]+\}")


def parse_release_tag(raw: str) -> tuple[str, str, bool]:
    """Return (tag, image_tag, is_prerelease) for a valid release tag."""
    tag = raw.strip()
    m_pre = PRERELEASE_TAG_RE.fullmatch(tag)
    if m_pre:
        if (m_pre.group(1), m_pre.group(2), m_pre.group(3)) == ("0", "0", "0"):
            raise ValueError("Version 0.0.0 is reserved for unreleased development builds.")
        return tag, tag.removeprefix("v"), True
    m_stable = STABLE_TAG_RE.fullmatch(tag)
    if m_stable:
        if (m_stable.group(1), m_stable.group(2), m_stable.group(3)) == ("0", "0", "0"):
            raise ValueError("Version 0.0.0 is reserved for unreleased development builds.")
        return tag, tag.removeprefix("v"), False
    raise ValueError(
        "Release tag must match vMAJOR.MINOR.PATCH or vMAJOR.MINOR.PATCH-(alpha|beta|rc).N "
        f"(got {raw!r})."
    )


def render_compose(source: str, image_ref: str, tag: str, is_prerelease: bool) -> str:
    pinned = f"${{INTELLIFAQ_IMAGE:-{image_ref}}}"
    matches = PLACEHOLDER_IMAGE_RE.findall(source)
    if len(matches) != 2:
        raise ValueError(f"Expected 2 INTELLIFAQ_IMAGE defaults in compose.yaml, found {len(matches)}.")
    rendered = PLACEHOLDER_IMAGE_RE.sub(pinned, source)
    label = "prerelease / release candidate" if is_prerelease else "stable release"
    header = (
        f"# IntelliFAQ {tag} ({label}) — self-hosted Docker Compose distribution (Linux AMD64).\n"
        f"# Default image: {image_ref}\n"
        f"# Source: https://github.com/{REPO}/releases/tag/{tag}\n"
    )
    rendered = re.sub(
        r"^# IntelliFAQ self-hosted Docker Compose distribution \(Linux AMD64\)\.\n",
        header,
        rendered,
        count=1,
    )
    rendered = re.sub(
        r"# NOTE: Set INTELLIFAQ_IMAGE to pin a specific version or local candidate tag\.\n"
        r"# Published release assets pin the exact corresponding image tag below\.\n"
        r"# Public GHCR publication occurs only through the maintainer release workflow\.\n",
        "# NOTE: To pin a different version or local test image, set INTELLIFAQ_IMAGE.\n",
        rendered,
        count=1,
    )
    if "ghcr.io/harin999/intellifaq:latest" in rendered:
        raise ValueError("Mutable 'latest' tag is forbidden in release compose.yaml.")
    if image_ref not in rendered:
        raise ValueError("Rendered compose.yaml does not reference the expected image tag.")
    return rendered


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def verify_checksums(directory: Path) -> None:
    sums_file = directory / "SHA256SUMS"
    if not sums_file.is_file():
        raise ValueError(f"Missing {sums_file}")
    entries = []
    for line in sums_file.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        digest, name = line.split("  ", 1)
        if "/" in name or ".." in name:
            raise ValueError(f"Unsafe filename in SHA256SUMS: {name!r}")
        target = directory / name
        if not target.is_file():
            raise ValueError(f"Missing checksummed file: {name}")
        actual = sha256_file(target)
        if actual != digest:
            raise ValueError(f"Checksum mismatch for {name}: expected {digest}, got {actual}")
        entries.append(name)
    actual_files = sorted(p.name for p in directory.iterdir() if p.is_file() and p.name != "SHA256SUMS")
    if sorted(entries) != actual_files:
        raise ValueError(f"SHA256SUMS file list mismatch: {sorted(entries)} != {actual_files}")


def package_release(
    out_dir: Path,
    raw_version: str,
    *,
    commit: str = "",
    digest: str = "",
) -> dict:
    tag, image_tag, is_prerelease = parse_release_tag(raw_version)
    if commit and not COMMIT_RE.fullmatch(commit.strip().lower()):
        raise ValueError(f"Invalid commit SHA: {commit!r}")
    if digest and not SHA256_RE.fullmatch(digest.strip().lower()):
        raise ValueError(f"Invalid image digest: {digest!r}")

    image_ref = f"{GHCR_REPO}:{image_tag}"
    out_dir.mkdir(parents=True, exist_ok=True)
    compose_text = render_compose(
        RELEASE_COMPOSE_SRC.read_text(encoding="utf-8"),
        image_ref=image_ref,
        tag=tag,
        is_prerelease=is_prerelease,
    )
    (out_dir / "compose.yaml").write_text(compose_text, encoding="utf-8")
    shutil.copy2(EXTERNAL_COMPOSE_SRC, out_dir / "compose.external.yaml")
    shutil.copy2(LICENSE_SRC, out_dir / "LICENSE")

    channel = "prerelease" if is_prerelease else "stable"
    info_lines = [
        f"IntelliFAQ Release: {tag}",
        f"Channel: {channel}",
        f"Platform: linux/amd64",
        f"Image: {image_ref}",
    ]
    if digest:
        info_lines.append(f"Image Digest: {digest.strip().lower()}")
    if commit:
        info_lines.append(f"Source Commit: {commit.strip().lower()}")
    info_lines.extend([
        f"Repository: https://github.com/{REPO}",
        f"Release URL: https://github.com/{REPO}/releases/tag/{tag}",
        "License: MIT",
        "",
        "Quick Start (Docker Engine + Compose 2.30+):",
        "  mkdir intellifaq && cd intellifaq",
        f"  curl -fLO https://github.com/{REPO}/releases/download/{tag}/compose.yaml",
        "  docker compose run --rm setup",
        "  docker compose up -d --wait",
        "  # Open http://localhost:8080/admin/",
    ])
    (out_dir / "RELEASE-INFO.txt").write_text("\n".join(info_lines) + "\n", encoding="utf-8")

    files = sorted(p for p in out_dir.iterdir() if p.is_file() and p.name != "SHA256SUMS")
    sums = [f"{sha256_file(p)}  {p.name}" for p in files]
    (out_dir / "SHA256SUMS").write_text("\n".join(sums) + "\n", encoding="utf-8")
    verify_checksums(out_dir)

    return {
        "tag": tag,
        "image_tag": image_tag,
        "image_ref": image_ref,
        "is_prerelease": is_prerelease,
        "channel": channel,
        "files": [p.name for p in files] + ["SHA256SUMS"],
    }


def main(argv=None) -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--version", required=True, help="Release tag (e.g. v1.0.0-rc.1 or v1.0.0)")
    parser.add_argument("--out", required=True, type=Path, help="Output directory for release assets")
    parser.add_argument("--commit", default="", help="Source commit SHA")
    parser.add_argument("--digest", default="", help="Verified image manifest digest (sha256:...)")
    parser.add_argument("--verify-only", action="store_true", help="Verify an existing asset directory")
    args = parser.parse_args(argv)
    try:
        if args.verify_only:
            verify_checksums(args.out)
            print(f"Verified SHA256SUMS in {args.out}")
            return
        meta = package_release(args.out, args.version, commit=args.commit, digest=args.digest)
        print(f"Packaged {meta['tag']} ({meta['channel']}) -> {meta['image_ref']} [{len(meta['files'])} files]")
    except ValueError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        raise SystemExit(1) from None


if __name__ == "__main__":
    main()
