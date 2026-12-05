import React, { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Cloud,
  Eye,
  EyeOff,
  FileText,
  Lock,
  LogIn,
  Mail,
  ShieldCheck,
  User,
  UserPlus,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";

function sanitizeNextPath(rawNext) {
  if (!rawNext || typeof rawNext !== "string") return "/vault";
  const trimmed = rawNext.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return "/vault";
  }
  return trimmed;
}

export default function AuthPage({ mode = "login" }) {
  const isRegister = mode === "register";
  const { login, register } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const nextPath = sanitizeNextPath(new URLSearchParams(location.search).get("next"));

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberSession, setRememberSession] = useState(true);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      if (isRegister) {
        await register(fullName, email, password);
      } else {
        await login(email, password);
      }
      navigate(nextPath);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-split-backdrop">
      <div className="auth-split-shell" key={mode}>
        {/* LEFT COLUMN: Clean White Form */}
        <div className="auth-panel-left">
          <div className="auth-left-header auth-reveal auth-reveal--1">
            <Link to="/" className="auth-brand-link">
              <span className="auth-brand-mark">
                <Cloud size={17} />
              </span>
              <span className="auth-brand-name">TrustVault</span>
            </Link>

            <Link to="/" className="auth-back-home">
              <ArrowLeft size={14} />
              <span>Back to Home</span>
            </Link>
          </div>

          <div className="auth-form-wrap auth-reveal auth-reveal--2">
            <h1 className="auth-heading">
              {isRegister ? "Create your account" : "Log in to your account"}
            </h1>
            <p className="auth-subheading">
              {isRegister
                ? "Please enter your details to start sharing securely"
                : "Please enter your details"}
            </p>

            {nextPath.startsWith("/shared/") && (
              <div className="alert alert-info" style={{ marginBottom: 14, fontSize: "0.84rem" }}>
                <span>
                  {isRegister
                    ? "Create a free TrustVault account to view the shared file link."
                    : "Sign in (or create an account below) to open the shared file link."}
                </span>
              </div>
            )}

            {error && (
              <div className="alert alert-error" style={{ marginBottom: 16 }}>
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit}>
              {isRegister && (
                <div className="auth-input-group">
                  <label className="auth-field-label" htmlFor="full-name">
                    Full Name
                  </label>
                  <div className="auth-input-box">
                    <User size={16} className="auth-input-icon" />
                    <input
                      id="full-name"
                      type="text"
                      required
                      minLength={2}
                      placeholder="Alice Johnson"
                      className="auth-field-input"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                    />
                  </div>
                </div>
              )}

              <div className="auth-input-group">
                <label className="auth-field-label" htmlFor="email">
                  Email
                </label>
                <div className="auth-input-box">
                  <Mail size={16} className="auth-input-icon" />
                  <input
                    id="email"
                    type="email"
                    required
                    placeholder="Enter your email"
                    className="auth-field-input"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
              </div>

              <div className="auth-input-group">
                <label className="auth-field-label" htmlFor="password">
                  Password{" "}
                  {isRegister && (
                    <span style={{ color: "#64748b", fontWeight: 500 }}>
                      (min 8 chars)
                    </span>
                  )}
                </label>
                <div className="auth-input-box">
                  <input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={isRegister ? 8 : 1}
                    placeholder="••••••••"
                    className="auth-field-input auth-field-input--no-left"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    className="auth-eye-btn"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <div className="auth-options-row">
                <label className="auth-checkbox-label">
                  <input
                    type="checkbox"
                    checked={rememberSession}
                    onChange={(e) => setRememberSession(e.target.checked)}
                  />
                  <span>Server session (24h)</span>
                </label>

                <Link
                  to={isRegister ? `/login${location.search}` : `/register${location.search}`}
                  className="auth-inline-link"
                >
                  {isRegister ? "Have an account?" : "Create account"}
                </Link>
              </div>

              <button
                type="submit"
                className="auth-submit-btn"
                disabled={submitting}
              >
                {submitting
                  ? "Authenticating..."
                  : isRegister
                  ? "Create account"
                  : "Log in"}
              </button>
            </form>

            <div className="auth-or-divider">
              <span>OR</span>
            </div>

            <Link
              to={isRegister ? `/login${location.search}` : `/register${location.search}`}
              className="auth-secondary-btn"
            >
              {isRegister ? <LogIn size={16} /> : <UserPlus size={16} />}
              <span>
                {isRegister ? "Log in to existing account" : "Create a TrustVault account"}
              </span>
            </Link>
          </div>

          <div className="auth-left-footer auth-reveal auth-reveal--3">
            Protected by server-side sessions &amp;{" "}
            <Link to="/" style={{ textDecoration: "underline" }}>
              Zero-Trust Policies
            </Link>
            .
          </div>
        </div>

        {/* RIGHT COLUMN: Deep Blue Panel with Tilted Tablet Dashboard Mockup */}
        <div className="auth-panel-right" aria-hidden="true">
          <svg className="auth-right-rings" viewBox="0 0 540 620" fill="none">
            <circle cx="320" cy="240" r="240" stroke="#FFFFFF" strokeOpacity="0.08" strokeWidth="1.5" />
            <circle cx="320" cy="240" r="340" stroke="#FFFFFF" strokeOpacity="0.06" strokeWidth="1.5" />
          </svg>

          <div className="auth-right-header auth-reveal auth-reveal--2">
            <div className="auth-right-badge">
              <span className="auth-right-badge-icon">
                <ShieldCheck size={16} />
              </span>
              <div>
                <div style={{ fontWeight: 800, fontSize: "0.95rem", letterSpacing: "0.02em" }}>
                  TRUSTVAULT
                </div>
                <div style={{ fontSize: "0.62rem", opacity: 0.78, letterSpacing: "0.08em" }}>
                  ZERO-TRUST DRIVE
                </div>
              </div>
            </div>

            <h2 className="auth-right-title">
              Securing confidential
              <br />
              team documents
            </h2>
          </div>

          {/* Tilted Tablet Preview */}
          <div className="auth-tablet-stage auth-tablet-reveal">
            <div className="auth-tablet-bezel">
              <div className="auth-tablet-screen">
                <div className="tablet-sidebar">
                  <div className="tablet-sb-brand">
                    <Cloud size={13} color="#1463bd" />
                    <span>TrustVault</span>
                  </div>
                  <div className="tablet-sb-section">GENERAL</div>
                  <div className="tablet-sb-item active">My Documents</div>
                  <div className="tablet-sb-item">Shared With Me</div>
                  <div className="tablet-sb-item">Audit Trail</div>
                  <div className="tablet-sb-section">ACCESS CONTROL</div>
                  <div className="tablet-sb-item">View-Only Guard</div>
                  <div className="tablet-sb-item">Revocations</div>
                  <div className="tablet-sb-item">Hash Chain</div>
                  <div className="tablet-sb-section">SECURITY</div>
                  <div className="tablet-sb-item">Server Sessions</div>
                  <div className="tablet-sb-item">Policies</div>
                </div>

                <div className="tablet-main">
                  <div className="tablet-top-row">
                    <div>
                      <div className="tablet-welcome">Welcome back</div>
                      <div className="tablet-sub">Manage your confidential vault</div>
                    </div>
                    <div className="tablet-search-pill">Search vault...</div>
                  </div>

                  <div className="tablet-metric-card">
                    <div className="tablet-metric-label">Protected Documents</div>
                    <div className="tablet-metric-num">
                      64 <span className="tablet-metric-unit">verified</span>
                    </div>
                  </div>

                  <div className="tablet-table-card">
                    <div className="tablet-table-head">
                      <span>Recent Access Control</span>
                      <span className="tablet-table-sub">Enforced on server</span>
                    </div>

                    <div className="tablet-row">
                      <span className="tablet-doc-name">
                        <FileText size={11} color="#2563eb" /> Q4_Board_Deck.pdf
                      </span>
                      <span className="tablet-pill tablet-pill--blue">Private</span>
                    </div>
                    <div className="tablet-row">
                      <span className="tablet-doc-name">
                        <Lock size={11} color="#d97706" /> NDA_Counterparty.pdf
                      </span>
                      <span className="tablet-pill tablet-pill--amber">View Only</span>
                    </div>
                    <div className="tablet-row">
                      <span className="tablet-doc-name">
                        <ShieldCheck size={11} color="#059669" /> Audit_Ledger.json
                      </span>
                      <span className="tablet-pill tablet-pill--green">Verified</span>
                    </div>
                    <div className="tablet-row">
                      <span className="tablet-doc-name">
                        <FileText size={11} color="#dc2626" /> TermSheet_v2.docx
                      </span>
                      <span className="tablet-pill tablet-pill--red">Revoked</span>
                    </div>
                    <div className="tablet-row">
                      <span className="tablet-doc-name">
                        <FileText size={11} color="#059669" /> Security_Policy.pdf
                      </span>
                      <span className="tablet-pill tablet-pill--green">Download</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
