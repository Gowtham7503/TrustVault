import React, { useEffect, useMemo, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { Download, Info, Lock, Maximize2, Minimize2, MoreVertical, ShieldCheck, X, ZoomIn, ZoomOut } from "lucide-react";
import { api, apiUrl, authHeaders } from "../api/client";
import { useAuth } from "../context/AuthContext";
import FilePropertiesModal from "./FilePropertiesModal";
import ModalActionMenu from "./ModalActionMenu";
import { truncateDisplayName } from "../utils/formatters";
import {
  decryptFileBytes,
  downloadSecureDocument,
  resolveSafeViewerMime,
  unwrapDocumentDek,
} from "../utils/e2ee";
import {
  isOfficeDocumentMime,
  OFFICE_MIMES,
  parseDocxBytes,
  parsePptxBytes,
  parseXlsxBytes,
} from "../utils/officePreview";
import { emitLiveSync, subscribeLivePolling } from "../utils/liveSync";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

function escapeXml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function buildWatermarkSvgDataUrl(watermarkText, color = "rgba(15, 23, 42, 0.14)") {
  const safeWatermark = escapeXml(watermarkText);
  const svg = encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="170"><text x="160" y="85" fill="${color}" font-family="Inter,system-ui,sans-serif" font-size="12" font-weight="600" text-anchor="middle" transform="rotate(-24 160 85)">${safeWatermark}</text></svg>`
  );
  return `url("data:image/svg+xml,${svg}")`;
}

function WatermarkOverlay({ watermarkText, lightText = false }) {
  return (
    <div
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        pointerEvents: "none",
        zIndex: 4,
        backgroundImage: buildWatermarkSvgDataUrl(
          watermarkText,
          lightText ? "rgba(248, 250, 252, 0.16)" : "rgba(15, 23, 42, 0.14)"
        ),
        backgroundRepeat: "repeat",
        borderRadius: 10,
      }}
    />
  );
}

function drawWatermarkOnCanvas(ctx, width, height, text) {
  if (!text) return;
  ctx.save();
  // Reset any prior canvas scale transform (e.g., from PDF.js) so spacing stays uniform
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const scaleFactor = Math.max(1, Math.min(width, height) / 540);
  const fontSize = Math.round(13 * scaleFactor);
  ctx.font = `600 ${fontSize}px Inter, system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = "rgba(15, 23, 42, 0.18)";
  ctx.strokeStyle = "rgba(255, 255, 255, 0.28)";
  ctx.lineWidth = Math.max(1, scaleFactor * 0.8);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const stepX = Math.round(280 * scaleFactor);
  const stepY = Math.round(170 * scaleFactor);
  ctx.translate(width / 2, height / 2);
  ctx.rotate((-28 * Math.PI) / 180);
  for (let y = -height; y <= height; y += stepY) {
    for (let x = -width; x <= width; x += stepX) {
      ctx.strokeText(text, x, y);
      ctx.fillText(text, x, y);
    }
  }
  ctx.restore();
}

function ProtectedViewOnlyShell({ label, watermarkText, onCurtainChange, minimalOverlay = false, children }) {
  const [curtainReason, setCurtainReason] = useState("");
  const [holdLockEnabled, setHoldLockEnabled] = useState(false);
  const [holdingReveal, setHoldingReveal] = useState(false);

  const isShielded = Boolean(curtainReason) || (holdLockEnabled && !holdingReveal);
  const onCurtainChangeRef = useRef(onCurtainChange);
  onCurtainChangeRef.current = onCurtainChange;

  useEffect(() => {
    onCurtainChangeRef.current?.(isShielded);
  }, [isShielded]);

  useEffect(() => {
    const activateCurtain = (reason) => {
      setHoldingReveal(false);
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
    const onTouchCapture = (e) => {
      if (e.touches && e.touches.length >= 2) {
        activateCurtain("Multi-touch / screenshot gesture detected — protected view paused.");
      }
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
    window.addEventListener("touchstart", onTouchCapture, { capture: true, passive: true });
    window.addEventListener("touchmove", onTouchCapture, { capture: true, passive: true });
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);

    return () => {
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", clearFocusCurtain);
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      document.removeEventListener("freeze", onFreeze);
      window.removeEventListener("touchstart", onTouchCapture, true);
      window.removeEventListener("touchmove", onTouchCapture, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
    };
  }, []);

  const revealStart = () => {
    if (holdLockEnabled && !curtainReason) {
      setHoldingReveal(true);
    }
  };
  const revealStop = () => {
    if (holdingReveal) {
      setHoldingReveal(false);
    }
  };

  return (
    <div
      className="protected-no-capture"
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
      onCopy={(e) => e.preventDefault()}
      onCut={(e) => e.preventDefault()}
      onPointerDown={revealStart}
      onPointerUp={revealStop}
      onPointerCancel={revealStop}
      onPointerLeave={revealStop}
      onTouchEnd={revealStop}
      onTouchCancel={revealStop}
      style={{
        position: "relative",
        background: minimalOverlay ? "transparent" : "#0f172a",
        borderRadius: minimalOverlay ? 0 : 12,
        padding: minimalOverlay ? 0 : 12,
        overflow: "hidden",
      }}
    >
      {!minimalOverlay && (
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
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span>{watermarkText}</span>
            <button
              type="button"
              className={`btn btn-sm ${holdLockEnabled ? "btn-primary" : "btn-secondary"}`}
              style={{ padding: "3px 8px", fontSize: "0.7rem" }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                setHoldingReveal(false);
                setHoldLockEnabled((prev) => !prev);
              }}
              title="Require pressing and holding to view content on mobile or desktop"
            >
              {holdLockEnabled ? "Hold-to-View: ON" : "Hold-to-View: OFF"}
            </button>
          </div>
        </div>
      )}

      <div style={{ display: isShielded ? "none" : "block" }}>
        {children}
      </div>

      {isShielded && (
        <div
          onPointerDown={revealStart}
          onTouchStart={revealStart}
          style={{
            minHeight: 260,
            display: "grid",
            placeItems: "center",
            padding: 24,
            color: "#f8fafc",
            textAlign: "center",
            userSelect: "none",
          }}
        >
          <div style={{ maxWidth: 420 }}>
            <Lock size={28} style={{ margin: "0 auto 10px", display: "block", color: "#93c5fd" }} />
            <div style={{ fontWeight: 700, fontSize: "1rem", marginBottom: 6 }}>
              {curtainReason ? "Protected Content Hidden" : "Hold-to-View Shield Active"}
            </div>
            <p style={{ fontSize: "0.84rem", color: "#cbd5e1", margin: "0 0 14px" }}>
              {curtainReason ||
                "Press and hold inside this box to reveal content. Releasing immediately locks the screen again."}
            </p>
            {curtainReason && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setCurtainReason("")}
              >
                Resume View
              </button>
            )}
          </div>
        </div>
      )}

      {!minimalOverlay && (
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
      )}
      {propertiesOpen && (
        <FilePropertiesModal
          doc={doc}
          locationLabel={permission === "owner" ? "My Vault" : "Shared Access"}
          onClose={() => setPropertiesOpen(false)}
        />
      )}
    </div>
  );
}

function PdfCanvasViewer({ pdfBytes, watermarkText, protectedView = true, inLightbox = false, onRequestZoom, zoomLevel = 1 }) {
  const containerRef = useRef(null);
  const [rendering, setRendering] = useState(true);
  const [renderError, setRenderError] = useState("");
  const [pageCount, setPageCount] = useState(0);

  useEffect(() => {
    let active = true;
    let loadingTask = null;
    let pdfDoc = null;
    let currentRenderTask = null;
    const container = containerRef.current;

    async function renderPdfPages() {
      if (!pdfBytes || !container) return;
      setRendering(true);
      setRenderError("");
      try {
        loadingTask = pdfjsLib.getDocument({
          data: pdfBytes.slice(),
          useSystemFonts: true,
        });
        pdfDoc = await loadingTask.promise;
        if (!active) {
          if (typeof loadingTask?.destroy === "function") {
            await loadingTask.destroy().catch(() => {});
          }
          return;
        }
        container.innerHTML = "";
        setPageCount(pdfDoc.numPages);
        const outputScale = Math.min(window.devicePixelRatio || 1, 1.5);
        const baseWidth = Math.max(
          260,
          container.clientWidth ? container.clientWidth - 20 : (inLightbox ? 1160 : 680)
        );
        const availableWidth = inLightbox ? baseWidth * zoomLevel : baseWidth;
        const maxScale = inLightbox ? 2.6 * zoomLevel : 1.45;

        for (let pageNumber = 1; pageNumber <= pdfDoc.numPages; pageNumber += 1) {
          if (!active) break;
          const page = await pdfDoc.getPage(pageNumber);
          if (!active) break;
          const unitViewport = page.getViewport({ scale: 1 });
          const fitScale = Math.max(0.65, Math.min(maxScale, availableWidth / unitViewport.width));
          const baseViewport = page.getViewport({ scale: fitScale });
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.floor(baseViewport.width * outputScale));
          canvas.height = Math.max(1, Math.floor(baseViewport.height * outputScale));
          canvas.className = "viewer-pdf-page";
          canvas.style.aspectRatio = `${baseViewport.width} / ${baseViewport.height}`;
          if (protectedView) {
            canvas.style.pointerEvents = "none";
            canvas.style.userSelect = "none";
            canvas.style.webkitTouchCallout = "none";
          }

          const ctx = canvas.getContext("2d");
          const transform = outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : null;
          currentRenderTask = page.render({ canvasContext: ctx, transform, viewport: baseViewport });
          await currentRenderTask.promise;
          currentRenderTask = null;
          if (!active) break;

          if (protectedView) {
            drawWatermarkOnCanvas(ctx, canvas.width, canvas.height, `${watermarkText} • NO SCREENSHOT`);
          }
          container.appendChild(canvas);
          if (pageNumber === 1 && active) {
            setRendering(false);
          }
        }
      } catch (err) {
        if (active && err?.name !== "RenderingCancelledException") {
          setRenderError(err?.message || "Failed to render PDF preview.");
        }
      } finally {
        if (active) setRendering(false);
      }
    }

    renderPdfPages();
    return () => {
      active = false;
      if (currentRenderTask && typeof currentRenderTask.cancel === "function") {
        try {
          currentRenderTask.cancel();
        } catch {
          // Ignore already finished render tasks
        }
      }
      if (pdfDoc && typeof pdfDoc.cleanup === "function") {
        Promise.resolve(pdfDoc.cleanup()).catch(() => {});
      }
      if (loadingTask && typeof loadingTask.destroy === "function") {
        Promise.resolve(loadingTask.destroy()).catch(() => {});
      }
    };
  }, [pdfBytes, watermarkText, protectedView, inLightbox, zoomLevel]);

  const pdfBody = (
    <>
      {rendering && (
        <p style={{ color: protectedView ? "#cbd5e1" : "#64748b", fontSize: "0.85rem", margin: "0 0 8px" }}>
          Rendering {protectedView ? "protected " : ""}PDF pages...
        </p>
      )}
      {renderError && (
        <div className="alert alert-error">
          <span>{renderError}</span>
        </div>
      )}
      <div
        ref={containerRef}
        className={inLightbox ? "viewer-lightbox-scroll" : "viewer-media-scroll"}
        onClick={!inLightbox && onRequestZoom ? onRequestZoom : undefined}
        title={!inLightbox && onRequestZoom ? "Click PDF to zoom in full screen overlay" : undefined}
        style={{
          overflow: "auto",
          touchAction: protectedView ? "pan-y" : "auto",
          padding: inLightbox ? "14px" : "10px",
          background: inLightbox ? "rgba(15, 23, 42, 0.6)" : "#e2e8f0",
          borderRadius: 10,
          cursor: !inLightbox && onRequestZoom ? "zoom-in" : "default",
        }}
      />
    </>
  );

  if (!protectedView) {
    return (
      <div>
        {!inLightbox && (
          <div style={{ fontSize: "0.75rem", color: "#64748b", marginBottom: 8 }}>
            PDF Preview ({pageCount || "..."} page{pageCount === 1 ? "" : "s"})
          </div>
        )}
        {pdfBody}
      </div>
    );
  }

  return (
    <ProtectedViewOnlyShell
      label={`View-Only Protected PDF (${pageCount || "..."} page${pageCount === 1 ? "" : "s"})`}
      watermarkText={watermarkText}
      minimalOverlay={inLightbox}
    >
      {pdfBody}
    </ProtectedViewOnlyShell>
  );
}

function ProtectedViewOnlyImageViewer({ imageData, watermarkText, inLightbox = false, onRequestZoom, onToggleZoomScale, zoomLevel = 1 }) {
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
      minimalOverlay={inLightbox}
    >
      <div
        className="viewer-image-zoom-target"
        style={{
          textAlign: "center",
          display: "table",
          margin: "0 auto",
          cursor: !inLightbox && onRequestZoom ? "zoom-in" : inLightbox && onToggleZoomScale ? (zoomLevel > 1 ? "zoom-out" : "zoom-in") : "default",
        }}
        onClick={!inLightbox ? onRequestZoom : undefined}
        title={
          !inLightbox && onRequestZoom
            ? "Click image to zoom in to fit screen"
            : inLightbox && onToggleZoomScale
              ? (zoomLevel > 1 ? "Click to reset to Fit Screen" : "Click to zoom closer")
              : undefined
        }
      >
        {renderError && (
          <div className="alert alert-error">
            <span>{renderError}</span>
          </div>
        )}
        <canvas
          ref={canvasRef}
          className={inLightbox ? "viewer-lightbox-media" : "viewer-fit-media"}
          style={{
            borderRadius: inLightbox ? 10 : 8,
            display: "block",
            margin: "0 auto",
            pointerEvents: "none",
          }}
        />
      </div>
    </ProtectedViewOnlyShell>
  );
}

function ProtectedViewOnlyTextViewer({ textContent, watermarkText, inLightbox = false, onRequestZoom, zoomLevel = 1 }) {
  return (
    <ProtectedViewOnlyShell
      label="View-Only Protected Text (Copy, Print & App-Switch Blocked)"
      watermarkText={watermarkText}
      minimalOverlay={inLightbox}
    >
      <div
        style={{ position: "relative", cursor: !inLightbox && onRequestZoom ? "zoom-in" : "default" }}
        onClick={!inLightbox && onRequestZoom ? onRequestZoom : undefined}
        title={!inLightbox && onRequestZoom ? "Click to zoom text to fit screen" : undefined}
      >
        <pre
          className={inLightbox ? "viewer-pre viewer-lightbox-doc-scroll" : "viewer-pre"}
          style={{ margin: 0, fontSize: inLightbox ? `${(0.92 * zoomLevel).toFixed(2)}rem` : undefined }}
        >
          {textContent}
        </pre>
        <WatermarkOverlay watermarkText={watermarkText} lightText />
      </div>
    </ProtectedViewOnlyShell>
  );
}

function ProtectedViewOnlyVideoViewer({ mediaUrl, watermarkText, inLightbox = false }) {
  const videoRef = useRef(null);
  const handleCurtain = (shielded) => {
    if (shielded && videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
    }
  };

  return (
    <ProtectedViewOnlyShell
      label="View-Only Protected Video (Download & Capture Protected)"
      watermarkText={watermarkText}
      onCurtainChange={handleCurtain}
      minimalOverlay={inLightbox}
    >
      <div style={{ position: "relative", textAlign: "center" }}>
        <video
          ref={videoRef}
          src={mediaUrl}
          controls
          playsInline
          controlsList="nodownload noplaybackrate"
          disablePictureInPicture
          disableRemotePlayback
          onContextMenu={(e) => e.preventDefault()}
          className={inLightbox ? "viewer-lightbox-media" : "viewer-fit-media"}
          style={{
            width: "100%",
            borderRadius: 10,
            background: "#020617",
          }}
        />
        <WatermarkOverlay watermarkText={`${watermarkText} • NO CAPTURE`} lightText />
      </div>
    </ProtectedViewOnlyShell>
  );
}

function ProtectedViewOnlyAudioViewer({ mediaUrl, title, watermarkText, inLightbox = false }) {
  const audioRef = useRef(null);
  const handleCurtain = (shielded) => {
    if (shielded && audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
  };

  return (
    <ProtectedViewOnlyShell
      label="View-Only Protected Audio (Downloads Disabled)"
      watermarkText={watermarkText}
      onCurtainChange={handleCurtain}
      minimalOverlay={inLightbox}
    >
      <div
        style={{
          background: "#1e293b",
          borderRadius: 12,
          padding: inLightbox ? 32 : 20,
          textAlign: "center",
          minWidth: inLightbox ? "min(560px, 88vw)" : undefined,
        }}
      >
        <div style={{ color: "#e2e8f0", fontWeight: 600, fontSize: inLightbox ? "1.05rem" : "0.9rem", marginBottom: 14 }}>
          {title}
        </div>
        <audio
          ref={audioRef}
          src={mediaUrl}
          controls
          controlsList="nodownload"
          onContextMenu={(e) => e.preventDefault()}
          style={{ width: "100%" }}
        />
      </div>
    </ProtectedViewOnlyShell>
  );
}

function renderTextRuns(runs) {
  return runs.map((run, idx) => {
    let content = run.text;
    if (run.bold) content = <strong>{content}</strong>;
    if (run.italic) content = <em>{content}</em>;
    return <React.Fragment key={idx}>{content}</React.Fragment>;
  });
}

function OfficeDocumentViewer({ officeData, watermarkText, readOnlyProtected, inLightbox = false, onRequestZoom, zoomLevel = 1 }) {
  const [parsed, setParsed] = useState(null);
  const [parseError, setParseError] = useState("");
  const [parsing, setParsing] = useState(true);
  const [activeSheetIndex, setActiveSheetIndex] = useState(0);

  useEffect(() => {
    let active = true;
    async function parseDocument() {
      if (!officeData?.bytes) return;
      setParsing(true);
      setParseError("");
      setParsed(null);
      setActiveSheetIndex(0);
      try {
        if (officeData.mime === OFFICE_MIMES.WORD_MIME) {
          const blocks = await parseDocxBytes(officeData.bytes);
          if (active) setParsed({ kind: "docx", blocks });
        } else if (officeData.mime === OFFICE_MIMES.PPT_MIME) {
          const slides = await parsePptxBytes(officeData.bytes);
          if (active) setParsed({ kind: "pptx", slides });
        } else if (officeData.mime === OFFICE_MIMES.EXCEL_MIME) {
          const sheets = await parseXlsxBytes(officeData.bytes);
          if (active) setParsed({ kind: "xlsx", sheets });
        }
      } catch (err) {
        if (active) setParseError(err?.message || "Unable to parse Office document preview.");
      } finally {
        if (active) setParsing(false);
      }
    }
    parseDocument();
    return () => {
      active = false;
    };
  }, [officeData]);

  const bodyContent = (
    <div
      className={inLightbox ? "viewer-lightbox-doc-scroll" : "viewer-media-scroll"}
      onClick={
        !inLightbox && onRequestZoom
          ? (e) => {
              if (!e.target.closest("button")) onRequestZoom();
            }
          : undefined
      }
      title={!inLightbox && onRequestZoom ? "Click document to zoom in full screen overlay" : undefined}
      style={{
        position: "relative",
        background: "#ffffff",
        color: "#0f172a",
        borderRadius: 10,
        padding: inLightbox ? 24 : 18,
        overflowY: "auto",
        touchAction: readOnlyProtected ? "pan-y" : "auto",
        cursor: !inLightbox && onRequestZoom ? "zoom-in" : "default",
        fontSize: inLightbox ? `${Math.round(100 * zoomLevel)}%` : undefined,
      }}
    >
      {parsing && <p style={{ color: "#64748b", margin: 0 }}>Decoding document structure...</p>}
      {parseError && (
        <div className="alert alert-error">
          <span>{parseError}</span>
        </div>
      )}

      {!parsing && !parseError && parsed?.kind === "docx" && (
        parsed.blocks.length === 0 ? (
          <p style={{ color: "#64748b", margin: 0 }}>Document contains no readable text blocks.</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {parsed.blocks.map((block, idx) => {
              if (block.type === "h1") {
                return (
                  <h3 key={idx} style={{ margin: "6px 0 2px", fontSize: "1.15rem", fontWeight: 700 }}>
                    {renderTextRuns(block.runs)}
                  </h3>
                );
              }
              if (block.type === "h2") {
                return (
                  <h4 key={idx} style={{ margin: "4px 0 2px", fontSize: "1rem", fontWeight: 700, color: "#1e293b" }}>
                    {renderTextRuns(block.runs)}
                  </h4>
                );
              }
              if (block.type === "list") {
                return (
                  <div key={idx} style={{ paddingLeft: 16, fontSize: "0.9rem", lineHeight: 1.5 }}>
                    &bull; {renderTextRuns(block.runs)}
                  </div>
                );
              }
              if (block.type === "table") {
                return (
                  <div key={idx} style={{ overflowX: "auto" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.84rem" }}>
                      <tbody>
                        {block.rows.map((row, rIdx) => (
                          <tr key={rIdx}>
                            {row.map((cell, cIdx) => (
                              <td
                                key={cIdx}
                                style={{
                                  border: "1px solid #cbd5e1",
                                  padding: "6px 8px",
                                  background: rIdx === 0 ? "#f8fafc" : "#ffffff",
                                  fontWeight: rIdx === 0 ? 600 : 400,
                                }}
                              >
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              }
              return (
                <p key={idx} style={{ margin: 0, fontSize: "0.9rem", lineHeight: 1.6 }}>
                  {renderTextRuns(block.runs)}
                </p>
              );
            })}
          </div>
        )
      )}

      {!parsing && !parseError && parsed?.kind === "pptx" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {parsed.slides.map((slide) => (
            <div
              key={slide.slideNumber}
              style={{
                border: "1px solid #cbd5e1",
                borderRadius: 10,
                padding: 14,
                background: "#f8fafc",
              }}
            >
              <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "#4f46e5", marginBottom: 4 }}>
                SLIDE {slide.slideNumber} OF {parsed.slides.length}
              </div>
              <div style={{ fontWeight: 700, fontSize: "1rem", marginBottom: 6 }}>
                {slide.title}
              </div>
              {slide.bullets.length > 0 && (
                <ul style={{ margin: "0 0 6px", paddingLeft: 18, fontSize: "0.86rem", lineHeight: 1.55 }}>
                  {slide.bullets.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              )}
              {slide.notes.length > 0 && (
                <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px dashed #cbd5e1", fontSize: "0.78rem", color: "#475569" }}>
                  <strong>Speaker Notes:</strong> {slide.notes.join(" ")}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {!parsing && !parseError && parsed?.kind === "xlsx" && (
        <div>
          {parsed.sheets.length > 1 && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
              {parsed.sheets.map((sh, idx) => (
                <button
                  key={sh.name}
                  type="button"
                  className={`btn btn-sm ${idx === activeSheetIndex ? "btn-primary" : "btn-secondary"}`}
                  onClick={() => setActiveSheetIndex(idx)}
                >
                  {sh.name}
                </button>
              ))}
            </div>
          )}
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.82rem" }}>
              <tbody>
                {(parsed.sheets[activeSheetIndex]?.rows || []).map((row, rIdx) => (
                  <tr key={rIdx}>
                    {row.map((cell, cIdx) => (
                      <td
                        key={cIdx}
                        style={{
                          border: "1px solid #cbd5e1",
                          padding: "5px 8px",
                          background: rIdx === 0 ? "#f1f5f9" : "#ffffff",
                          fontWeight: rIdx === 0 ? 600 : 400,
                          whiteSpace: "nowrap",
                        }}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {readOnlyProtected && <WatermarkOverlay watermarkText={watermarkText} />}
    </div>
  );

  if (!readOnlyProtected) {
    return bodyContent;
  }

  const label =
    officeData?.mime === OFFICE_MIMES.PPT_MIME
      ? "View-Only Protected Presentation"
      : officeData?.mime === OFFICE_MIMES.EXCEL_MIME
        ? "View-Only Protected Spreadsheet"
        : "View-Only Protected Word Document";

  return (
    <ProtectedViewOnlyShell label={label} watermarkText={watermarkText} minimalOverlay={inLightbox}>
      {bodyContent}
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
  const [officeData, setOfficeData] = useState(null);
  const [textContent, setTextContent] = useState("");
  const [contentType, setContentType] = useState("");
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [mobileActionsOpen, setMobileActionsOpen] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [propertiesOpen, setPropertiesOpen] = useState(false);
  const [error, setError] = useState("");
  const mobileActionsRef = useRef(null);

  const openLightbox = () => {
    setZoomLevel(1);
    setLightboxOpen(true);
  };
  const closeLightbox = () => {
    setLightboxOpen(false);
    setZoomLevel(1);
  };
  const toggleImageZoom = () => {
    setZoomLevel((z) => (z > 1 ? 1 : 1.65));
  };

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        if (lightboxOpen) {
          closeLightbox();
        } else {
          onClose?.();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxOpen, onClose]);

  useEffect(() => {
    if (!mobileActionsOpen) return undefined;
    const closeOnOutsideTap = (event) => {
      if (!mobileActionsRef.current?.contains(event.target)) {
        setMobileActionsOpen(false);
      }
    };
    document.addEventListener("pointerdown", closeOnOutsideTap);
    return () => document.removeEventListener("pointerdown", closeOnOutsideTap);
  }, [mobileActionsOpen]);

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
  const docRef = useRef(doc);
  docRef.current = doc;

  useEffect(() => {
    let active = true;
    const abortController = new AbortController();

    async function loadDocument() {
      const currentDoc = docRef.current;
      setLoading(true);
      setError("");
      setTextContent("");
      setRawMedia(null);
      setBlobUrl("");
      setPdfBytes(null);
      setImageData(null);
      setOfficeData(null);
      try {
        const res = await fetch(viewEndpoint, {
          credentials: "include",
          headers: authHeaders(),
          signal: abortController.signal,
        });
        if (!res.ok) {
          const payload = await res.json().catch(() => ({}));
          throw new Error(payload.error || `Access refused (${res.status})`);
        }
        emitLiveSync({ path: viewEndpoint, method: "GET" });

        if (currentDoc.is_e2ee) {
          const cipherBuffer = await res.arrayBuffer();
          const dekBytes = await unwrapDocumentDek(currentDoc, {
            privateKey,
            userPublicKey: user?.public_key,
            linkSecret,
          });
          let plainBuffer;
          try {
            plainBuffer = await decryptFileBytes(
              cipherBuffer,
              currentDoc.encryption_iv,
              dekBytes,
              currentDoc.plaintext_sha256 || ""
            );
          } finally {
            dekBytes.fill(0);
          }

          if (!active) return;
          const safeMime = resolveSafeViewerMime(
            currentDoc.mime_type,
            currentDoc.original_filename
          );
          setContentType(safeMime);

          if (safeMime.startsWith("text/") || safeMime.includes("json")) {
            setTextContent(new TextDecoder().decode(plainBuffer));
          } else {
            setRawMedia({ bytes: new Uint8Array(plainBuffer), mime: safeMime });
          }
          return;
        }

        const headerMime = res.headers.get("content-type") || currentDoc.mime_type || "";
        const mime = resolveSafeViewerMime(
          headerMime === "application/octet-stream"
            ? (currentDoc.mime_type || headerMime)
            : headerMime,
          currentDoc.original_filename
        );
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
        if (active && err?.name !== "AbortError") setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    }

    loadDocument();

    return () => {
      active = false;
      abortController.abort();
    };
  }, [
    viewEndpoint,
    doc.id,
    doc.is_e2ee,
    doc.encryption_iv,
    doc.plaintext_sha256,
    doc.encrypted_dek,
    doc.owner_wrapped_dek,
    doc.key_sender_public_key,
    doc.mime_type,
    doc.original_filename,
    privateKey,
    user?.public_key,
    linkSecret,
  ]);

  // Synchronize presentation mode immediately if live permission toggles between view <-> download
  useEffect(() => {
    if (!rawMedia) {
      setBlobUrl("");
      setPdfBytes(null);
      setImageData(null);
      setOfficeData(null);
      return undefined;
    }

    const mime = rawMedia.mime || "";
    if (mime.includes("pdf")) {
      setBlobUrl("");
      setImageData(null);
      setOfficeData(null);
      setPdfBytes(rawMedia.bytes);
      return undefined;
    }
    if (!canDownload && mime.startsWith("image/")) {
      setBlobUrl("");
      setPdfBytes(null);
      setOfficeData(null);
      setImageData(rawMedia);
      return undefined;
    }
    if (isOfficeDocumentMime(mime)) {
      setBlobUrl("");
      setPdfBytes(null);
      setImageData(null);
      setOfficeData(rawMedia);
      return undefined;
    }

    setPdfBytes(null);
    setImageData(null);
    setOfficeData(null);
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
            setOfficeData(null);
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

    const stop = subscribeLivePolling(checkLiveAccess, { intervalMs: 1000 });
    return () => {
      active = false;
      stop();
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
  const isVideo = contentType.startsWith("video/");
  const isAudio = contentType.startsWith("audio/");
  const isOffice = isOfficeDocumentMime(contentType);
  const isText = contentType.startsWith("text/") || contentType.includes("json");
  const openedAtUtc = useMemo(
    () => new Date().toISOString().slice(0, 16).replace("T", " "),
    [doc?.id]
  );
  const viewerWatermark = `${user?.email || "TrustVault Viewer"} • ${openedAtUtc} UTC`;

  const renderActionItems = (mobile = false) => {
    const itemClass = mobile ? "btn btn-secondary btn-sm viewer-mobile-action" : "btn btn-secondary btn-sm";
    const closeMobileMenu = () => mobile && setMobileActionsOpen(false);
    return (
      <>
        {canDownload && (
          <button
            type="button"
            className={mobile ? "btn btn-emerald btn-sm viewer-mobile-action" : "btn btn-emerald btn-sm"}
            onClick={() => {
              handleDownload();
              closeMobileMenu();
            }}
            disabled={downloading}
          >
            <Download size={14} />
            {downloading ? "Decrypting..." : "Download"}
          </button>
        )}
        {!loading && !error && !isImage && (
          <button
            type="button"
            className={lightboxOpen ? "btn btn-primary btn-sm viewer-action-btn" : `${itemClass} viewer-action-btn`}
            onClick={() => {
              lightboxOpen ? closeLightbox() : openLightbox();
              closeMobileMenu();
            }}
            title="Open large zoomed overlay"
          >
            {lightboxOpen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            {lightboxOpen ? "Exit Zoom" : "Fit Screen"}
          </button>
        )}
        <button
          type="button"
          className={`${itemClass} viewer-action-btn`}
          onClick={() => {
            setPropertiesOpen(true);
            closeMobileMenu();
          }}
          title="View file properties"
        >
          <Info size={14} />
          Properties
        </button>
        <button
          type="button"
          className={mobile ? "btn btn-secondary btn-sm viewer-mobile-action" : "btn btn-secondary btn-sm viewer-close-btn"}
          onClick={() => {
            closeMobileMenu();
            onClose?.();
          }}
          aria-label="Close file viewer"
          title="Close file viewer"
        >
          <X size={16} />
          {mobile && "Close viewer"}
        </button>
      </>
    );
  };

  const renderFilePreview = ({ inLightbox = false } = {}) => {
    if (isText && !canDownload) {
      return (
        <ProtectedViewOnlyTextViewer
          textContent={textContent}
          watermarkText={viewerWatermark}
          inLightbox={inLightbox}
          onRequestZoom={openLightbox}
          zoomLevel={zoomLevel}
        />
      );
    }
    if (isText && canDownload) {
      return (
        <pre
          className={inLightbox ? "viewer-pre viewer-lightbox-doc-scroll" : "viewer-pre"}
          onClick={!inLightbox ? openLightbox : undefined}
          title={!inLightbox ? "Click text to zoom in to fit screen" : undefined}
          style={{
            cursor: !inLightbox ? "zoom-in" : "default",
            fontSize: inLightbox ? `${(0.92 * zoomLevel).toFixed(2)}rem` : undefined,
          }}
        >
          {textContent}
        </pre>
      );
    }
    if (isImage && !canDownload && imageData) {
      return (
        <ProtectedViewOnlyImageViewer
          imageData={imageData}
          watermarkText={viewerWatermark}
          inLightbox={inLightbox}
          onRequestZoom={openLightbox}
          onToggleZoomScale={toggleImageZoom}
          zoomLevel={zoomLevel}
        />
      );
    }
    if (isImage && canDownload && blobUrl) {
      return (
        <div
          className="viewer-image-zoom-target"
          style={{
            display: "table",
            margin: "0 auto",
            textAlign: "center",
            cursor: !inLightbox ? "zoom-in" : zoomLevel > 1 ? "zoom-out" : "zoom-in",
          }}
          onClick={!inLightbox ? openLightbox : undefined}
          title={!inLightbox ? "Click image to zoom in to fit screen" : zoomLevel > 1 ? "Click to reset to Fit Screen" : "Click to zoom closer"}
        >
          <img
            src={blobUrl}
            alt={doc.title}
            className={inLightbox ? "viewer-lightbox-media" : "viewer-fit-media"}
            style={{ borderRadius: inLightbox ? 10 : 12, display: "block", margin: "0 auto" }}
            draggable={canDownload}
          />
        </div>
      );
    }
    if (isPdf && pdfBytes) {
      return (
        <PdfCanvasViewer
          pdfBytes={pdfBytes}
          watermarkText={viewerWatermark}
          protectedView={!canDownload}
          inLightbox={inLightbox}
          onRequestZoom={openLightbox}
          zoomLevel={zoomLevel}
        />
      );
    }
    if (isVideo && !canDownload && blobUrl) {
      return (
        <ProtectedViewOnlyVideoViewer
          mediaUrl={blobUrl}
          watermarkText={viewerWatermark}
          inLightbox={inLightbox}
        />
      );
    }
    if (isVideo && canDownload && blobUrl) {
      return (
        <div style={{ textAlign: "center" }}>
          <video
            src={blobUrl}
            controls
            playsInline
            className={inLightbox ? "viewer-lightbox-media" : "viewer-fit-media"}
            style={{ width: "100%", borderRadius: 12, background: "#020617" }}
          />
        </div>
      );
    }
    if (isAudio && !canDownload && blobUrl) {
      return (
        <ProtectedViewOnlyAudioViewer
          mediaUrl={blobUrl}
          title={truncateDisplayName(doc.original_filename || doc.title, 36)}
          watermarkText={viewerWatermark}
          inLightbox={inLightbox}
        />
      );
    }
    if (isAudio && canDownload && blobUrl) {
      return (
        <div
          onClick={
            !inLightbox
              ? (e) => {
                  if (!e.target.closest("audio")) openLightbox();
                }
              : undefined
          }
          style={{
            padding: inLightbox ? 32 : "18px 12px",
            background: "#f8fafc",
            borderRadius: 12,
            minWidth: inLightbox ? "min(560px, 88vw)" : undefined,
            cursor: !inLightbox ? "zoom-in" : "default",
          }}
        >
          <audio src={blobUrl} controls style={{ width: "100%" }} />
        </div>
      );
    }
    if (isOffice && officeData) {
      return (
        <OfficeDocumentViewer
          officeData={officeData}
          watermarkText={viewerWatermark}
          readOnlyProtected={!canDownload}
          inLightbox={inLightbox}
          onRequestZoom={openLightbox}
          zoomLevel={zoomLevel}
        />
      );
    }
    return canDownload ? (
      <div className="alert alert-info">
        <span>
          Inline preview is not supported for MIME type <code>{contentType}</code>. Use the Download button above to retrieve this file.
        </span>
      </div>
    ) : (
      <ProtectedViewOnlyShell
        label="View-Only Protected File"
        watermarkText={viewerWatermark}
        minimalOverlay={inLightbox}
      >
        <div className="alert alert-info" style={{ margin: 0 }}>
          <span>
            Inline preview is not available for legacy/binary type <code>{contentType}</code> (for example legacy <code>.doc</code>/<code>.ppt</code>/<code>.xls</code>—re-save as <code>.docx</code>/<code>.pptx</code>/<code>.xlsx</code>/<code>.pdf</code> for zero-knowledge preview). Downloads remain disabled under View-Only permission.
          </span>
        </div>
      </ProtectedViewOnlyShell>
    );
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-panel modal-panel--wide">
        <div className="modal-header">
          <div style={{ minWidth: 0, flex: 1 }}>
            <h2 className="modal-title viewer-title-truncate" title={doc.title}>
              {truncateDisplayName(doc.title, 38)}
            </h2>
            <div className="viewer-title-meta" style={{ fontSize: "0.78rem", color: "#64748b", marginTop: 2, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <span className="viewer-filename-truncate" title={doc.original_filename}>
                {truncateDisplayName(doc.original_filename, 34)}
              </span>
              <span>&bull;</span>
              <span>{canDownload ? "Download Permitted" : "View-Only Mode (Downloads Disabled)"}</span>
              {permission !== "owner" && (
                <>
                  <span>&bull;</span>
                  <span style={{ color: "#16a34a", fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <span style={{ width: 7, height: 7, borderRadius: "50%", background: "#16a34a", display: "inline-block" }} />
                    Live Sync
                  </span>
                </>
              )}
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
          <div className="viewer-header-actions">
            <div className="viewer-header-actions-desktop">
              {renderActionItems()}
            </div>
            <div className="viewer-mobile-actions" ref={mobileActionsRef}>
              <button
                type="button"
                className="btn btn-secondary viewer-mobile-actions-toggle"
                onClick={() => setMobileActionsOpen((open) => !open)}
                aria-label="More file actions"
                aria-expanded={mobileActionsOpen}
                aria-haspopup="menu"
              >
                <MoreVertical size={20} />
              </button>
              {mobileActionsOpen && (
                <div className="viewer-mobile-actions-menu" role="menu">
                  {renderActionItems(true)}
                </div>
              )}
            </div>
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

          {!loading && !error && !lightboxOpen && renderFilePreview({ inLightbox: false })}
          {!loading && !error && lightboxOpen && (
            <div style={{ minHeight: 260, display: "grid", placeItems: "center", color: "#64748b", fontSize: "0.86rem" }}>
              Viewing zoomed overlay…
            </div>
          )}
        </div>
      </div>

      {!loading && !error && lightboxOpen && (
        <div
          className={`viewer-lightbox-backdrop ${isImage ? "viewer-lightbox-backdrop--image" : ""}`}
          role="dialog"
          aria-modal="true"
          style={{ "--lightbox-zoom": zoomLevel }}
          onClick={closeLightbox}
        >
          <div
            className="viewer-lightbox-topbar"
            onClick={(e) => {
              if (isImage) closeLightbox();
              e.stopPropagation();
            }}
          >
            <span className="viewer-lightbox-title" title={doc.title}>
              {truncateDisplayName(doc.title, 38)}
            </span>
            <ModalActionMenu label="Zoom and image actions">
              {(isImage || isPdf || isOffice || isText) && (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setZoomLevel((z) => Math.max(1, Number((z - 0.35).toFixed(2))))}
                    disabled={zoomLevel <= 1}
                    title="Zoom out"
                    aria-label="Zoom out"
                  >
                    <ZoomOut size={15} /> Zoom out
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setZoomLevel(1)}
                    title="Reset to Fit Screen"
                  >
                    {zoomLevel === 1 ? "Fit screen" : `Reset zoom (${Math.round(zoomLevel * 100)}%)`}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setZoomLevel((z) => Math.min(2.4, Number((z + 0.35).toFixed(2))))}
                    disabled={zoomLevel >= 2.4}
                    title="Zoom in"
                    aria-label="Zoom in"
                  >
                    <ZoomIn size={15} /> Zoom in
                  </button>
                </>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={closeLightbox}
                aria-label="Close zoomed overlay"
              >
                <X size={16} />
                Close
              </button>
            </ModalActionMenu>
          </div>
          <div
            className="viewer-lightbox-stage"
            onClick={(e) => {
              if (isImage) {
                const media = e.currentTarget.querySelector(".viewer-lightbox-media");
                const sourceWidth = media instanceof HTMLImageElement ? media.naturalWidth : media?.width;
                const sourceHeight = media instanceof HTMLImageElement ? media.naturalHeight : media?.height;
                const rect = media?.getBoundingClientRect();
                if (!rect || !sourceWidth || !sourceHeight) {
                  closeLightbox();
                  return;
                }

                const fitScale = Math.min(rect.width / sourceWidth, rect.height / sourceHeight);
                const photoWidth = sourceWidth * fitScale;
                const photoHeight = sourceHeight * fitScale;
                const photoLeft = rect.left + (rect.width - photoWidth) / 2;
                const photoTop = rect.top + (rect.height - photoHeight) / 2;
                const hitPhoto =
                  e.clientX >= photoLeft &&
                  e.clientX <= photoLeft + photoWidth &&
                  e.clientY >= photoTop &&
                  e.clientY <= photoTop + photoHeight;

                if (!hitPhoto) {
                  closeLightbox();
                  return;
                }
                toggleImageZoom();
                e.stopPropagation();
                return;
              }
              e.stopPropagation();
            }}
          >
            {renderFilePreview({ inLightbox: true })}
          </div>
        </div>
      )}
      {propertiesOpen && (
        <FilePropertiesModal
          doc={doc}
          locationLabel={permission === "owner" ? "My Vault" : "Shared Access"}
          onClose={() => setPropertiesOpen(false)}
        />
      )}
    </div>
  );
}
