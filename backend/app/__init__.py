import os
import re
from flask import Flask, jsonify, request, send_from_directory
from flask_cors import CORS
from sqlalchemy import text
from werkzeug.middleware.proxy_fix import ProxyFix
from werkzeug.security import generate_password_hash
from .config import Config
from .db_migrate import init_database_and_triggers
from .extensions import db
from .models import User
from .routes.audit import audit_bp
from .routes.auth import auth_bp
from .routes.documents import documents_bp
from .routes.folders import folders_bp
from .routes.lan import lan_bp
from .routes.shares import shares_bp


REQUIRED_CORS_ORIGINS = (
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "https://frontend-smoky-rho.vercel.app",
    "https://frontend-smoky-rho-mcc1tj999h.vercel.app",
    "https://frontend-7oalv8tam-gowtham7503s-projects.vercel.app",
    "https://frontend-*-gowtham7503s-projects.vercel.app",
)

_BLOCKED_EXPOSED_SUFFIXES = (".env", ".bak", ".sql", ".db", ".sqlite", ".sqlite3", ".log", ".swp", ".old")


def _parse_cors_origins(raw_origins: str):
    """Normalize comma-separated CORS origins, always keeping Vercel & local dev origins allowed."""
    raw_items = [item.strip().rstrip("/") for item in (raw_origins or "").split(",") if item.strip()]
    if "*" in raw_items:
        return "*"

    merged = []
    for item in [*REQUIRED_CORS_ORIGINS, *raw_items]:
        if item in ("https://*.vercel.app", "http://*.vercel.app"):
            continue
        if item and item not in merged:
            merged.append(item)

    parsed = []
    for origin in merged:
        if "*" in origin:
            pattern = "^" + re.escape(origin).replace(r"\*", "[^/]+") + "$"
            parsed.append(re.compile(pattern))
        else:
            parsed.append(origin)
    return parsed


def _seed_admin(app: Flask) -> None:
    admin_email = (app.config.get("SEED_ADMIN_EMAIL") or "").strip().lower()
    admin_password = app.config.get("SEED_ADMIN_PASSWORD") or ""
    admin_name = app.config.get("SEED_ADMIN_NAME") or "Security Admin"
    if not admin_email or not admin_password:
        return

    with app.app_context():
        existing = User.query.filter_by(email=admin_email).first()
        if not existing:
            admin = User(
                email=admin_email,
                full_name=admin_name,
                password_hash=generate_password_hash(admin_password),
                role="admin",
            )
            db.session.add(admin)
            db.session.commit()


def create_app(config_class=Config) -> Flask:
    app = Flask(__name__, static_folder=None)
    app.config.from_object(config_class)
    app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1, x_prefix=1)

    os.makedirs(app.config["UPLOAD_DIR"], exist_ok=True)
    db.init_app(app)

    origins = _parse_cors_origins(app.config.get("FRONTEND_ORIGIN") or "")
    CORS(
        app,
        resources={
            r"/*": {
                "origins": origins,
                "methods": ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
                "allow_headers": ["Content-Type", "Authorization"],
            }
        },
        supports_credentials=True,
    )

    app.register_blueprint(auth_bp)
    app.register_blueprint(documents_bp)
    app.register_blueprint(folders_bp)
    app.register_blueprint(shares_bp)
    app.register_blueprint(audit_bp)
    app.register_blueprint(lan_bp)

    @app.before_request
    def block_exposed_dotfiles_and_backups():
        path_lower = (request.path or "").lower()
        segments = [seg for seg in path_lower.split("/") if seg]
        if any(seg.startswith(".") for seg in segments):
            return jsonify({"error": "Not found"}), 404
        if path_lower.endswith(_BLOCKED_EXPOSED_SUFFIXES):
            return jsonify({"error": "Not found"}), 404
        return None

    @app.after_request
    def apply_security_headers(response):
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault(
            "Permissions-Policy", "camera=(), microphone=(), geolocation=()"
        )
        if response.mimetype == "text/html":
            response.headers.setdefault(
                "Content-Security-Policy",
                "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data: blob:; img-src 'self' blob: data:; frame-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
            )
        if request.is_secure:
            response.headers.setdefault(
                "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
            )
        if request.headers.get("Access-Control-Request-Private-Network") == "true":
            response.headers["Access-Control-Allow-Private-Network"] = "true"
        return response

    @app.route("/api/health", methods=["GET"])
    def health():
        return jsonify({"status": "ok"}), 200

    @app.route("/test-db", methods=["GET"])
    def test_db():
        try:
            result = db.session.execute(text("SELECT 1")).scalar()
            if result == 1:
                return jsonify({"status": "success", "message": "Database connected!"}), 200
            return jsonify({"status": "error", "message": "Unexpected query result"}), 500
        except Exception:
            db.session.rollback()
            return jsonify({"status": "error", "message": "Database connection check failed"}), 500

    @app.errorhandler(413)
    def file_too_large(_err):
        max_mb = max(1, app.config.get("MAX_FILE_BYTES", 10 * 1024 * 1024) // (1024 * 1024))
        return jsonify({"error": f"File exceeds maximum allowed upload size ({max_mb} MB)"}), 413

    @app.errorhandler(500)
    def internal_server_error(err):
        if app.config.get("TESTING"):
            raise err
        app.logger.exception("Unhandled 500 error: %s", err)
        db.session.rollback()
        return jsonify({"error": "Server encountered an unexpected error. Please retry shortly."}), 500

    if app.config.get("SERVE_FRONTEND"):
        dist_dir_abs = os.path.abspath(app.config["FRONTEND_DIST_DIR"])

        @app.route("/", defaults={"path": ""})
        @app.route("/<path:path>")
        def serve_spa(path: str):
            if path.startswith("api/"):
                return jsonify({"error": "Endpoint not found"}), 404
            if path:
                candidate_abs = os.path.abspath(os.path.join(dist_dir_abs, path))
                try:
                    in_root = os.path.commonpath([dist_dir_abs, candidate_abs]) == dist_dir_abs
                except ValueError:
                    in_root = False
                if not in_root:
                    return jsonify({"error": "Not found"}), 404
                if os.path.isfile(candidate_abs):
                    safe_rel_path = os.path.relpath(candidate_abs, dist_dir_abs)
                    return send_from_directory(dist_dir_abs, safe_rel_path)
            index_file = os.path.join(dist_dir_abs, "index.html")
            if os.path.isfile(index_file):
                return send_from_directory(dist_dir_abs, "index.html")
            return jsonify({"error": "Frontend build not found"}), 404

    init_database_and_triggers(app)
    _seed_admin(app)
    return app
