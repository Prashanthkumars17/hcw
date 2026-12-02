import { Component, DOCUMENT, inject, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { SiteFooter } from './shared/site-footer/site-footer';
import { installAvifFallback } from './shared/avif-fallback';
import { SeoService } from './shared/seo';
import { SiteHeader } from './shared/site-header/site-header';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, SiteHeader, SiteFooter],
  templateUrl: './app.html',
  styleUrl: './app.scss'
})
export class App {
  protected readonly title = signal('waruwenjo');

  constructor() {
    installAvifFallback(inject(DOCUMENT));
    inject(SeoService).init();
  }
}
