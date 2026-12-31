import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Laptop,
  Plus,
  X,
} from 'lucide-react';
import type {
  OfficeAttendanceRecord,
  OfficeScheduleVersion,
  RecordType,
  WfhAttendanceRecord,
} from '../../db';
import { useI18n } from '../../i18n';
import type {
  ManualSessionInput,
  ServiceResult,
} from '../../services/attendanceService';
import { buildManualSessionPreview } from '../../utils/sessionValidation';
import {
  formatMinutesAsDuration,
  formatVietnamDateTime,
  formatVietnamShortDate,
  vietnamWallTimeToUtcIso,
} from '../../utils/vietnamTime';

interface ManualSessionModalProps {
  initialType: RecordType;
  initialDate: string;
  officeRecords: readonly OfficeAttendanceRecord[];
  wfhRecords: readonly WfhAttendanceRecord[];
  officeSchedules: readonly OfficeScheduleVersion[];
  referenceNowMs: number;
  onClose: () => void;
  onAddOffice: (
    input: ManualSessionInput,
  ) => Promise<ServiceResult<OfficeAttendanceRecord>>;
  onAddWfh: (
    input: ManualSessionInput,
  ) => Promise<ServiceResult<WfhAttendanceRecord>>;
  onOpenExistingRecord?: (record: OfficeAttendanceRecord | WfhAttendanceRecord) => void;
  onToast: (message: string) => void;
}

export function ManualSessionModal({
  initialType,
  initialDate,
  officeRecords,
  wfhRecords,
  officeSchedules,
  referenceNowMs,
  onClose,
  onAddOffice,
  onAddWfh,
  onOpenExistingRecord,
  onToast,
}: ManualSessionModalProps) {
  const { locale, t } = useI18n();

  const [recordType, setRecordType] = useState<RecordType>(initialType);
  const [inDate, setInDate] = useState<string>(initialDate);
  const [inTime, setInTime] = useState<string>(
    initialType === 'office' ? '08:00' : '19:00',
  );
  const [outDate, setOutDate] = useState<string>(initialDate);
  const [outTime, setOutTime] = useState<string>(
    initialType === 'office' ? '17:00' : '21:00',
  );
  const [note, setNote] = useState<string>('');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  const handleInDateChange = (nextDate: string) => {
    const prevInDate = inDate;
    setInDate(nextDate);
    if (outDate === prevInDate) {
      setOutDate(nextDate);
    }
    setSubmitError(null);
  };

  const checkInUtc = useMemo(() => {
    if (!inDate || !inTime) {
      return '';
    }
    return vietnamWallTimeToUtcIso(inDate, inTime);
  }, [inDate, inTime]);

  const checkOutUtc = useMemo(() => {
    if (!outDate || !outTime) {
      return '';
    }
    return vietnamWallTimeToUtcIso(outDate, outTime);
  }, [outDate, outTime]);

  const preview = useMemo(
    () =>
      buildManualSessionPreview(
        {
          recordType,
          checkInAt: checkInUtc,
          checkOutAt: checkOutUtc,
        },
        officeRecords,
        wfhRecords,
        officeSchedules,
        { referenceNowMs },
      ),
    [recordType, checkInUtc, checkOutUtc, officeRecords, wfhRecords, officeSchedules, referenceNowMs],
  );

  // If the selected date has an incomplete session (missing Check Out), surface a
  // gentle prompt directing the user to complete that existing record instead.
  const incompleteSameDate = useMemo(() => {
    const list = recordType === 'office' ? officeRecords : wfhRecords;
    return list.find((r) => r.businessDate === inDate && r.checkOutAt === null) ?? null;
  }, [recordType, officeRecords, wfhRecords, inDate]);

  const fmtDur = (min: number) =>
    formatMinutesAsDuration(min, t.common.hoursShort, t.common.minutesShort);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting || !preview.valid) {
      return;
    }

    setSubmitError(null);
    setSubmitting(true);

    const payload: ManualSessionInput = {
      checkInAt: checkInUtc,
      checkOutAt: checkOutUtc,
      note,
    };

    const res =
      recordType === 'office'
        ? await onAddOffice(payload)
        : await onAddWfh(payload);

    setSubmitting(false);

    if (!res.ok) {
      setSubmitError(t.common.errors[res.error.code]);
      return;
    }

    onToast(t.attendance.manual.savedToast);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="manual-session-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B0E1A]/55 backdrop-blur-sm"
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl bg-white dark:bg-[#141A2E] text-[#172033] dark:text-slate-100 shadow-2xl border border-slate-200/70 dark:border-white/10">
        {/* Sticky Header */}
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 px-6 py-5 bg-white/95 dark:bg-[#141A2E]/95 backdrop-blur-md border-b border-slate-100 dark:border-white/10">
          <div>
            <h2
              id="manual-session-modal-title"
              className="text-lg font-display font-bold text-[#172033] dark:text-white flex items-center gap-2"
            >
              <Plus className="w-5 h-5 text-[#4F6BFF] shrink-0" />
              <span>{t.attendance.manual.modalTitle}</span>
            </h2>
            <p className="mt-0.5 text-xs sm:text-sm text-[#7B8498] dark:text-slate-400">
              {t.attendance.manual.modalSubtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.close}
            className="p-2 rounded-xl text-[#7B8498] hover:text-[#172033] dark:hover:text-white hover:bg-[#F6F7FC] dark:hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-6 space-y-5">
          {/* Attendance Type Switch */}
          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-[#5D6687] dark:text-slate-300">
              {t.attendance.manual.typeLabel}
            </span>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#ECEFFA] dark:bg-white/10">
              <button
                type="button"
                aria-pressed={recordType === 'office'}
                onClick={() => {
                  setRecordType('office');
                  setSubmitError(null);
                }}
                className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs sm:text-sm font-semibold transition-all min-h-[42px] ${
                  recordType === 'office'
                    ? 'tf-gradient-bg text-white shadow-sm'
                    : 'text-[#5D6687] dark:text-slate-300 hover:text-[#172033] dark:hover:text-white'
                }`}
              >
                <Building2 className="w-4 h-4 shrink-0" />
                <span>{t.attendance.daily.officeTypeTag}</span>
              </button>
              <button
                type="button"
                aria-pressed={recordType === 'wfh'}
                onClick={() => {
                  setRecordType('wfh');
                  setSubmitError(null);
                }}
                className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs sm:text-sm font-semibold transition-all min-h-[42px] ${
                  recordType === 'wfh'
                    ? 'bg-gradient-to-r from-[#0EA5E9] to-[#4F6BFF] text-white shadow-sm'
                    : 'text-[#5D6687] dark:text-slate-300 hover:text-[#172033] dark:hover:text-white'
                }`}
              >
                <Laptop className="w-4 h-4 shrink-0" />
                <span>{t.attendance.daily.wfhTypeTag}</span>
              </button>
            </div>
          </div>

          {/* Guidance when selected date already has an incomplete session */}
          {incompleteSameDate && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-amber-900 dark:text-amber-100">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <span className="leading-relaxed">
                  {t.attendance.manual.incompleteExistingHint.replace(
                    '{date}',
                    formatVietnamShortDate(incompleteSameDate.businessDate, locale),
                  )}
                </span>
              </div>
              {onOpenExistingRecord && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenExistingRecord(incompleteSameDate);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-semibold hover:bg-amber-700 transition-colors whitespace-nowrap self-start sm:self-center"
                >
                  {t.attendance.manual.completeExistingBtn}
                </button>
              )}
            </div>
          )}

          {/* Check-in Date & Time */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1">
              <label
                htmlFor="manual-in-date"
                className="block text-xs font-medium text-[#5D6687] dark:text-slate-300"
              >
                {t.attendance.manual.businessDateLabel}
              </label>
              <input
                id="manual-in-date"
                type="date"
                required
                value={inDate}
                onChange={(e) => handleInDateChange(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-[#F6F7FC] dark:bg-white/5 border border-slate-200 dark:border-white/10 font-mono tabular-nums text-sm"
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor="manual-in-time"
                className="block text-xs font-medium text-[#5D6687] dark:text-slate-300"
              >
                {t.attendance.detailModal.checkInTimeLabel}
              </label>
              <input
                id="manual-in-time"
                type="time"
                required
                value={inTime}
                onChange={(e) => {
                  setInTime(e.target.value);
                  setSubmitError(null);
                }}
                className="w-full px-3 py-2.5 rounded-xl bg-[#F6F7FC] dark:bg-white/5 border border-slate-200 dark:border-white/10 font-mono tabular-nums text-sm"
              />
            </div>
          </div>

          {/* Check-out Date & Time (supports cross-midnight) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1">
              <label
                htmlFor="manual-out-date"
                className="block text-xs font-medium text-[#5D6687] dark:text-slate-300"
              >
                {t.attendance.detailModal.checkOutDateLabel}
              </label>
              <input
                id="manual-out-date"
                type="date"
                required
                value={outDate}
                onChange={(e) => {
                  setOutDate(e.target.value);
                  setSubmitError(null);
                }}
                className="w-full px-3 py-2.5 rounded-xl bg-[#F6F7FC] dark:bg-white/5 border border-slate-200 dark:border-white/10 font-mono tabular-nums text-sm"
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor="manual-out-time"
                className="block text-xs font-medium text-[#5D6687] dark:text-slate-300"
              >
                {t.attendance.detailModal.checkOutTimeLabel}
              </label>
              <input
                id="manual-out-time"
                type="time"
                required
                value={outTime}
                onChange={(e) => {
                  setOutTime(e.target.value);
                  setSubmitError(null);
                }}
                className="w-full px-3 py-2.5 rounded-xl bg-[#F6F7FC] dark:bg-white/5 border border-slate-200 dark:border-white/10 font-mono tabular-nums text-sm"
              />
            </div>
          </div>

          {/* Note */}
          <div className="space-y-1">
            <label
              htmlFor="manual-note"
              className="block text-xs font-medium text-[#5D6687] dark:text-slate-300"
            >
              {t.common.optionalNoteLabel}
            </label>
            <input
              id="manual-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t.attendance.manual.notePlaceholder}
              className="w-full px-3 py-2.5 rounded-xl bg-[#F6F7FC] dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm"
            />
          </div>

          {/* Live Calculation & Validation Preview */}
          <section
            aria-label={t.attendance.manual.previewHeading}
            className="rounded-2xl bg-[#F6F7FC] dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10 p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-[#172033] dark:text-white flex items-center gap-1.5">
                {preview.valid ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                )}
                <span>{t.attendance.manual.previewHeading}</span>
              </h3>
              <span className="text-[11px] font-medium text-[#7B8498] dark:text-slate-400">
                {recordType === 'office'
                  ? t.attendance.daily.officeTypeTag
                  : t.attendance.daily.wfhTypeTag}
                {preview.crossesMidnight ? ` · ${t.attendance.manual.crossMidnightNote}` : ''}
              </span>
            </div>

            {checkInUtc && checkOutUtc && (
              <div className="text-xs font-mono tabular-nums text-[#5D6687] dark:text-slate-300">
                {formatVietnamDateTime(checkInUtc, locale)} →{' '}
                {formatVietnamDateTime(checkOutUtc, locale)}
              </div>
            )}

            {preview.officeCalc && (
              <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="rounded-xl bg-white dark:bg-white/5 p-2.5">
                  <dt className="text-[#7B8498] dark:text-slate-400">
                    {t.attendance.office.actualDuration}
                  </dt>
                  <dd className="mt-0.5 font-mono tabular-nums font-bold text-[#172033] dark:text-white">
                    {fmtDur(preview.officeCalc.actualWorkedMinutes)}
                  </dd>
                </div>
                <div className="rounded-xl bg-white dark:bg-white/5 p-2.5">
                  <dt className="text-[#7B8498] dark:text-slate-400">
                    {t.attendance.office.standardDuration}
                  </dt>
                  <dd className="mt-0.5 font-mono tabular-nums font-bold text-[#172033] dark:text-white">
                    {fmtDur(preview.officeCalc.standardCompletedMinutes)}
                  </dd>
                </div>
                <div className="rounded-xl bg-white dark:bg-white/5 p-2.5">
                  <dt className="text-[#4F6BFF] dark:text-[#9CB0FF]">
                    {t.attendance.detailModal.originalOtLabel}
                  </dt>
                  <dd className="mt-0.5 font-mono tabular-nums font-bold text-[#4F6BFF] dark:text-[#9CB0FF]">
                    {fmtDur(preview.officeCalc.originalOtMinutes)}
                  </dd>
                </div>
                <div className="rounded-xl bg-white dark:bg-white/5 p-2.5">
                  <dt className="text-[#7B8498] dark:text-slate-400">
                    {t.attendance.office.breakExcluded}
                  </dt>
                  <dd className="mt-0.5 font-mono tabular-nums font-semibold text-[#5D6687] dark:text-slate-200">
                    {fmtDur(preview.officeCalc.breakExcludedMinutes)}
                  </dd>
                </div>
              </dl>
            )}

            {preview.resolvedSchedule && (
              <p className="text-[11px] font-mono tabular-nums text-[#7B8498] dark:text-slate-400">
                {t.attendance.detailModal.effectiveScheduleLabel}:{' '}
                {preview.resolvedSchedule.weekdayStart}–{preview.resolvedSchedule.weekdayEnd} · T7{' '}
                {preview.resolvedSchedule.saturdayStart}–{preview.resolvedSchedule.saturdayEnd} ·{' '}
                {preview.resolvedSchedule.breakStart}–{preview.resolvedSchedule.breakEnd}
              </p>
            )}

            {preview.wfhCalc && (
              <dl className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-xl bg-white dark:bg-white/5 p-2.5">
                  <dt className="text-[#7B8498] dark:text-slate-400">
                    {t.attendance.wfh.actualDuration}
                  </dt>
                  <dd className="mt-0.5 font-mono tabular-nums font-bold text-[#172033] dark:text-white">
                    {fmtDur(preview.wfhCalc.actualWorkedMinutes)}
                  </dd>
                </div>
                <div className="rounded-xl bg-white dark:bg-white/5 p-2.5">
                  <dt className="text-[#0284C7] dark:text-[#7DD3FC]">
                    {t.attendance.wfh.remoteOt}
                  </dt>
                  <dd className="mt-0.5 font-mono tabular-nums font-bold text-[#0284C7] dark:text-[#7DD3FC]">
                    {fmtDur(preview.wfhCalc.remoteOtMinutes)}
                  </dd>
                </div>
              </dl>
            )}

            {preview.issues.includes('INVALID_TIME_RANGE') && (
              <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
                {t.common.errors.INVALID_TIME_RANGE}
              </p>
            )}

            {preview.overlapConflicts.length > 0 && (
              <div className="rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 p-3 space-y-1 text-xs text-rose-900 dark:text-rose-100">
                <div className="font-semibold">
                  {t.attendance.manual.overlapConflictTitle}
                </div>
                <ul className="space-y-0.5 list-disc list-inside">
                  {preview.overlapConflicts.map((c) => (
                    <li key={c.conflictingRecordId} className="font-mono tabular-nums">
                      {c.conflictingRecordType === 'office'
                        ? t.attendance.daily.officeTypeTag
                        : t.attendance.daily.wfhTypeTag}{' '}
                      ({formatVietnamShortDate(c.conflictingBusinessDate, locale)}) ·{' '}
                      {fmtDur(c.overlapMinutes)}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <p className="text-[11px] text-[#7B8498] dark:text-slate-400">
              {t.attendance.manual.exactInputNote}
            </p>
          </section>

          {submitError && (
            <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
              {submitError}
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-[#F3F5FC] dark:bg-white/10 text-xs font-semibold text-[#5D6687] dark:text-slate-200 min-h-[42px]"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={submitting || !preview.valid}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl tf-gradient-bg text-white text-xs font-semibold shadow-sm hover:opacity-95 disabled:opacity-45 disabled:cursor-not-allowed min-h-[42px]"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>{t.attendance.manual.submitBtn}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
