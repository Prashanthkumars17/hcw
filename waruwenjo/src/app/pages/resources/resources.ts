import { afterNextRender, Component, computed, ElementRef, inject, OnDestroy, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { armReveals } from '../../shared/reveal';
import { PillSection, SectionPill } from '../../shared/section-pill/section-pill';
import { ART, Article, BLOG_BASE, CATS, CategoryKey, TILES, TOOLS } from './resources-data';
import { AvifPipe } from '../../shared/image-format';

interface ToolState {
  on: Record<number, boolean>;
  mine: string[];
}

const SAVED_KEY = 'wj-res-saved';

@Component({
  selector: 'app-resources',
  imports: [RouterLink, SectionPill, AvifPipe],
  templateUrl: './resources.html',
  styleUrl: './resources.scss',
})
export class Resources implements OnDestroy {
  readonly blogBase = BLOG_BASE;
  readonly cats = CATS;
  readonly articles = ART;
  readonly tiles = TILES;
  readonly tools = TOOLS;
  readonly readable = ART.filter((a) => a.read).length;
  readonly listed = ART.filter((a) => !a.feat);
  readonly pillSections: PillSection[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'featured', label: 'Featured Insights' },
    { id: 'topics', label: 'Explore Topics' },
    { id: 'latest', label: 'Latest Articles' },
    { id: 'guides', label: 'Patient Guides' },
  ];

  readonly cat = signal<'all' | CategoryKey>('all');
  readonly query = signal('');
  readonly savedOnly = signal(false);
  private readonly saved = signal<ReadonlySet<string>>(this.loadSaved());
  readonly savedCount = computed(() => this.saved().size);
  readonly toastText = signal('');
  private toastTimer = 0;

  readonly filtered = computed(() => this.cat() !== 'all' || !!this.query() || this.savedOnly());
  readonly catLabel = computed(() => (this.cat() === 'all' ? '' : CATS[this.cat() as CategoryKey]));
  readonly list = computed<Article[]>(() => {
    const cat = this.cat();
    const q = this.query().trim().toLowerCase();
    const base = cat === 'all' ? this.listed : ART;
    return base.filter(
      (a) =>
        (cat === 'all' || a.c === cat) &&
        (!this.savedOnly() || this.saved().has(a.k)) &&
        (!q || (a.t + ' ' + a.d).toLowerCase().includes(q)),
    );
  });
  readonly top = computed(() => this.list().slice(0, 3));
  readonly rest = computed(() => this.list().slice(3));

  // Guides
  readonly toolIdx = signal(0);
  readonly tool = computed(() => TOOLS[this.toolIdx()]);
  readonly toolState = signal<Record<string, ToolState>>(
    Object.fromEntries(
      TOOLS.map((t) => [
        t.id,
        { on: Object.fromEntries(Array.from({ length: t.pre ?? 0 }, (_, i) => [i, true])), mine: [] } as ToolState,
      ]),
    ),
  );
  readonly toolItems = computed(() => [...this.tool().items, ...this.toolState()[this.tool().id].mine]);
  readonly toolDone = computed(() => {
    const on = this.toolState()[this.tool().id].on;
    return this.toolItems().filter((_, i) => on[i]).length;
  });
  readonly toolText = computed(() => {
    const t = this.tool();
    const on = this.toolState()[t.id].on;
    const lines: string[] = [];
    this.toolItems().forEach((x, i) => {
      if (t.mode === 'check') lines.push((on[i] ? '[x] ' : '[ ] ') + x);
      else if (on[i]) lines.push(lines.length + 1 + '. ' + x);
    });
    return lines.length ? t.out + '\n' + lines.join('\n') : 'Tick at least one question to build your list.';
  });
  readonly copyMsg = signal('');

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private cleanup: (() => void) | null = null;

  constructor() {
    afterNextRender(() => {
      this.cleanup = armReveals(this.host.nativeElement);
    });
  }

  ngOnDestroy() {
    this.cleanup?.();
    window.clearTimeout(this.toastTimer);
  }

  // Saved articles are a per-device convenience, so a blocked or empty store just means "none saved".
  private loadSaved(): ReadonlySet<string> {
    try {
      return new Set(Object.keys(JSON.parse(localStorage.getItem(SAVED_KEY) || '{}') || {}));
    } catch {
      return new Set();
    }
  }

  isSaved(k: string): boolean {
    return this.saved().has(k);
  }

  toggleSave(k: string) {
    const next = new Set(this.saved());
    const adding = !next.has(k);
    if (adding) next.add(k);
    else next.delete(k);
    this.saved.set(next);
    try {
      localStorage.setItem(SAVED_KEY, JSON.stringify(Object.fromEntries([...next].map((x) => [x, 1]))));
    } catch {
      /* storage unavailable: the choice still holds for this visit */
    }
    this.say(adding ? 'Saved on this device.' : 'Removed from saved.');
  }

  countIn(c: string): number {
    return ART.filter((a) => a.c === c).length;
  }

  onSearch(event: Event) {
    this.query.set((event.target as HTMLInputElement).value);
  }

  reset() {
    this.cat.set('all');
    this.query.set('');
    this.savedOnly.set(false);
  }

  chooseTopic(k: string) {
    if (k === 'guides') {
      this.scrollTo('guides');
      return;
    }
    this.cat.set(k as CategoryKey);
    this.query.set('');
    this.savedOnly.set(false);
    setTimeout(() => this.scrollTo('latest'));
  }

  goTo(id: string, event: Event) {
    event.preventDefault();
    this.scrollTo(id);
  }

  private scrollTo(id: string) {
    const el = document.getElementById(id);
    if (!el) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 130, behavior: reduce ? 'auto' : 'smooth' });
  }

  // Guides
  toggleItem(i: number, event: Event) {
    const id = this.tool().id;
    const checked = (event.target as HTMLInputElement).checked;
    this.toolState.update((s) => ({ ...s, [id]: { ...s[id], on: { ...s[id].on, [i]: checked } } }));
  }

  addMine(event: Event, input: HTMLInputElement) {
    event.preventDefault();
    const v = input.value.trim();
    if (!v) return;
    const t = this.tool();
    this.toolState.update((s) => {
      const cur = s[t.id];
      const index = t.items.length + cur.mine.length;
      return { ...s, [t.id]: { on: { ...cur.on, [index]: true }, mine: [...cur.mine, v] } };
    });
    input.value = '';
    input.focus();
  }

  onTabKey(event: KeyboardEvent) {
    const d = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    event.preventDefault();
    const next = (this.toolIdx() + d + TOOLS.length) % TOOLS.length;
    this.toolIdx.set(next);
    setTimeout(() => document.getElementById('tab-' + TOOLS[next].id)?.focus());
  }

  copyList() {
    const text = this.toolText();
    const done = (m: string) => {
      this.copyMsg.set(m);
      setTimeout(() => this.copyMsg.set(''), 2200);
    };
    try {
      navigator.clipboard.writeText(text).then(
        () => done('Copied.'),
        () => done('Press Ctrl+C or Cmd+C to copy.'),
      );
    } catch {
      done('Press Ctrl+C or Cmd+C to copy.');
    }
  }

  private say(message: string) {
    this.toastText.set(message);
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastText.set(''), 2600);
  }
}
