import React, { useCallback, useEffect, useState } from "react";
import { Check, Clock, Copy, KeyRound, Link2, Plus, ShieldAlert, UserPlus, X } from "lucide-react";
import { api } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { truncateDisplayName } from "../utils/formatters";
import { subscribeLivePolling } from "../utils/liveSync";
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

  // Email share state
  const [email, setEmail] = useState("");
  const [permission, setPermission] = useState("view");
  const [emailExpiresInHours, setEmailExpiresInHours] = useState("");
  const [emailMaxViews, setEmailMaxViews] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [checkingEmail, setCheckingEmail] = useState(false);
  const [verifiedRecipient, setVerifiedRecipient] = useState(null);
  const [historyModal, setHistoryModal] = useState(null); // "expired_links" | "created_links" | "past_shares" | null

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
    return subscribeLivePolling(() => loadAll(true), { intervalMs: 1200 });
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

  const handleUpdateLink = async (linkId, patch, summary = "Live link settings updated.") => {
    setError("");
    setNotice("");
    try {
      const res = await api.updateShareLink(doc.id, linkId, patch);
      if (res?.link) {
        setLinks((prev) => prev.map((lk) => (lk.id === linkId ? res.link : lk)));
      }
      onUpdated?.();
      setNotice(summary);
      loadAll(true);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleRevokeLink = async (linkId) => {
    setError("");
    setNotice("");
    try {
      const res = await api.revokeShareLink(doc.id, linkId);
      if (res?.link) {
        setLinks((prev) => prev.map((lk) => (lk.id === linkId ? res.link : lk)));
      } else {
        await loadAll(true);
      }
      onUpdated?.();
      setNotice("Share link revoked live.");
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

  const handleUpdateShare = async (shareId, patch, summary = "Live access settings updated.") => {
    setError("");
    setNotice("");
    try {
      const res = await api.updateShare(doc.id, shareId, patch);
      if (res?.share) {
        setShares((prev) => prev.map((s) => (s.id === shareId ? res.share : s)));
      }
      onUpdated?.();
      setNotice(summary);
      loadAll(true);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleRevoke = async (shareId) => {
    setError("");
    setNotice("");
    try {
      const res = await api.revokeShare(doc.id, shareId);
      if (res?.share) {
        setShares((prev) => prev.map((s) => (s.id === shareId ? res.share : s)));
      } else {
        await loadAll(true);
      }
      onUpdated?.();
      setNotice("Email share access revoked live.");
    } catch (err) {
      setError(err.message);
    }
  };

  const activeLinks = links.filter((lk) => lk.is_active);
  const inactiveLinks = links.filter((lk) => !lk.is_active);
  const activeShares = shares.filter((s) => s.is_active);
  const inactiveShares = shares.filter((s) => !s.is_active);

  const renderStatusBadge = (item, activeLabel) => {
    if (item.is_active) {
      return (
        <span className={`badge ${item.permission === "download" ? "badge-download" : "badge-view"}`}>
          {activeLabel}
        </span>
      );
    }
    return (
      <span className="badge badge-revoked">
        <ShieldAlert size={12} />
        {item.revoked_at
          ? `Revoked ${new Date(item.revoked_at).toLocaleString()}`
          : item.is_expired
            ? "Expired"
            : item.is_view_limit_reached
              ? "View limit reached"
              : "Inactive"}
      </span>
    );
  };

  const renderLinkRow = (lk, { compactActions = false } = {}) => {
    const fullUrl = buildLinkUrl(lk);
    return (
      <div className="share-row" key={lk.id}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: "0.86rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: lk.is_active ? "#0f172a" : "#475569" }}>
            {lk.label ? `${lk.label} — ` : ""}
            <span style={{ fontWeight: 500, color: lk.is_active ? "#4b50ff" : "#475569" }}>{fullUrl}</span>
          </div>
          <div style={{ fontSize: "0.76rem", color: "#64748b", marginTop: 3, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            {renderStatusBadge(lk, lk.permission === "download" ? "Link: Can Download" : "Link: View Only")}
            {lk.created_at && (
              <span>Created {new Date(lk.created_at).toLocaleString()}</span>
            )}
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

        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          {lk.is_active && !compactActions && (
            <>
              <select
                className="form-select"
                style={{ width: 118, padding: "6px 10px", fontSize: "0.78rem" }}
                aria-label="Live link permission"
                value={lk.permission}
                onChange={(e) =>
                  handleUpdateLink(
                    lk.id,
                    { permission: e.target.value },
                    `Live link permission changed to ${e.target.value === "download" ? "Download" : "View Only"}.`
                  )
                }
              >
                <option value="view">View Only</option>
                <option value="download">Download</option>
              </select>
              <select
                className="form-select"
                style={{ width: 118, padding: "6px 8px", fontSize: "0.76rem" }}
                aria-label="Update link expiry live"
                value=""
                onChange={(e) => {
                  const val = e.target.value;
                  if (!val) return;
                  handleUpdateLink(
                    lk.id,
                    { expires_in_hours: val === "clear" ? null : Number(val) },
                    val === "clear" ? "Link expiry cleared live." : `Link expiry updated to ${val}h from now.`
                  );
                }}
              >
                <option value="">Set Expiry…</option>
                <option value="clear">No expiry</option>
                <option value="1">1h from now</option>
                <option value="24">24h from now</option>
                <option value="168">7d from now</option>
                <option value="720">30d from now</option>
              </select>
              <select
                className="form-select"
                style={{ width: 114, padding: "6px 8px", fontSize: "0.76rem" }}
                aria-label="Update link max views live"
                value={lk.max_views ?? ""}
                onChange={(e) => {
                  const val = e.target.value;
                  handleUpdateLink(
                    lk.id,
                    { max_views: val === "" ? null : Number(val) },
                    val === "" ? "Link view limit removed live." : `Link max views set to ${val}.`
                  );
                }}
              >
                <option value="">Unlimited views</option>
                <option value="1">1 view (once)</option>
                <option value="3">3 views</option>
                <option value="5">5 views</option>
                <option value="10">10 views</option>
                <option value="25">25 views</option>
              </select>
            </>
          )}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => handleCopyLink(lk)}
            title="Copy file share link"
          >
            {copiedId === lk.id ? <Check size={13} /> : <Copy size={13} />}
            {copiedId === lk.id ? "Copied" : "Copy Link"}
          </button>
          {lk.is_active && sessionLinkKeys[lk.id] && !compactActions && (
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
          {lk.is_active && !compactActions && (
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => handleRevokeLink(lk.id)}
            >
              Revoke
            </button>
          )}
        </div>
      </div>
    );
  };

  const renderShareRow = (s) => (
    <div className="share-row" key={s.id}>
      <div>
        <div style={{ fontWeight: 700, fontSize: "0.9rem" }}>
          {s.shared_with_name} ({s.shared_with_email})
        </div>
        <div style={{ fontSize: "0.76rem", color: "#64748b", marginTop: 3, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          {renderStatusBadge(s, s.permission === "download" ? "Can Download" : "View Only")}
          {s.created_at && (
            <span>Shared {new Date(s.created_at).toLocaleString()}</span>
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
            style={{ width: 118, padding: "6px 10px", fontSize: "0.78rem" }}
            aria-label="Live share permission"
            value={s.permission}
            onChange={(e) =>
              handleUpdateShare(
                s.id,
                { permission: e.target.value },
                `Live access changed to ${e.target.value === "download" ? "Download" : "View Only"}.`
              )
            }
          >
            <option value="view">View Only</option>
            <option value="download">Download</option>
          </select>
          <select
            className="form-select"
            style={{ width: 118, padding: "6px 8px", fontSize: "0.76rem" }}
            aria-label="Update email share expiry live"
            value=""
            onChange={(e) => {
              const val = e.target.value;
              if (!val) return;
              handleUpdateShare(
                s.id,
                { expires_in_hours: val === "clear" ? null : Number(val) },
                val === "clear" ? "Email share expiry cleared live." : `Email share expiry updated to ${val}h from now.`
              );
            }}
          >
            <option value="">Set Expiry…</option>
            <option value="clear">No expiry</option>
            <option value="1">1h from now</option>
            <option value="24">24h from now</option>
            <option value="168">7d from now</option>
            <option value="720">30d from now</option>
          </select>
          <select
            className="form-select"
            style={{ width: 114, padding: "6px 8px", fontSize: "0.76rem" }}
            aria-label="Update email share max views live"
            value={s.max_views ?? ""}
            onChange={(e) => {
              const val = e.target.value;
              handleUpdateShare(
                s.id,
                { max_views: val === "" ? null : Number(val) },
                val === "" ? "Email share view limit removed live." : `Email share max views set to ${val}.`
              );
            }}
          >
            <option value="">Unlimited views</option>
            <option value="1">1 view (once)</option>
            <option value="3">3 views</option>
            <option value="5">5 views</option>
            <option value="10">10 views</option>
            <option value="25">25 views</option>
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

  const shortDocTitle = truncateDisplayName(doc.title, 30);

  const historyTabs = [
    {
      id: "expired_links",
      label: `Expired Links (${inactiveLinks.length})`,
      title: `Expired & Inactive Links — ${shortDocTitle}`,
      subtitle: "Links that expired, reached their view limit, or were revoked.",
      Icon: Clock,
      emptyText: "No expired, view-limited, or revoked links for this document yet.",
      renderItems: () => inactiveLinks.map((lk) => renderLinkRow(lk, { compactActions: true })),
      count: inactiveLinks.length,
    },
    {
      id: "created_links",
      label: `Created Links (${links.length})`,
      title: `All Created Links — ${shortDocTitle}`,
      subtitle: "Complete history of every share link created for this file.",
      Icon: Link2,
      emptyText: "No share links have been created for this document yet.",
      renderItems: () => links.map((lk) => renderLinkRow(lk)),
      count: links.length,
    },
    {
      id: "past_shares",
      label: `Past Email Shares (${inactiveShares.length})`,
      title: `Past Email Shares — ${shortDocTitle}`,
      subtitle: "Email shares that were revoked, expired, or reached their view limit.",
      Icon: ShieldAlert,
      emptyText: "No revoked or expired email shares for this document yet.",
      renderItems: () => inactiveShares.map(renderShareRow),
      count: inactiveShares.length,
    },
  ];
  const activeHistoryTab = historyTabs.find((t) => t.id === historyModal) || null;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-panel" style={{ maxWidth: 640 }}>
        <div className="modal-header">
          <div style={{ minWidth: 0, flex: 1 }}>
            <h2 className="modal-title" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span title={doc.title}>Share &amp; Link Access — {shortDocTitle}</span>
              <span style={{ fontSize: "0.72rem", fontWeight: 700, color: "#16a34a", display: "inline-flex", alignItems: "center", gap: 4 }}>
                <span style={{ width: 7, height: 7, borderRadius: "50%", background: "#16a34a", display: "inline-block" }} />
                Live
              </span>
            </h2>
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
            ) : activeLinks.length === 0 ? (
              <div className="alert alert-info" style={{ fontSize: "0.84rem" }}>
                <span>No active share links for this file right now.</span>
              </div>
            ) : (
              activeLinks.map((lk) => renderLinkRow(lk))
            )}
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

            {activeShares.length === 0 ? (
              <div style={{ fontSize: "0.82rem", color: "#64748b", padding: "4px 0 8px" }}>
                No active email shares right now.
              </div>
            ) : (
              activeShares.map(renderShareRow)
            )}
          </div>

          {/* Bottom History Action Buttons */}
          <div
            style={{
              marginTop: 20,
              borderTop: "1px solid #e2e8f0",
              paddingTop: 16,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              flexWrap: "wrap",
            }}
          >
            <div style={{ fontSize: "0.78rem", color: "#64748b", fontWeight: 600 }}>
              Link &amp; Share History
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              {historyTabs.map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setHistoryModal(id)}
                >
                  <Icon size={14} />
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {activeHistoryTab && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          style={{ zIndex: 1100 }}
        >
          <div className="modal-panel" style={{ maxWidth: 640 }}>
            <div className="modal-header">
              <div>
                <h2 className="modal-title">{activeHistoryTab.title}</h2>
                <div style={{ fontSize: "0.78rem", color: "#64748b", marginTop: 2 }}>
                  {activeHistoryTab.subtitle}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setHistoryModal(null)}
              >
                <X size={16} />
              </button>
            </div>

            <div className="modal-body">
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
                {historyTabs.map(({ id, label }) => (
                  <button
                    key={id}
                    type="button"
                    className={`btn btn-sm ${historyModal === id ? "btn-primary" : "btn-secondary"}`}
                    onClick={() => setHistoryModal(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {activeHistoryTab.count === 0 ? (
                <div className="alert alert-info">
                  <span>{activeHistoryTab.emptyText}</span>
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {activeHistoryTab.renderItems()}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
