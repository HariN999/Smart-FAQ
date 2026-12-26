# IntelliFAQ

**Intelligent FAQs. Your answers. Your data.**

IntelliFAQ is a free, MIT-licensed, open-source, self-hosted FAQ platform that answers visitor questions using local semantic search and administrator-approved answers.

Install once, manage multiple isolated websites from one dashboard, and embed floating or inline widgets anywhere.

No subscriptions. No telemetry. No mandatory cloud services. No paid AI APIs.

## Release Availability

> **Preview status:** Release candidate [`v1.0.0-rc.1`](https://github.com/HariN999/IntelliFAQ/releases/tag/v1.0.0-rc.1) is published as a prerelease (`ghcr.io/harin999/intellifaq:1.0.0-rc.1`) and has been end-to-end tested on Windows AMD64 (Docker Desktop). The stable **`v1.0.0`** release is **not published yet** pending independent Linux AMD64 acceptance ([issue #123](https://github.com/HariN999/IntelliFAQ/issues/123)).

## Features

- **Semantic search, approved answers only** — Runs `all-MiniLM-L6-v2` locally on CPU and returns only administrator-published FAQs.
- **Multi-project isolation** — Serve separate websites from one installation with strict project boundaries.
- **Draft & publish workflow** — Author privately, preview with Test Your FAQs, and publish when ready.
- **Unanswered-question inbox** — Group repeated unmatched queries to draft, link, or dismiss systematically.
- **Embeddable widgets** — Stable floating (`<script>`) and inline (`<iframe>`) snippets plus standalone search URLs for HTML, React, and Next.js.
- **Privacy & data ownership** — Self-hosted MongoDB 8.0, PBKDF2 admin auth, JWT sessions, checksummed backups, and optional privacy-preserving update checks (no FAQ content, credentials, project IDs, or telemetry sent).

## Quick Start

Install using only Docker Engine / Docker Desktop (Linux containers, Compose 2.30+)—no Git clone, Python, Node.js, OpenSSL, or `gh` required. Substitute the release tag you are installing (for example `v1.0.0-rc.1` for the current prerelease, or `v1.0.0` once published).

### Linux AMD64 (Bash)

```bash
mkdir intellifaq && cd intellifaq
curl -fLO https://github.com/HariN999/IntelliFAQ/releases/download/v1.0.0-rc.1/compose.yaml
docker compose run --rm setup
docker compose up -d --wait
```

### Windows (PowerShell)

1. Install Docker Desktop and switch it to **Linux containers** mode.
2. Confirm Docker is running: `docker version` and `docker compose version`.
3. Download the release `compose.yaml`, run interactive setup, and start IntelliFAQ:

```powershell
mkdir intellifaq
cd intellifaq
Invoke-WebRequest -Uri "https://github.com/HariN999/IntelliFAQ/releases/download/v1.0.0-rc.1/compose.yaml" -OutFile "compose.yaml"
docker compose run --rm setup
docker compose up -d --wait
```

During `docker compose run --rm setup`, you will be prompted separately for:

- **Admin username** (press Enter for `admin`, or type a username—do **not** paste shell commands into this prompt).
- **New admin password** (**minimum 12 characters**; typing is hidden, so no characters appear on screen).
- **Confirm password** (re-type the exact same password).

The application is ready only after `docker compose up -d --wait` finishes with both `app` and `mongo` healthy—not immediately after `setup`.

Open **`http://localhost:8080/`** (which redirects to **`/admin/`**), sign in, create your first project, and publish your first FAQ. For remote deployments, open your server's actual **HTTPS** address instead of `localhost`.

## Everyday Docker Lifecycle

Run these commands from inside your `intellifaq` installation directory:

```bash
docker compose up -d --wait      # Start IntelliFAQ in the background
docker compose stop              # Stop services (preserves DB and credentials)
docker compose restart           # Restart running services
docker compose ps                # Check container status and health
docker compose logs -f app       # Follow application logs (Ctrl+C to exit)
docker compose down              # Remove containers/networks (keeps DB volume)
```

- Closing PowerShell or your terminal does **not** stop containers started with `-d`.
- Docker's restart policy (`unless-stopped`) may restart services automatically when Docker Desktop or the host reboots.
- **Do not run `docker compose down -v` for normal shutdown.** The `-v` flag permanently deletes the named MongoDB volume.

## Persistent Data & Backups

- **MongoDB database:** stored in a named persistent Docker volume (`<compose-project>_mongo-data`).
- **Private credentials:** stored in bind-mounted files under `./config/` (`config/admin/admin.env`, `config/mongo/mongo.env`).
- **Installation identity:** stored in `.env` and `config/install-id`.
- **Backups are manual** (there is no automatic cloud backup). Database archives do **not** include credentials.

> **Data-loss warning:** Removing the Docker volume or losing server storage permanently deletes your FAQs and projects unless you have a verified backup. Keep `compose.yaml`, `.env`, `config/`, and `backups/` together when moving an installation.

```bash
docker compose stop app
docker compose run --rm maintenance backup
docker compose start app
```

See the [backup & restoration guide](docs/distribution-lifecycle.md#backup-and-restore) for checksum verification, testing restores in an isolated second installation (e.g. port `8081`), and full disaster recovery.

## Integration

Both supported embed modes serve published, administrator-approved answers with local semantic search and require no paid LLM API:

**Floating widget** — paste once before `</body>`:

```html
<script async src="https://faq.example.org/widget/loader.js?v=2" data-project-id="YOUR_PROJECT_ID"></script>
```

**Inline embed** — paste where search should appear:

```html
<iframe src="https://faq.example.org/widget/?project_id=YOUR_PROJECT_ID" title="Website FAQ" width="100%" height="340" loading="lazy" style="border:0;"></iframe>
```

**Standalone search URL:** `https://faq.example.org/widget/?project_id=YOUR_PROJECT_ID`

`localhost` URLs work only on the machine running IntelliFAQ—configure a public HTTPS origin (`INTELLIFAQ_PUBLIC_WIDGET_ORIGIN`) before embedding on live websites. Routine FAQ and appearance updates apply centrally without changing snippets.

## Forgotten Admin Password

IntelliFAQ uses intentional server-side terminal recovery (no email reset, OTP, or public reset endpoint). Run from your installation directory on the host machine (or over SSH for remote deployments):

```bash
docker compose run --rm setup reset-password
docker compose restart app
```

Resetting invalidates existing sessions and preserves all projects and FAQs.

## Documentation

- [Official website & documentation](website/docs/index.html)
- [Docker installation, lifecycle & backup guide](docs/distribution-lifecycle.md)
- [Version metadata & software update checks](docs/updates.md)
- [Administrator credential recovery](docs/admin-recovery.md)
- [Detailed operator guide (source & advanced deployments)](docs/operations.md)
- [Independent human acceptance checklist](docs/independent-acceptance.md)
- [Maintainer release publishing runbook](docs/release-publishing.md)
- [Backend development](backend/README.md) · [Frontend development](frontend/intellifaq-frontend/README.md)

Interactive API documentation is available at `/docs` on every running instance.

## Built With

[FastAPI](https://fastapi.tiangolo.com/) · [React](https://react.dev/) · [MongoDB 8.0](https://www.mongodb.com/) · [Sentence Transformers](https://sbert.net/) · [Docker](https://www.docker.com/)

## Contributing & License

Issues and pull requests are welcome at [HariN999/IntelliFAQ](https://github.com/HariN999/IntelliFAQ/issues). IntelliFAQ is free forever and licensed under the [MIT License](LICENSE).
