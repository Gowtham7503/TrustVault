import os
from datetime import timedelta


def _normalize_database_url(url: str) -> str:
    """Normalize postgres:// URLs (used by some PaaS providers) to postgresql://."""
    if url.startswith("postgres://"):
        return url.replace("postgres://", "postgresql://", 1)
    return url


class Config:
    SECRET_KEY = os.environ.get("SECRET_KEY", "dev-only-change-this-secret-key-trustvault")
    SQLALCHEMY_DATABASE_URI = _normalize_database_url(
        os.environ.get("DATABASE_URL", "sqlite:///trustvault_dev.db")
    )
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    SQLALCHEMY_ENGINE_OPTIONS = {
        "pool_pre_ping": True,
    }

    BASE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    UPLOAD_DIR = os.path.abspath(
        os.environ.get("UPLOAD_DIR", os.path.join(BASE_DIR, "uploads"))
    )
    MAX_CONTENT_LENGTH = int(os.environ.get("MAX_UPLOAD_BYTES", 25 * 1024 * 1024))  # 25 MB

    SESSION_COOKIE_NAME = "trustvault_session"
    SESSION_TTL_HOURS = int(os.environ.get("SESSION_TTL_HOURS", 24))
    SESSION_TTL = timedelta(hours=SESSION_TTL_HOURS)
    COOKIE_SECURE = os.environ.get("COOKIE_SECURE", "false").lower() == "true"
    COOKIE_SAMESITE = os.environ.get("COOKIE_SAMESITE", "Lax")

    FRONTEND_ORIGIN = os.environ.get("FRONTEND_ORIGIN", "http://localhost:5173")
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
    SEED_ADMIN_EMAIL = ""
    SEED_ADMIN_PASSWORD = ""
