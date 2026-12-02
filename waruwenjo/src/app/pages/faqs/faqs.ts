import { afterNextRender, Component, computed, inject, OnDestroy, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { PillSection, SectionPill } from '../../shared/section-pill/section-pill';
import { FAQ_SECTIONS, FaqItem, FaqSection } from './faq-data';

@Component({
  selector: 'app-faqs',
  imports: [RouterLink, SectionPill],
  templateUrl: './faqs.html',
  styleUrl: './faqs.scss',
})
export class Faqs implements OnDestroy {
  private readonly route = inject(ActivatedRoute);

  readonly sections: FaqSection[] = FAQ_SECTIONS;
  readonly total = FAQ_SECTIONS.reduce((n, s) => n + s.items.length, 0);
  readonly pillSections: PillSection[] = FAQ_SECTIONS.map((s) => ({ id: s.id, label: s.title }));

  readonly query = signal('');
  readonly terms = computed(() =>
    this.query()
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length > 0),
  );
  readonly matchCount = computed(() => {
    const terms = this.terms();
    return FAQ_SECTIONS.reduce((n, s) => n + s.items.filter((it) => this.test(it, terms)).length, 0);
  });

  /** Question ids the visitor has opened. The first question of each topic starts open. */
  private readonly opened = signal<ReadonlySet<string>>(new Set(FAQ_SECTIONS.map((s) => s.items[0].id)));
  readonly toastText = signal('');
  private toastTimer = 0;
  private readonly hay = new Map<string, string>(
    FAQ_SECTIONS.flatMap((s) => s.items).map((it) => [it.id, (it.q + ' ' + this.strip(it.a)).toLowerCase()]),
  );

  constructor() {
    this.route.fragment.subscribe((fragment) => {
      if (fragment?.startsWith('q-')) {
        this.open(fragment.slice(2));
      }
    });
    afterNextRender(() => {
      const fragment = this.route.snapshot.fragment;
      if (fragment) {
        setTimeout(() => this.scrollTo(fragment, false), 120);
      }
    });
  }

  ngOnDestroy() {
    window.clearTimeout(this.toastTimer);
  }

  private strip(html: string): string {
    return html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&');
  }

  private test(it: FaqItem, terms: string[]): boolean {
    if (!terms.length) return true;
    const hay = this.hay.get(it.id) ?? '';
    return terms.every((t) => hay.includes(t));
  }

  matches(it: FaqItem): boolean {
    return this.test(it, this.terms());
  }

  visibleIn(s: FaqSection): FaqItem[] {
    return s.items.filter((it) => this.matches(it));
  }

  /** While searching, every matching answer is shown open so the match is visible. */
  isOpen(id: string): boolean {
    return this.terms().length > 0 || this.opened().has(id);
  }

  allOpen(s: FaqSection): boolean {
    const visible = this.visibleIn(s);
    return visible.length > 0 && visible.every((it) => this.isOpen(it.id));
  }

  toggle(id: string) {
    this.opened.update((set) => {
      const next = new Set(set);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  private open(id: string) {
    this.opened.update((set) => new Set(set).add(id));
  }

  toggleAll(s: FaqSection) {
    const all = this.allOpen(s);
    this.opened.update((set) => {
      const next = new Set(set);
      for (const it of this.visibleIn(s)) {
        if (all) next.delete(it.id);
        else next.add(it.id);
      }
      return next;
    });
  }

  onSearch(event: Event) {
    this.query.set((event.target as HTMLInputElement).value);
  }

  clearSearch(focus = false) {
    if (!this.query()) return;
    this.query.set('');
    if (focus) document.getElementById('q')?.focus();
  }

  /** Wraps the search words in <mark>, touching only text, never tags. */
  mark(html: string): string {
    const terms = this.terms();
    if (!terms.length) return html;
    const re = new RegExp('(' + terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'ig');
    return html
      .split(/(<[^>]+>)/)
      .map((part) => (part.startsWith('<') ? part : part.replace(re, '<mark>$1</mark>')))
      .join('');
  }

  onKey(event: KeyboardEvent) {
    const buttons = Array.from(document.querySelectorAll<HTMLElement>('#faqs .qa:not([hidden]) .q-btn'));
    const i = buttons.indexOf(event.currentTarget as HTMLElement);
    let n = -1;
    if (event.key === 'ArrowDown') n = Math.min(buttons.length - 1, i + 1);
    else if (event.key === 'ArrowUp') n = Math.max(0, i - 1);
    else if (event.key === 'Home') n = 0;
    else if (event.key === 'End') n = buttons.length - 1;
    if (n > -1) {
      event.preventDefault();
      buttons[n].focus();
    }
  }

  goTo(id: string, event: Event) {
    event.preventDefault();
    if (this.query()) this.query.set('');
    setTimeout(() => this.scrollTo(id, true));
  }

  goQuestion(id: string, event: Event) {
    event.preventDefault();
    this.open(id.replace(/^q-/, ''));
    if (this.query()) this.query.set('');
    setTimeout(() => this.scrollTo('q-' + id.replace(/^q-/, ''), true), 60);
  }

  private scrollTo(id: string, smooth: boolean) {
    const el = document.getElementById(id);
    if (!el) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    window.scrollTo({
      top: el.getBoundingClientRect().top + window.scrollY - 150,
      behavior: smooth && !reduce ? 'smooth' : 'auto',
    });
  }

  copyLink(id: string) {
    this.copyText(`${location.origin}${location.pathname}#q-${id}`, 'Link copied.');
  }

  copyText(text: string, message: string) {
    const done = (ok: boolean) => {
      this.toastText.set(ok ? message : 'Select the text and press Ctrl+C or Cmd+C.');
      window.clearTimeout(this.toastTimer);
      this.toastTimer = window.setTimeout(() => this.toastText.set(''), 2600);
    };
    try {
      navigator.clipboard.writeText(text).then(
        () => done(true),
        () => done(false),
      );
    } catch {
      done(false);
    }
  }
}
