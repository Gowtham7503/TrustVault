"""Initialize TrustVault PostgreSQL database tables, triggers, and seeded admin."""
from urllib.parse import urlparse, urlunparse
import psycopg2
from sqlalchemy import inspect, text
from app import create_app
from app.config import Config
from app.extensions import db
from app.models import User


def ensure_postgres_database_exists(db_url: str) -> None:
    if not db_url.startswith("postgresql://"):
        return
    parsed = urlparse(db_url)
    target_db = parsed.path.lstrip("/")
    if not target_db or target_db == "postgres":
        return

    admin_url = urlunparse(parsed._replace(path="/postgres"))
    conn = psycopg2.connect(admin_url)
    conn.autocommit = True
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT 1 FROM pg_database WHERE datname = %s", (target_db,))
            if not cur.fetchone():
                cur.execute(f'CREATE DATABASE "{target_db}"')
                print(f"Created PostgreSQL database: {target_db}")
    finally:
        conn.close()


def main() -> None:
    ensure_postgres_database_exists(Config.SQLALCHEMY_DATABASE_URI)
    app = create_app()
    with app.app_context():
        dialect = db.engine.dialect.name
        tables = sorted(inspect(db.engine).get_table_names())
        user_count = User.query.count()
        db_name = (
            db.session.execute(text("SELECT current_database()")).scalar()
            if dialect == "postgresql"
            else "sqlite"
        )

        print(f"Connected dialect : {dialect}")
        print(f"Database name     : {db_name}")
        print(f"Tables ready      : {', '.join(tables)}")
        print(f"Users in DB       : {user_count}")

        if dialect == "postgresql":
            trg = db.session.execute(
                text(
                    "SELECT tgname FROM pg_trigger WHERE tgname = 'trg_audit_logs_immutable'"
                )
            ).scalar()
            print(f"Audit trigger     : {trg}")


if __name__ == "__main__":
    main()
