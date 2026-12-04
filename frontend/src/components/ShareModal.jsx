import React, { useEffect, useState } from "react";
import { Copy, Check, ShieldAlert, UserPlus, X } from "lucide-react";
import { api } from "../api/client";

export default function ShareModal({ doc, onClose, onUpdated }) {
  const [shares, setShares] = useState([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState("");
  const [permission, setPermission] = useState("view");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [copiedId, setCopiedId] = useState("");

  const loadShares = async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api.listShares(doc.id);
      setShares(data.shares);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadShares();
  }, [doc.id]);

  const handleGrant = async (e) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await api.shareDocument(doc.id, { email, permission });
      setEmail("");
      await loadShares();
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
      await loadShares();
      onUpdated?.();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleRevoke = async (shareId) => {
    setError("");
    try {
      await api.revokeShare(doc.id, shareId);
      await loadShares();
      onUpdated?.();
    } catch (err) {
      setError(err.message);
    }
  };

  const copyShareLink = (share) => {
    const url = `${window.location.origin}/shared/${share.share_token}`;
    navigator.clipboard.writeText(url);
    setCopiedId(share.id);
    setTimeout(() => setCopiedId(""), 2000);
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-panel">
        <div className="modal-header">
          <div>
            <h2 className="modal-title">Manage Access — {doc.title}</h2>
            <div style={{ fontSize: "0.78rem", color: "#64748b", marginTop: 2 }}>
              Private by default. Only explicitly active shares can view or download.
            </div>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          {error && (
            <div className="alert alert-error">
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleGrant} style={{ marginBottom: 24 }}>
            <label className="form-label" htmlFor="share-email">
              Grant Access to Colleague
            </label>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input
                id="share-email"
                type="email"
                required
                placeholder="colleague@company.com"
                className="form-input"
                style={{ flex: "1 1 220px" }}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <select
                className="form-select"
                style={{ width: 160 }}
                value={permission}
                onChange={(e) => setPermission(e.target.value)}
              >
                <option value="view">View Only</option>
                <option value="download">View &amp; Download</option>
              </select>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={submitting}
              >
                <UserPlus size={15} />
                {submitting ? "Sharing..." : "Share"}
              </button>
            </div>
          </form>

          <h3 style={{ fontSize: "0.86rem", textTransform: "uppercase", color: "#64748b", margin: "0 0 12px" }}>
            Access History &amp; Active Shares
          </h3>

          {loading ? (
            <p style={{ color: "#64748b", fontSize: "0.9rem" }}>Loading shares...</p>
          ) : shares.length === 0 ? (
            <div className="alert alert-info">
              <span>This document is private. No colleagues have access yet.</span>
            </div>
          ) : (
            shares.map((s) => (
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
                      style={{ width: 132, padding: "6px 10px", fontSize: "0.78rem" }}
                      value={s.permission}
                      onChange={(e) => handleChangePerm(s.shared_with_email, e.target.value)}
                    >
                      <option value="view">View Only</option>
                      <option value="download">Download</option>
                    </select>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => copyShareLink(s)}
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
            ))
          )}
        </div>
      </div>
    </div>
  );
}
