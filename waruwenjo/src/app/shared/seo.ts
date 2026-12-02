import { DOCUMENT, inject, Injectable } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { NavigationEnd, Router, RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { filter } from 'rxjs';

export const SITE_NAME = 'WaruWenJo';

/**
 * Public address used for canonical links and share URLs. It is the site address already used by the
 * backend e-mail settings (EMAIL_WEBSITE_URL). Confirm it is the live domain, and keep it in step with
 * public/robots.txt and public/sitemap.xml.
 */
export const SITE_URL = 'https://www.waruwenjo.com';
export const SHARE_IMAGE = '/images/brand/waruwenjo-mark.png';

export interface PageSeo {
  /** Browser tab and search-result title. Aim for 60 characters or fewer, unique per page. */
  title: string;
  /** Search-result snippet. Aim for 70 to 160 characters, unique per page. */
  description: string;
  /** false keeps the page out of search results (flow pages, drafts, individual profiles). */
  index: boolean;
}

const page = (title: string, description: string, index = true): PageSeo => ({ title, description, index });

/** One entry per route. The h1 of each page is in its own template (exactly one per page). */
const PAGES: Record<string, PageSeo> = {
  '/': page(
    `Online Medical Second Opinion from Specialists | ${SITE_NAME}`,
    'Get a medical second opinion online. Book a secure video or audio consultation with a specialist, share your reports and get a written consultation report.',
  ),
  '/doctors': page(
    `Find a Specialist for a Second Opinion | ${SITE_NAME}`,
    'Explore independent specialists. Search and filter by speciality, country, gender, experience and language, then request an online consultation.',
  ),
  '/about': page(
    `About ${SITE_NAME} | Second Opinions Without Borders`,
    'WaruWenJo helps patients reach independent specialists for a second medical opinion, so that borders do not stand in the way of care.',
  ),
  '/resources': page(
    `Second Opinion Guides and Resources | ${SITE_NAME}`,
    'Plain-language articles and practical tools to help you read your reports, weigh treatment options and prepare for a specialist consultation.',
  ),
  '/faqs': page(
    `Second Medical Opinion FAQs | ${SITE_NAME}`,
    'Short, plain answers about second medical opinions, your documents, the doctors and your privacy.',
  ),
  '/contact': page(
    `Contact ${SITE_NAME} | Second Opinion Support`,
    'Contact WaruWenJo by phone, email or enquiry form, or find our address, with questions about a second medical opinion or an existing request.',
  ),

  // Legal pages are still working drafts pending company approval: keep them out of search until approved.
  // To publish one, change its last argument to true and add it to public/sitemap.xml.
  '/privacy-policy': page(
    `Privacy Policy | ${SITE_NAME}`,
    'How WaruWenJo collects, uses, stores and shares information when you use the Second Medical Opinion service and website.',
    false,
  ),
  '/terms': page(
    `Terms & Conditions | ${SITE_NAME}`,
    'The conditions governing your use of the WaruWenJo Second Medical Opinion service and website.',
    false,
  ),
  '/medical-disclaimer': page(
    `Medical Disclaimer | ${SITE_NAME}`,
    'What a Second Medical Opinion can and cannot do, and what to keep in mind before you rely on one.',
    false,
  ),
  '/refund-policy': page(
    `Refund Policy | ${SITE_NAME}`,
    'How cancellation, rescheduling and refunds work for second opinion requests and separately arranged services.',
    false,
  ),

  // Booking journey: private, personal and step-by-step. Never indexed.
  '/booking': page(`Select Date & Time | ${SITE_NAME}`, 'Choose a date and time for your online consultation.', false),
  '/booking/details': page(`Booking Details | ${SITE_NAME}`, 'Review your consultation details before you continue.', false),
  '/booking/login': page(`Sign In | ${SITE_NAME}`, 'Sign in to continue your consultation request.', false),
  '/booking/register': page(`Create Your Account | ${SITE_NAME}`, 'Create an account to continue your consultation request.', false),
  '/booking/payment': page(`Payment | ${SITE_NAME}`, 'Submit your consultation request.', false),
  '/booking/confirmation': page(`Booking Confirmation | ${SITE_NAME}`, 'Confirmation of your consultation request.', false),
};

/** Individual doctor profiles: the directory page is indexed, single profiles are not. */
const DOCTOR_PROFILE = page(`Specialist Profile | ${SITE_NAME}`, 'Specialist profile and consultation request.', false);

/** Cleans a router URL down to its path: no query, no fragment, no trailing slash. */
export function pathOf(url: string): string {
  const path = url.split(/[?#]/)[0] || '/';
  return path.length > 1 ? path.replace(/\/+$/, '') : '/';
}

/**
 * The tags for a path, or null when the page sets its own (resource articles, which carry the article title).
 * An unknown path gets null too; the router sends those to the home page.
 */
export function seoFor(path: string): PageSeo | null {
  if (PAGES[path]) return PAGES[path];
  if (/^\/doctors\/[^/]+$/.test(path)) return DOCTOR_PROFILE;
  return null;
}

/** Pages whose tags are set by the page itself because they depend on loaded content. */
export const isOwnTags = (path: string) => /^\/resources\/[^/]+$/.test(path);

/** Tags that pages with their own content (resource articles) have set, kept so a later title step cannot lose them. */
const OWN = new Map<string, PageSeo>();

/**
 * Makes the title of every page come from the table above, instead of the short title written on each route
 * (which would otherwise replace it after the page loads). A page with its own tags keeps the title it set.
 * Registered in app.config.ts.
 */
@Injectable({ providedIn: 'root' })
export class SeoTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const path = pathOf(snapshot.url);
    const text = seoFor(path)?.title ?? OWN.get(path)?.title ?? this.buildTitle(snapshot);
    if (text !== undefined) this.title.setTitle(text);
  }
}

@Injectable({ providedIn: 'root' })
export class SeoService {
  private readonly router = inject(Router);
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly doc = inject(DOCUMENT);

  /** Applies the tags for every page the router lands on. Call once, from the app shell. */
  init(): void {
    this.router.events.pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd)).subscribe((e) => {
      const path = pathOf(e.urlAfterRedirects);
      // A page that sets its own tags is created before the navigation ends, so put its tags back
      // in case the route title overwrote them.
      const seo = isOwnTags(path) ? OWN.get(path) : seoFor(path);
      if (seo) this.apply(path, seo);
    });
  }


  /** Sets every tag for one page. Used by the router listener and by pages that load their own content. */
  apply(path: string, seo: PageSeo): void {
    const url = SITE_URL + (path === '/' ? '/' : path);
    if (isOwnTags(path)) OWN.set(path, seo);
    this.title.setTitle(seo.title);
    this.meta.updateTag({ name: 'description', content: seo.description });
    this.meta.updateTag({ name: 'robots', content: seo.index ? 'index, follow' : 'noindex, nofollow' });
    this.meta.updateTag({ property: 'og:type', content: 'website' });
    this.meta.updateTag({ property: 'og:site_name', content: SITE_NAME });
    this.meta.updateTag({ property: 'og:title', content: seo.title });
    this.meta.updateTag({ property: 'og:description', content: seo.description });
    this.meta.updateTag({ property: 'og:url', content: url });
    this.meta.updateTag({ property: 'og:image', content: SITE_URL + SHARE_IMAGE });
    this.meta.updateTag({ name: 'twitter:card', content: 'summary' });
    this.meta.updateTag({ name: 'twitter:title', content: seo.title });
    this.meta.updateTag({ name: 'twitter:description', content: seo.description });
    this.canonical(seo.index ? url : null);
    this.organisation(path === '/');
  }

  /** One canonical link per page, and none on pages kept out of search. */
  private canonical(url: string | null): void {
    const head = this.doc.head;
    let link = head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!url) {
      link?.remove();
      return;
    }
    if (!link) {
      link = this.doc.createElement('link');
      link.rel = 'canonical';
      head.appendChild(link);
    }
    link.href = url;
  }

  /**
   * Organisation facts on the home page only: name, address of the site and logo, all of which already exist.
   * No ratings, reviews, contact numbers or other claims are added.
   */
  private organisation(show: boolean): void {
    const head = this.doc.head;
    const old = head.querySelector('script[data-wj-ld]');
    if (!show) {
      old?.remove();
      return;
    }
    const script = old ?? this.doc.createElement('script');
    script.setAttribute('type', 'application/ld+json');
    script.setAttribute('data-wj-ld', '');
    script.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: SITE_NAME,
      url: SITE_URL + '/',
      logo: SITE_URL + SHARE_IMAGE,
    });
    if (!old) head.appendChild(script);
  }
}
