import { useState, type FormEvent } from 'react';
import { AlertTriangle, History, SlidersHorizontal, Trash2, X } from 'lucide-react';
import type {
  AttendanceAdjustmentRecord,
  OfficeAttendanceRecord,
  OfficeScheduleVersion,
  WfhAttendanceRecord,
} from '../../db';
import { useI18n } from '../../i18n';
import type { ServiceResult } from '../../services/attendanceService';
import type { RecordCorrectionInput } from '../../services/attendanceService';
import {
  calculateOfficeRecord,
  calculateWfhRecord,
} from '../../utils/attendanceCalc';
import { resolveScheduleForDate } from '../../utils/scheduleResolver';
import { getSessionOriginKinds } from '../../utils/sessionValidation';
import {
  formatMinutesAsDuration,
  formatVietnamDateKeyFull,
  formatVietnamDateTime,
  formatVietnamTimeHHmm,
  getVietnamDateKey,
  vietnamWallTimeToUtcIso,
} from '../../utils/vietnamTime';

interface RecordDetailModalProps {
  record: OfficeAttendanceRecord | WfhAttendanceRecord;
  adjustments: readonly AttendanceAdjustmentRecord[];
  officeSchedules: readonly OfficeScheduleVersion[];
  onClose: () => void;
  onCorrectOffice: (
    recordId: string,
    input: RecordCorrectionInput,
  ) => Promise<ServiceResult<OfficeAttendanceRecord>>;
  onCorrectWfh: (
    recordId: string,
    input: RecordCorrectionInput,
  ) => Promise<ServiceResult<WfhAttendanceRecord>>;
  onAddAdjustment: (
    officeRecordId: string,
    offsetMinutes: number,
    reason: string,
  ) => Promise<ServiceResult<AttendanceAdjustmentRecord>>;
  onRemoveAdjustment: (adjustmentId: string) => Promise<ServiceResult<string>>;
  onToast: (message: string) => void;
}

export function RecordDetailModal({
  record,
  adjustments,
  officeSchedules,
  onClose,
  onCorrectOffice,
  onCorrectWfh,
  onAddAdjustment,
  onRemoveAdjustment,
  onToast,
}: RecordDetailModalProps) {
  const { locale, t } = useI18n();
  const isOffice = record.recordType === 'office';

  const recordAdjustments = isOffice
    ? adjustments.filter((a) => a.officeRecordId === record.id)
    : [];

  const resolvedSchedule = isOffice
    ? resolveScheduleForDate(officeSchedules, record.businessDate)
    : null;
  const officeCalc = isOffice
    ? calculateOfficeRecord(record, officeSchedules, recordAdjustments)
    : null;
  const wfhCalc = !isOffice ? calculateWfhRecord(record) : null;

  // Correction form state initialized from exact Vietnam wall-clock parts
  const [inDate, setInDate] = useState(() => getVietnamDateKey(record.checkInAt));
  const [inTime, setInTime] = useState(() => formatVietnamTimeHHmm(record.checkInAt));
  const [noCheckOut, setNoCheckOut] = useState(() => record.checkOutAt === null);
  const [outDate, setOutDate] = useState(() =>
    record.checkOutAt ? getVietnamDateKey(record.checkOutAt) : record.businessDate,
  );
  const [outTime, setOutTime] = useState(() =>
    record.checkOutAt ? formatVietnamTimeHHmm(record.checkOutAt) : '17:00',
  );
  const [note, setNote] = useState(() => record.note);
  const [correctionReason, setCorrectionReason] = useState('');
  const [correctionError, setCorrectionError] = useState<string | null>(null);
  const [savingCorrection, setSavingCorrection] = useState(false);

  // Manual OT adjustment form state (Office only)
  const [adjMinutes, setAdjMinutes] = useState('');
  const [adjReason, setAdjReason] = useState('');
  const [adjError, setAdjError] = useState<string | null>(null);
  const [savingAdj, setSavingAdj] = useState(false);

  const fmtDur = (min: number) =>
    formatMinutesAsDuration(min, t.common.hoursShort, t.common.minutesShort);

  const handleSaveCorrection = async (event: FormEvent) => {
    event.preventDefault();
    setCorrectionError(null);

    if (!inDate || !inTime) {
      setCorrectionError(t.common.errors.INVALID_TIME_RANGE);
      return;
    }

    const checkInUtc = vietnamWallTimeToUtcIso(inDate, inTime);
    const checkOutUtc = noCheckOut
      ? null
      : vietnamWallTimeToUtcIso(outDate, outTime);

    if (checkOutUtc && Date.parse(checkOutUtc) <= Date.parse(checkInUtc)) {
      setCorrectionError(t.common.errors.INVALID_TIME_RANGE);
      return;
    }

    setSavingCorrection(true);
    const payload: RecordCorrectionInput = {
      checkInAt: checkInUtc,
      checkOutAt: checkOutUtc,
      note,
      reason: correctionReason,
    };
    const res = isOffice
      ? await onCorrectOffice(record.id, payload)
      : await onCorrectWfh(record.id, payload);
    setSavingCorrection(false);

    if (!res.ok) {
      setCorrectionError(t.common.errors[res.error.code]);
      return;
    }
    setCorrectionReason('');
    onToast(t.attendance.detailModal.correctionSavedToast);
  };

  const handleAddAdjustment = async (event: FormEvent) => {
    event.preventDefault();
    if (!isOffice || !officeCalc) {
      return;
    }
    setAdjError(null);
    const parsed = Number(adjMinutes);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setAdjError(t.common.errors.INVALID_ADJUSTMENT);
      return;
    }

    setSavingAdj(true);
    const res = await onAddAdjustment(record.id, parsed, adjReason);
    setSavingAdj(false);
    if (!res.ok) {
      setAdjError(t.common.errors[res.error.code]);
      return;
    }
    setAdjMinutes('');
    setAdjReason('');
    onToast(t.attendance.detailModal.adjustmentSavedToast);
  };

  const handleRemoveAdj = async (adjustmentId: string) => {
    const res = await onRemoveAdjustment(adjustmentId);
    if (res.ok) {
      onToast(t.attendance.detailModal.adjustmentRemovedToast);
    } else {
      setAdjError(t.common.errors[res.error.code]);
    }
  };

  const maxOffsetAvailable =
    officeCalc &&
    !officeCalc.adjustmentExceedsOt &&
    !officeCalc.adjustmentExceedsMissing
      ? Math.min(officeCalc.adjustedOtMinutes, officeCalc.remainingMissingMinutes)
      : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="record-detail-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B0E1A]/55 backdrop-blur-sm"
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl bg-white dark:bg-[#141A2E] text-[#172033] dark:text-slate-100 shadow-2xl border border-slate-200/70 dark:border-white/10">
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 px-6 py-5 bg-white/95 dark:bg-[#141A2E]/95 backdrop-blur-md border-b border-slate-100 dark:border-white/10">
          <div>
            <h2
              id="record-detail-modal-title"
              className="text-lg font-display font-bold text-[#172033] dark:text-white"
            >
              {isOffice
                ? t.attendance.detailModal.officeTitle
                : t.attendance.detailModal.wfhTitle}
            </h2>
            <p className="mt-0.5 text-sm text-[#7B8498] dark:text-slate-400">
              {formatVietnamDateKeyFull(record.businessDate, locale)}
            </p>
            {(() => {
              const origin = getSessionOriginKinds(record);
              return (
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] font-medium text-[#5D6687] dark:text-slate-300">
                  <span>
                    {origin.isManualAddition
                      ? t.attendance.manual.originManual
                      : t.attendance.manual.originOriginal}
                  </span>
                  {origin.isCorrected && (
                    <span className="text-[#8B5CF6] dark:text-[#C5AEFF]">
                      · {t.attendance.manual.originCorrected}
                    </span>
                  )}
                </div>
              );
            })()}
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

        <div className="p-6 space-y-6">
          {/* Calculated Metrics Summary */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#172033] dark:text-white">
                {t.attendance.detailModal.metricsHeading}
              </h3>
              {isOffice && resolvedSchedule && (
                <span className="text-xs font-mono tabular-nums text-[#7B8498] dark:text-slate-400">
                  {t.attendance.detailModal.effectiveScheduleLabel}:{' '}
                  {resolvedSchedule.weekdayStart}–{resolvedSchedule.weekdayEnd} · T7{' '}
                  {resolvedSchedule.saturdayStart}–{resolvedSchedule.saturdayEnd} ·{' '}
                  {resolvedSchedule.breakStart}–{resolvedSchedule.breakEnd}
                </span>
              )}
            </div>

            {isOffice && officeCalc ? (
              <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm">
                <div className="rounded-xl bg-[#F6F7FC] dark:bg-white/5 p-3">
                  <dt className="text-xs text-[#7B8498] dark:text-slate-400">
                    {t.attendance.office.actualDuration}
                  </dt>
                  <dd className="mt-1 font-mono tabular-nums font-bold text-[#172033] dark:text-white">
                    {fmtDur(officeCalc.actualWorkedMinutes)}
                  </dd>
                </div>
                <div className="rounded-xl bg-[#F6F7FC] dark:bg-white/5 p-3">
                  <dt className="text-xs text-[#7B8498] dark:text-slate-400">
                    {t.attendance.office.standardDuration}
                  </dt>
                  <dd className="mt-1 font-mono tabular-nums font-bold text-[#172033] dark:text-white">
                    {fmtDur(officeCalc.standardCompletedMinutes)}
                  </dd>
                </div>
                <div className="rounded-xl bg-[#F6F7FC] dark:bg-white/5 p-3">
                  <dt className="text-xs text-[#7B8498] dark:text-slate-400">
                    {t.attendance.office.breakExcluded}
                  </dt>
                  <dd className="mt-1 font-mono tabular-nums font-bold text-[#172033] dark:text-white">
                    {fmtDur(officeCalc.breakExcludedMinutes)}
                  </dd>
                </div>
                <div className="rounded-xl bg-[#EEF1FF] dark:bg-[#4F6BFF]/15 p-3">
                  <dt className="text-xs text-[#4F6BFF] dark:text-[#9CB0FF]">
                    {t.attendance.detailModal.originalOtLabel}
                  </dt>
                  <dd className="mt-1 font-mono tabular-nums font-bold text-[#172033] dark:text-white">
                    {fmtDur(officeCalc.originalOtMinutes)}
                  </dd>
                </div>
                <div className="rounded-xl bg-[#F3EEFF] dark:bg-[#8B5CF6]/15 p-3">
                  <dt className="text-xs text-[#6E40E8] dark:text-[#C5AEFF]">
                    {t.attendance.detailModal.adjustedOtLabel}
                  </dt>
                  <dd className="mt-1 font-mono tabular-nums font-bold text-[#172033] dark:text-white">
                    {fmtDur(officeCalc.adjustedOtMinutes)}
                  </dd>
                </div>
                <div className="rounded-xl bg-[#FFF6E6] dark:bg-amber-500/15 p-3">
                  <dt className="text-xs text-amber-700 dark:text-amber-300">
                    {t.attendance.detailModal.remainingMissingLabel}
                  </dt>
                  <dd className="mt-1 font-mono tabular-nums font-bold text-[#172033] dark:text-white">
                    {fmtDur(officeCalc.remainingMissingMinutes)}
                    {officeCalc.manualAdjustedMinutes > 0
                      ? ` / ${fmtDur(officeCalc.missingStandardMinutes)}`
                      : ''}
                  </dd>
                </div>
              </dl>
            ) : wfhCalc ? (
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-xl bg-[#F6F7FC] dark:bg-white/5 p-3">
                  <dt className="text-xs text-[#7B8498] dark:text-slate-400">
                    {t.attendance.wfh.actualDuration}
                  </dt>
                  <dd className="mt-1 font-mono tabular-nums font-bold text-[#172033] dark:text-white">
                    {fmtDur(wfhCalc.actualWorkedMinutes)}
                  </dd>
                </div>
                <div className="rounded-xl bg-[#E8F8FE] dark:bg-[#38BDF8]/15 p-3">
                  <dt className="text-xs text-[#0284C7] dark:text-[#7DD3FC]">
                    {t.attendance.wfh.remoteOt}
                  </dt>
                  <dd className="mt-1 font-mono tabular-nums font-bold text-[#172033] dark:text-white">
                    {fmtDur(wfhCalc.remoteOtMinutes)}
                  </dd>
                </div>
              </dl>
            ) : null}
          </section>

          {/* Optional Manual OT Adjustment (Office only) */}
          {isOffice && officeCalc && officeCalc.isComplete && (
            <section className="pt-5 border-t border-slate-100 dark:border-white/10 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-[#172033] dark:text-white flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-[#8B5CF6]" />
                  <span>{t.attendance.detailModal.adjustmentHeading}</span>
                </h3>
                <p className="mt-1 text-xs text-[#7B8498] dark:text-slate-400 leading-relaxed">
                  {t.attendance.detailModal.adjustmentHint}
                </p>
              </div>

              {officeCalc.adjustmentNeedsReview && (
                <div
                  role="alert"
                  className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 p-3.5 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-100"
                >
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-semibold">
                      {t.attendance.detailModal.adjustmentReviewWarningTitle}
                    </div>
                    <p className="leading-relaxed">
                      {t.attendance.detailModal.adjustmentReviewWarningDesc
                        .replace('{adjusted}', fmtDur(officeCalc.manualAdjustedMinutes))
                        .replace('{ot}', fmtDur(officeCalc.originalOtMinutes))
                        .replace('{missing}', fmtDur(officeCalc.missingStandardMinutes))}
                    </p>
                  </div>
                </div>
              )}

              {recordAdjustments.length > 0 ? (
                <ul className="divide-y divide-slate-100 dark:divide-white/10 rounded-xl bg-[#F6F7FC] dark:bg-white/[0.03] px-4">
                  {recordAdjustments.map((adj) => (
                    <li
                      key={adj.id}
                      className="flex items-start justify-between gap-3 py-3 text-xs"
                    >
                      <div className="space-y-0.5">
                        <div className="font-mono tabular-nums font-semibold text-[#172033] dark:text-white">
                          -{fmtDur(adj.offsetMinutes)}{' '}
                          <span className="font-sans font-normal text-[#7B8498] dark:text-slate-400">
                            ({t.attendance.detailModal.originalOtLabel}:{' '}
                            {fmtDur(adj.originalOtSnapshotMinutes)})
                          </span>
                        </div>
                        {adj.reason ? (
                          <div className="text-[#5D6687] dark:text-slate-300">
                            {adj.reason}
                          </div>
                        ) : null}
                        <div className="text-[#7B8498] dark:text-slate-500">
                          {formatVietnamDateTime(adj.createdAt, locale)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRemoveAdj(adj.id)}
                        aria-label={t.common.remove}
                        className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[#7B8498] dark:text-slate-400">
                  {t.attendance.detailModal.adjustmentListEmpty}
                </p>
              )}

              {maxOffsetAvailable > 0 && (
                <form
                  onSubmit={(e) => void handleAddAdjustment(e)}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
                >
                  <div className="sm:col-span-3 space-y-1">
                    <label
                      htmlFor="adj-minutes"
                      className="block text-xs font-medium text-[#5D6687] dark:text-slate-300"
                    >
                      {t.attendance.detailModal.adjustmentMinutesLabel} (max {maxOffsetAvailable})
                    </label>
                    <input
                      id="adj-minutes"
                      type="number"
                      min={1}
                      max={maxOffsetAvailable}
                      value={adjMinutes}
                      onChange={(e) => setAdjMinutes(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-[#F6F7FC] dark:bg-white/5 border border-slate-200 dark:border-white/10 font-mono tabular-nums text-sm"
                    />
                  </div>
                  <div className="sm:col-span-6 space-y-1">
                    <label
                      htmlFor="adj-reason"
                      className="block text-xs font-medium text-[#5D6687] dark:text-slate-300"
                    >
                      {t.attendance.detailModal.adjustmentReasonLabel}
                    </label>
                    <input
                      id="adj-reason"
                      type="text"
                      value={adjReason}
                      onChange={(e) => setAdjReason(e.target.value)}
                      placeholder={t.attendance.detailModal.adjustmentReasonPlaceholder}
                      className="w-full px-3 py-2 rounded-xl bg-[#F6F7FC] dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <button
                      type="submit"
                      disabled={savingAdj}
                      className="w-full px-3 py-2.5 rounded-xl bg-[#8B5CF6] text-white text-xs font-semibold hover:opacity-95 disabled:opacity-60 transition-opacity whitespace-nowrap min-h-[40px]"
                    >
                      {t.attendance.detailModal.addAdjustmentBtn}
                    </button>
                  </div>
                </form>
              )}

              {adjError ? (
                <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
                  {adjError}
                </p>
              ) : null}
            </section>
          )}

          {/* Manual Timestamp Correction */}
          <section className="pt-5 border-t border-slate-100 dark:border-white/10 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-[#172033] dark:text-white">
                {t.attendance.detailModal.correctionHeading}
              </h3>
              <p className="mt-1 text-xs text-[#7B8498] dark:text-slate-400">
                {t.attendance.detailModal.correctionHint}
              </p>
            </div>

            <form
              onSubmit={(e) => void handleSaveCorrection(e)}
              className="space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="cor-in-date"
                    className="block text-xs font-medium text-[#5D6687] dark:text-slate-300"
                  >
                    {t.attendance.detailModal.checkInDateLabel}
                  </label>
                  <input
                    id="cor-in-date"
                    type="date"
                    value={inDate}
                    onChange={(e) => setInDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#F6F7FC] dark:bg-white/5 border border-slate-200 dark:border-white/10 font-mono tabular-nums text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="cor-in-time"
                    className="block text-xs font-medium text-[#5D6687] dark:text-slate-300"
                  >
                    {t.attendance.detailModal.checkInTimeLabel}
                  </label>
                  <input
                    id="cor-in-time"
                    type="time"
                    value={inTime}
                    onChange={(e) => setInTime(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#F6F7FC] dark:bg-white/5 border border-slate-200 dark:border-white/10 font-mono tabular-nums text-sm"
                  />
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-[#5D6687] dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={noCheckOut}
                  onChange={(e) => setNoCheckOut(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>{t.attendance.detailModal.stillWorkingOption}</span>
              </label>

              {!noCheckOut && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label
                      htmlFor="cor-out-date"
                      className="block text-xs font-medium text-[#5D6687] dark:text-slate-300"
                    >
                      {t.attendance.detailModal.checkOutDateLabel}
                    </label>
                    <input
                      id="cor-out-date"
                      type="date"
                      value={outDate}
                      onChange={(e) => setOutDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-[#F6F7FC] dark:bg-white/5 border border-slate-200 dark:border-white/10 font-mono tabular-nums text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="cor-out-time"
                      className="block text-xs font-medium text-[#5D6687] dark:text-slate-300"
                    >
                      {t.attendance.detailModal.checkOutTimeLabel}
                    </label>
                    <input
                      id="cor-out-time"
                      type="time"
                      value={outTime}
                      onChange={(e) => setOutTime(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-[#F6F7FC] dark:bg-white/5 border border-slate-200 dark:border-white/10 font-mono tabular-nums text-sm"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="cor-note"
                    className="block text-xs font-medium text-[#5D6687] dark:text-slate-300"
                  >
                    {t.common.optionalNoteLabel}
                  </label>
                  <input
                    id="cor-note"
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder={t.common.optionalNotePlaceholder}
                    className="w-full px-3 py-2 rounded-xl bg-[#F6F7FC] dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="cor-reason"
                    className="block text-xs font-medium text-[#5D6687] dark:text-slate-300"
                  >
                    {t.attendance.detailModal.correctionReasonLabel}
                  </label>
                  <input
                    id="cor-reason"
                    type="text"
                    value={correctionReason}
                    onChange={(e) => setCorrectionReason(e.target.value)}
                    placeholder={t.attendance.detailModal.correctionReasonPlaceholder}
                    className="w-full px-3 py-2 rounded-xl bg-[#F6F7FC] dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm"
                  />
                </div>
              </div>

              {correctionError ? (
                <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
                  {correctionError}
                </p>
              ) : null}

              <div className="flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl bg-[#F3F5FC] dark:bg-white/10 text-xs font-semibold text-[#5D6687] dark:text-slate-200 min-h-[40px]"
                >
                  {t.common.close}
                </button>
                <button
                  type="submit"
                  disabled={savingCorrection}
                  className="px-4 py-2 rounded-xl tf-gradient-bg text-white text-xs font-semibold shadow-sm hover:opacity-95 disabled:opacity-60 min-h-[40px]"
                >
                  {t.attendance.detailModal.saveCorrectionBtn}
                </button>
              </div>
            </form>
          </section>

          {/* Immutable Audit Trail */}
          <section className="pt-5 border-t border-slate-100 dark:border-white/10 space-y-3">
            <h3 className="text-sm font-semibold text-[#172033] dark:text-white flex items-center gap-2">
              <History className="w-4 h-4 text-[#4F6BFF]" />
              <span>{t.attendance.detailModal.auditHeading}</span>
            </h3>
            {record.correctionHistory.length === 0 ? (
              <p className="text-xs text-[#7B8498] dark:text-slate-400">
                {t.attendance.detailModal.auditEmpty}
              </p>
            ) : (
              <ul className="space-y-2.5">
                {[...record.correctionHistory].reverse().map((entry) => (
                  <li
                    key={entry.id}
                    className="rounded-xl bg-[#F6F7FC] dark:bg-white/[0.03] p-3 text-xs space-y-1"
                  >
                    <div className="text-[#7B8498] dark:text-slate-400 font-mono tabular-nums">
                      {formatVietnamDateTime(entry.correctedAt, locale)}
                    </div>
                    <div className="text-[#5D6687] dark:text-slate-300 font-mono tabular-nums">
                      <span className="font-sans font-semibold">
                        {t.attendance.detailModal.originalLabel}:
                      </span>{' '}
                      {formatVietnamDateTime(entry.originalCheckInAt, locale)} →{' '}
                      {entry.originalCheckOutAt
                        ? formatVietnamDateTime(entry.originalCheckOutAt, locale)
                        : '—'}
                    </div>
                    <div className="text-[#172033] dark:text-white font-mono tabular-nums">
                      <span className="font-sans font-semibold">
                        {t.attendance.detailModal.correctedLabel}:
                      </span>{' '}
                      {formatVietnamDateTime(entry.correctedCheckInAt, locale)} →{' '}
                      {entry.correctedCheckOutAt
                        ? formatVietnamDateTime(entry.correctedCheckOutAt, locale)
                        : '—'}
                    </div>
                    {entry.reason ? (
                      <div className="text-[#5D6687] dark:text-slate-300 italic">
                        {entry.reason}
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
