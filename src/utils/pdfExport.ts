import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { TranslationDictionary } from '../i18n/types';
import { formatReportDailyStatusLabel } from './excelExport';
import { exportFileCrossPlatform } from '../platform/fileExport';
import type {
  AttendanceReportDataset,
  ReportWarningItem,
} from './reportData';
import {
  formatMinutesAsDuration,
  formatVietnamDateTime,
  formatVietnamShortDate,
} from './vietnamTime';

export interface PdfFontBundle {
  regular: Uint8Array;
  bold: Uint8Array;
}

export interface PdfExportLabels {
  locale: string;
  t: TranslationDictionary;
}

let cachedFontBundlePromise: Promise<PdfFontBundle> | null = null;

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const CHUNK_SIZE = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const chunk = bytes.subarray(i, i + CHUNK_SIZE);
    binary += String.fromCharCode(...chunk);
  }
  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
}

async function fetchBrowserFontBundle(): Promise<PdfFontBundle> {
  if (!cachedFontBundlePromise) {
    cachedFontBundlePromise = (async () => {
      const [regRes, boldRes] = await Promise.all([
        fetch('/fonts/DejaVuSans.ttf'),
        fetch('/fonts/DejaVuSans-Bold.ttf'),
      ]);
      if (!regRes.ok || !boldRes.ok) {
        throw new Error('Failed to load Vietnamese Unicode PDF fonts.');
      }
      const [regBuf, boldBuf] = await Promise.all([
        regRes.arrayBuffer(),
        boldRes.arrayBuffer(),
      ]);
      return {
        regular: new Uint8Array(regBuf),
        bold: new Uint8Array(boldBuf),
      };
    })().catch((err) => {
      cachedFontBundlePromise = null;
      throw err;
    });
  }
  return cachedFontBundlePromise;
}

function formatWarningText(
  warning: ReportWarningItem,
  t: TranslationDictionary,
  locale: string,
): string {
  const dateStr = formatVietnamShortDate(warning.businessDate, locale);
  const typeStr =
    warning.recordType === 'office'
      ? t.settings.reports.statusLabels.office
      : warning.recordType === 'wfh'
        ? t.settings.reports.statusLabels.wfh
        : `${t.settings.reports.statusLabels.office} & ${t.settings.reports.statusLabels.wfh}`;

  switch (warning.code) {
    case 'incomplete':
      return t.settings.reports.pdf.warningIncomplete
        .replace('{date}', dateStr)
        .replace('{type}', typeStr);
    case 'invalid_range':
      return t.settings.reports.pdf.warningInvalidRange
        .replace('{date}', dateStr)
        .replace('{type}', typeStr);
    case 'adjustment_review':
      return t.settings.reports.pdf.warningAdjustmentReview.replace(
        '{date}',
        dateStr,
      );
    case 'overlap':
      return t.settings.reports.pdf.warningOverlap
        .replace('{date}', dateStr)
        .replace('{minutes}', String(warning.overlapMinutes ?? 0));
    case 'needs_review':
    default:
      return `${dateStr} — ${t.settings.reports.statusLabels.needsReview}`;
  }
}

/**
 * Generates an A4 PDF attendance report with embedded DejaVu Sans TrueType fonts
 * providing 100% Vietnamese Unicode glyph coverage (`ă, â, ê, ô, ơ, ư, đ` + all tone marks).
 */
export async function generatePdfReportBuffer(
  dataset: AttendanceReportDataset,
  labels: PdfExportLabels,
  fontBundle?: PdfFontBundle,
): Promise<Uint8Array> {
  const { t, locale } = labels;
  const pdfCopy = t.settings.reports.pdf;
  const fonts = fontBundle ?? (await fetchBrowserFontBundle());

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  // Embed real Unicode TrueType fonts so Vietnamese glyphs never break or fallback.
  doc.addFileToVFS('DejaVuSans.ttf', uint8ArrayToBase64(fonts.regular));
  doc.addFont('DejaVuSans.ttf', 'DejaVuSans', 'normal');
  doc.addFileToVFS('DejaVuSans-Bold.ttf', uint8ArrayToBase64(fonts.bold));
  doc.addFont('DejaVuSans-Bold.ttf', 'DejaVuSans', 'bold');
  doc.setFont('DejaVuSans', 'normal');

  const pageWidth = doc.internal.pageSize.getWidth(); // 210
  const pageHeight = doc.internal.pageSize.getHeight(); // 297
  const marginX = 12;
  const contentWidth = pageWidth - marginX * 2; // 186

  // Brand top accent bar
  doc.setFillColor(79, 107, 255); // #4F6BFF
  doc.rect(0, 0, pageWidth * 0.6, 4, 'F');
  doc.setFillColor(139, 92, 246); // #8B5CF6
  doc.rect(pageWidth * 0.6, 0, pageWidth * 0.4, 4, 'F');

  // Header
  const periodText =
    dataset.period.isFullSingleMonth && dataset.period.monthPrefix
      ? dataset.period.monthPrefix
      : `${formatVietnamShortDate(dataset.period.startDate, locale)} – ${formatVietnamShortDate(dataset.period.endDate, locale)}`;

  doc.setTextColor(23, 32, 51); // #172033
  doc.setFont('DejaVuSans', 'bold');
  doc.setFontSize(16);
  doc.text('TIMEFLOW 2027', marginX, 16);

  doc.setFontSize(11);
  doc.setTextColor(79, 107, 255);
  doc.text(pdfCopy.reportTitle, marginX, 22);

  doc.setFont('DejaVuSans', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(93, 102, 135);
  doc.text(`${pdfCopy.periodLabel}: ${periodText}`, pageWidth - marginX, 16, {
    align: 'right',
  });
  doc.text(
    `${pdfCopy.generatedAtLabel}: ${formatVietnamDateTime(dataset.generatedAtIso, locale)} (UTC+7)`,
    pageWidth - marginX,
    21.5,
    { align: 'right' },
  );

  // Subtle divider
  doc.setDrawColor(226, 232, 245);
  doc.setLineWidth(0.4);
  doc.line(marginX, 26, pageWidth - marginX, 26);

  // Summary grid (8 metrics in 4x2 cards)
  const s = dataset.summary;
  const hShort = t.common.hoursShort;
  const mShort = t.common.minutesShort;
  const exMetrics = t.settings.reports.excel.metrics;

  const summaryItems: Array<{ label: string; value: string; accent?: boolean }> = [
    {
      label: exMetrics.totalWorked,
      value: formatMinutesAsDuration(s.totalWorkedMinutes, hShort, mShort),
      accent: true,
    },
    {
      label: exMetrics.officeWorked,
      value: formatMinutesAsDuration(s.officeWorkedMinutes, hShort, mShort),
    },
    {
      label: exMetrics.wfhWorked,
      value: formatMinutesAsDuration(s.wfhWorkedMinutes, hShort, mShort),
    },
    {
      label: exMetrics.totalOt,
      value: formatMinutesAsDuration(s.totalOtMinutes, hShort, mShort),
      accent: true,
    },
    {
      label: exMetrics.officeOt,
      value: formatMinutesAsDuration(s.officeOtMinutes, hShort, mShort),
    },
    {
      label: exMetrics.remoteOt,
      value: formatMinutesAsDuration(s.remoteOtMinutes, hShort, mShort),
    },
    {
      label: exMetrics.officeDays,
      value: `${s.officeDayCount} ${t.dashboard.m4.kpi.daysUnit}`,
    },
    {
      label: exMetrics.wfhDays,
      value: `${s.wfhDayCount} ${t.dashboard.m4.kpi.daysUnit}`,
    },
  ];

  let cursorY = 32;
  doc.setFont('DejaVuSans', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(23, 32, 51);
  doc.text(pdfCopy.summaryHeading, marginX, cursorY);
  cursorY += 3.5;

  const cardCols = 4;
  const cardGap = 3;
  const cardWidth = (contentWidth - cardGap * (cardCols - 1)) / cardCols;
  const cardHeight = 14;

  summaryItems.forEach((item, idx) => {
    const col = idx % cardCols;
    const row = Math.floor(idx / cardCols);
    const x = marginX + col * (cardWidth + cardGap);
    const y = cursorY + row * (cardHeight + cardGap);

    doc.setFillColor(item.accent ? 238 : 246, item.accent ? 241 : 247, item.accent ? 255 : 252);
    doc.setDrawColor(item.accent ? 199 : 226, item.accent ? 210 : 232, item.accent ? 254 : 245);
    doc.roundedRect(x, y, cardWidth, cardHeight, 2, 2, 'FD');

    doc.setFont('DejaVuSans', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(123, 132, 152);
    doc.text(item.label, x + 2.8, y + 5);

    doc.setFont('DejaVuSans', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(item.accent ? 79 : 23, item.accent ? 107 : 32, item.accent ? 255 : 51);
    doc.text(item.value, x + 2.8, y + 11);
  });

  cursorY += cardHeight * 2 + cardGap + 6;

  // Daily attendance table
  doc.setFont('DejaVuSans', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(23, 32, 51);
  doc.text(pdfCopy.dailyHeading, marginX, cursorY);
  cursorY += 2.5;

  const tableBody = dataset.dailyRows.map((row) => [
    formatVietnamShortDate(row.businessDate, locale),
    t.common.weekdaysShort[row.weekdayKey],
    row.officeWorkedMinutes > 0
      ? formatMinutesAsDuration(row.officeWorkedMinutes, hShort, mShort)
      : '—',
    row.wfhWorkedMinutes > 0
      ? formatMinutesAsDuration(row.wfhWorkedMinutes, hShort, mShort)
      : '—',
    row.totalWorkedMinutes > 0
      ? formatMinutesAsDuration(row.totalWorkedMinutes, hShort, mShort)
      : '—',
    row.totalOtMinutes > 0
      ? formatMinutesAsDuration(row.totalOtMinutes, hShort, mShort)
      : '—',
    formatReportDailyStatusLabel(row, t),
  ]);

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX, top: 14, bottom: 16 },
    showHead: 'everyPage',
    head: [
      [
        pdfCopy.tableColumns.date,
        pdfCopy.tableColumns.day,
        pdfCopy.tableColumns.office,
        pdfCopy.tableColumns.wfh,
        pdfCopy.tableColumns.total,
        pdfCopy.tableColumns.ot,
        pdfCopy.tableColumns.status,
      ],
    ],
    body: tableBody,
    styles: {
      font: 'DejaVuSans',
      fontSize: 7.4,
      cellPadding: 2,
      textColor: [23, 32, 51],
      lineColor: [230, 234, 245],
      lineWidth: 0.15,
      overflow: 'linebreak',
    },
    headStyles: {
      font: 'DejaVuSans',
      fontStyle: 'bold',
      fillColor: [79, 107, 255],
      textColor: [255, 255, 255],
      fontSize: 7.5,
    },
    alternateRowStyles: {
      fillColor: [248, 249, 253],
    },
    columnStyles: {
      0: { cellWidth: 24 },
      1: { cellWidth: 18, halign: 'center' },
      2: { cellWidth: 21, halign: 'right' },
      3: { cellWidth: 21, halign: 'right' },
      4: { cellWidth: 21, halign: 'right' },
      5: { cellWidth: 24, halign: 'right' },
      6: { cellWidth: 57 },
    },
  });

  // Warnings section
  const lastTableEndY =
    (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable
      ?.finalY ?? cursorY + 12;
  let warnY = lastTableEndY + 8;

  if (warnY > pageHeight - 28) {
    doc.addPage();
    warnY = 16;
  }

  doc.setFont('DejaVuSans', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(23, 32, 51);
  doc.text(pdfCopy.warningsHeading, marginX, warnY);
  warnY += 5;

  doc.setFont('DejaVuSans', 'normal');
  doc.setFontSize(8);

  if (dataset.warnings.length === 0) {
    doc.setTextColor(16, 125, 86);
    doc.text(pdfCopy.warningsEmpty, marginX, warnY);
  } else {
    doc.setTextColor(180, 83, 9);
    for (const w of dataset.warnings) {
      const line = `• ${formatWarningText(w, t, locale)}`;
      const wrapped = doc.splitTextToSize(line, contentWidth) as string[];
      if (warnY + wrapped.length * 4.2 > pageHeight - 16) {
        doc.addPage();
        warnY = 16;
      }
      doc.text(wrapped, marginX, warnY);
      warnY += wrapped.length * 4.2 + 0.8;
    }
  }

  // Page numbering footer on every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setFont('DejaVuSans', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(123, 132, 152);
    doc.setDrawColor(226, 232, 245);
    doc.setLineWidth(0.2);
    doc.line(marginX, pageHeight - 11, pageWidth - marginX, pageHeight - 11);
    doc.text('TIMEFLOW 2027 · Asia/Ho_Chi_Minh (UTC+7)', marginX, pageHeight - 7);
    doc.text(
      pdfCopy.pageOf
        .replace('{page}', String(p))
        .replace('{total}', String(totalPages)),
      pageWidth - marginX,
      pageHeight - 7,
      { align: 'right' },
    );
  }

  const out = doc.output('arraybuffer');
  return new Uint8Array(out);
}

export async function downloadPdfReport(
  dataset: AttendanceReportDataset,
  labels: PdfExportLabels,
  filename: string,
): Promise<void> {
  const bytes = await generatePdfReportBuffer(dataset, labels);
  await exportFileCrossPlatform({
    content: bytes,
    filename,
    mimeType: 'application/pdf',
    title: filename,
  });
}
