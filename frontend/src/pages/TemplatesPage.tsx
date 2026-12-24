import React, { useState } from "react";
import { Bell, Play, Plus, Trash2 } from "lucide-react";
import { apiFetch } from "../api/client";
import type { Asset, PlatformType, Template } from "../types";
import { formatEur, PLATFORM_LABELS } from "../utils/format";

interface TemplatesPageProps {
  templates: Template[];
  assets: Asset[];
  onChanged: () => void;
  onUseTemplate: (tpl: Template) => void;
}

export const TemplatesPage: React.FC<TemplatesPageProps> = ({
  templates,
  assets,
  onChanged,
  onUseTemplate,
}) => {
  const [name, setName] = useState("");
  const [platform, setPlatform] = useState<PlatformType>("trade_republic");
  const [assetId, setAssetId] = useState<number>(assets[0]?.id ?? 0);
  const [defaultAmount, setDefaultAmount] = useState("100");
  const [defaultFees, setDefaultFees] = useState("0");
  const [reminderEnabled, setReminderEnabled] = useState(true);
  const [reminderDay, setReminderDay] = useState("5");

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assetId && assets[0]) setAssetId(assets[0].id);
    await apiFetch("/api/templates", {
      method: "POST",
      body: JSON.stringify({
        name,
        platform,
        asset_id: Number(assetId || assets[0]?.id),
        tx_type: "buy",
        default_amount_eur: defaultAmount || "0",
        default_fees_eur: defaultFees || "0",
        reminder_enabled: reminderEnabled,
        reminder_day_of_month: reminderEnabled ? Number(reminderDay) : null,
      }),
    });
    setName("");
    onChanged();
  };

  const handleDelete = async (id: number) => {
    if (!confirm("¿Eliminar esta plantilla?")) return;
    await apiFetch(`/api/templates/${id}`, { method: "DELETE" });
    onChanged();
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleCreate}
        className="rounded-2xl bg-[#0f172a] border border-slate-800 p-4 sm:p-5 space-y-3"
      >
        <h2 className="text-sm font-semibold text-white">Nueva plantilla recurrente (1 clic)</h2>
        {assets.length === 0 ? (
          <p className="text-xs text-amber-300">Crea primero un activo en la pestaña Activos.</p>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                required
                placeholder="Ej. Aportación mensual Oro TR"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
              />
              <select
                value={platform}
                onChange={(e) => setPlatform(e.target.value as PlatformType)}
                className="rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
              >
                <option value="trade_republic">Trade Republic</option>
                <option value="myinvestor">MyInvestor</option>
                <option value="cryptocom">Crypto.com</option>
                <option value="other">Otras</option>
              </select>
              <select
                value={assetId || assets[0]?.id}
                onChange={(e) => setAssetId(Number(e.target.value))}
                className="rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
              >
                {assets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-center">
              <input
                type="number"
                step="any"
                placeholder="Importe habitual (€)"
                value={defaultAmount}
                onChange={(e) => setDefaultAmount(e.target.value)}
                className="rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
              />
              <input
                type="number"
                step="any"
                placeholder="Comisión (€)"
                value={defaultFees}
                onChange={(e) => setDefaultFees(e.target.value)}
                className="rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
              />
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={reminderEnabled}
                  onChange={(e) => setReminderEnabled(e.target.checked)}
                />
                <span>Aviso día</span>
                <input
                  type="number"
                  min={1}
                  max={28}
                  disabled={!reminderEnabled}
                  value={reminderDay}
                  onChange={(e) => setReminderDay(e.target.value)}
                  className="w-14 rounded-lg bg-slate-900 border border-slate-700 px-2 py-1 text-xs text-white disabled:opacity-40"
                />
              </div>
              <button
                type="submit"
                className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs py-2 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                Guardar plantilla
              </button>
            </div>
          </>
        )}
      </form>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {templates.map((tpl) => (
          <div
            key={tpl.id}
            className="rounded-2xl bg-[#0f172a] border border-slate-800 p-4 flex items-center justify-between gap-3"
          >
            <div>
              <div className="text-sm font-semibold text-white flex items-center gap-2">
                {tpl.name}
                {tpl.is_due_this_month && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px]">
                    Toca este mes
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-400 mt-1">
                {PLATFORM_LABELS[tpl.platform]} · {tpl.asset_name} · {formatEur(tpl.default_amount_eur, false)}
              </div>
              {tpl.reminder_enabled && tpl.reminder_day_of_month && (
                <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-1">
                  <Bell className="h-3 w-3" />
                  Recordatorio el día {tpl.reminder_day_of_month} de cada mes
                </div>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                onClick={() => onUseTemplate(tpl)}
                className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 text-xs font-medium cursor-pointer"
              >
                <Play className="h-3.5 w-3.5" />
                Usar
              </button>
              <button
                onClick={() => void handleDelete(tpl.id)}
                className="p-1.5 rounded-xl hover:bg-slate-800 text-rose-400 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
