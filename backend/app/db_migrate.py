import os
from sqlalchemy import text
from .extensions import db


def init_database_and_triggers(app) -> None:
    """Create tables if needed and install database-level immutability triggers."""
    with app.app_context():
        dialect = db.engine.dialect.name

        if dialect == "postgresql":
            expected_tables = {
                "users",
                "sessions",
                "folders",
                "documents",
                "document_shares",
                "document_share_links",
                "audit_logs",
                "notifications",
                "vault_saved_shares",
                "lan_peers",
                "lan_links",
                "lan_signals",
                "lan_relay_chunks",
            }
            with db.engine.begin() as conn:
                existing_tables = {
                    row[0]
                    for row in conn.execute(
                        text(
                            "SELECT tablename FROM pg_tables WHERE schemaname = 'public'"
                        )
                    ).fetchall()
                }

            if not expected_tables.issubset(existing_tables):
                db.create_all()

            column_ddls = [
                ("users", "avatar_filename", "ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_filename VARCHAR(255)"),
                ("users", "public_key", "ALTER TABLE users ADD COLUMN IF NOT EXISTS public_key TEXT"),
                ("users", "encrypted_private_key", "ALTER TABLE users ADD COLUMN IF NOT EXISTS encrypted_private_key TEXT"),
                ("users", "key_salt", "ALTER TABLE users ADD COLUMN IF NOT EXISTS key_salt VARCHAR(64)"),
                ("documents", "is_e2ee", "ALTER TABLE documents ADD COLUMN IF NOT EXISTS is_e2ee BOOLEAN NOT NULL DEFAULT FALSE"),
                ("documents", "encryption_alg", "ALTER TABLE documents ADD COLUMN IF NOT EXISTS encryption_alg VARCHAR(40)"),
                ("documents", "encryption_iv", "ALTER TABLE documents ADD COLUMN IF NOT EXISTS encryption_iv VARCHAR(64)"),
                ("documents", "owner_wrapped_dek", "ALTER TABLE documents ADD COLUMN IF NOT EXISTS owner_wrapped_dek TEXT"),
                ("documents", "plaintext_sha256", "ALTER TABLE documents ADD COLUMN IF NOT EXISTS plaintext_sha256 VARCHAR(64)"),
                ("documents", "trashed_at", "ALTER TABLE documents ADD COLUMN IF NOT EXISTS trashed_at TIMESTAMPTZ"),
                ("documents", "folder_id", "ALTER TABLE documents ADD COLUMN IF NOT EXISTS folder_id VARCHAR(36) REFERENCES folders(id) ON DELETE CASCADE"),
                ("document_shares", "encrypted_dek", "ALTER TABLE document_shares ADD COLUMN IF NOT EXISTS encrypted_dek TEXT"),
                ("document_shares", "key_sender_public_key", "ALTER TABLE document_shares ADD COLUMN IF NOT EXISTS key_sender_public_key TEXT"),
                ("document_shares", "expires_at", "ALTER TABLE document_shares ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ"),
                ("document_shares", "max_views", "ALTER TABLE document_shares ADD COLUMN IF NOT EXISTS max_views INTEGER"),
                ("document_shares", "view_count", "ALTER TABLE document_shares ADD COLUMN IF NOT EXISTS view_count INTEGER NOT NULL DEFAULT 0"),
                ("document_share_links", "encrypted_dek", "ALTER TABLE document_share_links ADD COLUMN IF NOT EXISTS encrypted_dek TEXT"),
                ("document_share_links", "expires_at", "ALTER TABLE document_share_links ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ"),
                ("document_share_links", "max_views", "ALTER TABLE document_share_links ADD COLUMN IF NOT EXISTS max_views INTEGER"),
                ("document_share_links", "view_count", "ALTER TABLE document_share_links ADD COLUMN IF NOT EXISTS view_count INTEGER NOT NULL DEFAULT 0"),
            ]

            with db.engine.begin() as conn:
                conn.execute(text("SELECT pg_advisory_xact_lock(88421077)"))

                existing_cols = {
                    (row[0], row[1])
                    for row in conn.execute(
                        text(
                            "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'"
                        )
                    ).fetchall()
                }
                for tbl_name, col_name, col_ddl in column_ddls:
                    if (tbl_name, col_name) not in existing_cols:
                        conn.execute(text(col_ddl))

                rls_rows = conn.execute(
                    text(
                        """
                        SELECT c.relname, c.relrowsecurity
                        FROM pg_class c
                        JOIN pg_namespace n ON n.oid = c.relnamespace
                        WHERE n.nspname = 'public' AND c.relkind = 'r'
                        """
                    )
                ).fetchall()
                rls_map = {row[0]: bool(row[1]) for row in rls_rows}
                for tbl in expected_tables:
                    if not rls_map.get(tbl, False):
                        conn.execute(text(f"ALTER TABLE public.{tbl} ENABLE ROW LEVEL SECURITY"))

                anon_grants = conn.execute(
                    text(
                        """
                        SELECT 1 FROM information_schema.role_table_grants
                        WHERE table_schema = 'public' AND grantee IN ('anon', 'authenticated')
                        LIMIT 1
                        """
                    )
                ).first()
                if anon_grants:
                    conn.execute(
                        text(
                            """
                            DO $$
                            BEGIN
                                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
                                    REVOKE ALL ON TABLE public.users, public.sessions, public.folders, public.documents, public.document_shares, public.document_share_links, public.audit_logs, public.notifications, public.vault_saved_shares, public.lan_peers, public.lan_links, public.lan_signals, public.lan_relay_chunks FROM anon, authenticated;
                                END IF;
                            END
                            $$;
                            """
                        )
                    )

                idx_exists = conn.execute(
                    text(
                        "SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'ix_documents_folder_id'"
                    )
                ).first()
                if not idx_exists:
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
            db.create_all()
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
                extra_cols = {
                    "users": [
                        ("public_key", "TEXT"),
                        ("encrypted_private_key", "TEXT"),
                        ("key_salt", "VARCHAR(64)"),
                    ],
                    "documents": [
                        ("is_e2ee", "BOOLEAN NOT NULL DEFAULT 0"),
                        ("encryption_alg", "VARCHAR(40)"),
                        ("encryption_iv", "VARCHAR(64)"),
                        ("owner_wrapped_dek", "TEXT"),
                        ("plaintext_sha256", "VARCHAR(64)"),
                        ("trashed_at", "DATETIME"),
                    ],
                    "document_shares": [
                        ("encrypted_dek", "TEXT"),
                        ("key_sender_public_key", "TEXT"),
                        ("expires_at", "DATETIME"),
                        ("max_views", "INTEGER"),
                        ("view_count", "INTEGER NOT NULL DEFAULT 0"),
                    ],
                    "document_share_links": [
                        ("encrypted_dek", "TEXT"),
                        ("expires_at", "DATETIME"),
                        ("max_views", "INTEGER"),
                        ("view_count", "INTEGER NOT NULL DEFAULT 0"),
                    ],
                }
                for tbl, col_defs in extra_cols.items():
                    existing_cols = {
                        row[1] for row in conn.execute(text(f"PRAGMA table_info({tbl})")).fetchall()
                    }
                    for col_name, col_type in col_defs:
                        if col_name not in existing_cols:
                            conn.execute(text(f"ALTER TABLE {tbl} ADD COLUMN {col_name} {col_type}"))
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
