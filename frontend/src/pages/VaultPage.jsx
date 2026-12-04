import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  ChevronRight,
  Download,
  Edit3,
  Eye,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  HardDrive,
  LayoutGrid,
  List,
  Lock,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import { api, apiUrl } from "../api/client";
import AppShell from "../components/AppShell";
import DocAuditModal from "../components/DocAuditModal";
import DocumentViewerModal from "../components/DocumentViewerModal";
import ShareModal from "../components/ShareModal";

const FOLDER_ACCENTS = ["amber", "blue", "green", "magenta"];

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function FolderTreeBranch({ nodes, parentId, depth, activeId, onSelect }) {
  const children = nodes.filter((f) => (f.parent_id || null) === parentId);
  if (children.length === 0) return null;

  return children.map((folder) => {
    const isActive = activeId === folder.id;
    return (
      <div key={folder.id}>
        <button
          type="button"
          className={`fm-tree-item ${isActive ? "active" : ""}`}
          style={{ paddingLeft: 14 + depth * 16 }}
          onClick={() => onSelect(folder.id)}
        >
          {isActive ? <FolderOpen size={15} /> : <Folder size={15} />}
          <span className="fm-tree-label">{folder.name}</span>
        </button>
        <FolderTreeBranch
          nodes={nodes}
          parentId={folder.id}
          depth={depth + 1}
          activeId={activeId}
          onSelect={onSelect}
        />
      </div>
    );
  });
}

export default function VaultPage() {
  const [currentFolderId, setCurrentFolderId] = useState(null);
  const [breadcrumbs, setBreadcrumbs] = useState([{ id: null, name: "My Vault" }]);
  const [folders, setFolders] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [allFolders, setAllFolders] = useState([]);
  const [stats, setStats] = useState({
    total_owned: 0,
    private_count: 0,
    active_shares: 0,
    shared_with_me: 0,
    total_folders: 0,
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [viewMode, setViewMode] = useState("list"); // 'list' or 'grid'
  const [dragging, setDragging] = useState(false);

  // Modals state
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [creatingFolder, setCreatingFolder] = useState(false);

  const [renameTarget, setRenameTarget] = useState(null);
  const [renameValue, setRenameValue] = useState("");

  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [uploadTitle, setUploadTitle] = useState("");
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploading, setUploading] = useState(false);

  const [moveDoc, setMoveDoc] = useState(null);
  const [moveDestId, setMoveDestId] = useState("");

  const [shareDoc, setShareDoc] = useState(null);
  const [viewerDoc, setViewerDoc] = useState(null);
  const [auditDoc, setAuditDoc] = useState(null);

  const fileInputRef = useRef(null);

  const fetchHierarchy = useCallback(async (folderId = currentFolderId) => {
    setLoading(true);
    setError("");
    try {
      const data = await api.browseFolder(folderId);
      setBreadcrumbs(data.breadcrumbs);
      setFolders(data.folders);
      setDocuments(data.documents);
      setAllFolders(data.all_folders);
      setStats(data.stats);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [currentFolderId]);

  useEffect(() => {
    fetchHierarchy(currentFolderId);
  }, [currentFolderId, fetchHierarchy]);

  const navigateToFolder = (folderId) => {
    setSearchQuery("");
    setCurrentFolderId(folderId || null);
  };

  const parentBreadcrumb =
    breadcrumbs.length > 1 ? breadcrumbs[breadcrumbs.length - 2] : null;

  const filteredFolders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return folders;
    return folders.filter((f) => f.name.toLowerCase().includes(q));
  }, [folders, searchQuery]);

  const filteredDocuments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return documents;
    return documents.filter(
      (d) =>
        d.title.toLowerCase().includes(q) ||
        d.original_filename.toLowerCase().includes(q)
    );
  }, [documents, searchQuery]);

  const handleCreateFolder = async (e) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    setCreatingFolder(true);
    setError("");
    setNotice("");
    try {
      await api.createFolder({
        name: newFolderName.trim(),
        parent_id: currentFolderId,
      });
      setNewFolderName("");
      setNewFolderOpen(false);
      setNotice("Folder created in current hierarchy.");
      await fetchHierarchy(currentFolderId);
    } catch (err) {
      setError(err.message);
    } finally {
      setCreatingFolder(false);
    }
  };

  const handleRenameFolder = async (e) => {
    e.preventDefault();
    if (!renameTarget || !renameValue.trim()) return;
    setError("");
    setNotice("");
    try {
      await api.renameFolder(renameTarget.id, { name: renameValue.trim() });
      setRenameTarget(null);
      setRenameValue("");
      setNotice("Folder renamed.");
      await fetchHierarchy(currentFolderId);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDeleteFolder = async (folder) => {
    if (
      !window.confirm(
        `Permanently delete folder "${folder.name}" and all files inside it? Audit trails remain preserved.`
      )
    ) {
      return;
    }
    setError("");
    setNotice("");
    try {
      await api.deleteFolder(folder.id);
      setNotice(`Folder "${folder.name}" deleted.`);
      await fetchHierarchy(currentFolderId);
    } catch (err) {
      setError(err.message);
    }
  };

  const performFileUpload = async (file, customTitle = "") => {
    if (!file) return;
    setUploading(true);
    setError("");
    setNotice("");
    try {
      const formData = new FormData();
      formData.append("file", file);
      if (customTitle.trim()) formData.append("title", customTitle.trim());
      if (currentFolderId) formData.append("folder_id", currentFolderId);

      await api.uploadDocument(formData);
      setUploadTitle("");
      setSelectedFile(null);
      setUploadModalOpen(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setNotice(
        `"${customTitle.trim() || file.name}" uploaded privately into current folder.`
      );
      await fetchHierarchy(currentFolderId);
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  };

  const handleUploadSubmit = async (e) => {
    e.preventDefault();
    if (!selectedFile) {
      setError("Please select a file to upload.");
      return;
    }
    await performFileUpload(selectedFile, uploadTitle);
  };

  const handleDeleteDoc = async (doc) => {
    if (
      !window.confirm(
        `Permanently delete "${doc.title}"? Its audit history will remain intact.`
      )
    ) {
      return;
    }
    setError("");
    setNotice("");
    try {
      await api.deleteDocument(doc.id);
      setNotice(`"${doc.title}" deleted. Audit trail preserved.`);
      await fetchHierarchy(currentFolderId);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleMoveDocSubmit = async (e) => {
    e.preventDefault();
    if (!moveDoc) return;
    setError("");
    setNotice("");
    try {
      await api.updateDocument(moveDoc.id, {
        folder_id: moveDestId || null,
      });
      setMoveDoc(null);
      setNotice(`Moved "${moveDoc.title}" cleanly.`);
      await fetchHierarchy(currentFolderId);
    } catch (err) {
      setError(err.message);
    }
  };

  const currentFolderName = breadcrumbs[breadcrumbs.length - 1]?.name || "My Vault";

  return (
    <AppShell>
      <div className="fm-layout">
        {/* LEFT SIDEBAR: Folder Hierarchy Tree & Quick Actions */}
        <aside className="fm-sidebar">
          <div className="fm-sidebar-actions">
            <button
              type="button"
              className="btn btn-primary"
              style={{ width: "100%" }}
              onClick={() => {
                setSelectedFile(null);
                setUploadTitle("");
                setUploadModalOpen(true);
              }}
            >
              <Upload size={15} />
              Upload File
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ width: "100%" }}
              onClick={() => {
                setNewFolderName("");
                setNewFolderOpen(true);
              }}
            >
              <FolderPlus size={15} />
              New Folder
            </button>
          </div>

          <div className="fm-tree-header">DIRECTORY TREE</div>
          <nav className="fm-tree" aria-label="Folder hierarchy">
            <button
              type="button"
              className={`fm-tree-item ${currentFolderId === null ? "active" : ""}`}
              onClick={() => navigateToFolder(null)}
            >
              <HardDrive size={15} />
              <span className="fm-tree-label">My Vault (Root)</span>
            </button>
            <FolderTreeBranch
              nodes={allFolders}
              parentId={null}
              depth={1}
              activeId={currentFolderId}
              onSelect={navigateToFolder}
            />
          </nav>

          <div className="fm-sidebar-stats">
            <div className="fm-mini-stat">
              <span>Owned Files</span>
              <strong>{stats.total_owned}</strong>
            </div>
            <div className="fm-mini-stat">
              <span>Folders</span>
              <strong>{stats.total_folders}</strong>
            </div>
            <div className="fm-mini-stat">
              <span>Private Files</span>
              <strong>{stats.private_count}</strong>
            </div>
            <div className="fm-mini-stat">
              <span>Active Shares</span>
              <strong>{stats.active_shares}</strong>
            </div>
          </div>
        </aside>

        {/* MAIN FILE MANAGER CANVAS */}
        <section
          className={`fm-main ${dragging ? "fm-dragging" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const dropped = e.dataTransfer.files?.[0];
            if (dropped) performFileUpload(dropped);
          }}
        >
          {/* Top Breadcrumb + Action Toolbar */}
          <div className="fm-toolbar">
            <div className="fm-breadcrumbs-wrap">
              {parentBreadcrumb && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => navigateToFolder(parentBreadcrumb.id)}
                  title={`Up to ${parentBreadcrumb.name}`}
                >
                  <ArrowUp size={14} />
                </button>
              )}
              <nav className="fm-breadcrumbs" aria-label="Current folder path">
                {breadcrumbs.map((crumb, index) => {
                  const isLast = index === breadcrumbs.length - 1;
                  return (
                    <React.Fragment key={crumb.id || "root"}>
                      {index > 0 && <ChevronRight size={15} color="#94a3b8" />}
                      <button
                        type="button"
                        className={`fm-crumb-btn ${isLast ? "current" : ""}`}
                        onClick={() => navigateToFolder(crumb.id)}
                      >
                        {crumb.name}
                      </button>
                    </React.Fragment>
                  );
                })}
              </nav>
            </div>

            <div className="fm-toolbar-right">
              <div className="fm-search-box">
                <Search size={15} className="fm-search-icon" />
                <input
                  type="text"
                  className="fm-search-input"
                  placeholder={`Search in ${currentFolderName}...`}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              <div className="fm-view-toggle" role="group" aria-label="View mode">
                <button
                  type="button"
                  className={`fm-toggle-btn ${viewMode === "list" ? "active" : ""}`}
                  onClick={() => setViewMode("list")}
                  title="List view"
                >
                  <List size={16} />
                </button>
                <button
                  type="button"
                  className={`fm-toggle-btn ${viewMode === "grid" ? "active" : ""}`}
                  onClick={() => setViewMode("grid")}
                  title="Grid view"
                >
                  <LayoutGrid size={16} />
                </button>
              </div>
            </div>
          </div>

          {error && <div className="alert alert-error">{error}</div>}
          {notice && <div className="alert alert-success">{notice}</div>}

          {dragging && (
            <div className="fm-drop-banner">
              Drop file here to upload privately into <strong>{currentFolderName}</strong>
            </div>
          )}

          {/* Hierarchy Items */}
          {loading ? (
            <div className="fm-empty-box">Loading {currentFolderName}...</div>
          ) : filteredFolders.length === 0 && filteredDocuments.length === 0 ? (
            <div className="fm-empty-box">
              <FolderOpen size={38} color="#94a3b8" />
              <div style={{ fontWeight: 700, fontSize: "1.02rem", marginTop: 10 }}>
                {searchQuery ? "No matching items in this folder" : `${currentFolderName} is empty`}
              </div>
              <div style={{ fontSize: "0.86rem", color: "#64748b", margin: "4px 0 18px" }}>
                Create a subfolder, click Upload File, or drag &amp; drop a confidential file here.
              </div>
              <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setNewFolderName("");
                    setNewFolderOpen(true);
                  }}
                >
                  <FolderPlus size={14} />
                  Create Folder
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    setSelectedFile(null);
                    setUploadTitle("");
                    setUploadModalOpen(true);
                  }}
                >
                  <Upload size={14} />
                  Upload File
                </button>
              </div>
            </div>
          ) : viewMode === "list" ? (
            <div className="fm-table-wrap">
              <table className="fm-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Access</th>
                    <th>Size / Items</th>
                    <th>Updated</th>
                    <th style={{ textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredFolders.map((folder, idx) => {
                    const accent = FOLDER_ACCENTS[idx % FOLDER_ACCENTS.length];
                    return (
                      <tr
                        key={folder.id}
                        className="fm-row fm-row--folder"
                        onDoubleClick={() => navigateToFolder(folder.id)}
                      >
                        <td>
                          <button
                            type="button"
                            className="fm-name-btn"
                            onClick={() => navigateToFolder(folder.id)}
                          >
                            <span className={`fm-mini-icon fm-mini-icon--${accent}`}>
                              <Folder size={16} />
                            </span>
                            <span className="fm-item-name">{folder.name}</span>
                          </button>
                        </td>
                        <td>
                          <span className="badge badge-private">Folder</span>
                        </td>
                        <td style={{ color: "#64748b" }}>
                          {folder.folder_count} folders &middot; {folder.file_count} files
                        </td>
                        <td style={{ color: "#64748b", whiteSpace: "nowrap" }}>
                          {new Date(folder.created_at).toLocaleDateString()}
                        </td>
                        <td>
                          <div className="fm-row-actions">
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => navigateToFolder(folder.id)}
                            >
                              Open
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => {
                                setRenameTarget(folder);
                                setRenameValue(folder.name);
                              }}
                              title="Rename folder"
                            >
                              <Edit3 size={13} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => handleDeleteFolder(folder)}
                              title="Delete folder"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}

                  {filteredDocuments.map((doc) => {
                    const isShared = (doc.active_share_count || 0) > 0;
                    return (
                      <tr key={doc.id} className="fm-row">
                        <td>
                          <button
                            type="button"
                            className="fm-name-btn"
                            onClick={() => setViewerDoc(doc)}
                          >
                            <span className="fm-mini-icon fm-mini-icon--file">
                              <FileText size={16} />
                            </span>
                            <div style={{ textAlign: "left" }}>
                              <div className="fm-item-name">{doc.title}</div>
                              <div className="fm-item-sub">{doc.original_filename}</div>
                            </div>
                          </button>
                        </td>
                        <td>
                          <span className={`badge ${isShared ? "badge-shared" : "badge-private"}`}>
                            {isShared ? (
                              <>Shared ({doc.active_share_count})</>
                            ) : (
                              <>
                                <Lock size={11} /> Private
                              </>
                            )}
                          </span>
                        </td>
                        <td style={{ color: "#64748b", whiteSpace: "nowrap" }}>
                          {formatBytes(doc.size_bytes)}
                        </td>
                        <td style={{ color: "#64748b", whiteSpace: "nowrap" }}>
                          {new Date(doc.created_at).toLocaleDateString()}
                        </td>
                        <td>
                          <div className="fm-row-actions">
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => setViewerDoc(doc)}
                              title="Preview"
                            >
                              <Eye size={13} />
                            </button>
                            <a
                              href={apiUrl(`/api/documents/${doc.id}/download`)}
                              download={doc.original_filename}
                              className="btn btn-secondary btn-sm"
                              title="Download"
                            >
                              <Download size={13} />
                            </a>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => setShareDoc(doc)}
                            >
                              <Users size={13} />
                              Share
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => {
                                setMoveDoc(doc);
                                setMoveDestId(doc.folder_id || "");
                              }}
                              title="Move to folder"
                            >
                              <FolderInput size={13} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => setAuditDoc(doc)}
                              title="Audit log"
                            >
                              <ShieldCheck size={13} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => handleDeleteDoc(doc)}
                              title="Delete file"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="doc-grid">
              {filteredFolders.map((folder, idx) => {
                const accent = FOLDER_ACCENTS[idx % FOLDER_ACCENTS.length];
                return (
                  <div
                    className="doc-card fm-grid-folder"
                    key={folder.id}
                    onDoubleClick={() => navigateToFolder(folder.id)}
                  >
                    <div className="doc-card-top">
                      <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                        <div className={`doc-folder-badge doc-folder-badge--${accent}`}>
                          <Folder size={20} />
                        </div>
                        <div>
                          <h3 className="doc-title">{folder.name}</h3>
                          <div className="doc-meta">
                            <span>{folder.folder_count} folders</span>
                            <span>&bull;</span>
                            <span>{folder.file_count} files</span>
                          </div>
                        </div>
                      </div>
                      <span className="badge badge-private">Folder</span>
                    </div>

                    <div className="doc-actions">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => navigateToFolder(folder.id)}
                      >
                        <FolderOpen size={14} />
                        Open
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setRenameTarget(folder);
                          setRenameValue(folder.name);
                        }}
                      >
                        <Edit3 size={14} />
                        Rename
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => handleDeleteFolder(folder)}
                      >
                        <Trash2 size={14} />
                        Delete
                      </button>
                    </div>
                  </div>
                );
              })}

              {filteredDocuments.map((doc) => {
                const isShared = (doc.active_share_count || 0) > 0;
                return (
                  <div className="doc-card" key={doc.id}>
                    <div className="doc-card-top">
                      <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
                        <div className="doc-folder-badge doc-folder-badge--blue">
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
                        Share
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setMoveDoc(doc);
                          setMoveDestId(doc.folder_id || "");
                        }}
                      >
                        <FolderInput size={14} />
                        Move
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
                        onClick={() => handleDeleteDoc(doc)}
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
        </section>
      </div>

      {/* Create Folder Modal */}
      {newFolderOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-panel" style={{ maxWidth: 440 }}>
            <div className="modal-header">
              <h2 className="modal-title">New Folder in {currentFolderName}</h2>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setNewFolderOpen(false)}
              >
                <X size={16} />
              </button>
            </div>
            <form className="modal-body" onSubmit={handleCreateFolder}>
              <div className="form-field">
                <label className="form-label" htmlFor="new-folder-name">
                  Folder Name
                </label>
                <input
                  id="new-folder-name"
                  type="text"
                  required
                  autoFocus
                  placeholder="e.g. Board Contracts"
                  className="form-input"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                />
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setNewFolderOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={creatingFolder}
                >
                  <FolderPlus size={15} />
                  {creatingFolder ? "Creating..." : "Create Folder"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Rename Folder Modal */}
      {renameTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-panel" style={{ maxWidth: 440 }}>
            <div className="modal-header">
              <h2 className="modal-title">Rename Folder</h2>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setRenameTarget(null)}
              >
                <X size={16} />
              </button>
            </div>
            <form className="modal-body" onSubmit={handleRenameFolder}>
              <div className="form-field">
                <label className="form-label" htmlFor="rename-folder-input">
                  Folder Name
                </label>
                <input
                  id="rename-folder-input"
                  type="text"
                  required
                  autoFocus
                  className="form-input"
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                />
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setRenameTarget(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Save Name
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Upload File Modal */}
      {uploadModalOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-panel" style={{ maxWidth: 480 }}>
            <div className="modal-header">
              <h2 className="modal-title">Upload File to {currentFolderName}</h2>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setUploadModalOpen(false)}
              >
                <X size={16} />
              </button>
            </div>
            <form className="modal-body" onSubmit={handleUploadSubmit}>
              <div className="form-field">
                <label className="form-label" htmlFor="upload-title-input">
                  Document Title (optional)
                </label>
                <input
                  id="upload-title-input"
                  type="text"
                  className="form-input"
                  placeholder="Defaults to file name"
                  value={uploadTitle}
                  onChange={(e) => setUploadTitle(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="vault-file-input">
                  Select File (max 25 MB, private by default)
                </label>
                <input
                  ref={fileInputRef}
                  id="vault-file-input"
                  type="file"
                  required
                  className="form-input"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                />
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setUploadModalOpen(false)}
                >
                  Cancel
                </button>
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
          </div>
        </div>
      )}

      {/* Move File Modal */}
      {moveDoc && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-panel" style={{ maxWidth: 440 }}>
            <div className="modal-header">
              <h2 className="modal-title">Move &ldquo;{moveDoc.title}&rdquo;</h2>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setMoveDoc(null)}
              >
                <X size={16} />
              </button>
            </div>
            <form className="modal-body" onSubmit={handleMoveDocSubmit}>
              <div className="form-field">
                <label className="form-label" htmlFor="move-dest-select">
                  Destination Folder
                </label>
                <select
                  id="move-dest-select"
                  className="form-select"
                  value={moveDestId}
                  onChange={(e) => setMoveDestId(e.target.value)}
                >
                  <option value="">My Vault (Root)</option>
                  {allFolders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setMoveDoc(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Move File
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {shareDoc && (
        <ShareModal
          doc={shareDoc}
          onClose={() => setShareDoc(null)}
          onUpdated={() => fetchHierarchy(currentFolderId)}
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
