import React, { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { Download, Eye, FolderPlus, Info, KeyRound, Lock, ShieldAlert } from "lucide-react";
import { api, apiUrl } from "../api/client";
import AppShell from "../components/AppShell";
import DocumentViewerModal from "../components/DocumentViewerModal";
import FilePropertiesModal from "../components/FilePropertiesModal";
import { useAuth } from "../context/AuthContext";
import { truncateDisplayName } from "../utils/formatters";
import { subscribeLivePolling } from "../utils/liveSync";
import {
  downloadSecureDocument,
  extractShareSecretFromHash,
  isAccessKeyProtectedDoc,
  verifyDocumentAccessKey,
  wrapDekForOwnerCopy,
} from "../utils/e2ee";

export default function ShareLinkPage() {
  const { token } = useParams();
  const location = useLocation();
  const linkSecret = extractShareSecretFromHash(location.hash);
  const { user, privateKey } = useAuth();

  const [doc, setDoc] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [savingToVault, setSavingToVault] = useState(false);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [propertiesOpen, setPropertiesOpen] = useState(false);
  const [typedAccessKey, setTypedAccessKey] = useState("");
  const [verifiedAccessKey, setVerifiedAccessKey] = useState("");
  const [verifyingKey, setVerifyingKey] = useState(false);
  const [keyError, setKeyError] = useState("");

  useEffect(() => {
    async function resolve() {
      setLoading(true);
      setError("");
      setKeyError("");
      setVerifiedAccessKey("");
      setTypedAccessKey("");
      try {
        const data = await api.resolveShareToken(token);
        const resolvedDoc = data.document;
        setDoc(resolvedDoc);
        const canAutoOpen =
          !resolvedDoc?.is_e2ee ||
          Boolean(linkSecret) ||
          (Boolean(privateKey) && !isAccessKeyProtectedDoc(resolvedDoc));
        setViewerOpen(canAutoOpen);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    }
    resolve();
  }, [token, linkSecret, privateKey]);

  // Live access sync on ShareLinkPage (permission upgrades/downgrades or revocation without reload)
  useEffect(() => {
    if (!doc) return undefined;
    let active = true;
    async function checkStatus() {
      if (document.hidden) return;
      try {
        const status = await api.getShareTokenAccessStatus(token);
        if (!active) return;
        if (!status.active) {
          if (status.revoked || status.expired || !viewerOpen) {
            setViewerOpen(false);
            setDoc(null);
            setError("Share link is revoked, expired, or has reached its view limit.");
          }
          return;
        }
        if (status.permission && status.permission !== doc.permission) {
          setDoc((prev) => (prev ? { ...prev, permission: status.permission } : prev));
        }
      } catch {
        // Ignore transient network errors
      }
    }
    const stop = subscribeLivePolling(checkStatus, { intervalMs: 1000 });
    return () => {
      active = false;
      stop();
    };
  }, [token, doc, viewerOpen]);

  const effectiveSecret = linkSecret || verifiedAccessKey;
  const needsAccessKey = Boolean(
    doc?.is_e2ee &&
      !effectiveSecret &&
      (isAccessKeyProtectedDoc(doc) || !privateKey)
  );
  const canDownload = doc?.permission === "owner" || doc?.permission === "download";

  const handleUnlockWithAccessKey = async (e) => {
    e.preventDefault();
    if (!doc) return;
    setKeyError("");
    setVerifyingKey(true);
    try {
      await verifyDocumentAccessKey(doc, typedAccessKey);
      setVerifiedAccessKey(typedAccessKey.trim());
      setViewerOpen(true);
    } catch (err) {
      setKeyError(err.message || "Invalid share access key.");
    } finally {
      setVerifyingKey(false);
    }
  };

  const handleDownload = async () => {
    if (!doc) return;
    setError("");
    setDownloading(true);
    try {
      await downloadSecureDocument({
        doc,
        downloadUrl: apiUrl(`/api/shares/${token}/download`),
        privateKey,
        userPublicKey: user?.public_key,
        linkSecret: effectiveSecret,
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloading(false);
    }
  };

  const handleAddToVault = async () => {
    if (!doc) return;
    setError("");
    setNotice("");
    setSavingToVault(true);
    try {
      let ownerWrappedDek = null;
      if (doc.is_e2ee && canDownload) {
        ownerWrappedDek = await wrapDekForOwnerCopy(doc, {
          privateKey,
          userPublicKey: user?.public_key,
          linkSecret: effectiveSecret,
        });
      }
      const res = await api.saveShareTokenToVault(token, {
        ...(ownerWrappedDek ? { owner_wrapped_dek: ownerWrappedDek } : {}),
      });
      setNotice(res.message || `"${doc.title}" added to your vault.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingToVault(false);
    }
  };

  return (
    <AppShell>
      <div className="page-header" style={{ padding: "20px 24px 0" }}>
        <div>
          <h1 className="page-title">Shared File Link</h1>
          <p className="page-subtitle">
            Only holders of this active TrustVault link can access this file.
          </p>
        </div>
        <Link to="/vault" className="btn btn-secondary btn-sm">
          Go to My Vault
        </Link>
      </div>

      <div style={{ padding: "16px 24px" }}>

      {loading && <p style={{ color: "#64748b" }}>Validating share token on server...</p>}

      {error && (
        <div className="alert alert-error" style={{ padding: 22 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <ShieldAlert size={24} />
            <div>
              <div style={{ fontWeight: 700, fontSize: "1rem" }}>
                Access Refused (403)
              </div>
              <div style={{ fontWeight: 500, marginTop: 2 }}>{error}</div>
            </div>
          </div>
        </div>
      )}

      {notice && (
        <div className="alert alert-success" style={{ marginBottom: 14 }}>
          <span>{notice}</span>
        </div>
      )}

      {doc && needsAccessKey && (
        <div className="doc-card" style={{ maxWidth: 560 }}>
          <div className="doc-card-top">
            <div style={{ minWidth: 0, flex: 1 }}>
              <h2 className="doc-title" title={doc.title}>
                {truncateDisplayName(doc.title, 34)}
              </h2>
              <div className="doc-meta">
                <span>Owner: {doc.owner_email}</span>
                <span>&bull;</span>
                <span title={doc.original_filename}>
                  {truncateDisplayName(doc.original_filename, 30)}
                </span>
              </div>
            </div>
            <span className={`badge ${canDownload ? "badge-download" : "badge-view"}`}>
              {canDownload ? "Can Download" : "View Only"}
            </span>
          </div>

          <form onSubmit={handleUnlockWithAccessKey} style={{ marginTop: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600, fontSize: "0.88rem", color: "#0f172a", marginBottom: 6 }}>
              <KeyRound size={15} />
              <span>Enter Share Access Key</span>
            </div>
            <p style={{ margin: "0 0 12px", fontSize: "0.82rem", color: "#64748b" }}>
              Enter the access key provided by the owner to open this encrypted file directly without using your password.
            </p>
            {keyError && (
              <div className="alert alert-error" style={{ marginBottom: 10 }}>
                <span>{keyError}</span>
              </div>
            )}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input
                type="text"
                className="form-input"
                style={{ flex: "1 1 260px", fontFamily: "var(--font-mono)" }}
                placeholder="TVK-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
                value={typedAccessKey}
                onChange={(e) => setTypedAccessKey(e.target.value)}
                required
                autoFocus
              />
              <button type="submit" className="btn btn-primary" disabled={verifyingKey}>
                <KeyRound size={15} />
                {verifyingKey ? "Verifying..." : "Open File"}
              </button>
            </div>
          </form>
        </div>
      )}

      {doc && !needsAccessKey && (
        <div className="doc-card" style={{ maxWidth: 560 }}>
          <div className="doc-card-top">
            <div style={{ minWidth: 0, flex: 1 }}>
              <h2 className="doc-title" title={doc.title}>
                {truncateDisplayName(doc.title, 34)}
              </h2>
              <div className="doc-meta">
                <span>Owner: {doc.owner_email}</span>
                <span>&bull;</span>
                <span title={doc.original_filename}>
                  {truncateDisplayName(doc.original_filename, 30)}
                </span>
              </div>
            </div>
            <span className={`badge ${canDownload ? "badge-download" : "badge-view"}`}>
              {canDownload ? "Can Download" : "View Only"}
            </span>
          </div>

          <div className="doc-actions">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setViewerOpen(true)}
            >
              <Eye size={14} />
              Open Secure Viewer
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleAddToVault}
              disabled={savingToVault}
            >
              <FolderPlus size={14} />
              {savingToVault ? "Saving..." : "Add to My Vault"}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setPropertiesOpen(true)}
            >
              <Info size={14} />
              Properties
            </button>
            {canDownload ? (
              <button
                type="button"
                className="btn btn-emerald btn-sm"
                onClick={handleDownload}
                disabled={downloading}
              >
                <Download size={14} />
                {downloading ? "Decrypting..." : "Download"}
              </button>
            ) : (
              <span className="badge badge-private">
                <Lock size={12} />
                Download Blocked
              </span>
            )}
          </div>
        </div>
      )}
      </div>

      {viewerOpen && doc && !needsAccessKey && (
        <DocumentViewerModal
          doc={doc}
          permission={doc.permission}
          shareToken={token}
          linkSecret={effectiveSecret}
          onClose={() => setViewerOpen(false)}
        />
      )}
      {propertiesOpen && doc && (
        <FilePropertiesModal
          doc={doc}
          locationLabel="Shared Link"
          onClose={() => setPropertiesOpen(false)}
        />
      )}
    </AppShell>
  );
}
