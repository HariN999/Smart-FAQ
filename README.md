
# 🧠 Smart-FAQ

> **AI-powered semantic FAQ platform with FastAPI, React, MongoDB, and JWT authentication.**

Smart-FAQ is a full-stack AI application that allows users to ask natural-language questions and receive intelligent responses using semantic similarity instead of traditional keyword matching.

Built using **FastAPI, React, MongoDB, and SentenceTransformers**, the system analyzes the meaning of user queries through embeddings and returns the most relevant FAQ answer with a confidence score.

See the [development roadmap](ROADMAP.md) for milestone status and v1.0.0 release criteria.

---

## 🚀 Overview

The platform consists of:

* ⚡ FastAPI backend
* 🎨 React frontend (Vite)
* 🔐 JWT-based admin authentication
* 🧠 Semantic search with embeddings
* 🍃 MongoDB integration

Admins can manage FAQs through a protected dashboard, while users interact with a clean AI-powered search interface.

---

## ✨ Features

* Semantic FAQ search using embeddings
* Confidence score for responses
* Fallback handling for low-confidence matches
* Secure admin dashboard for FAQ management
* JWT-protected admin APIs
* MongoDB-based storage
* Responsive modern UI

---

## 🧠 Architecture

```text
React Frontend
        ↓
FastAPI Backend
        ↓
SentenceTransformer Embeddings
        ↓
MongoDB Database
````

### Request Flow

1. User submits a question from the frontend
2. FastAPI generates embeddings for the query
3. Stored FAQ embeddings are compared semantically
4. Best-matching answer and confidence score are returned

### Embedding Model

```text
all-MiniLM-L6-v2
```

---

## 🛠 Tech Stack

### Frontend

* React (Vite)
* Fetch API
* Modern CSS UI

### Backend

* FastAPI
* Uvicorn
* SentenceTransformers
* PyTorch
* JWT Authentication

### Database

* MongoDB

---

## Run the Docker image with your MongoDB

From a clean checkout, build the Linux AMD64 CPU image. On an ARM host, these commands require AMD64 emulation. The build downloads the pinned embedding model. The running image uses its packaged model offline.

```bash
docker build --platform linux/amd64 -t smartfaq:local .
```

Create a private configuration directory outside the checkout. Run setup once and choose the admin password at the hidden prompt. This writes the username, password hash and signing key to a file readable by its owner.

```bash
config_dir="$HOME/.config/smartfaq"
mkdir -p "$config_dir"
docker run --rm -it --platform linux/amd64 --user "$(id -u):$(id -g)" \
  --mount "type=bind,src=$config_dir,dst=/config" smartfaq:local \
  python setup_admin.py --env-file /config/admin.env
```

Set `MONGODB_URI` in your shell to the operator-supplied URI, including the database name. MongoDB must be reachable from inside the container. For example, a MongoDB instance on your Docker Desktop host can use `mongodb://host.docker.internal:27017/smartfaq`. For an authenticated remote database, supply the connection string through your deployment’s secret configuration.

Initialize the default project and indexes, then run the application with the same database. The initialization command also assigns existing unscoped FAQs to the default project. Back up an existing installation before that migration.

```bash
docker run --rm --platform linux/amd64 -e MONGODB_URI smartfaq:local python migrate_default_project.py
docker run --rm --name smartfaq --platform linux/amd64 -p 127.0.0.1:8080:8000 \
  -e MONGODB_URI --env-file "$config_dir/admin.env" smartfaq:local
```

Open [visitor search](http://localhost:8080/) or [administration](http://localhost:8080/admin/). Publish a FAQ in the default project to try visitor search. Each website’s integration snippets use its selected project and the origin where you open the dashboard. Open the dashboard through the externally reachable HTTPS origin when copying snippets for other sites.

The Docker CI job builds from a clean checkout, starts a disposable external MongoDB, initializes the database and passes fresh credentials at runtime. Chrome signs in, creates and publishes a FAQ, retrieves the answer on the visitor page, then runs both generated embeds on another origin. See the [image workflow](.github/workflows/docker-image.yml) and [browser smoke test](backend/tests/docker_image.cjs).

## Install with Docker Compose

Use Docker Compose 2.30 or later. Run the image build and password setup above first, then point Compose to that private configuration. Use absolute paths and keep the configuration directory outside your checkout. The application listens on loopback at port 8080 by default. Set `SMARTFAQ_PORT` before startup to use a different port.

```bash
export SMARTFAQ_ENV_FILE="$HOME/.config/smartfaq/admin.env"
```

### Bundled MongoDB

Create a private MongoDB configuration file and append its connection URI to the new application file once. The generated password is hexadecimal, so it can be used in the URI as written.

```bash
export SMARTFAQ_MONGO_ENV_FILE="$HOME/.config/smartfaq/mongo.env"
(
  umask 077
  mongo_password="$(openssl rand -hex 32)"
  printf 'MONGO_INITDB_ROOT_USERNAME=smartfaq
MONGO_INITDB_ROOT_PASSWORD=%s
' \
    "$mongo_password" > "$SMARTFAQ_MONGO_ENV_FILE"
  printf 'MONGODB_URI=mongodb://smartfaq:%s@mongo:27017/smartfaq?authSource=admin
' \
    "$mongo_password" >> "$SMARTFAQ_ENV_FILE"
)
docker compose -f compose.yaml -f compose.mongo.yaml run --rm app python migrate_default_project.py
docker compose -f compose.yaml -f compose.mongo.yaml up -d --wait
```

Compose waits for the bundled database before starting the application. MongoDB uses the named `mongo-data` volume and has no published host port. Use the same two Compose files and project name on subsequent runs. Ordinary `down` retains the database volume. `down -v` deletes it. The credentials in `mongo.env` initialize a fresh volume. Changing the file later requires a corresponding MongoDB password rotation.

### External MongoDB

Add a single `MONGODB_URI` entry to the private application file using the operator-provided address and database name. Use an address reachable from the container. Store values as plain `KEY=value` lines without shell quotes. Compose reads the file as-is, including the dollar signs in the admin password hash.

```bash
docker compose run --rm app python migrate_default_project.py
docker compose up -d --wait
```

Initialize a clean database before serving traffic. For a database with existing data, take a backup before running initialization because the migration assigns legacy unscoped FAQs to the default project. Repeating the migration preserves existing projects and scoped FAQs. After startup, open [visitor search](http://localhost:8080/) or [administration](http://localhost:8080/admin/). Compose checks application readiness at `/healthz`, which returns HTTP 503 if MongoDB is unavailable.

## ⚙️ Setup Instructions

Use the setup guide in each application folder.

- [Backend setup](backend/README.md) covers dependencies, MongoDB, migration and FastAPI. From `backend/`, run `python setup_admin.py` once to set your local admin password or again to change it.
- [Frontend setup](frontend/smartfaq-frontend/README.md) for npm dependencies and the Vite development server.

---

## Project widget settings

Open the frontend at `/admin/` (locally `http://localhost:5173/admin/`) to sign in and manage projects. The frontend root `/` serves visitor search. The production frontend build includes both pages.

For a new website, create its project, open **Manage FAQs**, and add a question and answer. Review the draft and choose **Publish**. Choose **Get floating widget script**, then **Copy code** in Integration and paste it before the closing body tag on your website. Returning admins can select the project and resume from its Overview.

Select a website project in the dashboard and open **Settings**. Save a title, accent, welcome message and up to five suggested questions. Both embeds read the saved settings when loaded. Selecting a suggestion submits an ordinary question to that project. Existing projects use the built-in appearance until an admin saves settings.

## Embed a project on a website

Select a project in the admin dashboard, open **Integration**, choose a display option and copy the code. Publish at least one FAQ to serve an answer.

**Floating button** — Paste the script once before the closing `</body>` tag. Replace the example URL and project ID with your own.

```html
<script async src="https://faq.example.org/widget/loader.js" data-project-id="YOUR_PROJECT_ID"></script>
```

The bottom-right button loads the FAQ when opened. The floating panel keeps its message history in the open iframe. Each question is searched independently. Minimize or press Escape to keep the conversation. Close clears the panel for the next visit. Only the first configured launcher on a page is used. If your site uses a Content Security Policy, allow the trusted service origin for scripts, styles, frames and connections used to load public widget settings.

**Inline FAQ** — Paste the iframe where the form should appear.

```html
<iframe src="https://faq.example.org/widget/?project_id=YOUR_PROJECT_ID"
        title="Website FAQ" width="100%" height="300" loading="lazy"></iframe>
```

For deployment, set `VITE_SMARTFAQ_URL` to the public HTTPS URL of your FastAPI service before building the dashboard. Local development defaults to `http://127.0.0.1:8000`. The embed contains only the service address and a public project ID. Visitors can ask questions without signing in. Each submission reads the project's current published FAQs, so changing an answer in the dashboard takes effect on the next question.

## 🔌 API Endpoints

### Public Routes

* `GET /` — Health check
* `POST /ask` — Search the published FAQs for one project
* `POST /admin/login` — Verify admin credentials and issue a token

Send `POST /ask` a JSON body with the website’s project ID (the `_id` from the admin projects list). This public endpoint accepts requests without an admin token.

```json
{"question": "How do I get started?", "project_id": "your-project-id"}
```

An example response is `{"answer": "Choose a paper to compare.", "confidence": 0.92}`. Omitting `project_id` searches the default project. Run the [default-project migration](backend/README.md) for existing or seeded FAQs. If the project has no published FAQs or no confident match, the response contains the fallback answer. For an existing project, fallback submissions appear under **Unanswered questions**. Select the project and choose **Refresh**. The dashboard groups capitalization, whitespace and trailing question-mark variants, including previously recorded questions. **Asked N times** counts submissions. The most frequent groups appear first, with the most recently asked first on ties.

From an inbox group, choose **Create draft FAQ** to write an answer, **Link existing FAQ** to associate a FAQ from the selected project, or **Dismiss**. All three remove the group from the open inbox. A later fallback starts a new count. A saved draft appears under **Existing FAQs**. Choose **Publish** there when the answer is ready for visitors. Linking a group records the association without changing the FAQ text or search ranking.

### Admin Routes (JWT Protected)

Choose a website in **Admin Dashboard → Website project**, or enter a name and select **Create project**. The FAQ list and all FAQ actions use the selected project. Run the default-project migration in the backend setup guide to include existing FAQs.

* `GET /admin/projects` and `POST /admin/projects` list and create projects.
* Supply `?project_id=<id>` on the FAQ endpoints below. Omitting it selects the migrated default project.
* `GET /admin/faqs`
* `POST /admin/faqs` — Create a draft
* `PUT /admin/faqs/{faq_id}` — Update an existing question and answer
* `PATCH /admin/faqs/{faq_id}/publication` — Set `published` to true or false
* `DELETE /admin/faqs/{faq_id}`

In **FAQs**, search by question or answer and choose **All**, **Published** or **Draft**. The matching count applies to the selected website project. Save or cancel an open edit before adjusting filters.

Select **Publish** in the dashboard to make a draft searchable. **Unpublish** removes it from public search on the next question. Existing FAQs without a publication field are treated as published.

---

## 🔐 Authentication

Admin login requires the server-configured username and password. See the [backend setup guide](backend/README.md).

---

## 📸 Screenshots

### User Interface

![User UI](screenshots/User.png)

### Admin Dashboard

![Admin UI](screenshots/Admin.png)

### API Documentation

![Swagger](screenshots/Swagger.png)

---

## 🎯 Future Improvements

* Vector database integration
* Role-based access control
* FAQ categorization and filtering
* Docker deployment support
* Multi-language support

---

## 📄 License

MIT License

---

## 👤 Author

**Hariharan Narlakanti**
