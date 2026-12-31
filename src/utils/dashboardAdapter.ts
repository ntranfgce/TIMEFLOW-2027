import type { SessionOverlapWarning } from './attendanceCalc.ts';
import {
  computeMonthlyAttendanceSummary,
  type DailyOfficeSummary,
  type DailyWfhSummary,
  type MonthlyAttendanceSummary,
} from './dailyHistory.ts';
import {
  getVietnamMonthPrefix,
  getVietnamWeekdayKey,
} from './vietnamTime.ts';

const MONTH_PREFIX_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isValidMonthPrefix(value: string): boolean {
  return MONTH_PREFIX_RE.test(value);
}

/**
 * Pure calendar month shifting using UTC arithmetic to stay immune to OS timezone.
 * e.g. shiftMonthPrefix('2027-01', -1) -> '2026-12'
 */
export function shiftMonthPrefix(monthPrefix: string, deltaMonths: number): string {
  const [yStr, mStr] = monthPrefix.split('-');
  const year = Number(yStr);
  const monthIndex = Number(mStr) - 1;
  if (!Number.isFinite(year) || !Number.isFinite(monthIndex)) {
    return monthPrefix;
  }
  const d = new Date(Date.UTC(year, monthIndex + deltaMonths, 1, 12, 0, 0));
  const nextY = d.getUTCFullYear();
  const nextM = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${nextY}-${nextM}`;
}

export function getDaysInMonth(monthPrefix: string): number {
  const [yStr, mStr] = monthPrefix.split('-');
  const year = Number(yStr);
  const month = Number(mStr); // 1-12
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return 30;
  }
  return new Date(Date.UTC(year, month, 0, 12, 0, 0)).getUTCDate();
}

export interface DashboardWeeklyBar {
  weekIndex: number; // 1-based within the selected month
  startDateKey: string; // YYYY-MM-DD (inclusive, within month)
  endDateKey: string; // YYYY-MM-DD (inclusive, within month)
  startDay: number;
  endDay: number;
  dayCount: number;
  isPartial: boolean;
  officeWorkedMinutes: number;
  wfhWorkedMinutes: number;
  totalWorkedMinutes: number;
  officeOtMinutes: number;
  remoteOtMinutes: number;
  hasAnyAttendance: boolean;
}

export interface DashboardOtDistribution {
  officeOtMinutes: number;
  remoteOtMinutes: number;
  totalOtMinutes: number;
  officePercent: number;
  remotePercent: number;
  hasOt: boolean;
}

export type ComparisonMetricKey =
  | 'totalWorked'
  | 'totalOt'
  | 'officeOt'
  | 'remoteOt';

export type ComparisonStatus = 'valid' | 'zero_baseline' | 'no_data';

export interface ComparisonMetricItem {
  key: ComparisonMetricKey;
  currentMinutes: number;
  previousMinutes: number;
  diffMinutes: number;
  percentChange: number | null;
  status: ComparisonStatus;
}

export interface DashboardMonthComparison {
  previousMonthPrefix: string;
  hasPreviousMonthRecords: boolean;
  hasUsablePreviousData: boolean;
  items: ComparisonMetricItem[];
}

export interface DashboardDataWarnings {
  hasWarnings: boolean;
  incompleteDayCount: number;
  reviewDayCount: number;
  incompleteOrReviewDayCount: number;
  overlapDayCount: number;
  officeWarningCount: number;
  wfhWarningCount: number;
  firstWarningDateKey: string | null;
  firstWarningTab: 'office' | 'wfh';
}

export interface DashboardMonthModel {
  monthPrefix: string;
  previousMonthPrefix: string;
  isCurrentMonth: boolean;
  summary: MonthlyAttendanceSummary;
  previousSummary: MonthlyAttendanceSummary;
  hasCurrentMonthRecords: boolean;
  hasCompletedWork: boolean;
  activeWorkedDayCount: number;
  avgWorkedMinutesPerDay: number | null;
  weeklyBars: DashboardWeeklyBar[];
  otDistribution: DashboardOtDistribution;
  comparison: DashboardMonthComparison;
  warnings: DashboardDataWarnings;
}

function makeDateKey(monthPrefix: string, day: number): string {
  return `${monthPrefix}-${String(day).padStart(2, '0')}`;
}

function buildComparisonItem(
  key: ComparisonMetricKey,
  currentMinutes: number,
  previousMinutes: number,
  hasUsablePreviousData: boolean,
): ComparisonMetricItem {
  const diffMinutes = currentMinutes - previousMinutes;

  if (!hasUsablePreviousData) {
    return {
      key,
      currentMinutes,
      previousMinutes,
      diffMinutes,
      percentChange: null,
      status: 'no_data',
    };
  }

  if (previousMinutes <= 0) {
    return {
      key,
      currentMinutes,
      previousMinutes,
      diffMinutes,
      percentChange: null,
      status: 'zero_baseline',
    };
  }

  const rawPct = ((currentMinutes - previousMinutes) / previousMinutes) * 100;
  const safePct = Number.isFinite(rawPct) ? Math.round(rawPct * 10) / 10 : null;

  return {
    key,
    currentMinutes,
    previousMinutes,
    diffMinutes,
    percentChange: safePct,
    status: safePct !== null ? 'valid' : 'zero_baseline',
  };
}

function buildMonthlyWeeks(
  monthPrefix: string,
  officeByDate: ReadonlyMap<string, DailyOfficeSummary>,
  wfhByDate: ReadonlyMap<string, DailyWfhSummary>,
): DashboardWeeklyBar[] {
  const daysInMonth = getDaysInMonth(monthPrefix);
  const weeks: DashboardWeeklyBar[] = [];

  let currentStartDay = 1;
  let weekIndex = 1;

  for (let day = 1; day <= daysInMonth; day += 1) {
    const dateKey = makeDateKey(monthPrefix, day);
    const weekday = getVietnamWeekdayKey(dateKey);
    const isWeekEnd = weekday === 'sun' || day === daysInMonth;

    if (!isWeekEnd) {
      continue;
    }

    const startDateKey = makeDateKey(monthPrefix, currentStartDay);
    const endDateKey = dateKey;
    const startWeekday = getVietnamWeekdayKey(startDateKey);
    const endWeekday = weekday;
    const dayCount = day - currentStartDay + 1;
    const isPartial = startWeekday !== 'mon' || endWeekday !== 'sun';

    let officeWorkedMinutes = 0;
    let wfhWorkedMinutes = 0;
    let officeOtMinutes = 0;
    let remoteOtMinutes = 0;
    let hasAnyAttendance = false;

    for (let d = currentStartDay; d <= day; d += 1) {
      const dk = makeDateKey(monthPrefix, d);
      const officeDay = officeByDate.get(dk);
      const wfhDay = wfhByDate.get(dk);
      if (officeDay) {
        hasAnyAttendance = true;
        officeWorkedMinutes += officeDay.actualWorkedMinutes;
        officeOtMinutes += officeDay.originalOtMinutes;
      }
      if (wfhDay) {
        hasAnyAttendance = true;
        wfhWorkedMinutes += wfhDay.actualWorkedMinutes;
        remoteOtMinutes += wfhDay.remoteOtMinutes;
      }
    }

    weeks.push({
      weekIndex,
      startDateKey,
      endDateKey,
      startDay: currentStartDay,
      endDay: day,
      dayCount,
      isPartial,
      officeWorkedMinutes,
      wfhWorkedMinutes,
      totalWorkedMinutes: officeWorkedMinutes + wfhWorkedMinutes,
      officeOtMinutes,
      remoteOtMinutes,
      hasAnyAttendance,
    });

    weekIndex += 1;
    currentStartDay = day + 1;
  }

  return weeks;
}

function buildOtDistribution(
  officeOtMinutes: number,
  remoteOtMinutes: number,
): DashboardOtDistribution {
  const safeOffice = Math.max(0, officeOtMinutes);
  const safeRemote = Math.max(0, remoteOtMinutes);
  const total = safeOffice + safeRemote;

  if (total <= 0) {
    return {
      officeOtMinutes: 0,
      remoteOtMinutes: 0,
      totalOtMinutes: 0,
      officePercent: 0,
      remotePercent: 0,
      hasOt: false,
    };
  }

  let officePercent: number;
  let remotePercent: number;
  if (safeOffice === 0) {
    officePercent = 0;
    remotePercent = 100;
  } else if (safeRemote === 0) {
    officePercent = 100;
    remotePercent = 0;
  } else {
    officePercent = Math.round((safeOffice / total) * 1000) / 10;
    remotePercent = Math.round((100 - officePercent) * 10) / 10;
  }

  return {
    officeOtMinutes: safeOffice,
    remoteOtMinutes: safeRemote,
    totalOtMinutes: total,
    officePercent,
    remotePercent,
    hasOt: true,
  };
}

/**
 * Pure, deterministic, read-only Dashboard presentation adapter.
 * Strictly consumes M3 daily summaries and computeMonthlyAttendanceSummary
 * without recalculating attendance formulas or mutating any stored record.
 */
export function buildDashboardMonthModel(
  selectedMonthPrefix: string,
  currentMonthPrefix: string,
  officeDaily: readonly DailyOfficeSummary[],
  wfhDaily: readonly DailyWfhSummary[],
  overlapsByDate: ReadonlyMap<string, SessionOverlapWarning[]> = new Map(),
): DashboardMonthModel {
  const monthPrefix = isValidMonthPrefix(selectedMonthPrefix)
    ? selectedMonthPrefix
    : currentMonthPrefix;
  const previousMonthPrefix = shiftMonthPrefix(monthPrefix, -1);

  const summary = computeMonthlyAttendanceSummary(
    monthPrefix,
    officeDaily,
    wfhDaily,
    overlapsByDate,
  );
  const previousSummary = computeMonthlyAttendanceSummary(
    previousMonthPrefix,
    officeDaily,
    wfhDaily,
    overlapsByDate,
  );

  const officeByDate = new Map<string, DailyOfficeSummary>();
  const officeWarningDates = new Set<string>();
  const currentMonthDates = new Set<string>();
  const workedDates = new Map<string, number>();

  for (const day of officeDaily) {
    const mp = getVietnamMonthPrefix(day.businessDate);
    if (mp !== monthPrefix) {
      continue;
    }
    officeByDate.set(day.businessDate, day);
    currentMonthDates.add(day.businessDate);
    if (day.actualWorkedMinutes > 0) {
      workedDates.set(
        day.businessDate,
        (workedDates.get(day.businessDate) ?? 0) + day.actualWorkedMinutes,
      );
    }
    if (day.hasIncomplete || day.needsReview || (overlapsByDate.get(day.businessDate)?.length ?? 0) > 0) {
      officeWarningDates.add(day.businessDate);
    }
  }

  const wfhByDate = new Map<string, DailyWfhSummary>();
  const wfhWarningDates = new Set<string>();

  for (const day of wfhDaily) {
    const mp = getVietnamMonthPrefix(day.businessDate);
    if (mp !== monthPrefix) {
      continue;
    }
    wfhByDate.set(day.businessDate, day);
    currentMonthDates.add(day.businessDate);
    if (day.actualWorkedMinutes > 0) {
      workedDates.set(
        day.businessDate,
        (workedDates.get(day.businessDate) ?? 0) + day.actualWorkedMinutes,
      );
    }
    if (day.hasIncomplete || day.needsReview || (overlapsByDate.get(day.businessDate)?.length ?? 0) > 0) {
      wfhWarningDates.add(day.businessDate);
    }
  }

  const overlapDates = new Set<string>();
  for (const [dateKey, list] of overlapsByDate.entries()) {
    if (getVietnamMonthPrefix(dateKey) === monthPrefix && list.length > 0) {
      overlapDates.add(dateKey);
    }
  }

  const hasPreviousMonthRecords =
    previousSummary.officeDayCount > 0 || previousSummary.wfhDayCount > 0;
  const hasUsablePreviousData =
    hasPreviousMonthRecords &&
    (previousSummary.totalActualWorkedMinutes > 0 ||
      previousSummary.totalOtMinutes > 0);

  const activeWorkedDayCount = workedDates.size;
  const avgWorkedMinutesPerDay =
    activeWorkedDayCount > 0
      ? Math.round(summary.totalActualWorkedMinutes / activeWorkedDayCount)
      : null;

  const weeklyBars = buildMonthlyWeeks(monthPrefix, officeByDate, wfhByDate);
  const otDistribution = buildOtDistribution(
    summary.officeOtMinutes,
    summary.remoteOtMinutes,
  );

  const comparisonItems: ComparisonMetricItem[] = [
    buildComparisonItem(
      'totalWorked',
      summary.totalActualWorkedMinutes,
      previousSummary.totalActualWorkedMinutes,
      hasUsablePreviousData,
    ),
    buildComparisonItem(
      'totalOt',
      summary.totalOtMinutes,
      previousSummary.totalOtMinutes,
      hasUsablePreviousData,
    ),
    buildComparisonItem(
      'officeOt',
      summary.officeOtMinutes,
      previousSummary.officeOtMinutes,
      hasUsablePreviousData,
    ),
    buildComparisonItem(
      'remoteOt',
      summary.remoteOtMinutes,
      previousSummary.remoteOtMinutes,
      hasUsablePreviousData,
    ),
  ];

  const allWarningDates = [...new Set([...officeWarningDates, ...wfhWarningDates])].sort(
    (a, b) => b.localeCompare(a),
  );
  const firstWarningDateKey = allWarningDates[0] ?? null;
  const firstWarningTab: 'office' | 'wfh' =
    officeWarningDates.size > 0 ? 'office' : 'wfh';

  return {
    monthPrefix,
    previousMonthPrefix,
    isCurrentMonth: monthPrefix === currentMonthPrefix,
    summary,
    previousSummary,
    hasCurrentMonthRecords: currentMonthDates.size > 0,
    hasCompletedWork: summary.totalActualWorkedMinutes > 0,
    activeWorkedDayCount,
    avgWorkedMinutesPerDay,
    weeklyBars,
    otDistribution,
    comparison: {
      previousMonthPrefix,
      hasPreviousMonthRecords,
      hasUsablePreviousData,
      items: comparisonItems,
    },
    warnings: {
      hasWarnings: summary.incompleteOrReviewDayCount > 0,
      incompleteDayCount: summary.incompleteDayCount,
      reviewDayCount: summary.reviewDayCount,
      incompleteOrReviewDayCount: summary.incompleteOrReviewDayCount,
      overlapDayCount: overlapDates.size,
      officeWarningCount: officeWarningDates.size,
      wfhWarningCount: wfhWarningDates.size,
      firstWarningDateKey,
      firstWarningTab,
    },
  };
}

/**
 * Formats a signed minute delta such as `+1g 30p`, `-45p`, or `0p`.
 */
export function formatSignedDuration(
  diffMinutes: number,
  hoursShort: string,
  minutesShort: string,
): string {
  const rounded = Math.round(diffMinutes);
  if (rounded === 0) {
    return `0${minutesShort}`;
  }
  const sign = rounded > 0 ? '+' : '-';
  const abs = Math.abs(rounded);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  if (h === 0) {
    return `${sign}${m}${minutesShort}`;
  }
  if (m === 0) {
    return `${sign}${h}${hoursShort}`;
  }
  return `${sign}${h}${hoursShort} ${String(m).padStart(2, '0')}${minutesShort}`;
}

/**
 * Formats a finite signed percent such as `+12.5%`, `-8.0%`, or `0%`.
 */
export function formatSignedPercent(value: number | null): string | null {
  if (value === null || !Number.isFinite(value)) {
    return null;
  }
  if (value === 0) {
    return '0%';
  }
  const sign = value > 0 ? '+' : '';
  const formatted = Number.isInteger(value) ? String(value) : value.toFixed(1);
  return `${sign}${formatted}%`;
}
