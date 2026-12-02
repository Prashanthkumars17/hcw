import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Observable, BehaviorSubject, throwError, of, firstValueFrom } from 'rxjs';
import { map, tap, catchError, shareReplay, switchMap } from 'rxjs/operators';

import { environment } from '../../../environments/environment';
import { ApiService } from './api.service';
import { TokenStorageService } from './token-storage.service';
import {
  AuthConfig,
  AuthUser,
  LoginRequest,
  LoginResponse,
  PasswordResetConfirmRequest,
  PasswordResetRequest,
  PasswordResetResponse,
  RegisterRequest,
  RegisterResponse,
  SendVerificationCodeRequest,
  SendVerificationCodeResponse,
  TokenAuthRequest,
  TokenRefreshRequest,
  TokenRefreshResponse,
  TokenAuthResponse,
  VerifyEmailResponse,
} from '../models/auth.model';

/**
 * Resolved state of the WaruWenJo patient session.
 *
 * - `unknown`: nothing has confirmed or refuted the stored tokens yet (before
 *   `restoreSession()`, or after a network failure that keeps the tokens for a
 *   later retry).
 * - `authenticated`: the backend confirmed the identity, either with
 *   `GET /auth/user/` or through a login/token response that carried the user.
 * - `anonymous`: there is nothing to authenticate, or the stored tokens were
 *   rejected and cleared.
 *
 * A token string alone never makes the session `authenticated`.
 */
export type AuthSessionState = 'unknown' | 'authenticated' | 'anonymous';

/**
 * Outcome of a passwordless login attempt:
 * - `authenticated`: the identity is confirmed and the tokens are stored.
 * - `verification_required`: the backend emailed or texted a 6-digit code, so
 *   the same `auth_token` must be posted again with `verification_code`.
 */
export type CodeLoginOutcome =
  | { status: 'authenticated'; user: AuthUser }
  | { status: 'verification_required'; message: string };

/** Why an authentication call failed, so no caller has to match on backend strings. */
export type AuthFailureReason =
  /** Login rejected: wrong password, unknown email, or an account that has not verified its email yet. */
  | 'invalid_credentials'
  /** The backend refuses password login for this role (constance `enable_patient_password_login` is False by default, `disable_password_login`). */
  | 'password_login_disabled'
  /** The backend refuses new registrations (constance `enable_registration`). */
  | 'registration_disabled'
  /** The 6-digit code did not match, or was missing while required. */
  | 'invalid_verification_code'
  /** Too many code attempts for this `auth_token`; a new code must be requested. */
  | 'too_many_attempts'
  /** The `auth_token` from `/auth/send-verification-code/` was missing, unknown or expired. */
  | 'invalid_auth_token'
  /** A refresh token or an authenticated call was rejected: expired, invalid, or issued for another tenant. */
  | 'token_invalid'
  /** No refresh token is stored, so a refresh cannot even be attempted. */
  | 'token_missing'
  /** The request never reached the backend. */
  | 'network'
  /** The backend answered 5xx. */
  | 'server'
  /** Anything this classifier does not recognise. */
  | 'unknown';

/** Error raised by every failing operation of this service. */
export class AuthError extends Error {
  readonly reason: AuthFailureReason;
  readonly httpStatus?: number;

  constructor(reason: AuthFailureReason, message: string, httpStatus?: number) {
    super(message);
    this.name = 'AuthError';
    this.reason = reason;
    this.httpStatus = httpStatus;
  }
}

/**
 * Patient authentication for the WaruWenJo booking flow.
 *
 * Every call targets an endpoint that already exists on the HCW backend: this is
 * not a new API. The service owns the session identity (`currentUser$`,
 * `state$`) and delegates every token read and write to
 * {@link TokenStorageService}, the only component allowed to touch tokens.
 *
 * Deliberately out of scope here: attaching the `Authorization` header (the HTTP
 * interceptor of the next stage) and route guarding.
 */
@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly apiService = inject(ApiService);
  private readonly tokens = inject(TokenStorageService);

  private readonly stateSubject = new BehaviorSubject<AuthSessionState>('unknown');
  private readonly userSubject = new BehaviorSubject<AuthUser | null>(null);

  private restorePromise: Promise<void> | null = null;
  private configCache: Observable<AuthConfig> | null = null;

  /** Resolved session state: see {@link AuthSessionState}. */
  readonly state$: Observable<AuthSessionState> = this.stateSubject.asObservable();

  /** True only once the backend has confirmed the identity of the stored tokens. */
  readonly isAuthenticated$: Observable<boolean> = this.state$.pipe(
    map((state) => state === 'authenticated'),
  );

  /** Confirmed patient identity, or null when the session is not authenticated. */
  readonly currentUser$: Observable<AuthUser | null> = this.userSubject.asObservable();

  /** Current session state, for guards and imperative checks. */
  get state(): AuthSessionState {
    return this.stateSubject.value;
  }

  /** Current patient identity, or null. */
  get currentUser(): AuthUser | null {
    return this.userSubject.value;
  }

  /**
   * Validate the tokens persisted by a previous page load against the backend.
   *
   * This is the app-start entry point (a bootstrap call, or an
   * `APP_INITIALIZER`), never the constructor: injecting the service must not
   * start an HTTP request. It always resolves, so a failure becomes a state
   * change (`anonymous` or `unknown`) rather than a rejected app start.
   */
  restoreSession(): Promise<void> {
    if (!this.restorePromise) {
      this.restorePromise = this.hydrate();
    }
    return this.restorePromise;
  }

  private async hydrate(): Promise<void> {
    // Half a token pair is not a session: refuse here rather than treat a lone
    // access token, left over by a partial write, as an authenticated user.
    if (!this.tokens.hasTokens()) {
      this.stateSubject.next('anonymous');
      return;
    }

    try {
      await firstValueFrom(this.loadCurrentUser());
      return;
    } catch (error) {
      if (!(error instanceof AuthError) || error.reason !== 'token_invalid') {
        // Network or server failure: the identity is not confirmed, so the
        // session is not authenticated, but the tokens are kept for a retry.
        this.stateSubject.next('unknown');
        return;
      }
    }

    // The access token is expired, invalid, or was issued for another tenant:
    // one refresh, then one identity check.
    try {
      await firstValueFrom(this.refreshToken());
      await firstValueFrom(this.loadCurrentUser());
    } catch {
      this.resetSession();
    }
  }

  /**
   * Password login through `POST /auth/login/`.
   *
   * The backend answers 403 when password login is disabled for the role
   * (constance `enable_patient_password_login`, False by default, which is why
   * the code-based login is the primary patient path), and 400 "Unable to log in
   * with provided credentials." both for a wrong password and for an account
   * that has not verified its email yet, because registration creates an
   * inactive user.
   */
  login(credentials: LoginRequest): Observable<AuthUser> {
    return this.http.post<LoginResponse>(this.endpoint('/auth/login/'), credentials).pipe(
      switchMap((response) => {
        if (!response?.access || !response?.refresh) {
          return throwError(
            () =>
              new AuthError(
                'unknown',
                'The login response did not carry a token pair.',
                undefined,
              ),
          );
        }

        this.tokens.saveTokens({ access: response.access, refresh: response.refresh });

        if (response.user) {
          return of(response.user);
        }

        // The login response embeds the user (dj_rest_auth's JWTSerializer uses
        // the HCW UserDetailsSerializer); fetch it explicitly when it is missing.
        return this.loadCurrentUser();
      }),
      tap((user) => this.markAuthenticated(user)),
      catchError((error) => {
        this.markUnresolvedAsAnonymous();
        return throwError(() => this.toAuthError(error, 'Unable to log in.'));
      }),
    );
  }

  /**
   * Registration through `POST /auth/registration/`.
   *
   * A genuinely new account returns `{access, refresh, user}` and signs the
   * patient in immediately, so the booking flow can continue without a second
   * step. A duplicate email returns only a `detail` message (no tokens), so an
   * existing account can never be taken over by submitting its address.
   */
  register(data: RegisterRequest): Observable<RegisterResponse> {
    return this.http
      .post<RegisterResponse>(this.endpoint('/auth/registration/'), data)
      .pipe(
        switchMap((response) => {
          if (!response?.access || !response?.refresh) {
            // Duplicate email, or a response that carries no session: nothing to
            // sign in with, so the caller routes the patient to sign-in instead.
            return of(response);
          }

          this.tokens.saveTokens({ access: response.access, refresh: response.refresh });

          if (response.user) {
            this.markAuthenticated(response.user);
            return of(response);
          }

          // The response should embed the user (dj_rest_auth's JWTSerializer);
          // fetch it explicitly when it does not.
          return this.loadCurrentUser().pipe(map(() => response));
        }),
        catchError((error) => {
          this.markUnresolvedAsAnonymous();
          return throwError(() => this.toAuthError(error, 'Unable to create the account.'));
        }),
      );
  }

  /**
   * Ask for a 6-digit code with `POST /auth/send-verification-code/`.
   *
   * The caller keeps `auth_token` from the response: it is what
   * {@link loginWithCode} expects. An unknown email answers the same 200 with no
   * `auth_token`, so the code login that follows can only fail with
   * `invalid_auth_token`.
   */
  sendVerificationCode(email: string): Observable<SendVerificationCodeResponse> {
    const body: SendVerificationCodeRequest = { email };

    return this.http
      .post<SendVerificationCodeResponse>(this.endpoint('/auth/send-verification-code/'), body)
      .pipe(
        catchError((error) => {
          this.markUnresolvedAsAnonymous();
          return throwError(() => this.toAuthError(error, 'Unable to send the verification code.'));
        }),
      );
  }

  /**
   * Passwordless login with `POST /auth/token/`.
   *
   * The view answers:
   * - 200 with `access`/`refresh` when the code matches or is not needed yet,
   * - 202 `requires_verification` when it has just emailed or texted a code,
   * - 401 `Invalid verification_code` / `Invalid auth_token`,
   * - 429 after too many attempts.
   *
   * The 200 response carries only `user_id` and `tenant_id`, never a user
   * object, so the identity is loaded from `GET /auth/user/` before the session
   * is reported as authenticated.
   */
  loginWithCode(data: TokenAuthRequest): Observable<CodeLoginOutcome> {
    return this.http.post<TokenAuthResponse>(this.endpoint('/auth/token/'), data).pipe(
      switchMap((response) => {
        const codeSent = response?.requires_verification === true;

        if (codeSent || !response?.access || !response?.refresh) {
          return of<CodeLoginOutcome>({
            status: 'verification_required',
            message: response?.message ?? '',
          });
        }

        this.tokens.saveTokens({ access: response.access, refresh: response.refresh });

        return this.loadCurrentUser().pipe(
          map((user): CodeLoginOutcome => ({ status: 'authenticated', user })),
        );
      }),
      catchError((error) => {
        this.markUnresolvedAsAnonymous();
        return throwError(() => this.toAuthError(error, 'Unable to log in with the verification code.'));
      }),
    );
  }

  /**
   * Trade the refresh token for a new pair with
   * `POST /auth/token/refresh/`.
   *
   * SimpleJWT runs with `ROTATE_REFRESH_TOKENS`, so the response carries a new
   * refresh token that must replace the stored one, otherwise the next refresh
   * would replay a token the backend has already rotated away. A rejected
   * refresh token surfaces as `token_invalid`.
   */
  refreshToken(): Observable<TokenRefreshResponse> {
    const refresh = this.tokens.getRefreshToken();

    if (!refresh) {
      return throwError(
        () => new AuthError('token_missing', 'No refresh token is available to refresh.'),
      );
    }

    const body: TokenRefreshRequest = { refresh };

    return this.http
      .post<TokenRefreshResponse>(this.endpoint('/auth/token/refresh/'), body)
      .pipe(
        map((response) => {
          if (!response?.access) {
            throw new AuthError(
              'token_invalid',
              'The refresh response carried no access token.',
            );
          }

          if (response.refresh) {
            this.tokens.saveTokens({ access: response.access, refresh: response.refresh });
          } else {
            // Rotation disabled in this deployment: keep the refresh token that
            // is still valid instead of dropping it.
            this.tokens.saveAccessToken(response.access);
          }

          return response;
        }),
        catchError((error) =>
          throwError(() => this.toAuthError(error, 'The session could not be refreshed.')),
        ),
      );
  }

  /**
   * Log out with `POST /auth/logout/`.
   *
   * The local session is cleared first: the call only asks the backend to drop
   * its cookies and cannot revoke the refresh token, because
   * `rest_framework_simplejwt.token_blacklist` is not installed
   * (`backend/core/settings.py`). A failing request must therefore never leave
   * the UI signed in.
   */
  async logout(): Promise<void> {
    const refresh = this.tokens.getRefreshToken();

    this.resetSession();

    if (!refresh) {
      return;
    }

    try {
      await firstValueFrom(
        this.http.post<{ detail: string }>(this.endpoint('/auth/logout/'), { refresh }),
      );
    } catch {
      // Nothing to do: the local state is already cleared, and the backend has
      // no way to revoke the token server-side anyway.
    }
  }

  /**
   * Ask the backend for a single-use, short-lived code that lets the HCW patient
   * app open a session for THIS signed-in patient (`POST /auth/handoff/`).
   *
   * The code is opaque: it is not a token and identifies nobody by itself. The
   * backend binds it to the identity of the bearer token on this very request,
   * so the caller cannot choose whose session it unlocks. It expires within a
   * minute and works once.
   */
  createHandoffCode(): Observable<string> {
    return this.http.post<{ code?: string }>(this.endpoint('/auth/handoff/'), {}).pipe(
      map((response) => {
        if (!response?.code) {
          throw new AuthError('unknown', 'The hand-over response did not carry a code.');
        }
        return response.code;
      }),
      catchError((error) =>
        throwError(() =>
          error instanceof AuthError ? error : this.toAuthError(error, 'Unable to prepare the hand-over.'),
        ),
      ),
    );
  }

  /** Confirmed identity of the current session, from `GET /auth/user/`. */
  getCurrentUser(): Observable<AuthUser> {
    return this.loadCurrentUser();
  }

  /**
   * Authentication flags published by `GET /api/config/`, used to decide which
   * options WaruWenJo may offer. Nothing is assumed enabled.
   */
  getAuthConfig(): Observable<AuthConfig> {
    if (!this.configCache) {
      this.configCache = this.apiService.getConfig().pipe(
        map((config: unknown) => this.toAuthConfig(config)),
        catchError((error) => {
          // Drop the cache so a retry issues a new request instead of replaying
          // the failure forever.
          this.configCache = null;
          return throwError(() => this.toAuthError(error, 'Unable to read the configuration.'));
        }),
        shareReplay({ bufferSize: 1, refCount: false }),
      );
    }

    return this.configCache;
  }

  /** True when a patient may sign in with a password (constance flags permitting). */
  canLoginWithPassword(): Observable<boolean> {
    return this.getAuthConfig().pipe(
      map((config) => config.enable_patient_password_login && !config.force_temporary_patients),
    );
  }

  /** True when a patient may create an account (constance flags permitting). */
  canRegister(): Observable<boolean> {
    return this.getAuthConfig().pipe(
      map((config) => config.registration_enabled && !config.force_temporary_patients),
    );
  }

  /** Drop the cached configuration, e.g. after a tenant switch. */
  invalidateConfigCache(): void {
    this.configCache = null;
  }

  /**
   * Confirm a pending registration with `GET /auth/verify-email/?token=...`.
   *
   * This activates the account but issues no token, so the patient still has to
   * log in afterwards. It is a different step from the 6-digit code used by the
   * passwordless login above.
   */
  verifyEmail(token: string): Observable<VerifyEmailResponse> {
    const params = new HttpParams().set('token', token);

    return this.http
      .get<VerifyEmailResponse>(this.endpoint('/auth/verify-email/'), { params })
      .pipe(
        catchError((error) => {
          this.markUnresolvedAsAnonymous();
          return throwError(() => this.toAuthError(error, 'Unable to verify the email address.'));
        }),
      );
  }

  /** Ask for a password reset link with `POST /auth/password/reset/`. */
  requestPasswordReset(email: string): Observable<PasswordResetResponse> {
    const body: PasswordResetRequest = { email };

    return this.http
      .post<PasswordResetResponse>(this.endpoint('/auth/password/reset/'), body)
      .pipe(
        catchError((error) => {
          this.markUnresolvedAsAnonymous();
          return throwError(() => this.toAuthError(error, 'Unable to request a password reset.'));
        }),
      );
  }

  /** Complete a password reset with `POST /auth/password/reset/confirm/`. */
  confirmPasswordReset(data: PasswordResetConfirmRequest): Observable<PasswordResetResponse> {
    return this.http
      .post<PasswordResetResponse>(this.endpoint('/auth/password/reset/confirm/'), data)
      .pipe(
        catchError((error) => {
          this.markUnresolvedAsAnonymous();
          return throwError(() => this.toAuthError(error, 'Unable to reset the password.'));
        }),
      );
  }

  /** Forget the session locally: tokens, identity and state. */
  resetSession(): void {
    this.tokens.clearTokens();
    this.userSubject.next(null);
    this.stateSubject.next('anonymous');
  }

  private loadCurrentUser(): Observable<AuthUser> {
    return this.http.get<AuthUser>(this.endpoint('/auth/user/')).pipe(
      tap((user) => this.markAuthenticated(user)),
      catchError((error) =>
        throwError(() => this.toAuthError(error, 'Unable to load the authenticated patient.')),
      ),
    );
  }

  private markAuthenticated(user: AuthUser | null): void {
    this.userSubject.next(user ?? null);
    this.stateSubject.next(user ? 'authenticated' : 'anonymous');
  }

  /**
   * Resolve a still-pending session once an attempt has proven there is nothing
   * to authenticate: without this, `unknown` would survive a failed login and
   * any UI bound to the state would show a pending session forever. An already
   * confirmed session is never demoted by a later failure.
   */
  private markUnresolvedAsAnonymous(): void {
    if (this.stateSubject.value === 'unknown') {
      this.stateSubject.next('anonymous');
    }
  }

  private endpoint(path: string): string {
    return `${environment.apiBaseUrl}${path}`;
  }

  /** Keep only the four auth flags from the (much larger) config payload. */
  private toAuthConfig(config: unknown): AuthConfig {
    const raw = (config ?? {}) as Partial<Record<keyof AuthConfig, unknown>>;

    return {
      registration_enabled: !!raw.registration_enabled,
      disable_password_login: !!raw.disable_password_login,
      enable_patient_password_login: !!raw.enable_patient_password_login,
      force_temporary_patients: !!raw.force_temporary_patients,
    };
  }

  /**
   * Map a failed HTTP call onto an {@link AuthError} reason. Every branch
   * reflects a response the backend actually sends; anything unrecognised stays
   * `unknown` rather than being guessed.
   */
  private toAuthError(error: unknown, fallbackMessage: string): AuthError {
    if (error instanceof AuthError) {
      return error;
    }

    if (!(error instanceof HttpErrorResponse)) {
      return new AuthError('unknown', fallbackMessage);
    }

    const message = this.extractMessage(error) || fallbackMessage;

    if (error.status === 0) {
      return new AuthError('network', message, 0);
    }

    if (error.status >= 500) {
      return new AuthError('server', message, error.status);
    }

    if (error.status === 429) {
      // /auth/token/ rate limit after too many verification-code attempts.
      return new AuthError('too_many_attempts', message, error.status);
    }

    if (error.status === 403) {
      if (/password login is disabled/i.test(message)) {
        return new AuthError('password_login_disabled', message, error.status);
      }
      if (/registration/i.test(message)) {
        return new AuthError('registration_disabled', message, error.status);
      }
      return new AuthError('unknown', message, error.status);
    }

    if (error.status === 401 || error.status === 400) {
      if (/invalid verification_code/i.test(message)) {
        return new AuthError('invalid_verification_code', message, error.status);
      }

      if (/auth_token is required|invalid auth_token|token expired/i.test(message)) {
        return new AuthError('invalid_auth_token', message, error.status);
      }

      if (this.isTokenNotValid(error)) {
        // simplejwt: expired or malformed refresh token, or a token issued for
        // another tenant (`TenantJWTAuthentication`).
        return new AuthError('token_invalid', message, error.status);
      }

      // Login rejects with `{"non_field_errors": ["Unable to log in with provided
      // credentials."]}`, which also covers an account that has not verified its
      // email yet, since registration creates an inactive user.
      if (/credentials/i.test(message)) {
        return new AuthError('invalid_credentials', message, error.status);
      }

      return new AuthError('unknown', message, error.status);
    }

    return new AuthError('unknown', message, error.status);
  }

  /** True when the backend said the JWT itself is invalid (simplejwt `token_not_valid`). */
  private isTokenNotValid(error: HttpErrorResponse): boolean {
    const body = error.error;
    return typeof body === 'object' && body !== null && (body as { code?: unknown }).code === 'token_not_valid';
  }

  /** Pull a human-readable message out of whatever body shape the backend used. */
  private extractMessage(error: HttpErrorResponse): string {
    const body = error.error;

    if (typeof body === 'string') {
      return body;
    }

    const record = (body ?? {}) as Record<string, unknown>;
    const nonFieldErrors = record['non_field_errors'];

    if (typeof record['detail'] === 'string') {
      return record['detail'] as string;
    }
    if (Array.isArray(nonFieldErrors) && typeof nonFieldErrors[0] === 'string') {
      return nonFieldErrors[0];
    }
    if (typeof record['error'] === 'string') {
      return record['error'] as string;
    }
    if (typeof record['message'] === 'string') {
      return record['message'] as string;
    }

    return error.message ?? '';
  }
}

/**
 * Patient-facing message for a failed authentication attempt.
 *
 * Backend messages describe the API contract, not the patient's situation, and
 * some of them name account state ("Password login is disabled for patients.
 * Please use an email or SMS code."). Surfaces therefore never show a raw
 * backend error: this maps the classified reason onto wording a patient can act
 * on, and falls back to a neutral message for anything unrecognised.
 */
export function authErrorMessage(error: unknown, fallback: string): string {
  const reason = error instanceof AuthError ? error.reason : 'unknown';

  switch (reason) {
    case 'invalid_credentials':
      return 'That email address and password do not match. Please try again.';
    case 'password_login_disabled':
      return 'Password sign-in is unavailable for patient accounts. Please use a verification code instead.';
    case 'registration_disabled':
      return 'New patient accounts are not being accepted at the moment. Please try again later.';
    case 'invalid_verification_code':
      return 'That verification code is not correct or has expired. Please request a new one.';
    case 'too_many_attempts':
      return 'Too many attempts. Please request a new verification code.';
    case 'invalid_auth_token':
      return 'That verification code is not valid anymore. Please request a new one.';
    case 'token_invalid':
    case 'token_missing':
      return 'Your session has expired. Please sign in again.';
    case 'network':
      return 'We could not reach the server. Please check your connection and try again.';
    case 'server':
      return 'Something went wrong on our side. Please try again in a moment.';
    default:
      return fallback;
  }
}
