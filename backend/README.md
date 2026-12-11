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

For local development, start MongoDB on port 27017. The default database is `smartfaq`.

For an external MongoDB service, set `MONGODB_URI` in the backend environment before running the API, seed script or migration. The commands use the database named in the URI and fall back to `smartfaq` when the URI omits a database. Keep connection credentials in your environment or deployment secret settings.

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

From the backend directory, run this once and repeat it to change the password.

```bash
python setup_admin.py
```

Enter the password twice at the hidden prompts. The command creates a private `.env` file with username `admin`, a PBKDF2 password hash and a random JWT signing key. It preserves existing usernames, signing keys and MongoDB settings. Restart the API after changes. Existing tokens remain valid until expiry unless you rotate the signing key.

The API, migration and seed commands load settings from `backend/.env` automatically. See [the example](.env.example) for supported keys. Use one `KEY=value` per line. You can add `MONGODB_URI` to use an external database. Git ignores the private file. Environment variables take precedence, so start a fresh terminal if you previously exported credentials.

For deployment, use the hosting service's environment settings and HTTPS. Set `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH` and a `JWT_SECRET_KEY` of at least 32 bytes.

## Start the API

From the backend directory, with the virtual environment active and admin settings configured:

```bash
uvicorn app:app --reload
```

API documentation is available at <http://127.0.0.1:8000/docs>.
