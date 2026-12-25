# Version Metadata & Software Update Checks

IntelliFAQ provides optional, privacy-preserving update discovery against public GitHub Releases for `HariN999/IntelliFAQ`. All updates remain manually controlled by the installation owner—IntelliFAQ never modifies its own container or connects to the Docker socket.

## Authoritative Version Source

- Repository root [`VERSION`](../VERSION) holds the single default version string (`0.0.0-dev` on development checkouts).
- Release Docker builds (to be wired in PR 3) pass build arguments into [`Dockerfile`](../Dockerfile):
  - `INTELLIFAQ_VERSION` (for example `1.0.0`)
  - `INTELLIFAQ_COMMIT` (optional Git SHA)
  - `INTELLIFAQ_BUILD_TYPE` (optional override; inferred automatically as `release` only for strict stable `MAJOR.MINOR.PATCH` versions above `0.0.0`, otherwise `development`)
- During Docker build, those values are written to `/app/build_info.json`. Outside Docker, [`backend/version.py`](../backend/version.py) reads `VERSION`.
- Development builds are always distinguished from official stable releases and never falsely report `v1.0.0`.
- The FastAPI OpenAPI document (`version` field) and administrator endpoints consume the same metadata.

## Update Discovery & Privacy

- Only authenticated administrator endpoints (`/admin/system/updates*`) trigger or expose update state. Public FAQ routes, embedded widgets, the sign-in screen, and the marketing website never perform update checks or show update notifications.
- Outbound requests go solely to `https://api.github.com/repos/HariN999/IntelliFAQ/releases?per_page=30` with a 5-second timeout, a 512 KB response limit, and redirects disabled.
- Only `Accept: application/vnd.github+json` and `User-Agent: IntelliFAQ-Update-Check` headers are sent. No FAQ content, administrator credentials, project IDs, installation IDs, or usage metrics are transmitted. When a check runs, GitHub receives ordinary network metadata (such as the server's IP address).
- Results and preferences are persisted at installation level in MongoDB (`system_settings`, `_id: "update_checks"`):
  - Default interval: **24 hours** (cached in MongoDB).
  - Automatic checks: **enabled by default**; disabling prevents all automatic outbound requests.
  - Manual checks: available anytime in **Settings → Software updates** (subject to single-flight locking and GitHub rate-limit backoff).
  - Failure handling: offline networks, DNS failures, timeouts, malformed responses, and HTTP `403`/`429` rate limits never interrupt startup, authentication, or visitor search.

## Eligibility & Notification Policy

Only published, non-draft, non-prerelease GitHub Releases with strict semantic version tags (`vMAJOR.MINOR.PATCH` or `MAJOR.MINOR.PATCH`) are eligible. Commits, branches, PRs, dev images, untagged releases, alphas, betas, release candidates, and older/equal versions never trigger notifications. Multi-digit components (for example `v1.10.0` vs `v1.9.0`) compare numerically.

| Scenario | Dashboard banner | Settings → Software updates |
| --- | --- | --- |
| Up to date / unknown / offline / error / disabled | None | Shows current status and installed version |
| Routine patch (`1.0.0` → `1.0.1`) | None | Shown as optional patch update |
| Minor (`1.0.0` → `1.1.0`) | Compact dismissible banner | Shown with release notes & update link |
| Major (`1.0.0` → `2.0.0`) | Dismissible warning banner recommending compatibility & migration review | Shown with release notes & update link |
| Explicit `important` or `security` release | Prominent non-blocking banner recommending update | Shown with explicit release link |

When multiple newer eligible releases exist, an explicit `important` or `security` release is surfaced even if a later routine release has also been published. Dismissing a banner records the specific available version and hides only that version; a newer eligible release triggers a new notification, and upgrading removes the banner automatically.

## Maintainer Instructions: Marking Important or Security Releases

IntelliFAQ never guesses urgency from patch numbers or release-note wording. To mark a published GitHub Release as `security` or `important`, include a single HTML comment containing valid JSON in the GitHub Release body:

```markdown
<!-- intellifaq-update: {"severity": "security"} -->
```

or:

```markdown
<!-- intellifaq-update: {"severity": "important"} -->
```

Malformed JSON, unknown keys/values, and normal prose are ignored and treated as routine releases.
