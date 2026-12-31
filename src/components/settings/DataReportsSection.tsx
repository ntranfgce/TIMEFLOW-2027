import { useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import type {
  AttendanceAdjustmentRecord,
  DayMarkerRecord,
  OfficeAttendanceRecord,
  OfficeScheduleVersion,
  WfhAttendanceRecord,
} from '../../db';
import type { DatabaseStatus } from '../../hooks/useDatabaseInit';
import { useI18n } from '../../i18n';
import {
  createFullDatabaseBackup,
  downloadBackupFile,
  restoreFullDatabaseBackup,
} from '../../services/backupService';
import type { WeekdayKey } from '../../types/navigation';
import {
  loadLastBackupAt,
  MAX_BACKUP_FILE_BYTES,
  validateBackupJson,
  type BackupValidationResult,
} from '../../utils/backup';
import { downloadExcelReport } from '../../utils/excelExport';
import { downloadPdfReport } from '../../utils/pdfExport';
import {
  buildAttendanceReportDataset,
  buildReportFilename,
  getMonthDateRange,
  validateReportDateRange,
} from '../../utils/reportData';
import {
  formatVietnamDateTime,
  getVietnamMonthPrefix,
} from '../../utils/vietnamTime';

interface DataReportsSectionProps {
  todayKey: string;
  dbStatus: DatabaseStatus;
  officeRecords: readonly OfficeAttendanceRecord[];
  wfhRecords: readonly WfhAttendanceRecord[];
  adjustments: readonly AttendanceAdjustmentRecord[];
  dayMarkers: readonly DayMarkerRecord[];
  officeSchedules: readonly OfficeScheduleVersion[];
  workingDaysFallback: readonly WeekdayKey[];
  recordCounts: {
    office: number;
    wfh: number;
    adjustments: number;
    schedules: number;
  };
  onAfterRestore: () => Promise<void>;
  onToast: (message: string) => void;
}

export function DataReportsSection({
  todayKey,
  dbStatus,
  officeRecords,
  wfhRecords,
  adjustments,
  dayMarkers,
  officeSchedules,
  workingDaysFallback,
  recordCounts,
  onAfterRestore,
  onToast,
}: DataReportsSectionProps) {
  const { locale, t } = useI18n();
  const currentMonth = getVietnamMonthPrefix(todayKey);
  const initialRange = getMonthDateRange(currentMonth);

  // ── Export Reports state ────────────────────────────────────────────────
  const [quickMonth, setQuickMonth] = useState<string>(currentMonth);
  const [startDate, setStartDate] = useState<string>(initialRange.startDate);
  const [endDate, setEndDate] = useState<string>(initialRange.endDate);
  const [exportingKind, setExportingKind] = useState<'excel' | 'pdf' | null>(null);
  const [reportFeedback, setReportFeedback] = useState<{
    kind: 'success' | 'error';
    message: string;
  } | null>(null);

  const rangeValidation = validateReportDateRange(startDate, endDate);
  const rangeErrorText = !rangeValidation.valid
    ? rangeValidation.errorCode === 'REVERSED_RANGE'
      ? t.settings.reports.invalidRangeReversed
      : rangeValidation.errorCode === 'RANGE_TOO_LONG'
        ? t.settings.reports.invalidRangeTooLong
        : t.settings.reports.invalidRangeFormat
    : null;

  const sessionCountInRange = rangeValidation.valid
    ? officeRecords.filter(
        (r) => r.businessDate >= startDate && r.businessDate <= endDate,
      ).length +
      wfhRecords.filter(
        (r) => r.businessDate >= startDate && r.businessDate <= endDate,
      ).length
    : 0;

  const handleQuickMonthChange = (nextMonth: string) => {
    setQuickMonth(nextMonth);
    setReportFeedback(null);
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(nextMonth)) {
      const bounds = getMonthDateRange(nextMonth);
      setStartDate(bounds.startDate);
      setEndDate(bounds.endDate);
    }
  };

  const handleExport = async (kind: 'excel' | 'pdf') => {
    if (!rangeValidation.valid || exportingKind !== null) {
      return;
    }
    setExportingKind(kind);
    setReportFeedback(null);

    try {
      const dataset = buildAttendanceReportDataset({
        startDate,
        endDate,
        officeRecords,
        wfhRecords,
        adjustments,
        dayMarkers,
        officeSchedules,
        workingDaysFallback,
        todayDateKey: todayKey,
      });

      const filename = buildReportFilename(
        dataset.period,
        kind === 'excel' ? 'xlsx' : 'pdf',
      );
      if (kind === 'excel') {
        await downloadExcelReport(dataset, { locale, t }, filename);
        const msg = t.settings.reports.excelSuccessToast.replace('{file}', filename);
        setReportFeedback({ kind: 'success', message: msg });
        onToast(msg);
      } else {
        await downloadPdfReport(dataset, { locale, t }, filename);
        const msg = t.settings.reports.pdfSuccessToast.replace('{file}', filename);
        setReportFeedback({ kind: 'success', message: msg });
        onToast(msg);
      }
    } catch {
      setReportFeedback({
        kind: 'error',
        message: t.settings.reports.exportError,
      });
      onToast(t.settings.reports.exportError);
    } finally {
      setExportingKind(null);
    }
  };

  // ── Full Backup & Restore state ─────────────────────────────────────────
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(() =>
    loadLastBackupAt(),
  );
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [backupFeedback, setBackupFeedback] = useState<{
    kind: 'success' | 'error';
    message: string;
  } | null>(null);

  const [selectedFile, setSelectedFile] = useState<{
    name: string;
    size: number;
    text: string;
  } | null>(null);
  const [validating, setValidating] = useState(false);
  const [validationResult, setValidationResult] =
    useState<BackupValidationResult | null>(null);
  const [showRestoreConfirm, setShowRestoreConfirm] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const handleCreateBackup = async () => {
    if (creatingBackup || restoring) return;
    setCreatingBackup(true);
    setBackupFeedback(null);

    const res = await createFullDatabaseBackup();
    setCreatingBackup(false);
    if (!res.ok) {
      const errMsg =
        t.settings.backup.errors[
          res.error.code as keyof typeof t.settings.backup.errors
        ] ?? t.settings.backup.backupError;
      setBackupFeedback({ kind: 'error', message: errMsg });
      onToast(errMsg);
      return;
    }

    try {
      await downloadBackupFile(res.data);
      setLastBackupAt(res.data.envelope.createdAt);
      const msg = t.settings.backup.backupSuccessToast.replace(
        '{file}',
        res.data.filename,
      );
      setBackupFeedback({ kind: 'success', message: msg });
      onToast(msg);
    } catch {
      setBackupFeedback({
        kind: 'error',
        message: t.settings.backup.backupError,
      });
      onToast(t.settings.backup.backupError);
    }
  };

  const runValidation = async (rawText: string, byteLength: number) => {
    setValidating(true);
    setShowRestoreConfirm(false);
    setBackupFeedback(null);
    const result = await validateBackupJson(rawText, byteLength);
    setValidationResult(result);
    setValidating(false);
  };

  const handleFileChange = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    // Reset input value so re-selecting the same file still fires onChange.
    event.target.value = '';
    if (!file) return;

    if (file.size > MAX_BACKUP_FILE_BYTES) {
      setSelectedFile({ name: file.name, size: file.size, text: '' });
      setValidationResult({
        ok: false,
        errors: [
          {
            code: 'FILE_TOO_LARGE',
            detail: `${(file.size / (1024 * 1024)).toFixed(1)} MB > 25 MB`,
          },
        ],
      });
      setShowRestoreConfirm(false);
      return;
    }

    try {
      const text = await file.text();
      setSelectedFile({ name: file.name, size: file.size, text });
      await runValidation(text, file.size);
    } catch {
      setSelectedFile({ name: file.name, size: file.size, text: '' });
      setValidationResult({
        ok: false,
        errors: [{ code: 'INVALID_JSON' }],
      });
      setShowRestoreConfirm(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!validationResult?.ok || restoring) return;
    setRestoring(true);
    setBackupFeedback(null);

    const res = await restoreFullDatabaseBackup(validationResult.envelope);
    setRestoring(false);
    setShowRestoreConfirm(false);

    if (!res.ok) {
      setBackupFeedback({
        kind: 'error',
        message: t.settings.backup.restoreError,
      });
      onToast(t.settings.backup.restoreError);
      return;
    }

    await onAfterRestore();
    const msg = t.settings.backup.restoreSuccessToast.replace(
      '{count}',
      String(res.data.totalRecords),
    );
    setBackupFeedback({ kind: 'success', message: msg });
    onToast(msg);
  };

  const isBusy =
    exportingKind !== null || creatingBackup || validating || restoring;

  return (
    <section className="rounded-2xl bg-white/95 dark:bg-[#141A2E]/95 p-6 shadow-[0_8px_28px_-12px_rgba(79,107,255,0.12),0_2px_10px_-4px_rgba(19,24,48,0.05)] border border-white/80 dark:border-white/5 space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-[#172033] dark:text-white flex items-center gap-2">
          <Database className="w-5 h-5 text-[#4F6BFF]" strokeWidth={2} />
          <span>{t.settings.data.title}</span>
        </h2>
        <p className="mt-1 text-sm text-[#7B8498] dark:text-slate-400">
          {t.settings.data.description}
        </p>
      </div>

      {/* ── Export Reports Subsection ──────────────────────────────────────── */}
      <div className="pt-4 border-t border-slate-100 dark:border-white/10 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-[#172033] dark:text-white flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-[#4F6BFF]" />
            <span>{t.settings.reports.sectionTitle}</span>
          </h3>
          <p className="mt-0.5 text-xs text-[#7B8498] dark:text-slate-400">
            {t.settings.reports.sectionDesc}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="space-y-1.5">
            <label
              htmlFor="tf-report-month"
              className="block text-xs font-medium text-[#5D6687] dark:text-slate-300"
            >
              {t.settings.reports.quickMonthLabel}
            </label>
            <input
              id="tf-report-month"
              type="month"
              disabled={isBusy}
              value={quickMonth}
              onChange={(e) => handleQuickMonthChange(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#F6F7FC] dark:bg-white/5 border border-slate-200/80 dark:border-white/10 font-mono tabular-nums text-sm text-[#172033] dark:text-white"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="tf-report-start"
              className="block text-xs font-medium text-[#5D6687] dark:text-slate-300"
            >
              {t.settings.reports.startDateLabel}
            </label>
            <input
              id="tf-report-start"
              type="date"
              disabled={isBusy}
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setReportFeedback(null);
              }}
              className="w-full px-3 py-2 rounded-xl bg-[#F6F7FC] dark:bg-white/5 border border-slate-200/80 dark:border-white/10 font-mono tabular-nums text-sm text-[#172033] dark:text-white"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="tf-report-end"
              className="block text-xs font-medium text-[#5D6687] dark:text-slate-300"
            >
              {t.settings.reports.endDateLabel}
            </label>
            <input
              id="tf-report-end"
              type="date"
              disabled={isBusy}
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setReportFeedback(null);
              }}
              className="w-full px-3 py-2 rounded-xl bg-[#F6F7FC] dark:bg-white/5 border border-slate-200/80 dark:border-white/10 font-mono tabular-nums text-sm text-[#172033] dark:text-white"
            />
          </div>
        </div>

        {rangeErrorText ? (
          <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
            {rangeErrorText}
          </p>
        ) : (
          <p className="text-xs text-[#7B8498] dark:text-slate-400 font-mono tabular-nums">
            {t.settings.reports.periodSummaryHint
              .replace('{days}', String(rangeValidation.dayCount))
              .replace('{sessions}', String(sessionCountInRange))}
          </p>
        )}

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={!rangeValidation.valid || isBusy || dbStatus.phase !== 'ready'}
            onClick={() => void handleExport('excel')}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl tf-gradient-bg text-white text-xs font-semibold shadow-[0_8px_18px_-8px_rgba(79,107,255,0.55)] hover:opacity-95 disabled:opacity-50 disabled:cursor-not-allowed transition-opacity min-h-[42px]"
          >
            {exportingKind === 'excel' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <FileSpreadsheet className="w-4 h-4" />
            )}
            <span>
              {exportingKind === 'excel'
                ? t.settings.reports.exportingExcel
                : t.settings.reports.exportExcelBtn}
            </span>
          </button>

          <button
            type="button"
            disabled={!rangeValidation.valid || isBusy || dbStatus.phase !== 'ready'}
            onClick={() => void handleExport('pdf')}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#EEF1FF] dark:bg-[#4F6BFF]/20 text-[#4F6BFF] dark:text-[#9CB0FF] text-xs font-semibold border border-[#4F6BFF]/25 hover:bg-[#E1E6FF] dark:hover:bg-[#4F6BFF]/30 disabled:opacity-50 disabled:cursor-not-allowed transition-colors min-h-[42px]"
          >
            {exportingKind === 'pdf' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <FileText className="w-4 h-4" />
            )}
            <span>
              {exportingKind === 'pdf'
                ? t.settings.reports.exportingPdf
                : t.settings.reports.exportPdfBtn}
            </span>
          </button>
        </div>

        {reportFeedback && (
          <div
            role="status"
            className={`rounded-xl px-3.5 py-2.5 text-xs font-medium flex items-center gap-2 ${
              reportFeedback.kind === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 border border-emerald-200/70 dark:border-emerald-500/30'
                : 'bg-rose-50 dark:bg-rose-500/15 text-rose-800 dark:text-rose-200 border border-rose-200/70 dark:border-rose-500/30'
            }`}
          >
            {reportFeedback.kind === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{reportFeedback.message}</span>
          </div>
        )}
      </div>

      {/* ── Full Backup & Restore Subsection ──────────────────────────────── */}
      <div className="pt-5 border-t border-slate-100 dark:border-white/10 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-[#172033] dark:text-white flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#8B5CF6]" />
            <span>{t.settings.backup.sectionTitle}</span>
          </h3>
          <p className="mt-0.5 text-xs text-[#7B8498] dark:text-slate-400">
            {t.settings.backup.sectionDesc}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#F6F7FC] dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/10 p-4">
          <div className="space-y-0.5 text-xs">
            <div className="text-[#5D6687] dark:text-slate-300">
              <span>{t.settings.backup.lastBackupLabel}: </span>
              <strong className="font-mono tabular-nums text-[#172033] dark:text-white">
                {lastBackupAt
                  ? formatVietnamDateTime(lastBackupAt, locale)
                  : t.settings.backup.lastBackupNever}
              </strong>
            </div>
            <p className="text-[11px] text-[#7B8498] dark:text-slate-400">
              {t.settings.backup.noAutoBackupNote}
            </p>
          </div>

          <button
            type="button"
            disabled={isBusy || dbStatus.phase !== 'ready'}
            onClick={() => void handleCreateBackup()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#172033] dark:bg-white text-white dark:text-[#172033] text-xs font-semibold hover:opacity-95 disabled:opacity-50 disabled:cursor-not-allowed transition-opacity min-h-[40px] whitespace-nowrap"
          >
            {creatingBackup ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            <span>
              {creatingBackup
                ? t.settings.backup.creatingBackup
                : t.settings.backup.createBackupBtn}
            </span>
          </button>
        </div>

        {/* Select & Validate Backup File */}
        <div className="space-y-3">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={(e) => void handleFileChange(e)}
            className="hidden"
          />

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={isBusy || dbStatus.phase !== 'ready'}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#F3F5FC] dark:bg-white/10 text-[#172033] dark:text-white text-xs font-semibold border border-slate-200/80 dark:border-white/10 hover:bg-[#E7EBF8] dark:hover:bg-white/15 disabled:opacity-50 disabled:cursor-not-allowed transition-colors min-h-[40px]"
            >
              <Upload className="w-4 h-4" />
              <span>{t.settings.backup.selectFileBtn}</span>
            </button>

            {selectedFile && selectedFile.text.length > 0 && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() =>
                  void runValidation(selectedFile.text, selectedFile.size)
                }
                className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-white dark:bg-white/5 text-[#5D6687] dark:text-slate-200 text-xs font-semibold border border-slate-200/80 dark:border-white/10 hover:text-[#172033] dark:hover:text-white disabled:opacity-50 min-h-[40px]"
              >
                {validating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5" />
                )}
                <span>
                  {validating
                    ? t.settings.backup.validatingLabel
                    : t.settings.backup.validateBtn}
                </span>
              </button>
            )}

            <span className="text-[11px] text-[#7B8498] dark:text-slate-400">
              {t.settings.backup.fileSizeLimitNote}
            </span>
          </div>

          {selectedFile && (
            <div className="text-xs text-[#5D6687] dark:text-slate-300 font-mono truncate">
              {t.settings.backup.selectedFileLabel}:{' '}
              <strong className="text-[#172033] dark:text-white">
                {selectedFile.name}
              </strong>{' '}
              ({(selectedFile.size / 1024).toFixed(1)} KB)
            </div>
          )}

          {/* Validation Result Panel */}
          {validationResult && validationResult.ok && (
            <div className="rounded-xl bg-emerald-50/80 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 p-4 space-y-3 text-xs">
              <div className="flex items-center gap-2 font-semibold text-emerald-800 dark:text-emerald-200">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{t.settings.backup.validTitle}</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono tabular-nums text-[#172033] dark:text-slate-200">
                <div>
                  <span className="text-[#7B8498] dark:text-slate-400">
                    {t.settings.backup.schemaVersionLabel}:{' '}
                  </span>
                  <strong>v{validationResult.envelope.databaseSchemaVersion}</strong>
                </div>
                <div>
                  <span className="text-[#7B8498] dark:text-slate-400">
                    {t.settings.backup.createdAtLabel}:{' '}
                  </span>
                  <strong>
                    {formatVietnamDateTime(
                      validationResult.envelope.createdAt,
                      locale,
                    )}
                  </strong>
                </div>
                <div>
                  <span className="text-[#7B8498] dark:text-slate-400">
                    {t.settings.backup.checksumLabel}:{' '}
                  </span>
                  <strong className="text-emerald-700 dark:text-emerald-300">
                    {t.settings.backup.checksumVerified}
                  </strong>
                </div>
                <div>
                  <span className="text-[#7B8498] dark:text-slate-400">
                    {t.settings.backup.totalRecordsLabel}:{' '}
                  </span>
                  <strong>{validationResult.totalRecords}</strong>
                </div>
              </div>

              <div className="space-y-1.5 pt-2 border-t border-emerald-200/70 dark:border-emerald-500/20">
                <div className="font-semibold text-[#5D6687] dark:text-slate-300">
                  {t.settings.backup.storeCountsHeading}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums text-[11px]">
                  {Object.entries(validationResult.counts).map(
                    ([storeName, count]) => (
                      <div
                        key={storeName}
                        className="rounded-lg bg-white/80 dark:bg-white/5 px-2.5 py-1.5 flex items-center justify-between gap-2"
                      >
                        <span className="truncate text-[#5D6687] dark:text-slate-300">
                          {storeName}
                        </span>
                        <strong className="text-[#172033] dark:text-white">
                          {count}
                        </strong>
                      </div>
                    ),
                  )}
                </div>
              </div>

              {!showRestoreConfirm ? (
                <div className="pt-1 flex justify-end">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setShowRestoreConfirm(true)}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold disabled:opacity-50 min-h-[38px]"
                  >
                    <AlertTriangle className="w-4 h-4" />
                    <span>{t.settings.backup.restoreBtn}</span>
                  </button>
                </div>
              ) : (
                <div
                  role="alertdialog"
                  aria-label={t.settings.backup.confirmTitle}
                  className="rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-300 dark:border-rose-500/40 p-3.5 space-y-3"
                >
                  <div className="flex items-start gap-2 text-rose-900 dark:text-rose-100">
                    <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <div className="font-semibold">
                        {t.settings.backup.confirmTitle}
                      </div>
                      <p className="leading-relaxed">
                        {t.settings.backup.confirmDesc}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      disabled={restoring}
                      onClick={() => setShowRestoreConfirm(false)}
                      className="px-3.5 py-2 rounded-xl bg-white dark:bg-white/10 text-[#5D6687] dark:text-slate-200 font-semibold min-h-[36px]"
                    >
                      {t.common.cancel}
                    </button>
                    <button
                      type="button"
                      disabled={restoring}
                      onClick={() => void handleConfirmRestore()}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold disabled:opacity-60 min-h-[36px]"
                    >
                      {restoring && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>
                        {restoring
                          ? t.settings.backup.restoringLabel
                          : t.settings.backup.confirmBtn}
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {validationResult && !validationResult.ok && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 p-4 space-y-2 text-xs text-rose-900 dark:text-rose-100">
              <div className="flex items-center gap-2 font-semibold">
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                <span>{t.settings.backup.invalidTitle}</span>
              </div>
              <ul className="list-disc pl-5 space-y-1">
                {validationResult.errors.map((err, idx) => (
                  <li key={`${err.code}_${idx}`}>
                    <span>{t.settings.backup.errors[err.code]}</span>
                    {err.detail && (
                      <span className="font-mono text-[11px] opacity-80">
                        {' '}
                        ({err.detail})
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {backupFeedback && (
            <div
              role="status"
              className={`rounded-xl px-3.5 py-2.5 text-xs font-medium flex items-center gap-2 ${
                backupFeedback.kind === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 border border-emerald-200/70 dark:border-emerald-500/30'
                  : 'bg-rose-50 dark:bg-rose-500/15 text-rose-800 dark:text-rose-200 border border-rose-200/70 dark:border-rose-500/30'
              }`}
            >
              {backupFeedback.kind === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{backupFeedback.message}</span>
            </div>
          )}
        </div>
      </div>

      {/* ── Local Database Status Metadata ────────────────────────────────── */}
      <dl className="divide-y divide-slate-100 dark:divide-white/10 text-sm pt-2 border-t border-slate-100 dark:border-white/10">
        <div className="flex flex-wrap items-center justify-between gap-2 py-3">
          <dt className="text-[#7B8498] dark:text-slate-400">
            {t.settings.data.dbStatusLabel}
          </dt>
          <dd className="flex items-center gap-2 font-medium">
            {dbStatus.phase === 'checking' ? (
              <span className="text-[#7B8498] dark:text-slate-300">
                {t.settings.data.dbStatusChecking}
              </span>
            ) : dbStatus.phase === 'ready' ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{t.settings.data.dbStatusReady}</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-rose-600 dark:text-rose-400">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>
                  {t.settings.data.dbStatusError} ({dbStatus.result.error.code})
                </span>
              </span>
            )}
          </dd>
        </div>

        {dbStatus.phase === 'ready' && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 py-3">
              <dt className="text-[#7B8498] dark:text-slate-400">
                {t.settings.data.schemaLabel}
              </dt>
              <dd className="font-mono tabular-nums font-medium text-[#172033] dark:text-white">
                {dbStatus.result.state.dbName} · v
                {dbStatus.result.state.schemaVersion}
              </dd>
            </div>
            {dbStatus.result.state.migratedFromVersion !== undefined && (
              <div className="flex flex-wrap items-center justify-between gap-2 py-3">
                <dt className="text-[#7B8498] dark:text-slate-400">
                  {t.settings.data.migratedFromLabel}
                </dt>
                <dd className="font-mono tabular-nums font-medium text-[#4F6BFF] dark:text-[#9CB0FF]">
                  v{dbStatus.result.state.migratedFromVersion} → v
                  {dbStatus.result.state.schemaVersion}
                </dd>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 py-3">
              <dt className="text-[#7B8498] dark:text-slate-400">
                {t.settings.data.countsLabel}
              </dt>
              <dd className="font-mono tabular-nums text-xs text-[#172033] dark:text-slate-200">
                {t.settings.data.officeCountLabel}: {recordCounts.office} ·{' '}
                {t.settings.data.wfhCountLabel}: {recordCounts.wfh} ·{' '}
                {t.settings.data.adjustmentCountLabel}: {recordCounts.adjustments}{' '}
                · {t.settings.data.scheduleCountLabel}: {recordCounts.schedules}
              </dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 py-3">
              <dt className="text-[#7B8498] dark:text-slate-400">
                {t.settings.data.storesLabel}
              </dt>
              <dd className="font-mono text-xs text-[#172033] dark:text-slate-200 text-right">
                {dbStatus.result.state.stores.join(' · ')}
              </dd>
            </div>
          </>
        )}
      </dl>

      <p className="text-xs text-[#7B8498] dark:text-slate-400 leading-relaxed">
        {t.settings.data.placeholderNote}
      </p>
    </section>
  );
}
