from datetime import datetime, timezone
from flask import Blueprint, Response, g, jsonify, request
from ..extensions import db
from ..models import Document, DocumentShare, Folder
from ..services.audit_service import record_audit_event
from ..services.auth_service import require_auth
from ..services.authz_service import (
    authorize_document_access,
    authorize_document_manage,
    mark_document_notifications_read,
)
from ..services.storage_service import (
    FileTooLargeError,
    StorageQuotaExceededError,
    build_stored_file_response,
    delete_stored_file,
    duplicate_stored_file,
    infer_mime_type,
    resolve_non_e2ee_view_mime,
    sanitize_display_filename,
    save_uploaded_file,
)

documents_bp = Blueprint("documents", __name__, url_prefix="/api/documents")


def _no_cache_headers(resp: Response) -> Response:
    resp.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, private, max-age=0"
    resp.headers["Pragma"] = "no-cache"
    resp.headers["Expires"] = "0"
    resp.headers["X-Content-Type-Options"] = "nosniff"
    return resp


def _client_ip() -> str:
    ip = request.headers.get("X-Forwarded-For", request.remote_addr or "")
    return ip.split(",")[0].strip() if "," in ip else ip


@documents_bp.route("", methods=["GET"])
@require_auth
def list_documents():
    user = g.current_user
    owned_docs = (
        Document.query.filter_by(owner_id=user.id)
        .filter(Document.trashed_at.is_(None))
        .order_by(Document.created_at.desc())
        .all()
    )
    owned_list = [doc.to_dict(include_share_count=True) for doc in owned_docs]

    active_shares = (
        DocumentShare.query.filter_by(shared_with_user_id=user.id)
        .filter(DocumentShare.revoked_at.is_(None))
        .order_by(DocumentShare.created_at.desc())
        .all()
    )
    shared_list = []
    for share in active_shares:
        if share.is_expired or share.is_view_limit_reached:
            continue
        doc = share.document
        if doc and doc.trashed_at is None:
            item = doc.to_dict()
            item["permission"] = share.permission
            item["share_id"] = share.id
            item["share_token"] = share.share_token
            item["encrypted_dek"] = share.encrypted_dek
            item["key_sender_public_key"] = share.key_sender_public_key
            item["expires_at"] = share.expires_at.isoformat() if share.expires_at else None
            item["max_views"] = share.max_views
            item["view_count"] = share.view_count or 0
            item["shared_at"] = share.created_at.isoformat() if share.created_at else None
            shared_list.append(item)

    return jsonify({"owned": owned_list, "shared_with_me": shared_list}), 200


@documents_bp.route("", methods=["POST"])
@require_auth
def upload_document():
    if "file" not in request.files:
        return jsonify({"error": "A file upload is required"}), 400

    file_storage = request.files["file"]
    if not file_storage or not file_storage.filename:
        return jsonify({"error": "No file selected"}), 400

    user = g.current_user
    folder_id = (request.form.get("folder_id") or "").strip() or None

    if folder_id:
        target_folder = db.session.get(Folder, folder_id)
        if not target_folder:
            return jsonify({"error": "Target folder not found"}), 404
        if target_folder.owner_id != user.id:
            record_audit_event(
                actor_id=user.id,
                actor_email=user.email,
                action="ACCESS_DENIED",
                details={"endpoint": "upload_to_folder", "folder_id": folder_id, "ip": _client_ip()},
                commit=True,
            )
            return jsonify({"error": "Only the folder owner can upload into this folder"}), 403

    try:
        storage_filename, sanitized_name, size_bytes, sha256_hex = save_uploaded_file(
            file_storage,
            owner_id=user.id,
            content_type=file_storage.mimetype or "application/octet-stream",
        )
    except FileTooLargeError:
        return jsonify({"error": "Each file must be 10 MB or smaller"}), 413
    except StorageQuotaExceededError:
        return jsonify({"error": "Storage limit exceeded (100 MB max per user)"}), 413
    except ValueError:
        return jsonify({"error": "Invalid upload data"}), 400

    if size_bytes == 0:
        if storage_filename:
            delete_stored_file(storage_filename)
        return jsonify({"error": "Uploaded file cannot be empty"}), 400

    is_e2ee = (request.form.get("is_e2ee") or "").strip().lower() == "true"
    encryption_alg = (request.form.get("encryption_alg") or "").strip()[:40] or None
    encryption_iv = (request.form.get("encryption_iv") or "").strip()[:64] or None
    owner_wrapped_dek = (request.form.get("owner_wrapped_dek") or "").strip() or None
    plaintext_sha256 = (request.form.get("plaintext_sha256") or "").strip()[:64] or None

    if is_e2ee:
        if not encryption_iv or not owner_wrapped_dek:
            delete_stored_file(storage_filename)
            return jsonify({"error": "E2EE uploads require encryption_iv and owner_wrapped_dek"}), 400
        if not encryption_alg:
            encryption_alg = "E2EE"

    raw_original = (request.form.get("original_filename") or "").strip()
    display_filename = sanitize_display_filename(raw_original) if raw_original else sanitized_name
    provided_mime = (request.form.get("mime_type") or file_storage.mimetype or "").strip()

    title = (request.form.get("title") or "").strip()
    if not title:
        title = display_filename
    title = title[:255]

    mime_type = infer_mime_type(display_filename, provided_mime)

    doc = Document(
        owner_id=user.id,
        folder_id=folder_id,
        title=title,
        original_filename=display_filename,
        storage_filename=storage_filename,
        mime_type=mime_type,
        size_bytes=size_bytes,
        sha256_checksum=sha256_hex,
        is_e2ee=is_e2ee,
        encryption_alg=encryption_alg,
        encryption_iv=encryption_iv,
        owner_wrapped_dek=owner_wrapped_dek,
        plaintext_sha256=plaintext_sha256,
    )
    db.session.add(doc)
    db.session.flush()

    record_audit_event(
        actor_id=user.id,
        actor_email=user.email,
        action="UPLOAD",
        document_id=doc.id,
        document_title=doc.title,
        document_owner_id=doc.owner_id,
        details={
            "filename": doc.original_filename,
            "size_bytes": doc.size_bytes,
            "sha256": doc.sha256_checksum,
            "ip": _client_ip(),
        },
    )
    db.session.commit()

    return jsonify({"document": doc.to_dict(include_share_count=True)}), 201


@documents_bp.route("/<doc_id>", methods=["GET"])
@require_auth
def get_document_metadata(doc_id: str):
    doc = db.session.get(Document, doc_id)
    if not doc:
        return jsonify({"error": "Document not found"}), 404

    user = g.current_user
    decision = authorize_document_access(user, doc, required_level="view")
    if not decision.allowed and user.role != "admin":
        record_audit_event(
            actor_id=user.id,
            actor_email=user.email,
            action="ACCESS_DENIED",
            document_id=doc.id,
            document_title=doc.title,
            document_owner_id=doc.owner_id,
            details={"endpoint": "metadata", "reason": decision.deny_reason, "ip": _client_ip()},
            commit=True,
        )
        return jsonify({"error": "You are not authorized to access this document"}), 403

    payload = doc.to_dict(include_share_count=(doc.owner_id == user.id or user.role == "admin"))
    if doc.owner_id != user.id:
        payload.pop("owner_wrapped_dek", None)
    if decision.share is not None:
        payload["encrypted_dek"] = decision.share.encrypted_dek
        payload["key_sender_public_key"] = decision.share.key_sender_public_key
    payload["effective_permission"] = (
        decision.effective_permission if decision.allowed else "admin_oversight"
    )
    return jsonify({"document": payload}), 200


@documents_bp.route("/<doc_id>", methods=["PATCH"])
@require_auth
def update_document(doc_id: str):
    doc = db.session.get(Document, doc_id)
    if not doc:
        return jsonify({"error": "Document not found"}), 404

    user = g.current_user
    if not authorize_document_manage(user, doc):
        return jsonify({"error": "Only the document owner or admin can modify this document"}), 403

    data = request.get_json(silent=True) or {}
    if "folder_id" in data:
        next_folder_id = (data.get("folder_id") or "").strip() or None
        if next_folder_id:
            target_folder = db.session.get(Folder, next_folder_id)
            if not target_folder:
                return jsonify({"error": "Target folder not found"}), 404
            if target_folder.owner_id != doc.owner_id:
                return jsonify({"error": "Cannot move a document into another user's folder"}), 403
        doc.folder_id = next_folder_id

    if "title" in data:
        new_title = (data.get("title") or "").strip()[:255]
        if new_title:
            doc.title = new_title

    db.session.commit()
    return jsonify({"document": doc.to_dict(include_share_count=True)}), 200


@documents_bp.route("/<doc_id>/copy", methods=["POST"])
@require_auth
def copy_document(doc_id: str):
    """Duplicate an owned Vault document (and its encrypted blob) into a target folder."""
    doc = db.session.get(Document, doc_id)
    if not doc:
        return jsonify({"error": "Document not found"}), 404
    if doc.trashed_at is not None:
        return jsonify({"error": "Restore the file from Trash before copying it"}), 400

    user = g.current_user
    if doc.owner_id != user.id:
        record_audit_event(
            actor_id=user.id,
            actor_email=user.email,
            action="ACCESS_DENIED",
            document_id=doc.id,
            document_title=doc.title,
            document_owner_id=doc.owner_id,
            details={"endpoint": "copy", "reason": "owner_only", "ip": _client_ip()},
            commit=True,
        )
        return jsonify({"error": "Only the document owner can copy this document"}), 403

    data = request.get_json(silent=True) or {}
    target_folder_id = (data.get("folder_id") or "").strip() or None
    if target_folder_id:
        target_folder = db.session.get(Folder, target_folder_id)
        if not target_folder:
            return jsonify({"error": "Target folder not found"}), 404
        if target_folder.owner_id != user.id:
            return jsonify({"error": "Cannot copy a document into another user's folder"}), 403

    try:
        storage_filename, size_bytes, sha256_hex = duplicate_stored_file(
            doc.storage_filename,
            owner_id=user.id,
            content_type=doc.mime_type or "application/octet-stream",
        )
    except StorageQuotaExceededError:
        return jsonify({"error": "Storage quota exceeded"}), 413
    except FileNotFoundError:
        return jsonify({"error": "Source file is unavailable in storage"}), 404
    except ValueError:
        return jsonify({"error": "Invalid request parameters"}), 400

    custom_title = (data.get("title") or "").strip()[:255]
    if custom_title:
        copy_title = custom_title
    elif target_folder_id == doc.folder_id:
        copy_title = f"Copy of {doc.title}"[:255]
    else:
        copy_title = doc.title

    copied = Document(
        owner_id=user.id,
        folder_id=target_folder_id,
        title=copy_title,
        original_filename=doc.original_filename,
        storage_filename=storage_filename,
        mime_type=doc.mime_type,
        size_bytes=size_bytes,
        sha256_checksum=sha256_hex,
        is_e2ee=doc.is_e2ee,
        encryption_alg=doc.encryption_alg,
        encryption_iv=doc.encryption_iv,
        owner_wrapped_dek=doc.owner_wrapped_dek,
        plaintext_sha256=doc.plaintext_sha256,
    )
    try:
        db.session.add(copied)
        db.session.flush()
        record_audit_event(
            actor_id=user.id,
            actor_email=user.email,
            action="UPLOAD",
            document_id=copied.id,
            document_title=copied.title,
            document_owner_id=copied.owner_id,
            details={
                "copied_from": doc.id,
                "folder_id": target_folder_id,
                "filename": copied.original_filename,
                "size_bytes": copied.size_bytes,
                "ip": _client_ip(),
            },
        )
        db.session.commit()
    except Exception:
        db.session.rollback()
        delete_stored_file(storage_filename)
        raise

    return jsonify({"document": copied.to_dict(include_share_count=True)}), 201


@documents_bp.route("/<doc_id>/view", methods=["GET"])
@require_auth
def view_document(doc_id: str):
    doc = db.session.get(Document, doc_id)
    if not doc:
        return jsonify({"error": "Document not found"}), 404

    user = g.current_user
    decision = authorize_document_access(user, doc, required_level="view")
    if not decision.allowed:
        record_audit_event(
            actor_id=user.id,
            actor_email=user.email,
            action="ACCESS_DENIED",
            document_id=doc.id,
            document_title=doc.title,
            document_owner_id=doc.owner_id,
            details={"endpoint": "view", "reason": decision.deny_reason, "ip": _client_ip()},
            commit=True,
        )
        return jsonify({"error": "Access denied"}), 403

    served_mime = (
        "application/octet-stream"
        if doc.is_e2ee
        else resolve_non_e2ee_view_mime(doc.mime_type)
    )
    resp = build_stored_file_response(
        doc.storage_filename,
        mimetype=served_mime,
        as_attachment=False,
        download_name=doc.original_filename,
    )
    if resp is None:
        return jsonify({"error": "Stored file is unavailable"}), 404

    if decision.share is not None:
        decision.share.view_count = (decision.share.view_count or 0) + 1
    mark_document_notifications_read(user.id, doc.id)

    record_audit_event(
        actor_id=user.id,
        actor_email=user.email,
        action="VIEW",
        document_id=doc.id,
        document_title=doc.title,
        document_owner_id=doc.owner_id,
        permission=decision.effective_permission,
        details={"ip": _client_ip()},
        commit=True,
    )

    resp.headers["Content-Security-Policy"] = "default-src 'none'; sandbox"
    return _no_cache_headers(resp)


@documents_bp.route("/<doc_id>/download", methods=["GET"])
@require_auth
def download_document(doc_id: str):
    doc = db.session.get(Document, doc_id)
    if not doc:
        return jsonify({"error": "Document not found"}), 404

    user = g.current_user
    decision = authorize_document_access(user, doc, required_level="download")
    if not decision.allowed:
        record_audit_event(
            actor_id=user.id,
            actor_email=user.email,
            action="ACCESS_DENIED",
            document_id=doc.id,
            document_title=doc.title,
            document_owner_id=doc.owner_id,
            permission=decision.effective_permission,
            details={"endpoint": "download", "reason": decision.deny_reason, "ip": _client_ip()},
            commit=True,
        )
        return jsonify({"error": "Download permission denied"}), 403

    dl_mime = "application/octet-stream" if doc.is_e2ee else (doc.mime_type or "application/octet-stream")
    resp = build_stored_file_response(
        doc.storage_filename,
        mimetype=dl_mime,
        as_attachment=True,
        download_name=doc.original_filename,
    )
    if resp is None:
        return jsonify({"error": "Stored file is unavailable"}), 404

    if decision.share is not None:
        decision.share.view_count = (decision.share.view_count or 0) + 1
    mark_document_notifications_read(user.id, doc.id)

    record_audit_event(
        actor_id=user.id,
        actor_email=user.email,
        action="DOWNLOAD",
        document_id=doc.id,
        document_title=doc.title,
        document_owner_id=doc.owner_id,
        permission=decision.effective_permission,
        details={"ip": _client_ip()},
        commit=True,
    )

    return _no_cache_headers(resp)


@documents_bp.route("/<doc_id>", methods=["DELETE"])
@require_auth
def delete_document(doc_id: str):
    doc = db.session.get(Document, doc_id)
    if not doc:
        return jsonify({"error": "Document not found"}), 404

    user = g.current_user
    if not authorize_document_manage(user, doc):
        record_audit_event(
            actor_id=user.id,
            actor_email=user.email,
            action="ACCESS_DENIED",
            document_id=doc.id,
            document_title=doc.title,
            document_owner_id=doc.owner_id,
            details={"endpoint": "delete", "reason": "owner_or_admin_only", "ip": _client_ip()},
            commit=True,
        )
        return jsonify({"error": "Only the document owner or admin can delete this document"}), 403

    storage_filename = doc.storage_filename
    doc_title = doc.title
    doc_owner_id = doc.owner_id
    doc_uuid = doc.id

    db.session.delete(doc)
    record_audit_event(
        actor_id=user.id,
        actor_email=user.email,
        action="DELETE",
        document_id=doc_uuid,
        document_title=doc_title,
        document_owner_id=doc_owner_id,
        details={"ip": _client_ip()},
    )
    db.session.commit()

    delete_stored_file(storage_filename)
    return jsonify({"message": "Document permanently deleted"}), 200


@documents_bp.route("/trash", methods=["GET"])
@require_auth
def list_trashed_documents():
    trashed = (
        Document.query.filter_by(owner_id=g.current_user.id)
        .filter(Document.trashed_at.isnot(None))
        .order_by(Document.trashed_at.desc())
        .all()
    )
    return jsonify({"documents": [d.to_dict(include_share_count=True) for d in trashed]}), 200


@documents_bp.route("/<doc_id>/trash", methods=["POST"])
@require_auth
def trash_document(doc_id: str):
    doc = db.session.get(Document, doc_id)
    if not doc:
        return jsonify({"error": "Document not found"}), 404

    user = g.current_user
    if not authorize_document_manage(user, doc):
        return jsonify({"error": "Only the document owner or admin can move this document to Trash"}), 403
    if doc.trashed_at is not None:
        return jsonify({"document": doc.to_dict(include_share_count=True), "message": "Already in Trash Bin"}), 200

    doc.trashed_at = datetime.now(timezone.utc)
    record_audit_event(
        actor_id=user.id,
        actor_email=user.email,
        action="TRASH",
        document_id=doc.id,
        document_title=doc.title,
        document_owner_id=doc.owner_id,
        details={"ip": _client_ip()},
    )
    db.session.commit()
    return jsonify({"document": doc.to_dict(include_share_count=True), "message": f'"{doc.title}" moved to Trash Bin'}), 200


@documents_bp.route("/<doc_id>/restore", methods=["POST"])
@require_auth
def restore_document(doc_id: str):
    doc = db.session.get(Document, doc_id)
    if not doc:
        return jsonify({"error": "Document not found"}), 404

    user = g.current_user
    if not authorize_document_manage(user, doc):
        return jsonify({"error": "Only the document owner or admin can restore this document"}), 403
    if doc.trashed_at is None:
        return jsonify({"document": doc.to_dict(include_share_count=True), "message": "Document is already active"}), 200

    if doc.folder_id and not db.session.get(Folder, doc.folder_id):
        doc.folder_id = None
    doc.trashed_at = None

    record_audit_event(
        actor_id=user.id,
        actor_email=user.email,
        action="RESTORE",
        document_id=doc.id,
        document_title=doc.title,
        document_owner_id=doc.owner_id,
        details={"ip": _client_ip()},
    )
    db.session.commit()
    return jsonify({"document": doc.to_dict(include_share_count=True), "message": f'"{doc.title}" restored to your Vault'}), 200


@documents_bp.route("/trash", methods=["DELETE"])
@require_auth
def empty_trash():
    user = g.current_user
    trashed = (
        Document.query.filter_by(owner_id=user.id)
        .filter(Document.trashed_at.isnot(None))
        .all()
    )
    files_to_delete = []
    deleted_count = 0
    for doc in trashed:
        files_to_delete.append(doc.storage_filename)
        record_audit_event(
            actor_id=user.id,
            actor_email=user.email,
            action="DELETE",
            document_id=doc.id,
            document_title=doc.title,
            document_owner_id=doc.owner_id,
            details={"via": "empty_trash", "ip": _client_ip()},
        )
        db.session.delete(doc)
        deleted_count += 1

    db.session.commit()
    for fname in files_to_delete:
        delete_stored_file(fname)

    return jsonify({"deleted_count": deleted_count, "message": "Trash Bin emptied permanently"}), 200
