import React, { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  ArrowLeftRight,
  Blocks,
  Cloud,
  FileCheck2,
  FolderLock,
  Lock,
  MoreVertical,
  ScanLine,
  Shield,
  ShieldCheck,
  Smartphone,
  Zap,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import HeroFoldersSvg from "../components/HeroFoldersSvg";

export default function LandingPage() {
  const { user } = useAuth();
  const rootRef = useRef(null);

  useEffect(() => {
    const container = rootRef.current;
    if (!container) return;

    const targets = container.querySelectorAll("[data-reveal]");
    if (!("IntersectionObserver" in window)) {
      targets.forEach((el) => el.classList.add("is-visible"));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.14, rootMargin: "0px 0px -36px 0px" }
    );

    targets.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  return (
    <div className="landing-root" ref={rootRef}>
      {/* HERO SECTION (Nubox-inspired gradient + condensed display + 4 frosted overlapping folders) */}
      <section className="hero-section">
        <nav className="landing-nav hero-anim hero-anim--nav">
          <Link to="/" className="brand-mark">
            <span className="brand-icon-circle">
              <Cloud size={18} />
            </span>
            <span>TrustVault</span>
          </Link>

          <div className="nav-links">
            <a href="#guarantees">Guarantees</a>
            <a href="#security">Security</a>
            <a href="#architecture">Architecture</a>
            <a href="#faq">Audit Trail</a>
          </div>

          <div className="nav-actions">
            {user ? (
              <Link to="/vault" className="nav-cta-pill">
                Open My Vault
              </Link>
            ) : (
              <>
                <Link to="/login" className="nav-signin">
                  Sign In
                </Link>
                <Link to="/register" className="nav-cta-pill">
                  Get Started
                </Link>
              </>
            )}
          </div>
        </nav>

        <div className="hero-content">
          <div className="hero-badge hero-anim hero-anim--badge">
            <span className="hero-badge-tag">New</span>
            <span>Zero-Trust Server Authorization &amp; Hash-Chained Audit Trail &rarr;</span>
          </div>

          <h1 className="hero-title hero-title--shine hero-anim hero-anim--title">
            CLOUD VAULT BUILT
            <br />
            FOR MODERN TEAMS
          </h1>

          <p className="hero-subtitle hero-anim hero-anim--sub">
            An airtight confidential document vault where every file starts private,
            permissions are enforced on the server, revocations take effect in milliseconds,
            and every touch is recorded in an append-only ledger.
          </p>

          <div className="hero-buttons hero-anim hero-anim--cta">
            <Link to={user ? "/vault" : "/register"} className="btn-hero-primary">
              {user ? "Go to My Vault" : "Start Sharing Securely"}
            </Link>
            <a href="#security" className="btn-hero-secondary">
              Learn More
            </a>
          </div>
        </div>

        {/* 4 Overlapping 3D Frosted Folders */}
        <HeroFoldersSvg />
      </section>

      {/* Monochrome Standards Bar */}
      <div className="trust-strip">
        <div className="trust-item reveal-left" data-reveal="left" data-delay="0"><Shield size={16} /> Server-Side AuthZ</div>
        <div className="trust-item reveal-left" data-reveal="left" data-delay="1"><Zap size={16} /> Instant Revocation</div>
        <div className="trust-item reveal-left" data-reveal="left" data-delay="2"><Lock size={16} /> Private by Default</div>
        <div className="trust-item reveal-left" data-reveal="left" data-delay="3"><FileCheck2 size={16} /> Append-Only Audit</div>
        <div className="trust-item reveal-left" data-reveal="left" data-delay="4"><Cloud size={16} /> PostgreSQL Backed</div>
      </div>

      {/* SECTION 2: 3-Column Bento Showcase (matching reference layout) */}
      <section id="guarantees" className="showcase-section">
        <div className="section-heading-center reveal-left" data-reveal="left" data-delay="0">
          <h2 className="section-display-title">
            FILE VAULT THAT
            <br />
            THINKS FOR SECURITY
          </h2>
          <p className="section-lead">
            Enforced on the server to automatically isolate private files, govern
            permissions, and record every touch when colleagues access them.
          </p>
        </div>

        <div className="bento-3col">
          {/* Card 1: Warm Dark Editorial Card with Unsplash Phone Photo */}
          <div className="bento-card bento-card--editorial reveal-left" data-reveal="left" data-delay="1">
            <img
              src="https://images.unsplash.com/photo-1532356884227-66d7c0e9e4c2?auto=format&fit=crop&w=900&q=80"
              alt="Person accessing secure files on smartphone"
              className="editorial-bg-photo"
              loading="lazy"
            />
            <div className="editorial-bg-scrim" aria-hidden="true" />

            <div className="bento-editorial-top">
              <div className="brand-mark">
                <span className="brand-icon-circle" style={{ background: "#ffffff", color: "#0f172a" }}>
                  <Cloud size={16} />
                </span>
                <span>TrustVault</span>
              </div>
            </div>

            <div className="bento-editorial-list">
              <div className="bento-editorial-row">
                <Smartphone size={15} opacity={0.85} />
                <span>Access your files securely, across all devices</span>
              </div>
              <div className="bento-editorial-row">
                <ShieldCheck size={15} opacity={0.85} />
                <span>Server-enforced RBAC in one unified workspace</span>
              </div>
              <div className="bento-editorial-row">
                <Lock size={15} opacity={0.85} />
                <span>Append-only audit insights at a glance</span>
              </div>
            </div>
          </div>

          {/* Card 2: Vibrant Indigo Storage + Cascading White File Pills */}
          <div className="bento-card bento-card--indigo reveal-left" data-reveal="left" data-delay="2">
            <div className="bento-quota-box">
              <div className="bento-quota-number">
                40 <span className="bento-quota-total">/ 100Gb</span>
              </div>
              <div className="bento-progress-track">
                <div className="bento-progress-fill" style={{ width: "40%" }} />
              </div>
              <div className="bento-quota-sub">
                <Cloud size={14} />
                <span>Vault 40% encrypted &amp; active</span>
              </div>
            </div>

            <div className="bento-cascade-stack">
              <div className="bento-cascade-pill bento-cascade-pill--1">
                <div className="cascade-icon cascade-icon--pink">
                  <FolderLock size={14} color="#7c3aed" />
                </div>
                <div className="cascade-meta">
                  <div className="cascade-title">Confidential_NDA.pdf</div>
                  <div className="cascade-sub">3.2 Mb, private to owner</div>
                </div>
                <MoreVertical size={15} color="#64748b" />
              </div>

              <div className="bento-cascade-pill bento-cascade-pill--2">
                <div className="cascade-icon cascade-icon--violet">
                  <FolderLock size={14} color="#4f46e5" />
                </div>
                <div className="cascade-meta">
                  <div className="cascade-title">Board_Minutes.pdf</div>
                  <div className="cascade-sub">5.8 Mb, shared &middot; view only</div>
                </div>
                <MoreVertical size={15} color="#64748b" />
              </div>

              <div className="bento-cascade-pill bento-cascade-pill--3">
                <div className="cascade-icon cascade-icon--photo">
                  <ShieldCheck size={14} color="#ffffff" />
                </div>
                <div className="cascade-meta">
                  <div className="cascade-title">Audit_Trail.json</div>
                  <div className="cascade-sub">245 Kb, hash verified</div>
                </div>
                <MoreVertical size={15} color="#64748b" />
              </div>
            </div>

            <div>
              <h3 className="bento-card-heading">
                STAY ON TOP OF YOUR ACCESS AND REVOKE ANYTIME
              </h3>
              <p className="bento-card-copy">
                Monitor usage, manage permissions, and kill shared links or tokens
                immediately from anywhere.
              </p>
            </div>
          </div>

          {/* Card 3: Deep Forest Emerald Green + White Segmented Vault Card */}
          <div className="bento-card bento-card--emerald reveal-left" data-reveal="left" data-delay="3">
            <svg className="emerald-rings" viewBox="0 0 360 360" fill="none" aria-hidden="true">
              <circle cx="180" cy="150" r="85" stroke="#10B981" strokeOpacity="0.16" />
              <circle cx="180" cy="150" r="128" stroke="#10B981" strokeOpacity="0.12" />
              <circle cx="180" cy="150" r="172" stroke="#10B981" strokeOpacity="0.08" />
            </svg>

            <div className="bento-diagram-box">
              <div className="diagram-tiles-row">
                <div className="iso-tile iso-tile--purple">
                  <Cloud size={18} color="#ffffff" />
                </div>
                <div className="iso-swap-badge">
                  <ArrowLeftRight size={13} color="#64748b" />
                </div>
                <div className="iso-tile iso-tile--blue">
                  <Shield size={18} color="#ffffff" />
                </div>
              </div>

              <div className="diagram-seg-bar">
                <div className="seg seg--purple" />
                <div className="seg seg--lavender" />
                <div className="seg seg--cyan" />
                <div className="seg seg--peach" />
              </div>

              <div className="diagram-stats-row">
                <div>
                  <div className="dstat-label"><span className="dot dot--purple" />Private</div>
                  <div className="dstat-val">124 MB</div>
                </div>
                <div>
                  <div className="dstat-label"><span className="dot dot--lavender" />View</div>
                  <div className="dstat-val">823 MB</div>
                </div>
                <div>
                  <div className="dstat-label"><span className="dot dot--cyan" />Download</div>
                  <div className="dstat-val">312 MB</div>
                </div>
                <div>
                  <div className="dstat-label"><span className="dot dot--peach" />Revoked</div>
                  <div className="dstat-val">14 MB</div>
                </div>
              </div>
            </div>

            <div>
              <h3 className="bento-card-heading">
                UNIFIED VAULT WITH POSTGRESQL AUDIT TRAIL
              </h3>
              <p className="bento-card-copy">
                Centralize confidential files and enforce append-only cryptographic audit
                chains backed by PostgreSQL triggers.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 3: Built to Protect Your Data */}
      <section id="security" className="protect-section">
        <div className="protect-grid">
          <div className="reveal-left" data-reveal="left" data-delay="0">
            <h2 className="section-display-title">
              BUILT TO PROTECT
              <br />
              YOUR DATA
            </h2>
            <p className="section-lead">
              Your confidential documents deserve real authorization, not hidden UI
              buttons. With centralized server-side policy checks, no-store cache
              headers, and database-enforced audit immutability, TrustVault proves who
              touched every file and stops unauthorized requests cold.
            </p>
            <Link to={user ? "/vault" : "/register"} className="protect-btn">
              Try TrustVault Now <ArrowRight size={16} />
            </Link>
          </div>

          <div className="protect-shield-stage reveal-left" data-reveal="left" data-delay="2">
            <svg width="240" height="240" viewBox="0 0 240 240" fill="none" aria-label="Security Shield">
              <path
                d="M120 18L36 52V116C36 168.5 71.8 214.8 120 226C168.2 214.8 204 168.5 204 116V52L120 18Z"
                fill="#2563EB"
              />
              <circle cx="120" cy="48" r="8" fill="#FFFFFF" opacity="0.7" />
              <path
                d="M92 110V94C92 78.5 104.5 66 120 66C135.5 66 148 78.5 148 94V110"
                stroke="#DBEAFE"
                strokeWidth="12"
                strokeLinecap="round"
              />
              <rect x="76" y="106" width="88" height="72" rx="16" fill="#DBEAFE" />
              <circle cx="120" cy="136" r="10" fill="#2563EB" />
              <rect x="115" y="140" width="10" height="18" rx="4" fill="#2563EB" />
            </svg>
          </div>
        </div>

        <div id="architecture" className="pillars-3col">
          <div className="reveal-left" data-reveal="left" data-delay="1">
            <div className="pillar-circle-badge">
              <Lock size={16} />
            </div>
            <p className="pillar-copy">
              Our server-side policy guard continuously monitors and blocks unauthorized
              file access attempts in real time.
            </p>
          </div>

          <div className="reveal-left" data-reveal="left" data-delay="2">
            <div className="pillar-circle-badge">
              <ScanLine size={16} />
            </div>
            <p className="pillar-copy">
              We enforce server-backed sessions and immediate share-token revocation to
              keep your documents and permissions secure.
            </p>
          </div>

          <div className="reveal-left" data-reveal="left" data-delay="3">
            <div className="pillar-circle-badge">
              <Blocks size={16} />
            </div>
            <p className="pillar-copy">
              Your audit records are stored on append-only PostgreSQL tables protected
              by triggers and cryptographic hash chains.
            </p>
          </div>
        </div>
      </section>

      {/* SECTION 4: Staggered 4-Panel Lavender Mosaic & Forest Green Testimonial */}
      <section className="mosaic-band">
        <div className="mosaic-stagger-grid">
          {/* Panel 1: Violet/Orchid Split Gradient (shifted down) */}
          <div className="mosaic-card mosaic-card--violet-split reveal-left" data-reveal="left" data-delay="1" aria-hidden="true">
            <div className="split-stripe split-stripe--violet" />
            <div className="split-main split-main--orchid" />
          </div>

          {/* Panel 2: Person Looking at Phone (Unsplash) */}
          <div className="mosaic-card mosaic-card--portrait reveal-left" data-reveal="left" data-delay="2">
            <img
              src="https://images.unsplash.com/photo-1713812956834-c85fb91e37aa?auto=format&fit=crop&w=900&q=80"
              alt="Team member reviewing document access on smartphone"
              className="mosaic-photo-fill"
              loading="lazy"
            />
          </div>

          {/* Panel 3: Secure Vault Storage (Unsplash) */}
          <div className="mosaic-card mosaic-card--binders reveal-left" data-reveal="left" data-delay="3">
            <img
              src="https://images.unsplash.com/photo-1565126035964-29e1c95b13f9?auto=format&fit=crop&w=900&q=80"
              alt="Secure steel vault protecting confidential files"
              className="mosaic-photo-fill"
              loading="lazy"
            />
          </div>

          {/* Panel 4: Yellow/Orange Split Gradient (shifted down) */}
          <div className="mosaic-card mosaic-card--orange-split reveal-left" data-reveal="left" data-delay="4" aria-hidden="true">
            <div className="split-main split-main--sunset" />
            <div className="split-stripe split-stripe--vermilion" />
          </div>
        </div>
      </section>

      <section id="faq" className="testimonial-section">
        <div className="testimonial-left reveal-left" data-reveal="left" data-delay="1">
          <img
            src="https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=900&q=80"
            alt="Security engineering leader"
            className="testimonial-photo"
            loading="lazy"
          />
        </div>

        <div className="testimonial-right reveal-left" data-reveal="left" data-delay="2">
          <p className="testimonial-quote">
            &ldquo;Hiding a button is not access control. TrustVault enforces every single
            check on the server, kills revoked links instantly, and gives us an
            append-only audit trail we can cryptographically verify.&rdquo;
          </p>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <div style={{ fontWeight: 700 }}>TrustVault Security Engineering</div>
              <div style={{ fontSize: "0.82rem", opacity: 0.8 }}>
                Flask &bull; PostgreSQL &bull; React
              </div>
            </div>
            <Cloud size={26} opacity={0.85} />
          </div>
        </div>
      </section>

      <footer className="landing-footer">
        <div className="footer-grid">
          <div>
            <div className="brand-mark" style={{ marginBottom: 12 }}>
              <span className="brand-icon-circle brand-icon-circle--dark">
                <Cloud size={17} />
              </span>
              <span>TrustVault</span>
            </div>
            <p style={{ fontSize: "0.84rem", color: "#64748b", lineHeight: 1.55, maxWidth: 260 }}>
              Zero-trust confidential document sharing with server-enforced RBAC,
              immediate revocation, and hash-chained audit logging.
            </p>
          </div>

          <div>
            <h4 className="footer-col-title">Workspace</h4>
            <ul className="footer-links">
              <li><Link to="/vault">My Documents</Link></li>
              <li><Link to="/shared">Shared With Me</Link></li>
              <li><Link to="/audit">Audit Trail</Link></li>
            </ul>
          </div>

          <div>
            <h4 className="footer-col-title">Guarantees</h4>
            <ul className="footer-links">
              <li><a href="#guarantees">G1 &bull; Server AuthZ</a></li>
              <li><a href="#guarantees">G2 &bull; Instant Revoke</a></li>
              <li><a href="#security">G3 &bull; View vs Download</a></li>
              <li><a href="#architecture">G4 &amp; G5 &bull; Audit Chain</a></li>
            </ul>
          </div>

          <div>
            <h4 className="footer-col-title">Account</h4>
            <ul className="footer-links">
              <li><Link to="/login">Sign In</Link></li>
              <li><Link to="/register">Create Account</Link></li>
            </ul>
          </div>

          <div>
            <h4 className="footer-col-title">Stack</h4>
            <ul className="footer-links">
              <li><span>React + CSS</span></li>
              <li><span>Flask + SQLAlchemy</span></li>
              <li><span>PostgreSQL + Triggers</span></li>
            </ul>
          </div>
        </div>

        <div className="footer-bottom">
          <span>&copy; 2026 TrustVault. Built for confidential document security.</span>
          <span>Server-Enforced Access Control &amp; Append-Only Audit</span>
        </div>
      </footer>
    </div>
  );
}
