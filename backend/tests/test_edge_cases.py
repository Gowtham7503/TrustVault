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
