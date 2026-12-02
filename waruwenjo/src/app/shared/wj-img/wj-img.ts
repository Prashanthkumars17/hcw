import { Component, input } from '@angular/core';
import { AvifPipe } from '../image-format';

/**
 * A website picture with an AVIF copy and the original as fallback, in one line:
 *
 *   <wj-img src="images/home/hero.webp" alt="Describe the picture" width="640" height="480" />
 *
 * Put the original file in public/images/ and run `npm run images` (it also runs by itself before
 * `npm start` and `npm run build`). Add imgClass for classes that belong on the <img>, and
 * priority="high" with loading="eager" for the main picture at the top of a page.
 */
@Component({
  selector: 'wj-img',
  imports: [AvifPipe],
  host: { style: 'display: contents' },
  template: `<picture><source type="image/avif" [attr.srcset]="src() | avif"><img [src]="src()" [attr.alt]="alt()" [attr.width]="width()" [attr.height]="height()" [attr.loading]="loading()" [attr.fetchpriority]="priority()" [attr.class]="imgClass() || null"></picture>`,
})
export class WjImg {
  readonly src = input.required<string>();
  readonly alt = input('');
  readonly width = input<number | string | null>(null);
  readonly height = input<number | string | null>(null);
  readonly loading = input<'lazy' | 'eager'>('lazy');
  readonly priority = input<'high' | 'low' | 'auto' | null>(null);
  readonly imgClass = input('');
}
