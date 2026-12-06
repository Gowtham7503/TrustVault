import React, { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Download, Eye, FileText, FolderPlus, Info, KeyRound, Lock, X } from "lucide-react";
import { api, apiUrl } from "../api/client";
import AppShell from "../components/AppShell";
import DocumentViewerModal from "../components/DocumentViewerModal";
import FilePropertiesModal from "../components/FilePropertiesModal";
import { formatBytes, truncateDisplayName } from "../utils/formatters";
import { subscribeLivePolling } from "../utils/liveSync";
import { useAuth } from "../context/AuthContext";
import {
  downloadSecureDocument,
  isAccessKeyProtectedDoc,
  verifyDocumentAccessKey,
  wrapDekForOwnerCopy,
} from "../utils/e2ee";

export default function SharedPage() {
  const { user, privateKey } = useAuth();
  const [searchParams] = useSearchParams();
  const highlightedDocId = searchParams.get("doc") || "";
  const [sharedDocs, setSharedDocs] = useState([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [savingId, setSavingId] = useState("");
  const [viewerItem, setViewerItem] = useState(null);
  const [propertiesDoc, setPropertiesDoc] = useState(null);
  const [docKeys, setDocKeys] = useState({});
  const [keyPrompt, setKeyPrompt] = useState(null);
  const [typedKey, setTypedKey] = useState("");
  const [keyError, setKeyError] = useState("");
  const [verifyingKey, setVerifyingKey] = useState(false);

  const runDownload = async (doc, secretOverride = "") => {
    setError("");
    try {
      await downloadSecureDocument({
        doc,
        downloadUrl: apiUrl(`/api/documents/${doc.id}/download`),
        privateKey,
        userPublicKey: user?.public_key,
        linkSecret: secretOverride || docKeys[doc.share_id] || "",
      });
    } catch (err) {
      setError(err.message);
    }
  };

  const handleAddToVault = async (doc) => {
    setError("");
    setNotice("");
    setSavingId(doc.id);
    try {
      let ownerWrappedDek = null;
      if (doc.is_e2ee && doc.permission === "download") {
        ownerWrappedDek = await wrapDekForOwnerCopy(doc, {
          privateKey,
          userPublicKey: user?.public_key,
          linkSecret: docKeys[doc.share_id] || "",
        });
      }
      const res = await api.saveDocumentToVault(doc.id, {
        ...(ownerWrappedDek ? { owner_wrapped_dek: ownerWrappedDek } : {}),
      });
      setNotice(res.message || `"${doc.title}" added to your vault.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingId("");
    }
  };

  const handleOpenViewer = (doc) => {
    if (isAccessKeyProtectedDoc(doc) && !docKeys[doc.share_id]) {
      setTypedKey("");
      setKeyError("");
      setKeyPrompt({ doc, action: "view" });
      return;
    }
    setViewerItem(doc);
  };

  const handleDownload = async (doc) => {
    if (isAccessKeyProtectedDoc(doc) && !docKeys[doc.share_id]) {
      setTypedKey("");
      setKeyError("");
      setKeyPrompt({ doc, action: "download" });
      return;
    }
    await runDownload(doc);
  };

  const handleVerifySharedKey = async (e) => {
    e.preventDefault();
    if (!keyPrompt) return;
    setKeyError("");
    setVerifyingKey(true);
    try {
      await verifyDocumentAccessKey(keyPrompt.doc, typedKey);
      const cleanKey = typedKey.trim();
      setDocKeys((prev) => ({ ...prev, [keyPrompt.doc.share_id]: cleanKey }));
      const { doc, action } = keyPrompt;
      setKeyPrompt(null);
      setTypedKey("");
      if (action === "view") {
        setViewerItem(doc);
      } else {
        await runDownload(doc, cleanKey);
      }
    } catch (err) {
      setKeyError(err.message || "Invalid share access key.");
    } finally {
      setVerifyingKey(false);
    }
  };

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    if (!silent) setError("");
    try {
      const data = await api.listDocuments();
      const nextShared = data.shared_with_me || [];
      setSharedDocs(nextShared);
      setViewerItem((prev) => {
        if (!prev) return null;
        const fresh = nextShared.find((item) => item.id === prev.id);
        if (!fresh) return prev;
        if (
          fresh.permission === prev.permission &&
          fresh.share_token === prev.share_token &&
          fresh.encrypted_dek === prev.encrypted_dek &&
          fresh.title === prev.title
        ) {
          return prev;
        }
        return { ...prev, ...fresh };
      });
    } catch (err) {
      if (!silent) setError(err.message);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(false);
    return subscribeLivePolling(() => load(true), { intervalMs: 1200 });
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
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => load(false)}>
          Refresh Access
        </button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-success">{notice}</div>}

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
            const isHighlighted = highlightedDocId && doc.id === highlightedDocId;
            return (
              <div
                className="doc-card"
                key={doc.share_id}
                style={isHighlighted ? { borderColor: "#4b50ff", boxShadow: "0 0 0 2px #e0e7ff" } : undefined}
              >
                <div className="doc-card-top">
                  <div style={{ display: "flex", gap: 12, alignItems: "flex-start", minWidth: 0, flex: 1 }}>
                    <div
                      className={`doc-folder-badge ${
                        canDownload ? "doc-folder-badge--green" : "doc-folder-badge--blue"
                      }`}
                    >
                      <FileText size={20} />
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <h3 className="doc-title" title={doc.title}>
                        {truncateDisplayName(doc.title, 30)}
                      </h3>
                      <div className="doc-meta">
                        <span title={doc.original_filename}>
                          {truncateDisplayName(doc.original_filename, 26)}
                        </span>
                        <span>&bull;</span>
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
                {(doc.expires_at || (doc.max_views !== null && doc.max_views !== undefined)) && (
                  <div style={{ fontSize: "0.74rem", color: "#64748b", marginTop: 4, display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {doc.expires_at && (
                      <span>Expires {new Date(doc.expires_at).toLocaleString()}</span>
                    )}
                    {doc.max_views !== null && doc.max_views !== undefined && (
                      <span>{doc.view_count ?? 0}/{doc.max_views} views</span>
                    )}
                  </div>
                )}

                <div className="doc-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => handleOpenViewer(doc)}
                  >
                    <Eye size={14} />
                    Open Viewer
                  </button>

                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleAddToVault(doc)}
                    disabled={savingId === doc.id}
                  >
                    <FolderPlus size={14} />
                    {savingId === doc.id ? "Saving..." : "Add to My Vault"}
                  </button>

                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setPropertiesDoc(doc)}
                  >
                    <Info size={14} />
                    Properties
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

      {keyPrompt && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Enter share access key">
          <div className="modal-panel" style={{ maxWidth: 460 }}>
            <div className="modal-header">
              <h2 className="modal-title">Enter Share Access Key</h2>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setKeyPrompt(null)}
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleVerifySharedKey}>
              <div className="modal-body">
                <p style={{ margin: "0 0 12px", fontSize: "0.84rem", color: "#475569" }}>
                  Enter the Share Access Key provided for{" "}
                  <strong title={keyPrompt.doc.title}>
                    {truncateDisplayName(keyPrompt.doc.title, 32)}
                  </strong>{" "}
                  to open it directly.
                </p>
                {keyError && (
                  <div className="alert alert-error" style={{ marginBottom: 12 }}>
                    <span>{keyError}</span>
                  </div>
                )}
                <div className="form-field" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="shared-ak-input">
                    Share Access Key
                  </label>
                  <input
                    id="shared-ak-input"
                    type="text"
                    className="form-input"
                    style={{ fontFamily: "var(--font-mono)" }}
                    placeholder="TVK-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
                    value={typedKey}
                    onChange={(e) => setTypedKey(e.target.value)}
                    required
                    autoFocus
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setKeyPrompt(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary btn-sm" disabled={verifyingKey}>
                  <KeyRound size={14} />
                  {verifyingKey ? "Verifying..." : "Open File"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {viewerItem && (
        <DocumentViewerModal
          doc={viewerItem}
          permission={viewerItem.permission}
          linkSecret={docKeys[viewerItem.share_id] || ""}
          onClose={() => {
            setViewerItem(null);
            load(true);
          }}
        />
      )}
      {propertiesDoc && (
        <FilePropertiesModal
          doc={propertiesDoc}
          locationLabel="Shared With Me"
          onClose={() => setPropertiesDoc(null)}
        />
      )}
    </AppShell>
  );
}
