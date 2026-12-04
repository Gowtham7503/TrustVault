import React, { useCallback, useEffect, useState } from "react";
import { Download, Eye, FileText, Lock } from "lucide-react";
import { api, apiUrl } from "../api/client";
import AppShell from "../components/AppShell";
import DocumentViewerModal from "../components/DocumentViewerModal";
import { useAuth } from "../context/AuthContext";
import { downloadSecureDocument } from "../utils/e2ee";

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function SharedPage() {
  const { user, privateKey } = useAuth();
  const [sharedDocs, setSharedDocs] = useState([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [viewerItem, setViewerItem] = useState(null);

  const handleDownload = async (doc) => {
    setError("");
    try {
      await downloadSecureDocument({
        doc,
        downloadUrl: apiUrl(`/api/documents/${doc.id}/download`),
        privateKey,
        userPublicKey: user?.public_key,
      });
    } catch (err) {
      setError(err.message);
    }
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api.listDocuments();
      setSharedDocs(data.shared_with_me);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const visibleShared = sharedDocs.filter((doc) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      doc.title.toLowerCase().includes(q) ||
      doc.original_filename.toLowerCase().includes(q) ||
      (doc.owner_email || "").toLowerCase().includes(q)
    );
  });

  return (
    <AppShell
      searchValue={search}
      onSearchChange={setSearch}
      searchPlaceholder="Search shared files or owner..."
    >
      <div className="page-header">
        <div>
          <h1 className="page-title">Shared With Me</h1>
          <p className="page-subtitle">
            Documents colleagues have explicitly shared with your account. Access stops
            immediately if revoked.
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={load}>
          Refresh Access
        </button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {loading ? (
        <p style={{ color: "#64748b" }}>Checking active shares...</p>
      ) : visibleShared.length === 0 ? (
        <div className="alert alert-info">
          <span>
            {search
              ? "No shared documents match your search."
              : "No documents are currently shared with you."}
          </span>
        </div>
      ) : (
        <div className="doc-grid">
          {visibleShared.map((doc) => {
            const canDownload = doc.permission === "download";
            return (
              <div className="doc-card" key={doc.share_id}>
                <div className="doc-card-top">
                  <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
                    <div
                      className={`doc-folder-badge ${
                        canDownload ? "doc-folder-badge--green" : "doc-folder-badge--blue"
                      }`}
                    >
                      <FileText size={20} />
                    </div>
                    <div>
                      <h3 className="doc-title">{doc.title}</h3>
                      <div className="doc-meta">
                        <span>Owner: {doc.owner_name || doc.owner_email}</span>
                        <span>&bull;</span>
                        <span>{formatBytes(doc.size_bytes)}</span>
                      </div>
                    </div>
                  </div>
                  <span className={`badge ${canDownload ? "badge-download" : "badge-view"}`}>
                    {canDownload ? "Can Download" : "View Only"}
                  </span>
                </div>

                <div className="mono-id">ID: {doc.id}</div>

                <div className="doc-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => setViewerItem(doc)}
                  >
                    <Eye size={14} />
                    Open Viewer
                  </button>

                  {canDownload ? (
                    <button
                      type="button"
                      className="btn btn-emerald btn-sm"
                      onClick={() => handleDownload(doc)}
                    >
                      <Download size={14} />
                      Download
                    </button>
                  ) : (
                    <span className="badge badge-private" title="Enforced server-side">
                      <Lock size={12} />
                      Download Blocked
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {viewerItem && (
        <DocumentViewerModal
          doc={viewerItem}
          permission={viewerItem.permission}
          onClose={() => {
            setViewerItem(null);
            load();
          }}
        />
      )}
    </AppShell>
  );
}
