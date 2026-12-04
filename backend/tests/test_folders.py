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
