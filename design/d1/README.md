# Smart-FAQ — D1 brand exploration (design-only branch)

**Review status:** three candidate directions; none is approved as final branding. This branch is intentionally unmerged, not deployed, and contains only design exploration files under `design/d1/`. No application, workflow, distribution packaging, infrastructure or protected issue changes. Base: `051e24c8c4f998d9cfd39f36d6379da1cc88c4f2` (approved PR #144 merge).

## Review locally

Download this folder or the branch ZIP and open `index.html` in a browser. Each of the three independent HTML files is an offline, responsive, **non-functional design prototype** with its own inline CSS, embedded SVG marks and native-width homepage, administrator Overview, closed/open floating widget, inline widget, documentation example, favicon and repository/social treatment. SVG symbol, horizontal wordmark, monochrome versions are independently editable. The wordmarks use a system font, not outlined final artwork. The favicon preview uses literal CSS widths of 16, 24, 32 px; no pixel-perfect trademark or legibility claim.

The comparison is fair: identical fictional Smart-FAQ Website project, Saaram and ResearchCompass choices, 36 total FAQs, 28 published, 8 drafts, 5 unanswered groups, representative question and same stored answer. No API calls or credential collection. The project selector is a visual-only sample, and the displayed code is escaped text, not loaded script. The placeholder domain `faq.example.org` and project identifier are illustrative. Do not copy them into production. Other links anchor preview sections or the public GitHub repository. No external font, CDNs, analytics, live retrieval or external infrastructure.

## Concepts

| Direction | Identity | Homepage | Dashboard | Widget |
|---|---|---|---|---|
| A — Semantic Signal | Cobalt stepped nodes; precise technical identity | White/cool split layout with semantic-match diagram | Navy side rail, compact cool metric grid | Crisp blue and white, 8px radius |
| B — Knowledge Flow | Evergreen/terracotta folded ribbon; question-to-answer flow | Warm editorial Georgia display, layered question/answer cards | Horizontal section rail and light cream workspace | Friendly rounded evergreen, restrained copper answer accents |
| C — Knowledge Core | Graphite brackets around amber core; central independence | Dark architecture diagram mapping three projects to one installation | Graphite rail and off-white modular work surface | Dark header, light panel, amber actions with dark text |

Use system sans/mono for app and docs; B uses system Georgia/serif for display typography only. Measured token pairs (WCAG contrast formula): white on A cobalt 6.28:1, A navy on mist 14.64:1; white on B evergreen 6.42:1, B dark pine on cream 12.26:1, B copper on white 5.09:1; C amber on graphite 10.01:1, C graphite on off-white 15.29:1. White on C amber fails (1.63:1), so use graphite. These are token-level checks, not accessibility certification or real keyboard/screen-reader acceptance.

All generated boards are separate proposal illustrations, NOT screenshots of the existing product. These HTML/SVG previews provide controlled, deterministic equivalents, preserve the original direction A mark rather than a later inconsistent generated detail, avoid invented code syntax (the existing /widget/loader.js?v=2 contract is represented as escaped illustrative text), and retain the established four metrics. Real implementation, accessibility verification, logo distinctiveness/trademark review, small-size artwork refinement and responsive widget behavior are future approval gates.

## D0 decision record — binding planning constraints (not D1 implementation)

- Preserve the historical published `v1.0.0` release and tag at `8f0e449ead4899e2c3f11ea6a05efc44a347f3c4`. Call the planned product milestone **next stable release** until versioning is approved. Evaluate SemVer and compatibility; Smart-FAQ 2.0 may be considered but is not approved. Do not reuse, delete or overwrite the existing tag.
- Before production deployment, users must obtain embed snippets using the validated **public** Smart-FAQ URL, without manually replacing protected administrator hosts. Preserve split-host HTTPS and security. No URL correction during D1.
- Investigate the observed 93–95% sustained HTTP 429 rejection rate on a representative target environment; successful throttling is not evidence of sufficient capacity. Do not weaken abuse protection for benchmark results.
- Future official installation: separate projects for the Smart-FAQ website, Saaram and ResearchCompass. Assess a disposable separate demo instance if unrestricted playground or admin-demo access is introduced; no additional provisioning during D1.
- One public repository initially, with independently built official site and complete self-hosted application. Public source/docs and reusable config may coexist; production credentials, databases, backups and sensitive operational configuration stay private.
- Issue #123 remains open with unchanged independent human acceptance. PR #143 remains open/unmerged. No final brand, D2, public infrastructure, publication, stable release or tag creation authorized.

See the merged definitive roadmap and D0 audit in `docs/`. The historical roadmap itself has not been modified by this design branch; these refinements are recorded here for the next authorized documentation reconciliation.
