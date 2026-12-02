import { TIMEZONES, canonicalTimeZone, detectBrowserTimeZone, timezoneOptions } from './timezone';

describe('timezone', () => {
  it('exposes a non-empty list of IANA timezone identifiers', () => {
    expect(TIMEZONES.length).toBeGreaterThan(0);
    expect(TIMEZONES).toContain('Asia/Kolkata');
    expect(TIMEZONES).toContain('Europe/Zurich');
    expect(TIMEZONES).toContain('America/New_York');
    expect(TIMEZONES).toContain('UTC');
  });

  it('detects a timezone string from the browser', () => {
    // The real browser always reports an IANA zone, so the detection helper must
    // return a non-empty string in a normal environment.
    const zone = detectBrowserTimeZone();
    expect(typeof zone).toBe('string');
    expect(zone.trim().length).toBeGreaterThan(0);
  });

  describe('detection with a stubbed browser zone', () => {
    function stubZone(zone: string | undefined): void {
      spyOn(Intl, 'DateTimeFormat').and.returnValue({
        resolvedOptions: () => ({ timeZone: zone }),
      } as unknown as Intl.DateTimeFormat);
    }

    it('maps the legacy Asia/Calcutta alias to Asia/Kolkata', () => {
      stubZone('Asia/Calcutta');
      const zone = detectBrowserTimeZone();
      expect(zone).toBe('Asia/Kolkata');
      expect(TIMEZONES).toContain(zone);
    });

    it('keeps Europe/Zurich as detected', () => {
      stubZone('Europe/Zurich');
      expect(detectBrowserTimeZone()).toBe('Europe/Zurich');
    });

    it('returns an empty string when the browser reports nothing', () => {
      stubZone(undefined);
      expect(detectBrowserTimeZone()).toBe('');
    });
  });

  it('leaves non-alias zones unchanged', () => {
    expect(canonicalTimeZone('America/New_York')).toBe('America/New_York');
    expect(canonicalTimeZone('Asia/Calcutta')).toBe('Asia/Kolkata');
  });

  it('offers the list unchanged when the detected zone is known', () => {
    expect(timezoneOptions('Asia/Kolkata')).toBe(TIMEZONES);
    expect(timezoneOptions('')).toBe(TIMEZONES);
  });

  it('adds an unknown detected zone so the selector can show it', () => {
    const options = timezoneOptions('Mars/Olympus_Mons');
    expect(options).toContain('Mars/Olympus_Mons');
    expect(options.length).toBe(TIMEZONES.length + 1);
    expect(options).toContain('Asia/Kolkata');
  });
});
