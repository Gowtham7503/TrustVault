import React, { useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { Download, Lock, ShieldCheck, X } from "lucide-react";
import { api, apiUrl, authHeaders } from "../api/client";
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

function ProtectedViewOnlyShell({ label, watermarkText, children }) {
  const [curtainReason, setCurtainReason] = useState("");

  useEffect(() => {
    const activateCurtain = (reason) => {
      setCurtainReason(reason);
    };
    const clearFocusCurtain = () => {
      if (!document.hidden) {
        setCurtainReason((prev) =>
          prev.startsWith("Window focus") || prev.startsWith("App switch") ? "" : prev
        );
      }
    };
    const onVisibilityChange = () => {
      if (document.hidden) {
        activateCurtain("Window focus lost — protected content hidden from background capture.");
      } else {
        clearFocusCurtain();
      }
    };
    const onBlur = () => {
      activateCurtain("Window focus lost — protected view paused to block screen capture.");
    };
    const onPageHide = () => {
      activateCurtain("App switch detected — protected view paused.");
    };
    const onFreeze = () => {
      activateCurtain("App switch detected — protected view paused.");
    };
    const onKeyDown = (e) => {
      const k = (e.key || "").toLowerCase();
      const ctrlOrMeta = e.ctrlKey || e.metaKey;
      if (
        e.key === "PrintScreen" ||
        (ctrlOrMeta && e.shiftKey && ["s", "3", "4", "5", "i"].includes(k)) ||
        (ctrlOrMeta && ["s", "p", "c", "u"].includes(k)) ||
        e.key === "F12"
      ) {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === "PrintScreen" && navigator.clipboard?.writeText) {
          navigator.clipboard.writeText("").catch(() => {});
        }
        activateCurtain("Screen capture / save shortcut blocked for this View-Only file.");
      }
    };
    const onKeyUp = (e) => {
      if (e.key === "PrintScreen") {
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText("").catch(() => {});
        }
        activateCurtain("PrintScreen blocked — capture shortcuts are disabled on View-Only files.");
      }
    };

    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", clearFocusCurtain);
    window.addEventListener("pagehide", onPageHide);
    document.addEventListener("visibilitychange", onVisibilityChange);
    document.addEventListener("freeze", onFreeze);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);

    return () => {
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", clearFocusCurtain);
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      document.removeEventListener("freeze", onFreeze);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
    };
  }, []);

  const handleMultiTouchGuard = (e) => {
    if (e.touches && e.touches.length >= 2) {
      e.preventDefault();
      setCurtainReason("Multi-touch / screenshot gesture detected — protected view paused.");
    }
  };

  return (
    <div
      className="protected-no-capture"
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
      onCopy={(e) => e.preventDefault()}
      onCut={(e) => e.preventDefault()}
      onTouchStart={handleMultiTouchGuard}
      onTouchMove={handleMultiTouchGuard}
      style={{
        position: "relative",
        background: "#0f172a",
        borderRadius: 12,
        padding: 12,
        overflow: "hidden",
      }}
    >
      <div
        style={{
          fontSize: "0.75rem",
          color: "#cbd5e1",
          marginBottom: 8,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 6,
        }}
      >
        <span>{label}</span>
        <span>{watermarkText}</span>
      </div>

      <div style={{ display: curtainReason ? "none" : "block" }}>
        {children}
      </div>

      {curtainReason && (
        <div
          style={{
            minHeight: 260,
            display: "grid",
            placeItems: "center",
            padding: 24,
            color: "#f8fafc",
            textAlign: "center",
          }}
        >
          <div style={{ maxWidth: 420 }}>
            <Lock size={28} style={{ margin: "0 auto 10px", display: "block", color: "#93c5fd" }} />
            <div style={{ fontWeight: 700, fontSize: "1rem", marginBottom: 6 }}>
              Protected Content Hidden
            </div>
            <p style={{ fontSize: "0.84rem", color: "#cbd5e1", margin: "0 0 14px" }}>
              {curtainReason}
            </p>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setCurtainReason("")}
            >
              Resume View
            </button>
          </div>
        </div>
      )}

      <div
        style={{
          marginTop: 8,
          fontSize: "0.7rem",
          color: "#94a3b8",
          textAlign: "center",
        }}
      >
        Forensically watermarked for your account. Copy, print, app-switch &amp; multi-touch gestures are blocked; OS hardware screenshot buttons remain controlled by your device.
      </div>
    </div>
  );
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
          canvas.style.pointerEvents = "none";
          canvas.style.userSelect = "none";
          canvas.style.webkitTouchCallout = "none";

          const ctx = canvas.getContext("2d");
          const transform = outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : null;
          await page.render({ canvasContext: ctx, transform, viewport: baseViewport }).promise;
          if (!active) break;

          drawWatermarkOnCanvas(ctx, canvas.width, canvas.height, `${watermarkText} • NO SCREENSHOT`);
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
    <ProtectedViewOnlyShell
      label={`View-Only Protected PDF (${pageCount || "..."} page${pageCount === 1 ? "" : "s"})`}
      watermarkText={watermarkText}
    >
      {rendering && <p style={{ color: "#cbd5e1", fontSize: "0.85rem", margin: "0 0 8px" }}>Rendering protected pages...</p>}
      {renderError && (
        <div className="alert alert-error">
          <span>{renderError}</span>
        </div>
      )}
      <div
        ref={containerRef}
        style={{
          maxHeight: "60vh",
          overflowY: "auto",
          padding: "10px",
          background: "#e2e8f0",
          borderRadius: 10,
        }}
      />
    </ProtectedViewOnlyShell>
  );
}

function ProtectedViewOnlyImageViewer({ imageData, watermarkText }) {
  const canvasRef = useRef(null);
  const [renderError, setRenderError] = useState("");

  useEffect(() => {
    let active = true;
    async function drawProtectedImage() {
      if (!imageData?.bytes || !canvasRef.current) return;
      setRenderError("");
      const canvas = canvasRef.current;
      const ctx = canvas.getContext("2d");
      try {
        const blob = new Blob([imageData.bytes], { type: imageData.mime || "image/png" });
        let width = 0;
        let height = 0;
        let drawable = null;

        if (typeof createImageBitmap === "function") {
          drawable = await createImageBitmap(blob);
          width = drawable.width;
          height = drawable.height;
        } else {
          const tempUrl = URL.createObjectURL(blob);
          try {
            drawable = await new Promise((resolve, reject) => {
              const img = new Image();
              img.onload = () => resolve(img);
              img.onerror = () => reject(new Error("Failed to decode protected image."));
              img.src = tempUrl;
            });
            width = drawable.naturalWidth;
            height = drawable.naturalHeight;
          } finally {
            URL.revokeObjectURL(tempUrl);
          }
        }

        if (!active) {
          if (drawable && typeof drawable.close === "function") drawable.close();
          return;
        }

        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(drawable, 0, 0, canvas.width, canvas.height);
        if (drawable && typeof drawable.close === "function") drawable.close();

        drawWatermarkOnCanvas(ctx, canvas.width, canvas.height, `${watermarkText} • NO SCREENSHOT`);
      } catch (err) {
        if (active) setRenderError(err?.message || "Unable to render protected image.");
      }
    }

    drawProtectedImage();
    return () => {
      active = false;
    };
  }, [imageData, watermarkText]);

  return (
    <ProtectedViewOnlyShell
      label="View-Only Protected Image (App-Switch & Save Blocked)"
      watermarkText={watermarkText}
    >
      <div style={{ textAlign: "center" }}>
        {renderError && (
          <div className="alert alert-error">
            <span>{renderError}</span>
          </div>
        )}
        <canvas
          ref={canvasRef}
          style={{
            maxWidth: "100%",
            maxHeight: "60vh",
            borderRadius: 8,
            display: "inline-block",
            pointerEvents: "none",
          }}
        />
      </div>
    </ProtectedViewOnlyShell>
  );
}

function escapeXml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function ProtectedViewOnlyTextViewer({ textContent, watermarkText }) {
  const safeWatermark = escapeXml(watermarkText);
  const svg = encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="170"><text x="160" y="85" fill="rgba(248,250,252,0.12)" font-family="Inter,system-ui,sans-serif" font-size="12" font-weight="600" text-anchor="middle" transform="rotate(-24 160 85)">${safeWatermark}</text></svg>`
  );

  return (
    <ProtectedViewOnlyShell
      label="View-Only Protected Text (Copy, Print & App-Switch Blocked)"
      watermarkText={watermarkText}
    >
      <div style={{ position: "relative" }}>
        <pre className="viewer-pre" style={{ margin: 0 }}>{textContent}</pre>
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            backgroundImage: `url("data:image/svg+xml,${svg}")`,
            backgroundRepeat: "repeat",
            borderRadius: 12,
          }}
        />
      </div>
    </ProtectedViewOnlyShell>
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
  const [livePermission, setLivePermission] = useState(permission);
  const [rawMedia, setRawMedia] = useState(null);
  const [blobUrl, setBlobUrl] = useState("");
  const [pdfBytes, setPdfBytes] = useState(null);
  const [imageData, setImageData] = useState(null);
  const [textContent, setTextContent] = useState("");
  const [contentType, setContentType] = useState("");
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setLivePermission(permission);
  }, [permission]);

  const viewEndpoint = shareToken
    ? apiUrl(`/api/shares/${shareToken}/view`)
    : apiUrl(`/api/documents/${doc.id}/view`);

  const downloadEndpoint = shareToken
    ? apiUrl(`/api/shares/${shareToken}/download`)
    : apiUrl(`/api/documents/${doc.id}/download`);

  const canDownload = livePermission === "owner" || livePermission === "download";

  useEffect(() => {
    let active = true;

    async function loadDocument() {
      setLoading(true);
      setError("");
      setTextContent("");
      setRawMedia(null);
      setBlobUrl("");
      setPdfBytes(null);
      setImageData(null);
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
          } else {
            setRawMedia({ bytes: new Uint8Array(plainBuffer), mime: safeMime });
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
          const buf = await res.arrayBuffer();
          if (active) setRawMedia({ bytes: new Uint8Array(buf), mime });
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
    };
  }, [viewEndpoint, doc, privateKey, user?.public_key, linkSecret]);

  // Synchronize presentation mode immediately if live permission toggles between view <-> download
  useEffect(() => {
    if (!rawMedia) {
      setBlobUrl("");
      setPdfBytes(null);
      setImageData(null);
      return undefined;
    }

    const mime = rawMedia.mime || "";
    if (!canDownload && mime.includes("pdf")) {
      setBlobUrl("");
      setImageData(null);
      setPdfBytes(rawMedia.bytes);
      return undefined;
    }
    if (!canDownload && mime.startsWith("image/")) {
      setBlobUrl("");
      setPdfBytes(null);
      setImageData(rawMedia);
      return undefined;
    }

    setPdfBytes(null);
    setImageData(null);
    const url = URL.createObjectURL(new Blob([rawMedia.bytes], { type: mime }));
    setBlobUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [rawMedia, canDownload]);

  // Live background guard: apply permission changes, revocations, or expirations without reload
  useEffect(() => {
    if (permission === "owner") return undefined;
    let active = true;

    async function checkLiveAccess() {
      if (document.hidden) return;
      try {
        const status = shareToken
          ? await api.getShareTokenAccessStatus(shareToken)
          : await api.getDocumentAccessStatus(doc.id);
        if (!active) return;

        if (!status.active) {
          if (status.revoked || status.expired) {
            setRawMedia(null);
            setBlobUrl("");
            setPdfBytes(null);
            setImageData(null);
            setTextContent("");
            setError(
              status.expired
                ? "Share access has expired."
                : "Access has been revoked by the owner."
            );
          }
          return;
        }

        if (status.permission && status.permission !== livePermission) {
          setLivePermission(status.permission);
        }
      } catch {
        // Ignore transient network failures during live polling
      }
    }

    const timer = setInterval(checkLiveAccess, 2500);
    window.addEventListener("focus", checkLiveAccess);
    document.addEventListener("visibilitychange", checkLiveAccess);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("focus", checkLiveAccess);
      document.removeEventListener("visibilitychange", checkLiveAccess);
    };
  }, [permission, shareToken, doc.id, livePermission]);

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
  const viewerWatermark = `${user?.email || "TrustVault Viewer"} • ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`;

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

          {!loading && !error && isText && !canDownload && (
            <ProtectedViewOnlyTextViewer
              textContent={textContent}
              watermarkText={viewerWatermark}
            />
          )}

          {!loading && !error && isText && canDownload && (
            <pre className="viewer-pre">{textContent}</pre>
          )}

          {!loading && !error && isImage && !canDownload && imageData && (
            <ProtectedViewOnlyImageViewer
              imageData={imageData}
              watermarkText={viewerWatermark}
            />
          )}

          {!loading && !error && isImage && canDownload && blobUrl && (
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
              watermarkText={viewerWatermark}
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
