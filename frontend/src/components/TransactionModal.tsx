import React, { useEffect, useState } from "react";
import { X } from "lucide-react";
import { apiFetch } from "../api/client";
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="w-full max-w-xl rounded-[28px] lg-sheet overflow-hidden my-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border-hairline)]">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            {editingTx ? "Editar operación" : "Nueva operación"}
          </h2>
          <button
            onClick={onClose}
            className="p-1 rounded-full hover:bg-[var(--surface-hover)] text-[var(--text-muted)] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
          {!editingTx && templates.length > 0 && (
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1.5">
                Rellenar con plantilla (1 clic)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {templates.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => applyTemplate(tpl)}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium transition cursor-pointer ${
                      selectedTemplateId === tpl.id
                        ? "lg-primary-btn"
                        : "lg-pill-btn"
                    }`}
                  >
                    {tpl.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {!editingTx && (
            <div className="flex gap-1 lg-segmented p-1 rounded-full">
              <button
                type="button"
                onClick={() => setMode("single")}
                className={`flex-1 py-1.5 rounded-full text-xs font-medium transition cursor-pointer ${
                  mode === "single"
                    ? "lg-active-lens text-[var(--text-primary)] font-semibold"
                    : "text-[var(--text-secondary)]"
                }`}
              >
                Operación simple
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("transfer");
                  setPlatform("myinvestor");
                }}
                className={`flex-1 py-1.5 rounded-full text-xs font-medium transition cursor-pointer ${
                  mode === "transfer"
                    ? "lg-active-lens text-[var(--text-primary)] font-semibold"
                    : "text-[var(--text-secondary)]"
                }`}
              >
                Traspaso entre fondos (FIFO)
              </button>
            </div>
          )}

          {assets.length === 0 ? (
            <div className="p-3.5 rounded-2xl bg-amber-500/12 border border-amber-500/30 text-[var(--accent-warn)] text-xs">
              Primero crea al menos un activo en la pestaña <strong>Activos</strong>.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1">Plataforma</label>
                  <select
                    value={platform}
                    onChange={(e) => setPlatform(e.target.value as PlatformType)}
                    className="w-full content-input px-3.5 py-2.5 text-sm"
                  >
                    <option value="myinvestor">MyInvestor</option>
                    <option value="trade_republic">Trade Republic</option>
                    <option value="cryptocom">Crypto.com</option>
                    <option value="other">Otras</option>
                  </select>
                </div>

                {mode === "single" ? (
                  <div>
                    <label className="block text-xs text-[var(--text-secondary)] mb-1">Tipo</label>
                    <select
                      value={txType}
                      onChange={(e) => setTxType(e.target.value as TxType)}
                      className="w-full content-input px-3.5 py-2.5 text-sm"
                    >
                      <option value="buy">Compra / Suscripción</option>
                      <option value="sell">Venta / Reembolso</option>
                      <option value="initial_position">Posición inicial</option>
                      <option value="reward">Recompensa promocional (0 €)</option>
                      <option value="dividend">Dividendo</option>
                      <option value="split">Split / Contrasplit</option>
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs text-[var(--text-secondary)] mb-1">Fecha salida</label>
                    <input
                      type="date"
                      value={tradeDate}
                      onChange={(e) => setTradeDate(e.target.value)}
                      required
                      className="w-full content-input px-3.5 py-2.5 text-sm"
                    />
                  </div>
                )}
              </div>

              {mode === "single" ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-[var(--text-secondary)] mb-1">Activo</label>
                      <select
                        value={assetId}
                        onChange={(e) => setAssetId(Number(e.target.value))}
                        className="w-full content-input px-3.5 py-2.5 text-sm"
                      >
                        {assets.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name} {a.isin ? `(${a.isin})` : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-[var(--text-secondary)] mb-1">Fecha operación</label>
                      <input
                        type="date"
                        value={tradeDate}
                        onChange={(e) => setTradeDate(e.target.value)}
                        required
                        className="w-full content-input px-3.5 py-2.5 text-sm"
                      />
                    </div>
                  </div>

                  {txType === "split" ? (
                    <div>
                      <label className="block text-xs text-[var(--text-secondary)] mb-1">
                        Factor Split (ej. 10 para 10:1, 0.1 para contrasplit 1:10)
                      </label>
                      <input
                        type="number"
                        step="any"
                        required
                        value={splitRatio}
                        onChange={(e) => setSplitRatio(e.target.value)}
                        className="w-full content-input px-3.5 py-2.5 text-sm"
                      />
                    </div>
                  ) : txType === "dividend" ? (
                    <div className="grid grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs text-[var(--text-secondary)] mb-1">Bruto</label>
                        <input
                          type="number"
                          step="any"
                          value={grossAmount}
                          onChange={(e) => setGrossAmount(e.target.value)}
                          className="w-full content-input px-3.5 py-2.5 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-[var(--text-secondary)] mb-1">Retención</label>
                        <input
                          type="number"
                          step="any"
                          value={taxWithheld}
                          onChange={(e) => setTaxWithheld(e.target.value)}
                          className="w-full content-input px-3.5 py-2.5 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-[var(--text-secondary)] mb-1">Neto EUR</label>
                        <input
                          type="number"
                          step="any"
                          required
                          value={netAmountEur}
                          onChange={(e) => setNetAmountEur(e.target.value)}
                          className="w-full content-input px-3.5 py-2.5 text-sm"
                        />
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-3 gap-3">
                        <div>
                          <label className="block text-xs text-[var(--text-secondary)] mb-1">Cantidad</label>
                          <input
                            type="number"
                            step="any"
                            required
                            value={quantity}
                            onChange={(e) => {
                              setQuantity(e.target.value);
                              if (e.target.value && unitPrice) {
                                const g = (Number(e.target.value) * Number(unitPrice)).toFixed(2);
                                setGrossAmount(g);
                                if (txType !== "reward") {
                                  const f = Number(fees || 0);
                                  const net = txType === "sell" ? Number(g) - f : Number(g) + f;
                                  setNetAmountEur(Math.max(0, net).toFixed(2));
                                }
                              }
                            }}
                            className="w-full content-input px-3.5 py-2.5 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[var(--text-secondary)] mb-1">Precio unit.</label>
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
                            className="w-full content-input px-3.5 py-2.5 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[var(--text-secondary)] mb-1">Comisiones</label>
                          <input
                            type="number"
                            step="any"
                            value={fees}
                            onChange={(e) => setFees(e.target.value)}
                            className="w-full content-input px-3.5 py-2.5 text-sm"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-3">
                        <div>
                          <label className="block text-xs text-[var(--text-secondary)] mb-1">
                            {txType === "reward" ? "Coste (€)" : "Neto EUR"}
                          </label>
                          <input
                            type="number"
                            step="any"
                            disabled={txType === "reward"}
                            value={txType === "reward" ? "0" : netAmountEur}
                            onChange={(e) => setNetAmountEur(e.target.value)}
                            className="w-full content-input px-3.5 py-2.5 text-sm disabled:opacity-50"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[var(--text-secondary)] mb-1">Divisa</label>
                          <input
                            type="text"
                            value={currency}
                            onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                            className="w-full content-input px-3.5 py-2.5 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[var(--text-secondary)] mb-1">FX a EUR</label>
                          <input
                            type="number"
                            step="any"
                            value={fxRate}
                            onChange={(e) => setFxRate(e.target.value)}
                            className="w-full content-input px-3.5 py-2.5 text-sm"
                          />
                        </div>
                      </div>

                      {txType === "reward" && (
                        <div>
                          <label className="block text-xs text-[var(--text-secondary)] mb-1">
                            Valor de mercado referencia fiscal EUR (opcional)
                          </label>
                          <input
                            type="number"
                            step="any"
                            value={marketRefEur}
                            onChange={(e) => setMarketRefEur(e.target.value)}
                            placeholder="Ej. 28.50"
                            className="w-full content-input px-3.5 py-2.5 text-sm"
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
                      <label className="block text-xs text-[var(--text-secondary)] mb-1">Fondo origen</label>
                      <select
                        value={assetId}
                        onChange={(e) => setAssetId(Number(e.target.value))}
                        className="w-full content-input px-3.5 py-2.5 text-sm"
                      >
                        {assets.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-[var(--text-secondary)] mb-1">Fondo destino</label>
                      <select
                        value={destAssetId}
                        onChange={(e) => setDestAssetId(Number(e.target.value))}
                        className="w-full content-input px-3.5 py-2.5 text-sm"
                      >
                        {assets.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs text-[var(--text-secondary)] mb-1">Part. salidas</label>
                      <input
                        type="number"
                        step="any"
                        required
                        value={quantity}
                        onChange={(e) => setQuantity(e.target.value)}
                        className="w-full content-input px-3.5 py-2.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[var(--text-secondary)] mb-1">Part. recibidas</label>
                      <input
                        type="number"
                        step="any"
                        required
                        value={inQuantity}
                        onChange={(e) => setInQuantity(e.target.value)}
                        className="w-full content-input px-3.5 py-2.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[var(--text-secondary)] mb-1">Fecha entrada</label>
                      <input
                        type="date"
                        required
                        value={inDate}
                        onChange={(e) => setInDate(e.target.value)}
                        className="w-full content-input px-3.5 py-2.5 text-sm"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">Notas (opcional)</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full content-input px-3.5 py-2.5 text-sm"
                />
              </div>

              {editingTx?.source === "email" && (
                <p className="text-xs text-[var(--accent-info)] bg-sky-500/10 border border-sky-500/20 rounded-2xl p-3">
                  Este movimiento proviene de correo. Al guardar se marcará como{" "}
                  <strong>edición manual protegida</strong> y ninguna sincronización futura lo sobrescribirá.
                </p>
              )}

              {error && (
                <div className="p-3 rounded-2xl bg-rose-500/12 border border-rose-500/30 text-[var(--accent-negative)] text-xs">
                  {error}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-full lg-pill-btn text-xs font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-full lg-primary-btn font-semibold text-xs cursor-pointer disabled:opacity-50"
                >
                  {saving ? "Guardando..." : "Guardar"}
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
};
