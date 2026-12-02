import { afterNextRender, Component, computed, effect, inject, OnDestroy, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { ART, BLOG_BASE, BODY, CATS } from '../resources/resources-data';
import { AvifPipe } from '../../shared/image-format';
import { SeoService, SITE_NAME } from '../../shared/seo';

@Component({
  selector: 'app-resource-article',
  imports: [RouterLink, AvifPipe],
  templateUrl: './resource-article.html',
  styleUrl: './resource-article.scss',
})
export class ResourceArticle implements OnDestroy {
  private readonly router = inject(Router);
  readonly blogBase = BLOG_BASE;
  readonly cats = CATS;

  private readonly key = toSignal(inject(ActivatedRoute).paramMap.pipe(map((p) => p.get('key') ?? '')), { initialValue: '' });
  readonly article = computed(() => ART.find((a) => a.k === this.key() && a.read) ?? null);
  readonly body = computed(() => BODY[this.key()] ?? null);
  readonly related = computed(() => {
    const a = this.article();
    if (!a) return [];
    return [...ART.filter((x) => x.k !== a.k && x.c === a.c), ...ART.filter((x) => x.k !== a.k && x.c !== a.c)].slice(0, 3);
  });

  readonly progress = signal(0);
  readonly active = signal(0);
  private ticking = false;
  private readonly onScroll = () => {
    if (this.ticking) return;
    this.ticking = true;
    requestAnimationFrame(() => {
      this.ticking = false;
      const prose = document.getElementById('prose');
      if (!prose) return;
      const r = prose.getBoundingClientRect();
      const h = Math.max(1, prose.offsetHeight - window.innerHeight * 0.5);
      this.progress.set(Math.min(1, Math.max(0, -r.top / h)) * 100);
      const heads = Array.from(prose.querySelectorAll<HTMLElement>('h2'));
      let c = 0;
      heads.forEach((x, i) => {
        if (x.getBoundingClientRect().top < 160) c = i;
      });
      this.active.set(c);
    });
  };

  private readonly seo = inject(SeoService);

  constructor() {
    // The tags depend on the article, so this page sets its own (the router listener skips it).
    effect(() => {
      const a = this.article();
      if (a) this.seo.apply(`/resources/${a.k}`, { title: `${a.t} | ${SITE_NAME}`, description: a.d, index: true });
    });
    afterNextRender(() => {
      // An unknown or external-only article has no page here; send the visitor to the list.
      if (!this.article()) {
        void this.router.navigate(['/resources'], { replaceUrl: true });
        return;
      }
      window.addEventListener('scroll', this.onScroll, { passive: true });
      this.onScroll();
    });
  }

  ngOnDestroy() {
    window.removeEventListener('scroll', this.onScroll);
  }

  jump(id: string, event: Event) {
    const el = document.getElementById(id);
    if (!el) return;
    event.preventDefault();
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 130, behavior: reduce ? 'auto' : 'smooth' });
    const details = el.ownerDocument.querySelector<HTMLDetailsElement>('.toc-m');
    if (details?.open) details.open = false;
  }
}
