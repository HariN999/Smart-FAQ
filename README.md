# IntelliFAQ

**Intelligent FAQs. Your answers. Your data.**

IntelliFAQ is a free, MIT-licensed, open-source, self-hosted FAQ platform that answers visitor questions using local semantic search and administrator-approved answers.

Install once, manage multiple isolated websites from one dashboard, and embed floating or inline widgets anywhere.

No subscriptions. No telemetry. No mandatory cloud services. No paid AI APIs.

## Release Availability

> **Preview status:** The first official Docker release (`v1.0.0`) is being prepared. Public GHCR images (`ghcr.io/harin999/intellifaq`) and downloadable GitHub Release assets are **not published yet** (pending final release publication). Until then, use the [local preview installation guide](docs/distribution-lifecycle.md) or [operator guide](docs/operations.md).

## Features

- **Semantic search, approved answers only** — Runs `all-MiniLM-L6-v2` locally on CPU and returns only administrator-published FAQs.
- **Multi-project isolation** — Serve separate websites from one installation with strict project boundaries.
- **Draft & publish workflow** — Author privately, preview with Test Your FAQs, and publish when ready.
- **Unanswered-question inbox** — Group repeated unmatched queries to draft, link, or dismiss systematically.
- **Embeddable widgets** — Stable floating (`<script>`) and inline (`<iframe>`) snippets plus standalone search URLs for HTML, React, and Next.js.
- **Privacy & data ownership** — Self-hosted MongoDB 8.0, PBKDF2 admin auth, JWT sessions, checksummed backups, and optional privacy-preserving update checks (no FAQ content, credentials, project IDs, or telemetry sent).

## Quick Start (Official Docker Release — Pending Publication)

When `v1.0.0` is published, official release users will need only Docker Engine with Compose 2.30+ (no Git clone, Python, Node.js, OpenSSL, or `gh` required):

```bash
mkdir intellifaq && cd intellifaq
curl -fLO https://github.com/HariN999/IntelliFAQ/releases/download/v1.0.0/compose.yaml
docker compose run --rm setup
docker compose up -d --wait
```

Then open `http://localhost:8080/admin/`, sign in with the credentials you created during setup, create your first project, and publish your FAQs.

> Until `v1.0.0` is published and anonymous pulls are verified, follow the [local candidate installation guide](docs/distribution-lifecycle.md#first-time-installation-local-candidate-image). Maintainer publishing instructions live in [docs/release-publishing.md](docs/release-publishing.md).

## Integration

**Floating widget** — paste once before `</body>`:

```html
<script async src="https://faq.example.org/widget/loader.js?v=2" data-project-id="YOUR_PROJECT_ID"></script>
```

**Inline embed** — paste where search should appear:

```html
<iframe src="https://faq.example.org/widget/?project_id=YOUR_PROJECT_ID" title="Website FAQ" width="100%" height="340" loading="lazy" style="border:0;"></iframe>
```

**Standalone search URL:** `https://faq.example.org/widget/?project_id=YOUR_PROJECT_ID`

Localhost URLs work only on the machine running IntelliFAQ—configure a public HTTPS origin (`INTELLIFAQ_PUBLIC_WIDGET_ORIGIN`) before embedding on live websites. Routine FAQ and appearance updates apply centrally without changing snippets.

## Documentation

- [Official website & documentation](website/docs/index.html)
- [Docker installation & maintenance lifecycle](docs/distribution-lifecycle.md)
- [Version metadata & software update checks](docs/updates.md)
- [Administrator credential recovery](docs/admin-recovery.md)
- [Detailed operator guide (source & advanced deployments)](docs/operations.md)
- [Independent human acceptance checklist](docs/independent-acceptance.md)
- [Backend development](backend/README.md) · [Frontend development](frontend/intellifaq-frontend/README.md)

Interactive API documentation is available at `/docs` on every running instance.

## Built With

[FastAPI](https://fastapi.tiangolo.com/) · [React](https://react.dev/) · [MongoDB 8.0](https://www.mongodb.com/) · [Sentence Transformers](https://sbert.net/) · [Docker](https://www.docker.com/)

## Contributing & License

Issues and pull requests are welcome at [HariN999/IntelliFAQ](https://github.com/HariN999/IntelliFAQ/issues). IntelliFAQ is free forever and licensed under the [MIT License](LICENSE).
