import json
from datetime import datetime, timedelta, timezone
from flask import Blueprint, Response, g, jsonify, make_response, request
from werkzeug.security import check_password_hash, generate_password_hash
from ..extensions import db
from ..models import AuditLog, Session, User
from ..services.audit_service import record_audit_event
from ..services.auth_service import (
    clear_session_cookie,
    create_server_session,
    get_active_session_from_request,
    require_auth,
    set_session_cookie,
)
from ..services.storage_service import (
    delete_avatar_file,
    read_avatar_bytes,
    save_avatar_image,
)

auth_bp = Blueprint("auth", __name__, url_prefix="/api/auth")


def _client_ip() -> str:
    ip = request.headers.get("X-Forwarded-For", request.remote_addr or "")
    return ip.split(",")[0].strip() if "," in ip else ip


def _is_valid_ec_public_jwk(raw_json: str) -> bool:
    """Ensure uploaded public_key is a valid ECDH P-256 public JWK with no private scalar."""
    try:
        jwk = json.loads(raw_json)
    except (TypeError, ValueError):
        return False
    return (
        isinstance(jwk, dict)
        and jwk.get("kty") == "EC"
        and jwk.get("crv") == "P-256"
        and bool(jwk.get("x"))
        and bool(jwk.get("y"))
        and "d" not in jwk
    )


@auth_bp.route("/register", methods=["POST"])
def register():
    data = request.get_json(silent=True) or {}
    email = (data.get("email") or "").strip().lower()
    full_name = (data.get("full_name") or "").strip()
    password = data.get("password") or ""

    if not email or "@" not in email or len(email) > 255:
        return jsonify({"error": "A valid email address is required"}), 400
    if not full_name or len(full_name) < 2 or len(full_name) > 120:
        return jsonify({"error": "Full name must be between 2 and 120 characters"}), 400
    if len(password) < 8:
        return jsonify({"error": "Password must be at least 8 characters long"}), 400

    if User.query.filter_by(email=email).first():
        return jsonify({"error": "An account with this email already exists"}), 409

    # Role is always fixed to 'user' on self-registration (prevents privilege escalation)
    public_key = (data.get("public_key") or "").strip() or None
    if public_key and not _is_valid_ec_public_jwk(public_key):
        return jsonify({"error": "Invalid E2EE public key format"}), 400
    encrypted_private_key = (data.get("encrypted_private_key") or "").strip() or None
    key_salt = (data.get("key_salt") or "").strip()[:64] or None

    user = User(
        email=email,
        full_name=full_name,
        password_hash=generate_password_hash(password),
        role="user",
        public_key=public_key,
        encrypted_private_key=encrypted_private_key,
        key_salt=key_salt,
    )
    db.session.add(user)
    db.session.flush()

    raw_token, _ = create_server_session(user)
    record_audit_event(
        actor_id=user.id,
        actor_email=user.email,
        action="REGISTER",
        details={"ip": _client_ip()},
    )
    db.session.commit()

    resp = make_response(
        jsonify({"user": user.to_dict(include_key_bundle=True), "session_token": raw_token}),
        201,
    )
    set_session_cookie(resp, raw_token)
    return resp


@auth_bp.route("/login", methods=["POST"])
def login():
    data = request.get_json(silent=True) or {}
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""

    if not email or not password:
        return jsonify({"error": "Email and password are required"}), 400

    window_start = datetime.now(timezone.utc) - timedelta(minutes=5)
    recent_failures = (
        AuditLog.query.filter(
            AuditLog.action == "LOGIN_FAILED",
            AuditLog.actor_email == email,
            AuditLog.timestamp >= window_start,
        ).count()
    )
    if recent_failures >= 10:
        return jsonify(
            {"error": "Too many failed login attempts. Please wait 5 minutes and try again."}
        ), 429

    user = User.query.filter_by(email=email).first()
    if not user or not check_password_hash(user.password_hash, password):
        record_audit_event(
            actor_id=user.id if user else None,
            actor_email=email,
            action="LOGIN_FAILED",
            details={"ip": _client_ip()},
            commit=True,
        )
        return jsonify({"error": "Invalid email or password"}), 401

    raw_token, _ = create_server_session(user)
    record_audit_event(
        actor_id=user.id,
        actor_email=user.email,
        action="LOGIN",
        details={"ip": _client_ip()},
    )
    db.session.commit()

    resp = make_response(
        jsonify({"user": user.to_dict(include_key_bundle=True), "session_token": raw_token}),
        200,
    )
    set_session_cookie(resp, raw_token)
    return resp


@auth_bp.route("/logout", methods=["POST"])
@require_auth
def logout():
    user = g.current_user
    session_obj = g.current_session
    session_obj.revoked_at = datetime.now(timezone.utc)

    record_audit_event(
        actor_id=user.id,
        actor_email=user.email,
        action="LOGOUT",
        details={"ip": _client_ip()},
    )
    db.session.commit()

    resp = make_response(jsonify({"message": "Logged out successfully"}), 200)
    clear_session_cookie(resp)
    return resp


@auth_bp.route("/session", methods=["GET"])
def session_status():
    user, session_obj = get_active_session_from_request()
    if not user or not session_obj:
        return jsonify({"authenticated": False, "user": None}), 200
    return jsonify({"authenticated": True, "user": user.to_dict(include_key_bundle=True)}), 200


@auth_bp.route("/me", methods=["GET"])
@require_auth
def me():
    return jsonify({"user": g.current_user.to_dict(include_key_bundle=True)}), 200


@auth_bp.route("/keys", methods=["PUT"])
@require_auth
def save_e2ee_keys():
    data = request.get_json(silent=True) or {}
    public_key = (data.get("public_key") or "").strip()
    encrypted_private_key = (data.get("encrypted_private_key") or "").strip()
    key_salt = (data.get("key_salt") or "").strip()[:64]

    if not public_key or not encrypted_private_key or not key_salt:
        return jsonify({"error": "public_key, encrypted_private_key, and key_salt are required"}), 400
    if not _is_valid_ec_public_jwk(public_key):
        return jsonify({"error": "public_key must be a valid ECDH P-256 public JWK"}), 400

    user = g.current_user
    user.public_key = public_key
    user.encrypted_private_key = encrypted_private_key
    user.key_salt = key_salt
    db.session.commit()
    return jsonify({"user": user.to_dict(include_key_bundle=True)}), 200


@auth_bp.route("/public-key", methods=["GET"])
@require_auth
def lookup_public_key():
    email = (request.args.get("email") or "").strip().lower()
    if not email:
        return jsonify({"error": "Email query parameter is required"}), 400
    target = User.query.filter_by(email=email).first()
    if not target:
        return jsonify({"error": f"No TrustVault account found for {email}"}), 404
    return jsonify(
        {
            "user_id": target.id,
            "email": target.email,
            "full_name": target.full_name,
            "public_key": target.public_key,
        }
    ), 200


@auth_bp.route("/change-password", methods=["POST"])
@require_auth
def change_password():
    user = g.current_user
    data = request.get_json(silent=True) or {}
    current_password = data.get("current_password") or ""
    new_password = data.get("new_password") or ""

    if not current_password or not check_password_hash(user.password_hash, current_password):
        return jsonify({"error": "Current password is incorrect"}), 401
    if len(new_password) < 8:
        return jsonify({"error": "New password must be at least 8 characters long"}), 400

    public_key = (data.get("public_key") or "").strip() or None
    encrypted_private_key = (data.get("encrypted_private_key") or "").strip() or None
    key_salt = (data.get("key_salt") or "").strip()[:64] or None
    if public_key and not _is_valid_ec_public_jwk(public_key):
        return jsonify({"error": "Invalid E2EE public key format"}), 400

    user.password_hash = generate_password_hash(new_password)
    if encrypted_private_key and key_salt:
        if public_key:
            user.public_key = public_key
        user.encrypted_private_key = encrypted_private_key
        user.key_salt = key_salt

    now = datetime.now(timezone.utc)
    revoked_count = (
        Session.query.filter(
            Session.user_id == user.id,
            Session.id != g.current_session.id,
            Session.revoked_at.is_(None),
        ).update({"revoked_at": now}, synchronize_session=False)
    )

    record_audit_event(
        actor_id=user.id,
        actor_email=user.email,
        action="PASSWORD_CHANGE",
        details={"revoked_other_sessions": revoked_count, "ip": _client_ip()},
    )
    db.session.commit()
    return jsonify(
        {
            "message": "Password updated and other active sessions signed out.",
            "user": user.to_dict(include_key_bundle=True),
        }
    ), 200


@auth_bp.route("/sessions", methods=["GET"])
@require_auth
def list_sessions():
    user = g.current_user
    now = datetime.now(timezone.utc)
    active = (
        Session.query.filter(
            Session.user_id == user.id,
            Session.revoked_at.is_(None),
            Session.expires_at > now,
        )
        .order_by(Session.created_at.desc())
        .all()
    )
    return jsonify(
        {
            "sessions": [
                {
                    "id": s.id,
                    "ip_address": s.ip_address,
                    "user_agent": s.user_agent,
                    "created_at": s.created_at.isoformat() if s.created_at else None,
                    "expires_at": s.expires_at.isoformat() if s.expires_at else None,
                    "is_current": s.id == g.current_session.id,
                }
                for s in active
            ]
        }
    ), 200


@auth_bp.route("/sessions/<session_id>", methods=["DELETE"])
@require_auth
def revoke_single_session(session_id: str):
    user = g.current_user
    target = Session.query.filter_by(id=session_id, user_id=user.id).first()
    if not target:
        return jsonify({"error": "Session not found"}), 404
    if target.revoked_at is None:
        target.revoked_at = datetime.now(timezone.utc)
        record_audit_event(
            actor_id=user.id,
            actor_email=user.email,
            action="SESSION_REVOKE",
            details={"session_id": target.id, "ip": _client_ip()},
        )
        db.session.commit()
    return jsonify({"message": "Session revoked"}), 200


@auth_bp.route("/sessions/revoke-others", methods=["POST"])
@require_auth
def revoke_other_sessions():
    user = g.current_user
    now = datetime.now(timezone.utc)
    revoked_count = (
        Session.query.filter(
            Session.user_id == user.id,
            Session.id != g.current_session.id,
            Session.revoked_at.is_(None),
        ).update({"revoked_at": now}, synchronize_session=False)
    )
    record_audit_event(
        actor_id=user.id,
        actor_email=user.email,
        action="SESSION_REVOKE",
        details={"revoked_others_count": revoked_count, "ip": _client_ip()},
    )
    db.session.commit()
    return jsonify({"revoked_count": revoked_count, "message": "Signed out other devices"}), 200


@auth_bp.route("/avatar", methods=["POST"])
@require_auth
def upload_avatar():
    if "avatar" not in request.files:
        return jsonify({"error": "Profile image file is required"}), 400

    file_storage = request.files["avatar"]
    if not file_storage or not file_storage.filename:
        return jsonify({"error": "No image selected"}), 400

    try:
        new_filename = save_avatar_image(file_storage)
    except ValueError:
        return jsonify({"error": "Image is not uploaded well reupload again"}), 400

    user = g.current_user
    old_filename = user.avatar_filename
    user.avatar_filename = new_filename
    db.session.commit()

    if old_filename:
        delete_avatar_file(old_filename)

    return jsonify({"user": user.to_dict(include_key_bundle=True)}), 200


@auth_bp.route("/avatar", methods=["DELETE"])
@require_auth
def remove_avatar():
    user = g.current_user
    old_filename = user.avatar_filename
    user.avatar_filename = None
    db.session.commit()

    if old_filename:
        delete_avatar_file(old_filename)

    return jsonify({"user": user.to_dict(include_key_bundle=True)}), 200


@auth_bp.route("/avatar/<user_id>", methods=["GET"])
@require_auth
def get_avatar(user_id: str):
    target_user = db.session.get(User, user_id)
    if not target_user or not target_user.avatar_filename:
        return jsonify({"error": "Avatar not found"}), 404

    loaded = read_avatar_bytes(target_user.avatar_filename)
    if loaded is None:
        return jsonify({"error": "Avatar file unavailable"}), 404
    image_bytes, mime = loaded

    resp = Response(image_bytes, mimetype=mime, status=200)
    resp.headers["Cache-Control"] = "public, max-age=3600"
    resp.headers["X-Content-Type-Options"] = "nosniff"
    return resp
