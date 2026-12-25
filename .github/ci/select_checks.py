"""Select CI suites by event and changed paths without dropping test coverage.

Pull requests and branch pushes run fast, path-gated core checks only (no
Docker/Compose/staging rebuilds on every PR). All integration and heavy release
suites run on weekly schedule, manual dispatch, and v* tag pushes.
"""
import os
import subprocess
from fnmatch import fnmatchcase

APP = ("backend/*.py", "backend/*.sh", "backend/.env.example")
STAGING = ("compose.staging.yaml", "deploy/staging/*", "scripts/prepare_staging.py")
PERSISTENCE = ("backend/database.py", "backend/repository.py", "backend/migrate*",
               "backend/inbox*.py", "backend/mongo_archive.sh", "backend/settings.py",
               "backend/auth.py", "backend/setup_admin.py", "backend/setup_container.py",
               "backend/tests/recovery*", "backend/tests/verify_release_compose.py")

WIDGET_BROWSER = ("backend/static/*", "backend/tests/dynamic_integration_acceptance.cjs",
                  "backend/tests/widget_browser.cjs", "backend/tests/widget_accessibility.cjs")

# Core suites eligible on pull requests and branch pushes (fast, no Docker builds).
PR_RULES = {
    "website": ("README.md", "website/*", "scripts/website_smoke.cjs"),
    "backend": ("backend/*", "deploy/release/*", "Dockerfile", ".dockerignore", "VERSION", "scripts/package_release.py", ".github/workflows/*", ".github/ci/*"),
    "frontend": ("frontend/*", "examples/*", "*/package*.json", *WIDGET_BROWSER, ".github/workflows/*", ".github/ci/*"),
    "browser": ("frontend/*", "examples/*", *WIDGET_BROWSER),
    "audits": ("scripts/audit_python_lock.py", "backend/requirements*", "*/package*.json",
               ".github/workflows/*", ".github/ci/*"),
}

# Integration and heavy release suites reserved for release tags, weekly schedule,
# and manual dispatch. `html` runs `scripts/test_staging_https.py --html-browser`,
# a strict superset of `https`.
RELEASE_RULES = {
    "docker": ("frontend/*", "backend/*", "VERSION"),
    "html": ("frontend/*", "backend/*", "examples/*", "scripts/*", *STAGING),
    "https": (*APP, "backend/static/*", "scripts/*", *STAGING),
    "compose": ("compose*.yaml", "deploy/release/*", *PERSISTENCE, "backend/tests/compose*", "backend/tests/docker_image.cjs"),
}
RELEASE = ("recovery", "upgrade", "distribution", "retrieval", "performance")

CORE_FALLBACK = ("backend", "frontend", "audits")
KNOWN = ("frontend/*", "backend/*", "benchmarks/*", "examples/*", "scripts/*", "deploy/staging/*",
         "deploy/release/*", "compose*.yaml", "docs/*", "*.md", "LICENSE", "VERSION", "website/*")


def _dedupe(selected):
    if "html" in selected:
        selected.discard("https")
    return selected


def select(paths, *, release=False):
    if release:
        return _dedupe(set(PR_RULES) | set(RELEASE_RULES) | set(RELEASE))
    selected = set()
    for path in paths:
        if path.endswith(".md") and path != "README.md":
            continue
        if not any(fnmatchcase(path, pattern) for pattern in KNOWN):
            selected.update(CORE_FALLBACK)
            continue
        for suite, patterns in PR_RULES.items():
            if any(fnmatchcase(path, pattern) for pattern in patterns):
                selected.add(suite)
    return _dedupe(selected)


if __name__ == "__main__":
    event = os.environ["EVENT"]
    ref = os.environ.get("REF", "")
    is_release = event in ("workflow_dispatch", "schedule") or ref.startswith("refs/tags/")
    selected = (
        _dedupe(set(PR_RULES) | set(RELEASE_RULES) | set(RELEASE))
        if is_release
        else set(CORE_FALLBACK)
    )
    if not is_release and event in ("pull_request", "push"):
        base, head = os.environ["BASE"], os.environ["HEAD"]
        if base and base.strip("0"):
            span = base + ("..." if event == "pull_request" else "..") + head
            diff = subprocess.run(["git", "diff", "--no-renames", "--name-only", "-z", span], stdout=subprocess.PIPE)
            if diff.returncode == 0:
                selected = select(os.fsdecode(diff.stdout).split("\0")[:-1], release=False)
    all_suites = (*PR_RULES, *RELEASE_RULES, *RELEASE)
    with open(os.environ["GITHUB_OUTPUT"], "a") as output:
        for suite in all_suites:
            print(f"{suite}={str(suite in selected).lower()}", file=output)
