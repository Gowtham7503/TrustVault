import React, { useEffect, useRef, useState } from "react";
import { MoreVertical, X } from "lucide-react";

export default function ModalActionMenu({ children, label = "More actions", onClose, closeDisabled = false }) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef(null);
  const hasActions = React.Children.toArray(children).length > 0;

  useEffect(() => {
    if (!open) return undefined;
    const closeOnOutsidePointer = (event) => {
      if (!menuRef.current?.contains(event.target)) setOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  return (
    <div className="modal-actions-wrap" ref={menuRef}>
      <button
        type="button"
        className="btn btn-secondary modal-actions-close"
        onClick={onClose}
        disabled={closeDisabled}
        aria-label="Close dialog"
        title="Close"
      >
        <X size={18} />
      </button>
      {hasActions && (
        <button
          type="button"
          className="btn btn-secondary modal-actions-trigger"
          onClick={() => setOpen((value) => !value)}
          aria-label={label}
          aria-expanded={open}
          aria-haspopup="menu"
        >
          <MoreVertical size={19} />
        </button>
      )}
      {hasActions && open && (
        <div
          className="modal-actions-menu"
          role="menu"
          onClick={(event) => {
            if (event.target.closest("button")?.type === "submit") {
              window.setTimeout(() => setOpen(false), 0);
            } else {
              setOpen(false);
            }
          }}
        >
          {children}
        </div>
      )}
    </div>
  );
}
