import React, { useCallback, useEffect, useState } from "react";
import { Check, Copy, KeyRound, Link2, Plus, ShieldAlert, UserPlus, X } from "lucide-react";
import { api } from "../api/client";
import { useAuth } from "../context/AuthContext";
import {
  unwrapDocumentDek,
  wrapDekForRecipient,
  wrapDekWithAccessKey,
} from "../utils/e2ee";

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
  const [useAccessKeyForEmail, setUseAccessKeyForEmail] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Transient share access key card state (memory-only, never stored in Web Storage)
  const [generatedAccessInfo, setGeneratedAccessInfo] = useState(null);
  const [sessionKeys, setSessionKeys] = useState({});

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

  const buildLinkUrl = (lk) => `${window.location.origin}/shared/${lk.link_token}`;

  const handleCopyLink = async (lk) => {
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
      let accessKey = "";
      if (doc.is_e2ee) {
        const dekBytes = await unwrapDocumentDek(doc, {
          privateKey,
          userPublicKey: user?.public_key,
        });
        try {
          const wrapped = await wrapDekWithAccessKey(dekBytes);
          encryptedDek = wrapped.encryptedDekJson;
          accessKey = wrapped.accessKey;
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
        const url = `${window.location.origin}/shared/${res.link.link_token}`;
        if (accessKey) {
          setSessionKeys((prev) => ({ ...prev, [res.link.id]: accessKey }));
          setGeneratedAccessInfo({
            id: res.link.id,
            title: res.link.label || "Share Link Access Key",
            url,
            accessKey,
          });
          await copyText(`key-${res.link.id}`, accessKey);
          setNotice("Share link and Access Key created. Share the link and key with your recipient.");
        } else {
          await copyText(res.link.id, url);
          setNotice("New share link created and copied to clipboard.");
        }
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
      let createdAccessKey = "";
      if (doc.is_e2ee) {
        const dekBytes = await unwrapDocumentDek(doc, {
          privateKey,
          userPublicKey: user?.public_key,
        });
        try {
          if (useAccessKeyForEmail) {
            const wrapped = await wrapDekWithAccessKey(dekBytes);
            extraPayload = { encrypted_dek: wrapped.encryptedDekJson };
            createdAccessKey = wrapped.accessKey;
          } else {
            const target = await api.getUserPublicKey(email);
            if (!target.public_key) {
              const wrapped = await wrapDekWithAccessKey(dekBytes);
              extraPayload = { encrypted_dek: wrapped.encryptedDekJson };
              createdAccessKey = wrapped.accessKey;
            } else {
              const wrappedForPeer = await wrapDekForRecipient(
                dekBytes,
                privateKey,
                target.public_key
              );
              extraPayload = {
                encrypted_dek: wrappedForPeer,
                key_sender_public_key: user?.public_key,
              };
            }
          }
        } finally {
          dekBytes.fill(0);
        }
      }

      const grantRes = await api.shareDocument(doc.id, { email, permission, ...extraPayload });
      const targetEmail = email;
      setEmail("");
      await loadAll();
      onUpdated?.();
      if (createdAccessKey && grantRes?.share) {
        const shareUrl = `${window.location.origin}/shared/${grantRes.share.share_token}`;
        setSessionKeys((prev) => ({ ...prev, [grantRes.share.id]: createdAccessKey }));
        setGeneratedAccessInfo({
          id: grantRes.share.id,
          title: `Share Access Key for ${targetEmail}`,
          url: shareUrl,
          accessKey: createdAccessKey,
        });
        setNotice(`Access granted to ${targetEmail} with a Share Access Key.`);
      } else {
        setNotice(`Access granted to ${targetEmail}.`);
      }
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

          {generatedAccessInfo && (
            <div
              style={{
                marginBottom: 18,
                padding: "14px 16px",
                borderRadius: 12,
                border: "1px solid #c7d2fe",
                background: "#eef2ff",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 700, color: "#1e1b4b", fontSize: "0.9rem" }}>
                <KeyRound size={15} />
                <span>{generatedAccessInfo.title}</span>
              </div>
              <p style={{ margin: "4px 0 10px", fontSize: "0.78rem", color: "#4338ca" }}>
                Send this key to the recipient. Typing it opens the file directly without asking for their account password.
              </p>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  padding: "8px 10px",
                  borderRadius: 8,
                  background: "#ffffff",
                  border: "1px solid #cbd5e1",
                  flexWrap: "wrap",
                }}
              >
                <code style={{ fontFamily: "var(--font-mono)", fontWeight: 700, fontSize: "0.86rem", color: "#0f172a" }}>
                  {generatedAccessInfo.accessKey}
                </code>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => copyText(`ak-${generatedAccessInfo.id}`, generatedAccessInfo.accessKey)}
                  >
                    {copiedId === `ak-${generatedAccessInfo.id}` ? <Check size={13} /> : <Copy size={13} />}
                    {copiedId === `ak-${generatedAccessInfo.id}` ? "Copied Key" : "Copy Key"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      copyText(
                        `both-${generatedAccessInfo.id}`,
                        `Link: ${generatedAccessInfo.url}\nAccess Key: ${generatedAccessInfo.accessKey}`
                      )
                    }
                  >
                    {copiedId === `both-${generatedAccessInfo.id}` ? <Check size={13} /> : <Copy size={13} />}
                    {copiedId === `both-${generatedAccessInfo.id}` ? "Copied" : "Copy Link + Key"}
                  </button>
                </div>
              </div>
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
                        {sessionKeys[lk.id] && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => copyText(`ak-${lk.id}`, sessionKeys[lk.id])}
                            title="Copy Share Access Key"
                          >
                            {copiedId === `ak-${lk.id}` ? <Check size={13} /> : <KeyRound size={13} />}
                            {copiedId === `ak-${lk.id}` ? "Key Copied" : "Copy Key"}
                          </button>
                        )}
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
              {doc.is_e2ee && (
                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                    marginTop: 10,
                    fontSize: "0.8rem",
                    color: "#475569",
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={useAccessKeyForEmail}
                    onChange={(e) => setUseAccessKeyForEmail(e.target.checked)}
                  />
                  <span>Create a Share Access Key so the recipient opens with the key instead of their account password</span>
                </label>
              )}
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
