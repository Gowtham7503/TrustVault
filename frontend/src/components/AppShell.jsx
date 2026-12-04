import React from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { Cloud, FileText, LogOut, Share2, ShieldCheck } from "lucide-react";
import { useAuth } from "../context/AuthContext";

export default function AppShell({ children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate("/login");
  };

  return (
    <div className="app-shell">
      <header className="app-topbar">
        <div className="app-topbar-inner">
          <Link to="/" className="brand-mark">
            <span className="brand-icon-circle brand-icon-circle--dark">
              <Cloud size={18} />
            </span>
            <span>TrustVault</span>
          </Link>

          <nav className="app-nav-tabs" aria-label="Workspace navigation">
            <NavLink
              to="/vault"
              className={({ isActive }) => `app-nav-tab ${isActive ? "active" : ""}`}
            >
              <FileText size={16} />
              My Documents
            </NavLink>
            <NavLink
              to="/shared"
              className={({ isActive }) => `app-nav-tab ${isActive ? "active" : ""}`}
            >
              <Share2 size={16} />
              Shared With Me
            </NavLink>
            <NavLink
              to="/audit"
              className={({ isActive }) => `app-nav-tab ${isActive ? "active" : ""}`}
            >
              <ShieldCheck size={16} />
              Audit Trail
            </NavLink>
          </nav>

          <div className="app-user-area">
            <div className="user-pill">
              <span>{user?.full_name || user?.email}</span>
              <span
                className={`role-tag ${user?.role === "admin" ? "role-tag--admin" : ""}`}
              >
                {user?.role}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleLogout}
            >
              <LogOut size={14} />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="app-main">{children}</main>
    </div>
  );
}
