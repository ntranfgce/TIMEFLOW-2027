import type { WeekdayKey } from '../types/navigation';

/**
 * Canonical IANA business timezone for ALL TIMEFLOW 2027 attendance logic.
 * Never rely on the operating system's local timezone.
 */
export const BUSINESS_TIMEZONE = 'Asia/Ho_Chi_Minh';

export const ORDERED_WEEKDAYS: readonly WeekdayKey[] = [
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
  'sun',
];

const WEEKDAY_SHORT_MAP: Record<string, WeekdayKey> = {
  Mon: 'mon',
  Tue: 'tue',
  Wed: 'wed',
  Thu: 'thu',
  Fri: 'fri',
  Sat: 'sat',
  Sun: 'sun',
};

const datePartsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: BUSINESS_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
  weekday: 'short',
});

export interface VietnamDateTimeParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  hour: number; // 0-23
  minute: number; // 0-59
  second: number; // 0-59
  weekdayKey: WeekdayKey;
  dateKey: string; // YYYY-MM-DD
}

function toDate(input: Date | string | number): Date {
  return input instanceof Date ? input : new Date(input);
}

/**
 * Decomposes any UTC instant into exact Asia/Ho_Chi_Minh calendar & wall-clock parts.
 */
export function getVietnamDateTimeParts(
  input: Date | string | number,
): VietnamDateTimeParts {
  const date = toDate(input);
  const parts = datePartsFormatter.formatToParts(date);

  let year = 1970;
  let month = 1;
  let day = 1;
  let hour = 0;
  let minute = 0;
  let second = 0;
  let weekdayShort = 'Thu';

  for (const part of parts) {
    switch (part.type) {
      case 'year':
        year = Number(part.value);
        break;
      case 'month':
        month = Number(part.value);
        break;
      case 'day':
        day = Number(part.value);
        break;
      case 'hour':
        // Handle rare engines returning 24 for midnight even under h23
        hour = Number(part.value) % 24;
        break;
      case 'minute':
        minute = Number(part.value);
        break;
      case 'second':
        second = Number(part.value);
        break;
      case 'weekday':
        weekdayShort = part.value;
        break;
      default:
        break;
    }
  }

  const weekdayKey = WEEKDAY_SHORT_MAP[weekdayShort] ?? 'mon';
  const dateKey = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  return { year, month, day, hour, minute, second, weekdayKey, dateKey };
}

export function getVietnamDateKey(input: Date | string | number): string {
  return getVietnamDateTimeParts(input).dateKey;
}

export function getVietnamWeekdayKey(dateKey: string): WeekdayKey {
  const utcIso = vietnamWallTimeToUtcIso(dateKey, '12:00');
  return getVietnamDateTimeParts(utcIso).weekdayKey;
}

export function formatVietnamTimeParts(input: Date | string | number): {
  hours: string;
  minutes: string;
  seconds: string;
} {
  const parts = getVietnamDateTimeParts(input);
  return {
    hours: String(parts.hour).padStart(2, '0'),
    minutes: String(parts.minute).padStart(2, '0'),
    seconds: String(parts.second).padStart(2, '0'),
  };
}

export function formatVietnamTimeHHmm(input: Date | string | number): string {
  const { hours, minutes } = formatVietnamTimeParts(input);
  return `${hours}:${minutes}`;
}

export function formatVietnamTimeHHmmss(input: Date | string | number): string {
  const { hours, minutes, seconds } = formatVietnamTimeParts(input);
  return `${hours}:${minutes}:${seconds}`;
}

export function formatVietnamFullDate(
  input: Date | string | number,
  locale: string,
): string {
  const date = toDate(input);
  const formatted = new Intl.DateTimeFormat(locale, {
    timeZone: BUSINESS_TIMEZONE,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export function formatVietnamDateKeyFull(dateKey: string, locale: string): string {
  return formatVietnamFullDate(vietnamWallTimeToUtcIso(dateKey, '12:00'), locale);
}

export function formatVietnamShortDate(dateKey: string, locale: string): string {
  const date = new Date(vietnamWallTimeToUtcIso(dateKey, '12:00'));
  return new Intl.DateTimeFormat(locale, {
    timeZone: BUSINESS_TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

export function formatVietnamDateTime(
  input: Date | string | number,
  locale: string,
): string {
  const date = toDate(input);
  return new Intl.DateTimeFormat(locale, {
    timeZone: BUSINESS_TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(date);
}

export function formatVietnamMonthYear(
  year: number,
  monthIndex: number,
  locale: string,
): string {
  const dateKey = `${year}-${String(monthIndex + 1).padStart(2, '0')}-01`;
  const date = new Date(vietnamWallTimeToUtcIso(dateKey, '12:00'));
  const formatted = new Intl.DateTimeFormat(locale, {
    timeZone: BUSINESS_TIMEZONE,
    month: 'long',
    year: 'numeric',
  }).format(date);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

/**
 * Converts a Vietnam wall-clock date (`YYYY-MM-DD`) and time (`HH:mm` or `HH:mm:ss`)
 * into an exact UTC ISO string using the IANA `Asia/Ho_Chi_Minh` timezone.
 */
export function vietnamWallTimeToUtcIso(
  dateKey: string,
  timeStr: string,
): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const timeSegments = timeStr.split(':').map(Number);
  const hour = timeSegments[0] ?? 0;
  const minute = timeSegments[1] ?? 0;
  const second = timeSegments[2] ?? 0;

  // Desired wall-clock instant represented as if it were UTC.
  const targetAsUtcMs = Date.UTC(year, month - 1, day, hour, minute, second, 0);

  // Two-pass fixed-point solver using IANA Intl timezone parts (exact and DST-safe).
  let candidateMs = targetAsUtcMs;
  for (let i = 0; i < 3; i += 1) {
    const actual = getVietnamDateTimeParts(candidateMs);
    const actualAsUtcMs = Date.UTC(
      actual.year,
      actual.month - 1,
      actual.day,
      actual.hour,
      actual.minute,
      actual.second,
      0,
    );
    const diffMs = targetAsUtcMs - actualAsUtcMs;
    if (diffMs === 0) {
      break;
    }
    candidateMs += diffMs;
  }

  return new Date(candidateMs).toISOString();
}

export function vietnamWallTimeToUtcMs(
  dateKey: string,
  timeStr: string,
): number {
  return Date.parse(vietnamWallTimeToUtcIso(dateKey, timeStr));
}

export function parseDateKeyParts(dateKey: string): {
  year: number;
  monthIndex: number;
  day: number;
} {
  const [y, m, d] = dateKey.split('-').map(Number);
  return { year: y, monthIndex: m - 1, day: d };
}

/**
 * Pure calendar date arithmetic independent of any OS timezone.
 */
export function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const { year, monthIndex, day } = parseDateKeyParts(dateKey);
  const d = new Date(Date.UTC(year, monthIndex, day + deltaDays, 12, 0, 0));
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const da = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${da}`;
}

export function getVietnamWeekDateKeys(referenceDateKey: string): string[] {
  const weekday = getVietnamWeekdayKey(referenceDateKey);
  const weekdayIdx = ORDERED_WEEKDAYS.indexOf(weekday); // Mon = 0 ... Sun = 6
  const mondayKey = addDaysToDateKey(referenceDateKey, -weekdayIdx);
  return ORDERED_WEEKDAYS.map((_, idx) => addDaysToDateKey(mondayKey, idx));
}

export function getVietnamMonthPrefix(dateKey: string): string {
  return dateKey.slice(0, 7);
}

/**
 * Returns the overlap between two UTC intervals in whole or fractional minutes.
 */
export function utcRangeOverlapMinutes(
  startAMs: number,
  endAMs: number,
  startBMs: number,
  endBMs: number,
): number {
  const start = Math.max(startAMs, startBMs);
  const end = Math.min(endAMs, endBMs);
  if (end <= start) {
    return 0;
  }
  return (end - start) / 60000;
}

export function formatMinutesAsDuration(
  totalMinutes: number,
  hoursShort: string,
  minutesShort: string,
): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h === 0) {
    return `${m}${minutesShort}`;
  }
  if (m === 0) {
    return `${h}${hoursShort}`;
  }
  return `${h}${hoursShort} ${String(m).padStart(2, '0')}${minutesShort}`;
}

export function formatMinutesAsClock(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
