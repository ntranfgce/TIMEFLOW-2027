import type {
  AttendanceAdjustmentRecord,
  OfficeAttendanceRecord,
  OfficeScheduleVersion,
  WfhAttendanceRecord,
} from '../db/types';
import {
  DEFAULT_OFFICE_SCHEDULE,
  type OfficeScheduleConfig,
} from '../types/navigation';
import { resolveScheduleForDate } from './scheduleResolver';
import {
  addDaysToDateKey,
  getVietnamDateKey,
  getVietnamMonthPrefix,
  getVietnamWeekDateKeys,
  getVietnamWeekdayKey,
  utcRangeOverlapMinutes,
  vietnamWallTimeToUtcMs,
} from './vietnamTime';

export interface OfficeCalculationResult {
  businessDate: string;
  isComplete: boolean;
  isInvalidRange: boolean;
  expectedStandardMinutes: number;
  standardCompletedMinutes: number;
  missingStandardMinutes: number;
  breakExcludedMinutes: number;
  otBeforeMinutes: number;
  otAfterMinutes: number;
  originalOtMinutes: number;
  actualWorkedMinutes: number;
  manualAdjustedMinutes: number;
  adjustedOtMinutes: number;
  remainingMissingMinutes: number;
  isLateCheckIn: boolean;
  isEarlyCheckOut: boolean;
  crossesMidnight: boolean;
  adjustmentExceedsOt: boolean;
  adjustmentExceedsMissing: boolean;
  adjustmentSnapshotMismatch: boolean;
  adjustmentNeedsReview: boolean;
}

export type OfficeScheduleInput =
  | OfficeScheduleConfig
  | readonly OfficeScheduleVersion[];

function resolveInputSchedule(
  input: OfficeScheduleInput,
  businessDate: string,
): OfficeScheduleConfig {
  if (Array.isArray(input)) {
    return resolveScheduleForDate(input, businessDate);
  }
  return input as OfficeScheduleConfig;
}

export interface WfhCalculationResult {
  businessDate: string;
  isComplete: boolean;
  isInvalidRange: boolean;
  actualWorkedMinutes: number;
  remoteOtMinutes: number;
  crossesMidnight: boolean;
}

export interface SessionOverlapWarning {
  officeRecordId: string;
  wfhRecordId: string;
  businessDate: string;
  overlapMinutes: number;
}

function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) {
    return 0;
  }
  return Math.max(0, Math.min(24 * 60, h * 60 + m));
}

function getExpectedStandardMinutesForDay(
  dateKey: string,
  schedule: OfficeScheduleConfig,
): number {
  const weekday = getVietnamWeekdayKey(dateKey);
  if (weekday === 'sun') {
    return 0;
  }
  if (weekday === 'sat') {
    const start = parseTimeToMinutes(schedule.saturdayStart);
    const end = parseTimeToMinutes(schedule.saturdayEnd);
    const breakStart = parseTimeToMinutes(schedule.breakStart);
    const breakEnd = parseTimeToMinutes(schedule.breakEnd);
    const gross = Math.max(0, end - start);
    const overlapBreak = Math.max(
      0,
      Math.min(end, breakEnd) - Math.max(start, breakStart),
    );
    return Math.max(0, gross - overlapBreak);
  }
  const start = parseTimeToMinutes(schedule.weekdayStart);
  const end = parseTimeToMinutes(schedule.weekdayEnd);
  const breakStart = parseTimeToMinutes(schedule.breakStart);
  const breakEnd = parseTimeToMinutes(schedule.breakEnd);
  const gross = Math.max(0, end - start);
  const overlapBreak = Math.max(
    0,
    Math.min(end, breakEnd) - Math.max(start, breakStart),
  );
  return Math.max(0, gross - overlapBreak);
}

/**
 * Splits a single UTC range `[segStart, segEnd]` against one Vietnam calendar day's
 * Office schedule, break window (excluded every day), and OT windows.
 */
function classifyOfficeDaySegment(
  dayKey: string,
  segStartMs: number,
  segEndMs: number,
  schedule: OfficeScheduleConfig,
): {
  standard: number;
  breakExcluded: number;
  otBefore: number;
  otAfter: number;
} {
  const weekday = getVietnamWeekdayKey(dayKey);
  const dayStartMs = vietnamWallTimeToUtcMs(dayKey, '00:00');
  const nextDayKey = addDaysToDateKey(dayKey, 1);
  const dayEndMs = vietnamWallTimeToUtcMs(nextDayKey, '00:00');

  const breakStartMs = vietnamWallTimeToUtcMs(dayKey, schedule.breakStart);
  const breakEndMs = vietnamWallTimeToUtcMs(dayKey, schedule.breakEnd);

  const breakExcluded = utcRangeOverlapMinutes(
    segStartMs,
    segEndMs,
    breakStartMs,
    breakEndMs,
  );

  if (weekday === 'sun') {
    const gross = utcRangeOverlapMinutes(segStartMs, segEndMs, dayStartMs, dayEndMs);
    const validOt = Math.max(0, gross - breakExcluded);
    return {
      standard: 0,
      breakExcluded,
      otBefore: 0,
      otAfter: validOt,
    };
  }

  if (weekday === 'sat') {
    const satStartMs = vietnamWallTimeToUtcMs(dayKey, schedule.saturdayStart);
    const satEndMs = vietnamWallTimeToUtcMs(dayKey, schedule.saturdayEnd);

    const otBefore = utcRangeOverlapMinutes(
      segStartMs,
      segEndMs,
      dayStartMs,
      Math.min(satStartMs, breakStartMs),
    );

    const stdGross = utcRangeOverlapMinutes(
      segStartMs,
      segEndMs,
      satStartMs,
      satEndMs,
    );
    const stdBreakOverlap = utcRangeOverlapMinutes(
      segStartMs,
      segEndMs,
      Math.max(satStartMs, breakStartMs),
      Math.min(satEndMs, breakEndMs),
    );
    const standard = Math.max(0, stdGross - stdBreakOverlap);

    // Saturday after satEnd: any time inside fixed break (12:00-13:00) is excluded.
    // Remaining time after breakEnd (13:00+) is OT.
    const postScheduleGross = utcRangeOverlapMinutes(
      segStartMs,
      segEndMs,
      satEndMs,
      dayEndMs,
    );
    const postScheduleBreak = utcRangeOverlapMinutes(
      segStartMs,
      segEndMs,
      Math.max(satEndMs, breakStartMs),
      breakEndMs,
    );
    const otAfter = Math.max(0, postScheduleGross - postScheduleBreak);

    return { standard, breakExcluded, otBefore, otAfter };
  }

  // Monday - Friday
  const wdStartMs = vietnamWallTimeToUtcMs(dayKey, schedule.weekdayStart);
  const wdEndMs = vietnamWallTimeToUtcMs(dayKey, schedule.weekdayEnd);

  const otBefore = utcRangeOverlapMinutes(
    segStartMs,
    segEndMs,
    dayStartMs,
    wdStartMs,
  );
  const morningStandard = utcRangeOverlapMinutes(
    segStartMs,
    segEndMs,
    wdStartMs,
    Math.min(breakStartMs, wdEndMs),
  );
  const afternoonStandard = utcRangeOverlapMinutes(
    segStartMs,
    segEndMs,
    Math.max(breakEndMs, wdStartMs),
    wdEndMs,
  );
  const otAfter = utcRangeOverlapMinutes(
    segStartMs,
    segEndMs,
    wdEndMs,
    dayEndMs,
  );

  return {
    standard: morningStandard + afternoonStandard,
    breakExcluded,
    otBefore,
    otAfter,
  };
}

/**
 * Computes Office attendance durations and OT strictly from UTC timestamps
 * converted to Asia/Ho_Chi_Minh. Never automatically offsets missing standard
 * time against OT — adjustments must be explicitly provided.
 */
export function calculateOfficeRecord(
  record: Pick<
    OfficeAttendanceRecord,
    'businessDate' | 'checkInAt' | 'checkOutAt'
  >,
  scheduleInput: OfficeScheduleInput = DEFAULT_OFFICE_SCHEDULE,
  adjustments: readonly (Pick<AttendanceAdjustmentRecord, 'offsetMinutes'> &
    Partial<Pick<AttendanceAdjustmentRecord, 'originalOtSnapshotMinutes'>>)[] = [],
): OfficeCalculationResult {
  const schedule = resolveInputSchedule(scheduleInput, record.businessDate);
  const expectedStandardMinutes = getExpectedStandardMinutesForDay(
    record.businessDate,
    schedule,
  );
  const manualAdjustedMinutes = Math.max(
    0,
    Math.round(
      adjustments.reduce((sum, item) => sum + Math.max(0, item.offsetMinutes), 0),
    ),
  );

  if (!record.checkOutAt) {
    return {
      businessDate: record.businessDate,
      isComplete: false,
      isInvalidRange: false,
      expectedStandardMinutes,
      standardCompletedMinutes: 0,
      missingStandardMinutes: expectedStandardMinutes,
      breakExcludedMinutes: 0,
      otBeforeMinutes: 0,
      otAfterMinutes: 0,
      originalOtMinutes: 0,
      actualWorkedMinutes: 0,
      manualAdjustedMinutes,
      adjustedOtMinutes: 0,
      remainingMissingMinutes: Math.max(
        0,
        expectedStandardMinutes - manualAdjustedMinutes,
      ),
      isLateCheckIn: false,
      isEarlyCheckOut: false,
      crossesMidnight: false,
      adjustmentExceedsOt: false,
      adjustmentExceedsMissing: false,
      adjustmentSnapshotMismatch: false,
      adjustmentNeedsReview: false,
    };
  }

  const checkInMs = Date.parse(record.checkInAt);
  const checkOutMs = Date.parse(record.checkOutAt);

  if (
    Number.isNaN(checkInMs) ||
    Number.isNaN(checkOutMs) ||
    checkOutMs <= checkInMs
  ) {
    return {
      businessDate: record.businessDate,
      isComplete: false,
      isInvalidRange: true,
      expectedStandardMinutes,
      standardCompletedMinutes: 0,
      missingStandardMinutes: expectedStandardMinutes,
      breakExcludedMinutes: 0,
      otBeforeMinutes: 0,
      otAfterMinutes: 0,
      originalOtMinutes: 0,
      actualWorkedMinutes: 0,
      manualAdjustedMinutes,
      adjustedOtMinutes: 0,
      remainingMissingMinutes: Math.max(
        0,
        expectedStandardMinutes - manualAdjustedMinutes,
      ),
      isLateCheckIn: false,
      isEarlyCheckOut: false,
      crossesMidnight: false,
      adjustmentExceedsOt: false,
      adjustmentExceedsMissing: false,
      adjustmentSnapshotMismatch: false,
      adjustmentNeedsReview: false,
    };
  }

  const startDayKey = getVietnamDateKey(checkInMs);
  const endDayKey = getVietnamDateKey(checkOutMs - 1);
  const crossesMidnight = startDayKey !== endDayKey;

  let standardRaw = 0;
  let breakExcludedRaw = 0;
  let otBeforeRaw = 0;
  let otAfterRaw = 0;

  let cursorDayKey = startDayKey;
  let safetyCounter = 0;
  while (cursorDayKey <= endDayKey && safetyCounter < 31) {
    const dayStartMs = vietnamWallTimeToUtcMs(cursorDayKey, '00:00');
    const nextDayKey = addDaysToDateKey(cursorDayKey, 1);
    const dayEndMs = vietnamWallTimeToUtcMs(nextDayKey, '00:00');

    const segStart = Math.max(checkInMs, dayStartMs);
    const segEnd = Math.min(checkOutMs, dayEndMs);

    if (segEnd > segStart) {
      const part = classifyOfficeDaySegment(
        cursorDayKey,
        segStart,
        segEnd,
        schedule,
      );
      standardRaw += part.standard;
      breakExcludedRaw += part.breakExcluded;
      otBeforeRaw += part.otBefore;
      otAfterRaw += part.otAfter;
    }

    cursorDayKey = nextDayKey;
    safetyCounter += 1;
  }

  const standardCompletedMinutes = Math.round(standardRaw);
  const breakExcludedMinutes = Math.round(breakExcludedRaw);
  const otBeforeMinutes = Math.round(otBeforeRaw);
  const otAfterMinutes = Math.round(otAfterRaw);
  const originalOtMinutes = otBeforeMinutes + otAfterMinutes;
  const actualWorkedMinutes = standardCompletedMinutes + originalOtMinutes;
  const missingStandardMinutes = Math.max(
    0,
    expectedStandardMinutes - standardCompletedMinutes,
  );
  const adjustedOtMinutes = Math.max(
    0,
    originalOtMinutes - manualAdjustedMinutes,
  );
  const remainingMissingMinutes = Math.max(
    0,
    missingStandardMinutes - manualAdjustedMinutes,
  );

  // Late check-in & early check-out evaluated strictly against primary businessDate schedule
  const weekday = getVietnamWeekdayKey(record.businessDate);
  let isLateCheckIn = false;
  let isEarlyCheckOut = false;
  if (weekday !== 'sun') {
    const startTimeStr =
      weekday === 'sat' ? schedule.saturdayStart : schedule.weekdayStart;
    const endTimeStr =
      weekday === 'sat' ? schedule.saturdayEnd : schedule.weekdayEnd;
    const scheduledStartMs = vietnamWallTimeToUtcMs(
      record.businessDate,
      startTimeStr,
    );
    const scheduledEndMs = vietnamWallTimeToUtcMs(
      record.businessDate,
      endTimeStr,
    );
    isLateCheckIn = checkInMs > scheduledStartMs;
    isEarlyCheckOut = checkOutMs < scheduledEndMs;
  }

  const adjustmentExceedsOt = manualAdjustedMinutes > originalOtMinutes;
  const adjustmentExceedsMissing = manualAdjustedMinutes > missingStandardMinutes;
  const adjustmentSnapshotMismatch = adjustments.some(
    (item) =>
      typeof item.originalOtSnapshotMinutes === 'number' &&
      item.originalOtSnapshotMinutes !== originalOtMinutes,
  );
  const adjustmentNeedsReview =
    adjustmentExceedsOt || adjustmentExceedsMissing || adjustmentSnapshotMismatch;

  return {
    businessDate: record.businessDate,
    isComplete: true,
    isInvalidRange: false,
    expectedStandardMinutes,
    standardCompletedMinutes,
    missingStandardMinutes,
    breakExcludedMinutes,
    otBeforeMinutes,
    otAfterMinutes,
    originalOtMinutes,
    actualWorkedMinutes,
    manualAdjustedMinutes,
    adjustedOtMinutes,
    remainingMissingMinutes,
    isLateCheckIn,
    isEarlyCheckOut,
    crossesMidnight,
    adjustmentExceedsOt,
    adjustmentExceedsMissing,
    adjustmentSnapshotMismatch,
    adjustmentNeedsReview,
  };
}

/**
 * Computes WFH attendance duration & Remote OT.
 * 100% of valid WFH working duration is Remote OT — regardless of day type,
 * with NO automatic Office break deduction.
 */
export function calculateWfhRecord(
  record: Pick<
    WfhAttendanceRecord,
    'businessDate' | 'checkInAt' | 'checkOutAt'
  >,
): WfhCalculationResult {
  if (!record.checkOutAt) {
    return {
      businessDate: record.businessDate,
      isComplete: false,
      isInvalidRange: false,
      actualWorkedMinutes: 0,
      remoteOtMinutes: 0,
      crossesMidnight: false,
    };
  }

  const checkInMs = Date.parse(record.checkInAt);
  const checkOutMs = Date.parse(record.checkOutAt);

  if (
    Number.isNaN(checkInMs) ||
    Number.isNaN(checkOutMs) ||
    checkOutMs <= checkInMs
  ) {
    return {
      businessDate: record.businessDate,
      isComplete: false,
      isInvalidRange: true,
      actualWorkedMinutes: 0,
      remoteOtMinutes: 0,
      crossesMidnight: false,
    };
  }

  const startDayKey = getVietnamDateKey(checkInMs);
  const endDayKey = getVietnamDateKey(checkOutMs - 1);
  const durationMinutes = Math.round((checkOutMs - checkInMs) / 60000);

  return {
    businessDate: record.businessDate,
    isComplete: true,
    isInvalidRange: false,
    actualWorkedMinutes: durationMinutes,
    remoteOtMinutes: durationMinutes,
    crossesMidnight: startDayKey !== endDayKey,
  };
}

/**
 * Detects time overlaps between independent Office and WFH sessions.
 * Used purely for non-destructive warning banners — never modifies timestamps.
 */
export function detectSessionOverlaps(
  officeRecords: readonly OfficeAttendanceRecord[],
  wfhRecords: readonly WfhAttendanceRecord[],
  referenceNowMs: number,
): SessionOverlapWarning[] {
  const warnings: SessionOverlapWarning[] = [];

  for (const office of officeRecords) {
    const oStart = Date.parse(office.checkInAt);
    const oEnd = office.checkOutAt ? Date.parse(office.checkOutAt) : referenceNowMs;
    if (Number.isNaN(oStart) || Number.isNaN(oEnd) || oEnd <= oStart) {
      continue;
    }

    for (const wfh of wfhRecords) {
      const wStart = Date.parse(wfh.checkInAt);
      const wEnd = wfh.checkOutAt ? Date.parse(wfh.checkOutAt) : referenceNowMs;
      if (Number.isNaN(wStart) || Number.isNaN(wEnd) || wEnd <= wStart) {
        continue;
      }

      const overlapMinutes = Math.round(
        utcRangeOverlapMinutes(oStart, oEnd, wStart, wEnd),
      );
      if (overlapMinutes > 0) {
        warnings.push({
          officeRecordId: office.id,
          wfhRecordId: wfh.id,
          businessDate: office.businessDate,
          overlapMinutes,
        });
      }
    }
  }

  return warnings;
}

export interface PeriodOtSummary {
  officeOtMinutes: number;
  officeAdjustedOtMinutes: number;
  remoteOtMinutes: number;
  totalOtMinutes: number;
  officeWorkedMinutes: number;
  wfhWorkedMinutes: number;
  totalWorkedMinutes: number;
}

export interface WeeklyChartDayPoint {
  dateKey: string;
  officeStandardMinutes: number;
  officeOtMinutes: number;
  remoteOtMinutes: number;
  totalMinutes: number;
}

export interface AggregatedAttendanceMetrics {
  todayDateKey: string;
  todayOfficeRecord: OfficeAttendanceRecord | null;
  todayWfhRecords: WfhAttendanceRecord[];
  today: PeriodOtSummary;
  week: PeriodOtSummary;
  month: PeriodOtSummary;
  weeklySeries: WeeklyChartDayPoint[];
}

function emptyPeriod(): PeriodOtSummary {
  return {
    officeOtMinutes: 0,
    officeAdjustedOtMinutes: 0,
    remoteOtMinutes: 0,
    totalOtMinutes: 0,
    officeWorkedMinutes: 0,
    wfhWorkedMinutes: 0,
    totalWorkedMinutes: 0,
  };
}

function finalizePeriod(p: PeriodOtSummary): PeriodOtSummary {
  return {
    ...p,
    totalOtMinutes: p.officeOtMinutes + p.remoteOtMinutes,
    totalWorkedMinutes: p.officeWorkedMinutes + p.wfhWorkedMinutes,
  };
}

/**
 * Derives all Dashboard OT & duration summaries strictly from underlying records.
 * Never maintains separate manually updated totals.
 */
export function aggregateAttendanceMetrics(
  officeRecords: readonly OfficeAttendanceRecord[],
  wfhRecords: readonly WfhAttendanceRecord[],
  adjustments: readonly AttendanceAdjustmentRecord[],
  scheduleInput: OfficeScheduleInput,
  referenceDateKey: string,
): AggregatedAttendanceMetrics {
  const weekKeys = getVietnamWeekDateKeys(referenceDateKey);
  const weekKeySet = new Set(weekKeys);
  const monthPrefix = getVietnamMonthPrefix(referenceDateKey);

  const adjustmentsByRecord = new Map<string, AttendanceAdjustmentRecord[]>();
  for (const adj of adjustments) {
    const bucket = adjustmentsByRecord.get(adj.officeRecordId) ?? [];
    bucket.push(adj);
    adjustmentsByRecord.set(adj.officeRecordId, bucket);
  }

  const today = emptyPeriod();
  const week = emptyPeriod();
  const month = emptyPeriod();

  const dailyMap = new Map<string, WeeklyChartDayPoint>();
  for (const dk of weekKeys) {
    dailyMap.set(dk, {
      dateKey: dk,
      officeStandardMinutes: 0,
      officeOtMinutes: 0,
      remoteOtMinutes: 0,
      totalMinutes: 0,
    });
  }

  let todayOfficeRecord: OfficeAttendanceRecord | null = null;
  for (const rec of officeRecords) {
    if (rec.businessDate === referenceDateKey) {
      todayOfficeRecord = rec;
    }
    const calc = calculateOfficeRecord(
      rec,
      scheduleInput,
      adjustmentsByRecord.get(rec.id) ?? [],
    );
    if (!calc.isComplete) {
      continue;
    }

    if (rec.businessDate === referenceDateKey) {
      today.officeOtMinutes += calc.originalOtMinutes;
      today.officeAdjustedOtMinutes += calc.adjustedOtMinutes;
      today.officeWorkedMinutes += calc.actualWorkedMinutes;
    }
    if (weekKeySet.has(rec.businessDate)) {
      week.officeOtMinutes += calc.originalOtMinutes;
      week.officeAdjustedOtMinutes += calc.adjustedOtMinutes;
      week.officeWorkedMinutes += calc.actualWorkedMinutes;
      const point = dailyMap.get(rec.businessDate);
      if (point) {
        point.officeStandardMinutes += calc.standardCompletedMinutes;
        point.officeOtMinutes += calc.originalOtMinutes;
        point.totalMinutes += calc.actualWorkedMinutes;
      }
    }
    if (getVietnamMonthPrefix(rec.businessDate) === monthPrefix) {
      month.officeOtMinutes += calc.originalOtMinutes;
      month.officeAdjustedOtMinutes += calc.adjustedOtMinutes;
      month.officeWorkedMinutes += calc.actualWorkedMinutes;
    }
  }

  const todayWfhRecords: WfhAttendanceRecord[] = [];
  for (const rec of wfhRecords) {
    if (rec.businessDate === referenceDateKey) {
      todayWfhRecords.push(rec);
    }
    const calc = calculateWfhRecord(rec);
    if (!calc.isComplete) {
      continue;
    }

    if (rec.businessDate === referenceDateKey) {
      today.remoteOtMinutes += calc.remoteOtMinutes;
      today.wfhWorkedMinutes += calc.actualWorkedMinutes;
    }
    if (weekKeySet.has(rec.businessDate)) {
      week.remoteOtMinutes += calc.remoteOtMinutes;
      week.wfhWorkedMinutes += calc.actualWorkedMinutes;
      const point = dailyMap.get(rec.businessDate);
      if (point) {
        point.remoteOtMinutes += calc.remoteOtMinutes;
        point.totalMinutes += calc.actualWorkedMinutes;
      }
    }
    if (getVietnamMonthPrefix(rec.businessDate) === monthPrefix) {
      month.remoteOtMinutes += calc.remoteOtMinutes;
      month.wfhWorkedMinutes += calc.actualWorkedMinutes;
    }
  }

  return {
    todayDateKey: referenceDateKey,
    todayOfficeRecord,
    todayWfhRecords,
    today: finalizePeriod(today),
    week: finalizePeriod(week),
    month: finalizePeriod(month),
    weeklySeries: weekKeys.map(
      (dk) =>
        dailyMap.get(dk) ?? {
          dateKey: dk,
          officeStandardMinutes: 0,
          officeOtMinutes: 0,
          remoteOtMinutes: 0,
          totalMinutes: 0,
        },
    ),
  };
}

/**
 * Legacy helper kept for Settings compatibility.
 */
export function calculateNetOfficeWeekdayMinutes(
  schedule: OfficeScheduleConfig,
): number {
  return getExpectedStandardMinutesForDay('2026-12-28', schedule); // Fixed Monday
}
