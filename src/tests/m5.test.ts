import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALL_STORE_NAMES,
  applySchemaMigrations,
  DATABASE_NAME,
  DATABASE_SCHEMA_VERSION,
  STORE_NAMES,
  V1_STORE_DEFINITIONS,
  V2_STORE_DEFINITIONS,
  V3_STORE_DEFINITIONS,
} from '../db/schema.ts';
import type {
  AppSettingsRecord,
  AttendanceAdjustmentRecord,
  DayMarkerRecord,
  OfficeAttendanceRecord,
  OfficeScheduleVersion,
  ReminderPreferences,
  WfhAttendanceRecord,
} from '../db/types.ts';
import { en } from '../i18n/en.ts';
import { vi } from '../i18n/vi.ts';
import { DEFAULT_OFFICE_SCHEDULE, DEFAULT_WORKING_DAYS } from '../types/navigation.ts';
import {
  groupOfficeByDate,
  groupOverlapsByDate,
  groupWfhByDate,
} from '../utils/dailyHistory.ts';
import { buildDashboardMonthModel } from '../utils/dashboardAdapter.ts';
import {
  DEFAULT_REMINDER_PREFERENCES,
  evaluateDueReminder,
  getBrowserNotificationState,
  loadShownReminderKeys,
  normalizeReminderPreferences,
  persistShownReminderKeys,
  REMINDER_DEDUP_STORAGE_KEY,
  resolveEffectiveReminderTimes,
} from '../utils/reminders.ts';
import {
  buildAttendanceAssistantItems,
  buildManualSessionPreview,
  findSessionOverlapsForCandidate,
  getSessionOriginKinds,
} from '../utils/sessionValidation.ts';
import { getVietnamDateKey, vietnamWallTimeToUtcIso } from '../utils/vietnamTime.ts';

function makeSchedule(
  overrides: Partial<OfficeScheduleVersion> = {},
): OfficeScheduleVersion {
  return {
    id: overrides.id ?? 'sch-default',
    effectiveFrom: overrides.effectiveFrom ?? '2026-01-01',
    effectiveTo: overrides.effectiveTo ?? null,
    weekdayStart: overrides.weekdayStart ?? DEFAULT_OFFICE_SCHEDULE.weekdayStart,
    weekdayEnd: overrides.weekdayEnd ?? DEFAULT_OFFICE_SCHEDULE.weekdayEnd,
    saturdayStart: overrides.saturdayStart ?? DEFAULT_OFFICE_SCHEDULE.saturdayStart,
    saturdayEnd: overrides.saturdayEnd ?? DEFAULT_OFFICE_SCHEDULE.saturdayEnd,
    workingDays: overrides.workingDays ?? [...DEFAULT_WORKING_DAYS],
    breakStart: overrides.breakStart ?? DEFAULT_OFFICE_SCHEDULE.breakStart,
    breakEnd: overrides.breakEnd ?? DEFAULT_OFFICE_SCHEDULE.breakEnd,
    timezone: 'Asia/Ho_Chi_Minh',
    createdAt: overrides.createdAt ?? '2026-01-01T00:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-01-01T00:00:00.000Z',
  };
}

function makeOffice(
  id: string,
  businessDate: string,
  inTime: string,
  outTime: string | null,
  overrides: Partial<OfficeAttendanceRecord> = {},
): OfficeAttendanceRecord {
  const checkInAt = overrides.checkInAt ?? vietnamWallTimeToUtcIso(businessDate, inTime);
  const checkOutAt =
    overrides.checkOutAt !== undefined
      ? overrides.checkOutAt
      : outTime
        ? vietnamWallTimeToUtcIso(businessDate, outTime)
        : null;
  return {
    id,
    recordType: 'office',
    businessDate,
    checkInAt,
    checkOutAt,
    status: overrides.status ?? (checkOutAt ? 'completed' : 'working'),
    note: overrides.note ?? '',
    origin: overrides.origin,
    correctionHistory: overrides.correctionHistory ?? [],
    createdAt: overrides.createdAt ?? checkInAt,
    updatedAt: overrides.updatedAt ?? (checkOutAt ?? checkInAt),
  };
}

function makeWfh(
  id: string,
  businessDate: string,
  inTime: string,
  outTime: string | null,
  overrides: Partial<WfhAttendanceRecord> = {},
): WfhAttendanceRecord {
  const checkInAt = overrides.checkInAt ?? vietnamWallTimeToUtcIso(businessDate, inTime);
  const checkOutAt =
    overrides.checkOutAt !== undefined
      ? overrides.checkOutAt
      : outTime
        ? vietnamWallTimeToUtcIso(businessDate, outTime)
        : null;
  return {
    id,
    recordType: 'wfh',
    businessDate,
    checkInAt,
    checkOutAt,
    status: overrides.status ?? (checkOutAt ? 'completed' : 'working'),
    note: overrides.note ?? '',
    origin: overrides.origin,
    correctionHistory: overrides.correctionHistory ?? [],
    createdAt: overrides.createdAt ?? checkInAt,
    updatedAt: overrides.updatedAt ?? (checkOutAt ?? checkInAt),
  };
}

function collectKeyPaths(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...collectKeyPaths(v as Record<string, unknown>, path));
    } else {
      keys.push(path);
    }
  }
  return keys.sort();
}

/**
 * Faithful in-memory IndexedDB upgrade simulator enforcing primary-key and
 * unique vs non-unique index constraints so v3 -> v4 migration logic can be
 * verified directly without adding external test dependencies.
 */
interface MockIndexMeta {
  name: string;
  keyPath: string;
  unique: boolean;
}

class MockObjectStore {
  readonly name: string;
  readonly keyPath: string;
  readonly indexes = new Map<string, MockIndexMeta>();
  readonly rows = new Map<string, Record<string, unknown>>();

  constructor(name: string, keyPath: string) {
    this.name = name;
    this.keyPath = keyPath;
  }

  get indexNames() {
    return {
      contains: (name: string) => this.indexes.has(name),
    };
  }

  createIndex(name: string, keyPath: string, options: IDBIndexParameters = {}) {
    if (this.indexes.has(name)) {
      throw new Error(`ConstraintError: index ${name} already exists`);
    }
    const unique = Boolean(options.unique);
    if (unique) {
      const seen = new Set<unknown>();
      for (const row of this.rows.values()) {
        const val = row[keyPath];
        if (seen.has(val)) {
          throw new Error(`ConstraintError: duplicate value for unique index ${name}`);
        }
        seen.add(val);
      }
    }
    this.indexes.set(name, { name, keyPath, unique });
    return { name, keyPath, unique };
  }

  deleteIndex(name: string) {
    if (!this.indexes.has(name)) {
      throw new Error(`NotFoundError: index ${name} does not exist`);
    }
    this.indexes.delete(name);
  }

  index(name: string) {
    const meta = this.indexes.get(name);
    if (!meta) {
      throw new Error(`NotFoundError: index ${name} does not exist`);
    }
    return meta;
  }

  add(value: Record<string, unknown>) {
    const pk = String(value[this.keyPath]);
    if (this.rows.has(pk)) {
      throw new Error(`ConstraintError: duplicate primary key ${pk}`);
    }
    for (const idx of this.indexes.values()) {
      if (!idx.unique) continue;
      const incoming = value[idx.keyPath];
      for (const existing of this.rows.values()) {
        if (existing[idx.keyPath] === incoming) {
          throw new Error(
            `ConstraintError: duplicate value "${String(incoming)}" for unique index ${idx.name}`,
          );
        }
      }
    }
    this.rows.set(pk, structuredClone(value));
  }

  put(value: Record<string, unknown>) {
    const pk = String(value[this.keyPath]);
    for (const idx of this.indexes.values()) {
      if (!idx.unique) continue;
      const incoming = value[idx.keyPath];
      for (const [existingPk, existing] of this.rows.entries()) {
        if (existingPk !== pk && existing[idx.keyPath] === incoming) {
          throw new Error(
            `ConstraintError: duplicate value "${String(incoming)}" for unique index ${idx.name}`,
          );
        }
      }
    }
    this.rows.set(pk, structuredClone(value));
    const req: { onerror: null | (() => void); onsuccess: null | (() => void) } = {
      onerror: null,
      onsuccess: null,
    };
    return req;
  }

  count() {
    const req: {
      result: number;
      onerror: null | (() => void);
      onsuccess: null | (() => void);
    } = {
      result: this.rows.size,
      onerror: null,
      onsuccess: null,
    };
    queueMicrotask(() => req.onsuccess?.());
    return req;
  }

  get(key: string) {
    const req: {
      result: unknown;
      onerror: null | (() => void);
      onsuccess: null | (() => void);
    } = {
      result: this.rows.get(key) ? structuredClone(this.rows.get(key)) : undefined,
      onerror: null,
      onsuccess: null,
    };
    queueMicrotask(() => req.onsuccess?.());
    return req;
  }

  getAll() {
    const req: {
      result: unknown[];
      onerror: null | (() => void);
      onsuccess: null | (() => void);
    } = {
      result: [...this.rows.values()].map((r) => structuredClone(r)),
      onerror: null,
      onsuccess: null,
    };
    queueMicrotask(() => req.onsuccess?.());
    return req;
  }
}

function createV3DatabaseFixture() {
  const stores = new Map<string, MockObjectStore>();

  for (const def of [...V1_STORE_DEFINITIONS, ...V2_STORE_DEFINITIONS, ...V3_STORE_DEFINITIONS]) {
    const keyPath = typeof def.options.keyPath === 'string' ? def.options.keyPath : 'id';
    const store = new MockObjectStore(def.name, keyPath);
    for (const idx of def.indexes) {
      // Simulate legacy v3 unique `by_date` index on `office_records`
      const isLegacyUniqueOfficeDate =
        def.name === STORE_NAMES.officeRecords && idx.name === 'by_date';
      store.createIndex(idx.name, idx.keyPath, {
        ...idx.options,
        unique: isLegacyUniqueOfficeDate ? true : idx.options.unique,
      });
    }
    stores.set(def.name, store);
  }

  const db = {
    objectStoreNames: {
      contains: (name: string) => stores.has(name),
    },
    createObjectStore: (name: string, options: IDBObjectStoreParameters = {}) => {
      const store = new MockObjectStore(
        name,
        typeof options.keyPath === 'string' ? options.keyPath : 'id',
      );
      stores.set(name, store);
      return store as unknown as IDBObjectStore;
    },
  } as unknown as IDBDatabase;

  const tx = {
    objectStore: (name: string) => {
      const store = stores.get(name);
      if (!store) throw new Error(`Missing store: ${name}`);
      return store as unknown as IDBObjectStore;
    },
    abort: () => {
      throw new Error('Transaction aborted during migration');
    },
  } as unknown as IDBTransaction;

  return { stores, db, tx };
}

test('1. schema version is 4 and office_records.by_date is non-unique', () => {
  assert.equal(DATABASE_NAME, 'timeflow_2027_db');
  assert.equal(DATABASE_SCHEMA_VERSION, 4);

  const officeDef = V2_STORE_DEFINITIONS.find(
    (def) => def.name === STORE_NAMES.officeRecords,
  );
  assert.ok(officeDef);
  const byDateIdx = officeDef.indexes.find((i) => i.name === 'by_date');
  assert.ok(byDateIdx);
  assert.equal(byDateIdx.options.unique, false);
});

test('2. v3 -> v4 migration preserves all records and unlocks multiple Office sessions per date', () => {
  const { stores, db, tx } = createV3DatabaseFixture();

  const officeV3 = makeOffice('off-v3-1', '2026-12-10', '08:00', '12:00', {
    note: 'Legacy morning shift',
    correctionHistory: [
      {
        id: 'corr-1',
        correctedAt: '2026-12-10T10:00:00.000Z',
        originalCheckInAt: vietnamWallTimeToUtcIso('2026-12-10', '08:00'),
        originalCheckOutAt: vietnamWallTimeToUtcIso('2026-12-10', '11:50'),
        correctedCheckInAt: vietnamWallTimeToUtcIso('2026-12-10', '08:00'),
        correctedCheckOutAt: vietnamWallTimeToUtcIso('2026-12-10', '12:00'),
        originalNote: 'Legacy morning shift',
        correctedNote: 'Legacy morning shift',
        reason: 'Fixed checkout',
      },
    ],
  });
  const wfhV3 = makeWfh('wfh-v3-1', '2026-12-10', '15:30', '18:00', {
    note: 'Legacy remote session',
  });
  const adjV3: AttendanceAdjustmentRecord = {
    id: 'adj-v3-1',
    officeRecordId: 'off-v3-1',
    businessDate: '2026-12-10',
    offsetMinutes: 30,
    reason: 'Manual offset',
    createdAt: '2026-12-10T12:00:00.000Z',
    originalOtSnapshotMinutes: 60,
  };
  const markerV3: DayMarkerRecord = {
    date: '2026-12-25',
    kind: 'holiday',
    label: 'Holiday',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
  const settingsV3: AppSettingsRecord = {
    id: 'default',
    displayName: 'Minh Anh',
    language: 'vi',
    appearance: 'light',
    workingHours: {
      startTime: '08:00',
      endTime: '17:00',
      breakMinutes: 60,
    },
    officeSchedule: { ...DEFAULT_OFFICE_SCHEDULE },
    workingDays: [...DEFAULT_WORKING_DAYS],
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
  const scheduleV3 = makeSchedule({ id: 'sch-v3-1', effectiveFrom: '2026-01-01' });

  stores.get(STORE_NAMES.officeRecords)!.add(officeV3 as unknown as Record<string, unknown>);
  stores.get(STORE_NAMES.wfhRecords)!.add(wfhV3 as unknown as Record<string, unknown>);
  stores.get(STORE_NAMES.attendanceAdjustments)!.add(adjV3 as unknown as Record<string, unknown>);
  stores.get(STORE_NAMES.dayMarkers)!.add(markerV3 as unknown as Record<string, unknown>);
  stores.get(STORE_NAMES.appSettings)!.add(settingsV3 as unknown as Record<string, unknown>);
  stores.get(STORE_NAMES.officeSchedules)!.add(scheduleV3 as unknown as Record<string, unknown>);

  // Pre-upgrade v3 MUST reject a second Office session on the same date
  assert.throws(() => {
    stores.get(STORE_NAMES.officeRecords)!.add(
      makeOffice('off-v3-2', '2026-12-10', '13:00', '15:00') as unknown as Record<string, unknown>,
    );
  }, /unique index by_date/);

  // Run the real migration function v3 -> v4
  applySchemaMigrations(db, 3, 4, tx);

  // Post-upgrade assertions
  const officeStore = stores.get(STORE_NAMES.officeRecords)!;
  assert.equal(officeStore.index('by_date').unique, false);
  assert.deepEqual(ALL_STORE_NAMES.every((s) => stores.has(s)), true);

  // Original records preserved identically
  assert.deepEqual(officeStore.rows.get('off-v3-1'), officeV3);
  assert.deepEqual(stores.get(STORE_NAMES.wfhRecords)!.rows.get('wfh-v3-1'), wfhV3);
  assert.deepEqual(stores.get(STORE_NAMES.attendanceAdjustments)!.rows.get('adj-v3-1'), adjV3);
  assert.deepEqual(stores.get(STORE_NAMES.dayMarkers)!.rows.get('2026-12-25'), markerV3);
  assert.deepEqual(stores.get(STORE_NAMES.appSettings)!.rows.get('default'), settingsV3);
  assert.deepEqual(stores.get(STORE_NAMES.officeSchedules)!.rows.get('sch-v3-1'), scheduleV3);

  // Second Office session on same businessDate now succeeds
  const secondOffice = makeOffice('off-v3-2', '2026-12-10', '13:00', '15:00', {
    origin: 'manual_addition',
  });
  officeStore.add(secondOffice as unknown as Record<string, unknown>);
  assert.equal(officeStore.rows.size, 2);

  // Duplicate primary key id is still rejected
  assert.throws(() => {
    officeStore.add(secondOffice as unknown as Record<string, unknown>);
  }, /duplicate primary key/);

  // Re-running migration is idempotent
  applySchemaMigrations(db, 3, 4, tx);
  assert.equal(officeStore.index('by_date').unique, false);
  assert.equal(officeStore.rows.size, 2);
});

test('3. manual session preview preserves exact inputs and validates invalid ranges', () => {
  const schedules = [makeSchedule()];
  const checkInAt = vietnamWallTimeToUtcIso('2026-12-11', '08:15');
  const checkOutAt = vietnamWallTimeToUtcIso('2026-12-11', '18:30');

  const validOffice = buildManualSessionPreview(
    { recordType: 'office', checkInAt, checkOutAt },
    [],
    [],
    schedules,
  );
  assert.equal(validOffice.valid, true);
  assert.equal(validOffice.issues.length, 0);
  assert.equal(validOffice.checkInAt, checkInAt);
  assert.equal(validOffice.checkOutAt, checkOutAt);
  assert.equal(validOffice.businessDate, '2026-12-11');
  assert.equal(validOffice.crossesMidnight, false);
  assert.ok(validOffice.officeCalc);
  assert.equal(validOffice.officeCalc.breakExcludedMinutes, 60);
  assert.equal(validOffice.officeCalc.actualWorkedMinutes, 555);
  assert.equal(validOffice.officeCalc.otAfterMinutes, 90);
  assert.equal(validOffice.officeCalc.originalOtMinutes, 90);
  assert.equal(validOffice.resolvedSchedule?.weekdayStart, '08:00');

  // Invalid zero-length range
  const invalidZero = buildManualSessionPreview(
    { recordType: 'wfh', checkInAt, checkOutAt: checkInAt },
    [],
    [],
    schedules,
  );
  assert.equal(invalidZero.valid, false);
  assert.deepEqual(invalidZero.issues, ['INVALID_TIME_RANGE']);

  // Invalid reversed range
  const invalidReversed = buildManualSessionPreview(
    { recordType: 'office', checkInAt: checkOutAt, checkOutAt: checkInAt },
    [],
    [],
    schedules,
  );
  assert.equal(invalidReversed.valid, false);
  assert.deepEqual(invalidReversed.issues, ['INVALID_TIME_RANGE']);

  // Cross-midnight WFH preserves starting business date and full duration
  const crossIn = vietnamWallTimeToUtcIso('2026-12-11', '22:00');
  const crossOut = vietnamWallTimeToUtcIso('2026-12-12', '01:30');
  const crossWfh = buildManualSessionPreview(
    { recordType: 'wfh', checkInAt: crossIn, checkOutAt: crossOut },
    [],
    [],
    schedules,
  );
  assert.equal(crossWfh.valid, true);
  assert.equal(crossWfh.businessDate, '2026-12-11');
  assert.equal(crossWfh.crossesMidnight, true);
  assert.equal(crossWfh.wfhCalc?.actualWorkedMinutes, 210);
  assert.equal(crossWfh.wfhCalc?.remoteOtMinutes, 210);
});

test('4. multiple sessions per day (2 Office + 1 WFH) stay distinct and aggregate accurately in M3 and M4', () => {
  const schedules = [makeSchedule()];
  const dateKey = '2026-12-11'; // Friday
  const offMorning = makeOffice('off-1', dateKey, '08:00', '12:00', { origin: 'live' });
  const offAfternoon = makeOffice('off-2', dateKey, '13:00', '15:00', { origin: 'manual_addition' });
  const wfhLate = makeWfh('wfh-1', dateKey, '15:30', '18:00', { origin: 'manual_addition' });

  const officeRecords = [offMorning, offAfternoon];
  const wfhRecords = [wfhLate];

  // Zero overlaps between the three distinct sessions
  assert.equal(
    findSessionOverlapsForCandidate(
      { recordType: 'office', checkInAt: offAfternoon.checkInAt, checkOutAt: offAfternoon.checkOutAt },
      [offMorning],
      [],
    ).length,
    0,
  );
  assert.equal(
    findSessionOverlapsForCandidate(
      { recordType: 'wfh', checkInAt: wfhLate.checkInAt, checkOutAt: wfhLate.checkOutAt },
      officeRecords,
      [],
    ).length,
    0,
  );

  // M3 daily summaries preserve individual session IDs and sum cleanly
  const todayKey = '2026-12-15';
  const refNowMs = Date.parse(vietnamWallTimeToUtcIso(todayKey, '12:00'));
  const officeDaily = groupOfficeByDate(officeRecords, [], schedules, todayKey);
  const wfhDaily = groupWfhByDate(wfhRecords, todayKey);
  const overlaps = groupOverlapsByDate(officeRecords, wfhRecords, refNowMs);

  assert.equal(officeDaily.length, 1);
  assert.equal(officeDaily[0].sessions.length, 2);
  assert.deepEqual(
    officeDaily[0].sessions.map((s) => s.record.id).sort(),
    ['off-1', 'off-2'],
  );
  assert.equal(officeDaily[0].actualWorkedMinutes, 360); // 4h + 2h
  assert.equal(officeDaily[0].breakExcludedMinutes, 0);

  assert.equal(wfhDaily.length, 1);
  assert.equal(wfhDaily[0].sessions.length, 1);
  assert.equal(wfhDaily[0].actualWorkedMinutes, 150); // 2h30m
  assert.equal(wfhDaily[0].remoteOtMinutes, 150);
  assert.equal(overlaps.size, 0);

  // M4 dashboard adapter consumes M3 cleanly with zero double counting
  const model = buildDashboardMonthModel('2026-12', '2026-12', officeDaily, wfhDaily, overlaps);
  assert.equal(model.summary.totalActualWorkedMinutes, 510); // 360 + 150
  assert.equal(model.summary.officeDayCount, 1);
  assert.equal(model.summary.wfhDayCount, 1);
  assert.equal(model.activeWorkedDayCount, 1);
  assert.equal(model.summary.officeOtMinutes, 0);
  assert.equal(model.summary.remoteOtMinutes, 150);
});

test('5. overlap rules block cross-mode, same-mode, cross-midnight, active-today, and past open starts while allowing adjacent boundaries', () => {
  const dateKey = '2026-12-11';
  const off1 = makeOffice('off-1', dateKey, '08:00', '12:00');
  const wfh1 = makeWfh('wfh-1', dateKey, '13:00', '15:00');

  // Adjacent boundary (end === next.start) is valid
  assert.equal(
    findSessionOverlapsForCandidate(
      {
        recordType: 'office',
        checkInAt: vietnamWallTimeToUtcIso(dateKey, '12:00'),
        checkOutAt: vietnamWallTimeToUtcIso(dateKey, '13:00'),
      },
      [off1],
      [wfh1],
    ).length,
    0,
  );

  // Office vs Office overlap
  const offOverlap = findSessionOverlapsForCandidate(
    {
      recordType: 'office',
      checkInAt: vietnamWallTimeToUtcIso(dateKey, '11:30'),
      checkOutAt: vietnamWallTimeToUtcIso(dateKey, '12:30'),
    },
    [off1],
    [wfh1],
  );
  assert.equal(offOverlap.length, 1);
  assert.equal(offOverlap[0].conflictingRecordId, 'off-1');
  assert.equal(offOverlap[0].overlapMinutes, 30);

  // Office vs WFH cross-mode overlap
  const crossOverlap = findSessionOverlapsForCandidate(
    {
      recordType: 'office',
      checkInAt: vietnamWallTimeToUtcIso(dateKey, '14:30'),
      checkOutAt: vietnamWallTimeToUtcIso(dateKey, '16:00'),
    },
    [off1],
    [wfh1],
  );
  assert.equal(crossOverlap.length, 1);
  assert.equal(crossOverlap[0].conflictingRecordId, 'wfh-1');
  assert.equal(crossOverlap[0].overlapMinutes, 30);

  // Cross-midnight overlap into next day
  const lateWfh = makeWfh(
    'wfh-night',
    '2026-12-11',
    '22:00',
    null,
    {
      checkOutAt: vietnamWallTimeToUtcIso('2026-12-12', '02:00'),
      status: 'completed',
    },
  );
  const nextMorningConflict = findSessionOverlapsForCandidate(
    {
      recordType: 'office',
      checkInAt: vietnamWallTimeToUtcIso('2026-12-12', '01:00'),
      checkOutAt: vietnamWallTimeToUtcIso('2026-12-12', '04:00'),
    },
    [],
    [lateWfh],
  );
  assert.equal(nextMorningConflict.length, 1);
  assert.equal(nextMorningConflict[0].overlapMinutes, 60);

  // Self-exclusion when editing an existing session
  assert.equal(
    findSessionOverlapsForCandidate(
      { recordType: 'office', checkInAt: off1.checkInAt, checkOutAt: off1.checkOutAt },
      [off1],
      [wfh1],
      { excludeRecordId: 'off-1' },
    ).length,
    0,
  );

  // Active open session started today blocks overlapping manual session up to referenceNowMs
  const activeToday = makeOffice('off-today', '2026-12-15', '08:00', null);
  const nowMs = Date.parse(vietnamWallTimeToUtcIso('2026-12-15', '10:30'));
  const todayConflict = findSessionOverlapsForCandidate(
    {
      recordType: 'wfh',
      checkInAt: vietnamWallTimeToUtcIso('2026-12-15', '09:00'),
      checkOutAt: vietnamWallTimeToUtcIso('2026-12-15', '10:00'),
    },
    [activeToday],
    [],
    { referenceNowMs: nowMs, todayDateKey: '2026-12-15' },
  );
  assert.equal(todayConflict.length, 1);
  assert.equal(todayConflict[0].conflictingRecordId, 'off-today');

  // Past incomplete session does NOT block unrelated future days
  const pastOpen = makeOffice('off-past-open', '2026-12-01', '08:00', null);
  assert.equal(
    findSessionOverlapsForCandidate(
      {
        recordType: 'office',
        checkInAt: vietnamWallTimeToUtcIso('2026-12-05', '08:00'),
        checkOutAt: vietnamWallTimeToUtcIso('2026-12-05', '17:00'),
      },
      [pastOpen],
      [],
      { referenceNowMs: nowMs, todayDateKey: '2026-12-15' },
    ).length,
    0,
  );
  // Past incomplete session DOES catch manual session spanning its open start timestamp
  assert.equal(
    findSessionOverlapsForCandidate(
      {
        recordType: 'office',
        checkInAt: vietnamWallTimeToUtcIso('2026-12-01', '07:30'),
        checkOutAt: vietnamWallTimeToUtcIso('2026-12-01', '09:00'),
      },
      [pastOpen],
      [],
      { referenceNowMs: nowMs, todayDateKey: '2026-12-15' },
    ).length,
    1,
  );
});

test('6. session origin classifications avoid fabricating history', () => {
  assert.deepEqual(
    getSessionOriginKinds({ origin: undefined, correctionHistory: [] }),
    { isManualAddition: false, isCorrected: false, primary: 'original' },
  );
  assert.deepEqual(
    getSessionOriginKinds({ origin: 'manual_addition', correctionHistory: [] }),
    { isManualAddition: true, isCorrected: false, primary: 'manual_addition' },
  );
  assert.deepEqual(
    getSessionOriginKinds({
      origin: 'manual_addition',
      correctionHistory: [
        {
          id: 'c1',
          correctedAt: '2026-12-10T00:00:00.000Z',
          originalCheckInAt: vietnamWallTimeToUtcIso('2026-12-10', '08:00'),
          originalCheckOutAt: vietnamWallTimeToUtcIso('2026-12-10', '16:00'),
          correctedCheckInAt: vietnamWallTimeToUtcIso('2026-12-10', '08:00'),
          correctedCheckOutAt: vietnamWallTimeToUtcIso('2026-12-10', '17:00'),
          originalNote: '',
          correctedNote: '',
          reason: 'fix',
        },
      ],
    }),
    { isManualAddition: true, isCorrected: true, primary: 'corrected' },
  );
});

test('7. attendance assistant exposes missing check-out, invalid range, stale adjustment, and overlap read-only', () => {
  const schedules = [makeSchedule()];
  const missingOut = makeOffice('off-miss', '2026-12-08', '08:00', null);
  const invalidRange = makeWfh('wfh-bad', '2026-12-09', '15:00', '14:00');
  const overlapOff = makeOffice('off-ov', '2026-12-10', '08:00', '12:00');
  const overlapWfh = makeWfh('wfh-ov', '2026-12-10', '11:00', '14:00');
  const adjOff = makeOffice('off-adj', '2026-12-11', '08:00', '17:00');
  const staleAdj: AttendanceAdjustmentRecord = {
    id: 'adj-stale',
    officeRecordId: 'off-adj',
    businessDate: '2026-12-11',
    offsetMinutes: 60,
    reason: 'Old OT offset',
    createdAt: '2026-12-11T10:00:00.000Z',
    originalOtSnapshotMinutes: 60,
  };

  const officeRecords = [missingOut, overlapOff, adjOff];
  const wfhRecords = [invalidRange, overlapWfh];
  const todayKey = '2026-12-15';
  const refNowMs = Date.parse(vietnamWallTimeToUtcIso(todayKey, '12:00'));
  const officeDaily = groupOfficeByDate(officeRecords, [staleAdj], schedules, todayKey);
  const wfhDaily = groupWfhByDate(wfhRecords, todayKey);
  const overlaps = groupOverlapsByDate(officeRecords, wfhRecords, refNowMs);

  const snapshotBefore = JSON.stringify({ officeRecords, wfhRecords, staleAdj });
  const items = buildAttendanceAssistantItems(officeDaily, wfhDaily, overlaps);
  const snapshotAfter = JSON.stringify({ officeRecords, wfhRecords, staleAdj });

  // Read-only guarantee
  assert.equal(snapshotAfter, snapshotBefore);

  const kinds = new Set(items.map((i) => i.kind));
  assert.ok(kinds.has('missing_checkout'));
  assert.ok(kinds.has('invalid_range'));
  assert.ok(kinds.has('adjustment_review'));
  assert.ok(kinds.has('overlap'));
});

test('8. reminders default disabled, follow Office schedule, skip Sundays, ignore WFH, and deduplicate per day', () => {
  assert.equal(DEFAULT_REMINDER_PREFERENCES.checkInEnabled, false);
  assert.equal(DEFAULT_REMINDER_PREFERENCES.checkOutEnabled, false);
  assert.equal(DEFAULT_REMINDER_PREFERENCES.followOfficeSchedule, true);

  const sanitized = normalizeReminderPreferences({
    checkInEnabled: true,
    checkInTime: '99:99',
    checkOutTime: '18:30',
  });
  assert.equal(sanitized.checkInTime, '08:00');
  assert.equal(sanitized.checkOutTime, '18:30');

  const schedules = [
    makeSchedule({
      effectiveFrom: '2026-12-01',
      weekdayStart: '08:30',
      weekdayEnd: '17:30',
      saturdayStart: '08:00',
      saturdayEnd: '12:00',
    }),
  ];

  // Weekday vs Saturday vs Sunday schedule resolution
  assert.deepEqual(
    resolveEffectiveReminderTimes(
      { ...DEFAULT_REMINDER_PREFERENCES, checkInEnabled: true, checkOutEnabled: true },
      schedules,
      '2026-12-11',
      'fri',
    ),
    { isApplicableDay: true, checkInTime: '08:30', checkOutTime: '17:30', source: 'office_schedule' },
  );
  assert.deepEqual(
    resolveEffectiveReminderTimes(
      { ...DEFAULT_REMINDER_PREFERENCES, checkInEnabled: true, checkOutEnabled: true },
      schedules,
      '2026-12-12',
      'sat',
    ),
    { isApplicableDay: true, checkInTime: '08:00', checkOutTime: '12:00', source: 'office_schedule' },
  );
  assert.equal(
    resolveEffectiveReminderTimes(
      { ...DEFAULT_REMINDER_PREFERENCES, checkInEnabled: true, checkOutEnabled: true },
      schedules,
      '2026-12-13',
      'sun',
    ).isApplicableDay,
    false,
  );

  const prefs: ReminderPreferences = {
    checkInEnabled: true,
    checkOutEnabled: true,
    checkInTime: '08:00',
    checkOutTime: '17:00',
    followOfficeSchedule: true,
  };

  // Fires Check In on Friday at 08:35 VN when no Office record exists
  const dueIn = evaluateDueReminder({
    now: vietnamWallTimeToUtcIso('2026-12-11', '08:35'),
    prefs,
    officeSchedules: schedules,
    officeRecords: [],
    shownKeys: new Set(),
  });
  assert.equal(dueIn?.kind, 'check_in');
  assert.equal(dueIn?.dedupKey, '2026-12-11:check_in');
  assert.equal(dueIn?.targetTime, '08:30');

  // Deduplicated once shown
  assert.equal(
    evaluateDueReminder({
      now: vietnamWallTimeToUtcIso('2026-12-11', '08:45'),
      prefs,
      officeSchedules: schedules,
      officeRecords: [],
      shownKeys: new Set(['2026-12-11:check_in']),
    }),
    null,
  );

  // Never fires Check Out when no Office session is active today (WFH-only day)
  assert.equal(
    evaluateDueReminder({
      now: vietnamWallTimeToUtcIso('2026-12-11', '17:40'),
      prefs,
      officeSchedules: schedules,
      officeRecords: [],
      shownKeys: new Set(),
    }),
    null,
  );

  // Fires Check Out when Office session IS active today
  const dueOut = evaluateDueReminder({
    now: vietnamWallTimeToUtcIso('2026-12-11', '17:40'),
    prefs,
    officeSchedules: schedules,
    officeRecords: [makeOffice('off-open', '2026-12-11', '08:30', null)],
    shownKeys: new Set(),
  });
  assert.equal(dueOut?.kind, 'check_out');
  assert.equal(dueOut?.dedupKey, '2026-12-11:check_out');

  // Sunday skipped
  assert.equal(
    evaluateDueReminder({
      now: vietnamWallTimeToUtcIso('2026-12-13', '08:35'),
      prefs,
      officeSchedules: schedules,
      officeRecords: [],
      shownKeys: new Set(),
    }),
    null,
  );

  // Node has no Notification API -> safe 'unsupported'
  assert.equal(getBrowserNotificationState(), 'unsupported');

  // localStorage dedup persistence & 30-entry trimming
  const mem = new Map<string, string>();
  const storage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
  };
  const manyKeys = new Set(Array.from({ length: 40 }, (_, i) => `2026-12-${String(i).padStart(2, '0')}:check_in`));
  persistShownReminderKeys(manyKeys, storage);
  const loaded = loadShownReminderKeys(storage);
  assert.ok(mem.has(REMINDER_DEDUP_STORAGE_KEY));
  assert.equal(loaded.size, 30);
});

test('9. Vietnam business date remains Asia/Ho_Chi_Minh independent of OS timezone', () => {
  // 2026-12-31 18:30 UTC is 2027-01-01 01:30 in Vietnam (UTC+7)
  const instant = '2026-12-31T18:30:00.000Z';
  assert.equal(getVietnamDateKey(instant), '2027-01-01');
  const preview = buildManualSessionPreview(
    {
      recordType: 'wfh',
      checkInAt: instant,
      checkOutAt: '2026-12-31T20:00:00.000Z',
    },
    [],
    [],
    [makeSchedule()],
  );
  assert.equal(preview.businessDate, '2027-01-01');
  assert.equal(preview.wfhCalc?.actualWorkedMinutes, 90);
});

test('10. Vietnamese and English dictionaries maintain exact recursive key parity', () => {
  const viKeys = collectKeyPaths(vi as unknown as Record<string, unknown>);
  const enKeys = collectKeyPaths(en as unknown as Record<string, unknown>);
  assert.deepEqual(viKeys, enKeys);
});

test('11. manual-addition audit timestamp reuses createdAt, stays distinct from checkIn/checkOut, survives corrections, and leaves legacy records untouched', async () => {
  const { stores, db, tx } = createV3DatabaseFixture();
  const legacyOffice = makeOffice('off-legacy', '2026-12-01', '08:00', '17:00');
  const legacyCreatedAt = legacyOffice.createdAt;
  stores.get(STORE_NAMES.officeRecords)!.add(legacyOffice as unknown as Record<string, unknown>);

  // Upgrade v3 -> v4 and confirm reopen at v4 leaves all records identical
  applySchemaMigrations(db, 3, 4, tx);
  applySchemaMigrations(db, 4, 4, tx);
  assert.equal(stores.get(STORE_NAMES.officeRecords)!.rows.size, 1);
  assert.deepEqual(stores.get(STORE_NAMES.officeRecords)!.rows.get('off-legacy'), legacyOffice);
  assert.equal(
    (stores.get(STORE_NAMES.officeRecords)!.rows.get('off-legacy') as Record<string, unknown>).origin,
    undefined,
  );
  assert.equal(
    (stores.get(STORE_NAMES.officeRecords)!.rows.get('off-legacy') as Record<string, unknown>).createdAt,
    legacyCreatedAt,
  );

  // Wire a minimal async IndexedDB transaction adapter so real service functions run
  const makeDbWithTx = () => ({
    transaction: (_names: string | string[], _mode?: IDBTransactionMode) => {
      const fakeTx: {
        oncomplete: null | (() => void);
        onerror: null | (() => void);
        onabort: null | (() => void);
        error: null;
        objectStore: (name: string) => unknown;
      } = {
        oncomplete: null,
        onerror: null,
        onabort: null,
        error: null,
        objectStore: (name: string) => {
          const store = stores.get(name)!;
          return {
            getAll: () => store.getAll(),
            get: (key: string) => store.get(key),
            put: (value: Record<string, unknown>) => {
              const req = store.put(value);
              queueMicrotask(() => fakeTx.oncomplete?.());
              return req;
            },
          };
        },
      };
      return fakeTx as unknown as IDBTransaction;
    },
  });

  const prevWindow = (globalThis as { window?: unknown }).window;
  const fakeWindow = {
    indexedDB: {
      open: () => {
        const openReq: {
          result: unknown;
          error: null;
          onupgradeneeded: null | ((e: unknown) => void);
          onblocked: null | (() => void);
          onerror: null | (() => void);
          onsuccess: null | (() => void);
        } = {
          result: Object.assign(makeDbWithTx(), {
            close: () => {},
            onversionchange: null,
          }),
          error: null,
          onupgradeneeded: null,
          onblocked: null,
          onerror: null,
          onsuccess: null,
        };
        queueMicrotask(() => openReq.onsuccess?.());
        return openReq;
      },
    },
  };
  (globalThis as { window?: unknown }).window = fakeWindow;

  try {
    const { closeDatabase } = await import('../db/database.ts');
    const {
      addManualOfficeSession,
      addManualWfhSession,
      correctOfficeRecord,
      correctWfhRecord,
    } = await import('../services/attendanceService.ts');
    closeDatabase();

    // Historical date far in the past so createdAt is unambiguously distinct from checkInAt/checkOutAt
    const histIn = vietnamWallTimeToUtcIso('2026-11-10', '08:00');
    const histOut = vietnamWallTimeToUtcIso('2026-11-10', '12:00');
    const beforeOfficeMs = Date.now();
    const addedOffice = await addManualOfficeSession({
      id: 'off-manual-1',
      checkInAt: histIn,
      checkOutAt: histOut,
      note: 'Missed morning shift',
    });
    const afterOfficeMs = Date.now();

    assert.equal(addedOffice.ok, true);
    if (!addedOffice.ok) return;
    assert.equal(addedOffice.data.origin, 'manual_addition');
    assert.equal(addedOffice.data.checkInAt, histIn);
    assert.equal(addedOffice.data.checkOutAt, histOut);
    const createdOfficeMs = Date.parse(addedOffice.data.createdAt);
    assert.ok(createdOfficeMs >= beforeOfficeMs && createdOfficeMs <= afterOfficeMs);
    assert.notEqual(addedOffice.data.createdAt, histIn);
    assert.notEqual(addedOffice.data.createdAt, histOut);

    // Later correction must preserve origin, createdAt, and original timestamps in correctionHistory
    const correctedOut = vietnamWallTimeToUtcIso('2026-11-10', '12:30');
    const correctedOffice = await correctOfficeRecord('off-manual-1', {
      checkInAt: histIn,
      checkOutAt: correctedOut,
      note: 'Adjusted end time',
      reason: 'Left 30m later',
    });
    assert.equal(correctedOffice.ok, true);
    if (!correctedOffice.ok) return;
    assert.equal(correctedOffice.data.origin, 'manual_addition');
    assert.equal(correctedOffice.data.createdAt, addedOffice.data.createdAt);
    assert.equal(correctedOffice.data.correctionHistory.length, 1);
    assert.equal(correctedOffice.data.correctionHistory[0].originalCheckInAt, histIn);
    assert.equal(correctedOffice.data.correctionHistory[0].originalCheckOutAt, histOut);
    assert.equal(correctedOffice.data.correctionHistory[0].correctedCheckOutAt, correctedOut);

    // Manual WFH session follows the exact same audit timestamp contract
    const wfhIn = vietnamWallTimeToUtcIso('2026-11-10', '14:00');
    const wfhOut = vietnamWallTimeToUtcIso('2026-11-10', '16:00');
    const beforeWfhMs = Date.now();
    const addedWfh = await addManualWfhSession({
      id: 'wfh-manual-1',
      checkInAt: wfhIn,
      checkOutAt: wfhOut,
      note: 'Afternoon remote work',
    });
    const afterWfhMs = Date.now();

    assert.equal(addedWfh.ok, true);
    if (!addedWfh.ok) return;
    assert.equal(addedWfh.data.origin, 'manual_addition');
    const createdWfhMs = Date.parse(addedWfh.data.createdAt);
    assert.ok(createdWfhMs >= beforeWfhMs && createdWfhMs <= afterWfhMs);
    assert.notEqual(addedWfh.data.createdAt, wfhIn);

    const correctedWfh = await correctWfhRecord('wfh-manual-1', {
      checkInAt: wfhIn,
      checkOutAt: vietnamWallTimeToUtcIso('2026-11-10', '16:15'),
      note: 'Updated remote end',
      reason: 'Extended call 15m',
    });
    assert.equal(correctedWfh.ok, true);
    if (!correctedWfh.ok) return;
    assert.equal(correctedWfh.data.origin, 'manual_addition');
    assert.equal(correctedWfh.data.createdAt, addedWfh.data.createdAt);
    assert.equal(correctedWfh.data.correctionHistory.length, 1);
    assert.equal(correctedWfh.data.correctionHistory[0].originalCheckOutAt, wfhOut);

    closeDatabase();
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});
