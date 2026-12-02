/**
 * Scroll reveals for the information pages. Content is visible by default; only elements that
 * start below the fold are armed, and they fade in as they enter the viewport. Does nothing
 * when the visitor prefers reduced motion or the browser has no IntersectionObserver.
 * Returns a cleanup function.
 */
export function armReveals(root: HTMLElement, selector = '[data-rv]'): () => void {
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  if (reduce || !('IntersectionObserver' in window)) {
    return () => undefined;
  }
  const vh = window.innerHeight;
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (e.isIntersecting) {
          e.target.classList.add('in');
          io.unobserve(e.target);
        }
      }
    },
    { threshold: 0.18, rootMargin: '0px 0px -6% 0px' },
  );
  root.querySelectorAll<HTMLElement>(selector).forEach((el) => {
    if (el.getBoundingClientRect().top > vh * 0.92) {
      el.classList.add('rv-armed');
      io.observe(el);
    } else if (el.classList.contains('rv-up')) {
      // Hero media that starts on screen still eases in once.
      el.classList.add('rv-armed');
      requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
    }
  });
  // Safety net: anything armed that is already on screen is revealed.
  const timer = window.setInterval(() => {
    root.querySelectorAll<HTMLElement>('.rv-armed:not(.in)').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.top < window.innerHeight * 0.92 && r.bottom > 0) el.classList.add('in');
    });
  }, 1200);
  return () => {
    io.disconnect();
    window.clearInterval(timer);
  };
}
