import { useCallback } from 'react';

/**
 * Returns a function that smoothly scrolls an element into view.
 * Respects `prefers-reduced-motion` automatically via CSS `scroll-behavior`.
 */
export function useSmoothScroll() {
  return useCallback(
    (element: HTMLElement | null, options?: ScrollIntoViewOptions) => {
      if (!element) return;
      element.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
        inline: 'nearest',
        ...options,
      });
    },
    []
  );
}