import { useEffect, useRef } from 'react';
import type {
  OfficeAttendanceRecord,
  OfficeScheduleVersion,
  ReminderPreferences,
} from '../db';
import {
  evaluateDueReminder,
  getBrowserNotificationState,
  loadShownReminderKeys,
  persistShownReminderKeys,
} from '../utils/reminders';

interface UseAttendanceRemindersInput {
  enabled: boolean;
  prefs: ReminderPreferences;
  officeSchedules: readonly OfficeScheduleVersion[];
  officeRecords: readonly OfficeAttendanceRecord[];
  checkInTitle: string;
  checkInBody: string;
  checkOutTitle: string;
  checkOutBody: string;
  onFallbackToast: (message: string) => void;
}

/**
 * Evaluates local Office attendance reminders while the app tab is open.
 * - Never auto-requests notification permission.
 * - Deduplicates per Vietnam business date + reminder kind so reminders fire at most once per day.
 * - Falls back gracefully to in-app toast when browser notifications are unsupported or denied.
 */
export function useAttendanceReminders({
  enabled,
  prefs,
  officeSchedules,
  officeRecords,
  checkInTitle,
  checkInBody,
  checkOutTitle,
  checkOutBody,
  onFallbackToast,
}: UseAttendanceRemindersInput): void {
  const shownKeysRef = useRef<Set<string> | null>(null);
  const latestRef = useRef({
    prefs,
    officeSchedules,
    officeRecords,
    checkInTitle,
    checkInBody,
    checkOutTitle,
    checkOutBody,
    onFallbackToast,
  });

  latestRef.current = {
    prefs,
    officeSchedules,
    officeRecords,
    checkInTitle,
    checkInBody,
    checkOutTitle,
    checkOutBody,
    onFallbackToast,
  };

  useEffect(() => {
    if (!enabled || (!prefs.checkInEnabled && !prefs.checkOutEnabled)) {
      return;
    }

    if (!shownKeysRef.current) {
      shownKeysRef.current = loadShownReminderKeys();
    }

    const check = () => {
      const ctx = latestRef.current;
      const shown = shownKeysRef.current ?? new Set<string>();
      const due = evaluateDueReminder({
        now: new Date(),
        prefs: ctx.prefs,
        officeSchedules: ctx.officeSchedules,
        officeRecords: ctx.officeRecords,
        shownKeys: shown,
      });

      if (!due) {
        return;
      }

      shown.add(due.dedupKey);
      shownKeysRef.current = shown;
      persistShownReminderKeys(shown);

      const title = due.kind === 'check_in' ? ctx.checkInTitle : ctx.checkOutTitle;
      const rawBody = due.kind === 'check_in' ? ctx.checkInBody : ctx.checkOutBody;
      const body = rawBody.replace('{time}', due.targetTime);

      const perm = getBrowserNotificationState();
      if (perm === 'granted') {
        try {
          new window.Notification(title, { body, tag: due.dedupKey });
          return;
        } catch {
          // Fall through to in-app toast if constructor throws (e.g. mobile WebView).
        }
      }

      ctx.onFallbackToast(`${title} — ${body}`);
    };

    check();
    const intervalId = window.setInterval(check, 30_000);
    return () => window.clearInterval(intervalId);
  }, [enabled, prefs.checkInEnabled, prefs.checkOutEnabled]);
}
