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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-[#111827] border border-slate-800 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-white">
              Lotes FIFO · {detail?.asset_name ?? "Cargando..."}
            </h2>
            <p className="text-xs text-slate-400">
              Fechas de adquisición originales (incluye arrastre de traspasos)
            </p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white cursor-pointer">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[75vh] overflow-y-auto">
          {loading ? (
            <div className="text-sm text-slate-400 py-8 text-center">Cargando lotes FIFO...</div>
          ) : !detail ? (
            <div className="text-sm text-rose-400 py-8 text-center">No se pudieron cargar los lotes.</div>
          ) : (
            <>
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                  Lotes abiertos ({detail.open_lots.length})
                </h3>
                {detail.open_lots.length === 0 ? (
                  <p className="text-xs text-slate-500">Sin participaciones abiertas.</p>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-800">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-900/90 text-slate-400">
                        <tr>
                          <th className="px-3 py-2">Fecha adq.</th>
                          <th className="px-3 py-2">Plataforma</th>
                          <th className="px-3 py-2 text-right">Cantidad</th>
                          <th className="px-3 py-2 text-right">Coste base</th>
                          <th className="px-3 py-2 text-right">Ref. fiscal</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {detail.open_lots.map((l, idx) => (
                          <tr key={idx}>
                            <td className="px-3 py-2 text-slate-200">{formatDate(l.acq_date)}</td>
                            <td className="px-3 py-2 text-slate-400">{PLATFORM_LABELS[l.platform] ?? l.platform}</td>
                            <td className="px-3 py-2 text-right font-mono">{formatQty(l.quantity)}</td>
                            <td className="px-3 py-2 text-right">{formatEur(l.cost_eur, hideAmounts)}</td>
                            <td className="px-3 py-2 text-right text-slate-400">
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
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                  Plusvalías / Minusvalías realizadas ({detail.realized_events.length})
                </h3>
                {detail.realized_events.length === 0 ? (
                  <p className="text-xs text-slate-500">Sin ventas realizadas todavía.</p>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-800">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-900/90 text-slate-400">
                        <tr>
                          <th className="px-3 py-2">Venta</th>
                          <th className="px-3 py-2">Adq. FIFO</th>
                          <th className="px-3 py-2 text-right">Cant.</th>
                          <th className="px-3 py-2 text-right">Coste</th>
                          <th className="px-3 py-2 text-right">Venta</th>
                          <th className="px-3 py-2 text-right">P&L</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {detail.realized_events.map((ev, idx) => {
                          const pnl = toNum(ev.realized_pnl_eur);
                          return (
                            <tr key={idx}>
                              <td className="px-3 py-2">{formatDate(ev.sell_date)}</td>
                              <td className="px-3 py-2 text-slate-400">{formatDate(ev.acq_date)}</td>
                              <td className="px-3 py-2 text-right font-mono">{formatQty(ev.quantity)}</td>
                              <td className="px-3 py-2 text-right">{formatEur(ev.cost_eur, hideAmounts)}</td>
                              <td className="px-3 py-2 text-right">{formatEur(ev.proceeds_eur, hideAmounts)}</td>
                              <td
                                className={`px-3 py-2 text-right font-semibold ${
                                  pnl >= 0 ? "text-emerald-400" : "text-rose-400"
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
