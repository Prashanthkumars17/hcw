/**
 * Slot wall-clock conversion between IANA timezones.
 *
 * A slot is a date and a time WITHOUT an offset, so it only means something
 * together with the zone it is expressed in. The booking API answers a signed-in
 * patient in the patient's profile zone and reads a submitted `expected_at` in
 * that same zone, which is why a slot chosen in another zone (WaruWenJo lists it
 * anonymously, in the browser's zone) has to be re-expressed before it is used.
 * Converting through the instant keeps the appointment the same moment in time,
 * and daylight saving is resolved for the date in question.
 */

export interface WallClock {
  /** `yyyy-mm-dd` */
  date: string;
  /** `HH:mm:ss` */
  time: string;
}

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^(\d{2}):(\d{2})(?::(\d{2}))?/;

export function isValidTimeZone(timeZone: string | null | undefined): timeZone is string {
  if (!timeZone) {
    return false;
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

function zonedParts(instantMs: number, timeZone: string): Record<string, number> {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts: Record<string, number> = {};
  for (const part of formatter.formatToParts(new Date(instantMs))) {
    if (part.type !== 'literal') {
      parts[part.type] = Number(part.value);
    }
  }
  return parts;
}

/** Offset of `timeZone` from UTC at the given instant, in milliseconds. */
function offsetAt(instantMs: number, timeZone: string): number {
  const whole = Math.floor(instantMs / 1000) * 1000;
  const p = zonedParts(whole, timeZone);
  return Date.UTC(p['year'], p['month'] - 1, p['day'], p['hour'], p['minute'], p['second']) - whole;
}

/** The UTC instant at which `timeZone`'s wall clock reads the given date and time. */
function instantOf(date: string, time: string, timeZone: string): number | null {
  const d = DATE_PATTERN.exec(date);
  const t = TIME_PATTERN.exec(time);
  if (!d || !t) {
    return null;
  }
  const asIfUtc = Date.UTC(+d[1], +d[2] - 1, +d[3], +t[1], +t[2], t[3] ? +t[3] : 0);
  if (Number.isNaN(asIfUtc)) {
    return null;
  }
  // Two passes: the offset of the first guess can differ from the offset at the
  // real instant when a daylight-saving change falls in between.
  const first = asIfUtc - offsetAt(asIfUtc, timeZone);
  return asIfUtc - offsetAt(first, timeZone);
}

/**
 * Re-express a wall-clock reading from one zone in another, keeping the same
 * instant. Returns null for an unknown zone or an unreadable date/time, so the
 * caller can refuse to act on it rather than guess.
 */
export function convertWallClock(
  date: string,
  time: string,
  fromTimeZone: string,
  toTimeZone: string,
): WallClock | null {
  if (!isValidTimeZone(fromTimeZone) || !isValidTimeZone(toTimeZone)) {
    return null;
  }
  const instant = instantOf(date, time, fromTimeZone);
  if (instant === null) {
    return null;
  }
  const p = zonedParts(instant, toTimeZone);
  const two = (n: number) => String(n).padStart(2, '0');
  return {
    date: `${String(p['year']).padStart(4, '0')}-${two(p['month'])}-${two(p['day'])}`,
    time: `${two(p['hour'])}:${two(p['minute'])}:${two(p['second'])}`,
  };
}
