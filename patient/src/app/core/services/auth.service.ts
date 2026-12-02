import { Injectable, inject } from '@angular/core';
import { HttpBackend, HttpClient } from '@angular/common/http';
import { BehaviorSubject, Observable, firstValueFrom, from, switchMap, tap, shareReplay, catchError, of } from 'rxjs';
import { environment } from '../../../environments/environment';
import { User, LoginRequest, LoginResponse, RegisterRequest, MagicLinkRequest, MagicLinkVerify, TokenAuthRequest, TokenAuthResponse } from '../models/user.model';
import { StorageService } from './storage.service';
import { TranslationService } from './translation.service';

@Injectable({
  providedIn: 'root'
})
export class AuthService {
  // Relative base ('/api' in prod). AuthInterceptor rebases root-relative URLs
  // onto the selected instance origin, so native builds reach the right backend.
  private apiUrl = environment.apiUrl;
  private currentUserSubject = new BehaviorSubject<User | null>(null);
  public currentUser$ = this.currentUserSubject.asObservable();
  private isAuthenticatedSubject = new BehaviorSubject<boolean>(false);
  public isAuthenticated$ = this.isAuthenticatedSubject.asObservable();
  public authReady: Promise<void>;
  private translationService = inject(TranslationService);
  // Bypasses the interceptors on purpose: redeeming a hand-off code must not
  // carry whatever token an earlier session left in storage.
  private handoffHttp = new HttpClient(inject(HttpBackend));
  private handoffAttempt: Promise<'none' | 'ok' | 'failed'>;
  private handoffResult: 'none' | 'ok' | 'failed' = 'none';

  constructor(
    private http: HttpClient,
    private storage: StorageService
  ) {
    this.handoffAttempt = this.consumeHandoff().then((outcome) => (this.handoffResult = outcome));
    this.authReady = this.checkAuthStatus();
  }

  /**
   * Outcome of the sign-in hand-off in THIS page load (valid once `authReady`
   * has resolved). Only 'ok' proves the backend just confirmed a code issued to
   * the signed-in patient by the other front-end; a URL parameter proves nothing.
   */
  get handoffOutcome(): 'none' | 'ok' | 'failed' {
    return this.handoffResult;
  }

  /**
   * Sign-in hand-off from another front-end of this instance (WaruWenJo).
   *
   * The URL may carry `?handoff=<code>`: an opaque, single-use, short-lived code
   * issued by the backend to an already authenticated user. It is not a token
   * and proves nothing by itself; the backend exchanges it for a session of the
   * user it was issued to. That session REPLACES whatever an earlier visitor
   * left in this browser's storage, so a stale session can never decide who the
   * hand-off is for.
   *
   * The parameter is removed from the address bar before anything else, so the
   * code is not kept in history or re-sent on reload.
   *
   * - 'none':   no hand-off in the URL, normal start-up.
   * - 'ok':     the session was replaced and the new user confirmed.
   * - 'failed': invalid, expired or already used. The app starts signed out for
   *             this page load and never falls back to the stored session.
   */
  private async consumeHandoff(): Promise<'none' | 'ok' | 'failed'> {
    if (typeof window === 'undefined') {
      return 'none';
    }
    const url = new URL(window.location.href);
    const code = url.searchParams.get('handoff');
    if (code === null) {
      return 'none';
    }
    url.searchParams.delete('handoff');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);

    if (!code) {
      return 'failed';
    }
    try {
      const tokens = await firstValueFrom(
        this.handoffHttp.post<{ access?: string; refresh?: string }>(
          `${this.apiUrl}/auth/handoff/redeem/`,
          { code },
          { withCredentials: true },
        ),
      );
      if (!tokens?.access || !tokens?.refresh) {
        return 'failed';
      }
      await this.storage.set('access_token', tokens.access);
      await this.storage.set('refresh_token', tokens.refresh);
      // Confirm the identity with the backend before reporting success.
      await firstValueFrom(this.getCurrentUser());
      this.isAuthenticatedSubject.next(true);
      return 'ok';
    } catch {
      this.currentUserSubject.next(null);
      this.isAuthenticatedSubject.next(false);
      return 'failed';
    }
  }

  private async checkAuthStatus(): Promise<void> {
    // Defer past this constructor. AuthInterceptor injects AuthService, so this
    // constructor runs while the injector is still building HTTP_INTERCEPTORS;
    // an HTTP request issued synchronously from here re-enters that token and
    // every later request then fails with NG0200 (getConfig() hides it behind
    // catchError, leaving the login screen on "platform temporarily unavailable").
    await Promise.resolve();

    // A hand-off decides the session on its own. After a failed one, do not
    // validate the stored session: it belongs to whoever used this browser
    // before, not to the person this page load was meant for.
    if ((await this.handoffAttempt) !== 'none') {
      return;
    }

    // Always attempt to validate the session via /auth/user/.
    // The auth interceptor sends HttpOnly cookies (_auth, _refresh) with
    // every request (withCredentials: true), so Django can authenticate
    // the user even when no tokens are stored in Ionic Storage.
    try {
      await firstValueFrom(this.getCurrentUser());
      this.isAuthenticatedSubject.next(true);
      return;
    } catch {
      // Session is not valid: clear stale storage and stay unauthenticated.
      await this.storage.remove('access_token');
      await this.storage.remove('refresh_token');
    }
  }

  login(credentials: LoginRequest): Observable<LoginResponse> {
    return this.http.post<LoginResponse>(`${this.apiUrl}/auth/login/`, credentials)
      .pipe(
        switchMap(async (response) => {
          if (response.access) {
            await this.storage.set('access_token', response.access);
            await this.storage.set('refresh_token', response.refresh);
            this.isAuthenticatedSubject.next(true);
            await firstValueFrom(this.getCurrentUser());
          }
          return response;
        })
      );
  }

  register(data: RegisterRequest): Observable<any> {
    return this.http.post<LoginResponse>(`${this.apiUrl}/auth/registration/`, data)
      .pipe(
        switchMap(async (response) => {
          // A genuinely new account returns tokens; a duplicate email does not,
          // so an existing account can never be taken over by submitting its
          // address. Only a token-bearing response establishes a session.
          if (response?.access && response?.refresh) {
            await this.storage.set('access_token', response.access);
            await this.storage.set('refresh_token', response.refresh);
            this.isAuthenticatedSubject.next(true);
            await firstValueFrom(this.getCurrentUser());
          }
          return response;
        })
      );
  }

  private configCache$: Observable<any> | null = null;
  private configData: any = null;

  getConfig(): Observable<any> {
    if (!this.configCache$) {
      this.configCache$ = this.http.get(`${this.apiUrl}/config/`).pipe(
        tap(config => this.configData = config),
        catchError(() => of(null)),
        shareReplay(1)
      );
    }
    return this.configCache$;
  }

  getConfigSnapshot(): any {
    return this.configData;
  }

  invalidateConfigCache(): void {
    this.configCache$ = null;
    this.configData = null;
  }

  /**
   * Preload config before app renders.
   * Called via APP_INITIALIZER.
   */
  initConfig(): Promise<any> {
    // No component may run (and none can use a stale token) before a hand-off
    // in the URL has been settled.
    return this.handoffAttempt.then(() => firstValueFrom(this.getConfig()));
  }

  verifyEmail(token: string): Observable<any> {
    return this.http.get(`${this.apiUrl}/auth/verify-email/`, { params: { token } });
  }

  forgotPassword(data: { email: string }): Observable<any> {
    return this.http.post(`${this.apiUrl}/auth/password/reset/`, data);
  }

  resetPasswordConfirm(data: {
    uid: string;
    token: string;
    new_password1: string;
    new_password2: string;
  }): Observable<{ detail: string }> {
    return this.http.post<{ detail: string }>(`${this.apiUrl}/auth/password/reset/confirm/`, data);
  }

  sendVerificationCode(email: string): Observable<{ detail: string; auth_token: string }> {
    return this.http.post<{ detail: string; auth_token: string }>(
      `${this.apiUrl}/auth/send-verification-code/`, { email }
    );
  }

  loginWithToken(data: TokenAuthRequest): Observable<TokenAuthResponse> {
    return this.http.post<TokenAuthResponse>(`${this.apiUrl}/auth/token/`, data)
      .pipe(
        switchMap(async (response) => {
          if (response.access && response.refresh) {
            await this.storage.set('access_token', response.access);
            await this.storage.set('refresh_token', response.refresh);
            this.isAuthenticatedSubject.next(true);
            await firstValueFrom(this.getCurrentUser());
          }
          return response;
        })
      );
  }

  getCurrentUser(): Observable<User> {
    return this.http.get<User>(`${this.apiUrl}/auth/user/`)
      .pipe(
        tap(user => {
          this.currentUserSubject.next(user);
          if (user.preferred_language) {
            this.translationService.setLanguage(user.preferred_language);
          }
        })
      );
  }

  uploadProfilePicture(file: File): Observable<User> {
    const formData = new FormData();
    formData.append('picture', file);
    return this.http.patch<User>(`${this.apiUrl}/auth/user/`, formData)
      .pipe(
        tap(user => this.currentUserSubject.next(user))
      );
  }

  updateProfile(data: Partial<User>): Observable<User> {
    return this.http.patch<User>(`${this.apiUrl}/auth/user/`, data)
      .pipe(
        tap(user => this.currentUserSubject.next(user))
      );
  }

  get currentUserValue(): User | null {
    return this.currentUserSubject.value;
  }

  get isAuthenticatedValue(): boolean {
    return this.isAuthenticatedSubject.value;
  }

  async logout() {
    // Call backend to blacklist the refresh token
    const refreshToken = await this.storage.get('refresh_token');
    if (refreshToken) {
      try {
        await firstValueFrom(
          this.http.post(`${this.apiUrl}/auth/logout/`, { refresh: refreshToken })
        );
      } catch {
        // Ignore errors, we're logging out anyway
      }
    }

    await this.storage.clear();
    this.currentUserSubject.next(null);
    this.isAuthenticatedSubject.next(false);
  }

  async getToken(): Promise<string | null> {
    return await this.storage.get('access_token');
  }

  async getRefreshToken(): Promise<string | null> {
    return await this.storage.get('refresh_token');
  }

  refreshToken(): Observable<{ access: string }> {
    return from(this.storage.get('refresh_token')).pipe(
      switchMap(refresh => {
        if (!refresh) {
          throw new Error('No refresh token available');
        }
        return this.http.post<{ access: string }>(`${this.apiUrl}/auth/token/refresh/`, { refresh });
      }),
      switchMap(async (response) => {
        if (response.access) {
          await this.storage.set('access_token', response.access);
        }
        return response;
      })
    );
  }
}
