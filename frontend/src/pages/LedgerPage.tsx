import React, { useEffect, useState } from "react";
import { Check, Download, Edit3, RotateCcw, ShieldCheck, Trash2 } from "lucide-react";
import { apiFetch } from "../api/client";
import { usePrivacy } from "../context/PrivacyContext";
import type { Transaction } from "../types";
import { formatDate, formatEur, formatQty, PLATFORM_LABELS, TX_TYPE_LABELS } from "../utils/format";

interface LedgerPageProps {
  refreshSignal: number;
  onEditTx: (tx: Transaction) => void;
  onChanged: () => void;
}

export const LedgerPage: React.FC<LedgerPageProps> = ({ refreshSignal, onEditTx, onChanged }) => {
  const { hideAmounts } = usePrivacy();
  const [txs, setTxs] = useState<Transaction[]>([]);
  const [platformFilter, setPlatformFilter] = useState<string>("");
  const [reviewFilter, setReviewFilter] = useState<string>("");
  const [includeDeleted, setIncludeDeleted] = useState(false);

  const load = async () => {
    const params = new URLSearchParams();
    if (platformFilter) params.set("platform", platformFilter);
    if (reviewFilter) params.set("review_status", reviewFilter);
    if (includeDeleted) params.set("include_deleted", "true");
    const rows = await apiFetch<Transaction[]>(`/api/transactions?${params.toString()}`);
    setTxs(rows);
  };

  useEffect(() => {
    void load();
  }, [platformFilter, reviewFilter, includeDeleted, refreshSignal]);

  const markReviewed = async (tx: Transaction) => {
    await apiFetch(`/api/transactions/${tx.id}`, {
      method: "PUT",
      body: JSON.stringify({ review_status: "reviewed" }),
    });
    onChanged();
  };

  const handleDelete = async (tx: Transaction) => {
    if (!confirm("¿Eliminar esta transacción? (Si procede de correo, se bloqueará su reimportación automática)")) return;
    await apiFetch(`/api/transactions/${tx.id}`, { method: "DELETE" });
    onChanged();
  };

  const handleRestore = async (tx: Transaction) => {
    await apiFetch(`/api/transactions/${tx.id}/restore`, { method: "POST" });
    onChanged();
  };

  return (
    <div className="space-y-4">
      {/* Floating Liquid Glass Filter & Export Control Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={platformFilter}
            onChange={(e) => setPlatformFilter(e.target.value)}
            className="lg-pill-btn rounded-full px-3.5 py-2 text-xs font-medium cursor-pointer"
          >
            <option value="">Todas las plataformas</option>
            <option value="myinvestor">MyInvestor</option>
            <option value="trade_republic">Trade Republic</option>
            <option value="cryptocom">Crypto.com</option>
            <option value="other">Otras</option>
          </select>

          <select
            value={reviewFilter}
            onChange={(e) => setReviewFilter(e.target.value)}
            className="lg-pill-btn rounded-full px-3.5 py-2 text-xs font-medium cursor-pointer"
          >
            <option value="">Todos los estados</option>
            <option value="auto_unreviewed">Auto / Sin revisar</option>
            <option value="reviewed">Revisados</option>
          </select>

          <label className="lg-pill-btn rounded-full px-3.5 py-2 text-xs font-medium flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={includeDeleted}
              onChange={(e) => setIncludeDeleted(e.target.checked)}
              className="rounded accent-emerald-500"
            />
            Borrados
          </label>
        </div>

        <div className="flex items-center gap-2">
          <a
            href="/api/export/csv"
            className="lg-pill-btn rounded-full flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium"
          >
            <Download className="h-3.5 w-3.5" />
            CSV
          </a>
          <a
            href="/api/export/json"
            className="lg-pill-btn rounded-full flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium"
          >
            <Download className="h-3.5 w-3.5" />
            JSON
          </a>
        </div>
      </div>

      {/* Content Layer Card */}
      <div className="content-card overflow-hidden">
        {txs.length === 0 ? (
          <div className="p-10 text-center text-xs text-[var(--text-muted)]">
            No hay movimientos con los filtros actuales.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[var(--surface-subtle)] text-[var(--text-muted)]">
                <tr>
                  <th className="px-4 py-3 font-medium">Fecha</th>
                  <th className="px-4 py-3 font-medium">Plataforma</th>
                  <th className="px-4 py-3 font-medium">Activo</th>
                  <th className="px-4 py-3 font-medium">Tipo</th>
                  <th className="px-4 py-3 text-right font-medium">Cantidad</th>
                  <th className="px-4 py-3 text-right font-medium">Neto EUR</th>
                  <th className="px-4 py-3 font-medium">Estado</th>
                  <th className="px-4 py-3 text-right font-medium">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {txs.map((tx) => (
                  <tr
                    key={tx.id}
                    className={
                      tx.is_deleted
                        ? "opacity-45 line-through"
                        : "hover:bg-[var(--surface-hover)] transition"
                    }
                  >
                    <td className="px-4 py-3.5 whitespace-nowrap tabular-nums text-[var(--text-secondary)]">
                      {formatDate(tx.trade_date)}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap text-[var(--text-secondary)]">
                      {PLATFORM_LABELS[tx.platform] ?? tx.platform}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-[var(--text-primary)]">{tx.asset_name}</div>
                      {tx.notes && (
                        <div className="text-[11px] text-[var(--text-muted)] truncate max-w-xs">
                          {tx.notes}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <span className="px-2.5 py-1 rounded-full bg-[var(--surface-subtle)] text-[var(--text-primary)] text-[11px] font-medium">
                        {TX_TYPE_LABELS[tx.tx_type] ?? tx.tx_type}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[var(--text-primary)]">
                      {tx.tx_type === "dividend" ? "—" : formatQty(tx.quantity)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-[var(--text-primary)]">
                      {formatEur(tx.net_amount_eur, hideAmounts)}
                      {tx.market_value_ref_eur && (
                        <div className="text-[10px] font-normal text-[var(--text-muted)]">
                          Ref: {formatEur(tx.market_value_ref_eur, hideAmounts)}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-[var(--text-muted)]">
                          {tx.source === "email" ? "Correo" : "Manual"}
                        </span>
                        {tx.review_status === "auto_unreviewed" && !tx.is_deleted && (
                          <span className="px-2 py-0.5 rounded-full bg-sky-500/15 text-[var(--accent-info)] text-[10px] font-semibold">
                            Sin revisar
                          </span>
                        )}
                        {tx.is_manual_override && (
                          <span title="Editado manualmente (protegido contra sobrescritura)">
                            <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent-positive)]" />
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {tx.is_deleted ? (
                          <button
                            onClick={() => void handleRestore(tx)}
                            className="p-1.5 rounded-full hover:bg-[var(--surface-hover)] text-[var(--accent-positive)] cursor-pointer"
                            title="Restaurar"
                          >
                            <RotateCcw className="h-4 w-4" />
                          </button>
                        ) : (
                          <>
                            {tx.review_status === "auto_unreviewed" && (
                              <button
                                onClick={() => void markReviewed(tx)}
                                className="p-1.5 rounded-full hover:bg-[var(--surface-hover)] text-[var(--accent-info)] cursor-pointer"
                                title="Marcar revisado"
                              >
                                <Check className="h-4 w-4" />
                              </button>
                            )}
                            <button
                              onClick={() => onEditTx(tx)}
                              className="p-1.5 rounded-full hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] cursor-pointer"
                              title="Editar"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() => void handleDelete(tx)}
                              className="p-1.5 rounded-full hover:bg-[var(--surface-hover)] text-[var(--accent-negative)] cursor-pointer"
                              title="Eliminar"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
