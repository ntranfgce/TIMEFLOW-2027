import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Clock,
  History,
  LogIn,
  LogOut,
  Plus,
} from 'lucide-react';
import type {
  AttendanceAdjustmentRecord,
  OfficeAttendanceRecord,
  OfficeScheduleVersion,
} from '../../db';
import { useI18n } from '../../i18n';
import type { ServiceResult } from '../../services/attendanceService';
import { calculateOfficeRecord } from '../../utils/attendanceCalc';
import {
  DEFAULT_HISTORY_FILTERS,
  extractAvailableMonths,
  filterDailyOfficeHistory,
  groupOfficeByDate,
  hasActiveHistoryFilters,
  type HistoryFilterCriteria,
} from '../../utils/dailyHistory';
import { resolveScheduleForDate } from '../../utils/scheduleResolver';
import {
  formatMinutesAsDuration,
  formatVietnamFullDate,
  formatVietnamShortDate,
  formatVietnamTimeHHmm,
  getVietnamDateKey,
} from '../../utils/vietnamTime';
import { DigitalClock } from '../common/DigitalClock';
import { AttendanceHistoryFilters } from './AttendanceHistoryFilters';

interface OfficeAttendanceTabProps {
  now: Date;
  officeSchedules: readonly OfficeScheduleVersion[];
  records: readonly OfficeAttendanceRecord[];
  adjustments: readonly AttendanceAdjustmentRecord[];
  onCheckIn: (note?: string) => Promise<ServiceResult<OfficeAttendanceRecord>>;
  onCheckOut: (
    recordId: string,
    note?: string,
  ) => Promise<ServiceResult<OfficeAttendanceRecord>>;
  onInspectRecord: (record: OfficeAttendanceRecord) => void;
  onInspectDate: (businessDate: string) => void;
  onOpenManualAdd: () => void;
  onToast: (message: string) => void;
}

export function OfficeAttendanceTab({
  now,
  officeSchedules,
  records,
  adjustments,
  onCheckIn,
  onCheckOut,
  onInspectRecord,
  onInspectDate,
  onOpenManualAdd,
  onToast,
}: OfficeAttendanceTabProps) {
  const { locale, t } = useI18n();
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [filters, setFilters] = useState<HistoryFilterCriteria>(
    DEFAULT_HISTORY_FILTERS,
  );

  const todayKey = getVietnamDateKey(now);
  const todaySchedule = resolveScheduleForDate(officeSchedules, todayKey);
  const activeSession = records.find((r) => r.checkOutAt === null) ?? null;
  const isStaleIncomplete =
    activeSession !== null && activeSession.businessDate !== todayKey;
  const todayRecords = records.filter((r) => r.businessDate === todayKey);
  const todayRecord = todayRecords[0] ?? null;
  const focusRecord = activeSession ?? todayRecord;

  const getRecordAdjustments = (recordId: string) =>
    adjustments.filter((a) => a.officeRecordId === recordId);

  const focusCalc = focusRecord
    ? calculateOfficeRecord(
        focusRecord,
        officeSchedules,
        getRecordAdjustments(focusRecord.id),
      )
    : null;

  const dailyGroups = useMemo(
    () => groupOfficeByDate(records, adjustments, officeSchedules, todayKey),
    [records, adjustments, officeSchedules, todayKey],
  );
  const todaySummary = useMemo(
    () => dailyGroups.find((g) => g.businessDate === todayKey) ?? null,
    [dailyGroups, todayKey],
  );
  const availableMonths = useMemo(
    () => extractAvailableMonths(records, []),
    [records],
  );
  const filteredGroups = useMemo(
    () => filterDailyOfficeHistory(dailyGroups, filters, locale),
    [dailyGroups, filters, locale],
  );
  const isFiltered = hasActiveHistoryFilters(filters);

  const fmtDur = (min: number) =>
    formatMinutesAsDuration(min, t.common.hoursShort, t.common.minutesShort);

  const statusText = !focusRecord
    ? t.common.status.notStarted
    : focusRecord.checkOutAt === null
      ? isStaleIncomplete
        ? t.common.status.incomplete
        : t.common.status.working
      : t.common.status.completed;

  const handleCheckIn = async () => {
    setSubmitting(true);
    const res = await onCheckIn(note);
    setSubmitting(false);
    if (!res.ok) {
      onToast(t.common.errors[res.error.code]);
      return;
    }
    setNote('');
    onToast(t.attendance.office.checkedInToast);
  };

  const handleCheckOut = async () => {
    if (!activeSession) {
      return;
    }
    setSubmitting(true);
    const res = await onCheckOut(activeSession.id, note || activeSession.note);
    setSubmitting(false);
    if (!res.ok) {
      onToast(t.common.errors[res.error.code]);
      return;
    }
    setNote('');
    onToast(t.attendance.office.checkedOutToast);
  };

  return (
    <div className="space-y-6">
      {isStaleIncomplete && activeSession && (
        <div
          role="alert"
          className="rounded-2xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 p-4 flex items-start gap-3"
        >
          <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="flex-1 text-sm text-amber-900 dark:text-amber-100">
            <p className="leading-relaxed">
              {t.attendance.office.incompleteNotice
                .replace('{date}', formatVietnamShortDate(activeSession.businessDate, locale))
                .replace('{time}', formatVietnamTimeHHmm(activeSession.checkInAt))}
            </p>
            <button
              type="button"
              onClick={() => onInspectRecord(activeSession)}
              className="mt-2 text-xs font-semibold text-amber-800 dark:text-amber-300 underline"
            >
              {t.common.inspect}
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <section className="xl:col-span-7 relative overflow-hidden rounded-3xl bg-white/95 dark:bg-[#141A2E]/95 p-6 sm:p-8 shadow-[0_18px_42px_-16px_rgba(79,107,255,0.18),0_4px_16px_-6px_rgba(19,24,48,0.06)] border border-white/80 dark:border-white/5 flex flex-col justify-between gap-7">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-20 -right-20 w-64 h-64 rounded-full bg-gradient-to-br from-[#4F6BFF]/16 to-[#8B5CF6]/18 blur-3xl"
          />

          <div className="relative space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#4F6BFF] dark:text-[#8195FF]">
                <Building2 className="w-4 h-4" />
                <span>{t.attendance.office.heading}</span>
              </div>
              <span className="text-xs font-medium text-[#7B8498] dark:text-slate-400">
                {t.attendance.office.statusLabel}:{' '}
                <strong className="font-semibold text-[#172033] dark:text-white">
                  {statusText}
                </strong>
              </span>
            </div>

            <p className="text-sm font-medium text-[#4F6BFF] dark:text-[#9CB0FF]">
              {formatVietnamFullDate(now, locale)}
            </p>

            <DigitalClock now={now} size="lg" />

            <div className="text-xs text-[#7B8498] dark:text-slate-400 space-y-1 leading-relaxed">
              <p>
                {t.attendance.detailModal.effectiveScheduleLabel}:{' '}
                <span className="font-mono tabular-nums font-medium text-[#172033] dark:text-slate-200">
                  {todaySchedule.weekdayStart}–{todaySchedule.weekdayEnd}
                </span>{' '}
                · T7:{' '}
                <span className="font-mono tabular-nums font-medium text-[#172033] dark:text-slate-200">
                  {todaySchedule.saturdayStart}–{todaySchedule.saturdayEnd}
                </span>{' '}
                · {t.attendance.office.breakExcluded}:{' '}
                <span className="font-mono tabular-nums">
                  {todaySchedule.breakStart}–{todaySchedule.breakEnd}
                </span>
              </p>
              <p>
                {t.attendance.office.breakNote
                  .replace('{start}', todaySchedule.breakStart)
                  .replace('{end}', todaySchedule.breakEnd)}
              </p>
            </div>
          </div>

          <div className="relative space-y-4">
            <div>
              <label
                htmlFor="office-session-note"
                className="block text-xs font-medium text-[#5D6687] dark:text-slate-300 mb-1.5"
              >
                {t.common.optionalNoteLabel}
              </label>
              <input
                id="office-session-note"
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t.common.optionalNotePlaceholder}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#F6F7FC] dark:bg-white/5 border border-slate-200/80 dark:border-white/10 text-sm text-[#172033] dark:text-white placeholder:text-[#8E96B3]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <button
                type="button"
                disabled={submitting || activeSession !== null}
                onClick={() => void handleCheckIn()}
                className="inline-flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-2xl tf-gradient-bg text-white text-sm font-semibold shadow-[0_12px_26px_-8px_rgba(98,97,249,0.52)] hover:opacity-95 disabled:opacity-45 disabled:cursor-not-allowed transition-all min-h-[52px]"
              >
                <LogIn className="w-4 h-4 shrink-0" strokeWidth={2.2} />
                <span>{t.attendance.office.checkInBtn}</span>
              </button>
              <button
                type="button"
                disabled={submitting || activeSession === null}
                onClick={() => void handleCheckOut()}
                className="inline-flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-2xl bg-[#172033] dark:bg-white text-white dark:text-[#172033] text-sm font-semibold hover:opacity-95 disabled:opacity-40 disabled:cursor-not-allowed transition-all min-h-[52px]"
              >
                <LogOut className="w-4 h-4 shrink-0" strokeWidth={2.1} />
                <span>{t.attendance.office.checkOutBtn}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="space-y-0.5">
                {activeSession && !isStaleIncomplete && (
                  <p className="text-xs font-medium text-[#4F6BFF] dark:text-[#9CB0FF]">
                    {t.attendance.office.activeNotice
                      .replace('{time}', formatVietnamTimeHHmm(activeSession.checkInAt))
                      .replace(
                        '{date}',
                        formatVietnamShortDate(activeSession.businessDate, locale),
                      )}
                  </p>
                )}
                {!activeSession && todayRecords.some((r) => r.checkOutAt !== null) && (
                  <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    {todayRecords.length > 1
                      ? t.attendance.manual.todayMultipleNotice.replace(
                          '{count}',
                          String(todayRecords.length),
                        )
                      : t.attendance.office.completedNotice}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onOpenManualAdd}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F3F5FC] dark:bg-white/10 text-xs font-semibold text-[#4F6BFF] dark:text-[#9CB0FF] hover:bg-[#E7EBF8] dark:hover:bg-white/15 transition-colors whitespace-nowrap min-h-[38px]"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>{t.attendance.manual.openBtn}</span>
              </button>
            </div>
          </div>
        </section>

        <section className="xl:col-span-5 rounded-2xl bg-white/95 dark:bg-[#141A2E]/95 p-6 shadow-[0_8px_28px_-12px_rgba(79,107,255,0.12),0_2px_10px_-4px_rgba(19,24,48,0.05)] border border-white/80 dark:border-white/5 flex flex-col justify-between">
          <div>
            <h2 className="text-lg font-semibold text-[#172033] dark:text-white flex items-center gap-2">
              <Clock className="w-5 h-5 text-[#4F6BFF]" strokeWidth={2} />
              <span>{t.attendance.office.summaryTitle}</span>
            </h2>
          </div>

          <dl className="mt-4 divide-y divide-slate-100 dark:divide-white/10 text-sm">
            {todaySummary && todaySummary.sessionCount > 1 && (
              <div className="flex items-center justify-between py-2.5 gap-3">
                <dt className="text-[#7B8498] dark:text-slate-400">
                  {t.attendance.wfh.todaySessionCount}
                </dt>
                <dd className="font-mono tabular-nums font-semibold text-[#4F6BFF] dark:text-[#9CB0FF]">
                  {todaySummary.sessionCount}
                </dd>
              </div>
            )}
            <div className="flex items-center justify-between py-2.5 gap-3">
              <dt className="text-[#7B8498] dark:text-slate-400">
                {t.attendance.office.checkInTime}
              </dt>
              <dd className="font-mono tabular-nums font-semibold text-[#172033] dark:text-white">
                {focusRecord ? formatVietnamTimeHHmm(focusRecord.checkInAt) : '--:--'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5 gap-3">
              <dt className="text-[#7B8498] dark:text-slate-400">
                {t.attendance.office.checkOutTime}
              </dt>
              <dd className="font-mono tabular-nums font-semibold text-[#172033] dark:text-white">
                {focusRecord?.checkOutAt
                  ? formatVietnamTimeHHmm(focusRecord.checkOutAt)
                  : '--:--'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5 gap-3">
              <dt className="text-[#7B8498] dark:text-slate-400">
                {t.attendance.office.standardDuration}
              </dt>
              <dd className="font-mono tabular-nums font-semibold text-[#172033] dark:text-white">
                {todaySummary && todaySummary.sessionCount > 1
                  ? fmtDur(todaySummary.standardCompletedMinutes)
                  : focusCalc
                    ? fmtDur(focusCalc.standardCompletedMinutes)
                    : fmtDur(0)}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5 gap-3">
              <dt className="text-[#7B8498] dark:text-slate-400">
                {t.attendance.office.actualDuration}
              </dt>
              <dd className="font-mono tabular-nums font-semibold text-[#172033] dark:text-white">
                {todaySummary && todaySummary.sessionCount > 1
                  ? fmtDur(todaySummary.actualWorkedMinutes)
                  : focusCalc
                    ? fmtDur(focusCalc.actualWorkedMinutes)
                    : fmtDur(0)}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5 gap-3">
              <dt className="text-[#7B8498] dark:text-slate-400">
                {t.attendance.office.breakExcluded}
              </dt>
              <dd className="font-mono tabular-nums font-medium text-[#7B8498] dark:text-slate-300">
                {todaySummary && todaySummary.sessionCount > 1
                  ? fmtDur(todaySummary.breakExcludedMinutes)
                  : focusCalc
                    ? fmtDur(focusCalc.breakExcludedMinutes)
                    : fmtDur(0)}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5 gap-3">
              <dt className="text-[#7B8498] dark:text-slate-400">
                {t.attendance.office.otBefore} / {t.attendance.office.otAfter}
              </dt>
              <dd className="font-mono tabular-nums font-medium text-[#4F6BFF] dark:text-[#9CB0FF]">
                {todaySummary && todaySummary.sessionCount > 1
                  ? `${fmtDur(todaySummary.otBeforeMinutes)} / ${fmtDur(todaySummary.otAfterMinutes)}`
                  : focusCalc
                    ? `${fmtDur(focusCalc.otBeforeMinutes)} / ${fmtDur(focusCalc.otAfterMinutes)}`
                    : `${fmtDur(0)} / ${fmtDur(0)}`}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5 gap-3">
              <dt className="text-[#4F6BFF] dark:text-[#9CB0FF] font-medium">
                {t.attendance.office.totalOt}
              </dt>
              <dd className="font-mono tabular-nums font-bold text-[#4F6BFF] dark:text-[#9CB0FF]">
                {todaySummary && todaySummary.sessionCount > 1
                  ? fmtDur(todaySummary.originalOtMinutes)
                  : focusCalc
                    ? fmtDur(focusCalc.originalOtMinutes)
                    : fmtDur(0)}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5 gap-3">
              <dt className="text-amber-700 dark:text-amber-400 font-medium">
                {t.attendance.office.missingStandard}
              </dt>
              <dd className="font-mono tabular-nums font-bold text-amber-700 dark:text-amber-400">
                {todaySummary && todaySummary.sessionCount > 1
                  ? fmtDur(todaySummary.remainingMissingMinutes)
                  : focusCalc
                    ? fmtDur(focusCalc.remainingMissingMinutes)
                    : fmtDur(0)}
              </dd>
            </div>
          </dl>

          {focusRecord && (
            <button
              type="button"
              onClick={() => onInspectRecord(focusRecord)}
              className="mt-4 text-xs font-semibold text-[#4F6BFF] dark:text-[#9CB0FF] hover:underline self-start"
            >
              {t.common.inspect} →
            </button>
          )}
        </section>
      </div>

      {/* Separate Office History */}
      <section className="rounded-2xl bg-white/95 dark:bg-[#141A2E]/95 p-6 shadow-[0_8px_28px_-12px_rgba(79,107,255,0.12),0_2px_10px_-4px_rgba(19,24,48,0.05)] border border-white/80 dark:border-white/5">
        <div className="mb-5">
          <h2 className="text-lg font-semibold text-[#172033] dark:text-white flex items-center gap-2">
            <History className="w-5 h-5 text-[#4F6BFF]" strokeWidth={2} />
            <span>{t.attendance.office.historyTitle}</span>
          </h2>
          <p className="mt-1 text-sm text-[#7B8498] dark:text-slate-400">
            {t.attendance.office.historySubtitle}
          </p>
        </div>

        <AttendanceHistoryFilters
          filters={filters}
          availableMonths={availableMonths}
          resultCount={filteredGroups.length}
          onChange={setFilters}
        />

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[700px]">
            <thead>
              <tr className="border-b border-slate-200/80 dark:border-white/10 text-xs font-semibold text-[#7B8498] dark:text-slate-400">
                <th className="py-3 pr-3">{t.attendance.office.columns.date}</th>
                <th className="py-3 px-3">{t.attendance.office.columns.checkIn}</th>
                <th className="py-3 px-3">{t.attendance.office.columns.checkOut}</th>
                <th className="py-3 px-3">{t.attendance.office.columns.actual}</th>
                <th className="py-3 px-3">{t.attendance.office.columns.ot}</th>
                <th className="py-3 px-3">{t.attendance.office.columns.missing}</th>
                <th className="py-3 px-3">{t.attendance.office.columns.status}</th>
                <th className="py-3 pl-3 text-right">
                  {t.attendance.office.columns.action}
                </th>
              </tr>
            </thead>
            {filteredGroups.length > 0 && (
              <tbody className="divide-y divide-slate-100 dark:divide-white/5 text-sm">
                {filteredGroups.map((day) => {
                  const rowStatus =
                    day.status === 'incomplete'
                      ? t.common.status.incomplete
                      : day.status === 'working'
                        ? t.common.status.working
                        : t.common.status.completed;
                  return (
                    <tr
                      key={day.businessDate}
                      className="hover:bg-[#F6F7FC]/70 dark:hover:bg-white/[0.02] transition-colors"
                    >
                      <td className="py-3 pr-3 font-mono tabular-nums font-medium text-[#172033] dark:text-white whitespace-nowrap">
                        <div>{formatVietnamShortDate(day.businessDate, locale)}</div>
                        {day.sessionCount > 1 && (
                          <span className="font-sans text-[11px] font-medium text-[#4F6BFF] dark:text-[#9CB0FF]">
                            {t.attendance.daily.sessionCountBadge.replace(
                              '{count}',
                              String(day.sessionCount),
                            )}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-[#172033] dark:text-slate-200">
                        {day.earliestCheckInAt
                          ? formatVietnamTimeHHmm(day.earliestCheckInAt)
                          : '--:--'}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-[#172033] dark:text-slate-200">
                        {day.hasIncomplete || day.hasWorking
                          ? day.latestCheckOutAt
                            ? `${formatVietnamTimeHHmm(day.latestCheckOutAt)}*`
                            : '—'
                          : day.latestCheckOutAt
                            ? formatVietnamTimeHHmm(day.latestCheckOutAt)
                            : '—'}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums font-medium text-[#172033] dark:text-white whitespace-nowrap">
                        {day.completedSessionCount > 0
                          ? fmtDur(day.actualWorkedMinutes)
                          : day.hasIncomplete
                            ? t.common.status.incomplete
                            : '—'}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums font-semibold text-[#4F6BFF] dark:text-[#9CB0FF] whitespace-nowrap">
                        {day.completedSessionCount > 0
                          ? fmtDur(day.originalOtMinutes)
                          : '—'}
                        {day.manualAdjustedMinutes > 0 && (
                          <span className="block text-[11px] font-normal text-[#8B5CF6] dark:text-[#C5AEFF]">
                            → {fmtDur(day.adjustedOtMinutes)}
                            {day.adjustmentNeedsReview ? ' ⚠' : ''}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-amber-700 dark:text-amber-400 whitespace-nowrap">
                        {day.completedSessionCount > 0 && day.missingStandardMinutes > 0
                          ? fmtDur(day.remainingMissingMinutes)
                          : '—'}
                      </td>
                      <td className="py-3 px-3 text-xs font-medium whitespace-nowrap">
                        <span
                          className={
                            day.status === 'incomplete'
                              ? 'text-amber-700 dark:text-amber-400'
                              : day.status === 'working'
                                ? 'text-[#4F6BFF] dark:text-[#9CB0FF]'
                                : 'text-emerald-700 dark:text-emerald-400'
                          }
                        >
                          {rowStatus}
                        </span>
                        {day.needsReview && !day.hasIncomplete && (
                          <span className="text-amber-700 dark:text-amber-400">
                            {' '}· ⚠ {t.attendance.daily.reviewBadge}
                          </span>
                        )}
                        {day.hasLateCheckIn && (
                          <span className="text-[#7B8498] dark:text-slate-400">
                            {' '}· {t.attendance.office.lateBadge}
                          </span>
                        )}
                        {day.hasEarlyCheckOut && (
                          <span className="text-[#7B8498] dark:text-slate-400">
                            {' '}· {t.attendance.office.earlyOutBadge}
                          </span>
                        )}
                      </td>
                      <td className="py-3 pl-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onInspectDate(day.businessDate)}
                          className="text-xs font-semibold text-[#4F6BFF] dark:text-[#9CB0FF] hover:underline"
                        >
                          {t.common.inspect}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            )}
          </table>
        </div>

        {dailyGroups.length === 0 ? (
          <div className="py-10 px-4 text-center">
            <div className="text-sm font-semibold text-[#172033] dark:text-white">
              {t.attendance.office.emptyTitle}
            </div>
            <p className="mt-1.5 text-xs sm:text-sm text-[#7B8498] dark:text-slate-400 max-w-sm mx-auto">
              {t.attendance.office.emptyDesc}
            </p>
          </div>
        ) : filteredGroups.length === 0 && isFiltered ? (
          <div className="py-10 px-4 text-center space-y-2.5">
            <div className="text-sm font-semibold text-[#172033] dark:text-white">
              {t.attendance.filters.noMatchesTitle}
            </div>
            <p className="text-xs sm:text-sm text-[#7B8498] dark:text-slate-400 max-w-sm mx-auto">
              {t.attendance.filters.noMatchesDesc}
            </p>
            <button
              type="button"
              onClick={() => setFilters({ ...DEFAULT_HISTORY_FILTERS })}
              className="mt-1 px-3.5 py-2 rounded-xl bg-[#EEF1FF] dark:bg-[#4F6BFF]/20 text-xs font-semibold text-[#4F6BFF] dark:text-[#9CB0FF]"
            >
              {t.attendance.filters.clearBtn}
            </button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
