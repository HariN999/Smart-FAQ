
# 🧠 IntelliFAQ

> **AI-powered semantic FAQ platform with FastAPI, React, MongoDB, and JWT authentication.**

IntelliFAQ is a full-stack AI application that allows users to ask natural-language questions and receive intelligent responses using semantic similarity instead of traditional keyword matching.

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

## Self-hosting

The [operator guide](docs/operations.md) covers versioned image installation, bundled or external MongoDB, administrator setup, upgrades, backup and recovery. Download the revision-matched preview package with Compose files and guides; normal installation requires no source checkout or frontend build tools. The [distribution workflow](https://github.com/HariN999/intellifaq/actions/workflows/distribution.yml) verifies preview artifacts on clean Linux runners.

## ⚙️ Setup Instructions

Use the setup guide in each application folder.

- [Backend setup](backend/README.md) covers dependencies, MongoDB, migration and FastAPI. From `backend/`, run `python setup_admin.py` once to set your local admin password or again to change it.
- [Frontend setup](frontend/intellifaq-frontend/README.md) for npm dependencies and the Vite development server.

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

For deployment, set `VITE_INTELLIFAQ_URL` to the public HTTPS URL of your FastAPI service before building the dashboard. Existing builds can still be configured with `VITE_SMARTFAQ_URL`. The new variable takes precedence when both have a value. Local development defaults to `http://127.0.0.1:8000`. The embed contains only the service address and a public project ID. Visitors can ask questions without signing in. Each submission reads the project's current published FAQs, so changing an answer in the dashboard takes effect on the next question.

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

Choose a website from **Website project**, or select **New project**, enter a name and select **Create project**. If no projects exist, the first-project form is already open. The FAQ list and all FAQ actions use the selected project. Run the default-project migration in the backend setup guide to include existing FAQs.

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
