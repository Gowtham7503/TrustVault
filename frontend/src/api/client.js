import { emitLiveSync } from "../utils/liveSync";

const RAW_API_BASE = (
  import.meta.env.VITE_API_BASE ||
  import.meta.env.VITE_API_BASE_URL ||
  ""
)
  .trim()
  .replace(/\/+$/, "")
  .replace(/\/api$/i, "");

// Keep local dev API traffic same-origin via Vite's /api proxy so SameSite=Lax cookies
// are never blocked between localhost:5173 and 127.0.0.1:5000.
const isLocalBackend = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(RAW_API_BASE);
const API_BASE = import.meta.env.DEV && isLocalBackend ? "" : RAW_API_BASE;
const SESSION_TOKEN_KEY = "tv_session_token";

export function getSessionToken() {
  try {
    return sessionStorage.getItem(SESSION_TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

export function setSessionToken(token) {
  try {
    if (token) {
      sessionStorage.setItem(SESSION_TOKEN_KEY, token);
    } else {
      sessionStorage.removeItem(SESSION_TOKEN_KEY);
    }
  } catch {
    // Ignore restricted sessionStorage contexts
  }
}

export function clearSessionToken() {
  setSessionToken("");
}

export function authHeaders(extra = {}) {
  const token = getSessionToken();
  return token ? { Authorization: `Bearer ${token}`, ...extra } : { ...extra };
}

export function apiUrl(path) {
  return `${API_BASE}${path}`;
}

export async function apiRequest(path, options = {}) {
  const { body, headers = {}, ...rest } = options;
  const isFormData = body instanceof FormData;

  const baseHeaders = isFormData
    ? { ...headers }
    : { "Content-Type": "application/json", ...headers };
  const finalHeaders = authHeaders(baseHeaders);

  const response = await fetch(apiUrl(path), {
    credentials: "include",
    headers: finalHeaders,
    body: isFormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
    ...rest,
  });

  const contentType = response.headers.get("content-type") || "";
  const data = contentType.includes("application/json")
    ? await response.json()
    : null;

  if (!response.ok) {
    const err = new Error(data?.error || `Request failed (${response.status})`);
    err.status = response.status;
    err.data = data;
    throw err;
  }

  const method = (rest.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    emitLiveSync({ path, method });
  }

  return data;
}

export const api = {
  session: () => apiRequest("/api/auth/session"),
  me: () => apiRequest("/api/auth/me"),
  login: (payload) => apiRequest("/api/auth/login", { method: "POST", body: payload }),
  register: (payload) => apiRequest("/api/auth/register", { method: "POST", body: payload }),
  logout: () => apiRequest("/api/auth/logout", { method: "POST" }),
  changePassword: (payload) =>
    apiRequest("/api/auth/change-password", { method: "POST", body: payload }),
  listSessions: () => apiRequest("/api/auth/sessions"),
  revokeSession: (sessionId) =>
    apiRequest(`/api/auth/sessions/${sessionId}`, { method: "DELETE" }),
  revokeOtherSessions: () =>
    apiRequest("/api/auth/sessions/revoke-others", { method: "POST" }),
  saveE2eeKeys: (payload) => apiRequest("/api/auth/keys", { method: "PUT", body: payload }),
  getUserPublicKey: (email) =>
    apiRequest(`/api/auth/public-key?email=${encodeURIComponent(email)}`),
  uploadAvatar: (formData) =>
    apiRequest("/api/auth/avatar", { method: "POST", body: formData }),
  removeAvatar: () => apiRequest("/api/auth/avatar", { method: "DELETE" }),

  listDocuments: () => apiRequest("/api/documents"),
  uploadDocument: (formData) =>
    apiRequest("/api/documents", { method: "POST", body: formData }),
  getDocument: (id) => apiRequest(`/api/documents/${id}`),
  updateDocument: (id, payload) =>
    apiRequest(`/api/documents/${id}`, { method: "PATCH", body: payload }),
  copyDocument: (id, payload = {}) =>
    apiRequest(`/api/documents/${id}/copy`, { method: "POST", body: payload }),
  deleteDocument: (id) =>
    apiRequest(`/api/documents/${id}`, { method: "DELETE" }),
  listTrash: () => apiRequest("/api/documents/trash"),
  trashDocument: (id) =>
    apiRequest(`/api/documents/${id}/trash`, { method: "POST" }),
  restoreDocument: (id) =>
    apiRequest(`/api/documents/${id}/restore`, { method: "POST" }),
  emptyTrash: () =>
    apiRequest("/api/documents/trash", { method: "DELETE" }),

  browseFolder: (folderId = null) => {
    const qs = folderId ? `?folder_id=${encodeURIComponent(folderId)}` : "";
    return apiRequest(`/api/folders/browse${qs}`);
  },
  browseVaultPath: (folderPath = "") => {
    const clean = (folderPath || "").replace(/^\/+|\/+$/g, "");
    if (!clean) return apiRequest("/api/folders/vault");
    const encoded = clean
      .split("/")
      .filter(Boolean)
      .map((seg) => encodeURIComponent(decodeURIComponent(seg)))
      .join("/");
    return apiRequest(`/api/folders/vault/${encoded}`);
  },
  createFolder: (payload) =>
    apiRequest("/api/folders", { method: "POST", body: payload }),
  renameFolder: (folderId, payload) =>
    apiRequest(`/api/folders/${folderId}`, { method: "PATCH", body: payload }),
  deleteFolder: (folderId) =>
    apiRequest(`/api/folders/${folderId}`, { method: "DELETE" }),

  listShares: (docId) => apiRequest(`/api/documents/${docId}/shares`),
  shareDocument: (docId, payload) =>
    apiRequest(`/api/documents/${docId}/shares`, { method: "POST", body: payload }),
  updateShare: (docId, shareId, payload) =>
    apiRequest(`/api/documents/${docId}/shares/${shareId}`, { method: "PATCH", body: payload }),
  revokeShare: (docId, shareId) =>
    apiRequest(`/api/documents/${docId}/shares/${shareId}`, { method: "DELETE" }),

  getDocumentAccessStatus: (docId) =>
    apiRequest(`/api/documents/${docId}/access-status`),
  getShareTokenAccessStatus: (token) =>
    apiRequest(`/api/shares/${token}/access-status`),

  listShareLinks: (docId) => apiRequest(`/api/documents/${docId}/links`),
  createShareLink: (docId, payload) =>
    apiRequest(`/api/documents/${docId}/links`, { method: "POST", body: payload }),
  updateShareLink: (docId, linkId, payload) =>
    apiRequest(`/api/documents/${docId}/links/${linkId}`, { method: "PATCH", body: payload }),
  revokeShareLink: (docId, linkId) =>
    apiRequest(`/api/documents/${docId}/links/${linkId}`, { method: "DELETE" }),

  resolveShareToken: (token) => apiRequest(`/api/shares/${token}`),
  saveDocumentToVault: (docId, payload = {}) =>
    apiRequest(`/api/documents/${docId}/save-to-vault`, { method: "POST", body: payload }),
  saveShareTokenToVault: (token, payload = {}) =>
    apiRequest(`/api/shares/${token}/save-to-vault`, { method: "POST", body: payload }),
  removeVaultShortcut: (shortcutId) =>
    apiRequest(`/api/vault-shortcuts/${shortcutId}`, { method: "DELETE" }),

  listNotifications: () => apiRequest("/api/notifications"),
  markNotificationRead: (notifId) =>
    apiRequest(`/api/notifications/${notifId}/read`, { method: "POST" }),
  markAllNotificationsRead: () =>
    apiRequest("/api/notifications/read-all", { method: "POST" }),
  clearNotifications: () =>
    apiRequest("/api/notifications", { method: "DELETE" }),

  listAuditLogs: (params = {}) => {
    const qs = new URLSearchParams();
    if (params.action && params.action !== "ALL") qs.set("action", params.action);
    if (params.document_id) qs.set("document_id", params.document_id);
    if (params.q) qs.set("q", params.q);
    if (params.before_sequence) qs.set("before_sequence", params.before_sequence);
    if (params.limit) qs.set("limit", params.limit);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiRequest(`/api/audit-logs${suffix}`);
  },
  getDocumentAudit: (docId) => apiRequest(`/api/documents/${docId}/audit`),
  verifyAuditChain: () => apiRequest("/api/audit-logs/verify"),

  lanHeartbeat: (payload) =>
    apiRequest("/api/lan/peers/heartbeat", { method: "POST", body: payload }),
  lanOffline: (peerId) =>
    apiRequest(`/api/lan/peers/${peerId}/offline`, { method: "POST" }),
  lanPairByCode: (payload) =>
    apiRequest("/api/lan/pair", { method: "POST", body: payload }),
  lanSendSignal: (payload) =>
    apiRequest("/api/lan/signals", { method: "POST", body: payload }),
  lanPollSignals: (peerId) =>
    apiRequest(`/api/lan/signals?peer_id=${encodeURIComponent(peerId)}`),
  lanUploadRelayChunk: (formData) =>
    apiRequest("/api/lan/relay/chunks", { method: "POST", body: formData }),
};
