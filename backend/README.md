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

Set these values in the same shell that will run the API. The password prompt does not display the password.

```bash
export ADMIN_USERNAME=admin
export ADMIN_PASSWORD_HASH="$(python -c 'from getpass import getpass; from passlib.hash import pbkdf2_sha256; print(pbkdf2_sha256.using(rounds=600000).hash(getpass("Admin password: ")))')"
export JWT_SECRET_KEY="$(python -c 'import secrets; print(secrets.token_hex(32))')"
```

Keep the password hash and signing key in the backend environment. For deployment, configure them through the hosting service's environment settings. Changing the signing key invalidates existing tokens. Use HTTPS for remote access.

## Start the API

From the backend directory, with the virtual environment active and admin settings configured:

```bash
uvicorn app:app --reload
```

API documentation is available at <http://127.0.0.1:8000/docs>.
