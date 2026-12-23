"""Select CI suites from every changed path, including both sides of renames."""
import os
import subprocess
from fnmatch import fnmatchcase

APP = ("backend/*.py", "backend/*.sh", "backend/.env.example")
STAGING = ("compose.staging.yaml", "deploy/staging/*", "scripts/prepare_staging.py")
RETRIEVAL = ("backend/app.py", "backend/chatbot.py", "backend/database.py",
             "backend/model_config.py", "backend/repository.py", "backend/*retrieval*")
PERSISTENCE = ("backend/database.py", "backend/repository.py", "backend/migrate*",
               "backend/inbox*.py", "backend/mongo_archive.sh", "backend/settings.py",
               "backend/auth.py", "backend/setup_admin.py", "backend/tests/recovery*")
RULES = {
    "browser": ("frontend/*", "backend/*", "examples/*"),
    "docker": ("frontend/*", "backend/*"),
    "html": ("frontend/*", "backend/*", "examples/*", "scripts/*", *STAGING),
    "https": (*APP, "backend/static/*", "scripts/*", *STAGING),
    "compose": ("compose*.yaml", *PERSISTENCE, "backend/tests/compose*", "backend/tests/docker_image.cjs"),
    "distribution": ("compose*.yaml", *PERSISTENCE, "backend/tests/independent_install*",
                     "README.md", "LICENSE", "docs/*"),
    "recovery": (*STAGING, *PERSISTENCE, "scripts/test_staging_recovery.py", "scripts/verify_publication_state.js"),
    "upgrade": (*PERSISTENCE, "backend/app.py", "backend/tests/upgrade*", "backend/tests/docker_image.cjs"),
    "retrieval": (*RETRIEVAL, "benchmarks/http_retrieval.py"),
    "performance": (*STAGING, *RETRIEVAL, "backend/public_limits.py", "benchmarks/*"),
    "audits": ("scripts/audit_python_lock.py",),
}
FULL = (".github/workflows/*", ".github/ci/*", "Dockerfile", ".dockerignore",
        "backend/requirements*", "*/package*.json")
KNOWN = ("frontend/*", "backend/*", "benchmarks/*", "examples/*", "scripts/*", "deploy/staging/*",
         "compose*.yaml", "docs/*", "*.md", "screenshots/*", "LICENSE")


def select(paths):
    selected = set()
    for path in paths:
        if any(fnmatchcase(path, pattern) for pattern in FULL):
            return set(RULES)
        if path.endswith(".md") or path.startswith("screenshots/"):
            if path == "README.md" or path.startswith("docs/"):
                selected.add("distribution")
            continue
        if not any(fnmatchcase(path, pattern) for pattern in KNOWN):
            return set(RULES)
        for suite, patterns in RULES.items():
            if any(fnmatchcase(path, pattern) for pattern in patterns):
                selected.add(suite)
    return selected


if __name__ == "__main__":
    selected = set(RULES)
    if os.environ["EVENT"] in ("pull_request", "push"):
        base, head = os.environ["BASE"], os.environ["HEAD"]
        if base and base.strip("0"):
            span = base + ("..." if os.environ["EVENT"] == "pull_request" else "..") + head
            diff = subprocess.run(["git", "diff", "--no-renames", "--name-only", "-z", span], stdout=subprocess.PIPE)
            if diff.returncode == 0:
                selected = select(os.fsdecode(diff.stdout).split("\0")[:-1])
    with open(os.environ["GITHUB_OUTPUT"], "a") as output:
        for suite in RULES:
            print(f"{suite}={str(suite in selected).lower()}", file=output)
