import json
import secrets
from datetime import datetime, timedelta, timezone
from flask import Blueprint, Response, g, jsonify, request
from ..extensions import db
from ..models import Document, DocumentShare, DocumentShareLink, User
from ..services.audit_service import record_audit_event
from ..services.auth_service import require_auth
from ..services.authz_service import VALID_SHARE_PERMISSIONS, authorize_document_manage
from ..services.storage_service import build_stored_file_response, is_safe_inline_mime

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
    encrypted_dek = (data.get("encrypted_dek") or "").strip() or None
    key_sender_public_key = (data.get("key_sender_public_key") or "").strip() or None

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

    is_access_key_envelope = False
    if encrypted_dek:
        try:
            env = json.loads(encrypted_dek)
            is_access_key_envelope = isinstance(env, dict) and env.get("k") == "ak"
        except (TypeError, ValueError):
            is_access_key_envelope = False

    if (
        doc.is_e2ee
        and not existing_active
        and (not encrypted_dek or (not key_sender_public_key and not is_access_key_envelope))
    ):
        return jsonify({"error": "Encrypted DEK and recipient/access key wrapping are required for E2EE document shares"}), 400

    if existing_active:
        previous_permission = existing_active.permission
        existing_active.permission = permission
        if encrypted_dek:
            existing_active.encrypted_dek = encrypted_dek
            if is_access_key_envelope:
                existing_active.key_sender_public_key = None
        if key_sender_public_key:
            existing_active.key_sender_public_key = key_sender_public_key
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
            encrypted_dek=encrypted_dek,
            key_sender_public_key=key_sender_public_key,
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


@shares_bp.route("/api/documents/<doc_id>/links", methods=["GET"])
@require_auth
def list_share_links(doc_id: str):
    doc = db.session.get(Document, doc_id)
    if not doc:
        return jsonify({"error": "Document not found"}), 404

    user = g.current_user
    if not authorize_document_manage(user, doc):
        return jsonify({"error": "Only the document owner can manage share links"}), 403

    links = (
        DocumentShareLink.query.filter_by(document_id=doc.id)
        .order_by(DocumentShareLink.created_at.desc())
        .all()
    )
    return jsonify({"links": [link.to_dict() for link in links]}), 200


@shares_bp.route("/api/documents/<doc_id>/links", methods=["POST"])
@require_auth
def create_share_link(doc_id: str):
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
            details={"endpoint": "create_share_link", "reason": "owner_or_admin_only", "ip": _client_ip()},
            commit=True,
        )
        return jsonify({"error": "Only the document owner can create a share link"}), 403

    data = request.get_json(silent=True) or {}
    permission = (data.get("permission") or "view").strip().lower()
    if permission not in VALID_SHARE_PERMISSIONS:
        return jsonify({"error": "Permission must be 'view' or 'download'"}), 400

    label = (data.get("label") or "").strip()[:120] or None
    encrypted_dek = (data.get("encrypted_dek") or "").strip() or None
    if doc.is_e2ee and not encrypted_dek:
        return jsonify({"error": "Encrypted DEK is required for E2EE document share links"}), 400

    expires_at = None
    if data.get("expires_in_hours") not in (None, ""):
        try:
            hours = float(data["expires_in_hours"])
        except (TypeError, ValueError):
            return jsonify({"error": "expires_in_hours must be a positive number"}), 400
        if hours <= 0 or hours > 8760:
            return jsonify({"error": "expires_in_hours must be between 0 and 8760"}), 400
        expires_at = datetime.now(timezone.utc) + timedelta(hours=hours)

    max_views = None
    if data.get("max_views") not in (None, ""):
        try:
            max_views = int(data["max_views"])
        except (TypeError, ValueError):
            return jsonify({"error": "max_views must be a positive integer"}), 400
        if max_views < 1 or max_views > 10000:
            return jsonify({"error": "max_views must be between 1 and 10000"}), 400

    link = DocumentShareLink(
        document_id=doc.id,
        created_by_user_id=user.id,
        label=label,
        permission=permission,
        link_token=secrets.token_urlsafe(32),
        encrypted_dek=encrypted_dek,
        expires_at=expires_at,
        max_views=max_views,
    )
    db.session.add(link)
    db.session.flush()

    record_audit_event(
        actor_id=user.id,
        actor_email=user.email,
        action="SHARE",
        document_id=doc.id,
        document_title=doc.title,
        document_owner_id=doc.owner_id,
        permission=permission,
        details={"via": "share_link", "link_id": link.id, "label": label, "ip": _client_ip()},
    )
    db.session.commit()

    return jsonify({"link": link.to_dict()}), 201


@shares_bp.route("/api/documents/<doc_id>/links/<link_id>", methods=["PATCH"])
@require_auth
def update_share_link(doc_id: str, link_id: str):
    doc = db.session.get(Document, doc_id)
    if not doc:
        return jsonify({"error": "Document not found"}), 404

    user = g.current_user
    if not authorize_document_manage(user, doc):
        return jsonify({"error": "Only the document owner can modify share links"}), 403

    link = DocumentShareLink.query.filter_by(id=link_id, document_id=doc.id).first()
    if not link:
        return jsonify({"error": "Share link not found"}), 404
    if link.revoked_at is not None:
        return jsonify({"error": "Cannot modify a revoked share link"}), 400

    data = request.get_json(silent=True) or {}
    prev_perm = link.permission
    if "permission" in data:
        permission = (data.get("permission") or "").strip().lower()
        if permission not in VALID_SHARE_PERMISSIONS:
            return jsonify({"error": "Permission must be 'view' or 'download'"}), 400
        link.permission = permission
    if "label" in data:
        link.label = (data.get("label") or "").strip()[:120] or None
    link.updated_at = datetime.now(timezone.utc)

    record_audit_event(
        actor_id=user.id,
        actor_email=user.email,
        action="SHARE",
        document_id=doc.id,
        document_title=doc.title,
        document_owner_id=doc.owner_id,
        permission=link.permission,
        details={
            "via": "share_link",
            "updated": True,
            "previous_permission": prev_perm,
            "link_id": link.id,
            "ip": _client_ip(),
        },
    )
    db.session.commit()
    return jsonify({"link": link.to_dict()}), 200


@shares_bp.route("/api/documents/<doc_id>/links/<link_id>", methods=["DELETE"])
@require_auth
def revoke_share_link(doc_id: str, link_id: str):
    doc = db.session.get(Document, doc_id)
    if not doc:
        return jsonify({"error": "Document not found"}), 404

    user = g.current_user
    if not authorize_document_manage(user, doc):
        return jsonify({"error": "Only the document owner can revoke share links"}), 403

    link = DocumentShareLink.query.filter_by(id=link_id, document_id=doc.id).first()
    if not link:
        return jsonify({"error": "Share link not found"}), 404
    if link.revoked_at is not None:
        return jsonify({"error": "Share link is already revoked"}), 400

    link.revoked_at = datetime.now(timezone.utc)
    link.revoked_by_user_id = user.id

    record_audit_event(
        actor_id=user.id,
        actor_email=user.email,
        action="REVOKE",
        document_id=doc.id,
        document_title=doc.title,
        document_owner_id=doc.owner_id,
        permission=link.permission,
        details={"via": "share_link", "link_id": link.id, "ip": _client_ip()},
    )
    db.session.commit()
    return jsonify({"link": link.to_dict(), "message": "Share link revoked immediately"}), 200


def _resolve_active_token(token: str, user: User):
    """Resolve either an email-bound DocumentShare or a link-based DocumentShareLink."""
    share = DocumentShare.query.filter_by(share_token=token).first()
    if share:
        doc = db.session.get(Document, share.document_id)
        if not doc:
            return None, None, "user_share", None, "document_not_found"
        if share.shared_with_user_id != user.id and doc.owner_id != user.id:
            return doc, None, "user_share", share, "token_belongs_to_another_user"
        if share.revoked_at is not None:
            return doc, None, "user_share", share, "share_token_revoked"
        return doc, share.permission, "user_share", share, None

    link = DocumentShareLink.query.filter_by(link_token=token).first()
    if link:
        doc = db.session.get(Document, link.document_id)
        if not doc:
            return None, None, "share_link", None, "document_not_found"
        if link.revoked_at is not None:
            return doc, None, "share_link", link, "share_link_revoked"
        if link.is_expired:
            return doc, None, "share_link", link, "share_link_expired"
        if link.is_view_limit_reached:
            return doc, None, "share_link", link, "share_link_view_limit_reached"
        return doc, link.permission, "share_link", link, None

    return None, None, "share_token", None, "invalid_share_token"


@shares_bp.route("/api/shares/<share_token>", methods=["GET"])
@require_auth
def resolve_share_token(share_token: str):
    user = g.current_user
    doc, effective_perm, token_kind, token_obj, err = _resolve_active_token(share_token, user)
    if err:
        if doc:
            record_audit_event(
                actor_id=user.id,
                actor_email=user.email,
                action="ACCESS_DENIED",
                document_id=doc.id,
                document_title=doc.title,
                document_owner_id=doc.owner_id,
                details={"endpoint": token_kind, "reason": err, "ip": _client_ip()},
                commit=True,
            )
        return jsonify({"error": "Share link is revoked or unauthorized"}), 403

    payload = doc.to_dict()
    payload.pop("owner_wrapped_dek", None)
    payload["permission"] = effective_perm
    payload["share_token"] = share_token
    if token_obj is not None:
        payload["encrypted_dek"] = token_obj.encrypted_dek
        if hasattr(token_obj, "key_sender_public_key"):
            payload["key_sender_public_key"] = token_obj.key_sender_public_key
    return jsonify({"document": payload}), 200


@shares_bp.route("/api/shares/<share_token>/view", methods=["GET"])
@require_auth
def view_via_share_token(share_token: str):
    user = g.current_user
    doc, effective_perm, token_kind, token_obj, err = _resolve_active_token(share_token, user)
    if err:
        if doc:
            record_audit_event(
                actor_id=user.id,
                actor_email=user.email,
                action="ACCESS_DENIED",
                document_id=doc.id,
                document_title=doc.title,
                document_owner_id=doc.owner_id,
                details={"endpoint": f"{token_kind}_view", "reason": err, "ip": _client_ip()},
                commit=True,
            )
        return jsonify({"error": "Share link is revoked or unauthorized"}), 403

    served_mime = (
        "application/octet-stream"
        if doc.is_e2ee
        else (doc.mime_type if is_safe_inline_mime(doc.mime_type) else "text/plain; charset=utf-8")
    )
    resp = build_stored_file_response(
        doc.storage_filename,
        mimetype=served_mime,
        as_attachment=False,
        download_name=doc.original_filename,
    )
    if resp is None:
        return jsonify({"error": "Stored file is unavailable"}), 404

    if isinstance(token_obj, DocumentShareLink):
        token_obj.view_count = (token_obj.view_count or 0) + 1

    record_audit_event(
        actor_id=user.id,
        actor_email=user.email,
        action="VIEW",
        document_id=doc.id,
        document_title=doc.title,
        document_owner_id=doc.owner_id,
        permission=effective_perm,
        details={"via": token_kind, "ip": _client_ip()},
        commit=True,
    )

    resp.headers["Content-Security-Policy"] = "default-src 'none'; sandbox"
    return _no_cache_headers(resp)


@shares_bp.route("/api/shares/<share_token>/download", methods=["GET"])
@require_auth
def download_via_share_token(share_token: str):
    user = g.current_user
    doc, effective_perm, token_kind, _token_obj, err = _resolve_active_token(share_token, user)
    if err:
        if doc:
            record_audit_event(
                actor_id=user.id,
                actor_email=user.email,
                action="ACCESS_DENIED",
                document_id=doc.id,
                document_title=doc.title,
                document_owner_id=doc.owner_id,
                details={"endpoint": f"{token_kind}_download", "reason": err, "ip": _client_ip()},
                commit=True,
            )
        return jsonify({"error": "Share link is revoked or unauthorized"}), 403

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
                "endpoint": f"{token_kind}_download",
                "reason": "view_only_cannot_download",
                "ip": _client_ip(),
            },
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

    record_audit_event(
        actor_id=user.id,
        actor_email=user.email,
        action="DOWNLOAD",
        document_id=doc.id,
        document_title=doc.title,
        document_owner_id=doc.owner_id,
        permission=effective_perm,
        details={"via": token_kind, "ip": _client_ip()},
        commit=True,
    )

    return _no_cache_headers(resp)
