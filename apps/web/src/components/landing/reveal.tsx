'use client';

import { useEffect } from 'react';

/**
 * Fades `.reveal` elements in as they scroll into view (see `.reveal` in globals.css). Render it
 * once, after the content.
 */
export function RevealOnScroll() {
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          e.target.setAttribute('data-shown', '');
          io.unobserve(e.target);
        }
      },
      { rootMargin: '0px 0px -12% 0px' },
    );
    for (const el of document.querySelectorAll('.reveal:not([data-shown])')) io.observe(el);
    return () => io.disconnect();
  }, []);
  return null;
}
