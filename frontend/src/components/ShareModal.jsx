import React, { useCallback, useEffect, useState } from "react";
import { Check, Copy, Link2, Plus, ShieldAlert, UserPlus, X } from "lucide-react";
import { api } from "../api/client";
import { useAuth } from "../context/AuthContext";
import {
  unwrapDocumentDek,
  wrapDekForRecipient,
  wrapDekForShareLink,
} from "../utils/e2ee";

function getStoredLinkSecret(_linkId) {
  return "";
}

function storeLinkSecret(_linkId, _secret) {
  // Intentionally do not persist link secrets in Web Storage.
}

export default function ShareModal({ doc, onClose, onUpdated }) {
  const { user, privateKey } = useAuth();
  const [links, setLinks] = useState([]);
  const [shares, setShares] = useState([]);
  const [loading, setLoading] = useState(true);

  // Create link state
  const [linkPermission, setLinkPermission] = useState("view");
  const [linkLabel, setLinkLabel] = useState("");
  const [expiresInHours, setExpiresInHours] = useState("");
  const [maxViews, setMaxViews] = useState("");
  const [creatingLink, setCreatingLink] = useState(false);

  // Email share state
  const [email, setEmail] = useState("");
  const [permission, setPermission] = useState("view");
  const [submitting, setSubmitting] = useState(false);

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [copiedId, setCopiedId] = useState("");

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [linksRes, sharesRes] = await Promise.all([
        api.listShareLinks(doc.id),
        api.listShares(doc.id),
      ]);
      setLinks(linksRes.links || []);
      setShares(sharesRes.shares || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [doc.id]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const copyText = async (id, url) => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Clipboard API may be unavailable in non-HTTPS contexts
    }
    setCopiedId(id);
    setTimeout(() => setCopiedId(""), 2200);
    return url;
  };

  const buildLinkUrl = (lk) => {
    const base = `${window.location.origin}/shared/${lk.link_token}`;
    if (!doc.is_e2ee) return base;
    const sec = getStoredLinkSecret(lk.id);
    return sec ? `${base}#k=${sec}` : base;
  };

  const handleCopyLink = async (lk) => {
    const sec = getStoredLinkSecret(lk.id);
    if (doc.is_e2ee && !sec) {
      setError(
        "This zero-knowledge link secret is not cached in this browser tab. Create a new link above to copy a fresh URL with its decryption key."
      );
      return;
    }
    setError("");
    await copyText(lk.id, buildLinkUrl(lk));
  };

  const handleCreateLink = async (e) => {
    e.preventDefault();
    setError("");
    setNotice("");
    setCreatingLink(true);
    try {
      let encryptedDek;
      let linkSecretB64Url = "";
      if (doc.is_e2ee) {
        const dekBytes = await unwrapDocumentDek(doc, {
          privateKey,
          userPublicKey: user?.public_key,
        });
        try {
          const wrapped = await wrapDekForShareLink(dekBytes);
          encryptedDek = wrapped.encryptedDekJson;
          linkSecretB64Url = wrapped.linkSecretB64Url;
        } finally {
          dekBytes.fill(0);
        }
      }

      const res = await api.createShareLink(doc.id, {
        permission: linkPermission,
        label: linkLabel.trim(),
        encrypted_dek: encryptedDek,
        expires_in_hours: expiresInHours ? Number(expiresInHours) : undefined,
        max_views: maxViews.trim() ? Number(maxViews) : undefined,
      });
      setLinkLabel("");
      setExpiresInHours("");
      setMaxViews("");
      await loadAll();
      onUpdated?.();
      if (res?.link) {
        if (linkSecretB64Url) {
          storeLinkSecret(res.link.id, linkSecretB64Url);
        }
        const url = linkSecretB64Url
          ? `${window.location.origin}/shared/${res.link.link_token}#k=${linkSecretB64Url}`
          : `${window.location.origin}/shared/${res.link.link_token}`;
        await copyText(res.link.id, url);
        setNotice("New encrypted file share link created and copied to clipboard.");
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setCreatingLink(false);
    }
  };

  const handleChangeLinkPerm = async (linkId, nextPerm) => {
    setError("");
    setNotice("");
    try {
      await api.updateShareLink(doc.id, linkId, { permission: nextPerm });
      await loadAll();
      onUpdated?.();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleRevokeLink = async (linkId) => {
    setError("");
    setNotice("");
    try {
      await api.revokeShareLink(doc.id, linkId);
      await loadAll();
      onUpdated?.();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleGrant = async (e) => {
    e.preventDefault();
    setError("");
    setNotice("");
    setSubmitting(true);
    try {
      let extraPayload = {};
      if (doc.is_e2ee) {
        const target = await api.getUserPublicKey(email);
        if (!target.public_key) {
          throw new Error(
            `${target.email} has not signed in to initialize their encryption key yet. Use Share via Link above instead.`
          );
        }
        const dekBytes = await unwrapDocumentDek(doc, {
          privateKey,
          userPublicKey: user?.public_key,
        });
        try {
          const wrappedForPeer = await wrapDekForRecipient(
            dekBytes,
            privateKey,
            target.public_key
          );
          extraPayload = {
            encrypted_dek: wrappedForPeer,
            key_sender_public_key: user?.public_key,
          };
        } finally {
          dekBytes.fill(0);
        }
      }

      await api.shareDocument(doc.id, { email, permission, ...extraPayload });
      setEmail("");
      await loadAll();
      onUpdated?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleChangePerm = async (targetEmail, nextPerm) => {
    setError("");
    try {
      await api.shareDocument(doc.id, { email: targetEmail, permission: nextPerm });
      await loadAll();
      onUpdated?.();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleRevoke = async (shareId) => {
    setError("");
    try {
      await api.revokeShare(doc.id, shareId);
      await loadAll();
      onUpdated?.();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-panel" style={{ maxWidth: 640 }}>
        <div className="modal-header">
          <div>
            <h2 className="modal-title">Share &amp; Link Access — {doc.title}</h2>
            <div style={{ fontSize: "0.78rem", color: "#64748b", marginTop: 2 }}>
              Only users with an active share link or explicit permission can open this file.
            </div>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          {error && (
            <div className="alert alert-error" style={{ marginBottom: 14 }}>
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="alert alert-success" style={{ marginBottom: 14 }}>
              <span>{notice}</span>
            </div>
          )}

          {/* Section 1: Create Share Link */}
          <div style={{ marginBottom: 24 }}>
            <h3 style={{ fontSize: "0.86rem", textTransform: "uppercase", color: "#64748b", margin: "0 0 10px", display: "flex", alignItems: "center", gap: 6 }}>
              <Link2 size={14} />
              Share via Link (Only holders of this link can access)
            </h3>

            <form onSubmit={handleCreateLink} style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
              <input
                type="text"
                placeholder="Optional label (e.g. Review copy)"
                className="form-input"
                style={{ flex: "1 1 180px" }}
                value={linkLabel}
                onChange={(e) => setLinkLabel(e.target.value)}
              />
              <select
                className="form-select"
                style={{ width: 155 }}
                value={linkPermission}
                onChange={(e) => setLinkPermission(e.target.value)}
              >
                <option value="view">View Only</option>
                <option value="download">View &amp; Download</option>
              </select>
              <select
                className="form-select"
                style={{ width: 140 }}
                aria-label="Link expiration"
                value={expiresInHours}
                onChange={(e) => setExpiresInHours(e.target.value)}
              >
                <option value="">No expiry</option>
                <option value="1">Expires in 1h</option>
                <option value="24">Expires in 24h</option>
                <option value="168">Expires in 7d</option>
                <option value="720">Expires in 30d</option>
              </select>
              <input
                type="number"
                min="1"
                step="1"
                placeholder="Max views"
                aria-label="Maximum view count"
                className="form-input"
                style={{ width: 110 }}
                value={maxViews}
                onChange={(e) => setMaxViews(e.target.value)}
              />
              <button type="submit" className="btn btn-primary" disabled={creatingLink}>
                <Plus size={15} />
                {creatingLink ? "Creating..." : "Create Link"}
              </button>
            </form>

            {loading ? (
              <p style={{ color: "#64748b", fontSize: "0.86rem" }}>Loading links...</p>
            ) : links.length === 0 ? (
              <div className="alert alert-info" style={{ fontSize: "0.84rem" }}>
                <span>No share links created yet for this file.</span>
              </div>
            ) : (
              links.map((lk) => {
                const fullUrl = buildLinkUrl(lk);
                return (
                  <div className="share-row" key={lk.id}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: "0.86rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {lk.label ? `${lk.label} — ` : ""}
                        <span style={{ fontWeight: 500, color: "#4b50ff" }}>{fullUrl}</span>
                      </div>
                      <div style={{ fontSize: "0.76rem", color: "#64748b", marginTop: 3, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        {lk.is_active ? (
                          <span className={`badge ${lk.permission === "download" ? "badge-download" : "badge-view"}`}>
                            {lk.permission === "download" ? "Link: Can Download" : "Link: View Only"}
                          </span>
                        ) : (
                          <span className="badge badge-revoked">
                            <ShieldAlert size={12} />
                            {lk.revoked_at
                              ? `Revoked ${new Date(lk.revoked_at).toLocaleString()}`
                              : lk.is_expired
                                ? "Expired"
                                : lk.is_view_limit_reached
                                  ? "View limit reached"
                                  : "Inactive"}
                          </span>
                        )}
                        {lk.expires_at && (
                          <span>
                            {lk.is_expired ? "Expired" : "Expires"} {new Date(lk.expires_at).toLocaleString()}
                          </span>
                        )}
                        {lk.max_views !== null && lk.max_views !== undefined ? (
                          <span>
                            {lk.view_count ?? 0}/{lk.max_views} views
                          </span>
                        ) : (
                          <span>{lk.view_count ?? 0} views</span>
                        )}
                      </div>
                    </div>

                    {lk.is_active && (
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <select
                          className="form-select"
                          style={{ width: 122, padding: "6px 10px", fontSize: "0.78rem" }}
                          value={lk.permission}
                          onChange={(e) => handleChangeLinkPerm(lk.id, e.target.value)}
                        >
                          <option value="view">View Only</option>
                          <option value="download">Download</option>
                        </select>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleCopyLink(lk)}
                          title="Copy file share link"
                        >
                          {copiedId === lk.id ? <Check size={13} /> : <Copy size={13} />}
                          {copiedId === lk.id ? "Copied" : "Copy Link"}
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => handleRevokeLink(lk.id)}
                        >
                          Revoke
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div style={{ borderTop: "1px solid #e2e8f0", paddingTop: 20 }}>
            <h3 style={{ fontSize: "0.86rem", textTransform: "uppercase", color: "#64748b", margin: "0 0 10px" }}>
              Share Directly by Email
            </h3>

            <form onSubmit={handleGrant} style={{ marginBottom: 16 }}>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <input
                  id="share-email"
                  type="email"
                  required
                  placeholder="colleague@company.com"
                  className="form-input"
                  style={{ flex: "1 1 200px" }}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
                <select
                  className="form-select"
                  style={{ width: 155 }}
                  value={permission}
                  onChange={(e) => setPermission(e.target.value)}
                >
                  <option value="view">View Only</option>
                  <option value="download">View &amp; Download</option>
                </select>
                <button
                  type="submit"
                  className="btn btn-secondary"
                  disabled={submitting}
                >
                  <UserPlus size={15} />
                  {submitting ? "Sharing..." : "Share"}
                </button>
              </div>
            </form>

            {shares.map((s) => (
              <div className="share-row" key={s.id}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: "0.9rem" }}>
                    {s.shared_with_name} ({s.shared_with_email})
                  </div>
                  <div style={{ fontSize: "0.76rem", color: "#64748b", marginTop: 3 }}>
                    {s.is_active ? (
                      <span className={`badge ${s.permission === "download" ? "badge-download" : "badge-view"}`}>
                        {s.permission === "download" ? "Can Download" : "View Only"}
                      </span>
                    ) : (
                      <span className="badge badge-revoked">
                        <ShieldAlert size={12} />
                        Revoked {new Date(s.revoked_at).toLocaleString()}
                      </span>
                    )}
                  </div>
                </div>

                {s.is_active && (
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <select
                      className="form-select"
                      style={{ width: 122, padding: "6px 10px", fontSize: "0.78rem" }}
                      value={s.permission}
                      onChange={(e) => handleChangePerm(s.shared_with_email, e.target.value)}
                    >
                      <option value="view">View Only</option>
                      <option value="download">Download</option>
                    </select>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => copyText(s.id, `${window.location.origin}/shared/${s.share_token}`)}
                      title="Copy authenticated share link"
                    >
                      {copiedId === s.id ? <Check size={13} /> : <Copy size={13} />}
                      {copiedId === s.id ? "Copied" : "Link"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => handleRevoke(s.id)}
                    >
                      Revoke Now
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
