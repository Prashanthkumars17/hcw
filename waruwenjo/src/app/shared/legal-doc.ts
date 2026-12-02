/**
 * Behaviour shared by the long legal reading pages (privacy, terms, disclaimer, refunds):
 * smooth in-page jumps, the "On this page" scroll-spy, the reading-progress bar, copy buttons
 * for the contact details and a stepper through the "to confirm" draft markers.
 * Returns a cleanup function.
 */
export function initLegalDoc(host: HTMLElement): () => void {
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const $ = <T extends HTMLElement>(s: string) => host.querySelector<T>(s);
  const $$ = <T extends HTMLElement>(s: string) => Array.from(host.querySelectorAll<T>(s));

  const policy = $('#policy');
  const secs = $$('#policy .pp-sec');
  const markers = [...$$('.pp-hero .tc'), ...$$('#policy .tc'), ...$$('#policy .tcb')];
  const tcCount = $('#tcCount');
  if (tcCount) tcCount.textContent = String(markers.length);

  // Copy actions under the contact block (the details themselves stay selectable text).
  const contact = $('#s13 .contact') ?? $('#s21 .contact') ?? $('#s11 .contact');
  const toast = $('#toast');
  let toastTimer = 0;
  const say = (message: string) => {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('show');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('show'), 3000);
  };
  if (contact && !contact.nextElementSibling?.classList.contains('cp')) {
    const cp = document.createElement('div');
    cp.className = 'cp';
    cp.innerHTML =
      '<button type="button" data-copy="contact@waruwenjo.com"><span class="ms" aria-hidden="true">content_copy</span>Copy email</button>' +
      '<button type="button" data-copy="+91 7349251395"><span class="ms" aria-hidden="true">content_copy</span>Copy phone</button>';
    contact.after(cp);
  }

  const scrollMargin = (el: HTMLElement) => parseFloat(getComputedStyle(el).scrollMarginTop) || 24;
  const go = (id: string) => {
    const t = document.getElementById(id);
    if (!t) return false;
    window.scrollTo({
      top: t.getBoundingClientRect().top + window.scrollY - scrollMargin(t),
      behavior: reduce ? 'auto' : 'smooth',
    });
    return true;
  };

  let nextIndex = -1;
  const onClick = (e: Event) => {
    const target = e.target as HTMLElement;
    const copy = target.closest<HTMLElement>('[data-copy]');
    if (copy) {
      const value = copy.getAttribute('data-copy') ?? '';
      navigator.clipboard?.writeText(value).then(
        () => say('Copied: ' + value),
        () => say('Select the text and press Ctrl+C or Cmd+C.'),
      ) ?? say('Select the text and press Ctrl+C or Cmd+C.');
      return;
    }
    const next = target.closest('#nextTc');
    if (next && markers.length) {
      nextIndex = (nextIndex + 1) % markers.length;
      const m = markers[nextIndex];
      window.scrollTo({ top: m.getBoundingClientRect().top + window.scrollY - 140, behavior: reduce ? 'auto' : 'smooth' });
      m.classList.remove('tc-flash');
      void m.offsetWidth;
      m.classList.add('tc-flash');
      const sub = $('#nextTcSub');
      if (sub) sub.textContent = `Item ${nextIndex + 1} of ${markers.length}`;
      return;
    }
    const a = target.closest<HTMLAnchorElement>('a[href^="#"]');
    if (a) {
      const id = a.getAttribute('href')!.slice(1);
      if (id && document.getElementById(id)) {
        e.preventDefault();
        const details = $<HTMLDetailsElement>('#tocm');
        if (details?.open) details.open = false;
        go(id);
        if (id === 'policy') document.getElementById('policy')?.focus({ preventScroll: true });
      }
    }
  };
  host.addEventListener('click', onClick);

  const links = $$<HTMLAnchorElement>('.toc-d a, .toc-m a');
  let cur = '';
  let ticking = false;
  const update = () => {
    ticking = false;
    if (!secs.length) return;
    let id = secs[0].id;
    for (const s of secs) if (s.getBoundingClientRect().top <= scrollMargin(s) + 90) id = s.id;
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) id = secs[secs.length - 1].id;
    if (id !== cur) {
      cur = id;
      for (const a of links) {
        if (a.dataset['id'] === id) a.setAttribute('aria-current', 'true');
        else a.removeAttribute('aria-current');
      }
      const s = document.getElementById(id);
      const label = $('#tocCur');
      if (s && label) label.textContent = `${s.getAttribute('data-n')}. ${s.getAttribute('data-toc')}`;
      const act = $('.toc-d a[aria-current="true"]');
      const box = $('.toc-d');
      if (act && box && box.scrollHeight > box.clientHeight) {
        const r = act.getBoundingClientRect();
        const b = box.getBoundingClientRect();
        if (r.top < b.top || r.bottom > b.bottom) act.scrollIntoView({ block: 'nearest' });
      }
    }
    const prog = $('#prog');
    if (prog && policy) {
      const top = policy.getBoundingClientRect().top + window.scrollY;
      const span = Math.max(1, policy.offsetHeight - window.innerHeight * 0.6);
      prog.style.width = Math.min(100, Math.max(0, ((window.scrollY - top + 120) / span) * 100)) + '%';
    }
  };
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(update);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  update();

  return () => {
    host.removeEventListener('click', onClick);
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onScroll);
    window.clearTimeout(toastTimer);
  };
}
