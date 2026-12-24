# IntelliFAQ — DEFINITIVE PRODUCT ROADMAP

> Maintainer product direction, 21 December 2026. This document preserves the definitive design-first roadmap. The [D0 audit](d0-audit.md) records verified repository facts, discrepancies and constraints. D0 is the only authorized milestone at present; subsequent gates require explicit approval. The historic [development roadmap](../../ROADMAP.md) remains an implementation ledger. In particular, the existing February 2026 `v1.0.0` tag requires a separate future versioning decision; this plan does not authorize changing it.

## 1. Executive objective

Transform IntelliFAQ from its existing functional MVP into a complete, recognizable, professional open-source product.

The final product must have:

- A distinctive visual identity.
- An official public product website.
- Excellent developer documentation.
- A professional administration application.
- Polished floating and inline widgets.
- A reliable self-hosted distribution.
- Straightforward production deployment.
- Secure infrastructure.
- Genuine multi-project integrations.
- A welcoming open-source contribution experience.
- A verified future stable release.

The objective is not merely to close issues, merge pull requests or pass automated tests.

The objective is to deliver a complete product that developers can discover, evaluate, install, deploy, integrate and operate independently.

This roadmap establishes the definitive product direction. Reconcile it with the existing roadmap and preserve valuable completed work.

---

# PART A — LOCKED PRODUCT DECISIONS

## 2. Product identity

Product name: IntelliFAQ

Category: Open-source, self-hosted semantic FAQ platform.

License: MIT.

Primary audience:

- Developers.
- Website owners.
- Organizations.
- Knowledge administrators.
- Open-source contributors.

Core philosophy:

**Install once. Integrate anywhere. Manage centrally. Own your data.**

IntelliFAQ enables website visitors to retrieve relevant answers from an administrator-controlled published knowledge base using semantic similarity.

Its differentiation includes:

- Semantic understanding beyond exact keyword matching.
- Retrieval from published FAQs only.
- Controlled and predictable answers.
- Multi-project administration.
- Project-level data isolation.
- Universal website integration.
- Floating and inline widgets.
- Unanswered-question collection.
- Continuous knowledge improvement.
- Independent self-hosting.
- Data ownership.
- Open-source transparency.

IntelliFAQ is not:

- A generic generative chatbot.
- An LLM wrapper.
- A mandatory cloud service.
- A subscription-only customer support platform.
- A service requiring an external IntelliFAQ account.

Do not introduce unrelated features or change the core product category without explicit approval.

---

## 3. Product ecosystem

IntelliFAQ consists of three distinct experiences under one shared identity.

### Experience A — Public product website

The official public website is the discovery, evaluation and adoption experience.

It includes:

- Homepage.
- Product introduction.
- Features.
- Interactive semantic demonstration.
- Actual product screenshots.
- Installation instructions.
- Production deployment guides.
- Integration documentation.
- API reference.
- Architecture documentation.
- Security documentation.
- Operational documentation.
- GitHub links.
- Contribution information.
- Changelog.

The public website must be independently deployable.

Prefer static hosting where practical.

Ordinary website and documentation access must not require authentication.

The official website must never become a mandatory runtime dependency for independent IntelliFAQ installations.

### Experience B — Installed IntelliFAQ application

The complete installable application includes:

- React administration frontend.
- FastAPI backend.
- Semantic retrieval engine.
- Embedding model.
- MongoDB persistence.
- Authentication.
- Project management.
- FAQ management.
- Publication workflow.
- Unanswered-question workflow.
- Integration generation.
- Widget settings.
- Widget preview.
- Public widget-serving endpoints.

These components form one complete product distribution.

Do not unnecessarily split the application into independently deployed microservices.

### Experience C — Embedded visitor widgets

The visitor experience includes:

- Floating widget.
- Inline widget.

Both must be:

- Lightweight.
- Responsive.
- Accessible.
- Customizable.
- Project-specific.
- Compatible with supported HTML and React integrations.
- Isolated appropriately from host-page styling.

The widgets must communicate with the IntelliFAQ instance belonging to their administrator.

They must not require our official website or our demonstration deployment.

---

## 4. Repository architecture

Maintain a single public IntelliFAQ repository initially.

The repository should contain:

- Application backend.
- Administration frontend.
- Widget implementation.
- Official website source.
- Documentation.
- Brand assets.
- Automated tests.
- Reusable deployment configuration.
- Docker distribution.
- Example environment configuration.
- Contribution guidelines.
- MIT license.

The following is a proposed logical structure:

```text
IntelliFAQ/
├── backend/
├── frontend/
├── website/
├── docs/
├── deployment/
├── assets/
├── tests/
├── Dockerfile
├── docker-compose.yml
├── .env.example
├── .gitignore
├── README.md
└── LICENSE
```

Do not mechanically restructure the repository to match this example.

First inspect the actual architecture.

Preserve existing paths and build processes wherever practical.

Propose structural changes only when they provide a clear benefit.

The public website must have an independent build and deployment path.

The installed application must not include unnecessary public website dependencies or assets in its runtime distribution.

A private operations repository may be introduced later if production-specific infrastructure management becomes sufficiently complex.

Do not create one without approval.

---

## 5. Public versus private boundaries

The following may remain public:

- Source code.
- Website code.
- Documentation.
- API implementation.
- Database schema.
- Semantic retrieval implementation.
- Dockerfiles.
- Reusable Docker Compose configuration.
- Deployment examples.
- Tests.
- Example environment files.
- Brand assets, subject to applicable licensing and brand guidelines.

The following must remain private:

- Actual production environment variables.
- Database credentials.
- JWT signing secrets.
- Administrator credentials.
- SSH private keys.
- Deployment tokens.
- Cloud provider credentials.
- Production database contents.
- Database backups.
- Sensitive logs.
- Production infrastructure access credentials.

Never commit actual production secrets to Git.

Never embed secrets in frontend bundles, Docker images, documentation, screenshots, test fixtures or CI artifacts.

Even private repositories must not contain plaintext production secrets.

Use protected environment configuration or appropriate secret-management mechanisms.

Inspect Git history for accidentally exposed credentials.

If a potential secret is discovered:

- Do not reproduce its value.
- Report its location and exposure risk safely.
- Recommend appropriate credential rotation.
- Do not rewrite Git history or rotate production credentials without authorization.

Do not rely on source-code secrecy for application security.

---

## 6. Deployment architecture

IntelliFAQ follows a self-hosted distribution model.

### Our deployment A — Official public website

Contains:

- Homepage.
- Product presentation.
- Documentation.
- Installation guides.
- Deployment guides.
- Integration guides.
- Public demonstration interface.
- Community information.

Prefer inexpensive static hosting where suitable.

### Our deployment B — Complete IntelliFAQ application

Contains:

- Administration frontend.
- FastAPI backend.
- Semantic engine.
- Embedding model.
- Widget endpoints.
- Persistent MongoDB database.

MongoDB must remain private.

Necessary public application and widget endpoints must be accessible through HTTPS.

The administration interface and administrative APIs must be protected by authentication and authorization.

Our instance will eventually manage three separate projects:

1. IntelliFAQ official website.
2. Saaram.
3. ResearchCompass.

All three websites must use one IntelliFAQ installation while preserving project isolation.

This provides genuine evidence of the product philosophy.

Public demonstration traffic must be appropriately isolated and protected against abuse.

Evaluate whether a dedicated demonstration project is sufficient or whether a separate disposable demonstration instance is required.

Do not assume project isolation alone eliminates all shared-resource risks.

### Independent customer deployments

Other developers must be able to:

- Obtain IntelliFAQ from the public repository or supported distribution.
- Install it locally.
- Deploy it on their own infrastructure.
- Configure their own domain and HTTPS.
- Create their own projects.
- Store their own knowledge.
- Integrate their own websites.
- Maintain their own persistent data.
- Back up and restore their installation.
- Upgrade independently.

Their deployment must operate without contacting our public website or our demonstration server.

Do not introduce mandatory telemetry, cloud accounts or centralized runtime services.

### Future commercial model

A managed IntelliFAQ cloud service may be considered separately in the future.

It is outside the scope of the planned stable release.

Do not implement subscription billing, mandatory registration, cloud tenancy or managed hosting features under this roadmap.

---

## 7. User adoption journey

The complete adoption experience is:

```text
Discover IntelliFAQ
        ↓
Understand the product
        ↓
Try a demonstration
        ↓
Install locally for evaluation
        ↓
Deploy on accessible infrastructure
        ↓
Configure HTTPS and persistence
        ↓
Access administration dashboard
        ↓
Create project
        ↓
Create and publish FAQs
        ↓
Customize widget
        ↓
Copy integration snippet
        ↓
Integrate external website
        ↓
Verify retrieval
        ↓
Create additional projects
        ↓
Manage centrally
        ↓
Review unanswered questions
        ↓
Improve knowledge
```

Clearly distinguish installation, deployment, configuration and integration.

A localhost installation cannot serve ordinary public website visitors unless it is made appropriately accessible.

Production integration snippets must reference the correct deployed IntelliFAQ address.

Verify how the existing implementation derives its public integration URLs.

Inspect reverse proxy and forwarded-header behavior.

Do not trust arbitrary request headers when generating production URLs.

Use an appropriate validated configuration strategy.

Document both supported approaches:

1. Deploy first and configure projects directly on the deployed instance.
2. Configure locally and migrate existing data through supported backup and restoration procedures.

Do not imply that deploying a Docker image automatically transfers local database contents.

---

# PART B — PRESERVATION AND CURRENT STATE

## 8. Existing engineering foundation

IntelliFAQ already contains substantial functional engineering work.

Inspect and preserve existing capabilities, including:

- FastAPI backend.
- React/Vite frontend.
- MongoDB persistence.
- SentenceTransformers-based semantic retrieval.
- JWT authentication.
- Project isolation.
- Published-only retrieval.
- FAQ CRUD.
- Publication controls.
- Embedding persistence.
- Embedding regeneration.
- Database indexes.
- Unanswered-question grouping.
- Draft creation.
- Existing FAQ linking.
- Dismissal.
- Interrupted operation recovery.
- Widget customization.
- Live preview.
- Floating and inline integration.
- HTML and React compatibility.
- Responsive administration.
- Keyboard interactions.
- Automated tests.
- CI.
- Docker distribution.
- Staging performance verification.
- Independent installation documentation.
- Backup and restoration verification.

Verify each capability against actual repository evidence.

Do not assume historical implementation reports remain current.

Do not rewrite the backend unnecessarily.

Do not replace working technology merely for novelty.

Do not remove existing functionality to simplify visual implementation.

---

## 9. Immediate repository restrictions

Before any implementation:

1. Inspect the current main branch.
2. Inspect PR #143.
3. Inspect issues #123 and #135–#139.
4. Inspect the current Phase 9 roadmap.
5. Inspect existing CI and verification evidence.
6. Identify changes since the last recorded project state.

PR #143 must remain unmerged pending explicit review.

Preserve its existing work.

Do not discard branches or force-push history.

Issue #123 must remain open with its original independent human acceptance criteria unchanged unless genuine acceptance has been completed and explicitly authorized.

Do not claim independent human acceptance based solely on agent-generated tests or screenshots.

Do not create stable release tags.

Release publication requires separate approval.

Do not deploy publicly.

Do not purchase infrastructure.

Do not modify external project repositories.

Do not continue ordinary Phase 9 visual implementation until the relevant design direction is approved.

---

# PART C — DESIGN AND IMPLEMENTATION ROADMAP

## 10. Phase D0 — Repository, product and security audit

### Objective

Establish the verified current state of IntelliFAQ and reconcile the existing roadmap with the definitive product vision.

### Technical audit

Inspect:

- Repository architecture.
- Frontend architecture.
- Backend architecture.
- Widget architecture.
- Semantic engine.
- Database persistence.
- Authentication.
- Project isolation.
- API contracts.
- Docker distribution.
- Environment configuration.
- Integration URL generation.
- Reverse proxy compatibility.
- Production deployment documentation.
- Backup and restoration.
- Existing automated tests.
- CI workflows.
- Existing performance evidence.

### Visual audit

Capture actual browser screenshots of:

- Login.
- First-project onboarding.
- Application navigation.
- Overview.
- FAQ management.
- FAQ editor.
- Unanswered inbox.
- Integration.
- Settings.
- Widget preview.
- Floating widget.
- Inline widget.
- Relevant mobile layouts.

Where possible, compare:

- An appropriate pre-Phase-9 baseline.
- Current main.
- PR #143.

Clearly identify the commit associated with each screenshot.

Do not substitute generated mockups for actual application screenshots.

### Security audit

Inspect:

- Secret management.
- Git history exposure risks.
- Environment configuration.
- Authentication boundaries.
- Authorization boundaries.
- Project isolation.
- Public endpoint exposure.
- Database networking.
- Docker image contents.
- CI permissions.
- CI artifact exposure.
- Frontend configuration exposure.
- Dependency risks.
- Backup handling.
- Demonstration abuse risks.

Do not expose secret values in the report.

### Deployment audit

Determine:

- What is required to run locally.
- What is required to deploy publicly.
- How the public application URL is configured.
- How integration snippets are generated.
- Whether one installation can serve multiple independent websites.
- How persistence is configured.
- How local data can be migrated.
- Whether the current documentation is sufficient.
- What production safeguards are missing.
- What resource requirements have actually been measured.

### Deliverables

- Current repository state.
- Technical architecture audit.
- Actual visual audit.
- Security findings.
- Deployment readiness assessment.
- Existing work inventory.
- Product gaps.
- Roadmap reconciliation.
- Proposed milestone dependencies.
- Definitive roadmap documentation.

### Approval gate

Stop after delivering the audit.

Do not begin production visual implementation.

---

## 11. Phase D1 — Original brand exploration

### Objective

Establish a recognizable IntelliFAQ identity.

Take inspiration from:

- FastAPI for clarity and developer adoption.
- Raycast for presentation quality.
- Linear for application usability.
- Supabase for open-source communication.

Do not copy their branding.

Explore three original visual directions.

Potential conceptual starting points:

### Concept A — Semantic Signal

Represents meaning, relevance and intelligent retrieval.

### Concept B — Knowledge Flow

Represents questions becoming useful answers.

### Concept C — Knowledge Core

Represents centralized knowledge serving multiple websites.

These are exploratory concept labels, not approved product names.

For each direction, produce:

- Original logo concept.
- Standalone symbol.
- Wordmark.
- Color palette.
- Typography.
- Iconography.
- Favicon.
- Homepage hero.
- Dashboard preview.
- Floating widget preview.
- Inline widget preview.
- GitHub social preview.

Each concept must be visually distinct.

Present actual visual concepts rather than written descriptions alone.

Avoid:

- Generic AI sparkle symbols.
- Generic robot mascots.
- Generic chatbot logos.
- Excessive gradients.
- Unnecessary glass effects.
- Random decorative elements.
- Generic SaaS templates.
- Direct imitation of other products.

Evaluate each concept for:

- Recognizability.
- Relevance to IntelliFAQ.
- Simplicity.
- Small-size legibility.
- Accessibility.
- Consistency across product surfaces.
- Developer appeal.
- Long-term usability.

The existing teal palette is not automatically the final brand palette.

### Approval gate

Stop and obtain explicit approval of a visual direction.

---

## 12. Phase D2 — Final brand identity

After brand direction approval, create:

- Production-quality SVG logo.
- Horizontal logo.
- Stacked logo.
- Standalone brand mark.
- Monochrome versions.
- Light and dark background variants.
- Favicons.
- Application icon.
- GitHub social preview.
- Color system.
- Typography hierarchy.
- Icon system.
- Spacing system.
- Border and radius system.
- Elevation system.
- Motion guidelines.
- Interaction states.
- Accessibility guidelines.
- Design tokens.
- Brand usage guidelines.

Check asset and font licensing.

Prefer locally bundled assets where appropriate.

Independent installations must not require external font or asset services.

Ensure the logo remains recognizable at small sizes.

### Approval gate

Obtain approval of the final brand system.

---

## 13. Phase D3 — Public website design

### Objective

Create a distinctive public website with FastAPI-level product clarity and premium presentation quality.

### Navigation

Provide clear access to:

- Product.
- Documentation.
- Live demo.
- Get started.
- GitHub.

### Homepage structure

1. Navigation.
2. Product introduction.
3. Primary call to action.
4. Signature semantic demonstration.
5. Product differentiation.
6. How it works.
7. Application showcase.
8. Integration examples.
9. Self-hosting and data ownership.
10. Installation.
11. Production deployment.
12. Open-source community.
13. Footer.

### Signature demonstration

Show how differently worded questions can retrieve the same relevant published FAQ.

Demonstrate the unmatched-question workflow.

Clearly distinguish illustrative examples from actual semantic retrieval.

Do not fabricate performance claims, customer logos, testimonials or usage statistics.

### Required design outputs

- Complete desktop homepage.
- Complete mobile homepage.
- Navigation.
- Footer.
- Demo interface.
- Documentation layout.
- Installation page.
- Deployment page.
- Loading states.
- Error states.
- Responsive behavior.
- Motion guidelines.

The website must clearly communicate the difference between local installation and production deployment.

### Approval gate

Obtain approval before production website implementation.

---

## 14. Phase D4 — Administration application design

### Objective

Create a distinctive, cohesive and productive administration workspace.

Required screens:

1. Login.
2. First-project onboarding.
3. Application shell.
4. Project selection.
5. Overview.
6. FAQ management.
7. FAQ creation.
8. FAQ editing.
9. Unanswered-question inbox.
10. Draft creation from unanswered questions.
11. Existing FAQ linking.
12. Integration.
13. Settings.
14. Live widget preview.
15. Account and logout interactions.

Required states:

- Empty.
- Loading.
- Success.
- Error.
- Pending.
- Disabled.
- Keyboard focus.
- Unsaved changes.
- Session expiration.
- Long content.
- Mobile navigation.
- Destructive confirmation.

Design requirements:

- Clear information hierarchy.
- Efficient administration.
- Readable typography.
- Consistent spacing.
- Meaningful feedback.
- Accessible controls.
- Clear project context.
- Responsive behavior.
- Predictable navigation.

Do not add unnecessary charts or decorative statistics.

Do not simply recolor the current interface.

Explore appropriate table, card, split-pane and editor layouts.

Preserve existing workflows unless an explicitly approved usability improvement requires a change.

Produce high-fidelity desktop and mobile references.

### Approval gate

Obtain explicit approval of the application designs.

---

## 15. Phase D5 — Embedded widget design

### Floating widget

Design:

- Closed launcher.
- Open panel.
- Welcome state.
- Suggested questions.
- Question input.
- Searching state.
- Matched answer.
- Unmatched question.
- Error and retry.
- Mobile layout.
- Keyboard interactions.

### Inline widget

Design:

- Narrow container.
- Standard container.
- Wide container.
- Long answer.
- Loading.
- Unmatched question.
- Error.
- Responsive behavior.

Preserve existing customization options.

Maintain iframe isolation and supported integration contracts.

Avoid unnecessary runtime dependencies, excessive animation and large asset downloads.

The default widget must be recognizable while fitting external websites naturally.

### Approval gate

Obtain approval of both widget designs.

---

## 16. Phase D6 — Documentation design and developer experience

Create a documentation experience that supports the complete adoption journey.

Required chapters:

- Introduction.
- Product concepts.
- Architecture.
- Quick start.
- Local installation.
- Production deployment.
- Docker configuration.
- Environment variables.
- Public URL configuration.
- Domain and HTTPS setup.
- Persistent storage.
- First project.
- FAQ management.
- Publication workflow.
- Unanswered-question workflow.
- HTML integration.
- React integration.
- Floating widget.
- Inline widget.
- Customization.
- API reference.
- Authentication.
- Security.
- Project isolation.
- Backup.
- Restoration.
- Migration.
- Upgrades.
- Troubleshooting.
- Contributing.
- Changelog.

Validate all commands and examples.

Do not invent package installation methods, one-click deployment support or integration APIs.

Make documentation clear enough for a developer unfamiliar with IntelliFAQ to complete an independent deployment.

---

## 17. Phase D7 — Production implementation

Implement approved designs through focused pull requests.

Suggested sequence:

### I1 — Brand assets and design tokens

Introduce approved production assets and shared design foundations.

### I2 — Shared UI components

Implement consistent buttons, inputs, navigation, dialogs, feedback and interaction states.

### I3 — Login and onboarding

Implement approved authentication and first-project experiences.

### I4 — Application shell and overview

Implement approved navigation, project context and dashboard layout.

### I5 — FAQ management and editor

Implement approved knowledge management workflows.

### I6 — Unanswered-question inbox

Implement approved review and resolution workflows.

### I7 — Integration and settings

Implement approved developer integration and customization interfaces.

### I8 — Floating and inline widgets

Implement approved visitor experiences.

### I9 — Public website

Implement the independently deployable official website.

### I10 — Documentation website

Implement the approved documentation structure and presentation.

### I11 — GitHub presentation

Update repository branding, README and contribution experience.

### I12 — Cross-surface consistency

Verify the complete visual and functional product ecosystem.

For each implementation PR, provide:

- Approved design reference.
- Actual before screenshots.
- Actual after screenshots.
- Desktop evidence.
- Mobile evidence.
- Functional verification.
- Accessibility verification.
- Automated test results.
- CI results.
- Changed files.
- Commit identifiers.
- Known limitations.
- Deviations from approved designs.

Do not merge automatically.

Passing CI is necessary but not sufficient for visual approval.

---

# PART D — SECURITY, DISTRIBUTION AND DEPLOYMENT

## 18. Phase D8 — Production readiness

Verify the complete application distribution.

### Distribution

- Reproducible Docker image.
- Supported architecture.
- Model availability.
- Documented configuration.
- Persistent storage.
- Clean installation.
- Independent operation.
- Upgrade compatibility.

### Production networking

- Correct public base URL.
- HTTPS.
- Reverse proxy compatibility.
- Trusted proxy configuration.
- Appropriate public endpoints.
- Private database networking.
- Correct integration URLs.
- Browser security compatibility.
- Appropriate CORS and embedding behavior.

### Security

- Authentication.
- Authorization.
- Project isolation.
- Published-only retrieval.
- Secure secret management.
- Secure administrator initialization.
- Appropriate public endpoint rate limiting.
- Abuse protection.
- Safe logging.
- Input validation.
- Dependency review.
- Restricted deployment credentials.
- Backup protection.

### Operations

- Restart behavior.
- Backup.
- Restoration.
- Data migration.
- Health checks.
- Resource requirements.
- Error recovery.
- Operational documentation.

### Performance

Measure realistic:

- CPU usage.
- Memory usage.
- Storage requirements.
- Startup time.
- Model initialization time.
- Retrieval latency.
- Concurrent request behavior.
- Widget asset size.
- Frontend build size.

Distinguish measured results from estimates.

Prepare a hosting options comparison covering:

- Static website hosting.
- Linux VPS hosting.
- Suitable container platforms.
- Persistent database options.
- HTTPS and domain configuration.
- Expected operational costs.

Do not claim a free hosting tier is sufficient without supporting evidence.

Do not purchase infrastructure.

### Approval gate

Obtain explicit approval of production architecture, hosting provider and budget.

---

## 19. Phase D9 — Real-world deployment

After explicit infrastructure authorization, deploy the official website and our IntelliFAQ instance.

### Official website deployment

Verify:

- Homepage.
- Documentation.
- Navigation.
- Responsive behavior.
- Metadata.
- Public demonstration.
- Installation instructions.
- Deployment instructions.

### IntelliFAQ application deployment

Verify:

- HTTPS.
- Administrator authentication.
- Private MongoDB networking.
- Persistent storage.
- Correct public URL.
- Public widget endpoints.
- Semantic retrieval.
- Health and recovery behavior.

### Real-world project integrations

Create separate projects for:

1. IntelliFAQ official website.
2. Saaram.
3. ResearchCompass.

Prepare appropriate published FAQs for each project.

Configure project-specific widget settings.

Integrate each website using actual supported production snippets.

Obtain separate authorization before modifying Saaram or ResearchCompass repositories.

Demonstrate:

- One installation serving multiple websites.
- Project-specific semantic retrieval.
- Independent integration.
- Centralized management.
- FAQ updates without redeploying integrated websites.
- Unanswered-question collection.
- Project isolation.
- Persistence.
- Backup and restoration.

Protect public demonstration access against abuse.

Do not expose unrestricted administrator access.

Do not permit public demonstration activity to compromise production project data or availability.

---

## 20. Phase D10 — Open-source presentation

Finalize:

- Approved repository logo.
- Product positioning.
- Concise README.
- Actual application screenshots.
- Architecture diagram.
- Verified quick start.
- Installation links.
- Deployment links.
- Documentation links.
- Contribution guidelines.
- Development setup.
- Issue templates.
- Pull request template.
- MIT license.
- Changelog.
- GitHub social preview.
- Brand usage guidelines.
- Known limitations.
- Security reporting instructions.

Make the repository approachable for first-time users and contributors.

Do not advertise incomplete features as released functionality.

---

# PART E — ACCEPTANCE AND RELEASE

## 21. Phase D11 — Complete product verification

Perform end-to-end verification across the complete ecosystem.

Verify:

- Public website.
- Documentation.
- Local installation.
- Independent production deployment.
- Authentication.
- Project creation.
- FAQ creation and editing.
- Publication.
- Published-only retrieval.
- Semantic matching.
- Unanswered-question grouping.
- Draft creation and recovery.
- Existing FAQ linking.
- Widget customization.
- HTML integration.
- React integration.
- Floating widget.
- Inline widget.
- Multi-project isolation.
- Mobile responsiveness.
- Accessibility.
- Performance.
- Secret management.
- Database isolation.
- Persistence.
- Backup.
- Restoration.
- Migration.
- Independent operation.

Issue #123 must retain its original independent human acceptance criteria.

Agent-generated evidence cannot replace genuine independent human acceptance.

Document failures, limitations and unresolved risks.

---

## 22. Phase D12 — stable release readiness

Prepare a final release-readiness report.

Required release gates:

- Approved brand identity.
- Approved public website.
- Approved administration application.
- Approved widgets.
- Verified documentation.
- Verified distribution.
- Verified production deployment.
- Genuine multi-project demonstration.
- Passing automated tests.
- Passing CI.
- Security verification.
- Accessibility verification.
- Performance verification.
- Independent installation verification.
- Independent human acceptance.
- Documented known limitations.
- Verified release artifacts.
- Approved release notes.

Publication of a future stable release requires explicit approval.

Do not create release tags before authorization.

Obtain explicit final release approval.

---

# PART F — EXECUTION RULES

## 23. Design-first working methodology

For every milestone:

1. Inspect the actual implementation.
2. Define the intended outcome.
3. Identify affected user experiences.
4. Establish design references where applicable.
5. Obtain required approval.
6. Implement only the approved scope.
7. Verify existing functionality.
8. Capture actual evidence.
9. Open a focused pull request.
10. Report limitations and deviations.
11. Wait for merge authorization.
12. Continue from verified updated main.

Do not optimize for the number of issues closed or pull requests merged.

Optimize for:

- Product quality.
- Visual identity.
- Usability.
- Developer experience.
- Security.
- Independent deployment.
- Maintainability.
- Evidence-backed completeness.

Never claim work has been completed without corresponding implementation and verification evidence.

Never conceal unavailable tools, incomplete testing or unverified assumptions.

---

## 24. Pull request review requirements

Every pull request must report:

- Objective.
- Scope.
- Base commit.
- Head commit.
- Changed files.
- Relevant issue.
- Implementation summary.
- Tests performed.
- CI status.
- Actual visual evidence where applicable.
- Security implications.
- Compatibility implications.
- Known limitations.
- Remaining acceptance criteria.

Before merging an approved PR:

- Verify the approved head commit remains unchanged.
- Verify relevant CI checks remain successful.
- Verify mergeability.
- Verify the reviewed scope remains unchanged.
- Verify protected acceptance criteria remain unchanged.

Stop and report any discrepancy.

---

## 25. Approval boundaries

The following require explicit approval:

- Final logo.
- Final brand palette.
- Final typography.
- Public website design.
- Administration design.
- Widget design.
- Major architecture changes.
- Repository restructuring.
- New external services.
- Paid infrastructure.
- Production deployment.
- External project modifications.
- Public release.
- Stable version tags.
- Changes to independent human acceptance criteria.

Do not interpret approval of one milestone as approval of all subsequent milestones.

---

# PART G — IMMEDIATE EXECUTION

## 26. Current authorization

Begin with Phase D0 only.

You are authorized to:

- Inspect the repository.
- Inspect GitHub issues and pull requests.
- Inspect existing branches and commits.
- Review architecture.
- Review existing documentation.
- Run the application in an appropriate development environment.
- Run existing tests.
- Capture actual browser screenshots.
- Inspect integration URL generation.
- Audit deployment readiness.
- Audit security boundaries.
- Inspect Git history for potential secret exposure.
- Prepare definitive roadmap documentation.
- Reconcile existing roadmap milestones.
- Identify product and design gaps.

Create a dedicated roadmap document in an appropriate existing documentation location.

Use a focused documentation branch and pull request if repository access permits.

Do not merge automatically.

Do not:

- Begin production visual changes.
- Merge PR #143.
- Close issue #123.
- Modify issue #123 acceptance criteria.
- Discard existing work.
- Restructure the repository without approval.
- Create paid infrastructure.
- Deploy publicly.
- Modify Saaram or ResearchCompass.
- Publish a stable release.
- Create stable release tags.

---

## 27. Required first execution report

Return the following report after completing Phase D0.

### A. Verified repository state

- Current main commit.
- PR #143 status.
- PR #143 head commit.
- Current Phase 9 issues.
- Issue #123 status.
- Existing roadmap location.
- Discrepancies from historical project state.

### B. Current product architecture

- Repository structure.
- Backend architecture.
- Frontend architecture.
- Widget architecture.
- Semantic engine.
- Database architecture.
- Distribution architecture.
- Deployment architecture.

### C. Actual visual audit

- Actual screenshots.
- Commit associated with each screenshot.
- Desktop and mobile evidence.
- Baseline comparisons.
- Existing strengths.
- Current visual weaknesses.
- Unavailable evidence.

### D. Security audit

- Public and private boundaries.
- Secret management.
- Git history exposure findings.
- Authentication and authorization.
- Project isolation.
- Public endpoint risks.
- Database networking.
- CI and artifact exposure.
- Backup security.
- Dependency risks.
- Required remediation.

Do not include secret values.

### E. Deployment readiness audit

- Supported installation path.
- Supported production deployment path.
- Public URL generation.
- Multi-project integration.
- Persistent storage.
- Migration.
- Backup and restoration.
- HTTPS readiness.
- Resource requirements.
- Remaining deployment gaps.

### F. Roadmap reconciliation

- Completed work.
- Partially completed work.
- Work to preserve.
- Work requiring redesign.
- Existing issue reconciliation.
- Proposed milestone dependencies.
- Approval gates.
- Release blockers.

### G. Roadmap documentation

- Document location.
- Branch.
- Commit.
- Pull request, if created.
- Changed files.

### H. Next milestone

Explain how Phase D1 will produce three original IntelliFAQ visual directions.

Identify required design tools and deliverables.

Do not claim that visual concepts have been created unless they actually exist.

### I. Blockers and limitations

Report:

- Missing access.
- Unavailable tools.
- Incomplete verification.
- Unresolved architectural decisions.
- Security risks.
- Unverified assumptions.
- Decisions requiring user approval.

Stop after delivering this report.

Wait for explicit authorization before proceeding to Phase D1.

---

# FINAL PRODUCT STANDARD

IntelliFAQ must become a complete, distinctive, secure and independently deployable open-source product.

The official website must help developers discover and understand it.

The documentation must help developers install and deploy it.

The administration application must help developers manage their knowledge efficiently.

The widgets must help visitors retrieve relevant answers.

Our own deployment must demonstrate the product through genuine integrations with multiple independent websites.

The public repository must enable others to build and operate their own installations without exposing our production infrastructure or data.

Every implementation decision must contribute to the core philosophy:

**Install once. Integrate anywhere. Manage centrally. Own your data.**
