"""Optional, privacy-preserving GitHub Releases update discovery and policy."""
from __future__ import annotations

import json
import logging
import re
import threading
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from typing import Callable

from version import SemVer, get_build_info, is_newer_stable, parse_semver, parse_stable_semver

logger = logging.getLogger(__name__)

GITHUB_REPO = "HariN999/IntelliFAQ"
RELEASES_API_URL = f"https://api.github.com/repos/{GITHUB_REPO}/releases?per_page=30"
ALLOWED_RELEASE_URL_PREFIX = f"https://github.com/{GITHUB_REPO}/releases/"
UPDATE_INSTRUCTIONS_URL = f"https://github.com/{GITHUB_REPO}/blob/main/docs/distribution-lifecycle.md#upgrade-and-rollback"
SETTINGS_DOC_ID = "update_checks"
CHECK_INTERVAL_SECONDS = 24 * 60 * 60
ERROR_BACKOFF_SECONDS = 15 * 60
DEFAULT_RATE_LIMIT_BACKOFF_SECONDS = 60 * 60
MIN_BACKOFF_SECONDS = 60
MAX_BACKOFF_SECONDS = 24 * 60 * 60
REQUEST_TIMEOUT_SECONDS = 5.0
MAX_RESPONSE_BYTES = 512 * 1024
USER_AGENT = "IntelliFAQ-Update-Check"

# Deterministic maintainer metadata marker embedded in GitHub Release notes:
#   <!-- intellifaq-update: {"severity": "security"} -->
#   <!-- intellifaq-update: {"severity": "important"} -->
METADATA_MARKER_RE = re.compile(r"<!--\s*intellifaq-update:\s*(\{[^<>]*?\})\s*-->")
SEVERITY_RANK = {"normal": 0, "important": 1, "security": 2}

_check_lock = threading.Lock()


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class UpdateFetchError(Exception):
    def __init__(self, status: str, message: str, retry_after_seconds: int = ERROR_BACKOFF_SECONDS):
        super().__init__(message)
        self.status = status
        self.message = message
        self.retry_after_seconds = max(MIN_BACKOFF_SECONDS, min(MAX_BACKOFF_SECONDS, int(retry_after_seconds)))


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _format_iso(dt: datetime | None) -> str | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def _parse_iso(raw) -> datetime | None:
    if not isinstance(raw, str) or not raw.strip():
        return None
    try:
        parsed = datetime.fromisoformat(raw.strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def extract_release_severity(body: object) -> str:
    """Parse explicit maintainer severity metadata from a release body.

    Never infers security urgency from patch numbers or prose wording.
    """
    if not isinstance(body, str) or not body:
        return "normal"
    best = "normal"
    for match in METADATA_MARKER_RE.finditer(body):
        try:
            payload = json.loads(match.group(1))
        except ValueError:
            continue
        if not isinstance(payload, dict):
            continue
        severity = payload.get("severity")
        if severity in ("important", "security") and SEVERITY_RANK[severity] > SEVERITY_RANK[best]:
            best = severity
    return best


def _sanitize_release_url(raw: object) -> str | None:
    if isinstance(raw, str) and raw.startswith(ALLOWED_RELEASE_URL_PREFIX):
        return raw
    return None


def parse_eligible_releases(payload: object) -> list[dict]:
    """Extract only published, non-draft, non-prerelease strict SemVer releases."""
    if not isinstance(payload, list):
        raise UpdateFetchError("error", "Received an invalid response from GitHub Releases.")
    by_version: dict[str, dict] = {}
    for entry in payload:
        if not isinstance(entry, dict):
            continue
        if entry.get("draft") is True or entry.get("prerelease") is True:
            continue
        parsed = parse_stable_semver(entry.get("tag_name"))
        if parsed is None:
            continue
        severity = extract_release_severity(entry.get("body"))
        published_at = entry.get("published_at")
        if not isinstance(published_at, str) or _parse_iso(published_at) is None:
            published_at = None
        record = {
            "version": parsed.normalized,
            "release_url": _sanitize_release_url(entry.get("html_url")),
            "published_at": published_at,
            "severity": severity,
        }
        prev = by_version.get(parsed.normalized)
        if prev is None or SEVERITY_RANK[severity] > SEVERITY_RANK[prev["severity"]]:
            by_version[parsed.normalized] = record
    return sorted(
        by_version.values(),
        key=lambda item: parse_stable_semver(item["version"]).core,
        reverse=True,
    )


def _retry_after_seconds(headers, now: datetime) -> int:
    if headers is None:
        return DEFAULT_RATE_LIMIT_BACKOFF_SECONDS
    raw_retry = headers.get("Retry-After")
    if isinstance(raw_retry, str) and raw_retry.strip().isdigit():
        return max(MIN_BACKOFF_SECONDS, min(MAX_BACKOFF_SECONDS, int(raw_retry.strip())))
    raw_reset = headers.get("X-RateLimit-Reset")
    if isinstance(raw_reset, str) and raw_reset.strip().isdigit():
        delta = int(raw_reset.strip()) - int(now.timestamp())
        return max(MIN_BACKOFF_SECONDS, min(MAX_BACKOFF_SECONDS, delta))
    return DEFAULT_RATE_LIMIT_BACKOFF_SECONDS


def fetch_github_releases(
    url: str = RELEASES_API_URL,
    timeout: float = REQUEST_TIMEOUT_SECONDS,
    now_fn: Callable[[], datetime] = _now,
) -> list[dict]:
    """Fetch public release metadata without sending any installation or user data."""
    req = urllib.request.Request(
        url,
        headers={
            "Accept": "application/vnd.github+json",
            "User-Agent": USER_AGENT,
        },
        method="GET",
    )
    opener = urllib.request.build_opener(_NoRedirect)
    try:
        with opener.open(req, timeout=timeout) as resp:
            if resp.status != 200:
                raise UpdateFetchError("error", "GitHub Releases returned an unexpected status.")
            raw = resp.read(MAX_RESPONSE_BYTES + 1)
            if len(raw) > MAX_RESPONSE_BYTES:
                raise UpdateFetchError("error", "GitHub Releases response exceeded the size limit.")
    except urllib.error.HTTPError as exc:
        code = exc.code
        headers = exc.headers
        exc.close()
        if code in (403, 429):
            wait = _retry_after_seconds(headers, now_fn())
            raise UpdateFetchError(
                "rate_limited",
                "Update checks are temporarily rate limited by GitHub. Try again later.",
                retry_after_seconds=wait,
            ) from None
        raise UpdateFetchError("error", "Could not check GitHub Releases right now.") from None
    except (urllib.error.URLError, TimeoutError, OSError):
        raise UpdateFetchError(
            "offline",
            "Could not reach GitHub Releases. IntelliFAQ continues operating offline.",
            retry_after_seconds=ERROR_BACKOFF_SECONDS,
        ) from None

    try:
        payload = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        raise UpdateFetchError("error", "Received malformed release metadata from GitHub.") from None
    return parse_eligible_releases(payload)


def _classify_bump(installed: SemVer, latest: SemVer) -> str:
    if latest.major > installed.major:
        return "major"
    if latest.minor > installed.minor or (latest.core == installed.core and installed.prerelease is not None):
        return "minor"
    return "patch"


def _public_release(entry: dict | None) -> dict | None:
    if not entry:
        return None
    parsed = parse_stable_semver(entry.get("version"))
    if parsed is None:
        return None
    severity = entry.get("severity") if entry.get("severity") in ("normal", "important", "security") else "normal"
    return {
        "version": parsed.normalized,
        "display_version": f"v{parsed.normalized}",
        "release_url": _sanitize_release_url(entry.get("release_url")),
        "published_at": entry.get("published_at") if isinstance(entry.get("published_at"), str) else None,
        "severity": severity,
    }


def evaluate_updates(
    build_info: dict,
    doc: dict | None,
    *,
    from_cache: bool = True,
    checking: bool = False,
) -> dict:
    """Evaluate cached release records against the currently installed version."""
    state = doc if isinstance(doc, dict) else {}
    auto_enabled = state.get("auto_check_enabled")
    if not isinstance(auto_enabled, bool):
        auto_enabled = True
    dismissed_raw = state.get("dismissed_version")
    dismissed_parsed = parse_stable_semver(dismissed_raw) if isinstance(dismissed_raw, str) else None
    dismissed_version = dismissed_parsed.normalized if dismissed_parsed else None

    installed = parse_semver(build_info["version"]) or SemVer(0, 0, 0, "dev")
    cached_raw = state.get("cached_releases")
    eligible: list[dict] = []
    if isinstance(cached_raw, list):
        for item in cached_raw:
            public = _public_release(item) if isinstance(item, dict) else None
            if public is not None:
                eligible.append(public)
        eligible.sort(key=lambda r: parse_stable_semver(r["version"]).core, reverse=True)

    newer = [
        item for item in eligible
        if is_newer_stable(parse_stable_semver(item["version"]), installed)
    ]
    latest_stable = eligible[0] if eligible else None
    last_success_at = state.get("last_success_at") if isinstance(state.get("last_success_at"), str) else None
    last_checked_at = state.get("last_checked_at") if isinstance(state.get("last_checked_at"), str) else None
    last_error = state.get("last_error") if isinstance(state.get("last_error"), str) else None
    last_status = state.get("last_status") if isinstance(state.get("last_status"), str) else "unknown"
    retry_after_until = state.get("retry_after_until") if isinstance(state.get("retry_after_until"), str) else None

    if not newer:
        classification = "none"
        notify = False
        important_release = None
        available_version = None
        if last_success_at:
            if last_status in ("up_to_date", "no_stable_release", "update_available", "unknown"):
                status = "no_stable_release" if latest_stable is None else "up_to_date"
            else:
                status = last_status
        elif not auto_enabled and last_status == "unknown":
            status = "disabled"
        else:
            status = last_status
        update_available = False
    else:
        latest_newer = newer[0]
        latest_newer_ver = parse_stable_semver(latest_newer["version"])
        available_version = latest_newer["version"]
        update_available = True

        # Preserve explicit security/important releases even if a later routine release exists.
        important_candidates = [r for r in newer if r["severity"] in ("security", "important")]
        if important_candidates:
            important_candidates.sort(
                key=lambda r: (SEVERITY_RANK[r["severity"]], parse_stable_semver(r["version"]).core),
                reverse=True,
            )
            important_release = important_candidates[0]
            classification = important_release["severity"]
            notify = True
        else:
            important_release = None
            classification = _classify_bump(installed, latest_newer_ver)
            notify = classification in ("minor", "major")
        status = "update_available" if last_status in ("up_to_date", "update_available", "unknown") else last_status

    dismissed = bool(available_version and dismissed_version == available_version)
    show_banner = bool(notify and not dismissed)
    stale = bool(from_cache and last_status in ("offline", "rate_limited", "error") and last_success_at)

    return {
        "installed": build_info,
        "auto_check_enabled": auto_enabled,
        "check_interval_hours": CHECK_INTERVAL_SECONDS // 3600,
        "status": status,
        "update_available": update_available,
        "classification": classification,
        "show_banner": show_banner,
        "dismissed": dismissed,
        "dismissed_version": dismissed_version,
        "latest_stable": latest_stable,
        "available_version": available_version,
        "important_release": important_release,
        "update_instructions_url": UPDATE_INSTRUCTIONS_URL,
        "last_checked_at": last_checked_at,
        "last_success_at": last_success_at,
        "last_error": last_error,
        "retry_after_until": retry_after_until,
        "from_cache": from_cache,
        "stale": stale,
        "checking": checking,
    }


def _load_doc(collection) -> dict:
    doc = collection.find_one({"_id": SETTINGS_DOC_ID})
    return doc if isinstance(doc, dict) else {}


def _save_fields(collection, fields: dict) -> None:
    collection.update_one({"_id": SETTINGS_DOC_ID}, {"$set": fields}, upsert=True)


def _should_auto_check(doc: dict, now: datetime) -> bool:
    if doc.get("auto_check_enabled") is False:
        return False
    retry_until = _parse_iso(doc.get("retry_after_until"))
    if retry_until is not None and now < retry_until:
        return False
    last_success = _parse_iso(doc.get("last_success_at"))
    if last_success is not None and (now - last_success).total_seconds() < CHECK_INTERVAL_SECONDS:
        return False
    last_checked = _parse_iso(doc.get("last_checked_at"))
    if last_checked is not None and (now - last_checked).total_seconds() < ERROR_BACKOFF_SECONDS:
        return False
    return True


def _run_refresh(
    collection,
    doc: dict,
    *,
    force: bool,
    fetcher: Callable[[], list[dict]],
    now_fn: Callable[[], datetime],
    build_info_fn: Callable[[], dict],
) -> dict:
    now = now_fn()
    if force:
        retry_until = _parse_iso(doc.get("retry_after_until"))
        if retry_until is not None and now < retry_until:
            return evaluate_updates(build_info_fn(), doc, from_cache=True)
    elif not _should_auto_check(doc, now):
        return evaluate_updates(build_info_fn(), doc, from_cache=True)

    if not _check_lock.acquire(blocking=False):
        return evaluate_updates(build_info_fn(), doc, from_cache=True, checking=True)
    try:
        # Re-read inside the lock so a finished concurrent check is reused.
        fresh_doc = _load_doc(collection)
        now = now_fn()
        if not force and not _should_auto_check(fresh_doc, now):
            return evaluate_updates(build_info_fn(), fresh_doc, from_cache=True)
        retry_until = _parse_iso(fresh_doc.get("retry_after_until"))
        if force and retry_until is not None and now < retry_until:
            return evaluate_updates(build_info_fn(), fresh_doc, from_cache=True)

        checked_iso = _format_iso(now)
        try:
            releases = fetcher()
        except UpdateFetchError as exc:
            backoff_until = _format_iso(now + timedelta(seconds=exc.retry_after_seconds))
            update = {
                "last_checked_at": checked_iso,
                "last_error_at": checked_iso,
                "last_status": exc.status,
                "last_error": exc.message,
                "retry_after_until": backoff_until,
            }
            _save_fields(collection, update)
            merged = {**fresh_doc, **update}
            return evaluate_updates(build_info_fn(), merged, from_cache=True)

        build_info = build_info_fn()
        installed = parse_semver(build_info["version"]) or SemVer(0, 0, 0, "dev")
        has_newer = any(is_newer_stable(parse_stable_semver(r["version"]), installed) for r in releases)
        if not releases:
            next_status = "no_stable_release"
        elif has_newer:
            next_status = "update_available"
        else:
            next_status = "up_to_date"
        update = {
            "last_checked_at": checked_iso,
            "last_success_at": checked_iso,
            "last_error_at": None,
            "last_status": next_status,
            "last_error": None,
            "retry_after_until": None,
            "cached_releases": releases,
        }
        _save_fields(collection, update)
        merged = {**fresh_doc, **update}
        return evaluate_updates(build_info, merged, from_cache=False)
    finally:
        _check_lock.release()


def get_update_status(
    collection,
    *,
    fetcher: Callable[[], list[dict]] = fetch_github_releases,
    now_fn: Callable[[], datetime] = _now,
    build_info_fn: Callable[[], dict] = get_build_info,
) -> dict:
    doc = _load_doc(collection)
    return _run_refresh(collection, doc, force=False, fetcher=fetcher, now_fn=now_fn, build_info_fn=build_info_fn)


def check_for_updates(
    collection,
    *,
    fetcher: Callable[[], list[dict]] = fetch_github_releases,
    now_fn: Callable[[], datetime] = _now,
    build_info_fn: Callable[[], dict] = get_build_info,
) -> dict:
    doc = _load_doc(collection)
    return _run_refresh(collection, doc, force=True, fetcher=fetcher, now_fn=now_fn, build_info_fn=build_info_fn)


def set_auto_check_enabled(
    collection,
    enabled: bool,
    *,
    build_info_fn: Callable[[], dict] = get_build_info,
) -> dict:
    _save_fields(collection, {"auto_check_enabled": bool(enabled)})
    return evaluate_updates(build_info_fn(), _load_doc(collection), from_cache=True)


def dismiss_update_version(
    collection,
    version: str,
    *,
    build_info_fn: Callable[[], dict] = get_build_info,
) -> dict:
    parsed = parse_stable_semver(version)
    if parsed is None:
        raise ValueError("Version must be a valid stable semantic version (e.g. 1.1.0).")
    _save_fields(collection, {"dismissed_version": parsed.normalized})
    return evaluate_updates(build_info_fn(), _load_doc(collection), from_cache=True)
