import type {
  AttendanceAdjustmentRecord,
  DayMarkerRecord,
  OfficeAttendanceRecord,
  OfficeScheduleVersion,
  WfhAttendanceRecord,
} from '../db/types';
import {
  calculateOfficeRecord,
  calculateWfhRecord,
  detectSessionOverlaps,
  type OfficeCalculationResult,
  type OfficeScheduleInput,
  type SessionOverlapWarning,
  type WfhCalculationResult,
} from './attendanceCalc';
import {
  resolveScheduleForDate,
  resolveScheduleVersionForDate,
} from './scheduleResolver';
import {
  formatVietnamDateKeyFull,
  formatVietnamMonthYear,
  formatVietnamShortDate,
  formatVietnamTimeHHmm,
  getVietnamDateKey,
  getVietnamMonthPrefix,
  getVietnamWeekdayKey,
} from './vietnamTime';
import type { OfficeScheduleConfig, WeekdayKey } from '../types/navigation';

export type DailyGroupStatus = 'working' | 'completed' | 'incomplete';

export type HistoryConditionFilter =
  | 'all'
  | 'complete'
  | 'incomplete'
  | 'ot'
  | 'review';

export type CalendarModeFilter = 'all' | 'office' | 'wfh';

export interface HistoryFilterCriteria {
  query: string;
  month: string; // 'all' or 'YYYY-MM'
  dateFrom: string; // '' or 'YYYY-MM-DD'
  dateTo: string; // '' or 'YYYY-MM-DD'
  condition: HistoryConditionFilter;
}

export const DEFAULT_HISTORY_FILTERS: HistoryFilterCriteria = {
  query: '',
  month: 'all',
  dateFrom: '',
  dateTo: '',
  condition: 'all',
};

export interface OfficeSessionDetail {
  record: OfficeAttendanceRecord;
  calc: OfficeCalculationResult;
  adjustments: AttendanceAdjustmentRecord[];
}

export interface WfhSessionDetail {
  record: WfhAttendanceRecord;
  calc: WfhCalculationResult;
}

export interface DailyOfficeSummary {
  recordType: 'office';
  businessDate: string;
  sessions: OfficeSessionDetail[];
  sessionCount: number;
  completedSessionCount: number;
  earliestCheckInAt: string | null;
  latestCheckOutAt: string | null;
  expectedStandardMinutes: number;
  standardCompletedMinutes: number;
  actualWorkedMinutes: number;
  breakExcludedMinutes: number;
  otBeforeMinutes: number;
  otAfterMinutes: number;
  originalOtMinutes: number;
  manualAdjustedMinutes: number;
  adjustedOtMinutes: number;
  missingStandardMinutes: number;
  remainingMissingMinutes: number;
  hasIncomplete: boolean;
  hasWorking: boolean;
  hasInvalidRange: boolean;
  hasLateCheckIn: boolean;
  hasEarlyCheckOut: boolean;
  adjustmentNeedsReview: boolean;
  hasAdjustments: boolean;
  hasCorrections: boolean;
  hasOt: boolean;
  needsReview: boolean;
  status: DailyGroupStatus;
  adjustments: AttendanceAdjustmentRecord[];
}

export interface DailyWfhSummary {
  recordType: 'wfh';
  businessDate: string;
  sessions: WfhSessionDetail[];
  sessionCount: number;
  completedSessionCount: number;
  earliestCheckInAt: string | null;
  latestCheckOutAt: string | null;
  actualWorkedMinutes: number;
  remoteOtMinutes: number;
  hasIncomplete: boolean;
  hasWorking: boolean;
  hasInvalidRange: boolean;
  hasCorrections: boolean;
  hasOt: boolean;
  needsReview: boolean;
  status: DailyGroupStatus;
}

export interface DailyCombinedOverview {
  businessDate: string;
  office: DailyOfficeSummary | null;
  wfh: DailyWfhSummary | null;
  marker: DayMarkerRecord | null;
  overlapWarnings: SessionOverlapWarning[];
  schedule: OfficeScheduleConfig;
  workingDays: readonly WeekdayKey[];
  isWorkingDay: boolean;
  hasOffice: boolean;
  hasWfh: boolean;
  isMixed: boolean;
  hasIncomplete: boolean;
  hasWorking: boolean;
  hasOt: boolean;
  needsReview: boolean;
  totalActualWorkedMinutes: number;
  officeOtMinutes: number;
  officeAdjustedOtMinutes: number;
  remoteOtMinutes: number;
  totalOtMinutes: number;
  sessionCount: number;
}

export interface MonthlyAttendanceSummary {
  monthPrefix: string;
  totalActualWorkedMinutes: number;
  officeWorkedMinutes: number;
  wfhWorkedMinutes: number;
  officeOtMinutes: number;
  officeAdjustedOtMinutes: number;
  remoteOtMinutes: number;
  totalOtMinutes: number;
  officeDayCount: number;
  wfhDayCount: number;
  incompleteOrReviewDayCount: number;
  incompleteDayCount: number;
  reviewDayCount: number;
}

export type ChangeTimelineEntryKind = 'correction' | 'adjustment';

export interface ChangeFieldDiff {
  field: 'checkIn' | 'checkOut' | 'businessDate' | 'note';
  before: string;
  after: string;
}

export interface ChangeTimelineEntry {
  id: string;
  kind: ChangeTimelineEntryKind;
  recordType: 'office' | 'wfh';
  recordId: string;
  timestamp: string;
  reason: string;
  // Correction fields
  diffs?: ChangeFieldDiff[];
  // Adjustment fields
  offsetMinutes?: number;
  originalOtSnapshotMinutes?: number;
  adjustmentNeedsReview?: boolean;
}

function compareAsc(a: string, b: string): number {
  return Date.parse(a) - Date.parse(b);
}

function getScheduleWorkingDays(
  scheduleInput: OfficeScheduleInput,
  businessDate: string,
  fallbackWorkingDays: readonly WeekdayKey[],
): readonly WeekdayKey[] {
  if (Array.isArray(scheduleInput)) {
    const version = resolveScheduleVersionForDate(
      scheduleInput as readonly OfficeScheduleVersion[],
      businessDate,
    );
    return version?.workingDays ?? fallbackWorkingDays;
  }
  return fallbackWorkingDays;
}

function getResolvedSchedule(
  scheduleInput: OfficeScheduleInput,
  businessDate: string,
): OfficeScheduleConfig {
  if (Array.isArray(scheduleInput)) {
    return resolveScheduleForDate(
      scheduleInput as readonly OfficeScheduleVersion[],
      businessDate,
    );
  }
  return scheduleInput as OfficeScheduleConfig;
}

/**
 * Groups Office records strictly by Vietnam businessDate (`Asia/Ho_Chi_Minh`).
 * - Always produces exactly ONE row per businessDate.
 * - Never calculates actual duration as (latestCheckOut - earliestCheckIn).
 * - Uses authoritative M2 calculateOfficeRecord results for every session.
 */
export function groupOfficeByDate(
  officeRecords: readonly OfficeAttendanceRecord[],
  adjustments: readonly AttendanceAdjustmentRecord[],
  scheduleInput: OfficeScheduleInput,
  todayDateKey: string,
): DailyOfficeSummary[] {
  const adjustmentsByRecord = new Map<string, AttendanceAdjustmentRecord[]>();
  for (const adj of adjustments) {
    const list = adjustmentsByRecord.get(adj.officeRecordId) ?? [];
    list.push(adj);
    adjustmentsByRecord.set(adj.officeRecordId, list);
  }

  const buckets = new Map<string, OfficeAttendanceRecord[]>();
  for (const rec of officeRecords) {
    const list = buckets.get(rec.businessDate) ?? [];
    list.push(rec);
    buckets.set(rec.businessDate, list);
  }

  const summaries: DailyOfficeSummary[] = [];
  for (const [businessDate, records] of buckets.entries()) {
    const sorted = [...records].sort((a, b) => compareAsc(a.checkInAt, b.checkInAt));

    let earliestCheckInAt: string | null = null;
    let latestCheckOutAt: string | null = null;
    let completedSessionCount = 0;
    let expectedStandardMinutes = 0;
    let standardCompletedMinutes = 0;
    let actualWorkedMinutes = 0;
    let breakExcludedMinutes = 0;
    let otBeforeMinutes = 0;
    let otAfterMinutes = 0;
    let originalOtMinutes = 0;
    let manualAdjustedMinutes = 0;
    let adjustedOtMinutes = 0;
    let missingStandardMinutes = 0;
    let remainingMissingMinutes = 0;
    let hasIncomplete = false;
    let hasWorking = false;
    let hasInvalidRange = false;
    let hasLateCheckIn = false;
    let hasEarlyCheckOut = false;
    let adjustmentNeedsReview = false;
    let hasCorrections = false;

    const dayAdjustments: AttendanceAdjustmentRecord[] = [];
    const sessions: OfficeSessionDetail[] = [];

    for (const rec of sorted) {
      const recAdjs = [...(adjustmentsByRecord.get(rec.id) ?? [])].sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      );
      dayAdjustments.push(...recAdjs);
      const calc = calculateOfficeRecord(rec, scheduleInput, recAdjs);
      sessions.push({ record: rec, calc, adjustments: recAdjs });

      const inMs = Date.parse(rec.checkInAt);
      if (!Number.isNaN(inMs)) {
        if (earliestCheckInAt === null || inMs < Date.parse(earliestCheckInAt)) {
          earliestCheckInAt = rec.checkInAt;
        }
      }

      if (rec.checkOutAt !== null) {
        const outMs = Date.parse(rec.checkOutAt);
        if (!Number.isNaN(outMs)) {
          if (latestCheckOutAt === null || outMs > Date.parse(latestCheckOutAt)) {
            latestCheckOutAt = rec.checkOutAt;
          }
        }
      } else if (rec.businessDate !== todayDateKey) {
        hasIncomplete = true;
      } else {
        hasWorking = true;
      }

      if (calc.isInvalidRange) {
        hasInvalidRange = true;
      }
      if (calc.adjustmentNeedsReview) {
        adjustmentNeedsReview = true;
      }
      if (rec.correctionHistory.length > 0) {
        hasCorrections = true;
      }

      expectedStandardMinutes = Math.max(
        expectedStandardMinutes,
        calc.expectedStandardMinutes,
      );

      if (calc.isComplete) {
        completedSessionCount += 1;
        standardCompletedMinutes += calc.standardCompletedMinutes;
        actualWorkedMinutes += calc.actualWorkedMinutes;
        breakExcludedMinutes += calc.breakExcludedMinutes;
        otBeforeMinutes += calc.otBeforeMinutes;
        otAfterMinutes += calc.otAfterMinutes;
        originalOtMinutes += calc.originalOtMinutes;
        manualAdjustedMinutes += calc.manualAdjustedMinutes;
        adjustedOtMinutes += calc.adjustedOtMinutes;
        missingStandardMinutes += calc.missingStandardMinutes;
        remainingMissingMinutes += calc.remainingMissingMinutes;
        if (calc.isLateCheckIn) {
          hasLateCheckIn = true;
        }
        if (calc.isEarlyCheckOut) {
          hasEarlyCheckOut = true;
        }
      } else {
        // Still surface stored manual adjustment totals for visibility without deleting/clamping.
        manualAdjustedMinutes += calc.manualAdjustedMinutes;
      }
    }

    dayAdjustments.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const status: DailyGroupStatus = hasIncomplete
      ? 'incomplete'
      : hasWorking
        ? 'working'
        : 'completed';

    summaries.push({
      recordType: 'office',
      businessDate,
      sessions,
      sessionCount: sessions.length,
      completedSessionCount,
      earliestCheckInAt,
      latestCheckOutAt,
      expectedStandardMinutes,
      standardCompletedMinutes,
      actualWorkedMinutes,
      breakExcludedMinutes,
      otBeforeMinutes,
      otAfterMinutes,
      originalOtMinutes,
      manualAdjustedMinutes,
      adjustedOtMinutes,
      missingStandardMinutes,
      remainingMissingMinutes,
      hasIncomplete,
      hasWorking,
      hasInvalidRange,
      hasLateCheckIn,
      hasEarlyCheckOut,
      adjustmentNeedsReview,
      hasAdjustments: dayAdjustments.length > 0,
      hasCorrections,
      hasOt: originalOtMinutes > 0,
      needsReview: hasIncomplete || adjustmentNeedsReview || hasInvalidRange,
      status,
      adjustments: dayAdjustments,
    });
  }

  return summaries.sort((a, b) => b.businessDate.localeCompare(a.businessDate));
}

/**
 * Groups WFH records strictly by Vietnam businessDate (`Asia/Ho_Chi_Minh`).
 * - Always produces exactly ONE row per businessDate.
 * - Sums valid completed session durations directly via M2 calculateWfhRecord
 *   (never subtracts gaps between sessions or Office lunch break).
 */
export function groupWfhByDate(
  wfhRecords: readonly WfhAttendanceRecord[],
  todayDateKey: string,
): DailyWfhSummary[] {
  const buckets = new Map<string, WfhAttendanceRecord[]>();
  for (const rec of wfhRecords) {
    const list = buckets.get(rec.businessDate) ?? [];
    list.push(rec);
    buckets.set(rec.businessDate, list);
  }

  const summaries: DailyWfhSummary[] = [];
  for (const [businessDate, records] of buckets.entries()) {
    const sorted = [...records].sort((a, b) => compareAsc(a.checkInAt, b.checkInAt));

    let earliestCheckInAt: string | null = null;
    let latestCheckOutAt: string | null = null;
    let completedSessionCount = 0;
    let actualWorkedMinutes = 0;
    let remoteOtMinutes = 0;
    let hasIncomplete = false;
    let hasWorking = false;
    let hasInvalidRange = false;
    let hasCorrections = false;

    const sessions: WfhSessionDetail[] = [];

    for (const rec of sorted) {
      const calc = calculateWfhRecord(rec);
      sessions.push({ record: rec, calc });

      const inMs = Date.parse(rec.checkInAt);
      if (!Number.isNaN(inMs)) {
        if (earliestCheckInAt === null || inMs < Date.parse(earliestCheckInAt)) {
          earliestCheckInAt = rec.checkInAt;
        }
      }

      if (rec.checkOutAt !== null) {
        const outMs = Date.parse(rec.checkOutAt);
        if (!Number.isNaN(outMs)) {
          if (latestCheckOutAt === null || outMs > Date.parse(latestCheckOutAt)) {
            latestCheckOutAt = rec.checkOutAt;
          }
        }
      } else if (rec.businessDate !== todayDateKey) {
        hasIncomplete = true;
      } else {
        hasWorking = true;
      }

      if (calc.isInvalidRange) {
        hasInvalidRange = true;
      }
      if (rec.correctionHistory.length > 0) {
        hasCorrections = true;
      }

      if (calc.isComplete) {
        completedSessionCount += 1;
        actualWorkedMinutes += calc.actualWorkedMinutes;
        remoteOtMinutes += calc.remoteOtMinutes;
      }
    }

    const status: DailyGroupStatus = hasIncomplete
      ? 'incomplete'
      : hasWorking
        ? 'working'
        : 'completed';

    summaries.push({
      recordType: 'wfh',
      businessDate,
      sessions,
      sessionCount: sessions.length,
      completedSessionCount,
      earliestCheckInAt,
      latestCheckOutAt,
      actualWorkedMinutes,
      remoteOtMinutes,
      hasIncomplete,
      hasWorking,
      hasInvalidRange,
      hasCorrections,
      hasOt: remoteOtMinutes > 0,
      needsReview: hasIncomplete || hasInvalidRange,
      status,
    });
  }

  return summaries.sort((a, b) => b.businessDate.localeCompare(a.businessDate));
}

/**
 * Builds an overview object for any single Vietnam business date,
 * reusing the grouped Office & WFH summaries as the single source of truth.
 */
export function buildDailyCombinedOverview(
  businessDate: string,
  officeByDate: ReadonlyMap<string, DailyOfficeSummary>,
  wfhByDate: ReadonlyMap<string, DailyWfhSummary>,
  markerByDate: ReadonlyMap<string, DayMarkerRecord>,
  overlapsByDate: ReadonlyMap<string, SessionOverlapWarning[]>,
  scheduleInput: OfficeScheduleInput,
  fallbackWorkingDays: readonly WeekdayKey[],
): DailyCombinedOverview {
  const office = officeByDate.get(businessDate) ?? null;
  const wfh = wfhByDate.get(businessDate) ?? null;
  const marker = markerByDate.get(businessDate) ?? null;
  const overlapWarnings = overlapsByDate.get(businessDate) ?? [];

  const schedule = getResolvedSchedule(scheduleInput, businessDate);
  const workingDays = getScheduleWorkingDays(
    scheduleInput,
    businessDate,
    fallbackWorkingDays,
  );
  const weekday = getVietnamWeekdayKey(businessDate);
  const isWorkingDay = workingDays.includes(weekday);

  const hasOffice = office !== null;
  const hasWfh = wfh !== null;
  const isMixed = hasOffice && hasWfh;
  const hasIncomplete = Boolean(office?.hasIncomplete || wfh?.hasIncomplete);
  const hasWorking = Boolean(office?.hasWorking || wfh?.hasWorking);
  const needsReview = Boolean(
    office?.needsReview || wfh?.needsReview || overlapWarnings.length > 0,
  );
  const officeOtMinutes = office?.originalOtMinutes ?? 0;
  const officeAdjustedOtMinutes = office?.adjustedOtMinutes ?? 0;
  const remoteOtMinutes = wfh?.remoteOtMinutes ?? 0;
  const totalActualWorkedMinutes =
    (office?.actualWorkedMinutes ?? 0) + (wfh?.actualWorkedMinutes ?? 0);

  return {
    businessDate,
    office,
    wfh,
    marker,
    overlapWarnings,
    schedule,
    workingDays,
    isWorkingDay,
    hasOffice,
    hasWfh,
    isMixed,
    hasIncomplete,
    hasWorking,
    hasOt: officeOtMinutes > 0 || remoteOtMinutes > 0,
    needsReview,
    totalActualWorkedMinutes,
    officeOtMinutes,
    officeAdjustedOtMinutes,
    remoteOtMinutes,
    totalOtMinutes: officeOtMinutes + remoteOtMinutes,
    sessionCount: (office?.sessionCount ?? 0) + (wfh?.sessionCount ?? 0),
  };
}

export function groupOverlapsByDate(
  officeRecords: readonly OfficeAttendanceRecord[],
  wfhRecords: readonly WfhAttendanceRecord[],
  referenceNowMs: number,
): Map<string, SessionOverlapWarning[]> {
  const warnings = detectSessionOverlaps(officeRecords, wfhRecords, referenceNowMs);
  const map = new Map<string, SessionOverlapWarning[]>();
  for (const w of warnings) {
    const list = map.get(w.businessDate) ?? [];
    list.push(w);
    map.set(w.businessDate, list);
  }
  return map;
}

/**
 * Computes consistent monthly summaries strictly from grouped daily summaries.
 * Each session is counted exactly once.
 */
export function computeMonthlyAttendanceSummary(
  monthPrefix: string,
  officeDaily: readonly DailyOfficeSummary[],
  wfhDaily: readonly DailyWfhSummary[],
  overlapsByDate: ReadonlyMap<string, SessionOverlapWarning[]> = new Map(),
): MonthlyAttendanceSummary {
  let officeWorkedMinutes = 0;
  let wfhWorkedMinutes = 0;
  let officeOtMinutes = 0;
  let officeAdjustedOtMinutes = 0;
  let remoteOtMinutes = 0;

  const officeDates = new Set<string>();
  const wfhDates = new Set<string>();
  const incompleteDates = new Set<string>();
  const reviewDates = new Set<string>();
  const incompleteOrReviewDates = new Set<string>();

  for (const day of officeDaily) {
    if (getVietnamMonthPrefix(day.businessDate) !== monthPrefix) {
      continue;
    }
    officeDates.add(day.businessDate);
    officeWorkedMinutes += day.actualWorkedMinutes;
    officeOtMinutes += day.originalOtMinutes;
    officeAdjustedOtMinutes += day.adjustedOtMinutes;

    if (day.hasIncomplete) {
      incompleteDates.add(day.businessDate);
      incompleteOrReviewDates.add(day.businessDate);
    }
    if (day.needsReview || (overlapsByDate.get(day.businessDate)?.length ?? 0) > 0) {
      reviewDates.add(day.businessDate);
      incompleteOrReviewDates.add(day.businessDate);
    }
  }

  for (const day of wfhDaily) {
    if (getVietnamMonthPrefix(day.businessDate) !== monthPrefix) {
      continue;
    }
    wfhDates.add(day.businessDate);
    wfhWorkedMinutes += day.actualWorkedMinutes;
    remoteOtMinutes += day.remoteOtMinutes;

    if (day.hasIncomplete) {
      incompleteDates.add(day.businessDate);
      incompleteOrReviewDates.add(day.businessDate);
    }
    if (day.needsReview || (overlapsByDate.get(day.businessDate)?.length ?? 0) > 0) {
      reviewDates.add(day.businessDate);
      incompleteOrReviewDates.add(day.businessDate);
    }
  }

  return {
    monthPrefix,
    totalActualWorkedMinutes: officeWorkedMinutes + wfhWorkedMinutes,
    officeWorkedMinutes,
    wfhWorkedMinutes,
    officeOtMinutes,
    officeAdjustedOtMinutes,
    remoteOtMinutes,
    totalOtMinutes: officeOtMinutes + remoteOtMinutes,
    officeDayCount: officeDates.size,
    wfhDayCount: wfhDates.size,
    incompleteOrReviewDayCount: incompleteOrReviewDates.size,
    incompleteDayCount: incompleteDates.size,
    reviewDayCount: reviewDates.size,
  };
}

/**
 * Extracts strictly authentic edit & adjustment history from stored records.
 * Never fabricates historical entries or infers unstored values.
 */
export function buildDayChangeTimeline(
  officeSessions: readonly OfficeSessionDetail[],
  wfhSessions: readonly WfhSessionDetail[],
): ChangeTimelineEntry[] {
  const entries: ChangeTimelineEntry[] = [];

  const appendCorrections = (
    recordType: 'office' | 'wfh',
    record: OfficeAttendanceRecord | WfhAttendanceRecord,
  ) => {
    for (const cor of record.correctionHistory) {
      const diffs: ChangeFieldDiff[] = [];

      const origInDate = getVietnamDateKey(cor.originalCheckInAt);
      const corrInDate = getVietnamDateKey(cor.correctedCheckInAt);
      if (origInDate !== corrInDate) {
        diffs.push({
          field: 'businessDate',
          before: origInDate,
          after: corrInDate,
        });
      }

      const origInTime = formatVietnamTimeHHmm(cor.originalCheckInAt);
      const corrInTime = formatVietnamTimeHHmm(cor.correctedCheckInAt);
      if (cor.originalCheckInAt !== cor.correctedCheckInAt) {
        diffs.push({
          field: 'checkIn',
          before: origInDate === corrInDate ? origInTime : `${origInDate} ${origInTime}`,
          after: origInDate === corrInDate ? corrInTime : `${corrInDate} ${corrInTime}`,
        });
      }

      if (cor.originalCheckOutAt !== cor.correctedCheckOutAt) {
        const formatOut = (iso: string | null) => {
          if (!iso) {
            return '';
          }
          const dk = getVietnamDateKey(iso);
          const hm = formatVietnamTimeHHmm(iso);
          return dk === origInDate && dk === corrInDate ? hm : `${dk} ${hm}`;
        };
        diffs.push({
          field: 'checkOut',
          before: formatOut(cor.originalCheckOutAt),
          after: formatOut(cor.correctedCheckOutAt),
        });
      }

      if (cor.originalNote !== cor.correctedNote) {
        diffs.push({
          field: 'note',
          before: cor.originalNote,
          after: cor.correctedNote,
        });
      }

      entries.push({
        id: cor.id,
        kind: 'correction',
        recordType,
        recordId: record.id,
        timestamp: cor.correctedAt,
        reason: cor.reason,
        diffs,
      });
    }
  };

  for (const s of officeSessions) {
    appendCorrections('office', s.record);
    for (const adj of s.adjustments) {
      entries.push({
        id: adj.id,
        kind: 'adjustment',
        recordType: 'office',
        recordId: s.record.id,
        timestamp: adj.createdAt,
        reason: adj.reason,
        offsetMinutes: adj.offsetMinutes,
        originalOtSnapshotMinutes: adj.originalOtSnapshotMinutes,
        adjustmentNeedsReview: s.calc.adjustmentNeedsReview,
      });
    }
  }

  for (const s of wfhSessions) {
    appendCorrections('wfh', s.record);
  }

  return entries.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

export function extractAvailableMonths(
  officeRecords: readonly OfficeAttendanceRecord[],
  wfhRecords: readonly WfhAttendanceRecord[],
): string[] {
  const set = new Set<string>();
  for (const r of officeRecords) {
    set.add(getVietnamMonthPrefix(r.businessDate));
  }
  for (const r of wfhRecords) {
    set.add(getVietnamMonthPrefix(r.businessDate));
  }
  return [...set].sort((a, b) => b.localeCompare(a));
}

export function formatMonthPrefixLabel(monthPrefix: string, locale: string): string {
  const [y, m] = monthPrefix.split('-').map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m)) {
    return monthPrefix;
  }
  return formatVietnamMonthYear(y, m - 1, locale);
}

function matchesSearchQuery(
  businessDate: string,
  texts: readonly string[],
  rawQuery: string,
  locale: string,
): boolean {
  const needle = rawQuery.trim().toLowerCase();
  if (!needle) {
    return true;
  }
  const shortVi = formatVietnamShortDate(businessDate, 'vi-VN').toLowerCase();
  const shortEn = formatVietnamShortDate(businessDate, 'en-US').toLowerCase();
  const fullLocal = formatVietnamDateKeyFull(businessDate, locale).toLowerCase();
  if (
    businessDate.toLowerCase().includes(needle) ||
    shortVi.includes(needle) ||
    shortEn.includes(needle) ||
    fullLocal.includes(needle)
  ) {
    return true;
  }
  return texts.some((txt) => txt.toLowerCase().includes(needle));
}

function matchesCondition(
  item: {
    status: DailyGroupStatus;
    hasIncomplete: boolean;
    hasOt: boolean;
    needsReview: boolean;
  },
  condition: HistoryConditionFilter,
): boolean {
  switch (condition) {
    case 'all':
      return true;
    case 'complete':
      return item.status === 'completed';
    case 'incomplete':
      return item.hasIncomplete || item.status === 'incomplete';
    case 'ot':
      return item.hasOt;
    case 'review':
      return item.needsReview;
    default:
      return true;
  }
}

export function hasActiveHistoryFilters(filters: HistoryFilterCriteria): boolean {
  return (
    filters.query.trim().length > 0 ||
    filters.month !== 'all' ||
    filters.dateFrom.length > 0 ||
    filters.dateTo.length > 0 ||
    filters.condition !== 'all'
  );
}

export function filterDailyOfficeHistory(
  groups: readonly DailyOfficeSummary[],
  filters: HistoryFilterCriteria,
  locale = 'vi-VN',
): DailyOfficeSummary[] {
  return groups
    .filter((g) => {
      if (filters.month !== 'all' && getVietnamMonthPrefix(g.businessDate) !== filters.month) {
        return false;
      }
      if (filters.dateFrom && g.businessDate < filters.dateFrom) {
        return false;
      }
      if (filters.dateTo && g.businessDate > filters.dateTo) {
        return false;
      }
      if (!matchesCondition(g, filters.condition)) {
        return false;
      }
      if (filters.query.trim()) {
        const texts: string[] = [g.status];
        for (const s of g.sessions) {
          texts.push(s.record.note);
          for (const c of s.record.correctionHistory) {
            texts.push(c.reason);
          }
        }
        for (const a of g.adjustments) {
          texts.push(a.reason);
        }
        if (g.hasOt) {
          texts.push('ot');
        }
        if (g.needsReview) {
          texts.push('review', 'kiểm tra');
        }
        return matchesSearchQuery(g.businessDate, texts, filters.query, locale);
      }
      return true;
    })
    .sort((a, b) => b.businessDate.localeCompare(a.businessDate));
}

export function filterDailyWfhHistory(
  groups: readonly DailyWfhSummary[],
  filters: HistoryFilterCriteria,
  locale = 'vi-VN',
): DailyWfhSummary[] {
  return groups
    .filter((g) => {
      if (filters.month !== 'all' && getVietnamMonthPrefix(g.businessDate) !== filters.month) {
        return false;
      }
      if (filters.dateFrom && g.businessDate < filters.dateFrom) {
        return false;
      }
      if (filters.dateTo && g.businessDate > filters.dateTo) {
        return false;
      }
      if (!matchesCondition(g, filters.condition)) {
        return false;
      }
      if (filters.query.trim()) {
        const texts: string[] = [g.status, 'wfh', 'remote ot'];
        for (const s of g.sessions) {
          texts.push(s.record.note);
          for (const c of s.record.correctionHistory) {
            texts.push(c.reason);
          }
        }
        if (g.needsReview) {
          texts.push('review', 'kiểm tra');
        }
        return matchesSearchQuery(g.businessDate, texts, filters.query, locale);
      }
      return true;
    })
    .sort((a, b) => b.businessDate.localeCompare(a.businessDate));
}

export function getMonthPrefixFromParts(year: number, monthIndex: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
}
