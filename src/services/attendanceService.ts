import {
  requireDatabase,
  STORE_NAMES,
  type AppSettingsRecord,
  type AttendanceAdjustmentRecord,
  type CorrectionAuditEntry,
  type DayMarkerRecord,
  type OfficeAttendanceRecord,
  type OfficeScheduleVersion,
  type ReminderPreferences,
  type WfhAttendanceRecord,
} from '../db';
import {
  DEFAULT_OFFICE_SCHEDULE,
  DEFAULT_WORKING_DAYS,
} from '../types/navigation';
import { calculateOfficeRecord } from '../utils/attendanceCalc';
import { DEFAULT_REMINDER_PREFERENCES } from '../utils/reminders';
import {
  planScheduleChange,
  resolveScheduleForDate,
  sortSchedulesByEffectiveDate,
  type ScheduleDraftInput,
} from '../utils/scheduleResolver';
import { findSessionOverlapsForCandidate } from '../utils/sessionValidation';
import { getVietnamDateKey } from '../utils/vietnamTime';

export type AttendanceServiceErrorCode =
  | 'DB_ERROR'
  | 'DUPLICATE_ACTIVE_SESSION'
  | 'EXISTING_DAILY_SESSION'
  | 'DUPLICATE_SESSION_ID'
  | 'SESSION_OVERLAP'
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

function readBothAttendanceStoresInTx(
  tx: IDBTransaction,
  onLoaded: (
    officeRecords: OfficeAttendanceRecord[],
    wfhRecords: WfhAttendanceRecord[],
  ) => void,
  onError: (err: unknown) => void,
): void {
  let officeDone = false;
  let wfhDone = false;
  let officeList: OfficeAttendanceRecord[] = [];
  let wfhList: WfhAttendanceRecord[] = [];

  const maybeFinish = () => {
    if (officeDone && wfhDone) {
      onLoaded(officeList, wfhList);
    }
  };

  const officeReq = tx.objectStore(STORE_NAMES.officeRecords).getAll();
  officeReq.onerror = () =>
    onError(officeReq.error ?? new Error('Failed reading Office records.'));
  officeReq.onsuccess = () => {
    officeList = (officeReq.result as OfficeAttendanceRecord[] | undefined) ?? [];
    officeDone = true;
    maybeFinish();
  };

  const wfhReq = tx.objectStore(STORE_NAMES.wfhRecords).getAll();
  wfhReq.onerror = () =>
    onError(wfhReq.error ?? new Error('Failed reading WFH records.'));
  wfhReq.onsuccess = () => {
    wfhList = (wfhReq.result as WfhAttendanceRecord[] | undefined) ?? [];
    wfhDone = true;
    maybeFinish();
  };
}

export async function officeCheckIn(
  checkInUtcIso: string,
  note = '',
): Promise<ServiceResult<OfficeAttendanceRecord>> {
  const dbRes = await requireDatabase();
  if (!dbRes.ok) {
    return fail('DB_ERROR', dbRes.error.message, dbRes.error);
  }

  const checkInMs = Date.parse(checkInUtcIso);
  if (Number.isNaN(checkInMs)) {
    return fail('INVALID_TIME_RANGE', 'Invalid Check In timestamp.');
  }

  try {
    return await new Promise<ServiceResult<OfficeAttendanceRecord>>(
      (resolve, reject) => {
        const tx = dbRes.db.transaction(
          [STORE_NAMES.officeRecords, STORE_NAMES.wfhRecords],
          'readwrite',
        );
        let result: ServiceResult<OfficeAttendanceRecord> | null = null;

        readBothAttendanceStoresInTx(
          tx,
          (officeAll, wfhAll) => {
            const active = officeAll.find((r) => r.checkOutAt === null);
            if (active) {
              result = fail(
                'DUPLICATE_ACTIVE_SESSION',
                `An active Office session already exists (${active.businessDate}).`,
              );
              return;
            }

            const overlaps = findSessionOverlapsForCandidate(
              { recordType: 'office', checkInAt: checkInUtcIso, checkOutAt: null },
              officeAll,
              wfhAll,
              { referenceNowMs: checkInMs },
            );
            if (overlaps.length > 0) {
              result = fail(
                'SESSION_OVERLAP',
                `Check In overlaps an existing ${overlaps[0].conflictingRecordType} session (${overlaps[0].conflictingBusinessDate}).`,
              );
              return;
            }

            const now = new Date().toISOString();
            const record: OfficeAttendanceRecord = {
              id: makeId('off'),
              recordType: 'office',
              businessDate: getVietnamDateKey(checkInUtcIso),
              checkInAt: checkInUtcIso,
              checkOutAt: null,
              status: 'working',
              note: note.trim(),
              origin: 'live',
              createdAt: now,
              updatedAt: now,
              correctionHistory: [],
            };

            tx.objectStore(STORE_NAMES.officeRecords).put(record);
            result = { ok: true, data: record };
          },
          reject,
        );

        tx.oncomplete = () =>
          resolve(result ?? fail('DB_ERROR', 'Failed to save Office Check In.'));
        tx.onerror = () =>
          reject(tx.error ?? new Error('Failed to save Office Check In.'));
        tx.onabort = () =>
          reject(tx.error ?? new Error('Aborted Office Check In.'));
      },
    );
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

  const checkOutMs = Date.parse(checkOutUtcIso);
  if (Number.isNaN(checkOutMs)) {
    return fail('INVALID_TIME_RANGE', 'Invalid Check Out timestamp.');
  }

  try {
    return await new Promise<ServiceResult<OfficeAttendanceRecord>>(
      (resolve, reject) => {
        const tx = dbRes.db.transaction(
          [STORE_NAMES.officeRecords, STORE_NAMES.wfhRecords],
          'readwrite',
        );
        let result: ServiceResult<OfficeAttendanceRecord> | null = null;

        readBothAttendanceStoresInTx(
          tx,
          (officeAll, wfhAll) => {
            const existing = officeAll.find((r) => r.id === recordId);
            if (!existing) {
              result = fail('RECORD_NOT_FOUND', 'Office record not found.');
              return;
            }
            if (existing.checkOutAt !== null) {
              result = fail(
                'ALREADY_CHECKED_OUT',
                'This Office session is already completed.',
              );
              return;
            }
            if (checkOutMs <= Date.parse(existing.checkInAt)) {
              result = fail(
                'INVALID_TIME_RANGE',
                'Check Out time must be later than Check In time.',
              );
              return;
            }

            const overlaps = findSessionOverlapsForCandidate(
              {
                recordType: 'office',
                checkInAt: existing.checkInAt,
                checkOutAt: checkOutUtcIso,
              },
              officeAll,
              wfhAll,
              { excludeRecordId: existing.id },
            );
            if (overlaps.length > 0) {
              result = fail(
                'SESSION_OVERLAP',
                `Check Out overlaps an existing ${overlaps[0].conflictingRecordType} session (${overlaps[0].conflictingBusinessDate}).`,
              );
              return;
            }

            const updated: OfficeAttendanceRecord = {
              ...existing,
              checkOutAt: checkOutUtcIso,
              status: 'completed',
              note: note !== undefined ? note.trim() : existing.note,
              updatedAt: new Date().toISOString(),
            };

            tx.objectStore(STORE_NAMES.officeRecords).put(updated);
            result = { ok: true, data: updated };
          },
          reject,
        );

        tx.oncomplete = () =>
          resolve(result ?? fail('DB_ERROR', 'Failed to save Office Check Out.'));
        tx.onerror = () =>
          reject(tx.error ?? new Error('Failed to save Office Check Out.'));
        tx.onabort = () =>
          reject(tx.error ?? new Error('Aborted Office Check Out.'));
      },
    );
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

  const checkInMs = Date.parse(checkInUtcIso);
  if (Number.isNaN(checkInMs)) {
    return fail('INVALID_TIME_RANGE', 'Invalid Check In timestamp.');
  }

  try {
    return await new Promise<ServiceResult<WfhAttendanceRecord>>(
      (resolve, reject) => {
        const tx = dbRes.db.transaction(
          [STORE_NAMES.officeRecords, STORE_NAMES.wfhRecords],
          'readwrite',
        );
        let result: ServiceResult<WfhAttendanceRecord> | null = null;

        readBothAttendanceStoresInTx(
          tx,
          (officeAll, wfhAll) => {
            const active = wfhAll.find((r) => r.checkOutAt === null);
            if (active) {
              result = fail(
                'DUPLICATE_ACTIVE_SESSION',
                `An active WFH session already exists (${active.businessDate}).`,
              );
              return;
            }

            const overlaps = findSessionOverlapsForCandidate(
              { recordType: 'wfh', checkInAt: checkInUtcIso, checkOutAt: null },
              officeAll,
              wfhAll,
              { referenceNowMs: checkInMs },
            );
            if (overlaps.length > 0) {
              result = fail(
                'SESSION_OVERLAP',
                `Check In overlaps an existing ${overlaps[0].conflictingRecordType} session (${overlaps[0].conflictingBusinessDate}).`,
              );
              return;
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
              origin: 'live',
              createdAt: now,
              updatedAt: now,
              correctionHistory: [],
            };

            tx.objectStore(STORE_NAMES.wfhRecords).put(record);
            result = { ok: true, data: record };
          },
          reject,
        );

        tx.oncomplete = () =>
          resolve(result ?? fail('DB_ERROR', 'Failed to save WFH Check In.'));
        tx.onerror = () =>
          reject(tx.error ?? new Error('Failed to save WFH Check In.'));
        tx.onabort = () =>
          reject(tx.error ?? new Error('Aborted WFH Check In.'));
      },
    );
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

  const checkOutMs = Date.parse(checkOutUtcIso);
  if (Number.isNaN(checkOutMs)) {
    return fail('INVALID_TIME_RANGE', 'Invalid Check Out timestamp.');
  }

  try {
    return await new Promise<ServiceResult<WfhAttendanceRecord>>(
      (resolve, reject) => {
        const tx = dbRes.db.transaction(
          [STORE_NAMES.officeRecords, STORE_NAMES.wfhRecords],
          'readwrite',
        );
        let result: ServiceResult<WfhAttendanceRecord> | null = null;

        readBothAttendanceStoresInTx(
          tx,
          (officeAll, wfhAll) => {
            const existing = wfhAll.find((r) => r.id === recordId);
            if (!existing) {
              result = fail('RECORD_NOT_FOUND', 'WFH record not found.');
              return;
            }
            if (existing.checkOutAt !== null) {
              result = fail(
                'ALREADY_CHECKED_OUT',
                'This WFH session is already completed.',
              );
              return;
            }
            if (checkOutMs <= Date.parse(existing.checkInAt)) {
              result = fail(
                'INVALID_TIME_RANGE',
                'Check Out time must be later than Check In time.',
              );
              return;
            }

            const overlaps = findSessionOverlapsForCandidate(
              {
                recordType: 'wfh',
                checkInAt: existing.checkInAt,
                checkOutAt: checkOutUtcIso,
              },
              officeAll,
              wfhAll,
              { excludeRecordId: existing.id },
            );
            if (overlaps.length > 0) {
              result = fail(
                'SESSION_OVERLAP',
                `Check Out overlaps an existing ${overlaps[0].conflictingRecordType} session (${overlaps[0].conflictingBusinessDate}).`,
              );
              return;
            }

            const updated: WfhAttendanceRecord = {
              ...existing,
              checkOutAt: checkOutUtcIso,
              status: 'completed',
              note: note !== undefined ? note.trim() : existing.note,
              updatedAt: new Date().toISOString(),
            };

            tx.objectStore(STORE_NAMES.wfhRecords).put(updated);
            result = { ok: true, data: updated };
          },
          reject,
        );

        tx.oncomplete = () =>
          resolve(result ?? fail('DB_ERROR', 'Failed to save WFH Check Out.'));
        tx.onerror = () =>
          reject(tx.error ?? new Error('Failed to save WFH Check Out.'));
        tx.onabort = () =>
          reject(tx.error ?? new Error('Aborted WFH Check Out.'));
      },
    );
  } catch (err) {
    return fail('DB_ERROR', 'Failed to save WFH Check Out.', err);
  }
}

export interface ManualSessionInput {
  checkInAt: string;
  checkOutAt: string;
  note?: string;
  id?: string;
}

export async function addManualOfficeSession(
  input: ManualSessionInput,
  referenceNowMs = Date.now(),
): Promise<ServiceResult<OfficeAttendanceRecord>> {
  const dbRes = await requireDatabase();
  if (!dbRes.ok) {
    return fail('DB_ERROR', dbRes.error.message, dbRes.error);
  }

  const inMs = Date.parse(input.checkInAt);
  const outMs = Date.parse(input.checkOutAt);
  if (Number.isNaN(inMs) || Number.isNaN(outMs) || outMs <= inMs) {
    return fail(
      'INVALID_TIME_RANGE',
      'Check Out time must be strictly later than Check In time.',
    );
  }

  try {
    return await new Promise<ServiceResult<OfficeAttendanceRecord>>(
      (resolve, reject) => {
        const tx = dbRes.db.transaction(
          [STORE_NAMES.officeRecords, STORE_NAMES.wfhRecords],
          'readwrite',
        );
        let result: ServiceResult<OfficeAttendanceRecord> | null = null;

        readBothAttendanceStoresInTx(
          tx,
          (officeAll, wfhAll) => {
            const candidateId = input.id?.trim() || makeId('off');
            if (officeAll.some((r) => r.id === candidateId)) {
              result = fail(
                'DUPLICATE_SESSION_ID',
                `An Office session with ID ${candidateId} already exists.`,
              );
              return;
            }

            const overlaps = findSessionOverlapsForCandidate(
              {
                recordType: 'office',
                checkInAt: input.checkInAt,
                checkOutAt: input.checkOutAt,
              },
              officeAll,
              wfhAll,
              { referenceNowMs },
            );
            if (overlaps.length > 0) {
              result = fail(
                'SESSION_OVERLAP',
                `Session overlaps an existing ${overlaps[0].conflictingRecordType} session on ${overlaps[0].conflictingBusinessDate}.`,
              );
              return;
            }

            const now = new Date().toISOString();
            const record: OfficeAttendanceRecord = {
              id: candidateId,
              recordType: 'office',
              businessDate: getVietnamDateKey(input.checkInAt),
              checkInAt: input.checkInAt,
              checkOutAt: input.checkOutAt,
              status: 'completed',
              note: (input.note ?? '').trim(),
              origin: 'manual_addition',
              createdAt: now,
              updatedAt: now,
              correctionHistory: [],
            };

            tx.objectStore(STORE_NAMES.officeRecords).put(record);
            result = { ok: true, data: record };
          },
          reject,
        );

        tx.oncomplete = () =>
          resolve(
            result ?? fail('DB_ERROR', 'Failed to add manual Office session.'),
          );
        tx.onerror = () =>
          reject(tx.error ?? new Error('Failed to add manual Office session.'));
        tx.onabort = () =>
          reject(tx.error ?? new Error('Aborted manual Office session.'));
      },
    );
  } catch (err) {
    return fail('DB_ERROR', 'Failed to add manual Office session.', err);
  }
}

export async function addManualWfhSession(
  input: ManualSessionInput,
  referenceNowMs = Date.now(),
): Promise<ServiceResult<WfhAttendanceRecord>> {
  const dbRes = await requireDatabase();
  if (!dbRes.ok) {
    return fail('DB_ERROR', dbRes.error.message, dbRes.error);
  }

  const inMs = Date.parse(input.checkInAt);
  const outMs = Date.parse(input.checkOutAt);
  if (Number.isNaN(inMs) || Number.isNaN(outMs) || outMs <= inMs) {
    return fail(
      'INVALID_TIME_RANGE',
      'Check Out time must be strictly later than Check In time.',
    );
  }

  try {
    return await new Promise<ServiceResult<WfhAttendanceRecord>>(
      (resolve, reject) => {
        const tx = dbRes.db.transaction(
          [STORE_NAMES.officeRecords, STORE_NAMES.wfhRecords],
          'readwrite',
        );
        let result: ServiceResult<WfhAttendanceRecord> | null = null;

        readBothAttendanceStoresInTx(
          tx,
          (officeAll, wfhAll) => {
            const candidateId = input.id?.trim() || makeId('wfh');
            if (wfhAll.some((r) => r.id === candidateId)) {
              result = fail(
                'DUPLICATE_SESSION_ID',
                `A WFH session with ID ${candidateId} already exists.`,
              );
              return;
            }

            const overlaps = findSessionOverlapsForCandidate(
              {
                recordType: 'wfh',
                checkInAt: input.checkInAt,
                checkOutAt: input.checkOutAt,
              },
              officeAll,
              wfhAll,
              { referenceNowMs },
            );
            if (overlaps.length > 0) {
              result = fail(
                'SESSION_OVERLAP',
                `Session overlaps an existing ${overlaps[0].conflictingRecordType} session on ${overlaps[0].conflictingBusinessDate}.`,
              );
              return;
            }

            const now = new Date().toISOString();
            const record: WfhAttendanceRecord = {
              id: candidateId,
              recordType: 'wfh',
              businessDate: getVietnamDateKey(input.checkInAt),
              checkInAt: input.checkInAt,
              checkOutAt: input.checkOutAt,
              status: 'completed',
              note: (input.note ?? '').trim(),
              origin: 'manual_addition',
              createdAt: now,
              updatedAt: now,
              correctionHistory: [],
            };

            tx.objectStore(STORE_NAMES.wfhRecords).put(record);
            result = { ok: true, data: record };
          },
          reject,
        );

        tx.oncomplete = () =>
          resolve(result ?? fail('DB_ERROR', 'Failed to add manual WFH session.'));
        tx.onerror = () =>
          reject(tx.error ?? new Error('Failed to add manual WFH session.'));
        tx.onabort = () =>
          reject(tx.error ?? new Error('Aborted manual WFH session.'));
      },
    );
  } catch (err) {
    return fail('DB_ERROR', 'Failed to add manual WFH session.', err);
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
  referenceNowMs = Date.now(),
): Promise<ServiceResult<OfficeAttendanceRecord>> {
  const dbRes = await requireDatabase();
  if (!dbRes.ok) {
    return fail('DB_ERROR', dbRes.error.message, dbRes.error);
  }

  const inMs = Date.parse(input.checkInAt);
  const outMs = input.checkOutAt !== null ? Date.parse(input.checkOutAt) : null;
  if (
    Number.isNaN(inMs) ||
    (outMs !== null && (Number.isNaN(outMs) || outMs <= inMs))
  ) {
    return fail(
      'INVALID_TIME_RANGE',
      'Corrected Check Out must be later than Check In.',
    );
  }

  try {
    return await new Promise<ServiceResult<OfficeAttendanceRecord>>(
      (resolve, reject) => {
        const tx = dbRes.db.transaction(
          [STORE_NAMES.officeRecords, STORE_NAMES.wfhRecords],
          'readwrite',
        );
        let result: ServiceResult<OfficeAttendanceRecord> | null = null;

        readBothAttendanceStoresInTx(
          tx,
          (officeAll, wfhAll) => {
            const existing = officeAll.find((r) => r.id === recordId);
            if (!existing) {
              result = fail('RECORD_NOT_FOUND', 'Office record not found.');
              return;
            }

            const overlaps = findSessionOverlapsForCandidate(
              {
                recordType: 'office',
                checkInAt: input.checkInAt,
                checkOutAt: input.checkOutAt,
              },
              officeAll,
              wfhAll,
              { excludeRecordId: existing.id, referenceNowMs },
            );
            if (overlaps.length > 0) {
              result = fail(
                'SESSION_OVERLAP',
                `Corrected time overlaps an existing ${overlaps[0].conflictingRecordType} session on ${overlaps[0].conflictingBusinessDate}.`,
              );
              return;
            }

            const newBusinessDate = getVietnamDateKey(input.checkInAt);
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

            tx.objectStore(STORE_NAMES.officeRecords).put(updated);
            result = { ok: true, data: updated };
          },
          reject,
        );

        tx.oncomplete = () =>
          resolve(
            result ?? fail('DB_ERROR', 'Failed to apply Office record correction.'),
          );
        tx.onerror = () =>
          reject(tx.error ?? new Error('Failed to apply Office record correction.'));
        tx.onabort = () =>
          reject(tx.error ?? new Error('Aborted Office record correction.'));
      },
    );
  } catch (err) {
    return fail('DB_ERROR', 'Failed to apply Office record correction.', err);
  }
}

export async function correctWfhRecord(
  recordId: string,
  input: RecordCorrectionInput,
  referenceNowMs = Date.now(),
): Promise<ServiceResult<WfhAttendanceRecord>> {
  const dbRes = await requireDatabase();
  if (!dbRes.ok) {
    return fail('DB_ERROR', dbRes.error.message, dbRes.error);
  }

  const inMs = Date.parse(input.checkInAt);
  const outMs = input.checkOutAt !== null ? Date.parse(input.checkOutAt) : null;
  if (
    Number.isNaN(inMs) ||
    (outMs !== null && (Number.isNaN(outMs) || outMs <= inMs))
  ) {
    return fail(
      'INVALID_TIME_RANGE',
      'Corrected Check Out must be later than Check In.',
    );
  }

  try {
    return await new Promise<ServiceResult<WfhAttendanceRecord>>(
      (resolve, reject) => {
        const tx = dbRes.db.transaction(
          [STORE_NAMES.officeRecords, STORE_NAMES.wfhRecords],
          'readwrite',
        );
        let result: ServiceResult<WfhAttendanceRecord> | null = null;

        readBothAttendanceStoresInTx(
          tx,
          (officeAll, wfhAll) => {
            const existing = wfhAll.find((r) => r.id === recordId);
            if (!existing) {
              result = fail('RECORD_NOT_FOUND', 'WFH record not found.');
              return;
            }

            const overlaps = findSessionOverlapsForCandidate(
              {
                recordType: 'wfh',
                checkInAt: input.checkInAt,
                checkOutAt: input.checkOutAt,
              },
              officeAll,
              wfhAll,
              { excludeRecordId: existing.id, referenceNowMs },
            );
            if (overlaps.length > 0) {
              result = fail(
                'SESSION_OVERLAP',
                `Corrected time overlaps an existing ${overlaps[0].conflictingRecordType} session on ${overlaps[0].conflictingBusinessDate}.`,
              );
              return;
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

            tx.objectStore(STORE_NAMES.wfhRecords).put(updated);
            result = { ok: true, data: updated };
          },
          reject,
        );

        tx.oncomplete = () =>
          resolve(
            result ?? fail('DB_ERROR', 'Failed to apply WFH record correction.'),
          );
        tx.onerror = () =>
          reject(tx.error ?? new Error('Failed to apply WFH record correction.'));
        tx.onabort = () =>
          reject(tx.error ?? new Error('Aborted WFH record correction.'));
      },
    );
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
    // Preserve legacy app_settings.officeSchedule and existing reminders untouched unless explicitly provided.
    const nextReminders = record.reminders ?? existing?.reminders;
    const saved: AppSettingsRecord = {
      ...record,
      ...(existing?.officeSchedule
        ? { officeSchedule: existing.officeSchedule }
        : {}),
      ...(nextReminders ? { reminders: nextReminders } : {}),
      id: 'default',
      updatedAt: new Date().toISOString(),
    };
    await putInStore(dbRes.db, STORE_NAMES.appSettings, saved);
    return { ok: true, data: saved };
  } catch (err) {
    return fail('DB_ERROR', 'Failed to save application settings.', err);
  }
}

export async function saveReminderPreferences(
  reminders: ReminderPreferences,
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
    const saved: AppSettingsRecord = existing
      ? {
          ...existing,
          reminders: { ...DEFAULT_REMINDER_PREFERENCES, ...reminders },
          updatedAt: new Date().toISOString(),
        }
      : {
          id: 'default',
          displayName: '',
          language: 'vi',
          appearance: 'light',
          workingHours: {
            startTime: DEFAULT_OFFICE_SCHEDULE.weekdayStart,
            endTime: DEFAULT_OFFICE_SCHEDULE.weekdayEnd,
            breakMinutes: 60,
          },
          workingDays: [...DEFAULT_WORKING_DAYS],
          reminders: { ...DEFAULT_REMINDER_PREFERENCES, ...reminders },
          updatedAt: new Date().toISOString(),
        };
    await putInStore(dbRes.db, STORE_NAMES.appSettings, saved);
    return { ok: true, data: saved };
  } catch (err) {
    return fail('DB_ERROR', 'Failed to save reminder preferences.', err);
  }
}
