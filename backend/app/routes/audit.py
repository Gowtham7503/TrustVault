from flask import Blueprint, g, jsonify, request
from sqlalchemy import and_, or_
from ..extensions import db
from ..models import AuditLog, Document
from ..services.audit_service import verify_audit_chain
from ..services.auth_service import require_auth
from ..services.authz_service import authorize_audit_read

audit_bp = Blueprint("audit", __name__, url_prefix="/api")


@audit_bp.route("/audit-logs", methods=["GET"])
@require_auth
def list_audit_logs():
    user = g.current_user
    action_filter = (request.args.get("action") or "").strip().upper()
    doc_id_filter = (request.args.get("document_id") or "").strip()
    search = (request.args.get("q") or "").strip().lower()
    try:
        raw_limit = int(request.args.get("limit", 200))
    except (TypeError, ValueError):
        raw_limit = 200
    limit = max(1, min(raw_limit, 500))

    try:
        before_seq = (
            int(request.args["before_sequence"])
            if request.args.get("before_sequence")
            else None
        )
    except (TypeError, ValueError):
        before_seq = None

    query = AuditLog.query

    if user.role != "admin":
        # Owners see every event on documents they own, plus their own account-level events
        query = query.filter(
            or_(
                AuditLog.document_owner_id == user.id,
                and_(AuditLog.document_id.is_(None), AuditLog.actor_id == user.id),
            )
        )

    if action_filter and action_filter != "ALL":
        query = query.filter(AuditLog.action == action_filter)

    if doc_id_filter:
        query = query.filter(AuditLog.document_id == doc_id_filter)

    if before_seq is not None:
        query = query.filter(AuditLog.sequence_num < before_seq)

    if search:
        pattern = f"%{search}%"
        query = query.filter(
            or_(
                AuditLog.actor_email.ilike(pattern),
                AuditLog.document_title.ilike(pattern),
                AuditLog.target_email.ilike(pattern),
                AuditLog.document_id.ilike(pattern),
            )
        )

    rows = query.order_by(AuditLog.sequence_num.desc()).limit(limit + 1).all()
    has_more = len(rows) > limit
    logs = rows[:limit]
    next_before = logs[-1].sequence_num if (has_more and logs) else None
    return jsonify(
        {
            "logs": [entry.to_dict() for entry in logs],
            "has_more": has_more,
            "next_before_sequence": next_before,
        }
    ), 200


@audit_bp.route("/documents/<doc_id>/audit", methods=["GET"])
@require_auth
def get_document_audit_logs(doc_id: str):
    user = g.current_user
    doc = db.session.get(Document, doc_id)

    if doc:
        if not authorize_audit_read(user, doc):
            return jsonify({"error": "Only the document owner or admin can view its audit log"}), 403
    else:
        # Document may have been deleted; check historical owner via audit records
        sample = AuditLog.query.filter_by(document_id=doc_id).first()
        if not sample:
            return jsonify({"error": "Document not found"}), 404
        if user.role != "admin" and sample.document_owner_id != user.id:
            return jsonify({"error": "Only the document owner or admin can view its audit log"}), 403

    logs = (
        AuditLog.query.filter_by(document_id=doc_id)
        .order_by(AuditLog.sequence_num.desc())
        .all()
    )
    return jsonify({"logs": [entry.to_dict() for entry in logs]}), 200


@audit_bp.route("/audit-logs/verify", methods=["GET"])
@require_auth
def verify_audit_integrity():
    result = verify_audit_chain()
    return jsonify(result), 200 if result["valid"] else 500
