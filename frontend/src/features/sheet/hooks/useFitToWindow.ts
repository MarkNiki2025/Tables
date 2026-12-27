import { useLayoutEffect, type RefObject } from 'react';

const SPACE_BELOW_PX = 16;

export function useFitToWindow(element: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const target = element.current;
    if (!target) return;
    const fit = () => {
      const top = target.getBoundingClientRect().top + window.scrollY;
      target.style.maxHeight = `${Math.max(0, window.innerHeight - top - SPACE_BELOW_PX)}px`;
    };
    fit();
    const page = 'ResizeObserver' in window ? new ResizeObserver(fit) : null;
    const content = target.closest('main');
    if (content) page?.observe(content);
    window.addEventListener('resize', fit);
    return () => {
      page?.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, [element]);
}
