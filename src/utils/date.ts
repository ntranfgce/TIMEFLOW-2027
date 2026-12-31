import type { WeekdayKey } from '../types/navigation';
import {
  formatVietnamFullDate,
  formatVietnamMonthYear,
  getVietnamDateKey,
  getVietnamWeekdayKey,
  ORDERED_WEEKDAYS,
  parseDateKeyParts,
} from './vietnamTime';

export { ORDERED_WEEKDAYS };

export function toIsoDateKeyFromParts(
  year: number,
  monthIndex: number,
  day: number,
): string {
  const d = new Date(Date.UTC(year, monthIndex, day, 12, 0, 0));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

export interface CalendarCell {
  dateKey: string;
  dayNumber: number;
  inCurrentMonth: boolean;
  isToday: boolean;
  weekdayKey: WeekdayKey;
}

/**
 * Generates a 6-row (42-cell) Monday-first monthly calendar grid using
 * pure UTC date arithmetic anchored to the Vietnam business date (`todayDateKey`).
 */
export function buildMonthGrid(
  year: number,
  monthIndex: number,
  todayDateKey: string,
): CalendarCell[] {
  const firstDateKey = toIsoDateKeyFromParts(year, monthIndex, 1);
  const firstWeekday = getVietnamWeekdayKey(firstDateKey);
  const leadingOffset = ORDERED_WEEKDAYS.indexOf(firstWeekday);

  const cells: CalendarCell[] = [];
  for (let index = 0; index < 42; index += 1) {
    const cellDateKey = toIsoDateKeyFromParts(
      year,
      monthIndex,
      1 - leadingOffset + index,
    );
    const { year: cy, monthIndex: cm, day } = parseDateKeyParts(cellDateKey);
    cells.push({
      dateKey: cellDateKey,
      dayNumber: day,
      inCurrentMonth: cy === year && cm === monthIndex,
      isToday: cellDateKey === todayDateKey,
      weekdayKey: getVietnamWeekdayKey(cellDateKey),
    });
  }
  return cells;
}

export function formatMonthYear(
  year: number,
  monthIndex: number,
  locale: string,
): string {
  return formatVietnamMonthYear(year, monthIndex, locale);
}

export function formatFullDate(date: Date, locale: string): string {
  return formatVietnamFullDate(date, locale);
}

export function getTodayVietnamDateKey(now: Date): string {
  return getVietnamDateKey(now);
}

export function calculateNetShiftMinutes(
  startTime: string,
  endTime: string,
  breakMinutes: number,
): number {
  const [startH, startM] = startTime.split(':').map(Number);
  const [endH, endM] = endTime.split(':').map(Number);
  if (
    Number.isNaN(startH) ||
    Number.isNaN(startM) ||
    Number.isNaN(endH) ||
    Number.isNaN(endM)
  ) {
    return 0;
  }
  const startTotal = startH * 60 + startM;
  const endTotal = endH * 60 + endM;
  const rawMinutes = endTotal >= startTotal ? endTotal - startTotal : 0;
  return Math.max(0, rawMinutes - Math.max(0, breakMinutes));
}
