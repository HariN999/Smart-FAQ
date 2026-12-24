# Changelog

All notable changes to IntelliFAQ are documented in this file.

This project preserves the historical [`v1.0.0` tag](https://github.com/HariN999/IntelliFAQ/releases/tag/v1.0.0) (`8f0e449`, February 2026). No newer stable version has been released yet; the next version number will be selected during release-candidate preparation.

## [Unreleased]

### Added
- Dedicated **Test Your FAQs** sidebar page and read-only `POST /admin/projects/{project_id}/test-search` endpoint (`PR #157`, `PR #158`).
- Secure project deletion (`DELETE /admin/projects/{project_id}`) with cascade cleanup and typed confirmation dialog (`PR #162`).
- Official static product website (`website/`) with Concept D design, tabbed admin dashboard showcase, illustrative keyword demo, favicon, social/theme metadata, skip links, and 3-column documentation with screenshots and HTML-free search (`PR #163`, `PR #164`, `PR #166`, `PR #167`).
- Community and maintenance files: `CHANGELOG.md`, `.editorconfig`, `.github/ISSUE_TEMPLATE/`, `.github/pull_request_template.md`, and `docs/release-readiness.md`.

### Changed
- Default `/` and `/index.html` routes redirect to `/admin/` for administrator login while preserving `/widget/?project_id=...` for standalone project search (`PR #157`, `PR #161`).
- Redesigned inline widget card to match Concept D (`PR #159`).
- Removed duplicate widget-settings form from **Settings** so **Integration** is the single widget configuration workspace (`PR #165`).
- Exposed `Retry-After` on public CORS responses (`backend/browser_security.py`).
- Added justified length limits on administrator project/FAQ/draft write schemas (`100` / `1000` / `4000` chars) and matching frontend `maxLength` attributes.
- Moved historical engineering snapshots (`d0-audit.md`, `phase-7-closeout.md`, `phase-8-closeout.md`, `product-roadmap.md`) into `docs/history/` with updated relative links.
- Replaced deprecated `model.get_sentence_embedding_dimension()` call with `model.get_embedding_dimension()` in `backend/chatbot.py`.
- Reconciled `.dockerignore` to explicitly allowlist all required `backend/*.py` runtime and CLI modules and remove obsolete SVG entries.

### Fixed
- Guarded `localStorage` and `sessionStorage` access in `adminSession.js` so restricted browsers do not crash on initialization.
- Fixed Troubleshooting `reset-password` command, added `POST /admin/projects/{project_id}/test-search` to the REST API Reference, fixed docs search HTML-tag matching, and updated `README.md` and `docs/operations.md` (`PR #166`).
- Fixed heading focus outline noise (`PR #160`), docs heading anchor wrapping on narrow screens, and homepage `h1 → h3` heading skip (`PR #167`).

### Removed
- Outdated pre-Concept-D screenshots (`screenshots/Admin.png`, `Swagger.png`, `User.png`).
- Unused Vite starter files (`App.css`, `react.svg`, `vite.svg`) and obsolete provisional mark (`intellifaq-mark.svg`).
- Legacy unscoped seed script and SaaS sample data (`backend/seed_db.py`, `backend/data/seed_faqs.json`).
- Unused direct dependencies `flask` and `gunicorn` from `backend/requirements.txt`.

## [1.0.0] — Historical baseline

Preserved as the existing February 2026 Git tag (`8f0e449ead4899e2c3f11ea6a05efc44a347f3c4`). See the [GitHub release tag](https://github.com/HariN999/IntelliFAQ/releases/tag/v1.0.0) for its historical snapshot.
