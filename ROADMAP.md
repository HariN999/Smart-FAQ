# Smart-FAQ roadmap to v1.0.0

**Intelligent FAQs for every website.** Smart-FAQ is a free, MIT-licensed, self-hosted FAQ platform. A website owner installs it once, creates a project for each website and manages approved answers from one dashboard. Each installation owner controls the database, infrastructure and visitor-question data.

As of December 9, 2026, the local MVP supports the full cycle from visitor fallback to published answer. The inline iframe has been demonstrated on an independent local website. Public HTTPS deployment, independent installation and stable-release verification are still ahead.

## Architecture and scope

Keep one deployable application with FastAPI in `backend/` and React/Vite in `frontend/smartfaq-frontend/`. SentenceTransformers embeds questions and cosine similarity ranks the selected project's published FAQs. On a match, return the administrator's answer. On a fallback, capture the question for review. Publishing an updated answer should reach connected websites without a website redeploy.

MongoDB is the first supported database. The distribution will support bundled storage and an external operator-supplied connection. Keep database access small enough to maintain and isolated enough to extend. Docker is the primary installation path. The floating JavaScript loader will reuse the iframe. Direct iframe and REST integrations remain supported.

The v1.0 scope excludes subscriptions, mandatory hosted accounts, centralized customer databases, paid AI dependencies, generated answers and automatic publication. Microservices, Kubernetes, additional database engines, external vector databases, enterprise RBAC and complex widget designers are outside this release. Changes to product direction require maintainer approval.

## Delivery checklist

1. **Core platform — implemented.** Admin authentication, FAQ editing and publication, default-project migration, project creation and selection, project-scoped search, inline embedding and unanswered-question capture are available. The public search considers only eligible FAQs in the requested project.
2. **Dynamic FAQ management — implemented.** Historical and new fallback submissions are grouped by normalized question within a project. The dashboard shows submission count and latest receipt time. Admins can create a draft, link an existing FAQ or dismiss a group. A retried draft save reuses the same FAQ identity. The feature's release checks include cross-project isolation, retries, persistence and the visitor receiving the published answer. [Issue #44](https://github.com/HariN999/Smart-FAQ/issues/44) · [Merged PR #45](https://github.com/HariN999/Smart-FAQ/pull/45)
3. **Engine reliability — local baseline verified.** MongoDB connection configuration landed in [PR #51](https://github.com/HariN999/Smart-FAQ/pull/51). [Issue #52](https://github.com/HariN999/Smart-FAQ/issues/52) extracts project and FAQ queries into a small backend repository. [Issue #54](https://github.com/HariN999/Smart-FAQ/issues/54) adds persistent FAQ embeddings with lazy backfill and regeneration after question or model changes. The migration now indexes project FAQ reads and sorted inbox queries ([#56](https://github.com/HariN999/Smart-FAQ/issues/56)). The [retrieval evaluation](backend/evaluate_retrieval.py) covers independently labeled questions for two projects ([#58](https://github.com/HariN999/Smart-FAQ/issues/58)). See the local regression and timing results below.
4. **Universal widget — implemented.** The loader, inline iframe, project settings and live dashboard preview shipped through [PR #75](https://github.com/HariN999/Smart-FAQ/pull/75). Chrome checks cover keyboard controls, desktop and mobile, both embeds on an independent HTML site, and the real iframe in the React dashboard. Public HTTPS integrations remain in Phase 8.
5. **Management dashboard — implemented ([#76](https://github.com/HariN999/Smart-FAQ/issues/76)).** Organize the existing controls into Overview, FAQs, Unanswered questions, Integration and Settings. Keep the selected website visible. [Issue #78](https://github.com/HariN999/Smart-FAQ/issues/78) adds project counts and Overview shortcuts using the same lists as the FAQ and inbox sections. [Issue #80](https://github.com/HariN999/Smart-FAQ/issues/80) gives administrators a dedicated entry point. [Issue #82](https://github.com/HariN999/Smart-FAQ/issues/82) guides the first project from draft to published FAQ and the floating widget script. [Issue #84](https://github.com/HariN999/Smart-FAQ/issues/84) adds FAQ text search and publication filters. [Issue #86](https://github.com/HariN999/Smart-FAQ/issues/86) completes project-list recovery. Desktop and mobile browser tests cover initial loading, retry, creation after recovery and switching among all persisted projects.
6. **Self-hosting and distribution — in progress.** [Issue #88](https://github.com/HariN999/Smart-FAQ/issues/88) packages the application image for an operator-provided MongoDB and exercises a clean install. [Issue #90](https://github.com/HariN999/Smart-FAQ/issues/90) adds Compose installation, both MongoDB modes and restart persistence checks. Database recovery drills are tracked in [#92](https://github.com/HariN999/Smart-FAQ/issues/92), the standalone upgrade rehearsal, application rollback and archive recovery in [#93](https://github.com/HariN999/Smart-FAQ/issues/93), and versioned distribution in [#94](https://github.com/HariN999/Smart-FAQ/issues/94). Support bundled and external MongoDB, persistent volumes, initialization, admin setup, configuration examples and health checks. Verify installation, upgrade, backup and restore from the documentation in a clean environment.
7. **Production readiness — planned.** Verify authentication, authorization, project isolation, safe rendering, concurrent operations, secret handling, privacy and retention. Configure production CORS and embedding policies, public rate limits and input limits. Automate integration tests, review dependencies and measure latency, memory and hosting requirements.
8. **Real-world deployment — planned.** Deploy an independent HTTPS instance. Connect Saaram and ResearchCompass as separate projects. Ask identical questions with distinct answers, publish updates without rebuilding either site, resolve fallbacks and verify persistence after restart. Have another developer install their own instance. Staging can begin once minimum deployment and security requirements are met.
9. **Official website and stable release — planned.** Publish the homepage, logo, isolated demo, installation and integration examples, admin guide, architecture and contribution docs, troubleshooting and upgrade guidance. Update screenshots and README. Test a release candidate before publishing v1.0.0 and its versioned images.

   **Required before publishing v1.0.0:** Complete a final design and branding review. Establish the official Smart-FAQ logo, color palette, typography and icon system. Review the dashboard, login page, floating widget, inline widget, official website, documentation and public demo together for a consistent visual identity.

   The current widget design is approved for Phase 4. Its question mark, sparkle icon and purple accent are provisional. Use shared design tokens wherever practical and verify that project-specific widget settings still override the platform defaults after the branding update.

## Retrieval evaluation and next steps

From `backend/`, install the backend requirements and `httpx`, then run `SMARTFAQ_TEST_MONGO_URI=mongodb://localhost:27017 python evaluate_retrieval.py` against a test server. The script uses a temporary database and sends the [fixed cases](backend/tests/retrieval_cases.json) through the API in process.

Across 16 questions, the current 0.4 cutoff returned six correct answers, four incorrect answers, two unnecessary fallbacks and four correct fallbacks. At 0.425 the counts were five, zero, three and eight. The Telugu question Q03 missed its expected FAQ at every tested cutoff. We selected the intermediate cutoffs after seeing the first results. Validate 0.425 on a larger independent sample before changing the default.

Public request validation landed in [PR #61](https://github.com/HariN999/Smart-FAQ/pull/61). [Issue #62](https://github.com/HariN999/Smart-FAQ/issues/62) covers MongoDB failures, safe logging and recovery tests. On main at `d2f2c00`, 36 backend tests passed with MongoDB enabled. All 128 responses across eight cutoffs matched the earlier evaluation. The production threshold remains 0.4.

## Local retrieval baseline

Run `SMARTFAQ_TEST_MONGO_URI=mongodb://localhost:27017 python benchmark_retrieval.py` from `backend/` with a test MongoDB server. The [benchmark](backend/benchmark_retrieval.py) creates a temporary database and drops it after the run. It checks the selected answer and stored vectors with identical questions in separate projects and a draft in each.

| Published FAQs per project | First lookup (ms) | Repeat median (ms) | Repeat p95 (ms) |
| ---: | ---: | ---: | ---: |
| 20 | 45.41 | 5.29 | 5.49 |
| 100 | 85.30 | 8.98 | 10.26 |
| 500 | 361.62 | 27.82 | 29.69 |

[Issue #64](https://github.com/HariN999/Smart-FAQ/issues/64) measured `get_best_faq` on macOS arm64, Python 3.11.18, CPU and local MongoDB. After model warm-up, the first lookup per project generated and stored the FAQ vectors. The next 30 sequential requests repeated the same exact-match query. The p95 uses the nearest rank. These synthetic measurements exclude model startup, HTTP overhead and concurrent traffic. Production resource testing remains in Phase 7.

[Issue #68](https://github.com/HariN999/Smart-FAQ/issues/68) adds a floating script launcher around the project iframe and a dashboard choice between floating and inline embeds. [Issue #70](https://github.com/HariN999/Smart-FAQ/issues/70) redesigns the floating conversation and inline search views. [Issue #72](https://github.com/HariN999/Smart-FAQ/issues/72) adds persistent project settings and suggested questions to both embed modes. [Issue #74](https://github.com/HariN999/Smart-FAQ/issues/74) adds an unsaved, dashboard-only preview using the inline widget.

## GitHub and contributions

Keep the existing personal GitHub repository and MIT license. Use Issues for scoped work, Discussions for questions and ideas, milestones and labels for tracking, and Releases for versioned distributions. Maintain contributor setup and test instructions, private vulnerability reporting, support guidance, a changelog and issue and PR templates. Review repository settings before configuring branch protection, dependency and secret scanning. Review third-party licenses before release.

For each change, verify the latest main, existing branches, issues, PRs, tests and local edits. Reuse or open one issue with observable acceptance criteria. Use a dedicated branch from updated main, implement its scope and report actual test results. Open one PR targeting main with a closing reference to the issue. Obtain maintainer approval before merging, then confirm closure and update this roadmap. After each merge, fast-forward local `main` and remove the merged issue branch locally and on GitHub. Preserve local edits and any unmerged commits.

## Release acceptance

An independent developer can discover Smart-FAQ, try the isolated demo, install from the docs, configure storage and administer their own projects without depending on the maintainer's infrastructure or a paid AI service. They can publish an FAQ, embed the floating widget with one script, resolve an unanswered question and see the updated answer on the correct website. Backups restore successfully and upgrades preserve data. Release evidence covers clean installation, restart persistence, project isolation, production security, automated tests and both real website integrations.
