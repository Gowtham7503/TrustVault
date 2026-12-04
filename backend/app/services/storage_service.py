import hashlib
import mimetypes
import os
import uuid
from typing import Tuple
from flask import current_app
from werkzeug.utils import secure_filename

ALLOWED_INLINE_MIME_PREFIXES = ("image/", "text/")
ALLOWED_INLINE_MIMES = {
    "application/pdf",
    "application/json",
}


def get_upload_dir() -> str:
    upload_dir = current_app.config["UPLOAD_DIR"]
    os.makedirs(upload_dir, exist_ok=True)
    return os.path.realpath(upload_dir)


def sanitize_display_filename(raw_filename: str) -> str:
    cleaned = secure_filename(raw_filename or "")
    return cleaned if cleaned else "document"


def infer_mime_type(filename: str, provided_mime: str) -> str:
    guessed, _ = mimetypes.guess_type(filename)
    if guessed:
        return guessed
    if provided_mime and provided_mime != "application/octet-stream":
        return provided_mime[:120]
    return "application/octet-stream"


def is_safe_inline_mime(mime_type: str) -> bool:
    # Prevent stored XSS via SVG or HTML rendered inline
    lowered = (mime_type or "").lower()
    if lowered in ("text/html", "application/xhtml+xml", "image/svg+xml"):
        return False
    if lowered in ALLOWED_INLINE_MIMES:
        return True
    return any(lowered.startswith(prefix) for prefix in ALLOWED_INLINE_MIME_PREFIXES)


def save_uploaded_file(file_storage) -> Tuple[str, str, int, str]:
    """Save file under a UUID name inside UPLOAD_DIR and return (storage_name, sanitized_name, size, sha256)."""
    upload_dir = get_upload_dir()
    sanitized_name = sanitize_display_filename(file_storage.filename)
    storage_filename = f"{uuid.uuid4()}.bin"
    dest_path = os.path.realpath(os.path.join(upload_dir, storage_filename))

    if not dest_path.startswith(upload_dir + os.sep):
        raise ValueError("Invalid upload path")

    hasher = hashlib.sha256()
    total_bytes = 0

    with open(dest_path, "wb") as out_f:
        while True:
            chunk = file_storage.stream.read(65536)
            if not chunk:
                break
            out_f.write(chunk)
            hasher.update(chunk)
            total_bytes += len(chunk)

    return storage_filename, sanitized_name, total_bytes, hasher.hexdigest()


def resolve_stored_file_path(storage_filename: str) -> str:
    upload_dir = get_upload_dir()
    candidate = os.path.realpath(os.path.join(upload_dir, storage_filename))
    if not candidate.startswith(upload_dir + os.sep):
        raise ValueError("Path traversal blocked")
    return candidate


def delete_stored_file(storage_filename: str) -> None:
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
    """Validate and save a profile picture inside UPLOAD_DIR/avatars."""
    sanitized = sanitize_display_filename(file_storage.filename)
    _, ext = os.path.splitext(sanitized.lower())
    if ext not in ALLOWED_AVATAR_EXTS:
        raise ValueError("Profile image must be PNG, JPG, WEBP, or GIF")

    raw_bytes = file_storage.stream.read(MAX_AVATAR_BYTES + 1)
    if not raw_bytes:
        raise ValueError("Profile image cannot be empty")
    if len(raw_bytes) > MAX_AVATAR_BYTES:
        raise ValueError("Profile image must be 5 MB or smaller")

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


def delete_avatar_file(filename: str) -> None:
    if not filename:
        return
    path, _ = resolve_avatar_path(filename)
    if os.path.exists(path):
        os.remove(path)
