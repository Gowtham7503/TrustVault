import React from "react";
import { Calendar, FileText, Folder, HardDrive, Info, Lock, ShieldCheck, User, X } from "lucide-react";
import {
  describeFileType,
  formatBytes,
  getFileExtension,
  truncateDisplayName,
} from "../utils/formatters";

export default function FilePropertiesModal({ doc, locationLabel, onClose }) {
  if (!doc) return null;

  const fullName = doc.original_filename || doc.title || "Untitled";
  const extension = getFileExtension(fullName);
  const typeLabel = describeFileType(doc.mime_type, fullName);
  const exactBytes = Number(doc.size_bytes || 0);
  const checksum = doc.plaintext_sha256 || doc.sha256_checksum || "";

  let sharingSummary = "Private (Owner only)";
  if (doc.is_shortcut) {
    sharingSummary = "Saved View-Only Shortcut";
  } else if (doc.permission && doc.permission !== "owner") {
    sharingSummary =
      doc.permission === "download" ? "Shared with you (Can Download)" : "Shared with you (View Only)";
  } else if ((doc.active_share_count || 0) > 0) {
    sharingSummary = `Shared (${doc.active_share_count} active share${doc.active_share_count === 1 ? "" : "s"})`;
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="File properties"
      onClick={onClose}
    >
      <div
        className="modal-panel"
        style={{ maxWidth: 540 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0, flex: 1 }}>
            <span
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                background: "#eef2ff",
                color: "#4b50ff",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <Info size={18} />
            </span>
            <div style={{ minWidth: 0, flex: 1 }}>
              <h2 className="modal-title viewer-title-truncate" title={doc.title}>
                Properties — {truncateDisplayName(doc.title, 30)}
              </h2>
              <div style={{ fontSize: "0.76rem", color: "#64748b", marginTop: 2 }}>
                File details &amp; metadata
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onClose}
            aria-label="Close properties"
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div className="props-list">
            <div className="props-row">
              <span className="props-label">
                <FileText size={14} /> Display Title
              </span>
              <span className="props-value">{doc.title || "—"}</span>
            </div>

            <div className="props-row">
              <span className="props-label">
                <FileText size={14} /> Full File Name
              </span>
              <span className="props-value">{fullName}</span>
            </div>

            <div className="props-row">
              <span className="props-label">
                <Info size={14} /> Extension
              </span>
              <span className="props-value">
                <code>{extension}</code>
              </span>
            </div>

            <div className="props-row">
              <span className="props-label">
                <Info size={14} /> File Type
              </span>
              <span className="props-value">
                {typeLabel}{" "}
                {doc.mime_type && (
                  <span style={{ color: "#64748b", fontSize: "0.78rem" }}>({doc.mime_type})</span>
                )}
              </span>
            </div>

            <div className="props-row">
              <span className="props-label">
                <HardDrive size={14} /> Space Used
              </span>
              <span className="props-value">
                {formatBytes(exactBytes)}{" "}
                <span style={{ color: "#64748b", fontSize: "0.78rem" }}>
                  ({exactBytes.toLocaleString()} bytes)
                </span>
              </span>
            </div>

            <div className="props-row">
              <span className="props-label">
                <Folder size={14} /> Location
              </span>
              <span className="props-value">{locationLabel || "My Vault"}</span>
            </div>

            <div className="props-row">
              <span className="props-label">
                <Calendar size={14} /> Uploaded Date
              </span>
              <span className="props-value">
                {doc.created_at ? new Date(doc.created_at).toLocaleString() : "—"}
              </span>
            </div>

            {doc.updated_at && (
              <div className="props-row">
                <span className="props-label">
                  <Calendar size={14} /> Last Updated
                </span>
                <span className="props-value">{new Date(doc.updated_at).toLocaleString()}</span>
              </div>
            )}

            <div className="props-row">
              <span className="props-label">
                <User size={14} /> Owner
              </span>
              <span className="props-value">
                {doc.owner_name ? `${doc.owner_name} (${doc.owner_email})` : doc.owner_email || "You"}
              </span>
            </div>

            <div className="props-row">
              <span className="props-label">
                <Lock size={14} /> Access Status
              </span>
              <span className="props-value">{sharingSummary}</span>
            </div>

            <div className="props-row">
              <span className="props-label">
                <ShieldCheck size={14} /> Encryption
              </span>
              <span className="props-value">
                {doc.is_e2ee ? "AES-256-GCM (Zero-Knowledge E2EE)" : "Standard Private Storage"}
              </span>
            </div>

            <div className="props-row">
              <span className="props-label">
                <Info size={14} /> Status
              </span>
              <span className="props-value">
                {doc.trashed_at
                  ? `In Trash (moved ${new Date(doc.trashed_at).toLocaleString()})`
                  : "Active"}
              </span>
            </div>

            {checksum && (
              <div className="props-row">
                <span className="props-label">SHA-256 Checksum</span>
                <span className="props-value mono-id" style={{ wordBreak: "break-all" }}>
                  {checksum}
                </span>
              </div>
            )}

            <div className="props-row">
              <span className="props-label">Document ID</span>
              <span className="props-value mono-id" style={{ wordBreak: "break-all" }}>
                {doc.id}
              </span>
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
