import React, { useEffect, useState } from "react";
import { AlertTriangle, Bell, Layers } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { apiFetch } from "../api/client";
import { LotsModal } from "../components/LotsModal";
import { usePrivacy } from "../context/PrivacyContext";
import type { DashboardSummary, HistoryPoint, Template } from "../types";
import {
  ASSET_CLASS_LABELS,
  formatEur,
  formatPct,
  formatQty,
  PLATFORM_LABELS,
  toNum,
} from "../utils/format";

interface DashboardPageProps {
  summary: DashboardSummary | null;
  dueReminders: Template[];
  onUseTemplate: (tpl: Template) => void;
}

const PIE_COLORS = ["#10b981", "#38bdf8", "#f59e0b", "#a855f7", "#f43f5e"];

export const DashboardPage: React.FC<DashboardPageProps> = ({
  summary,
  dueReminders,
  onUseTemplate,
}) => {
  const { hideAmounts } = usePrivacy();
  const [range, setRange] = useState<string>("ALL");
  const [history, setHistory] = useState<HistoryPoint[]>([]);
  const [lotsAssetId, setLotsAssetId] = useState<number | null>(null);

  useEffect(() => {
    apiFetch<HistoryPoint[]>(`/api/dashboard/history?range=${range}`)
      .then(setHistory)
      .catch(() => setHistory([]));
  }, [range, summary?.total_value_eur]);

  if (!summary) {
    return <div className="text-sm text-slate-400 py-12 text-center">Cargando resumen de cartera...</div>;
  }

  const unrealizedNum = toNum(summary.unrealized_pnl_eur);
  const realizedNum = toNum(summary.realized_pnl_eur);
  const xirrNum = summary.xirr_pct !== null ? toNum(summary.xirr_pct) : null;

  const chartData = history.map((p) => ({
    date: p.date.slice(5),
    valor: Number(toNum(p.portfolio_value_eur).toFixed(2)),
    invertido: Number(toNum(p.invested_capital_eur).toFixed(2)),
  }));

  return (
    <div className="space-y-6">
      {/* Monthly Recurring Reminders Banner */}
      {dueReminders.length > 0 && (
        <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <Bell className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-semibold text-emerald-200">
                Aportación mensual pendiente de registrar
              </div>
              <div className="text-xs text-slate-300 mt-0.5">
                {dueReminders.map((r) => r.name).join(" · ")}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {dueReminders.map((r) => (
              <button
                key={r.id}
                onClick={() => onUseTemplate(r)}
                className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition cursor-pointer"
              >
                Registrar {r.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="col-span-2 rounded-2xl bg-gradient-to-br from-slate-900 to-slate-900/60 border border-slate-800 p-4">
          <div className="text-xs text-slate-400">Valor total cartera</div>
          <div className="text-2xl sm:text-3xl font-bold text-white mt-1">
            {formatEur(summary.total_value_eur, hideAmounts)}
          </div>
          <div className="text-xs text-slate-400 mt-1">
            Invertido de bolsillo: <span className="text-slate-200">{formatEur(summary.total_invested_eur, hideAmounts)}</span>
          </div>
        </div>

        <div className="rounded-2xl bg-[#0f172a] border border-slate-800 p-4">
          <div className="text-xs text-slate-400">P&L latente</div>
          <div className={`text-lg font-bold mt-1 ${unrealizedNum >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
            {formatEur(summary.unrealized_pnl_eur, hideAmounts)}
          </div>
          <div className={`text-xs font-medium mt-0.5 ${unrealizedNum >= 0 ? "text-emerald-400/80" : "text-rose-400/80"}`}>
            {formatPct(summary.unrealized_pnl_pct)}
          </div>
        </div>

        <div className="rounded-2xl bg-[#0f172a] border border-slate-800 p-4">
          <div className="text-xs text-slate-400">TIR / XIRR anual</div>
          <div
            className={`text-lg font-bold mt-1 ${
              xirrNum === null ? "text-slate-300" : xirrNum >= 0 ? "text-sky-400" : "text-rose-400"
            }`}
          >
            {summary.xirr_pct !== null ? formatPct(summary.xirr_pct) : "—"}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Ponderada por flujo</div>
        </div>

        <div className="rounded-2xl bg-[#0f172a] border border-slate-800 p-4">
          <div className="text-xs text-slate-400">P&L realizado (FIFO)</div>
          <div className={`text-lg font-bold mt-1 ${realizedNum >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
            {formatEur(summary.realized_pnl_eur, hideAmounts)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Ventas cerradas</div>
        </div>

        <div className="rounded-2xl bg-[#0f172a] border border-slate-800 p-4">
          <div className="text-xs text-slate-400">Dividendos netos</div>
          <div className="text-lg font-bold text-slate-100 mt-1">
            {formatEur(summary.dividends_net_eur, hideAmounts)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Ref. promo: {formatEur(summary.total_fiscal_ref_rewards_eur, hideAmounts)}
          </div>
        </div>
      </div>

      {/* Historical Evolution Chart */}
      <div className="rounded-2xl bg-[#0f172a] border border-slate-800 p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-sm font-semibold text-white">Evolución de la cartera</h2>
            <p className="text-xs text-slate-400">Valor de mercado frente a capital aportado</p>
          </div>
          <div className="flex gap-1 bg-slate-900 p-1 rounded-xl border border-slate-800 self-start">
            {["1M", "3M", "YTD", "1A", "ALL"].map((rk) => (
              <button
                key={rk}
                onClick={() => setRange(rk)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition cursor-pointer ${
                  range === rk ? "bg-emerald-500/20 text-emerald-300" : "text-slate-400 hover:text-white"
                }`}
              >
                {rk === "ALL" ? "Todo" : rk}
              </button>
            ))}
          </div>
        </div>

        {chartData.length < 2 ? (
          <div className="h-56 flex items-center justify-center text-xs text-slate-500">
            Añade transacciones para visualizar la curva histórica de evolución.
          </div>
        ) : (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 5, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="valGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="date" stroke="#64748b" tick={{ fontSize: 11 }} />
                <YAxis
                  stroke="#64748b"
                  tick={{ fontSize: 11 }}
                  tickFormatter={(v) => (hideAmounts ? "••" : `${v}€`)}
                  width={62}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0f172a",
                    borderColor: "#334155",
                    borderRadius: "12px",
                    fontSize: "12px",
                  }}
                  formatter={(value, name) => [
                    formatEur(Array.isArray(value) ? value[0] : value, hideAmounts),
                    name === "valor" ? "Valor cartera" : "Capital aportado",
                  ]}
                />
                <Area
                  type="monotone"
                  dataKey="valor"
                  stroke="#10b981"
                  strokeWidth={2}
                  fill="url(#valGrad)"
                />
                <Area
                  type="monotone"
                  dataKey="invertido"
                  stroke="#38bdf8"
                  strokeWidth={1.8}
                  strokeDasharray="4 4"
                  fill="none"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Breakdown by Platform & Asset Class */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {[
          { title: "Desglose por plataforma", items: summary.by_platform },
          { title: "Desglose por clase de activo", items: summary.by_asset_class },
        ].map((section) => (
          <div key={section.title} className="rounded-2xl bg-[#0f172a] border border-slate-800 p-4 sm:p-5">
            <h2 className="text-sm font-semibold text-white mb-4">{section.title}</h2>
            {section.items.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">Sin posiciones activas.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                <div className="h-44">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={section.items.map((it) => ({
                          name: it.label,
                          value: Number(toNum(it.value_eur).toFixed(2)),
                        }))}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={45}
                        outerRadius={72}
                        paddingAngle={3}
                      >
                        {section.items.map((_, idx) => (
                          <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "#0f172a",
                          borderColor: "#334155",
                          borderRadius: "12px",
                          fontSize: "12px",
                        }}
                        formatter={(v) => formatEur(Array.isArray(v) ? v[0] : v, hideAmounts)}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="space-y-2.5">
                  {section.items.map((it, idx) => {
                    const pnl = toNum(it.unrealized_pnl_eur);
                    return (
                      <div key={it.key} className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                          />
                          <span className="text-slate-200 truncate">{it.label}</span>
                        </div>
                        <div className="text-right shrink-0 ml-2">
                          <div className="font-semibold text-white">
                            {formatEur(it.value_eur, hideAmounts)}
                          </div>
                          <div className={`text-[11px] ${pnl >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                            {toNum(it.weight_pct).toFixed(1)}% · {formatPct(it.unrealized_pnl_pct)}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Holdings Table */}
      <div className="rounded-2xl bg-[#0f172a] border border-slate-800 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">Posiciones en cartera ({summary.holdings.length})</h2>
          <span className="text-xs text-slate-400">Pulsa en un activo para ver lotes FIFO</span>
        </div>

        {summary.holdings.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Todavía no hay posiciones abiertas. Registra una operación manual o envía un correo de prueba.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-900/80 text-slate-400">
                <tr>
                  <th className="px-4 py-3">Activo</th>
                  <th className="px-4 py-3">Plataforma</th>
                  <th className="px-4 py-3 text-right">Cantidad</th>
                  <th className="px-4 py-3 text-right">Precio actual</th>
                  <th className="px-4 py-3 text-right">Valor</th>
                  <th className="px-4 py-3 text-right">Invertido</th>
                  <th className="px-4 py-3 text-right">P&L latente</th>
                  <th className="px-4 py-3 text-right">Peso</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {summary.holdings.map((h) => {
                  const pnl = toNum(h.unrealized_pnl_eur);
                  return (
                    <tr
                      key={h.asset_id}
                      onClick={() => setLotsAssetId(h.asset_id)}
                      className="hover:bg-slate-800/40 cursor-pointer transition"
                    >
                      <td className="px-4 py-3">
                        <div className="font-medium text-white flex items-center gap-1.5">
                          <Layers className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                          <span>{h.asset_name}</span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {ASSET_CLASS_LABELS[h.asset_class] ?? h.asset_class}
                          {h.isin ? ` · ${h.isin}` : ""}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-300">
                        {h.platforms.map((p) => PLATFORM_LABELS[p] ?? p).join(", ")}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-200">
                        {formatQty(h.quantity)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {h.is_stale && (
                            <span title="Cotización desactualizada o sin proveedor; puedes ajustar precio manual en Activos">
                              <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                            </span>
                          )}
                          <span className="text-slate-200">
                            {h.current_price_eur ? formatEur(h.current_price_eur, false) : "Coste"}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-500">{h.price_source}</div>
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-white">
                        {formatEur(h.current_value_eur, hideAmounts)}
                      </td>
                      <td className="px-4 py-3 text-right text-slate-300">
                        {formatEur(h.cost_basis_eur, hideAmounts)}
                      </td>
                      <td className={`px-4 py-3 text-right font-semibold ${pnl >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                        <div>{formatEur(h.unrealized_pnl_eur, hideAmounts)}</div>
                        <div className="text-[11px] font-normal">{formatPct(h.unrealized_pnl_pct)}</div>
                      </td>
                      <td className="px-4 py-3 text-right text-slate-400">
                        {toNum(h.weight_pct).toFixed(1)}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <LotsModal assetId={lotsAssetId} onClose={() => setLotsAssetId(null)} />
    </div>
  );
};
