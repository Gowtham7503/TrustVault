import io
from datetime import datetime, timedelta, timezone
from app import db
from app.models import DocumentShare, DocumentShareLink
from tests.conftest import register_user


def _upload(client, filename="contract.txt", content=b"Top secret link-only contract", title="Contract"):
    return client.post(
        "/api/documents",
        data={
            "title": title,
            "file": (io.BytesIO(content), filename),
        },
        content_type="multipart/form-data",
    )


def test_file_share_link_lifecycle_isolation_and_permissions(app):
    alice, _ = register_user(app, "alice-links@example.com", full_name="Alice")
    other, _ = register_user(app, "other-links@example.com", full_name="Other")
    anon = app.test_client()

    up1 = _upload(alice, filename="shared-only.txt", content=b"Link shared body", title="Shared Doc")
    assert up1.status_code == 201
    doc1_id = up1.get_json()["document"]["id"]

    up2 = _upload(alice, filename="private.txt", content=b"Private sibling", title="Private Sibling")
    assert up2.status_code == 201
    doc2_id = up2.get_json()["document"]["id"]

    # Non-owner cannot create or list share links
    assert other.get(f"/api/documents/{doc1_id}/links").status_code == 403
    assert other.post(f"/api/documents/{doc1_id}/links", json={"permission": "view"}).status_code == 403

    # Alice creates a view-only share link for doc1
    create_res = alice.post(
        f"/api/documents/{doc1_id}/links",
        json={"permission": "view", "label": "Partner preview"},
    )
    assert create_res.status_code == 201
    link = create_res.get_json()["link"]
    token = link["link_token"]
    assert link["permission"] == "view"
    assert link["is_active"] is True

    # Unauthenticated visitor is rejected with 401 (triggers redirect to /login?next=/shared/<token>)
    assert anon.get(f"/api/shares/{token}").status_code == 401
    assert anon.get(f"/api/shares/{token}/view").status_code == 401

    # Even when the owner previews their own view-only share link, it enforces view-only (no download)
    owner_preview = alice.get(f"/api/shares/{token}")
    assert owner_preview.status_code == 200
    assert owner_preview.get_json()["document"]["permission"] == "view"
    assert alice.get(f"/api/shares/{token}/download").status_code == 403

    # Person without the link (or trying direct ID endpoints) still cannot access doc1 or doc2
    assert other.get(f"/api/documents/{doc1_id}").status_code == 403
    assert other.get(f"/api/documents/{doc1_id}/view").status_code == 403
    assert other.get(f"/api/documents/{doc2_id}").status_code == 403
    assert other.get("/api/documents").get_json()["shared_with_me"] == []

    # Newly registered user who received the link logs in and opens it
    recipient, _ = register_user(app, "newcomer@example.com", full_name="Newcomer")
    meta = recipient.get(f"/api/shares/{token}")
    assert meta.status_code == 200
    assert meta.get_json()["document"]["id"] == doc1_id
    assert meta.get_json()["document"]["permission"] == "view"

    view_res = recipient.get(f"/api/shares/{token}/view")
    assert view_res.status_code == 200
    assert view_res.data == b"Link shared body"

    # View-only link blocks download, and recipient still cannot touch Alice's other file
    assert recipient.get(f"/api/shares/{token}/download").status_code == 403
    assert recipient.get(f"/api/documents/{doc2_id}/view").status_code == 403

    # Owner upgrades link permission to download
    patch_res = alice.patch(
        f"/api/documents/{doc1_id}/links/{link['id']}",
        json={"permission": "download"},
    )
    assert patch_res.status_code == 200
    dl_res = recipient.get(f"/api/shares/{token}/download")
    assert dl_res.status_code == 200
    assert dl_res.data == b"Link shared body"

    # Owner revokes link -> immediately blocked
    rev_res = alice.delete(f"/api/documents/{doc1_id}/links/{link['id']}")
    assert rev_res.status_code == 200
    assert rev_res.get_json()["link"]["is_active"] is False

    assert recipient.get(f"/api/shares/{token}").status_code == 403
    assert recipient.get(f"/api/shares/{token}/view").status_code == 403
    assert recipient.get(f"/api/shares/{token}/download").status_code == 403


def test_share_link_expiration_and_max_views_limits(app):
    owner, _ = register_user(app, "limits-owner@example.com", full_name="Limits Owner")
    viewer, _ = register_user(app, "limits-viewer@example.com", full_name="Limits Viewer")

    up = _upload(owner, filename="once.txt", content=b"Read once secret", title="Once Doc")
    assert up.status_code == 201
    doc_id = up.get_json()["document"]["id"]

    # Reject non-positive limits
    assert (
        owner.post(f"/api/documents/{doc_id}/links", json={"permission": "view", "max_views": 0}).status_code
        == 400
    )
    assert (
        owner.post(f"/api/documents/{doc_id}/links", json={"permission": "view", "expires_in_hours": -2}).status_code
        == 400
    )

    # Create link with max_views=1 and expires_in_hours=24
    res = owner.post(
        f"/api/documents/{doc_id}/links",
        json={"permission": "view", "max_views": 1, "expires_in_hours": 24},
    )
    assert res.status_code == 201
    link = res.get_json()["link"]
    token = link["link_token"]
    assert link["max_views"] == 1
    assert link["view_count"] == 0
    assert link["expires_at"] is not None

    # First view succeeds and increments view_count
    v1 = viewer.get(f"/api/shares/{token}/view")
    assert v1.status_code == 200
    assert v1.data == b"Read once secret"

    # Second view & resolve immediately refused with 403
    v2 = viewer.get(f"/api/shares/{token}/view")
    assert v2.status_code == 403
    assert viewer.get(f"/api/shares/{token}").status_code == 403

    # Expired link test
    res2 = owner.post(
        f"/api/documents/{doc_id}/links",
        json={"permission": "view", "expires_in_hours": 1},
    )
    assert res2.status_code == 201
    lk2 = res2.get_json()["link"]
    with app.app_context():
        db_link = db.session.get(DocumentShareLink, lk2["id"])
        db_link.expires_at = datetime.now(timezone.utc) - timedelta(minutes=5)
        db.session.commit()

    exp_res = viewer.get(f"/api/shares/{lk2['link_token']}")
    assert exp_res.status_code == 403
    assert "revoked or unauthorized" in exp_res.get_json()["error"].lower()

    # Owner's link listing reports expiration status
    links_list = owner.get(f"/api/documents/{doc_id}/links").get_json()["links"]
    lk2_entry = next(lk for lk in links_list if lk["id"] == lk2["id"])
    assert lk2_entry["is_expired"] is True
    assert lk2_entry["is_active"] is False


def test_email_check_profile_notifications_and_save_to_vault(app):
    alice, _ = register_user(app, "alice-notif@example.com", full_name="Alice Sender")
    bob, _ = register_user(app, "bob-notif@example.com", full_name="Bob Receiver")

    # Checking unknown email returns 404 from database lookup
    missing = alice.get("/api/auth/public-key?email=nobody-in-db@example.com")
    assert missing.status_code == 404

    found = alice.get("/api/auth/public-key?email=bob-notif@example.com")
    assert found.status_code == 200
    assert found.get_json()["email"] == "bob-notif@example.com"

    # Alice uploads two files: one view-only share, one download-permitted share
    up_view = _upload(alice, filename="photo.png", content=b"PNG_VIEW_DATA", title="Confidential Photo")
    assert up_view.status_code == 201
    doc_view_id = up_view.get_json()["document"]["id"]

    up_dl = _upload(alice, filename="report.txt", content=b"FULL_COPY_DATA", title="Quarterly Report")
    assert up_dl.status_code == 201
    doc_dl_id = up_dl.get_json()["document"]["id"]

    # Share both directly by email -> Bob receives unread notifications on profile
    s_view = alice.post(f"/api/documents/{doc_view_id}/shares", json={"email": "bob-notif@example.com", "permission": "view"})
    assert s_view.status_code == 201
    s_view_id = s_view.get_json()["share"]["id"]

    s_dl = alice.post(f"/api/documents/{doc_dl_id}/shares", json={"email": "bob-notif@example.com", "permission": "download"})
    assert s_dl.status_code == 201

    notif_res = bob.get("/api/notifications")
    assert notif_res.status_code == 200
    notif_data = notif_res.get_json()
    assert notif_data["unread_count"] == 2
    assert len(notif_data["notifications"]) == 2
    assert notif_data["notifications"][0]["is_active_share"] is True

    # Mark first notification read -> unread count drops to 1
    first_notif_id = notif_data["notifications"][0]["id"]
    assert bob.post(f"/api/notifications/{first_notif_id}/read").status_code == 200
    assert bob.get("/api/notifications").get_json()["unread_count"] == 1

    # Bob saves view-only file to his vault -> creates live revocable shortcut (no copy)
    save_view = bob.post(f"/api/documents/{doc_view_id}/save-to-vault", json={})
    assert save_view.status_code == 201
    assert save_view.get_json()["mode"] == "shortcut"

    # Bob saves download-permitted file to his vault -> creates independent owned copy
    save_dl = bob.post(f"/api/documents/{doc_dl_id}/save-to-vault", json={})
    assert save_dl.status_code == 201
    assert save_dl.get_json()["mode"] == "copy"
    copied_id = save_dl.get_json()["document"]["id"]
    assert copied_id != doc_dl_id

    vault = bob.get("/api/folders/vault").get_json()
    assert any(d["id"] == copied_id for d in vault["documents"])
    assert any(sc["id"] == doc_view_id and sc["is_shortcut"] is True for sc in vault["shared_vault_items"])

    # When Alice revokes Bob's view-only share, shortcut immediately vanishes from Bob's vault
    assert alice.delete(f"/api/documents/{doc_view_id}/shares/{s_view_id}").status_code == 200
    vault_after = bob.get("/api/folders/vault").get_json()
    assert not any(sc["id"] == doc_view_id for sc in vault_after["shared_vault_items"])
    # Independent copy saved when download was permitted remains in Bob's vault
    assert any(d["id"] == copied_id for d in vault_after["documents"])

    # Read-all clears remaining unread alerts
    assert bob.post("/api/notifications/read-all").status_code == 200
    assert bob.get("/api/notifications").get_json()["unread_count"] == 0

    # Clear-all deletes all notifications for the current user only
    assert bob.delete("/api/notifications").status_code == 200
    bob_notifs = bob.get("/api/notifications").get_json()
    assert bob_notifs["notifications"] == []
    assert bob_notifs["unread_count"] == 0


def test_email_share_expiration_and_view_once_limit(app):
    alice, _ = register_user(app, "alice-email-lim@example.com", full_name="Alice Limits")
    bob, _ = register_user(app, "bob-email-lim@example.com", full_name="Bob Limits")

    up1 = _upload(alice, filename="once-email.txt", content=b"Once via email", title="Once Email Doc")
    assert up1.status_code == 201
    doc1_id = up1.get_json()["document"]["id"]

    # Reject invalid limits on email share
    assert (
        alice.post(
            f"/api/documents/{doc1_id}/shares",
            json={"email": "bob-email-lim@example.com", "permission": "view", "max_views": 0},
        ).status_code
        == 400
    )

    # Grant view-once email share
    res1 = alice.post(
        f"/api/documents/{doc1_id}/shares",
        json={"email": "bob-email-lim@example.com", "permission": "view", "max_views": 1, "expires_in_hours": 24},
    )
    assert res1.status_code == 201
    sh1 = res1.get_json()["share"]
    assert sh1["max_views"] == 1
    assert sh1["view_count"] == 0
    assert sh1["expires_at"] is not None

    # First view succeeds
    assert bob.get(f"/api/documents/{doc1_id}/view").status_code == 200
    # Second view via doc ID and share token immediately blocked
    assert bob.get(f"/api/documents/{doc1_id}/view").status_code == 403
    assert bob.get(f"/api/shares/{sh1['share_token']}").status_code == 403
    assert bob.get("/api/documents").get_json()["shared_with_me"] == []

    # Test expired email share
    up2 = _upload(alice, filename="exp-email.txt", content=b"Expired email body", title="Expired Email Doc")
    doc2_id = up2.get_json()["document"]["id"]
    res2 = alice.post(
        f"/api/documents/{doc2_id}/shares",
        json={"email": "bob-email-lim@example.com", "permission": "view", "expires_in_hours": 1},
    )
    assert res2.status_code == 201
    sh2 = res2.get_json()["share"]
    with app.app_context():
        db_share = db.session.get(DocumentShare, sh2["id"])
        db_share.expires_at = datetime.now(timezone.utc) - timedelta(minutes=5)
        db.session.commit()

    assert bob.get(f"/api/documents/{doc2_id}/view").status_code == 403
    assert bob.get(f"/api/shares/{sh2['share_token']}").status_code == 403
    shares_list = alice.get(f"/api/documents/{doc2_id}/shares").get_json()["shares"]
    assert shares_list[0]["is_expired"] is True
    assert shares_list[0]["is_active"] is False


def test_live_access_status_endpoints_and_patch_share_sync(app):
    alice, _ = register_user(app, "alice-live@example.com", full_name="Alice Live")
    bob, _ = register_user(app, "bob-live@example.com", full_name="Bob Live")

    up = _upload(alice, filename="live.txt", content=b"Live sync file", title="Live Doc")
    doc_id = up.get_json()["document"]["id"]

    s_res = alice.post(
        f"/api/documents/{doc_id}/shares",
        json={"email": "bob-live@example.com", "permission": "view"},
    )
    assert s_res.status_code == 201
    share_id = s_res.get_json()["share"]["id"]
    share_token = s_res.get_json()["share"]["share_token"]

    # Initial live access status reports view
    st1 = bob.get(f"/api/documents/{doc_id}/access-status").get_json()
    assert st1["active"] is True
    assert st1["permission"] == "view"

    st1_tok = bob.get(f"/api/shares/{share_token}/access-status").get_json()
    assert st1_tok["active"] is True
    assert st1_tok["permission"] == "view"

    # Owner switches permission live via PATCH -> status immediately reflects download
    upd = alice.patch(
        f"/api/documents/{doc_id}/shares/{share_id}",
        json={"permission": "download"},
    )
    assert upd.status_code == 200
    st2 = bob.get(f"/api/documents/{doc_id}/access-status").get_json()
    assert st2["active"] is True
    assert st2["permission"] == "download"

    # Revoke -> access-status immediately reports revoked=True without spamming ACCESS_DENIED audit logs
    assert alice.delete(f"/api/documents/{doc_id}/shares/{share_id}").status_code == 200
    st3 = bob.get(f"/api/documents/{doc_id}/access-status").get_json()
    assert st3["active"] is False
    assert st3["revoked"] is True

    st3_tok = bob.get(f"/api/shares/{share_token}/access-status").get_json()
    assert st3_tok["active"] is False
    assert st3_tok["revoked"] is True

    audit_actions = [e["action"] for e in alice.get(f"/api/documents/{doc_id}/audit").get_json()["logs"]]
    assert "ACCESS_DENIED" not in audit_actions


def test_opening_shared_file_clears_unread_notification_automatically(app):
    alice, _ = register_user(app, "alice-autonotif@example.com", full_name="Alice AutoNotif")
    bob, _ = register_user(app, "bob-autonotif@example.com", full_name="Bob AutoNotif")

    up = _upload(alice, filename="brief.txt", content=b"Auto clear alert payload", title="Auto Clear Doc")
    assert up.status_code == 201
    doc_id = up.get_json()["document"]["id"]

    share_res = alice.post(
        f"/api/documents/{doc_id}/shares",
        json={"email": "bob-autonotif@example.com", "permission": "view"},
    )
    assert share_res.status_code == 201
    assert bob.get("/api/notifications").get_json()["unread_count"] == 1

    # Bob opens the shared document directly without clicking the notification menu
    assert bob.get(f"/api/documents/{doc_id}/view").status_code == 200
    assert bob.get("/api/notifications").get_json()["unread_count"] == 0


def test_saving_download_and_view_links_of_same_file_into_two_folders(app):
    alice, _ = register_user(app, "alice-twofold@example.com", full_name="Alice TwoFold")
    bob, _ = register_user(app, "bob-twofold@example.com", full_name="Bob TwoFold")

    up = _upload(alice, filename="pic.png", content=b"PNG_IMAGE_BYTES", title="Shared Picture")
    assert up.status_code == 201
    doc_id = up.get_json()["document"]["id"]

    # Create two separate share links for the same picture with different permissions
    dl_link = alice.post(f"/api/documents/{doc_id}/links", json={"permission": "download", "label": "DL"})
    view_link = alice.post(f"/api/documents/{doc_id}/links", json={"permission": "view", "label": "View"})
    assert dl_link.status_code == 201
    assert view_link.status_code == 201
    dl_token = dl_link.get_json()["link"]["link_token"]
    view_token = view_link.get_json()["link"]["link_token"]

    # Bob creates two folders in his Vault and saves the download copy in Folder A and view-only shortcut in Folder B
    fa = bob.post("/api/folders", json={"name": "View And Download"})
    fb = bob.post("/api/folders", json={"name": "View Only"})
    assert fa.status_code == 201
    assert fb.status_code == 201
    fa_id = fa.get_json()["folder"]["id"]
    fb_id = fb.get_json()["folder"]["id"]

    s1 = bob.post(f"/api/shares/{dl_token}/save-to-vault", json={"folder_id": fa_id})
    s2 = bob.post(f"/api/shares/{view_token}/save-to-vault", json={"folder_id": fb_id})
    assert s1.status_code == 201
    assert s2.status_code == 201

    # Browsing root vault and both folders must succeed without AttributeError 500
    root_vault = bob.get("/api/folders/vault")
    assert root_vault.status_code == 200
    assert len(root_vault.get_json()["all_shared_vault_items"]) == 1
    assert root_vault.get_json()["all_shared_vault_items"][0]["permission"] == "view"

    folder_a = bob.get("/api/folders/vault/View%20And%20Download")
    assert folder_a.status_code == 200
    assert any(d["title"] == "Shared Picture" for d in folder_a.get_json()["documents"])

    folder_b = bob.get("/api/folders/vault/View%20Only")
    assert folder_b.status_code == 200
    assert any(sc["title"] == "Shared Picture" and sc["permission"] == "view" for sc in folder_b.get_json()["shared_vault_items"])






