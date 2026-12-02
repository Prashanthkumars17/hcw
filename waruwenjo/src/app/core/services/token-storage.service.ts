import { Injectable } from '@angular/core';

/**
 * Storage keys, namespaced for WaruWenJo so a token can never be confused with
 * one written by another application hosted on the same origin.
 */
export const ACCESS_TOKEN_KEY = 'waruwenjo.access_token';
export const REFRESH_TOKEN_KEY = 'waruwenjo.refresh_token';

/**
 * Session-only storage of the JWT pair returned by the HCW authentication API.
 *
 * Why sessionStorage and not localStorage: tokens are scoped to one booking
 * session in one tab and must not outlive the browser session, so a shared or
 * public machine does not keep a valid patient credential. sessionStorage is
 * also per-tab, which is the granularity the booking flow works at.
 *
 * Tokens are never written to a URL, to a cookie, or to any log: this service is
 * the only component that touches them.
 */
@Injectable({
  providedIn: 'root',
})
export class TokenStorageService {
  private readonly storage: Storage;

  constructor() {
    // sessionStorage is available in every browser WaruWenJo targets; the guard
    // keeps the service usable where it is disabled (private mode, embedded
    // webviews), degrading to "no token" instead of throwing at injection time.
    this.storage = TokenStorageService.resolveStorage();
  }

  private static resolveStorage(): Storage {
    try {
      const candidate = globalThis.sessionStorage;
      // Safari private mode exposes the object but throws on access.
      const probeKey = 'waruwenjo.storage.probe';
      candidate.setItem(probeKey, '1');
      candidate.removeItem(probeKey);
      return candidate;
    } catch {
      return TokenStorageService.createMemoryStorage();
    }

  }

  /** In-memory stand-in used only when sessionStorage is unusable. */
  private static createMemoryStorage(): Storage {
    const values = new Map<string, string>();
    return {
      get length() {
        return values.size;
      },
      clear: () => values.clear(),
      getItem: (key: string) => (values.has(key) ? (values.get(key) as string) : null),
      key: (index: number) => Array.from(values.keys())[index] ?? null,
      removeItem: (key: string) => values.delete(key),
      setItem: (key: string, value: string) => {
        values.set(key, String(value));
      },
    };
  }

  /** Access token, or null when absent, empty or not a string. */
  getAccessToken(): string | null {
    return this.readToken(ACCESS_TOKEN_KEY);
  }

  /** Refresh token, or null when absent, empty or not a string. */
  getRefreshToken(): string | null {
    return this.readToken(REFRESH_TOKEN_KEY);
  }

  /**
   * Persist both tokens. A null or blank value removes that key rather than
   * storing it, so a partial response can never leave a stale token behind.
   */
  saveTokens(tokens: { access: string | null | undefined; refresh: string | null | undefined }): void {
    this.writeToken(ACCESS_TOKEN_KEY, tokens?.access);
    this.writeToken(REFRESH_TOKEN_KEY, tokens?.refresh);
  }

  /** Persist only the access token, keeping the stored refresh token. */
  saveAccessToken(accessToken: string | null | undefined): void {
    this.writeToken(ACCESS_TOKEN_KEY, accessToken);
  }

  /** Persist only the refresh token, keeping the stored access token. */
  saveRefreshToken(refreshToken: string | null | undefined): void {
    this.writeToken(REFRESH_TOKEN_KEY, refreshToken);
  }

  /** Drop both tokens. Safe to call when nothing is stored. */
  clearTokens(): void {
    this.removeQuietly(ACCESS_TOKEN_KEY);
    this.removeQuietly(REFRESH_TOKEN_KEY);
  }

  /** True when both tokens are present, so the caller can skip a refresh. */
  hasTokens(): boolean {
    return this.getAccessToken() !== null && this.getRefreshToken() !== null;
  }

  /**
   * Read a token defensively: a value that is missing, blank, not a string, or
   * the literal strings `null`/`undefined` (what `String(undefined)` produces)
   * is treated as absent instead of being handed to an `Authorization` header.
   */
  private readToken(key: string): string | null {
    let raw: string | null = null;
    try {
      raw = this.storage.getItem(key);
    } catch {
      return null;
    }

    if (typeof raw !== 'string') {
      return null;
    }

    const value = raw.trim();
    if (value.length === 0 || value === 'null' || value === 'undefined') {
      return null;
    }

    return value;
  }

  /** Write a token, removing the key when there is nothing usable to store. */
  private writeToken(key: string, value: string | null | undefined): void {
    if (typeof value !== 'string' || value.trim().length === 0) {
      this.removeQuietly(key);
      return;
    }

    try {
      this.storage.setItem(key, value);
    } catch {
      // Storage full or blocked: keep the in-memory state consistent by
      // dropping the key rather than leaving a stale value behind.
      this.removeQuietly(key);
    }
  }

  private removeQuietly(key: string): void {
    try {
      this.storage.removeItem(key);
    } catch {
      // Nothing to do: the key is unusable, which reads back as absent anyway.
    }
  }
}
