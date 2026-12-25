"""Generate, validate, and verify minimal version-pinned IntelliFAQ release assets.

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
import json
import os
import re
import shutil
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Callable

ROOT = Path(__file__).resolve().parents[1]
REPO = "HariN999/IntelliFAQ"
GHCR_REPO = "ghcr.io/harin999/intellifaq"
RELEASE_COMPOSE_SRC = ROOT / "deploy" / "release" / "compose.yaml"
EXTERNAL_COMPOSE_SRC = ROOT / "deploy" / "release" / "compose.external.yaml"
LICENSE_SRC = ROOT / "LICENSE"

OCI_IMAGE_MANIFEST_MEDIA_TYPE = "application/vnd.oci.image.manifest.v1+json"
VALID_MODES = ("dry-run", "publish-prerelease", "publish-stable")
STABLE_TAG_RE = re.compile(r"v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)\Z")
PRERELEASE_TAG_RE = re.compile(
    r"v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)-(alpha|beta|rc)\.([1-9]\d*)\Z"
)
SHA256_RE = re.compile(r"sha256:[0-9a-f]{64}\Z")
HEX64_RE = re.compile(r"[0-9a-f]{64}\Z")
COMMIT_RE = re.compile(r"[0-9a-f]{7,40}\Z")
FULL_COMMIT_RE = re.compile(r"[0-9a-f]{40}\Z")
DRY_RUN_REF_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9._/@:-]*\Z")
PLACEHOLDER_IMAGE_RE = re.compile(r"\$\{INTELLIFAQ_IMAGE:-ghcr\.io/harin999/intellifaq:[^}]+\}")
LINK_NEXT_RE = re.compile(r'<([^>]+)>;\s*rel="next"')

# Substrings that indicate a registry/auth/network/server error rather than image absence.
REGISTRY_ERROR_MARKERS = (
    "unauthorized",
    "authentication required",
    "access to the resource is denied",
    "denied",
    "forbidden",
    "status 401",
    "status 403",
    "status 429",
    "status 500",
    "status 502",
    "status 503",
    "status 504",
    "401 unauthorized",
    "403 forbidden",
    "429 too many requests",
    "500 internal server error",
    "502 bad gateway",
    "503 service unavailable",
    "504 gateway timeout",
    "rate limit",
    "timeout",
    "timed out",
    "connection refused",
    "connection reset",
    "no such host",
    "temporary failure",
    "i/o timeout",
    "tls",
    "x509",
    "certificate",
)
# Substrings emitted by skopeo / OCI registries when a tag or repository definitely does not exist.
REGISTRY_ABSENT_MARKERS = (
    "manifest unknown",
    "manifest_unknown",
    "name unknown",
    "name_unknown",
    "no such manifest",
    "status 404",
    "404 not found",
    "reading manifest",
)
API_TIMEOUT_SECONDS = 20.0
MAX_RELEASE_PAGES = 100


def parse_release_tag(raw: str) -> tuple[str, str, bool]:
    """Return (tag, image_tag, is_prerelease) for a canonical release tag."""
    if not isinstance(raw, str) or not raw or raw != raw.strip():
        raise ValueError(
            "Release tag must be non-empty without leading or trailing whitespace "
            f"(got {raw!r})."
        )
    m_pre = PRERELEASE_TAG_RE.fullmatch(raw)
    if m_pre:
        if (m_pre.group(1), m_pre.group(2), m_pre.group(3)) == ("0", "0", "0"):
            raise ValueError("Version 0.0.0 is reserved for unreleased development builds.")
        return raw, raw.removeprefix("v"), True
    m_stable = STABLE_TAG_RE.fullmatch(raw)
    if m_stable:
        if (m_stable.group(1), m_stable.group(2), m_stable.group(3)) == ("0", "0", "0"):
            raise ValueError("Version 0.0.0 is reserved for unreleased development builds.")
        return raw, raw.removeprefix("v"), False
    raise ValueError(
        "Release tag must match vMAJOR.MINOR.PATCH or vMAJOR.MINOR.PATCH-(alpha|beta|rc).N "
        f"(got {raw!r})."
    )


def validate_source_ref(raw: str, mode: str) -> str:
    """Validate source_ref strictly; publish modes require an exact lowercase 40-char SHA."""
    if mode not in VALID_MODES:
        raise ValueError(f"Unsupported release mode: {mode!r}.")
    if not isinstance(raw, str) or not raw or raw != raw.strip():
        raise ValueError(f"source_ref must be non-empty without surrounding whitespace (got {raw!r}).")
    if mode != "dry-run":
        if not FULL_COMMIT_RE.fullmatch(raw):
            raise ValueError(
                "Publish modes require source_ref to be an exact lowercase 40-character "
                f"Git commit SHA (got {raw!r})."
            )
        return raw
    if not DRY_RUN_REF_RE.fullmatch(raw) or ".." in raw:
        raise ValueError(f"Invalid dry-run source_ref: {raw!r}.")
    return raw


def validate_release_mode(
    mode: str,
    tag: str,
    is_prerelease: bool,
    confirm: str,
    ref_name: str,
) -> str:
    """Validate mode/tag/confirmation/branch alignment and return build_type."""
    if mode not in VALID_MODES:
        raise ValueError(f"Unsupported release mode: {mode!r}.")
    if mode == "publish-prerelease" and not is_prerelease:
        raise ValueError("publish-prerelease requires a prerelease tag (e.g. v1.0.0-rc.1).")
    if mode == "publish-stable" and is_prerelease:
        raise ValueError("publish-stable requires a stable tag (e.g. v1.0.0), not a prerelease.")
    if mode != "dry-run":
        if confirm != tag:
            raise ValueError(f"confirm_version ({confirm!r}) must exactly match version ({tag!r}).")
        if ref_name != "main":
            raise ValueError("Publishing must be dispatched from the default branch 'main'.")
    return "prerelease" if is_prerelease else "release"


def _github_api_get(url: str, token: str = "") -> tuple[int, dict[str, str], str]:
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "IntelliFAQ-Release-Guard",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, headers=headers, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=API_TIMEOUT_SECONDS) as resp:
            raw_headers = {k.lower(): v for k, v in resp.headers.items()}
            return int(resp.status), raw_headers, resp.read().decode("utf-8")
    except urllib.error.HTTPError as exc:
        raw_headers = {k.lower(): v for k, v in (exc.headers.items() if exc.headers else ())}
        body = exc.read().decode("utf-8", errors="replace")
        exc.close()
        return int(exc.code), raw_headers, body
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise ValueError(f"GitHub API request failed for {url}: {exc}") from None


ApiGetFn = Callable[[str, str], tuple[int, dict[str, str], str]]


def verify_source_on_main(
    requested_ref: str,
    resolved_sha: str,
    mode: str,
    *,
    repo: str = REPO,
    token: str = "",
    api_get_fn: ApiGetFn = _github_api_get,
) -> None:
    """For publish modes, confirm resolved_sha == requested_ref and lies on main history."""
    if not isinstance(resolved_sha, str) or not FULL_COMMIT_RE.fullmatch(resolved_sha):
        raise ValueError(f"Resolved commit SHA is not a valid lowercase 40-char hex SHA: {resolved_sha!r}")
    if mode == "dry-run":
        return
    req = validate_source_ref(requested_ref, mode)
    if resolved_sha != req:
        raise ValueError(
            f"Resolved source commit ({resolved_sha}) does not match requested source_ref ({req})."
        )
    url = f"https://api.github.com/repos/{repo}/compare/{resolved_sha}...main"
    status, _headers, body = api_get_fn(url, token)
    if status != 200:
        raise ValueError(
            f"Cannot establish whether {resolved_sha} belongs to 'main' history "
            f"(GitHub compare API returned HTTP {status}). Failing closed."
        )
    try:
        payload = json.loads(body)
    except ValueError:
        raise ValueError("GitHub compare API returned malformed JSON. Failing closed.") from None
    if not isinstance(payload, dict):
        raise ValueError("GitHub compare API returned an unexpected payload. Failing closed.")
    compare_status = payload.get("status")
    behind_by = payload.get("behind_by")
    if compare_status not in ("identical", "ahead") or behind_by != 0:
        raise ValueError(
            f"Source commit {resolved_sha} is not on trusted 'main' branch history "
            f"(status={compare_status!r}, behind_by={behind_by!r})."
        )


def _next_link_url(headers: dict[str, str]) -> str | None:
    link = headers.get("link") or ""
    match = LINK_NEXT_RE.search(link)
    return match.group(1) if match else None


def check_github_release_absent(
    tag: str,
    *,
    repo: str = REPO,
    token: str = "",
    api_get_fn: ApiGetFn = _github_api_get,
) -> None:
    """Fail closed unless neither a published nor a draft GitHub Release exists for tag."""
    canonical_tag, _image_tag, _is_pre = parse_release_tag(tag)
    encoded = urllib.parse.quote(canonical_tag, safe="")
    tag_url = f"https://api.github.com/repos/{repo}/releases/tags/{encoded}"
    status, _headers, _body = api_get_fn(tag_url, token)
    if status == 200:
        raise ValueError(f"GitHub Release {canonical_tag} already exists. Refusing to overwrite.")
    if status != 404:
        raise ValueError(
            f"Unable to verify absence of published release {canonical_tag} "
            f"(GitHub API returned HTTP {status}). Failing closed."
        )

    # /releases/tags/{tag} returns 404 for drafts, so paginate /releases to catch drafts too.
    next_url: str | None = f"https://api.github.com/repos/{repo}/releases?per_page=100&page=1"
    for page in range(1, MAX_RELEASE_PAGES + 1):
        if next_url is None:
            return
        status, headers, body = api_get_fn(next_url, token)
        if status != 200:
            raise ValueError(
                f"Unable to list GitHub Releases (page {page}, HTTP {status}) to check for "
                f"drafts matching {canonical_tag}. Failing closed."
            )
        try:
            items = json.loads(body)
        except ValueError:
            raise ValueError(f"GitHub Releases API returned malformed JSON on page {page}.") from None
        if not isinstance(items, list):
            raise ValueError(f"GitHub Releases API returned non-list payload on page {page}.")
        for entry in items:
            if isinstance(entry, dict) and entry.get("tag_name") == canonical_tag:
                kind = "draft" if entry.get("draft") else "published"
                raise ValueError(
                    f"A {kind} GitHub Release for {canonical_tag} already exists "
                    f"(id={entry.get('id')}). Refusing to overwrite."
                )
        linked = _next_link_url(headers)
        if linked:
            next_url = linked
        elif len(items) == 100:
            next_url = f"https://api.github.com/repos/{repo}/releases?per_page=100&page={page + 1}"
        else:
            next_url = None
    if next_url is not None:
        raise ValueError(
            f"Exceeded {MAX_RELEASE_PAGES} pages while checking GitHub Releases for {canonical_tag}. "
            "Failing closed."
        )


def parse_and_validate_oci_manifest(
    raw_bytes: bytes,
    *,
    expected_digest: str = "",
) -> tuple[str, str]:
    """Validate raw JSON bytes are a single OCI image manifest and return (manifest_digest, config_digest)."""
    manifest_digest = f"sha256:{hashlib.sha256(raw_bytes).hexdigest()}"
    if expected_digest:
        if not SHA256_RE.fullmatch(expected_digest):
            raise ValueError(f"Invalid expected manifest digest: {expected_digest!r}")
        if manifest_digest != expected_digest:
            raise ValueError(
                f"OCI manifest digest mismatch: expected {expected_digest}, got {manifest_digest}."
            )
    try:
        payload = json.loads(raw_bytes.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        raise ValueError("Manifest bytes are not valid UTF-8 JSON.") from None
    if not isinstance(payload, dict):
        raise ValueError("Manifest JSON must be an object.")
    if payload.get("schemaVersion") != 2:
        raise ValueError(f"Unsupported manifest schemaVersion: {payload.get('schemaVersion')!r}.")
    media_type = payload.get("mediaType")
    if media_type != OCI_IMAGE_MANIFEST_MEDIA_TYPE:
        raise ValueError(
            f"Expected single OCI image manifest ({OCI_IMAGE_MANIFEST_MEDIA_TYPE}), "
            f"got {media_type!r}."
        )
    if "manifests" in payload:
        raise ValueError("Image index / manifest list is not allowed; expected a single OCI image manifest.")
    config = payload.get("config")
    if not isinstance(config, dict):
        raise ValueError("OCI manifest is missing a valid 'config' object.")
    config_digest = config.get("digest")
    if not isinstance(config_digest, str) or not SHA256_RE.fullmatch(config_digest):
        raise ValueError(f"OCI manifest has invalid config.digest: {config_digest!r}.")
    if not isinstance(config.get("mediaType"), str) or not config["mediaType"]:
        raise ValueError("OCI manifest config entry is missing mediaType.")
    if config_digest == manifest_digest:
        raise ValueError("OCI manifest digest and configuration digest must be distinct.")
    layers = payload.get("layers")
    if not isinstance(layers, list) or not layers:
        raise ValueError("OCI manifest must contain a non-empty 'layers' list.")
    for idx, layer in enumerate(layers):
        if not isinstance(layer, dict) or not isinstance(layer.get("digest"), str) or not SHA256_RE.fullmatch(layer["digest"]):
            raise ValueError(f"OCI manifest layer[{idx}] has an invalid digest.")
    return manifest_digest, config_digest


def verify_oci_labels(
    labels: object,
    *,
    expected_version: str,
    expected_commit: str,
    expected_repo: str = REPO,
) -> None:
    """Assert required OCI image labels match the verified release source and version."""
    if not isinstance(labels, dict):
        raise ValueError("OCI image labels must be a JSON object.")
    if not FULL_COMMIT_RE.fullmatch(expected_commit):
        raise ValueError(f"Expected commit SHA must be lowercase 40-char hex: {expected_commit!r}")
    required = {
        "org.opencontainers.image.title": "IntelliFAQ",
        "org.opencontainers.image.version": expected_version,
        "org.opencontainers.image.revision": expected_commit,
        "org.opencontainers.image.licenses": "MIT",
        "org.opencontainers.image.source": f"https://github.com/{expected_repo}",
    }
    for key, expected in required.items():
        actual = labels.get(key)
        if actual != expected:
            raise ValueError(f"OCI label {key!r} mismatch: expected {expected!r}, got {actual!r}.")


def verify_remote_image_absent(exit_code: int, stderr: str, image_ref: str) -> None:
    """Fail closed unless skopeo inspect unambiguously confirms the remote image does not exist."""
    if exit_code == 0:
        raise ValueError(f"Image {image_ref} already exists on registry. Refusing to overwrite.")
    text = (stderr or "").lower()
    if any(marker in text for marker in REGISTRY_ERROR_MARKERS):
        raise ValueError(
            f"Unable to verify absence of {image_ref} due to registry/auth/network error "
            f"(exit {exit_code}). Failing closed."
        )
    if any(marker in text for marker in REGISTRY_ABSENT_MARKERS) and (
        "manifest unknown" in text
        or "manifest_unknown" in text
        or "name unknown" in text
        or "name_unknown" in text
        or "no such manifest" in text
        or "status 404" in text
        or "404 not found" in text
    ):
        return
    raise ValueError(
        f"Unexpected skopeo inspect failure for {image_ref} (exit {exit_code}); "
        "could not confirm image absence. Failing closed."
    )


def write_github_outputs(path: Path, values: dict[str, str]) -> None:
    """Write validated single-line key=value outputs directly without shell eval."""
    lines = []
    for key, value in values.items():
        if "\n" in key or "\r" in key or "\n" in value or "\r" in value:
            raise ValueError(f"Refusing to write multiline GitHub output for {key!r}.")
        lines.append(f"{key}={value}")
    with path.open("a", encoding="utf-8") as fh:
        fh.write("\n".join(lines) + "\n")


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
    if not sums_file.is_file() or sums_file.is_symlink():
        raise ValueError(f"Missing {sums_file}")
    entries: list[str] = []
    seen: set[str] = set()
    for lineno, line in enumerate(sums_file.read_text(encoding="utf-8").splitlines(), start=1):
        if not line.strip():
            continue
        if "  " not in line:
            raise ValueError(f"Malformed SHA256SUMS line {lineno}: missing separator.")
        digest, name = line.split("  ", 1)
        if not HEX64_RE.fullmatch(digest):
            raise ValueError(f"Invalid SHA-256 digest on SHA256SUMS line {lineno}: {digest!r}")
        if (
            not name
            or "/" in name
            or "\\" in name
            or ".." in name
            or name.startswith(".")
            or name == "SHA256SUMS"
        ):
            raise ValueError(f"Unsafe filename in SHA256SUMS: {name!r}")
        if name in seen:
            raise ValueError(f"Duplicate filename in SHA256SUMS: {name!r}")
        seen.add(name)
        target = directory / name
        if target.is_symlink() or not target.is_file():
            raise ValueError(f"Missing checksummed file: {name}")
        actual = sha256_file(target)
        if actual != digest:
            raise ValueError(f"Checksum mismatch for {name}: expected {digest}, got {actual}")
        entries.append(name)
    for child in directory.iterdir():
        if child.is_symlink():
            raise ValueError(f"Unexpected symlink in release asset directory: {child.name}")
        if child.is_dir():
            raise ValueError(f"Unexpected subdirectory in release asset directory: {child.name}")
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
    if commit and not COMMIT_RE.fullmatch(commit):
        raise ValueError(f"Invalid commit SHA (must be lowercase hex): {commit!r}")
    if digest and not SHA256_RE.fullmatch(digest):
        raise ValueError(f"Invalid image manifest digest (must be lowercase sha256:...): {digest!r}")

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
        "Platform: linux/amd64",
        f"Image: {image_ref}",
    ]
    if digest:
        info_lines.append(f"Image Digest: {digest}")
    if commit:
        info_lines.append(f"Source Commit: {commit}")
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
    parser.add_argument("--version", default="", help="Release tag (e.g. v1.0.0-rc.1 or v1.0.0)")
    parser.add_argument("--out", type=Path, help="Output directory for release assets")
    parser.add_argument("--commit", default="", help="Source commit SHA")
    parser.add_argument("--digest", default="", help="Verified OCI image manifest digest (sha256:...)")
    parser.add_argument("--verify-only", action="store_true", help="Verify an existing asset directory")
    parser.add_argument("--validate-inputs", action="store_true", help="Validate workflow_dispatch inputs from env")
    parser.add_argument("--validate-release", action="store_true", help="Validate inputs, main ancestry, and release absence")
    parser.add_argument("--check-release-absent", action="store_true", help="Verify no published or draft release exists")
    parser.add_argument("--verify-manifest", type=Path, help="Validate a raw single OCI image manifest JSON file")
    parser.add_argument("--expected-digest", default="", help="Expected manifest digest for --verify-manifest")
    parser.add_argument("--out-env", type=Path, help="Write validated key=value pairs to file")
    parser.add_argument("--verify-labels", type=Path, help="Validate OCI labels JSON file")
    parser.add_argument("--repo", default=REPO, help="GitHub repository (owner/name)")
    parser.add_argument("--classify-skopeo-absence", action="store_true", help="Fail closed unless skopeo confirmed absence")
    parser.add_argument("--image-ref", default="", help="Image reference for --classify-skopeo-absence")
    parser.add_argument("--exit-code", type=int, default=1, help="Exit code for --classify-skopeo-absence")
    parser.add_argument("--stderr-file", type=Path, help="Stderr file for --classify-skopeo-absence")
    args = parser.parse_args(argv)

    try:
        if args.validate_inputs or args.validate_release:
            raw_version = os.environ.get("INPUT_VERSION", "")
            mode = os.environ.get("INPUT_MODE", "")
            confirm = os.environ.get("INPUT_CONFIRM", "")
            source_ref = os.environ.get("INPUT_SOURCE_REF", "")
            ref_name = os.environ.get("REF_NAME", "")
            tag, image_tag, is_pre = parse_release_tag(raw_version)
            source_ref = validate_source_ref(source_ref, mode)
            build_type = validate_release_mode(mode, tag, is_pre, confirm, ref_name)
            outputs = {
                "tag": tag,
                "image_tag": image_tag,
                "build_type": build_type,
                "is_prerelease": "true" if is_pre else "false",
                "source_ref": source_ref,
            }
            if args.validate_release:
                resolved_sha = os.environ.get("RESOLVED_SHA", "")
                repo = os.environ.get("GITHUB_REPO", args.repo)
                token = os.environ.get("GH_TOKEN", "")
                verify_source_on_main(source_ref, resolved_sha, mode, repo=repo, token=token)
                check_github_release_absent(tag, repo=repo, token=token)
                outputs["source_sha"] = resolved_sha
            if args.out_env:
                write_github_outputs(args.out_env, outputs)
            print(f"Validated {tag} ({build_type}, mode={mode})")
            return

        if args.check_release_absent:
            if not args.version:
                raise ValueError("--version is required with --check-release-absent.")
            check_github_release_absent(
                args.version,
                repo=os.environ.get("GITHUB_REPO", args.repo),
                token=os.environ.get("GH_TOKEN", ""),
            )
            print(f"Confirmed no published or draft GitHub Release exists for {args.version}")
            return

        if args.verify_manifest:
            manifest_digest, config_digest = parse_and_validate_oci_manifest(
                args.verify_manifest.read_bytes(),
                expected_digest=args.expected_digest,
            )
            if args.out_env:
                write_github_outputs(
                    args.out_env,
                    {
                        "image_digest": manifest_digest,
                        "config_digest": config_digest,
                    },
                )
            print(f"Verified OCI image manifest: {manifest_digest} (config: {config_digest})")
            return

        if args.verify_labels:
            labels = json.loads(args.verify_labels.read_text(encoding="utf-8"))
            verify_oci_labels(
                labels,
                expected_version=args.version,
                expected_commit=args.commit,
                expected_repo=args.repo,
            )
            print(f"Verified OCI labels for {args.version} ({args.commit})")
            return

        if args.classify_skopeo_absence:
            if not args.stderr_file:
                raise ValueError("--stderr-file is required with --classify-skopeo-absence.")
            stderr_text = args.stderr_file.read_text(encoding="utf-8", errors="replace")
            verify_remote_image_absent(args.exit_code, stderr_text, args.image_ref or "<image>")
            print(f"Confirmed remote image absence for {args.image_ref}")
            return

        if args.verify_only:
            if not args.out:
                raise ValueError("--out is required with --verify-only.")
            verify_checksums(args.out)
            print(f"Verified SHA256SUMS in {args.out}")
            return

        if not args.version or not args.out:
            raise ValueError("--version and --out are required to package a release.")
        meta = package_release(args.out, args.version, commit=args.commit, digest=args.digest)
        print(f"Packaged {meta['tag']} ({meta['channel']}) -> {meta['image_ref']} [{len(meta['files'])} files]")
    except (ValueError, OSError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        raise SystemExit(1) from None


if __name__ == "__main__":
    main()
