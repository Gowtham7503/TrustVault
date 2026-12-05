# TrustVault Threat Model & Verification Matrix

This document details the concrete attack vectors considered when designing **TrustVault**, the server-side and database controls that neutralize each threat, and the automated tests in `backend/tests/` that prove each guarantee (**G1–G5**).

---

## 1. Threat Matrix

### T1 — Direct Object Reference / ID Guessing (G1)
- **Attack**: An authenticated ordinary user (Charlie) enumerates or guesses another user's document UUID and calls `GET /api/documents/<doc_id>`, `GET /api/documents/<doc_id>/view`, `GET /api/documents/<doc_id>/download`, `GET /api/documents/<doc_id>/shares`, or `GET /api/documents/<doc_id>/audit` directly via `curl` or API client.
- **How TrustVault stops it**:
  1. Documents use random 122-bit UUIDv4 identifiers instead of predictable sequential integers.
  2. Every read/view/download/manage/audit endpoint passes through the centralized server-side authorization module (`backend/app/services/authz_service.py`: `authorize_document_access`, `authorize_document_manage`, `authorize_audit_read`).
  3. Documents are strictly **private by default** (`owner_id` only). Unshared requests return `403 Forbidden` and write an `ACCESS_DENIED` audit log entry.
- **Proving tests**:
  - `test_g1_private_by_default_and_no_unauthorized_access` (`backend/tests/test_security_guarantees.py`)

### T2 — Unauthenticated & Forged / Replayed Session Attacks (Accounts & G1)
- **Attack**:
  1. Calling protected endpoints without a cookie.
  2. Passing `"role": "admin"` in the registration JSON payload (mass assignment privilege escalation).
  3. Replaying an intercepted `trustvault_session` cookie after the user logged out.
- **How TrustVault stops it**:
  1. Passwords are hashed server-side using `werkzeug.security.generate_password_hash` and never stored or returned in plaintext.
  2. `POST /api/auth/register` hardcodes `role="user"` and ignores any client-supplied role field.
  3. Sessions are stored **server-side** in the `sessions` table (`token_hash = digest(raw_token)`, `expires_at`, `revoked_at`) and delivered in an `HttpOnly`, `SameSite=Lax` cookie.
  4. `POST /api/auth/logout` sets `revoked_at` in the database immediately, invalidating all subsequent replays of that cookie.
- **Proving tests**:
  - `test_accounts_server_sessions_and_mass_assignment_protection` (`backend/tests/test_security_guarantees.py`)

### T3 — Stale Access After Revocation / Cached Files / Share Token Reuse (G2)
- **Attack**:
  1. Alice shares a document with Bob (`download`), Bob saves the document UUID and the `/api/shares/<share_token>` link.
  2. Alice revokes Bob's access. Bob immediately retries `/api/documents/<doc_id>/view`, `/api/documents/<doc_id>/download`, `/api/shares/<token>/view`, and `/api/shares/<token>/download`.
  3. Browser or intermediary HTTP caches serve a previously viewed response after revocation.
  4. Alice later re-shares the same document with Bob, and Bob tries to reuse the *old* revoked `share_token`.
- **How TrustVault stops it**:
  1. Revocation immediately sets `revoked_at = NOW()` on the `document_shares` row in PostgreSQL.
  2. Every endpoint checks `revoked_at IS NULL` live against the database on every request — there are no stateless signed URLs or long-lived document tokens.
  3. Re-sharing inserts a new `DocumentShare` row with a fresh `secrets.token_urlsafe(32)` token; previously revoked tokens remain dead permanently.
  4. All `/view` and `/download` responses attach `Cache-Control: no-store, no-cache, must-revalidate, private, max-age=0`, `Pragma: no-cache`, `Expires: 0`.
- **Proving tests**:
  - `test_g2_immediate_revocation_across_ids_and_share_tokens` (`backend/tests/test_security_guarantees.py`)

### T4 — Privilege Escalation from `view` to `download` & Cross-User Share Token Theft (G3)
- **Attack**:
  1. Bob is granted `view` access only. He ignores the UI (which hides the Download button) and directly requests `GET /api/documents/<doc_id>/download` or `GET /api/shares/<token>/download`.
  2. Charlie steals or guesses Bob's `share_token` and tries to open `/api/shares/<bob_token>/view`.
  3. Bob tries to upgrade his own share from `view` to `download` via `POST /api/documents/<doc_id>/shares`.
- **How TrustVault stops it**:
  1. `authorize_document_access(user, doc, required_level="download")` explicitly checks `share.permission == "download"` on the server; `view` shares receive `403 Forbidden` and write an `ACCESS_DENIED` audit log.
  2. `_resolve_active_share_for_token` verifies `share.shared_with_user_id == current_user.id` (or owner), blocking cross-user token theft.
  3. `POST /api/documents/<doc_id>/shares` enforces `authorize_document_manage` (owner or admin only).
- **Proving tests**:
  - `test_g3_permission_levels_enforced_server_side` (`backend/tests/test_security_guarantees.py`)
  - `test_permission_downgrade_takes_effect_immediately` (`backend/tests/test_edge_cases.py`)

### T5 — Non-Owner Management / Destructive Actions (G4)
- **Attack**: A shared user with `download` permission (Bob) or an unshared user (Charlie) calls `POST /api/documents/<doc_id>/shares`, `GET /api/documents/<doc_id>/shares`, `DELETE /api/documents/<doc_id>/shares/<share_id>`, `POST /api/documents/<doc_id>/revoke`, or `DELETE /api/documents/<doc_id>`.
- **How TrustVault stops it**:
  1. Every management and deletion route checks `authorize_document_manage(user, doc)` which returns `True` **only** when `doc.owner_id == user.id` or `user.role == 'admin'`.
  2. Unauthorized attempts return `403 Forbidden` and record `ACCESS_DENIED` in `audit_logs`.
- **Proving tests**:
  - `test_g4_owners_only_can_share_revoke_or_delete` (`backend/tests/test_security_guarantees.py`)
  - `test_admin_can_revoke_and_delete_per_g4_and_self_share_rejected` (`backend/tests/test_edge_cases.py`)

### T6 — Audit Log Gaps, Cross-Tenant Leaks, or Tampering (G5)
- **Attack**:
  1. An attacker or compromised client attempts `PUT`, `PATCH`, or `DELETE` against `/api/audit-logs`.
  2. Owner A attempts to read Owner B's document audit history.
  3. An owner deletes a document hoping to erase historical evidence of who accessed it.
  4. Someone attempts to modify or delete rows directly in SQL/ORM.
- **How TrustVault stops it**:
  1. **No mutation API**: No `PUT`, `PATCH`, or `DELETE` routes exist for audit logs.
  2. **ORM Immutability**: SQLAlchemy `before_update` and `before_delete` hooks on `AuditLog` raise `PermissionError`.
  3. **Database-Engine Triggers**: PostgreSQL (`trg_audit_logs_immutable`) and SQLite (`trg_audit_logs_no_update` / `trg_audit_logs_no_delete`) triggers abort any `UPDATE` or `DELETE` on `audit_logs`.
  4. **Cryptographic Hash Chain**: Each entry links `prev_hash` to the prior record's `entry_hash` (cryptographic digest over canonical sequence, UTC timestamp, actor, action, document, target, permission, and details). `GET /api/audit-logs/verify` recomputes the entire chain and pinpoints any tampered `sequence_num`.
  5. **Deletion Resilience**: `audit_logs.document_id` intentionally has **no** `ON DELETE CASCADE`; deleting a document shreds its file on disk while preserving `document_id`, `document_title`, and `document_owner_id` in the audit trail.
  6. **Strict Scoping**: `GET /api/audit-logs` filters to `document_owner_id == current_user.id` (plus own account events) for ordinary users; `/api/documents/<id>/audit` requires owner or admin.
- **Proving tests**:
  - `test_g5_audit_trail_completeness_scoping_and_tamper_evidence` (`backend/tests/test_security_guarantees.py`)

### T7 — Path Traversal & Stored XSS via File Uploads
- **Attack**:
  1. Uploading a file named `../../etc/passwd` to overwrite server files.
  2. Uploading an `.html` or `.svg` file containing `<script>alert('xss')</script>` and opening `/view` in the browser to steal same-origin credentials/data.
- **How TrustVault stops it**:
  1. Files are stored on disk exclusively under `<uuid>.bin` inside `UPLOAD_DIR` verified with `os.path.realpath` prefix checks (`storage_service.py`). Original filenames are sanitized via `werkzeug.utils.secure_filename` for display metadata only.
  2. `is_safe_inline_mime()` forces `text/html`, `application/xhtml+xml`, and `image/svg+xml` to be served as `text/plain; charset=utf-8` with `Content-Security-Policy: default-src 'none'; sandbox` and `X-Content-Type-Options: nosniff`.
- **Proving tests**:
  - `test_g1_stored_xss_neutralized_on_inline_view` (`backend/tests/test_security_guarantees.py`)
  - `test_filename_path_traversal_sanitized_and_failed_login_audited` (`backend/tests/test_edge_cases.py`)
