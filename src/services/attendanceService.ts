import {
  requireDatabase,
  STORE_NAMES,
  type AppSettingsRecord,
  type AttendanceAdjustmentRecord,
  type CorrectionAuditEntry,
  type DayMarkerRecord,
  type OfficeAttendanceRecord,
  type OfficeScheduleVersion,
  type WfhAttendanceRecord,
} from '../db';
import { calculateOfficeRecord } from '../utils/attendanceCalc';
import {
  planScheduleChange,
  resolveScheduleForDate,
  sortSchedulesByEffectiveDate,
  type ScheduleDraftInput,
} from '../utils/scheduleResolver';
import { getVietnamDateKey } from '../utils/vietnamTime';

export type AttendanceServiceErrorCode =
  | 'DB_ERROR'
  | 'DUPLICATE_ACTIVE_SESSION'
  | 'EXISTING_DAILY_SESSION'
  | 'RECORD_NOT_FOUND'
  | 'ALREADY_CHECKED_OUT'
  | 'INVALID_TIME_RANGE'
  | 'INVALID_ADJUSTMENT'
  | 'INVALID_SCHEDULE';

export interface AttendanceServiceError {
  code: AttendanceServiceErrorCode;
  message: string;
  cause?: unknown;
}

export type ServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: AttendanceServiceError };

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function getAllFromStore<T>(
  db: IDBDatabase,
  storeName: string,
): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve((req.result as T[]) ?? []);
    req.onerror = () => reject(req.error ?? new Error(`Failed reading ${storeName}`));
  });
}

function getByKey<T>(
  db: IDBDatabase,
  storeName: string,
  key: IDBValidKey,
): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error ?? new Error(`Failed reading key from ${storeName}`));
  });
}

function putInStore<T>(
  db: IDBDatabase,
  storeName: string,
  value: T,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error(`Failed writing ${storeName}`));
    tx.onabort = () => reject(tx.error ?? new Error(`Aborted writing ${storeName}`));
  });
}

function deleteFromStore(
  db: IDBDatabase,
  storeName: string,
  key: IDBValidKey,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error(`Failed deleting from ${storeName}`));
    tx.onabort = () => reject(tx.error ?? new Error(`Aborted deleting from ${storeName}`));
  });
}

function fail(
  code: AttendanceServiceErrorCode,
  message: string,
  cause?: unknown,
): ServiceResult<never> {
  return {
    ok: false,
    error: cause === undefined ? { code, message } : { code, message, cause },
  };
}

export interface WorkspaceDataSnapshot {
  officeRecords: OfficeAttendanceRecord[];
  wfhRecords: WfhAttendanceRecord[];
  adjustments: AttendanceAdjustmentRecord[];
  dayMarkers: DayMarkerRecord[];
  officeSchedules: OfficeScheduleVersion[];
  settings: AppSettingsRecord | null;
}

export async function loadWorkspaceData(): Promise<
  ServiceResult<WorkspaceDataSnapshot>
> {
  const dbRes = await requireDatabase();
  if (!dbRes.ok) {
    return fail('DB_ERROR', dbRes.error.message, dbRes.error);
  }

  try {
    const [
      officeRecords,
      wfhRecords,
      adjustments,
      dayMarkers,
      officeSchedules,
      settings,
    ] = await Promise.all([
      getAllFromStore<OfficeAttendanceRecord>(
        dbRes.db,
        STORE_NAMES.officeRecords,
      ),
      getAllFromStore<WfhAttendanceRecord>(dbRes.db, STORE_NAMES.wfhRecords),
      getAllFromStore<AttendanceAdjustmentRecord>(
        dbRes.db,
        STORE_NAMES.attendanceAdjustments,
      ),
      getAllFromStore<DayMarkerRecord>(dbRes.db, STORE_NAMES.dayMarkers),
      getAllFromStore<OfficeScheduleVersion>(
        dbRes.db,
        STORE_NAMES.officeSchedules,
      ),
      getByKey<AppSettingsRecord>(
        dbRes.db,
        STORE_NAMES.appSettings,
        'default',
      ),
    ]);

    officeRecords.sort((a, b) => b.checkInAt.localeCompare(a.checkInAt));
    wfhRecords.sort((a, b) => b.checkInAt.localeCompare(a.checkInAt));
    adjustments.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    return {
      ok: true,
      data: {
        officeRecords,
        wfhRecords,
        adjustments,
        dayMarkers,
        officeSchedules: sortSchedulesByEffectiveDate(officeSchedules),
        settings: settings ?? null,
      },
    };
  } catch (err) {
    return fail('DB_ERROR', 'Failed to load attendance data.', err);
  }
}

function putManyInStore<T>(
  db: IDBDatabase,
  storeName: string,
  values: readonly T[],
): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    for (const value of values) {
      store.put(value);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error(`Failed writing ${storeName}`));
    tx.onabort = () => reject(tx.error ?? new Error(`Aborted writing ${storeName}`));
  });
}

export async function saveOfficeScheduleVersion(
  draft: ScheduleDraftInput,
  todayKey = getVietnamDateKey(new Date()),
): Promise<ServiceResult<OfficeScheduleVersion>> {
  const dbRes = await requireDatabase();
  if (!dbRes.ok) {
    return fail('DB_ERROR', dbRes.error.message, dbRes.error);
  }

  try {
    const existing = await getAllFromStore<OfficeScheduleVersion>(
      dbRes.db,
      STORE_NAMES.officeSchedules,
    );

    const plan = planScheduleChange(existing, draft, todayKey);
    if (!plan.ok) {
      return fail('INVALID_SCHEDULE', plan.message);
    }

    await putManyInStore(
      dbRes.db,
      STORE_NAMES.officeSchedules,
      plan.upserted,
    );
    return { ok: true, data: plan.createdOrUpdated };
  } catch (err) {
    return fail('DB_ERROR', 'Failed to save Office schedule version.', err);
  }
}

export async function officeCheckIn(
  checkInUtcIso: string,
  note = '',
): Promise<ServiceResult<OfficeAttendanceRecord>> {
  const dbRes = await requireDatabase();
  if (!dbRes.ok) {
    return fail('DB_ERROR', dbRes.error.message, dbRes.error);
  }

  try {
    const all = await getAllFromStore<OfficeAttendanceRecord>(
      dbRes.db,
      STORE_NAMES.officeRecords,
    );

    const active = all.find((r) => r.checkOutAt === null);
    if (active) {
      return fail(
        'DUPLICATE_ACTIVE_SESSION',
        `An active Office session already exists (${active.businessDate}).`,
      );
    }

    const businessDate = getVietnamDateKey(checkInUtcIso);
    const sameDay = all.find((r) => r.businessDate === businessDate);
    if (sameDay) {
      return fail(
        'EXISTING_DAILY_SESSION',
        `An Office session already exists for ${businessDate}.`,
      );
    }

    const now = new Date().toISOString();
    const record: OfficeAttendanceRecord = {
      id: makeId('off'),
      recordType: 'office',
      businessDate,
      checkInAt: checkInUtcIso,
      checkOutAt: null,
      status: 'working',
      note: note.trim(),
      createdAt: now,
      updatedAt: now,
      correctionHistory: [],
    };

    await putInStore(dbRes.db, STORE_NAMES.officeRecords, record);
    return { ok: true, data: record };
  } catch (err) {
    return fail('DB_ERROR', 'Failed to save Office Check In.', err);
  }
}

export async function officeCheckOut(
  recordId: string,
  checkOutUtcIso: string,
  note?: string,
): Promise<ServiceResult<OfficeAttendanceRecord>> {
  const dbRes = await requireDatabase();
  if (!dbRes.ok) {
    return fail('DB_ERROR', dbRes.error.message, dbRes.error);
  }

  try {
    const existing = await getByKey<OfficeAttendanceRecord>(
      dbRes.db,
      STORE_NAMES.officeRecords,
      recordId,
    );
    if (!existing) {
      return fail('RECORD_NOT_FOUND', 'Office record not found.');
    }
    if (existing.checkOutAt !== null) {
      return fail('ALREADY_CHECKED_OUT', 'This Office session is already completed.');
    }
    if (Date.parse(checkOutUtcIso) <= Date.parse(existing.checkInAt)) {
      return fail(
        'INVALID_TIME_RANGE',
        'Check Out time must be later than Check In time.',
      );
    }

    const updated: OfficeAttendanceRecord = {
      ...existing,
      checkOutAt: checkOutUtcIso,
      status: 'completed',
      note: note !== undefined ? note.trim() : existing.note,
      updatedAt: new Date().toISOString(),
    };

    await putInStore(dbRes.db, STORE_NAMES.officeRecords, updated);
    return { ok: true, data: updated };
  } catch (err) {
    return fail('DB_ERROR', 'Failed to save Office Check Out.', err);
  }
}

export async function wfhCheckIn(
  checkInUtcIso: string,
  note = '',
): Promise<ServiceResult<WfhAttendanceRecord>> {
  const dbRes = await requireDatabase();
  if (!dbRes.ok) {
    return fail('DB_ERROR', dbRes.error.message, dbRes.error);
  }

  try {
    const all = await getAllFromStore<WfhAttendanceRecord>(
      dbRes.db,
      STORE_NAMES.wfhRecords,
    );

    const active = all.find((r) => r.checkOutAt === null);
    if (active) {
      return fail(
        'DUPLICATE_ACTIVE_SESSION',
        `An active WFH session already exists (${active.businessDate}).`,
      );
    }

    const now = new Date().toISOString();
    const record: WfhAttendanceRecord = {
      id: makeId('wfh'),
      recordType: 'wfh',
      businessDate: getVietnamDateKey(checkInUtcIso),
      checkInAt: checkInUtcIso,
      checkOutAt: null,
      status: 'working',
      note: note.trim(),
      createdAt: now,
      updatedAt: now,
      correctionHistory: [],
    };

    await putInStore(dbRes.db, STORE_NAMES.wfhRecords, record);
    return { ok: true, data: record };
  } catch (err) {
    return fail('DB_ERROR', 'Failed to save WFH Check In.', err);
  }
}

export async function wfhCheckOut(
  recordId: string,
  checkOutUtcIso: string,
  note?: string,
): Promise<ServiceResult<WfhAttendanceRecord>> {
  const dbRes = await requireDatabase();
  if (!dbRes.ok) {
    return fail('DB_ERROR', dbRes.error.message, dbRes.error);
  }

  try {
    const existing = await getByKey<WfhAttendanceRecord>(
      dbRes.db,
      STORE_NAMES.wfhRecords,
      recordId,
    );
    if (!existing) {
      return fail('RECORD_NOT_FOUND', 'WFH record not found.');
    }
    if (existing.checkOutAt !== null) {
      return fail('ALREADY_CHECKED_OUT', 'This WFH session is already completed.');
    }
    if (Date.parse(checkOutUtcIso) <= Date.parse(existing.checkInAt)) {
      return fail(
        'INVALID_TIME_RANGE',
        'Check Out time must be later than Check In time.',
      );
    }

    const updated: WfhAttendanceRecord = {
      ...existing,
      checkOutAt: checkOutUtcIso,
      status: 'completed',
      note: note !== undefined ? note.trim() : existing.note,
      updatedAt: new Date().toISOString(),
    };

    await putInStore(dbRes.db, STORE_NAMES.wfhRecords, updated);
    return { ok: true, data: updated };
  } catch (err) {
    return fail('DB_ERROR', 'Failed to save WFH Check Out.', err);
  }
}

export interface RecordCorrectionInput {
  checkInAt: string;
  checkOutAt: string | null;
  note: string;
  reason: string;
}

export async function correctOfficeRecord(
  recordId: string,
  input: RecordCorrectionInput,
): Promise<ServiceResult<OfficeAttendanceRecord>> {
  const dbRes = await requireDatabase();
  if (!dbRes.ok) {
    return fail('DB_ERROR', dbRes.error.message, dbRes.error);
  }

  if (
    input.checkOutAt !== null &&
    Date.parse(input.checkOutAt) <= Date.parse(input.checkInAt)
  ) {
    return fail(
      'INVALID_TIME_RANGE',
      'Corrected Check Out must be later than Check In.',
    );
  }

  try {
    const outcome = await new Promise<ServiceResult<OfficeAttendanceRecord>>(
      (resolve, reject) => {
        const tx = dbRes.db.transaction(STORE_NAMES.officeRecords, 'readwrite');
        const store = tx.objectStore(STORE_NAMES.officeRecords);
        let result: ServiceResult<OfficeAttendanceRecord> | null = null;

        const getReq = store.get(recordId);
        getReq.onerror = () =>
          reject(getReq.error ?? new Error('Failed reading Office record.'));
        getReq.onsuccess = () => {
          const existing = getReq.result as OfficeAttendanceRecord | undefined;
          if (!existing) {
            result = fail('RECORD_NOT_FOUND', 'Office record not found.');
            return;
          }

          const newBusinessDate = getVietnamDateKey(input.checkInAt);

          const applyUpdate = () => {
            const now = new Date().toISOString();
            const auditEntry: CorrectionAuditEntry = {
              id: makeId('cor'),
              correctedAt: now,
              originalCheckInAt: existing.checkInAt,
              originalCheckOutAt: existing.checkOutAt,
              correctedCheckInAt: input.checkInAt,
              correctedCheckOutAt: input.checkOutAt,
              originalNote: existing.note,
              correctedNote: input.note.trim(),
              reason: input.reason.trim(),
            };

            const updated: OfficeAttendanceRecord = {
              ...existing,
              businessDate: newBusinessDate,
              checkInAt: input.checkInAt,
              checkOutAt: input.checkOutAt,
              status: input.checkOutAt ? 'completed' : 'incomplete',
              note: input.note.trim(),
              updatedAt: now,
              correctionHistory: [...existing.correctionHistory, auditEntry],
            };

            store.put(updated);
            result = { ok: true, data: updated };
          };

          if (newBusinessDate !== existing.businessDate) {
            const byDateIdx = store.index('by_date');
            const collisionReq = byDateIdx.get(newBusinessDate);
            collisionReq.onerror = () =>
              reject(
                collisionReq.error ??
                  new Error('Failed checking Office daily uniqueness.'),
              );
            collisionReq.onsuccess = () => {
              const conflict = collisionReq.result as
                | OfficeAttendanceRecord
                | undefined;
              if (conflict && conflict.id !== existing.id) {
                result = fail(
                  'EXISTING_DAILY_SESSION',
                  `An Office session already exists for ${newBusinessDate}.`,
                );
                return;
              }
              applyUpdate();
            };
          } else {
            applyUpdate();
          }
        };

        tx.oncomplete = () =>
          resolve(result ?? fail('DB_ERROR', 'Failed to apply Office record correction.'));
        tx.onerror = () =>
          reject(tx.error ?? new Error('Failed to apply Office record correction.'));
        tx.onabort = () =>
          reject(tx.error ?? new Error('Aborted Office record correction.'));
      },
    );

    return outcome;
  } catch (err) {
    return fail('DB_ERROR', 'Failed to apply Office record correction.', err);
  }
}

export async function correctWfhRecord(
  recordId: string,
  input: RecordCorrectionInput,
): Promise<ServiceResult<WfhAttendanceRecord>> {
  const dbRes = await requireDatabase();
  if (!dbRes.ok) {
    return fail('DB_ERROR', dbRes.error.message, dbRes.error);
  }

  if (
    input.checkOutAt !== null &&
    Date.parse(input.checkOutAt) <= Date.parse(input.checkInAt)
  ) {
    return fail(
      'INVALID_TIME_RANGE',
      'Corrected Check Out must be later than Check In.',
    );
  }

  try {
    const existing = await getByKey<WfhAttendanceRecord>(
      dbRes.db,
      STORE_NAMES.wfhRecords,
      recordId,
    );
    if (!existing) {
      return fail('RECORD_NOT_FOUND', 'WFH record not found.');
    }

    const now = new Date().toISOString();
    const auditEntry: CorrectionAuditEntry = {
      id: makeId('cor'),
      correctedAt: now,
      originalCheckInAt: existing.checkInAt,
      originalCheckOutAt: existing.checkOutAt,
      correctedCheckInAt: input.checkInAt,
      correctedCheckOutAt: input.checkOutAt,
      originalNote: existing.note,
      correctedNote: input.note.trim(),
      reason: input.reason.trim(),
    };

    const newBusinessDate = getVietnamDateKey(input.checkInAt);

    const updated: WfhAttendanceRecord = {
      ...existing,
      businessDate: newBusinessDate,
      checkInAt: input.checkInAt,
      checkOutAt: input.checkOutAt,
      status: input.checkOutAt ? 'completed' : 'incomplete',
      note: input.note.trim(),
      updatedAt: now,
      correctionHistory: [...existing.correctionHistory, auditEntry],
    };

    await putInStore(dbRes.db, STORE_NAMES.wfhRecords, updated);
    return { ok: true, data: updated };
  } catch (err) {
    return fail('DB_ERROR', 'Failed to apply WFH record correction.', err);
  }
}

export async function addManualOtAdjustment(
  officeRecordId: string,
  offsetMinutes: number,
  reason: string,
): Promise<ServiceResult<AttendanceAdjustmentRecord>> {
  const dbRes = await requireDatabase();
  if (!dbRes.ok) {
    return fail('DB_ERROR', dbRes.error.message, dbRes.error);
  }

  const roundedMinutes = Math.round(offsetMinutes);
  if (roundedMinutes <= 0) {
    return fail(
      'INVALID_ADJUSTMENT',
      'Adjustment minutes must be greater than zero.',
    );
  }

  try {
    const existing = await getByKey<OfficeAttendanceRecord>(
      dbRes.db,
      STORE_NAMES.officeRecords,
      officeRecordId,
    );
    if (!existing) {
      return fail('RECORD_NOT_FOUND', 'Office record not found.');
    }

    const [allAdjustments, schedules] = await Promise.all([
      getAllFromStore<AttendanceAdjustmentRecord>(
        dbRes.db,
        STORE_NAMES.attendanceAdjustments,
      ),
      getAllFromStore<OfficeScheduleVersion>(
        dbRes.db,
        STORE_NAMES.officeSchedules,
      ),
    ]);

    const recordAdjustments = allAdjustments.filter(
      (a) => a.officeRecordId === officeRecordId,
    );
    const resolvedSchedule = resolveScheduleForDate(
      schedules,
      existing.businessDate,
    );

    const calc = calculateOfficeRecord(
      existing,
      resolvedSchedule,
      recordAdjustments,
    );
    if (!calc.isComplete) {
      return fail(
        'INVALID_ADJUSTMENT',
        'Cannot adjust OT on an incomplete session.',
      );
    }

    if (
      calc.adjustmentExceedsOt ||
      calc.adjustmentExceedsMissing ||
      roundedMinutes > calc.adjustedOtMinutes ||
      roundedMinutes > calc.remainingMissingMinutes
    ) {
      return fail(
        'INVALID_ADJUSTMENT',
        'Adjustment exceeds available OT or remaining missing standard time.',
      );
    }

    const record: AttendanceAdjustmentRecord = {
      id: makeId('adj'),
      officeRecordId,
      businessDate: existing.businessDate,
      offsetMinutes: roundedMinutes,
      originalOtSnapshotMinutes: calc.originalOtMinutes,
      reason: reason.trim(),
      createdAt: new Date().toISOString(),
    };

    await putInStore(dbRes.db, STORE_NAMES.attendanceAdjustments, record);
    return { ok: true, data: record };
  } catch (err) {
    return fail('DB_ERROR', 'Failed to save manual OT adjustment.', err);
  }
}

export async function removeManualOtAdjustment(
  adjustmentId: string,
): Promise<ServiceResult<string>> {
  const dbRes = await requireDatabase();
  if (!dbRes.ok) {
    return fail('DB_ERROR', dbRes.error.message, dbRes.error);
  }

  try {
    await deleteFromStore(
      dbRes.db,
      STORE_NAMES.attendanceAdjustments,
      adjustmentId,
    );
    return { ok: true, data: adjustmentId };
  } catch (err) {
    return fail('DB_ERROR', 'Failed to remove manual OT adjustment.', err);
  }
}

export async function saveDayMarker(
  marker: Omit<DayMarkerRecord, 'updatedAt'>,
): Promise<ServiceResult<DayMarkerRecord>> {
  const dbRes = await requireDatabase();
  if (!dbRes.ok) {
    return fail('DB_ERROR', dbRes.error.message, dbRes.error);
  }

  try {
    const record: DayMarkerRecord = {
      ...marker,
      label: marker.label.trim(),
      updatedAt: new Date().toISOString(),
    };
    await putInStore(dbRes.db, STORE_NAMES.dayMarkers, record);
    return { ok: true, data: record };
  } catch (err) {
    return fail('DB_ERROR', 'Failed to save day marker.', err);
  }
}

export async function deleteDayMarker(
  dateKey: string,
): Promise<ServiceResult<string>> {
  const dbRes = await requireDatabase();
  if (!dbRes.ok) {
    return fail('DB_ERROR', dbRes.error.message, dbRes.error);
  }

  try {
    await deleteFromStore(dbRes.db, STORE_NAMES.dayMarkers, dateKey);
    return { ok: true, data: dateKey };
  } catch (err) {
    return fail('DB_ERROR', 'Failed to delete day marker.', err);
  }
}

export async function saveAppSettings(
  record: Omit<AppSettingsRecord, 'id' | 'updatedAt' | 'officeSchedule'>,
): Promise<ServiceResult<AppSettingsRecord>> {
  const dbRes = await requireDatabase();
  if (!dbRes.ok) {
    return fail('DB_ERROR', dbRes.error.message, dbRes.error);
  }

  try {
    const existing = await getByKey<AppSettingsRecord>(
      dbRes.db,
      STORE_NAMES.appSettings,
      'default',
    );
    // Preserve legacy app_settings.officeSchedule untouched for compatibility.
    const saved: AppSettingsRecord = {
      ...record,
      ...(existing?.officeSchedule
        ? { officeSchedule: existing.officeSchedule }
        : {}),
      id: 'default',
      updatedAt: new Date().toISOString(),
    };
    await putInStore(dbRes.db, STORE_NAMES.appSettings, saved);
    return { ok: true, data: saved };
  } catch (err) {
    return fail('DB_ERROR', 'Failed to save application settings.', err);
  }
}
