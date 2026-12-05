import io
import os
from app.models import Document
from tests.conftest import register_user


def test_e2ee_key_bundle_ciphertext_storage_and_wrapped_dek_sharing(app):
    # Alice registers with an E2EE public/wrapped-private key bundle
    alice = app.test_client()
    reg_a = alice.post(
        "/api/auth/register",
        json={
            "email": "alice-e2ee@example.com",
            "full_name": "Alice E2EE",
            "password": "StrongPassword123!",
            "public_key": '{"kty":"EC","crv":"P-256","x":"ax","y":"ay"}',
            "encrypted_private_key": '{"iv":"iv1","ct":"wrapped_pk_a"}',
            "key_salt": "c2FsdDE=",
        },
    )
    assert reg_a.status_code == 201
    user_a = reg_a.get_json()["user"]
    assert user_a["has_e2ee_keys"] is True
    assert user_a["encrypted_private_key"] == '{"iv":"iv1","ct":"wrapped_pk_a"}'

    # Bob registers without keys first (legacy path) and later initializes via PUT /api/auth/keys
    bob, user_b = register_user(app, "bob-e2ee@example.com", full_name="Bob E2EE")
    assert user_b["has_e2ee_keys"] is False

    # Uploading a JWK containing a private scalar 'd' into public_key must be rejected
    bad_keys = bob.put(
        "/api/auth/keys",
        json={
            "public_key": '{"kty":"EC","crv":"P-256","x":"bx","y":"by","d":"LEAKED"}',
            "encrypted_private_key": '{"iv":"iv2","ct":"wrapped_pk_b"}',
            "key_salt": "c2FsdDI=",
        },
    )
    assert bad_keys.status_code == 400

    put_keys = bob.put(
        "/api/auth/keys",
        json={
            "public_key": '{"kty":"EC","crv":"P-256","x":"bx","y":"by"}',
            "encrypted_private_key": '{"iv":"iv2","ct":"wrapped_pk_b"}',
            "key_salt": "c2FsdDI=",
        },
    )
    assert put_keys.status_code == 200
    assert put_keys.get_json()["user"]["has_e2ee_keys"] is True

    # Alice looks up Bob's public key only (private key bundle is never exposed)
    pub_res = alice.get("/api/auth/public-key?email=bob-e2ee@example.com")
    assert pub_res.status_code == 200
    pub_json = pub_res.get_json()
    assert pub_json["public_key"] == '{"kty":"EC","crv":"P-256","x":"bx","y":"by"}'
    assert "encrypted_private_key" not in pub_json

    # E2EE upload missing IV/wrapped DEK is rejected
    bad_up = alice.post(
        "/api/documents",
        data={
            "is_e2ee": "true",
            "file": (io.BytesIO(b"CIPHERTEXT_ONLY"), "encrypted.bin"),
        },
        content_type="multipart/form-data",
    )
    assert bad_up.status_code == 400

    # Alice encrypts original PDF locally with unique DEK and uploads ciphertext
    ciphertext_bytes = b"\x9f\x02\xab\x11ENCRYPTED_PAYLOAD"
    up_res = alice.post(
        "/api/documents",
        data={
            "title": "Board Financials",
            "original_filename": "board-financials.pdf",
            "mime_type": "application/pdf",
            "is_e2ee": "true",
            "encryption_iv": "random12byteiv==",
            "owner_wrapped_dek": '{"iv":"wiv","ct":"wrapped_unique_dek_owner"}',
            "plaintext_sha256": "a" * 64,
            "file": (io.BytesIO(ciphertext_bytes), "encrypted.bin"),
        },
        content_type="multipart/form-data",
    )
    assert up_res.status_code == 201, up_res.get_json()
    doc = up_res.get_json()["document"]
    assert doc["is_e2ee"] is True
    assert "encryption_alg" not in doc
    assert doc["original_filename"] == "board-financials.pdf"
    assert doc["mime_type"] == "application/pdf"

    # Server storage holds strictly ciphertext bytes and /view serves application/octet-stream
    with app.app_context():
        stored = db_doc = app.extensions["sqlalchemy"].session.get(Document, doc["id"])
        disk_path = os.path.join(app.config["UPLOAD_DIR"], db_doc.storage_filename)
        with open(disk_path, "rb") as f:
            assert f.read() == ciphertext_bytes

    view_res = alice.get(f"/api/documents/{doc['id']}/view")
    assert view_res.status_code == 200
    assert view_res.mimetype == "application/octet-stream"
    assert view_res.data == ciphertext_bytes

    dl_res = alice.get(f"/api/documents/{doc['id']}/download")
    assert dl_res.status_code == 200
    assert dl_res.mimetype == "application/octet-stream"
    assert dl_res.data == ciphertext_bytes

    # Sharing an E2EE document without wrapped DEK fails cleanly
    bad_share = alice.post(
        f"/api/documents/{doc['id']}/shares",
        json={"email": "bob-e2ee@example.com", "permission": "view"},
    )
    assert bad_share.status_code == 400

    # Alice wraps unique DEK with Bob's public key and shares
    ok_share = alice.post(
        f"/api/documents/{doc['id']}/shares",
        json={
            "email": "bob-e2ee@example.com",
            "permission": "view",
            "encrypted_dek": '{"iv":"siv","ct":"wrapped_unique_dek_for_bob"}',
            "key_sender_public_key": user_a["public_key"],
        },
    )
    assert ok_share.status_code == 201

    bob_list = bob.get("/api/documents").get_json()["shared_with_me"]
    assert len(bob_list) == 1
    assert bob_list[0]["encrypted_dek"] == '{"iv":"siv","ct":"wrapped_unique_dek_for_bob"}'
    assert bob_list[0]["key_sender_public_key"] == user_a["public_key"]

    # Creating a share link for an E2EE document stores link-wrapped DEK
    link_res = alice.post(
        f"/api/documents/{doc['id']}/links",
        json={
            "permission": "view",
            "encrypted_dek": '{"iv":"liv","ct":"wrapped_unique_dek_for_link"}',
        },
    )
    assert link_res.status_code == 201
    token = link_res.get_json()["link"]["link_token"]

    resolved = bob.get(f"/api/shares/{token}").get_json()["document"]
    assert "owner_wrapped_dek" not in resolved
    assert resolved["is_e2ee"] is True
    assert resolved["encrypted_dek"] == '{"iv":"liv","ct":"wrapped_unique_dek_for_link"}'
    assert resolved["permission"] == "view"

    bob_meta = bob.get(f"/api/documents/{doc['id']}").get_json()["document"]
    assert "owner_wrapped_dek" not in bob_meta
    assert bob_meta["encrypted_dek"] == '{"iv":"siv","ct":"wrapped_unique_dek_for_bob"}'

    # Access-key protected share works even for a recipient without an initialized public key
    carol, user_c = register_user(app, "carol-ak@example.com", full_name="Carol AK")
    assert user_c["has_e2ee_keys"] is False
    ak_share = alice.post(
        f"/api/documents/{doc['id']}/shares",
        json={
            "email": "carol-ak@example.com",
            "permission": "view",
            "encrypted_dek": '{"v":2,"k":"ak","iv":"akiv","ct":"wrapped_with_access_key"}',
        },
    )
    assert ak_share.status_code == 201
    ak_token = ak_share.get_json()["share"]["share_token"]
    carol_resolved = carol.get(f"/api/shares/{ak_token}").get_json()["document"]
    assert carol_resolved["encrypted_dek"] == '{"v":2,"k":"ak","iv":"akiv","ct":"wrapped_with_access_key"}'
    assert carol_resolved.get("key_sender_public_key") is None
