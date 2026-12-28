import React, { useEffect, useState } from "react";
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Bell, ChevronRight } from "lucide-react";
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
import { useTheme } from "../context/ThemeContext";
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

const PIE_COLORS = ["#10b981", "#0ea5e9", "#f59e0b", "#8b5cf6", "#f43f5e"];

export const DashboardPage: React.FC<DashboardPageProps> = ({
  summary,
  dueReminders,
  onUseTemplate,
}) => {
  const { hideAmounts } = usePrivacy();
  const { resolvedDark } = useTheme();
  const [range, setRange] = useState<string>("ALL");
  const [history, setHistory] = useState<HistoryPoint[]>([]);
  const [lotsAssetId, setLotsAssetId] = useState<number | null>(null);

  useEffect(() => {
    apiFetch<HistoryPoint[]>(`/api/dashboard/history?range=${range}`)
      .then(setHistory)
      .catch(() => setHistory([]));
  }, [range, summary?.total_value_eur]);

  if (!summary) {
    return (
      <div className="text-sm text-[var(--text-muted)] py-16 text-center">
        Cargando resumen de cartera...
      </div>
    );
  }

  const unrealizedNum = toNum(summary.unrealized_pnl_eur);
  const realizedNum = toNum(summary.realized_pnl_eur);
  const xirrNum = summary.xirr_pct !== null ? toNum(summary.xirr_pct) : null;

  const chartData = history.map((p) => ({
    date: p.date.slice(5),
    valor: Number(toNum(p.portfolio_value_eur).toFixed(2)),
    invertido: Number(toNum(p.invested_capital_eur).toFixed(2)),
  }));

  const tooltipStyle = {
    backgroundColor: resolvedDark ? "rgba(15, 23, 42, 0.92)" : "rgba(255, 255, 255, 0.95)",
    borderColor: resolvedDark ? "rgba(255, 255, 255, 0.14)" : "rgba(15, 23, 42, 0.1)",
    borderRadius: "16px",
    color: resolvedDark ? "#f8fafc" : "#0f172a",
    boxShadow: "0 12px 28px rgba(0,0,0,0.18)",
    fontSize: "12px",
  };

  return (
    <div className="space-y-6">
      {/* Monthly Recurring Reminders Banner (Liquid Glass floating banner) */}
      {dueReminders.length > 0 && (
        <div className="lg-glass rounded-[24px] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="h-9 w-9 rounded-full bg-emerald-500/15 flex items-center justify-center shrink-0">
              <Bell className="h-4 w-4 text-[var(--accent-primary)]" />
            </div>
            <div>
              <div className="text-sm font-semibold text-[var(--text-primary)]">
                Aportación mensual pendiente
              </div>
              <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                {dueReminders.map((r) => r.name).join(" · ")}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {dueReminders.map((r) => (
              <button
                key={r.id}
                onClick={() => onUseTemplate(r)}
                className="px-4 py-2 rounded-full lg-primary-btn font-semibold text-xs cursor-pointer"
              >
                Registrar {r.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Apple Stocks-style Hero Portfolio Valuation + Evolution Chart */}
      <section className="content-card p-5 sm:p-7 space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <div className="text-xs font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Patrimonio total invertido
            </div>
            <div className="mt-1.5 flex flex-wrap items-baseline gap-3">
              <div className="text-4xl sm:text-5xl font-bold tracking-tight tabular-nums text-[var(--text-primary)]">
                {formatEur(summary.total_value_eur, hideAmounts)}
              </div>
              <span
                className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold tabular-nums ${
                  unrealizedNum >= 0
                    ? "bg-emerald-500/12 text-[var(--accent-positive)]"
                    : "bg-rose-500/12 text-[var(--accent-negative)]"
                }`}
              >
                {unrealizedNum >= 0 ? (
                  <ArrowUpRight className="h-3.5 w-3.5" />
                ) : (
                  <ArrowDownRight className="h-3.5 w-3.5" />
                )}
                {formatEur(summary.unrealized_pnl_eur, hideAmounts)} ({formatPct(summary.unrealized_pnl_pct)})
              </span>
            </div>
          </div>

          {/* Liquid Glass Segmented Timeframe Selector */}
          <div className="lg-segmented rounded-full p-1 inline-flex gap-0.5 self-start">
            {["1M", "3M", "YTD", "1A", "ALL"].map((rk) => (
              <button
                key={rk}
                onClick={() => setRange(rk)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium transition cursor-pointer ${
                  range === rk
                    ? "lg-active-lens text-[var(--text-primary)] font-semibold"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {rk === "ALL" ? "Todo" : rk}
              </button>
            ))}
          </div>
        </div>

        {/* Clean Secondary KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <div className="rounded-2xl bg-[var(--surface-subtle)] p-3.5">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">Capital aportado</div>
            <div className="text-base sm:text-lg font-semibold tabular-nums text-[var(--text-primary)] mt-0.5">
              {formatEur(summary.total_invested_eur, hideAmounts)}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">Dinero de bolsillo</div>
          </div>

          <div className="rounded-2xl bg-[var(--surface-subtle)] p-3.5">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">TIR / XIRR anual</div>
            <div
              className={`text-base sm:text-lg font-semibold tabular-nums mt-0.5 ${
                xirrNum === null
                  ? "text-[var(--text-primary)]"
                  : xirrNum >= 0
                  ? "text-[var(--accent-info)]"
                  : "text-[var(--accent-negative)]"
              }`}
            >
              {summary.xirr_pct !== null ? formatPct(summary.xirr_pct) : "—"}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">Ponderada por flujo</div>
          </div>

          <div className="rounded-2xl bg-[var(--surface-subtle)] p-3.5">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">Realizado (FIFO)</div>
            <div
              className={`text-base sm:text-lg font-semibold tabular-nums mt-0.5 ${
                realizedNum >= 0 ? "text-[var(--accent-positive)]" : "text-[var(--accent-negative)]"
              }`}
            >
              {formatEur(summary.realized_pnl_eur, hideAmounts)}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">Ventas cerradas</div>
          </div>

          <div className="rounded-2xl bg-[var(--surface-subtle)] p-3.5">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">Dividendos netos</div>
            <div className="text-base sm:text-lg font-semibold tabular-nums text-[var(--text-primary)] mt-0.5">
              {formatEur(summary.dividends_net_eur, hideAmounts)}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
              Ref. promo: {formatEur(summary.total_fiscal_ref_rewards_eur, hideAmounts)}
            </div>
          </div>
        </div>

        {/* Portfolio Value vs Invested Capital Chart */}
        {chartData.length < 2 ? (
          <div className="h-52 flex items-center justify-center text-xs text-[var(--text-muted)] rounded-2xl bg-[var(--surface-subtle)]">
            Añade al menos dos fechas de transacciones para visualizar la evolución histórica.
          </div>
        ) : (
          <div className="h-64 w-full pt-2">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="valGradLg" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={resolvedDark ? 0.32 : 0.24} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                <XAxis
                  dataKey="date"
                  stroke="var(--chart-axis)"
                  tick={{ fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  stroke="var(--chart-axis)"
                  tick={{ fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => (hideAmounts ? "••" : `${v}€`)}
                  width={62}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(value, name) => [
                    formatEur(Array.isArray(value) ? value[0] : value, hideAmounts),
                    name === "valor" ? "Valor cartera" : "Capital aportado",
                  ]}
                />
                <Area
                  type="monotone"
                  dataKey="valor"
                  stroke="#10b981"
                  strokeWidth={2.4}
                  fill="url(#valGradLg)"
                />
                <Area
                  type="monotone"
                  dataKey="invertido"
                  stroke="#0ea5e9"
                  strokeWidth={1.8}
                  strokeDasharray="4 4"
                  fill="none"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* Breakdown by Platform & Asset Class */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {[
          { title: "Por plataforma", items: summary.by_platform },
          { title: "Por clase de activo", items: summary.by_asset_class },
        ].map((section) => (
          <div key={section.title} className="content-card p-5">
            <h2 className="text-sm font-semibold text-[var(--text-primary)] mb-4">
              {section.title}
            </h2>
            {section.items.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-8 text-center">Sin posiciones activas.</p>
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
                        innerRadius={48}
                        outerRadius={74}
                        paddingAngle={3}
                        stroke="none"
                      >
                        {section.items.map((_, idx) => (
                          <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={tooltipStyle}
                        formatter={(v) => formatEur(Array.isArray(v) ? v[0] : v, hideAmounts)}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="space-y-3">
                  {section.items.map((it, idx) => {
                    const pnl = toNum(it.unrealized_pnl_eur);
                    return (
                      <div key={it.key} className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                          />
                          <span className="font-medium text-[var(--text-primary)] truncate">
                            {it.label}
                          </span>
                        </div>
                        <div className="text-right shrink-0 ml-2 tabular-nums">
                          <div className="font-semibold text-[var(--text-primary)]">
                            {formatEur(it.value_eur, hideAmounts)}
                          </div>
                          <div
                            className={`text-[11px] ${
                              pnl >= 0 ? "text-[var(--accent-positive)]" : "text-[var(--accent-negative)]"
                            }`}
                          >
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

      {/* Holdings Grouped List / Table */}
      <section className="content-card overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Posiciones en cartera ({summary.holdings.length})
          </h2>
          <span className="text-xs text-[var(--text-muted)]">Toca un activo para ver lotes FIFO</span>
        </div>

        {summary.holdings.length === 0 ? (
          <div className="p-10 text-center text-xs text-[var(--text-muted)]">
            Todavía no hay posiciones abiertas. Registra una operación manual o envía un correo.
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-hairline)]">
            {summary.holdings.map((h) => {
              const pnl = toNum(h.unrealized_pnl_eur);
              return (
                <button
                  key={h.asset_id}
                  onClick={() => setLotsAssetId(h.asset_id)}
                  className="w-full text-left px-5 py-4 hover:bg-[var(--surface-hover)] transition flex items-center justify-between gap-4 cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-[var(--text-primary)] truncate">
                        {h.asset_name}
                      </span>
                      {h.is_stale && (
                        <span title="Cotización desactualizada o sin proveedor">
                          <AlertTriangle className="h-3.5 w-3.5 text-[var(--accent-warn)] shrink-0" />
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[var(--text-muted)] mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>{h.platforms.map((p) => PLATFORM_LABELS[p] ?? p).join(", ")}</span>
                      <span>·</span>
                      <span>{ASSET_CLASS_LABELS[h.asset_class] ?? h.asset_class}</span>
                      <span>·</span>
                      <span className="font-mono tabular-nums">{formatQty(h.quantity)} uds</span>
                      {h.current_price_eur && (
                        <>
                          <span>·</span>
                          <span className="tabular-nums">@ {formatEur(h.current_price_eur, false)}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right tabular-nums">
                      <div className="font-semibold text-sm text-[var(--text-primary)]">
                        {formatEur(h.current_value_eur, hideAmounts)}
                      </div>
                      <div
                        className={`text-xs font-medium ${
                          pnl >= 0 ? "text-[var(--accent-positive)]" : "text-[var(--accent-negative)]"
                        }`}
                      >
                        {formatEur(h.unrealized_pnl_eur, hideAmounts)} ({formatPct(h.unrealized_pnl_pct)})
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        Inv. {formatEur(h.cost_basis_eur, hideAmounts)} · {toNum(h.weight_pct).toFixed(1)}%
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      <LotsModal assetId={lotsAssetId} onClose={() => setLotsAssetId(null)} />
    </div>
  );
};
