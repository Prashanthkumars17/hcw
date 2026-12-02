import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { AuthService } from './auth.service';
import { StorageService } from './storage.service';
import { TranslationService } from './translation.service';
import { environment } from '../../../environments/environment';

const REDEEM_URL = `${environment.apiUrl}/auth/handoff/redeem/`;
const USER_URL = `${environment.apiUrl}/auth/user/`;
const BOOKING_QUERY = 'doctor_id=31&speciality_id=1&reason_id=1&slot_date=2026-10-19&slot_time=11:30:00&slot_duration=30';

/** Let every pending promise continuation run. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('AuthService sign-in hand-off', () => {
  let store: Map<string, string>;
  let httpMock: HttpTestingController;
  let originalUrl: string;

  function createService(search: string): AuthService {
    window.history.replaceState(null, '', `/new-request${search}`);
    return TestBed.inject(AuthService);
  }

  beforeEach(() => {
    originalUrl = window.location.pathname + window.location.search;
    store = new Map<string, string>([
      ['access_token', 'stale-access'],
      ['refresh_token', 'stale-refresh'],
    ]);

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: StorageService,
          useValue: {
            get: async (key: string) => store.get(key) ?? null,
            set: async (key: string, value: string) => void store.set(key, value),
            remove: async (key: string) => void store.delete(key),
          },
        },
        { provide: TranslationService, useValue: { setLanguage: () => undefined, currentLanguage: () => 'en' } },
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    window.history.replaceState(null, '', originalUrl);
  });

  it('replaces a stale stored session with the one the hand-off code returns', async () => {
    const service = createService(`?${BOOKING_QUERY}&handoff=one-time-code`);
    await settle();

    const redeem = httpMock.expectOne(REDEEM_URL);
    expect(redeem.request.method).toBe('POST');
    expect(redeem.request.body).toEqual({ code: 'one-time-code' });
    // The stored (stale) token must not travel with the redemption.
    expect(redeem.request.headers.has('Authorization')).toBeFalse();
    redeem.flush({ access: 'fresh-access', refresh: 'fresh-refresh' });
    await settle();

    expect(store.get('access_token')).toBe('fresh-access');
    expect(store.get('refresh_token')).toBe('fresh-refresh');

    httpMock.expectOne(USER_URL).flush({ id: 58, email: 'extra.patient0@example.com' });
    await service.authReady;

    expect(service.isAuthenticatedValue).toBeTrue();
    expect(service.currentUserValue?.email).toBe('extra.patient0@example.com');
    // The session came from the code alone: the stale session was never validated.
    httpMock.expectNone(USER_URL);
  });

  it('removes the code from the address bar and keeps the booking parameters', async () => {
    createService(`?${BOOKING_QUERY}&handoff=one-time-code`);
    await settle();

    const params = new URLSearchParams(window.location.search);
    expect(params.has('handoff')).toBeFalse();
    const expected: Record<string, string> = {
      doctor_id: '31',
      speciality_id: '1',
      reason_id: '1',
      slot_date: '2026-10-19',
      slot_time: '11:30:00',
      slot_duration: '30',
    };
    for (const key of Object.keys(expected)) {
      expect(params.get(key)).withContext(key).toBe(expected[key]);
    }

    httpMock.expectOne(REDEEM_URL).flush({}, { status: 401, statusText: 'Unauthorized' });
    await settle();
  });

  it('starts signed out, and never falls back to the stored session, when the code is rejected', async () => {
    const service = createService(`?${BOOKING_QUERY}&handoff=expired-or-reused`);
    await settle();

    httpMock.expectOne(REDEEM_URL).flush({ code: 'handoff_invalid' }, { status: 401, statusText: 'Unauthorized' });
    await service.authReady;

    expect(service.isAuthenticatedValue).toBeFalse();
    expect(service.currentUserValue).toBeNull();
    // The previous visitor's stored session was not used to identify anyone.
    httpMock.expectNone(USER_URL);
  });

  it('treats an empty hand-off parameter as a failed hand-off without any request', async () => {
    const service = createService(`?${BOOKING_QUERY}&handoff=`);
    await service.authReady;

    httpMock.expectNone(REDEEM_URL);
    httpMock.expectNone(USER_URL);
    expect(service.isAuthenticatedValue).toBeFalse();
    expect(service.currentUserValue).toBeNull();
  });

  it('does not accept a response without a full token pair', async () => {
    const service = createService('?handoff=one-time-code');
    await settle();

    httpMock.expectOne(REDEEM_URL).flush({ access: 'only-access' });
    await service.authReady;

    expect(service.isAuthenticatedValue).toBeFalse();
    expect(store.get('access_token')).toBe('stale-access');
  });

  it('starts normally, validating the stored session, when there is no hand-off', async () => {
    const service = createService(`?${BOOKING_QUERY}`);
    await settle();

    httpMock.expectNone(REDEEM_URL);
    httpMock.expectOne(USER_URL).flush({ id: 11, email: 'marie.leclerc@example.com' });
    await service.authReady;

    expect(service.isAuthenticatedValue).toBeTrue();
    expect(service.currentUserValue?.email).toBe('marie.leclerc@example.com');
  });
});
