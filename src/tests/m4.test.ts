import assert from 'node:assert/strict';
import test from 'node:test';
import { DATABASE_NAME, DATABASE_SCHEMA_VERSION } from '../db/schema.ts';
import type {
  AttendanceAdjustmentRecord,
  OfficeAttendanceRecord,
  OfficeScheduleVersion,
  WfhAttendanceRecord,
} from '../db/types.ts';
import { en } from '../i18n/en.ts';
import { vi } from '../i18n/vi.ts';
import { DEFAULT_OFFICE_SCHEDULE, DEFAULT_WORKING_DAYS } from '../types/navigation.ts';
import {
  computeMonthlyAttendanceSummary,
  groupOfficeByDate,
  groupOverlapsByDate,
  groupWfhByDate,
} from '../utils/dailyHistory.ts';
import {
  buildDashboardMonthModel,
  formatSignedDuration,
  formatSignedPercent,
  getDaysInMonth,
  isValidMonthPrefix,
  shiftMonthPrefix,
} from '../utils/dashboardAdapter.ts';
import { getVietnamDateKey, vietnamWallTimeToUtcIso } from '../utils/vietnamTime.ts';

function makeSchedule(
  overrides: Partial<OfficeScheduleVersion> = {},
): OfficeScheduleVersion {
  return {
    id: overrides.id ?? 'sched-base',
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
    status: checkOutAt ? 'completed' : 'working',
    note: overrides.note ?? '',
    createdAt: overrides.createdAt ?? checkInAt,
    updatedAt: overrides.updatedAt ?? checkOutAt ?? checkInAt,
    correctionHistory: overrides.correctionHistory ?? [],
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
    status: checkOutAt ? 'completed' : 'working',
    note: overrides.note ?? '',
    createdAt: overrides.createdAt ?? checkInAt,
    updatedAt: overrides.updatedAt ?? checkOutAt ?? checkInAt,
    correctionHistory: overrides.correctionHistory ?? [],
  };
}

function makeAdjustment(
  id: string,
  officeRecordId: string,
  offsetMinutes: number,
  originalOtSnapshotMinutes: number,
  businessDate = '2026-12-15',
): AttendanceAdjustmentRecord {
  return {
    id,
    officeRecordId,
    businessDate,
    offsetMinutes,
    originalOtSnapshotMinutes,
    reason: 'Manual offset',
    createdAt: '2026-12-15T12:00:00.000Z',
  };
}

function collectLeafKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...collectLeafKeys(v as Record<string, unknown>, path));
    } else {
      keys.push(path);
    }
  }
  return keys.sort();
}

const BASE_SCHEDULES = [makeSchedule()];
const TODAY_KEY = '2026-12-31';
const CURRENT_MONTH = '2026-12';

// ==================================================
// A. Period Handling & Vietnam Business-Date Boundaries
// ==================================================

test('1. shiftMonthPrefix handles prev/next navigation and year boundaries cleanly', () => {
  assert.equal(shiftMonthPrefix('2026-12', 1), '2027-01');
  assert.equal(shiftMonthPrefix('2027-01', -1), '2026-12');
  assert.equal(shiftMonthPrefix('2026-03', -1), '2026-02');
  assert.equal(shiftMonthPrefix('2026-12', -12), '2025-12');
});

test('2. getDaysInMonth handles leap years and 30/31-day months', () => {
  assert.equal(getDaysInMonth('2026-12'), 31);
  assert.equal(getDaysInMonth('2026-11'), 30);
  assert.equal(getDaysInMonth('2027-02'), 28);
  assert.equal(getDaysInMonth('2028-02'), 29);
});

test('3. isValidMonthPrefix validates YYYY-MM format and adapter falls back safely', () => {
  assert.equal(isValidMonthPrefix('2026-12'), true);
  assert.equal(isValidMonthPrefix('2027-01'), true);
  assert.equal(isValidMonthPrefix('2026-13'), false);
  assert.equal(isValidMonthPrefix('2026-00'), false);
  assert.equal(isValidMonthPrefix('invalid'), false);

  const model = buildDashboardMonthModel('bad-value', CURRENT_MONTH, [], []);
  assert.equal(model.monthPrefix, CURRENT_MONTH);
  assert.equal(model.isCurrentMonth, true);
});

test('4. Vietnam business-date boundary assigns late UTC instants to next VN month', () => {
  // 2026-11-30T17:30:00Z === 2026-12-01 00:30 VN
  const lateNovUtc = '2026-11-30T17:30:00.000Z';
  const businessDate = getVietnamDateKey(lateNovUtc);
  assert.equal(businessDate, '2026-12-01');

  const wfh = makeWfh('w-cross', businessDate, '00:30', '02:00', {
    checkInAt: lateNovUtc,
    checkOutAt: '2026-11-30T19:00:00.000Z',
  });
  const wDaily = groupWfhByDate([wfh], TODAY_KEY);

  const novModel = buildDashboardMonthModel('2026-11', CURRENT_MONTH, [], wDaily);
  const decModel = buildDashboardMonthModel('2026-12', CURRENT_MONTH, [], wDaily);

  assert.equal(novModel.summary.totalActualWorkedMinutes, 0);
  assert.equal(decModel.summary.totalActualWorkedMinutes, 90);
  assert.equal(decModel.summary.remoteOtMinutes, 90);
});

test('5. Partial weeks at month boundaries are clipped strictly to selected month', () => {
  // December 2026: Dec 1 is Tuesday, Dec 31 is Thursday
  const model = buildDashboardMonthModel('2026-12', CURRENT_MONTH, [], []);
  assert.equal(model.weeklyBars.length, 5);

  const firstWeek = model.weeklyBars[0];
  assert.equal(firstWeek.startDateKey, '2026-12-01');
  assert.equal(firstWeek.endDateKey, '2026-12-06');
  assert.equal(firstWeek.dayCount, 6);
  assert.equal(firstWeek.isPartial, true);

  const midWeek = model.weeklyBars[1];
  assert.equal(midWeek.startDateKey, '2026-12-07');
  assert.equal(midWeek.endDateKey, '2026-12-13');
  assert.equal(midWeek.dayCount, 7);
  assert.equal(midWeek.isPartial, false);

  const lastWeek = model.weeklyBars[4];
  assert.equal(lastWeek.startDateKey, '2026-12-28');
  assert.equal(lastWeek.endDateKey, '2026-12-31');
  assert.equal(lastWeek.dayCount, 4);
  assert.equal(lastWeek.isPartial, true);

  const totalDays = model.weeklyBars.reduce((acc, w) => acc + w.dayCount, 0);
  assert.equal(totalDays, 31);
});

// ==================================================
// B. KPI Correctness & M3 Parity
// ==================================================

test('6. KPI metrics match M3 computeMonthlyAttendanceSummary and compute average per active day', () => {
  const offices = [
    makeOffice('o1', '2026-12-01', '08:00', '18:00'), // 9h (540m), 1h OT (60m)
    makeOffice('o2', '2026-12-08', '08:00', '17:00'), // 8h (480m), 0 OT
    makeOffice('o3', '2026-12-09', '08:00', null), // incomplete -> excluded from worked/avg
  ];
  const wfhs = [
    makeWfh('w1', '2026-12-01', '19:30', '21:00'), // 1.5h (90m) Remote OT on SAME day as o1
    makeWfh('w2', '2026-12-14', '12:00', '13:00'), // 1h (60m) Remote OT (lunch NOT deducted)
  ];

  const oDaily = groupOfficeByDate(offices, [], BASE_SCHEDULES, TODAY_KEY);
  const wDaily = groupWfhByDate(wfhs, TODAY_KEY);
  const m3 = computeMonthlyAttendanceSummary('2026-12', oDaily, wDaily);
  const model = buildDashboardMonthModel('2026-12', CURRENT_MONTH, oDaily, wDaily);

  assert.equal(model.summary.totalActualWorkedMinutes, m3.totalActualWorkedMinutes);
  assert.equal(model.summary.totalActualWorkedMinutes, 1170);
  assert.equal(model.summary.officeOtMinutes, 60);
  assert.equal(model.summary.remoteOtMinutes, 150);
  assert.equal(model.summary.totalOtMinutes, 210);
  assert.equal(model.summary.officeDayCount, 3);
  assert.equal(model.summary.wfhDayCount, 2);

  // Active completed days: 2026-12-01 (mixed, counted ONCE), 2026-12-08, 2026-12-14 = 3 days
  assert.equal(model.activeWorkedDayCount, 3);
  assert.equal(model.avgWorkedMinutesPerDay, Math.round(1170 / 3)); // 390m
});

test('7. Empty month yields zero totals, null average, and clean empty chart flags', () => {
  const model = buildDashboardMonthModel('2026-08', CURRENT_MONTH, [], []);
  assert.equal(model.isCurrentMonth, false);
  assert.equal(model.hasCurrentMonthRecords, false);
  assert.equal(model.hasCompletedWork, false);
  assert.equal(model.summary.totalActualWorkedMinutes, 0);
  assert.equal(model.summary.totalOtMinutes, 0);
  assert.equal(model.summary.officeDayCount, 0);
  assert.equal(model.summary.wfhDayCount, 0);
  assert.equal(model.avgWorkedMinutesPerDay, null);
  assert.equal(model.otDistribution.hasOt, false);
  assert.equal(model.warnings.hasWarnings, false);
  assert.equal(model.weeklyBars.every((w) => w.totalWorkedMinutes === 0), true);
});

// ==================================================
// C. Chart Aggregation & OT Distribution
// ==================================================

test('8. Weekly bars sum exactly to monthly Office, WFH, and Total without duplicating multi-session days', () => {
  const offices = [
    makeOffice('o1', '2026-12-02', '08:00', '12:00'), // 240m
    makeOffice('o2', '2026-12-02', '14:00', '18:00'), // 240m (gap 12-14 NOT counted)
    makeOffice('o3', '2026-12-29', '08:00', '17:00'), // 480m (week 5 partial)
  ];
  const wfhs = [
    makeWfh('w1', '2026-12-02', '19:00', '20:00'), // 60m
    makeWfh('w2', '2026-12-02', '21:00', '22:30'), // 90m
    makeWfh('w3', '2026-12-10', '12:00', '13:30'), // 90m (week 2)
  ];

  const oDaily = groupOfficeByDate(offices, [], BASE_SCHEDULES, TODAY_KEY);
  const wDaily = groupWfhByDate(wfhs, TODAY_KEY);
  const model = buildDashboardMonthModel('2026-12', CURRENT_MONTH, oDaily, wDaily);

  const sumOffice = model.weeklyBars.reduce((s, w) => s + w.officeWorkedMinutes, 0);
  const sumWfh = model.weeklyBars.reduce((s, w) => s + w.wfhWorkedMinutes, 0);
  const sumTotal = model.weeklyBars.reduce((s, w) => s + w.totalWorkedMinutes, 0);

  assert.equal(sumOffice, model.summary.officeWorkedMinutes);
  assert.equal(sumWfh, model.summary.wfhWorkedMinutes);
  assert.equal(sumTotal, model.summary.totalActualWorkedMinutes);

  assert.equal(model.weeklyBars[0].officeWorkedMinutes, 480);
  assert.equal(model.weeklyBars[0].wfhWorkedMinutes, 150);
  assert.equal(model.weeklyBars[1].wfhWorkedMinutes, 90);
  assert.equal(model.weeklyBars[4].officeWorkedMinutes, 480);
  assert.equal(model.weeklyBars[2].hasAnyAttendance, false);
});

test('9. OT distribution keeps Office OT and Remote OT separate and sums to 100%', () => {
  // Mixed: 60m Office OT, 180m Remote OT -> 25% / 75%
  const o1 = makeOffice('o1', '2026-12-08', '08:00', '18:00');
  const w1 = makeWfh('w1', '2026-12-08', '19:00', '22:00');
  const mixed = buildDashboardMonthModel(
    '2026-12',
    CURRENT_MONTH,
    groupOfficeByDate([o1], [], BASE_SCHEDULES, TODAY_KEY),
    groupWfhByDate([w1], TODAY_KEY),
  );
  assert.equal(mixed.otDistribution.hasOt, true);
  assert.equal(mixed.otDistribution.officeOtMinutes, 60);
  assert.equal(mixed.otDistribution.remoteOtMinutes, 180);
  assert.equal(mixed.otDistribution.officePercent, 25);
  assert.equal(mixed.otDistribution.remotePercent, 75);

  // Office-only OT -> 100% / 0%
  const offOnly = buildDashboardMonthModel(
    '2026-12',
    CURRENT_MONTH,
    groupOfficeByDate([o1], [], BASE_SCHEDULES, TODAY_KEY),
    [],
  );
  assert.equal(offOnly.otDistribution.officePercent, 100);
  assert.equal(offOnly.otDistribution.remotePercent, 0);

  // Remote-only OT -> 0% / 100%
  const remOnly = buildDashboardMonthModel(
    '2026-12',
    CURRENT_MONTH,
    [],
    groupWfhByDate([w1], TODAY_KEY),
  );
  assert.equal(remOnly.otDistribution.officePercent, 0);
  assert.equal(remOnly.otDistribution.remotePercent, 100);
});

// ==================================================
// D. Previous-Month Comparison Safety
// ==================================================

test('10. Comparison handles valid positive/negative diffs and exact rounded percentages', () => {
  const offices = [
    // Nov: 8h worked (480m), 2h Office OT (120m -> 10h worked = 600m)
    makeOffice('o-nov', '2026-11-10', '08:00', '19:00'),
    // Dec: 8h worked (480m), 1h Office OT (60m -> 9h worked = 540m)
    makeOffice('o-dec', '2026-12-10', '08:00', '18:00'),
  ];
  const wfhs = [
    // Nov: 1h Remote OT (60m) -> Nov total worked = 660m, total OT = 180m
    makeWfh('w-nov', '2026-11-10', '20:00', '21:00'),
    // Dec: 2h Remote OT (120m) -> Dec total worked = 660m, total OT = 180m
    makeWfh('w-dec', '2026-12-10', '20:00', '22:00'),
  ];

  const model = buildDashboardMonthModel(
    '2026-12',
    CURRENT_MONTH,
    groupOfficeByDate(offices, [], BASE_SCHEDULES, TODAY_KEY),
    groupWfhByDate(wfhs, TODAY_KEY),
  );

  assert.equal(model.comparison.hasUsablePreviousData, true);
  const byKey = new Map(model.comparison.items.map((i) => [i.key, i]));

  assert.equal(byKey.get('totalWorked')?.diffMinutes, 0);
  assert.equal(byKey.get('totalWorked')?.percentChange, 0);
  assert.equal(byKey.get('officeOt')?.diffMinutes, -60);
  assert.equal(byKey.get('officeOt')?.percentChange, -50);
  assert.equal(byKey.get('officeOt')?.status, 'valid');
  assert.equal(byKey.get('remoteOt')?.diffMinutes, 60);
  assert.equal(byKey.get('remoteOt')?.percentChange, 100);
  assert.equal(byKey.get('remoteOt')?.status, 'valid');
});

test('11. Comparison reports no_data when previous month is empty or incomplete-only', () => {
  const dec = makeOffice('o-dec', '2026-12-10', '08:00', '18:00');
  const novIncomplete = makeOffice('o-nov', '2026-11-15', '08:00', null);

  const emptyPrev = buildDashboardMonthModel(
    '2026-12',
    CURRENT_MONTH,
    groupOfficeByDate([dec], [], BASE_SCHEDULES, TODAY_KEY),
    [],
  );
  assert.equal(emptyPrev.comparison.hasPreviousMonthRecords, false);
  assert.equal(emptyPrev.comparison.hasUsablePreviousData, false);
  assert.equal(emptyPrev.comparison.items.every((i) => i.status === 'no_data'), true);
  assert.equal(emptyPrev.comparison.items.every((i) => i.percentChange === null), true);

  const incPrev = buildDashboardMonthModel(
    '2026-12',
    CURRENT_MONTH,
    groupOfficeByDate([dec, novIncomplete], [], BASE_SCHEDULES, TODAY_KEY),
    [],
  );
  assert.equal(incPrev.comparison.hasPreviousMonthRecords, true);
  assert.equal(incPrev.comparison.hasUsablePreviousData, false);
  assert.equal(incPrev.comparison.items.every((i) => i.percentChange === null), true);
});

test('12. Comparison uses zero_baseline instead of dividing by zero (no NaN or Infinity)', () => {
  const novOffice = makeOffice('o-nov', '2026-11-12', '08:00', '17:00'); // Thu, 0 OT
  const decOffice = makeOffice('o-dec', '2026-12-11', '08:00', '18:00'); // Fri, 60m Office OT
  const decWfh = makeWfh('w-dec', '2026-12-11', '19:00', '20:30'); // Fri, 90m Remote OT

  const model = buildDashboardMonthModel(
    '2026-12',
    CURRENT_MONTH,
    groupOfficeByDate([novOffice, decOffice], [], BASE_SCHEDULES, TODAY_KEY),
    groupWfhByDate([decWfh], TODAY_KEY),
  );

  const byKey = new Map(model.comparison.items.map((i) => [i.key, i]));
  const totalOt = byKey.get('totalOt')!;
  assert.equal(totalOt.status, 'zero_baseline');
  assert.equal(totalOt.diffMinutes, 150);
  assert.equal(totalOt.percentChange, null);

  for (const item of model.comparison.items) {
    assert.equal(Number.isFinite(item.diffMinutes), true);
    if (item.percentChange !== null) {
      assert.equal(Number.isFinite(item.percentChange), true);
    }
  }
});

test('13. Signed formatters never emit NaN or Infinity', () => {
  assert.equal(formatSignedDuration(90, 'g', 'p'), '+1g 30p');
  assert.equal(formatSignedDuration(-45, 'g', 'p'), '-45p');
  assert.equal(formatSignedDuration(0, 'g', 'p'), '0p');
  assert.equal(formatSignedPercent(25), '+25%');
  assert.equal(formatSignedPercent(-12.5), '-12.5%');
  assert.equal(formatSignedPercent(0), '0%');
  assert.equal(formatSignedPercent(null), null);
  assert.equal(formatSignedPercent(Number.POSITIVE_INFINITY), null);
  assert.equal(formatSignedPercent(Number.NaN), null);
});

// ==================================================
// E. Data Integrity, Warnings & Schema Preservation
// ==================================================

test('14. Warnings surface incomplete, stale adjustment, and overlap without mutating stored records', () => {
  const oInc = makeOffice('o1', '2026-12-15', '08:00', null); // After overlap day so only 1 overlap date exists
  const oStale = makeOffice('o2', '2026-12-04', '08:00', '17:00', {
    correctionHistory: [
      {
        id: 'cor-1',
        originalCheckInAt: vietnamWallTimeToUtcIso('2026-12-04', '08:00'),
        originalCheckOutAt: vietnamWallTimeToUtcIso('2026-12-04', '18:00'),
        originalNote: '',
        correctedCheckInAt: vietnamWallTimeToUtcIso('2026-12-04', '08:00'),
        correctedCheckOutAt: vietnamWallTimeToUtcIso('2026-12-04', '17:00'),
        correctedNote: '',
        reason: 'Trimmed end time',
        correctedAt: '2026-12-04T12:00:00.000Z',
      },
    ],
  });
  const oOverlap = makeOffice('o3', '2026-12-10', '08:00', '12:00');
  const wOverlap = makeWfh('w3', '2026-12-10', '10:00', '13:00');
  const adj = makeAdjustment('adj-1', 'o2', 30, 60, '2026-12-04');

  const offices = [oInc, oStale, oOverlap];
  const wfhs = [wOverlap];
  const adjs = [adj];

  const oDaily = groupOfficeByDate(offices, adjs, BASE_SCHEDULES, TODAY_KEY);
  const wDaily = groupWfhByDate(wfhs, TODAY_KEY);
  const overlaps = groupOverlapsByDate(offices, wfhs, Date.parse('2026-12-31T05:00:00.000Z'));

  const beforeCorrections = oStale.correctionHistory.length;
  const beforeAdjs = adjs.length;

  const model = buildDashboardMonthModel('2026-12', CURRENT_MONTH, oDaily, wDaily, overlaps);

  assert.equal(model.warnings.hasWarnings, true);
  assert.equal(model.warnings.incompleteDayCount, 1);
  assert.equal(model.warnings.reviewDayCount, 3);
  assert.equal(model.warnings.overlapDayCount, 1);
  assert.equal(model.warnings.incompleteOrReviewDayCount, 3);
  assert.equal(model.warnings.firstWarningDateKey, '2026-12-15');
  assert.equal(model.warnings.firstWarningTab, 'office');

  // Verify stored records & audit trails remain completely untouched
  assert.equal(oStale.correctionHistory.length, beforeCorrections);
  assert.equal(adjs.length, beforeAdjs);
  assert.equal(oInc.checkOutAt, null);
});

test('15. buildDashboardMonthModel is deterministic across repeated calls', () => {
  const offices = [makeOffice('o1', '2026-12-15', '08:00', '18:30')];
  const wfhs = [makeWfh('w1', '2026-12-16', '20:00', '21:30')];
  const oDaily = groupOfficeByDate(offices, [], BASE_SCHEDULES, TODAY_KEY);
  const wDaily = groupWfhByDate(wfhs, TODAY_KEY);

  const first = buildDashboardMonthModel('2026-12', CURRENT_MONTH, oDaily, wDaily);
  const second = buildDashboardMonthModel('2026-12', CURRENT_MONTH, oDaily, wDaily);
  assert.deepEqual(first, second);
});

test('16. VI and EN dashboard.m4 dictionaries have exact matching leaf keys', () => {
  const viKeys = collectLeafKeys(vi.dashboard.m4 as unknown as Record<string, unknown>);
  const enKeys = collectLeafKeys(en.dashboard.m4 as unknown as Record<string, unknown>);
  assert.deepEqual(viKeys, enKeys);
});

test('17. IndexedDB database name and schema version v4 are preserved', () => {
  assert.equal(DATABASE_NAME, 'timeflow_2027_db');
  assert.equal(DATABASE_SCHEMA_VERSION, 4);
});
