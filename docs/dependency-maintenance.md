# Production dependency maintenance

The production image installs backend/requirements-linux-amd64.lock with
--require-hashes and --only-binary=:all: on CPython 3.11 Linux AMD64.
The frontend build uses npm ci with frontend/intellifaq-frontend/package-lock.json.
The embedding model revision and offline image cache remain pinned in the
existing Docker build.

## Audits

Run from the repository root using Python 3.11 and Node 24.

```sh
python3.11 -m venv /tmp/intellifaq-audit
. /tmp/intellifaq-audit/bin/activate
python -m pip install pip-audit==2.9.0
python scripts/audit_python_lock.py
(cd frontend/intellifaq-frontend && npm audit --package-lock-only --omit=dev --audit-level=high)
go install github.com/zricethezav/gitleaks/v8@v8.24.3
"$(go env GOPATH)/bin/gitleaks" git --redact --no-banner --exit-code 1 .
```

CI audits every exact Python lock version using PyPI advisory data without
resolving or installing its dependency graph. Any reported Python vulnerability
fails the gate, including findings without a severity rating. Missing audit
coverage and audit service failures also fail. npm checks production
dependencies and fails on high or critical findings. Review build-time
dependencies with a full npm audit when updating frontend tooling.
Gitleaks scans repository history using default rules with redacted output.
There are no repository-wide fixture exclusions. Review matches individually
and use narrowly scoped, documented fingerprints for confirmed false positives.
Rotate any genuine exposed credential and investigate its history.

## Coverage and previous findings

python-jose 3.5.0 was replaced with PyJWT for the single HS256 session
implementation. The application retains explicit algorithm, subject,
expiration and signing-key checks. The replacement removes the python-jose
and ecdsa dependency path. The reviewed python-jose algorithm-confusion
advisory has no patched version. Its conditions depend on key handling and
algorithm selection. The ecdsa Minerva advisory concerns timing of private
key operations and has no planned upstream fix. Review the advisories at
https://github.com/advisories/GHSA-3qf3-8w2g-rqmx and
https://github.com/advisories/GHSA-wj6h-64fc-37mp.

The CPU-specific torch wheel is checked against the corresponding upstream
public version because PyPI advisory lookup does not resolve the +cpu build
variant. This covers upstream version advisories and leaves wheel-specific
issues outside that lookup. Review this mapping and upstream PyTorch security
advisories by 2027-01-17 and on every torch update. The Docker hash check still
verifies the actual CPU wheel. No vulnerability IDs are suppressed.

## Updating

Review the advisory, affected versions, exploit conditions and upstream fix.
Change only the necessary dependency in backend/requirements.txt or
frontend/intellifaq-frontend/package.json.

Choose the Python lock regeneration mode explicitly:

- **Intentional dependency upgrades:** Run the unconstrained command in the
  header of `backend/requirements-linux-amd64.lock` with CPython 3.11 targeting
  `x86_64-unknown-linux-gnu` and `--torch-backend cpu`, then inspect every
  version and hash change:

  ```sh
  uv pip compile backend/requirements.txt \
    --python-version 3.11 \
    --python-platform x86_64-unknown-linux-gnu \
    --torch-backend cpu \
    --default-index https://pypi.org/simple \
    --generate-hashes --no-annotate \
    -o backend/requirements-linux-amd64.lock
  ```

- **Version-preserving lockfile pruning (no unrelated upgrades):** Pass the
  previous lockfile via `--constraints` so removed direct/transitive packages
  are dropped while all retained versions and hashes stay pinned:

  ```sh
  cp backend/requirements-linux-amd64.lock /tmp/intellifaq-prev.lock
  uv pip compile backend/requirements.txt \
    --constraints /tmp/intellifaq-prev.lock \
    --python-version 3.11 \
    --python-platform x86_64-unknown-linux-gnu \
    --torch-backend cpu \
    --default-index https://pypi.org/simple \
    --generate-hashes --no-annotate \
    -o backend/requirements-linux-amd64.lock
  rm -f /tmp/intellifaq-prev.lock
  ```

  To verify reproducibility of an existing pruned lockfile without modifying
  it, pass `--constraints backend/requirements-linux-amd64.lock` and output to
  a temporary file outside the repository, then compare package names,
  versions, and hashes.

Prefer targeted upgrades and inspect the full version and hash diff. Regenerate
the npm lock with npm install --package-lock-only in the frontend directory.
Run the audits above, the backend and frontend tests and the clean Docker,
Compose, upgrade and distribution workflows. Review every changed lock entry
and retain the pinned model revision. If an exception is genuinely required,
record the advisory, rationale, owner and expiry in a focused reviewed change.
Never disable the gate or exclude an entire test directory to make CI pass.
