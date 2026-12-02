import {
  AppointmentLocalTime,
  OffsetResolver,
  browserOffsetForDate,
  buildExpectedAt,
  formatWithLocalOffset,
  parseLocalAppointmentTime,
} from './appointment-time';

/**
 * Resolver reproducing the real Europe/Paris rule, so the daylight-saving
 * boundary is exercised without depending on the machine's timezone.
 *
 * EU rules apply: CET (+01:00) until the last Sunday of March, then CEST
 * (+02:00) until the last Sunday of October. The resolver returns the signed
 * UTC offset in minutes, matching `Date.prototype.getTimezoneOffset()`
 * negated, so summer is `120`.
 */
const parisOffset: OffsetResolver = (value) => {
  const lastSundayOf = (year: number, month: number): Date => {
    const last = new Date(year, month + 1, 0);
    last.setDate(last.getDate() - last.getDay());
    return last;
  };

  const year = value.getFullYear();
  const summerStart = lastSundayOf(year, 2);   // last Sunday of March
  const summerEnd = lastSundayOf(year, 9);      // last Sunday of October

  const day = new Date(year, value.getMonth(), value.getDate());
  return day >= summerStart && day < summerEnd ? 120 : 60;
};

describe('appointment-time', () => {
  describe('parseLocalAppointmentTime', () => {
    it('reads the date and time positionally, in the browser zone', () => {
      const value = parseLocalAppointmentTime({ date: '2026-04-15', time: '14:30' });

      expect(value).not.toBeNull();
      expect(value?.getFullYear()).toBe(2026);
      expect(value?.getMonth()).toBe(3);
      expect(value?.getDate()).toBe(15);
      expect(value?.getHours()).toBe(14);
      expect(value?.getMinutes()).toBe(30);
      expect(value?.getSeconds()).toBe(0);
    });

    it('accepts a time with seconds', () => {
      const value = parseLocalAppointmentTime({ date: '2026-04-15', time: '09:05:45' });

      expect(value?.getHours()).toBe(9);
      expect(value?.getMinutes()).toBe(5);
      expect(value?.getSeconds()).toBe(45);
    });

    it('accepts a single-digit hour', () => {
      const value = parseLocalAppointmentTime({ date: '2026-04-15', time: '9:05' });

      expect(value?.getHours()).toBe(9);
      expect(value?.getMinutes()).toBe(5);
    });

    it('returns null for a missing or malformed date', () => {
      expect(parseLocalAppointmentTime({ date: '', time: '14:00' })).toBeNull();
      expect(parseLocalAppointmentTime({ date: '15-04-2026', time: '14:00' })).toBeNull();
      expect(parseLocalAppointmentTime({ date: 'not-a-date', time: '14:00' })).toBeNull();
      expect(parseLocalAppointmentTime({ date: '2026-13-01', time: '14:00' })).toBeNull();
    });

    it('returns null for a missing or malformed time', () => {
      expect(parseLocalAppointmentTime({ date: '2026-04-15', time: '' })).toBeNull();
      expect(parseLocalAppointmentTime({ date: '2026-04-15', time: '25:00' })).toBeNull();
      expect(parseLocalAppointmentTime({ date: '2026-04-15', time: '14' })).toBeNull();
      expect(parseLocalAppointmentTime({ date: '2026-04-15', time: 'noon' })).toBeNull();
    });

    it('returns null rather than rolling over an impossible date', () => {
      expect(parseLocalAppointmentTime({ date: '2026-02-30', time: '14:00' })).toBeNull();
      expect(parseLocalAppointmentTime({ date: '2026-04-31', time: '14:00' })).toBeNull();
    });

    it('survives a missing input object', () => {
      expect(parseLocalAppointmentTime({} as AppointmentLocalTime)).toBeNull();
    });
  });

  describe('formatWithLocalOffset', () => {
    const date = new Date(2026, 6, 15, 14, 0, 0);

    it('renders a positive offset', () => {
      expect(formatWithLocalOffset(date, 120)).toBe('2026-07-15T14:00:00+02:00');
    });

    it('renders a negative offset', () => {
      // New York in January is UTC-05:00.
      const newYork = new Date(2026, 0, 15, 9, 0, 0);
      expect(formatWithLocalOffset(newYork, -300)).toBe('2026-01-15T09:00:00-05:00');
    });

    it('renders a zero offset as UTC', () => {
      expect(formatWithLocalOffset(date, 0)).toBe('2026-07-15T14:00:00+00:00');
    });

    it('renders an offset with a half-hour component', () => {
      // India is UTC+05:30.
      expect(formatWithLocalOffset(date, 330)).toBe('2026-07-15T14:00:00+05:30');
    });

    it('keeps the wall-clock time the patient selected', () => {
      const value = new Date(2026, 6, 15, 8, 45, 30);
      expect(formatWithLocalOffset(value, 120)).toBe('2026-07-15T08:45:30+02:00');
    });
  });

  describe('buildExpectedAt', () => {
    it('produces an offset-aware datetime for a selected slot', () => {
      // Whatever timezone the runner is in, the produced instant must be the
      // moment the patient selected, and it must carry an explicit offset.
      const expectedAt = buildExpectedAt({ date: '2026-04-15', time: '14:00' });

      expect(expectedAt).not.toBeNull();
      expect(expectedAt).toMatch(/^2026-04-15T14:00:00[+-]\d{2}:\d{2}$/);

      // Round trip: parsing the result yields the same instant as the local date
      // built for that slot.
      const local = new Date(2026, 3, 15, 14, 0, 0);
      expect(new Date(expectedAt as string).getTime()).toBe(local.getTime());
    });

    it('uses the offset in force on the selected date, not on today', () => {
      const january = buildExpectedAt({ date: '2026-01-15', time: '10:00' }, parisOffset);
      const july = buildExpectedAt({ date: '2026-07-15', time: '10:00' }, parisOffset);

      // Same nominal hour, different offset because of daylight saving.
      expect(january).toBe('2026-01-15T10:00:00+01:00');
      expect(july).toBe('2026-07-15T10:00:00+02:00');

      const januaryInstant = new Date(january as string).getTime();
      const julyInstant = new Date(july as string).getTime();
      const hours = (julyInstant - januaryInstant) / 3_600_000;
      // 15 Jan to 15 Jul is 181 days, of which one hour is the daylight-saving
      // shift, so the two 10:00 local times are 181*24 - 1 hours apart.
      expect(hours).toBeCloseTo(181 * 24 - 1, 5);
    });

    it('keeps the selected wall-clock time across the spring-forward boundary', () => {
      // The last Sunday of March 2026 is the 29th: the 28th is still winter.
      const before = buildExpectedAt({ date: '2026-03-28', time: '12:00' }, parisOffset);
      const after = buildExpectedAt({ date: '2026-03-30', time: '12:00' }, parisOffset);

      expect(before).toBe('2026-03-28T12:00:00+01:00');
      expect(after).toBe('2026-03-30T12:00:00+02:00');

      // The wall-clock time the patient picked is identical on both days.
      expect(before?.slice(11, 19)).toBe(after?.slice(11, 19));
    });

    it('keeps the selected wall-clock time across the autumn-back boundary', () => {
      const before = buildExpectedAt({ date: '2026-10-24', time: '12:00' }, parisOffset);
      const after = buildExpectedAt({ date: '2026-10-26', time: '12:00' }, parisOffset);

      expect(before).toBe('2026-10-24T12:00:00+02:00');
      expect(after).toBe('2026-10-26T12:00:00+01:00');
      expect(before?.slice(11, 19)).toBe(after?.slice(11, 19));
    });

    it('renders the offset of the selected date by default', () => {
      const value = new Date(2026, 6, 15, 10, 0, 0);
      expect(buildExpectedAt({ date: '2026-07-15', time: '10:00' })).toBe(
        formatWithLocalOffset(value, -value.getTimezoneOffset()),
      );
    });

    it('returns null for an unusable date or time', () => {
      expect(buildExpectedAt({ date: '', time: '14:00' })).toBeNull();
      expect(buildExpectedAt({ date: '2026-04-15', time: '' })).toBeNull();
      expect(buildExpectedAt({ date: '2026-04-15', time: 'nope' })).toBeNull();
      expect(buildExpectedAt({} as AppointmentLocalTime)).toBeNull();
    });
  });
});
