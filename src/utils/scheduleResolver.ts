import type { OfficeScheduleVersion } from '../db/types';
import {
  DEFAULT_OFFICE_SCHEDULE,
  DEFAULT_WORKING_DAYS,
  FIXED_OFFICE_BREAK_END,
  FIXED_OFFICE_BREAK_START,
  type OfficeScheduleConfig,
  type WeekdayKey,
} from '../types/navigation';
import { addDaysToDateKey } from './vietnamTime';

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const HHMM_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

const NUMERIC_TO_WEEKDAY: readonly WeekdayKey[] = [
  'sun',
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
];

const VALID_WEEKDAYS = new Set<string>(NUMERIC_TO_WEEKDAY);

/**
 * Normalizes legacy numeric or string weekday arrays into deduplicated WeekdayKey[].
 */
export function normalizeWorkingDays(raw: unknown): WeekdayKey[] {
  if (!Array.isArray(raw)) {
    return [...DEFAULT_WORKING_DAYS];
  }
  const normalized: WeekdayKey[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && VALID_WEEKDAYS.has(item)) {
      const key = item as WeekdayKey;
      if (!normalized.includes(key)) {
        normalized.push(key);
      }
    } else if (typeof item === 'number' && item >= 0 && item <= 6) {
      const key = NUMERIC_TO_WEEKDAY[item];
      if (!normalized.includes(key)) {
        normalized.push(key);
      }
    }
  }
  return normalized.length > 0 ? normalized : [...DEFAULT_WORKING_DAYS];
}

export function toScheduleConfig(
  version: OfficeScheduleVersion,
): OfficeScheduleConfig {
  return {
    weekdayStart: version.weekdayStart,
    weekdayEnd: version.weekdayEnd,
    saturdayStart: version.saturdayStart,
    saturdayEnd: version.saturdayEnd,
    breakStart: version.breakStart,
    breakEnd: version.breakEnd,
  };
}

export function sortSchedulesByEffectiveDate(
  schedules: readonly OfficeScheduleVersion[],
): OfficeScheduleVersion[] {
  return [...schedules].sort((a, b) => {
    const byDate = a.effectiveFrom.localeCompare(b.effectiveFrom);
    if (byDate !== 0) {
      return byDate;
    }
    return a.createdAt.localeCompare(b.createdAt);
  });
}

/**
 * Validates that all active schedule versions have valid non-overlapping date ranges.
 */
export function validateScheduleRanges(
  schedules: readonly OfficeScheduleVersion[],
): { ok: true } | { ok: false; message: string } {
  if (schedules.length === 0) {
    return { ok: true };
  }

  const sorted = sortSchedulesByEffectiveDate(schedules);
  for (let i = 0; i < sorted.length; i += 1) {
    const current = sorted[i];
    if (!DATE_KEY_PATTERN.test(current.effectiveFrom)) {
      return { ok: false, message: `Invalid effectiveFrom: ${current.effectiveFrom}` };
    }
    if (current.effectiveTo !== null) {
      if (!DATE_KEY_PATTERN.test(current.effectiveTo)) {
        return { ok: false, message: `Invalid effectiveTo: ${current.effectiveTo}` };
      }
      if (current.effectiveTo < current.effectiveFrom) {
        return {
          ok: false,
          message: `effectiveTo (${current.effectiveTo}) cannot precede effectiveFrom (${current.effectiveFrom}).`,
        };
      }
    }

    if (i > 0) {
      const prev = sorted[i - 1];
      if (prev.effectiveTo === null) {
        return {
          ok: false,
          message: `Open-ended schedule (${prev.effectiveFrom}) overlaps with ${current.effectiveFrom}.`,
        };
      }
      if (prev.effectiveTo >= current.effectiveFrom) {
        return {
          ok: false,
          message: `Schedules overlap between ${prev.effectiveFrom}..${prev.effectiveTo} and ${current.effectiveFrom}.`,
        };
      }
    }
  }

  return { ok: true };
}

/**
 * Resolves the authoritative OfficeScheduleVersion for a given Vietnam businessDate.
 * - Uses the latest version with effectiveFrom <= businessDateKey.
 * - If a date predates all versions, returns the earliest baseline version
 *   so a newer future schedule is never applied retroactively.
 */
export function resolveScheduleVersionForDate(
  schedules: readonly OfficeScheduleVersion[],
  businessDateKey: string,
): OfficeScheduleVersion | null {
  if (schedules.length === 0) {
    return null;
  }

  const sorted = sortSchedulesByEffectiveDate(schedules);
  let matched: OfficeScheduleVersion | null = null;

  for (const version of sorted) {
    if (version.effectiveFrom <= businessDateKey) {
      matched = version;
    } else {
      break;
    }
  }

  return matched ?? sorted[0];
}

export function resolveScheduleForDate(
  schedules: readonly OfficeScheduleVersion[],
  businessDateKey: string,
): OfficeScheduleConfig {
  const version = resolveScheduleVersionForDate(schedules, businessDateKey);
  if (!version) {
    return DEFAULT_OFFICE_SCHEDULE;
  }
  return toScheduleConfig(version);
}

export interface ScheduleDraftInput {
  effectiveFrom: string;
  weekdayStart: string;
  weekdayEnd: string;
  saturdayStart: string;
  saturdayEnd: string;
  workingDays: readonly WeekdayKey[];
}

export type SchedulePlanResult =
  | {
      ok: true;
      nextVersions: OfficeScheduleVersion[];
      upserted: OfficeScheduleVersion[];
      createdOrUpdated: OfficeScheduleVersion;
    }
  | {
      ok: false;
      message: string;
    };

function makeScheduleId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `sch_${crypto.randomUUID()}`;
  }
  return `sch_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Plans a non-retroactive, non-overlapping Office schedule change.
 * - Always enforces fixed break 12:00–13:00 on new/updated schedules.
 * - Rejects effectiveFrom earlier than todayKey.
 * - Never deletes prior schedule versions.
 */
export function planScheduleChange(
  existing: readonly OfficeScheduleVersion[],
  draft: ScheduleDraftInput,
  todayKey: string,
  nowIso = new Date().toISOString(),
  idFactory: () => string = makeScheduleId,
): SchedulePlanResult {
  if (!DATE_KEY_PATTERN.test(draft.effectiveFrom)) {
    return { ok: false, message: 'Effective date must be YYYY-MM-DD.' };
  }
  if (draft.effectiveFrom < todayKey) {
    return {
      ok: false,
      message: 'Retroactive schedule changes are not allowed.',
    };
  }
  if (
    !HHMM_PATTERN.test(draft.weekdayStart) ||
    !HHMM_PATTERN.test(draft.weekdayEnd) ||
    draft.weekdayStart >= draft.weekdayEnd
  ) {
    return { ok: false, message: 'Invalid weekday working hours.' };
  }
  if (
    !HHMM_PATTERN.test(draft.saturdayStart) ||
    !HHMM_PATTERN.test(draft.saturdayEnd) ||
    draft.saturdayStart >= draft.saturdayEnd
  ) {
    return { ok: false, message: 'Invalid Saturday working hours.' };
  }

  const normalizedDays = normalizeWorkingDays(draft.workingDays);
  const sorted = sortSchedulesByEffectiveDate(existing).map((item) => ({
    ...item,
    workingDays: [...item.workingDays],
  }));

  const sameDateIdx = sorted.findIndex(
    (v) => v.effectiveFrom === draft.effectiveFrom,
  );

  const upserted: OfficeScheduleVersion[] = [];
  let createdOrUpdated: OfficeScheduleVersion;

  if (sameDateIdx >= 0) {
    const target = sorted[sameDateIdx];
    const nextVersion = sorted[sameDateIdx + 1];
    createdOrUpdated = {
      ...target,
      effectiveTo: nextVersion
        ? addDaysToDateKey(nextVersion.effectiveFrom, -1)
        : null,
      weekdayStart: draft.weekdayStart,
      weekdayEnd: draft.weekdayEnd,
      saturdayStart: draft.saturdayStart,
      saturdayEnd: draft.saturdayEnd,
      workingDays: normalizedDays,
      breakStart: FIXED_OFFICE_BREAK_START,
      breakEnd: FIXED_OFFICE_BREAK_END,
      timezone: 'Asia/Ho_Chi_Minh',
      updatedAt: nowIso,
    };
    sorted[sameDateIdx] = createdOrUpdated;
    upserted.push(createdOrUpdated);
  } else {
    const nextIdx = sorted.findIndex(
      (v) => v.effectiveFrom > draft.effectiveFrom,
    );
    const prevIdx = nextIdx === -1 ? sorted.length - 1 : nextIdx - 1;
    const nextVersion = nextIdx === -1 ? undefined : sorted[nextIdx];

    if (prevIdx >= 0) {
      const prev = sorted[prevIdx];
      const expectedPrevEnd = addDaysToDateKey(draft.effectiveFrom, -1);
      if (prev.effectiveTo !== expectedPrevEnd) {
        const updatedPrev: OfficeScheduleVersion = {
          ...prev,
          effectiveTo: expectedPrevEnd,
          updatedAt: nowIso,
        };
        sorted[prevIdx] = updatedPrev;
        upserted.push(updatedPrev);
      }
    }

    createdOrUpdated = {
      id: idFactory(),
      effectiveFrom: draft.effectiveFrom,
      effectiveTo: nextVersion
        ? addDaysToDateKey(nextVersion.effectiveFrom, -1)
        : null,
      weekdayStart: draft.weekdayStart,
      weekdayEnd: draft.weekdayEnd,
      saturdayStart: draft.saturdayStart,
      saturdayEnd: draft.saturdayEnd,
      workingDays: normalizedDays,
      breakStart: FIXED_OFFICE_BREAK_START,
      breakEnd: FIXED_OFFICE_BREAK_END,
      timezone: 'Asia/Ho_Chi_Minh',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    if (nextIdx === -1) {
      sorted.push(createdOrUpdated);
    } else {
      sorted.splice(nextIdx, 0, createdOrUpdated);
    }
    upserted.push(createdOrUpdated);
  }

  const validation = validateScheduleRanges(sorted);
  if (!validation.ok) {
    return validation;
  }

  return {
    ok: true,
    nextVersions: sorted,
    upserted,
    createdOrUpdated,
  };
}
