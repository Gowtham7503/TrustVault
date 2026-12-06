from dataclasses import dataclass
from typing import Optional
from ..extensions import db
from ..models import Document, DocumentShare, Notification, User


VALID_SHARE_PERMISSIONS = ("view", "download")


@dataclass
class AuthzDecision:
    allowed: bool
    effective_permission: Optional[str] = None
    share: Optional[DocumentShare] = None
    deny_reason: Optional[str] = None


def authorize_document_access(
    user: User, doc: Document, required_level: str = "view"
) -> AuthzDecision:
    """Central server-side authorization check for viewing or downloading a document.

    Enforces G1 (no unauthorized access), G2 (revoked shares immediately denied),
    and G3 (view permission cannot download).
    """
    if required_level not in VALID_SHARE_PERMISSIONS:
        return AuthzDecision(allowed=False, deny_reason="invalid_required_level")

    if doc.trashed_at is not None:
        return AuthzDecision(allowed=False, deny_reason="document_in_trash")

    if doc.owner_id == user.id:
        return AuthzDecision(allowed=True, effective_permission="owner")

    share = (
        DocumentShare.query.filter_by(
            document_id=doc.id,
            shared_with_user_id=user.id,
        )
        .filter(DocumentShare.revoked_at.is_(None))
        .first()
    )

    if not share:
        return AuthzDecision(
            allowed=False,
            deny_reason="not_shared_or_revoked",
        )

    if share.is_expired:
        return AuthzDecision(
            allowed=False,
            effective_permission=share.permission,
            share=share,
            deny_reason="share_expired",
        )

    if share.is_view_limit_reached:
        return AuthzDecision(
            allowed=False,
            effective_permission=share.permission,
            share=share,
            deny_reason="share_view_limit_reached",
        )

    if required_level == "download" and share.permission != "download":
        return AuthzDecision(
            allowed=False,
            effective_permission=share.permission,
            share=share,
            deny_reason="view_only_cannot_download",
        )

    return AuthzDecision(
        allowed=True,
        effective_permission=share.permission,
        share=share,
    )


def authorize_document_manage(user: User, doc: Document) -> bool:
    """Central server-side check for G4: only document owner (or admin) can share, revoke, or delete."""
    return doc.owner_id == user.id or user.role == "admin"


def authorize_audit_read(user: User, doc: Document) -> bool:
    """Only a document's owner or an admin can read its audit log."""
    return doc.owner_id == user.id or user.role == "admin"


def mark_document_notifications_read(
    user_id: str, document_id: str, commit: bool = False
) -> None:
    """Clear unread share notifications for a document once the recipient opens or downloads it."""
    if not user_id or not document_id:
        return
    Notification.query.filter_by(
        user_id=user_id,
        document_id=document_id,
        is_read=False,
    ).update({"is_read": True}, synchronize_session=False)
    if commit:
        db.session.commit()
