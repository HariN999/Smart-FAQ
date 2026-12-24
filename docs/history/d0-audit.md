# D0 — Smart-FAQ repository, product, security and deployment audit

**Snapshot: 21 December 2026 (IST).** Scope: read-only application audit and roadmap documentation only. This is not approval of a design, public deployment, capacity, release or independent human acceptance. The maintainership decisions and gates are in the [definitive roadmap](product-roadmap.md).

## A. Verified repository state

| Item | Observed state |
|---|---|
| Repository | [HariN999/intellifaq](https://github.com/HariN999/intellifaq), public, MIT, default branch main |
| Phase 8 implementation baseline | [`9ed8f2c93ab6665c3617a2a4384f91d6f9f698d3`](https://github.com/HariN999/intellifaq/commit/9ed8f2c93ab6665c3617a2a4384f91d6f9f698d3), merge of #131 |
| Main audited | [`619d44074e19a47b50300a7672a9e0617b6a8acf`](https://github.com/HariN999/intellifaq/commit/619d44074e19a47b50300a7672a9e0617b6a8acf), merge of #142 (parents `7dab8e5a0ca517f5b3efa631fc93a2cfb3fe2451`, `aa51ce4e4f9759ca3ebd8ee68a3a3ebabe0c91df`) |
| [PR #143](https://github.com/HariN999/intellifaq/pull/143) | Open, mergeable when checked, 13 changed files, two commits, head `c686f5c344262c438f0db59c739a167994b91d67`; CI merge commit `4aba199f7ad899bc60a107b9b659734f9b9f79b2`. Preserve for separate review; not merged or superseded by this audit. |
| [Issue #123](https://github.com/HariN999/intellifaq/issues/123) | Open. Original human acceptance text unchanged (last update 18 December 2026). Automated distribution and recovery do not satisfy it. |
| Phase 9 | #132, #133, #134 closed; #135 open with #143 candidate; #136, #137, #138, #139 open. |
| Historical roadmap | [ROADMAP.md](../../ROADMAP.md), dated milestone ledger; [Phase 8 closeout](phase-8-closeout.md), [visual foundations](../visual-foundations.md). The new roadmap is a design-first plan, not a replacement for completed engineering evidence. |
| Historical public presentation | GitHub Pages enabled. The [legacy Pages run](https://github.com/HariN999/intellifaq/actions/runs/50734204152) on audited main completed build, status and deployment; this is a README/Jekyll presentation, not the proposed independent product website or a public application deployment. No hosting changes made during D0. |
| Historical release | **A published [v1.0.0 release](https://github.com/HariN999/intellifaq/releases/tag/v1.0.0) already exists**, published 14 February 2026 IST, tag `8f0e449ead4899e2c3f11ea6a05efc44a347f3c4`, no attached binary assets. Its initial-release readiness wording predates this roadmap. Preserve it and the tag; do not overwrite, delete or reuse either. Resolve the future stable version and migration/release messaging explicitly at D12. |

Issue #123's existing acceptance criterion is intact: another developer must install from documentation using isolated storage, verify administrator setup/login, widget integration and credential recovery, and record friction, evidence and rollback guidance. Genuine independent human evidence and explicit approval are still needed; no simulated participant is acceptable. See the existing Phase 8 closeout and operator guide. No change to the issue or tester handover is proposed.

### Exact-revision automated evidence

All listed jobs were successful when checked. Main has **16/16 application jobs across 10 push workflows, plus 3/3 existing Pages jobs**. The retrieval benchmark is PR/manual-only by its workflow definition; #143 has **17/17 application jobs across 11 workflows**. These are existing runs, not reruns triggered by D0. PR jobs test GitHub's merge ref, not an independent deployment.

| Workflow (jobs) | Main push | #143 pull request |
|---|---|---|
| Repository checks (2) | [50734205538](https://github.com/HariN999/intellifaq/actions/runs/50734205538) | [50735872069](https://github.com/HariN999/intellifaq/actions/runs/50735872069) |
| Dependency/secret audit (3) | [50734205623](https://github.com/HariN999/intellifaq/actions/runs/50734205623) | [50735872078](https://github.com/HariN999/intellifaq/actions/runs/50735872078) |
| Docker smoke (1) | [50734205609](https://github.com/HariN999/intellifaq/actions/runs/50734205609) | [50735872115](https://github.com/HariN999/intellifaq/actions/runs/50735872115) |
| Compose bundled/external (2) | [50734205536](https://github.com/HariN999/intellifaq/actions/runs/50734205536) | [50735872067](https://github.com/HariN999/intellifaq/actions/runs/50735872067) |
| Distribution package + installs (3) | [50734205578](https://github.com/HariN999/intellifaq/actions/runs/50734205578) | [50735872094](https://github.com/HariN999/intellifaq/actions/runs/50735872094) |
| Upgrade (1) | [50734205584](https://github.com/HariN999/intellifaq/actions/runs/50734205584) | [50735872036](https://github.com/HariN999/intellifaq/actions/runs/50735872036) |
| Retrieval benchmark (1) | Not triggered on push | [50735872055](https://github.com/HariN999/intellifaq/actions/runs/50735872055) |
| Local HTTPS (1) | [50734205566](https://github.com/HariN999/intellifaq/actions/runs/50734205566) | [50735872088](https://github.com/HariN999/intellifaq/actions/runs/50735872088) |
| Independent HTML/React HTTPS (1) | [50734205595](https://github.com/HariN999/intellifaq/actions/runs/50734205595) | [50735872111](https://github.com/HariN999/intellifaq/actions/runs/50735872111) |
| Persistence/recovery (1) | [50734205580](https://github.com/HariN999/intellifaq/actions/runs/50734205580) | [50735872133](https://github.com/HariN999/intellifaq/actions/runs/50735872133) |
| Staging performance (1) | [50734205659](https://github.com/HariN999/intellifaq/actions/runs/50734205659) | [50735872106](https://github.com/HariN999/intellifaq/actions/runs/50735872106) |

Fresh D0 source-only verification: reconstructed three temporary source trees from pinned GitHub blobs (baseline, audited main, #143 head); verified blob hashes and built using a copied local dependency installation, not a fresh independent install. Production Vite builds and ESLint passed for each. Node API tests passed 3/3 on baseline, 10/10 on main and 10/10 on #143. Docker daemon was not available locally; no backend, package or HTTPS rerun was performed. Existing CI provides that evidence. No operator database was used.

## B. Architecture and preservation inventory

| Surface | Verified implementation and contract |
|---|---|
| Backend | `backend/app.py`, `auth.py`, `settings.py`, `repository.py`, `database.py`, `inbox.py`. FastAPI routes, input validation, administrator login and authenticated mutations, public `/ask`, `/healthz`, widget assets and public widget settings. Keep REST payloads, statuses and error semantics. |
| Administration | `frontend/smartfaq-frontend/` React/Vite with dedicated `/admin/` entry and public root search. Sign in, first project, project selection, Overview/FAQs/Unanswered questions/Integration/Settings, project-specific counts and unsaved-change prevention. Session JWT kept in sessionStorage; expiration/unauthorized handling in admin API wrapper. No per-user project RBAC: a configured administrator manages all projects of one instance. |
| Visitor | Standalone React search distinguishes matches, fallback, 429, malformed response, network and HTTP errors. `backend/static/widget/` contains loader, iframe markup, CSS, JS and tokens. Floating shadow-root loader embeds the same widget with minimize/close, keyboard controls and project-specific appearance; inline iframe independent of host styling. Preview uses source/origin/project checks and disables retrieval. Links/snippets are generated in Administration. |
| Retrieval | SentenceTransformers all-MiniLM-L6-v2 pinned model revision; per-project published FAQ selection, persisted embeddings keyed to question/model, invalidation on change, cosine ranking and existing rounded 0.4 threshold. Returns stored administrator answer, not generated text. Draft creation is private by default; legacy missing publication flags are handled for migration compatibility. No external inference or paid API required in packaged runtime. |
| Storage | MongoDB with project, FAQ, widget-setting and unanswered records, indexes, migration and retention support. Unanswered questions group normalized input, occurrences and last time within a project; draft reservation/retry reuses identity, link/dismiss resolves only the group. No auto-publication. Keep database scoping, recovery and existing repository boundaries. |
| Distribution | `Dockerfile`, lockfile and `.dockerignore`; multistage Node build and CPU Python/model runtime, Linux AMD64, base digests, offline model cache, non-root UID 10001, single Uvicorn worker. Compose uses bundled MongoDB 8.0 on persistent named volume or configurable authenticated external MongoDB. OCI preview includes manifest/digests, checksums, revision-matched Compose, recovery helper and docs. |
| Deployment | `compose.yaml`, `compose.mongo.yaml`, `compose.external.yaml`, `compose.staging.yaml`, `deploy/staging/`, staging guides. Local Compose binds app loopback; staging Caddy hosts separate public/administrator TLS endpoints, mTLS on admin plus JWT and internal database network. No independently verified public production deployment. |
| Website/docs | Public root in packaged application is a standalone retrieval surface, **not** the official discovery website. Main contains Markdown README/roadmap/docs and legacy Pages. No separate `website/` app/build exists yet. Add independent website build/deploy only after D3/D6 design approval, keep its dependencies/assets out of runtime image. |

The public repo may contain application and website source, documentation, reusable configuration and synthetic tests. Configuration should not include any real deployment credentials or data. Separate independent builds in a single repo; no architecture rewrite or mechanical file moves are justified. See [operator guide](../operations.md), [staging HTTPS](../staging-https.md), [staging security](../staging-security.md), [publication/inbox workflow](../publication-inbox-workflow.md), [HTML](../independent-html-integration.md) and [React](../independent-react-integration.md) integration evidence.

## C. Actual visual audit

Fresh browser observations used **actual built React and widget assets**, not generated mockups. All three revisions were served on isolated loopback ports with deterministic, synthetic API responses and a separate synthetic example website. These checks establish visual/layout observations, not live MongoDB, authentication, retrieval performance, semantic correctness or security. Browser captures are shown in the D0 review conversation; the fresh captures were not separately uploaded (local headless Chrome launch was blocked; connected browser inspection succeeded, then local environment disconnected). The linked CI archives below provide persistent, downloadable actual browser captures. Their metadata and job logs were checked; not every archived image was individually downloaded or inspected.

| Revision | Fresh browser views inspected | Findings |
|---|---|---|
| Phase 8 baseline `9ed8f2c93ab6665c3617a2a4384f91d6f9f698d3` | 1280px sign-in, first project, Overview | Dark green styling, large wrapper and permanently visible project creation field; weak visual hierarchy. Historic animation can make initial captures appear dim. |
| Main `619d44074e19a47b50300a7672a9e0617b6a8acf` | 1280px sign-in, first project, Overview, FAQ creation/list, unanswered groups/draft/link, integration snippet, widget settings and live preview, floating/inline on independent host | Better light-first slate/teal, labeled forms, four useful metrics, explicit onboarding sequence, current project context, focus on section navigation. Main FAQ rows expose repeated generic action names; create form says Add FAQ rather than explicitly draft. Inbox actions are visually similar, with little workflow explanation. Integration is bare selector/code/copy, settings are one long form with below-fold preview. |
| PR #143 head `c686f5c344262c438f0db59c739a167994b91d67` | 1280px Overview, populated FAQs/draft form/status/list, inbox; 375px inbox, create draft, link existing and FAQ edit with visible focus | Explicit draft/private messaging, meaningful row action accessible names, draft/published text badges, differentiated actions and explanatory link/draft states. At 375px active FAQ edit had document scroll width equal to viewport (375px), labels and buttons visible; keyboard focus returned to edited input. Long header/project/navigation stack consumes much of mobile viewport. This is valuable work, not final visual identity or full accessibility sign-off. |
| Main independent host | 1280px inline and opened floating; 375px opened floating | Project-specific purple fixture accent preserved; inline input/suggestions and floating minimize/close work visually. Inconsistent conversation launcher vs sparkle/question header marks; floating panel feels chat-like with unused space. Mobile panel fits observed viewport; full keyboard/screen-reader matrix not independently repeated. |

### Existing screenshot archives

These are actual browser captures generated by pinned automated workflows. Archives may require GitHub authentication and expire; retain verified copies for reviews if needed. Date/time shown in IST.

| Evidence | Commit / run | Archive and expiration |
|---|---|---|
| Pre-Phase-9 vs foundations sign-in and admin layouts | #140 head `d19088f92dd5be20d7b2a68e5acb79c6431529aa`, baseline from Phase 8 | [phase9-visual-foundations](https://github.com/HariN999/intellifaq/actions/runs/50653848196/artifacts/17376879243), 20 March 2027, 22:30 IST |
| Main admin, onboarding/overview at 320/375/768/1280 | `619d44074e19a47b50300a7672a9e0617b6a8acf` | [phase9-visual-foundations](https://github.com/HariN999/intellifaq/actions/runs/50734205538/artifacts/17409756232), 21 March 2027, 10:48 IST |
| Main guest widgets and separate-site | same main | [widget-screenshots](https://github.com/HariN999/intellifaq/actions/runs/50734205538/artifacts/17409288065), [independent-site-screenshots](https://github.com/HariN999/intellifaq/actions/runs/50734205538/artifacts/17410131647), [HTTPS HTML/React](https://github.com/HariN999/intellifaq/actions/runs/50734205595/artifacts/17409333991), 21 March 2027, 10:48 IST |
| #143 FAQ/inbox before/after matrix, including edit, pending, errors, recovery, long content, empty and mobile states | #143 head `c686f5c344262c438f0db59c739a167994b91d67`, tested merge `4aba199f7ad899bc60a107b9b659734f9b9f79b2` | [phase9-faq-inbox-review](https://github.com/HariN999/intellifaq/actions/runs/50735872069/artifacts/17409703551), 21 March 2027, 11:01 IST |
| #143 foundations, widgets and integration regression | same #143 | [foundations](https://github.com/HariN999/intellifaq/actions/runs/50735872069/artifacts/17410441576), [widgets](https://github.com/HariN999/intellifaq/actions/runs/50735872069/artifacts/17410630939), [independent site](https://github.com/HariN999/intellifaq/actions/runs/50735872069/artifacts/17410338160), [HTTPS HTML/React](https://github.com/HariN999/intellifaq/actions/runs/50735872111/artifacts/17410054647), 21 March 2027, 11:01 IST |

### Design gaps and next work

- **Preserve:** labeled inputs, focus indicators, shared tokens, project isolation/context, current four metrics, explicit draft behavior, retry/unsaved guards, existing widget customization, keyboard and shadow/iframe isolation. Keep the provisional symbol until approval of its replacement.
- **Verified defects / friction:** public-vs-admin integration URL configuration (section E); historically inconsistent mark (conversation/answer application icon, question mark inline, sparkle floating); main generic repeated row action names and insufficient draft-specific creation copy (candidate addresses these); existing README confidence/AI language needs accurate semantic retrieval positioning. A score is a similarity score, not a calibrated probability.
- **Design opportunities, not necessarily defects:** substantial unused space and form-heavy look; consistent shell, stronger typographic hierarchy, compact mobile navigation, more intentional editor/inbox layout, clear local feedback, integration steps and preview layout, visitor output readable as an approved answer rather than generative conversation. Public website discovery and full documentation navigation are not implemented yet.
- **Unverified:** fresh full desktop/mobile state matrix for all three builds, actual before/after comparison of every screen, 320/768 manual verification, current public search screenshot, assistive technology and every custom accent contrast combination. Existing automated evidence complements but cannot replace these. D2–D6 must produce visual prototypes, then D7 must verify real implementations at 320/375/768/1280 and actual keyboard/assistive-technology behavior. WCAG 2.2 AA is a target, not a conformance claim.

## D. Security audit

Security depends on deployment boundaries, not secrecy of public implementation. Source and scoped CI evidence were inspected, not penetration-tested against production.

| Area | Existing control | Remediation / gate |
|---|---|---|
| Secrets and history | Example config separated from actual backend env; `.dockerignore` starts with an explicit allowlist. Redacted Gitleaks history scans [main](https://github.com/HariN999/intellifaq/actions/runs/50734205623/job/156554739605) (175 commits) and [#143](https://github.com/HariN999/intellifaq/actions/runs/50735872078/job/156559884836) (177 commits) found no leaks. No secret values included. | No comprehensive claim for unreachable/deleted history, other refs, old artifacts, runtime logs or local files. Dedicated local all-ref filename check could not complete after disconnect. Before D8, audit all refs, relevant artifacts and release assets, enforce secret exclusions (including root env, cert/key, backup paths; backend-only gitignore isn't sufficient), protect env storage outside checkout. Rotate any exposed credential only with authorization; no history rewrites. |
| Auth and admin authorization | Password PBKDF2-SHA256, HS256 with minimum signing-secret length, validated subject/expiration, two-hour token, login throttling; staging admin requires mTLS **and** JWT. Local logout removes token; rotation invalidates signing-key sessions. Admin response no-store, frame denial, exact admin CORS. | Do not claim server-side session revocation on ordinary logout or per-project administrator isolation: one configured admin manages all projects. SessionStorage is exposed to same-origin script compromise. Assess XSS/CSP, certificate enrollment/revocation, emergency secret rotation, admin network policy and logging at D8. Never pass admin JWT or cert to public website/widgets. |
| Project isolation | Repository filters by project for FAQs, inbox, settings and public retrieval. Published only, no secret credentials in public embed; public project IDs are identifiers, not authorization keys. Existing independent HTML/React, approval and recovery jobs green. | Maintain two-project regression checks for retrieval, mutations and inbox. Future three-site demonstration is not yet proven. Never store confidential information in a published answer or public widget settings. |
| Public surface | Caddy public allowlist health, ask, widget/assets and public widget-settings; admin upstream protected by mTLS, JWT. Request body/question limits; per-process search limit 60/min and 2 concurrent, login 5 failures/60 seconds. Public widget CORS permits unrelated hosts; origin/CORS does not authenticate callers. | Access only allowlisted public routes; keep direct port unreachable, enforce trusted proxy boundary; no open admin, API docs or database. Specify bounded body/time/connection limits, fair abuse/rate controls, edge protection, monitoring and privacy/retention. Rate limiting shared across projects, reset on restart and multiplied by workers. Do not change current limits as part of design work; review operational solution at D8. |
| Database/network | Authenticated Mongo inside isolated staging network, database-scoped app account; no published Mongo port; external auth supported. | Private networking, least privilege, firewall, auth/TLS appropriate for external DB, rotation/monitoring, no public port. Operator credentials, archives and runtime config never go into Git or image. |
| CI, artifacts, supply chain | Workflow permissions largely read-only; packaging requires actions artifact read; legacy Pages generated workflow has deployment permissions. Pinned base image digest, CPU Python lock, npm lock and model revision. CI Python dependencies and production npm audit passed with no reported vulnerabilities; secret scans redacted. Image allowlist and smoke/verified package logs. | CI audit scoped to reported dependencies, not proof of zero vulnerabilities; npm production audit excludes dev dependencies. Confirm image layers and SBOM/vulnerability scan, pin CI action refs where practical, review least-privilege permissions and untrusted PR execution. Binary artifact inspection not repeated locally. Synthetic fixture screenshots/packages public-repo artifacts: no tokens, actual questions or backups; review every upload and retention. |
| Backup and privacy | Existing dump/restore helper checks archive integrity and restores to separate storage; recovery tests and privacy guidance; actual visitor text may include personal information. | Encrypt archive at rest/in transit, restrict access, choose retention/restore schedule, off-site copy and separate credential backup plan, remove private data from test reports. Set deployment privacy notice, log minimization, retention and deletion policies. |
| Demonstration/co-tenancy | Project isolation protects application data scoping but not shared CPU/memory/search window/DB resources. | Prefer a separate, disposable demo instance with synthetic published FAQs and controlled inbox retention if public interactive traffic is allowed. A demo project on the official three-project instance would share limits and failure domain; decide at D8, no infrastructure now. |

This audit cannot certify production security or absence of secrets. Do not put production values in new docs, deployable site static bundles, example configs, screenshots, package layers or CI artifacts. Keep official website and runtime configuration separate.

## E. Deployment readiness

### Current verified installation path

The supported package is native Linux AMD64, Docker Engine, Compose 2.30+, Skopeo, Python 3 (integrity verification), OpenSSL/curl/coreutils and browser. Node, Git, application source and paid AI services are not required for normal installation. See [operations](../operations.md) for digest and checksum verification, bundled/external setup, interactive admin initialization, backup/restore, upgrades, rollback and safe removal. Compose app is loopback-only by default; no production topology is proven. ARM emulation/native other OS not verified as distribution targets.

Newer verified main preview (not a release; do not modify the existing independent tester handover unless separately authorized):

- Version `smartfaq:0.6.0-preview.619d44074e19`; tested commit `619d44074e19a47b50300a7672a9e0617b6a8acf`, Linux AMD64.
- [Versioned distribution run 50734205578](https://github.com/HariN999/intellifaq/actions/runs/50734205578) package + bundled/external installs green; [artifact 17410045904](https://github.com/HariN999/intellifaq/actions/runs/50734205578/artifacts/17410045904), expires **28 December 2026, 10:50 IST**.
- OCI manifest digest `sha256:84eb3b5b348f94497850165ef33dfae3490b4d9572638a7972a8c17149c5e255`; image config digest `sha256:637adf95d9889f8d86dedd0014ff5c78f055ba57c37be8109528b0f6cbbb7279`. Artifact ZIP digest (not image manifest) `sha256:78848fd548a483b866aad9264df883940f92dbb83b4d7eaa0e73fefe9560cce6`.
- This is CI metadata and package job evidence, not a fresh independent reproduction or human acceptance. The historical verified installation evidence in operations and handover remains valid for its specified package.

### Critical adoption gap: public integration address

**High priority before public integration.** `frontend/smartfaq-frontend/src/api/serviceUrl.js` resolves the Vite `VITE_SMARTFAQ_URL=same-origin` package against `window.location.origin`; the snippet component uses that origin for both inline and floating integration. Staging's protected administration origin differs from the public widget origin. Copying from the admin hostname generates an admin URL which ordinary visitors cannot access because mTLS is required. [Staging instructions](../staging-https.md) explicitly instruct manual replacement using the public hostname. The fresh fixture page displayed the same-origin generated script URL; this is source-confirmed behavior, not a production test.

Proposal for later, approved work (D6/I7 plus D8 verification): distinguish admin API base from an independently validated runtime public application HTTPS origin. Provide an operator-configured, validated absolute origin for the packaged app; support explicit local development behavior, show copied snippet target and a recoverable missing/invalid-configuration state. Avoid deriving canonical URLs from untrusted Host or forwarded headers. Configure trusted proxy handling and keep the private preview/admin API origin independent. Test both split-host and supported single-origin local arrangements, reverse proxy, published retrieval on independent HTML/React hosts and malicious/malformed configuration. No implementation or API contract change during D0.

### Intended public topology (proposal, no provider or domain selected)

```text
Official product website + docs (static hosting, separate build)
   ├── documentation/downloads → independent operator installations
   └── widget project → public HTTPS FAQ origin
Saaram ──────────── widget project ──┐
ResearchCompass ─── widget project ──┼→ HTTPS proxy public allowlist
Smart-FAQ website ─ widget project ──┘         ↓
                                          packaged app → private MongoDB
Operator (restricted network/mTLS + JWT) → admin HTTPS origin ↑

Optional interactive public demo → separately bounded disposable app/data
```

One independent operator installation can own multiple projects; separate project IDs/settings/content/inbox, shared process/model/database. Other operators deploy their own instance; no dependence on the official website or official deployment. A project is not an independently authenticated tenant. No public DNS/certificate or external-site modifications have been undertaken. Existing HTTPS tests use loopback and private CA; public certificate issuance/renewal, DNS, firewall, host hardening and incident recovery require actual authorized deployment verification.

### Storage, migration, recovery

Deploy first and configure on the remote instance, or migrate an existing local database through documented backup/restore. An image contains code/model, not the operator database. Before cutover: stop writes or use documented consistent backup, record revision and database identity, check archive integrity, transfer securely, restore to separate empty authenticated storage, verify project/FAQ publication/settings/inbox/indexes, restart and verify both visitor projects; preserve a rollback backup with explicit cutover and failed restore procedures. Do not delete old volumes to uninstall, copy production archives into source control, or assume new volume mounts are equivalent. [Recovery evidence](../staging-recovery.md) and [admin recovery](../admin-recovery.md) are automated staging evidence. Real operator runbook and external backup custody remain D8/D11 requirements.

### Resource/cost facts

[Phase 8 performance](../staging-performance.md) measured 10/100/1,000 published FAQs, a single app worker, two CPU threads and authenticated MongoDB on shared 4-logical-CPU/~16 GB Ubuntu runners. Final historical run [50488198685](https://github.com/HariN999/intellifaq/actions/runs/50488198685) recorded cold 5.33–5.52s; first search 73/194/1337ms; warm 53/55/94ms. Eight-client 65-second tests intentionally rejected **93.2–94.7%** with 429 (1.44–1.84 successful req/s; zero unexpected errors, timeouts and connection failures). App/Mongo/proxy peak sampled memory 439.1/249.3/17.7 MiB. Different shared runner hardware and brief sampling cannot establish regression, production throughput, steady-state memory behavior or capacity. Current main performance workflow passed; [raw data](https://github.com/HariN999/intellifaq/actions/runs/50734205659/artifacts/17409967114) expires 20 January 2027; D0 did not derive new measurements from it.

2 vCPU / 4 GiB is an **unverified planning estimate**, not a tested host or capacity promise; allocate disk for images, data, backups and logs and consider 8 GiB if workload justifies it. Benchmark on the chosen host using bounded synthetic traffic, longer observation, representative corpus and intended HTTPS topology. Existing [hosting options](../staging-hosting-options.md) are dated planning evidence, not current quotes. At D8 compare actual regional pricing, architecture, resource limits, storage, egress, backups, certificate/domain and operations costs. No provider selection, purchase or public load testing now.

## F. Reconciliation and dependencies

| Existing issue or milestone | Reconciliation |
|---|---|
| Phase 1–7 | Preserve core retrieval, CRUD/publication, grouping/recovery, performance indexes, universal widgets, dashboard, distribution, automated controls. Prior "production readiness" language means technical checks, not a production release guarantee. |
| #116 controlled HTTPS; #117 security; #118 HTML; #119 React/isolation | Implemented, merged automated staging evidence. Carry into D7 regressions and D8 production verification; actual public DNS/HTTPS and external-site integrations outstanding. |
| #120 publication/fallback/inbox; #121 backup restore; #122 performance | Implemented, technical checks green. Preserve semantics, recovery, resource caveats; D8 target-host validation outstanding. |
| #123 | Automated independent environment rehearsal implemented, **genuine independent human acceptance open**. Preserve existing tester handover; arrange another developer's installation, evidence, friction/retest and approval; may proceed independently of D1 but may not close automatically. |
| #132–#134 | Merged accessible foundations, corrected request feedback and dashboard shell/onboarding. Reuse tested changes through D2/D4/D7. Provisional SVG is not final brand. |
| #135 / #143 | Candidate awaiting explicit independent technical/visual decision. Preserve branch and its mutation feedback, retry, labels and focus improvements. Do not treat candidate as main or merge in D0. Reconcile with D4/I5/I6; no reopening/rewriting issues without approval. |
| #136 | Open: align with D4/I7 and D6 (safe integration address, snippets and setting preview); production config verified D8. |
| #137 | Open: D5/I8 widget-specific design after D2; preserve host isolation and configured accents. |
| #138 | Open: D2 accessibility contract + D7 I12/D11 evidence; retain actual screenshot/test matrix and manual review. |
| #139 | Open: D3/D6 website/docs design, D7 I9/I10 implementation, D9 only for authorized hosting. |

Dependencies: D0 review → D1 three visual directions → D2 chosen brand and tokens → D3 discovery website, D4 administration, D5 widgets, D6 developer documentation (each signed-off separately) → D7 I1–I12 incremental implementation, before/after real screenshots, tests/CI and explicit per-PR merge approval → D8 distribution, networking, security, operations, performance and provider/budget approval → D9 authorized real public site/application and three project integrations → D10 open-source presentation (can plan earlier; review separately) → D11 end-to-end and genuine independent human acceptance → D12 final release/version/tag approval. Keep the existing #143 review independent of this sequence. Do not widen architecture, replace MongoDB/model, introduce native installers, paid AI/managed services or telemetry. Capture post-v1 backlog separately.

Blocking public adoption: approved visual identity/designs, independent website/docs, correct deployed public URL, production network/cert and privacy safeguards, target sizing evidence, approved infrastructure and external integrations, independent human acceptance, release-version conflict resolution. Technical readiness in staging is not public release readiness.

## G. Documentation changes

This D0 documentation review proposes [product-roadmap.md](product-roadmap.md) (maintainer's full roadmap), this audit, and a short reconciliation note on [ROADMAP.md](../../ROADMAP.md). No application, test, workflow, deployment or issue changes. The pull request itself records exact branch/head/base, diff and CI; no automatic merge.

## H. Proposed D1 — authorization not yet granted

Produce **three original visual directions**: Semantic Signal (semantic relationship/recognition), Knowledge Flow (question to controlled answer), Knowledge Core (organized approved knowledge and trust). Use original vector artwork/design tooling, inspect legibility at 16/24/32px, monochrome, light/dark, logo/wordmark lockups, palette/contrast and type options, spacing/radii/icons and realistic actual-scale brand applications on discovery hero, sign-in/shell and floating/inline widget preview. Produce side-by-side visual boards, explain rationale and tradeoffs (distinctiveness, accessibility, developer clarity, small-size fidelity, compatibility with customer accents), and seek selection or revision; no automatic approval. Use SVG/vector design, optionally a disposable static prototype and browser screenshots, not production source changes. References inspire quality and clarity only, not imitation. D1 has not started and no new logo concepts have been created.

## I. Limits and decisions

- Fresh browser inspection used synthetic APIs and local HTTP; not a live backend/security or production performance test. Standalone headless launch was blocked; connected browser succeeded, but local environment disconnected before saving fresh screenshot files and completing additional all-ref local history inspection. Existing CI archives and job logs provide reproducible complementary evidence, not a guarantee.
- Local Docker unavailable; no fresh independent bundled/external installation, archive layer examination or live database exercise. Current CI was checked instead. No human tester evidence received.
- Unresolved: public URL configuration and trusted proxy strategy; real deployment host, domain and cost; demo instance isolation; final branding; versioning given existing published v1.0.0; production backup custody and ongoing operational responsibilities.
- No actual production service/credentials/data were accessed; no external project changes; no public deployment or releases performed by D0. Existing legacy Pages/history left intact.
- Original dirty local checkout was read only. On the last local recheck its status and staged/worktree `frontend/smartfaq-frontend/index.html` blob `0eb72a8b1cbd3a2f0ce6218ba313cf7fde4ee8f6` remained unchanged. Temporary sources were separate. No reset, force push, or Docker resource removal.
- **Stop at D0 review.** Do not merge #143 or this documentation proposal without explicit approval; do not close or change #123; do not start D1 or D7, deploy, publish images/releases/tags or change external repositories until separately authorized.
