import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { of } from 'rxjs';

import { BookingConfirmation } from './booking-confirmation';
import { ApiService } from '../../core/services/api.service';

/**
 * The confirmation page shows the requested time in the zone the appointment
 * was chosen in, not in the browser's. Kept apart from booking-confirmation.spec.ts.
 */
describe('BookingConfirmation timezone', () => {
  let fixture: ComponentFixture<BookingConfirmation>;
  let component: BookingConfirmation;

  // 2026-11-09 19:00 UTC: 00:30 on 10 Nov in Kolkata, 20:00 in Zurich, 14:00 in New York.
  const INSTANT = '2026-11-09T19:00:00Z';

  function create(state: Record<string, unknown> | null): void {
    TestBed.configureTestingModule({
      imports: [BookingConfirmation],
      providers: [
        provideHttpClient(),
        { provide: ActivatedRoute, useValue: { queryParamMap: of({ get: () => null }) } },
      ],
    });
    const router = TestBed.inject(Router);
    spyOn(router, 'getCurrentNavigation').and.returnValue(
      state ? ({ extras: { state } } as any) : null,
    );
    spyOn(TestBed.inject(ApiService), 'getRequest').and.returnValue(
      of({ id: 5, status: 'requested', expected_at: INSTANT, refused_reason: null }) as any,
    );
    fixture = TestBed.createComponent(BookingConfirmation);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  const cases: Array<[string, string]> = [
    ['Asia/Kolkata', 'Tue, Nov 10, 12:30 AM'],
    ['Europe/Zurich', 'Mon, Nov 9, 8:00 PM'],
    ['America/New_York', 'Mon, Nov 9, 2:00 PM'],
    ['UTC', 'Mon, Nov 9, 7:00 PM'],
  ];

  for (const [zone, text] of cases) {
    it(`formats the requested time in ${zone}, whatever the browser zone is`, () => {
      create({ id: 5, status: 'requested', timeZone: zone });

      expect(component.timeZone).toBe(zone);
      expect(component.formatExpectedAt(INSTANT)).toBe(text);
      expect(fixture.nativeElement.textContent).toContain(text);
      expect(fixture.nativeElement.querySelector('[data-testid="appointment-timezone"]').textContent.trim()).toBe(zone);
    });
  }

  it('falls back to the browser zone and shows no label when no timezone was passed', () => {
    create({ id: 5, status: 'requested' });

    const browser = new Intl.DateTimeFormat('en-US', {
      weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
    }).format(new Date(INSTANT));
    expect(component.timeZone).toBe('');
    expect(component.formatExpectedAt(INSTANT)).toBe(browser);
    expect(fixture.nativeElement.querySelector('[data-testid="appointment-timezone"]')).toBeNull();
  });

  it('ignores an invalid timezone instead of failing', () => {
    create({ id: 5, status: 'requested', timeZone: 'Not/AZone' });

    expect(component.timeZone).toBe('');
    expect(() => component.formatExpectedAt(INSTANT)).not.toThrow();
  });
});
