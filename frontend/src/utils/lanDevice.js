import { base64ToBytes, bytesToBase64 } from "./e2ee";

const LAN_PEER_ID_KEY = "tv_lan_peer_id";
const LAN_DEVICE_NAME_KEY = "tv_lan_device_name";
const LAN_DISCOVERABLE_KEY = "tv_lan_discoverable";
const LAN_ALLOW_RELAY_KEY = "tv_lan_allow_relay";
const LAN_PENDING_OFFER_KEY = "tv_lan_pending_offer";

export function detectDefaultDevice() {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  let os = "Device";
  if (/Windows/i.test(ua)) os = "Windows";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/iPhone/i.test(ua)) os = "iPhone";
  else if (/iPad/i.test(ua)) os = "iPad";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "Mac";
  else if (/Linux/i.test(ua)) os = "Linux";

  let browser = "Browser";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/Chrome\//i.test(ua)) browser = "Chrome";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";
  else if (/Safari\//i.test(ua)) browser = "Safari";

  let deviceType = "desktop";
  if (/iPad|Tablet/i.test(ua)) deviceType = "tablet";
  else if (/Mobile|Android|iPhone/i.test(ua)) deviceType = "mobile";

  return { defaultName: `${os} · ${browser}`, deviceType };
}

export function getStoredPeerId() {
  try {
    return sessionStorage.getItem(LAN_PEER_ID_KEY) || null;
  } catch {
    return null;
  }
}

export function setStoredPeerId(peerId) {
  try {
    if (peerId) {
      sessionStorage.setItem(LAN_PEER_ID_KEY, peerId);
    } else {
      sessionStorage.removeItem(LAN_PEER_ID_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function getStoredDeviceName(fallback) {
  try {
    return localStorage.getItem(LAN_DEVICE_NAME_KEY) || fallback;
  } catch {
    return fallback;
  }
}

export function setStoredDeviceName(name) {
  try {
    localStorage.setItem(LAN_DEVICE_NAME_KEY, name);
  } catch {
    // Ignore storage errors
  }
}

export function getStoredDiscoverable() {
  try {
    const raw = localStorage.getItem(LAN_DISCOVERABLE_KEY);
    return raw === null ? true : raw !== "false";
  } catch {
    return true;
  }
}

export function setStoredDiscoverable(value) {
  try {
    localStorage.setItem(LAN_DISCOVERABLE_KEY, value ? "true" : "false");
  } catch {
    // Ignore storage errors
  }
}

export function getStoredAllowRelay() {
  try {
    return localStorage.getItem(LAN_ALLOW_RELAY_KEY) === "true";
  } catch {
    return false;
  }
}

export function setStoredAllowRelay(value) {
  try {
    localStorage.setItem(LAN_ALLOW_RELAY_KEY, value ? "true" : "false");
  } catch {
    // Ignore storage errors
  }
}

export async function createEphemeralLanKeypair() {
  const keyPair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveKey"]
  );
  const publicJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
  return { privateKey: keyPair.privateKey, publicJwk };
}

export async function deriveEphemeralRelayKey(myPrivateKey, peerPublicJwk) {
  const peerPub = await crypto.subtle.importKey(
    "jwk",
    peerPublicJwk,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    []
  );
  return crypto.subtle.deriveKey(
    { name: "ECDH", public: peerPub },
    myPrivateKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export async function encryptLanRelayChunk(aesKey, plainBuffer) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    aesKey,
    plainBuffer
  );
  return { ivB64: bytesToBase64(iv), cipherBlob: new Blob([cipherBuffer], { type: "application/octet-stream" }) };
}

export async function decryptLanRelayChunk(aesKey, ivB64, cipherBuffer) {
  return crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64ToBytes(ivB64) },
    aesKey,
    cipherBuffer
  );
}

export function getPendingLanOffer() {
  try {
    const raw = sessionStorage.getItem(LAN_PENDING_OFFER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setPendingLanOffer(offer) {
  try {
    if (offer) {
      sessionStorage.setItem(LAN_PENDING_OFFER_KEY, JSON.stringify(offer));
    } else {
      sessionStorage.removeItem(LAN_PENDING_OFFER_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function clearPendingLanOffer() {
  setPendingLanOffer(null);
}

export function formatTransferBytes(bytes = 0) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
