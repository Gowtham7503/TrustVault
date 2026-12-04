import io
from tests.conftest import register_user


TEN_MB = 10 * 1024 * 1024
HUNDRED_MB = 100 * 1024 * 1024


def _upload_bytes(client, payload: bytes, filename: str = "blob.bin", title: str = "Blob"):
    return client.post(
        "/api/documents",
        data={
            "title": title,
            "file": (io.BytesIO(payload), filename),
        },
        content_type="multipart/form-data",
    )


def test_single_file_10mb_limit_enforced(app):
    alice, _ = register_user(app, "alice-limit@example.com", full_name="Alice")

    # Exact 10 MB file is allowed
    exact_res = _upload_bytes(alice, b"a" * TEN_MB, filename="exact10.bin", title="Exact 10 MB")
    assert exact_res.status_code == 201, exact_res.get_json()

    # 10 MB + 1 byte is rejected with 413
    too_big = _upload_bytes(alice, b"b" * (TEN_MB + 1), filename="over10.bin", title="Over 10 MB")
    assert too_big.status_code == 413
    assert "10 MB" in too_big.get_json()["error"]


def test_user_100mb_storage_quota_and_isolation(app):
    alice, _ = register_user(app, "alice-quota@example.com", full_name="Alice")
    bob, _ = register_user(app, "bob-quota@example.com", full_name="Bob")

    uploaded_ids = []
    chunk = b"x" * TEN_MB
    for idx in range(10):
        res = _upload_bytes(alice, chunk, filename=f"part-{idx}.bin", title=f"Part {idx}")
        assert res.status_code == 201, res.get_json()
        uploaded_ids.append(res.get_json()["document"]["id"])

    browse = alice.get("/api/folders/browse")
    assert browse.status_code == 200
    stats = browse.get_json()["stats"]
    assert stats["used_bytes"] == HUNDRED_MB
    assert stats["quota_bytes"] == HUNDRED_MB
    assert stats["max_file_bytes"] == TEN_MB
    assert stats["remaining_bytes"] == 0

    # Any further upload for Alice exceeds 100 MB
    over_quota = _upload_bytes(alice, b"tiny-extra", filename="extra.txt", title="Extra")
    assert over_quota.status_code == 413
    assert "100 MB" in over_quota.get_json()["error"]

    # Bob still has his own independent 100 MB quota
    bob_res = _upload_bytes(bob, b"bob-file", filename="bob.txt", title="Bob Doc")
    assert bob_res.status_code == 201

    # Deleting one of Alice's 10 MB files frees space immediately
    del_res = alice.delete(f"/api/documents/{uploaded_ids[0]}")
    assert del_res.status_code == 200

    after_del = _upload_bytes(alice, b"replacement-file", filename="rep.txt", title="Replacement")
    assert after_del.status_code == 201
