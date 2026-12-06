import hashlib
import mimetypes
import os
import re
import urllib.error
import urllib.parse
import urllib.request
import uuid
from typing import Dict, Optional, Tuple
from flask import Response, current_app, send_file
from sqlalchemy import func
from werkzeug.utils import secure_filename
from ..extensions import db

ALLOWED_INLINE_MIME_PREFIXES = ("image/", "text/", "video/", "audio/")
ALLOWED_INLINE_MIMES = {
    "application/pdf",
    "application/json",
}
_EXTRA_EXTENSION_MIMES = {
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".doc": "application/msword",
    ".ppt": "application/vnd.ms-powerpoint",
    ".xls": "application/vnd.ms-excel",
    ".webp": "image/webp",
    ".m4a": "audio/mp4",
    ".aac": "audio/aac",
    ".flac": "audio/flac",
    ".ogg": "audio/ogg",
    ".wav": "audio/wav",
    ".mp3": "audio/mpeg",
    ".mp4": "video/mp4",
    ".m4v": "video/mp4",
    ".mov": "video/quicktime",
    ".webm": "video/webm",
    ".csv": "text/csv",
    ".md": "text/markdown",
}
SUPABASE_STORAGE_PREFIX = "supabase://"


class FileTooLargeError(ValueError):
    """Raised when a single uploaded file exceeds MAX_FILE_BYTES."""


class StorageQuotaExceededError(ValueError):
    """Raised when uploading a file would exceed MAX_USER_STORAGE_BYTES."""


def _format_mb(num_bytes: int) -> str:
    return f"{num_bytes / (1024 * 1024):.2f}"


def get_user_used_storage_bytes(user_id: str) -> int:
    """Return total stored document bytes currently owned by a user."""
    from ..models import Document

    total = (
        db.session.query(func.coalesce(func.sum(Document.size_bytes), 0))
        .filter(Document.owner_id == user_id)
        .scalar()
    )
    return int(total or 0)


def _supabase_storage_configured() -> bool:
    if current_app.config.get("TESTING"):
        return False
    url = (current_app.config.get("SUPABASE_URL") or "").strip()
    bucket = (current_app.config.get("SUPABASE_STORAGE_BUCKET") or "").strip()
    key = (current_app.config.get("SUPABASE_SECRET_KEY") or "").strip()
    # Supabase Storage REST expects either a service_role JWT (eyJ...) or sb_secret_... key.
    return bool(url and bucket and (key.startswith("eyJ") or key.startswith("sb_secret_")))


def get_user_storage_summary(user_id: str) -> Dict[str, object]:
    """Return storage usage, quota, and per-file limit metadata for a user."""
    used = get_user_used_storage_bytes(user_id)
    quota = int(current_app.config.get("MAX_USER_STORAGE_BYTES", 100 * 1024 * 1024))
    max_file = int(current_app.config.get("MAX_FILE_BYTES", 10 * 1024 * 1024))
    return {
        "used_bytes": used,
        "quota_bytes": quota,
        "max_file_bytes": max_file,
        "remaining_bytes": max(0, quota - used),
        "storage_backend": "supabase" if _supabase_storage_configured() else "local",
    }


def _supabase_headers(content_type: Optional[str] = None) -> Dict[str, str]:
    key = (current_app.config.get("SUPABASE_SECRET_KEY") or "").strip()
    headers = {
        "Authorization": f"Bearer {key}",
        "apikey": key,
    }
    if content_type:
        headers["Content-Type"] = content_type
    return headers


def _supabase_object_url(object_key: str, authenticated_read: bool = False) -> str:
    base_url = (current_app.config.get("SUPABASE_URL") or "").strip().rstrip("/")
    bucket = urllib.parse.quote(
        (current_app.config.get("SUPABASE_STORAGE_BUCKET") or "TrustVault Files").strip(),
        safe="",
    )
    quoted_key = urllib.parse.quote(object_key.lstrip("/"), safe="/")
    prefix = "/storage/v1/object/authenticated" if authenticated_read else "/storage/v1/object"
    return f"{base_url}{prefix}/{bucket}/{quoted_key}"


def get_upload_dir() -> str:
    upload_dir = current_app.config["UPLOAD_DIR"]
    os.makedirs(upload_dir, exist_ok=True)
    return os.path.realpath(upload_dir)


def sanitize_display_filename(raw_filename: str) -> str:
    cleaned = secure_filename(raw_filename or "")
    return cleaned if cleaned else "document"


_SAFE_MIME_RE = re.compile(r"^[a-z0-9!#$&^_.+-]+/[a-z0-9!#$&^_.+-]+$", re.IGNORECASE)


def infer_mime_type(filename: str, provided_mime: str) -> str:
    ext = os.path.splitext((filename or "").strip())[1].lower()
    if ext in _EXTRA_EXTENSION_MIMES:
        return _EXTRA_EXTENSION_MIMES[ext]
    guessed, _ = mimetypes.guess_type(filename)
    if guessed:
        return guessed
    cleaned = (provided_mime or "").split(";", 1)[0].strip().lower()
    if cleaned and cleaned != "application/octet-stream" and _SAFE_MIME_RE.match(cleaned):
        return cleaned[:120]
    return "application/octet-stream"


def is_safe_inline_mime(mime_type: str) -> bool:
    # Prevent stored XSS via SVG or HTML rendered inline
    lowered = (mime_type or "").split(";", 1)[0].strip().lower()
    if lowered in ("text/html", "application/xhtml+xml", "image/svg+xml"):
        return False
    if lowered in ALLOWED_INLINE_MIMES:
        return True
    return any(lowered.startswith(prefix) for prefix in ALLOWED_INLINE_MIME_PREFIXES)


def resolve_non_e2ee_view_mime(mime_type: Optional[str]) -> str:
    """Return a safe Content-Type for unencrypted /view responses without mislabeling binary formats as text."""
    lowered = (mime_type or "").split(";", 1)[0].strip().lower()
    if is_safe_inline_mime(lowered):
        return mime_type or lowered
    if lowered in ("text/html", "application/xhtml+xml", "image/svg+xml") or lowered.startswith("text/"):
        return "text/plain; charset=utf-8"
    return "application/octet-stream"


def _read_bounded_file(file_storage, max_file_bytes: int) -> Tuple[bytes, int, str]:
    """Read an uploaded stream up to max_file_bytes and compute its SHA-256."""
    hasher = hashlib.sha256()
    chunks = []
    total_bytes = 0

    while True:
        chunk = file_storage.stream.read(65536)
        if not chunk:
            break
        total_bytes += len(chunk)
        if total_bytes > max_file_bytes:
            max_mb = max(1, max_file_bytes // (1024 * 1024))
            raise FileTooLargeError(f"Each file must be {max_mb} MB or smaller")
        hasher.update(chunk)
        chunks.append(chunk)

    return b"".join(chunks), total_bytes, hasher.hexdigest()


def _upload_to_supabase(object_key: str, raw_bytes: bytes, content_type: str) -> None:
    url = _supabase_object_url(object_key, authenticated_read=False)
    headers = _supabase_headers(content_type=content_type or "application/octet-stream")
    headers["x-upsert"] = "false"
    req = urllib.request.Request(url, data=raw_bytes, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=30):
            return
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="ignore")
        raise ValueError(f"Supabase storage upload failed ({exc.code}): {detail}") from exc


def _download_from_supabase(object_key: str) -> Optional[bytes]:
    url = _supabase_object_url(object_key, authenticated_read=True)
    req = urllib.request.Request(url, headers=_supabase_headers(), method="GET")
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return resp.read()
    except urllib.error.HTTPError as exc:
        if exc.code in (400, 404):
            return None
        detail = exc.read().decode("utf-8", errors="ignore")
        raise ValueError(f"Supabase storage read failed ({exc.code}): {detail}") from exc


def _delete_from_supabase(object_key: str) -> None:
    url = _supabase_object_url(object_key, authenticated_read=False)
    req = urllib.request.Request(url, headers=_supabase_headers(), method="DELETE")
    try:
        with urllib.request.urlopen(req, timeout=20):
            return
    except urllib.error.HTTPError as exc:
        if exc.code not in (400, 404):
            raise


def save_uploaded_file(
    file_storage,
    owner_id: Optional[str] = None,
    content_type: Optional[str] = None,
) -> Tuple[str, str, int, str]:
    """Validate size/quota and store file in Supabase or UPLOAD_DIR."""
    sanitized_name = sanitize_display_filename(file_storage.filename)
    max_file_bytes = int(current_app.config.get("MAX_FILE_BYTES", 10 * 1024 * 1024))
    max_user_bytes = int(current_app.config.get("MAX_USER_STORAGE_BYTES", 100 * 1024 * 1024))

    used_bytes = get_user_used_storage_bytes(owner_id) if owner_id else 0
    if owner_id and used_bytes >= max_user_bytes:
        quota_mb = max(1, max_user_bytes // (1024 * 1024))
        raise StorageQuotaExceededError(
            f"Storage limit exceeded: maximum {quota_mb} MB allowed per user (0.00 MB remaining)"
        )

    raw_bytes, total_bytes, sha256_hex = _read_bounded_file(file_storage, max_file_bytes)
    if total_bytes == 0:
        return "", sanitized_name, 0, ""

    if owner_id and (used_bytes + total_bytes) > max_user_bytes:
        quota_mb = max(1, max_user_bytes // (1024 * 1024))
        remaining = max(0, max_user_bytes - used_bytes)
        raise StorageQuotaExceededError(
            f"Storage limit exceeded: maximum {quota_mb} MB allowed per user ({_format_mb(remaining)} MB remaining)"
        )

    if _supabase_storage_configured():
        prefix = f"{owner_id}/" if owner_id else ""
        object_key = f"{prefix}{uuid.uuid4()}.bin"
        _upload_to_supabase(
            object_key,
            raw_bytes,
            content_type or file_storage.mimetype or "application/octet-stream",
        )
        return f"{SUPABASE_STORAGE_PREFIX}{object_key}", sanitized_name, total_bytes, sha256_hex

    upload_dir = get_upload_dir()
    storage_filename = f"{uuid.uuid4()}.bin"
    dest_path = os.path.realpath(os.path.join(upload_dir, storage_filename))
    if not dest_path.startswith(upload_dir + os.sep):
        raise ValueError("Invalid upload path")

    with open(dest_path, "wb") as out_f:
        out_f.write(raw_bytes)

    return storage_filename, sanitized_name, total_bytes, sha256_hex


def duplicate_stored_file(
    source_storage_filename: str,
    *,
    owner_id: str,
    content_type: str = "application/octet-stream",
) -> Tuple[str, int, str]:
    """Copy an existing stored ciphertext blob into a new owner's quota-checked storage object."""
    max_file_bytes = int(current_app.config.get("MAX_FILE_BYTES", 10 * 1024 * 1024))
    max_user_bytes = int(current_app.config.get("MAX_USER_STORAGE_BYTES", 100 * 1024 * 1024))
    used_bytes = get_user_used_storage_bytes(owner_id)

    if source_storage_filename.startswith(SUPABASE_STORAGE_PREFIX):
        object_key = source_storage_filename[len(SUPABASE_STORAGE_PREFIX) :]
        raw_bytes = _download_from_supabase(object_key)
        if raw_bytes is None:
            raise FileNotFoundError("Stored file is unavailable")
    else:
        src_path = resolve_stored_file_path(source_storage_filename)
        if not os.path.exists(src_path):
            raise FileNotFoundError("Stored file is unavailable")
        with open(src_path, "rb") as f:
            raw_bytes = f.read()

    total_bytes = len(raw_bytes)
    if total_bytes == 0:
        raise ValueError("Source file is empty")
    if total_bytes > max_file_bytes:
        raise ValueError("Source file exceeds maximum file size limit")
    if (used_bytes + total_bytes) > max_user_bytes:
        quota_mb = max(1, max_user_bytes // (1024 * 1024))
        remaining = max(0, max_user_bytes - used_bytes)
        raise StorageQuotaExceededError(
            f"Storage limit exceeded: maximum {quota_mb} MB allowed per user ({_format_mb(remaining)} MB remaining)"
        )

    sha256_hex = hashlib.sha256(raw_bytes).hexdigest()

    if _supabase_storage_configured():
        dest_key = f"{owner_id}/{uuid.uuid4()}.bin"
        _upload_to_supabase(dest_key, raw_bytes, content_type)
        return f"{SUPABASE_STORAGE_PREFIX}{dest_key}", total_bytes, sha256_hex

    upload_dir = get_upload_dir()
    dest_name = f"{uuid.uuid4()}.bin"
    dest_path = os.path.realpath(os.path.join(upload_dir, dest_name))
    if not dest_path.startswith(upload_dir + os.sep):
        raise ValueError("Invalid destination path")
    with open(dest_path, "wb") as out_f:
        out_f.write(raw_bytes)
    return dest_name, total_bytes, sha256_hex


def resolve_stored_file_path(storage_filename: str) -> str:
    upload_dir = get_upload_dir()
    candidate = os.path.realpath(os.path.join(upload_dir, storage_filename))
    if not candidate.startswith(upload_dir + os.sep):
        raise ValueError("Path traversal blocked")
    return candidate


def build_stored_file_response(
    storage_filename: str,
    *,
    mimetype: str,
    as_attachment: bool,
    download_name: str,
) -> Optional[Response]:
    """Serve stored file bytes from Supabase Storage or local UPLOAD_DIR."""
    if storage_filename.startswith(SUPABASE_STORAGE_PREFIX):
        object_key = storage_filename[len(SUPABASE_STORAGE_PREFIX) :]
        raw_bytes = _download_from_supabase(object_key)
        if raw_bytes is None:
            return None
        resp = Response(raw_bytes, mimetype=mimetype, status=200)
        disposition = "attachment" if as_attachment else "inline"
        safe_name = sanitize_display_filename(download_name)
        resp.headers["Content-Disposition"] = f'{disposition}; filename="{safe_name}"'
        return resp

    file_path = resolve_stored_file_path(storage_filename)
    if not os.path.exists(file_path):
        return None
    return send_file(
        file_path,
        mimetype=mimetype,
        as_attachment=as_attachment,
        download_name=download_name,
        conditional=False,
        max_age=0,
    )


def delete_stored_file(storage_filename: str) -> None:
    if not storage_filename:
        return
    if storage_filename.startswith(SUPABASE_STORAGE_PREFIX):
        _delete_from_supabase(storage_filename[len(SUPABASE_STORAGE_PREFIX) :])
        return
    path = resolve_stored_file_path(storage_filename)
    if os.path.exists(path):
        os.remove(path)


ALLOWED_AVATAR_EXTS = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
}
MAX_AVATAR_BYTES = 5 * 1024 * 1024


def get_avatar_dir() -> str:
    avatar_dir = os.path.join(get_upload_dir(), "avatars")
    os.makedirs(avatar_dir, exist_ok=True)
    return os.path.realpath(avatar_dir)


def save_avatar_image(file_storage) -> str:
    """Validate and save a profile picture in Supabase Storage or UPLOAD_DIR/avatars."""
    sanitized = sanitize_display_filename(file_storage.filename)
    _, ext = os.path.splitext(sanitized.lower())
    if ext not in ALLOWED_AVATAR_EXTS:
        raise ValueError("Profile image must be PNG, JPG, WEBP, or GIF")

    raw_bytes = file_storage.stream.read(MAX_AVATAR_BYTES + 1)
    if not raw_bytes:
        raise ValueError("Profile image cannot be empty")
    if len(raw_bytes) > MAX_AVATAR_BYTES:
        raise ValueError("Profile image must be 5 MB or smaller")

    if _supabase_storage_configured():
        object_key = f"avatars/{uuid.uuid4()}{ext}"
        _upload_to_supabase(object_key, raw_bytes, ALLOWED_AVATAR_EXTS[ext])
        return f"{SUPABASE_STORAGE_PREFIX}{object_key}"

    avatar_dir = get_avatar_dir()
    filename = f"{uuid.uuid4()}{ext}"
    dest = os.path.realpath(os.path.join(avatar_dir, filename))
    if not dest.startswith(avatar_dir + os.sep):
        raise ValueError("Invalid avatar path")

    with open(dest, "wb") as out_f:
        out_f.write(raw_bytes)
    return filename


def resolve_avatar_path(filename: str) -> Tuple[str, str]:
    avatar_dir = get_avatar_dir()
    candidate = os.path.realpath(os.path.join(avatar_dir, filename))
    if not candidate.startswith(avatar_dir + os.sep):
        raise ValueError("Path traversal blocked")
    _, ext = os.path.splitext(filename.lower())
    mime = ALLOWED_AVATAR_EXTS.get(ext, "application/octet-stream")
    return candidate, mime


def read_avatar_bytes(filename: str) -> Optional[Tuple[bytes, str]]:
    """Load avatar image bytes and MIME type from Supabase Storage or local disk."""
    if not filename:
        return None
    _, ext = os.path.splitext(filename.lower())
    mime = ALLOWED_AVATAR_EXTS.get(ext, "application/octet-stream")
    if filename.startswith(SUPABASE_STORAGE_PREFIX):
        raw_bytes = _download_from_supabase(filename[len(SUPABASE_STORAGE_PREFIX) :])
        return (raw_bytes, mime) if raw_bytes is not None else None

    path, local_mime = resolve_avatar_path(filename)
    if not os.path.exists(path):
        return None
    with open(path, "rb") as f:
        return f.read(), local_mime


def delete_avatar_file(filename: str) -> None:
    if not filename:
        return
    if filename.startswith(SUPABASE_STORAGE_PREFIX):
        _delete_from_supabase(filename[len(SUPABASE_STORAGE_PREFIX) :])
        return
    path, _ = resolve_avatar_path(filename)
    if os.path.exists(path):
        os.remove(path)
