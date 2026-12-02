import { ApplicationConfig, APP_INITIALIZER, provideBrowserGlobalErrorListeners, provideZoneChangeDetection } from '@angular/core';
import { provideRouter, TitleStrategy, withInMemoryScrolling } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';

import { routes } from './app.routes';
import { authInterceptor } from './core/interceptors/auth.interceptor';
import { AuthService } from './core/services/auth.service';
import { SeoTitleStrategy } from './shared/seo';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZoneChangeDetection({ eventCoalescing: true }),
    // Fragment links (for example /about#role) scroll to their section, and a new page starts at the top.
    provideRouter(routes, withInMemoryScrolling({ anchorScrolling: 'enabled', scrollPositionRestoration: 'enabled' })),
    // Page titles come from the SEO table (shared/seo.ts) rather than from each route.
    { provide: TitleStrategy, useClass: SeoTitleStrategy },
    // Attaches the patient's bearer token to backend API calls and refreshes it
    // once when it expires. Registered here because this is the single HTTP client
    // the application bootstraps with; the interceptor itself only ever touches
    // requests whose origin matches `environment.apiBaseUrl`, so unrelated
    // external requests are passed through untouched.
    provideHttpClient(withInterceptors([authInterceptor])),
    // Confirms a session restored from sessionStorage against the backend before
    // the first paint, so a patient who reloads the payment page is recognised
    // instead of being sent back to sign in again.
    {
      provide: APP_INITIALIZER,
      multi: true,
      useFactory: (auth: AuthService) => () => auth.restoreSession(),
      deps: [AuthService],
    },
  ]
};
