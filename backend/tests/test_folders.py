import io
import os
from tests.conftest import register_user


def test_folder_hierarchy_create_upload_browse_and_delete(app):
    alice, _ = register_user(app, "alice@example.com", full_name="Alice")

    # Create parent and nested child folder
    f1 = alice.post("/api/folders", json={"name": "Confidential"}).get_json()["folder"]
    f2 = alice.post(
        "/api/folders", json={"name": "Q4 Reports", "parent_id": f1["id"]}
    ).get_json()["folder"]

    # Upload one file at root and one inside Q4 Reports
    root_doc = alice.post(
        "/api/documents",
        data={"title": "Root Note", "file": (io.BytesIO(b"root"), "root.txt")},
        content_type="multipart/form-data",
    ).get_json()["document"]

    sub_doc = alice.post(
        "/api/documents",
        data={
            "title": "Q4 Numbers",
            "folder_id": f2["id"],
            "file": (io.BytesIO(b"secret q4"), "q4.txt"),
        },
        content_type="multipart/form-data",
    ).get_json()["document"]

    assert root_doc["folder_id"] is None
    assert sub_doc["folder_id"] == f2["id"]

    # Browse root shows Confidential folder and Root Note only
    root_browse = alice.get("/api/folders/browse").get_json()
    assert [f["name"] for f in root_browse["folders"]] == ["Confidential"]
    assert [d["title"] for d in root_browse["documents"]] == ["Root Note"]
    assert root_browse["breadcrumbs"] == [{"id": None, "name": "My Vault"}]

    # Browse Q4 Reports via UUID and via named path /api/folders/vault/Confidential/Q4%20Reports
    sub_browse = alice.get(f"/api/folders/browse?folder_id={f2['id']}").get_json()
    path_browse = alice.get("/api/folders/vault/Confidential/Q4%20Reports")
    assert path_browse.status_code == 200
    assert path_browse.get_json()["current_folder"]["id"] == f2["id"]
    assert path_browse.get_json()["current_path"] == "Confidential/Q4 Reports"
    assert [b["name"] for b in sub_browse["breadcrumbs"]] == [
        "My Vault",
        "Confidential",
        "Q4 Reports",
    ]
    assert sub_browse["folders"] == []
    assert [d["title"] for d in sub_browse["documents"]] == ["Q4 Numbers"]

    # Delete parent folder -> cascades child folder + shreds Q4 Numbers from disk
    assert len(os.listdir(app.config["UPLOAD_DIR"])) == 2
    del_res = alice.delete(f"/api/folders/{f1['id']}")
    assert del_res.status_code == 200
    assert len(os.listdir(app.config["UPLOAD_DIR"])) == 1


def test_folder_access_strictly_owner_only(app):
    alice, _ = register_user(app, "alice@example.com", full_name="Alice")
    bob, _ = register_user(app, "bob@example.com", full_name="Bob")

    alice_folder = alice.post("/api/folders", json={"name": "Alice Private"}).get_json()["folder"]

    # Bob cannot browse, create inside, upload into, rename, or delete Alice's folder
    assert bob.get(f"/api/folders/browse?folder_id={alice_folder['id']}").status_code == 403
    assert bob.get("/api/folders/vault/Alice%20Private").status_code == 404
    assert (
        bob.post(
            "/api/folders",
            json={"name": "Intrusion", "parent_id": alice_folder["id"]},
        ).status_code
        == 403
    )
    assert (
        bob.post(
            "/api/documents",
            data={
                "title": "Injected",
                "folder_id": alice_folder["id"],
                "file": (io.BytesIO(b"bad"), "bad.txt"),
            },
            content_type="multipart/form-data",
        ).status_code
        == 403
    )
    assert (
        bob.patch(
            f"/api/folders/{alice_folder['id']}",
            json={"name": "Hacked"},
        ).status_code
        == 403
    )
    assert bob.delete(f"/api/folders/{alice_folder['id']}").status_code == 403


def test_trash_bin_restore_empty_and_permanent_delete(app):
    alice, _ = register_user(app, "alice-trash@example.com", full_name="Alice Trash")
    bob, _ = register_user(app, "bob-trash@example.com", full_name="Bob Trash")

    d1 = alice.post(
        "/api/documents",
        data={"title": "Keep In Trash", "file": (io.BytesIO(b"trash me"), "t1.txt")},
        content_type="multipart/form-data",
    ).get_json()["document"]
    d2 = alice.post(
        "/api/documents",
        data={"title": "Perm Delete Me", "file": (io.BytesIO(b"burn me"), "t2.txt")},
        content_type="multipart/form-data",
    ).get_json()["document"]

    # Share d1 with Bob, then move d1 to Trash -> Bob loses access immediately
    assert alice.post(f"/api/documents/{d1['id']}/shares", json={"email": "bob-trash@example.com", "permission": "view"}).status_code == 201
    assert bob.get(f"/api/documents/{d1['id']}/view").status_code == 200

    # Non-owner cannot trash or restore
    assert bob.post(f"/api/documents/{d1['id']}/trash").status_code == 403
    assert bob.post(f"/api/documents/{d1['id']}/restore").status_code == 403

    tr = alice.post(f"/api/documents/{d1['id']}/trash")
    assert tr.status_code == 200
    assert bob.get(f"/api/documents/{d1['id']}/view").status_code == 403
    assert alice.get(f"/api/documents/{d1['id']}/view").status_code == 403

    vault = alice.get("/api/folders/vault").get_json()
    assert [d["id"] for d in vault["documents"]] == [d2["id"]]
    assert [d["id"] for d in vault["trashed_documents"]] == [d1["id"]]
    assert vault["stats"]["trashed_count"] == 1

    # Restore d1 -> returns to Vault and Bob regains access
    res_restore = alice.post(f"/api/documents/{d1['id']}/restore")
    assert res_restore.status_code == 200
    assert bob.get(f"/api/documents/{d1['id']}/view").status_code == 200
    assert alice.get("/api/documents/trash").get_json()["documents"] == []

    # Permanent delete d2 directly from options (bypasses trash & deletes blob)
    assert len(os.listdir(app.config["UPLOAD_DIR"])) == 2
    assert alice.delete(f"/api/documents/{d2['id']}").status_code == 200
    assert len(os.listdir(app.config["UPLOAD_DIR"])) == 1

    # Trash d1 then Empty Trash -> permanently destroys remaining blob
    assert alice.post(f"/api/documents/{d1['id']}/trash").status_code == 200
    emp = alice.delete("/api/documents/trash")
    assert emp.status_code == 200
    assert emp.get_json()["deleted_count"] == 1
    assert len(os.listdir(app.config["UPLOAD_DIR"])) == 0


def test_copy_and_move_document_across_folders(app):
    alice, _ = register_user(app, "alice-copy@example.com", full_name="Alice Copy")
    bob, _ = register_user(app, "bob-copy@example.com", full_name="Bob Copy")

    target_folder = alice.post("/api/folders", json={"name": "Copies"}).get_json()["folder"]
    doc = alice.post(
        "/api/documents",
        data={"title": "Contract", "file": (io.BytesIO(b"signed contract"), "contract.txt")},
        content_type="multipart/form-data",
    ).get_json()["document"]

    # Copying in the same folder prefixes "Copy of "
    same_folder_copy = alice.post(f"/api/documents/{doc['id']}/copy", json={"folder_id": None})
    assert same_folder_copy.status_code == 201
    copy1 = same_folder_copy.get_json()["document"]
    assert copy1["id"] != doc["id"]
    assert copy1["title"] == "Copy of Contract"
    assert copy1["folder_id"] is None

    # Copying into another folder keeps original title and duplicates the blob independently
    folder_copy = alice.post(
        f"/api/documents/{doc['id']}/copy",
        json={"folder_id": target_folder["id"]},
    )
    assert folder_copy.status_code == 201
    copy2 = folder_copy.get_json()["document"]
    assert copy2["title"] == "Contract"
    assert copy2["folder_id"] == target_folder["id"]
    assert len(os.listdir(app.config["UPLOAD_DIR"])) == 3

    # Non-owner cannot copy Alice's file
    assert bob.post(f"/api/documents/{doc['id']}/copy", json={}).status_code == 403

    # Moving (Cut + Paste) updates folder_id without leaving a duplicate
    moved = alice.patch(
        f"/api/documents/{copy1['id']}",
        json={"folder_id": target_folder["id"]},
    )
    assert moved.status_code == 200
    assert moved.get_json()["document"]["folder_id"] == target_folder["id"]
    assert len(os.listdir(app.config["UPLOAD_DIR"])) == 3
