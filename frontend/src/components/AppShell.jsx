import React, { useEffect, useRef, useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import {
  Camera,
  Cloud,
  FileText,
  FolderPlus,
  HardDrive,
  Lock,
  LogOut,
  Plus,
  Search,
  Share2,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { api, apiUrl } from "../api/client";
import { useAuth } from "../context/AuthContext";

function DefaultPersonSvg({ size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="8.5" r="4" fill="currentColor" />
      <path
        d="M4.5 19.5C5.6 15.8 8.5 14 12 14C15.5 14 18.4 15.8 19.5 19.5"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export default function AppShell({
  children,
  searchValue = "",
  onSearchChange,
  searchPlaceholder = "Search in TrustVault...",
  onNewFolder,
  onUploadFile,
  sidebarTree,
  sidebarStats,
  skipUnlockModal = false,
}) {
  const { user, logout, setUser, e2eeNeedsUnlock, unlockWithPassword } = useAuth();
  const navigate = useNavigate();

  const [profileOpen, setProfileOpen] = useState(false);
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [localSearch, setLocalSearch] = useState(searchValue);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState("");
  const [unlockPassword, setUnlockPassword] = useState("");
  const [unlockError, setUnlockError] = useState("");
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockDismissed, setUnlockDismissed] = useState(false);

  const profileRef = useRef(null);
  const newMenuRef = useRef(null);
  const avatarInputRef = useRef(null);

  useEffect(() => {
    setLocalSearch(searchValue);
  }, [searchValue]);

  useEffect(() => {
    if (!profileOpen && !newMenuOpen) return undefined;
    const handleClickOutside = (e) => {
      if (profileRef.current && !profileRef.current.contains(e.target)) {
        setProfileOpen(false);
      }
      if (newMenuRef.current && !newMenuRef.current.contains(e.target)) {
        setNewMenuOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === "Escape") {
        setProfileOpen(false);
        setNewMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("keydown", handleEsc);
    return () => {
      window.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleEsc);
    };
  }, [profileOpen, newMenuOpen]);

  const handleLogout = async () => {
    setProfileOpen(false);
    await logout();
    navigate("/login");
  };

  const handleSearchInput = (e) => {
    const val = e.target.value;
    setLocalSearch(val);
    onSearchChange?.(val);
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    if (!onSearchChange) {
      navigate("/vault");
    }
  };

  const handleAvatarUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAvatarBusy(true);
    setAvatarError("");
    try {
      const formData = new FormData();
      formData.append("avatar", file);
      const data = await api.uploadAvatar(formData);
      setUser(data.user);
    } catch (err) {
      setAvatarError(err.message);
    } finally {
      setAvatarBusy(false);
      if (avatarInputRef.current) avatarInputRef.current.value = "";
    }
  };

  const handleAvatarRemove = async () => {
    setAvatarBusy(true);
    setAvatarError("");
    try {
      const data = await api.removeAvatar();
      setUser(data.user);
    } catch (err) {
      setAvatarError(err.message);
    } finally {
      setAvatarBusy(false);
    }
  };

  const avatarSrc = user?.avatar_url ? apiUrl(user.avatar_url) : null;

  return (
    <div className="drive-shell">
      {/* TOP BAR: Logo (Left) | Centered Search (Middle) | Profile Avatar + Overlay (Right) */}
      <header className="drive-topbar">
        <div className="drive-topbar-left">
          <Link to="/vault" className="brand-mark">
            <span className="brand-icon-circle brand-icon-circle--dark">
              <Cloud size={18} />
            </span>
            <span>TrustVault</span>
          </Link>
        </div>

        <form className="topbar-search-form" onSubmit={handleSearchSubmit}>
          <Search size={16} className="topbar-search-icon" />
          <input
            type="text"
            className="topbar-search-input"
            placeholder={searchPlaceholder}
            value={onSearchChange ? searchValue : localSearch}
            onChange={handleSearchInput}
            aria-label="Search workspace"
          />
          {(onSearchChange ? searchValue : localSearch) && (
            <button
              type="button"
              className="topbar-search-clear"
              onClick={() => {
                setLocalSearch("");
                onSearchChange?.("");
              }}
              aria-label="Clear search"
            >
              <X size={14} />
            </button>
          )}
        </form>

        <div className="topbar-profile-wrap" ref={profileRef}>
          <button
            type="button"
            className={`profile-avatar-btn ${profileOpen ? "active" : ""}`}
            onClick={() => setProfileOpen((open) => !open)}
            aria-haspopup="menu"
            aria-expanded={profileOpen}
            title={user?.full_name || user?.email || "Account menu"}
          >
            {avatarSrc ? (
              <img
                src={avatarSrc}
                alt={user?.full_name || "Profile"}
                className="profile-avatar-img"
              />
            ) : (
              <span className="profile-person-svg">
                <DefaultPersonSvg size={20} />
              </span>
            )}
          </button>

          {profileOpen && (
            <div className="profile-overlay" role="menu">
              <div className="profile-overlay-header">
                <div className="profile-overlay-avatar-box">
                  {avatarSrc ? (
                    <img
                      src={avatarSrc}
                      alt={user?.full_name || "Profile"}
                      className="profile-overlay-img"
                    />
                  ) : (
                    <span className="profile-person-svg profile-person-svg--lg">
                      <DefaultPersonSvg size={28} />
                    </span>
                  )}
                </div>

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="profile-overlay-name">
                    {user?.full_name || "TrustVault User"}
                  </div>
                  <div className="profile-overlay-email">{user?.email}</div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 6 }}>
                    <span
                      className={`role-tag ${user?.role === "admin" ? "role-tag--admin" : ""}`}
                    >
                      {user?.role}
                    </span>
                    <input
                      ref={avatarInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="sr-only"
                      id="profile-avatar-upload"
                      onChange={handleAvatarUpload}
                    />
                    <label htmlFor="profile-avatar-upload" className="profile-photo-btn">
                      <Camera size={12} />
                      {avatarBusy ? "Saving..." : avatarSrc ? "Change" : "Upload Photo"}
                    </label>
                    {avatarSrc && (
                      <button
                        type="button"
                        className="profile-photo-remove"
                        onClick={handleAvatarRemove}
                        disabled={avatarBusy}
                        title="Remove profile photo"
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {avatarError && (
                <div
                  className="alert alert-error"
                  style={{ margin: "0 0 10px", padding: "8px 10px", fontSize: "0.78rem" }}
                >
                  {avatarError}
                </div>
              )}

              <div className="profile-overlay-divider" />

              <nav className="profile-overlay-nav" aria-label="Workspace pages">
                <NavLink
                  to="/vault"
                  onClick={() => setProfileOpen(false)}
                  className={({ isActive }) => `profile-nav-item ${isActive ? "active" : ""}`}
                >
                  <FileText size={16} />
                  <span>My Documents</span>
                </NavLink>
                <NavLink
                  to="/shared"
                  onClick={() => setProfileOpen(false)}
                  className={({ isActive }) => `profile-nav-item ${isActive ? "active" : ""}`}
                >
                  <Share2 size={16} />
                  <span>Shared With Me</span>
                </NavLink>
                <NavLink
                  to="/audit"
                  onClick={() => setProfileOpen(false)}
                  className={({ isActive }) => `profile-nav-item ${isActive ? "active" : ""}`}
                >
                  <ShieldCheck size={16} />
                  <span>Audit Trail</span>
                </NavLink>
              </nav>

              <div className="profile-overlay-divider" />

              <button
                type="button"
                className="profile-nav-item profile-nav-item--danger"
                onClick={handleLogout}
              >
                <LogOut size={16} />
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </div>
      </header>

      {/* DRIVE SKELETON BODY: Left Rail + Main White Rounded Surface */}
      <div className="drive-body">
        <aside className="drive-sidebar">
          <div className="drive-new-wrap" ref={newMenuRef}>
            <button
              type="button"
              className="drive-new-btn"
              onClick={() => {
                if (!onNewFolder && !onUploadFile) {
                  navigate("/vault");
                  return;
                }
                setNewMenuOpen((o) => !o);
              }}
            >
              <Plus size={18} />
              <span>New</span>
            </button>

            {newMenuOpen && (
              <div className="drive-new-menu" role="menu">
                {onNewFolder && (
                  <button
                    type="button"
                    className="fm-ctx-item"
                    onClick={() => {
                      setNewMenuOpen(false);
                      onNewFolder();
                    }}
                  >
                    <FolderPlus size={15} />
                    <span>New folder</span>
                  </button>
                )}
                {onUploadFile && (
                  <button
                    type="button"
                    className="fm-ctx-item"
                    onClick={() => {
                      setNewMenuOpen(false);
                      onUploadFile();
                    }}
                  >
                    <Upload size={15} />
                    <span>File upload</span>
                  </button>
                )}
              </div>
            )}
          </div>

          <nav className="drive-nav" aria-label="Vault navigation">
            <NavLink
              to="/vault"
              className={({ isActive }) => `drive-nav-item ${isActive ? "active" : ""}`}
            >
              <HardDrive size={16} />
              <span>My Vault</span>
            </NavLink>

            {sidebarTree && <div className="drive-tree-container">{sidebarTree}</div>}
          </nav>

          {sidebarStats && (() => {
            const usedBytes = sidebarStats.used_bytes || 0;
            const quotaBytes = sidebarStats.quota_bytes || 100 * 1024 * 1024;
            const maxFileBytes = sidebarStats.max_file_bytes || 10 * 1024 * 1024;
            const pct = Math.min(100, Math.round((usedBytes / quotaBytes) * 100));
            const fmtSize = (bytes) => {
              if (bytes <= 0) return "0 MB";
              if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
              return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
            };
            const quotaMb = Math.round(quotaBytes / (1024 * 1024));
            const maxFileMb = Math.round(maxFileBytes / (1024 * 1024));
            return (
              <div className="drive-storage-box">
                <div className="drive-storage-title">
                  <Cloud size={15} />
                  <span>Storage</span>
                </div>
                <div className="drive-storage-bar">
                  <div
                    className="drive-storage-fill"
                    style={{
                      width: `${pct}%`,
                      background: pct >= 90 ? "#dc2626" : undefined,
                    }}
                  />
                </div>
                <div className="drive-storage-meta">
                  {fmtSize(usedBytes)} of {quotaMb} MB used
                  <div style={{ marginTop: 2 }}>
                    Max {maxFileMb} MB/file &middot; {sidebarStats.total_owned} files
                  </div>
                  <div style={{ marginTop: 2, color: "#4b50ff", fontWeight: 600 }}>
                    AES-256-GCM E2EE
                  </div>
                </div>
              </div>
            );
          })()}
        </aside>

        <main className="drive-main-card">{children}</main>
      </div>

      {e2eeNeedsUnlock && !skipUnlockModal && !unlockDismissed && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-panel" style={{ maxWidth: 440 }}>
            <div className="modal-header">
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Lock size={18} color="#4b50ff" />
                <h2 className="modal-title">Unlock End-to-End Encrypted Vault</h2>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setUnlockDismissed(true)}
              >
                <X size={16} />
              </button>
            </div>
            <form
              className="modal-body"
              onSubmit={async (e) => {
                e.preventDefault();
                setUnlockError("");
                setUnlockBusy(true);
                try {
                  await unlockWithPassword(unlockPassword);
                  setUnlockPassword("");
                } catch (err) {
                  setUnlockError(err.message);
                } finally {
                  setUnlockBusy(false);
                }
              }}
            >
              <p style={{ margin: "0 0 12px", fontSize: "0.86rem", color: "#475569" }}>
                Your files are encrypted with unique AES-256-GCM keys wrapped locally. Enter your
                account password to unwrap your encryption key in this browser (never sent to the
                server).
              </p>
              {unlockError && (
                <div className="alert alert-error" style={{ marginBottom: 12 }}>
                  <span>{unlockError}</span>
                </div>
              )}
              <div className="form-field">
                <label className="form-label" htmlFor="e2ee-unlock-pw">
                  Account Password
                </label>
                <input
                  id="e2ee-unlock-pw"
                  type="password"
                  required
                  autoFocus
                  className="form-input"
                  placeholder="Enter your password"
                  value={unlockPassword}
                  onChange={(e) => setUnlockPassword(e.target.value)}
                />
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setUnlockDismissed(true)}
                >
                  Later
                </button>
                <button type="submit" className="btn btn-primary" disabled={unlockBusy}>
                  <Lock size={14} />
                  {unlockBusy ? "Unlocking..." : "Unlock Vault"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
