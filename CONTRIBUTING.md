# Contributing to IntelliFAQ

Thank you for your interest in contributing! IntelliFAQ is a focused, MIT-licensed, self-hosted semantic FAQ service.

## How to Contribute

1. Fork the repository and create a branch from the latest `main`.
2. Make minimal, focused changes that fit the existing architecture.
3. Run the checks relevant to your change:
   - **Backend:** from `backend/`, run `INTELLIFAQ_TEST_MONGO_URI=mongodb://127.0.0.1:27017 PYTHONPATH=tests python -m unittest discover -s tests` (see [backend setup](backend/README.md)).
   - **Frontend:** from `frontend/intellifaq-frontend/`, run `node --test src/**/*.test.js`, `npm run lint`, and `VITE_INTELLIFAQ_URL=same-origin npm run build` (see [frontend setup](frontend/intellifaq-frontend/README.md)).
   - **Website & docs:** serve `website/` over HTTP and run `scripts/website_smoke.cjs` with Playwright.
4. Keep dependency lockfiles aligned with [docs/dependency-maintenance.md](docs/dependency-maintenance.md).
5. Open a pull request describing your purpose, changes, and actual test results.

## Guidelines

- Never commit `.env` files, credentials, JWT secrets, private database URIs, or confidential FAQ data.
- Follow existing formatting conventions (see `.editorconfig`).
- Preserve clean zero-project installation, project isolation, and stable widget integration snippets.
- Report security vulnerabilities privately as described in [SECURITY.md](SECURITY.md).
