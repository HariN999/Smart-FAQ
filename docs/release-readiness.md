# Release Readiness

Authoritative status snapshot for IntelliFAQ prior to its next stable release. Historical `v1.0.0` (`8f0e449`, February 2026) is preserved; the next release version tag will be selected separately after validation completes.

**Allowed statuses:** `Passed` · `Failed` · `Blocked` · `Not run` · `Not applicable` · `Implemented but awaiting validation`

| Area | Status | Evidence | Remaining work |
| --- | --- | --- | --- |
| Website | Passed | Stage 2 merged (`PR #167`); `scripts/website_smoke.cjs` covers `1440`/`1280`/`768`/`390`/`320`, light/dark/system, reduced motion, showcase tabs, favicon, links, zero console errors. | Optional native dark-mode admin screenshots; external browser/screen-reader spot check. |
| Documentation | Passed | `PR #166` fixed `reset-password`, `test-search` API table row, HTML-free docs search, `README.md`, and `docs/operations.md`. Historical logs organized under `docs/history/`. Markdown relative links verified. | Confirm external GitHub link reachability before release. |
| Backend | Passed | Full `unittest discover` suite runs against isolated temporary MongoDB databases (`test_*.py`). | Confirm hosted CI `backend` job on this PR. |
| Frontend | Passed | Node unit tests (`adminApi`, `adminSession`, `ask`, `snippets`, `theme`), ESLint, and Vite production build pass. | Confirm hosted CI `frontend` and `browser` jobs on this PR. |
| Authentication | Passed | PBKDF2-SHA256 (`600000` rounds), HS256 JWT (`2h` expiry, `sessionStorage`), `LoginThrottle` (`5` fails/`60s`), guarded restricted-storage handling (`adminSession.js`). | Single-worker throttling caveat documented; multi-worker setups require reverse-proxy limits. |
| Security | Passed | Public CORS exposes `Retry-After` only; strict `ADMIN_TRUSTED_ORIGINS`; framing protection (`DENY` on admin, `http: https:` on widget); `AskBodyLimit` (`8192` bytes); admin write bounds (`100` / `1000` / `4000`); `PrivateErrorsMiddleware`. Legacy `GET /admin/protected` retained for compatibility. | Confirm hosted CI security/audit jobs on this PR. |
| Project isolation | Passed | `test_project_authorization.py` and `test_admin_projects.py` verify strict project scoping and cascade deletion cleanup. | None. |
| FAQ management | Passed | Draft/publish/edit/unpublish/delete, search/filter, atomic embedding invalidation on question edits, and input-length boundary tests pass. | Optional future project rename endpoint (`PUT`/`PATCH`). |
| Semantic retrieval | Implemented but awaiting validation | Pinned `all-MiniLM-L6-v2` local inference, `0.4` threshold, published-only retrieval, read-only `POST /admin/projects/{project_id}/test-search`. | Stage 4: evaluate `0.4` threshold on a larger independent labeled dataset (known 16-case baseline in `ROADMAP.md` / `evaluate_retrieval.py`). |
| Widget integration | Passed | Shadow DOM floating launcher (`loader.js?v=2`), Concept D inline iframe, dynamic `Cache-Control: no-store` settings, stable HTML/React/Next.js snippets, preview inbox isolation. | Confirm full staging HTML/React browser workflows in hosted CI. |
| Docker | Blocked | `.dockerignore` reconciled to explicitly list all required `backend/*.py` modules and drop obsolete SVGs. Local Docker daemon unavailable in this environment. | Run fresh `docker build`, inspect final `/app` contents, and run `docker_image.cjs` in hosted CI / once Docker is running. |
| MongoDB deployment | Blocked | `compose.yaml`, `compose.mongo.yaml`, `compose.external.yaml`, and `--indexes-only` clean start implemented and unit-tested. Local Docker daemon unavailable. | Confirm bundled & external MongoDB 8.0 Compose jobs in hosted CI / Stage 6. |
| Upgrade | Not run | `backend/tests/upgrade_rehearsal.sh` and `migrate_default_project.py` preserved. | Run full release CI workflow (`upgrade` job) on final release candidate SHA. |
| Backup and restore | Not run | `backend/mongo_archive.sh` and `docs/operations.md` verified in docs. | Run full release CI workflow (`recovery` job) and independent rehearsal on final release candidate SHA. |
| Credential recovery | Implemented but awaiting validation | Isolated source-install E2E recovery (`init`, login, `reset-password`, restart, data & embedding preservation) passed; `test_local_settings.py` passes. | Live Docker Compose bundled & external recovery (`restart` vs `--force-recreate`) awaits running Docker daemon / hosted CI. |
| Independent acceptance | Not run | Checklist ready at [`docs/independent-acceptance.md`](independent-acceptance.md) (Issue `#123`). | Complete independent human rehearsal on a clean Linux AMD64 host and record redacted evidence in `#123`. |
| CI | Implemented but awaiting validation | Path-gated PR checks and full release/tag/schedule suites defined in `.github/workflows/ci.yml` and `.github/ci/select_checks.py`. | Confirm PR checks pass on this stabilization PR and full release dispatch passes before tagging. |
| Release artifacts | Not run | `.github/workflows/distribution.yml` builds checksummed Linux AMD64 OCI archives. | Execute release workflow on the chosen release candidate commit before publishing a new tag (not `v1.0.0`). |

## Known Operational Notes

- **Single-worker default:** `SearchBudget` (`backend/public_limits.py`) and `LoginThrottle` (`backend/auth.py`) are process-local in-memory limiters. Run the default single worker or enforce aggregate rate limits at a trusted reverse proxy before scaling workers.
- **Legacy `GET /admin/protected`:** Retained as a harmless authenticated token check to avoid an unnecessary breaking API change.
- **Deprecated dependency cleanup:** `flask` and `gunicorn` were removed from `backend/requirements.txt`; regenerate `backend/requirements-linux-amd64.lock` only via the documented Linux AMD64 procedure in [`docs/dependency-maintenance.md`](dependency-maintenance.md).
