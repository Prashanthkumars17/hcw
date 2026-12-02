import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController, TestRequest } from '@angular/common/http/testing';

import { AuthService, AuthError, AuthFailureReason, authErrorMessage } from './auth.service';
import { ACCESS_TOKEN_KEY, REFRESH_TOKEN_KEY, TokenStorageService } from './token-storage.service';
import { AuthConfig, AuthUser } from '../models/auth.model';

const API = 'http://localhost:8000/api';
const LOGIN_URL = `${API}/auth/login/`;
const REGISTER_URL = `${API}/auth/registration/`;
const SEND_CODE_URL = `${API}/auth/send-verification-code/`;
const TOKEN_URL = `${API}/auth/token/`;
const REFRESH_URL = `${API}/auth/token/refresh/`;
const LOGOUT_URL = `${API}/auth/logout/`;
const USER_URL = `${API}/auth/user/`;
const HANDOFF_URL = `${API}/auth/handoff/`;
const CONFIG_URL = `${API}/config/`;
const VERIFY_EMAIL_URL = `${API}/auth/verify-email/`;
const PASSWORD_RESET_URL = `${API}/auth/password/reset/`;
const PASSWORD_RESET_CONFIRM_URL = `${API}/auth/password/reset/confirm/`;

const PATIENT: AuthUser = {
  pk: 7,
  email: 'jane@example.com',
  first_name: 'Jane',
  last_name: 'Doe',
  mobile_phone_number: '+33612345678',
  timezone: 'Europe/Paris',
  temporary: false,
  is_practitioner: false,
};

const TOKENS = { access: 'access-token-value', refresh: 'refresh-token-value' };

function authError(error: unknown): AuthError {
  if (!(error instanceof AuthError)) {
    throw new Error(`Expected an AuthError, received: ${String(error)}`);
  }
  return error;
}

/** Deliver a transport failure the way the browser reports an unreachable backend. */
function failNetwork(request: TestRequest): void {
  request.error(new ErrorEvent('error'), { status: 0, statusText: 'Network error' });
}

/**
 * Let the pending promise continuations run.
 *
 * `restoreSession()` uses async/await, so the follow-up request is issued one
 * microtask after the previous response is flushed. Without this drain,
 * `expectOne` would look for a request the service has not issued yet.
 */
function drainTasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('AuthService', () => {
  let service: AuthService;
  let httpMock: HttpTestingController;
  let tokenStorage: TokenStorageService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      // provideHttpClientTesting() only swaps the HttpBackend, so HttpClient
      // itself has to be provided as well.
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });

    httpMock = TestBed.inject(HttpTestingController);
    tokenStorage = TestBed.inject(TokenStorageService);
    service = TestBed.inject(AuthService);

    sessionStorage.clear();
    localStorage.clear();
  });

  afterEach(() => {
    httpMock.verify();
    sessionStorage.clear();
    localStorage.clear();
  });

  describe('initial state', () => {
    it('starts unknown and anonymous, with no claim of authentication from a stored token alone', () => {
      // A token pair written by a previous page load must not make the session
      // authenticated until the backend confirms the identity.
      sessionStorage.setItem(ACCESS_TOKEN_KEY, TOKENS.access);
      sessionStorage.setItem(REFRESH_TOKEN_KEY, TOKENS.refresh);

      const fresh = TestBed.inject(AuthService);

      expect(fresh.state).toBe('unknown');
      expect(fresh.currentUser).toBeNull();
      expect(fresh.isAuthenticated$).toBeDefined();
    });
  });

  describe('login', () => {
    it('posts the credentials to /auth/login/ and returns the embedded patient', async () => {
      const result = await new Promise<AuthUser>((resolve, reject) => {
        service.login({ email: PATIENT.email, password: 'patient-password' }).subscribe({
          next: resolve,
          error: reject,
        });
        const request = httpMock.expectOne(LOGIN_URL);
        expect(request.request.method).toBe('POST');
        expect(request.request.body).toEqual({
          email: PATIENT.email,
          password: 'patient-password',
        });
        request.flush({ access: TOKENS.access, refresh: TOKENS.refresh, user: PATIENT });
      });

      expect(result).toEqual(PATIENT);
      expect(tokenStorage.getAccessToken()).toBe(TOKENS.access);
      expect(tokenStorage.getRefreshToken()).toBe(TOKENS.refresh);
      expect(service.state).toBe('authenticated');
      expect(service.currentUser).toEqual(PATIENT);
    });

    it('loads the identity from /auth/user/ when the login response omits the user', (done) => {
      service.login({ email: PATIENT.email, password: 'patient-password' }).subscribe({
        next: (user) => {
          expect(user).toEqual(PATIENT);
          done();
        },
        error: done.fail,
      });

      httpMock.expectOne(LOGIN_URL).flush({ access: TOKENS.access, refresh: TOKENS.refresh });
      httpMock.expectOne(USER_URL).flush(PATIENT);
    });

    it('reports the backend gate when password login is disabled for patients', (done) => {
      service.login({ email: PATIENT.email, password: 'patient-password' }).subscribe({
        next: () => done.fail('login should have failed'),
        error: (error) => {
          expect(authError(error).reason).toBe('password_login_disabled');
          expect(authError(error).message).toContain('Password login is disabled for patients');
          expect(tokenStorage.getAccessToken()).toBeNull();
          expect(service.state).toBe('anonymous');
          done();
        },
      });

      httpMock
        .expectOne(LOGIN_URL)
        .flush({ detail: 'Password login is disabled for patients. Please use an email or SMS code.' }, {
          status: 403,
          statusText: 'Forbidden',
        });
    });

    it('reports invalid credentials when the backend refuses the login', (done) => {
      service.login({ email: PATIENT.email, password: 'wrong-password' }).subscribe({
        next: () => done.fail('login should have failed'),
        error: (error) => {
          expect(authError(error).reason).toBe('invalid_credentials');
          expect(authError(error).httpStatus).toBe(400);
          expect(tokenStorage.hasTokens()).toBe(false);
          done();
        },
      });

      httpMock.expectOne(LOGIN_URL).flush(
        { non_field_errors: ['Unable to log in with provided credentials.'] },
        { status: 400, statusText: 'Bad Request' },
      );
    });

    it('classifies a server error without storing a token', (done) => {
      service.login({ email: PATIENT.email, password: 'patient-password' }).subscribe({
        next: () => done.fail('login should have failed'),
        error: (error) => {
          expect(authError(error).reason).toBe('server');
          expect(tokenStorage.hasTokens()).toBe(false);
          done();
        },
      });

      httpMock.expectOne(LOGIN_URL).flush('boom', { status: 500, statusText: 'Server Error' });
    });

    it('classifies a network error', (done) => {
      service.login({ email: PATIENT.email, password: 'patient-password' }).subscribe({
        next: () => done.fail('login should have failed'),
        error: (error) => {
          expect(authError(error).reason).toBe('network');
          done();
        },
      });

      failNetwork(httpMock.expectOne(LOGIN_URL));
    });

    it('rejects a login response that carries no token pair', (done) => {
      service.login({ email: PATIENT.email, password: 'patient-password' }).subscribe({
        next: () => done.fail('login should have failed'),
        error: (error) => {
          expect(authError(error).reason).toBe('unknown');
          expect(tokenStorage.hasTokens()).toBe(false);
          expect(service.state).toBe('anonymous');
          done();
        },
      });

      httpMock.expectOne(LOGIN_URL).flush({ user: PATIENT });
    });
  });

  describe('register', () => {
    it('creates the account without storing a token or authenticating the session', (done) => {
      void service.restoreSession(); // app start: no tokens stored, so the session is anonymous
      service
        .register({
          email: 'new.patient@example.com',
          password1: 'patient-password',
          password2: 'patient-password',
          first_name: 'Jane',
          last_name: 'Doe',
        })
        .subscribe({
          next: (response) => {
            expect(response.detail).toBe('A verification email has been sent to your email address.');
            // Registration is not a login: the backend creates an inactive user
            // and returns no token pair at all.
            expect(tokenStorage.hasTokens()).toBe(false);
            expect(tokenStorage.getAccessToken()).toBeNull();
            expect(service.state).toBe('anonymous');
            expect(service.currentUser).toBeNull();
            done();
          },
          error: done.fail,
        });

      const request = httpMock.expectOne(REGISTER_URL);
      expect(request.request.body).toEqual({
        email: 'new.patient@example.com',
        password1: 'patient-password',
        password2: 'patient-password',
        first_name: 'Jane',
        last_name: 'Doe',
      });
      request.flush({ detail: 'A verification email has been sent to your email address.' });
    });

    it('answers the same detail for an email that already has an unverified account', (done) => {
      void service.restoreSession(); // app start: no tokens stored, so the session is anonymous
      service
        .register({
          email: PATIENT.email,
          password1: 'patient-password',
          password2: 'patient-password',
        })
        .subscribe({
          next: (response) => {
            expect(response.detail).toBe('A verification email has been sent to your email address.');
            expect(service.state).toBe('anonymous');
            done();
          },
          error: done.fail,
        });

      httpMock.expectOne(REGISTER_URL).flush({
        detail: 'A verification email has been sent to your email address.',
      });
    });

    it('reports registration being disabled by the backend configuration', (done) => {
      service
        .register({
          email: 'new.patient@example.com',
          password1: 'patient-password',
          password2: 'patient-password',
        })
        .subscribe({
          next: () => done.fail('registration should have failed'),
          error: (error) => {
            expect(authError(error).reason).toBe('registration_disabled');
            expect(tokenStorage.hasTokens()).toBe(false);
            done();
          },
        });

      httpMock
        .expectOne(REGISTER_URL)
        .flush({ detail: 'Registration is currently disabled.' }, { status: 403, statusText: 'Forbidden' });
    });

    it('does not authenticate when registration is rejected', (done) => {
      service
        .register({
          email: 'new.patient@example.com',
          password1: 'short',
          password2: 'short',
        })
        .subscribe({
          next: () => done.fail('registration should have failed'),
          error: (error) => {
            expect(authError(error)).toBeInstanceOf(AuthError);
            expect(service.state).toBe('anonymous');
            expect(service.currentUser).toBeNull();
            done();
          },
        });

      httpMock
        .expectOne(REGISTER_URL)
        .flush({ password2: ['This password is too short.'] }, { status: 400, statusText: 'Bad Request' });
    });
  });

  describe('sendVerificationCode', () => {
    it('posts the email and returns the auth token needed for the code login', (done) => {
      service.sendVerificationCode(PATIENT.email).subscribe({
        next: (response) => {
          expect(response).toEqual({
            detail: 'Verification code sent successfully',
            auth_token: 'auth-token-value',
          });
          done();
        },
        error: done.fail,
      });

      const request = httpMock.expectOne(SEND_CODE_URL);
      expect(request.request.method).toBe('POST');
      expect(request.request.body).toEqual({ email: PATIENT.email });
      request.flush({
        detail: 'Verification code sent successfully',
        auth_token: 'auth-token-value',
      });
    });

    it('returns no auth token for an email that does not exist', (done) => {
      service.sendVerificationCode('unknown@example.com').subscribe({
        next: (response) => {
          expect(response.auth_token).toBeUndefined();
          done();
        },
        error: done.fail,
      });

      httpMock.expectOne(SEND_CODE_URL).flush({ detail: 'Verification code sent successfully' });
    });

    it('reports a rejected request', (done) => {
      service.sendVerificationCode('').subscribe({
        next: () => done.fail('the request should have failed'),
        error: (error) => {
          expect(authError(error).message).toContain('email is required');
          done();
        },
      });

      httpMock
        .expectOne(SEND_CODE_URL)
        .flush({ error: 'email is required' }, { status: 400, statusText: 'Bad Request' });
    });
  });

  describe('loginWithCode', () => {
    it('authenticates with the verification token and then loads the identity', (done) => {
      service
        .loginWithCode({ auth_token: 'auth-token-value', verification_code: '123456' })
        .subscribe({
          next: (outcome) => {
            expect(outcome).toEqual({ status: 'authenticated', user: PATIENT });
            expect(tokenStorage.getAccessToken()).toBe(TOKENS.access);
            expect(tokenStorage.getRefreshToken()).toBe(TOKENS.refresh);
            expect(service.state).toBe('authenticated');
            expect(service.currentUser).toEqual(PATIENT);
            done();
          },
          error: done.fail,
        });

      httpMock.expectOne(TOKEN_URL).flush({
        access: TOKENS.access,
        refresh: TOKENS.refresh,
        user_id: PATIENT.pk,
        tenant_id: 1,
      });
      httpMock.expectOne(USER_URL).flush(PATIENT);
    });

    it('reports that a verification code was sent, without authenticating', (done) => {
      service.loginWithCode({ auth_token: 'auth-token-value' }).subscribe({
        next: (outcome) => {
          expect(outcome.status).toBe('verification_required');
          expect(tokenStorage.hasTokens()).toBe(false);
          expect(service.state).not.toBe('authenticated');
          done();
        },
        error: done.fail,
      });

      httpMock.expectOne(TOKEN_URL).flush(
        {
          requires_verification: true,
          message: 'Verification code sent. Please provide verification_code in next request.',
        },
        { status: 202, statusText: 'Accepted' },
      );
    });

    it('treats a response with neither tokens nor a verification flag as pending verification', (done) => {
      service.loginWithCode({ auth_token: 'auth-token-value' }).subscribe({
        next: (outcome) => {
          expect(outcome.status).toBe('verification_required');
          expect(tokenStorage.hasTokens()).toBe(false);
          done();
        },
        error: done.fail,
      });

      httpMock.expectOne(TOKEN_URL).flush({ message: 'Waiting for a code.' });
    });

    it('reports an invalid verification code', (done) => {
      service
        .loginWithCode({ auth_token: 'auth-token-value', verification_code: '000000' })
        .subscribe({
          next: () => done.fail('login should have failed'),
          error: (error) => {
            expect(authError(error).reason).toBe('invalid_verification_code');
            expect(tokenStorage.hasTokens()).toBe(false);
            done();
          },
        });

      httpMock
        .expectOne(TOKEN_URL)
        .flush({ error: 'Invalid verification_code' }, { status: 401, statusText: 'Unauthorized' });
    });

    it('reports an unknown or expired auth token', (done) => {
      service.loginWithCode({ auth_token: 'stale-token' }).subscribe({
        next: () => done.fail('login should have failed'),
        error: (error) => {
          expect(authError(error).reason).toBe('invalid_auth_token');
          done();
        },
      });

      httpMock
        .expectOne(TOKEN_URL)
        .flush({ error: 'Invalid auth_token' }, { status: 401, statusText: 'Unauthorized' });
    });

    it('reports a missing auth token', (done) => {
      service.loginWithCode({ auth_token: '' }).subscribe({
        next: () => done.fail('login should have failed'),
        error: (error) => {
          expect(authError(error).reason).toBe('invalid_auth_token');
          done();
        },
      });

      httpMock
        .expectOne(TOKEN_URL)
        .flush({ error: 'auth_token is required' }, { status: 400, statusText: 'Bad Request' });
    });

    it('reports too many verification attempts', (done) => {
      service
        .loginWithCode({ auth_token: 'auth-token-value', verification_code: '000000' })
        .subscribe({
          next: () => done.fail('login should have failed'),
          error: (error) => {
            expect(authError(error).reason).toBe('too_many_attempts');
            expect(tokenStorage.hasTokens()).toBe(false);
            done();
          },
        });

      httpMock.expectOne(TOKEN_URL).flush(
        { error: 'Too many verification attempts. Please request a new code.' },
        { status: 429, statusText: 'Too Many Requests' },
      );
    });

    it('does not report authentication when the identity check rejects the new tokens', (done) => {
      service.loginWithCode({ auth_token: 'auth-token-value' }).subscribe({
        next: () => done.fail('login should have failed'),
        error: (error) => {
          expect(authError(error).reason).toBe('token_invalid');
          expect(service.state).not.toBe('authenticated');
          done();
        },
      });

      httpMock.expectOne(TOKEN_URL).flush({
        access: TOKENS.access,
        refresh: TOKENS.refresh,
        user_id: PATIENT.pk,
      });
      httpMock
        .expectOne(USER_URL)
        .flush({ code: 'token_not_valid', detail: 'Token is invalid or expired' }, { status: 401, statusText: 'Unauthorized' });
    });
  });

  describe('refreshToken', () => {
    it('persists the rotated refresh token returned by the backend', (done) => {
      tokenStorage.saveTokens({ access: 'old-access', refresh: 'old-refresh' });

      service.refreshToken().subscribe({
        next: (response) => {
          expect(response.access).toBe('new-access');
          expect(response.refresh).toBe('new-refresh');
          expect(tokenStorage.getAccessToken()).toBe('new-access');
          expect(tokenStorage.getRefreshToken()).toBe('new-refresh');
          done();
        },
        error: done.fail,
      });

      const request = httpMock.expectOne(REFRESH_URL);
      expect(request.request.body).toEqual({ refresh: 'old-refresh' });
      request.flush({ access: 'new-access', refresh: 'new-refresh' });
    });

    it('keeps the stored refresh token when the response does not rotate it', (done) => {
      tokenStorage.saveTokens({ access: 'old-access', refresh: 'old-refresh' });

      service.refreshToken().subscribe({
        next: () => {
          expect(tokenStorage.getAccessToken()).toBe('new-access');
          expect(tokenStorage.getRefreshToken()).toBe('old-refresh');
          done();
        },
        error: done.fail,
      });

      httpMock.expectOne(REFRESH_URL).flush({ access: 'new-access' });
    });

    it('reports an expired or invalid refresh token', (done) => {
      tokenStorage.saveTokens({ access: TOKENS.access, refresh: TOKENS.refresh });

      service.refreshToken().subscribe({
        next: () => done.fail('refresh should have failed'),
        error: (error) => {
          expect(authError(error).reason).toBe('token_invalid');
          expect(authError(error).httpStatus).toBe(401);
          done();
        },
      });

      httpMock
        .expectOne(REFRESH_URL)
        .flush({ detail: 'Token is invalid or expired', code: 'token_not_valid' }, { status: 401, statusText: 'Unauthorized' });
    });

    it('refuses to refresh without a stored refresh token, without any request', (done) => {
      service.refreshToken().subscribe({
        next: () => done.fail('refresh should have failed'),
        error: (error) => {
          expect(authError(error).reason).toBe('token_missing');
          httpMock.expectNone(REFRESH_URL);
          done();
        },
      });
    });
  });

  describe('logout', () => {
    it('sends the stored refresh token and clears the local session', async () => {
      // Start from a genuinely authenticated session, not a stubbed state.
      service.login({ email: PATIENT.email, password: 'patient-password' }).subscribe();
      httpMock.expectOne(LOGIN_URL).flush({
        access: TOKENS.access,
        refresh: TOKENS.refresh,
        user: PATIENT,
      });

      expect(service.state).toBe('authenticated');

      const logout = service.logout();

      const request = httpMock.expectOne(LOGOUT_URL);
      expect(request.request.method).toBe('POST');
      expect(request.request.body).toEqual({ refresh: TOKENS.refresh });
      request.flush({ detail: 'Successfully logged out.' });

      await logout;

      expect(tokenStorage.hasTokens()).toBe(false);
      expect(service.state).toBe('anonymous');
      expect(service.currentUser).toBeNull();
    });

    it('clears the local session even when the request fails', async () => {
      tokenStorage.saveTokens({ access: TOKENS.access, refresh: TOKENS.refresh });

      const logout = service.logout();

      failNetwork(httpMock.expectOne(LOGOUT_URL));

      await logout;

      expect(tokenStorage.hasTokens()).toBe(false);
      expect(service.state).toBe('anonymous');
    });

    it('issues no request when there is no refresh token', async () => {
      await service.logout();

      httpMock.expectNone(LOGOUT_URL);
      expect(service.state).toBe('anonymous');
    });
  });

  describe('getCurrentUser', () => {
    it('marks the session authenticated with the confirmed identity', (done) => {
      service.getCurrentUser().subscribe({
        next: (user) => {
          expect(user).toEqual(PATIENT);
          expect(service.state).toBe('authenticated');
          done();
        },
        error: done.fail,
      });

      const request = httpMock.expectOne(USER_URL);
      expect(request.request.method).toBe('GET');
      request.flush(PATIENT);
    });

    it('reports a rejected token instead of an authenticated session', (done) => {
      service.getCurrentUser().subscribe({
        next: () => done.fail('the identity check should have failed'),
        error: (error) => {
          expect(authError(error).reason).toBe('token_invalid');
          expect(service.state).not.toBe('authenticated');
          expect(service.currentUser).toBeNull();
          done();
        },
      });

      httpMock.expectOne(USER_URL).flush({ code: 'token_not_valid' }, { status: 401, statusText: 'Unauthorized' });
    });
  });

  describe('createHandoffCode', () => {
    it('asks the backend for a code and returns only that code', (done) => {
      service.createHandoffCode().subscribe({
        next: (code) => {
          expect(code).toBe('opaque-single-use-code');
          done();
        },
        error: done.fail,
      });

      const request = httpMock.expectOne(HANDOFF_URL);
      expect(request.request.method).toBe('POST');
      // The identity comes from the bearer token, never from the body.
      expect(request.request.body).toEqual({});
      request.flush({ code: 'opaque-single-use-code', expires_in: 60 });
    });

    it('does not store the code or touch the session', (done) => {
      tokenStorage.saveTokens(TOKENS);

      service.createHandoffCode().subscribe({
        next: () => {
          expect(tokenStorage.getAccessToken()).toBe(TOKENS.access);
          expect(tokenStorage.getRefreshToken()).toBe(TOKENS.refresh);
          expect(JSON.stringify({ ...sessionStorage })).not.toContain('opaque-single-use-code');
          done();
        },
        error: done.fail,
      });

      httpMock.expectOne(HANDOFF_URL).flush({ code: 'opaque-single-use-code', expires_in: 60 });
    });

    it('fails when the response carries no code', (done) => {
      service.createHandoffCode().subscribe({
        next: () => done.fail('an empty response must not produce a code'),
        error: (error) => {
          expect(authError(error).reason).toBe('unknown');
          done();
        },
      });

      httpMock.expectOne(HANDOFF_URL).flush({});
    });

    it('reports a rejected session so the caller can fall back safely', (done) => {
      service.createHandoffCode().subscribe({
        next: () => done.fail('an unauthenticated request must not produce a code'),
        error: (error) => {
          expect(authError(error)).toBeInstanceOf(AuthError);
          done();
        },
      });

      httpMock.expectOne(HANDOFF_URL).flush({ detail: 'x' }, { status: 401, statusText: 'Unauthorized' });
    });
  });

  describe('restoreSession', () => {
    it('resolves anonymous without any request when no token is stored', async () => {
      await service.restoreSession();

      httpMock.expectNone(USER_URL);
      expect(service.state).toBe('anonymous');
    });

    it('confirms the identity of the stored tokens', async () => {
      tokenStorage.saveTokens({ access: TOKENS.access, refresh: TOKENS.refresh });

      const restoring = service.restoreSession();
      httpMock.expectOne(USER_URL).flush(PATIENT);
      await restoring;

      expect(service.state).toBe('authenticated');
      expect(service.currentUser).toEqual(PATIENT);
    });

    it('refreshes once and retries when the access token is rejected', async () => {
      tokenStorage.saveTokens({ access: 'old-access', refresh: TOKENS.refresh });

      const restoring = service.restoreSession();

      httpMock.expectOne(USER_URL).flush({ code: 'token_not_valid' }, { status: 401, statusText: 'Unauthorized' });
      await drainTasks();

      httpMock.expectOne(REFRESH_URL).flush({ access: 'new-access', refresh: 'new-refresh' });
      await drainTasks();

      httpMock.expectOne(USER_URL).flush(PATIENT);

      await restoring;

      expect(tokenStorage.getAccessToken()).toBe('new-access');
      expect(tokenStorage.getRefreshToken()).toBe('new-refresh');
      expect(service.state).toBe('authenticated');
    });

    it('clears the session when the refresh token is also rejected', async () => {
      tokenStorage.saveTokens({ access: 'old-access', refresh: 'old-refresh' });

      const restoring = service.restoreSession();

      httpMock.expectOne(USER_URL).flush({ code: 'token_not_valid' }, { status: 401, statusText: 'Unauthorized' });
      await drainTasks();

      httpMock
        .expectOne(REFRESH_URL)
        .flush({ detail: 'Token is invalid or expired', code: 'token_not_valid' }, { status: 401, statusText: 'Unauthorized' });

      await restoring;

      expect(tokenStorage.hasTokens()).toBe(false);
      expect(service.state).toBe('anonymous');
      expect(service.currentUser).toBeNull();
    });

    it('keeps the tokens and stays not authenticated when the backend is unreachable', async () => {
      tokenStorage.saveTokens({ access: TOKENS.access, refresh: TOKENS.refresh });

      const restoring = service.restoreSession();

      failNetwork(httpMock.expectOne(USER_URL));

      await restoring;

      expect(service.state).toBe('unknown');
      expect(service.state).not.toBe('authenticated');
      // Tokens survive so a later retry can succeed.
      expect(tokenStorage.hasTokens()).toBe(true);
      httpMock.expectNone(REFRESH_URL);
    });

    it('resolves once and does not validate a second time', async () => {
      tokenStorage.saveTokens({ access: TOKENS.access, refresh: TOKENS.refresh });

      const first = service.restoreSession();
      httpMock.expectOne(USER_URL).flush(PATIENT);
      await first;

      await service.restoreSession();

      expect(service.state).toBe('authenticated');
      httpMock.expectNone(USER_URL);
    });
  });

  describe('getAuthConfig', () => {
    it('reads the authentication flags from /config/', (done) => {
      service.getAuthConfig().subscribe({
        next: (config) => {
          expect(config).toEqual({
            registration_enabled: true,
            disable_password_login: false,
            enable_patient_password_login: true,
            force_temporary_patients: false,
          });
          done();
        },
        error: done.fail,
      });

      httpMock
        .expectOne(CONFIG_URL)
        .flush({
          registration_enabled: true,
          enable_patient_password_login: true,
          force_temporary_patients: false,
          branding: 'WaruWenJo',
        });
    });

    it('reports the flags as disabled when the backend omits them', (done) => {
      service.getAuthConfig().subscribe({
        next: (config) => {
          expect(config).toEqual({
            registration_enabled: false,
            disable_password_login: false,
            enable_patient_password_login: false,
            force_temporary_patients: false,
          });
          done();
        },
        error: done.fail,
      });

      httpMock.expectOne(CONFIG_URL).flush({});
    });

    it('issues one request for concurrent subscribers', () => {
      const states: AuthConfig[] = [];
      service.getAuthConfig().subscribe((config) => states.push(config));
      service.getAuthConfig().subscribe((config) => states.push(config));

      httpMock.expectOne(CONFIG_URL).flush({ registration_enabled: true });

      expect(states.length).toBe(2);
    });

    it('propagates a failure and allows a retry after the cache is dropped', (done) => {
      service.getAuthConfig().subscribe({
        next: () => done.fail('the config request should have failed'),
        error: (error) => {
          expect(authError(error).reason).toBe('server');

          service.invalidateConfigCache();
          service.getAuthConfig().subscribe({
            next: (config) => {
              expect(config.enable_patient_password_login).toBe(true);
              done();
            },
            error: done.fail,
          });

          httpMock.expectOne(CONFIG_URL).flush({ enable_patient_password_login: true });
        },
      });

      httpMock.expectOne(CONFIG_URL).flush('boom', { status: 500, statusText: 'Server Error' });
    });

    it('allows password login only when the backend enables it for patients', (done) => {
      service.canLoginWithPassword().subscribe({
        next: (allowed) => {
          expect(allowed).toBe(false);
          done();
        },
        error: done.fail,
      });

      httpMock.expectOne(CONFIG_URL).flush({ enable_patient_password_login: false });
    });

    it('allows password login for a patient when enabled and temporary patients are not forced', (done) => {
      service.canLoginWithPassword().subscribe({
        next: (allowed) => {
          expect(allowed).toBe(true);
          done();
        },
        error: done.fail,
      });

      httpMock
        .expectOne(CONFIG_URL)
        .flush({ enable_patient_password_login: true, force_temporary_patients: false });
    });

    it('refuses password login when temporary patients are forced', (done) => {
      service.canLoginWithPassword().subscribe({
        next: (allowed) => {
          expect(allowed).toBe(false);
          done();
        },
        error: done.fail,
      });

      httpMock
        .expectOne(CONFIG_URL)
        .flush({ enable_patient_password_login: true, force_temporary_patients: true });
    });

    it('allows registration only when enabled and temporary patients are not forced', (done) => {
      service.canRegister().subscribe({
        next: (allowed) => {
          expect(allowed).toBe(true);
          done();
        },
        error: done.fail,
      });

      httpMock
        .expectOne(CONFIG_URL)
        .flush({ registration_enabled: true, force_temporary_patients: false });
    });

    it('refuses registration when the backend forces temporary patients', (done) => {
      service.canRegister().subscribe({
        next: (allowed) => {
          expect(allowed).toBe(false);
          done();
        },
        error: done.fail,
      });

      httpMock.expectOne(CONFIG_URL).flush({ registration_enabled: true, force_temporary_patients: true });
    });
  });

  describe('verifyEmail', () => {
    it('posts the token as a query parameter and does not authenticate the session', (done) => {
      service.verifyEmail('verification-token-value').subscribe({
        next: (response) => {
          expect(response.detail).toBe('Email verified successfully.');
          // Verification activates the account but issues no token, so it can
          // never sign the patient in.
          expect(tokenStorage.hasTokens()).toBe(false);
          expect(service.currentUser).toBeNull();
          expect(service.state).not.toBe('authenticated');
          done();
        },
        error: done.fail,
      });

      const request = httpMock.expectOne(
        (req) => req.url === VERIFY_EMAIL_URL && req.params.get('token') === 'verification-token-value',
      );
      expect(request.request.method).toBe('GET');
      request.flush({ detail: 'Email verified successfully.' });
    });

    it('reports an invalid or expired verification token', (done) => {
      service.verifyEmail('stale-token').subscribe({
        next: () => done.fail('verification should have failed'),
        error: (error) => {
          expect(authError(error).message).toContain('Invalid or expired verification token.');
          done();
        },
      });

      httpMock
        .expectOne((req) => req.url === VERIFY_EMAIL_URL && req.params.get('token') === 'stale-token')
        .flush({ detail: 'Invalid or expired verification token.' }, { status: 400, statusText: 'Bad Request' });
    });
  });

  describe('password reset', () => {
    it('requests a reset link for the given email', (done) => {
      service.requestPasswordReset(PATIENT.email).subscribe({
        next: (response) => {
          expect(response.detail).toBe('Password reset e-mail has been sent.');
          done();
        },
        error: done.fail,
      });

      const request = httpMock.expectOne(PASSWORD_RESET_URL);
      expect(request.request.body).toEqual({ email: PATIENT.email });
      request.flush({ detail: 'Password reset e-mail has been sent.' });
    });

    it('confirms the reset with the uid, the token and the new password', (done) => {
      service
        .confirmPasswordReset({
          uid: 'NQ',
          token: 'reset-token-value',
          new_password1: 'new-patient-password',
          new_password2: 'new-patient-password',
        })
        .subscribe({
          next: (response) => {
            expect(response.detail).toBe('Password has been reset with the new password.');
            // A reset issues no token: the patient still has to log in.
            expect(tokenStorage.hasTokens()).toBe(false);
            expect(service.state).not.toBe('authenticated');
            done();
          },
          error: done.fail,
        });

      const request = httpMock.expectOne(PASSWORD_RESET_CONFIRM_URL);
      expect(request.request.body).toEqual({
        uid: 'NQ',
        token: 'reset-token-value',
        new_password1: 'new-patient-password',
        new_password2: 'new-patient-password',
      });
      request.flush({ detail: 'Password has been reset with the new password.' });
    });
  });

  describe('resetSession', () => {
    it('clears tokens, identity and state', () => {
      // Reach a confirmed session first, then drop it locally.
      service.login({ email: PATIENT.email, password: 'patient-password' }).subscribe();
      httpMock.expectOne(LOGIN_URL).flush({
        access: TOKENS.access,
        refresh: TOKENS.refresh,
        user: PATIENT,
      });
      expect(service.state).toBe('authenticated');

      service.resetSession();

      expect(tokenStorage.hasTokens()).toBe(false);
      expect(service.currentUser).toBeNull();
      expect(service.state).toBe('anonymous');
    });
  });
});

describe('authErrorMessage', () => {
  function message(reason: AuthFailureReason, backendMessage: string): string {
    return authErrorMessage(new AuthError(reason, backendMessage), 'Fallback message.');
  }

  it('explains invalid credentials without echoing the backend', () => {
    const result = message('invalid_credentials', 'Unable to log in with provided credentials.');

    expect(result).toContain('do not match');
    expect(result).not.toContain('Unable to log in');
  });

  it('explains that password sign-in is unavailable', () => {
    expect(message('password_login_disabled', 'Password login is disabled for patients.')).toContain(
      'verification code',
    );
  });

  it('explains that registration is closed', () => {
    expect(message('registration_disabled', 'Registration is currently disabled.')).toContain(
      'not being accepted',
    );
  });

  it('asks for a new code when a code is wrong or stale', () => {
    expect(message('invalid_verification_code', 'Invalid verification_code')).toContain('not correct');
    expect(message('invalid_auth_token', 'Invalid auth_token')).toContain('request a new one');
    expect(message('too_many_attempts', 'Too many verification attempts.')).toContain('Too many attempts');
  });

  it('asks the patient to sign in again when the session is unusable', () => {
    expect(message('token_invalid', 'Token is invalid or expired')).toContain('session has expired');
    expect(message('token_missing', 'No refresh token')).toContain('session has expired');
  });

  it('explains a transport failure without blaming the patient', () => {
    expect(message('network', 'Http failure')).toContain('could not reach the server');
  });

  it('explains a server failure without blaming the patient', () => {
    expect(message('server', 'boom')).toContain('Something went wrong on our side');
  });

  it('falls back to the caller message for an unrecognised failure', () => {
    expect(message('unknown', 'django.db.utils.IntegrityError')).toBe('Fallback message.');
  });

  it('falls back to the caller message for a non-auth error', () => {
    expect(authErrorMessage(new Error('raw'), 'Fallback message.')).toBe('Fallback message.');
    expect(authErrorMessage(null, 'Fallback message.')).toBe('Fallback message.');
  });
});
