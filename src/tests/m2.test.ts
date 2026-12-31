import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  AppSettingsRecord,
  AttendanceAdjustmentRecord,
  OfficeAttendanceRecord,
  OfficeScheduleVersion,
  WfhAttendanceRecord,
} from '../db/types.ts';
import {
  ALL_STORE_NAMES,
  BASELINE_SCHEDULE_ID,
  DATABASE_NAME,
  DATABASE_SCHEMA_VERSION,
  STORE_NAMES,
  buildMigratedBaselineSchedule,
} from '../db/schema.ts';
import { en } from '../i18n/en.ts';
import { vi } from '../i18n/vi.ts';
import { DEFAULT_OFFICE_SCHEDULE } from '../types/navigation.ts';
import {
  aggregateAttendanceMetrics,
  calculateOfficeRecord,
  calculateWfhRecord,
  detectSessionOverlaps,
} from '../utils/attendanceCalc.ts';
import {
  planScheduleChange,
  resolveScheduleForDate,
  validateScheduleRanges,
} from '../utils/scheduleResolver.ts';
import {
  addDaysToDateKey,
  getVietnamDateKey,
  getVietnamMonthPrefix,
  getVietnamWeekDateKeys,
  vietnamWallTimeToUtcIso,
} from '../utils/vietnamTime.ts';

function makeOffice(
  id: string,
  businessDate: string,
  inTime: string,
  outTime: string | null,
  outDate = businessDate,
): OfficeAttendanceRecord {
  const checkInAt = vietnamWallTimeToUtcIso(businessDate, inTime);
  const checkOutAt = outTime ? vietnamWallTimeToUtcIso(outDate, outTime) : null;
  return {
    id,
    recordType: 'office',
    businessDate,
    checkInAt,
    checkOutAt,
    status: checkOutAt ? 'completed' : 'working',
    note: '',
    createdAt: checkInAt,
    updatedAt: checkOutAt ?? checkInAt,
    correctionHistory: [],
  };
}

function makeWfh(
  id: string,
  businessDate: string,
  inTime: string,
  outTime: string | null,
  outDate = businessDate,
): WfhAttendanceRecord {
  const checkInAt = vietnamWallTimeToUtcIso(businessDate, inTime);
  const checkOutAt = outTime ? vietnamWallTimeToUtcIso(outDate, outTime) : null;
  return {
    id,
    recordType: 'wfh',
    businessDate,
    checkInAt,
    checkOutAt,
    status: checkOutAt ? 'completed' : 'working',
    note: '',
    createdAt: checkInAt,
    updatedAt: checkOutAt ?? checkInAt,
    correctionHistory: [],
  };
}

// ---------------------------------------------------------------------------
// OFFICE TESTS (1 - 10)
// ---------------------------------------------------------------------------

test('1. Monday normal attendance (08:00 - 17:00)', () => {
  const rec = makeOffice('o1', '2026-12-28', '08:00', '17:00');
  const calc = calculateOfficeRecord(rec, DEFAULT_OFFICE_SCHEDULE);
  assert.equal(calc.isComplete, true);
  assert.equal(calc.standardCompletedMinutes, 480);
  assert.equal(calc.breakExcludedMinutes, 60);
  assert.equal(calc.actualWorkedMinutes, 480);
  assert.equal(calc.otBeforeMinutes, 0);
  assert.equal(calc.otAfterMinutes, 0);
  assert.equal(calc.originalOtMinutes, 0);
  assert.equal(calc.missingStandardMinutes, 0);
  assert.equal(calc.isLateCheckIn, false);
  assert.equal(calc.isEarlyCheckOut, false);
});

test('2. Monday early Check In (07:15 - 17:00)', () => {
  const rec = makeOffice('o2', '2026-12-28', '07:15', '17:00');
  const calc = calculateOfficeRecord(rec, DEFAULT_OFFICE_SCHEDULE);
  assert.equal(calc.otBeforeMinutes, 45);
  assert.equal(calc.otAfterMinutes, 0);
  assert.equal(calc.originalOtMinutes, 45);
  assert.equal(calc.standardCompletedMinutes, 480);
  assert.equal(calc.actualWorkedMinutes, 525);
  assert.equal(calc.missingStandardMinutes, 0);
});

test('3. Monday late Check In (08:30 - 17:00)', () => {
  const rec = makeOffice('o3', '2026-12-28', '08:30', '17:00');
  const calc = calculateOfficeRecord(rec, DEFAULT_OFFICE_SCHEDULE);
  assert.equal(calc.standardCompletedMinutes, 450);
  assert.equal(calc.missingStandardMinutes, 30);
  assert.equal(calc.originalOtMinutes, 0);
  assert.equal(calc.isLateCheckIn, true);
});

test('4. Monday late Check Out (08:00 - 18:30)', () => {
  const rec = makeOffice('o4', '2026-12-28', '08:00', '18:30');
  const calc = calculateOfficeRecord(rec, DEFAULT_OFFICE_SCHEDULE);
  assert.equal(calc.standardCompletedMinutes, 480);
  assert.equal(calc.otAfterMinutes, 90);
  assert.equal(calc.originalOtMinutes, 90);
  assert.equal(calc.actualWorkedMinutes, 570);
  assert.equal(calc.missingStandardMinutes, 0);
});

test('5. Early Check In AND late Check Out (07:30 - 18:00)', () => {
  const rec = makeOffice('o5', '2026-12-28', '07:30', '18:00');
  const calc = calculateOfficeRecord(rec, DEFAULT_OFFICE_SCHEDULE);
  assert.equal(calc.otBeforeMinutes, 30);
  assert.equal(calc.otAfterMinutes, 60);
  assert.equal(calc.originalOtMinutes, 90);
  assert.equal(calc.standardCompletedMinutes, 480);
  assert.equal(calc.actualWorkedMinutes, 570);
});

test('6. Saturday standard schedule (08:00 - 12:00)', () => {
  const rec = makeOffice('o6', '2027-01-02', '08:00', '12:00');
  const calc = calculateOfficeRecord(rec, DEFAULT_OFFICE_SCHEDULE);
  assert.equal(calc.expectedStandardMinutes, 240);
  assert.equal(calc.standardCompletedMinutes, 240);
  assert.equal(calc.breakExcludedMinutes, 0);
  assert.equal(calc.originalOtMinutes, 0);
  assert.equal(calc.missingStandardMinutes, 0);
});

test('7. Saturday OT after 13:00 with fixed 12:00-13:00 break excluded (08:00 - 15:00)', () => {
  const rec = makeOffice('o7', '2027-01-02', '08:00', '15:00');
  const calc = calculateOfficeRecord(rec, DEFAULT_OFFICE_SCHEDULE);
  assert.equal(calc.standardCompletedMinutes, 240);
  assert.equal(calc.breakExcludedMinutes, 60);
  assert.equal(calc.otAfterMinutes, 120);
  assert.equal(calc.originalOtMinutes, 120);
  assert.equal(calc.actualWorkedMinutes, 360);
});

test('8. Sunday Office attendance entirely OT (fixed 12:00-13:00 break excluded)', () => {
  const recMorning = makeOffice('o8a', '2027-01-03', '09:00', '12:00');
  const calcA = calculateOfficeRecord(recMorning, DEFAULT_OFFICE_SCHEDULE);
  assert.equal(calcA.expectedStandardMinutes, 0);
  assert.equal(calcA.standardCompletedMinutes, 0);
  assert.equal(calcA.originalOtMinutes, 180);
  assert.equal(calcA.actualWorkedMinutes, 180);

  const recFull = makeOffice('o8b', '2027-01-03', '09:00', '15:00');
  const calcB = calculateOfficeRecord(recFull, DEFAULT_OFFICE_SCHEDULE);
  assert.equal(calcB.breakExcludedMinutes, 60);
  assert.equal(calcB.originalOtMinutes, 300);
  assert.equal(calcB.actualWorkedMinutes, 300);
});

test('9. Break exclusion during 12:00-13:00 never counts as working or OT', () => {
  const rec = makeOffice('o9', '2026-12-29', '11:30', '13:30');
  const calc = calculateOfficeRecord(rec, DEFAULT_OFFICE_SCHEDULE);
  assert.equal(calc.breakExcludedMinutes, 60);
  assert.equal(calc.standardCompletedMinutes, 60);
  assert.equal(calc.actualWorkedMinutes, 60);
  assert.equal(calc.originalOtMinutes, 0);
});

test('10. Missing standard time is completely independent of OT (08:30 - 18:00)', () => {
  const rec = makeOffice('o10', '2026-12-28', '08:30', '18:00');
  const calc = calculateOfficeRecord(rec, DEFAULT_OFFICE_SCHEDULE);
  assert.equal(calc.standardCompletedMinutes, 450); // 7h30m
  assert.equal(calc.missingStandardMinutes, 30); // 30m missing
  assert.equal(calc.otAfterMinutes, 60); // 1h OT
  assert.equal(calc.originalOtMinutes, 60);
  assert.equal(calc.adjustedOtMinutes, 60); // NEVER auto-offset!
  assert.equal(calc.remainingMissingMinutes, 30);
});

// ---------------------------------------------------------------------------
// WFH TESTS (11 - 16)
// ---------------------------------------------------------------------------

test('11. Weekday WFH (20:00 - 22:00) = 2h Remote OT', () => {
  const rec = makeWfh('w1', '2026-12-28', '20:00', '22:00');
  const calc = calculateWfhRecord(rec);
  assert.equal(calc.actualWorkedMinutes, 120);
  assert.equal(calc.remoteOtMinutes, 120);
});

test('12. Saturday WFH (08:00 - 12:00) = 4h Remote OT', () => {
  const rec = makeWfh('w2', '2027-01-02', '08:00', '12:00');
  const calc = calculateWfhRecord(rec);
  assert.equal(calc.actualWorkedMinutes, 240);
  assert.equal(calc.remoteOtMinutes, 240);
});

test('13. Sunday WFH (09:00 - 12:00) = 3h Remote OT', () => {
  const rec = makeWfh('w3', '2027-01-03', '09:00', '12:00');
  const calc = calculateWfhRecord(rec);
  assert.equal(calc.actualWorkedMinutes, 180);
  assert.equal(calc.remoteOtMinutes, 180);
});

test('14. Holiday WFH (explicitly marked date) = 100% Remote OT', () => {
  const rec = makeWfh('w4', '2027-01-01', '10:00', '14:00');
  const calc = calculateWfhRecord(rec);
  assert.equal(calc.actualWorkedMinutes, 240);
  assert.equal(calc.remoteOtMinutes, 240);
});

test('15. WFH does NOT deduct 12:00-13:00 Office break', () => {
  const rec = makeWfh('w5', '2026-12-28', '11:30', '13:30');
  const calc = calculateWfhRecord(rec);
  assert.equal(calc.actualWorkedMinutes, 120);
  assert.equal(calc.remoteOtMinutes, 120);
});

test('16. WFH and Office coexistence & overlap detection warning', () => {
  const office = makeOffice('o16', '2026-12-28', '08:00', '17:00');
  const wfhEvening = makeWfh('w16a', '2026-12-28', '20:00', '22:00');
  assert.equal(
    detectSessionOverlaps([office], [wfhEvening], Date.now()).length,
    0,
  );

  const wfhOverlap = makeWfh('w16b', '2026-12-28', '16:30', '18:00');
  const warnings = detectSessionOverlaps([office], [wfhOverlap], Date.now());
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].overlapMinutes, 30);
});

// ---------------------------------------------------------------------------
// GENERAL, ADJUSTMENT, BOUNDARIES, TIMEZONE & PARITY TESTS (17 - 27)
// ---------------------------------------------------------------------------

test('18. Invalid Check Out (<= Check In) returns isInvalidRange', () => {
  const invalidOffice = makeOffice('o18', '2026-12-28', '17:00', '08:00');
  const calcO = calculateOfficeRecord(invalidOffice, DEFAULT_OFFICE_SCHEDULE);
  assert.equal(calcO.isInvalidRange, true);
  assert.equal(calcO.actualWorkedMinutes, 0);

  const invalidWfh = makeWfh('w18', '2026-12-28', '22:00', '20:00');
  const calcW = calculateWfhRecord(invalidWfh);
  assert.equal(calcW.isInvalidRange, true);
  assert.equal(calcW.remoteOtMinutes, 0);
});

test('19. Incomplete session (null checkOutAt) reports incomplete and 0 worked', () => {
  const openRec = makeOffice('o19', '2026-12-28', '08:00', null);
  const calc = calculateOfficeRecord(openRec, DEFAULT_OFFICE_SCHEDULE);
  assert.equal(calc.isComplete, false);
  assert.equal(calc.isInvalidRange, false);
  assert.equal(calc.actualWorkedMinutes, 0);
});

test('21. Manual OT adjustment preserves original OT and updates adjusted/remaining metrics', () => {
  const rec = makeOffice('o21', '2026-12-28', '08:30', '18:00');
  const adj: AttendanceAdjustmentRecord = {
    id: 'adj1',
    officeRecordId: 'o21',
    businessDate: '2026-12-28',
    offsetMinutes: 30,
    originalOtSnapshotMinutes: 60,
    reason: 'Cover 30m late check-in',
    createdAt: '2026-12-28T12:00:00.000Z',
  };
  const calc = calculateOfficeRecord(rec, DEFAULT_OFFICE_SCHEDULE, [adj]);
  assert.equal(calc.originalOtMinutes, 60); // preserved!
  assert.equal(calc.manualAdjustedMinutes, 30);
  assert.equal(calc.adjustedOtMinutes, 30);
  assert.equal(calc.missingStandardMinutes, 30); // original missing preserved!
  assert.equal(calc.remainingMissingMinutes, 0);
});

test('22. Schema metadata v3 preserves v1/v2 stores and adds office_schedules', () => {
  assert.equal(DATABASE_NAME, 'timeflow_2027_db');
  assert.equal(DATABASE_SCHEMA_VERSION, 3);
  assert.ok(ALL_STORE_NAMES.includes(STORE_NAMES.attendanceRecords));
  assert.ok(ALL_STORE_NAMES.includes(STORE_NAMES.appSettings));
  assert.ok(ALL_STORE_NAMES.includes(STORE_NAMES.meta));
  assert.ok(ALL_STORE_NAMES.includes(STORE_NAMES.officeRecords));
  assert.ok(ALL_STORE_NAMES.includes(STORE_NAMES.wfhRecords));
  assert.ok(ALL_STORE_NAMES.includes(STORE_NAMES.attendanceAdjustments));
  assert.ok(ALL_STORE_NAMES.includes(STORE_NAMES.dayMarkers));
  assert.ok(ALL_STORE_NAMES.includes(STORE_NAMES.officeSchedules));
});

test('24 & 25. Vietnam timezone conversion & midnight/month/year boundaries (independent of OS TZ)', () => {
  // 2026-12-31 18:00 UTC === 2027-01-01 01:00 in Asia/Ho_Chi_Minh
  // (in California PST UTC-8, this is still 2026-12-31 10:00 AM!)
  const utcNewYear = '2026-12-31T18:00:00.000Z';
  assert.equal(getVietnamDateKey(utcNewYear), '2027-01-01');
  assert.equal(getVietnamMonthPrefix('2027-01-01'), '2027-01');
  assert.equal(
    vietnamWallTimeToUtcIso('2027-01-01', '01:00'),
    '2026-12-31T18:00:00.000Z',
  );

  // Midnight crossing WFH session: 2026-12-31 23:00 VN -> 2027-01-01 01:30 VN = 150 min
  const crossYearWfh = makeWfh('wx', '2026-12-31', '23:00', '01:30', '2027-01-01');
  const calc = calculateWfhRecord(crossYearWfh);
  assert.equal(calc.crossesMidnight, true);
  assert.equal(calc.remoteOtMinutes, 150);

  // Month boundary week calculation
  assert.equal(addDaysToDateKey('2026-12-31', 1), '2027-01-01');
  const week = getVietnamWeekDateKeys('2026-12-31');
  assert.equal(week[0], '2026-12-28'); // Monday
  assert.equal(week[6], '2027-01-03'); // Sunday
});

test('26. Daily / weekly / monthly OT aggregation derives cleanly from underlying records', () => {
  const officeMon = makeOffice('o-mon', '2026-12-28', '08:00', '18:00'); // 60m OT, 540m worked
  const officeThu = makeOffice('o-thu', '2026-12-31', '08:00', '17:30'); // 30m OT, 510m worked
  const wfhThu = makeWfh('w-thu', '2026-12-31', '20:00', '22:00'); // 120m remote OT
  const wfhNextYear = makeWfh('w-ny', '2027-01-02', '09:00', '11:00'); // 120m remote OT (same week, NEXT month!)

  const metrics = aggregateAttendanceMetrics(
    [officeMon, officeThu],
    [wfhThu, wfhNextYear],
    [],
    DEFAULT_OFFICE_SCHEDULE,
    '2026-12-31',
  );

  // Today (2026-12-31)
  assert.equal(metrics.today.officeOtMinutes, 30);
  assert.equal(metrics.today.remoteOtMinutes, 120);
  assert.equal(metrics.today.totalOtMinutes, 150);

  // Week (2026-12-28 .. 2027-01-03) includes Jan 2!
  assert.equal(metrics.week.officeOtMinutes, 90);
  assert.equal(metrics.week.remoteOtMinutes, 240);
  assert.equal(metrics.week.totalOtMinutes, 330);

  // Month (2026-12 only) excludes Jan 2!
  assert.equal(metrics.month.officeOtMinutes, 90);
  assert.equal(metrics.month.remoteOtMinutes, 120);
  assert.equal(metrics.month.totalOtMinutes, 210);
});

test('27. Vietnamese and English dictionaries have exact key parity', () => {
  const flattenKeys = (obj: object, prefix = ''): string[] =>
    Object.entries(obj).flatMap(([k, v]) =>
      v && typeof v === 'object'
        ? flattenKeys(v as object, `${prefix}${k}.`)
        : [`${prefix}${k}`],
    );
  const viKeys = flattenKeys(vi).sort();
  const enKeys = flattenKeys(en).sort();
  assert.deepEqual(viKeys, enKeys);
});

// ---------------------------------------------------------------------------
// M2 CLOSEOUT: EFFECTIVE-DATED OFFICE SCHEDULES & SAFETY TESTS (28 - 35)
// ---------------------------------------------------------------------------

test('28. Baseline migration copies exact legacy schedule (including custom break) & earliest businessDate', () => {
  const legacySettings: AppSettingsRecord = {
    id: 'default',
    displayName: 'Alex',
    language: 'vi',
    appearance: 'light',
    workingHours: { startTime: '08:30', endTime: '17:30', breakMinutes: 60 },
    workingDays: ['mon', 'tue', 'wed', 'thu', 'fri'],
    officeSchedule: {
      weekdayStart: '08:30',
      weekdayEnd: '17:30',
      saturdayStart: '08:00',
      saturdayEnd: '12:00',
      breakStart: '11:45',
      breakEnd: '12:45',
    },
    updatedAt: '2026-12-20T01:00:00.000Z',
  };

  const baselineWithRecords = buildMigratedBaselineSchedule(
    legacySettings,
    [{ businessDate: '2026-12-28' }, { businessDate: '2026-12-15' }],
    '2026-12-31T02:00:00.000Z',
  );
  assert.equal(baselineWithRecords.id, BASELINE_SCHEDULE_ID);
  assert.equal(baselineWithRecords.effectiveFrom, '2026-12-15');
  assert.equal(baselineWithRecords.effectiveTo, null);
  assert.equal(baselineWithRecords.weekdayStart, '08:30');
  assert.equal(baselineWithRecords.weekdayEnd, '17:30');
  assert.equal(baselineWithRecords.breakStart, '11:45');
  assert.equal(baselineWithRecords.breakEnd, '12:45');
  assert.deepEqual(baselineWithRecords.workingDays, [
    'mon',
    'tue',
    'wed',
    'thu',
    'fri',
  ]);
  assert.equal(baselineWithRecords.timezone, 'Asia/Ho_Chi_Minh');

  // Empty records & missing legacy schedule -> uses current VN date and DEFAULT_OFFICE_SCHEDULE
  const baselineEmpty = buildMigratedBaselineSchedule(
    null,
    [],
    '2026-12-31T18:00:00.000Z', // 2027-01-01 01:00 VN
  );
  assert.equal(baselineEmpty.effectiveFrom, '2027-01-01');
  assert.equal(baselineEmpty.weekdayStart, DEFAULT_OFFICE_SCHEDULE.weekdayStart);
  assert.equal(baselineEmpty.breakStart, '12:00');
  assert.equal(baselineEmpty.breakEnd, '13:00');
});

test('29. New schedule versions always use fixed 12:00-13:00 break, reject retroactive dates, and never overlap', () => {
  const baseline: OfficeScheduleVersion = {
    id: BASELINE_SCHEDULE_ID,
    effectiveFrom: '2026-12-01',
    effectiveTo: null,
    weekdayStart: '08:00',
    weekdayEnd: '17:00',
    saturdayStart: '08:00',
    saturdayEnd: '12:00',
    workingDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
    breakStart: '11:45',
    breakEnd: '12:45',
    timezone: 'Asia/Ho_Chi_Minh',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };

  // Retroactive change rejected
  const retro = planScheduleChange(
    [baseline],
    {
      effectiveFrom: '2026-12-30',
      weekdayStart: '08:30',
      weekdayEnd: '17:30',
      saturdayStart: '08:00',
      saturdayEnd: '12:00',
      workingDays: ['mon', 'tue', 'wed', 'thu', 'fri'],
    },
    '2026-12-31',
  );
  assert.equal(retro.ok, false);

  // Valid future schedule effective 2027-01-04
  const futurePlan = planScheduleChange(
    [baseline],
    {
      effectiveFrom: '2027-01-04',
      weekdayStart: '08:30',
      weekdayEnd: '17:30',
      saturdayStart: '08:30',
      saturdayEnd: '12:30',
      workingDays: ['mon', 'tue', 'wed', 'thu', 'fri'],
    },
    '2026-12-31',
    '2026-12-31T08:00:00.000Z',
    () => 'sch_jan4',
  );
  assert.equal(futurePlan.ok, true);
  assert.equal(futurePlan.nextVersions.length, 2);
  assert.equal(futurePlan.nextVersions[0].effectiveTo, '2027-01-03');
  // Legacy baseline custom break stays preserved!
  assert.equal(futurePlan.nextVersions[0].breakStart, '11:45');
  assert.equal(futurePlan.nextVersions[0].breakEnd, '12:45');
  // New schedule enforces fixed 12:00-13:00!
  assert.equal(futurePlan.createdOrUpdated.breakStart, '12:00');
  assert.equal(futurePlan.createdOrUpdated.breakEnd, '13:00');
  assert.equal(validateScheduleRanges(futurePlan.nextVersions).ok, true);

  // Insert an even later future change (2027-01-15) -> earlier schedule closes 2027-01-14
  const jan15 = planScheduleChange(
    futurePlan.nextVersions,
    {
      effectiveFrom: '2027-01-15',
      weekdayStart: '09:00',
      weekdayEnd: '18:00',
      saturdayStart: '08:00',
      saturdayEnd: '12:00',
      workingDays: ['mon', 'tue', 'wed', 'thu', 'fri'],
    },
    '2026-12-31',
    '2026-12-31T08:05:00.000Z',
    () => 'sch_jan15',
  );
  assert.equal(jan15.ok, true);
  assert.equal(jan15.nextVersions.length, 3);
  assert.equal(jan15.nextVersions[1].effectiveTo, '2027-01-14');
  assert.equal(jan15.nextVersions[2].effectiveTo, null);

  // Overlap detection catches invalid ranges
  const overlapping: OfficeScheduleVersion[] = [
    { ...baseline, effectiveTo: '2027-01-05' },
    { ...futurePlan.createdOrUpdated, effectiveFrom: '2027-01-04', effectiveTo: null },
  ];
  assert.equal(validateScheduleRanges(overlapping).ok, false);
});

test('30. Old dates use old schedule, new dates use new schedule, future changes do not affect earlier records', () => {
  const schedules: OfficeScheduleVersion[] = [
    {
      id: 'sch_old',
      effectiveFrom: '2026-12-01',
      effectiveTo: '2027-01-03',
      weekdayStart: '08:00',
      weekdayEnd: '17:00',
      saturdayStart: '08:00',
      saturdayEnd: '12:00',
      workingDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
      breakStart: '12:00',
      breakEnd: '13:00',
      timezone: 'Asia/Ho_Chi_Minh',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
    {
      id: 'sch_new',
      effectiveFrom: '2027-01-04',
      effectiveTo: '2027-01-14',
      weekdayStart: '08:30',
      weekdayEnd: '17:30',
      saturdayStart: '08:00',
      saturdayEnd: '12:00',
      workingDays: ['mon', 'tue', 'wed', 'thu', 'fri'],
      breakStart: '12:00',
      breakEnd: '13:00',
      timezone: 'Asia/Ho_Chi_Minh',
      createdAt: '2026-12-31T00:00:00.000Z',
      updatedAt: '2026-12-31T00:00:00.000Z',
    },
    {
      id: 'sch_future',
      effectiveFrom: '2027-01-15',
      effectiveTo: null,
      weekdayStart: '09:00',
      weekdayEnd: '18:00',
      saturdayStart: '08:00',
      saturdayEnd: '12:00',
      workingDays: ['mon', 'tue', 'wed', 'thu', 'fri'],
      breakStart: '12:00',
      breakEnd: '13:00',
      timezone: 'Asia/Ho_Chi_Minh',
      createdAt: '2026-12-31T00:01:00.000Z',
      updatedAt: '2026-12-31T00:01:00.000Z',
    },
  ];

  // Record BEFORE effective date (2026-12-28 Mon, 08:30 - 18:00) -> old 08:00-17:00 => 30m missing, 60m OT
  const oldRec = makeOffice('old', '2026-12-28', '08:30', '18:00');
  const oldCalc = calculateOfficeRecord(oldRec, schedules);
  assert.equal(oldCalc.missingStandardMinutes, 30);
  assert.equal(oldCalc.originalOtMinutes, 60);

  // Date earlier than earliest version falls back to baseline (never future!)
  assert.equal(resolveScheduleForDate(schedules, '2026-01-01').weekdayStart, '08:00');

  // Record ON new effective date (2027-01-04 Mon, 08:30 - 18:00) -> new 08:30-17:30 => 0m missing, 30m OT
  const newRec = makeOffice('new', '2027-01-04', '08:30', '18:00');
  const newCalc = calculateOfficeRecord(newRec, schedules);
  assert.equal(newCalc.missingStandardMinutes, 0);
  assert.equal(newCalc.originalOtMinutes, 30);

  // Record BEFORE 2027-01-15 (2027-01-05 Tue, 08:30 - 18:00) still uses 2027-01-04 schedule (30m OT, not 09:00-18:00!)
  const midRec = makeOffice('mid', '2027-01-05', '08:30', '18:00');
  const midCalc = calculateOfficeRecord(midRec, schedules);
  assert.equal(midCalc.missingStandardMinutes, 0);
  assert.equal(midCalc.originalOtMinutes, 30);
});

test('31. Cross-midnight Office session resolves ONE schedule using primary businessDate', () => {
  const schedules: OfficeScheduleVersion[] = [
    {
      id: 'sch_before',
      effectiveFrom: '2026-12-01',
      effectiveTo: '2027-01-03',
      weekdayStart: '08:00',
      weekdayEnd: '17:00',
      saturdayStart: '08:00',
      saturdayEnd: '12:00',
      workingDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
      breakStart: '12:00',
      breakEnd: '13:00',
      timezone: 'Asia/Ho_Chi_Minh',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
    {
      id: 'sch_after',
      effectiveFrom: '2027-01-04',
      effectiveTo: null,
      weekdayStart: '10:00',
      weekdayEnd: '19:00',
      saturdayStart: '08:00',
      saturdayEnd: '12:00',
      workingDays: ['mon', 'tue', 'wed', 'thu', 'fri'],
      breakStart: '12:00',
      breakEnd: '13:00',
      timezone: 'Asia/Ho_Chi_Minh',
      createdAt: '2026-12-31T00:00:00.000Z',
      updatedAt: '2026-12-31T00:00:00.000Z',
    },
  ];

  // Sunday 2027-01-03 23:00 -> Monday 2027-01-04 09:00 VN
  // Uses primary businessDate 2027-01-03 schedule (08:00-17:00 weekday, NOT 10:00-19:00!)
  // Sun 23:00-24:00 = 60m OT; Mon 00:00-08:00 = 480m OT before; Mon 08:00-09:00 = 60m standard.
  const cross = makeOffice('cm', '2027-01-03', '23:00', '09:00', '2027-01-04');
  const calc = calculateOfficeRecord(cross, schedules);
  assert.equal(calc.crossesMidnight, true);
  assert.equal(calc.standardCompletedMinutes, 60);
  assert.equal(calc.otBeforeMinutes, 480);
  assert.equal(calc.otAfterMinutes, 60);
  assert.equal(calc.originalOtMinutes, 540);
});

test('32. Existing manual OT adjustments are flagged (never deleted or clamped) when schedule shifts', () => {
  const rec = makeOffice('adj-rec', '2027-01-04', '08:30', '18:00');
  const adj: AttendanceAdjustmentRecord = {
    id: 'adj-keep',
    officeRecordId: 'adj-rec',
    businessDate: '2027-01-04',
    offsetMinutes: 45,
    originalOtSnapshotMinutes: 60,
    reason: 'Legacy offset before schedule changed',
    createdAt: '2027-01-04T12:00:00.000Z',
  };

  // Under 08:30-17:30 schedule, originalOt = 30m, missing = 0m
  const shiftedSchedule: OfficeScheduleVersion[] = [
    {
      id: 'sch_shift',
      effectiveFrom: '2027-01-04',
      effectiveTo: null,
      weekdayStart: '08:30',
      weekdayEnd: '17:30',
      saturdayStart: '08:00',
      saturdayEnd: '12:00',
      workingDays: ['mon', 'tue', 'wed', 'thu', 'fri'],
      breakStart: '12:00',
      breakEnd: '13:00',
      timezone: 'Asia/Ho_Chi_Minh',
      createdAt: '2027-01-04T00:00:00.000Z',
      updatedAt: '2027-01-04T00:00:00.000Z',
    },
  ];

  const calc = calculateOfficeRecord(rec, shiftedSchedule, [adj]);
  assert.equal(adj.offsetMinutes, 45); // never mutated
  assert.equal(adj.originalOtSnapshotMinutes, 60); // never rewritten
  assert.equal(calc.manualAdjustedMinutes, 45);
  assert.equal(calc.adjustmentExceedsOt, true);
  assert.equal(calc.adjustmentExceedsMissing, true);
  assert.equal(calc.adjustmentSnapshotMismatch, true);
  assert.equal(calc.adjustmentNeedsReview, true);
});

test('33. Dashboard aggregation and individual record calculations match across mixed schedule versions', () => {
  const schedules: OfficeScheduleVersion[] = [
    {
      id: 's1',
      effectiveFrom: '2026-12-01',
      effectiveTo: '2026-12-30',
      weekdayStart: '08:00',
      weekdayEnd: '17:00',
      saturdayStart: '08:00',
      saturdayEnd: '12:00',
      workingDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
      breakStart: '12:00',
      breakEnd: '13:00',
      timezone: 'Asia/Ho_Chi_Minh',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
    {
      id: 's2',
      effectiveFrom: '2026-12-31',
      effectiveTo: null,
      weekdayStart: '08:30',
      weekdayEnd: '17:30',
      saturdayStart: '08:00',
      saturdayEnd: '12:00',
      workingDays: ['mon', 'tue', 'wed', 'thu', 'fri'],
      breakStart: '12:00',
      breakEnd: '13:00',
      timezone: 'Asia/Ho_Chi_Minh',
      createdAt: '2026-12-31T00:00:00.000Z',
      updatedAt: '2026-12-31T00:00:00.000Z',
    },
  ];

  const mon = makeOffice('m', '2026-12-28', '08:00', '18:00'); // s1 -> 60m OT
  const thu = makeOffice('t', '2026-12-31', '08:30', '18:00'); // s2 -> 30m OT
  const wfhLunch = makeWfh('wl', '2026-12-31', '11:30', '13:30'); // 120m Remote OT, no break

  const calcMon = calculateOfficeRecord(mon, schedules);
  const calcThu = calculateOfficeRecord(thu, schedules);
  const calcWfh = calculateWfhRecord(wfhLunch);

  const metrics = aggregateAttendanceMetrics(
    [mon, thu],
    [wfhLunch],
    [],
    schedules,
    '2026-12-31',
  );

  assert.equal(calcMon.originalOtMinutes, 60);
  assert.equal(calcThu.originalOtMinutes, 30);
  assert.equal(calcWfh.remoteOtMinutes, 120);
  assert.equal(metrics.week.officeOtMinutes, calcMon.originalOtMinutes + calcThu.originalOtMinutes);
  assert.equal(metrics.week.remoteOtMinutes, calcWfh.remoteOtMinutes);
  assert.equal(metrics.week.totalOtMinutes, 210);
});
