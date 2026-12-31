import type {
  AppearanceMode,
  OfficeScheduleConfig,
  WeekdayKey,
  WorkingHoursPreference,
} from '../types/navigation';
import type { Language } from '../i18n/types';

export type AttendanceStatus =
  | 'present'
  | 'late'
  | 'absent'
  | 'leave'
  | 'day_off';

export type SessionRecordStatus = 'working' | 'completed' | 'incomplete';

export type RecordType = 'office' | 'wfh';

export interface AttendanceBreakSegment {
  id: string;
  startedAt: string;
  endedAt: string | null;
}

/** Legacy M1 record shape preserved untouched in `attendance_records`. */
export interface AttendanceRecord {
  id: string;
  date: string;
  status: AttendanceStatus;
  checkInAt: string | null;
  checkOutAt: string | null;
  breaks: AttendanceBreakSegment[];
  totalWorkedMinutes: number;
  note: string;
  createdAt: string;
  updatedAt: string;
}

export interface CorrectionAuditEntry {
  id: string;
  correctedAt: string; // UTC ISO
  originalCheckInAt: string;
  originalCheckOutAt: string | null;
  correctedCheckInAt: string;
  correctedCheckOutAt: string | null;
  originalNote: string;
  correctedNote: string;
  reason: string;
}

export type SessionOrigin = 'live' | 'manual_addition';

export interface ReminderPreferences {
  checkInEnabled: boolean;
  checkOutEnabled: boolean;
  checkInTime: string; // HH:mm
  checkOutTime: string; // HH:mm
  followOfficeSchedule: boolean;
}

export interface OfficeAttendanceRecord {
  id: string;
  recordType: 'office';
  /** Vietnam business date (YYYY-MM-DD in Asia/Ho_Chi_Minh). */
  businessDate: string;
  /** Exact UTC ISO Check In timestamp. */
  checkInAt: string;
  /** Exact UTC ISO Check Out timestamp, or null while active/incomplete. */
  checkOutAt: string | null;
  status: SessionRecordStatus;
  note: string;
  /** Optional M5 origin marker; undefined on legacy records means original live check-in. */
  origin?: SessionOrigin;
  createdAt: string;
  updatedAt: string;
  correctionHistory: CorrectionAuditEntry[];
}

export interface WfhAttendanceRecord {
  id: string;
  recordType: 'wfh';
  /** Vietnam business date (YYYY-MM-DD in Asia/Ho_Chi_Minh). */
  businessDate: string;
  /** Exact UTC ISO Check In timestamp. */
  checkInAt: string;
  /** Exact UTC ISO Check Out timestamp, or null while active/incomplete. */
  checkOutAt: string | null;
  status: SessionRecordStatus;
  note: string;
  /** Optional M5 origin marker; undefined on legacy records means original live check-in. */
  origin?: SessionOrigin;
  createdAt: string;
  updatedAt: string;
  correctionHistory: CorrectionAuditEntry[];
}

export interface AttendanceAdjustmentRecord {
  id: string;
  officeRecordId: string;
  /** Vietnam business date of the adjusted Office record. */
  businessDate: string;
  /** Explicit minutes offset from OT toward missing standard time (>0). */
  offsetMinutes: number;
  /** Snapshot of original OT at the moment adjustment was created (for audit visibility). */
  originalOtSnapshotMinutes: number;
  reason: string;
  createdAt: string; // UTC ISO
}

export type DayMarkerKind = 'holiday' | 'leave';

export interface DayMarkerRecord {
  /** Vietnam business date (YYYY-MM-DD). */
  date: string;
  kind: DayMarkerKind;
  label: string;
  updatedAt: string;
}

export interface OfficeScheduleVersion {
  id: string;
  /** Vietnam business date (YYYY-MM-DD in Asia/Ho_Chi_Minh), inclusive. */
  effectiveFrom: string;
  /** Inclusive end date (YYYY-MM-DD), or null when open-ended. */
  effectiveTo: string | null;
  weekdayStart: string;
  weekdayEnd: string;
  saturdayStart: string;
  saturdayEnd: string;
  workingDays: WeekdayKey[];
  breakStart: string;
  breakEnd: string;
  timezone: 'Asia/Ho_Chi_Minh';
  createdAt: string;
  updatedAt: string;
}

export interface AppSettingsRecord {
  id: 'default';
  displayName: string;
  language: Language;
  appearance: AppearanceMode;
  workingHours: WorkingHoursPreference;
  workingDays: WeekdayKey[];
  /** Legacy M2 field retained read-only for compatibility after v3 migration. */
  officeSchedule?: OfficeScheduleConfig;
  /** Optional M5 local attendance reminder preferences. */
  reminders?: ReminderPreferences;
  updatedAt: string;
}

export interface SchemaMetaRecord {
  key: string;
  schemaVersion: number;
  migratedFromVersion?: number;
  initializedAt: string;
  lastOpenedAt: string;
}

export type DatabaseErrorCode =
  | 'UNSUPPORTED'
  | 'OPEN_BLOCKED'
  | 'OPEN_FAILED'
  | 'UPGRADE_FAILED'
  | 'TRANSACTION_FAILED';

export interface DatabaseError {
  code: DatabaseErrorCode;
  message: string;
  cause?: unknown;
}

export interface DatabaseReadyState {
  dbName: string;
  schemaVersion: number;
  stores: readonly string[];
  initializedAt: string;
  migratedFromVersion?: number;
}

export type DatabaseInitResult =
  | { ok: true; state: DatabaseReadyState }
  | { ok: false; error: DatabaseError };
