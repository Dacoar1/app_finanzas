import React, { useEffect, useState } from "react";
import { X } from "lucide-react";
import { apiFetch } from "../api/client";
import { useBodyScrollLock } from "../hooks/useBodyScrollLock";
import { useSheetSwipeDismiss } from "../hooks/useSheetSwipeDismiss";
import type { Asset, PlatformType, Template, Transaction, TxType } from "../types";

interface TransactionModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  assets: Asset[];
  templates: Template[];
  editingTx?: Transaction | null;
  prefillTemplate?: Template | null;
}

export const TransactionModal: React.FC<TransactionModalProps> = ({
  open,
  onClose,
  onSaved,
  assets,
  templates,
  editingTx,
  prefillTemplate,
}) => {
  const [mode, setMode] = useState<"single" | "transfer">("single");
  const [platform, setPlatform] = useState<PlatformType>("trade_republic");
  const [assetId, setAssetId] = useState<number>(assets[0]?.id ?? 0);
  const [destAssetId, setDestAssetId] = useState<number>(assets[1]?.id ?? assets[0]?.id ?? 0);
  const [txType, setTxType] = useState<TxType>("buy");
  const [tradeDate, setTradeDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [inDate, setInDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [quantity, setQuantity] = useState<string>("");
  const [inQuantity, setInQuantity] = useState<string>("");
  const [unitPrice, setUnitPrice] = useState<string>("");
  const [inUnitPrice, setInUnitPrice] = useState<string>("");
  const [grossAmount, setGrossAmount] = useState<string>("");
  const [fees, setFees] = useState<string>("0");
  const [taxWithheld, setTaxWithheld] = useState<string>("0");
  const [netAmountEur, setNetAmountEur] = useState<string>("");
  const [currency, setCurrency] = useState<string>("EUR");
  const [fxRate, setFxRate] = useState<string>("1");
  const [marketRefEur, setMarketRefEur] = useState<string>("");
  const [splitRatio, setSplitRatio] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [selectedTemplateId, setSelectedTemplateId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useBodyScrollLock(open);
  const { sheetRef, scrollRef, sheetStyle, backdropStyle } = useSheetSwipeDismiss(open, onClose);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingTx) {
      setMode("single");
      setPlatform(editingTx.platform);
      setAssetId(editingTx.asset_id);
      setTxType(editingTx.tx_type);
      setTradeDate(editingTx.trade_date.slice(0, 10));
      setQuantity(editingTx.quantity);
      setUnitPrice(editingTx.unit_price);
      setGrossAmount(editingTx.gross_amount);
      setFees(editingTx.fees);
      setTaxWithheld(editingTx.tax_withheld);
      setNetAmountEur(editingTx.net_amount_eur);
      setCurrency(editingTx.currency);
      setFxRate(editingTx.fx_rate_to_eur);
      setMarketRefEur(editingTx.market_value_ref_eur ?? "");
      setSplitRatio(editingTx.split_ratio ?? "");
      setNotes(editingTx.notes ?? "");
      setSelectedTemplateId(null);
    } else if (prefillTemplate) {
      applyTemplate(prefillTemplate);
    } else {
      setMode("single");
      setPlatform("trade_republic");
      setAssetId(assets[0]?.id ?? 0);
      setDestAssetId(assets[1]?.id ?? assets[0]?.id ?? 0);
      setTxType("buy");
      setTradeDate(new Date().toISOString().slice(0, 10));
      setInDate(new Date().toISOString().slice(0, 10));
      setQuantity("");
      setInQuantity("");
      setUnitPrice("");
      setInUnitPrice("");
      setGrossAmount("");
      setFees("0");
      setTaxWithheld("0");
      setNetAmountEur("");
      setCurrency("EUR");
      setFxRate("1");
      setMarketRefEur("");
      setSplitRatio("");
      setNotes("");
      setSelectedTemplateId(null);
    }
  }, [open, editingTx, prefillTemplate, assets]);

  const applyTemplate = (tpl: Template) => {
    setMode("single");
    setPlatform(tpl.platform);
    setAssetId(tpl.asset_id);
    setTxType(tpl.tx_type);
    setTradeDate(new Date().toISOString().slice(0, 10));
    setGrossAmount(tpl.default_amount_eur);
    setFees(tpl.default_fees_eur);
    setNetAmountEur(tpl.default_amount_eur);
    setQuantity("");
    setUnitPrice("");
    setCurrency("EUR");
    setFxRate("1");
    setNotes(`Plantilla: ${tpl.name}`);
    setSelectedTemplateId(tpl.id);
  };

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (mode === "transfer" && !editingTx) {
        await apiFetch("/api/transactions/transfer", {
          method: "POST",
          body: JSON.stringify({
            platform,
            source_asset_id: Number(assetId),
            dest_asset_id: Number(destAssetId),
            out_date: `${tradeDate}T12:00:00Z`,
            in_date: `${inDate}T12:00:00Z`,
            out_quantity: quantity || "0",
            in_quantity: inQuantity || "0",
            out_unit_price: unitPrice || "0",
            in_unit_price: inUnitPrice || "0",
            fees_eur: fees || "0",
            notes: notes || null,
          }),
        });
      } else {
        const body = {
          platform,
          asset_id: Number(assetId),
          tx_type: txType,
          trade_date: `${tradeDate}T12:00:00Z`,
          quantity: quantity || "0",
          unit_price: unitPrice || "0",
          gross_amount: grossAmount || "0",
          fees: fees || "0",
          tax_withheld: taxWithheld || "0",
          net_amount_eur: txType === "reward" ? "0" : netAmountEur || "0",
          currency: currency || "EUR",
          fx_rate_to_eur: fxRate || "1",
          market_value_ref_eur: marketRefEur ? marketRefEur : null,
          split_ratio: txType === "split" && splitRatio ? splitRatio : null,
          notes: notes || null,
          template_id: selectedTemplateId,
        };
        if (editingTx) {
          await apiFetch(`/api/transactions/${editingTx.id}`, {
            method: "PUT",
            body: JSON.stringify(body),
          });
        } else {
          await apiFetch("/api/transactions", {
            method: "POST",
            body: JSON.stringify(body),
          });
        }
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error guardando la operación");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] pt-[max(3.75rem,calc(env(safe-area-inset-top)+0.75rem))] sm:p-4"
      style={backdropStyle}
      onClick={onClose}
    >
      <div
        ref={sheetRef}
        style={sheetStyle}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg ios-sheet rounded-t-[28px] sm:rounded-[24px] overflow-hidden max-h-full sm:max-h-[90vh] flex flex-col will-change-transform"
      >
        {/* iOS grab handle + header */}
        <div data-sheet-handle="true" className="touch-none select-none">
          <div className="sm:hidden flex justify-center pt-2.5 pb-1">
            <div className="w-9 h-1 rounded-full bg-[var(--label-tertiary)]/50" />
          </div>

          <div className="flex items-center justify-between px-5 py-3.5 ios-hairline-b">
            <h2 className="text-[16px] font-semibold text-[var(--label-primary)]">
              {editingTx ? "Editar operación" : "Nueva operación"}
            </h2>
            <button
              onClick={onClose}
              className="h-8 w-8 rounded-full bg-[var(--bg-chip)] flex items-center justify-center text-[var(--label-secondary)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div ref={scrollRef} data-modal-scroll="true" className="overflow-y-auto overscroll-contain no-scrollbar">
        <form onSubmit={handleSubmit} className="p-5 pb-[max(1.75rem,env(safe-area-inset-bottom))] space-y-4">
          {!editingTx && templates.length > 0 && (
            <div>
              <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--label-tertiary)] mb-2">
                Plantillas
              </div>
              <div className="flex flex-wrap gap-1.5">
                {templates.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => applyTemplate(tpl)}
                    className={`px-3 py-1.5 rounded-full text-[12px] font-medium transition cursor-pointer ${
                      selectedTemplateId === tpl.id
                        ? "ios-btn-primary"
                        : "bg-[var(--bg-chip)] text-[var(--label-primary)]"
                    }`}
                  >
                    {tpl.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {!editingTx && (
            <div className="grid grid-cols-2 p-1 rounded-full bg-[var(--bg-chip)]">
              <button
                type="button"
                onClick={() => setMode("single")}
                className={`py-1.5 rounded-full text-[12px] font-medium transition cursor-pointer ${
                  mode === "single"
                    ? "bg-[var(--bg-surface)] text-[var(--label-primary)] shadow-sm font-semibold"
                    : "text-[var(--label-secondary)]"
                }`}
              >
                Operación
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("transfer");
                  setPlatform("myinvestor");
                }}
                className={`py-1.5 rounded-full text-[12px] font-medium transition cursor-pointer ${
                  mode === "transfer"
                    ? "bg-[var(--bg-surface)] text-[var(--label-primary)] shadow-sm font-semibold"
                    : "text-[var(--label-secondary)]"
                }`}
              >
                Traspaso FIFO
              </button>
            </div>
          )}

          {assets.length === 0 ? (
            <div className="p-3.5 rounded-2xl bg-[var(--amber-bg)] text-[var(--amber)] text-[13px]">
              Primero añade un activo en la pestaña <strong>Activos</strong>.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-[var(--label-secondary)] mb-1">Plataforma</label>
                  <select
                    value={platform}
                    onChange={(e) => setPlatform(e.target.value as PlatformType)}
                    className="w-full ios-input px-3 py-2.5 text-[14px]"
                  >
                    <option value="myinvestor">MyInvestor</option>
                    <option value="trade_republic">Trade Republic</option>
                    <option value="cryptocom">Crypto.com</option>
                    <option value="other">Otras</option>
                  </select>
                </div>

                {mode === "single" ? (
                  <div>
                    <label className="block text-[11px] text-[var(--label-secondary)] mb-1">Tipo</label>
                    <select
                      value={txType}
                      onChange={(e) => setTxType(e.target.value as TxType)}
                      className="w-full ios-input px-3 py-2.5 text-[14px]"
                    >
                      <option value="buy">Compra</option>
                      <option value="sell">Venta</option>
                      <option value="initial_position">Posición inicial</option>
                      <option value="reward">Recompensa (0 €)</option>
                      <option value="dividend">Dividendo</option>
                      <option value="split">Split</option>
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-[11px] text-[var(--label-secondary)] mb-1">Fecha salida</label>
                    <input
                      type="date"
                      value={tradeDate}
                      onChange={(e) => setTradeDate(e.target.value)}
                      required
                      className="w-full ios-input px-3 py-2.5 text-[14px]"
                    />
                  </div>
                )}
              </div>

              {mode === "single" ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-[var(--label-secondary)] mb-1">Activo</label>
                      <select
                        value={assetId}
                        onChange={(e) => setAssetId(Number(e.target.value))}
                        className="w-full ios-input px-3 py-2.5 text-[14px]"
                      >
                        {assets.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--label-secondary)] mb-1">Fecha</label>
                      <input
                        type="date"
                        value={tradeDate}
                        onChange={(e) => setTradeDate(e.target.value)}
                        required
                        className="w-full ios-input px-3 py-2.5 text-[14px]"
                      />
                    </div>
                  </div>

                  {txType === "split" ? (
                    <div>
                      <label className="block text-[11px] text-[var(--label-secondary)] mb-1">
                        Factor Split (ej. 10 para 10:1)
                      </label>
                      <input
                        type="number"
                        step="any"
                        required
                        value={splitRatio}
                        onChange={(e) => setSplitRatio(e.target.value)}
                        className="w-full ios-input px-3 py-2.5 text-[14px]"
                      />
                    </div>
                  ) : txType === "dividend" ? (
                    <div className="grid grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[11px] text-[var(--label-secondary)] mb-1">Bruto</label>
                        <input
                          type="number"
                          step="any"
                          value={grossAmount}
                          onChange={(e) => setGrossAmount(e.target.value)}
                          className="w-full ios-input px-3 py-2.5 text-[14px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[var(--label-secondary)] mb-1">Retención</label>
                        <input
                          type="number"
                          step="any"
                          value={taxWithheld}
                          onChange={(e) => setTaxWithheld(e.target.value)}
                          className="w-full ios-input px-3 py-2.5 text-[14px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[var(--label-secondary)] mb-1">Neto €</label>
                        <input
                          type="number"
                          step="any"
                          required
                          value={netAmountEur}
                          onChange={(e) => setNetAmountEur(e.target.value)}
                          className="w-full ios-input px-3 py-2.5 text-[14px]"
                        />
                      </div>
                    </div>
                  ) : (
                    <>
                      {editingTx?.review_status === "auto_unreviewed" && (
                        <div className="rounded-xl bg-[var(--bg-chip)] px-3 py-2 text-[12px] text-[var(--label-secondary)]">
                          Introduce las <strong>participaciones reales</strong> de tu bróker: el total en € se mantiene fijo y el precio unitario se recalcula solo.
                        </div>
                      )}
                      <div className="grid grid-cols-3 gap-2.5">
                        <div>
                          <label className="block text-[11px] text-[var(--label-secondary)] mb-1">Cantidad</label>
                          <input
                            type="number"
                            step="any"
                            required
                            value={quantity}
                            onChange={(e) => {
                              const nextQty = e.target.value;
                              setQuantity(nextQty);
                              const qNum = Number(nextQty);
                              const netNum = Number(netAmountEur || 0);
                              const fNum = Number(fees || 0);
                              // When editing an existing/auto-created fixed-EUR buy (or template with preset Total EUR),
                              // keep Total EUR fixed and compute the exact real unit price from real shares!
                              if (
                                qNum > 0 &&
                                txType !== "reward" &&
                                netNum > 0 &&
                                (Boolean(editingTx) || !unitPrice)
                              ) {
                                const grossNum = txType === "sell" ? netNum + fNum : Math.max(0, netNum - fNum);
                                setGrossAmount(grossNum.toFixed(2));
                                setUnitPrice((grossNum / qNum).toFixed(4));
                              } else if (qNum > 0 && unitPrice) {
                                const g = (qNum * Number(unitPrice)).toFixed(2);
                                setGrossAmount(g);
                                if (txType !== "reward") {
                                  const net = txType === "sell" ? Number(g) - fNum : Number(g) + fNum;
                                  setNetAmountEur(Math.max(0, net).toFixed(2));
                                }
                              }
                            }}
                            className="w-full ios-input px-3 py-2.5 text-[14px] tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[var(--label-secondary)] mb-1">Precio</label>
                          <input
                            type="number"
                            step="any"
                            value={unitPrice}
                            onChange={(e) => {
                              setUnitPrice(e.target.value);
                              if (quantity && e.target.value) {
                                const g = (Number(quantity) * Number(e.target.value)).toFixed(2);
                                setGrossAmount(g);
                                if (txType !== "reward") {
                                  const f = Number(fees || 0);
                                  const net = txType === "sell" ? Number(g) - f : Number(g) + f;
                                  setNetAmountEur(Math.max(0, net).toFixed(2));
                                }
                              }
                            }}
                            className="w-full ios-input px-3 py-2.5 text-[14px] tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[var(--label-secondary)] mb-1">Comisión</label>
                          <input
                            type="number"
                            step="any"
                            value={fees}
                            onChange={(e) => setFees(e.target.value)}
                            className="w-full ios-input px-3 py-2.5 text-[14px] tabular-nums"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2.5">
                        <div>
                          <label className="block text-[11px] text-[var(--label-secondary)] mb-1">
                            {txType === "reward" ? "Coste €" : "Total EUR"}
                          </label>
                          <input
                            type="number"
                            step="any"
                            disabled={txType === "reward"}
                            value={txType === "reward" ? "0" : netAmountEur}
                            onChange={(e) => {
                              const nextNet = e.target.value;
                              setNetAmountEur(nextNet);
                              const qNum = Number(quantity || 0);
                              const netNum = Number(nextNet || 0);
                              const fNum = Number(fees || 0);
                              if (qNum > 0 && netNum > 0) {
                                const grossNum = txType === "sell" ? netNum + fNum : Math.max(0, netNum - fNum);
                                setGrossAmount(grossNum.toFixed(2));
                                setUnitPrice((grossNum / qNum).toFixed(4));
                              }
                            }}
                            className="w-full ios-input px-3 py-2.5 text-[14px] tabular-nums disabled:opacity-45"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[var(--label-secondary)] mb-1">Divisa</label>
                          <input
                            type="text"
                            value={currency}
                            onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                            className="w-full ios-input px-3 py-2.5 text-[14px]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[var(--label-secondary)] mb-1">FX → EUR</label>
                          <input
                            type="number"
                            step="any"
                            value={fxRate}
                            onChange={(e) => setFxRate(e.target.value)}
                            className="w-full ios-input px-3 py-2.5 text-[14px] tabular-nums"
                          />
                        </div>
                      </div>

                      {txType === "reward" && (
                        <div>
                          <label className="block text-[11px] text-[var(--label-secondary)] mb-1">
                            Valor de mercado referencia fiscal EUR (opcional)
                          </label>
                          <input
                            type="number"
                            step="any"
                            value={marketRefEur}
                            onChange={(e) => setMarketRefEur(e.target.value)}
                            placeholder="Ej. 28.50"
                            className="w-full ios-input px-3 py-2.5 text-[14px]"
                          />
                        </div>
                      )}
                    </>
                  )}
                </>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-[var(--label-secondary)] mb-1">Fondo origen</label>
                      <select
                        value={assetId}
                        onChange={(e) => setAssetId(Number(e.target.value))}
                        className="w-full ios-input px-3 py-2.5 text-[14px]"
                      >
                        {assets.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--label-secondary)] mb-1">Fondo destino</label>
                      <select
                        value={destAssetId}
                        onChange={(e) => setDestAssetId(Number(e.target.value))}
                        className="w-full ios-input px-3 py-2.5 text-[14px]"
                      >
                        {assets.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-[var(--label-secondary)] mb-1">Part. salidas</label>
                      <input
                        type="number"
                        step="any"
                        required
                        value={quantity}
                        onChange={(e) => setQuantity(e.target.value)}
                        className="w-full ios-input px-3 py-2.5 text-[14px]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--label-secondary)] mb-1">Part. recibidas</label>
                      <input
                        type="number"
                        step="any"
                        required
                        value={inQuantity}
                        onChange={(e) => setInQuantity(e.target.value)}
                        className="w-full ios-input px-3 py-2.5 text-[14px]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--label-secondary)] mb-1">Fecha entrada</label>
                      <input
                        type="date"
                        required
                        value={inDate}
                        onChange={(e) => setInDate(e.target.value)}
                        className="w-full ios-input px-3 py-2.5 text-[14px]"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-[11px] text-[var(--label-secondary)] mb-1">Nota (opcional)</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full ios-input px-3 py-2.5 text-[14px]"
                />
              </div>

              {editingTx?.source === "email" && (
                <p className="text-[12px] text-[var(--label-secondary)] bg-[var(--bg-chip)] rounded-xl p-3">
                  Operación procedente de correo: al editarla quedará protegida frente a futuras sincronizaciones.
                </p>
              )}

              {error && <div className="text-[13px] text-[var(--neg)]">{error}</div>}

              <button
                type="submit"
                disabled={saving}
                className="w-full py-3.5 ios-btn-primary text-[15px] cursor-pointer disabled:opacity-40"
              >
                {saving ? "Guardando..." : "Guardar"}
              </button>
            </>
          )}
        </form>
        </div>
      </div>
    </div>
  );
};
