import React, { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Trash2 } from "lucide-react";
import { apiFetch } from "../api/client";
import type { Asset, PendingEmail, PlatformType, TxType } from "../types";
import { formatDate } from "../utils/format";

interface PendingPageProps {
  assets: Asset[];
  refreshSignal: number;
  onResolved: () => void;
}

export const PendingPage: React.FC<PendingPageProps> = ({ assets, refreshSignal, onResolved }) => {
  const [items, setItems] = useState<PendingEmail[]>([]);
  const [selected, setSelected] = useState<PendingEmail | null>(null);
  const [platform, setPlatform] = useState<PlatformType>("myinvestor");
  const [assetId, setAssetId] = useState<number>(assets[0]?.id ?? 0);
  const [txType, setTxType] = useState<TxType>("buy");
  const [tradeDate, setTradeDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [quantity, setQuantity] = useState<string>("");
  const [unitPrice, setUnitPrice] = useState<string>("");
  const [netEur, setNetEur] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    const rows = await apiFetch<PendingEmail[]>("/api/pending");
    setItems(rows);
  };

  useEffect(() => {
    void load();
  }, [refreshSignal]);

  const openApprove = (item: PendingEmail) => {
    setSelected(item);
    setError(null);
    let draft: Record<string, string | number | null> = {};
    if (item.parsed_draft_json) {
      try {
        draft = JSON.parse(item.parsed_draft_json);
      } catch {
        draft = {};
      }
    }
    setPlatform((draft.platform as PlatformType) || item.detected_platform || "myinvestor");
    setAssetId(Number(draft.asset_id) || assets[0]?.id || 0);
    setTxType((draft.tx_type as TxType) || "buy");
    setTradeDate(
      typeof draft.trade_date === "string"
        ? draft.trade_date.slice(0, 10)
        : item.received_at.slice(0, 10)
    );
    setQuantity(draft.quantity ? String(draft.quantity) : "");
    setUnitPrice(draft.unit_price ? String(draft.unit_price) : "");
    setNetEur(draft.net_amount_eur ? String(draft.net_amount_eur) : "");
  };

  const handleApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setError(null);
    try {
      await apiFetch(`/api/pending/${selected.id}/approve`, {
        method: "POST",
        body: JSON.stringify({
          transaction: {
            platform,
            asset_id: Number(assetId),
            tx_type: txType,
            trade_date: `${tradeDate}T12:00:00Z`,
            quantity: quantity || "0",
            unit_price: unitPrice || "0",
            gross_amount: netEur || "0",
            fees: "0",
            tax_withheld: "0",
            net_amount_eur: txType === "reward" ? "0" : netEur || "0",
            currency: "EUR",
            fx_rate_to_eur: "1",
            notes: `Aprobado desde correo: ${selected.subject}`,
          },
        }),
      });
      setSelected(null);
      onResolved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error aprobando correo");
    }
  };

  const handleDismiss = async (id: number) => {
    if (!confirm("¿Descartar este correo de la bandeja de pendientes?")) return;
    await apiFetch(`/api/pending/${id}/dismiss`, { method: "POST" });
    if (selected?.id === id) setSelected(null);
    onResolved();
  };

  return (
    <div className="space-y-4">
      <div className="text-xs text-[var(--text-muted)] px-1">
        Aquí solo llegan los correos cuyo formato no se pudo parsear al 100 % o traspasos que requieren confirmación.
      </div>

      {items.length === 0 ? (
        <div className="content-card p-12 text-center">
          <div className="h-12 w-12 rounded-full bg-emerald-500/15 flex items-center justify-center mx-auto mb-3">
            <CheckCircle2 className="h-6 w-6 text-[var(--accent-positive)]" />
          </div>
          <div className="text-sm font-semibold text-[var(--text-primary)]">Bandeja al día</div>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            No hay correos con errores de parseo ni traspasos pendientes de revisión.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-3">
            {items.map((item) => (
              <div
                key={item.id}
                onClick={() => openApprove(item)}
                className={`content-card p-4 cursor-pointer transition ${
                  selected?.id === item.id ? "ring-2 ring-amber-500/50" : "hover:bg-[var(--surface-hover)]"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <AlertCircle className="h-4 w-4 text-[var(--accent-warn)] shrink-0" />
                      <span className="text-sm font-semibold text-[var(--text-primary)] truncate">
                        {item.subject || "(Sin asunto)"}
                      </span>
                    </div>
                    <div className="text-xs text-[var(--text-muted)] mt-1">
                      {formatDate(item.received_at)} · {item.detected_platform ?? "Desconocida"} · {item.status}
                    </div>
                    {item.error_message && (
                      <div className="text-xs text-[var(--accent-warn)] mt-1.5">{item.error_message}</div>
                    )}
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDismiss(item.id);
                    }}
                    className="p-1.5 rounded-full hover:bg-[var(--surface-hover)] text-[var(--text-muted)] hover:text-[var(--accent-negative)] cursor-pointer"
                    title="Descartar"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {selected && (
            <div className="lg-sheet rounded-[28px] p-5 space-y-4">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">Revisar y consolidar</h3>
              <pre className="text-[11px] text-[var(--text-secondary)] bg-[var(--surface-subtle)] border border-[var(--border-hairline)] rounded-2xl p-3 max-h-48 overflow-auto whitespace-pre-wrap">
                {selected.raw_body_text}
              </pre>

              <form onSubmit={handleApprove} className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-[var(--text-muted)] mb-1">Plataforma</label>
                    <select
                      value={platform}
                      onChange={(e) => setPlatform(e.target.value as PlatformType)}
                      className="w-full content-input px-3 py-2 text-xs"
                    >
                      <option value="myinvestor">MyInvestor</option>
                      <option value="trade_republic">Trade Republic</option>
                      <option value="cryptocom">Crypto.com</option>
                      <option value="other">Otras</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-[var(--text-muted)] mb-1">Tipo</label>
                    <select
                      value={txType}
                      onChange={(e) => setTxType(e.target.value as TxType)}
                      className="w-full content-input px-3 py-2 text-xs"
                    >
                      <option value="buy">Compra</option>
                      <option value="sell">Venta</option>
                      <option value="transfer_out">Traspaso (Salida)</option>
                      <option value="transfer_in">Traspaso (Entrada)</option>
                      <option value="reward">Recompensa (0 €)</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-[var(--text-muted)] mb-1">Activo</label>
                    <select
                      value={assetId}
                      onChange={(e) => setAssetId(Number(e.target.value))}
                      className="w-full content-input px-3 py-2 text-xs"
                    >
                      {assets.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-[var(--text-muted)] mb-1">Fecha</label>
                    <input
                      type="date"
                      value={tradeDate}
                      onChange={(e) => setTradeDate(e.target.value)}
                      className="w-full content-input px-3 py-2 text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs text-[var(--text-muted)] mb-1">Cantidad</label>
                    <input
                      type="number"
                      step="any"
                      required
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                      className="w-full content-input px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[var(--text-muted)] mb-1">Precio</label>
                    <input
                      type="number"
                      step="any"
                      value={unitPrice}
                      onChange={(e) => setUnitPrice(e.target.value)}
                      className="w-full content-input px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[var(--text-muted)] mb-1">Neto EUR</label>
                    <input
                      type="number"
                      step="any"
                      value={netEur}
                      onChange={(e) => setNetEur(e.target.value)}
                      className="w-full content-input px-3 py-2 text-xs"
                    />
                  </div>
                </div>

                {error && <div className="text-xs text-[var(--accent-negative)]">{error}</div>}

                <button
                  type="submit"
                  className="w-full py-2.5 rounded-full lg-primary-btn font-semibold text-xs cursor-pointer"
                >
                  Aprobar e incorporar al ledger
                </button>
              </form>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
