/**
 * Appointment-time conversion for the WaruWenJo booking submission.
 *
 * The availability API returns each slot as local date and time strings in the
 * timezone the browser asked for — `"2026-04-15"` and `"14:00:00"` — with no UTC
 * offset. The booking draft keeps them exactly that way, so the wall-clock time
 * the patient picked is preserved in application state.
 *
 * `POST /api/requests/` cannot receive those strings as-is:
 * `RequestSerializer.validate_expected_at` reinterprets a *naive* datetime in the
 * patient's stored timezone, which defaults to UTC. A patient browsing in a
 * different zone would therefore book an appointment hours away from the one
 * they selected.
 *
 * The conversion below produces an offset-aware ISO-8601 datetime, which the
 * backend passes through untouched.
 */

/** The two strings a slot is made of, as stored in the booking draft. */
export interface AppointmentLocalTime {
  /** `yyyy-mm-dd`, as returned by the availability API. */
  date: string;
  /** `HH:mm` or `HH:mm:ss`, as returned by the availability API. */
  time: string;
}

/** Returns the UTC offset in minutes for a given instant. */
export type OffsetResolver = (value: Date) => number;

/**
 * Default offset source: the browser's zone for that specific instant.
 *
 * `Date.prototype.getTimezoneOffset()` reports the offset *in force at that
 * date*, so it already accounts for a daylight-saving change between the moment
 * the patient is browsing and the moment the appointment is. It returns the
 * offset to add to local time to reach UTC, hence the negation.
 */
export const browserOffsetForDate: OffsetResolver = (value) => -value.getTimezoneOffset();

/**
 * Parses a local date and time into a `Date` in the browser's own timezone.
 *
 * The components are read positionally rather than through `Date`'s string
 * parsing, because `new Date("2026-04-15T14:00:00")` is interpreted as UTC and
 * would silently shift the wall-clock time.
 *
 * Returns null when either part is missing or not of the expected shape, so a
 * caller never submits a fabricated time.
 */
export function parseLocalAppointmentTime(
  local: AppointmentLocalTime,
): Date | null {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(local?.date ?? '');
  const timeMatch = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(local?.time ?? '');

  if (!dateMatch || !timeMatch) {
    return null;
  }

  const [, year, month, day] = dateMatch;
  const [, hour, minute, second] = timeMatch;

  const value = new Date(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second ?? 0),
    0,
  );

  // Guard against a rollover such as month 13, which `Date` would normalise
  // into a different month instead of failing.
  const isSameDay =
    value.getFullYear() === Number(year) &&
    value.getMonth() === Number(month) - 1 &&
    value.getDate() === Number(day) &&
    value.getHours() === Number(hour) &&
    value.getMinutes() === Number(minute);

  return isSameDay ? value : null;
}

/**
 * UTC offset (in minutes, positive east of UTC) of an IANA timezone at the
 * instant its wall-clock reads `local`. This matches the backend
 * `timezone_offset` contract (the value `Date.getTimezoneOffset()` would report
 * for that zone, negated).
 *
 * Unlike `browserOffsetForDate`, this resolves the offset for an arbitrary zone
 * — not the browser's — so a guest who manually selected a zone different from
 * their browser books the instant they actually chose.
 *
 * A two-pass computation handles daylight-saving transition dates: the first
 * offset estimate locates the real instant, and the second resolves the offset
 * in force at that instant.
 *
 * Returns null when the zone or the date/time is unusable.
 */
export function zoneOffsetForDate(local: AppointmentLocalTime, zone: string): number | null {
  if (!local?.date || !local?.time || !zone) return null;

  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return null;
  }

  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(local.date);
  const timeMatch = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(local.time);
  if (!dateMatch || !timeMatch) return null;

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  const second = Number(timeMatch[3] ?? 0);

  // Reject out-of-range components so `Date.UTC` cannot silently normalise a
  // malformed wall-clock (e.g. month 13 or hour 24) into another instant.
  if (
    month < 1 || month > 12 ||
    day < 1 || day > 31 ||
    hour > 23 || minute > 59 || second > 59
  ) {
    return null;
  }

  // The wall-clock treated as-if UTC, used as the first instant estimate.
  const asIfUtc = Date.UTC(year, month - 1, day, hour, minute, second);

  const offsetMinutesAt = (instantMs: number): number => {
    const map: Record<string, number> = {};
    for (const part of formatter.formatToParts(new Date(instantMs))) {
      if (part.type !== 'literal') {
        map[part.type] = Number(part.value);
      }
    }
    const wallClockAsUtc = Date.UTC(
      map['year'],
      map['month'] - 1,
      map['day'],
      map['hour'] === 24 ? 0 : map['hour'],
      map['minute'],
      map['second'],
    );
    return Math.round((wallClockAsUtc - instantMs) / 60000);
  };

  const firstInstant = asIfUtc - offsetMinutesAt(asIfUtc) * 60000;
  return offsetMinutesAt(firstInstant);
}

/**
 * Formats a local instant as ISO-8601 with an explicit UTC offset, e.g.
 * `2026-07-15T14:00:00+02:00`.
 *
 * `Date.prototype.toISOString()` is deliberately not used: it always renders in
 * UTC, which the backend would then reinterpret in the patient's stored
 * timezone.
 */
export function formatWithLocalOffset(value: Date, offsetMinutes: number): string {
  const pad = (part: number, width = 2): string =>
    String(Math.abs(part)).padStart(width, '0');

  const totalMinutes = Math.trunc(offsetMinutes);
  const sign = totalMinutes < 0 ? '-' : '+';
  const offsetHours = Math.floor(Math.abs(totalMinutes) / 60);
  const offsetMins = Math.abs(totalMinutes) % 60;

  return (
    `${pad(value.getFullYear(), 4)}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}` +
    `T${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}` +
    `${sign}${pad(offsetHours)}:${pad(offsetMins)}`
  );
}

/**
 * Builds the `expected_at` value to submit for a selected slot.
 *
 * The offset is read from the `Date` built for the *selected* date, so a
 * daylight-saving change between the patient's browsing session and the
 * appointment itself is applied to the right day. In a zone that shifts, a
 * January appointment and a July appointment at the same nominal hour carry
 * different offsets, and each is used for its own date.
 *
 * Returns null when the stored date or time is unusable, so the caller refuses to
 * submit rather than sending an invented appointment time.
 */
export function buildExpectedAt(
  local: AppointmentLocalTime,
  resolveOffset: OffsetResolver = browserOffsetForDate,
): string | null {
  const value = parseLocalAppointmentTime(local);

  if (!value) {
    return null;
  }

  return formatWithLocalOffset(value, resolveOffset(value));
}
