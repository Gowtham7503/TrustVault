from tests.conftest import register_user


def test_lan_same_network_discovery_and_isolation(app):
    alice, _ = register_user(app, "alice-lan@example.com", full_name="Alice LAN")
    bob, _ = register_user(app, "bob-lan@example.com", full_name="Bob LAN")
    eve, _ = register_user(app, "eve-remote@example.com", full_name="Eve Remote")

    # Alice & Bob share the same Wi-Fi LAN /24 private subnet
    r_a = alice.post(
        "/api/lan/peers/heartbeat",
        json={"device_name": "Alice Laptop", "device_type": "desktop"},
        headers={"X-Forwarded-For": "192.168.1.15"},
    )
    assert r_a.status_code == 200
    a_peer = r_a.get_json()["peer"]
    assert a_peer["pair_code"]

    r_b = bob.post(
        "/api/lan/peers/heartbeat",
        json={"device_name": "Bob Phone", "device_type": "mobile"},
        headers={"X-Forwarded-For": "192.168.1.42"},
    )
    assert r_b.status_code == 200
    b_data = r_b.get_json()
    assert [p["device_name"] for p in b_data["nearby_peers"]] == ["Alice Laptop"]
    b_peer = b_data["peer"]

    # Eve on a remote public IP cannot discover Alice/Bob automatically
    r_e = eve.post(
        "/api/lan/peers/heartbeat",
        json={"device_name": "Eve Remote PC", "device_type": "desktop"},
        headers={"X-Forwarded-For": "198.51.100.77"},
    )
    assert r_e.status_code == 200
    assert r_e.get_json()["nearby_peers"] == []
    e_peer = r_e.get_json()["peer"]

    # Eve cannot spoof Alice's peer_id or signal Bob without same-network / pair link
    spoof = eve.post(
        "/api/lan/signals",
        json={
            "from_peer_id": a_peer["id"],
            "to_peer_id": b_peer["id"],
            "transfer_id": "t1",
            "signal_type": "transfer_offer",
            "payload": {"filename": "evil.exe"},
        },
    )
    assert spoof.status_code == 403

    cross_net = eve.post(
        "/api/lan/signals",
        json={
            "from_peer_id": e_peer["id"],
            "to_peer_id": b_peer["id"],
            "transfer_id": "t1",
            "signal_type": "transfer_offer",
            "payload": {"filename": "evil.exe"},
        },
    )
    assert cross_net.status_code == 403

    # Alice sends a LAN transfer offer to Bob; Bob receives and consumes it cleanly
    sig = alice.post(
        "/api/lan/signals",
        json={
            "from_peer_id": a_peer["id"],
            "to_peer_id": b_peer["id"],
            "transfer_id": "xfer-1",
            "signal_type": "transfer_offer",
            "payload": {"filename": "slides.pdf", "size_bytes": 2048},
        },
    )
    assert sig.status_code == 201

    poll1 = bob.get(f"/api/lan/signals?peer_id={b_peer['id']}")
    assert poll1.status_code == 200
    signals = poll1.get_json()["signals"]
    assert len(signals) == 1
    assert signals[0]["signal_type"] == "transfer_offer"
    assert signals[0]["payload"]["filename"] == "slides.pdf"

    # Second poll does not duplicate already-consumed signals
    poll2 = bob.get(f"/api/lan/signals?peer_id={b_peer['id']}")
    assert poll2.get_json()["signals"] == []

    # Alice goes offline -> Bob's next heartbeat no longer shows Alice
    assert alice.post(f"/api/lan/peers/{a_peer['id']}/offline").status_code == 200
    r_b2 = bob.post(
        "/api/lan/peers/heartbeat",
        json={"peer_id": b_peer["id"], "device_name": "Bob Phone", "device_type": "mobile"},
        headers={"X-Forwarded-For": "192.168.1.42"},
    )
    assert r_b2.get_json()["nearby_peers"] == []


def test_lan_pair_code_links_devices_across_subnets(app):
    alice, _ = register_user(app, "alice-pair@example.com", full_name="Alice Pair")
    tablet, _ = register_user(app, "alice-tab@example.com", full_name="Alice Tablet")

    p1 = alice.post(
        "/api/lan/peers/heartbeat",
        json={"device_name": "Work Laptop", "device_type": "desktop"},
        headers={"X-Forwarded-For": "203.0.113.5"},
    ).get_json()["peer"]

    p2 = tablet.post(
        "/api/lan/peers/heartbeat",
        json={"device_name": "iPad Pro", "device_type": "tablet"},
        headers={"X-Forwarded-For": "2001:db8:abcd:12::44"},
    ).get_json()["peer"]

    # Pairing with Alice's 6-char code lets the dual-stack tablet discover and signal Work Laptop
    paired = tablet.post(
        "/api/lan/pair",
        json={"peer_id": p2["id"], "pair_code": p1["pair_code"]},
    )
    assert paired.status_code == 200
    assert paired.get_json()["peer"]["id"] == p1["id"]
    assert paired.get_json()["peer"]["linked"] is True

    hb = tablet.post(
        "/api/lan/peers/heartbeat",
        json={"peer_id": p2["id"], "device_name": "iPad Pro", "device_type": "tablet"},
        headers={"X-Forwarded-For": "2001:db8:abcd:12::44"},
    ).get_json()
    assert [p["id"] for p in hb["nearby_peers"]] == [p1["id"]]

    sig = tablet.post(
        "/api/lan/signals",
        json={
            "from_peer_id": p2["id"],
            "to_peer_id": p1["id"],
            "transfer_id": "xfer-2",
            "signal_type": "transfer_offer",
            "payload": {"filename": "photo.png", "size_bytes": 512},
        },
    )
    assert sig.status_code == 201


def test_lan_encrypted_relay_chunk_upload_consume_and_isolation(app):
    import io

    alice, _ = register_user(app, "alice-relay@example.com", full_name="Alice Relay")
    bob, _ = register_user(app, "bob-relay@example.com", full_name="Bob Relay")
    eve, _ = register_user(app, "eve-relay@example.com", full_name="Eve Relay")

    p_a = alice.post(
        "/api/lan/peers/heartbeat",
        json={"device_name": "Alice PC", "device_type": "desktop"},
        headers={"X-Forwarded-For": "192.168.50.10"},
    ).get_json()["peer"]
    p_b = bob.post(
        "/api/lan/peers/heartbeat",
        json={"device_name": "Bob Phone", "device_type": "mobile"},
        headers={"X-Forwarded-For": "192.168.50.25"},
    ).get_json()["peer"]
    p_e = eve.post(
        "/api/lan/peers/heartbeat",
        json={"device_name": "Eve Remote", "device_type": "desktop"},
        headers={"X-Forwarded-For": "203.0.113.99"},
    ).get_json()["peer"]

    up = alice.post(
        "/api/lan/relay/chunks",
        data={
            "from_peer_id": p_a["id"],
            "to_peer_id": p_b["id"],
            "transfer_id": "relay-1",
            "chunk_index": "0",
            "total_chunks": "1",
            "iv_b64": "dGVzdC1pdi0xMjM=",
            "chunk": (io.BytesIO(b"encrypted-ciphertext-bytes"), "chunk0.bin"),
        },
        content_type="multipart/form-data",
    )
    assert up.status_code == 201

    # Eve cannot steal Bob's chunk or upload to Bob from another network
    assert eve.get(f"/api/lan/relay/chunks?peer_id={p_b['id']}&transfer_id=relay-1&chunk_index=0").status_code == 404
    assert eve.get(f"/api/lan/relay/chunks?peer_id={p_e['id']}&transfer_id=relay-1&chunk_index=0").status_code == 404

    # Bob fetches chunk -> gets ciphertext + X-Chunk-Iv and chunk is immediately purged
    dl = bob.get(f"/api/lan/relay/chunks?peer_id={p_b['id']}&transfer_id=relay-1&chunk_index=0")
    assert dl.status_code == 200
    assert dl.data == b"encrypted-ciphertext-bytes"
    assert dl.headers.get("X-Chunk-Iv") == "dGVzdC1pdi0xMjM="

    # Consumed chunk is gone immediately
    assert bob.get(f"/api/lan/relay/chunks?peer_id={p_b['id']}&transfer_id=relay-1&chunk_index=0").status_code == 404
