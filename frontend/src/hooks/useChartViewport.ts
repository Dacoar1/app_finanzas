import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

interface ViewportRange {
  start: number;
  end: number;
}

interface UseChartViewportResult {
  containerRef: RefObject<HTMLDivElement>;
  startIdx: number;
  endIdx: number;
  isModified: boolean;
  isSubRange: boolean;
  isGesturing: boolean;
  resetZoom: () => void;
}

/**
 * Computes the starting index in a chronological `dates` array ("YYYY-MM-DD")
 * for a given preset range (`1M`, `3M`, `YTD`, `1A`, `3A`, `MAX`).
 */
export function computePresetStartIndex(dates: string[], rangeKey: string): number {
  const n = dates.length;
  if (n <= 2) return 0;
  const rk = (rangeKey || "MAX").toUpperCase();
  if (rk === "MAX" || rk === "ALL") return 0;

  const lastStr = dates[n - 1];
  const lastDate = new Date(`${lastStr}T12:00:00Z`);
  if (Number.isNaN(lastDate.getTime())) return 0;

  const cutoff = new Date(lastDate.getTime());
  if (rk === "1M") {
    cutoff.setUTCDate(cutoff.getUTCDate() - 30);
  } else if (rk === "3M") {
    cutoff.setUTCDate(cutoff.getUTCDate() - 90);
  } else if (rk === "YTD") {
    cutoff.setUTCMonth(0, 1);
  } else if (rk === "1A" || rk === "1Y") {
    cutoff.setUTCDate(cutoff.getUTCDate() - 365);
  } else if (rk === "3A" || rk === "3Y") {
    cutoff.setUTCDate(cutoff.getUTCDate() - 365 * 3);
  } else {
    return 0;
  }

  const cutoffIso = cutoff.toISOString().slice(0, 10);
  const idx = dates.findIndex((d) => d >= cutoffIso);
  if (idx <= 0) return 0;
  // Ensure at least 2 points are visible
  return Math.min(idx, Math.max(0, n - 2));
}

/**
 * Adds native 2-finger pinch-to-zoom + simultaneous 2-finger horizontal pan on mobile
 * (plus trackpad pinch & horizontal scroll pan on desktop) over the full series,
 * initialized at `[initialStartIdx, totalLength - 1]` so presets like `1M` can pan backwards!
 */
export function useChartViewport(
  totalLength: number,
  initialStartIdx: number,
  resetKey: string,
  onGestureStart?: () => void
): UseChartViewportResult {
  const containerRef = useRef<HTMLDivElement>(null);
  const onGestureStartRef = useRef(onGestureStart);
  onGestureStartRef.current = onGestureStart;

  const maxIdx = Math.max(0, totalLength - 1);
  const clampedInitStart = Math.max(0, Math.min(Math.max(0, maxIdx - 1), initialStartIdx));

  const [view, setView] = useState<ViewportRange>({ start: clampedInitStart, end: maxIdx });
  const [isGesturing, setIsGesturing] = useState(false);

  const viewRef = useRef<ViewportRange>(view);
  viewRef.current = view;
  const totalRef = useRef<number>(totalLength);
  totalRef.current = totalLength;
  const initStartRef = useRef<number>(clampedInitStart);
  initStartRef.current = clampedInitStart;

  // Reset viewport to the preset window whenever data length, preset start, or selection changes
  useEffect(() => {
    const end = Math.max(0, totalLength - 1);
    const start = Math.max(0, Math.min(Math.max(0, end - 1), initialStartIdx));
    const next = { start, end };
    viewRef.current = next;
    setView(next);
  }, [totalLength, initialStartIdx, resetKey]);

  const resetZoom = useCallback(() => {
    const end = Math.max(0, totalRef.current - 1);
    const start = Math.max(0, Math.min(Math.max(0, end - 1), initStartRef.current));
    const next = { start, end };
    viewRef.current = next;
    setView(next);
  }, []);

  const hasData = totalLength > 0;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let pinching = false;
    let initDist = 1;
    let anchorIdx = 0;
    let initSpan = 1;
    let cooldownTimer: number | null = null;

    const getMinSpan = (n: number) => Math.min(Math.max(1, n - 1), 5);

    const beginPinch = (t0: Touch, t1: Touch) => {
      const n = totalRef.current;
      if (n < 4) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;

      pinching = true;
      if (cooldownTimer !== null) {
        window.clearTimeout(cooldownTimer);
        cooldownTimer = null;
      }
      setIsGesturing(true);
      onGestureStartRef.current?.();

      const dx = t1.clientX - t0.clientX;
      const dy = t1.clientY - t0.clientY;
      initDist = Math.max(24, Math.hypot(dx, dy));

      const midX = (t0.clientX + t1.clientX) / 2;
      const ratio = Math.max(0, Math.min(1, (midX - rect.left) / rect.width));
      const cur = viewRef.current;
      initSpan = Math.max(1, cur.end - cur.start);
      anchorIdx = cur.start + ratio * initSpan;
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        if (e.cancelable) e.preventDefault();
        beginPinch(e.touches[0], e.touches[1]);
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        if (e.cancelable) e.preventDefault();
        if (!pinching) {
          beginPinch(e.touches[0], e.touches[1]);
          return;
        }

        const n = totalRef.current;
        const limit = Math.max(0, n - 1);
        if (limit < 3) return;

        const rect = el.getBoundingClientRect();
        if (rect.width <= 0) return;

        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dist = Math.max(24, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
        const midX = (t0.clientX + t1.clientX) / 2;
        const curRatio = Math.max(0, Math.min(1, (midX - rect.left) / rect.width));

        const scale = initDist / dist;
        const minSpan = getMinSpan(n);
        const newSpan = Math.max(minSpan, Math.min(limit, initSpan * scale));

        let newStart = anchorIdx - curRatio * newSpan;
        let newEnd = newStart + newSpan;

        if (newStart < 0) {
          newStart = 0;
          newEnd = Math.min(limit, newSpan);
        }
        if (newEnd > limit) {
          newEnd = limit;
          newStart = Math.max(0, limit - newSpan);
        }

        const next = { start: newStart, end: newEnd };
        viewRef.current = next;
        setView(next);
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (pinching && e.touches.length < 2) {
        pinching = false;
        cooldownTimer = window.setTimeout(() => {
          setIsGesturing(false);
          cooldownTimer = null;
        }, 200);
      }
    };

    // Desktop trackpad pinch (ctrlKey + wheel) and 2-finger horizontal pan (deltaX)
    const handleWheel = (e: WheelEvent) => {
      const n = totalRef.current;
      const limit = Math.max(0, n - 1);
      if (limit < 4) return;

      const cur = viewRef.current;
      const curSpan = cur.end - cur.start;
      const canPan = cur.start > 0.5 || cur.end < limit - 0.5;

      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        onGestureStartRef.current?.();
        const rect = el.getBoundingClientRect();
        const ratio = rect.width > 0 ? Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) : 0.5;
        const anchor = cur.start + ratio * curSpan;
        const factor = Math.exp(e.deltaY * 0.008);
        const minSpan = getMinSpan(n);
        const newSpan = Math.max(minSpan, Math.min(limit, curSpan * factor));

        let newStart = anchor - ratio * newSpan;
        let newEnd = newStart + newSpan;
        if (newStart < 0) {
          newStart = 0;
          newEnd = Math.min(limit, newSpan);
        }
        if (newEnd > limit) {
          newEnd = limit;
          newStart = Math.max(0, limit - newSpan);
        }
        const next = { start: newStart, end: newEnd };
        viewRef.current = next;
        setView(next);
      } else if (canPan && Math.abs(e.deltaX) > Math.abs(e.deltaY) && Math.abs(e.deltaX) > 1) {
        e.preventDefault();
        onGestureStartRef.current?.();
        const rect = el.getBoundingClientRect();
        const shift = (e.deltaX / Math.max(100, rect.width)) * curSpan;
        let newStart = cur.start + shift;
        let newEnd = cur.end + shift;
        if (newStart < 0) {
          newStart = 0;
          newEnd = curSpan;
        }
        if (newEnd > limit) {
          newEnd = limit;
          newStart = Math.max(0, limit - curSpan);
        }
        const next = { start: newStart, end: newEnd };
        viewRef.current = next;
        setView(next);
      }
    };

    el.addEventListener("touchstart", handleTouchStart, { passive: false });
    el.addEventListener("touchmove", handleTouchMove, { passive: false });
    el.addEventListener("touchend", handleTouchEnd, { passive: true });
    el.addEventListener("touchcancel", handleTouchEnd, { passive: true });
    el.addEventListener("wheel", handleWheel, { passive: false });

    return () => {
      if (cooldownTimer !== null) window.clearTimeout(cooldownTimer);
      el.removeEventListener("touchstart", handleTouchStart);
      el.removeEventListener("touchmove", handleTouchMove);
      el.removeEventListener("touchend", handleTouchEnd);
      el.removeEventListener("touchcancel", handleTouchEnd);
      el.removeEventListener("wheel", handleWheel);
    };
  }, [resetKey, hasData]);

  const startIdx = Math.max(0, Math.min(maxIdx, Math.floor(view.start)));
  const endIdx = Math.max(startIdx, Math.min(maxIdx, Math.ceil(view.end)));
  const isSubRange = totalLength >= 4 && (startIdx > 0 || endIdx < maxIdx);
  const isModified =
    totalLength >= 4 &&
    (Math.abs(startIdx - clampedInitStart) >= 2 || Math.abs(endIdx - maxIdx) >= 2);

  return { containerRef, startIdx, endIdx, isModified, isSubRange, isGesturing, resetZoom };
}
