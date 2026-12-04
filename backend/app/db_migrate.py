import os
from sqlalchemy import text
from .extensions import db


def init_database_and_triggers(app) -> None:
    """Create tables if needed and install database-level immutability triggers."""
    with app.app_context():
        db.create_all()
        dialect = db.engine.dialect.name

        if dialect == "postgresql":
            with db.engine.begin() as conn:
                conn.execute(text("SELECT pg_advisory_xact_lock(88421077)"))
                conn.execute(
                    text(
                        """
                        ALTER TABLE users
                        ADD COLUMN IF NOT EXISTS avatar_filename VARCHAR(255)
                        """
                    )
                )
                conn.execute(
                    text(
                        """
                        ALTER TABLE documents
                        ADD COLUMN IF NOT EXISTS folder_id VARCHAR(36)
                        REFERENCES folders(id) ON DELETE CASCADE
                        """
                    )
                )
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_documents_folder_id ON documents(folder_id)"
                    )
                )

            migration_path = os.path.join(
                os.path.dirname(__file__),
                "..",
                "migrations",
                "versions",
                "001_initial_postgresql.sql",
            )
            if os.path.exists(migration_path):
                with open(migration_path, "r", encoding="utf-8") as f:
                    sql_script = f.read()
                raw_conn = db.engine.raw_connection()
                try:
                    with raw_conn.cursor() as cur:
                        cur.execute("SELECT pg_advisory_xact_lock(88421077)")
                        cur.execute(sql_script)
                    raw_conn.commit()
                finally:
                    raw_conn.close()
        elif dialect == "sqlite":
            with db.engine.begin() as conn:
                user_cols = [
                    row[1]
                    for row in conn.execute(text("PRAGMA table_info(users)")).fetchall()
                ]
                if "avatar_filename" not in user_cols:
                    conn.execute(
                        text("ALTER TABLE users ADD COLUMN avatar_filename VARCHAR(255)")
                    )
                cols = [
                    row[1]
                    for row in conn.execute(text("PRAGMA table_info(documents)")).fetchall()
                ]
                if "folder_id" not in cols:
                    conn.execute(
                        text("ALTER TABLE documents ADD COLUMN folder_id VARCHAR(36)")
                    )
                conn.execute(
                    text(
                        """
                        CREATE UNIQUE INDEX IF NOT EXISTS uq_active_document_share
                        ON document_shares(document_id, shared_with_user_id)
                        WHERE revoked_at IS NULL
                        """
                    )
                )
                conn.execute(
                    text(
                        """
                        CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_update
                        BEFORE UPDATE ON audit_logs
                        BEGIN
                            SELECT RAISE(ABORT, 'TrustVault security policy: audit_logs is strictly append-only');
                        END;
                        """
                    )
                )
                conn.execute(
                    text(
                        """
                        CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_delete
                        BEFORE DELETE ON audit_logs
                        BEGIN
                            SELECT RAISE(ABORT, 'TrustVault security policy: audit_logs is strictly append-only');
                        END;
                        """
                    )
                )
