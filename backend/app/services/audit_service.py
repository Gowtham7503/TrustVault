import hashlib
import json
from datetime import datetime, timezone
from typing import Optional
from ..extensions import db, audit_write_lock
from ..models import AuditLog

GENESIS_HASH = "0" * 64


def format_utc_iso(dt: datetime) -> str:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    else:
        dt = dt.astimezone(timezone.utc)
    return dt.strftime("%Y-%m-%dT%H:%M:%S.%fZ")


def compute_entry_hash(
    sequence_num: int,
    timestamp: datetime,
    actor_id: Optional[str],
    actor_email: str,
    action: str,
    document_id: Optional[str],
    document_title: Optional[str],
    document_owner_id: Optional[str],
    target_user_id: Optional[str],
    target_email: Optional[str],
    permission: Optional[str],
    details: Optional[str],
    prev_hash: str,
) -> str:
    payload = {
        "sequence_num": sequence_num,
        "timestamp": format_utc_iso(timestamp),
        "actor_id": actor_id or "",
        "actor_email": actor_email,
        "action": action,
        "document_id": document_id or "",
        "document_title": document_title or "",
        "document_owner_id": document_owner_id or "",
        "target_user_id": target_user_id or "",
        "target_email": target_email or "",
        "permission": permission or "",
        "details": details or "",
        "prev_hash": prev_hash,
    }
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def record_audit_event(
    *,
    actor_id: Optional[str],
    actor_email: str,
    action: str,
    document_id: Optional[str] = None,
    document_title: Optional[str] = None,
    document_owner_id: Optional[str] = None,
    target_user_id: Optional[str] = None,
    target_email: Optional[str] = None,
    permission: Optional[str] = None,
    details: Optional[dict] = None,
    commit: bool = False,
) -> AuditLog:
    """Append a single tamper-evident, hash-chained audit entry."""
    details_str = json.dumps(details, sort_keys=True) if details is not None else None
    now = datetime.now(timezone.utc)

    with audit_write_lock:
        query = db.session.query(AuditLog).order_by(AuditLog.sequence_num.desc())
        if db.engine.dialect.name == "postgresql":
            query = query.with_for_update()
        last_entry = query.first()

        next_seq = (last_entry.sequence_num + 1) if last_entry else 1
        prev_hash = last_entry.entry_hash if last_entry else GENESIS_HASH

        entry_hash = compute_entry_hash(
            sequence_num=next_seq,
            timestamp=now,
            actor_id=actor_id,
            actor_email=actor_email,
            action=action,
            document_id=document_id,
            document_title=document_title,
            document_owner_id=document_owner_id,
            target_user_id=target_user_id,
            target_email=target_email,
            permission=permission,
            details=details_str,
            prev_hash=prev_hash,
        )

        entry = AuditLog(
            sequence_num=next_seq,
            timestamp=now,
            actor_id=actor_id,
            actor_email=actor_email,
            action=action,
            document_id=document_id,
            document_title=document_title,
            document_owner_id=document_owner_id,
            target_user_id=target_user_id,
            target_email=target_email,
            permission=permission,
            details=details_str,
            prev_hash=prev_hash,
            entry_hash=entry_hash,
        )
        db.session.add(entry)
        if commit:
            db.session.commit()
        else:
            db.session.flush()
        return entry


def verify_audit_chain() -> dict:
    """Stream and verify every link in the audit log hash chain without loading all rows into RAM."""
    expected_prev = GENESIS_HASH
    expected_seq = 1
    total_entries = 0
    head_hash = GENESIS_HASH

    last_entry = AuditLog.query.order_by(AuditLog.sequence_num.desc()).first()
    if not last_entry:
        return {
            "valid": True,
            "total_entries": 0,
            "head_hash": GENESIS_HASH,
            "broken_at_sequence": None,
            "reason": None,
        }
    head_hash = last_entry.entry_hash
    total_count = AuditLog.query.count()

    for entry in AuditLog.query.order_by(AuditLog.sequence_num.asc()).yield_per(500):
        total_entries += 1
        if entry.sequence_num != expected_seq:
            return {
                "valid": False,
                "total_entries": total_count,
                "head_hash": head_hash,
                "broken_at_sequence": expected_seq,
                "reason": f"Sequence gap detected: expected {expected_seq}, found {entry.sequence_num}",
            }

        if entry.prev_hash != expected_prev:
            return {
                "valid": False,
                "total_entries": total_count,
                "head_hash": head_hash,
                "broken_at_sequence": entry.sequence_num,
                "reason": "prev_hash mismatch (chain broken)",
            }

        recomputed = compute_entry_hash(
            sequence_num=entry.sequence_num,
            timestamp=entry.timestamp,
            actor_id=entry.actor_id,
            actor_email=entry.actor_email,
            action=entry.action,
            document_id=entry.document_id,
            document_title=entry.document_title,
            document_owner_id=entry.document_owner_id,
            target_user_id=entry.target_user_id,
            target_email=entry.target_email,
            permission=entry.permission,
            details=entry.details,
            prev_hash=entry.prev_hash,
        )

        if recomputed != entry.entry_hash:
            return {
                "valid": False,
                "total_entries": total_count,
                "head_hash": head_hash,
                "broken_at_sequence": entry.sequence_num,
                "reason": "entry_hash mismatch (record content tampered)",
            }

        expected_prev = entry.entry_hash
        expected_seq += 1

    return {
        "valid": True,
        "total_entries": total_entries,
        "head_hash": expected_prev,
        "broken_at_sequence": None,
        "reason": None,
    }
