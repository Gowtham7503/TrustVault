import React, { useEffect, useState } from "react";
import { Download, Lock, ShieldCheck, X } from "lucide-react";
import { apiUrl, authHeaders } from "../api/client";
import { useAuth } from "../context/AuthContext";
import {
  decryptFileBytes,
  downloadSecureDocument,
  resolveSafeViewerMime,
  unwrapDocumentDek,
} from "../utils/e2ee";

export default function DocumentViewerModal({
  doc,
  permission,
  shareToken,
  linkSecret = "",
  onClose,
}) {
  const { user, privateKey } = useAuth();
  const [blobUrl, setBlobUrl] = useState("");
  const [textContent, setTextContent] = useState("");
  const [contentType, setContentType] = useState("");
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");

  const viewEndpoint = shareToken
    ? apiUrl(`/api/shares/${shareToken}/view`)
    : apiUrl(`/api/documents/${doc.id}/view`);

  const downloadEndpoint = shareToken
    ? apiUrl(`/api/shares/${shareToken}/download`)
    : apiUrl(`/api/documents/${doc.id}/download`);

  const canDownload = permission === "owner" || permission === "download";

  useEffect(() => {
    let active = true;
    let createdUrl = "";

    async function loadDocument() {
      setLoading(true);
      setError("");
      setTextContent("");
      setBlobUrl("");
      try {
        const res = await fetch(viewEndpoint, {
          credentials: "include",
          headers: authHeaders(),
        });
        if (!res.ok) {
          const payload = await res.json().catch(() => ({}));
          throw new Error(payload.error || `Access refused (${res.status})`);
        }

        if (doc.is_e2ee) {
          const cipherBuffer = await res.arrayBuffer();
          const dekBytes = await unwrapDocumentDek(doc, {
            privateKey,
            userPublicKey: user?.public_key,
            linkSecret,
          });
          let plainBuffer;
          try {
            plainBuffer = await decryptFileBytes(cipherBuffer, doc.encryption_iv, dekBytes);
          } finally {
            dekBytes.fill(0);
          }

          if (!active) return;
          const safeMime = resolveSafeViewerMime(doc.mime_type);
          setContentType(safeMime);

          if (safeMime.startsWith("text/") || safeMime.includes("json")) {
            setTextContent(new TextDecoder().decode(plainBuffer));
          } else {
            const plainBlob = new Blob([plainBuffer], { type: safeMime });
            createdUrl = URL.createObjectURL(plainBlob);
            if (active) setBlobUrl(createdUrl);
          }
          return;
        }

        const mime = res.headers.get("content-type") || doc.mime_type || "";
        if (!active) return;
        setContentType(mime);

        if (mime.startsWith("text/") || mime.includes("json")) {
          const text = await res.text();
          if (active) setTextContent(text);
        } else {
          const blob = await res.blob();
          createdUrl = URL.createObjectURL(blob);
          if (active) setBlobUrl(createdUrl);
        }
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    }

    loadDocument();

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [viewEndpoint, doc, privateKey, user?.public_key, linkSecret]);

  const handleDownload = async () => {
    setError("");
    setDownloading(true);
    try {
      await downloadSecureDocument({
        doc,
        downloadUrl: downloadEndpoint,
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

  const isImage = contentType.startsWith("image/");
  const isPdf = contentType.includes("pdf");
  const isText = contentType.startsWith("text/") || contentType.includes("json");

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-panel modal-panel--wide">
        <div className="modal-header">
          <div>
            <h2 className="modal-title">{doc.title}</h2>
            <div style={{ fontSize: "0.78rem", color: "#64748b", marginTop: 2, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <span>{doc.original_filename}</span>
              <span>&bull;</span>
              <span>{canDownload ? "Download Permitted" : "View-Only Mode (Downloads Disabled)"}</span>
              {doc.is_e2ee && (
                <>
                  <span>&bull;</span>
                  <span style={{ color: "#059669", fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 3 }}>
                    <ShieldCheck size={12} /> AES-256-GCM E2EE
                  </span>
                </>
              )}
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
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
              <span className="badge badge-view">
                <Lock size={12} />
                View Only
              </span>
            )}
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
              <X size={16} />
            </button>
          </div>
        </div>

        <div
          className="modal-body"
          onContextMenu={!canDownload ? (e) => e.preventDefault() : undefined}
        >
          {loading && <p style={{ color: "#64748b" }}>Verifying authorization &amp; decrypting stream...</p>}
          {error && (
            <div className="alert alert-error">
              <span>{error}</span>
            </div>
          )}

          {!loading && !error && isText && (
            <pre className="viewer-pre">{textContent}</pre>
          )}

          {!loading && !error && isImage && blobUrl && (
            <div style={{ textAlign: "center" }}>
              <img
                src={blobUrl}
                alt={doc.title}
                style={{ maxWidth: "100%", maxHeight: "62vh", borderRadius: 12 }}
                draggable={canDownload}
              />
            </div>
          )}

          {!loading && !error && isPdf && blobUrl && (
            <iframe
              title={doc.title}
              src={canDownload ? blobUrl : `${blobUrl}#toolbar=0&navpanes=0`}
              className="viewer-frame"
            />
          )}

          {!loading && !error && !isText && !isImage && !isPdf && (
            <div className="alert alert-info">
              <span>
                Inline preview is not supported for MIME type <code>{contentType}</code>.{" "}
                {canDownload
                  ? "Use the Download button above to retrieve this file."
                  : "Downloads are disabled by the owner's View-Only permission."}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
