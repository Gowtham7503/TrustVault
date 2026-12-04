import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Download,
  Eye,
  FileText,
  FolderLock,
  Lock,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { api, apiUrl } from "../api/client";
import AppShell from "../components/AppShell";
import DocAuditModal from "../components/DocAuditModal";
import DocumentViewerModal from "../components/DocumentViewerModal";
import ShareModal from "../components/ShareModal";

const FOLDER_COLORS = ["amber", "blue", "green", "magenta"];

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function VaultPage() {
  const [owned, setOwned] = useState([]);
  const [sharedCount, setSharedCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [title, setTitle] = useState("");
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);

  const [shareDoc, setShareDoc] = useState(null);
  const [viewerDoc, setViewerDoc] = useState(null);
  const [auditDoc, setAuditDoc] = useState(null);

  const fileInputRef = useRef(null);

  const fetchDocuments = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api.listDocuments();
      setOwned(data.owned);
      setSharedCount(data.shared_with_me.length);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDocuments();
  }, [fetchDocuments]);

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!selectedFile) {
      setError("Please select a file to upload.");
      return;
    }
    setUploading(true);
    setError("");
    setNotice("");
    try {
      const formData = new FormData();
      formData.append("file", selectedFile);
      if (title.trim()) formData.append("title", title.trim());

      await api.uploadDocument(formData);
      setTitle("");
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setNotice("Document uploaded securely. It is private to you by default.");
      await fetchDocuments();
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (doc) => {
    if (!window.confirm(`Permanently delete "${doc.title}"? Its audit history will remain intact.`)) {
      return;
    }
    setError("");
    setNotice("");
    try {
      await api.deleteDocument(doc.id);
      setNotice(`"${doc.title}" deleted. Audit trail preserved.`);
      await fetchDocuments();
    } catch (err) {
      setError(err.message);
    }
  };

  const totalActiveShares = owned.reduce(
    (sum, d) => sum + (d.active_share_count || 0),
    0
  );
  const privateCount = owned.filter((d) => !d.active_share_count).length;

  return (
    <AppShell>
      <div className="page-header">
        <div>
          <h1 className="page-title">My Confidential Vault</h1>
          <p className="page-subtitle">
            Every uploaded document is private by default until you explicitly share it.
          </p>
        </div>
      </div>

      <div className="stats-grid">
        <div className="stat-card">
          <div>
            <div className="stat-label">Owned Documents</div>
            <div className="stat-value">{owned.length}</div>
          </div>
          <FolderLock size={28} color="#4b50ff" />
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Strictly Private</div>
            <div className="stat-value">{privateCount}</div>
          </div>
          <Lock size={28} color="#059669" />
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Active Outbound Shares (Inbound: {sharedCount})</div>
            <div className="stat-value">{totalActiveShares}</div>
          </div>
          <Users size={28} color="#d97706" />
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-success">{notice}</div>}

      {/* Upload Dropzone */}
      <form
        className={`upload-panel ${dragging ? "dragging" : ""}`}
        onSubmit={handleUpload}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (e.dataTransfer.files?.[0]) {
            setSelectedFile(e.dataTransfer.files[0]);
          }
        }}
      >
        <div>
          <div style={{ fontWeight: 700, fontSize: "1.02rem", marginBottom: 4 }}>
            Upload Confidential Document
          </div>
          <div style={{ fontSize: "0.84rem", color: "#64748b" }}>
            {selectedFile
              ? `Selected: ${selectedFile.name} (${formatBytes(selectedFile.size)})`
              : "Drag & drop any file here, or choose from your computer (max 25 MB)."}
          </div>
        </div>

        <div className="upload-controls">
          <input
            type="text"
            className="form-input"
            style={{ width: 210 }}
            placeholder="Optional document title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <input
            ref={fileInputRef}
            type="file"
            className="sr-only"
            id="vault-file-input"
            onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
          />
          <label htmlFor="vault-file-input" className="btn btn-secondary">
            Choose File
          </label>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={uploading || !selectedFile}
          >
            <Upload size={15} />
            {uploading ? "Uploading..." : "Upload Private"}
          </button>
        </div>
      </form>

      {loading ? (
        <p style={{ color: "#64748b" }}>Loading your vault...</p>
      ) : owned.length === 0 ? (
        <div className="alert alert-info">
          <span>Your vault is empty. Upload a file above to get started.</span>
        </div>
      ) : (
        <div className="doc-grid">
          {owned.map((doc, idx) => {
            const color = FOLDER_COLORS[idx % FOLDER_COLORS.length];
            const isShared = (doc.active_share_count || 0) > 0;
            return (
              <div className="doc-card" key={doc.id}>
                <div className="doc-card-top">
                  <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
                    <div className={`doc-folder-badge doc-folder-badge--${color}`}>
                      <FileText size={20} />
                    </div>
                    <div>
                      <h3 className="doc-title">{doc.title}</h3>
                      <div className="doc-meta">
                        <span>{doc.original_filename}</span>
                        <span>&bull;</span>
                        <span>{formatBytes(doc.size_bytes)}</span>
                      </div>
                    </div>
                  </div>
                  <span className={`badge ${isShared ? "badge-shared" : "badge-private"}`}>
                    {isShared ? `Shared (${doc.active_share_count})` : "Private"}
                  </span>
                </div>

                <div className="mono-id" title="Document UUID">
                  ID: {doc.id}
                </div>

                <div className="doc-actions">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setViewerDoc(doc)}
                  >
                    <Eye size={14} />
                    Preview
                  </button>
                  <a
                    href={apiUrl(`/api/documents/${doc.id}/download`)}
                    download={doc.original_filename}
                    className="btn btn-secondary btn-sm"
                  >
                    <Download size={14} />
                    Download
                  </a>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => setShareDoc(doc)}
                  >
                    <Users size={14} />
                    Share &amp; Revoke
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setAuditDoc(doc)}
                  >
                    <ShieldCheck size={14} />
                    Audit
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => handleDelete(doc)}
                  >
                    <Trash2 size={14} />
                    Delete
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {shareDoc && (
        <ShareModal
          doc={shareDoc}
          onClose={() => setShareDoc(null)}
          onUpdated={fetchDocuments}
        />
      )}

      {viewerDoc && (
        <DocumentViewerModal
          doc={viewerDoc}
          permission="owner"
          onClose={() => setViewerDoc(null)}
        />
      )}

      {auditDoc && (
        <DocAuditModal doc={auditDoc} onClose={() => setAuditDoc(null)} />
      )}
    </AppShell>
  );
}
