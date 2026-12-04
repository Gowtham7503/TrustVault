import React, { useEffect, useRef, useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import {
  Camera,
  Cloud,
  FileText,
  LogOut,
  Search,
  Share2,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { api, apiUrl } from "../api/client";
import { useAuth } from "../context/AuthContext";

function DefaultPersonSvg({ size = 20 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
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
  searchPlaceholder = "Search folders, files, or audit records...",
}) {
  const { user, logout, setUser } = useAuth();
  const navigate = useNavigate();

  const [profileOpen, setProfileOpen] = useState(false);
  const [localSearch, setLocalSearch] = useState(searchValue);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState("");

  const profileRef = useRef(null);
  const avatarInputRef = useRef(null);

  useEffect(() => {
    setLocalSearch(searchValue);
  }, [searchValue]);

  useEffect(() => {
    if (!profileOpen) return undefined;
    const handleClickOutside = (e) => {
      if (profileRef.current && !profileRef.current.contains(e.target)) {
        setProfileOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === "Escape") setProfileOpen(false);
    };
    window.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("keydown", handleEsc);
    return () => {
      window.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleEsc);
    };
  }, [profileOpen]);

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
    <div className="app-shell">
      <header className="app-topbar">
        <div className="app-topbar-inner app-topbar-grid">
          {/* Left: TrustVault Brand Logo */}
          <Link to="/vault" className="brand-mark">
            <span className="brand-icon-circle brand-icon-circle--dark">
              <Cloud size={18} />
            </span>
            <span>TrustVault</span>
          </Link>

          {/* Middle: Centered Search Bar */}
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

          {/* Right: Profile Avatar Button + Overlay Menu */}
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
                      <label
                        htmlFor="profile-avatar-upload"
                        className="profile-photo-btn"
                      >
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
                  <div className="alert alert-error" style={{ margin: "0 0 10px", padding: "8px 10px", fontSize: "0.78rem" }}>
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
        </div>
      </header>

      <main className="app-main">{children}</main>
    </div>
  );
}
