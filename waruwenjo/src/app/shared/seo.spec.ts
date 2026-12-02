import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, TitleStrategy } from '@angular/router';
import { Component } from '@angular/core';
import { pathOf, SITE_URL, SeoService, SeoTitleStrategy, seoFor } from './seo';

@Component({ template: '' })
class Blank {}

const INDEXED = ['/', '/doctors', '/about', '/resources', '/faqs', '/contact'];
const PRIVATE = [
  '/booking',
  '/booking/details',
  '/booking/login',
  '/booking/register',
  '/booking/payment',
  '/booking/confirmation',
  '/privacy-policy',
  '/terms',
  '/medical-disclaimer',
  '/refund-policy',
  '/doctors/12',
];

describe('seoFor', () => {
  it('has tags for every public and private route', () => {
    for (const p of [...INDEXED, ...PRIVATE]) expect(seoFor(p)).withContext(p).not.toBeNull();
  });

  it('indexes only the intended public pages', () => {
    for (const p of INDEXED) expect(seoFor(p)!.index).withContext(p).toBeTrue();
    for (const p of PRIVATE) expect(seoFor(p)!.index).withContext(p).toBeFalse();
  });

  it('gives every page a title of 65 characters or fewer and a description of 30 to 160 characters', () => {
    for (const p of [...INDEXED, ...PRIVATE]) {
      const s = seoFor(p)!;
      expect(s.title.length).withContext(p + ' title').toBeLessThanOrEqual(65);
      expect(s.description.length).withContext(p + ' description').toBeLessThanOrEqual(160);
      expect(s.description.length).withContext(p + ' description').toBeGreaterThanOrEqual(30);
    }
  });

  it('never repeats a title or description across the indexed pages', () => {
    const titles = INDEXED.map((p) => seoFor(p)!.title);
    const descriptions = INDEXED.map((p) => seoFor(p)!.description);
    expect(new Set(titles).size).toBe(titles.length);
    expect(new Set(descriptions).size).toBe(descriptions.length);
  });

  it('leaves unknown paths and resource articles to their own handling', () => {
    expect(seoFor('/nothing-here')).toBeNull();
    expect(seoFor('/resources/knee')).toBeNull();
  });
});

describe('pathOf', () => {
  it('drops query, fragment and trailing slash', () => {
    expect(pathOf('/doctors?x=1#top')).toBe('/doctors');
    expect(pathOf('/about/')).toBe('/about');
    expect(pathOf('/')).toBe('/');
    expect(pathOf('/#latest')).toBe('/');
  });
});

describe('SeoService', () => {
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: TitleStrategy, useClass: SeoTitleStrategy },
        provideRouter([
          { path: '', component: Blank },
          // A short route title, as the real routes have: the SEO table must win over it.
          { path: 'about', title: 'About Us | WaruWenJo', component: Blank },
          { path: 'booking/payment', component: Blank },
        ]),
      ],
    });
    TestBed.inject(SeoService).init();
    router = TestBed.inject(Router);
  });

  const content = (sel: string) => document.head.querySelector(sel)?.getAttribute('content');

  it('writes title, description, robots, canonical and share tags for an indexed page', async () => {
    await router.navigateByUrl('/about');
    const s = seoFor('/about')!;
    expect(document.title).toBe(s.title);
    expect(content('meta[name="description"]')).toBe(s.description);
    expect(content('meta[name="robots"]')).toBe('index, follow');
    expect(content('meta[property="og:title"]')).toBe(s.title);
    expect(content('meta[property="og:url"]')).toBe(SITE_URL + '/about');
    expect(document.head.querySelectorAll('link[rel="canonical"]').length).toBe(1);
    expect((document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement).href).toBe(SITE_URL + '/about');
  });

  it('uses the SEO title, not the short title written on the route', async () => {
    await router.navigateByUrl('/about');
    expect(document.title).toBe(seoFor('/about')!.title);
  });

  it('marks a booking page noindex and removes its canonical link', async () => {
    await router.navigateByUrl('/about');
    await router.navigateByUrl('/booking/payment');
    expect(content('meta[name="robots"]')).toBe('noindex, nofollow');
    expect(document.head.querySelector('link[rel="canonical"]')).toBeNull();
  });

  it('adds Organization data on the home page only', async () => {
    await router.navigateByUrl('/');
    const ld = document.head.querySelector('script[data-wj-ld]');
    expect(ld).not.toBeNull();
    expect(JSON.parse(ld!.textContent!)['@type']).toBe('Organization');
    await router.navigateByUrl('/about');
    expect(document.head.querySelector('script[data-wj-ld]')).toBeNull();
  });
});
