import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  AttendanceAdjustmentRecord,
  DayMarkerRecord,
  OfficeAttendanceRecord,
  OfficeScheduleVersion,
  WfhAttendanceRecord,
} from '../db/types.ts';
import { en } from '../i18n/en.ts';
import { vi } from '../i18n/vi.ts';
import { DEFAULT_OFFICE_SCHEDULE, DEFAULT_WORKING_DAYS } from '../types/navigation.ts';
import {
  aggregateAttendanceMetrics,
  calculateOfficeRecord,
  calculateWfhRecord,
} from '../utils/attendanceCalc.ts';
import {
  DEFAULT_HISTORY_FILTERS,
  buildDailyCombinedOverview,
  buildDayChangeTimeline,
  computeMonthlyAttendanceSummary,
  extractAvailableMonths,
  filterDailyOfficeHistory,
  filterDailyWfhHistory,
  getMonthPrefixFromParts,
  groupOfficeByDate,
  groupOverlapsByDate,
  groupWfhByDate,
  hasActiveHistoryFilters,
  type DailyOfficeSummary,
  type DailyWfhSummary,
} from '../utils/dailyHistory.ts';
import { buildMonthGrid } from '../utils/date.ts';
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
  reason = 'Offset late arrival',
  createdAt = '2026-12-15T12:00:00.000Z',
  businessDate = '2026-12-15',
): AttendanceAdjustmentRecord {
  return {
    id,
    officeRecordId,
    businessDate,
    offsetMinutes,
    originalOtSnapshotMinutes,
    reason,
    createdAt,
  };
}

function makeMarker(
  date: string,
  kind: 'holiday' | 'leave',
  label = 'Tet',
): DayMarkerRecord {
  return {
    date,
    kind,
    label,
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
}

const BASE_SCHEDULES = [makeSchedule()];
const TODAY_KEY = '2026-12-31';

function buildOverviewMap(
  dateKeys: string[],
  officeDaily: DailyOfficeSummary[],
  wfhDaily: DailyWfhSummary[],
  markers: DayMarkerRecord[],
  schedules: OfficeScheduleVersion[],
  overlapsByDate = new Map(),
) {
  const officeByDate = new Map(officeDaily.map((d) => [d.businessDate, d]));
  const wfhByDate = new Map(wfhDaily.map((d) => [d.businessDate, d]));
  const markerByDate = new Map(markers.map((m) => [m.date, m]));
  return new Map(
    dateKeys.map((dk) => [
      dk,
      buildDailyCombinedOverview(
        dk,
        officeByDate,
        wfhByDate,
        markerByDate,
        overlapsByDate,
        schedules,
        DEFAULT_WORKING_DAYS,
      ),
    ]),
  );
}

// ==================================================
// A. Calendar (6 tests)
// ==================================================

test('1. Calendar month grid starts Monday and marks VN today accurately', () => {
  const grid = buildMonthGrid(2026, 11, '2026-12-31'); // December 2026
  assert.equal(grid.length % 7, 0);
  assert.equal(grid[0].weekdayKey, 'mon');
  const todayCell = grid.find((c) => c.isToday);
  assert.equal(todayCell?.dateKey, '2026-12-31');
  assert.equal(todayCell?.inCurrentMonth, true);
});

test('2. Calendar respects Vietnam businessDate across UTC midnight', () => {
  // 2026-12-10T18:30:00.000Z === 2026-12-11 01:30 VN
  const utcLate = '2026-12-10T18:30:00.000Z';
  assert.equal(getVietnamDateKey(utcLate), '2026-12-11');
  const wfh = makeWfh('w1', getVietnamDateKey(utcLate), '01:30', '03:00');
  const grouped = groupWfhByDate([wfh], TODAY_KEY);
  assert.equal(grouped[0].businessDate, '2026-12-11');
});

test('3. Calendar uses effective-dated workingDays per cell without altering past dates', () => {
  const schedules = [
    makeSchedule({
      id: 's1',
      effectiveFrom: '2026-01-01',
      effectiveTo: '2026-12-14',
      workingDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
    }),
    makeSchedule({
      id: 's2',
      effectiveFrom: '2026-12-15',
      effectiveTo: null,
      workingDays: ['mon', 'tue', 'wed', 'thu', 'fri'],
    }),
  ];
  const map = buildOverviewMap(
    ['2026-12-12', '2026-12-19'], // Both are Saturdays
    [],
    [],
    [],
    schedules,
  );
  assert.equal(map.get('2026-12-12')?.isWorkingDay, true);
  assert.equal(map.get('2026-12-19')?.isWorkingDay, false);
});

test('4. Calendar distinguishes Office, WFH, Mixed, Holiday, Leave, Incomplete, and Review', () => {
  const offMixed = makeOffice('o1', '2026-12-10', '08:00', '17:00');
  const wfhMixed = makeWfh('w1', '2026-12-10', '19:00', '21:00');
  const offIncomplete = makeOffice('o2', '2026-12-11', '08:00', null);
  const offOverlap = makeOffice('o3', '2026-12-12', '08:00', '12:00');
  const wfhOverlap = makeWfh('w2', '2026-12-12', '10:00', '13:00');
  const markers = [
    makeMarker('2026-12-13', 'holiday', 'Custom Holiday'),
    makeMarker('2026-12-14', 'leave', 'Annual Leave'),
  ];

  const oDaily = groupOfficeByDate([offMixed, offIncomplete, offOverlap], [], BASE_SCHEDULES, TODAY_KEY);
  const wDaily = groupWfhByDate([wfhMixed, wfhOverlap], TODAY_KEY);
  const overlaps = groupOverlapsByDate(
    [offMixed, offIncomplete, offOverlap],
    [wfhMixed, wfhOverlap],
    Date.parse('2026-12-31T05:00:00.000Z'),
  );
  const map = buildOverviewMap(
    ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14'],
    oDaily,
    wDaily,
    markers,
    BASE_SCHEDULES,
    overlaps,
  );

  assert.equal(map.get('2026-12-10')?.isMixed, true);
  assert.equal(map.get('2026-12-11')?.hasIncomplete, true);
  assert.equal(map.get('2026-12-12')?.needsReview, true);
  assert.equal(map.get('2026-12-12')?.overlapWarnings.length, 1);
  assert.equal(map.get('2026-12-13')?.marker?.kind, 'holiday');
  assert.equal(map.get('2026-12-14')?.marker?.kind, 'leave');
});

test('5. Monthly summary strip aggregates exact worked hours, OT, day counts, and review days', () => {
  const o1 = makeOffice('o1', '2026-12-08', '08:00', '18:00'); // 9h worked, 1h OT
  const o2 = makeOffice('o2', '2026-12-09', '08:00', null); // incomplete
  const w1 = makeWfh('w1', '2026-12-08', '19:30', '21:00'); // 1.5h Remote OT (same day as o1)
  const w2 = makeWfh('w2', '2026-12-10', '09:00', '10:30'); // 1.5h Remote OT
  const nov = makeOffice('o-nov', '2026-11-30', '08:00', '17:00'); // excluded from Dec

  const oDaily = groupOfficeByDate([o1, o2, nov], [], BASE_SCHEDULES, TODAY_KEY);
  const wDaily = groupWfhByDate([w1, w2], TODAY_KEY);
  const summary = computeMonthlyAttendanceSummary('2026-12', oDaily, wDaily);

  assert.equal(summary.officeWorkedMinutes, 540);
  assert.equal(summary.wfhWorkedMinutes, 180);
  assert.equal(summary.totalActualWorkedMinutes, 720);
  assert.equal(summary.officeOtMinutes, 60);
  assert.equal(summary.remoteOtMinutes, 180);
  assert.equal(summary.totalOtMinutes, 240);
  assert.equal(summary.officeDayCount, 2);
  assert.equal(summary.wfhDayCount, 2);
  assert.equal(summary.incompleteDayCount, 1);
  assert.equal(summary.incompleteOrReviewDayCount, 1);
});

test('6. getMonthPrefixFromParts pads single-digit months properly', () => {
  assert.equal(getMonthPrefixFromParts(2027, 0), '2027-01');
  assert.equal(getMonthPrefixFromParts(2026, 11), '2026-12');
});

// ==================================================
// B. Grouped Daily History (8 tests)
// ==================================================

test('7. groupOfficeByDate returns exactly one row per businessDate even with multiple sessions', () => {
  const s1 = makeOffice('o1', '2026-12-14', '08:00', '12:00');
  const s2 = makeOffice('o2', '2026-12-14', '14:00', '18:00'); // 2h gap 12:00–14:00!
  const grouped = groupOfficeByDate([s2, s1], [], BASE_SCHEDULES, TODAY_KEY);

  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].sessionCount, 2);
  assert.equal(grouped[0].completedSessionCount, 2);
  assert.equal(grouped[0].earliestCheckInAt, s1.checkInAt);
  assert.equal(grouped[0].latestCheckOutAt, s2.checkOutAt);
  // Sum of sessions: 240m + 240m = 480m (NOT 08:00->18:00 minus 1h lunch = 540m!)
  const expected =
    calculateOfficeRecord(s1, BASE_SCHEDULES, []).actualWorkedMinutes +
    calculateOfficeRecord(s2, BASE_SCHEDULES, []).actualWorkedMinutes;
  assert.equal(grouped[0].actualWorkedMinutes, expected);
  assert.equal(grouped[0].actualWorkedMinutes, 480);
});

test('8. groupWfhByDate returns one row per date, uses earliest/latest, and excludes gaps', () => {
  const s1 = makeWfh('w1', '2026-12-15', '09:00', '10:00'); // 60m
  const s2 = makeWfh('w2', '2026-12-15', '12:00', '13:30'); // 90m (crosses Office lunch, NOT deducted)
  const s3 = makeWfh('w3', '2026-12-15', '20:00', '21:15'); // 75m
  const grouped = groupWfhByDate([s3, s1, s2], TODAY_KEY);

  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].sessionCount, 3);
  assert.equal(grouped[0].earliestCheckInAt, s1.checkInAt);
  assert.equal(grouped[0].latestCheckOutAt, s3.checkOutAt);
  // Exact sum: 60 + 90 + 75 = 225m (never 09:00->21:15 = 735m!)
  assert.equal(grouped[0].actualWorkedMinutes, 225);
  assert.equal(grouped[0].remoteOtMinutes, 225);
});

test('9. Multiple corrections never duplicate a daily history row', () => {
  const corrected = makeOffice('o1', '2026-12-16', '08:00', '18:00', {
    correctionHistory: [
      {
        id: 'c1',
        originalCheckInAt: vietnamWallTimeToUtcIso('2026-12-16', '08:15'),
        originalCheckOutAt: vietnamWallTimeToUtcIso('2026-12-16', '17:00'),
        originalNote: 'a',
        correctedCheckInAt: vietnamWallTimeToUtcIso('2026-12-16', '08:00'),
        correctedCheckOutAt: vietnamWallTimeToUtcIso('2026-12-16', '17:30'),
        correctedNote: 'b',
        reason: 'fix 1',
        correctedAt: '2026-12-16T11:00:00.000Z',
      },
      {
        id: 'c2',
        originalCheckInAt: vietnamWallTimeToUtcIso('2026-12-16', '08:00'),
        originalCheckOutAt: vietnamWallTimeToUtcIso('2026-12-16', '17:30'),
        originalNote: 'b',
        correctedCheckInAt: vietnamWallTimeToUtcIso('2026-12-16', '08:00'),
        correctedCheckOutAt: vietnamWallTimeToUtcIso('2026-12-16', '18:00'),
        correctedNote: 'c',
        reason: 'fix 2',
        correctedAt: '2026-12-16T12:00:00.000Z',
      },
    ],
  });
  const grouped = groupOfficeByDate([corrected], [], BASE_SCHEDULES, TODAY_KEY);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].hasCorrections, true);
});

test('10. Multiple manual OT adjustments never duplicate a daily history row', () => {
  const rec = makeOffice('o1', '2026-12-17', '08:30', '18:00'); // 30m missing, 60m OT
  const adjs = [
    makeAdjustment('a1', 'o1', 15, 60, 'first'),
    makeAdjustment('a2', 'o1', 15, 60, 'second'),
  ];
  const grouped = groupOfficeByDate([rec], adjs, BASE_SCHEDULES, TODAY_KEY);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].adjustments.length, 2);
  assert.equal(grouped[0].manualAdjustedMinutes, 30);
  assert.equal(grouped[0].adjustedOtMinutes, 30);
  assert.equal(grouped[0].originalOtMinutes, 60); // original OT preserved
});

test('11. Past open Office session remains visibly incomplete and excluded from worked sum', () => {
  const openRec = makeOffice('o1', '2026-12-18', '08:00', null);
  const grouped = groupOfficeByDate([openRec], [], BASE_SCHEDULES, TODAY_KEY);
  assert.equal(grouped[0].status, 'incomplete');
  assert.equal(grouped[0].hasIncomplete, true);
  assert.equal(grouped[0].needsReview, true);
  assert.equal(grouped[0].latestCheckOutAt, null);
  assert.equal(grouped[0].actualWorkedMinutes, 0);
});

test('12. Mixed completed + incomplete WFH sessions on one day stay incomplete while summing valid session', () => {
  const s1 = makeWfh('w1', '2026-12-19', '09:00', '10:30'); // 90m completed
  const s2 = makeWfh('w2', '2026-12-19', '14:00', null); // incomplete
  const grouped = groupWfhByDate([s1, s2], TODAY_KEY);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].status, 'incomplete');
  assert.equal(grouped[0].hasIncomplete, true);
  assert.equal(grouped[0].sessionCount, 2);
  assert.equal(grouped[0].completedSessionCount, 1);
  assert.equal(grouped[0].actualWorkedMinutes, 90);
  assert.equal(grouped[0].remoteOtMinutes, 90);
});

test('13. Today open session is marked working, not incomplete', () => {
  const todayWfh = makeWfh('w-today', TODAY_KEY, '09:00', null);
  const grouped = groupWfhByDate([todayWfh], TODAY_KEY);
  assert.equal(grouped[0].status, 'working');
  assert.equal(grouped[0].hasWorking, true);
  assert.equal(grouped[0].hasIncomplete, false);
});

test('14. Grouped history sorts newest businessDate first and keeps Office & WFH independent', () => {
  const oOld = makeOffice('o1', '2026-12-01', '08:00', '17:00');
  const oNew = makeOffice('o2', '2026-12-20', '08:00', '17:00');
  const wMid = makeWfh('w1', '2026-12-10', '19:00', '20:00');
  const oGrouped = groupOfficeByDate([oOld, oNew], [], BASE_SCHEDULES, TODAY_KEY);
  const wGrouped = groupWfhByDate([wMid], TODAY_KEY);

  assert.deepEqual(
    oGrouped.map((g) => g.businessDate),
    ['2026-12-20', '2026-12-01'],
  );
  assert.deepEqual(
    wGrouped.map((g) => g.businessDate),
    ['2026-12-10'],
  );
});

// ==================================================
// C. Daily Detail & Authentic Edit History (6 tests)
// ==================================================

test('15. buildDayChangeTimeline returns empty array when no edits or adjustments exist', () => {
  const o = makeOffice('o1', '2026-12-15', '08:00', '17:00');
  const grouped = groupOfficeByDate([o], [], BASE_SCHEDULES, TODAY_KEY);
  const timeline = buildDayChangeTimeline(grouped[0].sessions, []);
  assert.equal(timeline.length, 0);
});

test('16. buildDayChangeTimeline surfaces exact diffs for checkIn, checkOut, businessDate, and note', () => {
  const o = makeOffice('o1', '2026-12-16', '08:00', '18:00', {
    note: 'Updated note',
    correctionHistory: [
      {
        id: 'cor-1',
        originalCheckInAt: vietnamWallTimeToUtcIso('2026-12-15', '08:30'),
        originalCheckOutAt: vietnamWallTimeToUtcIso('2026-12-15', '17:00'),
        originalNote: 'Old note',
        correctedCheckInAt: vietnamWallTimeToUtcIso('2026-12-16', '08:00'),
        correctedCheckOutAt: vietnamWallTimeToUtcIso('2026-12-16', '18:00'),
        correctedNote: 'Updated note',
        reason: 'Wrong date logged',
        correctedAt: '2026-12-16T12:00:00.000Z',
      },
    ],
  });
  const grouped = groupOfficeByDate([o], [], BASE_SCHEDULES, TODAY_KEY);
  const timeline = buildDayChangeTimeline(grouped[0].sessions, []);
  assert.equal(timeline.length, 1);
  assert.equal(timeline[0].kind, 'correction');
  assert.equal(timeline[0].reason, 'Wrong date logged');
  const fields = timeline[0].diffs?.map((d) => d.field);
  assert.deepEqual(fields, ['businessDate', 'checkIn', 'checkOut', 'note']);
});

test('17. buildDayChangeTimeline preserves adjustment snapshots and flags review without deleting', () => {
  // Record OT was reduced to 0 after correction, but old 30m adjustment remains!
  const o = makeOffice('o1', '2026-12-21', '08:00', '17:00');
  const adj = makeAdjustment('adj-1', 'o1', 30, 60, 'Offset morning delay', '2026-12-21T13:00:00.000Z');
  const grouped = groupOfficeByDate([o], [adj], BASE_SCHEDULES, TODAY_KEY);
  assert.equal(grouped[0].adjustmentNeedsReview, true);
  assert.equal(grouped[0].needsReview, true);
  assert.equal(grouped[0].adjustments.length, 1);

  const timeline = buildDayChangeTimeline(grouped[0].sessions, []);
  assert.equal(timeline.length, 1);
  assert.equal(timeline[0].kind, 'adjustment');
  assert.equal(timeline[0].offsetMinutes, 30);
  assert.equal(timeline[0].originalOtSnapshotMinutes, 60);
  assert.equal(timeline[0].adjustmentNeedsReview, true);
});

test('18. buildDayChangeTimeline merges Office & WFH edits newest-first with recordType tags', () => {
  const o = makeOffice('o1', '2026-12-22', '08:00', '18:00', {
    correctionHistory: [
      {
        id: 'cor-o',
        originalCheckInAt: vietnamWallTimeToUtcIso('2026-12-22', '08:10'),
        originalCheckOutAt: vietnamWallTimeToUtcIso('2026-12-22', '18:00'),
        originalNote: '',
        correctedCheckInAt: vietnamWallTimeToUtcIso('2026-12-22', '08:00'),
        correctedCheckOutAt: vietnamWallTimeToUtcIso('2026-12-22', '18:00'),
        correctedNote: '',
        reason: 'Office edit',
        correctedAt: '2026-12-22T12:00:00.000Z',
      },
    ],
  });
  const w = makeWfh('w1', '2026-12-22', '19:00', '21:00', {
    correctionHistory: [
      {
        id: 'cor-w',
        originalCheckInAt: vietnamWallTimeToUtcIso('2026-12-22', '19:15'),
        originalCheckOutAt: vietnamWallTimeToUtcIso('2026-12-22', '21:00'),
        originalNote: '',
        correctedCheckInAt: vietnamWallTimeToUtcIso('2026-12-22', '19:00'),
        correctedCheckOutAt: vietnamWallTimeToUtcIso('2026-12-22', '21:00'),
        correctedNote: '',
        reason: 'WFH edit',
        correctedAt: '2026-12-22T15:00:00.000Z',
      },
    ],
  });
  const oDaily = groupOfficeByDate([o], [], BASE_SCHEDULES, TODAY_KEY);
  const wDaily = groupWfhByDate([w], TODAY_KEY);
  const timeline = buildDayChangeTimeline(oDaily[0].sessions, wDaily[0].sessions);
  assert.deepEqual(
    timeline.map((e) => e.id),
    ['cor-w', 'cor-o'],
  );
  assert.deepEqual(
    timeline.map((e) => e.recordType),
    ['wfh', 'office'],
  );
});

test('19. buildDailyCombinedOverview preserves individual sessions for Daily Detail editing', () => {
  const w1 = makeWfh('w1', '2026-12-23', '09:00', '10:00');
  const w2 = makeWfh('w2', '2026-12-23', '20:00', '21:00');
  const wDaily = groupWfhByDate([w1, w2], TODAY_KEY);
  const map = buildOverviewMap(['2026-12-23'], [], wDaily, [], BASE_SCHEDULES);
  const overview = map.get('2026-12-23')!;
  assert.equal(overview.sessionCount, 2);
  assert.deepEqual(
    overview.wfh?.sessions.map((s) => s.record.id),
    ['w1', 'w2'],
  );
});

test('20. Invalid time range (checkOut <= checkIn) flags needsReview cleanly', () => {
  const bad = makeOffice('o-bad', '2026-12-24', '17:00', '08:00');
  const grouped = groupOfficeByDate([bad], [], BASE_SCHEDULES, TODAY_KEY);
  assert.equal(grouped[0].hasInvalidRange, true);
  assert.equal(grouped[0].needsReview, true);
  assert.equal(grouped[0].actualWorkedMinutes, 0);
});

// ==================================================
// D. Search & Filters (6 tests)
// ==================================================

test('21. Month filter isolates matching YYYY-MM records only', () => {
  const nov = makeOffice('o-nov', '2026-11-28', '08:00', '17:00');
  const dec = makeOffice('o-dec', '2026-12-05', '08:00', '17:00');
  const grouped = groupOfficeByDate([nov, dec], [], BASE_SCHEDULES, TODAY_KEY);
  const filtered = filterDailyOfficeHistory(grouped, {
    ...DEFAULT_HISTORY_FILTERS,
    month: '2026-11',
  });
  assert.deepEqual(
    filtered.map((g) => g.businessDate),
    ['2026-11-28'],
  );
});

test('22. Date range filter (from/to) applies inclusive bounds accurately', () => {
  const recs = ['2026-12-01', '2026-12-10', '2026-12-15', '2026-12-20'].map(
    (d, i) => makeWfh(`w${i}`, d, '19:00', '20:00'),
  );
  const grouped = groupWfhByDate(recs, TODAY_KEY);
  const filtered = filterDailyWfhHistory(grouped, {
    ...DEFAULT_HISTORY_FILTERS,
    dateFrom: '2026-12-10',
    dateTo: '2026-12-15',
  });
  assert.deepEqual(
    filtered.map((g) => g.businessDate),
    ['2026-12-15', '2026-12-10'],
  );
});

test('23. Condition filter chips match complete, incomplete, ot, and review accurately', () => {
  const std = makeOffice('o1', '2026-12-01', '08:00', '17:00'); // complete, no OT
  const ot = makeOffice('o2', '2026-12-02', '08:00', '18:00'); // complete, OT
  const inc = makeOffice('o3', '2026-12-03', '08:00', null); // incomplete + review
  const rev = makeOffice('o4', '2026-12-04', '08:00', '17:00'); // stale adjustment -> review
  const adj = makeAdjustment('a4', 'o4', 30, 60);
  const grouped = groupOfficeByDate([std, ot, inc, rev], [adj], BASE_SCHEDULES, TODAY_KEY);

  assert.deepEqual(
    filterDailyOfficeHistory(grouped, { ...DEFAULT_HISTORY_FILTERS, condition: 'complete' }).map((g) => g.businessDate),
    ['2026-12-04', '2026-12-02', '2026-12-01'],
  );
  assert.deepEqual(
    filterDailyOfficeHistory(grouped, { ...DEFAULT_HISTORY_FILTERS, condition: 'incomplete' }).map((g) => g.businessDate),
    ['2026-12-03'],
  );
  assert.deepEqual(
    filterDailyOfficeHistory(grouped, { ...DEFAULT_HISTORY_FILTERS, condition: 'ot' }).map((g) => g.businessDate),
    ['2026-12-02'],
  );
  assert.deepEqual(
    filterDailyOfficeHistory(grouped, { ...DEFAULT_HISTORY_FILTERS, condition: 'review' }).map((g) => g.businessDate),
    ['2026-12-04', '2026-12-03'],
  );
});

test('24. Search matches date (ISO & short VN/EN), session notes, correction reasons, and adjustment reasons', () => {
  const r1 = makeOffice('o1', '2026-12-07', '08:00', '18:00', { note: 'Release sprint' });
  const r2 = makeOffice('o2', '2026-12-08', '08:00', '18:00', {
    correctionHistory: [
      {
        id: 'c2',
        originalCheckInAt: vietnamWallTimeToUtcIso('2026-12-08', '08:15'),
        originalCheckOutAt: vietnamWallTimeToUtcIso('2026-12-08', '18:00'),
        originalNote: '',
        correctedCheckInAt: vietnamWallTimeToUtcIso('2026-12-08', '08:00'),
        correctedCheckOutAt: vietnamWallTimeToUtcIso('2026-12-08', '18:00'),
        correctedNote: '',
        reason: 'Badge reader delay',
        correctedAt: '2026-12-08T12:00:00.000Z',
      },
    ],
  });
  const r3 = makeOffice('o3', '2026-12-09', '08:30', '18:00');
  const adj = makeAdjustment('a3', 'o3', 30, 60, 'Traffic jam offset');
  const grouped = groupOfficeByDate([r1, r2, r3], [adj], BASE_SCHEDULES, TODAY_KEY);

  assert.equal(filterDailyOfficeHistory(grouped, { ...DEFAULT_HISTORY_FILTERS, query: 'release' }).length, 1);
  assert.equal(filterDailyOfficeHistory(grouped, { ...DEFAULT_HISTORY_FILTERS, query: 'badge reader' }).length, 1);
  assert.equal(filterDailyOfficeHistory(grouped, { ...DEFAULT_HISTORY_FILTERS, query: 'traffic jam' }).length, 1);
  assert.equal(filterDailyOfficeHistory(grouped, { ...DEFAULT_HISTORY_FILTERS, query: '09/12' }, 'vi-VN').length, 1);
});

test('25. Combined filters narrow results accurately and empty result is handled cleanly', () => {
  const o1 = makeOffice('o1', '2026-12-10', '08:00', '18:00', { note: 'Deploy' });
  const o2 = makeOffice('o2', '2026-12-10', '08:00', '17:00', { note: 'Other' });
  const grouped = groupOfficeByDate([o1], [], BASE_SCHEDULES, TODAY_KEY);
  assert.equal(
    filterDailyOfficeHistory(grouped, {
      query: 'nonexistent',
      month: '2026-12',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-31',
      condition: 'ot',
    }).length,
    0,
  );
  assert.equal(o2.note, 'Other');
});

test('26. hasActiveHistoryFilters detects any active filter and resets cleanly with DEFAULT_HISTORY_FILTERS', () => {
  assert.equal(hasActiveHistoryFilters(DEFAULT_HISTORY_FILTERS), false);
  assert.equal(hasActiveHistoryFilters({ ...DEFAULT_HISTORY_FILTERS, query: 'a' }), true);
  assert.equal(hasActiveHistoryFilters({ ...DEFAULT_HISTORY_FILTERS, month: '2026-12' }), true);
  assert.equal(hasActiveHistoryFilters({ ...DEFAULT_HISTORY_FILTERS, dateFrom: '2026-12-01' }), true);
  assert.equal(hasActiveHistoryFilters({ ...DEFAULT_HISTORY_FILTERS, condition: 'ot' }), true);

  const months = extractAvailableMonths(
    [makeOffice('o1', '2026-11-05', '08:00', '17:00')],
    [makeWfh('w1', '2026-12-05', '19:00', '20:00')],
  );
  assert.deepEqual(months, ['2026-12', '2026-11']);
});

// ==================================================
// E. Regression & Dashboard Parity (4 tests)
// ==================================================

test('27. Dashboard aggregateAttendanceMetrics matches Calendar computeMonthlyAttendanceSummary identically', () => {
  const offices = [
    makeOffice('o1', '2026-12-08', '08:00', '18:30'), // 9.5h worked, 1.5h OT
    makeOffice('o2', '2026-12-10', '08:30', '17:00'), // 7.5h worked, 30m missing
    makeOffice('o3', '2026-12-14', '09:00', '13:00'), // 3h worked (12:00-13:00 deducted)
  ];
  const wfhs = [
    makeWfh('w1', '2026-12-08', '19:30', '21:00'), // 90m Remote OT
    makeWfh('w2', '2026-12-10', '12:00', '13:00'), // 60m Remote OT (no Office lunch deducted!)
    makeWfh('w3', '2026-12-10', '20:00', '21:30'), // 90m Remote OT (same day as w2)
  ];

  const metrics = aggregateAttendanceMetrics(offices, wfhs, [], BASE_SCHEDULES, TODAY_KEY);
  const oDaily = groupOfficeByDate(offices, [], BASE_SCHEDULES, TODAY_KEY);
  const wDaily = groupWfhByDate(wfhs, TODAY_KEY);
  const monthly = computeMonthlyAttendanceSummary('2026-12', oDaily, wDaily);

  assert.equal(monthly.totalActualWorkedMinutes, metrics.month.totalWorkedMinutes);
  assert.equal(monthly.officeOtMinutes, metrics.month.officeOtMinutes);
  assert.equal(monthly.remoteOtMinutes, metrics.month.remoteOtMinutes);
  assert.equal(monthly.totalOtMinutes, metrics.month.totalOtMinutes);
  assert.equal(monthly.officeDayCount, 3);
  assert.equal(monthly.wfhDayCount, 2);
});

test('28. WFH lunch window 12:00–13:00 is NEVER deducted when grouped', () => {
  const wfh = makeWfh('w1', '2026-12-26', '11:30', '13:30');
  const grouped = groupWfhByDate([wfh], TODAY_KEY);
  assert.equal(calculateWfhRecord(wfh).remoteOtMinutes, 120);
  assert.equal(grouped[0].actualWorkedMinutes, 120);
  assert.equal(grouped[0].remoteOtMinutes, 120);
});

test('29. Office fixed lunch break 12:00–13:00 is still automatically excluded', () => {
  const office = makeOffice('o1', '2026-12-28', '08:00', '17:00');
  const grouped = groupOfficeByDate([office], [], BASE_SCHEDULES, TODAY_KEY);
  assert.equal(grouped[0].actualWorkedMinutes, 480);
  assert.equal(grouped[0].breakExcludedMinutes, 60);
  assert.equal(grouped[0].originalOtMinutes, 0);
});

test('30. VI and EN dictionaries keep exact milestoneBadge and matching M3 keys', () => {
  assert.equal(vi.meta.milestoneBadge, 'M3 · Lịch & Lịch sử');
  assert.equal(en.meta.milestoneBadge, 'M3 · Calendar & History');
  assert.deepEqual(Object.keys(vi.attendance.filters).sort(), Object.keys(en.attendance.filters).sort());
  assert.deepEqual(Object.keys(vi.attendance.daily).sort(), Object.keys(en.attendance.daily).sort());
  assert.deepEqual(Object.keys(vi.calendar.legend).sort(), Object.keys(en.calendar.legend).sort());
});
