import { Pipe, PipeTransform } from '@angular/core';

/**
 * AVIF copy of a local website image, or null when there is none.
 *
 * Every picture in public/images has an AVIF file next to it (made by `npm run images`). Templates use it like this,
 * so browsers that support AVIF load the smaller file and all others keep the original as the fallback:
 *
 *   <picture><source type="image/avif" [attr.srcset]="photo | avif"><img [src]="photo" ...></picture>
 *
 * Photos that come from the backend (real doctor pictures, uploads) have no AVIF copy: this returns null, the
 * <source> is skipped, and the plain <img> is used.
 */
export function avifOf(src: string | null | undefined): string | null {
  if (!src || !/^images\//.test(src) || /story-alive-/.test(src)) return null;
  return /\.(webp|png|jpe?g)$/i.test(src) ? src.replace(/\.(webp|png|jpe?g)$/i, '.avif') : null;
}

@Pipe({ name: 'avif' })
export class AvifPipe implements PipeTransform {
  transform(src: string | null | undefined): string | null {
    return avifOf(src);
  }
}
