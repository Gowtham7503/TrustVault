import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";
import { api } from "../api/client";
import AppShell from "../components/AppShell";
import { useAuth } from "../context/AuthContext";
import { truncateDisplayName } from "../utils/formatters";
import { subscribeLivePolling } from "../utils/liveSync";

const ACTIONS = [
  "ALL",
  "UPLOAD",
  "SHARE",
  "REVOKE",
  "VIEW",
  "DOWNLOAD",
  "TRASH",
  "RESTORE",
  "DELETE",
  "FOLDER_CREATE",
  "FOLDER_RENAME",
  "FOLDER_DELETE",
  "ACCESS_DENIED",
  "LOGIN",
  "LOGIN_FAILED",
  "REGISTER",
];

export default function AuditPage() {
  const { user } = useAuth();
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [nextBeforeSeq, setNextBeforeSeq] = useState(null);
  const [error, setError] = useState("");
  const [action, setAction] = useState("ALL");
  const [search, setSearch] = useState("");
  const [verification, setVerification] = useState(null);
  const [verifying, setVerifying] = useState(false);

  const loadLogs = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      if (!silent) setError("");
      try {
        const data = await api.listAuditLogs({ action, q: search, limit: 50 });
        setLogs(data.logs || []);
        setHasMore(Boolean(data.has_more));
        setNextBeforeSeq(data.next_before_sequence ?? null);
      } catch (err) {
        if (!silent) setError(err.message);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [action, search]
  );

  const loadOlderLogs = async () => {
    if (!hasMore || nextBeforeSeq === null || loadingMore) return;
    setLoadingMore(true);
    setError("");
    try {
      const data = await api.listAuditLogs({
        action,
        q: search,
        before_sequence: nextBeforeSeq,
        limit: 50,
      });
      setLogs((prev) => [...prev, ...(data.logs || [])]);
      setHasMore(Boolean(data.has_more));
      setNextBeforeSeq(data.next_before_sequence ?? null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    loadLogs(false);
    return subscribeLivePolling(
      () => {
        if (logs.length <= 50) return loadLogs(true);
        return undefined;
      },
      { intervalMs: 2500 }
    );
  }, [loadLogs, logs.length]);

  const handleVerifyChain = async () => {
    setVerifying(true);
    setError("");
    try {
      const res = await api.verifyAuditChain();
      setVerification(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setVerifying(false);
    }
  };

  return (
    <AppShell
      searchValue={search}
      onSearchChange={setSearch}
      searchPlaceholder="Search actor, recipient, doc title, or ID..."
    >
      <div className="page-header">
        <div>
          <h1 className="page-title">Append-Only Audit Trail</h1>
          <p className="page-subtitle">
            {user?.role === "admin"
              ? "Admin oversight: viewing all system-wide security events."
              : "Showing all security events for documents you own and your account sessions."}
          </p>
        </div>

        <button
          type="button"
          className="btn btn-emerald"
          onClick={handleVerifyChain}
          disabled={verifying}
        >
          <ShieldCheck size={16} />
          {verifying ? "Verifying Chain..." : "Verify Hash Chain"}
        </button>
      </div>

      {verification && (
        <div
          className={`alert ${verification.valid ? "alert-success" : "alert-error"}`}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            {verification.valid ? (
              <CheckCircle2 size={18} />
            ) : (
              <ShieldAlert size={18} />
            )}
            <span>
              {verification.valid
                ? `Hash chain intact: ${verification.total_entries} entries verified. Head hash: ${verification.head_hash.slice(0, 18)}...`
                : `Tampering detected at sequence #${verification.broken_at_sequence}: ${verification.reason}`}
            </span>
          </div>
        </div>
      )}

      {error && <div className="alert alert-error">{error}</div>}

      <div className="audit-toolbar">
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", flex: 1 }}>
          <select
            className="form-select"
            style={{ width: 190 }}
            value={action}
            onChange={(e) => setAction(e.target.value)}
          >
            {ACTIONS.map((a) => (
              <option key={a} value={a}>
                Action: {a}
              </option>
            ))}
          </select>
        </div>

        <button type="button" className="btn btn-secondary btn-sm" onClick={loadLogs}>
          <RefreshCw size={14} />
          Refresh
        </button>
      </div>

      <div className="alert alert-info" style={{ marginBottom: 18 }}>
        <span>
          Immutability enforced at 3 layers: no edit/delete API endpoints exist, ORM hooks
          block mutations, and database triggers reject UPDATE/DELETE on{" "}
          <code>audit_logs</code>.
        </span>
      </div>

      {loading ? (
        <p style={{ color: "#64748b" }}>Loading audit ledger...</p>
      ) : (
        <div className="audit-table-wrap">
          <table className="audit-table">
            <thead>
              <tr>
                <th>Seq</th>
                <th>Timestamp</th>
                <th>Actor</th>
                <th>Action</th>
                <th>Document</th>
                <th>Target / Permission</th>
                <th>Integrity Chain</th>
              </tr>
            </thead>
            <tbody>
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: "center", color: "#64748b", padding: 28 }}>
                    No matching audit records found.
                  </td>
                </tr>
              ) : (
                logs.map((entry) => (
                  <tr key={entry.id}>
                    <td>
                      <span className="mono-id">#{entry.sequence_num}</span>
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      {new Date(entry.timestamp).toLocaleString()}
                    </td>
                    <td>{entry.actor_email}</td>
                    <td>
                      <span className={`action-chip action-${entry.action}`}>
                        {entry.action}
                      </span>
                    </td>
                    <td>
                      {entry.document_title ? (
                        <div>
                          <strong title={entry.document_title}>
                            {truncateDisplayName(entry.document_title, 32)}
                          </strong>
                          <div className="mono-id" style={{ marginTop: 3 }}>
                            {entry.document_id}
                          </div>
                        </div>
                      ) : (
                        <span style={{ color: "#94a3b8" }}>Account Event</span>
                      )}
                    </td>
                    <td>
                      {entry.target_email && <div>{entry.target_email}</div>}
                      {entry.permission && (
                        <span className="badge badge-private" style={{ marginTop: 3 }}>
                          {entry.permission}
                        </span>
                      )}
                    </td>
                    <td>
                      <div
                        className="mono-id"
                        title={`prev: ${entry.prev_hash}\nhash: ${entry.entry_hash}`}
                      >
                        {entry.entry_hash.slice(0, 14)}...
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          {hasMore && (
            <div style={{ display: "flex", justifyContent: "center", padding: "14px 0" }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={loadOlderLogs}
                disabled={loadingMore}
              >
                {loadingMore ? "Loading older events..." : "Load Older Events"}
              </button>
            </div>
          )}
        </div>
      )}
    </AppShell>
  );
}
