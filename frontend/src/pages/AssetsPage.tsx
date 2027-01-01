import React, { useState } from "react";
import { AlertTriangle, ChevronRight, Plus, RefreshCw, Sliders, Trash2, X } from "lucide-react";
import { apiFetch } from "../api/client";
import { AssetIcon } from "../components/AssetIcon";
import { useBodyScrollLock } from "../hooks/useBodyScrollLock";
import { useSheetSwipeDismiss } from "../hooks/useSheetSwipeDismiss";
import type { Asset, AssetClassType, QuoteProviderType } from "../types";
import { ASSET_CLASS_LABELS, formatEur } from "../utils/format";

interface AssetsPageProps {
  assets: Asset[];
  onChanged: () => void;
}

export const AssetsPage: React.FC<AssetsPageProps> = ({ assets, onChanged }) => {
  const [sheetMode, setSheetMode] = useState<"closed" | "create" | "edit" | "manual">("closed");
  const [targetAsset, setTargetAsset] = useState<Asset | null>(null);

  // Create / Edit fields
  const [name, setName] = useState("");
  const [isin, setIsin] = useState("");
  const [assetClass, setAssetClass] = useState<AssetClassType>("etf");
  const [quoteProvider, setQuoteProvider] = useState<QuoteProviderType>("yahoo");
  const [quoteSymbol, setQuoteSymbol] = useState("");
  const [quoteCurrency, setQuoteCurrency] = useState("EUR");
  const [iconUrl, setIconUrl] = useState("");
  const [manualPrice, setManualPrice] = useState("");
  const [saving, setSaving] = useState(false);
  const [refreshingId, setRefreshingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useBodyScrollLock(sheetMode !== "closed");
  const { sheetRef, scrollRef, sheetStyle, backdropStyle } = useSheetSwipeDismiss(
    sheetMode !== "closed",
    () => setSheetMode("closed"),
    sheetMode
  );

  const openCreate = () => {
    setTargetAsset(null);
    setName("");
    setIsin("");
    setAssetClass("etf");
    setQuoteProvider("yahoo");
    setQuoteSymbol("");
    setQuoteCurrency("EUR");
    setIconUrl("");
    setError(null);
    setSheetMode("create");
  };

  const openEdit = (a: Asset) => {
    setTargetAsset(a);
    setName(a.name);
    setIsin(a.isin ?? "");
    setAssetClass(a.asset_class);
    setQuoteProvider(a.quote_provider);
    setQuoteSymbol(a.quote_symbol ?? "");
    setQuoteCurrency(a.quote_currency || "EUR");
    setIconUrl(a.icon_url ?? "");
    setManualPrice(a.manual_price_eur ?? a.effective_price_eur ?? "");
    setError(null);
    setSheetMode("edit");
  };

  const handleSaveAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const body = {
        name,
        isin: isin.trim() ? isin.trim().toUpperCase() : null,
        asset_class: assetClass,
        quote_provider: quoteProvider,
        quote_symbol: quoteSymbol.trim() ? quoteSymbol.trim() : null,
        quote_currency: quoteCurrency.trim() ? quoteCurrency.trim().toUpperCase() : "EUR",
        icon_url: iconUrl.trim() ? iconUrl.trim() : null,
      };
      if (sheetMode === "edit" && targetAsset) {
        await apiFetch(`/api/assets/${targetAsset.id}`, { method: "PUT", body: JSON.stringify(body) });
      } else {
        await apiFetch("/api/assets", { method: "POST", body: JSON.stringify(body) });
      }
      setSheetMode("closed");
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error guardando activo");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveManualPrice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetAsset) return;
    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/api/assets/${targetAsset.id}/manual-price`, {
        method: "PUT",
        body: JSON.stringify({ manual_price_eur: manualPrice ? manualPrice : null }),
      });
      setSheetMode("closed");
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error guardando precio manual");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!targetAsset) return;
    if (!confirm(`¿Eliminar "${targetAsset.name}" del catálogo?`)) return;
    setError(null);
    try {
      await apiFetch(`/api/assets/${targetAsset.id}`, { method: "DELETE" });
      setSheetMode("closed");
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se puede eliminar este activo");
    }
  };

  const refreshOne = async (assetId: number) => {
    setRefreshingId(assetId);
    try {
      await apiFetch(`/api/assets/refresh-quotes?asset_id=${assetId}&force=true`, { method: "POST" });
      onChanged();
    } finally {
      setRefreshingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between px-1">
        <span className="text-[12px] font-semibold uppercase tracking-wider text-[var(--label-tertiary)]">
          Catálogo ({assets.length})
        </span>
        <button
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 ios-btn-primary text-[12px] cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
          Añadir activo
        </button>
      </div>

      {assets.length === 0 ? (
        <div className="ios-group p-10 text-center text-[13px] text-[var(--label-secondary)]">
          No hay activos todavía. Pulsa <strong>Añadir activo</strong> para configurar un ETF, fondo, acción o cripto.
        </div>
      ) : (
        <div className="ios-group ios-divider">
          {assets.map((a) => (
            <button
              key={a.id}
              onClick={() => openEdit(a)}
              className="w-full text-left px-4 py-3.5 hover:bg-[var(--bg-grouped-row-hover)] transition flex items-center justify-between gap-3 cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <AssetIcon
                  name={a.name}
                  assetClass={a.asset_class}
                  isin={a.isin}
                  quoteSymbol={a.quote_symbol}
                  iconUrl={a.icon_url}
                  size="sm"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[14px] font-semibold text-[var(--label-primary)] truncate">
                      {a.name}
                    </span>
                    {a.is_stale && <AlertTriangle className="h-3.5 w-3.5 text-[var(--amber)] shrink-0" />}
                  </div>
                  <div className="text-[12px] text-[var(--label-secondary)] truncate mt-0.5">
                    {ASSET_CLASS_LABELS[a.asset_class]} · {a.quote_provider}
                    {a.quote_symbol ? ` (${a.quote_symbol})` : ""}
                    {a.isin ? ` · ${a.isin}` : ""}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <div className="text-right tabular-nums">
                  <div className="text-[14px] font-semibold text-[var(--label-primary)]">
                    {a.effective_price_eur ? formatEur(a.effective_price_eur, false) : "—"}
                  </div>
                  <div className="text-[11px] text-[var(--label-tertiary)]">
                    {a.price_source === "manual"
                      ? "Manual"
                      : a.price_age_hours !== null
                      ? `hace ${a.price_age_hours}h`
                      : a.price_source}
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-[var(--label-tertiary)]" />
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Create / Edit Asset Bottom Sheet */}
      {(sheetMode === "create" || sheetMode === "edit") && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] pt-[max(3.75rem,calc(env(safe-area-inset-top)+0.75rem))] sm:p-4"
          style={backdropStyle}
          onClick={() => setSheetMode("closed")}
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
                <h3 className="text-[16px] font-semibold text-[var(--label-primary)]">
                  {sheetMode === "edit" ? "Editar activo" : "Nuevo activo"}
                </h3>
                <button
                  onClick={() => setSheetMode("closed")}
                  className="h-8 w-8 rounded-full bg-[var(--bg-chip)] flex items-center justify-center text-[var(--label-secondary)] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div ref={scrollRef} data-modal-scroll="true" className="overflow-y-auto overscroll-contain no-scrollbar">
            <form onSubmit={handleSaveAsset} className="p-5 pb-[max(1.75rem,env(safe-area-inset-bottom))] space-y-4">
              {/* Quick actions strip when editing */}
              {sheetMode === "edit" && targetAsset && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void refreshOne(targetAsset.id)}
                    disabled={refreshingId === targetAsset.id}
                    className="flex-1 py-2 px-3 rounded-xl bg-[var(--bg-chip)] text-[12px] font-medium text-[var(--label-primary)] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${refreshingId === targetAsset.id ? "animate-spin" : ""}`} />
                    Refrescar precio
                  </button>
                  <button
                    type="button"
                    onClick={() => setSheetMode("manual")}
                    className="flex-1 py-2 px-3 rounded-xl bg-[var(--bg-chip)] text-[12px] font-medium text-[var(--label-primary)] flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Sliders className="h-3.5 w-3.5" />
                    Precio manual
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete()}
                    className="p-2 rounded-xl bg-[var(--neg-bg)] text-[var(--neg)] cursor-pointer"
                    title="Eliminar activo"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              )}

              <div>
                <label className="block text-[11px] text-[var(--label-secondary)] mb-1">Nombre</label>
                <input
                  type="text"
                  required
                  placeholder="Ej. Xetra-Gold ETC"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full ios-input px-3.5 py-2.5 text-[14px]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-[var(--label-secondary)] mb-1">ISIN (opcional)</label>
                  <input
                    type="text"
                    placeholder="DE000A0S9GB0"
                    value={isin}
                    onChange={(e) => setIsin(e.target.value.toUpperCase())}
                    className="w-full ios-input px-3.5 py-2.5 text-[14px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--label-secondary)] mb-1">Clase</label>
                  <select
                    value={assetClass}
                    onChange={(e) => setAssetClass(e.target.value as AssetClassType)}
                    className="w-full ios-input px-3.5 py-2.5 text-[14px]"
                  >
                    <option value="fund">Fondo</option>
                    <option value="etf">ETF / ETC</option>
                    <option value="stock">Acción</option>
                    <option value="crypto">Cripto</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] text-[var(--label-secondary)] mb-1">Fuente</label>
                  <select
                    value={quoteProvider}
                    onChange={(e) => setQuoteProvider(e.target.value as QuoteProviderType)}
                    className="w-full ios-input px-2.5 py-2.5 text-[13px]"
                  >
                    <option value="yahoo">Yahoo</option>
                    <option value="ft">FT (NAV)</option>
                    <option value="binance">Binance</option>
                    <option value="coingecko">CoinGecko</option>
                    <option value="manual">Manual</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--label-secondary)] mb-1">Ticker</label>
                  <input
                    type="text"
                    placeholder="4GLD.DE"
                    value={quoteSymbol}
                    onChange={(e) => setQuoteSymbol(e.target.value)}
                    className="w-full ios-input px-3 py-2.5 text-[13px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--label-secondary)] mb-1">Divisa</label>
                  <input
                    type="text"
                    placeholder="EUR"
                    value={quoteCurrency}
                    onChange={(e) => setQuoteCurrency(e.target.value.toUpperCase())}
                    className="w-full ios-input px-3 py-2.5 text-[13px]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-[var(--label-secondary)] mb-1">
                  Icono personalizado (opcional · vacío = automático por empresa/ISIN)
                </label>
                <div className="flex items-center gap-2.5">
                  <AssetIcon
                    name={name || "A"}
                    assetClass={assetClass}
                    isin={isin}
                    quoteSymbol={quoteSymbol}
                    iconUrl={iconUrl}
                    size="sm"
                  />
                  <input
                    type="text"
                    placeholder="https://... o vacío para automático"
                    value={iconUrl}
                    onChange={(e) => setIconUrl(e.target.value)}
                    className="flex-1 ios-input px-3 py-2.5 text-[13px]"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {[
                    { val: "", label: "Automático" },
                    { val: "preset:btc", label: "Bitcoin" },
                    { val: "preset:gold", label: "Oro" },
                    { val: "preset:world", label: "Mundo" },
                    { val: "preset:emerging", label: "Emergentes" },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => setIconUrl(opt.val)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition cursor-pointer ${
                        iconUrl === opt.val
                          ? "bg-[var(--btn-solid-bg)] text-[var(--btn-solid-fg)]"
                          : "bg-[var(--bg-chip)] text-[var(--label-secondary)]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {error && <div className="text-[13px] text-[var(--neg)]">{error}</div>}

              <button
                type="submit"
                disabled={saving}
                className="w-full py-3.5 ios-btn-primary text-[15px] cursor-pointer disabled:opacity-40"
              >
                {saving ? "Guardando..." : "Guardar"}
              </button>
            </form>
            </div>
          </div>
        </div>
      )}

      {/* Manual Fallback Price Sheet */}
      {sheetMode === "manual" && targetAsset && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] pt-[max(3.75rem,calc(env(safe-area-inset-top)+0.75rem))] sm:p-4"
          style={backdropStyle}
          onClick={() => setSheetMode("closed")}
        >
          <div
            ref={sheetRef}
            style={sheetStyle}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm ios-sheet rounded-t-[28px] sm:rounded-[24px] p-5 pb-[max(1.75rem,env(safe-area-inset-bottom))] will-change-transform"
          >
          <form
            onSubmit={handleSaveManualPrice}
            className="space-y-4"
          >
            <div data-sheet-handle="true" className="touch-none select-none">
              <div className="sm:hidden flex justify-center -mt-2 pb-2">
                <div className="w-9 h-1 rounded-full bg-[var(--label-tertiary)]/50" />
              </div>
              <div>
                <h3 className="text-[16px] font-semibold text-[var(--label-primary)]">
                  Precio manual · {targetAsset.name}
                </h3>
                <p className="text-[12px] text-[var(--label-secondary)] mt-1">
                  Déjalo vacío para borrar el precio manual y volver a la fuente automática.
                </p>
              </div>
            </div>
            <input
              type="number"
              step="any"
              value={manualPrice}
              onChange={(e) => setManualPrice(e.target.value)}
              placeholder="Ej. 85.42"
              className="w-full ios-input px-3.5 py-3 text-[16px] tabular-nums"
            />
            {error && <div className="text-[13px] text-[var(--neg)]">{error}</div>}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setSheetMode("edit")}
                className="flex-1 py-3 rounded-full bg-[var(--bg-chip)] text-[14px] font-semibold text-[var(--label-primary)] cursor-pointer"
              >
                Volver
              </button>
              <button
                type="submit"
                disabled={saving}
                className="flex-1 py-3 ios-btn-primary text-[14px] cursor-pointer"
              >
                Guardar
              </button>
            </div>
          </form>
          </div>
        </div>
      )}
    </div>
  );
};
