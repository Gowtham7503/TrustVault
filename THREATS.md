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

---

## 2. File Encryption & Decryption Threat Matrix (E2EE)

### T8 — Server Storage Compromise / Plaintext Exposure at Rest
- **Attack**: An attacker with read access to the server filesystem, database backups, or object storage attempts to read uploaded user files or extract plaintext contents.
- **How TrustVault stops it**:
  1. Files are encrypted **in-browser** before upload via WebCrypto (`encryptFileWithUniqueDek` in `frontend/src/utils/e2ee.js`) using **AES-256-GCM** with a fresh random 256-bit Data Encryption Key (DEK) and random 96-bit IV per file.
  2. Only the ciphertext (`encrypted.bin`, served back as `application/octet-stream`), `encryption_iv`, `plaintext_sha256`, and wrapped DEK envelope (`owner_wrapped_dek`) are sent to `POST /api/documents` and stored on disk.
  3. E2EE uploads missing `encryption_iv` or `owner_wrapped_dek` are rejected with `400 Bad Request`.
- **Proving tests**:
  - `test_e2ee_key_bundle_ciphertext_storage_and_wrapped_dek_sharing` (`backend/tests/test_e2ee.py`)

### T9 — Private Key Exfiltration, Weak Key Derivation, or Identity Key Theft
- **Attack**:
  1. A compromised server reads a user's ECDH private key from `encrypted_private_key`, or a client attempts to upload a private scalar `"d"` inside `public_key` (`PUT /api/auth/keys` or registration).
  2. An attacker brute-forces `encrypted_private_key` or extracts an unlocked key from browser memory/IndexedDB.
  3. Changing an account password breaks decryption of existing encrypted files.
- **How TrustVault stops it**:
  1. Each user generates an **ECDH P-256** keypair locally (`createUserKeyBundle`); the PKCS#8 private key is wrapped in-browser with **PBKDF2-SHA-256** (`310,000` iterations, random 16-byte salt) + **AES-256-GCM** before upload, and temporary key bytes are zeroed (`pkcs8Bytes.fill(0)`).
  2. The backend rejects any `public_key` JWK containing a private scalar `"d"` (`400 Bad Request`), and `GET /api/auth/public-key` never exposes `encrypted_private_key`.
  3. Unlocked private keys are imported with `extractable: false` (`unwrapPrivateKeyFromBundle`) and cached only as non-extractable `CryptoKey` handles in IndexedDB (`trustvault_e2ee`).
  4. Password changes re-wrap the existing ECDH private key under a fresh salt and IV (`rewrapPrivateKeyForPasswordChange`) without rotating the identity keypair or invalidating existing file DEKs.
- **Proving tests**:
  - `test_e2ee_key_bundle_ciphertext_storage_and_wrapped_dek_sharing` (`backend/tests/test_e2ee.py`)

### T10 — DEK Leakage Across Shares, Owner Key Exposure, or Share Link Secret Interception
- **Attack**:
  1. A shared recipient inspects `/api/documents/<id>` or `/api/shares/<token>` responses to obtain `owner_wrapped_dek` or unwrap unshared files.
  2. Server access logs, HTTP `Referer` headers, or network proxies capture the decryption secret for a share link.
  3. A client attempts to share an E2EE document without a recipient-wrapped DEK.
- **How TrustVault stops it**:
  1. Recipients receive only a share-specific `encrypted_dek` wrapped via ECDH P-256 (`wrapDekForRecipient`) or an explicit share access key (`wrapDekWithAccessKey`); `owner_wrapped_dek` is stripped from recipient `/api/documents/<id>` and `/api/shares/<token>` responses.
  2. `POST /api/documents/<doc_id>/shares` rejects E2EE shares missing `encrypted_dek` (`400 Bad Request`).
  3. Share-link decryption secrets (`#k=...`) remain in the URL fragment (`extractShareSecretFromHash`), which browsers never transmit to the server.
  4. Saving a shared E2EE copy to a recipient's vault (`wrapDekForOwnerCopy`) unwraps the DEK locally and re-wraps it under the recipient's own keypair.
- **Proving tests**:
  - `test_e2ee_key_bundle_ciphertext_storage_and_wrapped_dek_sharing` (`backend/tests/test_e2ee.py`)

### T11 — Ciphertext Tampering, Bit-Flipping, or Corrupted Decryption
- **Attack**: An attacker or storage fault modifies ciphertext bytes, alters an IV, or truncates an encrypted file on disk so a user decrypts corrupted or attacker-controlled data.
- **How TrustVault stops it**:
  1. Every file uses **AES-256-GCM** authenticated encryption, which aborts decryption if ciphertext, IV, or authentication tag bytes are modified.
  2. At encryption time, the browser records `plaintext_sha256` (`sha256Hex`); after AES-GCM decryption (`decryptFileBytes`), the client recomputes SHA-256 over the plaintext and throws an integrity error on mismatch.
- **Proving tests**:
  - `test_e2ee_key_bundle_ciphertext_storage_and_wrapped_dek_sharing` (`backend/tests/test_e2ee.py`)

### T12 — Client-Side Stored XSS via Decrypted File Preview
- **Attack**: An attacker uploads an encrypted `.html`, `.xhtml`, or `.svg` payload containing `<script>` tags; because the server stores opaque ciphertext (`encrypted.bin`), server-side MIME sniffing cannot inspect plaintext before local decryption.
- **How TrustVault stops it**:
  1. After in-browser decryption and before rendering a preview, `resolveSafeViewerMime()` (`frontend/src/utils/e2ee.js`) forces `text/html`, `application/xhtml+xml`, and `image/svg+xml` to `text/plain; charset=utf-8` so embedded scripts never execute in the client viewer.
- **Proving tests**:
  - `test_g1_stored_xss_neutralized_on_inline_view` (`backend/tests/test_security_guarantees.py`)
