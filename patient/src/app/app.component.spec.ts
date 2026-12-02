import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { provideIonicAngular } from '@ionic/angular/standalone';
import { provideTranslateService } from '@ngx-translate/core';

import { AppComponent } from './app.component';
import { StorageService } from './core/services/storage.service';

describe('AppComponent', () => {


  beforeEach(async () => {

    await TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideIonicAngular(),
        provideServiceWorker('ngsw-worker.js', { enabled: false }),
        provideTranslateService(),
        // In-memory stand-in so the test does not touch real browser storage.
        { provide: StorageService, useValue: { get: async () => null, set: async () => undefined, remove: async () => undefined } },
      ],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  // TODO(ROU-10799): Fix the flaky test.
  xit('should have menu labels', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const app = fixture.nativeElement;
    const menuItems = app.querySelectorAll('ion-label');
    expect(menuItems.length).toEqual(12);
    expect(menuItems[0].textContent).toContain('Inbox');
    expect(menuItems[1].textContent).toContain('Outbox');
  });

  // Replaces 'should have urls', which checked a starter-template menu (/folder/inbox) that this app does not have.
  // It checks only that these parts are on the page, not how they behave.
  it('should render the app shell', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const app: HTMLElement = fixture.nativeElement;
    for (const part of ['ion-router-outlet', 'app-offline-indicator', 'app-incoming-call', 'app-maintenance-overlay']) {
      expect(app.querySelector(part)).withContext(part).not.toBeNull();
    }
  });

});
