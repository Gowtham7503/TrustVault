import { authHeaders } from "../api/client";
import { emitLiveSync } from "./liveSync";
/**
 * TrustVault client-side End-to-End Encryption (WebCrypto API).
 * Workflow: Original file -> AES-256-GCM using unique 256-bit DEK -> Encrypted file.
 */

const PBKDF2_ITERATIONS = 310000;
const CHUNK_SIZE = 0x8000;

export function isWebCryptoAvailable() {
  return typeof window !== "undefined" && Boolean(window.crypto?.subtle);
}

export function bytesToBase64(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  for (let i = 0; i < arr.length; i += CHUNK_SIZE) {
    binary += String.fromCharCode(...arr.subarray(i, i + CHUNK_SIZE));
  }
  return btoa(binary);
}

export function base64ToBytes(b64) {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function bytesToBase64Url(bytes) {
  return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function base64UrlToBytes(str) {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
  return base64ToBytes(padded);
}

export async function sha256Hex(buffer) {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function derivePasswordKek(password, saltBytes) {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: saltBytes,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

async function deriveEcdhAesKey(myPrivateKey, peerPublicKeyJson) {
  const peerJwk = typeof peerPublicKeyJson === "string" ? JSON.parse(peerPublicKeyJson) : peerPublicKeyJson;
  if (!peerJwk || peerJwk.kty !== "EC" || peerJwk.crv !== "P-256" || peerJwk.d) {
    throw new Error("Invalid recipient encryption key.");
  }
  const peerPub = await crypto.subtle.importKey(
    "jwk",
    peerJwk,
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

/** Generate a per-user ECDH P-256 keypair and wrap the private key with a PBKDF2 password KEK. */
export async function createUserKeyBundle(password) {
  const keyPair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveKey", "deriveBits"]
  );
  const publicJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
  const pkcs8Bytes = new Uint8Array(await crypto.subtle.exportKey("pkcs8", keyPair.privateKey));

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const wrapIv = crypto.getRandomValues(new Uint8Array(12));
  const kek = await derivePasswordKek(password, salt);
  const wrappedCipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: wrapIv },
    kek,
    pkcs8Bytes
  );

  const nonExtractableKey = await crypto.subtle.importKey(
    "pkcs8",
    pkcs8Bytes,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    ["deriveKey", "deriveBits"]
  );
  pkcs8Bytes.fill(0);
  return {
    publicKeyJwkString: JSON.stringify(publicJwk),
    encryptedPrivateKeyJson: JSON.stringify({
      iv: bytesToBase64(wrapIv),
      ct: bytesToBase64(wrappedCipher),
    }),
    keySaltB64: bytesToBase64(salt),
    privateKey: nonExtractableKey,
  };
}

/** Unwrap the user's ECDH private key locally as a non-extractable CryptoKey. */
export async function unwrapPrivateKeyFromBundle(encryptedPrivateKeyJson, keySaltB64, password) {
  const payload =
    typeof encryptedPrivateKeyJson === "string"
      ? JSON.parse(encryptedPrivateKeyJson)
      : encryptedPrivateKeyJson;
  const salt = base64ToBytes(keySaltB64);
  const kek = await derivePasswordKek(password, salt);

  const pkcs8Bytes = new Uint8Array(
    await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64ToBytes(payload.iv) },
      kek,
      base64ToBytes(payload.ct)
    )
  );

  try {
    return await crypto.subtle.importKey(
      "pkcs8",
      pkcs8Bytes,
      { name: "ECDH", namedCurve: "P-256" },
      false,
      ["deriveKey", "deriveBits"]
    );
  } finally {
    pkcs8Bytes.fill(0);
  }
}

/** Re-wrap the user's existing ECDH private key under a new password without changing their identity keypair. */
export async function rewrapPrivateKeyForPasswordChange(
  encryptedPrivateKeyJson,
  keySaltB64,
  currentPassword,
  newPassword
) {
  const payload =
    typeof encryptedPrivateKeyJson === "string"
      ? JSON.parse(encryptedPrivateKeyJson)
      : encryptedPrivateKeyJson;
  const oldKek = await derivePasswordKek(currentPassword, base64ToBytes(keySaltB64));
  const pkcs8Bytes = new Uint8Array(
    await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64ToBytes(payload.iv) },
      oldKek,
      base64ToBytes(payload.ct)
    )
  );

  try {
    const nextSalt = crypto.getRandomValues(new Uint8Array(16));
    const nextWrapIv = crypto.getRandomValues(new Uint8Array(12));
    const nextKek = await derivePasswordKek(newPassword, nextSalt);
    const wrappedCipher = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nextWrapIv },
      nextKek,
      pkcs8Bytes
    );
    const nonExtractableKey = await crypto.subtle.importKey(
      "pkcs8",
      pkcs8Bytes,
      { name: "ECDH", namedCurve: "P-256" },
      false,
      ["deriveKey", "deriveBits"]
    );
    return {
      encryptedPrivateKeyJson: JSON.stringify({
        iv: bytesToBase64(nextWrapIv),
        ct: bytesToBase64(wrappedCipher),
      }),
      keySaltB64: bytesToBase64(nextSalt),
      privateKey: nonExtractableKey,
    };
  } finally {
    pkcs8Bytes.fill(0);
  }
}

const IDB_NAME = "trustvault_e2ee";
const IDB_STORE = "keys";

function openKeyDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) {
        req.result.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveCachedPrivateKey(userId, privateKey) {
  if (!userId || !privateKey) return;
  try {
    const db = await openKeyDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(privateKey, userId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Fallback to in-memory React state only
  }
}

export async function loadCachedPrivateKey(userId) {
  if (!userId) return null;
  try {
    const db = await openKeyDb();
    const key = await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(userId);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return key instanceof CryptoKey ? key : null;
  } catch {
    return null;
  }
}

export async function deleteCachedPrivateKey(userId) {
  if (!userId) return;
  try {
    const db = await openKeyDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).delete(userId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore
  }
}

/**
 * Encrypt an original File in-browser:
 * Original file -> AES-256-GCM using unique 256-bit DEK -> Encrypted Blob + wrapped DEK envelope.
 */
export async function encryptFileWithUniqueDek(file, ownerPublicKeyJson, ownerPrivateKey) {
  if (!ownerPublicKeyJson || !ownerPrivateKey) {
    throw new Error("Vault encryption key is locked. Unlock your vault first.");
  }

  const plainBuffer = await file.arrayBuffer();
  const plaintextSha256 = await sha256Hex(plainBuffer);

  const dekBytes = crypto.getRandomValues(new Uint8Array(32));
  const fileIv = crypto.getRandomValues(new Uint8Array(12));
  const dekKey = await crypto.subtle.importKey(
    "raw",
    dekBytes,
    { name: "AES-GCM" },
    false,
    ["encrypt"]
  );

  const cipherBuffer = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: fileIv },
    dekKey,
    plainBuffer
  );

  const ownerWrapKey = await deriveEcdhAesKey(ownerPrivateKey, ownerPublicKeyJson);
  const wrapIv = crypto.getRandomValues(new Uint8Array(12));
  const wrappedDekCipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: wrapIv },
    ownerWrapKey,
    dekBytes
  );
  dekBytes.fill(0);

  return {
    encryptedBlob: new Blob([cipherBuffer], { type: "application/octet-stream" }),
    ivB64: bytesToBase64(fileIv),
    ownerWrappedDek: JSON.stringify({
      iv: bytesToBase64(wrapIv),
      ct: bytesToBase64(wrappedDekCipher),
    }),
    plaintextSha256,
    plaintextSize: plainBuffer.byteLength,
  };
}

export async function wrapDekForRecipient(dekBytes, senderPrivateKey, recipientPublicKeyJson) {
  if (!recipientPublicKeyJson) {
    throw new Error("Recipient has not initialized an end-to-end encryption key yet.");
  }
  const wrapKey = await deriveEcdhAesKey(senderPrivateKey, recipientPublicKeyJson);
  const wrapIv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: wrapIv },
    wrapKey,
    dekBytes
  );
  return JSON.stringify({
    iv: bytesToBase64(wrapIv),
    ct: bytesToBase64(ct),
  });
}

export async function wrapDekForOwnerCopy(doc, { privateKey, userPublicKey, linkSecret = "" }) {
  if (!doc?.is_e2ee) return null;
  if (!privateKey || !userPublicKey) {
    throw new Error("Unlock your vault encryption key before saving an encrypted copy to your vault.");
  }
  const dekBytes = await unwrapDocumentDek(doc, {
    privateKey,
    userPublicKey,
    linkSecret,
  });
  try {
    return await wrapDekForRecipient(dekBytes, privateKey, userPublicKey);
  } finally {
    dekBytes.fill(0);
  }
}

const ACCESS_KEY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function normalizeAccessKey(rawKey) {
  const cleaned = String(rawKey || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  if (!cleaned) return "";
  return cleaned.startsWith("TVK") ? cleaned : `TVK${cleaned}`;
}

export function generateReadableAccessKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  let body = "";
  for (let i = 0; i < bytes.length; i += 1) {
    body += ACCESS_KEY_ALPHABET[bytes[i] & 31];
  }
  const groups = body.match(/.{1,4}/g) || [];
  return `TVK-${groups.join("-")}`;
}

async function deriveAesKeyFromAccessKey(accessKey) {
  const normalized = normalizeAccessKey(accessKey);
  if (normalized.length < 12) {
    throw new Error("Please enter a valid share access key.");
  }
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalized));
  return crypto.subtle.importKey(
    "raw",
    digest,
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"]
  );
}

export async function wrapDekWithAccessKey(dekBytes) {
  const accessKey = generateReadableAccessKey();
  const akKey = await deriveAesKeyFromAccessKey(accessKey);
  const wrapIv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: wrapIv },
    akKey,
    dekBytes
  );
  return {
    encryptedDekJson: JSON.stringify({
      v: 2,
      k: "ak",
      iv: bytesToBase64(wrapIv),
      ct: bytesToBase64(ct),
    }),
    accessKey,
  };
}

export function isAccessKeyProtectedDoc(doc) {
  if (!doc?.is_e2ee || !doc?.encrypted_dek) return false;
  try {
    const envelope = JSON.parse(doc.encrypted_dek);
    return envelope?.k === "ak" || !doc.key_sender_public_key;
  } catch {
    return false;
  }
}

export async function verifyDocumentAccessKey(doc, accessKey) {
  const dekBytes = await unwrapDocumentDek(doc, { linkSecret: accessKey });
  dekBytes.fill(0);
  return true;
}

export async function wrapDekForShareLink(dekBytes) {
  const linkSecret = crypto.getRandomValues(new Uint8Array(32));
  const linkKey = await crypto.subtle.importKey(
    "raw",
    linkSecret,
    { name: "AES-GCM" },
    false,
    ["encrypt"]
  );
  const wrapIv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: wrapIv },
    linkKey,
    dekBytes
  );
  const linkSecretB64Url = bytesToBase64Url(linkSecret);
  linkSecret.fill(0);
  return {
    encryptedDekJson: JSON.stringify({
      iv: bytesToBase64(wrapIv),
      ct: bytesToBase64(ct),
    }),
    linkSecretB64Url,
  };
}

export async function unwrapDocumentDek(doc, { privateKey, userPublicKey, linkSecret = "" }) {
  if (linkSecret) {
    if (!doc.encrypted_dek) {
      throw new Error("Encrypted share link metadata is missing.");
    }
    const envelope = JSON.parse(doc.encrypted_dek);
    if (envelope.k === "ak") {
      try {
        const akKey = await deriveAesKeyFromAccessKey(linkSecret);
        const dekBuf = await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: base64ToBytes(envelope.iv) },
          akKey,
          base64ToBytes(envelope.ct)
        );
        return new Uint8Array(dekBuf);
      } catch {
        throw new Error("Invalid share access key. Please check the key and try again.");
      }
    }
    const linkKeyBytes = base64UrlToBytes(linkSecret);
    const linkKey = await crypto.subtle.importKey(
      "raw",
      linkKeyBytes,
      { name: "AES-GCM" },
      false,
      ["decrypt"]
    );
    const dekBuf = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64ToBytes(envelope.iv) },
      linkKey,
      base64ToBytes(envelope.ct)
    );
    linkKeyBytes.fill(0);
    return new Uint8Array(dekBuf);
  }

  if (doc.encrypted_dek && isAccessKeyProtectedDoc(doc)) {
    throw new Error("Enter the share access key to decrypt this file.");
  }

  if (!privateKey) {
    throw new Error("Unlock your vault encryption key to decrypt this file.");
  }

  if (doc.encrypted_dek && doc.key_sender_public_key) {
    const envelope = JSON.parse(doc.encrypted_dek);
    const unwrapKey = await deriveEcdhAesKey(privateKey, doc.key_sender_public_key);
    const dekBuf = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64ToBytes(envelope.iv) },
      unwrapKey,
      base64ToBytes(envelope.ct)
    );
    return new Uint8Array(dekBuf);
  }

  if (doc.owner_wrapped_dek && userPublicKey) {
    const envelope = JSON.parse(doc.owner_wrapped_dek);
    const unwrapKey = await deriveEcdhAesKey(privateKey, userPublicKey);
    const dekBuf = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64ToBytes(envelope.iv) },
      unwrapKey,
      base64ToBytes(envelope.ct)
    );
    return new Uint8Array(dekBuf);
  }

  throw new Error("Unable to locate a decryption key for this document.");
}

export async function decryptFileBytes(cipherBuffer, ivB64, dekBytes, expectedSha256 = "") {
  const dekKey = await crypto.subtle.importKey(
    "raw",
    dekBytes,
    { name: "AES-GCM" },
    false,
    ["decrypt"]
  );
  const plainBuffer = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64ToBytes(ivB64) },
    dekKey,
    cipherBuffer
  );
  if (expectedSha256) {
    const actualSha = await sha256Hex(plainBuffer);
    if (actualSha !== expectedSha256.toLowerCase()) {
      throw new Error("Integrity verification failed: decrypted file checksum mismatch.");
    }
  }
  return plainBuffer;
}

const EXTENSION_MIME_FALLBACKS = {
  pdf: "application/pdf",
  json: "application/json",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  bmp: "image/bmp",
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  ogv: "video/ogg",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  flac: "audio/flac",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  doc: "application/msword",
  ppt: "application/vnd.ms-powerpoint",
  xls: "application/vnd.ms-excel",
  csv: "text/csv",
  tsv: "text/tab-separated-values",
  txt: "text/plain",
  md: "text/markdown",
};

export function resolveSafeViewerMime(mimeType, filename = "") {
  const lowered = (mimeType || "").split(";")[0].trim().toLowerCase();
  if (
    lowered === "text/html" ||
    lowered === "application/xhtml+xml" ||
    lowered === "image/svg+xml"
  ) {
    return "text/plain; charset=utf-8";
  }
  if (lowered === "application/pdf" || lowered === "application/x-pdf") {
    return "application/pdf";
  }
  if (lowered === "application/json") {
    return "application/json";
  }
  if (
    lowered.startsWith("image/") ||
    lowered.startsWith("text/") ||
    lowered.startsWith("video/") ||
    lowered.startsWith("audio/") ||
    lowered === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    lowered === "application/vnd.openxmlformats-officedocument.presentationml.presentation" ||
    lowered === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
    lowered === "application/msword" ||
    lowered === "application/vnd.ms-powerpoint" ||
    lowered === "application/vnd.ms-excel"
  ) {
    return lowered;
  }

  const ext = ((filename || "").split(".").pop() || "").toLowerCase();
  if (ext && EXTENSION_MIME_FALLBACKS[ext]) {
    return EXTENSION_MIME_FALLBACKS[ext];
  }
  return "application/octet-stream";
}

export function extractShareSecretFromHash(hashStr) {
  if (!hashStr) return "";
  const clean = hashStr.startsWith("#") ? hashStr.slice(1) : hashStr;
  const params = new URLSearchParams(clean);
  return (params.get("k") || "").trim();
}

/**
 * Fetch from a server /download endpoint (enforcing permissions and audit logs) and,
 * when doc.is_e2ee is true, decrypt locally with AES-256-GCM before saving.
 */
export async function downloadSecureDocument({
  doc,
  downloadUrl,
  privateKey,
  userPublicKey,
  linkSecret = "",
}) {
  const res = await fetch(downloadUrl, {
    credentials: "include",
    headers: authHeaders(),
  });
  if (!res.ok) {
    const payload = await res.json().catch(() => ({}));
    throw new Error(payload.error || `Download refused (${res.status})`);
  }
  emitLiveSync({ path: downloadUrl, method: "GET" });

  let outputBlob;
  if (doc.is_e2ee) {
    const cipherBuffer = await res.arrayBuffer();
    const dekBytes = await unwrapDocumentDek(doc, {
      privateKey,
      userPublicKey,
      linkSecret,
    });
    try {
      const plainBuffer = await decryptFileBytes(
        cipherBuffer,
        doc.encryption_iv,
        dekBytes,
        doc.plaintext_sha256 || ""
      );
      outputBlob = new Blob([plainBuffer], {
        type: doc.mime_type || "application/octet-stream",
      });
    } finally {
      dekBytes.fill(0);
    }
  } else {
    outputBlob = await res.blob();
  }

  const blobUrl = URL.createObjectURL(outputBlob);
  try {
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = doc.original_filename || doc.title || "document";
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  }
}

/**
 * Fallback client-side copy helper: downloads (and decrypts if E2EE) an owned file,
 * then builds a fresh FormData payload (with a new E2EE DEK if encrypted) for POST /api/documents.
 */
export async function cloneDocumentIntoFormData({
  doc,
  downloadUrl,
  targetFolderId = null,
  privateKey,
  userPublicKey,
}) {
  const res = await fetch(downloadUrl, {
    credentials: "include",
    headers: authHeaders(),
  });
  if (!res.ok) {
    const payload = await res.json().catch(() => ({}));
    const err = new Error(payload.error || `Copy failed (${res.status})`);
    err.status = res.status;
    throw err;
  }

  let plainBlob;
  if (doc.is_e2ee) {
    const cipherBuffer = await res.arrayBuffer();
    const dekBytes = await unwrapDocumentDek(doc, {
      privateKey,
      userPublicKey,
    });
    try {
      const plainBuffer = await decryptFileBytes(
        cipherBuffer,
        doc.encryption_iv,
        dekBytes,
        doc.plaintext_sha256 || ""
      );
      plainBlob = new Blob([plainBuffer], {
        type: doc.mime_type || "application/octet-stream",
      });
    } finally {
      dekBytes.fill(0);
    }
  } else {
    plainBlob = await res.blob();
  }

  const filename = doc.original_filename || doc.title || "document";
  const sameFolder = (doc.folder_id || null) === (targetFolderId || null);
  const copyTitle = (sameFolder ? `Copy of ${doc.title}` : doc.title).slice(0, 255);
  const formData = new FormData();

  if (doc.is_e2ee) {
    const plainFile = new File([plainBlob], filename, {
      type: doc.mime_type || "application/octet-stream",
    });
    const { encryptedBlob, ivB64, ownerWrappedDek, plaintextSha256 } =
      await encryptFileWithUniqueDek(plainFile, userPublicKey, privateKey);
    formData.append("file", encryptedBlob, "encrypted.bin");
    formData.append("original_filename", filename);
    formData.append("mime_type", doc.mime_type || "application/octet-stream");
    formData.append("is_e2ee", "true");
    formData.append("encryption_iv", ivB64);
    formData.append("owner_wrapped_dek", ownerWrappedDek);
    formData.append("plaintext_sha256", plaintextSha256);
  } else {
    formData.append("file", plainBlob, filename);
    formData.append("original_filename", filename);
    formData.append("mime_type", doc.mime_type || "application/octet-stream");
  }

  formData.append("title", copyTitle);
  if (targetFolderId) {
    formData.append("folder_id", targetFolderId);
  }
  return formData;
}
