# IntelliFAQ Roadmap

The [historical `v1.0.0` release](https://github.com/HariN999/IntelliFAQ/releases/tag/v1.0.0) (`8f0e449`, February 2026) already exists and is preserved. The next stable release will use an unused version tag once final validation and independent acceptance complete.

For current release-readiness status and verification evidence, see **[`docs/release-readiness.md`](docs/release-readiness.md)**.

## Product boundaries

IntelliFAQ is a focused, MIT-licensed, self-hosted semantic FAQ platform:

- Single administrator per installation (no public registration, RBAC, or billing).
- Local CPU embedding inference with `sentence-transformers/all-MiniLM-L6-v2` (no mandatory external AI APIs or cloud accounts).
- Multiple isolated website projects per installation, starting clean with zero projects and no demo data.
- Approved published answers only, with grouped unanswered-question review.
- Stable floating (`<script>`) and inline (`<iframe>`) widgets with centrally managed appearance settings.
- Process-local rate limiting (`60 req/60s`, `2` concurrent searches) and login throttling (`5` failures/`60s`) designed for a single-worker deployment behind an optional reverse proxy.

## Current status

### Implemented and locally validated
- **Core backend & persistence:** FastAPI API, MongoDB 8.0 repository, clean `--indexes-only` initialization, legacy unscoped-FAQ migration, persistent embeddings, grouped inbox with retryable draft recovery, and project deletion with cascade cleanup (`PR #162`).
- **Administrator security:** PBKDF2-SHA256 (`600000` rounds), HS256 JWT sessions (`sessionStorage`, 2h expiry), login throttling, `setup_admin.py` CLI recovery (`init`, `status`, `reset-password`, `set-username`, `rotate-key`), strict `ADMIN_TRUSTED_ORIGINS` CORS, framing protection, and error redaction.
- **Admin workspace & UX (Concept D):** Full-height sidebar, custom project switcher, dedicated **Test Your FAQs** page (`POST /admin/projects/{project_id}/test-search`, `PR #157`–`#158`), master-detail unanswered inbox, single **Integration** studio with floating and inline previews (`PR #165`), and System/Light/Dark appearance.
- **Public widgets & root routing:** Shadow DOM floating launcher (`loader.js?v=2`), Concept D inline iframe card (`PR #159`), dynamic `Cache-Control: no-store` settings, and `/` → `/admin/` redirect (`PR #157`, `PR #161`).
- **Official website & documentation:** Concept D homepage with tabbed admin showcase, illustrative keyword demo clearly distinguished from real semantic search, 3-column docs with HTML-free search indexing, screenshots, navigation (`Home | Docs | Demo | GitHub`), favicon, and metadata (`PR #163`–`#164`, `PR #166`–`#167`).
- **Stage 3 stabilization:** Public CORS `Retry-After` exposure, guarded `adminSession.js` storage access, justified admin input-length limits (`100` / `1000` / `4000`), obsolete asset & seed-script cleanup, `.dockerignore` reconciliation, community templates, `CHANGELOG.md`, and `docs/history/` organization.

### Pending validation
- **Stage 3 hosted CI & Docker build:** Live Docker image build, `.dockerignore` / image contents verification, and bundled/external MongoDB Compose recovery (`restart` vs `--force-recreate`) on the final candidate SHA.
- **Stage 4 — Semantic retrieval evaluation:** Re-evaluate the production `0.4` confidence threshold on a larger labeled dataset before considering any threshold change.
- **Stage 6 / Issue `#123` — Independent human acceptance:** An independent developer completes [`docs/independent-acceptance.md`](docs/independent-acceptance.md) on a clean Linux AMD64 host using only public documentation.

### Deferred (post-release)
- Automated dependency updates (e.g., Dependabot).
- Flattening `frontend/intellifaq-frontend/` → `frontend/` and separating Playwright `*.cjs` tests into `tests/e2e/`.
- Optional project rename endpoint (`PUT`/`PATCH /admin/projects/{project_id}`).
- Public live semantic demo hosting (separate infrastructure decision).
- Native ARM64 and managed/replicated MongoDB upgrade rehearsals.

## Historical engineering records

Earlier milestone plans, closeouts, and audits are preserved unmodified (with updated relative links) in [`docs/history/`](docs/history/):

- [`docs/history/product-roadmap.md`](docs/history/product-roadmap.md) — December 21, 2026 design-first roadmap snapshot
- [`docs/history/d0-audit.md`](docs/history/d0-audit.md) — December 21, 2026 D0 read-only audit
- [`docs/history/phase-7-closeout.md`](docs/history/phase-7-closeout.md) — Phase 7 production-readiness closeout (Issues `#98`–`#105`)
- [`docs/history/phase-8-closeout.md`](docs/history/phase-8-closeout.md) — Phase 8 controlled deployment & integration closeout (Issues `#116`–`#122`)

*(Legacy references in those snapshots to provisional sparkle/purple branding or unmerged PR `#143` reflect the state at their snapshot date and are superseded by current `main`.)*
