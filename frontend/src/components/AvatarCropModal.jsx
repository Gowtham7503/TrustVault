import React, { useCallback, useEffect, useRef, useState } from "react";
import { Check, RotateCcw, RotateCw, X, ZoomIn, ZoomOut } from "lucide-react";

const CROP_VIEWPORT = 260;
const EXPORT_SIZE = 512;
const MIN_ZOOM = 1;
const MAX_ZOOM = 3;

export default function AvatarCropModal({
  imageUrl,
  saving = false,
  error = "",
  onCancel,
  onConfirm,
}) {
  const [imgMeta, setImgMeta] = useState(null); // { width, height }

  const sanitizeImageUrl = useCallback((value) => {
    if (typeof value !== "string" || !value) return "";
    try {
      const parsed = new URL(value, window.location.origin);
      // For this flow we only expect local object URLs.
      if (parsed.protocol === "blob:") return value;
      // Optional safe fallback for inline images if ever needed.
      if (value.startsWith("data:image/")) return value;
      return "";
    } catch {
      return "";
    }
  }, []);

  const safeImageUrl = sanitizeImageUrl(imageUrl);
  const [loadError, setLoadError] = useState("");
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0); // 0, 90, 180, 270
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);

  const imgRef = useRef(null);
  const cropStageRef = useRef(null);
  const dragStartRef = useRef(null);

  useEffect(() => {
    setZoom(1);
    setRotation(0);
    setOffset({ x: 0, y: 0 });
    setImgMeta(null);
    setLoadError("");
  }, [imageUrl]);

  const effectiveDims = useCallback(
    (meta, rot) => {
      if (!meta) return { w: CROP_VIEWPORT, h: CROP_VIEWPORT };
      const quarterTurns = ((rot % 360) + 360) % 360;
      return quarterTurns === 90 || quarterTurns === 270
        ? { w: meta.height, h: meta.width }
        : { w: meta.width, h: meta.height };
    },
    []
  );

  const clampOffset = useCallback(
    (nextX, nextY, nextZoom, nextRot, meta = imgMeta) => {
      if (!meta) return { x: 0, y: 0 };
      const { w, h } = effectiveDims(meta, nextRot);
      const baseScale = Math.max(CROP_VIEWPORT / w, CROP_VIEWPORT / h);
      const drawnW = w * baseScale * nextZoom;
      const drawnH = h * baseScale * nextZoom;
      const maxPanX = Math.max(0, (drawnW - CROP_VIEWPORT) / 2);
      const maxPanY = Math.max(0, (drawnH - CROP_VIEWPORT) / 2);
      return {
        x: Math.min(maxPanX, Math.max(-maxPanX, nextX)),
        y: Math.min(maxPanY, Math.max(-maxPanY, nextY)),
      };
    },
    [imgMeta, effectiveDims]
  );

  const handleZoomChange = (nextVal) => {
    const clampedZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(nextVal)));
    setZoom(clampedZoom);
    setOffset((prev) => clampOffset(prev.x, prev.y, clampedZoom, rotation));
  };

  const handleRotate = () => {
    const nextRot = (rotation + 90) % 360;
    setRotation(nextRot);
    setOffset((prev) => clampOffset(prev.x, prev.y, zoom, nextRot));
  };

  const handleReset = () => {
    setZoom(1);
    setRotation(0);
    setOffset({ x: 0, y: 0 });
  };

  const handlePointerDown = (e) => {
    if (!imgMeta) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    dragStartRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      originX: offset.x,
      originY: offset.y,
    };
  };

  const handlePointerMove = (e) => {
    if (!dragging || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.startX;
    const dy = e.clientY - dragStartRef.current.startY;
    setOffset(
      clampOffset(
        dragStartRef.current.originX + dx,
        dragStartRef.current.originY + dy,
        zoom,
        rotation
      )
    );
  };

  const handlePointerUp = () => {
    setDragging(false);
    dragStartRef.current = null;
  };

  const handleWheelZoom = useCallback(
    (e) => {
      if (!imgMeta) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.12 : -0.12;
      const clampedZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number((zoom + delta).toFixed(2))));
      setZoom(clampedZoom);
      setOffset((prev) => clampOffset(prev.x, prev.y, clampedZoom, rotation));
    },
    [imgMeta, zoom, rotation, clampOffset]
  );

  useEffect(() => {
    const el = cropStageRef.current;
    if (!el) return undefined;
    el.addEventListener("wheel", handleWheelZoom, { passive: false });
    return () => el.removeEventListener("wheel", handleWheelZoom);
  }, [handleWheelZoom]);

  const handleSave = async () => {
    if (!imgRef.current || !imgMeta) return;
    const canvas = document.createElement("canvas");
    canvas.width = EXPORT_SIZE;
    canvas.height = EXPORT_SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const { w, h } = effectiveDims(imgMeta, rotation);
    const baseScale = Math.max(CROP_VIEWPORT / w, CROP_VIEWPORT / h);
    const ratio = EXPORT_SIZE / CROP_VIEWPORT;
    const totalScale = baseScale * zoom * ratio;

    ctx.clearRect(0, 0, EXPORT_SIZE, EXPORT_SIZE);
    ctx.save();
    ctx.translate(EXPORT_SIZE / 2 + offset.x * ratio, EXPORT_SIZE / 2 + offset.y * ratio);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.scale(totalScale, totalScale);
    ctx.drawImage(imgRef.current, -imgMeta.width / 2, -imgMeta.height / 2);
    ctx.restore();

    const exportBlob = (mime, quality) =>
      new Promise((resolve) => canvas.toBlob(resolve, mime, quality));

    let blob = await exportBlob("image/png");
    let filename = "profile-avatar.png";
    let mime = "image/png";

    // Keep well inside the backend 5 MB avatar limit if a high-detail photo exceeds 4.5 MB as PNG
    if (!blob || blob.size > 4.5 * 1024 * 1024) {
      blob = await exportBlob("image/jpeg", 0.92);
      filename = "profile-avatar.jpg";
      mime = "image/jpeg";
    }
    if (!blob) {
      setLoadError("Unable to export cropped image. Please try another photo.");
      return;
    }
    const croppedFile = new File([blob], filename, { type: mime });
    await onConfirm(croppedFile);
  };

  let drawW = CROP_VIEWPORT;
  let drawH = CROP_VIEWPORT;
  if (imgMeta) {
    const { w, h } = effectiveDims(imgMeta, rotation);
    const baseScale = Math.max(CROP_VIEWPORT / w, CROP_VIEWPORT / h);
    drawW = imgMeta.width * baseScale * zoom;
    drawH = imgMeta.height * baseScale * zoom;
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Edit and crop profile photo"
      onClick={() => !saving && onCancel()}
    >
      <div
        className="modal-panel"
        style={{ maxWidth: 440 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <h2 className="modal-title">Edit &amp; Crop Profile Photo</h2>
            <div style={{ fontSize: "0.78rem", color: "#64748b", marginTop: 2 }}>
              Drag to reposition, scroll or slide to zoom, and rotate before saving.
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onCancel}
            disabled={saving}
            aria-label="Cancel photo crop"
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14 }}>
          {(error || loadError) && (
            <div className="alert alert-error" style={{ width: "100%", marginBottom: 0 }}>
              {error || loadError}
            </div>
          )}

          <div
            ref={cropStageRef}
            className={`avatar-crop-stage ${dragging ? "is-dragging" : ""}`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          >
            <img
              ref={imgRef}
              src={safeImageUrl}
              alt="Crop preview"
              draggable={false}
              onLoad={(e) => {
                const nw = e.currentTarget.naturalWidth;
                const nh = e.currentTarget.naturalHeight;
                if (nw > 0 && nh > 0) {
                  setImgMeta({ width: nw, height: nh });
                } else {
                  setLoadError("Could not read image dimensions.");
                }
              }}
              onError={() => setLoadError("Unable to load selected image file.")}
              style={{
                width: drawW,
                height: drawH,
                transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px) rotate(${rotation}deg)`,
                opacity: imgMeta ? 1 : 0,
              }}
              className="avatar-crop-img"
            />
            <div className="avatar-crop-circle-mask" aria-hidden="true" />
          </div>

          <div className="avatar-crop-controls">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => handleZoomChange(zoom - 0.15)}
              disabled={saving || zoom <= MIN_ZOOM}
              title="Zoom out"
            >
              <ZoomOut size={14} />
            </button>
            <input
              type="range"
              min={MIN_ZOOM}
              max={MAX_ZOOM}
              step={0.02}
              value={zoom}
              onChange={(e) => handleZoomChange(e.target.value)}
              aria-label="Zoom profile photo"
              className="avatar-crop-slider"
              disabled={saving || !imgMeta}
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => handleZoomChange(zoom + 0.15)}
              disabled={saving || zoom >= MAX_ZOOM}
              title="Zoom in"
            >
              <ZoomIn size={14} />
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleRotate}
              disabled={saving || !imgMeta}
              title="Rotate 90 degrees"
            >
              <RotateCw size={14} />
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleReset}
              disabled={saving || !imgMeta}
              title="Reset crop"
            >
              <RotateCcw size={14} />
            </button>
          </div>
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onCancel}
            disabled={saving}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleSave}
            disabled={saving || !imgMeta || Boolean(loadError)}
          >
            <Check size={14} />
            {saving ? "Saving Photo..." : "Save Profile Photo"}
          </button>
        </div>
      </div>
    </div>
  );
}
