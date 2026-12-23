# IntelliFAQ frontend

## Install dependencies

Run from the repository root:

```bash
cd frontend/intellifaq-frontend
npm install
```

## Start the development server

```bash
npm run dev
```

The frontend is available at <http://localhost:5173>. It expects FastAPI at <http://127.0.0.1:8000>.

For local admin sign-in from that Vite server, add the following to your private `backend/.env` and restart FastAPI:

```dotenv
ADMIN_TRUSTED_ORIGINS=http://localhost:5173
```

Admin CORS requires explicit origins. If Vite uses another port or you browse using `127.0.0.1`, configure that exact scheme, host and port. Separate multiple trusted origins with commas. Same-origin production installations can leave this setting empty.

For backend installation, MongoDB setup, demo data, and admin login configuration, see [backend setup](../../backend/README.md).
