"""Single authoritative version metadata and strict SemVer helpers."""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import NamedTuple

STABLE_SEMVER_RE = re.compile(r"v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)\Z")
FULL_SEMVER_RE = re.compile(
    r"v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?\Z"
)
REPO_VERSION_FILE = Path(__file__).resolve().parents[1] / "VERSION"
BUILD_INFO_FILE = Path(__file__).with_name("build_info.json")
FALLBACK_VERSION = "0.0.0-dev"


class SemVer(NamedTuple):
    major: int
    minor: int
    patch: int
    prerelease: str | None = None

    @property
    def core(self) -> tuple[int, int, int]:
        return (self.major, self.minor, self.patch)

    @property
    def normalized(self) -> str:
        base = f"{self.major}.{self.minor}.{self.patch}"
        return f"{base}-{self.prerelease}" if self.prerelease else base

    @property
    def is_stable(self) -> bool:
        return self.prerelease is None


def parse_stable_semver(raw: str) -> SemVer | None:
    """Parse a strict stable SemVer tag (optional leading 'v', no prerelease/build suffix)."""
    if not isinstance(raw, str):
        return None
    match = STABLE_SEMVER_RE.fullmatch(raw.strip())
    if not match:
        return None
    return SemVer(int(match.group(1)), int(match.group(2)), int(match.group(3)), None)


def parse_semver(raw: str) -> SemVer | None:
    """Parse a SemVer string, including optional prerelease and build metadata."""
    if not isinstance(raw, str):
        return None
    match = FULL_SEMVER_RE.fullmatch(raw.strip())
    if not match:
        return None
    return SemVer(int(match.group(1)), int(match.group(2)), int(match.group(3)), match.group(4))


def is_newer_stable(candidate: SemVer, installed: SemVer) -> bool:
    """Return True when a stable candidate release is strictly newer than the installed version."""
    if not candidate.is_stable:
        return False
    if candidate.core != installed.core:
        return candidate.core > installed.core
    # Same major.minor.patch: stable release supersedes a prerelease (e.g. 1.0.0 > 1.0.0-rc.1).
    return installed.prerelease is not None


def _read_build_payload() -> dict:
    if BUILD_INFO_FILE.is_file():
        try:
            data = json.loads(BUILD_INFO_FILE.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return data
        except (OSError, ValueError):
            pass
    if REPO_VERSION_FILE.is_file():
        try:
            raw = REPO_VERSION_FILE.read_text(encoding="utf-8").strip()
            if raw:
                return {"version": raw, "commit": "", "build_type": ""}
        except OSError:
            pass
    return {"version": FALLBACK_VERSION, "commit": "", "build_type": "development"}


def get_build_info() -> dict:
    """Return authoritative installed version metadata for the running build."""
    payload = _read_build_payload()
    raw_version = str(payload.get("version") or FALLBACK_VERSION).strip().removeprefix("v")
    parsed = parse_semver(raw_version)
    if parsed is None:
        raw_version = FALLBACK_VERSION
        parsed = parse_semver(FALLBACK_VERSION)

    commit = str(payload.get("commit") or "").strip()[:40] or None
    raw_type = str(payload.get("build_type") or "").strip().lower()
    if not parsed.is_stable:
        build_type = "development" if parsed.core == (0, 0, 0) else "prerelease"
    elif parsed.core == (0, 0, 0):
        build_type = "development"
    elif raw_type in ("release", "development", "prerelease"):
        build_type = raw_type
    else:
        build_type = "release"

    is_prerelease = build_type == "prerelease"
    # Keep is_development True for anything other than an official stable release.
    is_development = build_type != "release"
    if build_type == "development":
        display_version = f"{raw_version} ({commit[:7]})" if commit else raw_version
    else:
        display_version = f"v{parsed.normalized}"

    return {
        "version": raw_version,
        "display_version": display_version,
        "build_type": build_type,
        "is_development": is_development,
        "is_prerelease": is_prerelease,
        "commit": commit,
    }
