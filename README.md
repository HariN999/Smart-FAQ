# IntelliFAQ

**Intelligent FAQs. Your answers. Your data.**

Open-source (MIT), self-hosted semantic FAQ platform built with **FastAPI**, **React**, **MongoDB 8.0**, and local **SentenceTransformers** (`all-MiniLM-L6-v2`).

**Install once. Embed anywhere. Manage centrally. Own your data.**

No subscriptions, mandatory cloud accounts, or paid AI APIs required.

---

## Key Capabilities

- **Semantic search, approved answers only:** Matches paraphrased English questions locally with pinned `all-MiniLM-L6-v2` (`qa_v1` question+answer embeddings, `0.425` minimum similarity, `0.06` top-two margin when ≥2 FAQs exist, deterministic tie-breaking) and returns only administrator-published FAQs. Embedding context is limited to the model's `256`-token window; full approved answers are always returned intact.
- **Multi-project isolation:** Serve multiple independent websites from a single installation with strict project boundaries.
- **Draft / publish workflow:** Create drafts, edit answers, filter by status, and publish or unpublish instantaneously.
- **Unanswered-question inbox:** Groups repeated unmatched queries so you can draft new FAQs, link existing ones, or dismiss duplicates.
- **Stable floating & inline widgets:** Embed one immutable `<script>` or `<iframe>` snippet per project—routine FAQ and appearance updates apply centrally without redeploying host websites.
- **React & Next.js support:** Clean mount/unmount lifecycle via `script.intellifaqUnmount?.()`.
- **Self-hosted ownership & security:** PBKDF2 admin credentials, HS256 JWT sessions (`sessionStorage`), login throttling, `Cache-Control: no-store` public settings, framing protection, and checksummed MongoDB archives.

---

## Quick Start (Docker Compose + Bundled MongoDB 8.0)

Use Linux AMD64, Docker Engine, Compose 2.30+, Git, OpenSSL and curl. Building downloads the pinned model. For a prebuilt package and sizing guidance, follow the [operator guide](docs/operations.md).

```bash
git clone https://github.com/HariN999/IntelliFAQ.git
cd IntelliFAQ

set -e
config_dir="$HOME/.config/intellifaq"
mkdir -p "$HOME/.config" && mkdir -m 700 "$config_dir"
export INTELLIFAQ_ENV_FILE="$config_dir/admin.env"
export INTELLIFAQ_MONGO_ENV_FILE="$config_dir/mongo.env"
export COMPOSE_PROJECT_NAME=intellifaq-pilot

docker build --platform linux/amd64 -t intellifaq:local .
docker run --rm -it --user "$(id -u):$(id -g)" \
  --mount "type=bind,src=$config_dir,dst=/config" \
  intellifaq:local python setup_admin.py --env-file /config/admin.env init

(
  umask 077
  mongo_password="$(openssl rand -hex 32)"
  printf 'MONGO_INITDB_ROOT_USERNAME=intellifaq\nMONGO_INITDB_ROOT_PASSWORD=%s\n' "$mongo_password" > "$INTELLIFAQ_MONGO_ENV_FILE"
  printf 'MONGODB_URI=mongodb://intellifaq:%s@mongo:27017/intellifaq?authSource=admin\n' "$mongo_password" >> "$INTELLIFAQ_ENV_FILE"
)

docker compose -f compose.yaml -f compose.mongo.yaml up -d --wait mongo
docker compose -f compose.yaml -f compose.mongo.yaml run --rm app python migrate_default_project.py --indexes-only
docker compose -f compose.yaml -f compose.mongo.yaml up -d --wait
curl --fail http://127.0.0.1:8080/healthz
```

Every fresh installation starts with zero projects, zero FAQs, and no seeded demo data. Opening `/` redirects to `/admin/` for administrator sign-in; create your first project and publish FAQs there. Standalone project-scoped search remains available at `/widget/?project_id=YOUR_PROJECT_ID`.

---

## Documentation & Website

- **Official Website (static, zero dependencies):** [`website/index.html`](website/index.html)
- **Developer Documentation & API Reference (3-column):** [`website/docs/index.html`](website/docs/index.html)
- **Operator Guide (install, backup, restore, upgrade):** [`docs/operations.md`](docs/operations.md)
- **[Independent installation and recovery checklist](docs/independent-acceptance.md)**
- **Administrator Recovery:** [`docs/admin-recovery.md`](docs/admin-recovery.md)
- **Live OpenAPI Schema & Swagger UI:** `/openapi.json` and `/docs` on any running instance
- **Backend Setup:** [`backend/README.md`](backend/README.md)
- **Frontend Setup:** [`frontend/intellifaq-frontend/README.md`](frontend/intellifaq-frontend/README.md)

---

## Embedding (Stable Snippets)

**Floating button** — paste once before `</body>`:

```html
<script async src="https://faq.example.org/widget/loader.js?v=2" data-project-id="YOUR_PROJECT_ID"></script>
```

**Inline embed** — paste where search should appear:

```html
<iframe src="https://faq.example.org/widget/?project_id=YOUR_PROJECT_ID" title="Website FAQ" width="100%" height="340" loading="lazy" style="border:0;"></iframe>
```

Title, accent color, welcome message, and suggested questions are managed remotely in the dashboard (`Integration`) and delivered with `Cache-Control: no-store`. Reload the host page to refresh all appearance settings. Minimizing and reopening preserves the existing conversation and frame.

---

## API Overview

| Route | Auth | Purpose |
| --- | --- | --- |
| `GET /healthz` | Public | Readiness check (`503` if MongoDB unavailable) |
| `POST /ask` | Public | Semantic search over published FAQs (`8192` byte max, `60 req/60s`, `2` concurrent) |
| `GET /projects/{project_id}/widget-settings` | Public | Saved widget settings + WCAG `foreground` (`Cache-Control: no-store`) |
| `POST /admin/login` | Public (throttled) | Issue HS256 JWT (2h expiry) |
| `GET / POST /admin/projects` | JWT | List or create isolated website projects |
| `DELETE /admin/projects/{project_id}` | JWT | Permanently delete project and all associated data |
| `POST /admin/projects/{project_id}/test-search` | JWT | Test published FAQ retrieval (no inbox/FAQ/embedding writes) |
| `PUT /admin/projects/{project_id}/widget-settings` | JWT | Update widget appearance & suggestions |
| `GET / POST /admin/faqs` | JWT | List or create draft FAQs (`?project_id=`) |
| `PUT / DELETE /admin/faqs/{faq_id}` | JWT | Update or delete FAQ (`?project_id=`) |
| `PATCH /admin/faqs/{faq_id}/publication` | JWT | Publish or unpublish FAQ |
| `GET /admin/unanswered-questions` | JWT | Grouped unmatched visitor questions (`?project_id=`) |
| `POST /admin/unanswered-questions/{group_id}/review` | JWT | Draft, link, or dismiss question group |

---

## License

MIT License — Copyright (c) 2026 Hariharan Narlakanti. See [LICENSE](LICENSE).
