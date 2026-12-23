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

## Initialize projects and query indexes

From the backend directory, run the migration after seeding or when upgrading an existing database:

```bash
python migrate_default_project.py
```

The command creates the default project if needed and prints how many FAQs received its ID. It also creates compound indexes for project FAQ reads and the sorted unanswered-question inbox. Run this command once when upgrading an existing installation to this version. Repeated runs reuse the indexes and assign only FAQs that still lack a project ID.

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
