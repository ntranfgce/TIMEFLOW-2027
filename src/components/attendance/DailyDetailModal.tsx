import {
  AlertTriangle,
  Building2,
  History,
  Laptop,
  PencilLine,
  Plus,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  OfficeAttendanceRecord,
  OfficeScheduleVersion,
  WfhAttendanceRecord,
} from '../../db';
import { useI18n } from '../../i18n';
import type { SessionOverlapWarning } from '../../utils/attendanceCalc';
import {
  buildDayChangeTimeline,
  type DailyOfficeSummary,
  type DailyWfhSummary,
} from '../../utils/dailyHistory';
import { resolveScheduleForDate } from '../../utils/scheduleResolver';
import { getSessionOriginKinds } from '../../utils/sessionValidation';
import {
  formatMinutesAsDuration,
  formatVietnamDateKeyFull,
  formatVietnamDateTime,
  formatVietnamTimeHHmm,
} from '../../utils/vietnamTime';
import { ChangeHistoryList } from './ChangeHistoryList';

interface DailyDetailModalProps {
  mode: 'office' | 'wfh';
  businessDate: string;
  officeSummary: DailyOfficeSummary | null;
  wfhSummary: DailyWfhSummary | null;
  officeSchedules: readonly OfficeScheduleVersion[];
  overlapWarnings: readonly SessionOverlapWarning[];
  onClose: () => void;
  onEditSession: (record: OfficeAttendanceRecord | WfhAttendanceRecord) => void;
  onAddSession?: (businessDate: string, mode: 'office' | 'wfh') => void;
}

export function DailyDetailModal({
  mode,
  businessDate,
  officeSummary,
  wfhSummary,
  officeSchedules,
  overlapWarnings,
  onClose,
  onEditSession,
  onAddSession,
}: DailyDetailModalProps) {
  const { locale, t } = useI18n();
  const isOffice = mode === 'office';
  const fmt = (min: number) =>
    formatMinutesAsDuration(min, t.common.hoursShort, t.common.minutesShort);

  const schedule = isOffice
    ? resolveScheduleForDate(officeSchedules, businessDate)
    : null;

  const summary = isOffice ? officeSummary : wfhSummary;
  const sessionCount = summary?.sessionCount ?? 0;

  const timeline = buildDayChangeTimeline(
    isOffice ? (officeSummary?.sessions ?? []) : [],
    !isOffice ? (wfhSummary?.sessions ?? []) : [],
  );

  const statusText = !summary
    ? t.common.status.notStarted
    : summary.status === 'incomplete'
      ? t.common.status.incomplete
      : summary.status === 'working'
        ? t.common.status.working
        : t.common.status.completed;

  const statusClass = !summary
    ? 'text-[#7B8498] dark:text-slate-400'
    : summary.status === 'incomplete'
      ? 'text-amber-700 dark:text-amber-400'
      : summary.status === 'working'
        ? isOffice
          ? 'text-[#4F6BFF] dark:text-[#9CB0FF]'
          : 'text-[#0284C7] dark:text-[#7DD3FC]'
        : 'text-emerald-700 dark:text-emerald-400';

  const hasWarnings = Boolean(
    summary?.hasIncomplete ||
      summary?.hasInvalidRange ||
      (isOffice && officeSummary?.adjustmentNeedsReview) ||
      overlapWarnings.length > 0,
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="daily-detail-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B0E1A]/55 backdrop-blur-sm"
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl bg-white dark:bg-[#141A2E] text-[#172033] dark:text-slate-100 shadow-2xl border border-slate-200/70 dark:border-white/10">
        {/* Sticky Header */}
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 px-6 py-5 bg-white/95 dark:bg-[#141A2E]/95 backdrop-blur-md border-b border-slate-100 dark:border-white/10">
          <div>
            <h2
              id="daily-detail-modal-title"
              className="text-lg font-display font-bold text-[#172033] dark:text-white flex items-center gap-2"
            >
              {isOffice ? (
                <Building2 className="w-5 h-5 text-[#4F6BFF] shrink-0" />
              ) : (
                <Laptop className="w-5 h-5 text-[#0284C7] shrink-0" />
              )}
              <span>
                {isOffice ? t.attendance.daily.officeTitle : t.attendance.daily.wfhTitle}
              </span>
            </h2>
            <p className="mt-0.5 text-sm text-[#7B8498] dark:text-slate-400">
              {formatVietnamDateKeyFull(businessDate, locale)}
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

        <div className="p-6 space-y-6">
          {/* A. Daily Summary */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#172033] dark:text-white">
                {t.attendance.daily.summaryHeading}
              </h3>
              {isOffice && schedule && (
                <span className="text-xs font-mono tabular-nums text-[#7B8498] dark:text-slate-400">
                  {t.attendance.detailModal.effectiveScheduleLabel}:{' '}
                  {schedule.weekdayStart}–{schedule.weekdayEnd} · {schedule.breakStart}–
                  {schedule.breakEnd}
                </span>
              )}
            </div>

            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
              <div className="rounded-xl bg-[#F6F7FC] dark:bg-white/5 p-3">
                <dt className="text-xs text-[#7B8498] dark:text-slate-400">
                  {isOffice
                    ? t.attendance.office.columns.status
                    : t.attendance.wfh.columns.status}
                </dt>
                <dd className={`mt-1 text-xs font-semibold ${statusClass}`}>
                  {statusText}
                </dd>
              </div>
              <div className="rounded-xl bg-[#F6F7FC] dark:bg-white/5 p-3">
                <dt className="text-xs text-[#7B8498] dark:text-slate-400">
                  {t.attendance.office.actualDuration}
                </dt>
                <dd className="mt-1 font-mono tabular-nums font-bold text-[#172033] dark:text-white">
                  {summary && summary.completedSessionCount > 0
                    ? fmt(summary.actualWorkedMinutes)
                    : '—'}
                </dd>
              </div>
              <div
                className={`rounded-xl p-3 ${
                  isOffice
                    ? 'bg-[#EEF1FF] dark:bg-[#4F6BFF]/15'
                    : 'bg-[#E8F8FE] dark:bg-[#38BDF8]/15'
                }`}
              >
                <dt
                  className={`text-xs ${
                    isOffice
                      ? 'text-[#4F6BFF] dark:text-[#9CB0FF]'
                      : 'text-[#0284C7] dark:text-[#7DD3FC]'
                  }`}
                >
                  {isOffice
                    ? t.attendance.detailModal.originalOtLabel
                    : t.attendance.wfh.columns.remoteOt}
                </dt>
                <dd className="mt-1 font-mono tabular-nums font-bold text-[#172033] dark:text-white">
                  {isOffice && officeSummary
                    ? officeSummary.completedSessionCount > 0
                      ? fmt(officeSummary.originalOtMinutes)
                      : '—'
                    : !isOffice && wfhSummary
                      ? wfhSummary.completedSessionCount > 0
                        ? fmt(wfhSummary.remoteOtMinutes)
                        : '—'
                      : '—'}
                </dd>
              </div>
              <div className="rounded-xl bg-[#F6F7FC] dark:bg-white/5 p-3">
                <dt className="text-xs text-[#7B8498] dark:text-slate-400">
                  {t.attendance.daily.sessionsHeading}
                </dt>
                <dd className="mt-1 font-mono tabular-nums font-bold text-[#172033] dark:text-white">
                  {sessionCount}
                </dd>
              </div>
            </dl>

            {/* Warnings requiring attention */}
            {hasWarnings && (
              <div
                role="alert"
                className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 p-3.5 text-xs text-amber-900 dark:text-amber-100 space-y-1.5"
              >
                {summary?.hasIncomplete && (
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <span>{t.attendance.daily.incompleteWarning}</span>
                  </div>
                )}
                {summary?.hasInvalidRange && (
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                    <span>{t.attendance.daily.invalidRangeWarning}</span>
                  </div>
                )}
                {isOffice && officeSummary?.adjustmentNeedsReview && (
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      {t.attendance.detailModal.adjustmentReviewWarningDesc
                        .replace('{adjusted}', fmt(officeSummary.manualAdjustedMinutes))
                        .replace('{ot}', fmt(officeSummary.originalOtMinutes))
                        .replace('{missing}', fmt(officeSummary.missingStandardMinutes))}
                    </span>
                  </div>
                )}
                {overlapWarnings.map((w) => (
                  <div
                    key={`${w.officeRecordId}-${w.wfhRecordId}`}
                    className="flex items-start gap-2"
                  >
                    <AlertTriangle className="w-4 h-4 text-[#0284C7] dark:text-[#7DD3FC] shrink-0 mt-0.5" />
                    <span>
                      {t.attendance.daily.overlapBadge.replace(
                        '{minutes}',
                        String(w.overlapMinutes),
                      )}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* B. Individual Attendance Sessions */}
          <section className="pt-5 border-t border-slate-100 dark:border-white/10 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#172033] dark:text-white">
                {t.attendance.daily.sessionsHeading} ({sessionCount})
              </h3>
              {onAddSession && (
                <button
                  type="button"
                  onClick={() => onAddSession(businessDate, mode)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F3F5FC] dark:bg-white/10 text-xs font-semibold text-[#4F6BFF] dark:text-[#9CB0FF] hover:bg-[#E7EBF8] dark:hover:bg-white/15 transition-colors whitespace-nowrap min-h-[34px]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t.attendance.manual.addForDateBtn}</span>
                </button>
              )}
            </div>

            {isOffice && officeSummary ? (
              <ul className="space-y-2.5">
                {officeSummary.sessions.map(({ record, calc }) => {
                  const isInc = record.checkOutAt === null;
                  return (
                    <li
                      key={record.id}
                      className="rounded-xl bg-[#F6F7FC] dark:bg-white/[0.03] border border-slate-100 dark:border-white/10 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1 text-xs min-w-0">
                        <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums font-semibold text-[#172033] dark:text-white">
                          <span className="font-sans text-[#4F6BFF] dark:text-[#9CB0FF]">
                            {t.attendance.daily.officeTypeTag}
                          </span>
                          <span>
                            {formatVietnamTimeHHmm(record.checkInAt)} →{' '}
                            {record.checkOutAt
                              ? formatVietnamTimeHHmm(record.checkOutAt)
                              : t.common.status.incomplete}
                          </span>
                          {(() => {
                            const origin = getSessionOriginKinds(record);
                            return (
                              <>
                                {origin.isManualAddition && (
                                  <span className="font-sans font-medium text-[#8B5CF6] dark:text-[#C5AEFF]">
                                    · {t.attendance.manual.originManual}
                                  </span>
                                )}
                                {origin.isCorrected && (
                                  <span className="font-sans font-medium text-amber-700 dark:text-amber-300">
                                    · {t.attendance.manual.originCorrected}
                                  </span>
                                )}
                              </>
                            );
                          })()}
                          {calc.adjustmentNeedsReview && (
                            <span className="font-sans font-medium text-amber-700 dark:text-amber-400">
                              · {t.attendance.daily.reviewBadge}
                            </span>
                          )}
                        </div>
                        <div className="font-mono tabular-nums text-[#5D6687] dark:text-slate-300">
                          {calc.isComplete
                            ? `${t.attendance.office.actualDuration}: ${fmt(calc.actualWorkedMinutes)} · ${t.attendance.detailModal.originalOtLabel}: ${fmt(calc.originalOtMinutes)}${
                                calc.missingStandardMinutes > 0
                                  ? ` · ${t.attendance.office.missingStandard}: ${fmt(calc.remainingMissingMinutes)}`
                                  : ''
                              }`
                            : isInc
                              ? t.common.status.incomplete
                              : t.attendance.daily.invalidRangeWarning}
                        </div>
                        {record.note && (
                          <div className="text-[#7B8498] dark:text-slate-400 italic">
                            “{record.note}”
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => onEditSession(record)}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-white/10 border border-slate-200/80 dark:border-white/10 text-xs font-semibold text-[#4F6BFF] dark:text-[#9CB0FF] hover:bg-[#EEF1FF] dark:hover:bg-white/15 transition-colors whitespace-nowrap shrink-0 min-h-[36px]"
                      >
                        <PencilLine className="w-3.5 h-3.5" />
                        <span>{t.attendance.daily.editSessionBtn}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : !isOffice && wfhSummary ? (
              <ul className="space-y-2.5">
                {wfhSummary.sessions.map(({ record, calc }) => {
                  const isInc = record.checkOutAt === null;
                  const isWorking = isInc && !wfhSummary.hasIncomplete;
                  return (
                    <li
                      key={record.id}
                      className="rounded-xl bg-[#F6F7FC] dark:bg-white/[0.03] border border-slate-100 dark:border-white/10 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1 text-xs min-w-0">
                        <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums font-semibold text-[#172033] dark:text-white">
                          <span className="font-sans text-[#0284C7] dark:text-[#7DD3FC]">
                            {t.attendance.daily.wfhTypeTag}
                          </span>
                          <span>
                            {formatVietnamTimeHHmm(record.checkInAt)} →{' '}
                            {record.checkOutAt
                              ? formatVietnamTimeHHmm(record.checkOutAt)
                              : isWorking
                                ? t.common.status.working
                                : t.common.status.incomplete}
                          </span>
                          {(() => {
                            const origin = getSessionOriginKinds(record);
                            return (
                              <>
                                {origin.isManualAddition && (
                                  <span className="font-sans font-medium text-[#8B5CF6] dark:text-[#C5AEFF]">
                                    · {t.attendance.manual.originManual}
                                  </span>
                                )}
                                {origin.isCorrected && (
                                  <span className="font-sans font-medium text-amber-700 dark:text-amber-300">
                                    · {t.attendance.manual.originCorrected}
                                  </span>
                                )}
                              </>
                            );
                          })()}
                        </div>
                        <div className="font-mono tabular-nums text-[#5D6687] dark:text-slate-300">
                          {calc.isComplete
                            ? `${t.attendance.wfh.columns.actual}: ${fmt(calc.actualWorkedMinutes)} · ${t.attendance.wfh.columns.remoteOt}: ${fmt(calc.remoteOtMinutes)}`
                            : isWorking
                              ? t.common.status.working
                              : isInc
                                ? t.common.status.incomplete
                                : t.attendance.daily.invalidRangeWarning}
                        </div>
                        {record.note && (
                          <div className="text-[#7B8498] dark:text-slate-400 italic">
                            “{record.note}”
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => onEditSession(record)}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-white/10 border border-slate-200/80 dark:border-white/10 text-xs font-semibold text-[#0284C7] dark:text-[#7DD3FC] hover:bg-[#E8F8FE] dark:hover:bg-white/15 transition-colors whitespace-nowrap shrink-0 min-h-[36px]"
                      >
                        <PencilLine className="w-3.5 h-3.5" />
                        <span>{t.attendance.daily.editSessionBtn}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-xs text-[#7B8498] dark:text-slate-400">
                {t.calendar.noRecord}
              </p>
            )}
          </section>

          {/* C. Manual OT Adjustments (Office only, read-only summary preserving review warnings) */}
          {isOffice && officeSummary && officeSummary.adjustments.length > 0 && (
            <section className="pt-5 border-t border-slate-100 dark:border-white/10 space-y-3">
              <h3 className="text-sm font-semibold text-[#172033] dark:text-white flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-[#8B5CF6]" />
                <span>{t.attendance.daily.adjustmentsHeading}</span>
              </h3>
              <ul className="divide-y divide-slate-100 dark:divide-white/10 rounded-xl bg-[#F6F7FC] dark:bg-white/[0.03] px-4">
                {officeSummary.adjustments.map((adj) => {
                  const sessionMatch = officeSummary.sessions.find(
                    (s) => s.record.id === adj.officeRecordId,
                  );
                  const needsReview = Boolean(
                    sessionMatch?.calc.adjustmentNeedsReview,
                  );
                  return (
                    <li
                      key={adj.id}
                      className="py-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="space-y-0.5">
                        <div className="font-mono tabular-nums font-semibold text-[#172033] dark:text-white flex flex-wrap items-center gap-2">
                          <span className="text-[#6E40E8] dark:text-[#C5AEFF]">
                            -{fmt(adj.offsetMinutes)}
                          </span>
                          <span className="font-sans font-normal text-[#7B8498] dark:text-slate-400">
                            ({t.attendance.daily.snapshotLabel}:{' '}
                            {fmt(adj.originalOtSnapshotMinutes)})
                          </span>
                        </div>
                        {adj.reason && (
                          <div className="text-[#5D6687] dark:text-slate-300">
                            {adj.reason}
                          </div>
                        )}
                        <div className="font-mono text-[11px] text-[#7B8498] dark:text-slate-500">
                          {formatVietnamDateTime(adj.createdAt, locale)}
                        </div>
                      </div>
                      <span
                        className={`text-xs font-semibold whitespace-nowrap ${
                          needsReview
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {needsReview
                          ? t.attendance.daily.reviewStatusNeeded
                          : t.attendance.daily.reviewStatusOk}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* D. Authentic Edit & Adjustment History */}
          <section className="pt-5 border-t border-slate-100 dark:border-white/10 space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-[#172033] dark:text-white flex items-center gap-2">
                <History className="w-4 h-4 text-[#4F6BFF]" />
                <span>{t.attendance.daily.historyHeading}</span>
              </h3>
              <p className="mt-0.5 text-xs text-[#7B8498] dark:text-slate-400">
                {t.attendance.daily.historySubtitle}
              </p>
            </div>
            <ChangeHistoryList entries={timeline} />
          </section>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-[#F3F5FC] dark:bg-white/10 text-xs font-semibold text-[#5D6687] dark:text-slate-200 hover:bg-[#E7EBF8] dark:hover:bg-white/15 min-h-[40px]"
            >
              {t.common.close}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
