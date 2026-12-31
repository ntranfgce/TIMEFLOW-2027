import { DEFAULT_OFFICE_SCHEDULE } from '../types/navigation';
import { normalizeWorkingDays } from '../utils/scheduleResolver';
import { getVietnamDateKey } from '../utils/vietnamTime';
import type {
  AppSettingsRecord,
  OfficeAttendanceRecord,
  OfficeScheduleVersion,
} from './types';

export const DATABASE_NAME = 'timeflow_2027_db';
export const DATABASE_SCHEMA_VERSION = 4;

export const BASELINE_SCHEDULE_ID = 'sch_baseline_v2';

export const STORE_NAMES = {
  // v1 legacy stores (preserved intact)
  attendanceRecords: 'attendance_records',
  appSettings: 'app_settings',
  meta: 'schema_meta',
  // v2 M2 attendance core stores
  officeRecords: 'office_records',
  wfhRecords: 'wfh_records',
  attendanceAdjustments: 'attendance_adjustments',
  dayMarkers: 'day_markers',
  // v3 effective-dated Office schedules store
  officeSchedules: 'office_schedules',
} as const;

export type StoreName = (typeof STORE_NAMES)[keyof typeof STORE_NAMES];

export const ALL_STORE_NAMES: readonly StoreName[] = [
  STORE_NAMES.attendanceRecords,
  STORE_NAMES.appSettings,
  STORE_NAMES.meta,
  STORE_NAMES.officeRecords,
  STORE_NAMES.wfhRecords,
  STORE_NAMES.attendanceAdjustments,
  STORE_NAMES.dayMarkers,
  STORE_NAMES.officeSchedules,
];

interface IndexDefinition {
  name: string;
  keyPath: string;
  options: IDBIndexParameters;
}

interface StoreDefinition {
  name: StoreName;
  options: IDBObjectStoreParameters;
  indexes: readonly IndexDefinition[];
}

export const V1_STORE_DEFINITIONS: readonly StoreDefinition[] = [
  {
    name: STORE_NAMES.attendanceRecords,
    options: { keyPath: 'id' },
    indexes: [
      { name: 'by_date', keyPath: 'date', options: { unique: true } },
      { name: 'by_status', keyPath: 'status', options: { unique: false } },
      { name: 'by_updatedAt', keyPath: 'updatedAt', options: { unique: false } },
    ],
  },
  {
    name: STORE_NAMES.appSettings,
    options: { keyPath: 'id' },
    indexes: [],
  },
  {
    name: STORE_NAMES.meta,
    options: { keyPath: 'key' },
    indexes: [],
  },
];

export const V2_STORE_DEFINITIONS: readonly StoreDefinition[] = [
  {
    name: STORE_NAMES.officeRecords,
    options: { keyPath: 'id' },
    indexes: [
      { name: 'by_date', keyPath: 'businessDate', options: { unique: false } },
      { name: 'by_status', keyPath: 'status', options: { unique: false } },
      { name: 'by_updatedAt', keyPath: 'updatedAt', options: { unique: false } },
    ],
  },
  {
    name: STORE_NAMES.wfhRecords,
    options: { keyPath: 'id' },
    indexes: [
      { name: 'by_date', keyPath: 'businessDate', options: { unique: false } },
      { name: 'by_status', keyPath: 'status', options: { unique: false } },
      { name: 'by_updatedAt', keyPath: 'updatedAt', options: { unique: false } },
    ],
  },
  {
    name: STORE_NAMES.attendanceAdjustments,
    options: { keyPath: 'id' },
    indexes: [
      {
        name: 'by_recordId',
        keyPath: 'officeRecordId',
        options: { unique: false },
      },
      { name: 'by_date', keyPath: 'businessDate', options: { unique: false } },
    ],
  },
  {
    name: STORE_NAMES.dayMarkers,
    options: { keyPath: 'date' },
    indexes: [{ name: 'by_kind', keyPath: 'kind', options: { unique: false } }],
  },
];

export const V3_STORE_DEFINITIONS: readonly StoreDefinition[] = [
  {
    name: STORE_NAMES.officeSchedules,
    options: { keyPath: 'id' },
    indexes: [
      {
        name: 'by_effectiveFrom',
        keyPath: 'effectiveFrom',
        options: { unique: false },
      },
      { name: 'by_updatedAt', keyPath: 'updatedAt', options: { unique: false } },
    ],
  },
];

export const STORE_DEFINITIONS: readonly StoreDefinition[] = [
  ...V1_STORE_DEFINITIONS,
  ...V2_STORE_DEFINITIONS,
  ...V3_STORE_DEFINITIONS,
];

function ensureStores(
  db: IDBDatabase,
  definitions: readonly StoreDefinition[],
): void {
  for (const storeDef of definitions) {
    if (!db.objectStoreNames.contains(storeDef.name)) {
      const store = db.createObjectStore(storeDef.name, storeDef.options);
      for (const indexDef of storeDef.indexes) {
        store.createIndex(indexDef.name, indexDef.keyPath, indexDef.options);
      }
    }
  }
}

/**
 * Pure builder for the single v2 -> v3 baseline OfficeScheduleVersion.
 * Preserves the exact persisted legacy schedule (including custom breakStart/breakEnd).
 * Uses DEFAULT_OFFICE_SCHEDULE only when no legacy schedule exists.
 */
export function buildMigratedBaselineSchedule(
  legacySettings: AppSettingsRecord | null | undefined,
  officeRecords: readonly Pick<OfficeAttendanceRecord, 'businessDate'>[],
  nowIso = new Date().toISOString(),
): OfficeScheduleVersion {
  const validDates = officeRecords
    .map((r) => r.businessDate)
    .filter((d): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort((a, b) => a.localeCompare(b));

  const effectiveFrom =
    validDates.length > 0 ? validDates[0] : getVietnamDateKey(nowIso);

  const legacy = legacySettings?.officeSchedule;
  const source = legacy ?? DEFAULT_OFFICE_SCHEDULE;

  return {
    id: BASELINE_SCHEDULE_ID,
    effectiveFrom,
    effectiveTo: null,
    weekdayStart: source.weekdayStart,
    weekdayEnd: source.weekdayEnd,
    saturdayStart: source.saturdayStart,
    saturdayEnd: source.saturdayEnd,
    workingDays: normalizeWorkingDays(legacySettings?.workingDays),
    breakStart: source.breakStart,
    breakEnd: source.breakEnd,
    timezone: 'Asia/Ho_Chi_Minh',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Seeds exactly one baseline schedule inside the active versionchange transaction
 * using pure IndexedDB callbacks (no Promises / no await).
 * Any failure aborts the transaction so the upgrade rolls back atomically.
 */
function seedBaselineOfficeScheduleInTx(tx: IDBTransaction): void {
  const abortTx = () => {
    try {
      tx.abort();
    } catch {
      // Ignore if transaction is already aborting/aborted.
    }
  };

  const schedStore = tx.objectStore(STORE_NAMES.officeSchedules);
  const countReq = schedStore.count();

  countReq.onerror = abortTx;
  countReq.onsuccess = () => {
    if (countReq.result > 0) {
      return;
    }

    const settingsStore = tx.objectStore(STORE_NAMES.appSettings);
    const officeStore = tx.objectStore(STORE_NAMES.officeRecords);

    let settingsDone = false;
    let officeDone = false;
    let legacySettings: AppSettingsRecord | undefined;
    let officeRecords: OfficeAttendanceRecord[] = [];

    const tryWriteBaseline = () => {
      if (!settingsDone || !officeDone) {
        return;
      }
      try {
        const baseline = buildMigratedBaselineSchedule(
          legacySettings,
          officeRecords,
          new Date().toISOString(),
        );
        const putReq = schedStore.put(baseline);
        putReq.onerror = abortTx;
      } catch {
        abortTx();
      }
    };

    const settingsReq = settingsStore.get('default');
    settingsReq.onerror = abortTx;
    settingsReq.onsuccess = () => {
      legacySettings = settingsReq.result as AppSettingsRecord | undefined;
      settingsDone = true;
      tryWriteBaseline();
    };

    const officeReq = officeStore.getAll();
    officeReq.onerror = abortTx;
    officeReq.onsuccess = () => {
      officeRecords = (officeReq.result as OfficeAttendanceRecord[] | undefined) ?? [];
      officeDone = true;
      tryWriteBaseline();
    };
  };
}

/**
 * Replaces the legacy unique `by_date` index on `office_records` with a non-unique
 * `by_date` index inside the active `versionchange` transaction.
 * All stored records, IDs, timestamps, adjustments, and histories are preserved untouched.
 */
function upgradeOfficeDateIndexToNonUnique(tx: IDBTransaction): void {
  const officeStore = tx.objectStore(STORE_NAMES.officeRecords);
  if (officeStore.indexNames.contains('by_date')) {
    const existingIndex = officeStore.index('by_date');
    if (existingIndex.unique) {
      officeStore.deleteIndex('by_date');
      officeStore.createIndex('by_date', 'businessDate', { unique: false });
    }
    return;
  }
  officeStore.createIndex('by_date', 'businessDate', { unique: false });
}

/**
 * Incremental versioned IndexedDB migration pipeline.
 * - v0 -> v1: creates M1 baseline stores.
 * - v1 -> v2: adds M2 stores for Office, WFH, manual adjustments, and day markers.
 * - v2 -> v3: adds `office_schedules` and seeds one baseline schedule atomically
 *   in the same versionchange transaction without modifying any existing records.
 * - v3 -> v4: replaces `office_records.by_date` unique index with a non-unique index
 *   to allow multiple independent Office sessions per business date while preserving
 *   all existing records, IDs, and metadata untouched.
 */
export function applySchemaMigrations(
  db: IDBDatabase,
  oldVersion: number,
  _newVersion: number | null,
  transaction?: IDBTransaction,
): void {
  if (oldVersion < 1) {
    ensureStores(db, V1_STORE_DEFINITIONS);
  }
  if (oldVersion < 2) {
    ensureStores(db, V2_STORE_DEFINITIONS);
  }
  if (oldVersion < 3) {
    ensureStores(db, V3_STORE_DEFINITIONS);
    if (transaction) {
      seedBaselineOfficeScheduleInTx(transaction);
    }
  }
  if (oldVersion < 4 && transaction) {
    upgradeOfficeDateIndexToNonUnique(transaction);
  }
}
