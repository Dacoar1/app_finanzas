import React, { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Edit3,
  Gift,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { apiFetch } from "../api/client";
import { usePrivacy } from "../context/PrivacyContext";
import { useBodyScrollLock } from "../hooks/useBodyScrollLock";
import { useSheetSwipeDismiss } from "../hooks/useSheetSwipeDismiss";
import type { Asset, PendingEmail, PlatformType, Transaction, TxType } from "../types";
import { formatDate, formatEur, formatQty, PLATFORM_LABELS, TX_TYPE_LABELS } from "../utils/format";

interface ActivityPageProps {
  assets: Asset[];
  pendingCount: number;
  refreshSignal: number;
  onEditTx: (tx: Transaction) => void;
  onChanged: () => void;
}

function monthHeader(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Otros";
  return d.toLocaleDateString("es-ES", { month: "long", year: "numeric" });
}

function txIcon(txType: TxType) {
  if (txType === "sell") return <ArrowUpRight className="h-4 w-4 text-[var(--neg)]" />;
  if (txType === "reward") return <Gift className="h-4 w-4 text-[var(--amber)]" />;
  if (txType === "transfer_in" || txType === "transfer_out")
    return <ArrowLeftRight className="h-4 w-4 text-[var(--blue)]" />;
  return <ArrowDownLeft className="h-4 w-4 text-[var(--pos)]" />;
}

export const ActivityPage: React.FC<ActivityPageProps> = ({
  assets,
  pendingCount,
  refreshSignal,
  onEditTx,
  onChanged,
}) => {
  const { hideAmounts } = usePrivacy();
  const [subTab, setSubTab] = useState<"ledger" | "pending">("ledger");

  // Ledger state
  const [txs, setTxs] = useState<Transaction[]>([]);
  const [platformFilter, setPlatformFilter] = useState<string>("");
  const [onlyUnreviewed, setOnlyUnreviewed] = useState(false);
  const [onlyDeleted, setOnlyDeleted] = useState(false);

  // Pending state
  const [pendingItems, setPendingItems] = useState<PendingEmail[]>([]);
  const [selectedPending, setSelectedPending] = useState<PendingEmail | null>(null);
  const [pPlatform, setPPlatform] = useState<PlatformType>("myinvestor");
  const [pAssetId, setPAssetId] = useState<number>(assets[0]?.id ?? 0);
  const [pTxType, setPTxType] = useState<TxType>("buy");
  const [pDate, setPDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [pQty, setPQty] = useState<string>("");
  const [pPrice, setPPrice] = useState<string>("");
  const [pNet, setPNet] = useState<string>("");
  const [pError, setPError] = useState<string | null>(null);

  useBodyScrollLock(Boolean(selectedPending));
  const { sheetRef, scrollRef, sheetStyle, backdropStyle } = useSheetSwipeDismiss(
    Boolean(selectedPending),
    () => setSelectedPending(null)
  );

  useEffect(() => {
    const params = new URLSearchParams();
    if (platformFilter) params.set("platform", platformFilter);
    if (onlyUnreviewed) params.set("review_status", "auto_unreviewed");
    if (onlyDeleted) params.set("only_deleted", "true");
    apiFetch<Transaction[]>(`/api/transactions?${params.toString()}`)
      .then(setTxs)
      .catch(() => setTxs([]));
  }, [platformFilter, onlyUnreviewed, onlyDeleted, refreshSignal]);

  useEffect(() => {
    apiFetch<PendingEmail[]>("/api/pending")
      .then(setPendingItems)
      .catch(() => setPendingItems([]));
  }, [refreshSignal]);

  const groupedTxs = useMemo(() => {
    const groups: { month: string; items: Transaction[] }[] = [];
    for (const tx of txs) {
      const m = monthHeader(tx.trade_date);
      const last = groups[groups.length - 1];
      if (last && last.month === m) {
        last.items.push(tx);
      } else {
        groups.push({ month: m, items: [tx] });
      }
    }
    return groups;
  }, [txs]);

  const markReviewed = async (tx: Transaction) => {
    await apiFetch(`/api/transactions/${tx.id}`, {
      method: "PUT",
      body: JSON.stringify({ review_status: "reviewed" }),
    });
    onChanged();
  };

  const handleDelete = async (tx: Transaction) => {
    if (!confirm("¿Eliminar esta transacción? (Si viene de correo, no volverá a reimportarse)")) return;
    await apiFetch(`/api/transactions/${tx.id}`, { method: "DELETE" });
    onChanged();
  };

  const handleRestore = async (tx: Transaction) => {
    await apiFetch(`/api/transactions/${tx.id}/restore`, { method: "POST" });
    onChanged();
  };

  const openApprove = (item: PendingEmail) => {
    setSelectedPending(item);
    setPError(null);
    let draft: Record<string, string | number | null> = {};
    if (item.parsed_draft_json) {
      try {
        draft = JSON.parse(item.parsed_draft_json);
      } catch {
        draft = {};
      }
    }
    setPPlatform((draft.platform as PlatformType) || item.detected_platform || "myinvestor");
    setPAssetId(Number(draft.asset_id) || assets[0]?.id || 0);
    setPTxType((draft.tx_type as TxType) || "buy");
    setPDate(
      typeof draft.trade_date === "string"
        ? draft.trade_date.slice(0, 10)
        : item.received_at.slice(0, 10)
    );
    setPQty(draft.quantity ? String(draft.quantity) : "");
    setPPrice(draft.unit_price ? String(draft.unit_price) : "");
    setPNet(draft.net_amount_eur ? String(draft.net_amount_eur) : "");
  };

  const handleApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPending) return;
    setPError(null);
    try {
      await apiFetch(`/api/pending/${selectedPending.id}/approve`, {
        method: "POST",
        body: JSON.stringify({
          transaction: {
            platform: pPlatform,
            asset_id: Number(pAssetId),
            tx_type: pTxType,
            trade_date: `${pDate}T12:00:00Z`,
            quantity: pQty || "0",
            unit_price: pPrice || "0",
            gross_amount: pNet || "0",
            fees: "0",
            tax_withheld: "0",
            net_amount_eur: pTxType === "reward" ? "0" : pNet || "0",
            currency: "EUR",
            fx_rate_to_eur: "1",
            notes: `Aprobado desde correo: ${selectedPending.subject}`,
          },
        }),
      });
      setSelectedPending(null);
      onChanged();
    } catch (err) {
      setPError(err instanceof Error ? err.message : "Error aprobando correo");
    }
  };

  const handleDismiss = async (id: number) => {
    if (!confirm("¿Descartar este correo de la bandeja?")) return;
    await apiFetch(`/api/pending/${id}/dismiss`, { method: "POST" });
    if (selectedPending?.id === id) setSelectedPending(null);
    onChanged();
  };

  return (
    <div className="space-y-4">
      {/* Segmented Control: Movimientos | Pendientes */}
      <div className="grid grid-cols-2 p-1 rounded-full bg-[var(--bg-chip)]">
        <button
          onClick={() => setSubTab("ledger")}
          className={`py-1.5 rounded-full text-[13px] font-semibold transition cursor-pointer ${
            subTab === "ledger"
              ? "bg-[var(--bg-surface)] text-[var(--label-primary)] shadow-xs"
              : "text-[var(--label-secondary)]"
          }`}
        >
          Movimientos
        </button>
        <button
          onClick={() => setSubTab("pending")}
          className={`py-1.5 rounded-full text-[13px] font-semibold transition flex items-center justify-center gap-1.5 cursor-pointer ${
            subTab === "pending"
              ? "bg-[var(--bg-surface)] text-[var(--label-primary)] shadow-xs"
              : "text-[var(--label-secondary)]"
          }`}
        >
          Pendientes
          {pendingCount > 0 && (
            <span className="px-1.5 py-0.2 rounded-full bg-[var(--amber)] text-white text-[10px] font-bold">
              {pendingCount}
            </span>
          )}
        </button>
      </div>

      {subTab === "ledger" ? (
        <>
          {/* Native horizontal filter chips */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap pb-0.5">
            <button
              onClick={() => {
                setPlatformFilter("");
                setOnlyUnreviewed(false);
                setOnlyDeleted(false);
              }}
              className={`px-3.5 py-1.5 rounded-full text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                platformFilter === "" && !onlyUnreviewed && !onlyDeleted
                  ? "bg-[var(--btn-solid-bg)] text-[var(--btn-solid-fg)]"
                  : "bg-[var(--bg-chip)] text-[var(--label-secondary)]"
              }`}
            >
              Todas
            </button>

            {[
              { key: "myinvestor", label: "MyInvestor" },
              { key: "trade_republic", label: "Trade Republic" },
              { key: "cryptocom", label: "Crypto.com" },
            ].map((chip) => {
              const active = platformFilter === chip.key;
              return (
                <button
                  key={chip.key}
                  onClick={() =>
                    setPlatformFilter((prev) => (prev === chip.key ? "" : chip.key))
                  }
                  className={`px-3.5 py-1.5 rounded-full text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? "bg-[var(--btn-solid-bg)] text-[var(--btn-solid-fg)]"
                      : "bg-[var(--bg-chip)] text-[var(--label-secondary)]"
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}

            <button
              onClick={() => {
                setOnlyUnreviewed((v) => !v);
                setOnlyDeleted(false);
              }}
              className={`px-3.5 py-1.5 rounded-full text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                onlyUnreviewed
                  ? "bg-[var(--blue)] text-white"
                  : "bg-[var(--bg-chip)] text-[var(--label-secondary)]"
              }`}
            >
              Sin revisar
            </button>

            <button
              onClick={() => {
                setOnlyDeleted((v) => !v);
                setOnlyUnreviewed(false);
              }}
              className={`px-3.5 py-1.5 rounded-full text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                onlyDeleted
                  ? "bg-[var(--neg)] text-white"
                  : "bg-[var(--bg-chip)] text-[var(--label-secondary)]"
              }`}
            >
              Borrados
            </button>
          </div>

          {groupedTxs.length === 0 ? (
            <div className="ios-group p-10 text-center text-[13px] text-[var(--label-secondary)]">
              {onlyDeleted
                ? "No hay movimientos borrados."
                : "No hay movimientos con los filtros seleccionados."}
            </div>
          ) : (
            <div className="space-y-5">
              {groupedTxs.map((group) => (
                <section key={group.month} className="space-y-2">
                  <h3 className="text-[12px] font-semibold uppercase tracking-wider text-[var(--label-tertiary)] px-1">
                    {group.month}
                  </h3>
                  <div className="ios-group ios-divider">
                    {group.items.map((tx) => (
                      <div
                        key={tx.id}
                        className={`px-4 py-3.5 flex items-center justify-between gap-3 transition ${
                          tx.is_deleted ? "opacity-45 line-through" : "hover:bg-[var(--bg-grouped-row-hover)]"
                        }`}
                      >
                        <div
                          onClick={() => !tx.is_deleted && onEditTx(tx)}
                          className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer"
                        >
                          <div className="h-9 w-9 rounded-full bg-[var(--bg-chip)] flex items-center justify-center shrink-0">
                            {txIcon(tx.tx_type)}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[14px] font-semibold text-[var(--label-primary)] truncate">
                                {tx.asset_name}
                              </span>
                              {tx.review_status === "auto_unreviewed" && !tx.is_deleted && (
                                <span className="h-2 w-2 rounded-full bg-[var(--blue)] shrink-0" title="Auto · Sin revisar" />
                              )}
                              {tx.is_manual_override && (
                                <ShieldCheck className="h-3.5 w-3.5 text-[var(--pos)] shrink-0" />
                              )}
                            </div>
                            <div className="text-[12px] text-[var(--label-secondary)] truncate mt-0.5 tabular-nums">
                              {TX_TYPE_LABELS[tx.tx_type] ?? tx.tx_type} · {PLATFORM_LABELS[tx.platform] ?? tx.platform} ·{" "}
                              {formatDate(tx.trade_date)}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <div
                            onClick={() => !tx.is_deleted && onEditTx(tx)}
                            className="text-right tabular-nums cursor-pointer"
                          >
                            <div className="text-[14px] font-semibold text-[var(--label-primary)]">
                              {formatEur(tx.net_amount_eur, hideAmounts)}
                            </div>
                            <div className="text-[11px] text-[var(--label-tertiary)]">
                              {tx.tx_type === "dividend"
                                ? "Dividendo"
                                : `${formatQty(tx.quantity)} uds`}
                            </div>
                          </div>

                          <div className="flex items-center">
                            {tx.is_deleted ? (
                              <button
                                onClick={() => void handleRestore(tx)}
                                className="p-1.5 rounded-full text-[var(--pos)] hover:bg-[var(--bg-chip)] cursor-pointer"
                                title="Restaurar"
                              >
                                <RotateCcw className="h-4 w-4" />
                              </button>
                            ) : (
                              <>
                                {tx.review_status === "auto_unreviewed" && (
                                  <button
                                    onClick={() => void markReviewed(tx)}
                                    className="p-1.5 rounded-full text-[var(--blue)] hover:bg-[var(--bg-chip)] cursor-pointer"
                                    title="Marcar revisado"
                                  >
                                    <Check className="h-4 w-4" />
                                  </button>
                                )}
                                <button
                                  onClick={() => onEditTx(tx)}
                                  className="hidden sm:inline-flex p-1.5 rounded-full text-[var(--label-secondary)] hover:bg-[var(--bg-chip)] cursor-pointer"
                                  title="Editar"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  onClick={() => void handleDelete(tx)}
                                  className="p-1.5 rounded-full text-[var(--label-tertiary)] hover:text-[var(--neg)] hover:bg-[var(--bg-chip)] cursor-pointer"
                                  title="Eliminar"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </>
      ) : (
        /* Pending Emails Queue */
        <>
          {pendingItems.length === 0 ? (
            <div className="ios-group p-10 text-center">
              <CheckCircle2 className="h-7 w-7 text-[var(--pos)] mx-auto mb-2" />
              <div className="text-[14px] font-semibold text-[var(--label-primary)]">Todo al día</div>
              <p className="text-[12px] text-[var(--label-secondary)] mt-1">
                No hay correos pendientes de revisar ni errores de parseo.
              </p>
            </div>
          ) : (
            <div className="ios-group ios-divider">
              {pendingItems.map((item) => (
                <div
                  key={item.id}
                  onClick={() => openApprove(item)}
                  className="px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[var(--bg-grouped-row-hover)] cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <AlertCircle className="h-4 w-4 text-[var(--amber)] shrink-0" />
                      <span className="text-[14px] font-semibold text-[var(--label-primary)] truncate">
                        {item.subject || "(Sin asunto)"}
                      </span>
                    </div>
                    <div className="text-[12px] text-[var(--label-secondary)] mt-0.5">
                      {formatDate(item.received_at)} · {item.detected_platform ?? "Desconocida"}
                    </div>
                    {item.error_message && (
                      <div className="text-[12px] text-[var(--amber)] mt-1">{item.error_message}</div>
                    )}
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDismiss(item.id);
                    }}
                    className="p-2 rounded-full text-[var(--label-tertiary)] hover:text-[var(--neg)] cursor-pointer"
                    title="Descartar"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Review Bottom Sheet */}
          {selectedPending && (
            <div
              className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] pt-[max(3.75rem,calc(env(safe-area-inset-top)+0.75rem))] sm:p-4"
              style={backdropStyle}
              onClick={() => setSelectedPending(null)}
            >
              <div
                ref={sheetRef}
                style={sheetStyle}
                onClick={(e) => e.stopPropagation()}
                className="w-full sm:max-w-lg ios-sheet rounded-t-[28px] sm:rounded-[24px] overflow-hidden max-h-full sm:max-h-[90vh] flex flex-col will-change-transform"
              >
                <div data-sheet-handle="true" className="touch-none select-none">
                  <div className="sm:hidden flex justify-center pt-2.5 pb-1">
                    <div className="w-9 h-1 rounded-full bg-[var(--label-tertiary)]/50" />
                  </div>
                  <div className="flex items-center justify-between px-5 py-3.5 ios-hairline-b">
                    <h3 className="text-[16px] font-semibold text-[var(--label-primary)]">Revisar correo</h3>
                    <button
                      onClick={() => setSelectedPending(null)}
                      className="h-8 w-8 rounded-full bg-[var(--bg-chip)] flex items-center justify-center text-[var(--label-secondary)] cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div ref={scrollRef} data-modal-scroll="true" className="overflow-y-auto overscroll-contain no-scrollbar">
                <form onSubmit={handleApprove} className="p-5 pb-[max(1.75rem,env(safe-area-inset-bottom))] space-y-3.5">
                  <pre className="text-[11px] text-[var(--label-secondary)] bg-[var(--bg-input)] rounded-xl p-3 max-h-40 overflow-auto whitespace-pre-wrap">
                    {selectedPending.raw_body_text}
                  </pre>

                  <div className="grid grid-cols-2 gap-3">
                    <select
                      value={pPlatform}
                      onChange={(e) => setPPlatform(e.target.value as PlatformType)}
                      className="ios-input px-3 py-2.5 text-[14px]"
                    >
                      <option value="myinvestor">MyInvestor</option>
                      <option value="trade_republic">Trade Republic</option>
                      <option value="cryptocom">Crypto.com</option>
                      <option value="other">Otras</option>
                    </select>
                    <select
                      value={pTxType}
                      onChange={(e) => setPTxType(e.target.value as TxType)}
                      className="ios-input px-3 py-2.5 text-[14px]"
                    >
                      <option value="buy">Compra</option>
                      <option value="sell">Venta</option>
                      <option value="transfer_out">Traspaso (Salida)</option>
                      <option value="transfer_in">Traspaso (Entrada)</option>
                      <option value="reward">Recompensa (0 €)</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <select
                      value={pAssetId}
                      onChange={(e) => setPAssetId(Number(e.target.value))}
                      className="ios-input px-3 py-2.5 text-[14px]"
                    >
                      {assets.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="date"
                      value={pDate}
                      onChange={(e) => setPDate(e.target.value)}
                      className="ios-input px-3 py-2.5 text-[14px]"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2.5">
                    <input
                      type="number"
                      step="any"
                      required
                      placeholder="Cantidad"
                      value={pQty}
                      onChange={(e) => setPQty(e.target.value)}
                      className="ios-input px-3 py-2.5 text-[14px]"
                    />
                    <input
                      type="number"
                      step="any"
                      placeholder="Precio"
                      value={pPrice}
                      onChange={(e) => setPPrice(e.target.value)}
                      className="ios-input px-3 py-2.5 text-[14px]"
                    />
                    <input
                      type="number"
                      step="any"
                      placeholder="Neto €"
                      value={pNet}
                      onChange={(e) => setPNet(e.target.value)}
                      className="ios-input px-3 py-2.5 text-[14px]"
                    />
                  </div>

                  {pError && <div className="text-[13px] text-[var(--neg)]">{pError}</div>}

                  <button type="submit" className="w-full py-3.5 ios-btn-primary text-[15px] cursor-pointer">
                    Aprobar e incorporar
                  </button>
                </form>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
