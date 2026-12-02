import { TokenStorageService, ACCESS_TOKEN_KEY, REFRESH_TOKEN_KEY } from './token-storage.service';

/**
 * The service has no dependencies, so it is instantiated directly instead of
 * through the TestBed injector: each test needs an instance built against the
 * storage available at that moment, which is either the real sessionStorage or
 * the in-memory fallback used when the specs below make storage unusable.
 */
describe('TokenStorageService', () => {
  let service: TokenStorageService;

  function createService(): TokenStorageService {
    return new TokenStorageService();
  }

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    service = createService();
  });

  afterEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  describe('saving and retrieving tokens', () => {
    it('saves the access token and the refresh token separately', () => {
      service.saveTokens({ access: 'access-token-value', refresh: 'refresh-token-value' });

      expect(service.getAccessToken()).toBe('access-token-value');
      expect(service.getRefreshToken()).toBe('refresh-token-value');
      expect(service.hasTokens()).toBe(true);
    });

    it('stores both tokens under WaruWenJo-namespaced keys', () => {
      service.saveTokens({ access: 'access-token-value', refresh: 'refresh-token-value' });

      expect(sessionStorage.getItem(ACCESS_TOKEN_KEY)).toBe('access-token-value');
      expect(sessionStorage.getItem(REFRESH_TOKEN_KEY)).toBe('refresh-token-value');
    });

    it('returns a token trimmed, while keeping the stored value untouched', () => {
      // A token is always compared and forwarded as an exact string: trimming on
      // read prevents a stray newline from corrupting the Authorization header,
      // without rewriting what is actually stored.
      service.saveTokens({ access: '  padded-token  ', refresh: 'refresh-token-value' });

      expect(service.getAccessToken()).toBe('padded-token');
      expect(service.getRefreshToken()).toBe('refresh-token-value');
      expect(sessionStorage.getItem(ACCESS_TOKEN_KEY)).toBe('  padded-token  ');
    });

    it('saves the access token on its own and keeps the refresh token', () => {
      service.saveTokens({ access: 'first-access', refresh: 'first-refresh' });

      service.saveAccessToken('second-access');

      expect(service.getAccessToken()).toBe('second-access');
      expect(service.getRefreshToken()).toBe('first-refresh');
      expect(service.hasTokens()).toBe(true);
    });

    it('saves the refresh token on its own and keeps the access token', () => {
      service.saveTokens({ access: 'first-access', refresh: 'first-refresh' });

      service.saveRefreshToken('second-refresh');

      expect(service.getAccessToken()).toBe('first-access');
      expect(service.getRefreshToken()).toBe('second-refresh');
      expect(service.hasTokens()).toBe(true);
    });
  });

  describe('missing tokens', () => {
    it('returns null and reports no tokens when nothing was ever stored', () => {
      expect(service.getAccessToken()).toBeNull();
      expect(service.getRefreshToken()).toBeNull();
      expect(service.hasTokens()).toBe(false);
    });

    it('reports no tokens when only one of the pair is stored', () => {
      sessionStorage.setItem(ACCESS_TOKEN_KEY, 'access-token-value');

      service = createService();

      expect(service.getAccessToken()).toBe('access-token-value');
      expect(service.getRefreshToken()).toBeNull();
      expect(service.hasTokens()).toBe(false);
    });

    it('treats a null, empty or blank stored value as a missing token', () => {
      sessionStorage.setItem(ACCESS_TOKEN_KEY, '');
      sessionStorage.setItem(REFRESH_TOKEN_KEY, '   ');

      service = createService();

      expect(service.getAccessToken()).toBeNull();
      expect(service.getRefreshToken()).toBeNull();
      expect(service.hasTokens()).toBe(false);
    });

    it('treats the literal strings "null" and "undefined" as a missing token', () => {
      // A token coerced with String(undefined) or String(null) must never be
      // forwarded as a credential.
      sessionStorage.setItem(ACCESS_TOKEN_KEY, 'null');
      sessionStorage.setItem(REFRESH_TOKEN_KEY, 'undefined');

      service = createService();

      expect(service.getAccessToken()).toBeNull();
      expect(service.getRefreshToken()).toBeNull();
      expect(service.hasTokens()).toBe(false);
    });
  });

  describe('clearing tokens', () => {
    it('removes both tokens', () => {
      service.saveTokens({ access: 'access-token-value', refresh: 'refresh-token-value' });

      service.clearTokens();

      expect(service.getAccessToken()).toBeNull();
      expect(service.getRefreshToken()).toBeNull();
      expect(service.hasTokens()).toBe(false);
      expect(sessionStorage.getItem(ACCESS_TOKEN_KEY)).toBeNull();
      expect(sessionStorage.getItem(REFRESH_TOKEN_KEY)).toBeNull();
    });

    it('is a no-op when nothing is stored', () => {
      expect(() => service.clearTokens()).not.toThrow();

      expect(service.getAccessToken()).toBeNull();
      expect(service.getRefreshToken()).toBeNull();
    });

    it('leaves no token behind when clearing after a partial save', () => {
      service.saveTokens({ access: 'access-token-value', refresh: null });

      service.clearTokens();

      expect(sessionStorage.getItem(ACCESS_TOKEN_KEY)).toBeNull();
      expect(sessionStorage.getItem(REFRESH_TOKEN_KEY)).toBeNull();
    });
  });

  describe('replacing existing tokens', () => {
    it('replaces both tokens and leaves no trace of the previous pair', () => {
      service.saveTokens({ access: 'old-access', refresh: 'old-refresh' });

      service.saveTokens({ access: 'new-access', refresh: 'new-refresh' });

      expect(service.getAccessToken()).toBe('new-access');
      expect(service.getRefreshToken()).toBe('new-refresh');
      expect(sessionStorage.getItem(ACCESS_TOKEN_KEY)).toBe('new-access');
      expect(sessionStorage.getItem(REFRESH_TOKEN_KEY)).toBe('new-refresh');
    });

    it('replaces a token refreshed in place without dropping the other one', () => {
      service.saveTokens({ access: 'old-access', refresh: 'old-refresh' });

      // SimpleJWT rotates the refresh token: only that half of the pair changes.
      service.saveRefreshToken('rotated-refresh');

      expect(service.getAccessToken()).toBe('old-access');
      expect(service.getRefreshToken()).toBe('rotated-refresh');
    });

    it('removes a token that is replaced by an empty value', () => {
      service.saveTokens({ access: 'access-token-value', refresh: 'refresh-token-value' });

      service.saveTokens({ access: '', refresh: '   ' });

      expect(service.getAccessToken()).toBeNull();
      expect(service.getRefreshToken()).toBeNull();
      expect(sessionStorage.getItem(ACCESS_TOKEN_KEY)).toBeNull();
      expect(sessionStorage.getItem(REFRESH_TOKEN_KEY)).toBeNull();
    });
  });

  describe('malformed or incomplete stored data', () => {
    it('ignores a stored value that is not a string', () => {
      spyOn(sessionStorage, 'getItem').and.returnValue({ access: 'access-token-value' } as any);

      expect(service.getAccessToken()).toBeNull();
      expect(service.getRefreshToken()).toBeNull();
    });

    it('ignores a stored refresh token paired with a missing access token', () => {
      sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-token-value');

      service = createService();

      expect(service.getAccessToken()).toBeNull();
      expect(service.getRefreshToken()).toBe('refresh-token-value');
      expect(service.hasTokens()).toBe(false);
    });

    it('does not throw and reports no token when reading storage fails', () => {
      spyOn(sessionStorage, 'getItem').and.throwError('SecurityError');

      expect(() => service.getAccessToken()).not.toThrow();
      expect(service.getAccessToken()).toBeNull();
      expect(service.getRefreshToken()).toBeNull();
      expect(service.hasTokens()).toBe(false);
    });

    it('drops the stored token instead of throwing when a write fails', () => {
      service.saveTokens({ access: 'access-token-value', refresh: 'refresh-token-value' });
      spyOn(sessionStorage, 'setItem').and.throwError('QuotaExceededError');

      expect(() => service.saveAccessToken('another-access')).not.toThrow();
      expect(service.getAccessToken()).toBeNull();
    });
  });

  describe('storage isolation', () => {
    it('never writes a token to localStorage', () => {
      service.saveTokens({ access: 'access-token-value', refresh: 'refresh-token-value' });

      expect(localStorage.getItem(ACCESS_TOKEN_KEY)).toBeNull();
      expect(localStorage.getItem(REFRESH_TOKEN_KEY)).toBeNull();
      expect(localStorage.length).toBe(0);
    });

    it('does not read a token from localStorage when sessionStorage is empty', () => {
      localStorage.setItem(ACCESS_TOKEN_KEY, 'access-token-value');
      localStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-token-value');

      expect(service.getAccessToken()).toBeNull();
      expect(service.getRefreshToken()).toBeNull();
    });

    it('keeps tokens only in sessionStorage, with no second storage layer', () => {
      service.saveTokens({ access: 'access-token-value', refresh: 'refresh-token-value' });
      sessionStorage.clear();

      const freshService = createService();

      expect(freshService.getAccessToken()).toBeNull();
      expect(freshService.getRefreshToken()).toBeNull();
    });
  });

  describe('when sessionStorage is unusable', () => {
    // Safari private mode (and some embedded webviews) keep the sessionStorage
    // object but throw SecurityError on the first write, which is what the
    // in-memory fallback covers. Spying on the setter method reaches the exact
    // same code path as a read failure at storage-resolution time.
    function blockSessionStorageWrites(): void {
      spyOn(sessionStorage, 'setItem').and.throwError('SecurityError');
    }

    it('falls back to an in-memory store and still saves, reads and clears tokens', () => {
      blockSessionStorageWrites();

      service = createService();
      service.saveTokens({ access: 'access-token-value', refresh: 'refresh-token-value' });

      expect(service.getAccessToken()).toBe('access-token-value');
      expect(service.getRefreshToken()).toBe('refresh-token-value');
      expect(service.hasTokens()).toBe(true);

      service.clearTokens();

      expect(service.getAccessToken()).toBeNull();
      expect(service.getRefreshToken()).toBeNull();
    });

    it('does not keep tokens once the storage is unusable again', () => {
      blockSessionStorageWrites();

      const first = createService();
      first.saveTokens({ access: 'access-token-value', refresh: 'refresh-token-value' });

      const second = createService();

      expect(second.getAccessToken()).toBeNull();
      expect(second.getRefreshToken()).toBeNull();
    });
  });
});
