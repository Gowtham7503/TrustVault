import os
import secrets
from datetime import datetime, timezone
from flask import Blueprint, Response, g, jsonify, request, send_file
from ..extensions import db
from ..models import Document, DocumentShare, User
from ..services.audit_service import record_audit_event
from ..services.auth_service import require_auth
from ..services.authz_service import VALID_SHARE_PERMISSIONS, authorize_document_manage
from ..services.storage_service import is_safe_inline_mime, resolve_stored_file_path

shares_bp = Blueprint("shares", __name__)


def _client_ip() -> str:
    ip = request.headers.get("X-Forwarded-For", request.remote_addr or "")
    return ip.split(",")[0].strip() if "," in ip else ip


def _no_cache_headers(resp: Response) -> Response:
    resp.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, private, max-age=0"
    resp.headers["Pragma"] = "no-cache"
    resp.headers["Expires"] = "0"
    resp.headers["X-Content-Type-Options"] = "nosniff"
    return resp


@shares_bp.route("/api/documents/<doc_id>/shares", methods=["GET"])
@require_auth
def list_document_shares(doc_id: str):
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
            details={"endpoint": "list_shares", "reason": "owner_or_admin_only", "ip": _client_ip()},
            commit=True,
        )
        return jsonify({"error": "Only the document owner can view sharing settings"}), 403

    shares = (
        DocumentShare.query.filter_by(document_id=doc.id)
        .order_by(DocumentShare.created_at.desc())
        .all()
    )
    return jsonify({"shares": [s.to_dict() for s in shares]}), 200


@shares_bp.route("/api/documents/<doc_id>/shares", methods=["POST"])
@require_auth
def share_document(doc_id: str):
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
            details={"endpoint": "share_document", "reason": "owner_or_admin_only", "ip": _client_ip()},
            commit=True,
        )
        return jsonify({"error": "Only the document owner can share this document"}), 403

    data = request.get_json(silent=True) or {}
    target_email = (data.get("email") or "").strip().lower()
    permission = (data.get("permission") or "view").strip().lower()

    if permission not in VALID_SHARE_PERMISSIONS:
        return jsonify({"error": "Permission must be 'view' or 'download'"}), 400
    if not target_email:
        return jsonify({"error": "Recipient email is required"}), 400

    target_user = User.query.filter_by(email=target_email).first()
    if not target_user:
        return jsonify({"error": f"No TrustVault account found for {target_email}"}), 404
    if target_user.id == doc.owner_id:
        return jsonify({"error": "Cannot share a document with its own owner"}), 400

    existing_active = (
        DocumentShare.query.filter_by(
            document_id=doc.id,
            shared_with_user_id=target_user.id,
        )
        .filter(DocumentShare.revoked_at.is_(None))
        .first()
    )

    if existing_active:
        previous_permission = existing_active.permission
        existing_active.permission = permission
        existing_active.updated_at = datetime.now(timezone.utc)
        share_obj = existing_active
        status_code = 200
        audit_details = {
            "updated": True,
            "previous_permission": previous_permission,
            "ip": _client_ip(),
        }
    else:
        share_obj = DocumentShare(
            document_id=doc.id,
            shared_with_user_id=target_user.id,
            granted_by_user_id=user.id,
            permission=permission,
            share_token=secrets.token_urlsafe(32),
        )
        db.session.add(share_obj)
        db.session.flush()
        status_code = 201
        audit_details = {"updated": False, "ip": _client_ip()}

    record_audit_event(
        actor_id=user.id,
        actor_email=user.email,
        action="SHARE",
        document_id=doc.id,
        document_title=doc.title,
        document_owner_id=doc.owner_id,
        target_user_id=target_user.id,
        target_email=target_user.email,
        permission=permission,
        details=audit_details,
    )
    db.session.commit()

    return jsonify({"share": share_obj.to_dict()}), status_code


@shares_bp.route("/api/documents/<doc_id>/shares/<share_id>", methods=["DELETE"])
@require_auth
def revoke_share_by_id(doc_id: str, share_id: str):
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
            details={"endpoint": "revoke_share", "reason": "owner_or_admin_only", "ip": _client_ip()},
            commit=True,
        )
        return jsonify({"error": "Only the document owner can revoke access"}), 403

    share = DocumentShare.query.filter_by(id=share_id, document_id=doc.id).first()
    if not share:
        return jsonify({"error": "Share record not found"}), 404
    if share.revoked_at is not None:
        return jsonify({"error": "Share is already revoked"}), 400

    share.revoked_at = datetime.now(timezone.utc)
    share.revoked_by_user_id = user.id

    target_user = db.session.get(User, share.shared_with_user_id)
    record_audit_event(
        actor_id=user.id,
        actor_email=user.email,
        action="REVOKE",
        document_id=doc.id,
        document_title=doc.title,
        document_owner_id=doc.owner_id,
        target_user_id=share.shared_with_user_id,
        target_email=target_user.email if target_user else None,
        permission=share.permission,
        details={"share_id": share.id, "ip": _client_ip()},
    )
    db.session.commit()

    return jsonify({"share": share.to_dict(), "message": "Access revoked immediately"}), 200


@shares_bp.route("/api/documents/<doc_id>/revoke", methods=["POST"])
@require_auth
def revoke_share_by_user(doc_id: str):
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
            details={"endpoint": "revoke_by_user", "reason": "owner_or_admin_only", "ip": _client_ip()},
            commit=True,
        )
        return jsonify({"error": "Only the document owner can revoke access"}), 403

    data = request.get_json(silent=True) or {}
    target_user_id = data.get("user_id")
    target_email = (data.get("email") or "").strip().lower()

    if not target_user_id and target_email:
        target = User.query.filter_by(email=target_email).first()
        target_user_id = target.id if target else None

    if not target_user_id:
        return jsonify({"error": "Valid user_id or email is required"}), 400

    share = (
        DocumentShare.query.filter_by(document_id=doc.id, shared_with_user_id=target_user_id)
        .filter(DocumentShare.revoked_at.is_(None))
        .first()
    )
    if not share:
        return jsonify({"error": "No active share found for this user"}), 404

    share.revoked_at = datetime.now(timezone.utc)
    share.revoked_by_user_id = user.id

    target_user = db.session.get(User, share.shared_with_user_id)
    record_audit_event(
        actor_id=user.id,
        actor_email=user.email,
        action="REVOKE",
        document_id=doc.id,
        document_title=doc.title,
        document_owner_id=doc.owner_id,
        target_user_id=share.shared_with_user_id,
        target_email=target_user.email if target_user else None,
        permission=share.permission,
        details={"share_id": share.id, "ip": _client_ip()},
    )
    db.session.commit()

    return jsonify({"share": share.to_dict(), "message": "Access revoked immediately"}), 200


def _resolve_active_share_for_token(token: str, user: User):
    share = DocumentShare.query.filter_by(share_token=token).first()
    if not share:
        return None, None, "invalid_share_token"
    doc = db.session.get(Document, share.document_id)
    if not doc:
        return None, None, "document_not_found"
    if share.shared_with_user_id != user.id and doc.owner_id != user.id:
        return share, doc, "token_belongs_to_another_user"
    if share.revoked_at is not None:
        return share, doc, "share_token_revoked"
    return share, doc, None


@shares_bp.route("/api/shares/<share_token>", methods=["GET"])
@require_auth
def resolve_share_token(share_token: str):
    user = g.current_user
    share, doc, err = _resolve_active_share_for_token(share_token, user)
    if err:
        if doc:
            record_audit_event(
                actor_id=user.id,
                actor_email=user.email,
                action="ACCESS_DENIED",
                document_id=doc.id,
                document_title=doc.title,
                document_owner_id=doc.owner_id,
                details={"endpoint": "share_token", "reason": err, "ip": _client_ip()},
                commit=True,
            )
        return jsonify({"error": "Share link is revoked or unauthorized"}), 403

    payload = doc.to_dict()
    payload["permission"] = "owner" if doc.owner_id == user.id else share.permission
    payload["share_token"] = share.share_token
    return jsonify({"document": payload}), 200


@shares_bp.route("/api/shares/<share_token>/view", methods=["GET"])
@require_auth
def view_via_share_token(share_token: str):
    user = g.current_user
    share, doc, err = _resolve_active_share_for_token(share_token, user)
    if err:
        if doc:
            record_audit_event(
                actor_id=user.id,
                actor_email=user.email,
                action="ACCESS_DENIED",
                document_id=doc.id,
                document_title=doc.title,
                document_owner_id=doc.owner_id,
                details={"endpoint": "share_token_view", "reason": err, "ip": _client_ip()},
                commit=True,
            )
        return jsonify({"error": "Share link is revoked or unauthorized"}), 403

    file_path = resolve_stored_file_path(doc.storage_filename)
    if not os.path.exists(file_path):
        return jsonify({"error": "Stored file is unavailable"}), 404

    effective_perm = "owner" if doc.owner_id == user.id else share.permission
    record_audit_event(
        actor_id=user.id,
        actor_email=user.email,
        action="VIEW",
        document_id=doc.id,
        document_title=doc.title,
        document_owner_id=doc.owner_id,
        permission=effective_perm,
        details={"via": "share_token", "ip": _client_ip()},
        commit=True,
    )

    served_mime = doc.mime_type if is_safe_inline_mime(doc.mime_type) else "text/plain; charset=utf-8"
    resp = send_file(
        file_path,
        mimetype=served_mime,
        as_attachment=False,
        download_name=doc.original_filename,
        conditional=False,
        max_age=0,
    )
    resp.headers["Content-Security-Policy"] = "default-src 'none'; sandbox"
    return _no_cache_headers(resp)


@shares_bp.route("/api/shares/<share_token>/download", methods=["GET"])
@require_auth
def download_via_share_token(share_token: str):
    user = g.current_user
    share, doc, err = _resolve_active_share_for_token(share_token, user)
    if err:
        if doc:
            record_audit_event(
                actor_id=user.id,
                actor_email=user.email,
                action="ACCESS_DENIED",
                document_id=doc.id,
                document_title=doc.title,
                document_owner_id=doc.owner_id,
                details={"endpoint": "share_token_download", "reason": err, "ip": _client_ip()},
                commit=True,
            )
        return jsonify({"error": "Share link is revoked or unauthorized"}), 403

    effective_perm = "owner" if doc.owner_id == user.id else share.permission
    if effective_perm not in ("owner", "download"):
        record_audit_event(
            actor_id=user.id,
            actor_email=user.email,
            action="ACCESS_DENIED",
            document_id=doc.id,
            document_title=doc.title,
            document_owner_id=doc.owner_id,
            permission=effective_perm,
            details={
                "endpoint": "share_token_download",
                "reason": "view_only_cannot_download",
                "ip": _client_ip(),
            },
            commit=True,
        )
        return jsonify({"error": "Download permission denied"}), 403

    file_path = resolve_stored_file_path(doc.storage_filename)
    if not os.path.exists(file_path):
        return jsonify({"error": "Stored file is unavailable"}), 404

    record_audit_event(
        actor_id=user.id,
        actor_email=user.email,
        action="DOWNLOAD",
        document_id=doc.id,
        document_title=doc.title,
        document_owner_id=doc.owner_id,
        permission=effective_perm,
        details={"via": "share_token", "ip": _client_ip()},
        commit=True,
    )

    resp = send_file(
        file_path,
        mimetype=doc.mime_type or "application/octet-stream",
        as_attachment=True,
        download_name=doc.original_filename,
        conditional=False,
        max_age=0,
    )
    return _no_cache_headers(resp)
