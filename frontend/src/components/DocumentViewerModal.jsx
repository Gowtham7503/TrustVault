import React, { useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { Download, Lock, ShieldCheck, X } from "lucide-react";
import { apiUrl, authHeaders } from "../api/client";
import { useAuth } from "../context/AuthContext";
import {
  decryptFileBytes,
  downloadSecureDocument,
  resolveSafeViewerMime,
  unwrapDocumentDek,
} from "../utils/e2ee";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

function drawWatermarkOnCanvas(ctx, width, height, text) {
  if (!text) return;
  ctx.save();
  ctx.font = "600 13px Inter, system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "rgba(15, 23, 42, 0.14)";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const stepX = 280;
  const stepY = 170;
  ctx.translate(width / 2, height / 2);
  ctx.rotate((-28 * Math.PI) / 180);
  for (let y = -height; y <= height; y += stepY) {
    for (let x = -width; x <= width; x += stepX) {
      ctx.fillText(text, x, y);
    }
  }
  ctx.restore();
}

function WatermarkedPdfCanvasViewer({ pdfBytes, watermarkText }) {
  const containerRef = useRef(null);
  const [rendering, setRendering] = useState(true);
  const [renderError, setRenderError] = useState("");
  const [pageCount, setPageCount] = useState(0);

  useEffect(() => {
    let active = true;
    let pdfDoc = null;
    const container = containerRef.current;

    async function renderPdfPages() {
      if (!pdfBytes || !container) return;
      setRendering(true);
      setRenderError("");
      container.innerHTML = "";
      try {
        const loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice() });
        pdfDoc = await loadingTask.promise;
        if (!active) {
          await pdfDoc.destroy();
          return;
        }
        setPageCount(pdfDoc.numPages);
        const outputScale = Math.min(window.devicePixelRatio || 1, 2);

        for (let pageNumber = 1; pageNumber <= pdfDoc.numPages; pageNumber += 1) {
          if (!active) break;
          const page = await pdfDoc.getPage(pageNumber);
          const baseViewport = page.getViewport({ scale: 1.25 });
          const canvas = document.createElement("canvas");
          canvas.width = Math.floor(baseViewport.width * outputScale);
          canvas.height = Math.floor(baseViewport.height * outputScale);
          canvas.style.width = `${Math.floor(baseViewport.width)}px`;
          canvas.style.maxWidth = "100%";
          canvas.style.height = "auto";
          canvas.style.display = "block";
          canvas.style.margin = "0 auto 14px auto";
          canvas.style.borderRadius = "8px";
          canvas.style.boxShadow = "0 1px 6px rgba(15, 23, 42, 0.12)";
          canvas.style.background = "#ffffff";

          const ctx = canvas.getContext("2d");
          const transform = outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : null;
          await page.render({ canvasContext: ctx, transform, viewport: baseViewport }).promise;
          if (!active) break;

          drawWatermarkOnCanvas(ctx, canvas.width, canvas.height, watermarkText);
          container.appendChild(canvas);
        }
      } catch (err) {
        if (active) setRenderError(err?.message || "Failed to render PDF preview.");
      } finally {
        if (active) setRendering(false);
      }
    }

    renderPdfPages();
    return () => {
      active = false;
      if (pdfDoc) {
        pdfDoc.destroy().catch(() => {});
      }
    };
  }, [pdfBytes, watermarkText]);

  return (
    <div style={{ userSelect: "none" }}>
      <div
        style={{
          fontSize: "0.75rem",
          color: "#475569",
          marginBottom: 10,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <span>Watermarked canvas viewer ({pageCount || "..."} page{pageCount === 1 ? "" : "s"})</span>
        <span>Viewer: {watermarkText}</span>
      </div>
      {rendering && <p style={{ color: "#64748b", fontSize: "0.85rem" }}>Rendering protected pages...</p>}
      {renderError && (
        <div className="alert alert-error">
          <span>{renderError}</span>
        </div>
      )}
      <div
        ref={containerRef}
        style={{
          maxHeight: "62vh",
          overflowY: "auto",
          padding: "12px",
          background: "#f1f5f9",
          borderRadius: 12,
        }}
      />
    </div>
  );
}

export default function DocumentViewerModal({
  doc,
  permission,
  shareToken,
  linkSecret = "",
  onClose,
}) {
  const { user, privateKey } = useAuth();
  const [blobUrl, setBlobUrl] = useState("");
  const [pdfBytes, setPdfBytes] = useState(null);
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
      setPdfBytes(null);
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
            plainBuffer = await decryptFileBytes(
              cipherBuffer,
              doc.encryption_iv,
              dekBytes,
              doc.plaintext_sha256 || ""
            );
          } finally {
            dekBytes.fill(0);
          }

          if (!active) return;
          const safeMime = resolveSafeViewerMime(doc.mime_type);
          setContentType(safeMime);

          if (safeMime.startsWith("text/") || safeMime.includes("json")) {
            setTextContent(new TextDecoder().decode(plainBuffer));
          } else if (safeMime.includes("pdf") && !canDownload) {
            if (active) setPdfBytes(new Uint8Array(plainBuffer));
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
        } else if (mime.includes("pdf") && !canDownload) {
          const buf = await res.arrayBuffer();
          if (active) setPdfBytes(new Uint8Array(buf));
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
  }, [viewEndpoint, doc, privateKey, user?.public_key, linkSecret, canDownload]);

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
                    <ShieldCheck size={12} /> End-to-End Encrypted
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

          {!loading && !error && isPdf && !canDownload && pdfBytes && (
            <WatermarkedPdfCanvasViewer
              pdfBytes={pdfBytes}
              watermarkText={`${user?.email || "TrustVault Viewer"} • ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`}
            />
          )}

          {!loading && !error && isPdf && canDownload && blobUrl && (
            <iframe
              title={doc.title}
              src={blobUrl}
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
