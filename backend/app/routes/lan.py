from datetime import datetime, timedelta, timezone
import hashlib
import ipaddress
import json
import re
import secrets
from flask import Blueprint, Response, current_app, g, jsonify, request
from sqlalchemy import or_
from ..extensions import db
from ..models import LanLink, LanPeer, LanRelayChunk, LanSignal
from ..services.auth_service import require_auth

lan_bp = Blueprint("lan", __name__, url_prefix="/api/lan")

_PAIR_CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
_VALID_DEVICE_TYPES = {"desktop", "mobile", "tablet"}
_VALID_SIGNAL_TYPES = {
    "transfer_offer",
    "transfer_accept",
    "transfer_reject",
    "transfer_cancel",
    "webrtc_offer",
    "webrtc_answer",
    "ice_candidate",
    "relay_request",
    "relay_ready",
}
_PEER_ACTIVE_TTL_SECONDS = 60
_STALE_CLEANUP_SECONDS = 300
_MAX_SIGNAL_PAYLOAD_BYTES = 65536
_MAX_RELAY_CHUNK_BYTES = 2 * 1024 * 1024
_MAX_RELAY_CHUNKS = 64


def _client_ip() -> str:
    ip = request.headers.get("X-Forwarded-For", request.remote_addr or "")
    first = ip.split(",")[0].strip() if "," in ip else ip.strip()
    if first.startswith("[") and "]" in first:
        first = first[1 : first.index("]")]
    elif first.count(":") == 1 and "." in first:
        first = first.split(":", 1)[0]
    return first


def _derive_network_hash() -> str:
    """Derive a salted opaque network key so only devices on the same LAN/NAT discover each other."""
    raw_ip = _client_ip()
    prefix = "loopback"
    if raw_ip:
        try:
            ip_obj = ipaddress.ip_address(raw_ip)
            if ip_obj.is_loopback:
                prefix = "loopback"
            elif ip_obj.version == 4 and ip_obj.is_private:
                prefix = str(ipaddress.ip_network(f"{ip_obj}/24", strict=False))
            elif ip_obj.version == 6:
                prefix = str(ipaddress.ip_network(f"{ip_obj}/64", strict=False))
            else:
                prefix = str(ip_obj)
        except ValueError:
            prefix = "unknown"

    secret = str(current_app.config.get("SECRET_KEY") or "trustvault-lan")
    return hashlib.sha256(f"{secret}:lan:{prefix}".encode("utf-8")).hexdigest()[:32]


def _generate_unique_pair_code() -> str:
    for _ in range(12):
        code = "".join(secrets.choice(_PAIR_CODE_ALPHABET) for _ in range(6))
        if not LanPeer.query.filter_by(pair_code=code).first():
            return code
    return "".join(secrets.choice(_PAIR_CODE_ALPHABET) for _ in range(8))


def _cleanup_stale_lan_state(now: datetime) -> None:
    stale_cutoff = now - timedelta(seconds=_STALE_CLEANUP_SECONDS)
    LanRelayChunk.query.filter(LanRelayChunk.created_at < stale_cutoff).delete(synchronize_session=False)
    LanSignal.query.filter(LanSignal.created_at < stale_cutoff).delete(synchronize_session=False)
    LanPeer.query.filter(LanPeer.last_seen_at < stale_cutoff).delete(synchronize_session=False)


def _linked_peer_ids(peer_id: str) -> set:
    rows = LanLink.query.filter(
        or_(LanLink.peer_a_id == peer_id, LanLink.peer_b_id == peer_id)
    ).all()
    linked = set()
    for row in rows:
        linked.add(row.peer_b_id if row.peer_a_id == peer_id else row.peer_a_id)
    return linked


def _canonical_pair(id_1: str, id_2: str):
    return (id_1, id_2) if id_1 < id_2 else (id_2, id_1)


@lan_bp.route("/peers/heartbeat", methods=["POST"])
@require_auth
def heartbeat_peer():
    """Register or refresh this device on the LAN radar and list nearby active devices."""
    user = g.current_user
    data = request.get_json(silent=True) or {}
    now = datetime.now(timezone.utc)

    _cleanup_stale_lan_state(now)

    peer_id = (data.get("peer_id") or "").strip() or None
    device_name = (data.get("device_name") or "TrustVault Device").strip()[:80] or "TrustVault Device"
    device_type = (data.get("device_type") or "desktop").strip().lower()
    if device_type not in _VALID_DEVICE_TYPES:
        device_type = "desktop"
    discoverable = bool(data.get("discoverable", True))
    network_hash = _derive_network_hash()

    peer = None
    if peer_id:
        peer = LanPeer.query.filter_by(id=peer_id, user_id=user.id).first()

    if peer is None:
        peer = LanPeer(
            user_id=user.id,
            session_id=getattr(g, "current_session_id", None),
            device_name=device_name,
            device_type=device_type,
            pair_code=_generate_unique_pair_code(),
            network_hash=network_hash,
            discoverable=discoverable,
            last_seen_at=now,
        )
        db.session.add(peer)
        db.session.flush()
    else:
        peer.device_name = device_name
        peer.device_type = device_type
        peer.discoverable = discoverable
        peer.network_hash = network_hash
        peer.last_seen_at = now

    db.session.commit()

    active_cutoff = now - timedelta(seconds=_PEER_ACTIVE_TTL_SECONDS)
    linked_ids = _linked_peer_ids(peer.id)

    candidates = (
        LanPeer.query.filter(
            LanPeer.id != peer.id,
            LanPeer.discoverable.is_(True),
            LanPeer.last_seen_at >= active_cutoff,
        )
        .order_by(LanPeer.last_seen_at.desc())
        .all()
    )

    nearby = []
    for cand in candidates:
        is_linked = cand.id in linked_ids
        if cand.network_hash == peer.network_hash or is_linked:
            nearby.append(
                cand.to_dict(
                    is_self=False,
                    linked=is_linked,
                    current_user_id=user.id,
                )
            )

    return (
        jsonify(
            {
                "peer": peer.to_dict(is_self=True, current_user_id=user.id),
                "nearby_peers": nearby,
            }
        ),
        200,
    )


@lan_bp.route("/peers/<peer_id>/offline", methods=["POST"])
@require_auth
def offline_peer(peer_id: str):
    """Remove the current user's LAN peer presence when leaving LAN Share or going offline."""
    peer = LanPeer.query.filter_by(id=peer_id, user_id=g.current_user.id).first()
    if peer:
        LanRelayChunk.query.filter(
            or_(LanRelayChunk.from_peer_id == peer.id, LanRelayChunk.to_peer_id == peer.id)
        ).delete(synchronize_session=False)
        LanSignal.query.filter(
            or_(LanSignal.from_peer_id == peer.id, LanSignal.to_peer_id == peer.id)
        ).delete(synchronize_session=False)
        LanLink.query.filter(
            or_(LanLink.peer_a_id == peer.id, LanLink.peer_b_id == peer.id)
        ).delete(synchronize_session=False)
        db.session.delete(peer)
        db.session.commit()
    return jsonify({"message": "Device removed from LAN discovery"}), 200


@lan_bp.route("/pair", methods=["POST"])
@require_auth
def pair_peer_by_code():
    """Explicitly link two active devices via a 6-character LAN Pair Code."""
    user = g.current_user
    data = request.get_json(silent=True) or {}
    my_peer_id = (data.get("peer_id") or "").strip()
    raw_code = (data.get("pair_code") or "").strip().upper()
    clean_code = re.sub(r"[^A-Z0-9]", "", raw_code)

    if not my_peer_id or not clean_code:
        return jsonify({"error": "Both peer_id and pair_code are required"}), 400

    my_peer = LanPeer.query.filter_by(id=my_peer_id, user_id=user.id).first()
    if not my_peer:
        return jsonify({"error": "Register your device on LAN first"}), 404

    active_cutoff = datetime.now(timezone.utc) - timedelta(seconds=_PEER_ACTIVE_TTL_SECONDS)
    target = LanPeer.query.filter(
        LanPeer.pair_code == clean_code,
        LanPeer.last_seen_at >= active_cutoff,
    ).first()
    if not target:
        return jsonify({"error": "No online device matches that LAN code"}), 404
    if target.id == my_peer.id:
        return jsonify({"error": "Cannot pair a device with itself"}), 400

    a_id, b_id = _canonical_pair(my_peer.id, target.id)
    existing = LanLink.query.filter_by(peer_a_id=a_id, peer_b_id=b_id).first()
    if not existing:
        db.session.add(LanLink(peer_a_id=a_id, peer_b_id=b_id))
        db.session.commit()

    return (
        jsonify(
            {
                "peer": target.to_dict(
                    is_self=False,
                    linked=True,
                    current_user_id=user.id,
                )
            }
        ),
        200,
    )


@lan_bp.route("/signals", methods=["POST"])
@require_auth
def send_lan_signal():
    """Queue a WebRTC SDP/ICE or file transfer control message for a same-network or paired peer."""
    user = g.current_user
    data = request.get_json(silent=True) or {}
    from_peer_id = (data.get("from_peer_id") or "").strip()
    to_peer_id = (data.get("to_peer_id") or "").strip()
    transfer_id = (data.get("transfer_id") or "").strip()[:64]
    signal_type = (data.get("signal_type") or "").strip()
    payload = data.get("payload")

    if not from_peer_id or not to_peer_id or not transfer_id or signal_type not in _VALID_SIGNAL_TYPES:
        return jsonify({"error": "Invalid LAN signal request"}), 400

    from_peer = LanPeer.query.filter_by(id=from_peer_id, user_id=user.id).first()
    if not from_peer:
        return jsonify({"error": "Source LAN device not found"}), 403

    active_cutoff = datetime.now(timezone.utc) - timedelta(seconds=_PEER_ACTIVE_TTL_SECONDS)
    to_peer = LanPeer.query.filter(
        LanPeer.id == to_peer_id,
        LanPeer.last_seen_at >= active_cutoff,
    ).first()
    if not to_peer:
        return jsonify({"error": "Destination device is offline"}), 404

    linked_ids = _linked_peer_ids(from_peer.id)
    if to_peer.network_hash != from_peer.network_hash and to_peer.id not in linked_ids:
        return jsonify({"error": "Destination device is not on your network"}), 403

    payload_json = json.dumps(payload if payload is not None else {})
    if len(payload_json.encode("utf-8")) > _MAX_SIGNAL_PAYLOAD_BYTES:
        return jsonify({"error": "Signaling payload too large"}), 413

    sig = LanSignal(
        from_peer_id=from_peer.id,
        to_peer_id=to_peer.id,
        transfer_id=transfer_id,
        signal_type=signal_type,
        payload_json=payload_json,
    )
    db.session.add(sig)
    db.session.commit()
    return jsonify({"signal": sig.to_dict()}), 201


@lan_bp.route("/signals", methods=["GET"])
@require_auth
def poll_lan_signals():
    """Consume pending incoming LAN signaling messages for the caller's active peer."""
    user = g.current_user
    peer_id = (request.args.get("peer_id") or "").strip()
    if not peer_id:
        return jsonify({"error": "peer_id is required"}), 400

    peer = LanPeer.query.filter_by(id=peer_id, user_id=user.id).first()
    if not peer:
        return jsonify({"error": "LAN device not found"}), 404

    now = datetime.now(timezone.utc)
    rows = (
        LanSignal.query.filter(
            LanSignal.to_peer_id == peer.id,
            LanSignal.consumed_at.is_(None),
        )
        .order_by(LanSignal.created_at.asc())
        .limit(100)
        .all()
    )

    out = []
    for row in rows:
        item = row.to_dict()
        try:
            item["payload"] = json.loads(row.payload_json)
        except ValueError:
            item["payload"] = {}
        row.consumed_at = now
        out.append(item)

    if rows:
        db.session.commit()

    return jsonify({"signals": out}), 200


@lan_bp.route("/relay/chunks", methods=["POST"])
@require_auth
def upload_lan_relay_chunk():
    """Store one E2EE-encrypted relay chunk when direct LAN P2P is blocked by device firewall/AP isolation."""
    user = g.current_user
    chunk_file = request.files.get("chunk")
    from_peer_id = (request.form.get("from_peer_id") or "").strip()
    to_peer_id = (request.form.get("to_peer_id") or "").strip()
    transfer_id = (request.form.get("transfer_id") or "").strip()[:64]
    iv_b64 = (request.form.get("iv_b64") or "").strip()[:64]

    try:
        chunk_index = int(request.form.get("chunk_index", "-1"))
        total_chunks = int(request.form.get("total_chunks", "0"))
    except ValueError:
        return jsonify({"error": "Invalid chunk numbering"}), 400

    if (
        not chunk_file
        or not from_peer_id
        or not to_peer_id
        or not transfer_id
        or not iv_b64
        or chunk_index < 0
        or total_chunks <= 0
        or chunk_index >= total_chunks
        or total_chunks > _MAX_RELAY_CHUNKS
    ):
        return jsonify({"error": "Invalid relay chunk payload"}), 400

    from_peer = LanPeer.query.filter_by(id=from_peer_id, user_id=user.id).first()
    if not from_peer:
        return jsonify({"error": "Source LAN device not found"}), 403

    active_cutoff = datetime.now(timezone.utc) - timedelta(seconds=_PEER_ACTIVE_TTL_SECONDS)
    to_peer = LanPeer.query.filter(
        LanPeer.id == to_peer_id,
        LanPeer.last_seen_at >= active_cutoff,
    ).first()
    if not to_peer:
        return jsonify({"error": "Destination device is offline"}), 404

    linked_ids = _linked_peer_ids(from_peer.id)
    if to_peer.network_hash != from_peer.network_hash and to_peer.id not in linked_ids:
        return jsonify({"error": "Destination device is not on your network"}), 403

    raw_bytes = chunk_file.read(_MAX_RELAY_CHUNK_BYTES + 1)
    if not raw_bytes or len(raw_bytes) > _MAX_RELAY_CHUNK_BYTES:
        return jsonify({"error": "Relay chunk size invalid or exceeds 2 MB"}), 413

    existing = LanRelayChunk.query.filter_by(
        transfer_id=transfer_id, chunk_index=chunk_index
    ).first()
    if existing:
        existing.iv_b64 = iv_b64
        existing.ciphertext = raw_bytes
    else:
        db.session.add(
            LanRelayChunk(
                from_peer_id=from_peer.id,
                to_peer_id=to_peer.id,
                transfer_id=transfer_id,
                chunk_index=chunk_index,
                total_chunks=total_chunks,
                iv_b64=iv_b64,
                ciphertext=raw_bytes,
            )
        )
    db.session.commit()
    return jsonify({"chunk_index": chunk_index}), 201


@lan_bp.route("/relay/chunks", methods=["GET"])
@require_auth
def download_lan_relay_chunk():
    """Fetch and immediately purge one E2EE-encrypted relay chunk for the destination LAN peer."""
    user = g.current_user
    peer_id = (request.args.get("peer_id") or "").strip()
    transfer_id = (request.args.get("transfer_id") or "").strip()[:64]
    try:
        chunk_index = int(request.args.get("chunk_index", "-1"))
    except ValueError:
        return jsonify({"error": "Invalid chunk_index"}), 400

    peer = LanPeer.query.filter_by(id=peer_id, user_id=user.id).first()
    if not peer:
        return jsonify({"error": "LAN device not found"}), 404

    row = LanRelayChunk.query.filter_by(
        to_peer_id=peer.id,
        transfer_id=transfer_id,
        chunk_index=chunk_index,
    ).first()
    if not row:
        return jsonify({"error": "Relay chunk not ready or already consumed"}), 404

    payload_bytes = bytes(row.ciphertext)
    iv_b64 = row.iv_b64
    db.session.delete(row)
    db.session.commit()

    resp = Response(payload_bytes, mimetype="application/octet-stream")
    resp.headers["X-Chunk-Iv"] = iv_b64
    resp.headers["Access-Control-Expose-Headers"] = "X-Chunk-Iv"
    resp.headers["Cache-Control"] = "no-store"
    return resp
