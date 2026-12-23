"""Select CI suites by event and changed paths without dropping test coverage.

PR and branch pushes run core/integration checks only. Heavy release checks
(distribution, upgrade, recovery, retrieval, performance) run on weekly
schedule, manual dispatch, and v* tag pushes.
"""
import os
import subprocess
from fnmatch import fnmatchcase

APP = ("backend/*.py", "backend/*.sh", "backend/.env.example")
STAGING = ("compose.staging.yaml", "deploy/staging/*", "scripts/prepare_staging.py")
PERSISTENCE = ("backend/database.py", "backend/repository.py", "backend/migrate*",
               "backend/inbox*.py", "backend/mongo_archive.sh", "backend/settings.py",
               "backend/auth.py", "backend/setup_admin.py", "backend/tests/recovery*")
# Integration suites eligible on pull requests and branch pushes.
# `html` runs `scripts/test_staging_https.py --html-browser`, a strict superset of `https`.
RULES = {
    "browser": ("frontend/*", "backend/*", "examples/*"),
    "docker": ("frontend/*", "backend/*"),
    "html": ("frontend/*", "backend/*", "examples/*", "scripts/*", *STAGING),
    "https": (*APP, "backend/static/*", "scripts/*", *STAGING),
    "compose": ("compose*.yaml", *PERSISTENCE, "backend/tests/compose*", "backend/tests/docker_image.cjs"),
    "audits": ("scripts/audit_python_lock.py",),
}
# Heavy suites reserved for release tags, weekly schedule, and manual dispatch.
RELEASE = ("recovery", "upgrade", "distribution", "retrieval", "performance")
FULL = (".github/workflows/*", ".github/ci/*", "Dockerfile", ".dockerignore",
        "backend/requirements*", "*/package*.json")
KNOWN = ("frontend/*", "backend/*", "benchmarks/*", "examples/*", "scripts/*", "deploy/staging/*",
         "compose*.yaml", "docs/*", "*.md", "screenshots/*", "LICENSE")


def _dedupe(selected):
    if "html" in selected:
        selected.discard("https")
    return selected


def select(paths, *, release=False):
    if release:
        return _dedupe(set(RULES) | set(RELEASE))
    selected = set()
    for path in paths:
        if any(fnmatchcase(path, pattern) for pattern in FULL):
            return _dedupe(set(RULES))
        if path.endswith(".md") or path.startswith("screenshots/"):
            continue
        if not any(fnmatchcase(path, pattern) for pattern in KNOWN):
            return _dedupe(set(RULES))
        for suite, patterns in RULES.items():
            if any(fnmatchcase(path, pattern) for pattern in patterns):
                selected.add(suite)
    return _dedupe(selected)


if __name__ == "__main__":
    event = os.environ["EVENT"]
    ref = os.environ.get("REF", "")
    is_release = event in ("workflow_dispatch", "schedule") or ref.startswith("refs/tags/")
    selected = _dedupe(set(RULES) | (set(RELEASE) if is_release else set()))
    if not is_release and event in ("pull_request", "push"):
        base, head = os.environ["BASE"], os.environ["HEAD"]
        if base and base.strip("0"):
            span = base + ("..." if event == "pull_request" else "..") + head
            diff = subprocess.run(["git", "diff", "--no-renames", "--name-only", "-z", span], stdout=subprocess.PIPE)
            if diff.returncode == 0:
                selected = select(os.fsdecode(diff.stdout).split("\0")[:-1], release=False)
    with open(os.environ["GITHUB_OUTPUT"], "a") as output:
        for suite in (*RULES, *RELEASE):
            print(f"{suite}={str(suite in selected).lower()}", file=output)
