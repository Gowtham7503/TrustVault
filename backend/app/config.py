import os
import re
import secrets
from datetime import timedelta
from dotenv import load_dotenv

_BASE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
load_dotenv(os.path.join(_BASE_DIR, ".env"))


def _normalize_supabase_url(url: str) -> str:
    """Convert Supabase dashboard project links into the project API origin."""
    cleaned = (url or "").strip().rstrip("/")
    match = re.match(r"^https?://supabase\.com/dashboard/project/([a-z0-9-]+)", cleaned)
    if match:
        return f"https://{match.group(1)}.supabase.co"
    return cleaned


def _normalize_database_url(url: str) -> str:
    """Normalize postgres:// URLs, encode unescaped '@' in passwords, and enforce SSL on Supabase."""
    if url.startswith("postgres://"):
        url = url.replace("postgres://", "postgresql://", 1)

    if "://" in url:
        scheme, rest = url.split("://", 1)
        if "/" in rest:
            authority, path_and_query = rest.split("/", 1)
            suffix = "/" + path_and_query
        else:
            authority, suffix = rest, ""

        if authority.count("@") > 1:
            creds, host_part = authority.rsplit("@", 1)
            if ":" in creds:
                user, password = creds.split(":", 1)
                creds = f"{user}:{password.replace('@', '%40')}"
            authority = f"{creds}@{host_part}"

        url = f"{scheme}://{authority}{suffix}"

    if ("supabase.co" in url or "supabase.com" in url) and "sslmode=" not in url:
        sep = "&" if "?" in url else "?"
        url = f"{url}{sep}sslmode=require"

    return url


class Config:
    SECRET_KEY = os.environ.get("SECRET_KEY") or secrets.token_hex(32)
    SQLALCHEMY_DATABASE_URI = _normalize_database_url(
        os.environ.get("DATABASE_URL", "sqlite:///trustvault_dev.db")
    )
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    SQLALCHEMY_ENGINE_OPTIONS = {
        "pool_pre_ping": True,
        "pool_recycle": 300,
    }

    BASE_DIR = _BASE_DIR
    UPLOAD_DIR = os.path.abspath(
        os.environ.get("UPLOAD_DIR", os.path.join(BASE_DIR, "uploads"))
    )
    MAX_FILE_BYTES = int(os.environ.get("MAX_FILE_BYTES", 10 * 1024 * 1024))  # 10 MB per file
    MAX_USER_STORAGE_BYTES = int(
        os.environ.get("MAX_USER_STORAGE_BYTES", 100 * 1024 * 1024)
    )  # 100 MB per user
    # Allow 1 MB headroom for multipart/form-data headers so exact 10 MB files pass Flask pre-parsing
    MAX_CONTENT_LENGTH = int(
        os.environ.get("MAX_UPLOAD_BYTES", MAX_FILE_BYTES + 1024 * 1024)
    )

    SUPABASE_URL = _normalize_supabase_url(os.environ.get("SUPABASE_URL", ""))
    SUPABASE_SECRET_KEY = (os.environ.get("SUPABASE_SECRET_KEY") or "").strip()
    SUPABASE_STORAGE_BUCKET = (
        os.environ.get("SUPABASE_STORAGE_BUCKET") or "TrustVault Files"
    ).strip()

    _IS_RENDER = os.environ.get("RENDER", "").lower() == "true"
    SESSION_COOKIE_NAME = "trustvault_session"
    SESSION_TTL_HOURS = int(os.environ.get("SESSION_TTL_HOURS", 24))
    SESSION_TTL = timedelta(hours=SESSION_TTL_HOURS)
    COOKIE_SECURE = (
        os.environ.get("COOKIE_SECURE", "true" if _IS_RENDER else "false").lower() == "true"
    )
    COOKIE_SAMESITE = os.environ.get("COOKIE_SAMESITE", "None" if _IS_RENDER else "Lax")

    FRONTEND_ORIGIN = os.environ.get(
        "FRONTEND_ORIGIN",
        "http://localhost:5173,http://127.0.0.1:5173,https://frontend-smoky-rho.vercel.app,https://frontend-smoky-rho-mcc1tj999h.vercel.app,https://frontend-7oalv8tam-gowtham7503s-projects.vercel.app,https://frontend-*-gowtham7503s-projects.vercel.app",
    )
    SERVE_FRONTEND = os.environ.get("SERVE_FRONTEND", "false").lower() == "true"
    FRONTEND_DIST_DIR = os.path.abspath(
        os.environ.get(
            "FRONTEND_DIST_DIR",
            os.path.join(BASE_DIR, "..", "frontend", "dist"),
        )
    )

    SEED_ADMIN_EMAIL = os.environ.get("SEED_ADMIN_EMAIL", "")
    SEED_ADMIN_PASSWORD = os.environ.get("SEED_ADMIN_PASSWORD", "")
    SEED_ADMIN_NAME = os.environ.get("SEED_ADMIN_NAME", "Security Admin")


class TestConfig(Config):
    TESTING = True
    SQLALCHEMY_DATABASE_URI = "sqlite:///:memory:"
    COOKIE_SECURE = False
    COOKIE_SAMESITE = "Lax"
    FRONTEND_ORIGIN = (
        "http://localhost:5173,http://127.0.0.1:5173,"
        "https://frontend-smoky-rho.vercel.app,"
        "https://frontend-smoky-rho-mcc1tj999h.vercel.app,"
        "https://frontend-7oalv8tam-gowtham7503s-projects.vercel.app,"
        "https://frontend-*-gowtham7503s-projects.vercel.app"
    )
    SEED_ADMIN_EMAIL = ""
    SEED_ADMIN_PASSWORD = ""
    SUPABASE_URL = ""
    SUPABASE_SECRET_KEY = ""
