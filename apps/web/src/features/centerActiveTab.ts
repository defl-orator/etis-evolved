import { useEffect, useRef } from 'react';

/**
 * Автоматически центрирует активную вкладку (`.active`) внутри горизонтально
 * прокручиваемого тулбара вкладок при открытии и переключении вкладок.
 */
export function useCenterActiveTab<T extends HTMLElement = HTMLDivElement>(
  deps: readonly unknown[],
) {
  const ref = useRef<T | null>(null);
  const initializedRef = useRef(false);

  useEffect(() => {
    const container = ref.current;
    if (!container) return;

    const rafId = window.requestAnimationFrame(() => {
      const active = container.querySelector('.active') as HTMLElement | null;
      if (!active) return;

      const maxScroll = Math.max(0, container.scrollWidth - container.clientWidth);
      if (maxScroll <= 1) {
        initializedRef.current = true;
        return;
      }

      const containerRect = container.getBoundingClientRect();
      const activeRect = active.getBoundingClientRect();
      const activeOffsetInScroll =
        activeRect.left - containerRect.left + container.scrollLeft;
      const targetLeft =
        activeOffsetInScroll - container.clientWidth / 2 + activeRect.width / 2;

      const clamped = Math.max(0, Math.min(maxScroll, targetLeft));
      container.scrollTo({
        left: clamped,
        behavior: initializedRef.current ? 'smooth' : 'auto',
      });
      initializedRef.current = true;
    });

    return () => window.cancelAnimationFrame(rafId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return ref;
}
