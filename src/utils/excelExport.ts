import ExcelJS from 'exceljs';
import type { TranslationDictionary } from '../i18n/types';
import { exportFileCrossPlatform } from '../platform/fileExport';
import type {
  AttendanceReportDataset,
  ReportDailyRow,
  ReportDayCategory,
  ReportWarningCode,
} from './reportData';
import { formatMinutesToHoursDecimal } from './reportData';
import {
  formatMinutesAsDuration,
  formatVietnamDateTime,
  formatVietnamShortDate,
} from './vietnamTime';

export interface ReportExportLabels {
  locale: string;
  t: TranslationDictionary;
}

function getWarningLabel(
  code: ReportWarningCode,
  t: TranslationDictionary,
): string {
  switch (code) {
    case 'incomplete':
      return t.settings.reports.statusLabels.incomplete;
    case 'invalid_range':
      return t.settings.reports.statusLabels.invalidRange;
    case 'adjustment_review':
      return t.settings.reports.statusLabels.adjustmentReview;
    case 'overlap':
      return t.settings.reports.statusLabels.overlap;
    case 'needs_review':
    default:
      return t.settings.reports.statusLabels.needsReview;
  }
}

export function formatReportDayCategoryLabel(
  category: ReportDayCategory,
  markerLabel: string | null,
  t: TranslationDictionary,
): string {
  const labels = t.settings.reports.statusLabels;
  switch (category) {
    case 'mixed':
      return labels.mixed;
    case 'office':
      return labels.office;
    case 'wfh':
      return labels.wfh;
    case 'holiday':
      return markerLabel ? `${labels.holiday} (${markerLabel})` : labels.holiday;
    case 'leave':
      return markerLabel ? `${labels.leave} (${markerLabel})` : labels.leave;
    case 'day_off':
      return labels.dayOff;
    case 'none':
    default:
      return labels.noRecord;
  }
}

export function formatReportDailyStatusLabel(
  row: ReportDailyRow,
  t: TranslationDictionary,
): string {
  const base = formatReportDayCategoryLabel(
    row.primaryCategory,
    row.markerLabel,
    t,
  );
  if (row.warningCodes.length === 0) {
    return base;
  }
  const warnText = row.warningCodes
    .map((code) => getWarningLabel(code, t))
    .join(', ');
  return `${base} · ${warnText}`;
}

function styleHeaderRow(row: ExcelJS.Row): void {
  row.height = 24;
  row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
  row.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
  row.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF4F6BFF' },
    };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF3B55E6' } },
      bottom: { style: 'medium', color: { argb: 'FF3B55E6' } },
      left: { style: 'thin', color: { argb: 'FF6A82FF' } },
      right: { style: 'thin', color: { argb: 'FF6A82FF' } },
    };
  });
}

function applySoftGridBorder(row: ExcelJS.Row): void {
  row.eachCell({ includeEmpty: true }, (cell) => {
    cell.border = {
      bottom: { style: 'thin', color: { argb: 'FFE5E9F5' } },
    };
  });
}

/**
 * Generates a genuine 3-sheet OOXML `.xlsx` workbook from the canonical M6 report dataset.
 * Sheets:
 *   1. Monthly Summary
 *   2. Daily Attendance
 *   3. Session Details
 */
export async function generateExcelReportBuffer(
  dataset: AttendanceReportDataset,
  labels: ReportExportLabels,
): Promise<Uint8Array> {
  const { t, locale } = labels;
  const ex = t.settings.reports.excel;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'TIMEFLOW 2027';
  wb.created = new Date(dataset.generatedAtIso);
  wb.modified = new Date(dataset.generatedAtIso);

  const periodText = dataset.period.isFullSingleMonth && dataset.period.monthPrefix
    ? dataset.period.monthPrefix
    : `${formatVietnamShortDate(dataset.period.startDate, locale)} – ${formatVietnamShortDate(dataset.period.endDate, locale)}`;

  const s = dataset.summary;
  const hShort = t.common.hoursShort;
  const mShort = t.common.minutesShort;

  // ── Sheet 1: Monthly Summary ─────────────────────────────────────────────
  const summarySheet = wb.addWorksheet(ex.sheetSummary.slice(0, 31), {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  summarySheet.columns = [
    { header: ex.summaryColumns.metric, key: 'metric', width: 34 },
    { header: ex.summaryColumns.value, key: 'value', width: 22 },
    { header: ex.summaryColumns.minutes, key: 'minutes', width: 16 },
    { header: ex.summaryColumns.hours, key: 'hours', width: 16 },
  ];
  styleHeaderRow(summarySheet.getRow(1));

  const summaryRows: Array<{
    metric: string;
    value: string | number;
    minutes: number | null;
    hours: number | null;
  }> = [
    { metric: ex.metrics.reportingPeriod, value: periodText, minutes: null, hours: null },
    {
      metric: ex.metrics.generatedAt,
      value: formatVietnamDateTime(dataset.generatedAtIso, locale),
      minutes: null,
      hours: null,
    },
    { metric: ex.metrics.timezone, value: 'Asia/Ho_Chi_Minh (UTC+7)', minutes: null, hours: null },
    {
      metric: ex.metrics.totalWorked,
      value: formatMinutesAsDuration(s.totalWorkedMinutes, hShort, mShort),
      minutes: s.totalWorkedMinutes,
      hours: formatMinutesToHoursDecimal(s.totalWorkedMinutes),
    },
    {
      metric: ex.metrics.officeWorked,
      value: formatMinutesAsDuration(s.officeWorkedMinutes, hShort, mShort),
      minutes: s.officeWorkedMinutes,
      hours: formatMinutesToHoursDecimal(s.officeWorkedMinutes),
    },
    {
      metric: ex.metrics.wfhWorked,
      value: formatMinutesAsDuration(s.wfhWorkedMinutes, hShort, mShort),
      minutes: s.wfhWorkedMinutes,
      hours: formatMinutesToHoursDecimal(s.wfhWorkedMinutes),
    },
    {
      metric: ex.metrics.totalOt,
      value: formatMinutesAsDuration(s.totalOtMinutes, hShort, mShort),
      minutes: s.totalOtMinutes,
      hours: formatMinutesToHoursDecimal(s.totalOtMinutes),
    },
    {
      metric: ex.metrics.officeOt,
      value: formatMinutesAsDuration(s.officeOtMinutes, hShort, mShort),
      minutes: s.officeOtMinutes,
      hours: formatMinutesToHoursDecimal(s.officeOtMinutes),
    },
    {
      metric: ex.metrics.officeAdjustedOt,
      value: formatMinutesAsDuration(s.officeAdjustedOtMinutes, hShort, mShort),
      minutes: s.officeAdjustedOtMinutes,
      hours: formatMinutesToHoursDecimal(s.officeAdjustedOtMinutes),
    },
    {
      metric: ex.metrics.manualAdjustedMinutes,
      value: formatMinutesAsDuration(s.manualAdjustedMinutes, hShort, mShort),
      minutes: s.manualAdjustedMinutes,
      hours: formatMinutesToHoursDecimal(s.manualAdjustedMinutes),
    },
    {
      metric: ex.metrics.remoteOt,
      value: formatMinutesAsDuration(s.remoteOtMinutes, hShort, mShort),
      minutes: s.remoteOtMinutes,
      hours: formatMinutesToHoursDecimal(s.remoteOtMinutes),
    },
    { metric: ex.metrics.officeDays, value: s.officeDayCount, minutes: null, hours: null },
    { metric: ex.metrics.wfhDays, value: s.wfhDayCount, minutes: null, hours: null },
    {
      metric: ex.metrics.avgPerDay,
      value:
        s.avgWorkedMinutesPerDay !== null
          ? formatMinutesAsDuration(s.avgWorkedMinutesPerDay, hShort, mShort)
          : '—',
      minutes: s.avgWorkedMinutesPerDay,
      hours:
        s.avgWorkedMinutesPerDay !== null
          ? formatMinutesToHoursDecimal(s.avgWorkedMinutesPerDay)
          : null,
    },
    { metric: ex.metrics.sessionCount, value: s.sessionCount, minutes: null, hours: null },
    {
      metric: ex.metrics.incompleteDays,
      value: s.incompleteDayCount,
      minutes: null,
      hours: null,
    },
    {
      metric: ex.metrics.reviewDays,
      value: s.reviewDayCount,
      minutes: null,
      hours: null,
    },
  ];

  for (const item of summaryRows) {
    const row = summarySheet.addRow({
      metric: item.metric,
      value: item.value,
      minutes: item.minutes ?? '',
      hours: item.hours ?? '',
    });
    if (typeof item.minutes === 'number') {
      row.getCell('minutes').numFmt = '#,##0';
    }
    if (typeof item.hours === 'number') {
      row.getCell('hours').numFmt = '0.00';
    }
    row.getCell('metric').font = { bold: true, color: { argb: 'FF172033' }, size: 10 };
    applySoftGridBorder(row);
  }

  // ── Sheet 2: Daily Attendance ────────────────────────────────────────────
  const dailySheet = wb.addWorksheet(ex.sheetDaily.slice(0, 31), {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  dailySheet.columns = [
    { header: ex.dailyColumns.date, key: 'date', width: 14 },
    { header: ex.dailyColumns.weekday, key: 'weekday', width: 13 },
    { header: ex.dailyColumns.officeHours, key: 'officeHours', width: 14 },
    { header: ex.dailyColumns.wfhHours, key: 'wfhHours', width: 14 },
    { header: ex.dailyColumns.totalHours, key: 'totalHours', width: 14 },
    { header: ex.dailyColumns.officeOtHours, key: 'officeOtHours', width: 14 },
    { header: ex.dailyColumns.officeAdjustedOtHours, key: 'officeAdjOtHours', width: 16 },
    { header: ex.dailyColumns.remoteOtHours, key: 'remoteOtHours', width: 14 },
    { header: ex.dailyColumns.status, key: 'status', width: 28 },
    { header: ex.dailyColumns.sessions, key: 'sessions', width: 11 },
    { header: ex.dailyColumns.warnings, key: 'warnings', width: 26 },
  ];
  styleHeaderRow(dailySheet.getRow(1));

  for (const rowData of dataset.dailyRows) {
    const warningsText =
      rowData.warningCodes.length > 0
        ? rowData.warningCodes.map((c) => getWarningLabel(c, t)).join(', ')
        : '';

    const row = dailySheet.addRow({
      date: rowData.businessDate,
      weekday: t.common.weekdaysFull[rowData.weekdayKey],
      officeHours: formatMinutesToHoursDecimal(rowData.officeWorkedMinutes),
      wfhHours: formatMinutesToHoursDecimal(rowData.wfhWorkedMinutes),
      totalHours: formatMinutesToHoursDecimal(rowData.totalWorkedMinutes),
      officeOtHours: formatMinutesToHoursDecimal(rowData.officeOtMinutes),
      officeAdjOtHours: formatMinutesToHoursDecimal(rowData.officeAdjustedOtMinutes),
      remoteOtHours: formatMinutesToHoursDecimal(rowData.remoteOtMinutes),
      status: formatReportDayCategoryLabel(
        rowData.primaryCategory,
        rowData.markerLabel,
        t,
      ),
      sessions: rowData.sessionCount,
      warnings: warningsText,
    });

    for (const key of [
      'officeHours',
      'wfhHours',
      'totalHours',
      'officeOtHours',
      'officeAdjOtHours',
      'remoteOtHours',
    ] as const) {
      row.getCell(key).numFmt = '0.00';
    }
    row.getCell('sessions').numFmt = '#,##0';

    if (rowData.hasIncomplete || rowData.hasNeedsReview) {
      row.getCell('warnings').font = { color: { argb: 'FFB45309' }, bold: true, size: 10 };
    }
    applySoftGridBorder(row);
  }

  // ── Sheet 3: Session Details ─────────────────────────────────────────────
  const sessionSheet = wb.addWorksheet(ex.sheetSessions.slice(0, 31), {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  sessionSheet.columns = [
    { header: ex.sessionColumns.id, key: 'id', width: 28 },
    { header: ex.sessionColumns.date, key: 'date', width: 14 },
    { header: ex.sessionColumns.type, key: 'type', width: 14 },
    { header: ex.sessionColumns.checkIn, key: 'checkIn', width: 20 },
    { header: ex.sessionColumns.checkOut, key: 'checkOut', width: 20 },
    { header: ex.sessionColumns.durationMin, key: 'durationMin', width: 14 },
    { header: ex.sessionColumns.durationHours, key: 'durationHours', width: 14 },
    { header: ex.sessionColumns.otMin, key: 'otMin', width: 14 },
    { header: ex.sessionColumns.adjustedOtMin, key: 'adjustedOtMin', width: 16 },
    { header: ex.sessionColumns.manualAdjMin, key: 'manualAdjMin', width: 16 },
    { header: ex.sessionColumns.origin, key: 'origin', width: 18 },
    { header: ex.sessionColumns.corrected, key: 'corrected', width: 16 },
    { header: ex.sessionColumns.warnings, key: 'warnings', width: 24 },
    { header: ex.sessionColumns.note, key: 'note', width: 28 },
  ];
  styleHeaderRow(sessionSheet.getRow(1));

  for (const sRow of dataset.sessionRows) {
    const typeLabel =
      sRow.recordType === 'office'
        ? t.settings.reports.statusLabels.office
        : t.settings.reports.statusLabels.wfh;
    const originLabel =
      sRow.originKind === 'manual_addition'
        ? t.attendance.manual.originManual
        : t.attendance.manual.originOriginal;
    const correctedLabel = sRow.isCorrected
      ? `${t.attendance.manual.originCorrected} (${sRow.correctionCount})`
      : '';
    const warningsText = sRow.warningCodes
      .map((c) => getWarningLabel(c, t))
      .join(', ');

    const row = sessionSheet.addRow({
      id: sRow.id,
      date: sRow.businessDate,
      type: typeLabel,
      checkIn: formatVietnamDateTime(sRow.checkInAt, locale),
      checkOut: sRow.checkOutAt
        ? formatVietnamDateTime(sRow.checkOutAt, locale)
        : t.settings.reports.statusLabels.incomplete,
      durationMin: sRow.isComplete && !sRow.isInvalidRange ? sRow.completedMinutes : 0,
      durationHours:
        sRow.isComplete && !sRow.isInvalidRange
          ? formatMinutesToHoursDecimal(sRow.completedMinutes)
          : 0,
      otMin: sRow.otMinutes,
      adjustedOtMin:
        sRow.recordType === 'office' ? sRow.officeAdjustedOtMinutes : sRow.remoteOtMinutes,
      manualAdjMin: sRow.recordType === 'office' ? sRow.manualAdjustedMinutes : 0,
      origin: originLabel,
      corrected: correctedLabel,
      warnings: warningsText,
      note: sRow.note,
    });

    for (const key of ['durationMin', 'otMin', 'adjustedOtMin', 'manualAdjMin'] as const) {
      row.getCell(key).numFmt = '#,##0';
    }
    row.getCell('durationHours').numFmt = '0.00';

    if (!sRow.isComplete || sRow.isInvalidRange) {
      row.getCell('checkOut').font = { color: { argb: 'FFB45309' }, bold: true, size: 10 };
    }
    applySoftGridBorder(row);
  }

  const rawBuffer = await wb.xlsx.writeBuffer();
  return rawBuffer instanceof Uint8Array
    ? rawBuffer
    : new Uint8Array(rawBuffer as ArrayBuffer);
}

export async function downloadExcelReport(
  dataset: AttendanceReportDataset,
  labels: ReportExportLabels,
  filename: string,
): Promise<void> {
  const bytes = await generateExcelReportBuffer(dataset, labels);
  await exportFileCrossPlatform({
    content: bytes,
    filename,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    title: filename,
  });
}
