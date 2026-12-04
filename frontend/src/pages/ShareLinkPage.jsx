import React, { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { Download, Eye, Lock, ShieldAlert } from "lucide-react";
import { api, apiUrl } from "../api/client";
import AppShell from "../components/AppShell";
import DocumentViewerModal from "../components/DocumentViewerModal";
import { useAuth } from "../context/AuthContext";
import { downloadSecureDocument, extractShareSecretFromHash } from "../utils/e2ee";

export default function ShareLinkPage() {
  const { token } = useParams();
  const location = useLocation();
  const linkSecret = extractShareSecretFromHash(location.hash);
  const { user, privateKey } = useAuth();

  const [doc, setDoc] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);

  useEffect(() => {
    async function resolve() {
      setLoading(true);
      setError("");
      try {
        const data = await api.resolveShareToken(token);
        setDoc(data.document);
        setViewerOpen(true);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    }
    resolve();
  }, [token]);

  const canDownload = doc?.permission === "owner" || doc?.permission === "download";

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
        linkSecret,
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <AppShell skipUnlockModal={Boolean(linkSecret)}>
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

      {doc && (
        <div className="doc-card" style={{ maxWidth: 560 }}>
          <div className="doc-card-top">
            <div>
              <h2 className="doc-title">{doc.title}</h2>
              <div className="doc-meta">
                <span>Owner: {doc.owner_email}</span>
                <span>&bull;</span>
                <span>{doc.original_filename}</span>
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

      {viewerOpen && doc && (
        <DocumentViewerModal
          doc={doc}
          permission={doc.permission}
          shareToken={token}
          linkSecret={linkSecret}
          onClose={() => setViewerOpen(false)}
        />
      )}
    </AppShell>
  );
}
