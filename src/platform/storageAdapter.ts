import { DATABASE_NAME, DATABASE_SCHEMA_VERSION, ALL_STORE_NAMES } from '../db/schema';
import { getAppPlatform, type AppPlatform } from './runtime';

export type StorageEngineKind = 'indexeddb' | 'sqlite';

/**
 * Minimal storage boundary describing the single authoritative local database
 * per device. Desktop uses IndexedDB v4. Android also uses IndexedDB v4 in
 * WebView for M7 (HTTPS origin `https://timeflow2027.local`) because native
 * SQLite could not be compiled/verified without an Android SDK/JDK/emulator
 * in this environment.
 *
 * Future M8/M9 milestones may implement this adapter contract for native SQLite
 * only after proving schema, index, transaction, and M6 JSON round-trip parity.
 */
export interface LocalStorageArchitectureInfo {
  platform: AppPlatform;
  engine: StorageEngineKind;
  databaseName: string;
  schemaVersion: number;
  storeCount: number;
  authoritativeStoreCount: 1;
  persistentOrigin: string;
  sqliteDecision: 'deferred_unverified_toolchain';
  sqliteReason: string;
}

export function getLocalStorageArchitectureInfo(
  platform: AppPlatform = getAppPlatform(),
): LocalStorageArchitectureInfo {
  return {
    platform,
    engine: 'indexeddb',
    databaseName: DATABASE_NAME,
    schemaVersion: DATABASE_SCHEMA_VERSION,
    storeCount: ALL_STORE_NAMES.length,
    authoritativeStoreCount: 1,
    persistentOrigin:
      platform === 'android' ? 'https://timeflow2027.local' : 'browser-origin',
    sqliteDecision: 'deferred_unverified_toolchain',
    sqliteReason:
      'Android WebView IndexedDB v4 preserves exact schema, indexes, atomic M6 restore transactions, and Web Crypto SHA-256 compatibility. Native SQLite migration is deferred until verified on an Android SDK/JDK toolchain.',
  };
}
