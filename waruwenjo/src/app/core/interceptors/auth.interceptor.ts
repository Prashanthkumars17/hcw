import { inject } from '@angular/core';
import {
  HttpErrorResponse,
  HttpHandlerFn,
  HttpInterceptorFn,
  HttpRequest,
} from '@angular/common/http';
import { Observable, throwError } from 'rxjs';
import { map, switchMap, tap, shareReplay, catchError } from 'rxjs/operators';

import { environment } from '../../../environments/environment';
import { AuthService } from '../services/auth.service';
import { TokenStorageService } from '../services/token-storage.service';

/**
 * Paths of the HCW authentication API that never carry the `Authorization`
 * header. They are `AllowAny` on the backend, so a stale access token would add
 * nothing; these paths mirror `AuthService`, which is the single place the API
 * surface is described. `'/auth/token/'` also covers `'/auth/token/refresh/'`.
 */
const UNAUTHENTICATED_PATHS = [
  '/auth/login/',
  '/auth/registration/',
  '/auth/send-verification-code/',
  '/auth/token/',
  '/auth/verify-email/',
  '/auth/password/reset/',
];

/**
 * Paths whose failures must never start a refresh. Refreshing while answering
 * `/auth/token/refresh/` would recurse, a rejected credential on `/auth/login/`,
 * `/auth/token/` or `/auth/send-verification-code/` cannot be fixed by a new
 * access token, and refreshing while logging out is meaningless.
 */
const NON_REFRESHABLE_PATHS = [...UNAUTHENTICATED_PATHS, '/auth/logout/'];

/**
 * Origin of the backend API, resolved once from the environment. Tokens are only
 * ever attached to a request whose resolved origin equals this, so a
 * misconfigured or third-party URL can never receive a patient credential.
 */
const API_ORIGIN = resolveOrigin(environment.apiBaseUrl);

/**
 * Origin of a URL, using the document as the base so that a relative URL
 * resolves to the app's own origin instead of throwing. Relative URLs therefore
 * never match `API_ORIGIN` and are treated as foreign by this interceptor.
 */
function resolveOrigin(url: string): string | null {
  try {
    const base = globalThis.location?.href;
    return new URL(url, base).origin;
  } catch {
    return null;
  }
}

function isBackendRequest(url: string): boolean {
  return API_ORIGIN !== null && resolveOrigin(url) === API_ORIGIN;
}

function isUnauthenticatedPath(url: string): boolean {
  return UNAUTHENTICATED_PATHS.some((path) => url.includes(path));
}

function isNonRefreshablePath(url: string): boolean {
  return NON_REFRESHABLE_PATHS.some((path) => url.includes(path));
}

function withBearer(
  request: HttpRequest<unknown>,
  accessToken: string | null,
): HttpRequest<unknown> {
  if (!accessToken) {
    return request;
  }

  return request.clone({ setHeaders: { Authorization: `Bearer ${accessToken}` } });
}

/**
 * True only when the backend rejected the JWT itself.
 *
 * SimpleJWT answers `{"detail": "Token is invalid or expired", "code":
 * "token_not_valid"}` for an expired or malformed access token, while unrelated
 * 401s have a different shape: `{"detail": "Authentication credentials were not
 * provided."}` for a missing session, `{"error": "Invalid auth_token"}` for the
 * anonymous-token endpoint. Tenant failures are `403` with `code: 'forbidden'`,
 * or 401 when the token's tenant simply does not match. Refreshing only on the
 * first shape keeps a permission or credential error from being mistaken for an
 * expiry, which would silently swap the session for a new one.
 */
function isTokenExpiredError(error: unknown): error is HttpErrorResponse {
  if (!(error instanceof HttpErrorResponse) || error.status !== 401) {
    return false;
  }

  const body = error.error;
  return typeof body === 'object' && body !== null && (body as { code?: unknown }).code === 'token_not_valid';
}

/**
 * In-flight refresh, shared by every 401 waiting for a new access token.
 *
 * SimpleJWT is configured with `ROTATE_REFRESH_TOKENS` and the backend has no
 * `token_blacklist` app, so two concurrent refreshes of the same token leave one
 * of them holding a rotated-away credential with no way to recover. One shared
 * observable per refresh is what prevents that.
 */
let refreshInFlight: Observable<string> | null = null;

function refreshAccessToken(auth: AuthService): Observable<string> {
  if (refreshInFlight === null) {
    refreshInFlight = auth.refreshToken().pipe(
      map((response) => response.access),
      tap({
        next: () => {
          refreshInFlight = null;
        },
        error: () => {
          refreshInFlight = null;
        },
      }),
      // refCount false: the replay must survive an unsubscribing caller, so the
      // retry always receives the token that was just negotiated.
      shareReplay({ bufferSize: 1, refCount: false }),
    );
  }

  return refreshInFlight;
}

/**
 * Attaches the session's access token to backend API requests, and refreshes it
 * once when the backend reports that the token itself has expired.
 *
 * `AuthService` owns the token pair and the session state, so this interceptor
 * only decides when to ask for a new access token and which requests may carry
 * one. It never navigates: where to send a patient whose session died is a
 * routing concern for a later stage.
 *
 * Requests are deliberately NOT credentialed. The backend also sets `_auth` /
 * `_refresh` cookies on login, and cookies are shared by every port of
 * `localhost`, so a credentialed WaruWenJo would both overwrite the cookie of
 * whoever is signed in to the HCW patient app and be authenticated as that
 * person whenever it has no token of its own. WaruWenJo's identity comes from
 * its own bearer token only; the hand-over to HCW uses a single-use code
 * (`AuthService.createHandoffCode`), not shared cookies.
 */
export const authInterceptor: HttpInterceptorFn = (
  request: HttpRequest<unknown>,
  next: HttpHandlerFn,
) => {
  const auth = inject(AuthService);
  const tokens = inject(TokenStorageService);

  // A token is a credential, so it is only ever attached to the API origin this
  // application was built against.
  if (!isBackendRequest(request.url)) {
    return next(request);
  }

  const authenticatedRequest = isUnauthenticatedPath(request.url)
    ? request
    : withBearer(request, tokens.getAccessToken());

  return next(authenticatedRequest).pipe(
    catchError((error: unknown) => {
      if (!isTokenExpiredError(error) || isNonRefreshablePath(authenticatedRequest.url)) {
        return throwError(() => error);
      }

      // Refresh, then replay the original request once. The replayed request is
      // not routed back through this handler, so it cannot start a second
      // refresh: the retry count is bounded by construction. The retried request
      // deliberately carries no marker header, because the backend's
      // `CORS_ALLOW_HEADERS` is an explicit allow-list that a custom header would
      // have to be added to first.
      //
      // Only the refresh itself decides whether the session is unusable: a replay
      // that still fails must not discard the tokens the refresh just obtained.
      return refreshAccessToken(auth).pipe(
        catchError(() => {
          auth.resetSession();
          return throwError(() => error);
        }),
        switchMap((accessToken) => next(withBearer(authenticatedRequest, accessToken))),
      );
    }),
  );
};
