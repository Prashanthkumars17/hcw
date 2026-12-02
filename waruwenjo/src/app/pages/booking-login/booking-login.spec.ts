import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { of, throwError } from 'rxjs';

import { BookingLogin } from './booking-login';
import { AuthError, AuthFailureReason, AuthService } from '../../core/services/auth.service';
import { BookingStateService } from '../../core/services/booking-state.service';

const PATIENT = { pk: 7, email: 'jane@example.com', first_name: 'Jane' };

function authError(reason: AuthFailureReason, message: string): AuthError {
  return new AuthError(reason, message);
}

describe('BookingLogin', () => {
  let component: BookingLogin;
  let fixture: ComponentFixture<BookingLogin>;
  let auth: AuthService;
  let bookingState: BookingStateService;
  let router: { navigate: jasmine.Spy };
  let spiedMethods: Set<string>;

  /**
   * Spy an AuthService method the first time it is used in a test, and
   * reconfigure the same spy afterwards.
   *
   * Jasmine refuses to spy on a method that already has a spy attached, and the
   * same method is often stubbed once in setup and again for a specific error
   * case. This keeps a single spy per method per test.
   */
  function stub(
    method: 'getAuthConfig' | 'sendVerificationCode' | 'loginWithCode' | 'login',
    value: unknown,
  ): jasmine.Spy {
    if (!spiedMethods.has(method)) {
      spyOn(auth, method as never);
      spiedMethods.add(method);
    }
    return (auth as unknown as Record<string, jasmine.Spy>)[method].and.returnValue(value);
  }

  /** The backend reports which sign-in methods are actually available. */
  function configFlags(flags: Record<string, unknown> = {}): unknown {
    return {
      registration_enabled: true,
      disable_password_login: false,
      enable_patient_password_login: false,
      force_temporary_patients: false,
      ...flags,
    };
  }

  beforeEach(async () => {
    spiedMethods = new Set<string>();
    sessionStorage.clear();

    router = { navigate: jasmine.createSpy('navigate') };

    await TestBed.configureTestingModule({
      imports: [BookingLogin],
      providers: [provideHttpClient(), { provide: Router, useValue: router }],
    }).compileComponents();

    fixture = TestBed.createComponent(BookingLogin);
    component = fixture.componentInstance;
    auth = TestBed.inject(AuthService);
    bookingState = TestBed.inject(BookingStateService);
    // Keep ngOnInit free of real HTTP calls: password login is off by default.
    stub('getAuthConfig', of(configFlags()));
    fixture.detectChanges();
  });

  afterEach(() => {
    sessionStorage.clear();
  });

  describe('defaults', () => {
    it('starts in the verification-code mode, because password login is off by default', () => {
      expect(component.mode).toBe('code');
      expect(component.codeSent).toBe(false);
      expect(component.canSubmitCode).toBe(false);
    });

    it('offers the password mode when the backend enables it', () => {
      stub('getAuthConfig', of(configFlags({ enable_patient_password_login: true })));

      const fresh = TestBed.createComponent(BookingLogin);
      fresh.detectChanges();

      expect(fresh.componentInstance.mode).toBe('password');
    });

    it('keeps the code mode when the config cannot be read', () => {
      stub('getAuthConfig', throwError(() => authError('network', 'offline')));

      const fresh = TestBed.createComponent(BookingLogin);
      fresh.detectChanges();

      expect(fresh.componentInstance.mode).toBe('code');
      expect(fresh.componentInstance.configLoaded).toBe(true);
    });

    it('switches to the password mode', () => {
      component.switchMode('password');

      expect(component.isPasswordMode).toBe(true);
      expect(component.canSubmitPassword).toBe(false);
    });
  });

  describe('the email-code sign-in path', () => {
    it('requests a code and then authenticates with it', () => {
      stub('sendVerificationCode', of({ detail: 'ok', auth_token: 'auth-token-value' }));
      stub('loginWithCode', of({ status: 'authenticated', user: PATIENT }));

      component.email = 'jane@example.com';

      component.requestVerificationCode();

      expect(auth.sendVerificationCode).toHaveBeenCalledWith('jane@example.com');
      expect(component.codeSent).toBe(true);
      expect(component.canSubmitCode).toBe(false);

      component.verificationCode = '123456';
      component.submitVerificationCode();

      expect(auth.loginWithCode).toHaveBeenCalledWith({
        auth_token: 'auth-token-value',
        verification_code: '123456',
      });
      expect(router.navigate).toHaveBeenCalledWith(['/booking/payment']);
    });

    it('clears the code from memory once the patient is signed in', () => {
      stub('sendVerificationCode', of({ detail: 'ok', auth_token: 'auth-token-value' }));
      stub('loginWithCode', of({ status: 'authenticated', user: PATIENT }));

      component.email = 'jane@example.com';
      component.requestVerificationCode();
      component.verificationCode = '123456';
      component.submitVerificationCode();

      expect(component.verificationCode).toBe('');
      expect(component.errorMessage).toBeNull();
    });

    it('keeps the booking draft intact', () => {
      stub('sendVerificationCode', of({ detail: 'ok', auth_token: 'auth-token-value' }));
      stub('loginWithCode', of({ status: 'authenticated', user: PATIENT }));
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

      component.email = 'jane@example.com';
      component.requestVerificationCode();
      component.verificationCode = '123456';
      component.submitVerificationCode();

      expect(bookingState.getDraft().appointment?.doctorId).toBe(42);
      expect(bookingState.getDraft().patient?.firstName).toBe('Jane');
      expect(bookingState.isComplete()).toBe(true);
    });

    it('prefills the email from the booking draft', () => {
      bookingState.savePatient({ firstName: 'Jane', email: 'jane@example.com' });

      const fresh = TestBed.createComponent(BookingLogin);
      fresh.detectChanges();

      expect(fresh.componentInstance.email).toBe('jane@example.com');
    });

    it('shows a readable message and stays on the page when the address is unknown', () => {
      stub('sendVerificationCode', of({ detail: 'Verification code sent successfully' }));
      component.email = 'unknown@example.com';

      component.requestVerificationCode();

      expect(component.codeSent).toBe(false);
      expect(component.errorMessage).toContain('could not send a code');
      expect(router.navigate).not.toHaveBeenCalled();
    });

    it('keeps the code step so a wrong code can be retyped', () => {
      stub('sendVerificationCode', of({ detail: 'ok', auth_token: 'auth-token-value' }));
      stub('loginWithCode', throwError(() => authError('invalid_verification_code', 'Invalid verification_code')));

      component.email = 'jane@example.com';
      component.requestVerificationCode();
      component.verificationCode = '000000';
      component.submitVerificationCode();

      // The auth token is still good, so the patient can simply retype the code.
      expect(component.errorMessage).toContain('not correct');
      expect(component.codeSent).toBe(true);
      expect(router.navigate).not.toHaveBeenCalled();
    });

    it('resets the code step when the backend rejects the auth token itself', () => {
      stub('sendVerificationCode', of({ detail: 'ok', auth_token: 'auth-token-value' }));
      stub('loginWithCode', throwError(() => authError('invalid_auth_token', 'Invalid auth_token')));

      component.email = 'jane@example.com';
      component.requestVerificationCode();
      component.verificationCode = '000000';
      component.submitVerificationCode();

      // That token is dead, so a fresh code has to be requested.
      expect(component.codeSent).toBe(false);
      expect(component.verificationCode).toBe('');
      expect(router.navigate).not.toHaveBeenCalled();
    });

    it('does not claim to be signed in when the backend still wants a code', () => {
      stub('sendVerificationCode', of({ detail: 'ok', auth_token: 'auth-token-value' }));
      stub('loginWithCode', of({ status: 'verification_required', message: 'Verification code sent.' }));

      component.email = 'jane@example.com';
      component.requestVerificationCode();
      component.verificationCode = '123456';
      component.submitVerificationCode();

      expect(router.navigate).not.toHaveBeenCalled();
      expect(component.errorMessage).toBeTruthy();
    });

    it('shows a readable message when sending the code fails', () => {
      stub('sendVerificationCode', throwError(() => authError('network', 'offline')));

      component.email = 'jane@example.com';
      component.requestVerificationCode();

      expect(component.errorMessage).toContain('could not reach the server');
      expect(component.isSubmitting).toBe(false);
    });

    it('offers to start over once a code has been sent', () => {
      stub('sendVerificationCode', of({ detail: 'ok', auth_token: 'auth-token-value' }));

      component.email = 'jane@example.com';
      component.requestVerificationCode();

      component.resetVerificationCode();

      expect(component.codeSent).toBe(false);
      expect(component.verificationCode).toBe('');
    });
  });

  describe('the password sign-in path', () => {
    it('uses the backend login endpoint', () => {
      stub('login', of(PATIENT));

      component.switchMode('password');
      component.email = 'jane@example.com';
      component.password = 'patient-password';
      component.submitPassword();

      expect(auth.login).toHaveBeenCalledWith({
        email: 'jane@example.com',
        password: 'patient-password',
      });
      expect(router.navigate).toHaveBeenCalledWith(['/booking/payment']);
    });

    it('shows a readable message and keeps the draft on a bad password', () => {
      bookingState.savePatient({ firstName: 'Jane', email: 'jane@example.com' });
      stub('login', throwError(() => authError('invalid_credentials', 'Unable to log in with provided credentials.')));

      component.switchMode('password');
      component.email = 'jane@example.com';
      component.password = 'wrong-password';
      component.submitPassword();

      expect(component.errorMessage).toBeTruthy();
      expect(component.errorMessage).not.toContain('Unable to log in');
      expect(router.navigate).not.toHaveBeenCalled();
      // An ordinary login failure never discards the booking.
      expect(bookingState.getDraft().patient?.email).toBe('jane@example.com');
    });

    it('clears the password from memory once the patient is signed in', () => {
      stub('login', of(PATIENT));

      component.switchMode('password');
      component.email = 'jane@example.com';
      component.password = 'patient-password';
      component.submitPassword();

      expect(component.password).toBe('');
    });
  });

  describe('navigation', () => {
    it('goes to registration without touching the draft', () => {
      bookingState.saveAppointment({
        doctorId: 42,
        reasonId: 1,
        date: '2026-10-15',
        startTime: '10:00',
        endTime: '10:30',
      });

      component.goToRegister();

      expect(router.navigate).toHaveBeenCalledWith(['/booking/register']);
      expect(bookingState.getDraft().appointment?.doctorId).toBe(42);
    });

    it('returns to payment without touching the draft', () => {
      bookingState.savePatient({ firstName: 'Jane', email: 'jane@example.com' });

      component.goBackToPayment();

      expect(router.navigate).toHaveBeenCalledWith(['/booking/payment']);
      expect(bookingState.getDraft().patient?.email).toBe('jane@example.com');
    });
  });

  describe('submission guards', () => {
    it('does nothing without an email', () => {
      stub('sendVerificationCode', of({ detail: 'ok', auth_token: 'auth-token-value' }));

      component.requestVerificationCode();

      expect(auth.sendVerificationCode).not.toHaveBeenCalled();
    });

    it('does nothing without a code', () => {
      stub('loginWithCode', of({ status: 'authenticated', user: PATIENT }));
      component.codeSent = true;

      component.submitVerificationCode();

      expect(auth.loginWithCode).not.toHaveBeenCalled();
    });

    it('does nothing without a password', () => {
      stub('login', of(PATIENT));
      component.switchMode('password');
      component.email = 'jane@example.com';

      component.submitPassword();

      expect(auth.login).not.toHaveBeenCalled();
    });
  });
});
