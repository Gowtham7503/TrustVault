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
  const [sessionLinkKeys, setSessionLinkKeys] = useState({});
  const [showCreatedLinks, setShowCreatedLinks] = useState(false);

  // Email share state
  const [email, setEmail] = useState("");
  const [permission, setPermission] = useState("view");
  const [emailExpiresInHours, setEmailExpiresInHours] = useState("");
  const [emailMaxViews, setEmailMaxViews] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [checkingEmail, setCheckingEmail] = useState(false);
  const [verifiedRecipient, setVerifiedRecipient] = useState(null);
  const [showPastShares, setShowPastShares] = useState(false);

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [copiedId, setCopiedId] = useState("");

  const loadAll = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      if (!silent) setError("");
      try {
        const [linksRes, sharesRes] = await Promise.all([
          api.listShareLinks(doc.id),
          api.listShares(doc.id),
        ]);
        setLinks(linksRes.links || []);
        setShares(sharesRes.shares || []);
      } catch (err) {
        if (!silent) setError(err.message);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [doc.id]
  );

  useEffect(() => {
    loadAll(false);
    const sync = () => {
      if (!document.hidden) loadAll(true);
    };
    const timer = setInterval(sync, 3000);
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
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
      if (res?.link && accessKey) {
        setSessionLinkKeys((prev) => ({ ...prev, [res.link.id]: accessKey }));
      }
      setNotice("Share link created.");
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

  const handleVerifyEmail = async (emailToCheck = email) => {
    const normalized = emailToCheck.trim().toLowerCase();
    if (!normalized) {
      setVerifiedRecipient(null);
      return null;
    }
    setCheckingEmail(true);
    setError("");
    try {
      const target = await api.getUserPublicKey(normalized);
      setVerifiedRecipient(target);
      return target;
    } catch (err) {
      setVerifiedRecipient(null);
      setError(err.message || `No TrustVault account found for ${normalized}`);
      return null;
    } finally {
      setCheckingEmail(false);
    }
  };

  const handleGrant = async (e) => {
    e.preventDefault();
    setError("");
    setNotice("");
    setSubmitting(true);
    try {
      const target = await handleVerifyEmail(email);
      if (!target) {
        setSubmitting(false);
        return;
      }
      let extraPayload = {};
      if (doc.is_e2ee) {
        if (!target.public_key) {
          throw new Error(
            `${target.email} is in the database but has not initialized their vault key yet. Ask them to sign in once or use Share via Link above.`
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

      await api.shareDocument(doc.id, {
        email: target.email,
        permission,
        expires_in_hours: emailExpiresInHours ? Number(emailExpiresInHours) : undefined,
        max_views: emailMaxViews.trim() ? Number(emailMaxViews) : undefined,
        ...extraPayload,
      });
      setEmail("");
      setEmailExpiresInHours("");
      setEmailMaxViews("");
      setVerifiedRecipient(null);
      await loadAll();
      onUpdated?.();
      setNotice(`Shared directly with ${target.email} (notification sent to their profile; no key needed).`);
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
      await loadAll(true);
      onUpdated?.();
      setNotice(`Live access permission updated to ${nextPerm === "download" ? "Download" : "View Only"}.`);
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
            ) : (() => {
              const activeLinks = links.filter((lk) => lk.is_active);
              const inactiveLinks = links.filter((lk) => !lk.is_active);
              return (
                <>
                  {activeLinks.length === 0 ? (
                    <div className="alert alert-info" style={{ fontSize: "0.84rem" }}>
                      <span>No active share links for this file right now.</span>
                    </div>
                  ) : (
                    activeLinks.map((lk) => {
                      const fullUrl = buildLinkUrl(lk);
                      return (
                        <div className="share-row" key={lk.id}>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontWeight: 700, fontSize: "0.86rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {lk.label ? `${lk.label} — ` : ""}
                              <span style={{ fontWeight: 500, color: "#4b50ff" }}>{fullUrl}</span>
                            </div>
                            <div style={{ fontSize: "0.76rem", color: "#64748b", marginTop: 3, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                              <span className={`badge ${lk.permission === "download" ? "badge-download" : "badge-view"}`}>
                                {lk.permission === "download" ? "Link: Can Download" : "Link: View Only"}
                              </span>
                              {lk.expires_at && (
                                <span>
                                  Expires {new Date(lk.expires_at).toLocaleString()}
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
                            {sessionLinkKeys[lk.id] && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => copyText(`key-${lk.id}`, sessionLinkKeys[lk.id])}
                                title="Copy share access key"
                              >
                                {copiedId === `key-${lk.id}` ? <Check size={13} /> : <KeyRound size={13} />}
                                {copiedId === `key-${lk.id}` ? "Copied" : "Copy Key"}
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
                        </div>
                      );
                    })
                  )}

                  {inactiveLinks.length > 0 && (
                    <div style={{ marginTop: 14, borderTop: "1px dashed #cbd5e1", paddingTop: 10 }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setShowCreatedLinks((prev) => !prev)}
                      >
                        {showCreatedLinks
                          ? `Hide Your Created Links (${inactiveLinks.length})`
                          : `Your Created Links (${inactiveLinks.length} expired / inactive)`}
                      </button>

                      {showCreatedLinks && (
                        <div style={{ marginTop: 10 }}>
                          {inactiveLinks.map((lk) => {
                            const fullUrl = buildLinkUrl(lk);
                            return (
                              <div className="share-row" key={lk.id}>
                                <div style={{ flex: 1, minWidth: 0 }}>
                                  <div style={{ fontWeight: 700, fontSize: "0.84rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "#475569" }}>
                                    {lk.label ? `${lk.label} — ` : ""}
                                    <span>{fullUrl}</span>
                                  </div>
                                  <div style={{ fontSize: "0.75rem", color: "#64748b", marginTop: 3, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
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
                                    {lk.expires_at && (
                                      <span>
                                        {lk.is_expired ? "Expired" : "Expires"} {new Date(lk.expires_at).toLocaleString()}
                                      </span>
                                    )}
                                    {lk.max_views !== null && lk.max_views !== undefined ? (
                                      <span>{lk.view_count ?? 0}/{lk.max_views} views</span>
                                    ) : (
                                      <span>{lk.view_count ?? 0} views</span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </>
              );
            })()}
          </div>

          <div style={{ borderTop: "1px solid #e2e8f0", paddingTop: 20 }}>
            <h3 style={{ fontSize: "0.86rem", textTransform: "uppercase", color: "#64748b", margin: "0 0 6px" }}>
              Share Directly by Email (No Key Needed)
            </h3>
            <p style={{ margin: "0 0 10px", fontSize: "0.78rem", color: "#64748b" }}>
              Verifies the recipient exists in our database, sends directly to their account, and alerts their profile.
            </p>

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
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setVerifiedRecipient(null);
                  }}
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={checkingEmail || !email.trim()}
                  onClick={() => handleVerifyEmail(email)}
                >
                  {checkingEmail ? "Checking..." : "Check Email"}
                </button>
                <select
                  className="form-select"
                  style={{ width: 155 }}
                  value={permission}
                  onChange={(e) => setPermission(e.target.value)}
                >
                  <option value="view">View Only</option>
                  <option value="download">View &amp; Download</option>
                </select>
                <select
                  className="form-select"
                  style={{ width: 140 }}
                  aria-label="Email share expiration"
                  value={emailExpiresInHours}
                  onChange={(e) => setEmailExpiresInHours(e.target.value)}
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
                  aria-label="Email share maximum view count"
                  className="form-input"
                  style={{ width: 110 }}
                  value={emailMaxViews}
                  onChange={(e) => setEmailMaxViews(e.target.value)}
                />
                <button
                  type="submit"
                  className="btn btn-secondary"
                  disabled={submitting || checkingEmail}
                >
                  <UserPlus size={15} />
                  {submitting ? "Sending..." : "Send Share"}
                </button>
              </div>
              {verifiedRecipient && (
                <div style={{ marginTop: 8, fontSize: "0.78rem", color: "#059669", fontWeight: 600 }}>
                  Found account: {verifiedRecipient.full_name || verifiedRecipient.email} ({verifiedRecipient.email})
                </div>
              )}
            </form>

            {(() => {
              const activeShares = shares.filter((s) => s.is_active);
              const inactiveShares = shares.filter((s) => !s.is_active);
              const renderShareRow = (s) => (
                <div className="share-row" key={s.id}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: "0.9rem" }}>
                      {s.shared_with_name} ({s.shared_with_email})
                    </div>
                    <div style={{ fontSize: "0.76rem", color: "#64748b", marginTop: 3, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                      {s.is_active ? (
                        <span className={`badge ${s.permission === "download" ? "badge-download" : "badge-view"}`}>
                          {s.permission === "download" ? "Can Download" : "View Only"}
                        </span>
                      ) : (
                        <span className="badge badge-revoked">
                          <ShieldAlert size={12} />
                          {s.revoked_at
                            ? `Revoked ${new Date(s.revoked_at).toLocaleString()}`
                            : s.is_expired
                              ? "Expired"
                              : s.is_view_limit_reached
                                ? "View limit reached"
                                : "Inactive"}
                        </span>
                      )}
                      {s.expires_at && (
                        <span>
                          {s.is_expired ? "Expired" : "Expires"} {new Date(s.expires_at).toLocaleString()}
                        </span>
                      )}
                      {s.max_views !== null && s.max_views !== undefined ? (
                        <span>{s.view_count ?? 0}/{s.max_views} views</span>
                      ) : (
                        <span>{s.view_count ?? 0} views</span>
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
              );

              return (
                <>
                  {activeShares.length === 0 && inactiveShares.length > 0 && (
                    <div style={{ fontSize: "0.82rem", color: "#64748b", padding: "4px 0 8px" }}>
                      No active email shares right now.
                    </div>
                  )}
                  {activeShares.map(renderShareRow)}
                  {inactiveShares.length > 0 && (
                    <div style={{ marginTop: 10 }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setShowPastShares((v) => !v)}
                      >
                        {showPastShares
                          ? `Hide Past Email Shares (${inactiveShares.length})`
                          : `Past Email Shares (${inactiveShares.length} revoked / inactive)`}
                      </button>
                      {showPastShares && (
                        <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 8 }}>
                          {inactiveShares.map(renderShareRow)}
                        </div>
                      )}
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </div>
      </div>
    </div>
  );
}
