import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { HttpErrorResponse } from '@angular/common/http';

import { authInterceptor } from './auth.interceptor';
import { AuthService } from '../services/auth.service';
import { ACCESS_TOKEN_KEY, REFRESH_TOKEN_KEY, TokenStorageService } from '../services/token-storage.service';

const API = 'http://localhost:8000/api';

const USER_URL = `${API}/auth/user/`;
const CONFIG_URL = `${API}/config/`;
const REFRESH_URL = `${API}/auth/token/refresh/`;
const LOGOUT_URL = `${API}/auth/logout/`;
const EXTERNAL_URL = 'https://unrelated.example.org/api/resource';

const PATIENT = {
  pk: 7,
  email: 'jane@example.com',
  first_name: 'Jane',
  last_name: 'Doe',
};

const TOKENS = { access: 'access-token-value', refresh: 'refresh-token-value' };
const ROTATED = { access: 'rotated-access-token', refresh: 'rotated-refresh-token' };

function tokenExpiredBody(): { detail: string; code: string } {
  // The shape SimpleJWT answers with for an expired or malformed JWT.
  return { detail: 'Token is invalid or expired', code: 'token_not_valid' };
}

function notAuthenticatedBody(): { detail: string } {
  return { detail: 'Authentication credentials were not provided.' };
}

describe('authInterceptor', () => {
  let http: HttpClient;
  let httpMock: HttpTestingController;
  let auth: AuthService;
  let tokens: TokenStorageService;

  /** Register the interceptor exactly the way the application would. */
  function configure(): void {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });

    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    tokens = TestBed.inject(TokenStorageService);
  }

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    configure();
  });

  afterEach(() => {
    httpMock.verify();
    sessionStorage.clear();
    localStorage.clear();
  });

  function authorizationOf(request: { request: { headers: { get: (name: string) => string | null } } }): string | null {
    return request.request.headers.get('Authorization');
  }

  describe('backing a request with the access token', () => {
    it('attaches a Bearer token to an authenticated backend request', () => {
      tokens.saveTokens({ access: TOKENS.access, refresh: TOKENS.refresh });

      http.get(USER_URL).subscribe();

      const request = httpMock.expectOne(USER_URL);
      expect(authorizationOf(request)).toBe(`Bearer ${TOKENS.access}`);
      request.flush(PATIENT);
    });

    it('does not send or accept the shared localhost cookies', () => {
      // Cookies are shared by every port of localhost. A credentialed request
      // would overwrite the cookie of whoever is signed in to the patient app,
      // and be authenticated as them when this tab has no token of its own.
      tokens.saveTokens(TOKENS);

      http.get(USER_URL).subscribe();

      const request = httpMock.expectOne(USER_URL);
      expect(request.request.withCredentials).toBeFalse();
      request.flush(PATIENT);
    });

    it('attaches the token to a public backend request too', () => {
      tokens.saveTokens({ access: TOKENS.access, refresh: TOKENS.refresh });

      http.get(CONFIG_URL).subscribe();

      const request = httpMock.expectOne(CONFIG_URL);
      expect(authorizationOf(request)).toBe(`Bearer ${TOKENS.access}`);
      request.flush({});
    });

    it('attaches the token to a request that carries query parameters', () => {
      tokens.saveTokens({ access: TOKENS.access, refresh: TOKENS.refresh });

      http.get(`${API}/reasons/42/slots/`, { params: { user_id: '7' } }).subscribe();

      const request = httpMock.expectOne(
        (req) => req.url === `${API}/reasons/42/slots/` && req.params.get('user_id') === '7',
      );
      expect(authorizationOf(request)).toBe(`Bearer ${TOKENS.access}`);
      request.flush([]);
    });

    it('leaves the request untouched when no access token is stored', () => {
      http.get(USER_URL).subscribe();

      const request = httpMock.expectOne(USER_URL);
      expect(authorizationOf(request)).toBeNull();
      request.flush(PATIENT);
    });

    it('leaves the request untouched when only a refresh token is stored', () => {
      tokens.saveRefreshToken(TOKENS.refresh);

      http.get(USER_URL).subscribe();

      const request = httpMock.expectOne(USER_URL);
      expect(authorizationOf(request)).toBeNull();
      request.flush(PATIENT);
    });

    it('never attaches a token to a request for another origin', () => {
      tokens.saveTokens({ access: TOKENS.access, refresh: TOKENS.refresh });

      http.get(EXTERNAL_URL).subscribe();

      const request = httpMock.expectOne(EXTERNAL_URL);
      expect(authorizationOf(request)).toBeNull();
      request.flush({ ok: true });
    });

    it('never attaches a token to a relative URL, which stays on the app origin', () => {
      tokens.saveTokens({ access: TOKENS.access, refresh: TOKENS.refresh });

      http.get('/api/config/').subscribe();

      const request = httpMock.expectOne('/api/config/');
      expect(authorizationOf(request)).toBeNull();
      request.flush({});
    });
  });

  describe('authentication endpoints', () => {
    const unauthenticated = [
      { name: 'login', url: `${API}/auth/login/` },
      { name: 'registration', url: `${API}/auth/registration/` },
      { name: 'send verification code', url: `${API}/auth/send-verification-code/` },
      { name: 'passwordless token', url: `${API}/auth/token/` },
      { name: 'token refresh', url: `${API}/auth/token/refresh/` },
      { name: 'email verification', url: `${API}/auth/verify-email/` },
      { name: 'password reset', url: `${API}/auth/password/reset/` },
      { name: 'password reset confirm', url: `${API}/auth/password/reset/confirm/` },
    ];

    unauthenticated.forEach(({ name, url }) => {
      it(`does not attach a token to ${name}`, () => {
        tokens.saveTokens({ access: TOKENS.access, refresh: TOKENS.refresh });

        http.post(url, {}).subscribe();

        const request = httpMock.expectOne(url);
        expect(authorizationOf(request)).toBeNull();
        request.flush({});
      });
    });

    it('attaches a token to logout, which requires a session', () => {
      tokens.saveTokens({ access: TOKENS.access, refresh: TOKENS.refresh });

      http.post(LOGOUT_URL, { refresh: TOKENS.refresh }).subscribe();

      const request = httpMock.expectOne(LOGOUT_URL);
      expect(authorizationOf(request)).toBe(`Bearer ${TOKENS.access}`);
      request.flush({ detail: 'Successfully logged out.' });
    });

    unauthenticated
      .filter(({ name }) => name !== 'password reset confirm')
      .concat([{ name: 'logout', url: LOGOUT_URL }])
      .forEach(({ name, url }) => {
        it(`does not refresh when ${name} fails with an expired token`, (done) => {
          tokens.saveTokens({ access: TOKENS.access, refresh: TOKENS.refresh });

          http.post(url, {}).subscribe({
            next: () => done.fail('the request should have failed'),
            error: () => {
              expect(httpMock.match(REFRESH_URL)).toHaveSize(0);
              // Nothing says the stored pair is unusable, so it stays.
              expect(tokens.hasTokens()).toBe(true);
              done();
            },
          });

          httpMock.expectOne(url).flush(tokenExpiredBody(), { status: 401, statusText: 'Unauthorized' });
        });
      });
  });

  describe('refreshing an expired access token', () => {
    it('refreshes the token and replays the original request', (done) => {
      tokens.saveTokens({ access: TOKENS.access, refresh: TOKENS.refresh });

      http.get(USER_URL).subscribe({
        next: (user) => {
          expect(user).toEqual(PATIENT);
          done();
        },
        error: done.fail,
      });

      const original = httpMock.expectOne(USER_URL);
      expect(authorizationOf(original)).toBe(`Bearer ${TOKENS.access}`);
      original.flush(tokenExpiredBody(), { status: 401, statusText: 'Unauthorized' });

      const refresh = httpMock.expectOne(REFRESH_URL);
      // The refresh asks the backend to rotate the stored refresh token.
      expect(refresh.request.body).toEqual({ refresh: TOKENS.refresh });
      refresh.flush(ROTATED);

      const replay = httpMock.expectOne(USER_URL);
      expect(authorizationOf(replay)).toBe(`Bearer ${ROTATED.access}`);
      replay.flush(PATIENT);
    });

    it('keeps the rotated refresh and access tokens from the refresh response', (done) => {
      tokens.saveTokens({ access: TOKENS.access, refresh: TOKENS.refresh });

      http.get(USER_URL).subscribe({ error: done.fail });

      httpMock.expectOne(USER_URL).flush(tokenExpiredBody(), { status: 401, statusText: 'Unauthorized' });
      httpMock.expectOne(REFRESH_URL).flush(ROTATED);

      httpMock.expectOne(USER_URL).flush(PATIENT);

      expect(tokens.getAccessToken()).toBe(ROTATED.access);
      expect(tokens.getRefreshToken()).toBe(ROTATED.refresh);
      done();
    });

    it('replays the request with the method and body of the original', (done) => {
      tokens.saveTokens({ access: TOKENS.access, refresh: TOKENS.refresh });

      const body = { reason: 1 };
      http.post(`${API}/requests/`, body).subscribe({
        next: () => done(),
        error: done.fail,
      });

      const original = httpMock.expectOne(`${API}/requests/`);
      expect(original.request.method).toBe('POST');
      expect(original.request.body).toEqual(body);
      original.flush(tokenExpiredBody(), { status: 401, statusText: 'Unauthorized' });

      httpMock.expectOne(REFRESH_URL).flush(ROTATED);

      const replay = httpMock.expectOne(`${API}/requests/`);
      expect(replay.request.method).toBe('POST');
      expect(replay.request.body).toEqual(body);
      replay.flush({ pk: 1 });
    });

    it('refreshes once for simultaneous 401 responses', (done) => {
      tokens.saveTokens({ access: TOKENS.access, refresh: TOKENS.refresh });

      let firstDone = false;
      let secondDone = false;

      http.get(USER_URL).subscribe({
        next: (user) => {
          expect(user).toEqual(PATIENT);
          firstDone = true;
          if (secondDone) {
            done();
          }
        },
        error: done.fail,
      });
      http.get(CONFIG_URL).subscribe({
        next: (config) => {
          expect(config).toEqual({ branding: 'WaruWenJo' });
          secondDone = true;
          if (firstDone) {
            done();
          }
        },
        error: done.fail,
      });

      httpMock.expectOne(USER_URL).flush(tokenExpiredBody(), { status: 401, statusText: 'Unauthorized' });
      httpMock.expectOne(CONFIG_URL).flush(tokenExpiredBody(), { status: 401, statusText: 'Unauthorized' });

      // Exactly one rotation, shared by both waiting requests. A second refresh
      // would stay open here, and afterEach's verify() rejects it.
      const refresh = httpMock.expectOne(REFRESH_URL);
      expect(refresh.request.body).toEqual({ refresh: TOKENS.refresh });
      refresh.flush(ROTATED);

      httpMock.expectOne(USER_URL).flush(PATIENT);
      httpMock.expectOne(CONFIG_URL).flush({ branding: 'WaruWenJo' });
    });

    it('replays every waiting request with the rotated token', (done) => {
      tokens.saveTokens({ access: TOKENS.access, refresh: TOKENS.refresh });

      let remaining = 2;

      http.get(USER_URL).subscribe({ next: () => remaining--, error: done.fail });
      http.get(CONFIG_URL).subscribe({ next: () => remaining--, error: done.fail });

      httpMock.expectOne(USER_URL).flush(tokenExpiredBody(), { status: 401, statusText: 'Unauthorized' });
      httpMock.expectOne(CONFIG_URL).flush(tokenExpiredBody(), { status: 401, statusText: 'Unauthorized' });
      httpMock.expectOne(REFRESH_URL).flush(ROTATED);

      // Each replay carries its own copy of the rotated token.
      const userReplay = httpMock.expectOne(USER_URL);
      expect(userReplay.request.headers.get('Authorization')).toBe(`Bearer ${ROTATED.access}`);
      userReplay.flush(PATIENT);

      const configReplay = httpMock.expectOne(CONFIG_URL);
      expect(configReplay.request.headers.get('Authorization')).toBe(`Bearer ${ROTATED.access}`);
      configReplay.flush({});

      expect(remaining).toBe(0);
      done();
    });

    it('starts a new refresh when a later token expires again', (done) => {
      tokens.saveTokens({ access: TOKENS.access, refresh: TOKENS.refresh });

      let completed = 0;

      http.get(USER_URL).subscribe({
        next: () => {
          completed++;
          expect(completed).toBe(1);
        },
        error: done.fail,
      });

      httpMock.expectOne(USER_URL).flush(tokenExpiredBody(), { status: 401, statusText: 'Unauthorized' });
      httpMock.expectOne(REFRESH_URL).flush(ROTATED);
      const firstReplay = httpMock.expectOne(USER_URL);
      expect(firstReplay.request.headers.get('Authorization')).toBe(`Bearer ${ROTATED.access}`);
      firstReplay.flush(PATIENT);

      // The shared refresh has settled, so the next expiry negotiates a fresh one.
      http.get(USER_URL).subscribe({
        next: () => {
          completed++;
          expect(completed).toBe(2);
          expect(tokens.getAccessToken()).toBe('second-rotated-access');
          expect(tokens.getRefreshToken()).toBe('second-rotated-refresh');
          done();
        },
        error: done.fail,
      });

      httpMock.expectOne(USER_URL).flush(tokenExpiredBody(), { status: 401, statusText: 'Unauthorized' });
      httpMock.expectOne(REFRESH_URL).flush({
        access: 'second-rotated-access',
        refresh: 'second-rotated-refresh',
      });
      httpMock.expectOne(USER_URL).flush(PATIENT);
    });
  });

  describe('when the refresh fails', () => {
    it('clears the stored tokens and the session, and surfaces the original error', (done) => {
      tokens.saveTokens({ access: TOKENS.access, refresh: TOKENS.refresh });
      // Reach a confirmed session first.
      http.get(USER_URL).subscribe();
      httpMock.expectOne(USER_URL).flush(PATIENT);

      http.get(CONFIG_URL).subscribe({
        next: () => done.fail('the request should have failed'),
        error: (error) => {
          expect(error).toBeInstanceOf(HttpErrorResponse);
          expect((error as HttpErrorResponse).status).toBe(401);
          expect(tokens.getAccessToken()).toBeNull();
          expect(tokens.getRefreshToken()).toBeNull();
          expect(auth.state).toBe('anonymous');
          expect(auth.currentUser).toBeNull();
          done();
        },
      });

      httpMock.expectOne(CONFIG_URL).flush(tokenExpiredBody(), { status: 401, statusText: 'Unauthorized' });
      httpMock
        .expectOne(REFRESH_URL)
        .flush({ detail: 'Token is invalid or expired', code: 'token_not_valid' }, { status: 401, statusText: 'Unauthorized' });

      // The failed session must not be replayed.
      httpMock.expectNone(CONFIG_URL);
    });

    it('clears the session without a refresh request when no refresh token is stored', (done) => {
      tokens.saveAccessToken(TOKENS.access);

      http.get(USER_URL).subscribe({
        next: () => done.fail('the request should have failed'),
        error: () => {
          expect(tokens.hasTokens()).toBe(false);
          expect(auth.state).toBe('anonymous');
          done();
        },
      });

      httpMock.expectOne(USER_URL).flush(tokenExpiredBody(), { status: 401, statusText: 'Unauthorized' });
      httpMock.expectNone(REFRESH_URL);
    });

    it('leaves the session intact when the backend is unreachable', (done) => {
      tokens.saveTokens({ access: TOKENS.access, refresh: TOKENS.refresh });

      http.get(USER_URL).subscribe();
      httpMock.expectOne(USER_URL).flush(PATIENT);

      http.get(CONFIG_URL).subscribe({
        next: () => done.fail('the request should have failed'),
        error: () => {
          // A transport failure is not an expired token, so the stored pair must
          // survive. The interceptor never claims a session on its own: only
          // AuthService moves the state to authenticated.
          expect(tokens.hasTokens()).toBe(true);
          expect(auth.state).not.toBe('anonymous');
          done();
        },
      });

      httpMock.expectOne(CONFIG_URL).error(new ErrorEvent('error'), { status: 0, statusText: 'Network error' });
      httpMock.expectNone(REFRESH_URL);
    });
  });

  describe('unrelated 401 responses', () => {
    it('does not refresh when the backend says no credentials were provided', (done) => {
      tokens.saveTokens({ access: TOKENS.access, refresh: TOKENS.refresh });

      http.get(CONFIG_URL).subscribe({
        next: () => done.fail('the request should have failed'),
        error: (error) => {
          expect((error as HttpErrorResponse).status).toBe(401);
          httpMock.expectNone(REFRESH_URL);
          // The stored pair is untouched: nothing says it is unusable.
          expect(tokens.hasTokens()).toBe(true);
          done();
        },
      });

      httpMock.expectOne(CONFIG_URL).flush(notAuthenticatedBody(), { status: 401, statusText: 'Unauthorized' });
    });

    it('does not refresh on a forbidden tenant failure', (done) => {
      tokens.saveTokens({ access: TOKENS.access, refresh: TOKENS.refresh });

      http.get(CONFIG_URL).subscribe({
        next: () => done.fail('the request should have failed'),
        error: (error) => {
          expect((error as HttpErrorResponse).status).toBe(403);
          httpMock.expectNone(REFRESH_URL);
          expect(tokens.hasTokens()).toBe(true);
          done();
        },
      });

      httpMock.expectOne(CONFIG_URL).flush(
        { detail: 'Token does not contain tenant information', code: 'forbidden' },
        { status: 403, statusText: 'Forbidden' },
      );
    });

    it('does not refresh on a server error', (done) => {
      tokens.saveTokens({ access: TOKENS.access, refresh: TOKENS.refresh });

      http.get(CONFIG_URL).subscribe({
        next: () => done.fail('the request should have failed'),
        error: (error) => {
          expect((error as HttpErrorResponse).status).toBe(500);
          httpMock.expectNone(REFRESH_URL);
          expect(tokens.hasTokens()).toBe(true);
          done();
        },
      });

      httpMock.expectOne(CONFIG_URL).flush('boom', { status: 500, statusText: 'Server Error' });
    });

    it('does not refresh a request that was already replayed', (done) => {
      tokens.saveTokens({ access: TOKENS.access, refresh: TOKENS.refresh });

      http.get(USER_URL).subscribe({
        next: () => done.fail('the request should have failed'),
        error: (error) => {
          expect((error as HttpErrorResponse).status).toBe(401);
          // The rotated pair was persisted, and no second refresh was started:
          // one rotation for one original request. A second refresh would stay
          // open, and afterEach's verify() rejects it.
          expect(tokens.getAccessToken()).toBe(ROTATED.access);
          expect(tokens.getRefreshToken()).toBe(ROTATED.refresh);
          done();
        },
      });

      httpMock.expectOne(USER_URL).flush(tokenExpiredBody(), { status: 401, statusText: 'Unauthorized' });
      httpMock.expectOne(REFRESH_URL).flush(ROTATED);

      // The replay also comes back as an expired token: it must not refresh again.
      httpMock.expectOne(USER_URL).flush(tokenExpiredBody(), { status: 401, statusText: 'Unauthorized' });
    });

    it('does not refresh an expired token on another origin', (done) => {
      tokens.saveTokens({ access: TOKENS.access, refresh: TOKENS.refresh });

      http.get(EXTERNAL_URL).subscribe({
        next: () => done.fail('the request should have failed'),
        error: () => {
          httpMock.expectNone(REFRESH_URL);
          // The session is untouched by a foreign failure.
          expect(tokens.hasTokens()).toBe(true);
          done();
        },
      });

      httpMock.expectOne(EXTERNAL_URL).flush(tokenExpiredBody(), { status: 401, statusText: 'Unauthorized' });
    });
  });
});
