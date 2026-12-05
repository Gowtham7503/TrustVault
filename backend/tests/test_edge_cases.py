import io
from tests.conftest import login_user, register_user


def test_permission_downgrade_takes_effect_immediately(app):
    alice, _ = register_user(app, "alice@example.com", full_name="Alice")
    bob, _ = register_user(app, "bob@example.com", full_name="Bob")

    up = alice.post(
        "/api/documents",
        data={"title": "Budget", "file": (io.BytesIO(b"2026 Budget"), "budget.txt")},
        content_type="multipart/form-data",
    )
    doc_id = up.get_json()["document"]["id"]

    # Grant download
    res1 = alice.post(
        f"/api/documents/{doc_id}/shares",
        json={"email": "bob@example.com", "permission": "download"},
    )
    assert res1.status_code == 201
    assert bob.get(f"/api/documents/{doc_id}/download").status_code == 200

    # Downgrade to view
    res2 = alice.post(
        f"/api/documents/{doc_id}/shares",
        json={"email": "bob@example.com", "permission": "view"},
    )
    assert res2.status_code == 200
    assert bob.get(f"/api/documents/{doc_id}/view").status_code == 200
    assert bob.get(f"/api/documents/{doc_id}/download").status_code == 403


def test_filename_path_traversal_sanitized_and_failed_login_audited(app):
    alice, _ = register_user(app, "alice@example.com", full_name="Alice")

    # Failed login attempt must be recorded in audit log
    _, bad_login = login_user(app, "alice@example.com", "WrongPassword!")
    assert bad_login.status_code == 401

    up = alice.post(
        "/api/documents",
        data={
            "title": "Traversal Test",
            "file": (io.BytesIO(b"safe bytes"), "../../etc/passwd"),
        },
        content_type="multipart/form-data",
    )
    assert up.status_code == 201
    doc = up.get_json()["document"]
    assert ".." not in doc["original_filename"]
    assert "/" not in doc["original_filename"]

    # Check LOGIN_FAILED recorded for admin oversight
    admin_client, _ = login_user(app, "admin@trustvault.test", "AdminPassword123!")
    logs = admin_client.get("/api/audit-logs?action=LOGIN_FAILED").get_json()["logs"]
    assert len(logs) == 1
    assert logs[0]["actor_email"] == "alice@example.com"


def test_admin_can_revoke_and_delete_per_g4_and_self_share_rejected(app):
    alice, _ = register_user(app, "alice@example.com", full_name="Alice")
    bob, _ = register_user(app, "bob@example.com", full_name="Bob")

    doc_id = alice.post(
        "/api/documents",
        data={"title": "Policy", "file": (io.BytesIO(b"Policy v1"), "policy.txt")},
        content_type="multipart/form-data",
    ).get_json()["document"]["id"]

    # Owner cannot share with self
    self_share = alice.post(
        f"/api/documents/{doc_id}/shares",
        json={"email": "alice@example.com", "permission": "view"},
    )
    assert self_share.status_code == 400

    # Share with Bob, then Admin revokes per G4 ("owner (or an admin)")
    share_id = alice.post(
        f"/api/documents/{doc_id}/shares",
        json={"email": "bob@example.com", "permission": "download"},
    ).get_json()["share"]["id"]

    admin_client, _ = login_user(app, "admin@trustvault.test", "AdminPassword123!")
    assert admin_client.delete(f"/api/documents/{doc_id}/shares/{share_id}").status_code == 200
    assert bob.get(f"/api/documents/{doc_id}/view").status_code == 403


def test_profile_avatar_upload_and_removal(app):
    alice, user = register_user(app, "alice@example.com", full_name="Alice")
    assert user["avatar_url"] is None

    # Reject non-image avatar
    bad = alice.post(
        "/api/auth/avatar",
        data={"avatar": (io.BytesIO(b"<svg/>"), "evil.svg")},
        content_type="multipart/form-data",
    )
    assert bad.status_code == 400

    # Upload valid PNG avatar
    up = alice.post(
        "/api/auth/avatar",
        data={"avatar": (io.BytesIO(b"\x89PNG\r\n\x1a\nfake"), "me.png")},
        content_type="multipart/form-data",
    )
    assert up.status_code == 200
    avatar_url = up.get_json()["user"]["avatar_url"]
    assert avatar_url is not None

    img = alice.get(avatar_url)
    assert img.status_code == 200
    assert img.mimetype == "image/png"

    # Remove avatar restores null (default Person SVG in UI)
    rem = alice.delete("/api/auth/avatar")
    assert rem.status_code == 200
    assert rem.get_json()["user"]["avatar_url"] is None
    assert alice.get(avatar_url).status_code == 404


def test_vercel_origin_cors_preflight_allowed(app):
    c = app.test_client()
    for origin in (
        "https://frontend-smoky-rho-mcc1tj999h.vercel.app",
        "https://frontend-7oalv8tam-gowtham7503s-projects.vercel.app",
    ):
        res = c.options(
            "/api/auth/me",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Private-Network": "true",
            },
        )
        assert res.status_code == 200
        assert res.headers.get("Access-Control-Allow-Origin") == origin
        assert res.headers.get("Access-Control-Allow-Credentials") == "true"
        assert res.headers.get("Access-Control-Allow-Private-Network") == "true"

    # Untrusted third-party vercel origins must not be granted credentialed CORS
    untrusted = c.options(
        "/api/auth/me",
        headers={
            "Origin": "https://evil-attacker.vercel.app",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert untrusted.headers.get("Access-Control-Allow-Origin") is None


def test_exposed_dotfiles_blocked_and_security_headers_and_login_rate_limit(app):
    c = app.test_client()
    for path in ("/.env", "/.git/HEAD", "/backup.sql", "/dump.db"):
        res = c.get(path)
        assert res.status_code == 404
        assert res.headers.get("X-Frame-Options") == "DENY"
        assert res.headers.get("X-Content-Type-Options") == "nosniff"
        assert "camera=()" in res.headers.get("Permissions-Policy", "")

    # Exceeding failed login threshold triggers 429 rate limit
    for _ in range(10):
        r = c.post("/api/auth/login", json={"email": "victim@example.com", "password": "wrong"})
        assert r.status_code == 401
    throttled = c.post("/api/auth/login", json={"email": "victim@example.com", "password": "wrong"})
    assert throttled.status_code == 429


def test_serve_spa_blocks_path_traversal(tmp_path):
    from app import create_app
    from app.config import TestConfig

    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text("<html>SPA</html>", encoding="utf-8")
    (tmp_path / "secret.txt").write_text("TOP_SECRET", encoding="utf-8")

    class SpaConfig(TestConfig):
        UPLOAD_DIR = str(tmp_path / "uploads")
        SERVE_FRONTEND = True
        FRONTEND_DIST_DIR = str(dist)

    spa_app = create_app(SpaConfig)
    c = spa_app.test_client()

    # Legitimate SPA route works
    ok = c.get("/vault")
    assert ok.status_code == 200
    assert b"SPA" in ok.data

    # Path traversal outside dist_dir must never read parent files
    trav = c.get("/..%2fsecret.txt")
    assert trav.status_code == 404
    assert b"TOP_SECRET" not in trav.data


def test_auth_session_endpoint_and_bearer_fallback_revocation(app):
    anon = app.test_client()
    sess = anon.get("/api/auth/session")
    assert sess.status_code == 200
    assert sess.get_json() == {"authenticated": False, "user": None}

    reg = anon.post(
        "/api/auth/register",
        json={
            "email": "bearer@example.com",
            "full_name": "Bearer User",
            "password": "StrongPassword123!",
        },
    )
    assert reg.status_code == 201
    token = reg.get_json()["session_token"]
    assert token

    # Separate client using Bearer token (simulating blocked 3rd-party cookies across Vercel->Render)
    bearer_client = app.test_client()
    hdrs = {"Authorization": f"Bearer {token}"}
    assert bearer_client.get("/api/auth/session", headers=hdrs).get_json()["authenticated"] is True
    assert bearer_client.get("/api/folders/vault", headers=hdrs).status_code == 200

    # Logout via Bearer immediately revokes server session
    assert bearer_client.post("/api/auth/logout", headers=hdrs).status_code == 200
    assert bearer_client.get("/api/folders/vault", headers=hdrs).status_code == 401
    assert bearer_client.get("/api/auth/session", headers=hdrs).get_json()["authenticated"] is False

    # Valid fresh Bearer token still authenticates even if a stale revoked cookie is also present
    reg2 = anon.post(
        "/api/auth/register",
        json={
            "email": "bearer2@example.com",
            "full_name": "Bearer Two",
            "password": "StrongPassword123!",
        },
    )
    token2 = reg2.get_json()["session_token"]
    bearer_client.set_cookie("trustvault_session", token)
    assert (
        bearer_client.get("/api/folders/vault", headers={"Authorization": f"Bearer {token2}"}).status_code
        == 200
    )


def test_session_management_password_change_and_audit_cursor_pagination(app):
    # Register user and open two distinct sessions
    c1, reg_user_data = register_user(app, "sessions-user@example.com", password="OldPassword123!")
    assert reg_user_data["email"] == "sessions-user@example.com"

    c2 = app.test_client()
    login2 = c2.post(
        "/api/auth/login",
        json={"email": "sessions-user@example.com", "password": "OldPassword123!"},
    )
    assert login2.status_code == 200

    c3 = app.test_client()
    login3 = c3.post(
        "/api/auth/login",
        json={"email": "sessions-user@example.com", "password": "OldPassword123!"},
    )
    assert login3.status_code == 200

    # List sessions from c1 -> should have 3 active sessions
    list_res = c1.get("/api/auth/sessions")
    assert list_res.status_code == 200
    sessions = list_res.get_json()["sessions"]
    assert len(sessions) == 3
    other_sessions = [s for s in sessions if not s["is_current"]]
    assert len(other_sessions) == 2

    # Revoke one specific session -> count drops from 3 to 2 while c1 stays valid
    target_id = other_sessions[0]["id"]
    rev_res = c1.delete(f"/api/auth/sessions/{target_id}")
    assert rev_res.status_code == 200
    assert len(c1.get("/api/auth/sessions").get_json()["sessions"]) == 2

    # Revoke all remaining other sessions
    rev_others = c1.post("/api/auth/sessions/revoke-others")
    assert rev_others.status_code == 200
    assert c2.get("/api/folders/vault").status_code == 401
    assert c3.get("/api/folders/vault").status_code == 401
    assert len(c1.get("/api/auth/sessions").get_json()["sessions"]) == 1

    # Wrong current password rejected
    bad_pw = c1.post(
        "/api/auth/change-password",
        json={"current_password": "WrongPassword!", "new_password": "NewStrongPassword123!"},
    )
    assert bad_pw.status_code == 401

    # Valid password change with re-wrapped key bundle updates E2EE metadata & keeps current session active
    ok_pw = c1.post(
        "/api/auth/change-password",
        json={
            "current_password": "OldPassword123!",
            "new_password": "NewStrongPassword123!",
            "encrypted_private_key": "rewrapped-priv-b64",
            "key_salt": "new-salt-b64",
        },
    )
    assert ok_pw.status_code == 200
    assert ok_pw.get_json()["user"]["key_salt"] == "new-salt-b64"

    # Old password no longer logs in; new password works
    assert (
        app.test_client()
        .post("/api/auth/login", json={"email": "sessions-user@example.com", "password": "OldPassword123!"})
        .status_code
        == 401
    )
    relogin = app.test_client().post(
        "/api/auth/login",
        json={"email": "sessions-user@example.com", "password": "NewStrongPassword123!"},
    )
    assert relogin.status_code == 200

    # Verify audit-logs cursor pagination returns disjoint pages with has_more
    page1 = c1.get("/api/audit-logs?limit=2")
    assert page1.status_code == 200
    p1_data = page1.get_json()
    assert len(p1_data["logs"]) == 2
    assert p1_data["has_more"] is True
    cursor = p1_data["next_before_sequence"]
    assert cursor == p1_data["logs"][-1]["sequence_num"]

    page2 = c1.get(f"/api/audit-logs?limit=2&before_sequence={cursor}")
    assert page2.status_code == 200
    p2_data = page2.get_json()
    assert len(p2_data["logs"]) >= 1
    assert all(entry["sequence_num"] < cursor for entry in p2_data["logs"])

