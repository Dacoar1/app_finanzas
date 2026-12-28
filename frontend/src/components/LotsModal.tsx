import React, { useEffect, useState } from "react";
import { X } from "lucide-react";
import { apiFetch } from "../api/client";
import { usePrivacy } from "../context/PrivacyContext";
import type { AssetLotsDetail } from "../types";
import { formatDate, formatEur, formatQty, PLATFORM_LABELS, toNum } from "../utils/format";

interface LotsModalProps {
  assetId: number | null;
  onClose: () => void;
}

export const LotsModal: React.FC<LotsModalProps> = ({ assetId, onClose }) => {
  const { hideAmounts } = usePrivacy();
  const [detail, setDetail] = useState<AssetLotsDetail | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!assetId) return;
    setLoading(true);
    apiFetch<AssetLotsDetail>(`/api/dashboard/lots/${assetId}`)
      .then(setDetail)
      .catch(() => setDetail(null))
      .finally(() => setLoading(false));
  }, [assetId]);

  if (!assetId) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl rounded-[28px] lg-sheet overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border-hairline)]">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              Lotes FIFO · {detail?.asset_name ?? "Cargando..."}
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Fechas de adquisición originales (incluye arrastre de traspasos)
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-full hover:bg-[var(--surface-hover)] text-[var(--text-muted)] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          {loading ? (
            <div className="text-sm text-[var(--text-muted)] py-8 text-center">Cargando lotes FIFO...</div>
          ) : !detail ? (
            <div className="text-sm text-[var(--accent-negative)] py-8 text-center">
              No se pudieron cargar los lotes.
            </div>
          ) : (
            <>
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">
                  Lotes abiertos ({detail.open_lots.length})
                </h3>
                {detail.open_lots.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">Sin participaciones abiertas.</p>
                ) : (
                  <div className="overflow-x-auto rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-card)]">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-[var(--surface-subtle)] text-[var(--text-muted)]">
                        <tr>
                          <th className="px-3.5 py-2.5 font-medium">Fecha adq.</th>
                          <th className="px-3.5 py-2.5 font-medium">Plataforma</th>
                          <th className="px-3.5 py-2.5 text-right font-medium">Cantidad</th>
                          <th className="px-3.5 py-2.5 text-right font-medium">Coste base</th>
                          <th className="px-3.5 py-2.5 text-right font-medium">Ref. fiscal</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-hairline)] tabular-nums">
                        {detail.open_lots.map((l, idx) => (
                          <tr key={idx}>
                            <td className="px-3.5 py-2.5 text-[var(--text-primary)]">{formatDate(l.acq_date)}</td>
                            <td className="px-3.5 py-2.5 text-[var(--text-secondary)]">
                              {PLATFORM_LABELS[l.platform] ?? l.platform}
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-mono">{formatQty(l.quantity)}</td>
                            <td className="px-3.5 py-2.5 text-right font-medium">
                              {formatEur(l.cost_eur, hideAmounts)}
                            </td>
                            <td className="px-3.5 py-2.5 text-right text-[var(--text-muted)]">
                              {l.fiscal_ref_eur ? formatEur(l.fiscal_ref_eur, hideAmounts) : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">
                  Plusvalías / Minusvalías realizadas ({detail.realized_events.length})
                </h3>
                {detail.realized_events.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">Sin ventas realizadas todavía.</p>
                ) : (
                  <div className="overflow-x-auto rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-card)]">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-[var(--surface-subtle)] text-[var(--text-muted)]">
                        <tr>
                          <th className="px-3.5 py-2.5 font-medium">Venta</th>
                          <th className="px-3.5 py-2.5 font-medium">Adq. FIFO</th>
                          <th className="px-3.5 py-2.5 text-right font-medium">Cant.</th>
                          <th className="px-3.5 py-2.5 text-right font-medium">Coste</th>
                          <th className="px-3.5 py-2.5 text-right font-medium">Venta</th>
                          <th className="px-3.5 py-2.5 text-right font-medium">P&L</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-hairline)] tabular-nums">
                        {detail.realized_events.map((ev, idx) => {
                          const pnl = toNum(ev.realized_pnl_eur);
                          return (
                            <tr key={idx}>
                              <td className="px-3.5 py-2.5">{formatDate(ev.sell_date)}</td>
                              <td className="px-3.5 py-2.5 text-[var(--text-muted)]">{formatDate(ev.acq_date)}</td>
                              <td className="px-3.5 py-2.5 text-right font-mono">{formatQty(ev.quantity)}</td>
                              <td className="px-3.5 py-2.5 text-right">{formatEur(ev.cost_eur, hideAmounts)}</td>
                              <td className="px-3.5 py-2.5 text-right">{formatEur(ev.proceeds_eur, hideAmounts)}</td>
                              <td
                                className={`px-3.5 py-2.5 text-right font-semibold ${
                                  pnl >= 0 ? "text-[var(--accent-positive)]" : "text-[var(--accent-negative)]"
                                }`}
                              >
                                {formatEur(ev.realized_pnl_eur, hideAmounts)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
