import type {
  AttendanceAdjustmentRecord,
  DayMarkerRecord,
  OfficeAttendanceRecord,
  OfficeScheduleVersion,
  WfhAttendanceRecord,
} from '../db/types';
import {
  DEFAULT_WORKING_DAYS,
  type WeekdayKey,
} from '../types/navigation';
import {
  groupOfficeByDate,
  groupOverlapsByDate,
  groupWfhByDate,
} from './dailyHistory';
import { getDaysInMonth } from './dashboardAdapter';
import {
  resolveScheduleVersionForDate,
} from './scheduleResolver';
import { getSessionOriginKinds } from './sessionValidation';
import {
  addDaysToDateKey,
  formatVietnamTimeHHmm,
  getVietnamDateKey,
  getVietnamMonthPrefix,
  getVietnamWeekdayKey,
} from './vietnamTime';

const DATE_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MONTH_PREFIX_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export const MAX_REPORT_RANGE_DAYS = 366;

export type ReportWarningCode =
  | 'incomplete'
  | 'needs_review'
  | 'overlap'
  | 'invalid_range'
  | 'adjustment_review';

export type ReportDayCategory =
  | 'mixed'
  | 'office'
  | 'wfh'
  | 'holiday'
  | 'leave'
  | 'day_off'
  | 'none';

export interface ReportDateValidation {
  valid: boolean;
  errorCode: 'INVALID_FORMAT' | 'REVERSED_RANGE' | 'RANGE_TOO_LONG' | null;
  dayCount: number;
}

export interface ReportPeriodInfo {
  startDate: string;
  endDate: string;
  dayCount: number;
  isFullSingleMonth: boolean;
  monthPrefix: string | null;
  periodTag: string;
}

export interface ReportSummaryMetrics {
  totalWorkedMinutes: number;
  officeWorkedMinutes: number;
  wfhWorkedMinutes: number;
  totalOtMinutes: number;
  officeOtMinutes: number;
  officeAdjustedOtMinutes: number;
  manualAdjustedMinutes: number;
  remoteOtMinutes: number;
  officeDayCount: number;
  wfhDayCount: number;
  activeWorkedDayCount: number;
  avgWorkedMinutesPerDay: number | null;
  incompleteDayCount: number;
  reviewDayCount: number;
  overlapDayCount: number;
  sessionCount: number;
}

export interface ReportDailyRow {
  businessDate: string;
  weekdayKey: WeekdayKey;
  officeWorkedMinutes: number;
  wfhWorkedMinutes: number;
  totalWorkedMinutes: number;
  officeOtMinutes: number;
  officeAdjustedOtMinutes: number;
  remoteOtMinutes: number;
  totalOtMinutes: number;
  sessionCount: number;
  primaryCategory: ReportDayCategory;
  markerLabel: string | null;
  hasIncomplete: boolean;
  hasNeedsReview: boolean;
  hasOverlap: boolean;
  warningCodes: ReportWarningCode[];
}

export interface ReportSessionRow {
  id: string;
  businessDate: string;
  recordType: 'office' | 'wfh';
  checkInAt: string;
  checkOutAt: string | null;
  checkInTimeVN: string;
  checkOutTimeVN: string | null;
  checkOutDateVN: string | null;
  isComplete: boolean;
  isInvalidRange: boolean;
  completedMinutes: number;
  officeOtMinutes: number;
  officeAdjustedOtMinutes: number;
  remoteOtMinutes: number;
  otMinutes: number;
  manualAdjustedMinutes: number;
  originKind: 'original' | 'manual_addition';
  isCorrected: boolean;
  correctionCount: number;
  note: string;
  warningCodes: ReportWarningCode[];
}

export interface ReportWarningItem {
  id: string;
  code: ReportWarningCode;
  businessDate: string;
  recordType: 'office' | 'wfh' | 'both';
  recordId: string | null;
  overlapMinutes?: number;
}

export interface AttendanceReportDataset {
  period: ReportPeriodInfo;
  generatedAtIso: string;
  summary: ReportSummaryMetrics;
  dailyRows: ReportDailyRow[];
  sessionRows: ReportSessionRow[];
  warnings: ReportWarningItem[];
}

export interface BuildReportDatasetInput {
  startDate: string;
  endDate: string;
  officeRecords: readonly OfficeAttendanceRecord[];
  wfhRecords: readonly WfhAttendanceRecord[];
  adjustments: readonly AttendanceAdjustmentRecord[];
  dayMarkers: readonly DayMarkerRecord[];
  officeSchedules: readonly OfficeScheduleVersion[];
  workingDaysFallback?: readonly WeekdayKey[];
  referenceNowMs?: number;
  todayDateKey?: string;
  generatedAtIso?: string;
}

function isRealCalendarDate(dateKey: string): boolean {
  if (!DATE_KEY_RE.test(dateKey)) {
    return false;
  }
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function getMonthDateRange(monthPrefix: string): {
  startDate: string;
  endDate: string;
} {
  const safePrefix = MONTH_PREFIX_RE.test(monthPrefix)
    ? monthPrefix
    : getVietnamMonthPrefix(getVietnamDateKey(new Date()));
  const days = getDaysInMonth(safePrefix);
  return {
    startDate: `${safePrefix}-01`,
    endDate: `${safePrefix}-${String(days).padStart(2, '0')}`,
  };
}

export function validateReportDateRange(
  startDate: string,
  endDate: string,
): ReportDateValidation {
  if (!isRealCalendarDate(startDate) || !isRealCalendarDate(endDate)) {
    return { valid: false, errorCode: 'INVALID_FORMAT', dayCount: 0 };
  }
  if (startDate > endDate) {
    return { valid: false, errorCode: 'REVERSED_RANGE', dayCount: 0 };
  }
  const startMs = Date.parse(`${startDate}T12:00:00.000Z`);
  const endMs = Date.parse(`${endDate}T12:00:00.000Z`);
  const dayCount = Math.round((endMs - startMs) / 86_400_000) + 1;
  if (dayCount > MAX_REPORT_RANGE_DAYS) {
    return { valid: false, errorCode: 'RANGE_TOO_LONG', dayCount };
  }
  return { valid: true, errorCode: null, dayCount };
}

export function buildReportPeriodInfo(
  startDate: string,
  endDate: string,
  dayCount: number,
): ReportPeriodInfo {
  const startMonth = getVietnamMonthPrefix(startDate);
  const endMonth = getVietnamMonthPrefix(endDate);
  const monthBounds = getMonthDateRange(startMonth);
  const isFullSingleMonth =
    startMonth === endMonth &&
    startDate === monthBounds.startDate &&
    endDate === monthBounds.endDate;

  return {
    startDate,
    endDate,
    dayCount,
    isFullSingleMonth,
    monthPrefix: isFullSingleMonth ? startMonth : null,
    periodTag: isFullSingleMonth ? startMonth : `${startDate}_to_${endDate}`,
  };
}

export function buildReportFilename(
  period: ReportPeriodInfo,
  ext: 'xlsx' | 'pdf',
): string {
  return `TIMEFLOW_2027_Report_${period.periodTag}.${ext}`;
}

export function formatMinutesToHoursDecimal(minutes: number): number {
  return Math.round((minutes / 60) * 100) / 100;
}

/**
 * Builds the canonical read-only dataset shared by BOTH Excel (.xlsx) and PDF (.pdf) reports.
 * Strictly consumes existing M2/M3 aggregation functions with zero formula duplication.
 */
export function buildAttendanceReportDataset(
  input: BuildReportDatasetInput,
): AttendanceReportDataset {
  const validation = validateReportDateRange(input.startDate, input.endDate);
  if (!validation.valid) {
    throw new Error(`Invalid report date range: ${validation.errorCode}`);
  }

  const generatedAtIso = input.generatedAtIso ?? new Date().toISOString();
  const referenceNowMs = input.referenceNowMs ?? Date.parse(generatedAtIso);
  const todayDateKey = input.todayDateKey ?? getVietnamDateKey(referenceNowMs);
  const workingDaysFallback = input.workingDaysFallback ?? DEFAULT_WORKING_DAYS;
  const period = buildReportPeriodInfo(
    input.startDate,
    input.endDate,
    validation.dayCount,
  );

  // Use authoritative M3 grouping & overlap detection over all records
  // (cross-midnight overlap checks need full context before clipping to period).
  const officeDailyAll = groupOfficeByDate(
    input.officeRecords,
    input.adjustments,
    input.officeSchedules,
    todayDateKey,
  );
  const wfhDailyAll = groupWfhByDate(input.wfhRecords, todayDateKey);
  const overlapsByDate = groupOverlapsByDate(
    input.officeRecords,
    input.wfhRecords,
    referenceNowMs,
  );

  const officeByDate = new Map(
    officeDailyAll
      .filter(
        (d) =>
          d.businessDate >= input.startDate && d.businessDate <= input.endDate,
      )
      .map((d) => [d.businessDate, d]),
  );
  const wfhByDate = new Map(
    wfhDailyAll
      .filter(
        (d) =>
          d.businessDate >= input.startDate && d.businessDate <= input.endDate,
      )
      .map((d) => [d.businessDate, d]),
  );
  const markerByDate = new Map(
    input.dayMarkers
      .filter((m) => m.date >= input.startDate && m.date <= input.endDate)
      .map((m) => [m.date, m]),
  );

  let officeWorkedMinutes = 0;
  let wfhWorkedMinutes = 0;
  let officeOtMinutes = 0;
  let officeAdjustedOtMinutes = 0;
  let manualAdjustedMinutes = 0;
  let remoteOtMinutes = 0;
  const officeDates = new Set<string>();
  const wfhDates = new Set<string>();
  const workedDates = new Set<string>();
  const incompleteDates = new Set<string>();
  const reviewDates = new Set<string>();
  const overlapDates = new Set<string>();

  const dailyRows: ReportDailyRow[] = [];
  const sessionRows: ReportSessionRow[] = [];
  const warnings: ReportWarningItem[] = [];

  for (let i = 0; i < validation.dayCount; i += 1) {
    const businessDate = addDaysToDateKey(input.startDate, i);
    const weekdayKey = getVietnamWeekdayKey(businessDate);
    const officeDay = officeByDate.get(businessDate) ?? null;
    const wfhDay = wfhByDate.get(businessDate) ?? null;
    const marker = markerByDate.get(businessDate) ?? null;
    const dayOverlaps = overlapsByDate.get(businessDate) ?? [];
    const scheduleVersion = resolveScheduleVersionForDate(
      input.officeSchedules,
      businessDate,
    );
    const workingDays = scheduleVersion?.workingDays ?? workingDaysFallback;
    const isWorkingDay = workingDays.includes(weekdayKey);

    const hasOffice = officeDay !== null;
    const hasWfh = wfhDay !== null;
    const hasOverlap = dayOverlaps.length > 0;
    const hasIncomplete = Boolean(
      officeDay?.hasIncomplete || wfhDay?.hasIncomplete,
    );
    const hasInvalidRange = Boolean(
      officeDay?.hasInvalidRange || wfhDay?.hasInvalidRange,
    );
    const hasAdjReview = Boolean(officeDay?.adjustmentNeedsReview);
    const hasNeedsReview = Boolean(
      officeDay?.needsReview || wfhDay?.needsReview || hasOverlap,
    );

    const warningCodes: ReportWarningCode[] = [];
    if (hasIncomplete) warningCodes.push('incomplete');
    if (hasInvalidRange) warningCodes.push('invalid_range');
    if (hasAdjReview) warningCodes.push('adjustment_review');
    if (hasOverlap) warningCodes.push('overlap');
    if (hasNeedsReview && !hasOverlap && !hasInvalidRange && !hasAdjReview) {
      warningCodes.push('needs_review');
    }

    const dayOfficeWorked = officeDay?.actualWorkedMinutes ?? 0;
    const dayWfhWorked = wfhDay?.actualWorkedMinutes ?? 0;
    const dayTotalWorked = dayOfficeWorked + dayWfhWorked;
    const dayOfficeOt = officeDay?.originalOtMinutes ?? 0;
    const dayOfficeAdjOt = officeDay?.adjustedOtMinutes ?? 0;
    const dayManualAdj = officeDay?.manualAdjustedMinutes ?? 0;
    const dayRemoteOt = wfhDay?.remoteOtMinutes ?? 0;
    const daySessionCount =
      (officeDay?.sessionCount ?? 0) + (wfhDay?.sessionCount ?? 0);

    if (hasOffice) {
      officeDates.add(businessDate);
      officeWorkedMinutes += dayOfficeWorked;
      officeOtMinutes += dayOfficeOt;
      officeAdjustedOtMinutes += dayOfficeAdjOt;
      manualAdjustedMinutes += dayManualAdj;
    }
    if (hasWfh) {
      wfhDates.add(businessDate);
      wfhWorkedMinutes += dayWfhWorked;
      remoteOtMinutes += dayRemoteOt;
    }
    if (dayTotalWorked > 0) {
      workedDates.add(businessDate);
    }
    if (hasIncomplete) {
      incompleteDates.add(businessDate);
    }
    if (hasNeedsReview) {
      reviewDates.add(businessDate);
    }
    if (hasOverlap) {
      overlapDates.add(businessDate);
    }

    let primaryCategory: ReportDayCategory;
    if (hasOffice && hasWfh) {
      primaryCategory = 'mixed';
    } else if (hasOffice) {
      primaryCategory = 'office';
    } else if (hasWfh) {
      primaryCategory = 'wfh';
    } else if (marker?.kind === 'holiday') {
      primaryCategory = 'holiday';
    } else if (marker?.kind === 'leave') {
      primaryCategory = 'leave';
    } else if (!isWorkingDay) {
      primaryCategory = 'day_off';
    } else {
      primaryCategory = 'none';
    }

    dailyRows.push({
      businessDate,
      weekdayKey,
      officeWorkedMinutes: dayOfficeWorked,
      wfhWorkedMinutes: dayWfhWorked,
      totalWorkedMinutes: dayTotalWorked,
      officeOtMinutes: dayOfficeOt,
      officeAdjustedOtMinutes: dayOfficeAdjOt,
      remoteOtMinutes: dayRemoteOt,
      totalOtMinutes: dayOfficeOt + dayRemoteOt,
      sessionCount: daySessionCount,
      primaryCategory,
      markerLabel: marker?.label ?? null,
      hasIncomplete,
      hasNeedsReview,
      hasOverlap,
      warningCodes,
    });

    // Individual session rows (never merged!)
    if (officeDay) {
      for (const s of officeDay.sessions) {
        const origin = getSessionOriginKinds(s.record);
        const sWarnings: ReportWarningCode[] = [];
        if (s.record.checkOutAt === null) sWarnings.push('incomplete');
        if (s.calc.isInvalidRange) sWarnings.push('invalid_range');
        if (s.calc.adjustmentNeedsReview) sWarnings.push('adjustment_review');
        if (dayOverlaps.some((o) => o.officeRecordId === s.record.id)) {
          sWarnings.push('overlap');
        }

        const isCompletedValid = s.calc.isComplete && !s.calc.isInvalidRange;
        sessionRows.push({
          id: s.record.id,
          businessDate,
          recordType: 'office',
          checkInAt: s.record.checkInAt,
          checkOutAt: s.record.checkOutAt,
          checkInTimeVN: formatVietnamTimeHHmm(s.record.checkInAt),
          checkOutTimeVN: s.record.checkOutAt
            ? formatVietnamTimeHHmm(s.record.checkOutAt)
            : null,
          checkOutDateVN: s.record.checkOutAt
            ? getVietnamDateKey(s.record.checkOutAt)
            : null,
          isComplete: s.calc.isComplete,
          isInvalidRange: s.calc.isInvalidRange,
          completedMinutes: isCompletedValid ? s.calc.actualWorkedMinutes : 0,
          officeOtMinutes: isCompletedValid ? s.calc.originalOtMinutes : 0,
          officeAdjustedOtMinutes: isCompletedValid
            ? s.calc.adjustedOtMinutes
            : 0,
          remoteOtMinutes: 0,
          otMinutes: isCompletedValid ? s.calc.originalOtMinutes : 0,
          manualAdjustedMinutes: s.calc.manualAdjustedMinutes,
          originKind: origin.isManualAddition ? 'manual_addition' : 'original',
          isCorrected: origin.isCorrected,
          correctionCount: s.record.correctionHistory.length,
          note: s.record.note,
          warningCodes: sWarnings,
        });

        if (s.record.checkOutAt === null) {
          warnings.push({
            id: `warn_incomplete_${s.record.id}`,
            code: 'incomplete',
            businessDate,
            recordType: 'office',
            recordId: s.record.id,
          });
        }
        if (s.calc.isInvalidRange) {
          warnings.push({
            id: `warn_invalid_${s.record.id}`,
            code: 'invalid_range',
            businessDate,
            recordType: 'office',
            recordId: s.record.id,
          });
        }
        if (s.calc.adjustmentNeedsReview) {
          warnings.push({
            id: `warn_adj_${s.record.id}`,
            code: 'adjustment_review',
            businessDate,
            recordType: 'office',
            recordId: s.record.id,
          });
        }
      }
    }

    if (wfhDay) {
      for (const s of wfhDay.sessions) {
        const origin = getSessionOriginKinds(s.record);
        const sWarnings: ReportWarningCode[] = [];
        if (s.record.checkOutAt === null) sWarnings.push('incomplete');
        if (s.calc.isInvalidRange) sWarnings.push('invalid_range');
        if (dayOverlaps.some((o) => o.wfhRecordId === s.record.id)) {
          sWarnings.push('overlap');
        }

        const isCompletedValid = s.calc.isComplete && !s.calc.isInvalidRange;
        sessionRows.push({
          id: s.record.id,
          businessDate,
          recordType: 'wfh',
          checkInAt: s.record.checkInAt,
          checkOutAt: s.record.checkOutAt,
          checkInTimeVN: formatVietnamTimeHHmm(s.record.checkInAt),
          checkOutTimeVN: s.record.checkOutAt
            ? formatVietnamTimeHHmm(s.record.checkOutAt)
            : null,
          checkOutDateVN: s.record.checkOutAt
            ? getVietnamDateKey(s.record.checkOutAt)
            : null,
          isComplete: s.calc.isComplete,
          isInvalidRange: s.calc.isInvalidRange,
          completedMinutes: isCompletedValid ? s.calc.actualWorkedMinutes : 0,
          officeOtMinutes: 0,
          officeAdjustedOtMinutes: 0,
          remoteOtMinutes: isCompletedValid ? s.calc.remoteOtMinutes : 0,
          otMinutes: isCompletedValid ? s.calc.remoteOtMinutes : 0,
          manualAdjustedMinutes: 0,
          originKind: origin.isManualAddition ? 'manual_addition' : 'original',
          isCorrected: origin.isCorrected,
          correctionCount: s.record.correctionHistory.length,
          note: s.record.note,
          warningCodes: sWarnings,
        });

        if (s.record.checkOutAt === null) {
          warnings.push({
            id: `warn_incomplete_${s.record.id}`,
            code: 'incomplete',
            businessDate,
            recordType: 'wfh',
            recordId: s.record.id,
          });
        }
        if (s.calc.isInvalidRange) {
          warnings.push({
            id: `warn_invalid_${s.record.id}`,
            code: 'invalid_range',
            businessDate,
            recordType: 'wfh',
            recordId: s.record.id,
          });
        }
      }
    }

    for (const ov of dayOverlaps) {
      warnings.push({
        id: `warn_overlap_${ov.officeRecordId}_${ov.wfhRecordId}`,
        code: 'overlap',
        businessDate,
        recordType: 'both',
        recordId: ov.officeRecordId,
        overlapMinutes: ov.overlapMinutes,
      });
    }
  }

  // Chronological session ordering by Vietnam businessDate then checkInAt epoch
  sessionRows.sort((a, b) => {
    const byDate = a.businessDate.localeCompare(b.businessDate);
    if (byDate !== 0) return byDate;
    return Date.parse(a.checkInAt) - Date.parse(b.checkInAt);
  });

  const totalWorkedMinutes = officeWorkedMinutes + wfhWorkedMinutes;
  const activeWorkedDayCount = workedDates.size;
  const avgWorkedMinutesPerDay =
    activeWorkedDayCount > 0
      ? Math.round(totalWorkedMinutes / activeWorkedDayCount)
      : null;

  return {
    period,
    generatedAtIso,
    summary: {
      totalWorkedMinutes,
      officeWorkedMinutes,
      wfhWorkedMinutes,
      totalOtMinutes: officeOtMinutes + remoteOtMinutes,
      officeOtMinutes,
      officeAdjustedOtMinutes,
      manualAdjustedMinutes,
      remoteOtMinutes,
      officeDayCount: officeDates.size,
      wfhDayCount: wfhDates.size,
      activeWorkedDayCount,
      avgWorkedMinutesPerDay,
      incompleteDayCount: incompleteDates.size,
      reviewDayCount: reviewDates.size,
      overlapDayCount: overlapDates.size,
      sessionCount: sessionRows.length,
    },
    dailyRows,
    sessionRows,
    warnings,
  };
}

export function triggerBrowserDownload(
  content: BlobPart,
  filename: string,
  mimeType: string,
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
