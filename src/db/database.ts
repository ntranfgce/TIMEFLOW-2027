import {
  ALL_STORE_NAMES,
  applySchemaMigrations,
  DATABASE_NAME,
  DATABASE_SCHEMA_VERSION,
  STORE_NAMES,
} from './schema';
import type {
  DatabaseError,
  DatabaseInitResult,
  SchemaMetaRecord,
} from './types';

const SCHEMA_META_KEY = 'primary';

let cachedConnection: IDBDatabase | null = null;
let initPromise: Promise<DatabaseInitResult> | null = null;

function createError(
  code: DatabaseError['code'],
  message: string,
  cause?: unknown,
): DatabaseError {
  return cause === undefined ? { code, message } : { code, message, cause };
}

function isIndexedDbSupported(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      typeof window.indexedDB !== 'undefined' &&
      window.indexedDB !== null
    );
  } catch {
    return false;
  }
}

function recordSchemaMetadata(
  db: IDBDatabase,
  upgradedFromVersion: number | null,
): Promise<SchemaMetaRecord> {
  return new Promise((resolve, reject) => {
    const now = new Date().toISOString();
    let transaction: IDBTransaction;
    try {
      transaction = db.transaction(STORE_NAMES.meta, 'readwrite');
    } catch (err) {
      reject(err);
      return;
    }

    const store = transaction.objectStore(STORE_NAMES.meta);
    const getRequest = store.get(SCHEMA_META_KEY);

    let resultRecord: SchemaMetaRecord = {
      key: SCHEMA_META_KEY,
      schemaVersion: DATABASE_SCHEMA_VERSION,
      initializedAt: now,
      lastOpenedAt: now,
    };

    getRequest.onsuccess = () => {
      const existing = getRequest.result as SchemaMetaRecord | undefined;
      if (existing) {
        const migratedFrom =
          upgradedFromVersion !== null && upgradedFromVersion > 0
            ? upgradedFromVersion
            : existing.migratedFromVersion;
        resultRecord = {
          ...existing,
          schemaVersion: DATABASE_SCHEMA_VERSION,
          lastOpenedAt: now,
          ...(migratedFrom !== undefined
            ? { migratedFromVersion: migratedFrom }
            : {}),
        };
      }
      store.put(resultRecord);
    };

    getRequest.onerror = () => {
      reject(getRequest.error ?? new Error('Failed to read schema metadata.'));
    };

    transaction.oncomplete = () => resolve(resultRecord);
    transaction.onerror = () => {
      reject(
        transaction.error ?? new Error('Schema metadata transaction failed.'),
      );
    };
    transaction.onabort = () => {
      reject(
        transaction.error ?? new Error('Schema metadata transaction aborted.'),
      );
    };
  });
}

function openDatabaseConnection(): Promise<DatabaseInitResult> {
  if (!isIndexedDbSupported()) {
    return Promise.resolve({
      ok: false,
      error: createError(
        'UNSUPPORTED',
        'IndexedDB is not available in this browser environment.',
      ),
    });
  }

  return new Promise((resolve) => {
    let settled = false;
    let upgradedFromVersion: number | null = null;

    const finish = (result: DatabaseInitResult) => {
      if (!settled) {
        settled = true;
        resolve(result);
      }
    };

    let request: IDBOpenDBRequest;
    try {
      request = window.indexedDB.open(DATABASE_NAME, DATABASE_SCHEMA_VERSION);
    } catch (err) {
      finish({
        ok: false,
        error: createError(
          'OPEN_FAILED',
          'Unable to open the local database.',
          err,
        ),
      });
      return;
    }

    request.onupgradeneeded = (event) => {
      const db = request.result;
      upgradedFromVersion = event.oldVersion;
      try {
        applySchemaMigrations(
          db,
          event.oldVersion,
          event.newVersion,
          request.transaction ?? undefined,
        );
      } catch (err) {
        finish({
          ok: false,
          error: createError(
            'UPGRADE_FAILED',
            'Database schema migration failed.',
            err,
          ),
        });
        try {
          request.transaction?.abort();
        } catch {
          // Ignore abort errors when transaction is already closing.
        }
      }
    };

    request.onblocked = () => {
      finish({
        ok: false,
        error: createError(
          'OPEN_BLOCKED',
          'Database initialization is blocked by another open tab.',
        ),
      });
    };

    request.onerror = () => {
      finish({
        ok: false,
        error: createError(
          'OPEN_FAILED',
          request.error?.message ?? 'Failed to initialize IndexedDB.',
          request.error,
        ),
      });
    };

    request.onsuccess = async () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        cachedConnection = null;
        initPromise = null;
      };

      cachedConnection = db;

      try {
        const meta = await recordSchemaMetadata(db, upgradedFromVersion);
        finish({
          ok: true,
          state: {
            dbName: DATABASE_NAME,
            schemaVersion: DATABASE_SCHEMA_VERSION,
            stores: ALL_STORE_NAMES,
            initializedAt: meta.initializedAt,
            ...(meta.migratedFromVersion !== undefined
              ? { migratedFromVersion: meta.migratedFromVersion }
              : {}),
          },
        });
      } catch (err) {
        finish({
          ok: false,
          error: createError(
            'TRANSACTION_FAILED',
            'Database opened, but schema metadata could not be updated.',
            err,
          ),
        });
      }
    };
  });
}

/**
 * Safely initializes or upgrades the IndexedDB database once per session.
 */
export function initializeDatabase(): Promise<DatabaseInitResult> {
  if (!initPromise) {
    initPromise = openDatabaseConnection().then((result) => {
      if (!result.ok) {
        initPromise = null;
      }
      return result;
    });
  }
  return initPromise;
}

export async function requireDatabase(): Promise<
  { ok: true; db: IDBDatabase } | { ok: false; error: DatabaseError }
> {
  if (cachedConnection) {
    return { ok: true, db: cachedConnection };
  }
  const initResult = await initializeDatabase();
  if (!initResult.ok) {
    return initResult;
  }
  if (!cachedConnection) {
    return {
      ok: false,
      error: createError(
        'OPEN_FAILED',
        'Database connection is unexpectedly closed.',
      ),
    };
  }
  return { ok: true, db: cachedConnection };
}

export function getActiveDatabaseConnection(): IDBDatabase | null {
  return cachedConnection;
}

export function closeDatabase(): void {
  if (cachedConnection) {
    cachedConnection.close();
    cachedConnection = null;
  }
  initPromise = null;
}
