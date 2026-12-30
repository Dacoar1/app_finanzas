import { useEffect, useRef, useState } from "react";

interface SwipeDismissResult {
  sheetRef: React.RefObject<HTMLDivElement | null>;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  sheetStyle: React.CSSProperties;
  backdropStyle: React.CSSProperties;
}

/**
 * Native iOS bottom-sheet drag-to-dismiss gesture for mobile viewports (< 640px).
 * Works from the top grab handle/header OR when pulling down from scrollTop === 0,
 * while ignoring touches inside `[data-no-sheet-drag="true"]` (e.g. chart scrubbers).
 */
export function useSheetSwipeDismiss(
  isOpen: boolean,
  onClose: () => void,
  resetKey?: string | number
): SwipeDismissResult {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [dismissing, setDismissing] = useState(false);
  const [hasInteracted, setHasInteracted] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setDragY(0);
      setIsDragging(false);
      setDismissing(false);
      setHasInteracted(false);
      return;
    }

    const sheetEl = sheetRef.current;
    if (!sheetEl) return;

    let active = false;
    let dragging = false;
    let fromHandle = false;
    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let currentY = 0;
    let closeTimer: number | null = null;

    const handleTouchStart = (e: TouchEvent) => {
      if (window.innerWidth >= 640) return;
      if (e.touches.length !== 1) return;

      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('[data-no-sheet-drag="true"]')) return;

      const inHandle = Boolean(target.closest('[data-sheet-handle="true"]'));
      const scroller = scrollRef.current;
      const atTop = !scroller || scroller.scrollTop <= 1;

      if (!inHandle && !atTop) return;

      // Avoid hijacking direct form controls unless dragging from the header handle
      if (!inHandle && target.closest("input, select, textarea")) return;

      const t = e.touches[0];
      active = true;
      dragging = false;
      fromHandle = inHandle;
      startX = t.clientX;
      startY = t.clientY;
      startTime = Date.now();
      currentY = 0;
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!active || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;

      if (!dragging) {
        if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
          active = false;
          return;
        }
        if (dy < -6) {
          active = false;
          return;
        }
        const scroller = scrollRef.current;
        const atTop = !scroller || scroller.scrollTop <= 1;
        if (dy > 6 && (fromHandle || atTop)) {
          dragging = true;
          setHasInteracted(true);
          setIsDragging(true);
        } else {
          return;
        }
      }

      if (e.cancelable) {
        e.preventDefault();
      }
      currentY = Math.max(0, dy);
      setDragY(currentY);
    };

    const finishGesture = () => {
      if (!active) return;
      active = false;
      if (!dragging) return;
      dragging = false;

      const elapsed = Math.max(1, Date.now() - startTime);
      const velocity = currentY / elapsed;

      if (currentY > 90 || (currentY > 36 && velocity > 0.42)) {
        setIsDragging(false);
        setDismissing(true);
        closeTimer = window.setTimeout(() => {
          onCloseRef.current();
        }, 190);
      } else {
        setIsDragging(false);
        setDragY(0);
      }
    };

    sheetEl.addEventListener("touchstart", handleTouchStart, { passive: true });
    sheetEl.addEventListener("touchmove", handleTouchMove, { passive: false });
    sheetEl.addEventListener("touchend", finishGesture, { passive: true });
    sheetEl.addEventListener("touchcancel", finishGesture, { passive: true });

    return () => {
      if (closeTimer !== null) window.clearTimeout(closeTimer);
      sheetEl.removeEventListener("touchstart", handleTouchStart);
      sheetEl.removeEventListener("touchmove", handleTouchMove);
      sheetEl.removeEventListener("touchend", finishGesture);
      sheetEl.removeEventListener("touchcancel", finishGesture);
    };
  }, [isOpen, resetKey]);

  const sheetStyle: React.CSSProperties = dismissing
    ? {
        transform: "translateY(100%)",
        transition: "transform 0.2s cubic-bezier(0.32, 0.72, 0, 1)",
      }
    : isDragging
    ? {
        transform: `translateY(${dragY}px)`,
        transition: "none",
      }
    : hasInteracted
    ? {
        transform: "translateY(0px)",
        transition: "transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)",
      }
    : {};

  const backdropStyle: React.CSSProperties = dismissing
    ? { opacity: 0, transition: "opacity 0.2s ease" }
    : isDragging
    ? { opacity: Math.max(0.2, 1 - dragY / 360), transition: "none" }
    : hasInteracted
    ? { opacity: 1, transition: "opacity 0.24s ease" }
    : {};

  return { sheetRef, scrollRef, sheetStyle, backdropStyle };
}
