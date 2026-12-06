import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Archive,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Clipboard,
  Copy,
  Download,
  Edit3,
  Eye,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Info,
  LayoutGrid,
  List,
  Lock,
  MoreVertical,
  RotateCcw,
  Scissors,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
  X,
} from "lucide-react";
import { api, apiUrl } from "../api/client";
import { useAuth } from "../context/AuthContext";
import {
  cloneDocumentIntoFormData,
  downloadSecureDocument,
  encryptFileWithUniqueDek,
  isWebCryptoAvailable,
} from "../utils/e2ee";
import AppShell from "../components/AppShell";
import DocAuditModal from "../components/DocAuditModal";
import DocumentViewerModal from "../components/DocumentViewerModal";
import FilePropertiesModal from "../components/FilePropertiesModal";
import ShareModal from "../components/ShareModal";
import { formatBytes, truncateDisplayName } from "../utils/formatters";
import { subscribeLivePolling } from "../utils/liveSync";

const FOLDER_ACCENTS = ["amber", "blue", "green", "magenta"];

function HierarchyTreeBranch({
  folders,
  documents,
  parentId,
  depth,
  activeFolderId,
  activeDocId,
  collapsedMap,
  onToggleCollapse,
  onSelectFolder,
  onHighlightDoc,
  onSelectDoc,
  onContextMenu,
}) {
  const childFolders = folders.filter((f) => (f.parent_id || null) === parentId);
  const childDocs = documents.filter((d) => (d.folder_id || null) === parentId);
  if (childFolders.length === 0 && childDocs.length === 0) return null;

  return (
    <>
      {childFolders.map((folder) => {
        const isActive = activeFolderId === folder.id;
        const isCollapsed = Boolean(collapsedMap[folder.id]);
        const hasChildren =
          folders.some((f) => f.parent_id === folder.id) ||
          documents.some((d) => d.folder_id === folder.id);

        return (
          <div key={folder.id}>
            <div
              className={`fm-tree-row ${isActive ? "active" : ""}`}
              style={{ paddingLeft: 6 + depth * 14 }}
              onContextMenu={(e) => onContextMenu(e, "folder", folder)}
            >
              <button
                type="button"
                className="fm-tree-chevron"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleCollapse(folder.id);
                }}
                aria-label={isCollapsed ? "Expand folder" : "Collapse folder"}
                style={{ visibility: hasChildren ? "visible" : "hidden" }}
              >
                {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
              </button>
              <button
                type="button"
                className="fm-tree-btn"
                onClick={() => onSelectFolder(folder.id)}
              >
                {isActive ? <FolderOpen size={15} /> : <Folder size={15} />}
                <span className="fm-tree-label">{folder.name}</span>
              </button>
            </div>

            {!isCollapsed && (
              <HierarchyTreeBranch
                folders={folders}
                documents={documents}
                parentId={folder.id}
                depth={depth + 1}
                activeFolderId={activeFolderId}
                activeDocId={activeDocId}
                collapsedMap={collapsedMap}
                onToggleCollapse={onToggleCollapse}
                onSelectFolder={onSelectFolder}
                onHighlightDoc={onHighlightDoc}
                onSelectDoc={onSelectDoc}
                onContextMenu={onContextMenu}
              />
            )}
          </div>
        );
      })}

      {childDocs.map((doc) => {
        const isSelectedDoc = activeDocId === doc.id;
        return (
          <div
            key={doc.id}
            className={`fm-tree-row fm-tree-row--file ${isSelectedDoc ? "active" : ""}`}
            style={{ paddingLeft: 24 + depth * 14 }}
            onContextMenu={(e) => onContextMenu(e, "file", doc)}
          >
            <button
              type="button"
              className="fm-tree-btn"
              onClick={(e) => {
                e.stopPropagation();
                if (onHighlightDoc) onHighlightDoc(doc);
              }}
              onDoubleClick={() => onSelectDoc(doc)}
              title={`${doc.title} (${doc.original_filename}) — Double-click to preview`}
            >
              <FileText size={14} />
              <span className="fm-tree-label">{truncateDisplayName(doc.title, 24)}</span>
            </button>
          </div>
        );
      })}
    </>
  );
}

export default function VaultPage({ trashMode = false }) {
  const { "*": routePath = "" } = useParams();
  const navigate = useNavigate();
  const { user, privateKey, refreshMe } = useAuth();

  const [currentFolderId, setCurrentFolderId] = useState(null);
  const [breadcrumbs, setBreadcrumbs] = useState([{ id: null, name: "My Vault" }]);
  const [folders, setFolders] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [allFolders, setAllFolders] = useState([]);
  const [allDocuments, setAllDocuments] = useState([]);
  const [trashedDocuments, setTrashedDocuments] = useState([]);
  const [sharedShortcuts, setSharedShortcuts] = useState([]);
  const [allSharedShortcuts, setAllSharedShortcuts] = useState([]);
  const [collapsedMap, setCollapsedMap] = useState({});
  const [stats, setStats] = useState({
    total_owned: 0,
    private_count: 0,
    active_shares: 0,
    shared_with_me: 0,
    total_folders: 0,
    used_bytes: 0,
    quota_bytes: 100 * 1024 * 1024,
    max_file_bytes: 10 * 1024 * 1024,
    remaining_bytes: 100 * 1024 * 1024,
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [viewMode, setViewMode] = useState(() =>
    typeof window !== "undefined" && window.matchMedia("(max-width: 680px)").matches
      ? "grid"
      : "list"
  ); // 'list' or 'grid'
  const [dragging, setDragging] = useState(false);

  // Drive-style single-tap highlight state: { type: 'folder' | 'file' | 'shortcut', item }
  const [selectedItem, setSelectedItem] = useState(null);
  // Keyboard clipboard state (Ctrl+C / Ctrl+X / Ctrl+V): { mode: 'copy' | 'cut', doc }
  const [clipboardItem, setClipboardItem] = useState(null);
  const [pastingClipboard, setPastingClipboard] = useState(false);

  // Modals state
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [creatingFolder, setCreatingFolder] = useState(false);

  const [renameTarget, setRenameTarget] = useState(null);
  const [renameValue, setRenameValue] = useState("");

  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [uploadTitle, setUploadTitle] = useState("");
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState("");

  const [moveDoc, setMoveDoc] = useState(null);
  const [moveDestId, setMoveDestId] = useState("");

  const [shareDoc, setShareDoc] = useState(null);
  const [viewerDoc, setViewerDoc] = useState(null);
  const [auditDoc, setAuditDoc] = useState(null);
  const [propertiesDoc, setPropertiesDoc] = useState(null);
  const [contextMenu, setContextMenu] = useState(null);

  const fileInputRef = useRef(null);
  const lastTouchTapRef = useRef({ key: "", at: 0 });

  const handleTouchAwareSelect = (e, type, item, onDoubleOpen) => {
    e.stopPropagation();
    setSelectedItem({ type, item });
    const isCoarsePointer =
      typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(pointer: coarse)").matches;
    if (!isCoarsePointer || !onDoubleOpen) return;

    const itemKey = `${type}:${item?.id || item?.shortcut_id || ""}`;
    const now = Date.now();
    if (lastTouchTapRef.current.key === itemKey && now - lastTouchTapRef.current.at < 350) {
      lastTouchTapRef.current = { key: "", at: 0 };
      onDoubleOpen();
    } else {
      lastTouchTapRef.current = { key: itemKey, at: now };
    }
  };

  useEffect(() => {
    if (!contextMenu) return undefined;
    const closeMenu = () => setContextMenu(null);
    const onKeyDown = (e) => {
      if (e.key === "Escape") setContextMenu(null);
    };
    window.addEventListener("click", closeMenu);
    window.addEventListener("scroll", closeMenu, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("click", closeMenu);
      window.removeEventListener("scroll", closeMenu, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [contextMenu]);

  const openContextMenu = (e, type, item) => {
    e.preventDefault();
    e.stopPropagation();
    setSelectedItem({ type, item });
    const menuWidth = 210;
    const menuHeight = type === "folder" ? 150 : 380;
    const x = Math.min(e.clientX, window.innerWidth - menuWidth - 12);
    const y = Math.min(e.clientY, window.innerHeight - menuHeight - 12);
    setContextMenu({ x: Math.max(12, x), y: Math.max(12, y), type, item });
  };

  const fetchHierarchy = useCallback(
    async (pathToLoad = routePath, silent = false) => {
      if (!silent) setLoading(true);
      if (!silent) setError("");
      try {
        const data = await api.browseVaultPath(pathToLoad);
        setCurrentFolderId(data.current_folder?.id || null);
        setBreadcrumbs(data.breadcrumbs);
        setFolders(data.folders);
        setDocuments(data.documents);
        setAllFolders(data.all_folders);
        setAllDocuments(data.all_documents || []);
        setTrashedDocuments(data.trashed_documents || []);
        setSharedShortcuts(data.shared_vault_items || []);
        setAllSharedShortcuts(data.all_shared_vault_items || []);
        setStats(data.stats);
        if (!silent) setSelectedItem(null);
        return true;
      } catch (err) {
        if (err?.status === 401) {
          await refreshMe();
          return true;
        }
        if (!silent) setError(err.message);
        return false;
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [routePath, refreshMe]
  );

  useEffect(() => {
    fetchHierarchy(routePath, false);
    return subscribeLivePolling(
      () => {
        if (!uploading && !dragging) {
          return fetchHierarchy(routePath, true);
        }
        return undefined;
      },
      { intervalMs: 2000 }
    );
  }, [routePath, fetchHierarchy, uploading, dragging]);

  const navigateToFolder = useCallback(
    (folderId) => {
      setSearchQuery("");
      setSelectedItem(null);
      if (!folderId) {
        navigate("/vault");
        return;
      }

      const byId = new Map();
      allFolders.forEach((f) => byId.set(f.id, f));
      folders.forEach((f) => byId.set(f.id, f));

      const segments = [];
      const visited = new Set();
      let curr = byId.get(folderId);
      while (curr && !visited.has(curr.id)) {
        visited.add(curr.id);
        segments.unshift(encodeURIComponent(curr.name));
        curr = curr.parent_id ? byId.get(curr.parent_id) : null;
      }

      navigate(segments.length > 0 ? `/vault/${segments.join("/")}` : "/vault");
    },
    [allFolders, folders, navigate]
  );

  const parentBreadcrumb =
    breadcrumbs.length > 1 ? breadcrumbs[breadcrumbs.length - 2] : null;

  const folderPathMap = useMemo(() => {
    const byId = new Map();
    allFolders.forEach((f) => byId.set(f.id, f));
    const paths = new Map();
    for (const folder of allFolders) {
      const parts = [];
      const seen = new Set();
      let cur = folder;
      while (cur && !seen.has(cur.id)) {
        seen.add(cur.id);
        parts.unshift(cur.name);
        cur = cur.parent_id ? byId.get(cur.parent_id) : null;
      }
      paths.set(folder.id, parts.join(" / "));
    }
    return paths;
  }, [allFolders]);

  const isGlobalSearch = Boolean(searchQuery.trim());

  const filteredFolders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return folders;
    return allFolders
      .filter((f) => f.name.toLowerCase().includes(q))
      .map((f) => ({
        ...f,
        searchPath: f.parent_id ? folderPathMap.get(f.parent_id) || "My Vault" : "My Vault",
      }));
  }, [folders, allFolders, folderPathMap, searchQuery]);

  const filteredDocuments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return documents;
    return allDocuments
      .filter(
        (d) =>
          d.title.toLowerCase().includes(q) ||
          d.original_filename.toLowerCase().includes(q)
      )
      .map((d) => ({
        ...d,
        searchPath: d.folder_id ? folderPathMap.get(d.folder_id) || "Folder" : "My Vault",
      }));
  }, [documents, allDocuments, folderPathMap, searchQuery]);

  const filteredShortcuts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sharedShortcuts;
    return allSharedShortcuts.filter(
      (d) =>
        d.title.toLowerCase().includes(q) ||
        d.original_filename.toLowerCase().includes(q)
    );
  }, [sharedShortcuts, allSharedShortcuts, searchQuery]);

  const handleRemoveShortcut = async (shortcut) => {
    setError("");
    setNotice("");
    try {
      await api.removeVaultShortcut(shortcut.shortcut_id);
      setNotice(`Removed "${shortcut.title}" shortcut from your vault.`);
      await fetchHierarchy();
    } catch (err) {
      setError(err.message);
    }
  };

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
      await fetchHierarchy();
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
      await fetchHierarchy();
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
      await fetchHierarchy();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDownloadDoc = async (doc) => {
    setError("");
    setNotice("");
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

  const performFileQueueUpload = async (filesInput, customTitle = "") => {
    const files = Array.from(filesInput || []).filter(Boolean);
    if (files.length === 0) return;

    const maxFileBytes = stats.max_file_bytes || 10 * 1024 * 1024;
    const quotaBytes = stats.quota_bytes || 100 * 1024 * 1024;
    let runningUsedBytes = stats.used_bytes || 0;

    if (!isWebCryptoAvailable()) {
      setError("End-to-end encryption requires HTTPS or localhost.");
      return;
    }
    if (!privateKey || !user?.public_key) {
      setError("Please unlock your End-to-End Encrypted Vault key before uploading.");
      return;
    }

    setUploading(true);
    setError("");
    setNotice("");
    let uploadedCount = 0;
    const errors = [];

    try {
      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        setUploadProgress(`Encrypting & uploading (${i + 1}/${files.length}): ${file.name}`);

        if (file.size === 0) {
          errors.push(`${file.name}: file cannot be empty.`);
          continue;
        }
        if (file.size + 16 > maxFileBytes) {
          errors.push(
            `${file.name}: exceeds ${Math.round(maxFileBytes / (1024 * 1024))} MB per-file limit.`
          );
          continue;
        }
        if (runningUsedBytes + file.size + 16 > quotaBytes) {
          const remainingMb = Math.max(0, (quotaBytes - runningUsedBytes) / (1024 * 1024)).toFixed(2);
          errors.push(`${file.name}: exceeds storage quota (${remainingMb} MB remaining).`);
          continue;
        }

        try {
          const { encryptedBlob, ivB64, ownerWrappedDek, plaintextSha256 } =
            await encryptFileWithUniqueDek(file, user.public_key, privateKey);

          const formData = new FormData();
          formData.append("file", encryptedBlob, "encrypted.bin");
          formData.append("original_filename", file.name);
          formData.append("mime_type", file.type || "application/octet-stream");
          formData.append("is_e2ee", "true");
          formData.append("encryption_iv", ivB64);
          formData.append("owner_wrapped_dek", ownerWrappedDek);
          formData.append("plaintext_sha256", plaintextSha256);
          if (files.length === 1 && customTitle.trim()) {
            formData.append("title", customTitle.trim());
          }
          if (currentFolderId) formData.append("folder_id", currentFolderId);

          await api.uploadDocument(formData);
          runningUsedBytes += file.size + 16;
          uploadedCount += 1;
        } catch (err) {
          errors.push(`${file.name}: ${err.message}`);
        }
      }

      setUploadTitle("");
      setSelectedFiles([]);
      setUploadModalOpen(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
      if (uploadedCount > 0) {
        setNotice(
          uploadedCount === 1 && files.length === 1
            ? `"${customTitle.trim() || files[0].name}" encrypted locally and stored privately.`
            : `${uploadedCount} of ${files.length} files encrypted locally and stored privately.`
        );
        await fetchHierarchy();
      }
      if (errors.length > 0) {
        setError(errors.join(" "));
      }
    } finally {
      setUploading(false);
      setUploadProgress("");
    }
  };

  const handleUploadSubmit = async (e) => {
    e.preventDefault();
    if (selectedFiles.length === 0) {
      setError("Please select one or more files to upload.");
      return;
    }
    await performFileQueueUpload(selectedFiles, uploadTitle);
  };

  const filteredTrashDocuments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return trashedDocuments;
    return trashedDocuments.filter(
      (d) =>
        d.title.toLowerCase().includes(q) ||
        d.original_filename.toLowerCase().includes(q)
    );
  }, [trashedDocuments, searchQuery]);

  const handleTrashDoc = async (doc) => {
    setError("");
    setNotice("");
    try {
      const res = await api.trashDocument(doc.id);
      setNotice(res.message || `"${doc.title}" moved to Trash Bin.`);
      await fetchHierarchy();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleRestoreDoc = async (doc) => {
    setError("");
    setNotice("");
    try {
      const res = await api.restoreDocument(doc.id);
      setNotice(res.message || `"${doc.title}" restored to your Vault.`);
      await fetchHierarchy();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleEmptyTrash = async () => {
    if (
      !window.confirm(
        `Permanently delete all ${trashedDocuments.length} file(s) in Trash Bin? This cannot be undone.`
      )
    ) {
      return;
    }
    setError("");
    setNotice("");
    try {
      const res = await api.emptyTrash();
      setNotice(res.message || "Trash Bin emptied permanently.");
      await fetchHierarchy();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDeleteDoc = async (doc) => {
    if (
      !window.confirm(
        `Permanently delete "${doc.title}" forever? This bypasses Trash Bin and cannot be undone. Audit history remains intact.`
      )
    ) {
      return;
    }
    setError("");
    setNotice("");
    try {
      await api.deleteDocument(doc.id);
      setNotice(`"${doc.title}" permanently deleted. Audit trail preserved.`);
      await fetchHierarchy();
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
      await fetchHierarchy();
    } catch (err) {
      setError(err.message);
    }
  };

  const stageCopyDoc = useCallback((doc) => {
    if (!doc || doc.is_shortcut) {
      setError("Saved shortcuts are view-only and cannot be copied.");
      return;
    }
    setError("");
    setClipboardItem({ mode: "copy", doc });
    setNotice(`Copied "${doc.title}". Navigate to any folder and press Ctrl+V to paste.`);
  }, []);

  const stageCutDoc = useCallback((doc) => {
    if (!doc || doc.is_shortcut) {
      setError("Saved shortcuts are view-only and cannot be cut.");
      return;
    }
    setError("");
    setClipboardItem({ mode: "cut", doc });
    setNotice(`Cut "${doc.title}". Navigate to a folder and press Ctrl+V to move.`);
  }, []);

  const handlePasteClipboard = useCallback(async () => {
    if (trashMode || !clipboardItem || pastingClipboard) return;
    const targetFolderLabel = breadcrumbs[breadcrumbs.length - 1]?.name || "My Vault";
    setPastingClipboard(true);
    setError("");
    setNotice("");
    try {
      if (clipboardItem.mode === "cut") {
        if ((clipboardItem.doc.folder_id || null) === (currentFolderId || null)) {
          setClipboardItem(null);
          setNotice(`"${clipboardItem.doc.title}" is already in ${targetFolderLabel}.`);
          return;
        }
        const res = await api.updateDocument(clipboardItem.doc.id, {
          folder_id: currentFolderId || null,
        });
        setClipboardItem(null);
        setNotice(`Moved "${res?.document?.title || clipboardItem.doc.title}" into ${targetFolderLabel}.`);
      } else {
        let createdDoc = null;
        try {
          const res = await api.copyDocument(clipboardItem.doc.id, {
            folder_id: currentFolderId || null,
          });
          createdDoc = res?.document;
        } catch (copyErr) {
          // If the remote backend hasn't deployed /copy yet (404/405 or failed CORS preflight TypeError),
          // clone cleanly through the existing /download + /documents endpoints.
          if (copyErr?.status && copyErr.status !== 404 && copyErr.status !== 405) {
            throw copyErr;
          }
          const metaRes = await api.getDocument(clipboardItem.doc.id);
          const sourceDoc = metaRes?.document || clipboardItem.doc;
          const formData = await cloneDocumentIntoFormData({
            doc: sourceDoc,
            downloadUrl: apiUrl(`/api/documents/${clipboardItem.doc.id}/download`),
            targetFolderId: currentFolderId || null,
            privateKey,
            userPublicKey: user?.public_key,
          });
          const uploadRes = await api.uploadDocument(formData);
          createdDoc = uploadRes?.document;
        }
        const createdTitle = createdDoc?.title || clipboardItem.doc.title;
        setNotice(`Pasted "${createdTitle}" into ${targetFolderLabel}.`);
      }
      await fetchHierarchy(routePath, true);
    } catch (err) {
      if (err?.status === 401) {
        await refreshMe();
        return;
      }
      setError(err.message || "Failed to paste item.");
    } finally {
      setPastingClipboard(false);
    }
  }, [
    trashMode,
    clipboardItem,
    pastingClipboard,
    breadcrumbs,
    currentFolderId,
    fetchHierarchy,
    routePath,
    privateKey,
    user?.public_key,
    refreshMe,
  ]);

  useEffect(() => {
    if (trashMode) return undefined;
    const anyModalOpen = Boolean(
      newFolderOpen ||
        renameTarget ||
        uploadModalOpen ||
        moveDoc ||
        shareDoc ||
        viewerDoc ||
        auditDoc ||
        propertiesDoc ||
        contextMenu
    );
    if (anyModalOpen) return undefined;

    const handleKeyDown = (e) => {
      const target = e.target;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === "Escape") {
        if (clipboardItem) {
          setClipboardItem(null);
        } else if (selectedItem) {
          setSelectedItem(null);
        }
        return;
      }

      const isMod = e.ctrlKey || e.metaKey;
      if (!isMod || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key === "c") {
        const textSel = window.getSelection?.()?.toString()?.trim();
        if (textSel) return;
        if (selectedItem?.type === "file") {
          e.preventDefault();
          stageCopyDoc(selectedItem.item);
        } else if (selectedItem?.type === "shortcut") {
          e.preventDefault();
          setError("Saved shortcuts are view-only and cannot be copied.");
        } else if (selectedItem?.type === "folder") {
          e.preventDefault();
          setError("Highlight a file to copy with Ctrl+C.");
        }
      } else if (key === "x") {
        if (selectedItem?.type === "file") {
          e.preventDefault();
          stageCutDoc(selectedItem.item);
        } else if (selectedItem?.type === "shortcut") {
          e.preventDefault();
          setError("Saved shortcuts are view-only and cannot be cut.");
        } else if (selectedItem?.type === "folder") {
          e.preventDefault();
          setError("Highlight a file to cut with Ctrl+X.");
        }
      } else if (key === "v") {
        if (clipboardItem) {
          e.preventDefault();
          handlePasteClipboard();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    trashMode,
    newFolderOpen,
    renameTarget,
    uploadModalOpen,
    moveDoc,
    shareDoc,
    viewerDoc,
    auditDoc,
    propertiesDoc,
    contextMenu,
    selectedItem,
    clipboardItem,
    stageCopyDoc,
    stageCutDoc,
    handlePasteClipboard,
  ]);

  const currentFolderName = breadcrumbs[breadcrumbs.length - 1]?.name || "My Vault";

  const toggleCollapse = (folderId) => {
    setCollapsedMap((prev) => ({ ...prev, [folderId]: !prev[folderId] }));
  };

  const sidebarTreeContent = (
    <div className="fm-tree" aria-label="Folder and file hierarchy">
      <HierarchyTreeBranch
        folders={allFolders}
        documents={allDocuments}
        parentId={null}
        depth={0}
        activeFolderId={currentFolderId}
        activeDocId={viewerDoc?.id || selectedItem?.item?.id || null}
        collapsedMap={collapsedMap}
        onToggleCollapse={toggleCollapse}
        onSelectFolder={navigateToFolder}
        onHighlightDoc={(doc) => setSelectedItem({ type: "file", item: doc })}
        onSelectDoc={(doc) => setViewerDoc(doc)}
        onContextMenu={openContextMenu}
      />
    </div>
  );

  return (
    <AppShell
      searchValue={searchQuery}
      onSearchChange={setSearchQuery}
      searchPlaceholder="Search files and folders across vault..."
      onNewFolder={() => {
        setNewFolderName("");
        setNewFolderOpen(true);
      }}
      onUploadFile={() => {
        setSelectedFiles([]);
        setUploadTitle("");
        setUploadModalOpen(true);
      }}
      sidebarTree={sidebarTreeContent}
      sidebarStats={stats}
    >
      <div
        className={`drive-vault-pane ${trashMode ? "drive-vault-pane--trash" : ""} ${dragging ? "fm-dragging" : ""}`}
        onClick={() => setSelectedItem(null)}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const droppedFiles = Array.from(e.dataTransfer.files || []);
          if (droppedFiles.length > 0) performFileQueueUpload(droppedFiles);
        }}
      >
        {/* Top Title + Drive Segmented List/Grid Toggle */}
        <div className="drive-card-header">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            {!trashMode && parentBreadcrumb && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => navigateToFolder(parentBreadcrumb.id)}
                title={`Up to ${parentBreadcrumb.name}`}
              >
                <ArrowUp size={14} />
              </button>
            )}
            <h1 className="drive-card-title">
              {trashMode
                ? "Trash Bin"
                : currentFolderId
                  ? currentFolderName
                  : "Welcome to TrustVault"}
            </h1>
          </div>

          {trashMode ? (
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={handleEmptyTrash}
              disabled={trashedDocuments.length === 0}
            >
              <Trash2 size={14} />
              Empty Trash
            </button>
          ) : (
            <div className="drive-view-pill" role="group" aria-label="View mode">
              <button
                type="button"
                className={`drive-view-btn ${viewMode === "list" ? "active" : ""}`}
                onClick={() => setViewMode("list")}
                title="List view"
              >
                {viewMode === "list" && <Check size={14} />}
                <List size={16} />
              </button>
              <button
                type="button"
                className={`drive-view-btn ${viewMode === "grid" ? "active" : ""}`}
                onClick={() => setViewMode("grid")}
                title="Grid view"
              >
                {viewMode === "grid" && <Check size={14} />}
                <LayoutGrid size={16} />
              </button>
            </div>
          )}
        </div>

        <div className="drive-section-header">
          <div className="drive-section-label">
            <ChevronDown size={15} />
            <span>
              {trashMode
                ? "Deleted files (restore to Vault or permanently delete)"
                : currentFolderId
                  ? `Files & Folders in ${currentFolderName}`
                  : "Vault Hierarchy"}
            </span>
          </div>

          {!trashMode && clipboardItem && (
            <div className="drive-clipboard-pill" onClick={(e) => e.stopPropagation()}>
              {clipboardItem.mode === "cut" ? <Scissors size={13} /> : <Copy size={13} />}
              <span>
                {clipboardItem.mode === "cut" ? "Cut:" : "Copied:"}{" "}
                <strong title={clipboardItem.doc.title}>
                  {truncateDisplayName(clipboardItem.doc.title, 24)}
                </strong>
              </span>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handlePasteClipboard}
                disabled={pastingClipboard}
                title="Paste into current folder (Ctrl+V)"
              >
                <Clipboard size={13} />
                {pastingClipboard ? "Pasting..." : "Paste (Ctrl+V)"}
              </button>
              <button
                type="button"
                className="drive-sel-close"
                onClick={() => setClipboardItem(null)}
                title="Clear clipboard (Esc)"
              >
                <X size={14} />
              </button>
            </div>
          )}
        </div>

        {error && <div className="alert alert-error">{error}</div>}
        {notice && <div className="alert alert-success">{notice}</div>}
        {uploadProgress && <div className="alert alert-info">{uploadProgress}</div>}

        {dragging && (
          <div className="fm-drop-banner">
            Drop files here to encrypt &amp; upload privately into <strong>{currentFolderName}</strong>
          </div>
        )}

        {/* Scrollable Content Area */}
        <div className="drive-scroll-area">
          {loading ? (
            <div className="fm-empty-box">
              {trashMode ? "Loading Trash Bin..." : `Loading ${currentFolderName}...`}
            </div>
          ) : trashMode ? (
            filteredTrashDocuments.length === 0 ? (
              <div className="fm-empty-box">
                <Trash2 size={38} color="#94a3b8" />
                <div style={{ fontWeight: 700, fontSize: "1.02rem", marginTop: 10 }}>
                  {isGlobalSearch ? "No matching trashed files" : "Trash Bin is empty"}
                </div>
                <div style={{ fontSize: "0.86rem", color: "#64748b", margin: "4px 0 18px" }}>
                  Files moved to Trash appear here until you restore or permanently delete them.
                </div>
              </div>
            ) : (
              <table className="drive-table drive-table--trash">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Size</th>
                    <th>Moved to Trash</th>
                    <th style={{ textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTrashDocuments.map((doc) => (
                    <tr key={doc.id} className="drive-row">
                      <td>
                        <div className="drive-name-cell">
                          <span className="fm-mini-icon fm-mini-icon--file">
                            <FileText size={15} />
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <div className="fm-item-name" title={doc.title}>
                              {truncateDisplayName(doc.title, 34)}
                            </div>
                            <div className="fm-item-sub" title={doc.original_filename}>
                              {truncateDisplayName(doc.original_filename, 32)}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td style={{ color: "#64748b", whiteSpace: "nowrap" }}>
                        {formatBytes(doc.size_bytes)}
                      </td>
                      <td style={{ color: "#64748b", whiteSpace: "nowrap" }}>
                        {doc.trashed_at ? new Date(doc.trashed_at).toLocaleString() : "—"}
                      </td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        <div style={{ display: "inline-flex", gap: 6 }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => setPropertiesDoc(doc)}
                            title="File properties"
                          >
                            <Info size={13} />
                            Properties
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleRestoreDoc(doc)}
                          >
                            <RotateCcw size={13} />
                            Restore
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => handleDeleteDoc(doc)}
                          >
                            <Trash2 size={13} />
                            Permanent Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          ) : filteredFolders.length === 0 && filteredDocuments.length === 0 && filteredShortcuts.length === 0 ? (
            <div className="fm-empty-box">
              <FolderOpen size={38} color="#94a3b8" />
              <div style={{ fontWeight: 700, fontSize: "1.02rem", marginTop: 10 }}>
                {isGlobalSearch ? "No matching items in vault" : `${currentFolderName} is empty`}
              </div>
              <div style={{ fontSize: "0.86rem", color: "#64748b", margin: "4px 0 18px" }}>
                Use <strong>+ New</strong> on the left or drag &amp; drop a confidential file here.
              </div>
            </div>
          ) : viewMode === "list" ? (
            <table className="drive-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Access</th>
                  <th>Size / Items</th>
                  <th>Modified</th>
                  <th style={{ width: 42 }} />
                </tr>
              </thead>
              <tbody>
                {filteredFolders.map((folder, idx) => {
                  const accent = FOLDER_ACCENTS[idx % FOLDER_ACCENTS.length];
                  const isSelected =
                    selectedItem?.type === "folder" && selectedItem?.item?.id === folder.id;
                  return (
                    <tr
                      key={folder.id}
                      className={`drive-row ${isSelected ? "selected" : ""}`}
                      onClick={(e) =>
                        handleTouchAwareSelect(e, "folder", folder, () => navigateToFolder(folder.id))
                      }
                      onDoubleClick={() => navigateToFolder(folder.id)}
                      onContextMenu={(e) => openContextMenu(e, "folder", folder)}
                    >
                      <td>
                        <div className="drive-name-cell">
                          <span className={`fm-mini-icon fm-mini-icon--${accent}`}>
                            <Folder size={15} />
                          </span>
                          <div>
                            <span className="fm-item-name">{folder.name}</span>
                            {isGlobalSearch && folder.searchPath && (
                              <div className="fm-item-sub">In {folder.searchPath}</div>
                            )}
                          </div>
                        </div>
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
                      <td style={{ textAlign: "right" }}>
                        <button
                          type="button"
                          className="drive-kebab-btn"
                          onClick={(e) => openContextMenu(e, "folder", folder)}
                          aria-label="Folder options"
                        >
                          <MoreVertical size={15} />
                        </button>
                      </td>
                    </tr>
                  );
                })}

                {filteredDocuments.map((doc) => {
                  const isShared = (doc.active_share_count || 0) > 0;
                  const isSelected =
                    selectedItem?.type === "file" && selectedItem?.item?.id === doc.id;
                  const isCut =
                    clipboardItem?.mode === "cut" && clipboardItem?.doc?.id === doc.id;
                  return (
                    <tr
                      key={doc.id}
                      className={`drive-row ${isSelected ? "selected" : ""} ${isCut ? "fm-item--cut" : ""}`}
                      onClick={(e) =>
                        handleTouchAwareSelect(e, "file", doc, () => setViewerDoc(doc))
                      }
                      onDoubleClick={() => setViewerDoc(doc)}
                      onContextMenu={(e) => openContextMenu(e, "file", doc)}
                    >
                      <td>
                        <div className="drive-name-cell">
                          <span className="fm-mini-icon fm-mini-icon--file">
                            <FileText size={15} />
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <div className="fm-item-name" title={doc.title}>
                              {truncateDisplayName(doc.title, 34)}
                            </div>
                            <div className="fm-item-sub" title={doc.original_filename}>
                              {truncateDisplayName(doc.original_filename, 32)}
                              {isGlobalSearch && doc.searchPath ? ` • ${doc.searchPath}` : ""}
                            </div>
                          </div>
                        </div>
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
                      <td style={{ textAlign: "right" }}>
                        <button
                          type="button"
                          className="drive-kebab-btn"
                          onClick={(e) => openContextMenu(e, "file", doc)}
                          aria-label="File options"
                        >
                          <MoreVertical size={15} />
                        </button>
                      </td>
                    </tr>
                  );
                })}

                {filteredShortcuts.map((doc) => {
                  const isSelected =
                    selectedItem?.type === "shortcut" &&
                    selectedItem?.item?.shortcut_id === doc.shortcut_id;
                  return (
                    <tr
                      key={`sc-${doc.shortcut_id}`}
                      className={`drive-row ${isSelected ? "selected" : ""}`}
                      onClick={(e) =>
                        handleTouchAwareSelect(e, "shortcut", doc, () => setViewerDoc(doc))
                      }
                      onDoubleClick={() => setViewerDoc(doc)}
                    >
                    <td>
                      <div className="drive-name-cell">
                        <span className="fm-mini-icon fm-mini-icon--file">
                          <FileText size={15} />
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div className="fm-item-name" title={doc.title}>
                            {truncateDisplayName(doc.title, 34)}
                          </div>
                          <div className="fm-item-sub" title={doc.original_filename}>
                            {truncateDisplayName(doc.original_filename, 28)} &bull; Shared by {doc.owner_email}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className="badge badge-view">Saved Shortcut (View Only)</span>
                    </td>
                    <td style={{ color: "#64748b", whiteSpace: "nowrap" }}>
                      {formatBytes(doc.size_bytes)}
                    </td>
                    <td style={{ color: "#64748b", whiteSpace: "nowrap" }}>
                      {new Date(doc.created_at).toLocaleDateString()}
                    </td>
                    <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                      <div style={{ display: "inline-flex", gap: 4 }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPropertiesDoc(doc);
                          }}
                          title="File properties"
                        >
                          <Info size={14} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemoveShortcut(doc);
                          }}
                          title="Remove shortcut from Vault"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <div className="doc-grid">
              {filteredFolders.map((folder, idx) => {
                const accent = FOLDER_ACCENTS[idx % FOLDER_ACCENTS.length];
                const isSelected =
                  selectedItem?.type === "folder" && selectedItem?.item?.id === folder.id;
                return (
                  <div
                    className={`doc-card fm-grid-item ${isSelected ? "fm-grid-item--selected" : ""}`}
                    key={folder.id}
                    onClick={(e) =>
                      handleTouchAwareSelect(e, "folder", folder, () => navigateToFolder(folder.id))
                    }
                    onDoubleClick={() => navigateToFolder(folder.id)}
                    onContextMenu={(e) => openContextMenu(e, "folder", folder)}
                  >
                    <div className="doc-card-top">
                      <div style={{ display: "flex", gap: 12, alignItems: "center", minWidth: 0, flex: 1 }}>
                        <div className={`doc-folder-badge doc-folder-badge--${accent}`}>
                          <Folder size={20} />
                        </div>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <h3 className="doc-title" title={folder.name}>
                            {truncateDisplayName(folder.name, 26)}
                          </h3>
                          <div className="doc-meta">
                            <span>{folder.folder_count} folders</span>
                            <span>&bull;</span>
                            <span>{folder.file_count} files</span>
                          </div>
                        </div>
                      </div>
                      <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                        <span className="badge badge-private">Folder</span>
                        <button
                          type="button"
                          className="drive-kebab-btn"
                          onClick={(e) => openContextMenu(e, "folder", folder)}
                          aria-label="Folder options"
                        >
                          <MoreVertical size={15} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}

              {filteredDocuments.map((doc) => {
                const isShared = (doc.active_share_count || 0) > 0;
                const isSelected =
                  selectedItem?.type === "file" && selectedItem?.item?.id === doc.id;
                const isCut =
                  clipboardItem?.mode === "cut" && clipboardItem?.doc?.id === doc.id;
                return (
                  <div
                    className={`doc-card fm-grid-item ${isSelected ? "fm-grid-item--selected" : ""} ${isCut ? "fm-item--cut" : ""}`}
                    key={doc.id}
                    onClick={(e) =>
                      handleTouchAwareSelect(e, "file", doc, () => setViewerDoc(doc))
                    }
                    onDoubleClick={() => setViewerDoc(doc)}
                    onContextMenu={(e) => openContextMenu(e, "file", doc)}
                  >
                    <div className="doc-card-top">
                      <div style={{ display: "flex", gap: 12, alignItems: "flex-start", minWidth: 0, flex: 1 }}>
                        <div className="doc-folder-badge doc-folder-badge--blue">
                          <FileText size={20} />
                        </div>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <h3 className="doc-title" title={doc.title}>
                            {truncateDisplayName(doc.title, 26)}
                          </h3>
                          <div className="doc-meta">
                            <span title={doc.original_filename}>
                              {truncateDisplayName(doc.original_filename, 24)}
                            </span>
                            <span>&bull;</span>
                            <span>{formatBytes(doc.size_bytes)}</span>
                          </div>
                        </div>
                      </div>
                      <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                        <span className={`badge ${isShared ? "badge-shared" : "badge-private"}`}>
                          {isShared ? `Shared (${doc.active_share_count})` : "Private"}
                        </span>
                        <button
                          type="button"
                          className="drive-kebab-btn"
                          onClick={(e) => openContextMenu(e, "file", doc)}
                          aria-label="File options"
                        >
                          <MoreVertical size={15} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}

              {filteredShortcuts.map((doc) => {
                const isSelected =
                  selectedItem?.type === "shortcut" &&
                  selectedItem?.item?.shortcut_id === doc.shortcut_id;
                return (
                  <div
                    className={`doc-card fm-grid-item ${isSelected ? "fm-grid-item--selected" : ""}`}
                    key={`sc-${doc.shortcut_id}`}
                    onClick={(e) =>
                      handleTouchAwareSelect(e, "shortcut", doc, () => setViewerDoc(doc))
                    }
                    onDoubleClick={() => setViewerDoc(doc)}
                  >
                    <div className="doc-card-top">
                      <div style={{ display: "flex", gap: 12, alignItems: "flex-start", minWidth: 0, flex: 1 }}>
                        <div className="doc-folder-badge doc-folder-badge--blue">
                          <FileText size={20} />
                        </div>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <h3 className="doc-title" title={doc.title}>
                            {truncateDisplayName(doc.title, 26)}
                          </h3>
                          <div className="doc-meta">
                            <span>Shared by {doc.owner_email}</span>
                            <span>&bull;</span>
                            <span>{formatBytes(doc.size_bytes)}</span>
                          </div>
                        </div>
                      </div>
                      <span className="badge badge-view">Saved View-Only</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Bottom Breadcrumb Path Bar (matching Drive's bottom path footer) */}
        <footer className="drive-bottom-breadcrumbs" onClick={(e) => e.stopPropagation()}>
          <HardDrive size={14} color="#64748b" />
          {breadcrumbs.map((crumb, index) => {
            const isLast = index === breadcrumbs.length - 1;
            return (
              <React.Fragment key={crumb.id || "root"}>
                {index > 0 && <ChevronRight size={14} color="#94a3b8" />}
                <button
                  type="button"
                  className={`fm-crumb-btn ${isLast && !selectedItem ? "current" : ""}`}
                  onClick={() => navigateToFolder(crumb.id)}
                >
                  {crumb.name}
                </button>
              </React.Fragment>
            );
          })}
          {selectedItem && (
            <>
              <ChevronRight size={14} color="#94a3b8" />
              <span
                className="drive-bottom-selected"
                title={
                  selectedItem.type === "folder"
                    ? selectedItem.item.name
                    : selectedItem.item.title
                }
              >
                {selectedItem.type === "folder"
                  ? selectedItem.item.name
                  : truncateDisplayName(selectedItem.item.title, 32)}
              </span>
            </>
          )}
        </footer>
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
                  Document Title (optional, single file only)
                </label>
                <input
                  id="upload-title-input"
                  type="text"
                  className="form-input"
                  placeholder="Defaults to file name"
                  value={uploadTitle}
                  disabled={selectedFiles.length > 1}
                  onChange={(e) => setUploadTitle(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="vault-file-input">
                  Select File(s) (max {Math.round((stats.max_file_bytes || 10 * 1024 * 1024) / (1024 * 1024))} MB/file,{" "}
                  {Math.round((stats.quota_bytes || 100 * 1024 * 1024) / (1024 * 1024))} MB total limit)
                </label>
                <input
                  ref={fileInputRef}
                  id="vault-file-input"
                  type="file"
                  multiple
                  required
                  className="form-input"
                  onChange={(e) => setSelectedFiles(Array.from(e.target.files || []))}
                />
                {selectedFiles.length > 1 && (
                  <div style={{ fontSize: "0.78rem", color: "#4b50ff", marginTop: 4 }}>
                    {selectedFiles.length} files queued for encrypted upload
                  </div>
                )}
                {uploadProgress && (
                  <div style={{ fontSize: "0.78rem", color: "#0f766e", marginTop: 4 }}>
                    {uploadProgress}
                  </div>
                )}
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
                  disabled={uploading || selectedFiles.length === 0}
                >
                  <Upload size={15} />
                  {uploading
                    ? "Encrypting & Uploading..."
                    : selectedFiles.length > 1
                      ? `Upload ${selectedFiles.length} Files`
                      : "Upload Private"}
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
              <h2 className="modal-title viewer-title-truncate" title={moveDoc.title}>
                Move &ldquo;{truncateDisplayName(moveDoc.title, 30)}&rdquo;
              </h2>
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
          onUpdated={() => fetchHierarchy()}
        />
      )}

      {viewerDoc && (
        <DocumentViewerModal
          doc={viewerDoc}
          permission={viewerDoc.is_shortcut ? viewerDoc.permission : "owner"}
          shareToken={viewerDoc.is_shortcut ? viewerDoc.share_token : undefined}
          onClose={() => setViewerDoc(null)}
        />
      )}

      {auditDoc && (
        <DocAuditModal doc={auditDoc} onClose={() => setAuditDoc(null)} />
      )}

      {propertiesDoc && (
        <FilePropertiesModal
          doc={propertiesDoc}
          locationLabel={
            propertiesDoc.is_shortcut
              ? "Saved Shortcut in Vault"
              : propertiesDoc.searchPath || currentFolderName
          }
          onClose={() => setPropertiesDoc(null)}
        />
      )}

      {/* Right-Click / Kebab Floating Context Menu */}
      {contextMenu && (
        <div
          className="fm-context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          role="menu"
          onClick={(e) => e.stopPropagation()}
        >
          {contextMenu.type === "folder" ? (
            <>
              <button
                type="button"
                className="fm-ctx-item"
                onClick={() => {
                  const target = contextMenu.item;
                  setContextMenu(null);
                  navigateToFolder(target.id);
                }}
              >
                <FolderOpen size={15} />
                <span>Open Folder</span>
              </button>
              <button
                type="button"
                className="fm-ctx-item"
                onClick={() => {
                  const target = contextMenu.item;
                  setContextMenu(null);
                  setRenameTarget(target);
                  setRenameValue(target.name);
                }}
              >
                <Edit3 size={15} />
                <span>Rename</span>
              </button>
              <div className="fm-ctx-divider" />
              <button
                type="button"
                className="fm-ctx-item fm-ctx-item--danger"
                onClick={() => {
                  const target = contextMenu.item;
                  setContextMenu(null);
                  handleDeleteFolder(target);
                }}
              >
                <Trash2 size={15} />
                <span>Delete Folder</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="fm-ctx-item"
                onClick={() => {
                  const target = contextMenu.item;
                  setContextMenu(null);
                  setViewerDoc(target);
                }}
              >
                <Eye size={15} />
                <span>Preview</span>
              </button>
              <button
                type="button"
                className="fm-ctx-item"
                onClick={() => {
                  const target = contextMenu.item;
                  setContextMenu(null);
                  handleDownloadDoc(target);
                }}
              >
                <Download size={15} />
                <span>Download</span>
              </button>
              <button
                type="button"
                className="fm-ctx-item"
                onClick={() => {
                  const target = contextMenu.item;
                  setContextMenu(null);
                  setShareDoc(target);
                }}
              >
                <UserPlus size={15} />
                <span>Share &amp; Create Link</span>
              </button>
              <button
                type="button"
                className="fm-ctx-item"
                onClick={() => {
                  const target = contextMenu.item;
                  setContextMenu(null);
                  stageCopyDoc(target);
                }}
              >
                <Copy size={15} />
                <span>Copy (Ctrl+C)</span>
              </button>
              <button
                type="button"
                className="fm-ctx-item"
                onClick={() => {
                  const target = contextMenu.item;
                  setContextMenu(null);
                  stageCutDoc(target);
                }}
              >
                <Scissors size={15} />
                <span>Cut (Ctrl+X)</span>
              </button>
              <button
                type="button"
                className="fm-ctx-item"
                onClick={() => {
                  const target = contextMenu.item;
                  setContextMenu(null);
                  setMoveDoc(target);
                  setMoveDestId(target.folder_id || "");
                }}
              >
                <FolderInput size={15} />
                <span>Move to Folder</span>
              </button>
              <button
                type="button"
                className="fm-ctx-item"
                onClick={() => {
                  const target = contextMenu.item;
                  setContextMenu(null);
                  setPropertiesDoc(target);
                }}
              >
                <Info size={15} />
                <span>Properties</span>
              </button>
              <button
                type="button"
                className="fm-ctx-item"
                onClick={() => {
                  const target = contextMenu.item;
                  setContextMenu(null);
                  setAuditDoc(target);
                }}
              >
                <ShieldCheck size={15} />
                <span>Audit Trail</span>
              </button>
              <div className="fm-ctx-divider" />
              <button
                type="button"
                className="fm-ctx-item"
                onClick={() => {
                  const target = contextMenu.item;
                  setContextMenu(null);
                  handleTrashDoc(target);
                }}
              >
                <Archive size={15} />
                <span>Move to Trash</span>
              </button>
              <button
                type="button"
                className="fm-ctx-item fm-ctx-item--danger"
                onClick={() => {
                  const target = contextMenu.item;
                  setContextMenu(null);
                  handleDeleteDoc(target);
                }}
              >
                <Trash2 size={15} />
                <span>Permanent Delete</span>
              </button>
            </>
          )}
        </div>
      )}
    </AppShell>
  );
}
