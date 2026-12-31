export type PageId = 'dashboard' | 'attendance' | 'calendar' | 'settings';

export type AttendanceTabId = 'office' | 'wfh';

export type AppearanceMode = 'light' | 'dark' | 'system';

export type WeekdayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export interface WorkingHoursPreference {
  startTime: string;
  endTime: string;
  breakMinutes: number;
}

export interface OfficeScheduleConfig {
  /** Mon-Fri schedule (HH:mm in Asia/Ho_Chi_Minh). */
  weekdayStart: string;
  weekdayEnd: string;
  /** Fixed daily Office break (HH:mm in Asia/Ho_Chi_Minh), excluded every day. */
  breakStart: string;
  breakEnd: string;
  /** Saturday schedule (HH:mm in Asia/Ho_Chi_Minh). After breakEnd is OT. */
  saturdayStart: string;
  saturdayEnd: string;
}

export const FIXED_OFFICE_BREAK_START = '12:00';
export const FIXED_OFFICE_BREAK_END = '13:00';

export const DEFAULT_WORKING_DAYS: WeekdayKey[] = [
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
];

export const DEFAULT_OFFICE_SCHEDULE: OfficeScheduleConfig = {
  weekdayStart: '08:00',
  weekdayEnd: '17:00',
  breakStart: FIXED_OFFICE_BREAK_START,
  breakEnd: FIXED_OFFICE_BREAK_END,
  saturdayStart: '08:00',
  saturdayEnd: '12:00',
};
