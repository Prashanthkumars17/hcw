import { Component, computed, DOCUMENT, effect, ElementRef, inject, OnDestroy, OnInit, signal, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { ApiService } from '../../core/services/api.service';
import { assignPortraits } from '../../shared/placeholder-portrait';
import { CTX, REL } from './doctors-context';
import { AvifPipe } from '../../shared/image-format';

interface Speciality {
  id: number;
  name: string;
}

interface ApiDoctor {
  pk: number;
  first_name?: string | null;
  last_name?: string | null;
  picture?: string | null;
  job_title?: string | null;
  specialities?: Speciality[];
  main_organisation?: { name?: string | null; city?: string | null; country?: string | null } | null;
  city?: string | null;
  country?: string | null;
  public_custom_fields?: { field_name: string; value: string | null }[] | null;
}

/** A doctor as the directory shows them. Anything the profile does not provide stays empty. */
interface Doc {
  pk: number;
  order: number;
  name: string;
  ini: string;
  picture: string | null;
  /** Illustrative stock portrait, only when the doctor has no photo of their own. */
  stock: string | null;
  spec: string;
  specs: string[];
  job: string | null;
  quals: string | null;
  expertise: string[];
  gender: string | null;
  /** Admin-set position in Top doctors (public "Top doctor rank" profile field), when one exists. */
  topRank: number | null;
  years: number | null;
  langs: string[];
  city: string | null;
  country: string | null;
  place: string | null;
  org: string | null;
}

type FieldKey = 'name' | 'spec' | 'cond' | 'country';
type Facet = 'spec' | 'country' | 'lang' | 'gender';
const FACETS: Facet[] = ['spec', 'country', 'lang', 'gender'];
const FACET_LABEL: Record<Facet, string> = { spec: 'Speciality', country: 'Country', lang: 'Language', gender: 'Gender' };

/** Top doctors: how many to show, and the country the section is written for (the header's country control is display-only for now). */
const TOP_COUNT = 10;
const TOP_PER_SPECIALITY = 3;
const TOP_COUNTRY = 'India';

/** Small stable hash, so the placeholder selection is the same on every visit. */
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
};
type LoadState = 'loading' | 'ready' | 'error';
interface Chip { k: string; v: string; l: string }

const SHORT_KEY = 'wj-doctor-shortlist';

const norm = (s: string) =>
  String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/^dr\.?\s*/, '').trim();

// Forgiving name search: spelling variants, doubled letters, ee/i and so on.
const phon = (s: string) =>
  norm(s).replace(/[^a-z ]/g, '').replace(/ph/g, 'f').replace(/ck/g, 'k').replace(/ee|ea|ie/g, 'i').replace(/oo|ou/g, 'u')
    .replace(/y/g, 'i').replace(/w/g, 'v').replace(/z/g, 's').replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k').replace(/th/g, 't')
    .replace(/(.)\1+/g, '$1');

function lev(a: string, b: string): number {
  const dp: number[][] = [];
  for (let i = 0; i <= a.length; i++) dp[i] = [i];
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

function tokMatch(qt: string, nt: string): number {
  const a = norm(qt), b = norm(nt);
  if (b.includes(a)) return 2;
  const pa = phon(a), pb = phon(b);
  if (pa.length >= 3 && pb.includes(pa)) return 1;
  const thr = pa.length <= 3 ? 0 : pa.length <= 6 ? 1 : 2;
  return Math.min(lev(pa, pb), lev(pa, pb.slice(0, pa.length))) <= thr ? 1 : 0;
}

function nameMatch(name: string, q: string): number {
  const qs = norm(q).split(/\s+/).filter(Boolean);
  if (!qs.length) return 2;
  const nts = norm(name).split(/\s+/);
  let worst = 2;
  for (const qt of qs) {
    const best = Math.max(...nts.map((nt) => tokMatch(qt, nt)));
    if (!best) return 0;
    worst = Math.min(worst, best);
  }
  return worst;
}

@Component({
  selector: 'app-doctors',
  imports: [RouterLink, AvifPipe],
  templateUrl: './doctors.html',
})
export class Doctors implements OnInit, OnDestroy {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private styleLink?: HTMLLinkElement;

  readonly Math = Math;
  readonly per = 10;
  readonly expOptions = [0, 10, 15, 20];
  readonly fields: { key: FieldKey; label: string; icon: string; ph: string }[] = [
    { key: 'name', label: 'Doctor name', icon: 'person_search', ph: 'Any spelling, e.g. Marc' },
    { key: 'spec', label: 'Speciality', icon: 'stethoscope', ph: 'e.g. Cardiology' },
    { key: 'cond', label: 'Medical condition', icon: 'medical_information', ph: 'e.g. Migraine, Eczema' },
    { key: 'country', label: 'Country', icon: 'public', ph: 'Anywhere in the world' },
  ];

  readonly state = signal<LoadState>('loading');
  readonly docs = signal<Doc[]>([]);

  readonly q = signal<Record<FieldKey, string>>({ name: '', spec: '', cond: '', country: '' });
  readonly fSpec = signal<string[]>([]);
  readonly fCountry = signal<string[]>([]);
  readonly fLang = signal<string[]>([]);
  readonly fGender = signal<string[]>([]);
  readonly exp = signal(0);
  readonly sort = signal<'rec' | 'exp' | 'name'>('rec');
  readonly short = signal<number[]>(this.loadShort());
  readonly onlyShort = signal(false);
  readonly page = signal(1);
  readonly showAll = signal<Record<string, boolean>>({});
  readonly openSg = signal<FieldKey | null>(null);
  readonly activeIdx = signal(-1);
  readonly openQ = signal(-1);
  readonly toastText = signal('');
  private toastTimer = 0;

  ngOnInit() {
    // The approved Doctors design ships its own stylesheet; it is attached only while this page is open.
    this.styleLink = this.document.createElement('link');
    this.styleLink.rel = 'stylesheet';
    this.styleLink.href = 'css/doctors.css';
    this.document.head.appendChild(this.styleLink);
    this.load();
  }

  ngOnDestroy() {
    this.styleLink?.remove();
    window.clearTimeout(this.toastTimer);
  }

  // ───────── Data from the backend (existing endpoints only) ─────────
  load() {
    this.state.set('loading');
    this.api.getSpecialities().subscribe({
      next: (response: any) => {
        const specs: Speciality[] = Array.isArray(response) ? response : [];
        if (!specs.length) {
          this.docs.set([]);
          this.state.set('ready');
          return;
        }
        forkJoin(specs.map((s) => this.api.getSpecialityDoctors(s.id).pipe(catchError(() => of(null))))).subscribe({
          next: (lists) => {
            if (lists.every((l) => l === null)) {
              this.state.set('error');
              return;
            }
            const byPk = new Map<number, ApiDoctor>();
            lists.forEach((l, i) => {
              if (!Array.isArray(l)) return;
              for (const d of l as ApiDoctor[]) {
                const prev = byPk.get(d.pk);
                const own = d.specialities?.length ? d.specialities : [specs[i]];
                byPk.set(d.pk, prev ? { ...prev, specialities: [...(prev.specialities ?? []), ...own.filter((o) => !prev.specialities?.some((p) => p.id === o.id))] } : { ...d, specialities: own });
              }
            });
            const docs = [...byPk.values()].map((d, i) => this.toDoc(d, i));
            // Same rule as the Home page: a gender-matched stock portrait, one distinct face per doctor.
            const portraits = assignPortraits(docs.map((d) => ({ pk: d.pk, gender: d.gender, picture: d.picture })));
            docs.forEach((d) => (d.stock = portraits.get(d.pk) ?? null));
            this.docs.set(docs);
            this.state.set('ready');
          },
          error: () => this.state.set('error'),
        });
      },
      error: () => this.state.set('error'),
    });
  }

  private field(d: ApiDoctor, re: RegExp): string | null {
    const f = d.public_custom_fields?.find((x) => re.test(x.field_name) && x.value && String(x.value).trim());
    return f ? String(f.value).trim() : null;
  }

  private toDoc(d: ApiDoctor, order: number): Doc {
    const name = [d.first_name, d.last_name].filter(Boolean).join(' ') || 'Doctor';
    const parts = name.split(/\s+/);
    const org = d.main_organisation;
    const city = org?.city ?? d.city ?? null;
    const country = d.country ?? org?.country ?? null;
    const years = this.field(d, /experience/i);
    const num = years ? parseInt(years, 10) : NaN;
    const langs = (this.field(d, /language/i) ?? '').split(/[,;/]+/).map((l) => l.trim()).filter(Boolean);
    const specs = [...new Set((d.specialities ?? []).map((s) => s.name))];
    const expertise = [...new Set((this.field(d, /expertise/i) ?? '').split(/[,;]+/).map((t) => t.trim()).filter(Boolean))];
    const g = (this.field(d, /^gender$/i) ?? '').toLowerCase();
    const rank = parseInt(this.field(d, /^top doctor rank$/i) ?? '', 10);
    return {
      pk: d.pk,
      order,
      name,
      ini: (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase(),
      picture: d.picture || null,
      stock: null,
      spec: specs[0] ?? '',
      specs,
      job: d.job_title || null,
      quals: this.field(d, /qualif|degree|education|diploma/i),
      expertise,
      gender: ['female', 'male', 'other'].includes(g) ? g[0].toUpperCase() + g.slice(1) : null,
      topRank: Number.isFinite(rank) ? rank : null,
      years: Number.isFinite(num) ? num : null,
      langs,
      city,
      country,
      place: [city, country].filter(Boolean).join(', ') || null,
      org: org?.name ?? null,
    };
  }

  // ───────── Facet values ─────────
  private ranked(values: string[]): string[] {
    const m = new Map<string, number>();
    values.forEach((v) => m.set(v, (m.get(v) ?? 0) + 1));
    return [...m.keys()].sort((a, b) => m.get(b)! - m.get(a)! || a.localeCompare(b));
  }
  readonly specNames = computed(() => this.ranked(this.docs().flatMap((d) => d.specs)));
  readonly countryNames = computed(() => this.ranked(this.docs().map((d) => d.country).filter((c): c is string => !!c)));
  readonly langNames = computed(() => this.ranked(this.docs().flatMap((d) => d.langs)));
  readonly genderNames = computed(() => this.ranked(this.docs().map((d) => d.gender).filter((g): g is string => !!g)));
  readonly expertiseNames = computed(() => this.ranked(this.docs().flatMap((d) => d.expertise)));
  readonly hasExpertise = computed(() => this.docs().some((d) => d.expertise.length > 0));
  readonly hasExperience = computed(() => this.docs().some((d) => d.years !== null));

  private vals(d: Doc, k: Facet): string[] {
    switch (k) {
      case 'spec': return d.specs;
      case 'country': return d.country ? [d.country] : [];
      case 'lang': return d.langs;
      default: return d.gender ? [d.gender] : [];
    }
  }
  private sel(k: Facet) {
    return { spec: this.fSpec, country: this.fCountry, lang: this.fLang, gender: this.fGender }[k];
  }
  readonly popular = computed(() => this.specNames().slice(0, 6));

  private matches(d: Doc, skip?: string): boolean {
    const q = this.q();
    if (q.name && !nameMatch(d.name, q.name)) return false;
    if (q.spec && !norm(d.specs.join(' ')).includes(norm(q.spec))) return false;
    if (q.country && !norm([d.country, d.city].filter(Boolean).join(' ')).includes(norm(q.country))) return false;
    if (q.cond && !norm(d.expertise.join(' ')).includes(norm(q.cond))) return false;
    for (const k of FACETS) {
      const chosen = this.sel(k)();
      if (skip !== k && chosen.length && !this.vals(d, k).some((v) => chosen.includes(v))) return false;
    }
    if (skip !== 'exp' && this.exp() && (d.years ?? -1) < this.exp()) return false;
    if (this.onlyShort() && !this.short().includes(d.pk)) return false;
    return true;
  }

  nameScore(d: Doc): number {
    return this.q().name ? nameMatch(d.name, this.q().name) : 2;
  }

  readonly filtered = computed<Doc[]>(() => {
    const list = this.docs().filter((d) => this.matches(d));
    const base =
      this.sort() === 'exp' ? (x: Doc, y: Doc) => (y.years ?? -1) - (x.years ?? -1)
      : this.sort() === 'name' ? (x: Doc, y: Doc) => x.name.localeCompare(y.name)
      : (x: Doc, y: Doc) => x.order - y.order;
    return list.sort((x, y) => (this.q().name ? this.nameScore(y) - this.nameScore(x) : 0) || base(x, y));
  });
  readonly pages = computed(() => Math.max(1, Math.ceil(this.filtered().length / this.per)));
  readonly pageItems = computed(() => this.filtered().slice((Math.min(this.page(), this.pages()) - 1) * this.per, Math.min(this.page(), this.pages()) * this.per));
  readonly pageNumbers = computed(() => Array.from({ length: this.pages() }, (_, i) => i + 1));
  readonly rangeText = computed(() => {
    const n = this.filtered().length;
    if (!n) return 'No results';
    const a = (this.page() - 1) * this.per + 1;
    const b = Math.min(n, this.page() * this.per);
    return `Showing ${a === b ? a : a + '–' + b}${n > this.per ? ` · page ${this.page()} of ${this.pages()}` : ''}`;
  });
  readonly notice = computed(() => {
    const f = this.filtered();
    return this.q().name && f.length && f.every((d) => this.nameScore(d) === 1)
      ? f.slice(0, 3).map((d) => 'Dr. ' + d.name).join(', ')
      : null;
  });

  facetCount(kind: Facet, v: string): number {
    return this.docs().filter((d) => this.matches(d, kind) && this.vals(d, kind).includes(v)).length;
  }

  readonly chips = computed<Chip[]>(() => {
    const c: Chip[] = [];
    const q = this.q();
    if (q.name) c.push({ k: 'q.name', l: 'Name', v: q.name });
    if (q.spec) c.push({ k: 'q.spec', l: 'Speciality', v: q.spec });
    if (q.cond) c.push({ k: 'q.cond', l: 'Condition', v: q.cond });
    if (q.country) c.push({ k: 'q.country', l: 'Country', v: q.country });
    for (const k of FACETS) this.sel(k)().forEach((v) => c.push({ k, l: FACET_LABEL[k], v }));
    if (this.exp()) c.push({ k: 'exp', l: 'Experience', v: this.exp() + '+ years' });
    return c;
  });

  // ───────── Top doctors (placeholder selection until the admin ranking / ratings exist) ─────────
  readonly topCountry = TOP_COUNTRY;
  private readonly tpTrack = viewChild<ElementRef<HTMLElement>>('tpTrack');
  readonly tpPrev = signal(false);
  readonly tpNext = signal(true);

  /**
   * 1) doctors an admin ranked (public "Top doctor rank" field), in that order;
   * 2) then the profiles with the most details filled in, ties broken by a stable pseudo-random order,
   *    at most TOP_PER_SPECIALITY per speciality so the strip is varied;
   * 3) if that leaves fewer than TOP_COUNT, the cap is lifted to fill the row.
   */
  readonly topDocs = computed<Doc[]>(() => {
    const all = this.docs();
    const ranked = all.filter((d) => d.topRank !== null).sort((a, b) => a.topRank! - b.topRank!);
    const detail = (d: Doc) => [d.years !== null, !!d.quals, d.langs.length > 0, d.expertise.length > 0, !!d.gender, !!d.place].filter(Boolean).length;
    const rest = all
      .filter((d) => d.topRank === null)
      .sort((a, b) => detail(b) - detail(a) || hash(TOP_COUNTRY + ':' + a.pk) - hash(TOP_COUNTRY + ':' + b.pk));
    const out: Doc[] = [];
    const perSpec = new Map<string, number>();
    for (const d of [...ranked, ...rest]) {
      if (out.length >= TOP_COUNT) break;
      const n = perSpec.get(d.spec) ?? 0;
      if (d.topRank === null && n >= TOP_PER_SPECIALITY) continue;
      out.push(d);
      perSpec.set(d.spec, n + 1);
    }
    for (const d of rest) {
      if (out.length >= TOP_COUNT) break;
      if (!out.includes(d)) out.push(d);
    }
    return out;
  });

  private readonly tpSync = effect(() => {
    this.topDocs();
    this.tpTrack();
    setTimeout(() => this.updateTop());
  });

  updateTop() {
    const el = this.tpTrack()?.nativeElement;
    if (!el) return;
    this.tpPrev.set(el.scrollLeft > 4);
    this.tpNext.set(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }

  slideTop(dir: number) {
    const el = this.tpTrack()?.nativeElement;
    if (!el) return;
    const step = (el.querySelector('li')?.getBoundingClientRect().width ?? 280) + 22;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    el.scrollBy({ left: dir * step, behavior: reduce ? 'auto' : 'smooth' });
  }

  // ───────── Speciality context ─────────
  readonly ctxSpec = computed<string | null>(() => {
    const cands = this.fSpec().length === 1 ? [this.fSpec()[0]] : this.fSpec().length > 1 ? [] : null;
    let name: string | null = null;
    if (cands) name = cands[0] ?? null;
    else if (this.q().spec) {
      const m = this.specNames().filter((s) => norm(s).includes(norm(this.q().spec)));
      name = m.length === 1 ? m[0] : null;
    } else {
      const set = new Set(this.filtered().map((d) => d.spec));
      name = set.size === 1 ? [...set][0] : null;
    }
    return name && CTX[name] ? name : null;
  });
  readonly ctx = computed(() => (this.ctxSpec() ? CTX[this.ctxSpec()!] : null));
  readonly related = computed(() => {
    const c = this.ctxSpec();
    if (!c) return [];
    return (REL[c] ?? [])
      .map(([spec, why]) => {
        const d = this.docs().filter((x) => x.specs.includes(spec)).sort((a, b) => (b.years ?? 0) - (a.years ?? 0))[0];
        return d ? { d, why } : null;
      })
      .filter((x): x is { d: Doc; why: string } => !!x);
  });

  // ───────── Search suggestions ─────────
  readonly sg = computed<{ head: string; items: { v: string; raw: string; meta: string }[] }>(() => {
    const f = this.openSg();
    if (!f) return { head: '', items: [] };
    const q = this.q()[f];
    const docs = this.docs();
    if (f === 'name') {
      const ex = docs.filter((d) => nameMatch(d.name, q) === 2);
      const fz = docs.filter((d) => nameMatch(d.name, q) === 1);
      const list = q ? [...ex, ...fz] : docs.slice(0, 5);
      return { head: q ? (ex.length ? 'Specialists' : fz.length ? 'Did you mean' : '') : 'Specialists', items: list.map((d) => ({ v: 'Dr. ' + d.name, raw: d.name, meta: [d.spec, d.country].filter(Boolean).join(' · ') })) };
    }
    if (f === 'cond') {
      const names = this.expertiseNames().filter((t) => !q || norm(t).includes(norm(q)));
      return { head: q ? 'Areas of expertise' : 'Areas of expertise listed by doctors', items: names.slice(0, 8).map((t) => { const n = docs.filter((d) => d.expertise.includes(t)).length; return { v: t, raw: t, meta: `${n} ${n === 1 ? 'specialist' : 'specialists'}` }; }) };
    }
    if (f === 'spec') {
      return { head: q ? 'Specialities' : 'All specialities', items: this.specNames().filter((s) => !q || norm(s).includes(norm(q))).map((s) => { const n = docs.filter((d) => d.specs.includes(s)).length; return { v: s, raw: s, meta: `${n} ${n === 1 ? 'specialist' : 'specialists'}` }; }) };
    }
    return { head: q ? 'Countries' : 'Countries with specialists', items: this.countryNames().filter((c) => !q || norm(c).includes(norm(q))).map((c) => { const n = docs.filter((d) => d.country === c).length; return { v: c, raw: c, meta: `${n} ${n === 1 ? 'specialist' : 'specialists'}` }; }) };
  });

  openField(f: FieldKey) {
    if (f === 'cond' && !this.hasExpertise()) return;
    this.openSg.set(f);
    this.activeIdx.set(-1);
  }
  closeLater(f: FieldKey) {
    setTimeout(() => this.openSg() === f && this.openSg.set(null), 120);
  }
  onInput(f: FieldKey, e: Event) {
    this.q.update((q) => ({ ...q, [f]: (e.target as HTMLInputElement).value.trim() }));
    this.page.set(1);
    this.openSg.set(f);
    this.activeIdx.set(-1);
  }
  onKey(f: FieldKey, e: KeyboardEvent) {
    const n = this.sg().items.length;
    if (e.key === 'ArrowDown' && n) { e.preventDefault(); this.activeIdx.set((this.activeIdx() + 1) % n); }
    else if (e.key === 'ArrowUp' && n) { e.preventDefault(); this.activeIdx.set((this.activeIdx() - 1 + n) % n); }
    else if (e.key === 'Enter' && this.activeIdx() >= 0 && this.openSg() === f) { e.preventDefault(); this.pick(f, this.sg().items[this.activeIdx()].raw); }
    else if (e.key === 'Escape') this.openSg.set(null);
  }
  pick(f: FieldKey, value: string, e?: Event) {
    e?.preventDefault();
    this.q.update((q) => ({ ...q, [f]: value }));
    (document.getElementById('f-' + f) as HTMLInputElement | null)?.setAttribute('value', value);
    const el = document.getElementById('f-' + f) as HTMLInputElement | null;
    if (el) el.value = value;
    this.page.set(1);
    this.openSg.set(null);
  }
  pickCond(term: string) {
    this.q.update((q) => ({ ...q, cond: term }));
    const el = document.getElementById('f-cond') as HTMLInputElement | null;
    if (el) el.value = term;
    this.page.set(1);
    this.scrollToResults();
  }
  pickPopular(spec: string) {
    this.q.update((q) => ({ ...q, spec }));
    const el = document.getElementById('f-spec') as HTMLInputElement | null;
    if (el) el.value = spec;
    this.page.set(1);
    this.scrollToResults();
  }
  onSearch(e: Event) {
    e.preventDefault();
    this.openSg.set(null);
    this.page.set(1);
    this.scrollToResults();
  }
  private scrollToResults() {
    setTimeout(() => {
      const el = document.getElementById('directory');
      if (!el) return;
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 120, behavior: reduce ? 'auto' : 'smooth' });
      document.getElementById('resHead')?.focus({ preventScroll: true });
    }, 50);
  }

  // ───────── Filters ─────────
  toggleFacet(kind: Facet, v: string) {
    this.sel(kind).update((a) => (a.includes(v) ? a.filter((x) => x !== v) : [...a, v]));
    this.page.set(1);
  }
  setExp(v: number) { this.exp.set(v); this.page.set(1); }
  toggleAll(k: string) { this.showAll.update((m) => ({ ...m, [k]: !m[k] })); }
  onSort(e: Event) { this.sort.set((e.target as HTMLSelectElement).value as 'rec' | 'exp' | 'name'); this.page.set(1); }
  goPage(p: number) { this.page.set(Math.max(1, Math.min(this.pages(), p))); this.scrollToResults(); }

  removeChip(c: Chip) {
    if (c.k.startsWith('q.')) {
      const f = c.k.slice(2) as FieldKey;
      this.q.update((q) => ({ ...q, [f]: '' }));
      const el = document.getElementById('f-' + f) as HTMLInputElement | null;
      if (el) el.value = '';
    } else if (c.k === 'exp') this.exp.set(0);
    else this.sel(c.k as Facet).update((a) => a.filter((x) => x !== c.v));
    this.page.set(1);
  }
  clearAll() {
    this.q.set({ name: '', spec: '', cond: '', country: '' });
    ['name', 'spec', 'cond', 'country'].forEach((f) => { const el = document.getElementById('f-' + f) as HTMLInputElement | null; if (el) el.value = ''; });
    FACETS.forEach((k) => this.sel(k).set([])); this.exp.set(0); this.onlyShort.set(false); this.page.set(1);
  }

  // ───────── Shortlist (kept on this device only) ─────────
  private loadShort(): number[] {
    try { return (JSON.parse(localStorage.getItem(SHORT_KEY) || '[]') as unknown[]).filter((x): x is number => typeof x === 'number'); } catch { return []; }
  }
  isSaved(d: Doc) { return this.short().includes(d.pk); }
  toggleSave(d: Doc) {
    const on = !this.isSaved(d);
    this.short.update((a) => (on ? [...a, d.pk] : a.filter((x) => x !== d.pk)));
    try { localStorage.setItem(SHORT_KEY, JSON.stringify(this.short())); } catch { /* storage unavailable: kept for this visit */ }
    this.say(on ? 'Added to your shortlist' : 'Removed from your shortlist');
  }
  toggleOnlyShort() {
    this.onlyShort.update((v) => !v);
    this.page.set(1);
    if (this.onlyShort() && !this.short().length) this.say('Your shortlist is empty. Add a specialist first.');
  }
  private say(m: string) {
    this.toastText.set(m);
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastText.set(''), 3200);
  }

  /** Hands over to the existing booking journey, unchanged. */
  request(d: Doc) {
    this.router.navigate(['/booking'], { queryParams: { doctorId: d.pk } });
  }
}
