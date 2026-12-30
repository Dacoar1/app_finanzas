import { useEffect } from "react";

/**
 * Locks background page scrolling on Desktop and iOS Safari / standalone PWA
 * WITHOUT setting `body { position: fixed }` (which shrinks the iOS standalone
 * PWA layout viewport by the safe-area height and leaves a bottom black gap).
 */
export function useBodyScrollLock(locked: boolean): void {
  useEffect(() => {
    if (!locked) return;

    const html = document.documentElement;
    const body = document.body;

    const prevHtmlOverflow = html.style.overflow;
    const prevBodyOverflow = body.style.overflow;

    html.style.overflow = "hidden";
    body.style.overflow = "hidden";

    let startY = 0;
    let startX = 0;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        startY = e.touches[0].clientY;
        startX = e.touches[0].clientX;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;

      // Never interfere with horizontal chart scrubbing
      const dx = e.touches[0].clientX - startX;
      const dy = e.touches[0].clientY - startY;
      if (target.closest('[data-no-sheet-drag="true"]') && Math.abs(dx) > Math.abs(dy)) {
        return;
      }

      const scroller = target.closest('[data-modal-scroll="true"]') as HTMLElement | null;
      if (!scroller) {
        if (e.cancelable) e.preventDefault();
        return;
      }

      const canScroll = scroller.scrollHeight > scroller.clientHeight + 1;
      if (!canScroll) {
        if (e.cancelable) e.preventDefault();
        return;
      }

      const atTop = scroller.scrollTop <= 0;
      const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1;
      if ((atTop && dy > 0) || (atBottom && dy < 0)) {
        if (e.cancelable) e.preventDefault();
      }
    };

    document.addEventListener("touchstart", onTouchStart, { passive: true });
    document.addEventListener("touchmove", onTouchMove, { passive: false });

    return () => {
      html.style.overflow = prevHtmlOverflow;
      body.style.overflow = prevBodyOverflow;
      document.removeEventListener("touchstart", onTouchStart);
      document.removeEventListener("touchmove", onTouchMove);
    };
  }, [locked]);
}
