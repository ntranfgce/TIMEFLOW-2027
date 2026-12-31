import type {
  OfficeAttendanceRecord,
  OfficeScheduleVersion,
  ReminderPreferences,
} from '../db/types';
import {
  resolveScheduleForDate,
  resolveScheduleVersionForDate,
} from './scheduleResolver';
import { getVietnamDateTimeParts } from './vietnamTime';

export const DEFAULT_REMINDER_PREFERENCES: ReminderPreferences = {
  checkInEnabled: false,
  checkOutEnabled: false,
  checkInTime: '08:00',
  checkOutTime: '17:00',
  followOfficeSchedule: true,
};

export const REMINDER_DEDUP_STORAGE_KEY = 'timeflow_2027_reminder_dedup_v1';

const HHMM_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const REMINDER_WINDOW_MINUTES = 60;

export type NotificationPermissionState =
  | 'granted'
  | 'denied'
  | 'default'
  | 'unsupported';

export type DueReminderKind = 'check_in' | 'check_out';

export interface DueReminder {
  kind: DueReminderKind;
  dedupKey: string;
  dateKey: string;
  targetTime: string;
}

export interface EffectiveReminderTimes {
  isApplicableDay: boolean;
  checkInTime: string | null;
  checkOutTime: string | null;
  source: 'office_schedule' | 'custom';
}

export function normalizeReminderPreferences(
  raw?: Partial<ReminderPreferences> | null,
): ReminderPreferences {
  if (!raw) {
    return { ...DEFAULT_REMINDER_PREFERENCES };
  }
  return {
    checkInEnabled: Boolean(raw.checkInEnabled),
    checkOutEnabled: Boolean(raw.checkOutEnabled),
    checkInTime: HHMM_PATTERN.test(raw.checkInTime ?? '')
      ? (raw.checkInTime as string)
      : DEFAULT_REMINDER_PREFERENCES.checkInTime,
    checkOutTime: HHMM_PATTERN.test(raw.checkOutTime ?? '')
      ? (raw.checkOutTime as string)
      : DEFAULT_REMINDER_PREFERENCES.checkOutTime,
    followOfficeSchedule:
      typeof raw.followOfficeSchedule === 'boolean'
        ? raw.followOfficeSchedule
        : DEFAULT_REMINDER_PREFERENCES.followOfficeSchedule,
  };
}

function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/**
 * Resolves reminder times for a given Vietnam business date.
 * - When `followOfficeSchedule` is true, follows the effective-dated Office schedule
 *   and skips Sundays / non-working days automatically.
 * - Never forces Office reminders onto WFH.
 */
export function resolveEffectiveReminderTimes(
  prefs: ReminderPreferences,
  officeSchedules: readonly OfficeScheduleVersion[],
  dateKey: string,
  weekdayKey: 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun',
): EffectiveReminderTimes {
  if (!prefs.followOfficeSchedule) {
    return {
      isApplicableDay: true,
      checkInTime: prefs.checkInTime,
      checkOutTime: prefs.checkOutTime,
      source: 'custom',
    };
  }

  const version = resolveScheduleVersionForDate(officeSchedules, dateKey);
  const workingDays = version?.workingDays ?? [
    'mon',
    'tue',
    'wed',
    'thu',
    'fri',
    'sat',
  ];

  if (weekdayKey === 'sun' || !workingDays.includes(weekdayKey)) {
    return {
      isApplicableDay: false,
      checkInTime: null,
      checkOutTime: null,
      source: 'office_schedule',
    };
  }

  const schedule = resolveScheduleForDate(officeSchedules, dateKey);
  return {
    isApplicableDay: true,
    checkInTime:
      weekdayKey === 'sat' ? schedule.saturdayStart : schedule.weekdayStart,
    checkOutTime:
      weekdayKey === 'sat' ? schedule.saturdayEnd : schedule.weekdayEnd,
    source: 'office_schedule',
  };
}

export interface EvaluateReminderInput {
  now: Date | string | number;
  prefs: ReminderPreferences;
  officeSchedules: readonly OfficeScheduleVersion[];
  officeRecords: readonly OfficeAttendanceRecord[];
  shownKeys: ReadonlySet<string>;
}

/**
 * Evaluates whether an Office attendance reminder is currently due.
 * - Evaluates strictly in `Asia/Ho_Chi_Minh`.
 * - Deduplicates via `dateKey:kind` so reminders never fire repeatedly on rerenders/navigation.
 * - Never triggers Check Out reminder if no Office session is active today (never applies to WFH).
 */
export function evaluateDueReminder({
  now,
  prefs,
  officeSchedules,
  officeRecords,
  shownKeys,
}: EvaluateReminderInput): DueReminder | null {
  if (!prefs.checkInEnabled && !prefs.checkOutEnabled) {
    return null;
  }

  const parts = getVietnamDateTimeParts(now);
  const currentMinutes = parts.hour * 60 + parts.minute;
  const effective = resolveEffectiveReminderTimes(
    prefs,
    officeSchedules,
    parts.dateKey,
    parts.weekdayKey,
  );

  if (!effective.isApplicableDay) {
    return null;
  }

  const hasTodayOffice = officeRecords.some(
    (r) => r.businessDate === parts.dateKey,
  );
  const activeTodayOffice = officeRecords.find(
    (r) => r.businessDate === parts.dateKey && r.checkOutAt === null,
  );

  if (prefs.checkInEnabled && effective.checkInTime && !hasTodayOffice) {
    const targetMinutes = parseTimeToMinutes(effective.checkInTime);
    const dedupKey = `${parts.dateKey}:check_in`;
    if (
      !shownKeys.has(dedupKey) &&
      currentMinutes >= targetMinutes &&
      currentMinutes < targetMinutes + REMINDER_WINDOW_MINUTES
    ) {
      return {
        kind: 'check_in',
        dedupKey,
        dateKey: parts.dateKey,
        targetTime: effective.checkInTime,
      };
    }
  }

  if (prefs.checkOutEnabled && effective.checkOutTime && activeTodayOffice) {
    const targetMinutes = parseTimeToMinutes(effective.checkOutTime);
    const dedupKey = `${parts.dateKey}:check_out`;
    if (
      !shownKeys.has(dedupKey) &&
      currentMinutes >= targetMinutes &&
      currentMinutes < targetMinutes + REMINDER_WINDOW_MINUTES
    ) {
      return {
        kind: 'check_out',
        dedupKey,
        dateKey: parts.dateKey,
        targetTime: effective.checkOutTime,
      };
    }
  }

  return null;
}

export function getBrowserNotificationState(): NotificationPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  const cap = (window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean };
  }).Capacitor;
  if (cap?.isNativePlatform?.()) {
    return 'unsupported';
  }
  const perm = window.Notification.permission;
  if (perm === 'granted' || perm === 'denied' || perm === 'default') {
    return perm;
  }
  return 'unsupported';
}

export function loadShownReminderKeys(storage?: Pick<Storage, 'getItem'>): Set<string> {
  try {
    const store =
      storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!store) {
      return new Set();
    }
    const raw = store.getItem(REMINDER_DEDUP_STORAGE_KEY);
    if (!raw) {
      return new Set();
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((item): item is string => typeof item === 'string'));
    }
    return new Set();
  } catch {
    return new Set();
  }
}

export function persistShownReminderKeys(
  keys: ReadonlySet<string>,
  storage?: Pick<Storage, 'setItem'>,
): void {
  try {
    const store =
      storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!store) {
      return;
    }
    // Keep only the latest 30 dedup entries to avoid unbounded localStorage growth.
    const trimmed = [...keys].slice(-30);
    store.setItem(REMINDER_DEDUP_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore quota or private-browsing storage errors.
  }
}
