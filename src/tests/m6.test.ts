import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import ExcelJS from 'exceljs';
import {
  ALL_STORE_NAMES,
  DATABASE_NAME,
  DATABASE_SCHEMA_VERSION,
  STORE_NAMES,
  type StoreName,
} from '../db/schema.ts';
import type {
  AppSettingsRecord,
  AttendanceAdjustmentRecord,
  DayMarkerRecord,
  OfficeAttendanceRecord,
  OfficeScheduleVersion,
  WfhAttendanceRecord,
} from '../db/types.ts';
import { en } from '../i18n/en.ts';
import { vi } from '../i18n/vi.ts';
import {
  readAllStoresFromDb,
  restoreValidatedBackupToDb,
} from '../services/backupService.ts';
import {
  DEFAULT_OFFICE_SCHEDULE,
  DEFAULT_WORKING_DAYS,
} from '../types/navigation.ts';
import {
  BACKUP_APP_NAME,
  BACKUP_VERSION,
  buildBackupFilename,
  createSignedBackupEnvelope,
  serializeChecksumPayload,
  validateBackupJson,
  type BackupStoreDataMap,
} from '../utils/backup.ts';
import {
  groupOfficeByDate,
  groupOverlapsByDate,
  groupWfhByDate,
} from '../utils/dailyHistory.ts';
import { buildDashboardMonthModel } from '../utils/dashboardAdapter.ts';
import { generateExcelReportBuffer } from '../utils/excelExport.ts';
import {
  generatePdfReportBuffer,
  type PdfFontBundle,
} from '../utils/pdfExport.ts';
import {
  buildAttendanceReportDataset,
  buildReportFilename,
  getMonthDateRange,
  validateReportDateRange,
} from '../utils/reportData.ts';
import { vietnamWallTimeToUtcIso } from '../utils/vietnamTime.ts';

function loadDejaVuFonts(): PdfFontBundle {
  const regPath = path.resolve(process.cwd(), 'public/fonts/DejaVuSans.ttf');
  const boldPath = path.resolve(process.cwd(), 'public/fonts/DejaVuSans-Bold.ttf');
  return {
    regular: new Uint8Array(fs.readFileSync(regPath)),
    bold: new Uint8Array(fs.readFileSync(boldPath)),
  };
}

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
    const p = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...collectKeyPaths(v as Record<string, unknown>, p));
    } else {
      keys.push(p);
    }
  }
  return keys.sort();
}

function buildSampleStoreData(): BackupStoreDataMap {
  const office1 = makeOffice('off-1', '2027-01-04', '08:00', '12:00', {
    note: 'Ca sáng',
    origin: 'live',
  });
  const office2 = makeOffice('off-2', '2027-01-04', '13:00', '18:00', {
    note: 'Ca chiều có OT',
    origin: 'manual_addition',
    createdAt: '2027-01-05T02:00:00.000Z',
    correctionHistory: [
      {
        id: 'cor-1',
        correctedAt: '2027-01-05T03:00:00.000Z',
        originalCheckInAt: vietnamWallTimeToUtcIso('2027-01-04', '13:00'),
        originalCheckOutAt: vietnamWallTimeToUtcIso('2027-01-04', '17:30'),
        correctedCheckInAt: vietnamWallTimeToUtcIso('2027-01-04', '13:00'),
        correctedCheckOutAt: vietnamWallTimeToUtcIso('2027-01-04', '18:00'),
        originalNote: 'Ca chiều',
        correctedNote: 'Ca chiều có OT',
        reason: 'Bổ sung 30 phút cuối ngày',
      },
    ],
  });
  const officeIncomplete = makeOffice('off-inc', '2027-01-06', '08:15', null, {
    note: 'Quên tan ca',
  });
  const wfh1 = makeWfh('wfh-1', '2027-01-04', '19:00', '21:00', {
    note: 'Họp từ xa',
    origin: 'manual_addition',
  });
  const wfh2 = makeWfh('wfh-2', '2027-01-05', '22:00', null, {
    checkOutAt: vietnamWallTimeToUtcIso('2027-01-06', '00:30'),
    status: 'completed',
    note: 'Trực đêm',
  });
  const adj1: AttendanceAdjustmentRecord = {
    id: 'adj-1',
    officeRecordId: 'off-2',
    businessDate: '2027-01-04',
    offsetMinutes: 30,
    originalOtSnapshotMinutes: 60,
    reason: 'Bù giờ đi muộn',
    createdAt: '2027-01-05T04:00:00.000Z',
  };
  const marker1: DayMarkerRecord = {
    date: '2027-01-01',
    kind: 'holiday',
    label: 'Tết Dương lịch',
    updatedAt: '2027-01-01T00:00:00.000Z',
  };
  const settings: AppSettingsRecord = {
    id: 'default',
    displayName: 'Nguyễn Minh Anh',
    language: 'vi',
    appearance: 'dark',
    workingHours: { startTime: '08:00', endTime: '17:00', breakMinutes: 60 },
    workingDays: [...DEFAULT_WORKING_DAYS],
    reminders: {
      checkInEnabled: true,
      checkOutEnabled: true,
      checkInTime: '08:00',
      checkOutTime: '17:00',
      followOfficeSchedule: true,
    },
    updatedAt: '2027-01-01T00:00:00.000Z',
  };
  const schedule = makeSchedule({ id: 'sch-1' });

  return {
    [STORE_NAMES.attendanceRecords]: [
      {
        id: 'legacy-1',
        date: '2026-12-01',
        status: 'present',
        checkInAt: '2026-12-01T01:00:00.000Z',
        checkOutAt: '2026-12-01T10:00:00.000Z',
        breaks: [],
        totalWorkedMinutes: 480,
        note: 'Legacy M1 record',
        createdAt: '2026-12-01T01:00:00.000Z',
        updatedAt: '2026-12-01T10:00:00.000Z',
      },
    ],
    [STORE_NAMES.appSettings]: [settings as unknown as Record<string, unknown>],
    [STORE_NAMES.meta]: [
      {
        key: 'primary',
        schemaVersion: DATABASE_SCHEMA_VERSION,
        migratedFromVersion: 3,
        initializedAt: '2026-12-01T00:00:00.000Z',
        lastOpenedAt: '2027-01-06T00:00:00.000Z',
      },
    ],
    [STORE_NAMES.officeRecords]: [
      office1 as unknown as Record<string, unknown>,
      office2 as unknown as Record<string, unknown>,
      officeIncomplete as unknown as Record<string, unknown>,
    ],
    [STORE_NAMES.wfhRecords]: [
      wfh1 as unknown as Record<string, unknown>,
      wfh2 as unknown as Record<string, unknown>,
    ],
    [STORE_NAMES.attendanceAdjustments]: [adj1 as unknown as Record<string, unknown>],
    [STORE_NAMES.dayMarkers]: [marker1 as unknown as Record<string, unknown>],
    [STORE_NAMES.officeSchedules]: [schedule as unknown as Record<string, unknown>],
  };
}

/**
 * Faithful transactional in-memory IndexedDB simulator with full rollback on error/abort
 * so atomic multi-store restore safety can be verified rigorously without browser automation.
 */
function createRollbackIdbSimulator(
  initialData: BackupStoreDataMap,
  options: { failOnStore?: StoreName; failAfterAdds?: number } = {},
) {
  const liveStores = new Map<StoreName, Map<string, Record<string, unknown>>>();
  const pkMap: Record<StoreName, string> = {
    [STORE_NAMES.attendanceRecords]: 'id',
    [STORE_NAMES.appSettings]: 'id',
    [STORE_NAMES.meta]: 'key',
    [STORE_NAMES.officeRecords]: 'id',
    [STORE_NAMES.wfhRecords]: 'id',
    [STORE_NAMES.attendanceAdjustments]: 'id',
    [STORE_NAMES.dayMarkers]: 'date',
    [STORE_NAMES.officeSchedules]: 'id',
  };

  for (const name of ALL_STORE_NAMES) {
    const map = new Map<string, Record<string, unknown>>();
    for (const rec of initialData[name]) {
      map.set(String(rec[pkMap[name]]), structuredClone(rec));
    }
    liveStores.set(name, map);
  }

  let addCounter = 0;

  const db = {
    transaction: (_names: string[], mode: IDBTransactionMode) => {
      const staged = new Map<StoreName, Map<string, Record<string, unknown>>>();
      for (const [name, map] of liveStores.entries()) {
        const clone = new Map<string, Record<string, unknown>>();
        for (const [k, v] of map.entries()) {
          clone.set(k, structuredClone(v));
        }
        staged.set(name, clone);
      }

      let aborted = false;
      let settled = false;
      const pendingCallbacks: Array<() => void> = [];

      const tx: {
        error: Error | null;
        oncomplete: null | (() => void);
        onerror: null | (() => void);
        onabort: null | (() => void);
        abort: () => void;
        objectStore: (name: string) => unknown;
      } = {
        error: null,
        oncomplete: null,
        onerror: null,
        onabort: null,
        abort: () => {
          aborted = true;
          if (!settled) {
            settled = true;
            // Rollback: discard `staged`, leave `liveStores` untouched!
            queueMicrotask(() => tx.onabort?.());
          }
        },
        objectStore: (name: string) => {
          const storeName = name as StoreName;
          const map = staged.get(storeName)!;
          return {
            getAll: () => {
              const req: {
                result: Record<string, unknown>[];
                onerror: null | (() => void);
                onsuccess: null | (() => void);
              } = {
                result: [...map.values()].map((r) => structuredClone(r)),
                onerror: null,
                onsuccess: null,
              };
              queueMicrotask(() => req.onsuccess?.());
              return req;
            },
            clear: () => {
              map.clear();
              return { onerror: null as null | (() => void) };
            },
            add: (record: Record<string, unknown>) => {
              const req = {
                error: null as Error | null,
                onerror: null as null | (() => void),
              };
              addCounter += 1;
              if (
                options.failOnStore === storeName ||
                (options.failAfterAdds !== undefined &&
                  addCounter > options.failAfterAdds)
              ) {
                const err = new Error(`Simulated failure inserting into ${storeName}`);
                req.error = err;
                tx.error = err;
                pendingCallbacks.push(() => req.onerror?.());
                queueMicrotask(() => {
                  for (const cb of pendingCallbacks) cb();
                });
                return req;
              }
              const pk = String(record[pkMap[storeName]]);
              if (map.has(pk)) {
                const err = new Error(`ConstraintError: duplicate key ${pk}`);
                req.error = err;
                tx.error = err;
                pendingCallbacks.push(() => req.onerror?.());
                queueMicrotask(() => {
                  for (const cb of pendingCallbacks) cb();
                });
                return req;
              }
              map.set(pk, structuredClone(record));
              return req;
            },
          };
        },
      };

      // Commit automatically at end of microtask turn unless aborted
      if (mode === 'readwrite') {
        queueMicrotask(() => {
          if (settled || aborted) return;
          if (tx.error) {
            aborted = true;
            settled = true;
            tx.onabort?.();
            return;
          }
          // Atomic commit: replace liveStores with staged snapshot
          for (const [name, map] of staged.entries()) {
            liveStores.set(name, map);
          }
          settled = true;
          tx.oncomplete?.();
        });
      }

      return tx as unknown as IDBTransaction;
    },
  } as unknown as IDBDatabase;

  const snapshot = (): BackupStoreDataMap => {
    const out = {} as BackupStoreDataMap;
    for (const name of ALL_STORE_NAMES) {
      out[name] = [...liveStores.get(name)!.values()].map((r) => structuredClone(r));
    }
    return out;
  };

  return { db, snapshot };
}

test('1. report date range validation and filenames use Asia/Ho_Chi_Minh periods', () => {
  assert.deepEqual(getMonthDateRange('2027-01'), {
    startDate: '2027-01-01',
    endDate: '2027-01-31',
  });
  assert.equal(validateReportDateRange('2027-01-01', '2027-01-31').valid, true);
  assert.equal(validateReportDateRange('2027-02-01', '2027-01-01').errorCode, 'REVERSED_RANGE');
  assert.equal(validateReportDateRange('2027-02-30', '2027-03-01').errorCode, 'INVALID_FORMAT');
  assert.equal(validateReportDateRange('2026-01-01', '2027-12-31').errorCode, 'RANGE_TOO_LONG');

  const fullMonth = buildAttendanceReportDataset({
    startDate: '2027-01-01',
    endDate: '2027-01-31',
    officeRecords: [],
    wfhRecords: [],
    adjustments: [],
    dayMarkers: [],
    officeSchedules: [makeSchedule()],
  });
  assert.equal(buildReportFilename(fullMonth.period, 'xlsx'), 'TIMEFLOW_2027_Report_2027-01.xlsx');
  assert.equal(buildReportFilename(fullMonth.period, 'pdf'), 'TIMEFLOW_2027_Report_2027-01.pdf');

  const customRange = buildAttendanceReportDataset({
    startDate: '2027-01-05',
    endDate: '2027-01-20',
    officeRecords: [],
    wfhRecords: [],
    adjustments: [],
    dayMarkers: [],
    officeSchedules: [makeSchedule()],
  });
  assert.equal(buildReportFilename(customRange.period, 'xlsx'), 'TIMEFLOW_2027_Report_2027-01-05_to_2027-01-20.xlsx');
});

test('2. report dataset matches M3/M4 totals, keeps multiple sessions separate, preserves OT adjustments, and keeps incomplete visible', () => {
  const stores = buildSampleStoreData();
  const officeRecords = stores[STORE_NAMES.officeRecords] as unknown as OfficeAttendanceRecord[];
  const wfhRecords = stores[STORE_NAMES.wfhRecords] as unknown as WfhAttendanceRecord[];
  const adjustments = stores[STORE_NAMES.attendanceAdjustments] as unknown as AttendanceAdjustmentRecord[];
  const dayMarkers = stores[STORE_NAMES.dayMarkers] as unknown as DayMarkerRecord[];
  const schedules = stores[STORE_NAMES.officeSchedules] as unknown as OfficeScheduleVersion[];
  const todayKey = '2027-01-06';
  const refNowMs = Date.parse('2027-01-06T08:00:00.000Z');

  const dataset = buildAttendanceReportDataset({
    startDate: '2027-01-01',
    endDate: '2027-01-31',
    officeRecords,
    wfhRecords,
    adjustments,
    dayMarkers,
    officeSchedules: schedules,
    todayDateKey: todayKey,
    referenceNowMs: refNowMs,
  });

  // Cross-check against M3/M4 model
  const oDaily = groupOfficeByDate(officeRecords, adjustments, schedules, todayKey);
  const wDaily = groupWfhByDate(wfhRecords, todayKey);
  const overlaps = groupOverlapsByDate(officeRecords, wfhRecords, refNowMs);
  const m4Model = buildDashboardMonthModel('2027-01', '2027-01', oDaily, wDaily, overlaps);

  assert.equal(dataset.summary.totalWorkedMinutes, m4Model.summary.totalActualWorkedMinutes);
  assert.equal(dataset.summary.officeWorkedMinutes, m4Model.summary.officeWorkedMinutes);
  assert.equal(dataset.summary.wfhWorkedMinutes, m4Model.summary.wfhWorkedMinutes);
  assert.equal(dataset.summary.officeOtMinutes, m4Model.summary.officeOtMinutes);
  assert.equal(dataset.summary.remoteOtMinutes, m4Model.summary.remoteOtMinutes);
  assert.equal(dataset.summary.totalOtMinutes, m4Model.summary.totalOtMinutes);
  assert.equal(dataset.summary.officeDayCount, m4Model.summary.officeDayCount);
  assert.equal(dataset.summary.wfhDayCount, m4Model.summary.wfhDayCount);
  assert.equal(dataset.summary.manualAdjustedMinutes, 30);

  // All 5 sessions stay distinct rows (never merged!)
  assert.equal(dataset.sessionRows.length, 5);
  assert.deepEqual(
    dataset.sessionRows.map((s) => s.id).sort(),
    ['off-1', 'off-2', 'off-inc', 'wfh-1', 'wfh-2'],
  );

  // Incomplete session remains visible with 0 completed duration
  const incRow = dataset.sessionRows.find((s) => s.id === 'off-inc');
  assert.ok(incRow);
  assert.equal(incRow.isComplete, false);
  assert.equal(incRow.completedMinutes, 0);
  assert.ok(incRow.warningCodes.includes('incomplete'));

  // Holiday marker & mixed day distinctions preserved
  const jan1 = dataset.dailyRows.find((d) => d.businessDate === '2027-01-01');
  const jan4 = dataset.dailyRows.find((d) => d.businessDate === '2027-01-04');
  assert.equal(jan1?.primaryCategory, 'holiday');
  assert.equal(jan4?.primaryCategory, 'mixed');
  assert.equal(jan4?.sessionCount, 3); // off-1 + off-2 + wfh-1
});

test('3. Excel export produces a valid 3-sheet OOXML .xlsx workbook matching dataset totals', async () => {
  const stores = buildSampleStoreData();
  const dataset = buildAttendanceReportDataset({
    startDate: '2027-01-01',
    endDate: '2027-01-31',
    officeRecords: stores[STORE_NAMES.officeRecords] as unknown as OfficeAttendanceRecord[],
    wfhRecords: stores[STORE_NAMES.wfhRecords] as unknown as WfhAttendanceRecord[],
    adjustments: stores[STORE_NAMES.attendanceAdjustments] as unknown as AttendanceAdjustmentRecord[],
    dayMarkers: stores[STORE_NAMES.dayMarkers] as unknown as DayMarkerRecord[],
    officeSchedules: stores[STORE_NAMES.officeSchedules] as unknown as OfficeScheduleVersion[],
    todayDateKey: '2027-01-06',
    referenceNowMs: Date.parse('2027-01-06T08:00:00.000Z'),
  });

  const buffer = await generateExcelReportBuffer(dataset, { locale: 'vi-VN', t: vi });
  assert.ok(buffer.byteLength > 1000);
  // Real OOXML ZIP magic signature ("PK")
  assert.equal(buffer[0], 0x50);
  assert.equal(buffer[1], 0x4b);

  // Parse back with ExcelJS and verify exact sheet structure & values
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(
    buffer.buffer.slice(
      buffer.byteOffset,
      buffer.byteOffset + buffer.byteLength,
    ) as unknown as Parameters<typeof wb.xlsx.load>[0],
  );
  assert.equal(wb.worksheets.length, 3);
  assert.equal(wb.worksheets[0].name, vi.settings.reports.excel.sheetSummary);
  assert.equal(wb.worksheets[1].name, vi.settings.reports.excel.sheetDaily);
  assert.equal(wb.worksheets[2].name, vi.settings.reports.excel.sheetSessions);

  // Frozen header rows enabled
  assert.equal(wb.worksheets[0].views[0].state, 'frozen');
  assert.equal(wb.worksheets[1].views[0].state, 'frozen');
  assert.equal(wb.worksheets[2].views[0].state, 'frozen');

  // Daily sheet has 31 rows + 1 header
  assert.equal(wb.worksheets[1].rowCount, 32);
  // Session sheet has 5 distinct session rows + 1 header
  assert.equal(wb.worksheets[2].rowCount, 6);

  // Summary Total Worked minutes matches dataset
  const summaryTotalRow = wb.worksheets[0]
    .getRows(2, 20)!
    .find((r) => r.getCell(1).value === vi.settings.reports.excel.metrics.totalWorked);
  assert.equal(summaryTotalRow?.getCell(3).value, dataset.summary.totalWorkedMinutes);

  // Empty period exports cleanly without errors
  const emptyDataset = buildAttendanceReportDataset({
    startDate: '2027-03-01',
    endDate: '2027-03-31',
    officeRecords: [],
    wfhRecords: [],
    adjustments: [],
    dayMarkers: [],
    officeSchedules: [makeSchedule()],
  });
  const emptyBuf = await generateExcelReportBuffer(emptyDataset, { locale: 'en-US', t: en });
  assert.ok(emptyBuf.byteLength > 1000);
});

test('4. PDF export generates valid A4 PDF with embedded Vietnamese Unicode DejaVuSans fonts and multi-page pagination', async () => {
  const fonts = loadDejaVuFonts();
  const stores = buildSampleStoreData();
  const dataset = buildAttendanceReportDataset({
    startDate: '2027-01-01',
    endDate: '2027-01-31',
    officeRecords: stores[STORE_NAMES.officeRecords] as unknown as OfficeAttendanceRecord[],
    wfhRecords: stores[STORE_NAMES.wfhRecords] as unknown as WfhAttendanceRecord[],
    adjustments: stores[STORE_NAMES.attendanceAdjustments] as unknown as AttendanceAdjustmentRecord[],
    dayMarkers: stores[STORE_NAMES.dayMarkers] as unknown as DayMarkerRecord[],
    officeSchedules: stores[STORE_NAMES.officeSchedules] as unknown as OfficeScheduleVersion[],
    todayDateKey: '2027-01-06',
    referenceNowMs: Date.parse('2027-01-06T08:00:00.000Z'),
  });

  const pdfBytes = await generatePdfReportBuffer(dataset, { locale: 'vi-VN', t: vi }, fonts);
  const rawAscii = Buffer.from(pdfBytes).toString('latin1');
  assert.ok(rawAscii.startsWith('%PDF-'));
  const embeddedFontNames = rawAscii.match(/\/FontName\s*\/DejaVuSans\b/g) ?? [];
  const toUnicodeMaps = rawAscii.match(/\/ToUnicode\b/g) ?? [];
  const fontFiles = rawAscii.match(/\/FontFile2\b/g) ?? [];
  // Both regular and bold DejaVuSans faces must be embedded with /ToUnicode CMaps
  assert.equal(embeddedFontNames.length, 2, `Expected 2 DejaVuSans font descriptors, got ${embeddedFontNames.length}`);
  assert.equal(toUnicodeMaps.length, 2, `Expected 2 /ToUnicode maps, got ${toUnicodeMaps.length}`);
  assert.equal(fontFiles.length, 2, `Expected 2 embedded TrueType /FontFile2 streams, got ${fontFiles.length}`);
  assert.ok(pdfBytes.byteLength > 10_000);

  // Multi-month long report paginates cleanly across multiple A4 pages
  const longDataset = buildAttendanceReportDataset({
    startDate: '2027-01-01',
    endDate: '2027-03-31',
    officeRecords: stores[STORE_NAMES.officeRecords] as unknown as OfficeAttendanceRecord[],
    wfhRecords: stores[STORE_NAMES.wfhRecords] as unknown as WfhAttendanceRecord[],
    adjustments: stores[STORE_NAMES.attendanceAdjustments] as unknown as AttendanceAdjustmentRecord[],
    dayMarkers: stores[STORE_NAMES.dayMarkers] as unknown as DayMarkerRecord[],
    officeSchedules: stores[STORE_NAMES.officeSchedules] as unknown as OfficeScheduleVersion[],
    todayDateKey: '2027-01-06',
    referenceNowMs: Date.parse('2027-01-06T08:00:00.000Z'),
  });
  const longPdfBytes = await generatePdfReportBuffer(longDataset, { locale: 'vi-VN', t: vi }, fonts);
  const pageMatches = Buffer.from(longPdfBytes).toString('latin1').match(/\/Type\s*\/Page\b/g) ?? [];
  assert.ok(pageMatches.length >= 2, `Expected multi-page PDF, got ${pageMatches.length} page(s)`);

  // Empty period succeeds cleanly
  const emptyDataset = buildAttendanceReportDataset({
    startDate: '2027-05-01',
    endDate: '2027-05-31',
    officeRecords: [],
    wfhRecords: [],
    adjustments: [],
    dayMarkers: [],
    officeSchedules: [makeSchedule()],
  });
  const emptyPdf = await generatePdfReportBuffer(emptyDataset, { locale: 'en-US', t: en }, fonts);
  assert.ok(Buffer.from(emptyPdf).toString('latin1').startsWith('%PDF-'));
});

test('5. backup envelope includes all 8 stores, verifies SHA-256 deterministically, and rejects tampered/invalid files', async () => {
  const stores = buildSampleStoreData();
  const signed = await createSignedBackupEnvelope(stores, '2027-01-06T10:00:00.000Z');
  assert.equal(signed.ok, true);
  if (!signed.ok) return;

  assert.equal(signed.envelope.app, BACKUP_APP_NAME);
  assert.equal(signed.envelope.backupVersion, BACKUP_VERSION);
  assert.equal(signed.envelope.databaseName, DATABASE_NAME);
  assert.equal(signed.envelope.databaseSchemaVersion, DATABASE_SCHEMA_VERSION);
  assert.equal(signed.envelope.checksumAlgorithm, 'SHA-256');
  assert.match(signed.envelope.checksum, /^[a-f0-9]{64}$/);
  assert.equal(
    buildBackupFilename('2027-01-06T18:30:00.000Z'),
    'TIMEFLOW_2027_Backup_2027-01-07.json', // Vietnam UTC+7 date!
  );

  // Every single store in ALL_STORE_NAMES is present
  for (const storeName of ALL_STORE_NAMES) {
    assert.ok(storeName in signed.envelope.stores, `Missing store ${storeName}`);
  }

  // Valid backup passes validation with exact counts
  const validRes = await validateBackupJson(signed.json);
  assert.equal(validRes.ok, true);
  if (!validRes.ok) return;
  assert.equal(validRes.counts[STORE_NAMES.officeRecords], 3);
  assert.equal(validRes.counts[STORE_NAMES.wfhRecords], 2);
  assert.equal(validRes.counts[STORE_NAMES.attendanceAdjustments], 1);
  assert.equal(validRes.counts[STORE_NAMES.officeSchedules], 1);

  // Key-order independence for canonical SHA-256
  const reordered = {
    stores: signed.envelope.stores,
    checksum: signed.envelope.checksum,
    checksumAlgorithm: signed.envelope.checksumAlgorithm,
    createdAt: signed.envelope.createdAt,
    databaseSchemaVersion: signed.envelope.databaseSchemaVersion,
    databaseName: signed.envelope.databaseName,
    backupVersion: signed.envelope.backupVersion,
    app: signed.envelope.app,
  };
  assert.equal((await validateBackupJson(JSON.stringify(reordered))).ok, true);

  // Payload tampering MUST fail checksum verification
  const tampered = structuredClone(signed.envelope);
  (tampered.stores[STORE_NAMES.officeRecords][0] as Record<string, unknown>).note = 'TAMPERED';
  const tamperedRes = await validateBackupJson(JSON.stringify(tampered));
  assert.equal(tamperedRes.ok, false);
  if (!tamperedRes.ok) {
    assert.ok(tamperedRes.errors.some((e) => e.code === 'CHECKSUM_MISMATCH'));
  }

  // Invalid JSON rejected
  assert.equal((await validateBackupJson('{bad json')).ok, false);

  // Unknown app rejected
  const badApp = structuredClone(signed.envelope) as unknown as Record<string, unknown>;
  badApp.app = 'OTHER_APP';
  const badAppRes = await validateBackupJson(JSON.stringify(badApp));
  assert.equal(badAppRes.ok, false);
  if (!badAppRes.ok) assert.ok(badAppRes.errors.some((e) => e.code === 'UNKNOWN_APP'));

  // Unsupported backup version rejected
  const badVer = structuredClone(signed.envelope) as unknown as Record<string, unknown>;
  badVer.backupVersion = 99;
  const badVerRes = await validateBackupJson(JSON.stringify(badVer));
  assert.equal(badVerRes.ok, false);
  if (!badVerRes.ok) {
    assert.ok(badVerRes.errors.some((e) => e.code === 'UNSUPPORTED_BACKUP_VERSION'));
  }

  // Future schema version rejected
  const futureSchema = structuredClone(signed.envelope) as unknown as Record<string, unknown>;
  futureSchema.databaseSchemaVersion = 99;
  const futureRes = await validateBackupJson(JSON.stringify(futureSchema));
  assert.equal(futureRes.ok, false);
  if (!futureRes.ok) {
    assert.ok(futureRes.errors.some((e) => e.code === 'FUTURE_SCHEMA_VERSION'));
  }

  // Missing store rejected
  const missingStore = structuredClone(signed.envelope);
  delete (missingStore.stores as Record<string, unknown>)[STORE_NAMES.officeSchedules];
  const missingRes = await validateBackupJson(JSON.stringify(missingStore));
  assert.equal(missingRes.ok, false);
  if (!missingRes.ok) {
    assert.ok(missingRes.errors.some((e) => e.code === 'MISSING_STORE'));
  }

  // Duplicate primary key rejected even with valid checksum
  const dupStores = structuredClone(stores);
  dupStores[STORE_NAMES.officeRecords].push(structuredClone(dupStores[STORE_NAMES.officeRecords][0]));
  const dupSigned = await createSignedBackupEnvelope(dupStores, '2027-01-06T10:00:00.000Z');
  assert.equal(dupSigned.ok, true);
  if (dupSigned.ok) {
    const dupRes = await validateBackupJson(dupSigned.json);
    assert.equal(dupRes.ok, false);
    if (!dupRes.ok) {
      assert.ok(dupRes.errors.some((e) => e.code === 'DUPLICATE_PRIMARY_KEY'));
    }
  }

  // Verify checksum payload explicitly excludes `checksum`
  const { checksum: _ignored, ...unsigned } = signed.envelope;
  assert.equal(serializeChecksumPayload(unsigned).includes('"checksum"'), false);
});

test('6. atomic restore replaces all 8 stores without merging and rolls back cleanly on transaction abort', async () => {
  const backupData = buildSampleStoreData();
  const signed = await createSignedBackupEnvelope(backupData, '2027-01-06T10:00:00.000Z');
  assert.equal(signed.ok, true);
  if (!signed.ok) return;

  // Initial database has completely different "existing" data that must be REPLACED (not merged)
  const existingData: BackupStoreDataMap = {
    [STORE_NAMES.attendanceRecords]: [],
    [STORE_NAMES.appSettings]: [],
    [STORE_NAMES.meta]: [],
    [STORE_NAMES.officeRecords]: [
      makeOffice('off-existing-only', '2026-10-10', '08:00', '17:00') as unknown as Record<string, unknown>,
    ],
    [STORE_NAMES.wfhRecords]: [
      makeWfh('wfh-existing-only', '2026-10-11', '09:00', '12:00') as unknown as Record<string, unknown>,
    ],
    [STORE_NAMES.attendanceAdjustments]: [],
    [STORE_NAMES.dayMarkers]: [],
    [STORE_NAMES.officeSchedules]: [makeSchedule({ id: 'sch-old' }) as unknown as Record<string, unknown>],
  };

  // Case A: Mid-restore failure rolls back EVERY store so existing data stays 100% intact
  const failingSim = createRollbackIdbSimulator(existingData, {
    failOnStore: STORE_NAMES.wfhRecords,
  });
  await assert.rejects(() => restoreValidatedBackupToDb(failingSim.db, signed.envelope));
  assert.deepEqual(failingSim.snapshot(), existingData);

  // Case B: Successful restore atomically replaces ALL 8 stores with zero merge leftovers
  const cleanSim = createRollbackIdbSimulator(existingData);
  await restoreValidatedBackupToDb(cleanSim.db, signed.envelope);
  const restored = await readAllStoresFromDb(cleanSim.db);

  for (const storeName of ALL_STORE_NAMES) {
    assert.deepEqual(restored[storeName], backupData[storeName]);
  }
  assert.equal(
    restored[STORE_NAMES.officeRecords].some((r) => r.id === 'off-existing-only'),
    false,
  );
  assert.equal(
    restored[STORE_NAMES.wfhRecords].some((r) => r.id === 'wfh-existing-only'),
    false,
  );

  // Restored data still produces identical M2/M3/M4 results
  const restoredOffice = restored[STORE_NAMES.officeRecords] as unknown as OfficeAttendanceRecord[];
  const restoredWfh = restored[STORE_NAMES.wfhRecords] as unknown as WfhAttendanceRecord[];
  const restoredAdj = restored[STORE_NAMES.attendanceAdjustments] as unknown as AttendanceAdjustmentRecord[];
  const restoredSched = restored[STORE_NAMES.officeSchedules] as unknown as OfficeScheduleVersion[];
  const dailyOffice = groupOfficeByDate(restoredOffice, restoredAdj, restoredSched, '2027-01-06');
  assert.equal(restoredWfh.length, 2);
  assert.equal(dailyOffice.find((d) => d.businessDate === '2027-01-04')?.manualAdjustedMinutes, 30);
  assert.equal(dailyOffice.find((d) => d.businessDate === '2027-01-04')?.sessions.length, 2);
});

test('7. VI and EN M6 settings.reports and settings.backup keys maintain exact recursive parity', () => {
  assert.deepEqual(
    collectKeyPaths(vi.settings.reports as unknown as Record<string, unknown>),
    collectKeyPaths(en.settings.reports as unknown as Record<string, unknown>),
  );
  assert.deepEqual(
    collectKeyPaths(vi.settings.backup as unknown as Record<string, unknown>),
    collectKeyPaths(en.settings.backup as unknown as Record<string, unknown>),
  );
});
