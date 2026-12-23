# Backend setup

Run these commands from the repository root.

## Install dependencies

```bash
cd backend
python3 -m venv venv
source venv/bin/activate
python -m pip install -r requirements.txt
```

## Configure MongoDB

For local development, start MongoDB on port 27017. The default database is `intellifaq`.

For an external MongoDB service, set `MONGODB_URI` in the backend environment before running the API, seed script or migration. The commands use the database named in the URI and fall back to `intellifaq` when the URI omits a database. Keep connection credentials in your environment or deployment secret settings.

To load demo FAQs into the configured database, seed from the backend directory:

```bash
python seed_db.py
```

Run the seed command once for a fresh database. Running it again inserts the demo data again.

## Initialize database indexes and migrate legacy FAQs

For a fresh database, initialize only the required query indexes from the backend directory:

```bash
python migrate_default_project.py --indexes-only
```

Fresh installations start with zero projects and no sample data. The administrator creates the first project in `/admin/`.

When upgrading an existing database that still contains legacy FAQs without a `project_id`, run the explicit migration command instead:

```bash
python migrate_default_project.py
```

The migration ensures the same compound indexes and creates the default project only if unscoped legacy FAQs exist, printing how many FAQs received its ID. Repeated runs are idempotent and leave already-scoped projects and FAQs unchanged.

## Configure admin login

From the backend directory, run `python setup_admin.py init` and enter a
password at the hidden prompts. Run `python setup_admin.py status` to check
configuration. See the [administrator recovery guide](../docs/admin-recovery.md)
for password resets, username changes, key rotation and Docker instructions.

The API loads `.env` automatically. Environment variables take precedence.
Keep the file private and out of version control. Reload configuration after
changes.

## Start the API

From the backend directory, with the virtual environment active and admin settings configured:

```bash
uvicorn app:app --reload
```

API documentation is available at <http://127.0.0.1:8000/docs>.
