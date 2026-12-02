import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';

import { BookingDetails } from './booking-details';
import { BookingStateService } from '../../core/services/booking-state.service';

describe('BookingDetails', () => {
  let component: BookingDetails;
  let fixture: ComponentFixture<BookingDetails>;
  let bookingState: BookingStateService;
  let httpMock: HttpTestingController;

  /** A complete, valid appointment as the calendar hands it over. */
  const APPOINTMENT = {
    doctorId: 42,
    doctorName: 'Dr Smith',
    speciality: 'Cardiology',
    reasonId: 12,
    date: '2026-10-15',
    startTime: '10:00:00',
    endTime: '10:30:00',
    duration: 30,
    user_id: 7,
  };

  const PATIENT = {
    firstName: 'Jane',
    lastName: 'Doe',
    email: 'jane@example.com',
    phone: '0612345678',
  };

  /** Renders the appointment the calendar hands over, as a direct navigation would. */
  function loadAppointment(): void {
    const route = TestBed.inject(ActivatedRoute);
    (route.snapshot.queryParamMap as any).get = (key: string) => {
      const params: Record<string, string> = {
        doctorId: String(APPOINTMENT.doctorId),
        doctorName: APPOINTMENT.doctorName,
        speciality: APPOINTMENT.speciality,
        reasonId: String(APPOINTMENT.reasonId),
        date: APPOINTMENT.date,
        startTime: APPOINTMENT.startTime,
        endTime: APPOINTMENT.endTime,
        duration: String(APPOINTMENT.duration),
        user_id: String(APPOINTMENT.user_id),
      };
      return params[key] ?? null;
    };
    component.loadBookingInfo();
  }

  /** Reaches the point of pressing Continue, with a valid appointment and form. */
  function completeTheForm(): void {
    loadAppointment();
    component.patientDetails = { ...PATIENT };
  }

  /** Marks the session as backend-confirmed, without a real login. */
  function authenticate(): void {
    Object.defineProperty(component['auth'], 'state', {
      get: () => 'authenticated',
      configurable: true,
    });
    Object.defineProperty(component['auth'], 'currentUser', {
      get: () => ({ pk: 7, email: 'jane@example.com', first_name: 'Jane', last_name: 'Doe' }),
      configurable: true,
    });
  }

  function inputNames(): string[] {
    return (Array.from(fixture.nativeElement.querySelectorAll('input')) as HTMLInputElement[]).map(
      (input) => input.name,
    );
  }

  function buttons(): HTMLButtonElement[] {
    return Array.from(fixture.nativeElement.querySelectorAll('button')) as HTMLButtonElement[];
  }

  function buttonLabel(button: HTMLButtonElement): string {
    return (button.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  beforeEach(async () => {
    // The draft is persisted per tab, so every run starts from a clean one.
    sessionStorage.clear();

    await TestBed.configureTestingModule({
      imports: [BookingDetails],
      providers: [
        // The page reads the confirmed session from AuthService to decide whether
        // to offer sign-in or to carry on to the payment step, and holds the
        // selected slot through ApiService for a guest.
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

    fixture = TestBed.createComponent(BookingDetails);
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

  it('loads booking info correctly for the appointment flow', () => {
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
        user_id: '1',
      };
      return params[key] ?? null;
    };
    component.loadBookingInfo();

    expect(component.hasBookingInfo).toBe(true);
    expect(component.bookingInfo.doctorId).toBe(42);
    expect(component.showDoctorInfo).toBe(true);
    expect(component.showDateTime).toBe(true);
  });

  it('requires the reason id for the appointment flow', () => {
    const route = TestBed.inject(ActivatedRoute);
    (route.snapshot.queryParamMap as any).get = (key: string) => {
      const params: Record<string, string> = {
        doctorId: '42',
        doctorName: 'Dr Smith',
        speciality: 'Cardiology',
        date: '2026-10-15',
        startTime: '10:00',
        endTime: '10:30',
        duration: '30',
        user_id: '1',
      };
      return params[key] ?? null;
    };
    component.loadBookingInfo();

    expect(component.hasBookingInfo).toBe(false);
    expect(component.errorMessage).toBe('Booking information is incomplete.');
  });

  it('requires doctor, date and time for the appointment flow', () => {
    const route = TestBed.inject(ActivatedRoute);
    (route.snapshot.queryParamMap as any).get = (key: string) => {
      const params: Record<string, string> = {
        reasonId: '1',
      };
      return params[key] ?? null;
    };
    component.loadBookingInfo();

    expect(component.hasBookingInfo).toBe(false);
    expect(component.errorMessage).toBe('Booking information is incomplete.');
  });

  it('restores the appointment from the booking draft when the URL has none', () => {
    // No query parameters at all: a reload of the details page.
    bookingState.saveAppointment({
      doctorId: 42,
      doctorName: 'Dr Smith',
      speciality: 'Cardiology',
      reasonId: 1,
      date: '2026-10-15',
      startTime: '10:00',
      endTime: '10:30',
      duration: 30,
      user_id: 1,
    });

    component.loadBookingInfo();

    expect(component.hasBookingInfo).toBe(true);
    expect(component.bookingInfo.doctorId).toBe(42);
    expect(component.bookingInfo.date).toBe('2026-10-15');
    expect(component.bookingInfo.startTime).toBe('10:00');
  });

  it('prefills the patient form from the booking draft', () => {
    bookingState.saveAppointment({
      doctorId: 42,
      reasonId: 1,
      date: '2026-10-15',
      startTime: '10:00',
      endTime: '10:30',
    });
    bookingState.savePatient({
      firstName: 'Jane',
      lastName: 'Doe',
      email: 'jane@example.com',
      phone: '0612345678',
    });

    component.loadBookingInfo();

    expect(component.patientDetails.firstName).toBe('Jane');
    expect(component.patientDetails.email).toBe('jane@example.com');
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

    const route = TestBed.inject(ActivatedRoute);
    (route.snapshot.queryParamMap as any).get = (key: string) => {
      const params: Record<string, string> = {
        doctorId: '42',
        doctorName: 'Dr Smith',
        reasonId: '1',
        date: '2026-10-15',
        startTime: '10:00',
        endTime: '10:30',
      };
      return params[key] ?? null;
    };
    component.loadBookingInfo();

    expect(component.bookingInfo.doctorId).toBe(42);
    expect(component.bookingInfo.doctorName).toBe('Dr Smith');
    expect(component.bookingInfo.date).toBe('2026-10-15');
  });

  it('does not overwrite a form the patient already started filling', () => {
    bookingState.savePatient({
      firstName: 'Draft',
      lastName: 'Patient',
      email: 'draft@example.com',
      phone: '0100000000',
    });

    component.patientDetails = {
      firstName: 'Typed',
      lastName: '',
      email: '',
      phone: '',
    };
    component.loadBookingInfo();

    expect(component.patientDetails.firstName).toBe('Typed');
  });

  describe('the initial booking screen', () => {
    it('shows the selected consultation summary', () => {
      loadAppointment();
      fixture.detectChanges();

      const text = fixture.nativeElement.textContent as string;
      expect(text).toContain('Consultation Summary');
      expect(text).toContain('Dr Smith');
      expect(text).toContain('Cardiology');
      expect(text).toContain('Oct 15');
      expect(text).toContain('10:00 AM');
      expect(text).toContain('10:30 AM');
    });

    it('shows the sign-in interface with email, password and the two alternatives', () => {
      loadAppointment();
      fixture.detectChanges();

      const names = inputNames();
      expect(names).toContain('loginEmail');
      expect(names).toContain('loginPassword');

      const emailInput = fixture.nativeElement.querySelector('input[name="loginEmail"]') as HTMLInputElement;
      const passwordInput = fixture.nativeElement.querySelector('input[name="loginPassword"]') as HTMLInputElement;
      expect(emailInput.placeholder).toBe('Enter your email or username');
      expect(passwordInput.placeholder).toBe('Enter your password');

      const labels = buttons().map(buttonLabel);
      expect(labels.some((label) => label.includes('Login'))).toBe(true);
      expect(labels.some((label) => label.includes('Create Account'))).toBe(true);
      expect(labels.some((label) => label.includes('Continue as Guest'))).toBe(true);
    });

    it('does not require the patient details form before sign-in', () => {
      loadAppointment();
      fixture.detectChanges();

      const names = inputNames();
      expect(names).not.toContain('firstName');
      expect(names).not.toContain('lastName');
      expect(names).not.toContain('phone');
    });

    it('keeps the login button disabled until both fields are filled', () => {
      loadAppointment();
      fixture.detectChanges();

      const login = buttons().find((button) => buttonLabel(button).includes('Login')) as HTMLButtonElement;
      expect(login.disabled).toBe(true);

      component.loginEmail = 'jane@example.com';
      fixture.detectChanges();
      expect(login.disabled).toBe(true);

      component.loginPassword = 'secret';
      fixture.detectChanges();
      expect(login.disabled).toBe(false);
    });

    it('signs the patient in with the email and password on the screen', () => {
      loadAppointment();
      component.loginEmail = 'jane@example.com';
      component.loginPassword = 'secret';
      fixture.detectChanges();

      component.attemptLogin();

      const request = httpMock.expectOne('http://localhost:8000/api/auth/login/');
      expect(request.request.method).toBe('POST');
      expect(request.request.body).toEqual({ email: 'jane@example.com', password: 'secret' });
      request.flush({
        access: 'token',
        refresh: 'refresh-token',
        user: { pk: 7, email: 'jane@example.com', first_name: 'Jane', last_name: 'Doe' },
      });
      fixture.detectChanges();

      // A confirmed session replaces the sign-in interface with the patient form.
      expect(component.isAuthenticated).toBe(true);
      const names = inputNames();
      expect(names).toContain('firstName');
      expect(names).not.toContain('loginPassword');
    });

    it('reports a failed sign-in without leaving the screen', () => {
      const routerSpy = spyOn(component['router'], 'navigate');
      loadAppointment();
      component.loginEmail = 'jane@example.com';
      component.loginPassword = 'wrong';
      fixture.detectChanges();

      component.attemptLogin();

      const request = httpMock.expectOne('http://localhost:8000/api/auth/login/');
      request.flush(
        { non_field_errors: ['Unable to log in with provided credentials.'] },
        { status: 400, statusText: 'Bad Request' },
      );

      expect(component.loginError).toBeTruthy();
      expect(component.isAuthenticated).toBe(false);
      expect(routerSpy).not.toHaveBeenCalled();
    });

    it('sends the patient to the registration page, keeping the appointment', () => {
      const routerSpy = spyOn(component['router'], 'navigate');
      loadAppointment();

      component.selectAuthChoice('register');

      expect(routerSpy).toHaveBeenCalledWith(['/booking/register']);
      expect(bookingState.getDraft().appointment?.doctorId).toBe(APPOINTMENT.doctorId);
    });

    it('starts a guest booking from the initial screen', () => {
      loadAppointment();

      component.selectAuthChoice('guest');

      expect(component.guestMode).toBe(true);
      fixture.detectChanges();
      const names = inputNames();
      expect(names).toContain('guestFirstName');
      expect(names).toContain('guestCountry');
      expect(names).toContain('guestWhatsapp');
    });

    it('does not show the sign-in interface to a patient who is already signed in', () => {
      loadAppointment();
      authenticate();
      fixture.detectChanges();

      const names = inputNames();
      expect(names).not.toContain('loginEmail');
      expect(names).toContain('firstName');
    });
  });

  describe('the patient details form after sign-in', () => {
    it('forwards reasonId to payment without the reason name or assignment method', () => {
      const routerSpy = spyOn(component['router'], 'navigate');
      completeTheForm();
      authenticate();
      component.continueToPayment();

      const call = routerSpy.calls.mostRecent();
      const queryParams = (call.args[1] as any).queryParams as Record<string, unknown>;

      // Patient identity travels in the booking draft, not in the URL.
      expect(queryParams['firstName']).toBeUndefined();
      expect(queryParams['lastName']).toBeUndefined();
      expect(queryParams['email']).toBeUndefined();
      expect(queryParams['phone']).toBeUndefined();

      // The appointment selection is still forwarded for the payment page.
      expect(queryParams['doctorId']).toBe(APPOINTMENT.doctorId);
      expect(queryParams['reasonId']).toBe(APPOINTMENT.reasonId);
      expect(queryParams['date']).toBe(APPOINTMENT.date);
      expect(queryParams['startTime']).toBe(APPOINTMENT.startTime);
      expect(queryParams['endTime']).toBe(APPOINTMENT.endTime);
      expect(queryParams['duration']).toBe(APPOINTMENT.duration);
      expect(queryParams['user_id']).toBe(APPOINTMENT.user_id);

      // The reason name and assignment method are never part of the handoff.
      expect(queryParams['reason']).toBeUndefined();
      expect(queryParams['assignmentMethod']).toBeUndefined();
    });

    it('persists patient details in the booking draft before payment', () => {
      const routerSpy = spyOn(component['router'], 'navigate');
      completeTheForm();
      authenticate();
      component.continueToPayment();

      const draft = bookingState.getDraft();
      expect(draft.patient).toEqual(PATIENT);
      expect(draft.appointment?.doctorId).toBe(42);
      expect(bookingState.isComplete()).toBe(true);
    });

    it('does not navigate when the patient form is incomplete', () => {
      const routerSpy = spyOn(component['router'], 'navigate');
      completeTheForm();
      component.patientDetails = {
        firstName: 'Jane',
        lastName: '',
        email: 'jane@example.com',
        phone: '0612345678',
      };
      component.continueToPayment();

      expect(routerSpy).not.toHaveBeenCalled();
      expect(bookingState.getDraft().patient?.lastName).toBeUndefined();
    });

    it('moves straight to payment when the session is already confirmed', () => {
      const routerSpy = spyOn(component['router'], 'navigate');
      completeTheForm();
      authenticate();

      component.continueToPayment();

      const call = routerSpy.calls.mostRecent();
      expect(call.args[0]).toEqual(['/booking/payment']);

      const queryParams = (call.args[1] as any).queryParams as Record<string, unknown>;
      // Appointment still handed over...
      expect(queryParams['doctorId']).toBe(APPOINTMENT.doctorId);
      expect(queryParams['reasonId']).toBe(APPOINTMENT.reasonId);
      expect(queryParams['date']).toBe(APPOINTMENT.date);
      expect(queryParams['startTime']).toBe(APPOINTMENT.startTime);
      // ...and no patient identity in the URL.
      expect(queryParams['firstName']).toBeUndefined();
      expect(queryParams['lastName']).toBeUndefined();
      expect(queryParams['email']).toBeUndefined();
      expect(queryParams['phone']).toBeUndefined();
    });

    it('reads the signed-in name from the confirmed session, not from the draft', () => {
      bookingState.savePatient({ firstName: 'Draft', lastName: 'Patient' });

      expect(component.isAuthenticated).toBe(false);
      expect(component.signedInName).toBeNull();

      authenticate();

      expect(component.signedInName).toBe('Jane Doe');
    });

    it('restores what the patient already entered when the page is revisited', () => {
      // Simulates returning from the sign-in page: the draft the
      // details page wrote is read back into the form, so nothing is re-typed.
      completeTheForm();
      authenticate();
      component.continueToPayment();

      const fresh = TestBed.createComponent(BookingDetails);
      fresh.componentInstance.loadBookingInfo();

      expect(fresh.componentInstance.patientDetails).toEqual(PATIENT);
      expect(fresh.componentInstance.bookingInfo.reasonId).toBe(APPOINTMENT.reasonId);
    });
  });

  describe('reusing the authenticated profile', () => {
    /** A profile as the login response carries it, phone included. */
    const PROFILE = {
      pk: 7,
      email: 'jane@example.com',
      first_name: 'Jane',
      last_name: 'Doe',
      mobile_phone_number: '0612345678',
    };

    /** Signs the patient in through the on-screen sign-in interface. */
    function signInWithProfile(profile: Record<string, unknown>): void {
      component.loginEmail = 'jane@example.com';
      component.loginPassword = 'secret';
      component.attemptLogin();

      const request = httpMock.expectOne('http://localhost:8000/api/auth/login/');
      request.flush({ access: 'token', refresh: 'refresh-token', user: profile });
    }

    it('populates the form from the profile after a successful sign-in', () => {
      loadAppointment();

      signInWithProfile(PROFILE);

      expect(component.isAuthenticated).toBe(true);
      expect(component.patientDetails).toEqual({
        firstName: 'Jane',
        lastName: 'Doe',
        email: 'jane@example.com',
        phone: '0612345678',
      });
    });

    it('prefers the profile over stale draft values after sign-in', () => {
      // Data an earlier guest attempt left in the draft.
      bookingState.savePatient({
        firstName: 'Stale',
        lastName: 'Guest',
        email: 'stale@example.com',
        phone: '0000000000',
      });
      loadAppointment();

      // The draft prefilled the form before sign-in...
      expect(component.patientDetails.firstName).toBe('Stale');

      signInWithProfile(PROFILE);

      // ...and the signed-in patient's own profile replaces it.
      expect(component.patientDetails).toEqual({
        firstName: 'Jane',
        lastName: 'Doe',
        email: 'jane@example.com',
        phone: '0612345678',
      });
    });

    it('fills profile gaps from the booking draft after sign-in', () => {
      bookingState.savePatient({
        firstName: 'Draft',
        lastName: 'Patient',
        email: 'draft@example.com',
        phone: '0612345678',
      });
      loadAppointment();

      // The profile carries no phone number, so the draft supplies it.
      signInWithProfile({
        pk: 7,
        email: 'jane@example.com',
        first_name: 'Jane',
        last_name: 'Doe',
      });

      expect(component.patientDetails).toEqual({
        firstName: 'Jane',
        lastName: 'Doe',
        email: 'jane@example.com',
        phone: '0612345678',
      });
    });

    it('prefills the form from the profile when the page loads signed in', () => {
      bookingState.savePatient({
        firstName: 'Stale',
        lastName: 'Guest',
        email: 'stale@example.com',
        phone: '0000000000',
      });
      Object.defineProperty(component['auth'], 'state', {
        get: () => 'authenticated',
        configurable: true,
      });
      Object.defineProperty(component['auth'], 'currentUser', {
        get: () => PROFILE,
        configurable: true,
      });

      loadAppointment();

      expect(component.patientDetails).toEqual({
        firstName: 'Jane',
        lastName: 'Doe',
        email: 'jane@example.com',
        phone: '0612345678',
      });
    });

    it('does not overwrite details the patient already entered', () => {
      Object.defineProperty(component['auth'], 'state', {
        get: () => 'authenticated',
        configurable: true,
      });
      Object.defineProperty(component['auth'], 'currentUser', {
        get: () => PROFILE,
        configurable: true,
      });
      loadAppointment();

      const typed = {
        firstName: 'Typed',
        lastName: 'By Hand',
        email: 'typed@example.com',
        phone: '0612345678',
      };
      component.patientDetails = { ...typed };

      // A reload re-runs the prefill; typed values must survive it.
      component.loadBookingInfo();

      expect(component.patientDetails).toEqual(typed);
    });
  });

  describe('booking as a guest', () => {
    function fillGuestForm(): void {
      component.guestDetails = {
        firstName: 'Jane',
        lastName: 'Doe',
        email: 'jane@example.com',
        country: 'Switzerland',
        city: 'Geneva',
        phoneNumber: '+41791234567',
        communicationMethod: 'whatsapp',
      };
    }

    function enterGuestMode(): void {
      loadAppointment();
      component.selectAuthChoice('guest');
    }

    it('offers the guest choice on the initial screen', () => {
      loadAppointment();
      fixture.detectChanges();

      const guestButtons = buttons().filter((button) =>
        buttonLabel(button).includes('Continue as Guest'),
      );

      expect(guestButtons.length).toBe(1);
      // The one that is there must be usable.
      expect(guestButtons[0].disabled).toBe(false);
    });

    it('collects the guest details in one form, without a second copy', () => {
      enterGuestMode();
      fixture.detectChanges();

      const names = inputNames();
      ['guestFirstName', 'guestLastName', 'guestEmail', 'guestCountry', 'guestCity', 'guestWhatsapp'].forEach(
        (name) => {
          expect(names.filter((candidate) => candidate === name).length).toBe(1);
        },
      );

      // The preferred contact method is a select, not an input.
      const channels = Array.from(
        fixture.nativeElement.querySelectorAll('select'),
      ) as HTMLSelectElement[];
      expect(channels.map((select) => select.name).filter((name) => name === 'guestChannel').length).toBe(1);
    });

    it('has no hold-my-time interaction in the guest flow', () => {
      enterGuestMode();
      fillGuestForm();
      fixture.detectChanges();

      const text = fixture.nativeElement.textContent as string;
      expect(text).not.toContain('Hold My Time');
      expect(text).not.toContain('Back to sign-in options');
    });

    it('offers exactly one action once the guest details are complete', () => {
      enterGuestMode();
      fillGuestForm();
      fixture.detectChanges();

      const visible = buttons().filter((button) => button.offsetParent !== null);

      // The guest form's own button, and no generic second Continue beside it.
      const continues = visible.filter((button) => buttonLabel(button) === 'Continue');
      expect(continues.length).toBe(0);

      const toPayment = visible.filter((button) =>
        buttonLabel(button).includes('Continue to Payment'),
      );
      expect(toPayment.length).toBe(1);
      expect(toPayment[0].disabled).toBe(false);
    });

    it('starts the guest form from the stored guest draft', () => {
      bookingState.saveGuest({
        firstName: 'Jane',
        lastName: 'Doe',
        email: 'jane@example.com',
        country: 'Switzerland',
        phoneNumber: '+41791234567',
      });

      loadAppointment();
      component.selectAuthChoice('guest');

      expect(component.guestDetails.firstName).toBe('Jane');
      expect(component.guestDetails.phoneNumber).toBe('+41791234567');
    });

    it('requires the guest details before continuing', () => {
      enterGuestMode();
      component.guestDetails = { ...component.guestDetails, country: '', phoneNumber: '' };

      component.continueToPayment();

      expect(component.canContinueAsGuest).toBe(false);
      expect(component.guestError).toBeTruthy();
      const routerSpy = spyOn(component['router'], 'navigate');
      component.continueToPayment();
      expect(routerSpy).not.toHaveBeenCalled();
    });

    it('saves the guest details and continues to payment without a hold', () => {
      const routerSpy = spyOn(component['router'], 'navigate');
      enterGuestMode();
      fillGuestForm();

      component.continueToPayment();

      // No slot is held: the page moves straight on.
      httpMock.expectNone('http://localhost:8000/api/guest/reservations/');
      expect(routerSpy).toHaveBeenCalledWith(['/booking/payment'], { state: { isGuest: true } });

      // The guest details are in the draft, together with the appointment
      // the payment step restores.
      const guest = bookingState.getDraft().guest ?? {};
      expect(guest.firstName).toBe('Jane');
      expect(guest.lastName).toBe('Doe');
      expect(guest.email).toBe('jane@example.com');
      expect(guest.country).toBe('Switzerland');
      expect(guest.phoneNumber).toBe('+41791234567');
      expect(bookingState.getDraft().appointment?.doctorId).toBe(APPOINTMENT.doctorId);
    });

    it('sends no patient detail in the navigation state', () => {
      const routerSpy = spyOn(component['router'], 'navigate');
      enterGuestMode();
      fillGuestForm();

      component.continueToPayment();

      const [, options] = routerSpy.calls.mostRecent().args as [
        unknown[],
        Record<string, unknown>,
      ];
      expect(JSON.stringify(options['state'])).not.toContain('jane@example.com');
      expect(JSON.stringify(options['state'])).not.toContain('Doe');
      // And nothing in a URL.
      expect(options['queryParams']).toBeUndefined();
    });

    it('explains that the country is missing rather than continuing', () => {
      const routerSpy = spyOn(component['router'], 'navigate');
      enterGuestMode();
      fillGuestForm();
      component.guestDetails.country = '';

      component.continueToPayment();

      expect(routerSpy).not.toHaveBeenCalled();
      expect(component.guestError).toContain('country');
    });

    it('explains that a WhatsApp number is missing rather than continuing', () => {
      const routerSpy = spyOn(component['router'], 'navigate');
      enterGuestMode();
      fillGuestForm();
      component.guestDetails.phoneNumber = '';

      component.continueToPayment();

      expect(routerSpy).not.toHaveBeenCalled();
      expect(component.guestError).toContain('WhatsApp');
    });
  });

  describe('appointment timezone display', () => {
    function timeZoneText(): string | null {
      const el = fixture.nativeElement.querySelector('[data-testid="appointment-timezone"]');
      return el ? (el.textContent as string).trim() : null;
    }

    it('shows the selected timezone from the draft beside the unchanged time', () => {
      bookingState.saveAppointment({ ...APPOINTMENT, specialityId: null, timeZone: 'America/New_York' });
      loadAppointment();
      fixture.detectChanges();

      expect(component.timeZone).toBe('America/New_York');
      expect(timeZoneText()).toBe('America/New_York');
      expect(fixture.nativeElement.textContent).toContain('10:00 AM – 10:30 AM');
    });

    it('shows no timezone label when the draft has none', () => {
      loadAppointment();
      fixture.detectChanges();

      expect(timeZoneText()).toBeNull();
    });
  });
});
