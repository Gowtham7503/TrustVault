import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  Copy,
  FileText,
  FolderLock,
  Laptop,
  Link2,
  Radio,
  RefreshCw,
  Send,
  Smartphone,
  Tablet,
  Upload,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { api, apiUrl, authHeaders } from "../api/client";
import { useAuth } from "../context/AuthContext";
import {
  decryptFileBytes,
  encryptFileWithUniqueDek,
  unwrapDocumentDek,
} from "../utils/e2ee";
import {
  clearPendingLanOffer,
  detectDefaultDevice,
  formatTransferBytes,
  getPendingLanOffer,
  getStoredDeviceName,
  getStoredDiscoverable,
  getStoredPeerId,
  setStoredDeviceName,
  setStoredDiscoverable,
  setStoredPeerId,
} from "../utils/lanDevice";
import AppShell from "../components/AppShell";

const CHUNK_SIZE = 65536; // 64 KB WebRTC DataChannel chunks
const EOF_MARKER = "__TV_EOF__";
const MAX_VAULT_SAVE_BYTES = 10 * 1024 * 1024;
const RTC_CONFIG = {
  iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
};

function DeviceIcon({ type, size = 20 }) {
  if (type === "mobile") return <Smartphone size={size} />;
  if (type === "tablet") return <Tablet size={size} />;
  return <Laptop size={size} />;
}

// Radial placement angles so up to 8 online devices pop up nicely around the center radar hub
const RADAR_SLOTS = [
  { x: 20, y: 24 },
  { x: 80, y: 24 },
  { x: 16, y: 72 },
  { x: 84, y: 72 },
  { x: 50, y: 14 },
  { x: 50, y: 86 },
  { x: 12, y: 48 },
  { x: 88, y: 48 },
];

export default function LanSharePage() {
  const { user, privateKey } = useAuth();
  const [{ defaultName, deviceType }] = useState(() => detectDefaultDevice());

  const [deviceName, setDeviceName] = useState(() => getStoredDeviceName(defaultName));
  const [discoverable, setDiscoverable] = useState(() => getStoredDiscoverable());
  const [myPeer, setMyPeer] = useState(null);
  const [nearbyPeers, setNearbyPeers] = useState([]);
  const [activePopupPeerId, setActivePopupPeerId] = useState(null);
  const [pairCodeInput, setPairCodeInput] = useState("");
  const [pairing, setPairing] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);

  const [selectedTargetPeer, setSelectedTargetPeer] = useState(null);
  const [vaultModalPeer, setVaultModalPeer] = useState(null);
  const [vaultDocs, setVaultDocs] = useState([]);
  const [vaultLoading, setVaultLoading] = useState(false);
  const [preparingVaultDoc, setPreparingVaultDoc] = useState(false);

  const [incomingOffer, setIncomingOffer] = useState(() => {
    const pending = getPendingLanOffer();
    if (pending) clearPendingLanOffer();
    return pending;
  });
  const [saveIncomingToVault, setSaveIncomingToVault] = useState(() => {
    const pending = getPendingLanOffer();
    return pending ? Number(pending.sizeBytes || 0) <= MAX_VAULT_SAVE_BYTES : false;
  });
  const [activeTransfer, setActiveTransfer] = useState(null);
  const [transferHistory, setTransferHistory] = useState([]);

  const localFileInputRef = useRef(null);
  const peerIdRef = useRef(getStoredPeerId());
  const knownPeerIdsRef = useRef(new Set());
  const initialScanDoneRef = useRef(false);
  const txSessionRef = useRef(null);
  const rxSessionRef = useRef(null);
  const activeTransferRef = useRef(null);

  useEffect(() => {
    activeTransferRef.current = activeTransfer;
  }, [activeTransfer]);

  const closeRtcSession = useCallback((sessionRef) => {
    const sess = sessionRef.current;
    if (!sess) return;
    try {
      sess.channel?.close();
    } catch {
      // Ignore close error
    }
    try {
      sess.pc?.close();
    } catch {
      // Ignore close error
    }
    sessionRef.current = null;
  }, []);

  const recordHistory = useCallback((entry) => {
    setTransferHistory((prev) => [
      { ...entry, timestamp: new Date().toLocaleTimeString() },
      ...prev.slice(0, 9),
    ]);
  }, []);

  const refreshHeartbeat = useCallback(
    async (silent = true) => {
      if (!user) return;
      if (!silent) setLoading(true);
      try {
        const res = await api.lanHeartbeat({
          peer_id: peerIdRef.current,
          device_name: deviceName.trim() || defaultName,
          device_type: deviceType,
          discoverable,
        });
        if (res.peer?.id) {
          peerIdRef.current = res.peer.id;
          setStoredPeerId(res.peer.id);
        }
        setMyPeer(res.peer || null);

        const nextPeers = res.nearby_peers || [];
        setNearbyPeers(nextPeers);

        // Announce newly popped-up online devices after the initial scan completes
        const nextIds = new Set(nextPeers.map((p) => p.id));
        if (initialScanDoneRef.current) {
          const newlyOnline = nextPeers.filter((p) => !knownPeerIdsRef.current.has(p.id));
          if (newlyOnline.length > 0) {
            setNotice(
              `${newlyOnline.map((p) => p.device_name).join(", ")} came online on your network.`
            );
          }
        }
        knownPeerIdsRef.current = nextIds;
        initialScanDoneRef.current = true;

        if (!silent) setError("");
      } catch (err) {
        if (!silent || err?.status === 404) {
          setError(
            err?.status === 404
              ? "LAN discovery endpoint is deploying on the server. Please retry shortly."
              : err.message
          );
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [user, deviceName, defaultName, deviceType, discoverable]
  );

  const sendFileOverDataChannel = useCallback(
    async (dc, file, transferId, peerLabel) => {
      const totalBytes = file.size;
      let offset = 0;

      const waitForBufferLow = () =>
        new Promise((resolve) => {
          if (dc.bufferedAmount <= 1048576 || dc.readyState !== "open") {
            resolve();
            return;
          }
          const onLow = () => {
            dc.removeEventListener("bufferedamountlow", onLow);
            resolve();
          };
          dc.addEventListener("bufferedamountlow", onLow);
        });

      try {
        while (offset < totalBytes) {
          if (dc.readyState !== "open") {
            throw new Error("LAN connection closed before transfer finished.");
          }
          if (dc.bufferedAmount > 1048576) {
            await waitForBufferLow();
          }
          const slice = file.slice(offset, offset + CHUNK_SIZE);
          const buf = await slice.arrayBuffer();
          dc.send(buf);
          offset += buf.byteLength;
          const pct = totalBytes > 0 ? Math.min(100, Math.round((offset / totalBytes) * 100)) : 100;
          setActiveTransfer((prev) =>
            prev && prev.id === transferId
              ? { ...prev, status: "transferring", progress: pct, transferredBytes: offset }
              : prev
          );
        }

        dc.send(EOF_MARKER);
        setActiveTransfer((prev) =>
          prev && prev.id === transferId
            ? { ...prev, status: "completed", progress: 100, transferredBytes: totalBytes }
            : prev
        );
        setNotice(
          `Sent "${file.name}" (${formatTransferBytes(totalBytes)}) directly over LAN to ${peerLabel}.`
        );
        recordHistory({
          direction: "Sent",
          filename: file.name,
          sizeBytes: totalBytes,
          peerLabel,
          status: "Completed",
        });
      } catch (err) {
        setError(err.message);
        setActiveTransfer((prev) =>
          prev && prev.id === transferId ? { ...prev, status: "failed" } : prev
        );
      }
    },
    [recordHistory]
  );

  const finalizeReceivedBlob = useCallback(
    async ({ blob, filename, mimeType, transferId, peerLabel, shouldSaveToVault }) => {
      const url = URL.createObjectURL(blob);
      try {
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 1500);
      }

      let vaultSavedMsg = "";
      if (shouldSaveToVault) {
        if (!privateKey || !user?.public_key) {
          setError("File downloaded, but Vault key is locked so encrypted Vault save was skipped.");
        } else if (blob.size > MAX_VAULT_SAVE_BYTES) {
          setError("File downloaded, but exceeds the 10 MB Vault upload quota limit.");
        } else if (blob.size > 0) {
          try {
            const plainFile = new File([blob], filename, {
              type: mimeType || "application/octet-stream",
            });
            const { encryptedBlob, ivB64, ownerWrappedDek, plaintextSha256 } =
              await encryptFileWithUniqueDek(plainFile, user.public_key, privateKey);
            const formData = new FormData();
            formData.append("file", encryptedBlob, "encrypted.bin");
            formData.append("original_filename", filename);
            formData.append("mime_type", mimeType || "application/octet-stream");
            formData.append("title", filename);
            formData.append("is_e2ee", "true");
            formData.append("encryption_iv", ivB64);
            formData.append("owner_wrapped_dek", ownerWrappedDek);
            formData.append("plaintext_sha256", plaintextSha256);
            await api.uploadDocument(formData);
            vaultSavedMsg = " and saved privately to your Vault";
          } catch (uploadErr) {
            setError(`Downloaded "${filename}", but Vault save failed: ${uploadErr.message}`);
          }
        }
      }

      setActiveTransfer((prev) =>
        prev && prev.id === transferId
          ? { ...prev, status: "completed", progress: 100, transferredBytes: blob.size }
          : prev
      );
      setNotice(
        `Received "${filename}" (${formatTransferBytes(blob.size)}) from ${peerLabel}${vaultSavedMsg}.`
      );
      recordHistory({
        direction: "Received",
        filename,
        sizeBytes: blob.size,
        peerLabel,
        status: "Completed",
      });
    },
    [privateKey, user?.public_key, recordHistory]
  );

  const handleIncomingSignal = useCallback(
    async (sig) => {
      const { from_peer_id: fromPeerId, transfer_id: transferId, signal_type: type, payload = {} } = sig;
      const myPeerId = peerIdRef.current;
      if (!myPeerId) return;

      if (type === "transfer_offer") {
        setIncomingOffer({
          transferId,
          fromPeerId,
          filename: payload.filename || "shared-file",
          sizeBytes: Number(payload.size_bytes || 0),
          mimeType: payload.mime_type || "application/octet-stream",
          senderDeviceName: payload.sender_device_name || "Nearby Device",
          senderEmail: payload.sender_email || "",
        });
        setSaveIncomingToVault(Number(payload.size_bytes || 0) <= MAX_VAULT_SAVE_BYTES);
        return;
      }

      if (type === "transfer_reject") {
        if (txSessionRef.current?.transferId === transferId) {
          closeRtcSession(txSessionRef);
          setActiveTransfer(null);
          setError(`${payload.device_name || "Receiving device"} declined "${payload.filename || "file"}".`);
        }
        return;
      }

      if (type === "transfer_cancel") {
        setIncomingOffer((prev) => (prev?.transferId === transferId ? null : prev));
        if (rxSessionRef.current?.transferId === transferId) {
          closeRtcSession(rxSessionRef);
          setActiveTransfer(null);
          setError("Sender cancelled the LAN transfer.");
        }
        return;
      }

      if (type === "transfer_accept") {
        const sess = txSessionRef.current;
        if (!sess || sess.transferId !== transferId) return;
        const pc = new RTCPeerConnection(RTC_CONFIG);
        const dc = pc.createDataChannel("trustvault-lan", { ordered: true });
        dc.binaryType = "arraybuffer";
        dc.bufferedAmountLowThreshold = 262144;
        sess.pc = pc;
        sess.channel = dc;
        sess.pendingCandidates = [];

        pc.onicecandidate = (e) => {
          if (e.candidate) {
            api
              .lanSendSignal({
                from_peer_id: myPeerId,
                to_peer_id: fromPeerId,
                transfer_id: transferId,
                signal_type: "ice_candidate",
                payload: { role: "sender", candidate: e.candidate.toJSON() },
              })
              .catch(() => {});
          }
        };

        pc.onconnectionstatechange = () => {
          if (pc.connectionState === "failed") {
            setError("Direct LAN P2P connection failed. Check Wi-Fi firewall / client isolation.");
            closeRtcSession(txSessionRef);
            setActiveTransfer(null);
          }
        };

        dc.onopen = () => {
          sendFileOverDataChannel(dc, sess.file, transferId, sess.peerLabel);
        };

        setActiveTransfer((prev) =>
          prev && prev.id === transferId ? { ...prev, status: "connecting" } : prev
        );

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await api.lanSendSignal({
          from_peer_id: myPeerId,
          to_peer_id: fromPeerId,
          transfer_id: transferId,
          signal_type: "webrtc_offer",
          payload: { sdp: pc.localDescription.toJSON() },
        });
        return;
      }

      if (type === "webrtc_offer") {
        const sess = rxSessionRef.current;
        if (!sess || sess.transferId !== transferId || !sess.pc) return;
        await sess.pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        for (const cand of sess.pendingCandidates) {
          await sess.pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
        }
        sess.pendingCandidates = [];
        const answer = await sess.pc.createAnswer();
        await sess.pc.setLocalDescription(answer);
        await api.lanSendSignal({
          from_peer_id: myPeerId,
          to_peer_id: fromPeerId,
          transfer_id: transferId,
          signal_type: "webrtc_answer",
          payload: { sdp: sess.pc.localDescription.toJSON() },
        });
        return;
      }

      if (type === "webrtc_answer") {
        const sess = txSessionRef.current;
        if (!sess || sess.transferId !== transferId || !sess.pc) return;
        await sess.pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        for (const cand of sess.pendingCandidates) {
          await sess.pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
        }
        sess.pendingCandidates = [];
        return;
      }

      if (type === "ice_candidate" && payload.candidate) {
        const sess =
          payload.role === "sender"
            ? rxSessionRef.current
            : payload.role === "receiver"
              ? txSessionRef.current
              : null;
        if (!sess || sess.transferId !== transferId || !sess.pc) return;
        if (sess.pc.remoteDescription) {
          await sess.pc.addIceCandidate(new RTCIceCandidate(payload.candidate)).catch(() => {});
        } else {
          sess.pendingCandidates.push(payload.candidate);
        }
      }
    },
    [closeRtcSession, sendFileOverDataChannel]
  );

  // Heartbeat & signal polling loop on /lan
  useEffect(() => {
    let active = true;
    refreshHeartbeat(false);

    const hbTimer = setInterval(() => {
      if (active) refreshHeartbeat(true);
    }, 3000);

    const sigTimer = setInterval(async () => {
      if (!active || !peerIdRef.current) return;
      try {
        const res = await api.lanPollSignals(peerIdRef.current);
        for (const sig of res.signals || []) {
          if (active) await handleIncomingSignal(sig);
        }
      } catch {
        // Ignore transient polling interruptions
      }
    }, 1000);

    const handleBeforeUnload = () => {
      if (!peerIdRef.current) return;
      try {
        fetch(apiUrl(`/api/lan/peers/${peerIdRef.current}/offline`), {
          method: "POST",
          credentials: "include",
          headers: authHeaders({ "Content-Type": "application/json" }),
          keepalive: true,
        });
      } catch {
        // Ignore unload failures
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      active = false;
      clearInterval(hbTimer);
      clearInterval(sigTimer);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      closeRtcSession(txSessionRef);
      closeRtcSession(rxSessionRef);
    };
  }, [refreshHeartbeat, handleIncomingSignal, closeRtcSession]);

  const handleToggleDiscoverable = () => {
    const next = !discoverable;
    setDiscoverable(next);
    setStoredDiscoverable(next);
  };

  const handleSaveDeviceName = (e) => {
    e.preventDefault();
    const cleaned = deviceName.trim() || defaultName;
    setDeviceName(cleaned);
    setStoredDeviceName(cleaned);
    refreshHeartbeat(false);
    setNotice(`Device name updated to "${cleaned}".`);
  };

  const handlePairByCode = async (e) => {
    e.preventDefault();
    if (!myPeer?.id || !pairCodeInput.trim()) return;
    setPairing(true);
    setError("");
    setNotice("");
    try {
      const res = await api.lanPairByCode({
        peer_id: myPeer.id,
        pair_code: pairCodeInput.trim(),
      });
      setPairCodeInput("");
      setNotice(`Paired with "${res.peer.device_name}" cleanly.`);
      await refreshHeartbeat(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setPairing(false);
    }
  };

  const startOutgoingOffer = async (targetPeer, file) => {
    if (!myPeer?.id || !targetPeer?.id || !file) return;
    if (file.size === 0) {
      setError("Cannot share an empty file.");
      return;
    }
    if (
      activeTransferRef.current &&
      ["awaiting_accept", "connecting", "transferring"].includes(activeTransferRef.current.status)
    ) {
      setError("Finish or cancel the current LAN transfer before starting another.");
      return;
    }

    closeRtcSession(txSessionRef);
    const transferId =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `tx-${Date.now()}`;
    const peerLabel = `${targetPeer.device_name}${targetPeer.user_email ? ` (${targetPeer.user_email})` : ""}`;

    txSessionRef.current = {
      transferId,
      toPeerId: targetPeer.id,
      file,
      peerLabel,
      pc: null,
      channel: null,
      pendingCandidates: [],
    };

    setError("");
    setNotice("");
    setActivePopupPeerId(null);
    setActiveTransfer({
      id: transferId,
      direction: "outgoing",
      filename: file.name,
      sizeBytes: file.size,
      transferredBytes: 0,
      progress: 0,
      peerLabel,
      status: "awaiting_accept",
    });

    try {
      await api.lanSendSignal({
        from_peer_id: myPeer.id,
        to_peer_id: targetPeer.id,
        transfer_id: transferId,
        signal_type: "transfer_offer",
        payload: {
          filename: file.name,
          size_bytes: file.size,
          mime_type: file.type || "application/octet-stream",
          sender_device_name: myPeer.device_name,
          sender_email: user?.email || "",
        },
      });
      setNotice(`Waiting for ${targetPeer.device_name} to accept "${file.name}"...`);
    } catch (err) {
      closeRtcSession(txSessionRef);
      setActiveTransfer(null);
      setError(err.message);
    }
  };

  const handleAcceptIncoming = async () => {
    if (!incomingOffer || !myPeer?.id) return;
    const offer = incomingOffer;
    const shouldSave = saveIncomingToVault;
    setIncomingOffer(null);
    clearPendingLanOffer();
    closeRtcSession(rxSessionRef);

    const peerLabel = `${offer.senderDeviceName}${offer.senderEmail ? ` (${offer.senderEmail})` : ""}`;
    const pc = new RTCPeerConnection(RTC_CONFIG);
    const rxSess = {
      transferId: offer.transferId,
      fromPeerId: offer.fromPeerId,
      pc,
      channel: null,
      pendingCandidates: [],
      chunks: [],
      receivedBytes: 0,
    };
    rxSessionRef.current = rxSess;

    setActiveTransfer({
      id: offer.transferId,
      direction: "incoming",
      filename: offer.filename,
      sizeBytes: offer.sizeBytes,
      transferredBytes: 0,
      progress: 0,
      peerLabel,
      status: "connecting",
    });

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        api
          .lanSendSignal({
            from_peer_id: myPeer.id,
            to_peer_id: offer.fromPeerId,
            transfer_id: offer.transferId,
            signal_type: "ice_candidate",
            payload: { role: "receiver", candidate: e.candidate.toJSON() },
          })
          .catch(() => {});
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed") {
        setError("Direct LAN P2P connection failed. Check Wi-Fi firewall / AP isolation.");
        closeRtcSession(rxSessionRef);
        setActiveTransfer(null);
      }
    };

    pc.ondatachannel = (ev) => {
      const dc = ev.channel;
      dc.binaryType = "arraybuffer";
      rxSess.channel = dc;

      dc.onmessage = (msg) => {
        if (typeof msg.data === "string" && msg.data === EOF_MARKER) {
          const assembled = new Blob(rxSess.chunks, { type: offer.mimeType });
          rxSess.chunks = [];
          finalizeReceivedBlob({
            blob: assembled,
            filename: offer.filename,
            mimeType: offer.mimeType,
            transferId: offer.transferId,
            peerLabel,
            shouldSaveToVault: shouldSave,
          });
          return;
        }
        const chunk = msg.data instanceof ArrayBuffer ? msg.data : new Uint8Array(msg.data).buffer;
        rxSess.chunks.push(chunk);
        rxSess.receivedBytes += chunk.byteLength;
        const pct =
          offer.sizeBytes > 0
            ? Math.min(100, Math.round((rxSess.receivedBytes / offer.sizeBytes) * 100))
            : 100;
        setActiveTransfer((prev) =>
          prev && prev.id === offer.transferId
            ? {
                ...prev,
                status: "transferring",
                progress: pct,
                transferredBytes: rxSess.receivedBytes,
              }
            : prev
        );
      };
    };

    try {
      await api.lanSendSignal({
        from_peer_id: myPeer.id,
        to_peer_id: offer.fromPeerId,
        transfer_id: offer.transferId,
        signal_type: "transfer_accept",
        payload: { device_name: myPeer.device_name },
      });
    } catch (err) {
      closeRtcSession(rxSessionRef);
      setActiveTransfer(null);
      setError(err.message);
    }
  };

  const handleDeclineIncoming = async () => {
    if (!incomingOffer || !myPeer?.id) return;
    const offer = incomingOffer;
    setIncomingOffer(null);
    clearPendingLanOffer();
    try {
      await api.lanSendSignal({
        from_peer_id: myPeer.id,
        to_peer_id: offer.fromPeerId,
        transfer_id: offer.transferId,
        signal_type: "transfer_reject",
        payload: { filename: offer.filename, device_name: myPeer.device_name },
      });
    } catch {
      // Ignore
    }
  };

  const handleCancelActive = async () => {
    const sess = txSessionRef.current || rxSessionRef.current;
    if (sess && myPeer?.id) {
      const targetId = sess.toPeerId || sess.fromPeerId;
      api
        .lanSendSignal({
          from_peer_id: myPeer.id,
          to_peer_id: targetId,
          transfer_id: sess.transferId,
          signal_type: "transfer_cancel",
          payload: {},
        })
        .catch(() => {});
    }
    closeRtcSession(txSessionRef);
    closeRtcSession(rxSessionRef);
    setActiveTransfer(null);
  };

  const openVaultFilePicker = async (peer) => {
    setActivePopupPeerId(null);
    setVaultModalPeer(peer);
    setVaultLoading(true);
    setError("");
    try {
      const data = await api.listDocuments();
      setVaultDocs((data.documents || []).filter((d) => d.permission === "owner"));
    } catch (err) {
      setError(err.message);
      setVaultModalPeer(null);
    } finally {
      setVaultLoading(false);
    }
  };

  const handleSendVaultDoc = async (doc) => {
    if (!vaultModalPeer) return;
    setPreparingVaultDoc(true);
    setError("");
    try {
      const metaRes = await api.getDocument(doc.id);
      const fullDoc = metaRes.document || doc;
      const res = await fetch(apiUrl(`/api/documents/${doc.id}/download`), {
        credentials: "include",
        headers: authHeaders(),
      });
      if (!res.ok) throw new Error("Failed to read file from Vault.");

      let outBlob;
      if (fullDoc.is_e2ee) {
        const cipherBuf = await res.arrayBuffer();
        const dekBytes = await unwrapDocumentDek(fullDoc, {
          privateKey,
          userPublicKey: user?.public_key,
        });
        try {
          const plainBuf = await decryptFileBytes(
            cipherBuf,
            fullDoc.encryption_iv,
            dekBytes,
            fullDoc.plaintext_sha256 || ""
          );
          outBlob = new Blob([plainBuf], {
            type: fullDoc.mime_type || "application/octet-stream",
          });
        } finally {
          dekBytes.fill(0);
        }
      } else {
        outBlob = await res.blob();
      }

      const fileObj = new File([outBlob], fullDoc.original_filename || fullDoc.title, {
        type: fullDoc.mime_type || "application/octet-stream",
      });
      const targetPeer = vaultModalPeer;
      setVaultModalPeer(null);
      await startOutgoingOffer(targetPeer, fileObj);
    } catch (err) {
      setError(err.message);
    } finally {
      setPreparingVaultDoc(false);
    }
  };

  const copyMyPairCode = async () => {
    if (!myPeer?.pair_code) return;
    try {
      await navigator.clipboard.writeText(myPeer.pair_code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Ignore
    }
  };

  return (
    <AppShell searchPlaceholder="Search disabled on LAN Share">
      <div className="drive-vault-pane" onClick={() => setActivePopupPeerId(null)}>
        <div className="drive-card-header">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span className="lan-header-badge">
              <Radio size={18} />
            </span>
            <div>
              <h1 className="drive-card-title" style={{ margin: 0 }}>
                LAN Device Radar
              </h1>
              <div style={{ fontSize: "0.82rem", color: "#64748b", marginTop: 2 }}>
                Continuously scanning for online TrustVault devices on your Wi-Fi or local network.
              </div>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => refreshHeartbeat(false)}
          >
            <RefreshCw size={14} />
            Scan Now
          </button>
        </div>

        {error && <div className="alert alert-error">{error}</div>}
        {notice && <div className="alert alert-success">{notice}</div>}

        <div className="drive-scroll-area" style={{ paddingRight: 4 }}>
          <input
            ref={localFileInputRef}
            type="file"
            style={{ display: "none" }}
            onChange={(e) => {
              const chosen = e.target.files?.[0];
              e.target.value = "";
              if (chosen && selectedTargetPeer) {
                startOutgoingOffer(selectedTargetPeer, chosen);
              }
            }}
          />

          {/* Incoming transfer prompt */}
          {incomingOffer && (
            <div className="lan-offer-banner">
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 700, color: "#0f172a", fontSize: "0.96rem" }}>
                  Incoming LAN File from {incomingOffer.senderDeviceName}
                </div>
                <div style={{ fontSize: "0.83rem", color: "#475569", marginTop: 2 }}>
                  <strong>{incomingOffer.filename}</strong> &bull; {formatTransferBytes(incomingOffer.sizeBytes)}
                  {incomingOffer.senderEmail ? ` • ${incomingOffer.senderEmail}` : ""}
                </div>
                <label className="lan-save-vault-check">
                  <input
                    type="checkbox"
                    checked={saveIncomingToVault}
                    disabled={incomingOffer.sizeBytes > MAX_VAULT_SAVE_BYTES}
                    onChange={(e) => setSaveIncomingToVault(e.target.checked)}
                  />
                  <span>
                    Also encrypt &amp; save to My Vault{" "}
                    {incomingOffer.sizeBytes > MAX_VAULT_SAVE_BYTES ? "(files <= 10 MB only)" : ""}
                  </span>
                </label>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" className="btn btn-secondary btn-sm" onClick={handleDeclineIncoming}>
                  Decline
                </button>
                <button type="button" className="btn btn-primary btn-sm" onClick={handleAcceptIncoming}>
                  <Check size={14} />
                  Accept &amp; Receive
                </button>
              </div>
            </div>
          )}

          {/* Active transfer progress bar */}
          {activeTransfer && (
            <div className="lan-progress-card">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: "0.92rem", color: "#0f172a" }}>
                    {activeTransfer.direction === "outgoing" ? "Sending" : "Receiving"} &ldquo;
                    {activeTransfer.filename}&rdquo;
                  </div>
                  <div style={{ fontSize: "0.78rem", color: "#64748b", marginTop: 2 }}>
                    Peer: {activeTransfer.peerLabel} &bull;{" "}
                    {activeTransfer.status === "awaiting_accept" && "Waiting for receiver to accept..."}
                    {activeTransfer.status === "connecting" && "Establishing direct LAN tunnel..."}
                    {activeTransfer.status === "transferring" &&
                      `${formatTransferBytes(activeTransfer.transferredBytes)} / ${formatTransferBytes(activeTransfer.sizeBytes)} (${activeTransfer.progress}%)`}
                    {activeTransfer.status === "completed" && "Transfer complete"}
                    {activeTransfer.status === "failed" && "Transfer interrupted"}
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {activeTransfer.status === "completed" || activeTransfer.status === "failed" ? (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setActiveTransfer(null)}
                    >
                      Dismiss
                    </button>
                  ) : (
                    <button type="button" className="btn btn-danger btn-sm" onClick={handleCancelActive}>
                      <X size={14} />
                      Cancel
                    </button>
                  )}
                </div>
              </div>
              <div className="lan-progress-track">
                <div
                  className="lan-progress-fill"
                  style={{ width: `${activeTransfer.progress}%` }}
                />
              </div>
            </div>
          )}

          {/* Live Animated Background Scanning Radar */}
          <div className="lan-radar-stage" aria-label="Live LAN network scanner">
            <div className="lan-radar-rings" aria-hidden="true">
              <div className="lan-radar-ring lan-radar-ring--1" />
              <div className="lan-radar-ring lan-radar-ring--2" />
              <div className="lan-radar-ring lan-radar-ring--3" />
              <div className="lan-radar-pulse" />
              {discoverable && <div className="lan-radar-sweep" />}
            </div>

            <div className="lan-radar-status-pill">
              <span className={`lan-live-dot ${discoverable ? "online" : "offline"}`} />
              <span>
                {loading
                  ? "Starting network scanner..."
                  : discoverable
                    ? nearbyPeers.length > 0
                      ? `Scanning network · ${nearbyPeers.length} online device${nearbyPeers.length === 1 ? "" : "s"} found`
                      : "Scanning same-network devices in background..."
                    : "Visibility paused (Hidden)"}
              </span>
            </div>

            {/* Center Self Hub */}
            <div className="lan-radar-center">
              <div className="lan-radar-self-avatar">
                <DeviceIcon type={deviceType} size={24} />
              </div>
              <div className="lan-radar-self-name">{myPeer?.device_name || deviceName}</div>
              <div className="lan-radar-self-sub">You ({user?.email})</div>
            </div>

            {/* Online Same-Network Devices Pop-up Nodes */}
            {nearbyPeers.slice(0, RADAR_SLOTS.length).map((peer, idx) => {
              const pos = RADAR_SLOTS[idx];
              const isPopoverOpen = activePopupPeerId === peer.id;
              return (
                <div
                  key={peer.id}
                  className={`lan-radar-node ${isPopoverOpen ? "is-open" : ""}`}
                  style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setActivePopupPeerId(isPopoverOpen ? null : peer.id);
                  }}
                >
                  <button type="button" className="lan-radar-node-btn" title={`Send file to ${peer.device_name}`}>
                    <span className="lan-radar-node-avatar">
                      <DeviceIcon type={peer.device_type} size={18} />
                      <span className="lan-node-online-badge" />
                    </span>
                    <span className="lan-radar-node-label">{peer.device_name}</span>
                    <span className="lan-radar-node-user">
                      {peer.same_user ? "Your device" : peer.user_name || peer.user_email}
                    </span>
                  </button>

                  {isPopoverOpen && (
                    <div className="lan-node-popover" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => {
                          setSelectedTargetPeer(peer);
                          setActivePopupPeerId(null);
                          localFileInputRef.current?.click();
                        }}
                      >
                        <Upload size={13} />
                        Any File
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => openVaultFilePicker(peer)}
                      >
                        <FolderLock size={13} />
                        Vault
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Device Config & Pair Code Row */}
          <div className="lan-top-grid" style={{ marginTop: 16 }}>
            <div className="doc-card lan-card">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <div className="doc-folder-badge doc-folder-badge--blue">
                    <DeviceIcon type={deviceType} size={20} />
                  </div>
                  <div>
                    <div style={{ fontWeight: 700, color: "#0f172a" }}>This Device</div>
                    <div style={{ fontSize: "0.78rem", color: "#64748b" }}>{user?.email}</div>
                  </div>
                </div>
                <button
                  type="button"
                  className={`badge ${discoverable ? "badge-shared" : "badge-private"}`}
                  style={{ border: "none", cursor: "pointer" }}
                  onClick={handleToggleDiscoverable}
                  title="Toggle network visibility"
                >
                  {discoverable ? (
                    <>
                      <Wifi size={12} /> Visible on LAN
                    </>
                  ) : (
                    <>
                      <WifiOff size={12} /> Hidden
                    </>
                  )}
                </button>
              </div>

              <form onSubmit={handleSaveDeviceName} style={{ display: "flex", gap: 8, marginTop: 8 }}>
                <input
                  type="text"
                  className="form-input"
                  value={deviceName}
                  maxLength={80}
                  onChange={(e) => setDeviceName(e.target.value)}
                  placeholder="Device name on LAN"
                  style={{ flex: 1 }}
                />
                <button type="submit" className="btn btn-secondary btn-sm">
                  Save Name
                </button>
              </form>

              <div className="lan-pair-code-row">
                <span style={{ fontSize: "0.78rem", color: "#64748b" }}>Your Device Code:</span>
                <code className="lan-pair-code">{myPeer?.pair_code || "......"}</code>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={copyMyPairCode}
                  disabled={!myPeer?.pair_code}
                >
                  {copiedCode ? <Check size={13} /> : <Copy size={13} />}
                  {copiedCode ? "Copied" : "Copy"}
                </button>
              </div>
            </div>

            <div className="doc-card lan-card">
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                <div className="doc-folder-badge doc-folder-badge--purple">
                  <Link2 size={20} />
                </div>
                <div>
                  <div style={{ fontWeight: 700, color: "#0f172a" }}>Pair Another Device by Code</div>
                  <div style={{ fontSize: "0.78rem", color: "#64748b" }}>
                    Optional: connect if another device is on IPv6 or another subnet on the same network.
                  </div>
                </div>
              </div>
              <form onSubmit={handlePairByCode} style={{ display: "flex", gap: 8, marginTop: 12 }}>
                <input
                  type="text"
                  className="form-input"
                  value={pairCodeInput}
                  maxLength={12}
                  onChange={(e) => setPairCodeInput(e.target.value.toUpperCase())}
                  placeholder="Enter 6-character code (e.g. K7M9P2)"
                  style={{ flex: 1, letterSpacing: "0.08em", fontWeight: 600 }}
                />
                <button type="submit" className="btn btn-primary btn-sm" disabled={pairing || !pairCodeInput.trim()}>
                  {pairing ? "Pairing..." : "Pair Device"}
                </button>
              </form>
            </div>
          </div>

          {/* Discovered Online Devices Cards */}
          {nearbyPeers.length > 0 && (
            <div style={{ marginTop: 18 }}>
              <div className="drive-section-label">
                <Wifi size={15} />
                <span>Online Devices Ready on Same Network ({nearbyPeers.length})</span>
              </div>
              <div className="doc-grid">
                {nearbyPeers.map((peer) => (
                  <div className="doc-card lan-peer-card" key={`card-${peer.id}`}>
                    <div className="doc-card-top">
                      <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                        <div className="doc-folder-badge doc-folder-badge--green">
                          <DeviceIcon type={peer.device_type} size={20} />
                        </div>
                        <div>
                          <h3 className="doc-title">{peer.device_name}</h3>
                          <div className="doc-meta">
                            <span>{peer.user_name || peer.user_email}</span>
                            {peer.same_user && <span>&bull; Your device</span>}
                          </div>
                        </div>
                      </div>
                      <span className={`badge ${peer.linked ? "badge-shared" : "badge-view"}`}>
                        {peer.linked ? "Paired · Online" : "Online · Same LAN"}
                      </span>
                    </div>

                    <div className="lan-peer-actions">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => {
                          setSelectedTargetPeer(peer);
                          localFileInputRef.current?.click();
                        }}
                      >
                        <Upload size={14} />
                        Send Any File
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => openVaultFilePicker(peer)}
                      >
                        <FolderLock size={14} />
                        From Vault
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Recent LAN Transfers Log */}
          {transferHistory.length > 0 && (
            <div style={{ marginTop: 22 }}>
              <div className="drive-section-label">
                <Send size={14} />
                <span>Session Transfer Activity</span>
              </div>
              <table className="drive-table">
                <thead>
                  <tr>
                    <th>Direction</th>
                    <th>File</th>
                    <th>Size</th>
                    <th>Device</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  {transferHistory.map((item, idx) => (
                    <tr key={`${item.filename}-${idx}`} className="drive-row">
                      <td>
                        <span className="badge badge-shared">{item.direction}</span>
                      </td>
                      <td style={{ fontWeight: 600 }}>{item.filename}</td>
                      <td style={{ color: "#64748b" }}>{formatTransferBytes(item.sizeBytes)}</td>
                      <td style={{ color: "#64748b" }}>{item.peerLabel}</td>
                      <td style={{ color: "#64748b" }}>{item.timestamp}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Pick a file from Vault modal */}
      {vaultModalPeer && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-panel" style={{ maxWidth: 520 }}>
            <div className="modal-header">
              <h2 className="modal-title">Send Vault File to {vaultModalPeer.device_name}</h2>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setVaultModalPeer(null)}
              >
                <X size={16} />
              </button>
            </div>
            <div className="modal-body" style={{ maxHeight: 380, overflowY: "auto" }}>
              {vaultLoading ? (
                <div style={{ color: "#64748b", padding: 12 }}>Loading your Vault files...</div>
              ) : vaultDocs.length === 0 ? (
                <div style={{ color: "#64748b", padding: 12 }}>No files found in your Vault yet.</div>
              ) : (
                <div style={{ display: "grid", gap: 8 }}>
                  {vaultDocs.map((doc) => (
                    <div key={doc.id} className="lan-vault-pick-row">
                      <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                        <FileText size={16} color="#4b50ff" />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: "0.86rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {doc.title}
                          </div>
                          <div style={{ fontSize: "0.75rem", color: "#64748b" }}>
                            {doc.original_filename} &bull; {formatTransferBytes(doc.size_bytes)}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={preparingVaultDoc}
                        onClick={() => handleSendVaultDoc(doc)}
                      >
                        <Send size={13} />
                        {preparingVaultDoc ? "Preparing..." : "Send"}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
