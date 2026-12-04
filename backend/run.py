"""Single-command entrypoint for the TrustVault Flask + PostgreSQL backend."""
import os
import sys

BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from sqlalchemy import inspect, text  # noqa: E402
from app import create_app  # noqa: E402
from app.config import Config  # noqa: E402
from app.extensions import db  # noqa: E402
from init_db import ensure_postgres_database_exists  # noqa: E402


def boot_app():
    """Ensure PostgreSQL database exists, initialize schema/triggers, and return Flask app."""
    ensure_postgres_database_exists(Config.SQLALCHEMY_DATABASE_URI)
    app = create_app()

    with app.app_context():
        dialect = db.engine.dialect.name
        tables = sorted(inspect(db.engine).get_table_names())
        db_name = (
            db.session.execute(text("SELECT current_database()")).scalar()
            if dialect == "postgresql"
            else "sqlite"
        )
        print(f"[TrustVault] Database : {dialect} ({db_name})")
        print(f"[TrustVault] Tables   : {', '.join(tables)}")

    return app


app = boot_app()

if __name__ == "__main__":
    host = os.environ.get("HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", 5000))
    debug = os.environ.get("FLASK_ENV", "development") == "development"
    print(f"[TrustVault] API URL  : http://127.0.0.1:{port}")
    print(f"[TrustVault] DB Check : http://127.0.0.1:{port}/test-db")
    app.run(host=host, port=port, debug=debug)
