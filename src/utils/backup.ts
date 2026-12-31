import {
  ALL_STORE_NAMES,
  DATABASE_NAME,
  DATABASE_SCHEMA_VERSION,
  STORE_NAMES,
  type StoreName,
} from '../db/schema';

export const BACKUP_APP_NAME = 'TIMEFLOW 2027';
export const BACKUP_VERSION = 1;
export const BACKUP_CHECKSUM_ALGORITHM = 'SHA-256';
export const MAX_BACKUP_FILE_BYTES = 25 * 1024 * 1024; // 25 MB safety limit
export const LAST_BACKUP_STORAGE_KEY = 'timeflow_2027_last_backup_at_v1';

export type BackupStoreDataMap = Record<StoreName, Record<string, unknown>[]>;

export interface BackupEnvelope {
  app: typeof BACKUP_APP_NAME;
  backupVersion: typeof BACKUP_VERSION;
  databaseName: typeof DATABASE_NAME;
  databaseSchemaVersion: number;
  createdAt: string;
  checksumAlgorithm: typeof BACKUP_CHECKSUM_ALGORITHM;
  checksum: string;
  stores: BackupStoreDataMap;
}

export type BackupValidationErrorCode =
  | 'FILE_TOO_LARGE'
  | 'INVALID_JSON'
  | 'INVALID_ENVELOPE'
  | 'UNKNOWN_APP'
  | 'UNSUPPORTED_BACKUP_VERSION'
  | 'UNKNOWN_DATABASE'
  | 'FUTURE_SCHEMA_VERSION'
  | 'UNSUPPORTED_SCHEMA_VERSION'
  | 'CRYPTO_UNAVAILABLE'
  | 'UNSUPPORTED_CHECKSUM'
  | 'CHECKSUM_MISMATCH'
  | 'MISSING_STORE'
  | 'INVALID_STORE_DATA'
  | 'INVALID_RECORD'
  | 'DUPLICATE_PRIMARY_KEY'
  | 'DUPLICATE_UNIQUE_KEY';

export interface BackupValidationError {
  code: BackupValidationErrorCode;
  detail?: string;
}

export interface BackupValidationSuccess {
  ok: true;
  envelope: BackupEnvelope;
  counts: Record<StoreName, number>;
  totalRecords: number;
}

export type BackupValidationResult =
  | BackupValidationSuccess
  | { ok: false; errors: BackupValidationError[] };

const STORE_PRIMARY_KEYS: Record<StoreName, string> = {
  [STORE_NAMES.attendanceRecords]: 'id',
  [STORE_NAMES.appSettings]: 'id',
  [STORE_NAMES.meta]: 'key',
  [STORE_NAMES.officeRecords]: 'id',
  [STORE_NAMES.wfhRecords]: 'id',
  [STORE_NAMES.attendanceAdjustments]: 'id',
  [STORE_NAMES.dayMarkers]: 'date',
  [STORE_NAMES.officeSchedules]: 'id',
};

const DATE_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const HEX_SHA256_RE = /^[a-f0-9]{64}$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isValidIsoTimestamp(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && !Number.isNaN(Date.parse(value));
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Recursively sorts object keys for deterministic cross-runtime canonical JSON serialization.
 * Never mutates the original value.
 */
export function canonicalizeForChecksum(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeForChecksum(item));
  }
  if (isPlainObject(value)) {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      if (value[key] !== undefined) {
        sorted[key] = canonicalizeForChecksum(value[key]);
      }
    }
    return sorted;
  }
  return value;
}

/**
 * Serializes the exact backup payload covered by SHA-256 (excludes the `checksum` field itself).
 */
export function serializeChecksumPayload(
  envelopeWithoutChecksum: Omit<BackupEnvelope, 'checksum'>,
): string {
  return JSON.stringify(canonicalizeForChecksum(envelopeWithoutChecksum));
}

export async function computeSha256Hex(payloadText: string): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle || typeof subtle.digest !== 'function') {
    return null;
  }
  const encoded = new TextEncoder().encode(payloadText);
  const hashBuffer = await subtle.digest('SHA-256', encoded);
  const hashBytes = new Uint8Array(hashBuffer);
  let hex = '';
  for (let i = 0; i < hashBytes.length; i += 1) {
    hex += hashBytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export async function createSignedBackupEnvelope(
  stores: BackupStoreDataMap,
  createdAt = new Date().toISOString(),
): Promise<{ ok: true; envelope: BackupEnvelope; json: string } | { ok: false; error: BackupValidationError }> {
  const orderedStores = {} as BackupStoreDataMap;
  for (const name of ALL_STORE_NAMES) {
    const list = stores[name] ?? [];
    if (!Array.isArray(list)) {
      return { ok: false, error: { code: 'INVALID_STORE_DATA', detail: name } };
    }
    orderedStores[name] = list;
  }

  const unsigned: Omit<BackupEnvelope, 'checksum'> = {
    app: BACKUP_APP_NAME,
    backupVersion: BACKUP_VERSION,
    databaseName: DATABASE_NAME,
    databaseSchemaVersion: DATABASE_SCHEMA_VERSION,
    createdAt,
    checksumAlgorithm: BACKUP_CHECKSUM_ALGORITHM,
    stores: orderedStores,
  };

  const canonicalPayload = serializeChecksumPayload(unsigned);
  const checksum = await computeSha256Hex(canonicalPayload);
  if (!checksum) {
    return {
      ok: false,
      error: {
        code: 'CRYPTO_UNAVAILABLE',
        detail: 'Web Crypto API (crypto.subtle.digest) is unavailable in this runtime.',
      },
    };
  }

  const envelope: BackupEnvelope = {
    ...unsigned,
    checksum,
  };

  return {
    ok: true,
    envelope,
    json: JSON.stringify(envelope, null, 2),
  };
}

function validateStoreRecord(
  storeName: StoreName,
  record: Record<string, unknown>,
): string | null {
  const pkField = STORE_PRIMARY_KEYS[storeName];
  if (!isNonEmptyString(record[pkField])) {
    return `Missing primary key "${pkField}"`;
  }

  switch (storeName) {
    case STORE_NAMES.officeRecords:
    case STORE_NAMES.wfhRecords: {
      const expectedType =
        storeName === STORE_NAMES.officeRecords ? 'office' : 'wfh';
      if (record.recordType !== expectedType) {
        return `Invalid recordType (expected "${expectedType}")`;
      }
      if (typeof record.businessDate !== 'string' || !DATE_KEY_RE.test(record.businessDate)) {
        return 'Invalid businessDate';
      }
      if (!isValidIsoTimestamp(record.checkInAt)) {
        return 'Invalid checkInAt';
      }
      if (record.checkOutAt !== null && !isValidIsoTimestamp(record.checkOutAt)) {
        return 'Invalid checkOutAt';
      }
      if (
        record.status !== 'working' &&
        record.status !== 'completed' &&
        record.status !== 'incomplete'
      ) {
        return 'Invalid session status';
      }
      if (!Array.isArray(record.correctionHistory)) {
        return 'Missing correctionHistory array';
      }
      if (!isValidIsoTimestamp(record.createdAt) || !isValidIsoTimestamp(record.updatedAt)) {
        return 'Invalid createdAt/updatedAt';
      }
      return null;
    }

    case STORE_NAMES.attendanceAdjustments: {
      if (!isNonEmptyString(record.officeRecordId)) {
        return 'Missing officeRecordId';
      }
      if (typeof record.businessDate !== 'string' || !DATE_KEY_RE.test(record.businessDate)) {
        return 'Invalid businessDate';
      }
      if (typeof record.offsetMinutes !== 'number' || !Number.isFinite(record.offsetMinutes) || record.offsetMinutes <= 0) {
        return 'Invalid offsetMinutes';
      }
      if (typeof record.originalOtSnapshotMinutes !== 'number' || !Number.isFinite(record.originalOtSnapshotMinutes)) {
        return 'Invalid originalOtSnapshotMinutes';
      }
      if (!isValidIsoTimestamp(record.createdAt)) {
        return 'Invalid createdAt';
      }
      return null;
    }

    case STORE_NAMES.dayMarkers: {
      if (typeof record.date !== 'string' || !DATE_KEY_RE.test(record.date)) {
        return 'Invalid marker date';
      }
      if (record.kind !== 'holiday' && record.kind !== 'leave') {
        return 'Invalid marker kind';
      }
      if (!isValidIsoTimestamp(record.updatedAt)) {
        return 'Invalid updatedAt';
      }
      return null;
    }

    case STORE_NAMES.officeSchedules: {
      if (typeof record.effectiveFrom !== 'string' || !DATE_KEY_RE.test(record.effectiveFrom)) {
        return 'Invalid effectiveFrom';
      }
      if (record.effectiveTo !== null && (typeof record.effectiveTo !== 'string' || !DATE_KEY_RE.test(record.effectiveTo))) {
        return 'Invalid effectiveTo';
      }
      if (!Array.isArray(record.workingDays)) {
        return 'Invalid workingDays array';
      }
      if (!isValidIsoTimestamp(record.createdAt) || !isValidIsoTimestamp(record.updatedAt)) {
        return 'Invalid createdAt/updatedAt';
      }
      return null;
    }

    case STORE_NAMES.appSettings: {
      if (record.language !== 'vi' && record.language !== 'en') {
        return 'Invalid settings language';
      }
      if (!isValidIsoTimestamp(record.updatedAt)) {
        return 'Invalid settings updatedAt';
      }
      return null;
    }

    case STORE_NAMES.meta: {
      if (typeof record.schemaVersion !== 'number' || !Number.isFinite(record.schemaVersion)) {
        return 'Invalid schemaVersion';
      }
      if (!isValidIsoTimestamp(record.initializedAt) || !isValidIsoTimestamp(record.lastOpenedAt)) {
        return 'Invalid schema_meta timestamps';
      }
      return null;
    }

    case STORE_NAMES.attendanceRecords: {
      if (typeof record.date !== 'string' || !DATE_KEY_RE.test(record.date)) {
        return 'Invalid legacy attendance date';
      }
      return null;
    }

    default:
      return null;
  }
}

export function buildBackupFilename(createdAtIso: string): string {
  const datePart = isValidIsoTimestamp(createdAtIso)
    ? new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date(createdAtIso))
    : 'export';
  return `TIMEFLOW_2027_Backup_${datePart}.json`;
}

export async function validateBackupJson(
  rawText: string,
  byteLength = new TextEncoder().encode(rawText).byteLength,
): Promise<BackupValidationResult> {
  const errors: BackupValidationError[] = [];

  if (byteLength > MAX_BACKUP_FILE_BYTES) {
    return {
      ok: false,
      errors: [
        {
          code: 'FILE_TOO_LARGE',
          detail: `${(byteLength / (1024 * 1024)).toFixed(1)} MB > 25 MB`,
        },
      ],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      errors: [{ code: 'INVALID_JSON' }],
    };
  }

  if (!isPlainObject(parsed)) {
    return {
      ok: false,
      errors: [{ code: 'INVALID_ENVELOPE' }],
    };
  }

  if (parsed.app !== BACKUP_APP_NAME) {
    errors.push({ code: 'UNKNOWN_APP', detail: String(parsed.app ?? '') });
  }

  if (parsed.backupVersion !== BACKUP_VERSION) {
    errors.push({
      code: 'UNSUPPORTED_BACKUP_VERSION',
      detail: String(parsed.backupVersion ?? ''),
    });
  }

  if (parsed.databaseName !== DATABASE_NAME) {
    errors.push({
      code: 'UNKNOWN_DATABASE',
      detail: String(parsed.databaseName ?? ''),
    });
  }

  if (typeof parsed.databaseSchemaVersion !== 'number') {
    errors.push({ code: 'UNSUPPORTED_SCHEMA_VERSION', detail: String(parsed.databaseSchemaVersion ?? '') });
  } else if (parsed.databaseSchemaVersion > DATABASE_SCHEMA_VERSION) {
    errors.push({
      code: 'FUTURE_SCHEMA_VERSION',
      detail: `v${parsed.databaseSchemaVersion} > v${DATABASE_SCHEMA_VERSION}`,
    });
  } else if (parsed.databaseSchemaVersion !== DATABASE_SCHEMA_VERSION) {
    errors.push({
      code: 'UNSUPPORTED_SCHEMA_VERSION',
      detail: `v${parsed.databaseSchemaVersion} (expected v${DATABASE_SCHEMA_VERSION})`,
    });
  }

  if (!isValidIsoTimestamp(parsed.createdAt)) {
    errors.push({ code: 'INVALID_ENVELOPE', detail: 'Invalid createdAt' });
  }

  if (parsed.checksumAlgorithm !== BACKUP_CHECKSUM_ALGORITHM) {
    errors.push({
      code: 'UNSUPPORTED_CHECKSUM',
      detail: String(parsed.checksumAlgorithm ?? ''),
    });
  }

  if (typeof parsed.checksum !== 'string' || !HEX_SHA256_RE.test(parsed.checksum)) {
    errors.push({ code: 'CHECKSUM_MISMATCH', detail: 'Invalid checksum format' });
  }

  if (!isPlainObject(parsed.stores)) {
    errors.push({ code: 'INVALID_STORE_DATA', detail: 'stores must be an object' });
    return { ok: false, errors };
  }

  // Stop early if envelope/version mismatch already occurred
  const counts = {} as Record<StoreName, number>;
  let totalRecords = 0;

  for (const storeName of ALL_STORE_NAMES) {
    if (!(storeName in parsed.stores)) {
      errors.push({ code: 'MISSING_STORE', detail: storeName });
      continue;
    }
    const list = parsed.stores[storeName];
    if (!Array.isArray(list)) {
      errors.push({ code: 'INVALID_STORE_DATA', detail: storeName });
      continue;
    }

    const pkField = STORE_PRIMARY_KEYS[storeName];
    const seenPks = new Set<string>();
    const seenLegacyDates = new Set<string>();

    for (let i = 0; i < list.length; i += 1) {
      const item = list[i];
      if (!isPlainObject(item)) {
        errors.push({
          code: 'INVALID_RECORD',
          detail: `${storeName}[${i}]: not an object`,
        });
        continue;
      }

      const recordErr = validateStoreRecord(storeName, item);
      if (recordErr) {
        errors.push({
          code: 'INVALID_RECORD',
          detail: `${storeName}[${i}]: ${recordErr}`,
        });
        continue;
      }

      const pk = String(item[pkField]);
      if (seenPks.has(pk)) {
        errors.push({
          code: 'DUPLICATE_PRIMARY_KEY',
          detail: `${storeName}: ${pk}`,
        });
      } else {
        seenPks.add(pk);
      }

      // Enforce legacy v1 unique index on attendance_records.by_date
      if (storeName === STORE_NAMES.attendanceRecords) {
        const legacyDate = String(item.date);
        if (seenLegacyDates.has(legacyDate)) {
          errors.push({
            code: 'DUPLICATE_UNIQUE_KEY',
            detail: `${storeName}.date: ${legacyDate}`,
          });
        } else {
          seenLegacyDates.add(legacyDate);
        }
      }
    }

    counts[storeName] = list.length;
    totalRecords += list.length;
  }

  // Verify SHA-256 checksum over canonicalized payload (excluding `checksum`)
  if (
    parsed.checksumAlgorithm === BACKUP_CHECKSUM_ALGORITHM &&
    typeof parsed.checksum === 'string' &&
    HEX_SHA256_RE.test(parsed.checksum) &&
    !errors.some((e) => e.code === 'MISSING_STORE' || e.code === 'INVALID_STORE_DATA')
  ) {
    const unsignedPayload: Omit<BackupEnvelope, 'checksum'> = {
      app: parsed.app as typeof BACKUP_APP_NAME,
      backupVersion: parsed.backupVersion as typeof BACKUP_VERSION,
      databaseName: parsed.databaseName as typeof DATABASE_NAME,
      databaseSchemaVersion: parsed.databaseSchemaVersion as number,
      createdAt: parsed.createdAt as string,
      checksumAlgorithm: BACKUP_CHECKSUM_ALGORITHM,
      stores: parsed.stores as BackupStoreDataMap,
    };
    const canonical = serializeChecksumPayload(unsignedPayload);
    const actualChecksum = await computeSha256Hex(canonical);
    if (!actualChecksum) {
      errors.push({
        code: 'CRYPTO_UNAVAILABLE',
        detail: 'Web Crypto API (crypto.subtle.digest) is unavailable.',
      });
    } else if (actualChecksum !== parsed.checksum) {
      errors.push({
        code: 'CHECKSUM_MISMATCH',
        detail: 'SHA-256 integrity verification failed.',
      });
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  // Build normalized envelope with strictly known stores only (drops unexpected extra properties safely)
  const cleanStores = {} as BackupStoreDataMap;
  for (const storeName of ALL_STORE_NAMES) {
    cleanStores[storeName] = parsed.stores[storeName] as Record<string, unknown>[];
  }

  return {
    ok: true,
    envelope: {
      app: BACKUP_APP_NAME,
      backupVersion: BACKUP_VERSION,
      databaseName: DATABASE_NAME,
      databaseSchemaVersion: parsed.databaseSchemaVersion as number,
      createdAt: parsed.createdAt as string,
      checksumAlgorithm: BACKUP_CHECKSUM_ALGORITHM,
      checksum: parsed.checksum as string,
      stores: cleanStores,
    },
    counts,
    totalRecords,
  };
}

export function loadLastBackupAt(storage?: Pick<Storage, 'getItem'>): string | null {
  try {
    const store =
      storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!store) return null;
    const raw = store.getItem(LAST_BACKUP_STORAGE_KEY);
    return isValidIsoTimestamp(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function persistLastBackupAt(
  iso: string,
  storage?: Pick<Storage, 'setItem'>,
): void {
  try {
    const store =
      storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!store) return;
    store.setItem(LAST_BACKUP_STORAGE_KEY, iso);
  } catch {
    // Ignore storage quota or private-browsing failures.
  }
}
