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
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-xl ios-sheet rounded-t-[28px] sm:rounded-[24px] overflow-hidden max-h-[86vh] flex flex-col"
      >
        <div className="sm:hidden flex justify-center pt-2.5 pb-1">
          <div className="w-9 h-1 rounded-full bg-[var(--label-tertiary)]/50" />
        </div>

        <div className="flex items-center justify-between px-5 py-3.5 ios-hairline-b">
          <div className="min-w-0 pr-3">
            <h2 className="text-[16px] font-semibold text-[var(--label-primary)] truncate">
              {detail?.asset_name ?? "Lotes FIFO"}
            </h2>
            <p className="text-[12px] text-[var(--label-secondary)]">
              Desglose fiscal FIFO y fechas originales
            </p>
          </div>
          <button
            onClick={onClose}
            className="h-8 w-8 rounded-full bg-[var(--bg-chip)] flex items-center justify-center text-[var(--label-secondary)] shrink-0 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto safe-bottom">
          {loading ? (
            <div className="text-[13px] text-[var(--label-secondary)] py-10 text-center">Cargando lotes...</div>
          ) : !detail ? (
            <div className="text-[13px] text-[var(--neg)] py-10 text-center">No se pudieron cargar los lotes.</div>
          ) : (
            <>
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--label-tertiary)] mb-2 px-1">
                  Lotes abiertos ({detail.open_lots.length})
                </div>
                {detail.open_lots.length === 0 ? (
                  <p className="text-[13px] text-[var(--label-secondary)] px-1">Sin participaciones abiertas.</p>
                ) : (
                  <div className="ios-group ios-divider">
                    {detail.open_lots.map((l, idx) => (
                      <div key={idx} className="px-4 py-3 flex items-center justify-between gap-3">
                        <div>
                          <div className="text-[14px] font-medium text-[var(--label-primary)] tabular-nums">
                            {formatDate(l.acq_date)}
                          </div>
                          <div className="text-[12px] text-[var(--label-secondary)] tabular-nums">
                            {PLATFORM_LABELS[l.platform] ?? l.platform} · {formatQty(l.quantity)} uds
                          </div>
                        </div>
                        <div className="text-right tabular-nums">
                          <div className="text-[14px] font-semibold text-[var(--label-primary)]">
                            {formatEur(l.cost_eur, hideAmounts)}
                          </div>
                          <div className="text-[11px] text-[var(--label-tertiary)]">
                            {l.fiscal_ref_eur
                              ? `Ref. fiscal ${formatEur(l.fiscal_ref_eur, hideAmounts)}`
                              : `${formatEur(l.unit_cost_eur, hideAmounts)}/ud`}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {detail.realized_events.length > 0 && (
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--label-tertiary)] mb-2 px-1">
                    Plusvalías realizadas ({detail.realized_events.length})
                  </div>
                  <div className="ios-group ios-divider">
                    {detail.realized_events.map((ev, idx) => {
                      const pnl = toNum(ev.realized_pnl_eur);
                      return (
                        <div key={idx} className="px-4 py-3 flex items-center justify-between gap-3">
                          <div>
                            <div className="text-[14px] font-medium text-[var(--label-primary)] tabular-nums">
                              Venta {formatDate(ev.sell_date)}
                            </div>
                            <div className="text-[12px] text-[var(--label-secondary)] tabular-nums">
                              Adq. {formatDate(ev.acq_date)} · {formatQty(ev.quantity)} uds
                            </div>
                          </div>
                          <div className="text-right tabular-nums">
                            <div
                              className={`text-[14px] font-semibold ${
                                pnl >= 0 ? "text-[var(--pos)]" : "text-[var(--neg)]"
                              }`}
                            >
                              {formatEur(ev.realized_pnl_eur, hideAmounts)}
                            </div>
                            <div className="text-[11px] text-[var(--label-tertiary)]">
                              {formatEur(ev.cost_eur, hideAmounts)} → {formatEur(ev.proceeds_eur, hideAmounts)}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
