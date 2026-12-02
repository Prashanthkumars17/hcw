import { Component, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter, map } from 'rxjs';
import { environment } from '../../../environments/environment';

interface NavItem {
  label: string;
  link: string;
  /** Path prefixes (besides `link`) that keep this item highlighted. */
  also?: string[];
}

@Component({
  selector: 'app-site-header',
  imports: [RouterLink],
  templateUrl: './site-header.html',
  styleUrl: './site-header.scss',
})
export class SiteHeader {
  private readonly router = inject(Router);

  readonly navItems: NavItem[] = [
    { label: 'Home', link: '/' },
    { label: 'Doctors', link: '/doctors', also: ['/booking'] },
    { label: 'About Us', link: '/about' },
    { label: 'Resources', link: '/resources' },
    { label: 'FAQs', link: '/faqs' },
  ];

  readonly menuOpen = signal(false);

  private readonly path = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects.split(/[?#]/)[0]),
    ),
    { initialValue: this.router.url.split(/[?#]/)[0] },
  );

  isActive(item: NavItem): boolean {
    const path = this.path();
    if (item.link === '/') {
      return path === '/';
    }
    return [item.link, ...(item.also ?? [])].some((p) => path === p || path.startsWith(p + '/'));
  }

  toggleMenu() {
    this.menuOpen.update((open) => !open);
  }

  closeMenu() {
    this.menuOpen.set(false);
  }

  /** Language and country options are display-only for now, as in the existing header. */
  noop(event: Event) {
    event.preventDefault();
  }

  navigateToPatientLogin(event?: Event) {
    event?.preventDefault();
    window.location.href = `${environment.patientAppUrl}/login`;
  }

  navigateToPatientRegister(event?: Event) {
    event?.preventDefault();
    window.location.href = `${environment.patientAppUrl}/register`;
  }
}
