import uuid
from datetime import datetime, timezone
from sqlalchemy import event
from .extensions import db


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def new_uuid() -> str:
    return str(uuid.uuid4())


class User(db.Model):
    __tablename__ = "users"

    id = db.Column(db.String(36), primary_key=True, default=new_uuid)
    email = db.Column(db.String(255), unique=True, nullable=False, index=True)
    full_name = db.Column(db.String(120), nullable=False)
    password_hash = db.Column(db.String(255), nullable=False)
    role = db.Column(db.String(20), nullable=False, default="user")  # 'user' or 'admin'
    avatar_filename = db.Column(db.String(255), nullable=True)
    public_key = db.Column(db.Text, nullable=True)
    encrypted_private_key = db.Column(db.Text, nullable=True)
    key_salt = db.Column(db.String(64), nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utc_now)

    documents = db.relationship("Document", back_populates="owner", lazy="dynamic")

    def to_dict(self, include_key_bundle: bool = False) -> dict:
        data = {
            "id": self.id,
            "email": self.email,
            "full_name": self.full_name,
            "role": self.role,
            "avatar_url": (
                f"/api/auth/avatar/{self.id}?v={self.avatar_filename}"
                if self.avatar_filename
                else None
            ),
            "public_key": self.public_key,
            "has_e2ee_keys": bool(self.public_key and self.encrypted_private_key and self.key_salt),
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }
        if include_key_bundle:
            data["encrypted_private_key"] = self.encrypted_private_key
            data["key_salt"] = self.key_salt
        return data


class Session(db.Model):
    __tablename__ = "sessions"

    id = db.Column(db.String(36), primary_key=True, default=new_uuid)
    user_id = db.Column(
        db.String(36),
        db.ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    token_hash = db.Column(db.String(64), unique=True, nullable=False, index=True)
    ip_address = db.Column(db.String(64), nullable=True)
    user_agent = db.Column(db.String(255), nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utc_now)
    expires_at = db.Column(db.DateTime(timezone=True), nullable=False)
    revoked_at = db.Column(db.DateTime(timezone=True), nullable=True)

    user = db.relationship("User", lazy="joined")


class Folder(db.Model):
    __tablename__ = "folders"

    id = db.Column(db.String(36), primary_key=True, default=new_uuid)
    owner_id = db.Column(
        db.String(36),
        db.ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    parent_id = db.Column(
        db.String(36),
        db.ForeignKey("folders.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    name = db.Column(db.String(120), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at = db.Column(
        db.DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now
    )

    children = db.relationship(
        "Folder",
        backref=db.backref("parent", remote_side=[id]),
        cascade="all, delete-orphan",
        lazy="dynamic",
    )
    documents = db.relationship(
        "Document",
        back_populates="folder",
        cascade="all, delete-orphan",
        lazy="dynamic",
    )

    def to_dict(self, include_counts: bool = False) -> dict:
        data = {
            "id": self.id,
            "owner_id": self.owner_id,
            "parent_id": self.parent_id,
            "name": self.name,
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "updated_at": self.updated_at.isoformat() if self.updated_at else None,
        }
        if include_counts:
            data["folder_count"] = self.children.count()
            data["file_count"] = self.documents.filter(Document.trashed_at.is_(None)).count()
        return data


class Document(db.Model):
    __tablename__ = "documents"

    id = db.Column(db.String(36), primary_key=True, default=new_uuid)
    owner_id = db.Column(
        db.String(36),
        db.ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    folder_id = db.Column(
        db.String(36),
        db.ForeignKey("folders.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    title = db.Column(db.String(255), nullable=False)
    original_filename = db.Column(db.String(255), nullable=False)
    storage_filename = db.Column(db.String(255), unique=True, nullable=False)
    mime_type = db.Column(db.String(120), nullable=False)
    size_bytes = db.Column(db.BigInteger, nullable=False)
    sha256_checksum = db.Column(db.String(64), nullable=False)
    is_e2ee = db.Column(db.Boolean, nullable=False, default=False)
    encryption_alg = db.Column(db.String(40), nullable=True)
    encryption_iv = db.Column(db.String(64), nullable=True)
    owner_wrapped_dek = db.Column(db.Text, nullable=True)
    plaintext_sha256 = db.Column(db.String(64), nullable=True)
    trashed_at = db.Column(db.DateTime(timezone=True), nullable=True, index=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at = db.Column(
        db.DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now
    )

    owner = db.relationship("User", back_populates="documents", lazy="joined")
    folder = db.relationship("Folder", back_populates="documents", lazy="joined")
    shares = db.relationship(
        "DocumentShare",
        back_populates="document",
        cascade="all, delete-orphan",
        lazy="dynamic",
    )
    share_links = db.relationship(
        "DocumentShareLink",
        back_populates="document",
        cascade="all, delete-orphan",
        lazy="dynamic",
    )

    def to_dict(
        self,
        include_share_count: bool = False,
        active_share_count_override=None,
        active_link_count_override=None,
    ) -> dict:
        data = {
            "id": self.id,
            "owner_id": self.owner_id,
            "owner_email": self.owner.email if self.owner else None,
            "owner_name": self.owner.full_name if self.owner else None,
            "folder_id": self.folder_id,
            "title": self.title,
            "original_filename": self.original_filename,
            "mime_type": self.mime_type,
            "size_bytes": self.size_bytes,
            "sha256_checksum": self.sha256_checksum,
            "is_e2ee": bool(self.is_e2ee),
            "encryption_iv": self.encryption_iv,
            "owner_wrapped_dek": self.owner_wrapped_dek,
            "plaintext_sha256": self.plaintext_sha256,
            "trashed_at": self.trashed_at.isoformat() if self.trashed_at else None,
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "updated_at": self.updated_at.isoformat() if self.updated_at else None,
        }
        if include_share_count:
            user_shares = (
                active_share_count_override
                if active_share_count_override is not None
                else self.shares.filter(DocumentShare.revoked_at.is_(None)).count()
            )
            link_shares = (
                active_link_count_override
                if active_link_count_override is not None
                else self.share_links.filter(DocumentShareLink.revoked_at.is_(None)).count()
            )
            data["active_share_count"] = user_shares + link_shares
            data["active_link_count"] = link_shares
        return data


class DocumentShare(db.Model):
    __tablename__ = "document_shares"

    id = db.Column(db.String(36), primary_key=True, default=new_uuid)
    document_id = db.Column(
        db.String(36),
        db.ForeignKey("documents.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    shared_with_user_id = db.Column(
        db.String(36),
        db.ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    granted_by_user_id = db.Column(
        db.String(36),
        db.ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    permission = db.Column(db.String(20), nullable=False)  # 'view' or 'download'
    share_token = db.Column(db.String(64), unique=True, nullable=False, index=True)
    encrypted_dek = db.Column(db.Text, nullable=True)
    key_sender_public_key = db.Column(db.Text, nullable=True)
    expires_at = db.Column(db.DateTime(timezone=True), nullable=True, index=True)
    max_views = db.Column(db.Integer, nullable=True)
    view_count = db.Column(db.Integer, nullable=False, default=0)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at = db.Column(
        db.DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now
    )
    revoked_at = db.Column(db.DateTime(timezone=True), nullable=True, index=True)
    revoked_by_user_id = db.Column(
        db.String(36),
        db.ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )

    document = db.relationship("Document", back_populates="shares", lazy="joined")
    shared_with_user = db.relationship(
        "User", foreign_keys=[shared_with_user_id], lazy="joined"
    )
    granted_by_user = db.relationship(
        "User", foreign_keys=[granted_by_user_id], lazy="joined"
    )

    @property
    def is_expired(self) -> bool:
        if not self.expires_at:
            return False
        exp = self.expires_at if self.expires_at.tzinfo else self.expires_at.replace(tzinfo=timezone.utc)
        return exp <= utc_now()

    @property
    def is_view_limit_reached(self) -> bool:
        return self.max_views is not None and (self.view_count or 0) >= self.max_views

    @property
    def is_active(self) -> bool:
        return self.revoked_at is None and not self.is_expired and not self.is_view_limit_reached

    def to_dict(self) -> dict:
        expired = self.is_expired
        exhausted = self.is_view_limit_reached
        return {
            "id": self.id,
            "document_id": self.document_id,
            "shared_with_user_id": self.shared_with_user_id,
            "shared_with_email": (
                self.shared_with_user.email if self.shared_with_user else None
            ),
            "shared_with_name": (
                self.shared_with_user.full_name if self.shared_with_user else None
            ),
            "permission": self.permission,
            "share_token": self.share_token,
            "encrypted_dek": self.encrypted_dek,
            "key_sender_public_key": self.key_sender_public_key,
            "expires_at": self.expires_at.isoformat() if self.expires_at else None,
            "max_views": self.max_views,
            "view_count": self.view_count or 0,
            "is_expired": expired,
            "is_view_limit_reached": exhausted,
            "is_active": self.revoked_at is None and not expired and not exhausted,
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "updated_at": self.updated_at.isoformat() if self.updated_at else None,
            "revoked_at": self.revoked_at.isoformat() if self.revoked_at else None,
        }


class DocumentShareLink(db.Model):
    """Secret link granting signed-in holders access strictly to one document."""

    __tablename__ = "document_share_links"

    id = db.Column(db.String(36), primary_key=True, default=new_uuid)
    document_id = db.Column(
        db.String(36),
        db.ForeignKey("documents.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    created_by_user_id = db.Column(
        db.String(36),
        db.ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    label = db.Column(db.String(120), nullable=True)
    permission = db.Column(db.String(20), nullable=False, default="view")  # 'view' or 'download'
    link_token = db.Column(db.String(64), unique=True, nullable=False, index=True)
    encrypted_dek = db.Column(db.Text, nullable=True)
    expires_at = db.Column(db.DateTime(timezone=True), nullable=True, index=True)
    max_views = db.Column(db.Integer, nullable=True)
    view_count = db.Column(db.Integer, nullable=False, default=0)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at = db.Column(
        db.DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now
    )
    revoked_at = db.Column(db.DateTime(timezone=True), nullable=True, index=True)
    revoked_by_user_id = db.Column(
        db.String(36),
        db.ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )

    document = db.relationship("Document", back_populates="share_links", lazy="joined")

    @property
    def is_expired(self) -> bool:
        if not self.expires_at:
            return False
        exp = self.expires_at if self.expires_at.tzinfo else self.expires_at.replace(tzinfo=timezone.utc)
        return exp <= utc_now()

    @property
    def is_view_limit_reached(self) -> bool:
        return self.max_views is not None and (self.view_count or 0) >= self.max_views

    @property
    def is_active(self) -> bool:
        return self.revoked_at is None and not self.is_expired and not self.is_view_limit_reached

    def to_dict(self) -> dict:
        expired = self.is_expired
        exhausted = self.is_view_limit_reached
        return {
            "id": self.id,
            "document_id": self.document_id,
            "label": self.label,
            "permission": self.permission,
            "link_token": self.link_token,
            "encrypted_dek": self.encrypted_dek,
            "expires_at": self.expires_at.isoformat() if self.expires_at else None,
            "max_views": self.max_views,
            "view_count": self.view_count or 0,
            "is_expired": expired,
            "is_view_limit_reached": exhausted,
            "is_active": self.revoked_at is None and not expired and not exhausted,
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "updated_at": self.updated_at.isoformat() if self.updated_at else None,
            "revoked_at": self.revoked_at.isoformat() if self.revoked_at else None,
        }


class AuditLog(db.Model):
    """Append-only, hash-chained security audit trail.

    Note: document_id and actor_id are intentionally stored without ON DELETE CASCADE
    so deleting a document or user never erases historical proof of access.
    """

    __tablename__ = "audit_logs"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    sequence_num = db.Column(db.Integer, unique=True, nullable=False, index=True)
    timestamp = db.Column(db.DateTime(timezone=True), nullable=False, default=utc_now, index=True)
    actor_id = db.Column(db.String(36), nullable=True, index=True)
    actor_email = db.Column(db.String(255), nullable=False)
    action = db.Column(db.String(40), nullable=False, index=True)
    document_id = db.Column(db.String(36), nullable=True, index=True)
    document_title = db.Column(db.String(255), nullable=True)
    document_owner_id = db.Column(db.String(36), nullable=True, index=True)
    target_user_id = db.Column(db.String(36), nullable=True)
    target_email = db.Column(db.String(255), nullable=True)
    permission = db.Column(db.String(20), nullable=True)
    details = db.Column(db.Text, nullable=True)
    prev_hash = db.Column(db.String(64), nullable=False)
    entry_hash = db.Column(db.String(64), nullable=False)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "sequence_num": self.sequence_num,
            "timestamp": self.timestamp.isoformat() if self.timestamp else None,
            "actor_id": self.actor_id,
            "actor_email": self.actor_email,
            "action": self.action,
            "document_id": self.document_id,
            "document_title": self.document_title,
            "document_owner_id": self.document_owner_id,
            "target_user_id": self.target_user_id,
            "target_email": self.target_email,
            "permission": self.permission,
            "details": self.details,
            "prev_hash": self.prev_hash,
            "entry_hash": self.entry_hash,
        }


@event.listens_for(AuditLog, "before_update")
def _prevent_audit_update(mapper, connection, target):
    raise PermissionError("AuditLog entries are strictly append-only and cannot be updated.")


@event.listens_for(AuditLog, "before_delete")
def _prevent_audit_delete(mapper, connection, target):
    raise PermissionError("AuditLog entries are strictly append-only and cannot be deleted.")


class Notification(db.Model):
    """Profile notification alerting a user when a file is shared with them."""

    __tablename__ = "notifications"

    id = db.Column(db.String(36), primary_key=True, default=new_uuid)
    user_id = db.Column(
        db.String(36),
        db.ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    actor_email = db.Column(db.String(255), nullable=False)
    actor_name = db.Column(db.String(120), nullable=True)
    kind = db.Column(db.String(40), nullable=False, default="FILE_SHARED")
    document_id = db.Column(db.String(36), nullable=True, index=True)
    document_title = db.Column(db.String(255), nullable=True)
    share_id = db.Column(db.String(36), nullable=True, index=True)
    share_token = db.Column(db.String(64), nullable=True)
    permission = db.Column(db.String(20), nullable=True)
    message = db.Column(db.String(255), nullable=False)
    is_read = db.Column(db.Boolean, nullable=False, default=False, index=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utc_now, index=True)

    def to_dict(self, is_active_share: bool = True) -> dict:
        return {
            "id": self.id,
            "kind": self.kind,
            "actor_email": self.actor_email,
            "actor_name": self.actor_name,
            "document_id": self.document_id,
            "document_title": self.document_title,
            "share_id": self.share_id,
            "share_token": self.share_token,
            "permission": self.permission,
            "message": self.message,
            "is_read": bool(self.is_read),
            "is_active_share": is_active_share,
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }


class VaultSavedShare(db.Model):
    """Live revocable vault reference for view-only shared files pinned to a recipient's Vault."""

    __tablename__ = "vault_saved_shares"

    id = db.Column(db.String(36), primary_key=True, default=new_uuid)
    user_id = db.Column(
        db.String(36),
        db.ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    document_id = db.Column(
        db.String(36),
        db.ForeignKey("documents.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    share_id = db.Column(
        db.String(36),
        db.ForeignKey("document_shares.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    share_link_id = db.Column(
        db.String(36),
        db.ForeignKey("document_share_links.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    folder_id = db.Column(
        db.String(36),
        db.ForeignKey("folders.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utc_now)

    __table_args__ = (
        db.UniqueConstraint("user_id", "document_id", name="uq_vault_saved_user_doc"),
    )

    document = db.relationship("Document", lazy="joined")
    share = db.relationship("DocumentShare", lazy="joined")
    share_link = db.relationship("DocumentShareLink", lazy="joined")


class LanPeer(db.Model):
    """Active device registered for same-network (LAN) peer discovery & P2P transfers."""

    __tablename__ = "lan_peers"

    id = db.Column(db.String(36), primary_key=True, default=new_uuid)
    user_id = db.Column(
        db.String(36),
        db.ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    session_id = db.Column(
        db.String(36),
        db.ForeignKey("sessions.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    device_name = db.Column(db.String(120), nullable=False)
    device_type = db.Column(db.String(32), nullable=False, default="desktop")
    pair_code = db.Column(db.String(16), nullable=False, unique=True, index=True)
    network_hash = db.Column(db.String(64), nullable=False, index=True)
    discoverable = db.Column(db.Boolean, nullable=False, default=True)
    last_seen_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utc_now, index=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utc_now)

    user = db.relationship("User", lazy="joined")

    def to_dict(
        self,
        *,
        is_self: bool = False,
        linked: bool = False,
        current_user_id: str = None,
    ) -> dict:
        payload = {
            "id": self.id,
            "device_name": self.device_name,
            "device_type": self.device_type,
            "user_name": self.user.full_name if self.user else None,
            "user_email": self.user.email if self.user else None,
            "same_user": bool(current_user_id and self.user_id == current_user_id),
            "linked": linked,
            "discoverable": bool(self.discoverable),
            "last_seen_at": self.last_seen_at.isoformat() if self.last_seen_at else None,
        }
        if is_self:
            payload["pair_code"] = self.pair_code
        return payload


class LanLink(db.Model):
    """Explicit pair-code link allowing two LAN devices across dual-stack subnets to discover each other."""

    __tablename__ = "lan_links"

    id = db.Column(db.String(36), primary_key=True, default=new_uuid)
    peer_a_id = db.Column(
        db.String(36),
        db.ForeignKey("lan_peers.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    peer_b_id = db.Column(
        db.String(36),
        db.ForeignKey("lan_peers.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utc_now)

    __table_args__ = (
        db.UniqueConstraint("peer_a_id", "peer_b_id", name="uq_lan_link_pair"),
    )


class LanSignal(db.Model):
    """Short-lived WebRTC / transfer signaling message relayed between two verified LAN peers."""

    __tablename__ = "lan_signals"

    id = db.Column(db.String(36), primary_key=True, default=new_uuid)
    from_peer_id = db.Column(
        db.String(36),
        db.ForeignKey("lan_peers.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    to_peer_id = db.Column(
        db.String(36),
        db.ForeignKey("lan_peers.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    transfer_id = db.Column(db.String(64), nullable=False, index=True)
    signal_type = db.Column(db.String(32), nullable=False)
    payload_json = db.Column(db.Text, nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utc_now, index=True)
    consumed_at = db.Column(db.DateTime(timezone=True), nullable=True, index=True)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "from_peer_id": self.from_peer_id,
            "to_peer_id": self.to_peer_id,
            "transfer_id": self.transfer_id,
            "signal_type": self.signal_type,
            "payload_json": self.payload_json,
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }


class LanRelayChunk(db.Model):
    """Short-lived end-to-end encrypted file chunk used when LAN firewall/AP isolation blocks P2P."""

    __tablename__ = "lan_relay_chunks"

    id = db.Column(db.String(36), primary_key=True, default=new_uuid)
    from_peer_id = db.Column(
        db.String(36),
        db.ForeignKey("lan_peers.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    to_peer_id = db.Column(
        db.String(36),
        db.ForeignKey("lan_peers.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    transfer_id = db.Column(db.String(64), nullable=False, index=True)
    chunk_index = db.Column(db.Integer, nullable=False)
    total_chunks = db.Column(db.Integer, nullable=False)
    iv_b64 = db.Column(db.String(64), nullable=False)
    ciphertext = db.Column(db.LargeBinary, nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utc_now, index=True)

    __table_args__ = (
        db.UniqueConstraint("transfer_id", "chunk_index", name="uq_lan_relay_transfer_chunk"),
    )
