import React, { useState } from "react";
import { AlertTriangle, Edit3, Plus, RefreshCw, Sliders, Trash2, X } from "lucide-react";
import { apiFetch } from "../api/client";
import type { Asset, AssetClassType, QuoteProviderType } from "../types";
import { ASSET_CLASS_LABELS, formatEur } from "../utils/format";

interface AssetsPageProps {
  assets: Asset[];
  onChanged: () => void;
}

export const AssetsPage: React.FC<AssetsPageProps> = ({ assets, onChanged }) => {
  const [name, setName] = useState("");
  const [isin, setIsin] = useState("");
  const [assetClass, setAssetClass] = useState<AssetClassType>("etf");
  const [quoteProvider, setQuoteProvider] = useState<QuoteProviderType>("yahoo");
  const [quoteSymbol, setQuoteSymbol] = useState("");
  const [quoteCurrency, setQuoteCurrency] = useState("EUR");
  const [error, setError] = useState<string | null>(null);

  const [refreshingId, setRefreshingId] = useState<number | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Edit asset modal state
  const [editTarget, setEditTarget] = useState<Asset | null>(null);
  const [editName, setEditName] = useState("");
  const [editIsin, setEditIsin] = useState("");
  const [editClass, setEditClass] = useState<AssetClassType>("etf");
  const [editProvider, setEditProvider] = useState<QuoteProviderType>("yahoo");
  const [editSymbol, setEditSymbol] = useState("");
  const [editCurrency, setEditCurrency] = useState("EUR");
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  // Manual fallback price modal state
  const [manualTarget, setManualTarget] = useState<Asset | null>(null);
  const [manualPrice, setManualPrice] = useState("");

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/api/assets", {
        method: "POST",
        body: JSON.stringify({
          name,
          isin: isin || null,
          asset_class: assetClass,
          quote_provider: quoteProvider,
          quote_symbol: quoteSymbol || null,
          quote_currency: quoteCurrency || "EUR",
        }),
      });
      setName("");
      setIsin("");
      setQuoteSymbol("");
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error creando activo");
    }
  };

  const openEditModal = (asset: Asset) => {
    setEditTarget(asset);
    setEditName(asset.name);
    setEditIsin(asset.isin ?? "");
    setEditClass(asset.asset_class);
    setEditProvider(asset.quote_provider);
    setEditSymbol(asset.quote_symbol ?? "");
    setEditCurrency(asset.quote_currency || "EUR");
    setEditError(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setSavingEdit(true);
    setEditError(null);
    try {
      await apiFetch(`/api/assets/${editTarget.id}`, {
        method: "PUT",
        body: JSON.stringify({
          name: editName,
          isin: editIsin.trim() ? editIsin.trim().toUpperCase() : null,
          asset_class: editClass,
          quote_provider: editProvider,
          quote_symbol: editSymbol.trim() ? editSymbol.trim() : null,
          quote_currency: editCurrency.trim() ? editCurrency.trim().toUpperCase() : "EUR",
        }),
      });
      setEditTarget(null);
      onChanged();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Error actualizando activo");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (asset: Asset) => {
    setActionError(null);
    if (!confirm(`¿Eliminar el activo "${asset.name}" del catálogo?`)) return;
    try {
      await apiFetch(`/api/assets/${asset.id}`, { method: "DELETE" });
      onChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "No se pudo eliminar el activo");
    }
  };

  const handleSaveManualPrice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualTarget) return;
    await apiFetch(`/api/assets/${manualTarget.id}/manual-price`, {
      method: "PUT",
      body: JSON.stringify({ manual_price_eur: manualPrice ? manualPrice : null }),
    });
    setManualTarget(null);
    setManualPrice("");
    onChanged();
  };

  const refreshOne = async (assetId: number) => {
    setActionError(null);
    setRefreshingId(assetId);
    try {
      await apiFetch(`/api/assets/refresh-quotes?asset_id=${assetId}&force=true`, { method: "POST" });
      onChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Error actualizando cotización");
    } finally {
      setRefreshingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleCreate}
        className="rounded-2xl bg-[#0f172a] border border-slate-800 p-4 sm:p-5 space-y-3"
      >
        <h2 className="text-sm font-semibold text-white">Añadir activo al catálogo</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            required
            placeholder="Nombre (ej. Xetra-Gold ETC)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
          />
          <input
            type="text"
            placeholder="ISIN (ej. DE000A0S9GB0)"
            value={isin}
            onChange={(e) => setIsin(e.target.value.toUpperCase())}
            className="rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
          />
          <select
            value={assetClass}
            onChange={(e) => setAssetClass(e.target.value as AssetClassType)}
            className="rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
          >
            <option value="fund">Fondo de inversión</option>
            <option value="etf">ETF / ETC</option>
            <option value="stock">Acción</option>
            <option value="crypto">Criptomoneda</option>
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <select
            value={quoteProvider}
            onChange={(e) => setQuoteProvider(e.target.value as QuoteProviderType)}
            className="rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
          >
            <option value="yahoo">Yahoo Finance (Acción/ETF)</option>
            <option value="ft">Financial Times (NAV Fondo ISIN)</option>
            <option value="binance">Binance (Cripto EUR)</option>
            <option value="coingecko">CoinGecko (Cripto EUR)</option>
            <option value="manual">Solo precio manual</option>
          </select>
          <input
            type="text"
            placeholder="Ticker fuente (ej. 4GLD.DE, BTC, ISIN)"
            value={quoteSymbol}
            onChange={(e) => setQuoteSymbol(e.target.value)}
            className="rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
          />
          <input
            type="text"
            placeholder="Divisa (EUR, USD)"
            value={quoteCurrency}
            onChange={(e) => setQuoteCurrency(e.target.value.toUpperCase())}
            className="rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
          />
          <button
            type="submit"
            className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs py-2 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Añadir activo
          </button>
        </div>
        {error && <div className="text-xs text-rose-400">{error}</div>}
      </form>

      {actionError && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 px-4 py-2.5 text-xs text-rose-300 flex items-center justify-between">
          <span>{actionError}</span>
          <button onClick={() => setActionError(null)} className="text-rose-200 hover:text-white cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="rounded-2xl bg-[#0f172a] border border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-900/80 text-slate-400">
              <tr>
                <th className="px-4 py-3">Activo</th>
                <th className="px-4 py-3">Clase</th>
                <th className="px-4 py-3">Fuente / Ticker</th>
                <th className="px-4 py-3 text-right">Precio activo (EUR)</th>
                <th className="px-4 py-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {assets.map((a) => (
                <tr key={a.id} className="hover:bg-slate-800/30">
                  <td className="px-4 py-3">
                    <div className="font-medium text-white">{a.name}</div>
                    <div className="text-[11px] text-slate-500">{a.isin ?? "Sin ISIN"}</div>
                  </td>
                  <td className="px-4 py-3 text-slate-300">{ASSET_CLASS_LABELS[a.asset_class]}</td>
                  <td className="px-4 py-3 text-slate-300">
                    {a.quote_provider} · <span className="font-mono">{a.quote_symbol ?? "—"}</span> ({a.quote_currency})
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      {a.is_stale && <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />}
                      <span className="font-semibold text-white">
                        {a.effective_price_eur ? formatEur(a.effective_price_eur, false) : "—"}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {a.price_source}
                      {a.price_age_hours !== null ? ` · hace ${a.price_age_hours}h` : ""}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <div className="inline-flex gap-1">
                      <button
                        onClick={() => void refreshOne(a.id)}
                        disabled={refreshingId === a.id}
                        className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300 cursor-pointer disabled:opacity-50"
                        title="Actualizar cotización ahora"
                      >
                        <RefreshCw className={`h-4 w-4 ${refreshingId === a.id ? "animate-spin text-emerald-400" : ""}`} />
                      </button>
                      <button
                        onClick={() => openEditModal(a)}
                        className="p-1.5 rounded-lg hover:bg-slate-800 text-sky-300 cursor-pointer"
                        title="Editar activo (nombre, ISIN, fuente, ticker)"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        onClick={() => {
                          setManualTarget(a);
                          setManualPrice(a.manual_price_eur ?? a.effective_price_eur ?? "");
                        }}
                        className="p-1.5 rounded-lg hover:bg-slate-800 text-amber-300 cursor-pointer"
                        title="Precio manual de respaldo"
                      >
                        <Sliders className="h-4 w-4" />
                      </button>
                      <button
                        onClick={() => void handleDelete(a)}
                        className="p-1.5 rounded-lg hover:bg-slate-800 text-rose-400 cursor-pointer"
                        title="Eliminar activo (solo si no tiene operaciones)"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Asset Modal */}
      {editTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-[#111827] border border-slate-800 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
              <h3 className="text-sm font-semibold text-white">Editar activo</h3>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="p-5 space-y-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Nombre</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">ISIN (opcional)</label>
                  <input
                    type="text"
                    value={editIsin}
                    onChange={(e) => setEditIsin(e.target.value.toUpperCase())}
                    placeholder="Ej. IE000ZYRH0Q7"
                    className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Clase de activo</label>
                  <select
                    value={editClass}
                    onChange={(e) => setEditClass(e.target.value as AssetClassType)}
                    className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white"
                  >
                    <option value="fund">Fondo de inversión</option>
                    <option value="etf">ETF / ETC</option>
                    <option value="stock">Acción</option>
                    <option value="crypto">Criptomoneda</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Proveedor de precios</label>
                  <select
                    value={editProvider}
                    onChange={(e) => setEditProvider(e.target.value as QuoteProviderType)}
                    className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white"
                  >
                    <option value="yahoo">Yahoo Finance</option>
                    <option value="ft">Financial Times (NAV)</option>
                    <option value="binance">Binance (Cripto)</option>
                    <option value="coingecko">CoinGecko (Cripto)</option>
                    <option value="manual">Manual</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Ticker / Símbolo</label>
                  <input
                    type="text"
                    value={editSymbol}
                    onChange={(e) => setEditSymbol(e.target.value)}
                    placeholder="Ej. 4GLD.DE, BTC"
                    className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Divisa</label>
                  <input
                    type="text"
                    value={editCurrency}
                    onChange={(e) => setEditCurrency(e.target.value.toUpperCase())}
                    placeholder="EUR"
                    className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white"
                  />
                </div>
              </div>

              {editError && (
                <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs">
                  {editError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditTarget(null)}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer disabled:opacity-50"
                >
                  {savingEdit ? "Guardando..." : "Guardar cambios"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manual Fallback Price Modal */}
      {manualTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <form
            onSubmit={handleSaveManualPrice}
            className="w-full max-w-sm rounded-2xl bg-[#111827] border border-slate-800 p-5 space-y-4"
          >
            <h3 className="text-sm font-semibold text-white">
              Precio manual de respaldo · {manualTarget.name}
            </h3>
            <p className="text-xs text-slate-400">
              Deja el campo vacío para borrar el precio manual y volver a usar la cotización automática.
            </p>
            <input
              type="number"
              step="any"
              value={manualPrice}
              onChange={(e) => setManualPrice(e.target.value)}
              placeholder="Ej. 85.42"
              className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setManualTarget(null)}
                className="px-3 py-1.5 rounded-xl bg-slate-800 text-slate-300 text-xs cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-xs cursor-pointer"
              >
                Guardar
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
