import hashlib
import secrets
from datetime import datetime, timezone
from functools import wraps
from typing import Optional, Tuple
from flask import current_app, g, jsonify, request
from ..extensions import db
from ..models import Session, User


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def hash_session_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def create_server_session(user: User) -> Tuple[str, Session]:
    raw_token = secrets.token_urlsafe(32)
    token_hash = hash_session_token(raw_token)
    now = datetime.now(timezone.utc)
    expires_at = now + current_app.config["SESSION_TTL"]

    ip_address = request.headers.get("X-Forwarded-For", request.remote_addr or "")
    if "," in ip_address:
        ip_address = ip_address.split(",")[0].strip()

    user_agent = (request.headers.get("User-Agent") or "")[:255]

    session_obj = Session(
        user_id=user.id,
        token_hash=token_hash,
        ip_address=ip_address[:64],
        user_agent=user_agent,
        created_at=now,
        expires_at=expires_at,
    )
    db.session.add(session_obj)
    return raw_token, session_obj


def get_active_session_from_request() -> Tuple[Optional[User], Optional[Session]]:
    raw_token = None
    auth_header = request.headers.get("Authorization", "")
    if auth_header.startswith("Bearer "):
        raw_token = auth_header[7:].strip()

    if not raw_token:
        cookie_name = current_app.config["SESSION_COOKIE_NAME"]
        raw_token = request.cookies.get(cookie_name)

    if not raw_token:
        return None, None

    token_hash = hash_session_token(raw_token)
    session_obj = Session.query.filter_by(token_hash=token_hash).first()
    if not session_obj or session_obj.revoked_at is not None:
        return None, None

    if _ensure_utc(session_obj.expires_at) <= datetime.now(timezone.utc):
        return None, None

    user = db.session.get(User, session_obj.user_id)
    if not user:
        return None, None

    return user, session_obj


def set_session_cookie(response, raw_token: str) -> None:
    ttl_seconds = int(current_app.config["SESSION_TTL"].total_seconds())
    response.set_cookie(
        current_app.config["SESSION_COOKIE_NAME"],
        raw_token,
        max_age=ttl_seconds,
        httponly=True,
        secure=current_app.config["COOKIE_SECURE"],
        samesite=current_app.config["COOKIE_SAMESITE"],
        path="/",
    )


def clear_session_cookie(response) -> None:
    response.delete_cookie(
        current_app.config["SESSION_COOKIE_NAME"],
        path="/",
        httponly=True,
        secure=current_app.config["COOKIE_SECURE"],
        samesite=current_app.config["COOKIE_SAMESITE"],
    )


def require_auth(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        user, session_obj = get_active_session_from_request()
        if not user or not session_obj:
            return jsonify({"error": "Authentication required"}), 401
        g.current_user = user
        g.current_session = session_obj
        return fn(*args, **kwargs)

    return wrapper


def require_admin(fn):
    @wraps(fn)
    @require_auth
    def wrapper(*args, **kwargs):
        if g.current_user.role != "admin":
            return jsonify({"error": "Admin privileges required"}), 403
        return fn(*args, **kwargs)

    return wrapper
