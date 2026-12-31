import type {
  OfficeAttendanceRecord,
  OfficeScheduleVersion,
  RecordType,
  WfhAttendanceRecord,
} from '../db/types';
import {
  calculateOfficeRecord,
  calculateWfhRecord,
  type OfficeCalculationResult,
  type OfficeScheduleInput,
  type WfhCalculationResult,
} from './attendanceCalc';
import type {
  DailyOfficeSummary,
  DailyWfhSummary,
} from './dailyHistory';
import type { SessionOverlapWarning } from './attendanceCalc';
import { resolveScheduleForDate } from './scheduleResolver';
import {
  getVietnamDateKey,
  utcRangeOverlapMinutes,
} from './vietnamTime';
import type { OfficeScheduleConfig } from '../types/navigation';

export type AnyAttendanceRecord = OfficeAttendanceRecord | WfhAttendanceRecord;

export interface SessionOverlapConflict {
  conflictingRecordId: string;
  conflictingRecordType: RecordType;
  conflictingBusinessDate: string;
  conflictingCheckInAt: string;
  conflictingCheckOutAt: string | null;
  overlapMinutes: number;
}

export interface SessionCandidate {
  recordType: RecordType;
  checkInAt: string;
  checkOutAt: string | null;
}

export interface OverlapCheckOptions {
  /** Record ID to exclude when validating an edit to an existing session. */
  excludeRecordId?: string;
  /** Optional current epoch ms used to bound live active sessions started today. */
  referenceNowMs?: number;
  /** Optional Vietnam date key of today; defaults to getVietnamDateKey(referenceNowMs). */
  todayDateKey?: string;
}

function getEffectiveExistingEndMs(
  existing: AnyAttendanceRecord,
  referenceNowMs?: number,
  todayDateKey?: string,
): number | null {
  if (existing.checkOutAt !== null) {
    const outMs = Date.parse(existing.checkOutAt);
    return Number.isNaN(outMs) ? null : outMs;
  }
  if (
    referenceNowMs !== undefined &&
    todayDateKey !== undefined &&
    existing.businessDate === todayDateKey
  ) {
    const inMs = Date.parse(existing.checkInAt);
    if (!Number.isNaN(inMs) && referenceNowMs > inMs) {
      return referenceNowMs;
    }
  }
  return null;
}

/**
 * Checks whether a candidate session overlaps any existing Office or WFH session.
 * - Uses exact UTC epoch timestamps so cross-midnight sessions work across dates.
 * - Adjacent boundaries (`end === next.start`) are VALID and return zero conflicts.
 * - For stale open/incomplete sessions on past dates, catches any candidate that
 *   contains the existing session's start timestamp without blocking unrelated days.
 */
export function findSessionOverlapsForCandidate(
  candidate: SessionCandidate,
  officeRecords: readonly OfficeAttendanceRecord[],
  wfhRecords: readonly WfhAttendanceRecord[],
  options: OverlapCheckOptions = {},
): SessionOverlapConflict[] {
  const candStartMs = Date.parse(candidate.checkInAt);
  if (Number.isNaN(candStartMs)) {
    return [];
  }

  const candEndMs =
    candidate.checkOutAt !== null ? Date.parse(candidate.checkOutAt) : null;
  if (candEndMs !== null && (Number.isNaN(candEndMs) || candEndMs <= candStartMs)) {
    return [];
  }

  const todayKey =
    options.todayDateKey ??
    (options.referenceNowMs !== undefined
      ? getVietnamDateKey(options.referenceNowMs)
      : undefined);

  const allExisting: AnyAttendanceRecord[] = [
    ...officeRecords,
    ...wfhRecords,
  ];
  const conflicts: SessionOverlapConflict[] = [];

  for (const existing of allExisting) {
    if (options.excludeRecordId && existing.id === options.excludeRecordId) {
      continue;
    }
    const exStartMs = Date.parse(existing.checkInAt);
    if (Number.isNaN(exStartMs)) {
      continue;
    }
    const exEndMs = getEffectiveExistingEndMs(
      existing,
      options.referenceNowMs,
      todayKey,
    );

    // Case 1: Live check-in candidate (open start instant only)
    if (candEndMs === null) {
      if (exEndMs !== null && candStartMs >= exStartMs && candStartMs < exEndMs) {
        conflicts.push({
          conflictingRecordId: existing.id,
          conflictingRecordType: existing.recordType,
          conflictingBusinessDate: existing.businessDate,
          conflictingCheckInAt: existing.checkInAt,
          conflictingCheckOutAt: existing.checkOutAt,
          overlapMinutes: Math.max(1, Math.round((exEndMs - candStartMs) / 60000)),
        });
      }
      continue;
    }

    // Case 2: Complete candidate [candStartMs, candEndMs) vs complete or today-active existing
    if (exEndMs !== null) {
      if (candStartMs < exEndMs && exStartMs < candEndMs) {
        const rawOverlap = utcRangeOverlapMinutes(
          candStartMs,
          candEndMs,
          exStartMs,
          exEndMs,
        );
        if (rawOverlap > 0) {
          conflicts.push({
            conflictingRecordId: existing.id,
            conflictingRecordType: existing.recordType,
            conflictingBusinessDate: existing.businessDate,
            conflictingCheckInAt: existing.checkInAt,
            conflictingCheckOutAt: existing.checkOutAt,
            overlapMinutes: Math.max(1, Math.round(rawOverlap)),
          });
        }
      }
      continue;
    }

    // Case 3: Existing record is an open/incomplete session without checkOutAt
    // Catch exact duplicate start or a manual session spanning across that open start time.
    if (exStartMs >= candStartMs && exStartMs < candEndMs) {
      conflicts.push({
        conflictingRecordId: existing.id,
        conflictingRecordType: existing.recordType,
        conflictingBusinessDate: existing.businessDate,
        conflictingCheckInAt: existing.checkInAt,
        conflictingCheckOutAt: null,
        overlapMinutes: Math.max(1, Math.round((candEndMs - exStartMs) / 60000)),
      });
    }
  }

  return conflicts.sort((a, b) =>
    a.conflictingCheckInAt.localeCompare(b.conflictingCheckInAt),
  );
}

export type ManualSessionValidationIssue =
  | 'INVALID_TIME_RANGE'
  | 'SESSION_OVERLAP';

export interface ManualSessionPreview {
  valid: boolean;
  issues: ManualSessionValidationIssue[];
  recordType: RecordType;
  businessDate: string;
  checkInAt: string;
  checkOutAt: string;
  crossesMidnight: boolean;
  officeCalc: OfficeCalculationResult | null;
  wfhCalc: WfhCalculationResult | null;
  resolvedSchedule: OfficeScheduleConfig | null;
  overlapConflicts: SessionOverlapConflict[];
}

/**
 * Validates a manual session addition and produces an exact preview reusing
 * existing M2 calculations and the effective-dated Office schedule resolver.
 * Never modifies the supplied timestamps.
 */
export function buildManualSessionPreview(
  input: {
    recordType: RecordType;
    checkInAt: string;
    checkOutAt: string;
  },
  officeRecords: readonly OfficeAttendanceRecord[],
  wfhRecords: readonly WfhAttendanceRecord[],
  officeSchedules: OfficeScheduleInput,
  options: OverlapCheckOptions = {},
): ManualSessionPreview {
  const inMs = Date.parse(input.checkInAt);
  const outMs = Date.parse(input.checkOutAt);
  const hasValidTimestamps =
    !Number.isNaN(inMs) && !Number.isNaN(outMs) && outMs > inMs;

  const businessDate = !Number.isNaN(inMs)
    ? getVietnamDateKey(inMs)
    : '';

  const issues: ManualSessionValidationIssue[] = [];
  if (!hasValidTimestamps) {
    issues.push('INVALID_TIME_RANGE');
  }

  const resolvedSchedule: OfficeScheduleConfig | null =
    input.recordType === 'office' && businessDate
      ? Array.isArray(officeSchedules)
        ? resolveScheduleForDate(
            officeSchedules as readonly OfficeScheduleVersion[],
            businessDate,
          )
        : (officeSchedules as OfficeScheduleConfig)
      : null;

  const officeCalc =
    input.recordType === 'office' && hasValidTimestamps
      ? calculateOfficeRecord(
          {
            businessDate,
            checkInAt: input.checkInAt,
            checkOutAt: input.checkOutAt,
          },
          officeSchedules,
          [],
        )
      : null;

  const wfhCalc =
    input.recordType === 'wfh' && hasValidTimestamps
      ? calculateWfhRecord({
          businessDate,
          checkInAt: input.checkInAt,
          checkOutAt: input.checkOutAt,
        })
      : null;

  const overlapConflicts = hasValidTimestamps
    ? findSessionOverlapsForCandidate(
        {
          recordType: input.recordType,
          checkInAt: input.checkInAt,
          checkOutAt: input.checkOutAt,
        },
        officeRecords,
        wfhRecords,
        options,
      )
    : [];

  if (overlapConflicts.length > 0) {
    issues.push('SESSION_OVERLAP');
  }

  return {
    valid: issues.length === 0,
    issues,
    recordType: input.recordType,
    businessDate,
    checkInAt: input.checkInAt,
    checkOutAt: input.checkOutAt,
    crossesMidnight: Boolean(
      officeCalc?.crossesMidnight || wfhCalc?.crossesMidnight,
    ),
    officeCalc,
    wfhCalc,
    resolvedSchedule,
    overlapConflicts,
  };
}

export type SessionOriginLabelKind = 'original' | 'manual_addition' | 'corrected';

/**
 * Resolves the UI origin classification for a session without fabricating history.
 * Legacy records without `origin` are treated as original check-in records.
 */
export function getSessionOriginKinds(
  record: Pick<AnyAttendanceRecord, 'origin' | 'correctionHistory'>,
): {
  isManualAddition: boolean;
  isCorrected: boolean;
  primary: SessionOriginLabelKind;
} {
  const isManualAddition = record.origin === 'manual_addition';
  const isCorrected = record.correctionHistory.length > 0;
  return {
    isManualAddition,
    isCorrected,
    primary: isCorrected
      ? 'corrected'
      : isManualAddition
        ? 'manual_addition'
        : 'original',
  };
}

export type AttendanceAssistantKind =
  | 'missing_checkout'
  | 'invalid_range'
  | 'adjustment_review'
  | 'overlap';

export interface AttendanceAssistantItem {
  id: string;
  kind: AttendanceAssistantKind;
  severity: 'high' | 'medium';
  dateKey: string;
  recordType: 'office' | 'wfh' | 'both';
  recordId: string | null;
  checkInAt: string | null;
  overlapMinutes?: number;
}

/**
 * Builds structured Attendance Assistant items strictly from authoritative
 * M2/M3 grouped daily summaries and overlap warnings. Read-only; never mutates data.
 */
export function buildAttendanceAssistantItems(
  officeDaily: readonly DailyOfficeSummary[],
  wfhDaily: readonly DailyWfhSummary[],
  overlapsByDate: ReadonlyMap<string, SessionOverlapWarning[]>,
): AttendanceAssistantItem[] {
  const items: AttendanceAssistantItem[] = [];

  for (const day of officeDaily) {
    for (const s of day.sessions) {
      if (s.record.checkOutAt === null && day.hasIncomplete) {
        items.push({
          id: `missing_out_${s.record.id}`,
          kind: 'missing_checkout',
          severity: 'high',
          dateKey: day.businessDate,
          recordType: 'office',
          recordId: s.record.id,
          checkInAt: s.record.checkInAt,
        });
      }
      if (s.calc.isInvalidRange) {
        items.push({
          id: `invalid_${s.record.id}`,
          kind: 'invalid_range',
          severity: 'high',
          dateKey: day.businessDate,
          recordType: 'office',
          recordId: s.record.id,
          checkInAt: s.record.checkInAt,
        });
      }
      if (s.calc.adjustmentNeedsReview) {
        items.push({
          id: `adj_review_${s.record.id}`,
          kind: 'adjustment_review',
          severity: 'medium',
          dateKey: day.businessDate,
          recordType: 'office',
          recordId: s.record.id,
          checkInAt: s.record.checkInAt,
        });
      }
    }
  }

  for (const day of wfhDaily) {
    for (const s of day.sessions) {
      if (s.record.checkOutAt === null && day.hasIncomplete) {
        items.push({
          id: `missing_out_${s.record.id}`,
          kind: 'missing_checkout',
          severity: 'high',
          dateKey: day.businessDate,
          recordType: 'wfh',
          recordId: s.record.id,
          checkInAt: s.record.checkInAt,
        });
      }
      if (s.calc.isInvalidRange) {
        items.push({
          id: `invalid_${s.record.id}`,
          kind: 'invalid_range',
          severity: 'high',
          dateKey: day.businessDate,
          recordType: 'wfh',
          recordId: s.record.id,
          checkInAt: s.record.checkInAt,
        });
      }
    }
  }

  for (const [dateKey, warnings] of overlapsByDate.entries()) {
    for (const w of warnings) {
      items.push({
        id: `overlap_${w.officeRecordId}_${w.wfhRecordId}`,
        kind: 'overlap',
        severity: 'high',
        dateKey,
        recordType: 'both',
        recordId: w.officeRecordId,
        checkInAt: null,
        overlapMinutes: w.overlapMinutes,
      });
    }
  }

  return items.sort((a, b) => {
    const sevRank = (s: 'high' | 'medium') => (s === 'high' ? 0 : 1);
    const bySev = sevRank(a.severity) - sevRank(b.severity);
    if (bySev !== 0) {
      return bySev;
    }
    return b.dateKey.localeCompare(a.dateKey);
  });
}
