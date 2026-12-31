import {
  ALL_STORE_NAMES,
  DATABASE_NAME,
  DATABASE_SCHEMA_VERSION,
  requireDatabase,
  type StoreName,
} from '../db';
import {
  buildBackupFilename,
  createSignedBackupEnvelope,
  persistLastBackupAt,
  type BackupEnvelope,
  type BackupStoreDataMap,
  type BackupValidationError,
} from '../utils/backup';
import { exportFileCrossPlatform } from '../platform/fileExport';

export type BackupServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string; cause?: unknown } };

export interface CreatedBackupResult {
  envelope: BackupEnvelope;
  json: string;
  filename: string;
  counts: Record<StoreName, number>;
  totalRecords: number;
}

/**
 * Reads ALL 8 IndexedDB object stores in a single `readonly` transaction
 * for a consistent point-in-time snapshot.
 */
export function readAllStoresFromDb(
  db: IDBDatabase,
): Promise<BackupStoreDataMap> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction([...ALL_STORE_NAMES], 'readonly');
    const result = {} as BackupStoreDataMap;
    let remaining = ALL_STORE_NAMES.length;
    let settled = false;

    const failTx = (err: unknown) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    };

    for (const storeName of ALL_STORE_NAMES) {
      const req = tx.objectStore(storeName).getAll();
      req.onerror = () =>
        failTx(req.error ?? new Error(`Failed reading store ${storeName}`));
      req.onsuccess = () => {
        result[storeName] = (req.result as Record<string, unknown>[] | undefined) ?? [];
        remaining -= 1;
        if (remaining === 0 && !settled) {
          settled = true;
          resolve(result);
        }
      };
    }

    tx.onerror = () => failTx(tx.error ?? new Error('Backup read transaction failed.'));
    tx.onabort = () => failTx(tx.error ?? new Error('Backup read transaction aborted.'));
  });
}

/**
 * Atomically replaces ALL 8 object stores in a SINGLE `readwrite` transaction.
 * - Zero async operations inside the transaction so it cannot lose active state.
 * - Clears every store and inserts every validated record via `add()` (so any
 *   unexpected key/index conflict aborts the entire transaction).
 * - Resolves ONLY on `tx.oncomplete`; on error or abort, IndexedDB rolls back
 *   all stores so original data remains 100% untouched.
 */
export function restoreValidatedBackupToDb(
  db: IDBDatabase,
  envelope: BackupEnvelope,
): Promise<void> {
  if (
    envelope.databaseName !== DATABASE_NAME ||
    envelope.databaseSchemaVersion !== DATABASE_SCHEMA_VERSION
  ) {
    return Promise.reject(
      new Error('Incompatible database name or schema version for restore.'),
    );
  }

  return new Promise((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction([...ALL_STORE_NAMES], 'readwrite');
    } catch (err) {
      reject(err);
      return;
    }

    let abortedError: unknown = null;
    const abortWithError = (err: unknown) => {
      if (abortedError === null) {
        abortedError = err;
      }
      try {
        tx.abort();
      } catch {
        // Ignore if already aborting/aborted.
      }
    };

    tx.oncomplete = () => {
      if (abortedError !== null) {
        reject(abortedError);
        return;
      }
      resolve();
    };
    tx.onerror = () =>
      reject(abortedError ?? tx.error ?? new Error('Restore transaction failed.'));
    tx.onabort = () =>
      reject(abortedError ?? tx.error ?? new Error('Restore transaction aborted.'));

    try {
      for (const storeName of ALL_STORE_NAMES) {
        const store = tx.objectStore(storeName);
        const clearReq = store.clear();
        clearReq.onerror = () =>
          abortWithError(clearReq.error ?? new Error(`Failed clearing ${storeName}`));

        const records = envelope.stores[storeName] ?? [];
        for (const rec of records) {
          const addReq = store.add(rec);
          addReq.onerror = () =>
            abortWithError(addReq.error ?? new Error(`Failed inserting into ${storeName}`));
        }
      }
    } catch (err) {
      abortWithError(err);
    }
  });
}

export async function createFullDatabaseBackup(): Promise<
  BackupServiceResult<CreatedBackupResult>
> {
  const dbRes = await requireDatabase();
  if (!dbRes.ok) {
    return {
      ok: false,
      error: { code: 'DB_ERROR', message: dbRes.error.message, cause: dbRes.error },
    };
  }

  try {
    const stores = await readAllStoresFromDb(dbRes.db);
    const createdAt = new Date().toISOString();
    const signed = await createSignedBackupEnvelope(stores, createdAt);
    if (!signed.ok) {
      const err: BackupValidationError = signed.error;
      return {
        ok: false,
        error: { code: err.code, message: err.detail ?? err.code },
      };
    }

    const counts = {} as Record<StoreName, number>;
    let totalRecords = 0;
    for (const storeName of ALL_STORE_NAMES) {
      counts[storeName] = signed.envelope.stores[storeName].length;
      totalRecords += counts[storeName];
    }

    const filename = buildBackupFilename(createdAt);
    return {
      ok: true,
      data: {
        envelope: signed.envelope,
        json: signed.json,
        filename,
        counts,
        totalRecords,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: { code: 'DB_ERROR', message: 'Failed to create backup.', cause: err },
    };
  }
}

export async function downloadBackupFile(backup: CreatedBackupResult): Promise<void> {
  await exportFileCrossPlatform({
    content: backup.json,
    filename: backup.filename,
    mimeType: 'application/json;charset=utf-8',
    title: backup.filename,
  });
  persistLastBackupAt(backup.envelope.createdAt);
}

export async function restoreFullDatabaseBackup(
  envelope: BackupEnvelope,
): Promise<BackupServiceResult<{ totalRecords: number }>> {
  const dbRes = await requireDatabase();
  if (!dbRes.ok) {
    return {
      ok: false,
      error: { code: 'DB_ERROR', message: dbRes.error.message, cause: dbRes.error },
    };
  }

  try {
    await restoreValidatedBackupToDb(dbRes.db, envelope);
    let totalRecords = 0;
    for (const storeName of ALL_STORE_NAMES) {
      totalRecords += envelope.stores[storeName].length;
    }
    return { ok: true, data: { totalRecords } };
  } catch (err) {
    return {
      ok: false,
      error: {
        code: 'RESTORE_FAILED',
        message: 'Restore failed; original database was preserved.',
        cause: err,
      },
    };
  }
}
