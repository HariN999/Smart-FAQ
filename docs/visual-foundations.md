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
