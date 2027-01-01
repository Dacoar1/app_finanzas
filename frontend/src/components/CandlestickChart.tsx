import React, { useEffect, useMemo, useRef, useState } from "react";

export interface CandleDatum {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  invested?: number;
  buyCount?: number;
  sellCount?: number;
  buyAmount?: number;
  sellAmount?: number;
}

interface CandlestickChartProps {
  data: CandleDatum[];
  height?: number;
  dark: boolean;
  referenceValue?: number | null;
  maxCandles?: number;
  onScrub?: (candle: CandleDatum | null) => void;
}

/**
 * Buckets high-frequency daily series into readable Japanese OHLC candles (max ~52 bars)
 * and synthesizes period Open/High/Low/Close cleanly even for NAV-only mutual funds.
 */
function aggregateCandles(raw: CandleDatum[], maxCandles: number): CandleDatum[] {
  if (raw.length === 0) return [];

  // Check if series is flat-OHLC (e.g. NAV-only mutual fund where O==H==L==C every day)
  const isFlatDaily = raw.every((c) => Math.abs(c.high - c.low) < 1e-9);
  const bucketSize = Math.max(
    isFlatDaily && raw.length > 10 ? Math.max(2, Math.ceil(raw.length / Math.min(maxCandles, 42))) : 1,
    Math.ceil(raw.length / maxCandles)
  );

  if (bucketSize <= 1) {
    // Even for daily bars, if open equals close on flat bars, anchor open to previous close
    return raw.map((c, idx) => {
      if (isFlatDaily && idx > 0) {
        const prevClose = raw[idx - 1].close;
        return {
          ...c,
          open: prevClose,
          high: Math.max(prevClose, c.close),
          low: Math.min(prevClose, c.close),
        };
      }
      return c;
    });
  }

  const out: CandleDatum[] = [];
  for (let i = 0; i < raw.length; i += bucketSize) {
    const slice = raw.slice(i, i + bucketSize);
    const prevClose = i > 0 ? raw[i - 1].close : slice[0].open;
    const open = isFlatDaily ? prevClose : slice[0].open;
    const close = slice[slice.length - 1].close;
    let high = Math.max(open, close);
    let low = Math.min(open, close);
    let buyCount = 0;
    let sellCount = 0;
    let buyAmount = 0;
    let sellAmount = 0;
    for (const s of slice) {
      if (s.high > high) high = s.high;
      if (s.low < low) low = s.low;
      buyCount += s.buyCount ?? 0;
      sellCount += s.sellCount ?? 0;
      buyAmount += s.buyAmount ?? 0;
      sellAmount += s.sellAmount ?? 0;
    }
    const invested = slice[slice.length - 1].invested;
    out.push({
      date: slice[slice.length - 1].date,
      open,
      high,
      low,
      close,
      invested,
      buyCount,
      sellCount,
      buyAmount,
      sellAmount,
    });
  }
  return out;
}

export const CandlestickChart: React.FC<CandlestickChartProps> = ({
  data,
  height,
  dark,
  referenceValue = null,
  maxCandles = 52,
  onScrub,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ width: number; height: number }>({
    width: 360,
    height: height ?? 195,
  });
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    setSize({
      width: el.clientWidth || 360,
      height: height ?? (el.clientHeight || 195),
    });
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0) {
        setSize({
          width: rect.width,
          height: height ?? (rect.height > 0 ? rect.height : 195),
        });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [height]);

  const width = size.width;
  const resolvedHeight = size.height;

  const candles = useMemo(() => aggregateCandles(data, maxCandles), [data, maxCandles]);

  const { minY, maxY } = useMemo(() => {
    if (candles.length === 0) return { minY: 0, maxY: 1 };
    let lo = Infinity;
    let hi = -Infinity;
    for (const c of candles) {
      if (c.low < lo) lo = c.low;
      if (c.high > hi) hi = c.high;
    }
    if (referenceValue !== null && Number.isFinite(referenceValue)) {
      if (referenceValue < lo) lo = referenceValue;
      if (referenceValue > hi) hi = referenceValue;
    }
    const span = hi - lo || Math.abs(hi) * 0.02 || 1;
    return { minY: lo - span * 0.08, maxY: hi + span * 0.08 };
  }, [candles, referenceValue]);

  const padX = 4;
  const padY = 12;
  const plotW = Math.max(10, width - padX * 2);
  const plotH = Math.max(10, resolvedHeight - padY * 2);

  const yOf = (val: number) => {
    const ratio = (val - minY) / (maxY - minY || 1);
    return padY + (1 - ratio) * plotH;
  };

  const slotW = candles.length > 0 ? plotW / candles.length : plotW;
  const bodyW = Math.max(3, Math.min(12, slotW * 0.64));

  const bullColor = dark ? "#30D158" : "#248A3D";
  const bearColor = dark ? "#FF453A" : "#D70015";
  const cursorColor = dark ? "rgba(255,255,255,0.28)" : "rgba(0,0,0,0.22)";
  const refColor = dark ? "rgba(235,235,245,0.38)" : "rgba(60,60,67,0.34)";

  const updateScrubFromClientX = (clientX: number) => {
    const el = containerRef.current;
    if (!el || candles.length === 0) return;
    const rect = el.getBoundingClientRect();
    const relX = clientX - rect.left - padX;
    const idx = Math.max(0, Math.min(candles.length - 1, Math.floor(relX / slotW)));
    setActiveIdx(idx);
    onScrub?.(candles[idx]);
  };

  const clearScrub = () => {
    setActiveIdx(null);
    onScrub?.(null);
  };

  if (candles.length < 2) {
    return (
      <div
        ref={containerRef}
        style={height ? { height } : undefined}
        className="w-full h-full rounded-2xl bg-[var(--bg-surface)] flex items-center justify-center text-[12px] text-[var(--label-tertiary)]"
      >
        Sin suficientes puntos para velas japonesas
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      style={height ? { height } : undefined}
      className="w-full h-full select-none touch-pan-y cursor-crosshair"
      onMouseMove={(e) => updateScrubFromClientX(e.clientX)}
      onMouseLeave={clearScrub}
      onTouchStart={(e) => {
        if (e.touches.length === 1 && e.touches[0]) {
          updateScrubFromClientX(e.touches[0].clientX);
        } else {
          clearScrub();
        }
      }}
      onTouchMove={(e) => {
        if (e.touches.length === 1 && e.touches[0]) {
          updateScrubFromClientX(e.touches[0].clientX);
        } else {
          clearScrub();
        }
      }}
      onTouchEnd={clearScrub}
    >
      <svg width={width} height={resolvedHeight} className="block overflow-visible">
        {/* Optional reference line (e.g. average buy price) */}
        {referenceValue !== null && Number.isFinite(referenceValue) && (
          <line
            x1={padX}
            x2={width - padX}
            y1={yOf(referenceValue)}
            y2={yOf(referenceValue)}
            stroke={refColor}
            strokeWidth={1.2}
            strokeDasharray="4 4"
          />
        )}

        {/* Active vertical crosshair */}
        {activeIdx !== null && (
          <line
            x1={padX + (activeIdx + 0.5) * slotW}
            x2={padX + (activeIdx + 0.5) * slotW}
            y1={padY}
            y2={resolvedHeight - padY}
            stroke={cursorColor}
            strokeWidth={1}
            strokeDasharray="3 3"
          />
        )}

        {/* Japanese Candlesticks */}
        {candles.map((c, idx) => {
          const cx = padX + (idx + 0.5) * slotW;
          const isUp = c.close >= c.open;
          const color = isUp ? bullColor : bearColor;
          const yHigh = yOf(c.high);
          const yLow = yOf(c.low);
          const yOpen = yOf(c.open);
          const yClose = yOf(c.close);
          const bodyTop = Math.min(yOpen, yClose);
          const bodyH = Math.max(1.8, Math.abs(yClose - yOpen));
          const dimmed = activeIdx !== null && activeIdx !== idx;

          const hasBuy = (c.buyCount ?? 0) > 0;
          const hasSell = (c.sellCount ?? 0) > 0;
          const markerBuyY = Math.min(resolvedHeight - 10, yLow + 12);
          const markerSellY = Math.max(10, yHigh - 12);

          return (
            <g key={c.date + idx} opacity={dimmed ? 0.55 : 1}>
              <line x1={cx} x2={cx} y1={yHigh} y2={yLow} stroke={color} strokeWidth={1.25} />
              <rect
                x={cx - bodyW / 2}
                y={bodyTop}
                width={bodyW}
                height={bodyH}
                rx={1.2}
                fill={color}
              />
              {hasBuy && (
                <g>
                  <circle
                    cx={cx}
                    cy={markerBuyY}
                    r={6}
                    fill={bullColor}
                    stroke={dark ? "#000000" : "#F2F2F7"}
                    strokeWidth={1.2}
                  />
                  <text
                    x={cx}
                    y={markerBuyY + 3.2}
                    textAnchor="middle"
                    fontSize="9.5"
                    fontWeight="700"
                    fill="#FFFFFF"
                  >
                    +
                  </text>
                </g>
              )}
              {hasSell && (
                <g>
                  <circle
                    cx={cx}
                    cy={markerSellY}
                    r={6}
                    fill={bearColor}
                    stroke={dark ? "#000000" : "#F2F2F7"}
                    strokeWidth={1.2}
                  />
                  <text
                    x={cx}
                    y={markerSellY + 3}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="700"
                    fill="#FFFFFF"
                  >
                    −
                  </text>
                </g>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
};
