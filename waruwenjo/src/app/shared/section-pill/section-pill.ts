import { afterNextRender, Component, ElementRef, inject, input, OnDestroy, signal } from '@angular/core';

export interface PillSection {
  id: string;
  label: string;
}

/**
 * Floating "on this page" navigation used by the long information pages. It follows the
 * section in view, slides a highlight under the active link, and scrolls smoothly (or
 * instantly when the visitor prefers reduced motion).
 */
@Component({
  selector: 'app-section-pill',
  templateUrl: './section-pill.html',
  styleUrl: './section-pill.scss',
})
export class SectionPill implements OnDestroy {
  readonly sections = input.required<PillSection[]>();
  /** Distance kept between a section's top and the viewport top after a jump (sticky header + pill). */
  readonly offset = input(130);

  readonly active = signal('');
  readonly thumbLeft = signal(0);
  readonly thumbWidth = signal(0);
  readonly stuck = signal(false);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private ticking = false;
  private pinUntil = 0;
  private readonly onScroll = () => {
    if (this.ticking) return;
    this.ticking = true;
    requestAnimationFrame(() => {
      this.ticking = false;
      this.update();
    });
  };

  private get reduceMotion(): boolean {
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  }

  constructor() {
    afterNextRender(() => {
      window.addEventListener('scroll', this.onScroll, { passive: true });
      window.addEventListener('resize', this.onScroll);
      this.update(true);
    });
  }

  ngOnDestroy() {
    window.removeEventListener('scroll', this.onScroll);
    window.removeEventListener('resize', this.onScroll);
  }

  go(id: string, event: Event) {
    const el = document.getElementById(id);
    if (!el) return;
    event.preventDefault();
    this.pinUntil = Date.now() + 1600;
    window.scrollTo({
      top: el.getBoundingClientRect().top + window.scrollY - this.offset(),
      behavior: this.reduceMotion ? 'auto' : 'smooth',
    });
  }

  private update(force = false) {
    const sections = this.sections();
    if (!sections.length) return;
    let current = sections[0].id;
    for (const s of sections) {
      const el = document.getElementById(s.id);
      if (el && el.getBoundingClientRect().top <= this.offset() + 20) current = s.id;
    }
    if (force || current !== this.active()) {
      this.active.set(current);
      this.moveThumb(current);
    }
    this.stuck.set(window.scrollY > 10);
  }

  private moveThumb(id: string) {
    const nav = this.host.nativeElement.querySelector<HTMLElement>('.pill');
    const link = nav?.querySelector<HTMLElement>(`a[data-sec="${id}"]`);
    if (!nav || !link) return;
    this.thumbWidth.set(link.offsetWidth);
    this.thumbLeft.set(link.offsetLeft);
    if (nav.scrollWidth > nav.clientWidth && Date.now() >= this.pinUntil - 1500) {
      const left = link.offsetLeft - (nav.clientWidth - link.offsetWidth) / 2;
      try {
        nav.scrollTo({ left, behavior: this.reduceMotion ? 'auto' : 'smooth' });
      } catch {
        nav.scrollLeft = left;
      }
    }
  }
}
