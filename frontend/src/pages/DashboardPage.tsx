import React, { useEffect, useState } from "react";
import { AlertTriangle, Bell, CandlestickChart as CandleIcon, ChevronRight, TrendingUp } from "lucide-react";
import { Area, AreaChart, ResponsiveContainer, Tooltip } from "recharts";
import { apiFetch } from "../api/client";
import { CandlestickChart, type CandleDatum } from "../components/CandlestickChart";
import { LotsModal } from "../components/LotsModal";
import { usePrivacy } from "../context/PrivacyContext";
import { useTheme } from "../context/ThemeContext";
import type { DashboardSummary, HistoryPoint, Template } from "../types";
import {
  formatDate,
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

const ALLOC_COLORS = ["#30D158", "#0A84FF", "#FF9F0A", "#BF5AF2", "#FF453A"];

function assetBadgeLabel(name: string, assetClass: string): string {
  if (assetClass === "crypto") {
    const m = name.match(/\(([A-Z0-9]{2,5})\)/);
    if (m) return m[1];
  }
  const words = name.replace(/[^a-zA-Z0-9 ]/g, " ").trim().split(/\s+/);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return name.slice(0, 3).toUpperCase();
}

function shortChipLabel(name: string): string {
  const cleaned = name.replace(/\s*\([^)]*\)\s*/g, " ").trim();
  if (cleaned.length <= 20) return cleaned;
  return `${cleaned.slice(0, 19).trim()}…`;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  summary,
  dueReminders,
  onUseTemplate,
}) => {
  const { hideAmounts } = usePrivacy();
  const { resolvedDark } = useTheme();
  const [range, setRange] = useState<string>("MAX");
  const [chartType, setChartType] = useState<"line" | "candle">("line");
  const [selectedAssetIds, setSelectedAssetIds] = useState<number[]>([]);
  const [history, setHistory] = useState<HistoryPoint[]>([]);
  const [scrubPoint, setScrubPoint] = useState<{
    date: string;
    valor: number;
    invertido: number;
    open?: number;
    high?: number;
    low?: number;
    buyCount?: number;
    sellCount?: number;
    buyAmount?: number;
    sellAmount?: number;
  } | null>(null);
  const [allocTab, setAllocTab] = useState<"platform" | "class">("platform");
  const [lotsAssetId, setLotsAssetId] = useState<number | null>(null);

  const selectedKey = selectedAssetIds.slice().sort((a, b) => a - b).join(",");

  useEffect(() => {
    const params = new URLSearchParams({ range });
    if (selectedKey) params.set("asset_ids", selectedKey);
    apiFetch<HistoryPoint[]>(`/api/dashboard/history?${params.toString()}`)
      .then((pts) => {
        setHistory(pts);
        setScrubPoint(null);
      })
      .catch(() => setHistory([]));
  }, [range, selectedKey, summary?.total_value_eur]);

  if (!summary) {
    return (
      <div className="py-20 text-center text-[13px] text-[var(--label-secondary)]">
        Cargando cartera...
      </div>
    );
  }

  const toggleAsset = (assetId: number) => {
    setSelectedAssetIds((prev) =>
      prev.includes(assetId) ? prev.filter((id) => id !== assetId) : [...prev, assetId]
    );
  };

  const chartData = history.map((p) => ({
    date: p.date,
    valor: Number(toNum(p.portfolio_value_eur).toFixed(2)),
    invertido: Number(toNum(p.invested_capital_eur).toFixed(2)),
    buyCount: p.buy_count ?? 0,
    sellCount: p.sell_count ?? 0,
    buyAmount: toNum(p.buy_amount_eur),
    sellAmount: toNum(p.sell_amount_eur),
  }));

  const candleData: CandleDatum[] = chartData.map((p) => ({
    date: p.date,
    open: p.valor,
    high: p.valor,
    low: p.valor,
    close: p.valor,
    invested: p.invertido,
    buyCount: p.buyCount,
    sellCount: p.sellCount,
    buyAmount: p.buyAmount,
    sellAmount: p.sellAmount,
  }));

  const isFiltered = selectedAssetIds.length > 0;
  const activeHoldings = isFiltered
    ? summary.holdings.filter((h) => selectedAssetIds.includes(h.asset_id))
    : summary.holdings;

  const currentVal = isFiltered
    ? activeHoldings.reduce((acc, h) => acc + toNum(h.current_value_eur), 0)
    : toNum(summary.total_value_eur);
  const currentInv = isFiltered
    ? activeHoldings.reduce((acc, h) => acc + toNum(h.cost_basis_eur), 0)
    : toNum(summary.total_invested_eur);
  const currentPnl = isFiltered ? currentVal - currentInv : toNum(summary.unrealized_pnl_eur);
  const currentPnlPct = isFiltered
    ? currentInv > 0
      ? (currentPnl / currentInv) * 100
      : null
    : summary.unrealized_pnl_pct !== null
    ? toNum(summary.unrealized_pnl_pct)
    : null;

  const displayValue = scrubPoint ? scrubPoint.valor : currentVal;
  const displayInvested = scrubPoint ? scrubPoint.invertido : currentInv;
  const displayPnl = scrubPoint ? scrubPoint.valor - scrubPoint.invertido : currentPnl;
  const displayPnlPct = scrubPoint
    ? displayInvested > 0
      ? (displayPnl / displayInvested) * 100
      : null
    : currentPnlPct;

  const isPositive = displayPnl >= 0;
  const strokeColor = isPositive
    ? resolvedDark
      ? "#30D158"
      : "#248A3D"
    : resolvedDark
    ? "#FF453A"
    : "#D70015";
  const buyMarkerColor = resolvedDark ? "#30D158" : "#248A3D";
  const sellMarkerColor = resolvedDark ? "#FF453A" : "#D70015";
  const canvasStroke = resolvedDark ? "#000000" : "#F2F2F7";
  const investedStroke = resolvedDark ? "rgba(235, 235, 245, 0.42)" : "rgba(60, 60, 67, 0.36)";

  // Custom dot renderer for buy (+) and sell (-) markers directly on the main line chart
  const renderTradeDot = (props: {
    cx?: number;
    cy?: number;
    index?: number;
    payload?: (typeof chartData)[number];
  }) => {
    const { cx, cy, index, payload } = props;
    if (cx === undefined || cy === undefined || !payload) return <g key={`empty-${index ?? 0}`} />;
    const hasBuy = payload.buyCount > 0;
    const hasSell = payload.sellCount > 0;
    if (!hasBuy && !hasSell) return <g key={`empty-${index ?? 0}`} />;

    return (
      <g key={`trade-${payload.date}-${index ?? 0}`}>
        {hasBuy && (
          <g transform={`translate(${cx}, ${hasSell ? cy - 8 : cy})`}>
            <circle r={6.5} fill={buyMarkerColor} stroke={canvasStroke} strokeWidth={1.4} />
            <text
              x={0}
              y={3.2}
              textAnchor="middle"
              fontSize="10"
              fontWeight="700"
              fill="#FFFFFF"
            >
              +
            </text>
          </g>
        )}
        {hasSell && (
          <g transform={`translate(${cx}, ${hasBuy ? cy + 8 : cy})`}>
            <circle r={6.5} fill={sellMarkerColor} stroke={canvasStroke} strokeWidth={1.4} />
            <text
              x={0}
              y={3}
              textAnchor="middle"
              fontSize="10.5"
              fontWeight="700"
              fill="#FFFFFF"
            >
              −
            </text>
          </g>
        )}
      </g>
    );
  };

  const realizedNum = toNum(summary.realized_pnl_eur);
  const xirrNum = summary.xirr_pct !== null ? toNum(summary.xirr_pct) : null;
  const allocItems = allocTab === "platform" ? summary.by_platform : summary.by_asset_class;
  const allocMinRows = Math.max(summary.by_platform.length, summary.by_asset_class.length, 1);

  const selectionCaption = isFiltered
    ? selectedAssetIds.length === 1
      ? activeHoldings[0]?.asset_name ?? "1 activo seleccionado"
      : `${selectedAssetIds.length} activos acumulados`
    : "Toda la cartera";

  return (
    <div className="space-y-6">
      {dueReminders.length > 0 && (
        <div className="ios-group px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Bell className="h-4 w-4 text-[var(--amber)] shrink-0" />
            <div className="text-[13px] truncate">
              <span className="font-medium text-[var(--label-primary)]">Pendiente este mes: </span>
              <span className="text-[var(--label-secondary)]">{dueReminders[0].name}</span>
            </div>
          </div>
          <button
            onClick={() => onUseTemplate(dueReminders[0])}
            className="px-3 py-1.5 ios-btn-primary text-[12px] shrink-0 cursor-pointer"
          >
            Registrar
          </button>
        </div>
      )}

      {/* === HERO BALANCE + EDGE-TO-EDGE SCRUBBING CHART (LINE OR CANDLESTICKS) === */}
      <section className="pt-1">
        <div className="px-0.5 flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            {/* Fixed-height caption slot so toggling assets never shifts vertical layout */}
            <div className="h-[18px] leading-[18px] text-[11px] font-semibold uppercase tracking-wider text-[var(--label-tertiary)] truncate mb-1">
              {selectionCaption}
            </div>
            <div className="h-[42px] sm:h-[48px] flex items-center text-[36px] sm:text-[44px] font-bold tracking-[-0.03em] leading-none tabular-nums text-[var(--label-primary)] whitespace-nowrap">
              {formatEur(displayValue, hideAmounts)}
            </div>
            <div className="mt-1.5 h-[22px] flex items-center gap-2 text-[14px] font-medium tabular-nums whitespace-nowrap overflow-hidden">
              <span className={isPositive ? "text-[var(--pos)]" : "text-[var(--neg)]"}>
                {isPositive ? "+" : ""}
                {formatEur(displayPnl, hideAmounts)}
                {displayPnlPct !== null ? ` (${formatPct(displayPnlPct)})` : ""}
              </span>
              <span className="text-[var(--label-tertiary)] text-[12px] font-normal shrink-0">
                {scrubPoint ? formatDate(scrubPoint.date) : range}
              </span>
              {scrubPoint && (scrubPoint.buyCount ?? 0) > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[var(--pos-bg)] text-[var(--pos)] text-[11px] font-semibold shrink-0">
                  + {scrubPoint.buyAmount ? formatEur(scrubPoint.buyAmount, hideAmounts) : `${scrubPoint.buyCount} op.`}
                </span>
              )}
              {scrubPoint && (scrubPoint.sellCount ?? 0) > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[var(--neg-bg)] text-[var(--neg)] text-[11px] font-semibold shrink-0">
                  − {scrubPoint.sellAmount ? formatEur(scrubPoint.sellAmount, hideAmounts) : `${scrubPoint.sellCount} op.`}
                </span>
              )}
            </div>
          </div>

          {/* Line / Candlestick Toggle */}
          <div className="inline-flex p-0.5 rounded-full bg-[var(--bg-chip)] shrink-0 mt-5">
            <button
              onClick={() => {
                setChartType("line");
                setScrubPoint(null);
              }}
              aria-label="Gráfico de línea"
              title="Línea"
              className={`p-1.5 rounded-full transition cursor-pointer ${
                chartType === "line"
                  ? "bg-[var(--bg-surface)] text-[var(--label-primary)] shadow-xs"
                  : "text-[var(--label-secondary)]"
              }`}
            >
              <TrendingUp className="h-4 w-4" />
            </button>
            <button
              onClick={() => {
                setChartType("candle");
                setScrubPoint(null);
              }}
              aria-label="Gráfico de velas japonesas"
              title="Velas japonesas"
              className={`p-1.5 rounded-full transition cursor-pointer ${
                chartType === "candle"
                  ? "bg-[var(--bg-surface)] text-[var(--label-primary)] shadow-xs"
                  : "text-[var(--label-secondary)]"
              }`}
            >
              <CandleIcon className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Fixed-height single-line Legend synced live with chart scrubbing (0px shift) */}
        <div className="mt-2.5 px-0.5 h-[22px] flex items-center gap-3 text-[11px] sm:text-[12px] text-[var(--label-secondary)] tabular-nums whitespace-nowrap overflow-hidden">
          {chartType === "candle" && scrubPoint?.open !== undefined ? (
            <>
              <span>Ap <strong className="font-semibold text-[var(--label-primary)]">{formatEur(scrubPoint.open, hideAmounts)}</strong></span>
              <span>Máx <strong className="font-semibold text-[var(--pos)]">{formatEur(scrubPoint.high, hideAmounts)}</strong></span>
              <span>Mín <strong className="font-semibold text-[var(--neg)]">{formatEur(scrubPoint.low, hideAmounts)}</strong></span>
              <span className="hidden sm:inline">Ci <strong className="font-semibold text-[var(--label-primary)]">{formatEur(scrubPoint.valor, hideAmounts)}</strong></span>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block w-3.5 h-[2.5px] rounded-full shrink-0"
                  style={{ backgroundColor: strokeColor }}
                />
                <span>Valor</span>
                <strong className="font-semibold text-[var(--label-primary)]">
                  {formatEur(displayValue, hideAmounts)}
                </strong>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block w-3.5 border-t-[2px] border-dashed shrink-0"
                  style={{ borderColor: investedStroke }}
                />
                <span>Aportado</span>
                <strong className="font-semibold text-[var(--label-primary)]">
                  {formatEur(displayInvested, hideAmounts)}
                </strong>
              </span>
              <span className="hidden sm:inline-flex items-center gap-1 text-[var(--label-tertiary)]">
                <span className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-full bg-[var(--pos)] text-white text-[9px] font-bold leading-none">
                  +
                </span>
                <span>Compra</span>
                <span className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-full bg-[var(--neg)] text-white text-[9px] font-bold leading-none ml-1">
                  −
                </span>
                <span>Venta</span>
              </span>
            </>
          )}
        </div>

        {/* Chart Area (Exact same fixed height for Line and Candlesticks) */}
        <div
          className="mt-3 -mx-4 sm:mx-0 h-[195px] sm:h-[225px] select-none"
          onMouseLeave={() => setScrubPoint(null)}
          onTouchEnd={() => setScrubPoint(null)}
        >
          {chartData.length < 2 ? (
            <div className="h-full mx-4 sm:mx-0 rounded-2xl bg-[var(--bg-surface)] flex items-center justify-center text-[13px] text-[var(--label-tertiary)]">
              Sin suficiente histórico para la selección actual
            </div>
          ) : chartType === "candle" ? (
            <div className="px-4 sm:px-0 h-full">
              <CandlestickChart
                data={candleData}
                dark={resolvedDark}
                onScrub={(c) =>
                  setScrubPoint(
                    c
                      ? {
                          date: c.date,
                          valor: c.close,
                          invertido: c.invested ?? currentInv,
                          open: c.open,
                          high: c.high,
                          low: c.low,
                          buyCount: c.buyCount,
                          sellCount: c.sellCount,
                          buyAmount: c.buyAmount,
                          sellAmount: c.sellAmount,
                        }
                      : null
                  )
                }
              />
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={chartData}
                margin={{ top: 8, right: 0, left: 0, bottom: 4 }}
                onMouseMove={(state) => {
                  const p = state?.activePayload?.[0]?.payload;
                  if (p) setScrubPoint(p);
                }}
              >
                <defs>
                  <linearGradient id="trHeroGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={strokeColor} stopOpacity={resolvedDark ? 0.22 : 0.16} />
                    <stop offset="100%" stopColor={strokeColor} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <Tooltip
                  cursor={{
                    stroke: resolvedDark ? "rgba(255,255,255,0.25)" : "rgba(0,0,0,0.2)",
                    strokeWidth: 1,
                    strokeDasharray: "3 3",
                  }}
                  content={() => null}
                />
                <Area
                  type="monotone"
                  dataKey="invertido"
                  stroke={investedStroke}
                  strokeWidth={1.5}
                  strokeDasharray="4 4"
                  fill="none"
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="valor"
                  stroke={strokeColor}
                  strokeWidth={2.2}
                  fill="url(#trHeroGrad)"
                  dot={renderTradeDot}
                  activeDot={{ r: 4, fill: strokeColor, stroke: canvasStroke, strokeWidth: 1.5 }}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Clean Minimal Timeframe Strip including MAX */}
        <div className="mt-3 flex items-center justify-between sm:justify-start sm:gap-1.5 pb-3 ios-hairline-b">
          {["1M", "3M", "YTD", "1A", "3A", "MAX"].map((rk) => {
            const active = range === rk;
            return (
              <button
                key={rk}
                onClick={() => setRange(rk)}
                className={`px-3 py-1.5 rounded-full text-[12px] font-semibold transition cursor-pointer ${
                  active
                    ? "bg-[var(--btn-solid-bg)] text-[var(--btn-solid-fg)]"
                    : "text-[var(--label-secondary)] hover:text-[var(--label-primary)]"
                }`}
              >
                {rk}
              </button>
            );
          })}
        </div>

        {/* Multi-Select Accumulative Asset Filter Chips (zero width shift, zero scrollbar) */}
        {summary.holdings.length > 1 && (
          <div className="mt-3 flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap pb-0.5 -mx-4 px-4 sm:mx-0 sm:px-0">
            <button
              onClick={() => setSelectedAssetIds([])}
              className={`px-3 py-1.5 rounded-full text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                selectedAssetIds.length === 0
                  ? "bg-[var(--btn-solid-bg)] text-[var(--btn-solid-fg)]"
                  : "bg-[var(--bg-chip)] text-[var(--label-secondary)] hover:text-[var(--label-primary)]"
              }`}
            >
              Toda la cartera
            </button>

            {summary.holdings.map((h) => {
              const selected = selectedAssetIds.includes(h.asset_id);
              return (
                <button
                  key={h.asset_id}
                  onClick={() => toggleAsset(h.asset_id)}
                  className={`px-3 py-1.5 rounded-full text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    selected
                      ? "bg-[var(--btn-solid-bg)] text-[var(--btn-solid-fg)]"
                      : "bg-[var(--bg-chip)] text-[var(--label-secondary)] hover:text-[var(--label-primary)]"
                  }`}
                >
                  {shortChipLabel(h.asset_name)}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* === COMPACT KEY METRICS === */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="ios-group px-4 py-3">
          <div className="text-[11px] font-medium text-[var(--label-tertiary)]">Aportado</div>
          <div className="text-[16px] font-semibold tabular-nums text-[var(--label-primary)] mt-0.5">
            {formatEur(currentInv, hideAmounts)}
          </div>
        </div>

        <div className="ios-group px-4 py-3">
          <div className="text-[11px] font-medium text-[var(--label-tertiary)]">TIR / XIRR</div>
          <div
            className={`text-[16px] font-semibold tabular-nums mt-0.5 ${
              xirrNum === null
                ? "text-[var(--label-primary)]"
                : xirrNum >= 0
                ? "text-[var(--pos)]"
                : "text-[var(--neg)]"
            }`}
          >
            {summary.xirr_pct !== null ? formatPct(summary.xirr_pct) : "—"}
          </div>
        </div>

        <div className="ios-group px-4 py-3">
          <div className="text-[11px] font-medium text-[var(--label-tertiary)]">Realizado FIFO</div>
          <div
            className={`text-[16px] font-semibold tabular-nums mt-0.5 ${
              realizedNum >= 0 ? "text-[var(--label-primary)]" : "text-[var(--neg)]"
            }`}
          >
            {formatEur(summary.realized_pnl_eur, hideAmounts)}
          </div>
        </div>

        <div className="ios-group px-4 py-3">
          <div className="text-[11px] font-medium text-[var(--label-tertiary)]">Dividendos</div>
          <div className="text-[16px] font-semibold tabular-nums text-[var(--label-primary)] mt-0.5">
            {formatEur(summary.dividends_net_eur, hideAmounts)}
          </div>
        </div>
      </section>

      {/* === FINARY / iOS STORAGE-STYLE ALLOCATION BAR === */}
      {allocItems.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-[13px] font-semibold text-[var(--label-secondary)] uppercase tracking-wider">
              Distribución
            </h2>
            <div className="inline-flex p-0.5 rounded-full bg-[var(--bg-chip)]">
              <button
                onClick={() => setAllocTab("platform")}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                  allocTab === "platform"
                    ? "bg-[var(--bg-surface)] text-[var(--label-primary)] shadow-xs"
                    : "text-[var(--label-secondary)]"
                }`}
              >
                Plataformas
              </button>
              <button
                onClick={() => setAllocTab("class")}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                  allocTab === "class"
                    ? "bg-[var(--bg-surface)] text-[var(--label-primary)] shadow-xs"
                    : "text-[var(--label-secondary)]"
                }`}
              >
                Activos
              </button>
            </div>
          </div>

          <div className="ios-group p-4 space-y-4">
            <div className="h-2.5 w-full rounded-full overflow-hidden flex gap-[2px] bg-[var(--bg-chip)]">
              {allocItems.map((it, idx) => (
                <div
                  key={it.key}
                  style={{
                    width: `${Math.max(2, toNum(it.weight_pct))}%`,
                    backgroundColor: ALLOC_COLORS[idx % ALLOC_COLORS.length],
                  }}
                  className="h-full first:rounded-l-full last:rounded-r-full"
                />
              ))}
            </div>

            <div
              className="ios-divider -mx-4"
              style={{ minHeight: `${allocMinRows * 42}px` }}
            >
              {allocItems.map((it, idx) => {
                const pnl = toNum(it.unrealized_pnl_eur);
                return (
                  <div key={it.key} className="px-4 py-2.5 flex items-center justify-between text-[13px]">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: ALLOC_COLORS[idx % ALLOC_COLORS.length] }}
                      />
                      <span className="font-medium text-[var(--label-primary)] truncate">{it.label}</span>
                      <span className="text-[12px] text-[var(--label-tertiary)] tabular-nums">
                        {toNum(it.weight_pct).toFixed(1)}%
                      </span>
                    </div>
                    <div className="text-right tabular-nums shrink-0">
                      <span className="font-semibold text-[var(--label-primary)]">
                        {formatEur(it.value_eur, hideAmounts)}
                      </span>
                      <span
                        className={`ml-2 text-[12px] font-medium ${
                          pnl >= 0 ? "text-[var(--pos)]" : "text-[var(--neg)]"
                        }`}
                      >
                        {formatPct(it.unrealized_pnl_pct)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* === NATIVE iOS INSET GROUPED HOLDINGS LIST === */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-[13px] font-semibold text-[var(--label-secondary)] uppercase tracking-wider">
            Posiciones ({summary.holdings.length})
          </h2>
          <span className="text-[11px] text-[var(--label-tertiary)]">Toca para cotización y FIFO</span>
        </div>

        {summary.holdings.length === 0 ? (
          <div className="ios-group p-8 text-center text-[13px] text-[var(--label-secondary)]">
            Aún no hay posiciones en cartera. Pulsa <strong>+</strong> para registrar una operación.
          </div>
        ) : (
          <div className="ios-group ios-divider">
            {summary.holdings.map((h) => {
              const pnl = toNum(h.unrealized_pnl_eur);
              const badge = assetBadgeLabel(h.asset_name, h.asset_class);
              return (
                <button
                  key={h.asset_id}
                  onClick={() => setLotsAssetId(h.asset_id)}
                  className="w-full text-left px-4 py-3.5 hover:bg-[var(--bg-grouped-row-hover)] active:bg-[var(--bg-grouped-row-hover)] transition flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="h-10 w-10 rounded-full bg-[var(--bg-chip)] flex items-center justify-center text-[11px] font-bold tracking-tight text-[var(--label-primary)] shrink-0">
                      {badge}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[14px] font-semibold text-[var(--label-primary)] truncate">
                          {h.asset_name}
                        </span>
                        {h.is_stale && (
                          <AlertTriangle className="h-3.5 w-3.5 text-[var(--amber)] shrink-0" />
                        )}
                      </div>
                      <div className="text-[12px] text-[var(--label-secondary)] truncate mt-0.5 tabular-nums">
                        {formatQty(h.quantity)} uds · {h.platforms.map((p) => PLATFORM_LABELS[p] ?? p).join(", ")}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right tabular-nums">
                      <div className="text-[14px] font-semibold text-[var(--label-primary)]">
                        {formatEur(h.current_value_eur, hideAmounts)}
                      </div>
                      <div
                        className={`text-[12px] font-medium ${
                          pnl >= 0 ? "text-[var(--pos)]" : "text-[var(--neg)]"
                        }`}
                      >
                        {formatPct(h.unrealized_pnl_pct)}
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 text-[var(--label-tertiary)]" />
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
