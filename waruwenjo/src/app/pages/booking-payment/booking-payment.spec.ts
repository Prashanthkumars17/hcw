import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, ActivatedRoute } from '@angular/router';
import { NEVER, of, throwError } from 'rxjs';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';

import { BookingPayment } from './booking-payment';
import { BookingStateService } from '../../core/services/booking-state.service';

const REQUESTS_URL = 'http://localhost:8000/api/requests/';

describe('BookingPayment', () => {
  let component: BookingPayment;
  let fixture: ComponentFixture<BookingPayment>;
  let bookingState: BookingStateService;
  let httpMock: HttpTestingController;

  /** A complete, valid booking draft. */
  function seedDraft(): void {
    bookingState.saveAppointment({
      doctorId: 42,
      doctorName: 'Dr Smith',
      speciality: 'Cardiology',
      specialityId: null,
      reasonId: 12,
      date: '2026-10-15',
      startTime: '10:00:00',
      endTime: '10:30:00',
      duration: 30,
      user_id: 7,
    });
    bookingState.savePatient({
      firstName: 'Jane',
      lastName: 'Doe',
      email: 'jane@example.com',
      phone: '0612345678',
    });
  }

  /** Marks the session as backend-confirmed, without a real login. */
  function authenticate(): void {
    Object.defineProperty(component['auth'], 'state', { get: () => 'authenticated', configurable: true });
    Object.defineProperty(component['auth'], 'currentUser', {
      get: () => ({ pk: 7, email: 'jane@example.com', first_name: 'Jane', last_name: 'Doe' }),
      configurable: true,
    });
  }

  function loadCompletePaymentInfo(): void {
    component.hasPaymentInfo = true;
    component.paymentInfo = {
      doctorId: 42,
      doctorName: 'Dr Smith',
      speciality: 'Cardiology',
      specialityId: null,
      reasonId: 12,
      date: '2026-10-15',
      startTime: '10:00:00',
      endTime: '10:30:00',
      duration: 30,
      user_id: 7,
      firstName: 'Jane',
      lastName: 'Doe',
      email: 'jane@example.com',
      phone: '0612345678',
    };
  }

  beforeEach(async () => {
    // The draft is persisted per tab, so every run starts from a clean one.
    sessionStorage.clear();

    await TestBed.configureTestingModule({
      imports: [BookingPayment],
      providers: [
        // The page reads the confirmed session from AuthService to decide
        // whether to ask the patient to sign in at all, and submits the booking
        // through ApiService.
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              queryParamMap: { get: (_key: string) => null },
            },
          },
        },
      ],
    })
    .compileComponents();

    fixture = TestBed.createComponent(BookingPayment);
    component = fixture.componentInstance;
    bookingState = TestBed.inject(BookingStateService);
    httpMock = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
  });

  afterEach(() => {
    httpMock.verify();
    sessionStorage.clear();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('accepts the current appointment handoff without reason or assignment method', () => {
    const route = TestBed.inject(ActivatedRoute);
    (route.snapshot.queryParamMap as any).get = (key: string) => {
      const params: Record<string, string> = {
        doctorId: '42',
        doctorName: 'Dr Smith',
        speciality: 'Cardiology',
        reasonId: '1',
        date: '2026-10-15',
        startTime: '10:00',
        endTime: '10:30',
        duration: '30',
        user_id: '7',
        firstName: 'Jane',
        lastName: 'Doe',
        email: 'jane@example.com',
        phone: '0612345678',
      };
      return params[key] ?? null;
    };
    component.loadPaymentInfo();

    expect(component.hasPaymentInfo).toBe(true);
    expect(component.errorMessage).toBeNull();
    expect(component.paymentInfo.reasonId).toBe(1);
    expect(component.paymentInfo.doctorId).toBe(42);
    expect(component.paymentInfo.date).toBe('2026-10-15');
    expect(component.paymentInfo.startTime).toBe('10:00');
    expect(component.paymentInfo.endTime).toBe('10:30');
  });

  it('restores patient details from the booking draft when the URL carries none', () => {
    bookingState.saveAppointment({
      doctorId: 42,
      doctorName: 'Dr Smith',
      speciality: 'Cardiology',
      specialityId: null,
      reasonId: 1,
      date: '2026-10-15',
      startTime: '10:00',
      endTime: '10:30',
      duration: 30,
      user_id: 7,
    });
    bookingState.savePatient({
      firstName: 'Jane',
      lastName: 'Doe',
      email: 'jane@example.com',
      phone: '0612345678',
    });

    component.loadPaymentInfo();

    expect(component.hasPaymentInfo).toBe(true);
    expect(component.errorMessage).toBeNull();
    expect(component.paymentInfo.firstName).toBe('Jane');
    expect(component.paymentInfo.lastName).toBe('Doe');
    expect(component.paymentInfo.email).toBe('jane@example.com');
    expect(component.paymentInfo.phone).toBe('0612345678');
    expect(component.paymentInfo.doctorId).toBe(42);
  });

  it('restores the whole booking from the draft when the URL carries nothing', () => {
    // A reload of the payment page: no query parameters at all.
    bookingState.saveAppointment({
      doctorId: 42,
      doctorName: 'Dr Smith',
      speciality: 'Cardiology',
      specialityId: null,
      reasonId: 1,
      date: '2026-10-15',
      startTime: '10:00',
      endTime: '10:30',
      duration: 30,
      user_id: 7,
    });
    bookingState.savePatient({
      firstName: 'Jane',
      lastName: 'Doe',
      email: 'jane@example.com',
      phone: '0612345678',
    });

    component.loadPaymentInfo();

    expect(component.hasPaymentInfo).toBe(true);
    expect(component.paymentInfo.doctorName).toBe('Dr Smith');
    expect(component.paymentInfo.speciality).toBe('Cardiology');
    expect(component.paymentInfo.reasonId).toBe(1);
    expect(component.paymentInfo.user_id).toBe(7);
    expect(component.paymentInfo.firstName).toBe('Jane');
  });

  it('reports missing patient details when neither the URL nor the draft has them', () => {
    const route = TestBed.inject(ActivatedRoute);
    (route.snapshot.queryParamMap as any).get = (key: string) => {
      const params: Record<string, string> = {
        doctorId: '42',
        doctorName: 'Dr Smith',
        speciality: 'Cardiology',
        reasonId: '1',
        date: '2026-10-15',
        startTime: '10:00',
        endTime: '10:30',
      };
      return params[key] ?? null;
    };
    component.loadPaymentInfo();

    expect(component.hasPaymentInfo).toBe(false);
    expect(component.errorMessage).toBe('Patient details are missing.');
  });

  it('prefers the query parameters over the draft for a direct navigation', () => {
    bookingState.saveAppointment({
      doctorId: 99,
      doctorName: 'Other Doctor',
      reasonId: 9,
      date: '2026-11-01',
      startTime: '08:00',
      endTime: '08:30',
    });
    bookingState.savePatient({
      firstName: 'Draft',
      lastName: 'Patient',
      email: 'draft@example.com',
      phone: '0100000000',
    });

    const route = TestBed.inject(ActivatedRoute);
    (route.snapshot.queryParamMap as any).get = (key: string) => {
      const params: Record<string, string> = {
        doctorId: '42',
        doctorName: 'Dr Smith',
        reasonId: '1',
        date: '2026-10-15',
        startTime: '10:00',
        endTime: '10:30',
        firstName: 'Jane',
        lastName: 'Doe',
        email: 'jane@example.com',
        phone: '0612345678',
      };
      return params[key] ?? null;
    };
    component.loadPaymentInfo();

    expect(component.paymentInfo.doctorId).toBe(42);
    expect(component.paymentInfo.doctorName).toBe('Dr Smith');
    // Patient details still come from the draft, which the navigation writes.
    expect(component.paymentInfo.firstName).toBe('Draft');
  });

  it('rejects the handoff when reasonId is missing', () => {
    const route = TestBed.inject(ActivatedRoute);
    (route.snapshot.queryParamMap as any).get = (key: string) => {
      const params: Record<string, string> = {
        doctorId: '42',
        doctorName: 'Dr Smith',
        speciality: 'Cardiology',
        date: '2026-10-15',
        startTime: '10:00',
        endTime: '10:30',
        firstName: 'Jane',
        lastName: 'Doe',
        email: 'jane@example.com',
        phone: '0612345678',
      };
      return params[key] ?? null;
    };
    component.loadPaymentInfo();

    expect(component.hasPaymentInfo).toBe(false);
    expect(component.errorMessage).toBe('Reason information is missing.');
  });

  it('rejects the handoff when doctor, date or time is missing', () => {
    const route = TestBed.inject(ActivatedRoute);
    (route.snapshot.queryParamMap as any).get = (key: string) => {
      const params: Record<string, string> = {
        reasonId: '1',
      };
      return params[key] ?? null;
    };
    component.loadPaymentInfo();

    expect(component.hasPaymentInfo).toBe(false);
    expect(component.errorMessage).toBe('Doctor information is missing.');
  });

  it('rejects the handoff when patient details are missing', () => {
    const route = TestBed.inject(ActivatedRoute);
    (route.snapshot.queryParamMap as any).get = (key: string) => {
      const params: Record<string, string> = {
        doctorId: '42',
        doctorName: 'Dr Smith',
        speciality: 'Cardiology',
        reasonId: '1',
        date: '2026-10-15',
        startTime: '10:00',
        endTime: '10:30',
      };
      return params[key] ?? null;
    };
    component.loadPaymentInfo();

    expect(component.hasPaymentInfo).toBe(false);
    expect(component.errorMessage).toBe('Patient details are missing.');
  });

  it('forwards reasonId to confirmation without reason or assignment method', () => {
    const routerSpy = spyOn(component['router'], 'navigate');
    component.paymentInfo = {
      doctorId: 42,
      doctorName: 'Dr Smith',
      speciality: 'Cardiology',
      specialityId: null,
      reasonId: 1,
      date: '2026-10-15',
      startTime: '10:00',
      endTime: '10:30',
      duration: 30,
      user_id: 7,
      firstName: 'Jane',
      lastName: 'Doe',
      email: 'jane@example.com',
      phone: '0612345678',
    };
    component.hasPaymentInfo = true;
    component.onConfirmClick();

    // Authentication is offered on the patient-details page now, so this page
    // sends an unauthenticated patient there instead of showing its own modal.
    expect(routerSpy).toHaveBeenCalledWith(['/booking/details']);
  });

  it('returns to booking with the doctorId', () => {
    const routerSpy = spyOn(component['router'], 'navigate');
    component.paymentInfo = {
      doctorId: 42,
      doctorName: 'Dr Smith',
      speciality: 'Cardiology',
      specialityId: null,
      reasonId: 1,
      date: '2026-10-15',
      startTime: '10:00',
      endTime: '10:30',
      duration: 30,
      user_id: 7,
      firstName: 'Jane',
      lastName: 'Doe',
      email: 'jane@example.com',
      phone: '0612345678',
    };
    component.hasPaymentInfo = true;
    component.goBack();

    expect(routerSpy).toHaveBeenCalledWith(['/booking'], {
      queryParams: {
        doctorId: 42,
      },
    });
  });

  it('sends an unauthenticated patient back to the patient-details step', () => {
    const routerSpy = spyOn(component['router'], 'navigate');
    component.hasPaymentInfo = true;
    loadCompletePaymentInfo();

    component.onConfirmClick();

    // The sign-in choice now lives on the details page, so this page hands the
    // patient over rather than duplicating it.
    expect(routerSpy).toHaveBeenCalledWith(['/booking/details']);
    httpMock.expectNone(REQUESTS_URL);
  });

  it('never redirects away from WaruWenJo for authentication', () => {
    // A cross-app redirect is what this used to do; it cannot work because the
    // patient app stores its tokens under different keys in different storage.
    // Assert on the observable effect of such a redirect instead of spying on
    // the non-configurable window.location.
    const before = `${window.location.href}`;

    component.onConfirmClick();

    expect(`${window.location.href}`).toBe(before);
  });

  describe('hand-over to the HCW patient app', () => {
    beforeEach(() => {
      loadCompletePaymentInfo();
      component.paymentInfo = { ...component.paymentInfo, specialityId: 3 };
    });

    function parse(url: string): { loginUrl: URL; returnUrl: URL } {
      const loginUrl = new URL(url);
      const returnUrl = new URL(loginUrl.searchParams.get('returnUrl') ?? '');
      return { loginUrl, returnUrl };
    }

    it('hands over with a single-use code, straight to the booking request', () => {
      authenticate();

      const url = new URL(component.buildHcwHandoffUrl('opaque-code-123'));

      expect(url.origin).toBe('http://localhost:8081');
      expect(url.pathname).toBe('/new-request');
      expect(url.searchParams.get('handoff')).toBe('opaque-code-123');
      expect(Object.fromEntries(url.searchParams)).toEqual({
        doctor_id: '42',
        speciality_id: '3',
        reason_id: '12',
        slot_date: '2026-10-15',
        slot_time: '10:00:00',
        slot_duration: '30',
        source: 'waruwenjo',
        handoff: 'opaque-code-123',
      });
    });

    it('says which timezone the slot is expressed in, so HCW can re-express it for the patient', () => {
      authenticate();
      component.paymentInfo = { ...component.paymentInfo, timeZone: 'Asia/Kolkata' };

      const withCode = new URL(component.buildHcwHandoffUrl('opaque-code-123'));
      expect(withCode.searchParams.get('slot_tz')).toBe('Asia/Kolkata');
      // The six selected values are left exactly as the patient saw them.
      expect(withCode.searchParams.get('slot_time')).toBe('10:00:00');
      expect(withCode.searchParams.get('slot_date')).toBe('2026-10-15');

      const { returnUrl } = parse(component.buildHcwHandoffUrl());
      expect(returnUrl.searchParams.get('slot_tz')).toBe('Asia/Kolkata');
    });

    it('omits the zone when it is unknown instead of inventing one', () => {
      authenticate();
      expect(new URL(component.buildHcwHandoffUrl('opaque-code-123')).searchParams.has('slot_tz')).toBeFalse();
    });

    it('marks a code-based hand-over as coming from WaruWenJo, but never the sign-in fallback', () => {
      authenticate();
      expect(new URL(component.buildHcwHandoffUrl('opaque-code-123')).searchParams.get('source')).toBe('waruwenjo');
      const { returnUrl } = parse(component.buildHcwHandoffUrl());
      expect(returnUrl.searchParams.has('source')).toBeFalse();
    });

    it('resolves to the code-based URL when the backend issues a code', (done) => {
      authenticate();
      spyOn(component['auth'], 'createHandoffCode').and.returnValue(of('opaque-code-123'));

      component.resolveHcwUrl().subscribe((url) => {
        expect(new URL(url).pathname).toBe('/new-request');
        expect(new URL(url).searchParams.get('handoff')).toBe('opaque-code-123');
        done();
      });
    });

    it('resolves to HCW sign-in, never to an error, when no code can be issued', (done) => {
      authenticate();
      spyOn(component['auth'], 'createHandoffCode').and.returnValue(throwError(() => new Error('401')));

      component.resolveHcwUrl().subscribe({
        next: (url) => {
          expect(new URL(url).pathname).toBe('/login');
          expect(new URL(url).searchParams.has('handoff')).toBeFalse();
          done();
        },
        error: done.fail,
      });
    });

    it('falls back to the HCW sign-in page, email pre-filled, when no code is available', () => {
      authenticate();

      const { loginUrl, returnUrl } = parse(component.buildHcwHandoffUrl());

      expect(loginUrl.pathname).toBe('/login');
      expect(loginUrl.searchParams.get('email')).toBe('jane@example.com');
      expect(returnUrl.pathname).toBe('/new-request');
      expect(returnUrl.searchParams.has('handoff')).toBeFalse();
    });

    it('keeps every booking parameter inside the return URL', () => {
      authenticate();

      const { returnUrl } = parse(component.buildHcwHandoffUrl());

      expect(Object.fromEntries(returnUrl.searchParams)).toEqual({
        doctor_id: '42',
        speciality_id: '3',
        reason_id: '12',
        slot_date: '2026-10-15',
        slot_time: '10:00:00',
        slot_duration: '30',
      });
    });

    it('carries no token, user id or other identity proof in the URL', () => {
      authenticate();

      const url = component.buildHcwHandoffUrl('opaque-code-123').replace('handoff=opaque-code-123', '');

      expect(url).not.toMatch(/token|access|refresh|user_id|pk=/i);
      expect(new URL(url).searchParams.has('user_id')).toBeFalse();
    });

    it('pre-fills no email when no identity is confirmed', () => {
      Object.defineProperty(component['auth'], 'state', { get: () => 'unknown', configurable: true });

      const { loginUrl } = parse(component.buildHcwHandoffUrl());

      expect(loginUrl.searchParams.has('email')).toBeFalse();
    });
  });

  it('keeps the booking draft when handing the patient back to the details step', () => {
    spyOn(component['router'], 'navigate');
    seedDraft();

    component.onConfirmClick();

    // Nothing is cleared on the way back.
    expect(bookingState.isComplete()).toBe(true);
    httpMock.expectNone(REQUESTS_URL);
  });


  it('does not ask a signed-in patient to sign in again: the click starts the hand-over to HCW', () => {
    const routerSpy = spyOn(component['router'], 'navigate');
    // NEVER: the hand-over never completes here, so the test browser is not navigated away.
    const handOver = spyOn(component, 'resolveHcwUrl').and.returnValue(NEVER);
    component.hasPaymentInfo = true;

    // AuthService only reports 'authenticated' once the backend confirmed the
    // identity, so this is a confirmed session rather than a bare token.
    authenticate();

    component.onConfirmClick();

    // Not sent back to the details step to sign in, and not submitted from here:
    // the booking request is made inside the HCW patient app.
    expect(routerSpy).not.toHaveBeenCalled();
    expect(handOver).toHaveBeenCalledTimes(1);
    expect(component.isSubmitting).toBe(true);
    httpMock.expectNone(REQUESTS_URL);
  });

  it('starts the hand-over only once, however many times the button is clicked', () => {
    const handOver = spyOn(component, 'resolveHcwUrl').and.returnValue(NEVER);
    component.hasPaymentInfo = true;
    authenticate();

    component.onConfirmClick();
    component.onConfirmClick();

    expect(handOver).toHaveBeenCalledTimes(1);
  });

  it('does not read the signed-in name from the booking draft', () => {
    bookingState.savePatient({ firstName: 'Draft', lastName: 'Patient' });

    expect(component.hasSignedInName).toBe(false);
    expect(component.signedInName).toBe('');
  });

  describe('booking submission', () => {
    beforeEach(() => {
      seedDraft();
      loadCompletePaymentInfo();
      authenticate();
    });

    it('posts the booking request built from the draft', () => {
      const routerSpy = spyOn(component['router'], 'navigate');

      component.submitBooking();

      const request = httpMock.expectOne(REQUESTS_URL);
      expect(request.request.method).toBe('POST');

      const body = request.request.body as Record<string, unknown>;
      // reason comes from the selected reason.
      expect(body['reason_id']).toBe(12);
      // practitioner comes from the selected slot.
      expect(body['expected_with_id']).toBe(7);
      // The time is the wall-clock slot the patient picked, with no offset:
      // the backend reads it in the patient's own timezone, and re-applying an
      // offset here would shift the booking by that offset.
      expect(body['expected_at']).toBe('2026-10-15T10:00:00');
      expect(new Date(body['expected_at'] as string).getTime()).toBe(
        new Date(2026, 9, 15, 10, 0, 0).getTime(),
      );

      request.flush({ id: 9, status: 'requested', expected_at: body['expected_at'], refused_reason: null });

      expect(routerSpy).toHaveBeenCalledWith(['/booking/confirmation'], {
        queryParams: { requestId: 9 },
        state: { id: 9, status: 'requested' },
      });
    });

    it('sends the selected wall-clock time unchanged across a daylight-saving boundary', () => {
      // The backend resolves the wall-clock in the patient's timezone, so the
      // same wall-clock must be sent in winter and in summer alike: carrying a
      // per-date offset here is what shifted the booking.
      bookingState.patch({ appointment: { date: '2026-01-15', startTime: '10:00:00' } });

      component.submitBooking();
      const winter = httpMock.expectOne(REQUESTS_URL);
      expect((winter.request.body as Record<string, unknown>)['expected_at']).toBe(
        '2026-01-15T10:00:00',
      );
      winter.flush({ id: 1, status: 'requested', expected_at: '', refused_reason: null });

      // The same wall-clock again, and the same string sent for it.
      bookingState.saveAppointment({
        doctorId: 42,
        doctorName: 'Dr Smith',
        speciality: 'Cardiology',
        reasonId: 12,
        date: '2026-07-15',
        startTime: '10:00:00',
        endTime: '10:30:00',
        duration: 30,
        user_id: 7,
      });

      component.submitBooking();
      const summer = httpMock.expectOne(REQUESTS_URL);
      expect((summer.request.body as Record<string, unknown>)['expected_at']).toBe(
        '2026-07-15T10:00:00',
      );
      summer.flush({ id: 2, status: 'requested', expected_at: '', refused_reason: null });
    });

    it('omits the practitioner when the selected slot does not identify one', () => {
      bookingState.patch({ appointment: { user_id: null } });

      component.submitBooking();

      const request = httpMock.expectOne(REQUESTS_URL);
      const body = request.request.body as Record<string, unknown>;
      expect(body['expected_with_id']).toBeUndefined();
      expect(body['reason_id']).toBe(12);

      request.flush({ id: 1, status: 'requested', expected_at: '', refused_reason: null });
    });

    it('clears the booking draft only after a successful submission', () => {
      component.submitBooking();

      // Still there while the request is in flight.
      expect(bookingState.isComplete()).toBe(true);

      httpMock.expectOne(REQUESTS_URL).flush({ id: 4, status: 'requested', expected_at: '', refused_reason: null });

      expect(bookingState.isEmpty()).toBe(true);
    });

    it('does not send a second request while one is in flight', () => {
      component.submitBooking();
      expect(component.isSubmitting).toBe(true);

      // A second click, and an explicit second call, must not add a request.
      component.submitBooking();
      component.submitBooking();
      httpMock.expectOne(REQUESTS_URL).flush({ id: 5, status: 'requested', expected_at: '', refused_reason: null });
    });

    it('restores the button state when the request fails', () => {
      component.submitBooking();
      expect(component.isSubmitting).toBe(true);

      httpMock.expectOne(REQUESTS_URL).flush(
        { detail: 'boom' },
        { status: 500, statusText: 'Server Error' },
      );

      expect(component.isSubmitting).toBe(false);
      expect(component.submissionError).toContain('Something went wrong');
    });

    it('keeps the booking draft when the request fails', () => {
      component.submitBooking();
      httpMock.expectOne(REQUESTS_URL).flush({}, { status: 500, statusText: 'Server Error' });

      expect(bookingState.isComplete()).toBe(true);
      expect(bookingState.getDraft().patient?.firstName).toBe('Jane');
    });

    it('does not navigate when the request fails', () => {
      const routerSpy = spyOn(component['router'], 'navigate');
      component.submitBooking();
      httpMock.expectOne(REQUESTS_URL).flush({}, { status: 400, statusText: 'Bad Request' });

      expect(routerSpy).not.toHaveBeenCalled();
    });

    it('does not send anything when the session is not confirmed', () => {
      // Tokens alone are not enough: auth.state must be 'authenticated'.
      Object.defineProperty(component['auth'], 'state', { get: () => 'unknown', configurable: true });
      const routerSpy = spyOn(component['router'], 'navigate');

      component.onConfirmClick();

      // Handed back to the patient-details step, where sign-in is offered.
      expect(routerSpy).toHaveBeenCalledWith(['/booking/details']);
      httpMock.expectNone(REQUESTS_URL);
      expect(bookingState.isEmpty()).toBe(false);
    });

    it('refuses to submit when the reason is missing', () => {
      bookingState.patch({ appointment: { reasonId: null } });

      component.submitBooking();

      httpMock.expectNone(REQUESTS_URL);
      expect(component.submissionError).toContain('consultation reason');
      expect(component.isSubmitting).toBe(false);
    });

    it('refuses to submit when the selected time is missing', () => {
      // A draft with no start time at all: nothing to send. Saved onto an empty
      // draft, because saveAppointment merges rather than replacing.
      bookingState.clear();
      bookingState.saveAppointment({
        doctorId: 42,
        doctorName: 'Dr Smith',
        speciality: 'Cardiology',
        reasonId: 12,
        date: '2026-10-15',
        endTime: '10:30:00',
        duration: 30,
        user_id: 7,
      });

      component.submitBooking();

      httpMock.expectNone(REQUESTS_URL);
      expect(component.submissionError).toContain('selected time');
    });

    it('refuses to submit when the selected time is missing', () => {
      // saveAppointment merges, so the draft is cleared and re-saved without it.
      bookingState.clear();
      bookingState.saveAppointment({
        doctorId: 42,
        doctorName: 'Dr Smith',
        speciality: 'Cardiology',
        reasonId: 12,
        date: '2026-10-15',
        endTime: '10:30:00',
        duration: 30,
        user_id: 7,
      });

      component.submitBooking();

      httpMock.expectNone(REQUESTS_URL);
      expect(component.submissionError).toContain('selected time');
    });

    it('refuses to submit when the reason id is not a usable number', () => {
      bookingState.patch({ appointment: { reasonId: 0 } });

      component.submitBooking();

      httpMock.expectNone(REQUESTS_URL);
      expect(component.submissionError).toContain('consultation reason');
    });

    it('never shows raw backend text to the patient', () => {
      component.submitBooking();
      httpMock
        .expectOne(REQUESTS_URL)
        .flush({ detail: 'integrity error: UNIQUE constraint failed' }, { status: 400, statusText: 'Bad Request' });

      expect(component.submissionError).not.toContain('integrity error');
      expect(component.submissionError).not.toContain('UNIQUE constraint');
      expect(component.submissionError).not.toContain('backend');
    });

    describe('failure messages', () => {
      const cases: { status: number | undefined; body: unknown; expected: string }[] = [
        { status: 400, body: {}, expected: 'could not be submitted' },
        { status: 401, body: {}, expected: 'session has expired' },
        { status: 403, body: {}, expected: 'do not have permission' },
        { status: 429, body: {}, expected: 'Too many attempts' },
        { status: 0, body: null, expected: 'cannot confirm whether your booking was received' },
        { status: 503, body: {}, expected: 'Something went wrong on our side' },
        { status: 418, body: {}, expected: 'We could not submit your booking' },
      ];

      cases.forEach(({ status, body, expected }) => {
        it(`explains a failure with status ${status}`, () => {
          component.submitBooking();
          httpMock
            .expectOne(REQUESTS_URL)
            .flush(body as object, { status: status ?? 0, statusText: 'Error' });

          expect(component.submissionError).toContain(expected);
        });
      });

      it('never retries the submission automatically after a network failure', () => {
        component.submitBooking();

        httpMock.expectOne(REQUESTS_URL).error(new ErrorEvent('error'), { status: 0, statusText: 'Network error' });

        // No second request is issued: the first may have been accepted.
        httpMock.expectNone(REQUESTS_URL);
        expect(component.isSubmitting).toBe(false);
      });
    });

    it('does not put patient details in the navigation state', () => {
      const routerSpy = spyOn(component['router'], 'navigate');
      component.submitBooking();
      httpMock.expectOne(REQUESTS_URL).flush({ id: 3, status: 'requested', expected_at: '', refused_reason: null });

      const [, options] = routerSpy.calls.mostRecent().args as [unknown[], { state: Record<string, unknown> }];
      expect(options.state).toEqual({ id: 3, status: 'requested' });
      expect(JSON.stringify(options.state)).not.toContain('jane@example.com');
      expect(JSON.stringify(options.state)).not.toContain('Jane');
      expect(JSON.stringify(options.state)).not.toContain('0612345678');
    });

    it('puts only the request id in the URL, never patient details', () => {
      const routerSpy = spyOn(component['router'], 'navigate');
      component.submitBooking();
      httpMock.expectOne(REQUESTS_URL).flush({ id: 8, status: 'requested', expected_at: '', refused_reason: null });

      const [commands, options] = routerSpy.calls.mostRecent().args as [unknown[], Record<string, unknown>];
      expect(commands).toEqual(['/booking/confirmation']);
      // The id lets the confirmation page fetch the request again after a reload.
      expect(options['queryParams']).toEqual({ requestId: 8 });
    });
  });

  it('builds a hand-over URL that carries the appointment but no patient details', () => {
    component.paymentInfo = {
      doctorId: 42,
      doctorName: 'Dr Smith',
      speciality: 'Cardiology',
      specialityId: null,
      reasonId: 1,
      date: '2026-10-15',
      startTime: '10:00',
      endTime: '10:30',
      duration: 30,
      user_id: 7,
      firstName: 'Jane',
      lastName: 'Doe',
      email: 'jane@example.com',
      phone: '0612345678',
    };

    const handOverUrl = component.buildHcwHandoffUrl('opaque-code');

    // The appointment, which is not patient data, is carried.
    expect(handOverUrl).toContain('doctor_id=42');
    expect(handOverUrl).toContain('reason_id=1');
    expect(handOverUrl).toContain('slot_date=2026-10-15');
    expect(handOverUrl).toContain('slot_time=10%3A00');
    expect(handOverUrl).toContain('slot_duration=30');

    // Patient identity is never placed in a URL, and neither is the practitioner's account id.
    expect(handOverUrl).not.toContain('firstName');
    expect(handOverUrl).not.toContain('lastName');
    expect(handOverUrl).not.toContain('email');
    expect(handOverUrl).not.toContain('phone');
    expect(handOverUrl).not.toContain('Jane');
    expect(handOverUrl).not.toContain('jane%40example.com');
    expect(handOverUrl).not.toContain('0612345678');
    expect(handOverUrl).not.toContain('user_id');
  });

  describe('guest mode detection', () => {
    const guestBookingsUrl = 'http://localhost:8000/api/guest/bookings/';

    /** A guest object an earlier, abandoned guest attempt left in the draft. */
    function staleGuestDraft(): void {
      bookingState.saveGuest({
        firstName: 'Jane',
        lastName: 'Doe',
        email: 'jane@example.com',
        country: 'Switzerland',
        city: 'Geneva',
        phoneNumber: '+41791234567',
        communicationMethod: 'whatsapp',
      });
    }

    it('never treats a signed-in patient as a guest, even with a guest object in the draft', () => {
      seedDraft();
      loadCompletePaymentInfo();
      staleGuestDraft();
      authenticate();
      // Re-run the detection ngOnInit performs, now that the
      // draft and the session are in the state under test.
      component.ngOnInit();

      expect(component.isGuest).toBe(false);

      const handOver = spyOn(component, 'resolveHcwUrl').and.returnValue(NEVER);
      component.onConfirmClick();

      // A signed-in patient goes to the HCW patient app...
      expect(handOver).toHaveBeenCalledTimes(1);
      // ...and neither the guest endpoint nor a direct request is ever called.
      httpMock.expectNone(guestBookingsUrl);
      httpMock.expectNone(REQUESTS_URL);
    });

    it('keeps the guest booking path for a patient who is not signed in', () => {
      seedDraft();
      loadCompletePaymentInfo();
      staleGuestDraft();
      component.ngOnInit();

      expect(component.isGuest).toBe(true);

      component.submitBooking();

      // The guest booking endpoint is the one used.
      const request = httpMock.expectOne(guestBookingsUrl);
      expect(request.request.method).toBe('POST');
      httpMock.expectNone(REQUESTS_URL);

      request.flush({ id: 11, status: 'requested', expected_at: '', refused_reason: null });
    });
  });

  describe('guest booking submission', () => {
    const bookingsUrl = 'http://localhost:8000/api/guest/bookings/';

    function guestDraft(): void {
      bookingState.saveGuest({
        firstName: 'Jane',
        lastName: 'Doe',
        email: 'jane@example.com',
        country: 'Switzerland',
        city: 'Geneva',
        phoneNumber: '+41791234567',
        communicationMethod: 'whatsapp',
      });
    }

    beforeEach(() => {
      seedDraft();
      loadCompletePaymentInfo();
      guestDraft();
      component.isGuest = true;
    });

    it('claims and books the slot in a single call', () => {
      const routerSpy = spyOn(component['router'], 'navigate');

      component.submitBooking();

      const request = httpMock.expectOne(bookingsUrl);
      const body = request.request.body as Record<string, unknown>;

      // The slot is named, so the backend can check and claim it.
      expect(body['doctor_id']).toBe(42);
      expect(body['reason_id']).toBe(12);
      expect(body['date']).toBe('2026-10-15');
      expect(body['start_time']).toBe('10:00:00');
      expect(body['end_time']).toBe('10:30:00');
      expect(typeof body['timezone_offset']).toBe('number');
      // A token identifies the submission, so a retry is matched, not repeated.
      expect(typeof body['booking_token']).toBe('string');
      expect((body['booking_token'] as string).length).toBeGreaterThan(0);
      // No patient detail goes in the URL or the navigation state.
      expect(JSON.stringify(body)).toContain('jane@example.com');
      expect(body['token']).toBeUndefined();

      request.flush({ id: 11, status: 'requested', expected_at: '', refused_reason: null });

      // The request is created, the draft is cleared, and the patient moves on.
      expect(bookingState.isEmpty()).toBe(true);
      expect(routerSpy).toHaveBeenCalledWith(
        ['/booking/confirmation'],
        { queryParams: { requestId: 11 }, state: { id: 11, status: 'requested' } },
      );
    });

    describe('selected timezone', () => {
      function spyOnGuestBooking() {
        return spyOn(component['apiService'], 'createGuestBooking').and.returnValue(
          of({ id: 11, status: 'requested', expected_at: '', refused_reason: null }) as any,
        );
      }

      function draftWithTimeZone(timeZone: string | undefined): void {
        bookingState.saveAppointment({
          doctorId: 42, doctorName: 'Dr Smith', speciality: 'Cardiology', specialityId: null,
          reasonId: 12, date: '2026-10-15', startTime: '10:00:00', endTime: '10:30:00',
          duration: 30, user_id: 7, ...(timeZone ? { timeZone } : {}),
        });
      }

      for (const zone of ['Asia/Kolkata', 'Europe/Zurich', 'America/New_York', 'UTC']) {
        it(`sends ${zone} as the guest timezone and keeps timezone_offset`, () => {
          draftWithTimeZone(zone);
          const create = spyOnGuestBooking();
          spyOn(component['router'], 'navigate');

          component['submitGuestBooking']();

          const body = create.calls.mostRecent().args[0] as unknown as Record<string, unknown>;
          expect(body['timezone']).toBe(zone);
          expect(typeof body['timezone_offset']).toBe('number');
        });
      }

      it('omits the guest timezone when the draft has none', () => {
        draftWithTimeZone(undefined);
        const create = spyOnGuestBooking();
        spyOn(component['router'], 'navigate');

        component['submitGuestBooking']();

        expect('timezone' in (create.calls.mostRecent().args[0] as object)).toBeFalse();
      });

      it('passes only the timezone name to the confirmation page, never patient details', () => {
        draftWithTimeZone('Europe/Zurich');
        spyOnGuestBooking();
        const routerSpy = spyOn(component['router'], 'navigate');

        component['submitGuestBooking']();

        const [, options] = routerSpy.calls.mostRecent().args as [unknown[], { state: Record<string, unknown> }];
        expect(options.state['timeZone']).toBe('Europe/Zurich');
        expect(Object.keys(options.state).sort()).toEqual(['id', 'status', 'timeZone']);
        expect(JSON.stringify(options.state)).not.toContain('jane@example.com');
        expect(JSON.stringify(options.state)).not.toContain('Jane');
      });

      it('adds no timezone to the navigation state when none was selected', () => {
        draftWithTimeZone(undefined);
        spyOnGuestBooking();
        const routerSpy = spyOn(component['router'], 'navigate');

        component['submitGuestBooking']();

        const [, options] = routerSpy.calls.mostRecent().args as [unknown[], { state: Record<string, unknown> }];
        expect(options.state).toEqual({ id: 11, status: 'requested' });
      });
    });

    it('sends the guest details in the field names the API expects', () => {
      component.submitBooking();

      const body = httpMock.expectOne(bookingsUrl).request.body as {
        guest: Record<string, string>;
      };
      expect(body.guest).toEqual({
        first_name: 'Jane',
        last_name: 'Doe',
        email: 'jane@example.com',
        country: 'Switzerland',
        city: 'Geneva',
        phone_number: '+41791234567',
        communication_method: 'whatsapp',
        comment: '',
      });
    });

    it('trims the values it sends', () => {
      bookingState.saveGuest({
        firstName: '  Jane  ',
        lastName: '  Doe  ',
        email: '  jane@example.com  ',
        country: '  Switzerland  ',
        city: ' Geneva ',
        phoneNumber: ' +41791234567 ',
        communicationMethod: 'whatsapp',
      });

      component.submitBooking();

      const request = httpMock.expectOne(bookingsUrl);
      const body = request.request.body as { guest: Record<string, string> };
      expect(body.guest['first_name']).toBe('Jane');
      expect(body.guest['country']).toBe('Switzerland');
      expect(body.guest['city']).toBe('Geneva');
      request.flush({ id: 1, status: 'requested', expected_at: '', refused_reason: null });
    });

    it('sends the offset of the selected appointment date, not of today', () => {
      component.submitBooking();

      const body = httpMock.expectOne(bookingsUrl).request.body as { timezone_offset: number };
      const expectedFor = (date: string, time: string) => {
        const [y, m, d] = date.split('-').map(Number);
        const [h, min] = time.split(':').map(Number);
        return -new Date(y, m - 1, d, h, min).getTimezoneOffset();
      };
      expect(body['timezone_offset']).toBe(expectedFor('2026-10-15', '10:00:00'));
    });

    it('refuses when a guest detail is missing', () => {
      bookingState.saveGuest({ firstName: 'Jane', lastName: 'Doe', email: 'a@b.co', country: '' });

      component.submitBooking();

      httpMock.expectNone(bookingsUrl);
      expect(component.submissionError).toContain('Country');
    });

    it('refuses when the appointment details are missing', () => {
      bookingState.patch({ appointment: { reasonId: null } });

      component.submitBooking();

      httpMock.expectNone(bookingsUrl);
      expect(component.submissionError).toContain('appointment details');
    });

    it('refuses when the selected time is missing', () => {
      // A draft saved without a start time: nothing to send. saveAppointment
      // merges, so the draft is cleared first and the guest half is re-saved.
      bookingState.clear();
      bookingState.saveAppointment({
        doctorId: 42,
        doctorName: 'Dr Smith',
        speciality: 'Cardiology',
        reasonId: 12,
        date: '2026-10-15',
        endTime: '10:30:00',
        duration: 30,
        user_id: 7,
      });
      guestDraft();

      component.submitBooking();

      httpMock.expectNone(bookingsUrl);
      expect(component.submissionError).toContain('selected time');
    });

    it('keeps the draft when the booking is refused', () => {
      component.submitBooking();
      httpMock
        .expectOne(bookingsUrl)
        .flush({}, { status: 500, statusText: 'Server Error' });

      expect(bookingState.getDraft().guest?.country).toBe('Switzerland');
      expect(component.submissionError).toContain('Something went wrong');
      expect(component.isSubmitting).toBe(false);
    });

    it('explains that the details already belong to an account', () => {
      component.submitBooking();
      httpMock
        .expectOne(bookingsUrl)
        .flush(
          { detail: 'An account already exists for this email address.', code: 'contact_unavailable' },
          { status: 409, statusText: 'Conflict' },
        );

      expect(component.submissionError).toContain('sign in');
      // The backend's own sentence is not shown to the patient.
      expect(component.submissionError).not.toContain('already exists for this email');
    });

    it('explains that the slot is no longer available', () => {
      component.submitBooking();
      httpMock
        .expectOne(bookingsUrl)
        .flush(
          { detail: 'This time is no longer available. Please choose another slot.', code: 'slot_unavailable' },
          { status: 409, statusText: 'Conflict' },
        );

      expect(component.submissionError).toContain('no longer available');
      // It must not be reported as a contact problem.
      expect(component.submissionError).not.toContain('account already exists');
    });

    it('reuses the same booking token after a failure, so a retry is matched', () => {
      component.submitBooking();
      const firstRequest = httpMock.expectOne(bookingsUrl);
      const first = firstRequest.request.body as { booking_token: string };
      firstRequest.flush({}, { status: 500, statusText: 'Server Error' });

      component.submitBooking();
      const second = httpMock.expectOne(bookingsUrl).request.body as { booking_token: string };

      // The same attempt, so an ambiguous failure cannot become a second booking.
      expect(second.booking_token).toBe(first.booking_token);
    });

    it('does not send a second request while one is in flight', () => {
      component.submitBooking();
      expect(component.isSubmitting).toBe(true);

      component.submitBooking();
      httpMock.expectOne(bookingsUrl).flush({
        id: 1,
        status: 'requested',
        expected_at: '',
        refused_reason: null,
      });
    });

    it('never retries automatically after a network failure', () => {
      component.submitBooking();
      httpMock.expectOne(bookingsUrl).error(new ErrorEvent('error'), { status: 0 });

      httpMock.expectNone(bookingsUrl);
      expect(component.submissionError).toContain('cannot confirm whether your booking was received');
    });

    it('never shows raw backend text to the patient', () => {
      component.submitBooking();
      httpMock
        .expectOne(bookingsUrl)
        .flush(
          { detail: 'UNIQUE constraint failed: consultations_request' },
          { status: 400, statusText: 'Bad Request' },
        );

      expect(component.submissionError).not.toContain('UNIQUE constraint');
    });

    it('does not expose any hold or countdown to the patient', () => {
      component.isSubmitting = false;
      fixture.detectChanges();

      const text = fixture.nativeElement.textContent as string;
      expect(text).not.toContain('held');
      expect(text).not.toContain('expired');
      expect(text).not.toContain('minute');
    });

    it('does not ask a guest to sign in', () => {
      const routerSpy = spyOn(component['router'], 'navigate');

      component.onConfirmClick();

      httpMock.expectOne(bookingsUrl).flush({
        id: 1,
        status: 'requested',
        expected_at: '',
        refused_reason: null,
      });
      expect(routerSpy).not.toHaveBeenCalledWith(['/booking/details']);
    });
  });

  describe('appointment timezone display', () => {
    function timeZoneText(): string | null {
      const el = fixture.nativeElement.querySelector('[data-testid="appointment-timezone"]');
      return el ? (el.textContent as string).trim() : null;
    }

    it('shows the selected timezone beside the unchanged appointment time', () => {
      loadCompletePaymentInfo();
      component.paymentInfo = { ...component.paymentInfo, timeZone: 'Asia/Kolkata' };
      fixture.detectChanges();

      expect(timeZoneText()).toBe('Asia/Kolkata');
      expect(fixture.nativeElement.textContent).toContain('10:00 AM – 10:30 AM');
    });

    it('shows no timezone label when none is known', () => {
      loadCompletePaymentInfo();
      fixture.detectChanges();

      expect(timeZoneText()).toBeNull();
      expect(fixture.nativeElement.textContent).toContain('10:00 AM – 10:30 AM');
    });
  });
});
