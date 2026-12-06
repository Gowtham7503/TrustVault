from datetime import datetime, timezone
from urllib.parse import unquote
from flask import Blueprint, g, jsonify, request
from sqlalchemy import func, or_
from ..extensions import db
from ..models import Document, DocumentShare, DocumentShareLink, Folder, VaultSavedShare
from ..services.audit_service import record_audit_event
from ..services.auth_service import require_auth
from ..services.storage_service import delete_stored_file, get_user_storage_summary

folders_bp = Blueprint("folders", __name__, url_prefix="/api/folders")


def _client_ip() -> str:
    ip = request.headers.get("X-Forwarded-For", request.remote_addr or "")
    return ip.split(",")[0].strip() if "," in ip else ip


def _build_breadcrumbs(folder):
    trail = []
    visited = set()
    curr = folder
    while curr and curr.id not in visited:
        visited.add(curr.id)
        trail.append({"id": curr.id, "name": curr.name})
        curr = curr.parent
    trail.reverse()
    return [{"id": None, "name": "My Vault"}] + trail


def _collect_subtree_documents(folder: Folder):
    docs = list(folder.documents.all())
    for child in folder.children.all():
        docs.extend(_collect_subtree_documents(child))
    return docs


def _browse_folder_response(user, current_folder):
    folder_id = current_folder.id if current_folder else None
    child_folders = (
        Folder.query.filter_by(owner_id=user.id, parent_id=folder_id)
        .order_by(Folder.name.asc())
        .all()
    )
    docs_in_folder = (
        Document.query.filter_by(owner_id=user.id, folder_id=folder_id)
        .filter(Document.trashed_at.is_(None))
        .order_by(Document.created_at.desc())
        .all()
    )
    all_owner_folders = (
        Folder.query.filter_by(owner_id=user.id)
        .order_by(Folder.name.asc())
        .all()
    )

    all_owned_docs = (
        Document.query.filter_by(owner_id=user.id)
        .filter(Document.trashed_at.is_(None))
        .order_by(Document.title.asc())
        .all()
    )
    trashed_docs = (
        Document.query.filter_by(owner_id=user.id)
        .filter(Document.trashed_at.isnot(None))
        .order_by(Document.trashed_at.desc())
        .all()
    )
    owned_doc_ids = [d.id for d in all_owned_docs]

    share_counts_map = {}
    link_counts_map = {}
    if owned_doc_ids:
        now = datetime.now(timezone.utc)
        share_rows = (
            db.session.query(DocumentShare.document_id, func.count(DocumentShare.id))
            .filter(
                DocumentShare.document_id.in_(owned_doc_ids),
                DocumentShare.revoked_at.is_(None),
                or_(DocumentShare.expires_at.is_(None), DocumentShare.expires_at > now),
                or_(
                    DocumentShare.max_views.is_(None),
                    DocumentShare.view_count < DocumentShare.max_views,
                ),
            )
            .group_by(DocumentShare.document_id)
            .all()
        )
        share_counts_map = {doc_id: int(cnt) for doc_id, cnt in share_rows}

        link_rows = (
            db.session.query(DocumentShareLink.document_id, func.count(DocumentShareLink.id))
            .filter(
                DocumentShareLink.document_id.in_(owned_doc_ids),
                DocumentShareLink.revoked_at.is_(None),
                or_(DocumentShareLink.expires_at.is_(None), DocumentShareLink.expires_at > now),
                or_(
                    DocumentShareLink.max_views.is_(None),
                    DocumentShareLink.view_count < DocumentShareLink.max_views,
                ),
            )
            .group_by(DocumentShareLink.document_id)
            .all()
        )
        link_counts_map = {doc_id: int(cnt) for doc_id, cnt in link_rows}

    total_active_shares = sum(share_counts_map.values())
    private_count = sum(
        1
        for d in all_owned_docs
        if share_counts_map.get(d.id, 0) == 0 and link_counts_map.get(d.id, 0) == 0
    )
    inbound_shared_count = (
        DocumentShare.query.filter_by(shared_with_user_id=user.id)
        .filter(DocumentShare.revoked_at.is_(None))
        .count()
    )

    breadcrumbs = _build_breadcrumbs(current_folder)
    path_segments = [c["name"] for c in breadcrumbs[1:]]
    storage_summary = get_user_storage_summary(user.id)

    saved_rows = (
        VaultSavedShare.query.filter_by(user_id=user.id)
        .order_by(VaultSavedShare.created_at.desc())
        .all()
    )
    saved_vault_items = []
    for item in saved_rows:
        try:
            doc = item.document
            if not doc or doc.trashed_at is not None:
                continue
            share = item.share
            link = item.share_link
            if share and share.is_active and share.shared_with_user_id == user.id:
                payload = doc.to_dict()
                payload.pop("owner_wrapped_dek", None)
                payload.update(
                    {
                        "shortcut_id": item.id,
                        "is_shortcut": True,
                        "shortcut_folder_id": item.folder_id,
                        "permission": share.permission,
                        "share_id": share.id,
                        "share_token": share.share_token,
                        "encrypted_dek": share.encrypted_dek,
                        "key_sender_public_key": share.key_sender_public_key,
                    }
                )
                saved_vault_items.append(payload)
            elif link and link.is_active:
                payload = doc.to_dict()
                payload.pop("owner_wrapped_dek", None)
                payload.update(
                    {
                        "shortcut_id": item.id,
                        "is_shortcut": True,
                        "shortcut_folder_id": item.folder_id,
                        "permission": link.permission,
                        "share_token": link.link_token,
                        "encrypted_dek": link.encrypted_dek,
                    }
                )
                saved_vault_items.append(payload)
        except Exception:
            continue

    folder_shortcuts = [
        item for item in saved_vault_items if item.get("shortcut_folder_id") == folder_id
    ]

    return jsonify(
        {
            "current_folder": current_folder.to_dict(include_counts=True)
            if current_folder
            else None,
            "current_path": "/".join(path_segments),
            "breadcrumbs": breadcrumbs,
            "folders": [f.to_dict(include_counts=True) for f in child_folders],
            "documents": [
                d.to_dict(
                    include_share_count=True,
                    active_share_count_override=share_counts_map.get(d.id, 0),
                    active_link_count_override=link_counts_map.get(d.id, 0),
                )
                for d in docs_in_folder
            ],
            "shared_vault_items": folder_shortcuts,
            "all_shared_vault_items": saved_vault_items,
            "trashed_documents": [d.to_dict(include_share_count=True) for d in trashed_docs],
            "all_folders": [f.to_dict() for f in all_owner_folders],
            "all_documents": [
                d.to_dict(
                    include_share_count=True,
                    active_share_count_override=share_counts_map.get(d.id, 0),
                    active_link_count_override=link_counts_map.get(d.id, 0),
                )
                for d in all_owned_docs
            ],
            "stats": {
                "total_owned": len(all_owned_docs),
                "private_count": private_count,
                "active_shares": total_active_shares,
                "shared_with_me": inbound_shared_count,
                "total_folders": len(all_owner_folders),
                "trashed_count": len(trashed_docs),
                **storage_summary,
            },
        }
    ), 200


@folders_bp.route("/browse", methods=["GET"])
@require_auth
def browse_hierarchy():
    user = g.current_user
    folder_id = (request.args.get("folder_id") or "").strip() or None

    current_folder = None
    if folder_id:
        current_folder = db.session.get(Folder, folder_id)
        if not current_folder:
            return jsonify({"error": "Folder not found"}), 404
        if current_folder.owner_id != user.id:
            record_audit_event(
                actor_id=user.id,
                actor_email=user.email,
                action="ACCESS_DENIED",
                details={"endpoint": "browse_folder", "folder_id": folder_id, "ip": _client_ip()},
                commit=True,
            )
            return jsonify({"error": "You are not authorized to access this folder"}), 403

    return _browse_folder_response(user, current_folder)


@folders_bp.route("/vault", methods=["GET"])
@folders_bp.route("/vault/<path:folder_path>", methods=["GET"])
@require_auth
def browse_vault_by_path(folder_path: str = ""):
    user = g.current_user
    segments = [unquote(seg).strip() for seg in folder_path.split("/") if seg.strip()]

    curr_folder = None
    parent_id = None
    for seg in segments:
        curr_folder = Folder.query.filter_by(
            owner_id=user.id, parent_id=parent_id, name=seg
        ).first()
        if not curr_folder:
            return jsonify({"error": f'Folder "{seg}" not found'}), 404
        parent_id = curr_folder.id

    return _browse_folder_response(user, curr_folder)


@folders_bp.route("", methods=["POST"])
@require_auth
def create_folder():
    user = g.current_user
    data = request.get_json(silent=True) or {}
    name = (data.get("name") or "").strip()
    parent_id = (data.get("parent_id") or "").strip() or None

    if not name or len(name) > 120 or "/" in name or "\\" in name:
        return jsonify({"error": "Folder name must be 1–120 characters without slashes"}), 400

    if parent_id:
        parent = db.session.get(Folder, parent_id)
        if not parent:
            return jsonify({"error": "Parent folder not found"}), 404
        if parent.owner_id != user.id:
            record_audit_event(
                actor_id=user.id,
                actor_email=user.email,
                action="ACCESS_DENIED",
                details={"endpoint": "create_folder", "parent_id": parent_id, "ip": _client_ip()},
                commit=True,
            )
            return jsonify({"error": "Only the folder owner can create subfolders"}), 403

    duplicate = Folder.query.filter_by(
        owner_id=user.id, parent_id=parent_id, name=name
    ).first()
    if duplicate:
        return jsonify({"error": f'A folder named "{name}" already exists here'}), 409

    folder = Folder(owner_id=user.id, parent_id=parent_id, name=name)
    db.session.add(folder)
    db.session.flush()

    record_audit_event(
        actor_id=user.id,
        actor_email=user.email,
        action="FOLDER_CREATE",
        details={"folder_id": folder.id, "folder_name": folder.name, "parent_id": parent_id, "ip": _client_ip()},
    )
    db.session.commit()

    return jsonify({"folder": folder.to_dict(include_counts=True)}), 201


@folders_bp.route("/<folder_id>", methods=["PATCH"])
@require_auth
def rename_folder(folder_id: str):
    user = g.current_user
    folder = db.session.get(Folder, folder_id)
    if not folder:
        return jsonify({"error": "Folder not found"}), 404
    if folder.owner_id != user.id and user.role != "admin":
        return jsonify({"error": "Only the folder owner can rename it"}), 403

    data = request.get_json(silent=True) or {}
    name = (data.get("name") or "").strip()
    if not name or len(name) > 120 or "/" in name or "\\" in name:
        return jsonify({"error": "Folder name must be 1–120 characters without slashes"}), 400

    duplicate = (
        Folder.query.filter_by(
            owner_id=folder.owner_id, parent_id=folder.parent_id, name=name
        )
        .filter(Folder.id != folder.id)
        .first()
    )
    if duplicate:
        return jsonify({"error": f'A folder named "{name}" already exists here'}), 409

    old_name = folder.name
    folder.name = name
    record_audit_event(
        actor_id=user.id,
        actor_email=user.email,
        action="FOLDER_RENAME",
        details={"folder_id": folder.id, "old_name": old_name, "new_name": name, "ip": _client_ip()},
    )
    db.session.commit()
    return jsonify({"folder": folder.to_dict(include_counts=True)}), 200


@folders_bp.route("/<folder_id>", methods=["DELETE"])
@require_auth
def delete_folder(folder_id: str):
    user = g.current_user
    folder = db.session.get(Folder, folder_id)
    if not folder:
        return jsonify({"error": "Folder not found"}), 404
    if folder.owner_id != user.id and user.role != "admin":
        record_audit_event(
            actor_id=user.id,
            actor_email=user.email,
            action="ACCESS_DENIED",
            details={"endpoint": "delete_folder", "folder_id": folder_id, "ip": _client_ip()},
            commit=True,
        )
        return jsonify({"error": "Only the folder owner or admin can delete it"}), 403

    contained_docs = _collect_subtree_documents(folder)
    storage_files = [d.storage_filename for d in contained_docs]

    for d in contained_docs:
        record_audit_event(
            actor_id=user.id,
            actor_email=user.email,
            action="DELETE",
            document_id=d.id,
            document_title=d.title,
            document_owner_id=d.owner_id,
            details={"via_folder_delete": folder.id, "ip": _client_ip()},
        )

    record_audit_event(
        actor_id=user.id,
        actor_email=user.email,
        action="FOLDER_DELETE",
        details={
            "folder_id": folder.id,
            "folder_name": folder.name,
            "deleted_documents": len(contained_docs),
            "ip": _client_ip(),
        },
    )

    db.session.delete(folder)
    db.session.commit()

    for sf in storage_files:
        delete_stored_file(sf)

    return jsonify({"message": "Folder and contents deleted permanently"}), 200
