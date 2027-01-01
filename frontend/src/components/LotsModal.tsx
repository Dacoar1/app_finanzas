import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CandlestickChart as CandleIcon, RotateCcw, TrendingUp, X } from "lucide-react";
import { Area, AreaChart, ReferenceLine, ResponsiveContainer, Tooltip, YAxis } from "recharts";
import { apiFetch } from "../api/client";
import { AssetIcon } from "./AssetIcon";
import { CandlestickChart, type CandleDatum } from "./CandlestickChart";
import { usePrivacy } from "../context/PrivacyContext";
import { useTheme } from "../context/ThemeContext";
import { useBodyScrollLock } from "../hooks/useBodyScrollLock";
import { computePresetStartIndex, useChartViewport } from "../hooks/useChartViewport";
import { useSheetSwipeDismiss } from "../hooks/useSheetSwipeDismiss";
import type { AssetLotsDetail, AssetPriceHistory } from "../types";
import { formatDate, formatEur, formatPct, formatQty, PLATFORM_LABELS, toNum } from "../utils/format";

interface LotsModalProps {
  assetId: number | null;
  onClose: () => void;
}

export const LotsModal: React.FC<LotsModalProps> = ({ assetId, onClose }) => {
  const { hideAmounts } = usePrivacy();
  const { resolvedDark } = useTheme();
  const [detail, setDetail] = useState<AssetLotsDetail | null>(null);
  const [priceHist, setPriceHist] = useState<AssetPriceHistory | null>(null);
  const [range, setRange] = useState<string>("1A");
  const [chartType, setChartType] = useState<"line" | "candle">("line");
  const [scrub, setScrub] = useState<{
    date: string;
    price: number;
    open?: number;
    high?: number;
    low?: number;
    buyCount?: number;
    sellCount?: number;
    buyAmount?: number;
    sellAmount?: number;
  } | null>(null);
  const [loadingLots, setLoadingLots] = useState(false);
  const [loadingChart, setLoadingChart] = useState(false);

  useBodyScrollLock(Boolean(assetId));
  const { sheetRef, scrollRef, sheetStyle, backdropStyle } = useSheetSwipeDismiss(
    Boolean(assetId),
    onClose
  );
  const clearScrub = useCallback(() => setScrub(null), []);
  // Fetch full 1A daily series for 1M/3M/YTD/1A so user can pan backwards across the entire year at daily resolution
  const fetchRange = range === "3A" || range === "MAX" ? range : "1A";
  const presetStartIdx = useMemo(
    () => computePresetStartIndex((priceHist?.points ?? []).map((p) => p.date), range),
    [priceHist, range]
  );
  const {
    containerRef: chartContainerRef,
    startIdx,
    endIdx,
    isModified,
    isGesturing,
    resetZoom,
  } = useChartViewport(priceHist?.points.length ?? 0, presetStartIdx, `${assetId ?? 0}|${range}`, clearScrub);

  useEffect(() => {
    if (!assetId) return;
    setLoadingLots(true);
    setRange("1A");
    setScrub(null);
    apiFetch<AssetLotsDetail>(`/api/dashboard/lots/${assetId}`)
      .then(setDetail)
      .catch(() => setDetail(null))
      .finally(() => setLoadingLots(false));
  }, [assetId]);

  useEffect(() => {
    if (!assetId) return;
    setLoadingChart(true);
    setScrub(null);
    apiFetch<AssetPriceHistory>(`/api/assets/${assetId}/price-history?range=${fetchRange}`)
      .then(setPriceHist)
      .catch(() => setPriceHist(null))
      .finally(() => setLoadingChart(false));
  }, [assetId, fetchRange]);

  if (!assetId) return null;

  const chartData = (priceHist?.points ?? []).map((p) => {
    const close = Number(toNum(p.price_eur).toFixed(4));
    const open = p.open_eur ? Number(toNum(p.open_eur).toFixed(4)) : close;
    const high = p.high_eur ? Number(toNum(p.high_eur).toFixed(4)) : Math.max(open, close);
    const low = p.low_eur ? Number(toNum(p.low_eur).toFixed(4)) : Math.min(open, close);
    return {
      date: p.date,
      price: close,
      open,
      high,
      low,
      buyCount: p.buy_count ?? 0,
      sellCount: p.sell_count ?? 0,
      buyAmount: toNum(p.buy_amount_eur),
      sellAmount: toNum(p.sell_amount_eur),
    };
  });

  const candleData: CandleDatum[] = chartData.map((p) => ({
    date: p.date,
    open: p.open,
    high: p.high,
    low: p.low,
    close: p.price,
    buyCount: p.buyCount,
    sellCount: p.sellCount,
    buyAmount: p.buyAmount,
    sellAmount: p.sellAmount,
  }));

  const visibleChartData = chartData.slice(startIdx, endIdx + 1);
  const visibleCandleData = candleData.slice(startIdx, endIdx + 1);
  const hasAnyTradeMarkers = visibleChartData.some((p) => p.buyCount > 0 || p.sellCount > 0);

  const totalOpenQty = (detail?.open_lots ?? []).reduce((a, l) => a + toNum(l.quantity), 0);
  const totalOpenCost = (detail?.open_lots ?? []).reduce((a, l) => a + toNum(l.cost_eur), 0);
  const avgBuyPrice = totalOpenQty > 0 && totalOpenCost > 0 ? totalOpenCost / totalOpenQty : null;

  const firstPrice = visibleChartData.length >= 2 ? visibleChartData[0].price : null;
  const lastVisiblePrice =
    visibleChartData.length >= 1 ? visibleChartData[visibleChartData.length - 1].price : null;
  const displayPrice = scrub
    ? scrub.price
    : isModified && lastVisiblePrice !== null
    ? lastVisiblePrice
    : priceHist?.current_price_eur
    ? toNum(priceHist.current_price_eur)
    : lastVisiblePrice;
  const displayDelta =
    firstPrice !== null && displayPrice !== null
      ? displayPrice - firstPrice
      : priceHist?.change_eur !== null && priceHist?.change_eur !== undefined
      ? toNum(priceHist.change_eur)
      : null;
  const displayDeltaPct =
    firstPrice !== null && firstPrice > 0 && displayPrice !== null
      ? ((displayPrice - firstPrice) / firstPrice) * 100
      : priceHist?.change_pct !== null && priceHist?.change_pct !== undefined
      ? toNum(priceHist.change_pct)
      : null;
  const visibleLow =
    visibleChartData.length > 0
      ? Math.min(...visibleChartData.map((p) => p.low))
      : priceHist?.period_low_eur
      ? toNum(priceHist.period_low_eur)
      : null;
  const visibleHigh =
    visibleChartData.length > 0
      ? Math.max(...visibleChartData.map((p) => p.high))
      : priceHist?.period_high_eur
      ? toNum(priceHist.period_high_eur)
      : null;

  const isPositive = displayDelta === null ? true : displayDelta >= 0;
  const strokeColor = isPositive
    ? resolvedDark
      ? "#30D158"
      : "#248A3D"
    : resolvedDark
    ? "#FF453A"
    : "#D70015";
  const buyMarkerColor = resolvedDark ? "#30D158" : "#248A3D";
  const sellMarkerColor = resolvedDark ? "#FF453A" : "#D70015";
  const sheetBgStroke = resolvedDark ? "#1C1C1E" : "#FFFFFF";
  const avgLineColor = resolvedDark ? "rgba(235, 235, 245, 0.4)" : "rgba(60, 60, 67, 0.35)";

  // Buy (+) and Sell (-) markers on the asset evolution line chart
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
      <g key={`asset-trade-${payload.date}-${index ?? 0}`}>
        {hasBuy && (
          <g transform={`translate(${cx}, ${hasSell ? cy - 8 : cy})`}>
            <circle r={6.5} fill={buyMarkerColor} stroke={sheetBgStroke} strokeWidth={1.4} />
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
            <circle r={6.5} fill={sellMarkerColor} stroke={sheetBgStroke} strokeWidth={1.4} />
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
        className="w-full sm:max-w-xl ios-sheet rounded-t-[28px] sm:rounded-[24px] overflow-hidden max-h-full sm:max-h-[90vh] flex flex-col will-change-transform"
      >
        <div
          data-sheet-handle="true"
          className="touch-none select-none"
        >
          <div className="sm:hidden flex justify-center pt-2.5 pb-1">
            <div className="w-9 h-1 rounded-full bg-[var(--label-tertiary)]/50" />
          </div>

          <div className="flex items-center justify-between px-5 py-3.5 ios-hairline-b">
            <div className="flex items-center gap-3 min-w-0 pr-3">
              {priceHist && (
                <AssetIcon
                  name={priceHist.asset_name}
                  assetClass={priceHist.asset_class}
                  isin={priceHist.isin}
                  quoteSymbol={priceHist.quote_symbol}
                  iconUrl={priceHist.icon_url}
                  size="sm"
                />
              )}
              <div className="min-w-0">
                <h2 className="text-[16px] font-semibold text-[var(--label-primary)] truncate">
                  {detail?.asset_name ?? priceHist?.asset_name ?? "Detalle del activo"}
                </h2>
                {priceHist?.isin && (
                  <p className="text-[11px] text-[var(--label-tertiary)] font-mono mt-0.5">{priceHist.isin}</p>
                )}
              </div>
            </div>
            <button
              onClick={onClose}
              className="h-8 w-8 rounded-full bg-[var(--bg-chip)] flex items-center justify-center text-[var(--label-secondary)] shrink-0 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div
          ref={scrollRef}
          data-modal-scroll="true"
          className="p-5 pb-[max(1.75rem,env(safe-area-inset-bottom))] space-y-6 overflow-y-auto overscroll-contain no-scrollbar"
        >
          {/* === STANDALONE ASSET MARKET PRICE EVOLUTION (LINE OR CANDLESTICKS) === */}
          <section className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="h-[16px] leading-[16px] text-[11px] font-semibold uppercase tracking-wider text-[var(--label-tertiary)]">
                  Cotización del activo
                </div>
                <div className="mt-1 h-[34px] flex items-center text-[28px] sm:text-[30px] font-bold tracking-[-0.03em] leading-none tabular-nums text-[var(--label-primary)] whitespace-nowrap">
                  {displayPrice !== null ? formatEur(displayPrice, false) : "—"}
                </div>
                <div className="mt-1 h-[20px] flex items-center gap-2 text-[13px] font-semibold tabular-nums whitespace-nowrap overflow-hidden">
                  {displayDelta !== null ? (
                    <span className={isPositive ? "text-[var(--pos)]" : "text-[var(--neg)]"}>
                      {isPositive ? "+" : ""}
                      {formatEur(displayDelta, false)}
                      {displayDeltaPct !== null ? ` (${formatPct(displayDeltaPct)})` : ""}
                    </span>
                  ) : (
                    <span className="text-[var(--label-tertiary)] font-normal">—</span>
                  )}
                  <span className="text-[12px] font-normal text-[var(--label-tertiary)] shrink-0">
                    {scrub ? formatDate(scrub.date) : range}
                  </span>
                  {scrub && (scrub.buyCount ?? 0) > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-[var(--pos-bg)] text-[var(--pos)] text-[10px] font-semibold shrink-0">
                      + {scrub.buyAmount ? formatEur(scrub.buyAmount, hideAmounts) : `${scrub.buyCount} op.`}
                    </span>
                  )}
                  {scrub && (scrub.sellCount ?? 0) > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-[var(--neg-bg)] text-[var(--neg)] text-[10px] font-semibold shrink-0">
                      − {scrub.sellAmount ? formatEur(scrub.sellAmount, hideAmounts) : `${scrub.sellCount} op.`}
                    </span>
                  )}
                </div>
              </div>

              {/* Line / Candlestick Toggle */}
              <div className="inline-flex p-0.5 rounded-full bg-[var(--bg-chip)] shrink-0 mt-1">
                <button
                  onClick={() => {
                    setChartType("line");
                    setScrub(null);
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
                    setScrub(null);
                  }}
                  aria-label="Velas japonesas"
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

            {/* Fixed 2-row Legend + Period Min-Max (0px layout shift on scrub) */}
            <div className="space-y-1 text-[11px] text-[var(--label-secondary)] tabular-nums">
              <div className="h-[18px] flex items-center gap-3 whitespace-nowrap overflow-hidden">
                {chartType === "candle" && scrub?.open !== undefined ? (
                  <>
                    <span>Ap <strong className="font-semibold text-[var(--label-primary)]">{formatEur(scrub.open, false)}</strong></span>
                    <span>Máx <strong className="font-semibold text-[var(--pos)]">{formatEur(scrub.high, false)}</strong></span>
                    <span>Mín <strong className="font-semibold text-[var(--neg)]">{formatEur(scrub.low, false)}</strong></span>
                    <span>Ci <strong className="font-semibold text-[var(--label-primary)]">{formatEur(scrub.price, false)}</strong></span>
                  </>
                ) : (
                  <>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="inline-block w-3 h-[2px] rounded-full shrink-0"
                        style={{ backgroundColor: strokeColor }}
                      />
                      Precio mercado
                    </span>
                    {avgBuyPrice !== null && (
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="inline-block w-3 border-t-[1.5px] border-dashed shrink-0"
                          style={{ borderColor: avgLineColor }}
                        />
                        Precio medio ({formatEur(avgBuyPrice, false)})
                      </span>
                    )}
                    {hasAnyTradeMarkers && (
                      <span className="inline-flex items-center gap-1 text-[var(--label-tertiary)]">
                        <span className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-full bg-[var(--pos)] text-white text-[9px] font-bold leading-none">
                          +
                        </span>
                        <span className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-full bg-[var(--neg)] text-white text-[9px] font-bold leading-none">
                          −
                        </span>
                      </span>
                    )}
                  </>
                )}
              </div>
              <div className="h-[16px] text-[var(--label-tertiary)] whitespace-nowrap overflow-hidden">
                {visibleLow !== null && visibleHigh !== null
                  ? `Mín ${formatEur(visibleLow, false)} · Máx ${formatEur(visibleHigh, false)}`
                  : "\u00A0"}
              </div>
            </div>

            <div
              ref={chartContainerRef}
              data-no-sheet-drag="true"
              className={`relative h-[168px] w-full select-none touch-pan-y transition-opacity duration-150 ${
                loadingChart && visibleChartData.length >= 2 ? "opacity-50" : "opacity-100"
              }`}
              onMouseLeave={() => setScrub(null)}
              onTouchEnd={() => setScrub(null)}
            >
              {isModified && visibleChartData.length >= 2 && (
                <button
                  type="button"
                  onClick={resetZoom}
                  className="absolute top-1 right-1 z-10 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full liquid-glass text-[10px] font-medium text-[var(--label-primary)] tabular-nums cursor-pointer"
                >
                  <span>
                    {formatDate(visibleChartData[0].date)} – {formatDate(visibleChartData[visibleChartData.length - 1].date)}
                  </span>
                  <RotateCcw className="h-3 w-3 text-[var(--label-secondary)]" />
                </button>
              )}

              {loadingChart && visibleChartData.length < 2 ? (
                <div className="h-full rounded-2xl bg-[var(--bg-surface)] flex items-center justify-center text-[12px] text-[var(--label-tertiary)]">
                  Descargando cotización histórica...
                </div>
              ) : visibleChartData.length < 2 ? (
                <div className="h-full rounded-2xl bg-[var(--bg-surface)] flex items-center justify-center text-[12px] text-[var(--label-tertiary)]">
                  Sin serie histórica disponible para este activo
                </div>
              ) : chartType === "candle" ? (
                <CandlestickChart
                  data={visibleCandleData}
                  dark={resolvedDark}
                  referenceValue={avgBuyPrice}
                  maxCandles={48}
                  onScrub={(c) => {
                    if (isGesturing) return;
                    setScrub(
                      c
                        ? {
                            date: c.date,
                            price: c.close,
                            open: c.open,
                            high: c.high,
                            low: c.low,
                            buyCount: c.buyCount,
                            sellCount: c.sellCount,
                            buyAmount: c.buyAmount,
                            sellAmount: c.sellAmount,
                          }
                        : null
                    );
                  }}
                />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={visibleChartData}
                    margin={{ top: 10, right: 10, left: 10, bottom: 10 }}
                    onMouseMove={(state) => {
                      if (isGesturing) return;
                      const p = state?.activePayload?.[0]?.payload;
                      if (p) setScrub(p);
                    }}
                  >
                    <defs>
                      <linearGradient id="assetQuoteGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={strokeColor} stopOpacity={resolvedDark ? 0.24 : 0.16} />
                        <stop offset="100%" stopColor={strokeColor} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <YAxis domain={["auto", "auto"]} hide />
                    <Tooltip
                      cursor={{
                        stroke: resolvedDark ? "rgba(255,255,255,0.25)" : "rgba(0,0,0,0.2)",
                        strokeWidth: 1,
                        strokeDasharray: "3 3",
                      }}
                      content={() => null}
                    />
                    {avgBuyPrice !== null && (
                      <ReferenceLine
                        y={avgBuyPrice}
                        stroke={avgLineColor}
                        strokeDasharray="4 4"
                        strokeWidth={1.25}
                      />
                    )}
                    <Area
                      type="monotone"
                      dataKey="price"
                      stroke={strokeColor}
                      strokeWidth={2}
                      fill="url(#assetQuoteGrad)"
                      dot={renderTradeDot}
                      activeDot={{ r: 4, fill: strokeColor, stroke: sheetBgStroke, strokeWidth: 1.5 }}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>

            {/* Range Selector including MAX */}
            <div className="flex items-center justify-between sm:justify-start sm:gap-1.5 ios-hairline-b pb-3">
              {["1M", "3M", "YTD", "1A", "3A", "MAX"].map((rk) => (
                <button
                  key={rk}
                  onClick={() => {
                    if (range === rk) {
                      resetZoom();
                    } else {
                      setRange(rk);
                    }
                  }}
                  className={`px-3 py-1 rounded-full text-[12px] font-semibold transition cursor-pointer ${
                    range === rk
                      ? "bg-[var(--btn-solid-bg)] text-[var(--btn-solid-fg)]"
                      : "text-[var(--label-secondary)] hover:text-[var(--label-primary)]"
                  }`}
                >
                  {rk}
                </button>
              ))}
            </div>
          </section>

          {/* === USER CONTRIBUTIONS / FIFO LOTS === */}
          {loadingLots ? (
            <div className="text-[13px] text-[var(--label-secondary)] py-6 text-center">Cargando lotes FIFO...</div>
          ) : !detail ? (
            <div className="text-[13px] text-[var(--neg)] py-6 text-center">No se pudieron cargar los lotes.</div>
          ) : (
            <>
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--label-tertiary)] mb-2 px-1">
                  Tus aportaciones · Lotes FIFO ({detail.open_lots.length})
                </div>
                {detail.open_lots.length === 0 ? (
                  <p className="text-[13px] text-[var(--label-secondary)] px-1">Sin participaciones abiertas.</p>
                ) : (
                  <div className="ios-group ios-divider">
                    {detail.open_lots.map((l, idx) => (
                      <div key={idx} className="px-4 py-3 flex items-center justify-between gap-3">
                        <div>
                          <div className="text-[14px] font-medium text-[var(--label-primary)] tabular-nums">
                            {formatDate(l.acq_date)}
                          </div>
                          <div className="text-[12px] text-[var(--label-secondary)] tabular-nums">
                            {PLATFORM_LABELS[l.platform] ?? l.platform} · {formatQty(l.quantity)} uds
                          </div>
                        </div>
                        <div className="text-right tabular-nums">
                          <div className="text-[14px] font-semibold text-[var(--label-primary)]">
                            {formatEur(l.cost_eur, hideAmounts)}
                          </div>
                          <div className="text-[11px] text-[var(--label-tertiary)]">
                            {l.fiscal_ref_eur
                              ? `Ref. fiscal ${formatEur(l.fiscal_ref_eur, hideAmounts)}`
                              : `${formatEur(l.unit_cost_eur, hideAmounts)}/ud`}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {detail.realized_events.length > 0 && (
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--label-tertiary)] mb-2 px-1">
                    Plusvalías realizadas ({detail.realized_events.length})
                  </div>
                  <div className="ios-group ios-divider">
                    {detail.realized_events.map((ev, idx) => {
                      const pnl = toNum(ev.realized_pnl_eur);
                      return (
                        <div key={idx} className="px-4 py-3 flex items-center justify-between gap-3">
                          <div>
                            <div className="text-[14px] font-medium text-[var(--label-primary)] tabular-nums">
                              Venta {formatDate(ev.sell_date)}
                            </div>
                            <div className="text-[12px] text-[var(--label-secondary)] tabular-nums">
                              Adq. {formatDate(ev.acq_date)} · {formatQty(ev.quantity)} uds
                            </div>
                          </div>
                          <div className="text-right tabular-nums">
                            <div
                              className={`text-[14px] font-semibold ${
                                pnl >= 0 ? "text-[var(--pos)]" : "text-[var(--neg)]"
                              }`}
                            >
                              {formatEur(ev.realized_pnl_eur, hideAmounts)}
                            </div>
                            <div className="text-[11px] text-[var(--label-tertiary)]">
                              {formatEur(ev.cost_eur, hideAmounts)} → {formatEur(ev.proceeds_eur, hideAmounts)}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
