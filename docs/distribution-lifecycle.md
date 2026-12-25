# Distribution Installation & Maintenance Lifecycle (Technical Guide)

> **Status:** Implemented in PR 1, documented in PR 2 (see [`updates.md`](updates.md)), and automated for publishing in PR 3 (see [`release-publishing.md`](release-publishing.md)). Public GHCR publication (`ghcr.io/harin999/intellifaq`) and GitHub Release assets have not been published yet.

## Files

- [`deploy/release/compose.yaml`](../deploy/release/compose.yaml) — Self-contained user-facing Docker Compose configuration (no source clone, no build, no `env_file:` parse failures before setup, no Docker socket).
- [`deploy/release/compose.external.yaml`](../deploy/release/compose.external.yaml) — Advanced overlay for connecting to an independently managed authenticated MongoDB instance.
- [`backend/setup_container.py`](../backend/setup_container.py) — Containerized setup and recovery wrapper reusing `backend/setup_admin.py`.
- Existing root `compose.yaml`, `compose.mongo.yaml`, `compose.external.yaml`, and `compose.staging.yaml` are preserved unchanged for contributor and legacy pilot workflows.

## Installation Directory Layout

```text
intellifaq/
├── compose.yaml
├── config/                  (mode 0700)
│   ├── admin/               (mode 0700, UID/GID 10001 — mounted ONLY into app as /config:ro)
│   │   └── admin.env        (mode 0600, UID/GID 10001 — ADMIN_*, JWT_SECRET_KEY, MONGODB_URI)
│   └── mongo/               (mode 0700, UID/GID 0 — mounted ONLY into mongo & maintenance as /config:ro)
│       └── mongo.env        (mode 0600, UID/GID 0 — MONGO_INITDB_ROOT_USERNAME/PASSWORD)
└── backups/                 (mode 0700 — created by setup; populated by maintenance backup)
```

Database records reside in the persistent Docker volume `<compose-project>_mongo-data`.

## First-Time Installation (local candidate image)

```bash
mkdir -p intellifaq && cd intellifaq
cp /path/to/deploy/release/compose.yaml .
export INTELLIFAQ_IMAGE=intellifaq:pr1-candidate   # omit once published in PR 3
docker compose run --rm setup
docker compose up -d --wait
```

Open `http://localhost:8080` (redirects `302` to `/admin/`). Database indexes are created automatically and idempotently on application startup via FastAPI lifespan (`migrate_default_project.ensure_indexes`).

- **Startup before setup:** `mongo` checks `/config/mongo.env` before invoking `docker-entrypoint.sh` and exits `1` rather than initializing an unauthenticated volume. `app` checks `INTELLIFAQ_ENV_FILE` and fails closed with an actionable message.
- **Repeated / concurrent setup:** Protected by an exclusive non-blocking `fcntl.flock` on `config/.setup.lock`. Existing valid configuration is never overwritten.
- **Existing DB without config:** `setup` mounts `mongo-data:/mongo-data:ro` and refuses to generate new mismatched credentials if the volume is non-empty.
- **Partial config:** If `mongo.env` exists and `admin.env` is missing, `setup` resumes using the existing MongoDB password. If `admin.env` exists without `mongo.env`, `setup` refuses and requires restoring `mongo.env`.

## Maintenance Commands

Run inside `intellifaq/` (with `INTELLIFAQ_IMAGE` set when testing a local image):

```bash
docker compose up -d --wait
docker compose stop
docker compose restart app
docker compose ps
docker compose logs --tail=80 app
```

### Administrator credentials

```bash
docker compose run --rm setup status
docker compose run --rm setup reset-password && docker compose restart app
docker compose run --rm setup set-username NEW_NAME && docker compose restart app
docker compose run --rm setup rotate-key && docker compose restart app
```

Because `app` reads `/config/admin.env` directly via `INTELLIFAQ_ENV_FILE`, credential changes take effect on `docker compose restart app`.

### Backup and restore

```bash
# Consistent standalone backup (stop writers first; no Docker socket required)
docker compose stop app
docker compose run --rm maintenance backup
docker compose start app

# Restore into a fresh empty database (stop app first to prevent concurrent writes)
docker compose stop app
docker compose run --rm maintenance restore <backup-dir-name>
docker compose start app
```

Each backup creates a unique `backups/backup-<timestamp>-<rand>/` directory containing `database.archive.gz` and verified `SHA256SUMS`. Restore validates path safety (no slashes or `..`), verifies `SHA256SUMS` before touching MongoDB, and refuses populated target databases. **Back up `./config/` separately** — database archives do not contain administrator or MongoDB credentials.

## Upgrade and Rollback

1. Back up the database (`maintenance backup`) and `./config/`.
2. Update `compose.yaml` (or `INTELLIFAQ_IMAGE`) to the new pinned version tag. Do not repeat `setup`.
3. Run `docker compose pull && docker compose up -d --wait` (omit `pull` for local images).
4. Verify `docker compose ps` and `curl --fail http://127.0.0.1:8080/healthz`.

To roll back across compatible application versions, restore the previous image tag and run `docker compose up -d --wait`. If a release included incompatible database changes, restore the pre-upgrade archive onto a fresh empty volume using matching credentials.

## Installation Identity & Multiple Installs

During first-time setup, `setup_container.py` generates a unique non-secret installation ID (`intellifaq-<8hex>`), records it in `config/install-id`, and writes `COMPOSE_PROJECT_NAME=<id>` into `.env` beside `compose.yaml`. Moving or renaming the installation directory (keeping `compose.yaml`, `.env`, `config/`, and `backups/` together) preserves the exact database volume without manual `COMPOSE_PROJECT_NAME` exports. If `.env` is accidentally removed, `docker compose run --rm setup status` warns and re-running `setup` restores `.env` from `config/install-id`. Two installations on the same host automatically receive distinct IDs, secrets, and volumes (use distinct `INTELLIFAQ_PORT` values).

## External MongoDB (Advanced)

```bash
export INTELLIFAQ_EXTERNAL_NETWORK=<docker-network-reaching-mongo>
docker compose -f compose.yaml -f compose.external.yaml run --rm setup --external
docker compose -f compose.yaml -f compose.external.yaml up -d --wait
```

## Safe Uninstall

- Retain data and credentials: `docker compose down`
- Permanent deletion (destructive; back up first): `docker compose down -v` and remove the installation directory.

## Verification Scope

- Local Compose E2E suite: `python3 backend/tests/verify_release_compose.py`
- Unit suite: `python -m unittest tests.test_setup_container tests.test_local_settings`
- Compose compatibility: uses only Compose Spec fields supported in **Compose 2.30+** (note: `depends_on: !reset []` in `compose.external.yaml` requires Compose `2.24+`).
- Pending PR 3: anonymous `ghcr.io` image pull and public no-clone install from GitHub Release assets.
