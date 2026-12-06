import React, { useCallback, useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { api } from "../api/client";
import { truncateDisplayName } from "../utils/formatters";
import { subscribeLivePolling } from "../utils/liveSync";
import ModalActionMenu from "./ModalActionMenu";

export default function DocAuditModal({ doc, onClose }) {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const data = await api.getDocumentAudit(doc.id);
        setLogs(data.logs || []);
      } catch (err) {
        if (!silent) setError(err.message);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [doc.id]
  );

  useEffect(() => {
    load(false);
    return subscribeLivePolling(() => load(true), { intervalMs: 2000 });
  }, [load]);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-panel modal-panel--wide">
        <div className="modal-header">
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0, flex: 1 }}>
            <ShieldCheck size={20} color="#4b50ff" style={{ flexShrink: 0 }} />
            <div style={{ minWidth: 0, flex: 1 }}>
              <h2 className="modal-title viewer-title-truncate" title={doc.title}>
                Document Audit Trail — {truncateDisplayName(doc.title, 32)}
              </h2>
              <div style={{ fontSize: "0.76rem", color: "#64748b" }}>
                Append-only cryptographic ledger for document <code>{doc.id}</code>
              </div>
            </div>
          </div>
          <ModalActionMenu label="Audit trail actions">
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>Close</button>
          </ModalActionMenu>
        </div>

        <div className="modal-body">
          {error && <div className="alert alert-error">{error}</div>}
          {loading ? (
            <p style={{ color: "#64748b" }}>Loading audit trail...</p>
          ) : (
            <div className="audit-table-wrap">
              <table className="audit-table">
                <thead>
                  <tr>
                    <th>Seq</th>
                    <th>Timestamp (UTC)</th>
                    <th>Actor</th>
                    <th>Action</th>
                    <th>Target / Level</th>
                    <th>Entry Hash</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((entry) => (
                    <tr key={entry.id}>
                      <td className="mono-id">#{entry.sequence_num}</td>
                      <td>{new Date(entry.timestamp).toLocaleString()}</td>
                      <td>{entry.actor_email}</td>
                      <td>
                        <span className={`action-chip action-${entry.action}`}>
                          {entry.action}
                        </span>
                      </td>
                      <td>
                        {entry.target_email ? `${entry.target_email} ` : ""}
                        {entry.permission ? `(${entry.permission})` : ""}
                      </td>
                      <td className="mono-id" title={entry.entry_hash}>
                        {entry.entry_hash.slice(0, 14)}...
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
