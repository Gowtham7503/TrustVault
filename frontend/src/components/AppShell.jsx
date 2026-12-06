import React, { useEffect, useRef, useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import {
  Bell,
  Camera,
  Cloud,
  Crop,
  FileText,
  FolderPlus,
  HardDrive,
  KeyRound,
  Lock,
  LogOut,
  Menu,
  MonitorSmartphone,
  Plus,
  Search,
  Share2,
  ShieldCheck,
  Trash2,
  Upload,
  User,
  X,
} from "lucide-react";
import { api, apiUrl, authHeaders } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { subscribeLivePolling } from "../utils/liveSync";
import AvatarCropModal from "./AvatarCropModal";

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
}) {
  const { user, logout, setUser, changePassword, refreshMe } = useAuth();
  const navigate = useNavigate();

  const [profileOpen, setProfileOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [localSearch, setLocalSearch] = useState(searchValue);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState("");
  const [avatarBlobUrl, setAvatarBlobUrl] = useState(null);
  const [profileViewOpen, setProfileViewOpen] = useState(false);
  const [cropTarget, setCropTarget] = useState(null); // { url, revokeOnClose }

  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [sessions, setSessions] = useState([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionsError, setSessionsError] = useState("");

  const [passwordOpen, setPasswordOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState("");
  const [passwordSuccess, setPasswordSuccess] = useState("");

  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [clearingNotifications, setClearingNotifications] = useState(false);
  const dismissedNotifIdsRef = useRef(new Set());

  const loadNotifications = React.useCallback(async () => {
    if (!user) return;
    try {
      const data = await api.listNotifications();
      const visible = (data.notifications || []).filter(
        (n) => !dismissedNotifIdsRef.current.has(n.id)
      );
      const unread = visible.filter((n) => !n.is_read && n.is_active_share).length;
      setNotifications(visible);
      setUnreadCount(unread);
    } catch (err) {
      if (err?.status === 401) {
        refreshMe?.();
      }
    }
  }, [user, refreshMe]);

  useEffect(() => {
    if (!user) return undefined;
    loadNotifications();
    return subscribeLivePolling(loadNotifications, { intervalMs: 2000 });
  }, [user, loadNotifications]);

  const handleOpenNotification = async (notif) => {
    try {
      if (!notif.is_read) {
        await api.markNotificationRead(notif.id);
      }
    } catch {
      // Ignore mark-read errors and proceed
    }
    setProfileOpen(false);
    await loadNotifications();
    if (notif.document_id) {
      navigate(`/shared?doc=${encodeURIComponent(notif.document_id)}`);
    } else {
      navigate("/shared");
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await api.markAllNotificationsRead();
      await loadNotifications();
    } catch {
      // Ignore
    }
  };

  const handleClearNotifications = async () => {
    if (clearingNotifications || notifications.length === 0) return;
    setClearingNotifications(true);
    try {
      await api.clearNotifications();
      dismissedNotifIdsRef.current.clear();
      setNotifications([]);
      setUnreadCount(0);
    } catch (err) {
      // Fallback if remote backend hasn't deployed DELETE /api/notifications yet
      if (!err?.status || err.status === 404 || err.status === 405) {
        notifications.forEach((n) => dismissedNotifIdsRef.current.add(n.id));
        try {
          await api.markAllNotificationsRead();
        } catch {
          // Ignore secondary error
        }
        setNotifications([]);
        setUnreadCount(0);
      }
    } finally {
      setClearingNotifications(false);
    }
  };

  const openSessionsModal = async () => {
    setProfileOpen(false);
    setSessionsOpen(true);
    setSessionsLoading(true);
    setSessionsError("");
    try {
      const data = await api.listSessions();
      setSessions(data.sessions || []);
    } catch (err) {
      setSessionsError(err.message);
    } finally {
      setSessionsLoading(false);
    }
  };

  const handleRevokeSession = async (sessionId) => {
    setSessionsError("");
    try {
      await api.revokeSession(sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    } catch (err) {
      setSessionsError(err.message);
    }
  };

  const handleRevokeOthers = async () => {
    setSessionsError("");
    try {
      await api.revokeOtherSessions();
      const data = await api.listSessions();
      setSessions(data.sessions || []);
    } catch (err) {
      setSessionsError(err.message);
    }
  };

  const openPasswordModal = () => {
    setProfileOpen(false);
    setPasswordOpen(true);
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setPasswordError("");
    setPasswordSuccess("");
  };

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    setPasswordError("");
    setPasswordSuccess("");
    if (newPassword !== confirmPassword) {
      setPasswordError("New passwords do not match.");
      return;
    }
    setPasswordBusy(true);
    try {
      await changePassword(currentPassword, newPassword);
      setPasswordSuccess("Password updated and E2EE key bundle re-wrapped. Other sessions were revoked.");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      setPasswordError(err.message);
    } finally {
      setPasswordBusy(false);
    }
  };

  useEffect(() => {
    if (!user?.avatar_url) {
      setAvatarBlobUrl(null);
      return undefined;
    }
    let active = true;
    let objUrl = "";
    fetch(apiUrl(user.avatar_url), {
      credentials: "include",
      headers: authHeaders(),
    })
      .then((r) => (r.ok ? r.blob() : null))
      .then((blob) => {
        if (!active || !blob) return;
        objUrl = URL.createObjectURL(blob);
        setAvatarBlobUrl(objUrl);
      })
      .catch(() => {
        if (active) setAvatarBlobUrl(null);
      });
    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [user?.avatar_url]);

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

  const closeCropModal = () => {
    setCropTarget((prev) => {
      if (prev?.revokeOnClose && prev?.url) {
        URL.revokeObjectURL(prev.url);
      }
      return null;
    });
  };

  useEffect(() => {
    return () => {
      if (cropTarget?.revokeOnClose && cropTarget?.url) {
        URL.revokeObjectURL(cropTarget.url);
      }
    };
  }, [cropTarget]);

  const handleAvatarUpload = (e) => {
    const file = e.target.files?.[0];
    if (avatarInputRef.current) avatarInputRef.current.value = "";
    if (!file) return;
    if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type || "")) {
      setAvatarError("Please choose a PNG, JPG, WEBP, or GIF image.");
      return;
    }
    setAvatarError("");
    const objUrl = URL.createObjectURL(file);
    setProfileOpen(false);
    setCropTarget({ url: objUrl, revokeOnClose: true });
  };

  const handleCroppedAvatarSave = async (croppedFile) => {
    setAvatarBusy(true);
    setAvatarError("");
    try {
      const formData = new FormData();
      formData.append("avatar", croppedFile);
      const data = await api.uploadAvatar(formData);
      setUser(data.user);
      closeCropModal();
    } catch (err) {
      setAvatarError(err.message);
    } finally {
      setAvatarBusy(false);
    }
  };

  const openCropExistingAvatar = () => {
    if (!avatarBlobUrl) return;
    setAvatarError("");
    setProfileOpen(false);
    setCropTarget({ url: avatarBlobUrl, revokeOnClose: false });
  };

  const openProfileView = () => {
    setProfileOpen(false);
    setProfileViewOpen(true);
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

  const avatarSrc = avatarBlobUrl;

  return (
    <div className="drive-shell">
      {/* TOP BAR: Logo (Left) | Centered Search (Middle) | Profile Avatar + Overlay (Right) */}
      <header className="drive-topbar">
        <div className="drive-topbar-left">
          <button
            type="button"
            className="drive-mobile-nav-toggle"
            onClick={() => setMobileNavOpen((open) => !open)}
            aria-label={mobileNavOpen ? "Close navigation" : "Open navigation"}
            aria-expanded={mobileNavOpen}
            aria-controls="drive-sidebar"
          >
            {mobileNavOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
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
          <input
            ref={avatarInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="sr-only"
            id="profile-avatar-upload"
            onChange={handleAvatarUpload}
          />
          <button
            type="button"
            className={`profile-avatar-btn ${profileOpen ? "active" : ""}`}
            style={{ position: "relative" }}
            onClick={() => {
              const next = !profileOpen;
              setProfileOpen(next);
              if (next) loadNotifications();
            }}
            aria-haspopup="menu"
            aria-expanded={profileOpen}
            title={
              unreadCount > 0
                ? `${user?.full_name || user?.email || "Account menu"} (${unreadCount} unread shared notification${unreadCount === 1 ? "" : "s"})`
                : user?.full_name || user?.email || "Account menu"
            }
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
          {unreadCount > 0 && (
            <span
              aria-label={`${unreadCount} unread notifications`}
              style={{
                position: "absolute",
                top: -5,
                right: -5,
                minWidth: 19,
                height: 19,
                padding: "0 5px",
                borderRadius: 999,
                background: "#ef4444",
                color: "#ffffff",
                fontSize: "0.68rem",
                fontWeight: 700,
                lineHeight: "19px",
                textAlign: "center",
                boxShadow: "0 0 0 2px #ffffff",
                pointerEvents: "none",
                zIndex: 5,
              }}
            >
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}

          {profileOpen && (
            <div className="profile-overlay" role="menu">
              <div className="profile-overlay-header">
                <button
                  type="button"
                  className="profile-overlay-avatar-box profile-overlay-avatar-trigger"
                  onClick={openProfileView}
                  title="View full profile"
                  aria-label="View full profile"
                >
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
                </button>

                <div style={{ flex: 1, minWidth: 0 }}>
                  <button
                    type="button"
                    className="profile-overlay-summary-btn"
                    onClick={openProfileView}
                    title="View profile details"
                  >
                    <div className="profile-overlay-name">
                      {user?.full_name || "TrustVault User"}
                    </div>
                    <div className="profile-overlay-email">{user?.email}</div>
                  </button>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                    <span
                      className={`role-tag ${user?.role === "admin" ? "role-tag--admin" : ""}`}
                    >
                      {user?.role}
                    </span>
                    <label htmlFor="profile-avatar-upload" className="profile-photo-btn">
                      <Camera size={12} />
                      {avatarBusy ? "Saving..." : avatarSrc ? "Change" : "Upload Photo"}
                    </label>
                    {avatarSrc && (
                      <button
                        type="button"
                        className="profile-photo-btn"
                        style={{ border: "none" }}
                        onClick={openCropExistingAvatar}
                        disabled={avatarBusy}
                        title="Crop & adjust current photo"
                      >
                        <Crop size={12} />
                        Crop
                      </button>
                    )}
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
                <button
                  type="button"
                  className="profile-nav-item"
                  onClick={openProfileView}
                >
                  <User size={16} />
                  <span>View Profile</span>
                </button>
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
                  style={{ justifyContent: "space-between" }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                    <Share2 size={16} />
                    <span>Shared With Me</span>
                  </span>
                  {unreadCount > 0 && (
                    <span
                      style={{
                        background: "#eef2ff",
                        color: "#4338ca",
                        borderRadius: 999,
                        padding: "1px 7px",
                        fontSize: "0.7rem",
                        fontWeight: 700,
                      }}
                    >
                      {unreadCount} new
                    </span>
                  )}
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

              <div style={{ padding: "2px 2px 6px" }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    fontSize: "0.74rem",
                    fontWeight: 700,
                    color: "#64748b",
                    textTransform: "uppercase",
                    padding: "4px 6px",
                  }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <Bell size={12} />
                    Notifications
                  </span>
                  {(unreadCount > 0 || notifications.length > 0) && (
                    <div style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={handleMarkAllRead}
                          style={{
                            background: "none",
                            border: "none",
                            color: "#4b50ff",
                            fontSize: "0.72rem",
                            fontWeight: 600,
                            cursor: "pointer",
                            padding: 0,
                          }}
                        >
                          Mark all read
                        </button>
                      )}
                      {notifications.length > 0 && (
                        <button
                          type="button"
                          onClick={handleClearNotifications}
                          disabled={clearingNotifications}
                          style={{
                            background: "none",
                            border: "none",
                            color: "#dc2626",
                            fontSize: "0.72rem",
                            fontWeight: 600,
                            cursor: clearingNotifications ? "default" : "pointer",
                            padding: 0,
                            opacity: clearingNotifications ? 0.6 : 1,
                          }}
                          title="Clear all notifications"
                        >
                          {clearingNotifications ? "Clearing..." : "Clear all"}
                        </button>
                      )}
                    </div>
                  )}
                </div>
                {notifications.length === 0 ? (
                  <div style={{ fontSize: "0.76rem", color: "#94a3b8", padding: "4px 6px" }}>
                    No shared file alerts yet.
                  </div>
                ) : (
                  <div style={{ display: "grid", gap: 4, maxHeight: 150, overflowY: "auto", padding: "2px 0" }}>
                    {notifications.slice(0, 5).map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => handleOpenNotification(n)}
                        style={{
                          textAlign: "left",
                          padding: "7px 8px",
                          borderRadius: 8,
                          border: "1px solid #e2e8f0",
                          background: n.is_read ? "#ffffff" : "#eef2ff",
                          cursor: "pointer",
                          width: "100%",
                        }}
                      >
                        <div style={{ fontSize: "0.76rem", fontWeight: n.is_read ? 500 : 700, color: "#0f172a", lineHeight: 1.3 }}>
                          {n.message}
                        </div>
                        <div style={{ fontSize: "0.68rem", color: "#64748b", marginTop: 2 }}>
                          {n.is_active_share ? "Click to open in Shared With Me" : "Access revoked"}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="profile-overlay-divider" />

              <button type="button" className="profile-nav-item" onClick={openSessionsModal}>
                <MonitorSmartphone size={16} />
                <span>Active Sessions</span>
              </button>
              <button type="button" className="profile-nav-item" onClick={openPasswordModal}>
                <KeyRound size={16} />
                <span>Change Password</span>
              </button>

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

      {mobileNavOpen && (
        <button
          type="button"
          className="drive-mobile-nav-backdrop"
          onClick={() => setMobileNavOpen(false)}
          aria-label="Close navigation"
        />
      )}

      {/* DRIVE SKELETON BODY: Left Rail + Main White Rounded Surface */}
      <div className="drive-body">
        <aside
          id="drive-sidebar"
          className={`drive-sidebar ${mobileNavOpen ? "is-mobile-open" : ""}`}
          onClick={(event) => {
            if (event.target.closest("a, .fm-tree-btn, .fm-ctx-item")) {
              setMobileNavOpen(false);
            }
          }}
        >
          <button
            type="button"
            className="drive-mobile-nav-close"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation"
          >
            <X size={18} />
            <span>Close navigation</span>
          </button>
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

            <NavLink
              to="/trash"
              className={({ isActive }) => `drive-nav-item ${isActive ? "active" : ""}`}
              style={{ marginTop: 6, justifyContent: "space-between" }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                <Trash2 size={16} />
                <span>Trash Bin</span>
              </span>
              {(sidebarStats?.trashed_count || 0) > 0 && (
                <span
                  style={{
                    background: "#fee2e2",
                    color: "#b91c1c",
                    borderRadius: 999,
                    padding: "1px 7px",
                    fontSize: "0.7rem",
                    fontWeight: 700,
                  }}
                >
                  {sidebarStats.trashed_count}
                </span>
              )}
            </NavLink>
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
                    Zero-Trust E2EE
                  </div>
                </div>
              </div>
            );
          })()}
        </aside>

        <main className="drive-main-card">{children}</main>
      </div>

      {sessionsOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Active sessions">
          <div className="modal-panel">
            <div className="modal-header">
              <div>
                <h2 className="modal-title">Active Sessions</h2>
                <p style={{ fontSize: "0.82rem", color: "#64748b", marginTop: 2 }}>
                  Review devices signed into your account and revoke any unrecognized session.
                </p>
              </div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSessionsOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              {sessionsError && <div className="alert alert-error">{sessionsError}</div>}
              {sessionsLoading ? (
                <p style={{ color: "#64748b" }}>Loading sessions...</p>
              ) : sessions.length === 0 ? (
                <p style={{ color: "#64748b" }}>No active sessions found.</p>
              ) : (
                <div style={{ display: "grid", gap: 10 }}>
                  {sessions.map((s) => (
                    <div
                      key={s.id}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 12,
                        padding: "10px 12px",
                        border: "1px solid #e2e8f0",
                        borderRadius: 10,
                        background: s.is_current ? "#f0fdf4" : "#ffffff",
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: "0.88rem", color: "#0f172a" }}>
                          {s.is_current ? "Current Session" : `Session ${s.id.slice(0, 8)}`}
                        </div>
                        <div style={{ fontSize: "0.75rem", color: "#64748b", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          IP: {s.ip_address || "unknown"} &bull; {s.user_agent || "Unknown device"}
                        </div>
                        <div style={{ fontSize: "0.72rem", color: "#94a3b8" }}>
                          Expires {s.expires_at ? new Date(s.expires_at).toLocaleString() : "—"}
                        </div>
                      </div>
                      {s.is_current ? (
                        <span className="badge badge-view">Active</span>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => handleRevokeSession(s.id)}
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="modal-footer" style={{ justifyContent: "space-between" }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleRevokeOthers}
                disabled={sessionsLoading || sessions.filter((s) => !s.is_current).length === 0}
              >
                Sign out other devices
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSessionsOpen(false)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {passwordOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Change password">
          <div className="modal-panel">
            <div className="modal-header">
              <h2 className="modal-title">Change Password</h2>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPasswordOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handlePasswordSubmit}>
              <div className="modal-body">
                {passwordError && <div className="alert alert-error">{passwordError}</div>}
                {passwordSuccess && <div className="alert alert-success">{passwordSuccess}</div>}
                <div className="form-field">
                  <label className="form-label" htmlFor="cur-pw-input">Current Password</label>
                  <input
                    id="cur-pw-input"
                    type="password"
                    className="form-input"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    required
                  />
                </div>
                <div className="form-field">
                  <label className="form-label" htmlFor="new-pw-input">New Password (min 8 characters)</label>
                  <input
                    id="new-pw-input"
                    type="password"
                    className="form-input"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    minLength={8}
                    required
                  />
                </div>
                <div className="form-field" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="cfm-pw-input">Confirm New Password</label>
                  <input
                    id="cfm-pw-input"
                    type="password"
                    className="form-input"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    minLength={8}
                    required
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPasswordOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary btn-sm" disabled={passwordBusy}>
                  {passwordBusy ? "Updating..." : "Update Password"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {profileViewOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="User Profile"
          onClick={() => setProfileViewOpen(false)}
        >
          <div
            className="modal-panel"
            style={{ maxWidth: 460 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2 className="modal-title">Your Profile</h2>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setProfileViewOpen(false)}
                aria-label="Close profile view"
              >
                <X size={16} />
              </button>
            </div>
            <div className="modal-body" style={{ textAlign: "center" }}>
              {avatarError && (
                <div className="alert alert-error" style={{ textAlign: "left", marginBottom: 14 }}>
                  {avatarError}
                </div>
              )}

              <div className="profile-view-avatar-wrap">
                {avatarSrc ? (
                  <img
                    src={avatarSrc}
                    alt={user?.full_name || "Profile"}
                    className="profile-view-avatar-img"
                  />
                ) : (
                  <span className="profile-person-svg">
                    <DefaultPersonSvg size={58} />
                  </span>
                )}
              </div>

              <h3 style={{ margin: "14px 0 4px", fontSize: "1.18rem", color: "#0f172a" }}>
                {user?.full_name || "TrustVault User"}
              </h3>
              <div style={{ fontSize: "0.86rem", color: "#64748b" }}>{user?.email}</div>

              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  marginTop: 10,
                  flexWrap: "wrap",
                  justifyContent: "center",
                }}
              >
                <span className={`role-tag ${user?.role === "admin" ? "role-tag--admin" : ""}`}>
                  {user?.role}
                </span>
                {user?.public_key && (
                  <span className="badge badge-view">
                    <Lock size={11} />
                    E2EE Active
                  </span>
                )}
                {user?.created_at && (
                  <span style={{ fontSize: "0.76rem", color: "#64748b" }}>
                    Member since {new Date(user.created_at).toLocaleDateString()}
                  </span>
                )}
              </div>

              <div className="profile-view-photo-actions">
                <label htmlFor="profile-avatar-upload" className="btn btn-primary btn-sm" style={{ cursor: "pointer" }}>
                  <Camera size={14} />
                  {avatarSrc ? "Upload New Photo" : "Upload Photo"}
                </label>
                {avatarSrc && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={openCropExistingAvatar}
                    disabled={avatarBusy}
                  >
                    <Crop size={14} />
                    Crop &amp; Edit Photo
                  </button>
                )}
                {avatarSrc && (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={handleAvatarRemove}
                    disabled={avatarBusy}
                  >
                    <Trash2 size={14} />
                    Remove
                  </button>
                )}
              </div>
            </div>
            <div className="modal-footer" style={{ justifyContent: "space-between" }}>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setProfileViewOpen(false);
                    openSessionsModal();
                  }}
                >
                  <MonitorSmartphone size={14} />
                  Sessions
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setProfileViewOpen(false);
                    openPasswordModal();
                  }}
                >
                  <KeyRound size={14} />
                  Password
                </button>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setProfileViewOpen(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {cropTarget && (
        <AvatarCropModal
          imageUrl={cropTarget.url}
          saving={avatarBusy}
          error={avatarError}
          onCancel={closeCropModal}
          onConfirm={handleCroppedAvatarSave}
        />
      )}
    </div>
  );
}
