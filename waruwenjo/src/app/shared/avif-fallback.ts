/**
 * Safety net for AVIF images. Browsers without AVIF support already use the original file by themselves.
 * This covers the other case: the browser supports AVIF but the AVIF file fails to load (missing or damaged).
 * The AVIF <source> is removed from that <picture>, and the browser reloads the original image.
 * One listener on the whole document covers every <picture> in the site, now and in the future.
 */
export function installAvifFallback(doc: Document): void {
  doc.addEventListener(
    'error',
    (event) => {
      const img = event.target;
      if (!(img instanceof HTMLImageElement) || img.parentElement?.tagName !== 'PICTURE') return;
      if (!/\.avif(\?|$)/i.test(img.currentSrc)) return;
      img.parentElement.querySelectorAll('source[type="image/avif"]').forEach((source) => source.remove());
    },
    true, // image errors do not bubble, so listen while the event travels down
  );
}
