import io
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
