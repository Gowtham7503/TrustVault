import io
import os
import pytest
from sqlalchemy import text
from app.extensions import db
from app.models import AuditLog, User
from app.services.audit_service import verify_audit_chain
from tests.conftest import login_user, register_user


def _upload_sample(client, filename="secret.txt", content=b"Confidential Q4 Financials", title="Q4 Report"):
    return client.post(
        "/api/documents",
        data={
            "title": title,
            "file": (io.BytesIO(content), filename),
        },
        content_type="multipart/form-data",
    )


def test_accounts_server_sessions_and_mass_assignment_protection(app):
    # Attempt to inject role='admin' during registration
    c = app.test_client()
    res = c.post(
        "/api/auth/register",
        json={
            "email": "attacker@example.com",
            "full_name": "Attacker",
            "password": "Password123!",
            "role": "admin",
        },
    )
    assert res.status_code == 201
    assert res.get_json()["user"]["role"] == "user"

    # Password must not be plaintext in DB
    with app.app_context():
        u = User.query.filter_by(email="attacker@example.com").first()
        assert u.password_hash != "Password123!"
        assert "Password123!" not in u.password_hash

    # Session works while active
    assert c.get("/api/auth/me").status_code == 200

    # Logout revokes server-side session immediately
    cookie_header = c.get_cookie("trustvault_session").value
    assert c.post("/api/auth/logout").status_code == 200
    assert c.get("/api/auth/me").status_code == 401

    # Replaying old session cookie must still fail
    replay = app.test_client()
    replay.set_cookie("trustvault_session", cookie_header)
    assert replay.get("/api/auth/me").status_code == 401


def test_g1_private_by_default_and_no_unauthorized_access(app):
    alice, _ = register_user(app, "alice@example.com", full_name="Alice")
    charlie, _ = register_user(app, "charlie@example.com", full_name="Charlie")
    anon = app.test_client()

    up = _upload_sample(alice)
    assert up.status_code == 201
    doc_id = up.get_json()["document"]["id"]

    # Unauthenticated access rejected
    assert anon.get("/api/documents").status_code == 401
    assert anon.get(f"/api/documents/{doc_id}/view").status_code == 401
    assert anon.get(f"/api/documents/{doc_id}/download").status_code == 401

    # Charlie cannot see doc in list or reach it via direct ID on any endpoint
    charlie_list = charlie.get("/api/documents").get_json()
    assert charlie_list["owned"] == []
    assert charlie_list["shared_with_me"] == []

    assert charlie.get(f"/api/documents/{doc_id}").status_code == 403
    assert charlie.get(f"/api/documents/{doc_id}/view").status_code == 403
    assert charlie.get(f"/api/documents/{doc_id}/download").status_code == 403
    assert charlie.get(f"/api/documents/{doc_id}/shares").status_code == 403
    assert charlie.get(f"/api/documents/{doc_id}/audit").status_code == 403

    # Unknown ID is refused
    assert charlie.get("/api/documents/00000000-0000-0000-0000-000000000000/view").status_code == 404


def test_g1_stored_xss_neutralized_on_inline_view(app):
    alice, _ = register_user(app, "alice@example.com", full_name="Alice")
    up = _upload_sample(
        alice,
        filename="evil.html",
        content=b"<script>alert('xss')</script>",
        title="HTML Payload",
    )
    assert up.status_code == 201
    doc_id = up.get_json()["document"]["id"]

    res = alice.get(f"/api/documents/{doc_id}/view")
    assert res.status_code == 200
    assert res.mimetype == "text/plain"
    assert "sandbox" in res.headers.get("Content-Security-Policy", "")
    assert res.headers.get("X-Content-Type-Options") == "nosniff"


def test_g2_immediate_revocation_across_ids_and_share_tokens(app):
    alice, _ = register_user(app, "alice@example.com", full_name="Alice")
    bob, _ = register_user(app, "bob@example.com", full_name="Bob")

    up = _upload_sample(alice, content=b"Top Secret Roadmap")
    doc_id = up.get_json()["document"]["id"]

    # Share with download access
    share_res = alice.post(
        f"/api/documents/{doc_id}/shares",
        json={"email": "bob@example.com", "permission": "download"},
    )
    assert share_res.status_code == 201
    share = share_res.get_json()["share"]
    share_id = share["id"]
    token_1 = share["share_token"]

    # Bob can view & download via doc ID and via share token
    view_res = bob.get(f"/api/documents/{doc_id}/view")
    assert view_res.status_code == 200
    assert view_res.data == b"Top Secret Roadmap"
    assert "no-store" in view_res.headers.get("Cache-Control", "")

    assert bob.get(f"/api/documents/{doc_id}/download").status_code == 200
    assert bob.get(f"/api/shares/{token_1}").status_code == 200
    assert bob.get(f"/api/shares/{token_1}/view").status_code == 200
    assert bob.get(f"/api/shares/{token_1}/download").status_code == 200

    # Alice revokes Bob immediately
    rev = alice.delete(f"/api/documents/{doc_id}/shares/{share_id}")
    assert rev.status_code == 200

    # Every access path fails IMMEDIATELY
    assert bob.get(f"/api/documents/{doc_id}").status_code == 403
    assert bob.get(f"/api/documents/{doc_id}/view").status_code == 403
    assert bob.get(f"/api/documents/{doc_id}/download").status_code == 403
    assert bob.get(f"/api/shares/{token_1}").status_code == 403
    assert bob.get(f"/api/shares/{token_1}/view").status_code == 403
    assert bob.get(f"/api/shares/{token_1}/download").status_code == 403
    assert bob.get("/api/documents").get_json()["shared_with_me"] == []

    # Re-sharing later issues a new token; the old revoked token stays dead
    reshare = alice.post(
        f"/api/documents/{doc_id}/shares",
        json={"email": "bob@example.com", "permission": "view"},
    )
    assert reshare.status_code == 201
    token_2 = reshare.get_json()["share"]["share_token"]
    assert token_2 != token_1
    assert bob.get(f"/api/shares/{token_1}/view").status_code == 403
    assert bob.get(f"/api/shares/{token_2}/view").status_code == 200


def test_g3_permission_levels_enforced_server_side(app):
    alice, _ = register_user(app, "alice@example.com", full_name="Alice")
    bob, _ = register_user(app, "bob@example.com", full_name="Bob")
    charlie, _ = register_user(app, "charlie@example.com", full_name="Charlie")

    doc_id = _upload_sample(alice).get_json()["document"]["id"]

    # Invalid permission rejected
    bad_perm = alice.post(
        f"/api/documents/{doc_id}/shares",
        json={"email": "bob@example.com", "permission": "admin"},
    )
    assert bad_perm.status_code == 400

    # Grant view-only
    share_res = alice.post(
        f"/api/documents/{doc_id}/shares",
        json={"email": "bob@example.com", "permission": "view"},
    )
    assert share_res.status_code == 201
    token = share_res.get_json()["share"]["share_token"]

    # View succeeds, download refused (403) via both doc ID and share token
    assert bob.get(f"/api/documents/{doc_id}/view").status_code == 200
    assert bob.get(f"/api/shares/{token}/view").status_code == 200
    assert bob.get(f"/api/documents/{doc_id}/download").status_code == 403
    assert bob.get(f"/api/shares/{token}/download").status_code == 403

    # Cross-user share token theft is refused even if Charlie guesses Bob's token
    assert charlie.get(f"/api/shares/{token}").status_code == 403
    assert charlie.get(f"/api/shares/{token}/view").status_code == 403

    # Bob cannot upgrade his own permission or share with Charlie
    assert (
        bob.post(
            f"/api/documents/{doc_id}/shares",
            json={"email": "bob@example.com", "permission": "download"},
        ).status_code
        == 403
    )
    assert (
        bob.post(
            f"/api/documents/{doc_id}/shares",
            json={"email": "charlie@example.com", "permission": "view"},
        ).status_code
        == 403
    )


def test_g4_owners_only_can_share_revoke_or_delete(app):
    alice, _ = register_user(app, "alice@example.com", full_name="Alice")
    bob, _ = register_user(app, "bob@example.com", full_name="Bob")
    charlie, _ = register_user(app, "charlie@example.com", full_name="Charlie")

    doc_id = _upload_sample(alice).get_json()["document"]["id"]
    share_id = alice.post(
        f"/api/documents/{doc_id}/shares",
        json={"email": "bob@example.com", "permission": "download"},
    ).get_json()["share"]["id"]

    # Even a user with 'download' permission (Bob) or an unshared user (Charlie)
    # cannot share, view share list, revoke, or delete the document
    for actor in (bob, charlie):
        assert actor.get(f"/api/documents/{doc_id}/shares").status_code == 403
        assert (
            actor.post(
                f"/api/documents/{doc_id}/shares",
                json={"email": "charlie@example.com", "permission": "view"},
            ).status_code
            == 403
        )
        assert actor.delete(f"/api/documents/{doc_id}/shares/{share_id}").status_code == 403
        assert (
            actor.post(
                f"/api/documents/{doc_id}/revoke",
                json={"email": "bob@example.com"},
            ).status_code
            == 403
        )
        assert actor.delete(f"/api/documents/{doc_id}").status_code == 403

    # Owner deletes document -> file removed from disk, audit trail preserved
    upload_dir = app.config["UPLOAD_DIR"]
    assert len(os.listdir(upload_dir)) == 1
    assert alice.delete(f"/api/documents/{doc_id}").status_code == 200
    assert len(os.listdir(upload_dir)) == 0

    # Audit log for deleted doc is still readable by owner and shows DELETE
    doc_audit = alice.get(f"/api/documents/{doc_id}/audit")
    assert doc_audit.status_code == 200
    actions = [entry["action"] for entry in doc_audit.get_json()["logs"]]
    assert "UPLOAD" in actions
    assert "SHARE" in actions
    assert "DELETE" in actions


def test_g5_audit_trail_completeness_scoping_and_tamper_evidence(app):
    alice, _ = register_user(app, "alice@example.com", full_name="Alice")
    bob, _ = register_user(app, "bob@example.com", full_name="Bob")

    doc_a = _upload_sample(alice, title="Alice Secret").get_json()["document"]["id"]
    doc_b = _upload_sample(bob, title="Bob Secret").get_json()["document"]["id"]

    share_id = alice.post(
        f"/api/documents/{doc_a}/shares",
        json={"email": "bob@example.com", "permission": "view"},
    ).get_json()["share"]["id"]
    assert bob.get(f"/api/documents/{doc_a}/view").status_code == 200
    assert bob.get(f"/api/documents/{doc_a}/download").status_code == 403
    assert alice.delete(f"/api/documents/{doc_a}/shares/{share_id}").status_code == 200

    # Alice sees all events on doc_a (including Bob's VIEW & ACCESS_DENIED), but NOT doc_b
    alice_logs = alice.get("/api/audit-logs").get_json()["logs"]
    alice_doc_ids = {row["document_id"] for row in alice_logs if row["document_id"]}
    assert doc_a in alice_doc_ids
    assert doc_b not in alice_doc_ids
    doc_a_actions = [row["action"] for row in alice_logs if row["document_id"] == doc_a]
    assert set(doc_a_actions) == {"UPLOAD", "SHARE", "VIEW", "ACCESS_DENIED", "REVOKE"}

    # Bob cannot read doc_a's audit log
    assert bob.get(f"/api/documents/{doc_a}/audit").status_code == 403

    # Admin can read all logs
    admin_client, login_res = login_user(app, "admin@trustvault.test", "AdminPassword123!")
    assert login_res.status_code == 200
    admin_logs = admin_client.get("/api/audit-logs").get_json()["logs"]
    admin_doc_ids = {row["document_id"] for row in admin_logs if row["document_id"]}
    assert doc_a in admin_doc_ids
    assert doc_b in admin_doc_ids

    # HTTP mutation endpoints do not exist
    assert alice.delete("/api/audit-logs/1").status_code in (404, 405)
    assert alice.put("/api/audit-logs/1", json={"action": "FAKE"}).status_code in (404, 405)
    assert alice.patch("/api/audit-logs/1", json={"action": "FAKE"}).status_code in (404, 405)

    # Hash chain verifies cleanly
    verify_res = alice.get("/api/audit-logs/verify")
    assert verify_res.status_code == 200
    assert verify_res.get_json()["valid"] is True

    # ORM-level and DB-trigger-level immutability checks
    with app.app_context():
        first = AuditLog.query.order_by(AuditLog.sequence_num.asc()).first()
        first.action = "TAMPERED"
        with pytest.raises(PermissionError):
            db.session.commit()
        db.session.rollback()

        with pytest.raises(Exception):
            db.session.execute(text("UPDATE audit_logs SET action = 'TAMPERED' WHERE id = 1"))
            db.session.commit()
        db.session.rollback()

        with pytest.raises(Exception):
            db.session.execute(text("DELETE FROM audit_logs WHERE id = 1"))
            db.session.commit()
        db.session.rollback()

        # Simulate offline raw tampering (bypassing trigger) to prove hash chain catches it
        db.session.execute(text("DROP TRIGGER trg_audit_logs_no_update"))
        db.session.execute(text("UPDATE audit_logs SET action = 'TAMPERED' WHERE sequence_num = 2"))
        db.session.commit()

        tamper_report = verify_audit_chain()
        assert tamper_report["valid"] is False
        assert tamper_report["broken_at_sequence"] == 2
