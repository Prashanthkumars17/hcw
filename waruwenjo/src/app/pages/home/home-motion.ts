/* Motion for the Home design: the doctors marquee, the "How it works" journey and its scenes,
   the specialities video and the consultation-room preview. Ported from the approved design's
   behaviour; all of it is switched off under prefers-reduced-motion and pauses off screen. */

export const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const pvFor = (w: number): number => (w >= 1360 ? 5 : w >= 1100 ? 4 : w >= 720 ? 3 : 8);

interface Tween { from: number; to: number; t0: number; dur: number }

/**
 * Continuous marquee. The track holds three identical copies of the n doctors; the position is a
 * float in px that drifts left, and when it passes one copy-width it is wrapped (visually identical).
 * Below 720px the track scrolls natively instead (touch swipe) with the same drift.
 */
export class Marquee {
  paused = false;
  private m = { pos: 0, v: 0, tween: null as Tween | null, last: 0, sz: 0, needInit: true, lastK: -1, userUntil: 0, lastSet: 0 };
  private auto = { inView: false, hover: false, focus: false, drag: false, hidden: typeof document !== 'undefined' && document.hidden };
  private g = { acc: 0, locked: false, lockAt: 0, lastH: 0, drag: null as null | { x: number; y: number; moved: boolean; id: number }, suppress: false };
  private raf = 0;
  private quietTimer = 0;
  private io?: IntersectionObserver;
  private track: HTMLElement | null;
  private stage: HTMLElement;
  private readonly cleanups: (() => void)[] = [];
  private readonly reduced = prefersReducedMotion();

  constructor(
    private readonly view: HTMLElement,
    private readonly n: number,
    private readonly onIndex: (k: number) => void,
  ) {
    this.track = view.querySelector<HTMLElement>('.dv-track');
    this.stage = view.closest<HTMLElement>('.dv-stage') ?? view;
    const on = <K extends keyof HTMLElementEventMap>(el: EventTarget, type: string, fn: EventListener, opts?: AddEventListenerOptions | boolean) => {
      el.addEventListener(type, fn, opts);
      this.cleanups.push(() => el.removeEventListener(type, fn, opts as EventListenerOptions));
    };
    const g = this.g;
    on(view, 'wheel', ((e: WheelEvent) => this.onWheel(e)) as EventListener, { passive: false });
    on(view, 'pointerdown', ((e: PointerEvent) => {
      this.auto.drag = true;
      if (!this.carousel() || (e.pointerType === 'mouse' && e.button !== 0)) return;
      g.drag = { x: e.clientX, y: e.clientY, moved: false, id: e.pointerId };
    }) as EventListener);
    on(view, 'dragstart', ((e: Event) => e.preventDefault()) as EventListener);
    on(view, 'click', ((e: Event) => { if (g.suppress) { e.preventDefault(); e.stopPropagation(); } }) as EventListener, true);
    on(document, 'pointermove', ((e: PointerEvent) => {
      const d = g.drag;
      if (!d || e.pointerId !== d.id) return;
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (!d.moved && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
        d.moved = true; view.style.userSelect = 'none'; view.style.cursor = 'grabbing';
      }
    }) as EventListener);
    const up = ((e: PointerEvent) => {
      this.auto.drag = false;
      const d = g.drag;
      if (!d || e.pointerId !== d.id) return;
      g.drag = null; view.style.userSelect = ''; view.style.cursor = '';
      if (d.moved) {
        const dx = e.clientX - d.x;
        if (e.type === 'pointerup' && Math.abs(dx) >= 50) this.step(dx < 0 ? 1 : -1);
        g.suppress = true;
        setTimeout(() => (g.suppress = false), 60);
      }
    }) as EventListener;
    on(document, 'pointerup', up);
    on(document, 'pointercancel', up);
    on(this.stage, 'pointerenter', ((e: PointerEvent) => { if (e.pointerType === 'mouse') this.auto.hover = true; }) as EventListener);
    on(this.stage, 'pointerleave', ((e: PointerEvent) => { if (e.pointerType === 'mouse') this.auto.hover = false; }) as EventListener);
    on(this.stage, 'focusin', ((e: FocusEvent) => {
      this.auto.focus = true;
      const card = (e.target as HTMLElement | null)?.closest?.('.dr') as HTMLElement | null;
      if (card && !this.mobile() && this.m.sz) {
        const r = card.getBoundingClientRect(), vr = view.getBoundingClientRect();
        if (r.left < vr.left || r.right > vr.right - 6) {
          const idx = Array.from(view.querySelectorAll('.dr')).indexOf(card);
          this.m.tween = { from: this.m.pos, to: idx * this.m.sz, t0: performance.now(), dur: this.reduced ? 0 : 400 };
        }
      }
    }) as EventListener);
    on(this.stage, 'focusout', (() => (this.auto.focus = false)) as EventListener);
    on(document, 'visibilitychange', (() => (this.auto.hidden = document.hidden)) as EventListener);
    on(view, 'scroll', (() => {
      if (this.mobile() && Math.abs(view.scrollLeft - this.m.lastSet) > 2.5) this.m.userUntil = performance.now() + 250;
      else if (!this.mobile() && view.scrollLeft !== 0) view.scrollLeft = 0; // focus must never scroll the clipped view
    }) as EventListener, { passive: true });
    if ('IntersectionObserver' in window) {
      this.io = new IntersectionObserver((en) => (this.auto.inView = en[0].isIntersecting), { threshold: 0.35 });
      this.io.observe(this.stage);
    } else this.auto.inView = true;
    this.raf = requestAnimationFrame((ts) => this.frame(ts));
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.quietTimer);
    this.io?.disconnect();
    this.cleanups.forEach((fn) => fn());
    this.view.style.userSelect = '';
    this.view.style.cursor = '';
  }

  private mobile(): boolean { return pvFor(window.innerWidth) >= 8; }
  private carousel(): boolean { return !this.mobile(); }
  private measure(): number {
    const c = this.view.querySelectorAll<HTMLElement>('.dr');
    return c.length > 1 ? c[1].offsetLeft - c[0].offsetLeft : 0;
  }
  resize() { this.m.needInit = true; this.m.tween = null; }

  private onWheel(e: WheelEvent) {
    if (!this.carousel() || e.ctrlKey) return;
    const g = this.g;
    let dx = e.deltaX, dy = e.deltaY;
    const mult = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 800 : 1;
    dx *= mult; dy *= mult;
    if (e.shiftKey && dx === 0) { dx = dy; dy = 0; }
    const now = performance.now();
    const horizontal = Math.abs(dx) > Math.abs(dy);
    if (!horizontal) { if (now - g.lastH < 350) { e.preventDefault(); g.lastH = now; } return; }
    e.preventDefault();
    g.lastH = now;
    if (g.locked && now - g.lockAt > 900) { g.locked = false; g.acc = 0; }
    clearTimeout(this.quietTimer);
    this.quietTimer = window.setTimeout(() => { g.locked = false; g.acc = 0; }, 160);
    if (g.locked) return;
    g.acc += dx;
    if (Math.abs(g.acc) >= 40) { this.step(g.acc > 0 ? 1 : -1); g.acc = 0; g.locked = true; g.lockAt = now; }
  }

  private frame(ts: number) {
    this.raf = requestAnimationFrame((t) => this.frame(t));
    const m = this.m, v = this.view, a = this.auto, n = this.n;
    const sz = this.measure();
    if (!sz) return;
    const mobile = this.mobile(), C = n * sz;
    const dt = m.last ? Math.min(0.05, (ts - m.last) / 1000) : 0;
    m.last = ts;
    if (m.needInit || Math.abs(sz - m.sz) > 0.5) {
      const frac = m.sz ? (m.pos - n * m.sz) / m.sz : 0;
      m.sz = sz; m.pos = n * sz + frac * sz; m.needInit = false;
      if (mobile) { v.scrollLeft = m.pos; m.lastSet = m.pos; }
    }
    const userBusy = a.drag || ts < m.userUntil;
    const run = !this.reduced && !this.paused && a.inView && !a.hover && !a.focus && !a.drag && !a.hidden && !m.tween && !userBusy;
    const target = run ? 50 : 0;
    m.v += (target - m.v) * (1 - Math.exp(-dt / 0.28));
    if (target === 0 && m.v < 0.05) m.v = 0;
    if (mobile) {
      if (userBusy) { m.pos = v.scrollLeft; m.v = 0; return; }
      m.pos += m.v * dt;
    } else if (m.tween) {
      const tw = m.tween, t = tw.dur ? Math.min(1, (ts - tw.t0) / tw.dur) : 1;
      m.pos = tw.from + (tw.to - tw.from) * (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
      if (t >= 1) m.tween = null;
    } else m.pos += m.v * dt;
    while (m.pos >= 2 * C) { m.pos -= C; if (m.tween) { m.tween.from -= C; m.tween.to -= C; } }
    while (m.pos < C) { m.pos += C; if (m.tween) { m.tween.from += C; m.tween.to += C; } }
    if (mobile) { v.scrollLeft = m.pos; m.lastSet = m.pos; }
    else if (this.track) this.track.style.transform = 'translate3d(' + (-m.pos).toFixed(2) + 'px,0,0)';
    const kk = ((Math.round(m.pos / sz) % n) + n) % n;
    if (kk !== m.lastK) { m.lastK = kk; this.onIndex(kk); }
  }

  step(dir: number) {
    const m = this.m;
    if (!m.sz || this.mobile()) return;
    const idx = (m.tween ? m.tween.to : m.pos) / m.sz;
    m.tween = { from: m.pos, to: (Math.round(idx) + dir) * m.sz, t0: performance.now(), dur: this.reduced ? 0 : 600 };
  }

  goTo(j: number) {
    const m = this.m;
    if (!m.sz || this.mobile()) return;
    const idx = (m.tween ? m.tween.to : m.pos) / m.sz;
    const t = j + this.n * Math.round((idx - j) / this.n);
    m.tween = { from: m.pos, to: t * m.sz, t0: performance.now(), dur: this.reduced ? 0 : 600 };
  }
}

/** Specialities background video: plays while on screen, paused off screen, still frame under reduced motion. */
export function setupFamily(root: HTMLElement): () => void {
  const vid = root.querySelector<HTMLVideoElement>('.sp-video');
  const sec = root.querySelector<HTMLElement>('#specialities');
  if (!vid || !sec) return () => undefined;
  vid.muted = true; // Angular does not turn the muted attribute into the property, and browsers block unmuted autoplay
  if (prefersReducedMotion()) {
    vid.removeAttribute('autoplay'); vid.pause();
    const still = () => { try { vid.currentTime = 13; } catch { /* ignore */ } };
    if (vid.readyState >= 1) still(); else vid.addEventListener('loadedmetadata', still, { once: true });
    return () => undefined;
  }
  if (!('IntersectionObserver' in window)) return () => undefined;
  const io = new IntersectionObserver((en) => {
    if (en[0].isIntersecting) { const pr = vid.play(); pr?.catch(() => undefined); } else vid.pause();
  }, { threshold: 0, rootMargin: '300px 0px' }); // the 4 MB video is fetched only when this section is about to scroll into view
  io.observe(sec);
  return () => io.disconnect();
}

/** Consultation room: its restrained motion runs only while the section is on screen. */
export function setupRoom(root: HTMLElement): () => void {
  const sec = root.querySelector<HTMLElement>('#room');
  if (!sec || prefersReducedMotion() || !('IntersectionObserver' in window)) return () => undefined;
  const io = new IntersectionObserver((en) => sec.classList.toggle('live', en[0].isIntersecting), { threshold: 0.1 });
  io.observe(sec);
  return () => io.disconnect();
}

/** How it works: reveals stages, lights the spine with scroll progress, and plays one scene at a time. */
export function setupJourney(root: HTMLElement): () => void {
  const sec = root.querySelector<HTMLElement>('.hw');
  const flow = root.querySelector<HTMLElement>('#hw-flow');
  if (!sec || !flow) return () => undefined;
  const stages = Array.from(flow.querySelectorAll<HTMLElement>('.hw-stage'));
  sec.classList.add('hw-js');
  let io: IntersectionObserver | null = null;
  if ('IntersectionObserver' in window) {
    io = new IntersectionObserver((entries) => entries.forEach((en) => {
      if (en.isIntersecting) { en.target.classList.add('is-in'); io?.unobserve(en.target); }
    }), { threshold: 0.2, rootMargin: '0px 0px -8% 0px' });
    stages.forEach((st) => io?.observe(st));
  } else stages.forEach((st) => st.classList.add('is-in'));
  type Scene = HTMLElement & { _t?: number };
  const scenes = stages.map((st) => st.querySelector<Scene>('.hw-scene'));
  const reduced = prefersReducedMotion();
  let active = -1, enterT = 0, raf = 0;
  const leave = (sc: Scene | null) => {
    if (!sc || !sc.classList.contains('on')) return;
    sc.classList.remove('on'); sc.classList.add('out');
    clearTimeout(sc._t);
    sc._t = window.setTimeout(() => sc.classList.remove('out', 'play'), 480);
  };
  const show = (sc: Scene | null) => {
    if (!sc) return;
    clearTimeout(sc._t);
    sc.classList.remove('out');
    if (!reduced && !sc.classList.contains('play')) { void sc.getBoundingClientRect(); sc.classList.add('play'); }
    void sc.getBoundingClientRect();
    sc.classList.add('on');
  };
  const pickActive = () => {
    const vh = window.innerHeight, mid = vh * 0.5, b0 = vh * 0.35, b1 = vh * 0.65;
    let cand = -1, cd = Infinity;
    const dist = stages.map((st, i) => {
      const r = st.getBoundingClientRect();
      const d = r.top < b1 && r.bottom > b0 ? Math.abs((r.top + r.bottom) / 2 - mid) : Infinity;
      if (d < cd) { cd = d; cand = i; }
      return d;
    });
    let next = active;
    if (active === -1 || dist[active] === Infinity) next = cand;
    else if (cand !== -1 && cand !== active && dist[cand] < dist[active] - 60) next = cand;
    if (next !== active) {
      clearTimeout(enterT);
      const leaving = scenes.some((sc, i) => i !== next && sc && sc.classList.contains('on'));
      scenes.forEach((sc, i) => { if (i !== next) leave(sc); });
      active = next;
      if (next >= 0) {
        if (leaving) enterT = window.setTimeout(() => show(scenes[next]), 200);
        else show(scenes[next]);
      }
    }
  };
  const update = () => {
    raf = 0;
    const vh = window.innerHeight, line = vh * 0.62, r = flow.getBoundingClientRect();
    const p = Math.max(0, Math.min(1, (line - r.top - 30) / Math.max(1, r.height - 60)));
    flow.style.setProperty('--p', p.toFixed(4));
    pickActive();
    stages.forEach((st) => {
      const n = st.querySelector('.hw-node')?.getBoundingClientRect();
      if (n) st.classList.toggle('hw-on', n.top + n.height / 2 < line);
    });
  };
  const onVis = () => scenes.forEach((sc) => sc?.classList.toggle('paused', document.hidden));
  const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  update();
  return () => {
    io?.disconnect();
    clearTimeout(enterT);
    cancelAnimationFrame(raf);
    document.removeEventListener('visibilitychange', onVis);
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onScroll);
  };
}
