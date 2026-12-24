# IntelliFAQ visual foundations (Phase 9, #132)

The light-first administration and standalone app share `src/index.css`.
The embedded widget has its own styles and project-owned accent value; it does
not inherit these tokens. The former provisional conversation/answer mark
(`public/intellifaq-mark.svg`) was removed in favor of text-only IntelliFAQ
branding.

- Primary `#0F766E` with white text (5.47:1); hover `#115E59` (7.58:1).
- Canvas `#F8FAFC`, white surfaces, ink `#172033`, secondary `#475569`.
  Decorative divider `#CBD5E1`; use `#64748B` for meaningful control borders
  (4.76:1 against white). Focus uses the teal 3px outline with an offset.
- Semantic colors are reserved for labeled states: success `#166534`,
  warning `#92400E`, danger `#B91C1C`. Disabled controls are still readable.
- Use the local system sans-serif stack for UI and local monospace for code;
  do not add a remote font import. Tokens live in `:root`, not in inline styles.
- Spacing follows 4/8/12/16/24/32/48px, 8px controls, 12px cards.
  Native and primary/secondary/destructive buttons have a 44px minimum
  height; actions wrap without clipping at narrow widths.
- Use persistent labels (not placeholder-only instructions), keyboard-visible
  focus, visible state text, alert/status semantics, and reduced-motion
  preferences. Do not replace native selects or form controls unnecessarily.

This is a foundation for incremental review; it does not rework navigation,
editor workflows, request/error contracts, or widget appearance. Public lookup
metadata and visitor request feedback are deferred to #133. The admin mark
and favicon are provisional pending independent visual review.

## Review evidence

The repository-checks frontend job builds the PR's base and candidate using
the same dependencies and serves both through loopback. The browser test
loads the actual compiled assets with the same deterministic fixture project,
FAQs and settings (no real credentials or database); it records before/after
sign-in, overview and FAQ screenshots at 320, 375, 768 and 1280 CSS pixels.
Legacy external requests are blocked for baseline screenshots (font fallback
is expected). The candidate test rejects external requests, checks computed
contrast/focus/control bounds and keyboard access, and exercises expiry
guidance with mock authentication. The separate existing backend CI browser
suite verifies real disposable-database authentication, onboarding and embeds.
No independent human acceptance or full accessibility conformance is implied.

### Stage 6 widget accessibility and route notes (#137, #138)

- **Intentional routes:** `/` and `/index.html` redirect `302` to `/admin/`; unauthenticated project-scoped visitor search lives at `/widget/?project_id=<PROJECT_ID>`.
- **Accent-independent focus ring:** `backend/static/widget/tokens.css` defines `--faq-focus: #16181a` (`17.8:1` against `#ffffff`). `widget.css` and `loader.css` use `--faq-focus` (plus a `--faq-surface` inner halo on the floating launcher `#open:focus-visible`) so focus indicators remain clearly visible across pale/dark accents (`#ffffff`, `#000000`, `#fff1aa`, `#1a4d52`, `#0f766e`) and both light and dark host backgrounds.
- **Suggestion chip target size:** `#suggestions button` in `backend/static/widget/widget.css` enforces `min-height: 44px` (`inline-flex`, `align-items: center`, `overflow-wrap: anywhere`).
- **Reproducible automated check:** `backend/tests/widget_accessibility.cjs` (wired into `.github/workflows/ci.yml` `frontend` job) verifies focus contrast (`>= 3:1`), button text contrast (`>= 4.5:1`), `>= 44px` chip targets, `0 px` horizontal overflow, zero clipping, and reduced motion at `320×640`, `640×450`, and `1280×900` (`zoom: 2`). Remaining views (login, first use, overview, FAQ form/list/filter/error, inbox, integration, settings/preview, HTML/React embeds) are covered by `visual_foundations.cjs`, `dashboard_shell.cjs`, `faq_inbox_review.cjs`, `widget_preview.cjs`, `widget_browser.cjs`, `dynamic_integration_acceptance.cjs`, `test_html_browser.cjs`, `test_react_browser.cjs`, and `test_publication_browser.cjs`. Automated checks do not substitute for full WCAG certification or human screen-reader testing.
