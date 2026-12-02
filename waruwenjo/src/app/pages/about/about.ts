import { afterNextRender, Component, ElementRef, inject, OnDestroy } from '@angular/core';
import { RouterLink } from '@angular/router';
import { armReveals } from '../../shared/reveal';
import { PillSection, SectionPill } from '../../shared/section-pill/section-pill';
import { startStoryAlive } from './story-alive';

@Component({
  selector: 'app-about',
  imports: [RouterLink, SectionPill],
  templateUrl: './about.html',
  styleUrl: './about.scss',
})
export class About implements OnDestroy {
  readonly pillSections: PillSection[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'story', label: 'Our Story' },
    { id: 'values', label: 'Values' },
    { id: 'journey', label: 'Journey' },
    { id: 'leadership', label: 'Leadership' },
    { id: 'approach', label: 'Approach' },
    { id: 'role', label: 'Our Role' },
  ];

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private cleanup: (() => void) | null = null;

  constructor() {
    afterNextRender(() => {
      const root = this.host.nativeElement;
      const reduce0 = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      this.cleanup = armReveals(root);
      const stopAlive = startStoryAlive(root, reduce0, 'images/about/story-alive-a.webp', 'images/about/story-alive-b.png');
      const stopTimeline = this.setupTimeline(root, reduce0);
      const prevAlive = this.cleanup;
      this.cleanup = () => { prevAlive?.(); stopAlive(); stopTimeline(); };
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

      // Hero route line draws itself once; the role diagram draws when it scrolls into view.
      const route = root.querySelector<HTMLElement>('#route');
      if (route) window.setTimeout(() => route.classList.add('in'), 700);

      const rd = root.querySelector<HTMLElement>('#rd');
      if (rd) {
        if (reduce || !('IntersectionObserver' in window) || rd.getBoundingClientRect().top <= window.innerHeight * 0.92) {
          rd.classList.remove('armed');
        } else {
          const io = new IntersectionObserver(
            (es) => {
              if (es.some((e) => e.isIntersecting)) {
                rd.classList.add('in');
                io.disconnect();
              }
            },
            { threshold: 0.35 },
          );
          io.observe(rd);
          const prev = this.cleanup;
          this.cleanup = () => {
            prev?.();
            io.disconnect();
          };
        }
      }
    });
  }

  ngOnDestroy() {
    this.cleanup?.();
  }

  jump(id: string, event: Event) {
    const el = document.getElementById(id);
    if (!el) return;
    event.preventDefault();
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 130, behavior: reduce ? 'auto' : 'smooth' });
  }

  /** The vertical timeline fills and lights its milestones with scroll progress. Fully lit without motion. */
  private setupTimeline(root: HTMLElement, reduce: boolean): () => void {
    const tl = root.querySelector<HTMLElement>('#tl');
    if (!tl || reduce) return () => undefined;
    const items = Array.from(tl.querySelectorAll<HTMLElement>('.vi'));
    tl.style.setProperty('--p', '0');
    items.forEach((it) => it.classList.remove('lit'));
    let ticking = false;
    const update = () => {
      ticking = false;
      const r = tl.getBoundingClientRect(), vh = window.innerHeight;
      const p = Math.max(0, Math.min(1, (vh * 0.78 - r.top) / Math.max(1, r.height + vh * 0.12)));
      tl.style.setProperty('--p', p.toFixed(3));
      items.forEach((it, i) => it.classList.toggle('lit', p >= (i / (items.length - 1)) * 0.92 + 0.02 || (i === 0 && p > 0.02)));
    };
    const onScroll = () => {
      if (!ticking) { ticking = true; requestAnimationFrame(update); }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    update();
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }
}
