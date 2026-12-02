import { convertWallClock, isValidTimeZone } from './slot-time';

describe('slot-time', () => {
  describe('convertWallClock', () => {
    it('re-expresses the Cardiology test slot (10:00 India) in Zurich, after daylight saving ended', () => {
      // 2026-10-30: India is UTC+5:30, Zurich is UTC+1 (summer time ended on Oct 25).
      expect(convertWallClock('2026-10-30', '10:00:00', 'Asia/Kolkata', 'Europe/Zurich'))
        .toEqual({ date: '2026-10-30', time: '05:30:00' });
    });

    it('uses the offset in force on the slot date, not today', () => {
      // 2026-10-19: Zurich is still on summer time (UTC+2).
      expect(convertWallClock('2026-10-19', '11:30:00', 'Asia/Kolkata', 'Europe/Zurich'))
        .toEqual({ date: '2026-10-19', time: '08:00:00' });
    });

    it('moves the date when the zones straddle midnight', () => {
      expect(convertWallClock('2026-10-30', '02:00:00', 'Asia/Kolkata', 'Europe/Zurich'))
        .toEqual({ date: '2026-10-29', time: '21:30:00' });
    });

    it('accepts HH:mm without seconds', () => {
      expect(convertWallClock('2026-10-30', '10:00', 'Asia/Kolkata', 'UTC'))
        .toEqual({ date: '2026-10-30', time: '04:30:00' });
    });

    it('is the identity for the same zone', () => {
      expect(convertWallClock('2026-10-30', '10:00:00', 'Europe/Zurich', 'Europe/Zurich'))
        .toEqual({ date: '2026-10-30', time: '10:00:00' });
    });

    it('round-trips to the same wall clock', () => {
      const there = convertWallClock('2026-03-29', '09:15:00', 'Asia/Kolkata', 'America/New_York')!;
      expect(convertWallClock(there.date, there.time, 'America/New_York', 'Asia/Kolkata'))
        .toEqual({ date: '2026-03-29', time: '09:15:00' });
    });

    it('refuses an unknown zone or unreadable input instead of guessing', () => {
      expect(convertWallClock('2026-10-30', '10:00:00', 'Mars/Olympus', 'UTC')).toBeNull();
      expect(convertWallClock('2026-10-30', '10:00:00', 'UTC', '')).toBeNull();
      expect(convertWallClock('30/10/2026', '10:00:00', 'UTC', 'UTC')).toBeNull();
      expect(convertWallClock('2026-10-30', 'ten', 'UTC', 'UTC')).toBeNull();
    });
  });

  describe('isValidTimeZone', () => {
    it('recognises IANA names only', () => {
      expect(isValidTimeZone('Europe/Zurich')).toBeTrue();
      expect(isValidTimeZone('Not/AZone')).toBeFalse();
      expect(isValidTimeZone(null)).toBeFalse();
      expect(isValidTimeZone(undefined)).toBeFalse();
    });
  });
});
