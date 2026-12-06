import React, { useState } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Cloud, Lock, LogOut } from "lucide-react";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { extractShareSecretFromHash } from "./utils/e2ee";
import AuditPage from "./pages/AuditPage";
import AuthPage from "./pages/AuthPage";
import LandingPage from "./pages/LandingPage";
import LanSharePage from "./pages/LanSharePage";
import ShareLinkPage from "./pages/ShareLinkPage";
import SharedPage from "./pages/SharedPage";
import VaultPage from "./pages/VaultPage";

function VaultUnlockGate() {
  const { user, unlockWithPassword, logout } = useAuth();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await unlockWithPassword(password);
      setPassword("");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        padding: 20,
        background: "#f3f5fc",
      }}
    >
      <div className="modal-panel" style={{ maxWidth: 440, width: "100%" }}>
        <div className="modal-header">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span className="brand-badge" style={{ width: 32, height: 32 }}>
              <Cloud size={16} />
            </span>
            <div>
              <h2 className="modal-title" style={{ fontSize: "1.05rem" }}>
                Unlock Encrypted Vault
              </h2>
              <div style={{ fontSize: "0.76rem", color: "#64748b" }}>{user?.email}</div>
            </div>
          </div>
        </div>
        <form className="modal-body" onSubmit={handleSubmit}>
          <p style={{ margin: "0 0 14px", fontSize: "0.86rem", color: "#475569", lineHeight: 1.5 }}>
            Your documents are protected with client-side end-to-end encryption. Enter your
            password to unwrap your vault key locally before viewing or uploading files.
          </p>
          {error && (
            <div className="alert alert-error" style={{ marginBottom: 12 }}>
              <span>{error}</span>
            </div>
          )}
          <div className="form-field">
            <label className="form-label" htmlFor="vault-gate-password">
              Account Password
            </label>
            <input
              id="vault-gate-password"
              type="password"
              required
              autoFocus
              className="form-input"
              placeholder="Enter your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={logout}
            >
              <LogOut size={14} />
              Sign Out
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              <Lock size={14} />
              {busy ? "Unlocking..." : "Unlock Vault"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function ProtectedRoute({ children }) {
  const { user, loading, e2eeNeedsUnlock } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", color: "#64748b" }}>
        Verifying server session...
      </div>
    );
  }

  if (!user) {
    const next = encodeURIComponent(location.pathname + location.search + location.hash);
    return <Navigate to={`/login?next=${next}`} replace />;
  }

  const isSharedLinkRoute = location.pathname.startsWith("/shared/");

  if (e2eeNeedsUnlock && !isSharedLinkRoute) {
    return <VaultUnlockGate />;
  }

  return children;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<AuthPage mode="login" />} />
          <Route path="/register" element={<AuthPage mode="register" />} />
          <Route
            path="/vault"
            element={
              <ProtectedRoute>
                <VaultPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/vault/*"
            element={
              <ProtectedRoute>
                <VaultPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/trash"
            element={
              <ProtectedRoute>
                <VaultPage trashMode />
              </ProtectedRoute>
            }
          />
          <Route
            path="/shared"
            element={
              <ProtectedRoute>
                <SharedPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/shared/:token"
            element={
              <ProtectedRoute>
                <ShareLinkPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/audit"
            element={
              <ProtectedRoute>
                <AuditPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/lan"
            element={
              <ProtectedRoute>
                <LanSharePage />
              </ProtectedRoute>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
