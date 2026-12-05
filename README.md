# TrustVault — Zero-Trust Confidential Document Sharing

**TrustVault** is a secure document-sharing web application built with a 2-folder architecture:
- **`frontend/`**: React + Vite + CSS (clean SaaS interface with landing page, vault workspace, shared documents view, secure viewer, and audit explorer)
- **`backend/`**: Python Flask + SQLAlchemy + PostgreSQL (with SQL migrations and database-level append-only audit triggers)

---

## Core Security Guarantees (G1–G5)

1. **G1 — No Unauthorized Access, Ever**:
   - Uploaded files are **private by default** (`owner_id` only) and identified by random UUIDv4 IDs.
   - Every metadata, view, download, share, revoke, delete, and audit endpoint enforces centralized server-side authorization in [`backend/app/services/authz_service.py`](backend/app/services/authz_service.py).
   - Stored XSS from `.html`/`.svg` uploads is neutralized via `text/plain` + `Content-Security-Policy: default-src 'none'; sandbox`.
2. **G2 — Revoke Means Revoked, Immediately**:
   - Revoking a share sets `revoked_at` in PostgreSQL immediately.
   - All subsequent `/api/documents/<id>/view`, `/api/documents/<id>/download`, and `/api/shares/<share_token>/*` requests fail immediately with `403 Forbidden`.
   - Responses set `Cache-Control: no-store, no-cache, must-revalidate, private, max-age=0` to prevent browser/proxy caching.
   - Re-sharing later generates a brand-new `share_token`; old revoked tokens remain permanently invalid.
3. **G3 — Permission Levels Enforced Server-Side**:
   - Colleagues granted `view` can preview via `/view` but receive `403 Forbidden` on `/download` (both on document ID and share token endpoints).
   - Share tokens are bound to `shared_with_user_id` and cannot be used by a different logged-in user.
4. **G4 — Owners Only (or Admin)**:
   - Only a document's `owner` (or an `admin`) can list shares, grant shares, modify permissions, revoke shares, or delete the document. Recipients with `download` permission still get `403 Forbidden` on management actions.
5. **G5 — Complete & Tamper-Evident Audit Trail**:
   - Every `REGISTER`, `LOGIN`, `LOGIN_FAILED`, `LOGOUT`, `UPLOAD`, `SHARE`, `REVOKE`, `VIEW`, `DOWNLOAD`, `DELETE`, and `ACCESS_DENIED` event writes an append-only row in `audit_logs`.
   - Protected at 3 layers: no HTTP `PUT/PATCH/DELETE` endpoints, SQLAlchemy ORM `before_update`/`before_delete` hooks, and PostgreSQL/SQLite `BEFORE UPDATE OR DELETE` triggers.
   - Every entry is cryptographic hash-chained (`prev_hash` -> `entry_hash`) and verifiable via `GET /api/audit-logs/verify`.

---

## Project Structure

```text
TrustVault/
├── backend/
│   ├── app/
│   │   ├── __init__.py          # App factory, CORS, security headers, SPA static serving
│   │   ├── config.py            # Environment config (PostgreSQL DATABASE_URL, cookies)
│   │   ├── db_migrate.py        # Schema + PostgreSQL/SQLite immutability triggers
│   │   ├── extensions.py        # SQLAlchemy + audit write lock
│   │   ├── models.py            # User, Session, Document, DocumentShare, AuditLog
│   │   ├── routes/
│   │   │   ├── auth.py          # Register, Login, Logout, Me (server-side sessions)
│   │   │   ├── documents.py     # Upload, List, Metadata, View, Download, Delete
│   │   │   ├── shares.py        # Grant/Update Share, Revoke, Authenticated Share Tokens
│   │   │   └── audit.py         # Scoped Audit Logs & Hash-Chain Verification
│   │   └── services/
│   │       ├── audit_service.py # Hash-chained append-only writer & verifier
│   │       ├── auth_service.py  # Server-side session cookies & @require_auth
│   │       ├── authz_service.py # Centralized G1–G4 authorization engine
│   │       └── storage_service.py # Safe UUID disk storage & inline XSS guard
│   ├── migrations/
│   │   └── versions/001_initial_postgresql.sql
│   ├── tests/
│   │   ├── conftest.py
│   │   ├── test_security_guarantees.py
│   │   └── test_edge_cases.py
│   ├── Dockerfile
│   ├── requirements.txt
│   └── wsgi.py
├── frontend/
│   ├── src/
│   │   ├── api/client.js
│   │   ├── context/AuthContext.jsx
│   │   ├── components/          # AppShell, ShareModal, DocumentViewerModal, DocAuditModal
│   │   ├── pages/               # LandingPage, AuthPage, VaultPage, SharedPage, ShareLinkPage, AuditPage
│   │   └── styles/              # tokens.css, landing.css, app.css
│   ├── Dockerfile
│   ├── nginx.conf
│   ├── package.json
│   ├── vercel.json
│   └── vite.config.js
├── docker-compose.yml
├── render.yaml
├── THREATS.md
├── PROMPTS.md
└── README.md
```

---

## Local Setup

### Option 1: Docker Compose (PostgreSQL + Flask + React)
```bash
docker compose up --build
```
- Frontend: http://localhost:5173
- Backend API: http://localhost:5000/api/health
- PostgreSQL: `localhost:5432` (`trustvault` / `trustvault_secret`)

### Option 2: Manual Local Dev (PostgreSQL + Backend + Frontend)
1. **Create PostgreSQL database**:
   ```sql
   CREATE USER trustvault WITH PASSWORD 'trustvault_secret';
   CREATE DATABASE trustvault OWNER trustvault;
   ```
2. **Backend**:
   ```bash
   cd backend
   python -m venv .venv
   # Windows: .venv\Scripts\activate  |  macOS/Linux: source .venv/bin/activate
   pip install -r requirements.txt
   cp .env.example .env
   python wsgi.py
   ```
3. **Frontend** (in a second terminal):
   ```bash
   cd frontend
   npm install
   npm run dev
   ```
   Open http://localhost:5173.

---

## Running Tests

```bash
cd backend
python -m pytest -v
```
All 10 security & edge-case tests in `backend/tests/` verify authentication, mass-assignment protection, G1–G5 guarantees, stored XSS neutralization, path traversal sanitization, DB trigger immutability, and cryptographic hash-chain tamper detection.

---

## Deploying to Production (Render Backend + Vercel Frontend)

### 1. Deploy Backend on Render
The repository includes [`render.yaml`](render.yaml) configured for the `backend/` Flask + Gunicorn service:
1. In Render, choose **New -> Blueprint** (or **New -> Web Service** with Root Directory `backend`) and connect your GitHub repo.
2. Set the required environment variables in Render:
   - `DATABASE_URL`: Your PostgreSQL connection string (e.g., Supabase pooler URI)
   - `FRONTEND_ORIGIN`: Your Vercel URL(s), e.g. `https://trustvault.vercel.app,https://*.vercel.app`
   - `COOKIE_SECURE`: `true`
   - `COOKIE_SAMESITE`: `None` (required for cross-origin `HttpOnly` session cookies between Vercel and Render)
   - `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SUPABASE_STORAGE_BUCKET` (`TrustVault Files`) for persistent cloud file and avatar storage
3. Verify `GET https://<your-render-service>.onrender.com/api/health` returns `{"status": "ok"}`.

### 2. Deploy Frontend on Vercel
Both [`vercel.json`](vercel.json) (repo root) and [`frontend/vercel.json`](frontend/vercel.json) (if Root Directory is `frontend`) are included:
1. Import the repository in Vercel (Root Directory `frontend` or repo root).
2. Add Environment Variable: `VITE_API_BASE=https://<your-render-service>.onrender.com` (no trailing slash).
3. Deploy — browser requests and uploads (up to 10 MB/file) go directly to Render over HTTPS with credentials enabled.

---

## Authorization Walkthrough (Code Reference)

- **Authentication**: `get_active_session_from_request()` in `backend/app/services/auth_service.py` hashes the `trustvault_session` `HttpOnly` cookie using a cryptographic digest and checks `sessions.revoked_at IS NULL` and `expires_at > UTC_NOW`.
- **View / Download**: `authorize_document_access(user, doc, required_level)` in `backend/app/services/authz_service.py` checks ownership first, then queries `DocumentShare` for an active (`revoked_at IS NULL`) share, and rejects `required_level == "download"` if `share.permission != "download"`.
- **Share / Revoke / Delete**: `authorize_document_manage(user, doc)` returns `True` only if `doc.owner_id == user.id` or `user.role == "admin"`.
- **Audit Scoping**: `list_audit_logs()` in `backend/app/routes/audit.py` restricts non-admin users to events where `document_owner_id == user.id` or their own account-level events (`document_id IS NULL AND actor_id == user.id`).
#   T r u s t V a u l t 
 
 