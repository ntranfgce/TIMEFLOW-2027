import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  ALL_STORE_NAMES,
  DATABASE_NAME,
  DATABASE_SCHEMA_VERSION,
  STORE_NAMES,
} from '../db/schema.ts';
import { en } from '../i18n/en.ts';
import { vi } from '../i18n/vi.ts';
import {
  encodePayloadToBase64,
  exportFileCrossPlatform,
  sanitizeExportFilename,
} from '../platform/fileExport.ts';
import { resolveAndroidBackAction } from '../platform/nativeLifecycle.ts';
import { getLocalStorageArchitectureInfo } from '../platform/storageAdapter.ts';
import {
  createSignedBackupEnvelope,
  validateBackupJson,
  type BackupStoreDataMap,
} from '../utils/backup.ts';
import { getBrowserNotificationState } from '../utils/reminders.ts';

function collectKeyPaths(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const key of Object.keys(obj).sort()) {
    const full = prefix ? `${prefix}.${key}` : key;
    const val = obj[key];
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      keys.push(...collectKeyPaths(val as Record<string, unknown>, full));
    } else {
      keys.push(full);
    }
  }
  return keys;
}

test('1. local storage architecture enforces single authoritative IndexedDB v4 on Desktop and Android', () => {
  const webInfo = getLocalStorageArchitectureInfo('web');
  const androidInfo = getLocalStorageArchitectureInfo('android');

  assert.equal(webInfo.engine, 'indexeddb');
  assert.equal(webInfo.databaseName, DATABASE_NAME);
  assert.equal(webInfo.schemaVersion, DATABASE_SCHEMA_VERSION);
  assert.equal(webInfo.storeCount, ALL_STORE_NAMES.length);
  assert.equal(webInfo.authoritativeStoreCount, 1);

  assert.equal(androidInfo.engine, 'indexeddb');
  assert.equal(androidInfo.databaseName, 'timeflow_2027_db');
  assert.equal(androidInfo.schemaVersion, 4);
  assert.equal(androidInfo.storeCount, 8);
  assert.equal(androidInfo.authoritativeStoreCount, 1);
  assert.equal(androidInfo.persistentOrigin, 'https://timeflow2027.local');
  assert.equal(androidInfo.sqliteDecision, 'deferred_unverified_toolchain');
});

test('2. cross-platform file export supports Desktop download and Android Capacitor cache/share cleanly', async () => {
  assert.equal(
    sanitizeExportFilename('TIMEFLOW/2027:Report?.xlsx'),
    'TIMEFLOW_2027_Report_.xlsx',
  );

  // Base64 encoding preserves exact UTF-8 Vietnamese characters and binary bytes
  const sampleText = '{"note":"Chấm công tăng ca Văn phòng"}';
  const encodedText = encodePayloadToBase64(sampleText);
  assert.equal(Buffer.from(encodedText, 'base64').toString('utf8'), sampleText);

  const sampleBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0xff, 0x00, 0xab]);
  const encodedBytes = encodePayloadToBase64(sampleBytes);
  assert.deepEqual(
    new Uint8Array(Buffer.from(encodedBytes, 'base64')),
    sampleBytes,
  );

  // Desktop mode uses browser download anchor without invoking native plugins
  let desktopCalled = false;
  let nativeCalled = false;
  const webRes = await exportFileCrossPlatform(
    {
      content: sampleBytes,
      filename: 'TIMEFLOW_2027_Report_2027-01.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    },
    {
      isNative: () => false,
      browserDownload: (_content, name, mime) => {
        desktopCalled = true;
        assert.equal(name, 'TIMEFLOW_2027_Report_2027-01.xlsx');
        assert.equal(mime, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      },
      writeCacheFile: async () => {
        nativeCalled = true;
        return { uri: 'file:///cache/x' };
      },
      shareFile: async () => {
        nativeCalled = true;
      },
    },
  );
  assert.equal(webRes.mode, 'browser-download');
  assert.equal(desktopCalled, true);
  assert.equal(nativeCalled, false);

  // Android native mode writes base64 to Cache and opens Share sheet
  let sharedUrl = '';
  let writtenFilename = '';
  let writtenData = '';
  const androidRes = await exportFileCrossPlatform(
    {
      content: sampleText,
      filename: 'TIMEFLOW_2027_Backup_2027-01-06.json',
      mimeType: 'application/json;charset=utf-8',
      title: 'TIMEFLOW 2027 Backup',
    },
    {
      isNative: () => true,
      writeCacheFile: async (filename, base64Data) => {
        writtenFilename = filename;
        writtenData = base64Data;
        return { uri: `file:///data/user/0/com.timeflow2027.app/cache/${filename}` };
      },
      shareFile: async ({ url }) => {
        sharedUrl = url;
      },
      browserDownload: () => {
        throw new Error('Must not call browserDownload on native Android');
      },
    },
  );
  assert.equal(androidRes.mode, 'native-share');
  assert.equal(writtenFilename, 'TIMEFLOW_2027_Backup_2027-01-06.json');
  assert.equal(Buffer.from(writtenData, 'base64').toString('utf8'), sampleText);
  assert.ok(sharedUrl.endsWith('TIMEFLOW_2027_Backup_2027-01-06.json'));
});

test('3. Android hardware Back button decision closes dialogs first, returns to dashboard, then minimizes', () => {
  assert.equal(
    resolveAndroidBackAction({ hasOpenDialog: true, activePage: 'settings' }),
    'close_dialog',
  );
  assert.equal(
    resolveAndroidBackAction({ hasOpenDialog: true, activePage: 'dashboard' }),
    'close_dialog',
  );
  assert.equal(
    resolveAndroidBackAction({ hasOpenDialog: false, activePage: 'attendance' }),
    'navigate_dashboard',
  );
  assert.equal(
    resolveAndroidBackAction({ hasOpenDialog: false, activePage: 'calendar' }),
    'navigate_dashboard',
  );
  assert.equal(
    resolveAndroidBackAction({ hasOpenDialog: false, activePage: 'settings' }),
    'navigate_dashboard',
  );
  assert.equal(
    resolveAndroidBackAction({ hasOpenDialog: false, activePage: 'dashboard' }),
    'minimize_app',
  );
});

test('4. browser Notification API reports unsupported inside native Capacitor WebView', () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  try {
    (globalThis as { window?: unknown }).window = {
      Notification: { permission: 'granted' },
      Capacitor: { isNativePlatform: () => true },
    };
    assert.equal(getBrowserNotificationState(), 'unsupported');

    (globalThis as { window?: unknown }).window = {
      Notification: { permission: 'granted' },
      Capacitor: { isNativePlatform: () => false },
    };
    assert.equal(getBrowserNotificationState(), 'granted');
  } finally {
    (globalThis as { window?: unknown }).window = prevWindow;
  }
});

test('5. Capacitor & Android native project configuration integrity and release signing hygiene', () => {
  const root = path.resolve('.');
  const capConfig = JSON.parse(
    fs.readFileSync(path.join(root, 'capacitor.config.json'), 'utf8'),
  ) as {
    appId: string;
    appName: string;
    webDir: string;
    server: { androidScheme: string; hostname: string };
  };
  assert.equal(capConfig.appId, 'com.timeflow2027.app');
  assert.equal(capConfig.appName, 'TIMEFLOW 2027');
  assert.equal(capConfig.webDir, 'dist');
  assert.equal(capConfig.server.androidScheme, 'https');
  assert.equal(capConfig.server.hostname, 'timeflow2027.local');

  const gradle = fs.readFileSync(path.join(root, 'android/app/build.gradle'), 'utf8');
  assert.ok(gradle.includes('applicationId "com.timeflow2027.app"'));
  assert.ok(gradle.includes('namespace "com.timeflow2027.app"'));
  assert.ok(gradle.includes('versionCode 1'));
  assert.ok(gradle.includes('versionName "1.0.0"'));
  assert.ok(gradle.includes('keystore.properties'));
  // Ensure no hardcoded passwords or debug signing fallback in release buildType
  assert.equal(gradle.includes('signingConfig signingConfigs.debug'), false);

  const manifest = fs.readFileSync(
    path.join(root, 'android/app/src/main/AndroidManifest.xml'),
    'utf8',
  );
  assert.ok(manifest.includes('android:windowSoftInputMode="adjustResize"'));
  assert.ok(manifest.includes('androidx.core.content.FileProvider'));
  assert.equal(manifest.includes('MANAGE_EXTERNAL_STORAGE'), false);
  assert.equal(manifest.includes('WRITE_EXTERNAL_STORAGE'), false);
  assert.equal(manifest.includes('READ_EXTERNAL_STORAGE'), false);

  const stringsXml = fs.readFileSync(
    path.join(root, 'android/app/src/main/res/values/strings.xml'),
    'utf8',
  );
  assert.ok(stringsXml.includes('<string name="app_name">TIMEFLOW 2027</string>'));
  assert.ok(stringsXml.includes('<string name="package_name">com.timeflow2027.app</string>'));

  // Offline Vietnamese PDF fonts copied into Android WebView public assets
  assert.ok(
    fs.existsSync(path.join(root, 'android/app/src/main/assets/public/fonts/DejaVuSans.ttf')),
  );
  assert.ok(
    fs.existsSync(path.join(root, 'android/app/src/main/assets/public/fonts/DejaVuSans-Bold.ttf')),
  );

  // Keystore & properties strictly gitignored
  const gitignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
  assert.ok(gitignore.includes('*.jks'));
  assert.ok(gitignore.includes('*.keystore'));
  assert.ok(gitignore.includes('android/keystore.properties'));

  assert.ok(fs.existsSync(path.join(root, 'ANDROID_RELEASE.md')));
  assert.ok(fs.existsSync(path.join(root, 'android/keystore.properties.example')));
});

test('6. zero Cloud/Firebase/Auth dependencies in app source and M6 backup compatibility preserved', async () => {
  const root = path.resolve('.');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as {
    dependencies: Record<string, string>;
  };
  assert.equal('firebase' in pkg.dependencies, false);
  assert.equal(fs.existsSync(path.join(root, 'src/firebase')), false);
  assert.equal(fs.existsSync(path.join(root, 'src/services/authService.ts')), false);
  assert.equal(fs.existsSync(path.join(root, 'src/context/AuthContext.tsx')), false);

  // Confirm M6 backup format remains unchanged and SHA-256 verifiable
  const sampleStores: BackupStoreDataMap = {
    [STORE_NAMES.attendanceRecords]: [],
    [STORE_NAMES.appSettings]: [
      { id: 'default', displayName: 'Android User', language: 'vi', appearance: 'system', updatedAt: '2027-01-06T00:00:00.000Z' },
    ],
    [STORE_NAMES.meta]: [
      { key: 'schema', schemaVersion: 4, initializedAt: '2027-01-06T00:00:00.000Z', lastOpenedAt: '2027-01-06T00:00:00.000Z' },
    ],
    [STORE_NAMES.officeRecords]: [],
    [STORE_NAMES.wfhRecords]: [],
    [STORE_NAMES.attendanceAdjustments]: [],
    [STORE_NAMES.dayMarkers]: [],
    [STORE_NAMES.officeSchedules]: [],
  };
  const signed = await createSignedBackupEnvelope(sampleStores, '2027-01-06T00:00:00.000Z');
  assert.equal(signed.ok, true);
  if (signed.ok) {
    const validated = await validateBackupJson(signed.json);
    assert.equal(validated.ok, true);
  }

  // Exact VI/EN dictionary parity preserved
  assert.deepEqual(
    collectKeyPaths(vi as unknown as Record<string, unknown>),
    collectKeyPaths(en as unknown as Record<string, unknown>),
  );
});
