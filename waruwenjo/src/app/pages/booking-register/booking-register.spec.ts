import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { of, throwError } from 'rxjs';

import { BookingRegister } from './booking-register';
import { AuthError, AuthFailureReason, AuthService } from '../../core/services/auth.service';
import { BookingStateService } from '../../core/services/booking-state.service';

const REGISTER_DETAIL = 'A verification email has been sent to your email address.';

function authError(reason: AuthFailureReason, message: string): AuthError {
  return new AuthError(reason, message);
}

describe('BookingRegister', () => {
  let component: BookingRegister;
  let fixture: ComponentFixture<BookingRegister>;
  let auth: AuthService;
  let bookingState: BookingStateService;
  let router: { navigate: jasmine.Spy };
  let spiedMethods: Set<string>;

  /**
   * Spy an AuthService method the first time it is used in a test, and
   * reconfigure the same spy afterwards, because Jasmine refuses to attach a
   * second spy to a method that already has one.
   */
  function stub(method: 'getAuthConfig' | 'register', value: unknown): jasmine.Spy {
    if (!spiedMethods.has(method)) {
      spyOn(auth, method as never);
      spiedMethods.add(method);
    }
    return (auth as unknown as Record<string, jasmine.Spy>)[method].and.returnValue(value);
  }

  beforeEach(async () => {
    spiedMethods = new Set<string>();
    sessionStorage.clear();

    router = { navigate: jasmine.createSpy('navigate') };

    await TestBed.configureTestingModule({
      imports: [BookingRegister],
      providers: [provideHttpClient(), { provide: Router, useValue: router }],
    }).compileComponents();

    fixture = TestBed.createComponent(BookingRegister);
    component = fixture.componentInstance;
    auth = TestBed.inject(AuthService);
    bookingState = TestBed.inject(BookingStateService);
    // Keep ngOnInit free of real HTTP calls.
    stub('getAuthConfig', of({ registration_enabled: true, force_temporary_patients: false }));
    fixture.detectChanges();
  });

  afterEach(() => {
    sessionStorage.clear();
  });

  function fillForm(): void {
    component.firstName = 'Jane';
    component.lastName = 'Doe';
    component.email = 'jane@example.com';
    component.password = 'patient-password';
    component.confirmPassword = 'patient-password';
  }

  describe('the registration request', () => {
    it('uses the backend registration endpoint with its actual field names', () => {
      stub('register', of({ detail: REGISTER_DETAIL }));

      fillForm();
      component.submit();

      expect(auth.register).toHaveBeenCalledWith({
        email: 'jane@example.com',
        password1: 'patient-password',
        password2: 'patient-password',
        first_name: 'Jane',
        last_name: 'Doe',
      });
    });

    it('reuses the patient details already given on the booking-details step', () => {
      stub('getAuthConfig', of({ registration_enabled: true, force_temporary_patients: false }));
      bookingState.savePatient({
        firstName: 'Jane',
        lastName: 'Doe',
        email: 'jane@example.com',
        phone: '0612345678',
      });

      const fresh = TestBed.createComponent(BookingRegister);
      fresh.detectChanges();

      expect(fresh.componentInstance.firstName).toBe('Jane');
      expect(fresh.componentInstance.lastName).toBe('Doe');
      expect(fresh.componentInstance.email).toBe('jane@example.com');
    });

    it('trims the values it sends', () => {
      stub('register', of({ detail: REGISTER_DETAIL }));

      component.firstName = '  Jane  ';
      component.lastName = '  Doe  ';
      component.email = '  jane@example.com  ';
      component.password = 'patient-password';
      component.confirmPassword = 'patient-password';
      component.submit();

      expect(auth.register).toHaveBeenCalledWith({
        email: 'jane@example.com',
        password1: 'patient-password',
        password2: 'patient-password',
        first_name: 'Jane',
        last_name: 'Doe',
      });
    });

    it('still offers the form when the config cannot be read', () => {
      stub('getAuthConfig', throwError(() => authError('network', 'offline')));

      const fresh = TestBed.createComponent(BookingRegister);
      fresh.detectChanges();

      expect(fresh.componentInstance.configLoaded).toBe(true);
    });
  });

  describe('what registration means', () => {
    it('sends a newly registered patient straight to the payment step', () => {
      stub('register', of({ access: 'access-token', refresh: 'refresh-token' }));

      fillForm();
      component.submit();

      expect(router.navigate).toHaveBeenCalledWith(['/booking/payment']);
    });

    it('sends a duplicate-email registration to sign in without authenticating', () => {
      stub('register', of({ detail: REGISTER_DETAIL }));

      fillForm();
      component.submit();

      // No tokens in the response: the patient already has an account, so they
      // are sent to sign in and are never reported as authenticated.
      expect(router.navigate).toHaveBeenCalledWith(['/booking/login']);
      expect(auth.state).not.toBe('authenticated');
      expect(auth.currentUser).toBeNull();
    });

    it('navigates to the payment step and keeps the booking draft', () => {
      stub('register', of({ access: 'access-token', refresh: 'refresh-token' }));
      bookingState.saveAppointment({
        doctorId: 42,
        reasonId: 1,
        date: '2026-10-15',
        startTime: '10:00',
        endTime: '10:30',
      });

      fillForm();
      component.submit();

      expect(router.navigate).toHaveBeenCalledWith(['/booking/payment']);
      expect(bookingState.getDraft().appointment?.doctorId).toBe(42);
      expect(bookingState.getDraft().patient?.email).toBe('jane@example.com');
    });

    it('drops the passwords from memory once the account exists', () => {
      stub('register', of({ access: 'access-token', refresh: 'refresh-token' }));

      fillForm();
      component.submit();

      expect(component.password).toBe('');
      expect(component.confirmPassword).toBe('');
    });
  });

  describe('error handling', () => {
    it('shows a readable message when registration is disabled', () => {
      stub('register', throwError(() => authError('registration_disabled', 'Registration is currently disabled.')));

      fillForm();
      component.submit();

      expect(component.errorMessage).toContain('not being accepted');
      expect(router.navigate).not.toHaveBeenCalled();
    });

    it('shows a readable message on a server failure and keeps the draft', () => {
      stub('register', throwError(() => authError('server', 'boom')));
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

      fillForm();
      component.submit();

      expect(component.errorMessage).toContain('Something went wrong');
      // A failed registration never discards the booking.
      expect(bookingState.isComplete()).toBe(true);
    });

    it('never shows a raw backend error to the patient', () => {
      stub('register', throwError(() => authError('unknown', 'AUTH: user with this email already exists')));

      fillForm();
      component.submit();

      expect(component.errorMessage).toBe('Unable to create your account. Please try again.');
      expect(component.errorMessage).not.toContain('AUTH:');
      expect(component.errorMessage).not.toContain('already exists');
    });
  });

  describe('form validation', () => {
    it('requires both passwords to match', () => {
      component.firstName = 'Jane';
      component.lastName = 'Doe';
      component.email = 'jane@example.com';
      component.password = 'patient-password';
      component.confirmPassword = 'different-password';

      expect(component.passwordsMatch).toBe(false);
      expect(component.canSubmit).toBe(false);
    });

    it('requires every field', () => {
      expect(component.canSubmit).toBe(false);

      component.firstName = 'Jane';
      expect(component.canSubmit).toBe(false);

      component.lastName = 'Doe';
      component.email = 'jane@example.com';
      expect(component.canSubmit).toBe(false);

      component.password = 'patient-password';
      expect(component.canSubmit).toBe(false);

      component.confirmPassword = 'patient-password';
      expect(component.canSubmit).toBe(true);
    });
  });

  describe('navigation out of the registration step', () => {
    it('sends the patient to sign in, keeping the draft', () => {
      bookingState.savePatient({
        firstName: 'Jane',
        lastName: 'Doe',
        email: 'jane@example.com',
        phone: '0612345678',
      });

      component.goToLogin();

      expect(router.navigate).toHaveBeenCalledWith(['/booking/login']);
      // The draft is read from and left untouched by this page.
      expect(bookingState.getDraft().patient?.email).toBe('jane@example.com');
    });

    it('returns to the payment step, keeping the draft', () => {
      bookingState.saveAppointment({
        doctorId: 42,
        reasonId: 1,
        date: '2026-10-15',
        startTime: '10:00',
        endTime: '10:30',
      });

      component.goBackToPayment();

      expect(router.navigate).toHaveBeenCalledWith(['/booking/payment']);
      expect(bookingState.getDraft().appointment?.doctorId).toBe(42);
    });
  });
});
