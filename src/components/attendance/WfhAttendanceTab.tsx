import { useMemo, useState } from 'react';
import { History, Laptop, LogIn, LogOut, Plus, Sparkles } from 'lucide-react';
import type { WfhAttendanceRecord } from '../../db';
import { useI18n } from '../../i18n';
import type { ServiceResult } from '../../services/attendanceService';
import { calculateWfhRecord } from '../../utils/attendanceCalc';
import {
  DEFAULT_HISTORY_FILTERS,
  extractAvailableMonths,
  filterDailyWfhHistory,
  groupWfhByDate,
  hasActiveHistoryFilters,
  type HistoryFilterCriteria,
} from '../../utils/dailyHistory';
import {
  formatMinutesAsDuration,
  formatVietnamFullDate,
  formatVietnamShortDate,
  formatVietnamTimeHHmm,
  getVietnamDateKey,
} from '../../utils/vietnamTime';
import { DigitalClock } from '../common/DigitalClock';
import { AttendanceHistoryFilters } from './AttendanceHistoryFilters';

interface WfhAttendanceTabProps {
  now: Date;
  records: readonly WfhAttendanceRecord[];
  onCheckIn: (note?: string) => Promise<ServiceResult<WfhAttendanceRecord>>;
  onCheckOut: (
    recordId: string,
    note?: string,
  ) => Promise<ServiceResult<WfhAttendanceRecord>>;
  onInspectRecord: (record: WfhAttendanceRecord) => void;
  onInspectDate: (businessDate: string) => void;
  onOpenManualAdd: () => void;
  onToast: (message: string) => void;
}

export function WfhAttendanceTab({
  now,
  records,
  onCheckIn,
  onCheckOut,
  onInspectRecord,
  onInspectDate,
  onOpenManualAdd,
  onToast,
}: WfhAttendanceTabProps) {
  const { locale, t } = useI18n();
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [filters, setFilters] = useState<HistoryFilterCriteria>(
    DEFAULT_HISTORY_FILTERS,
  );

  const todayKey = getVietnamDateKey(now);
  const activeSession = records.find((r) => r.checkOutAt === null) ?? null;
  const todayRecords = records.filter((r) => r.businessDate === todayKey);
  const latestToday = todayRecords[0] ?? null;

  const todayCompletedMinutes = todayRecords.reduce((sum, rec) => {
    const calc = calculateWfhRecord(rec);
    return sum + (calc.isComplete ? calc.remoteOtMinutes : 0);
  }, 0);

  const dailyGroups = useMemo(
    () => groupWfhByDate(records, todayKey),
    [records, todayKey],
  );
  const availableMonths = useMemo(
    () => extractAvailableMonths([], records),
    [records],
  );
  const filteredGroups = useMemo(
    () => filterDailyWfhHistory(dailyGroups, filters, locale),
    [dailyGroups, filters, locale],
  );
  const isFiltered = hasActiveHistoryFilters(filters);

  const fmtDur = (min: number) =>
    formatMinutesAsDuration(min, t.common.hoursShort, t.common.minutesShort);

  const statusText = activeSession
    ? t.common.status.working
    : latestToday
      ? t.common.status.completed
      : t.common.status.notStarted;

  const handleCheckIn = async () => {
    setSubmitting(true);
    const res = await onCheckIn(note);
    setSubmitting(false);
    if (!res.ok) {
      onToast(t.common.errors[res.error.code]);
      return;
    }
    setNote('');
    onToast(t.attendance.wfh.checkedInToast);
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
    onToast(t.attendance.wfh.checkedOutToast);
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <section className="xl:col-span-7 relative overflow-hidden rounded-3xl bg-white/95 dark:bg-[#141A2E]/95 p-6 sm:p-8 shadow-[0_18px_42px_-16px_rgba(56,189,248,0.18),0_4px_16px_-6px_rgba(19,24,48,0.06)] border border-white/80 dark:border-white/5 flex flex-col justify-between gap-7">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-20 -right-20 w-64 h-64 rounded-full bg-gradient-to-br from-[#38BDF8]/18 to-[#4F6BFF]/16 blur-3xl"
          />

          <div className="relative space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#0284C7] dark:text-[#7DD3FC]">
                <Laptop className="w-4 h-4" />
                <span>{t.attendance.wfh.heading}</span>
              </div>
              <span className="text-xs font-medium text-[#7B8498] dark:text-slate-400">
                {t.attendance.wfh.statusLabel}:{' '}
                <strong className="font-semibold text-[#172033] dark:text-white">
                  {statusText}
                </strong>
              </span>
            </div>

            <p className="text-sm font-medium text-[#0284C7] dark:text-[#7DD3FC]">
              {formatVietnamFullDate(now, locale)}
            </p>

            <DigitalClock now={now} size="lg" />

            <p className="text-xs text-[#7B8498] dark:text-slate-400 leading-relaxed">
              {t.attendance.wfh.ruleNote}
            </p>
          </div>

          <div className="relative space-y-4">
            <div>
              <label
                htmlFor="wfh-session-note"
                className="block text-xs font-medium text-[#5D6687] dark:text-slate-300 mb-1.5"
              >
                {t.common.optionalNoteLabel}
              </label>
              <input
                id="wfh-session-note"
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
                className="inline-flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-2xl bg-gradient-to-r from-[#0EA5E9] to-[#4F6BFF] text-white text-sm font-semibold shadow-[0_12px_26px_-8px_rgba(14,165,233,0.45)] hover:opacity-95 disabled:opacity-45 disabled:cursor-not-allowed transition-all min-h-[52px]"
              >
                <LogIn className="w-4 h-4 shrink-0" strokeWidth={2.2} />
                <span>{t.attendance.wfh.checkInBtn}</span>
              </button>
              <button
                type="button"
                disabled={submitting || activeSession === null}
                onClick={() => void handleCheckOut()}
                className="inline-flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-2xl bg-[#172033] dark:bg-white text-white dark:text-[#172033] text-sm font-semibold hover:opacity-95 disabled:opacity-40 disabled:cursor-not-allowed transition-all min-h-[52px]"
              >
                <LogOut className="w-4 h-4 shrink-0" strokeWidth={2.1} />
                <span>{t.attendance.wfh.checkOutBtn}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div>
                {activeSession && (
                  <p className="text-xs font-medium text-[#0284C7] dark:text-[#7DD3FC]">
                    {t.attendance.wfh.activeNotice
                      .replace('{time}', formatVietnamTimeHHmm(activeSession.checkInAt))
                      .replace(
                        '{date}',
                        formatVietnamShortDate(activeSession.businessDate, locale),
                      )}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onOpenManualAdd}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#E8F8FE] dark:bg-[#38BDF8]/15 text-xs font-semibold text-[#0284C7] dark:text-[#7DD3FC] hover:bg-[#D5F2FC] dark:hover:bg-[#38BDF8]/25 transition-colors whitespace-nowrap min-h-[38px]"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>{t.attendance.manual.openBtn}</span>
              </button>
            </div>
          </div>
        </section>

        <section className="xl:col-span-5 rounded-2xl bg-white/95 dark:bg-[#141A2E]/95 p-6 shadow-[0_8px_28px_-12px_rgba(56,189,248,0.12),0_2px_10px_-4px_rgba(19,24,48,0.05)] border border-white/80 dark:border-white/5 flex flex-col gap-5">
          <div>
            <h2 className="text-lg font-semibold text-[#172033] dark:text-white flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-[#38BDF8]" strokeWidth={2} />
              <span>{t.attendance.wfh.summaryTitle}</span>
            </h2>
          </div>

          <dl className="divide-y divide-slate-100 dark:divide-white/10 text-sm">
            <div className="flex items-center justify-between py-3.5 gap-3">
              <dt className="text-[#7B8498] dark:text-slate-400">
                {t.attendance.wfh.todaySessionCount}
              </dt>
              <dd className="font-mono tabular-nums font-semibold text-[#172033] dark:text-white">
                {todayRecords.length}
              </dd>
            </div>
            <div className="flex items-center justify-between py-3.5 gap-3">
              <dt className="text-[#7B8498] dark:text-slate-400">
                {t.attendance.wfh.checkInTime}
              </dt>
              <dd className="font-mono tabular-nums font-semibold text-[#172033] dark:text-white">
                {latestToday ? formatVietnamTimeHHmm(latestToday.checkInAt) : '--:--'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-3.5 gap-3">
              <dt className="text-[#7B8498] dark:text-slate-400">
                {t.attendance.wfh.checkOutTime}
              </dt>
              <dd className="font-mono tabular-nums font-semibold text-[#172033] dark:text-white">
                {latestToday?.checkOutAt
                  ? formatVietnamTimeHHmm(latestToday.checkOutAt)
                  : '--:--'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-3.5 gap-3">
              <dt className="text-[#7B8498] dark:text-slate-400">
                {t.attendance.wfh.actualDuration}
              </dt>
              <dd className="font-mono tabular-nums font-semibold text-[#172033] dark:text-white">
                {fmtDur(todayCompletedMinutes)}
              </dd>
            </div>
            <div className="flex items-center justify-between py-3.5 gap-3">
              <dt className="font-medium text-[#0284C7] dark:text-[#7DD3FC]">
                {t.attendance.wfh.todayTotalOt}
              </dt>
              <dd className="font-mono tabular-nums font-bold text-[#0284C7] dark:text-[#7DD3FC]">
                {fmtDur(todayCompletedMinutes)}
              </dd>
            </div>
          </dl>

          {activeSession && (
            <button
              type="button"
              onClick={() => onInspectRecord(activeSession)}
              className="mt-auto text-xs font-semibold text-[#0284C7] dark:text-[#7DD3FC] hover:underline self-start"
            >
              {t.common.inspect} →
            </button>
          )}
        </section>
      </div>

      {/* Separate WFH History */}
      <section className="rounded-2xl bg-white/95 dark:bg-[#141A2E]/95 p-6 shadow-[0_8px_28px_-12px_rgba(56,189,248,0.12),0_2px_10px_-4px_rgba(19,24,48,0.05)] border border-white/80 dark:border-white/5">
        <div className="mb-5">
          <h2 className="text-lg font-semibold text-[#172033] dark:text-white flex items-center gap-2">
            <History className="w-5 h-5 text-[#38BDF8]" strokeWidth={2} />
            <span>{t.attendance.wfh.historyTitle}</span>
          </h2>
          <p className="mt-1 text-sm text-[#7B8498] dark:text-slate-400">
            {t.attendance.wfh.historySubtitle}
          </p>
        </div>

        <AttendanceHistoryFilters
          filters={filters}
          availableMonths={availableMonths}
          resultCount={filteredGroups.length}
          onChange={setFilters}
        />

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[620px]">
            <thead>
              <tr className="border-b border-slate-200/80 dark:border-white/10 text-xs font-semibold text-[#7B8498] dark:text-slate-400">
                <th className="py-3 pr-3">{t.attendance.wfh.columns.date}</th>
                <th className="py-3 px-3">{t.attendance.wfh.columns.checkIn}</th>
                <th className="py-3 px-3">{t.attendance.wfh.columns.checkOut}</th>
                <th className="py-3 px-3">{t.attendance.wfh.columns.actual}</th>
                <th className="py-3 px-3">{t.attendance.wfh.columns.remoteOt}</th>
                <th className="py-3 px-3">{t.attendance.wfh.columns.status}</th>
                <th className="py-3 pl-3 text-right">
                  {t.attendance.wfh.columns.action}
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
                          <span className="font-sans text-[11px] font-medium text-[#0284C7] dark:text-[#7DD3FC]">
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
                      <td className="py-3 px-3 font-mono tabular-nums font-semibold text-[#0284C7] dark:text-[#7DD3FC] whitespace-nowrap">
                        {day.completedSessionCount > 0
                          ? fmtDur(day.remoteOtMinutes)
                          : '—'}
                      </td>
                      <td className="py-3 px-3 text-xs font-medium whitespace-nowrap">
                        <span
                          className={
                            day.status === 'incomplete'
                              ? 'text-amber-700 dark:text-amber-400'
                              : day.status === 'working'
                                ? 'text-[#0284C7] dark:text-[#7DD3FC]'
                                : 'text-emerald-700 dark:text-emerald-400'
                          }
                        >
                          {rowStatus}
                        </span>
                      </td>
                      <td className="py-3 pl-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onInspectDate(day.businessDate)}
                          className="text-xs font-semibold text-[#0284C7] dark:text-[#7DD3FC] hover:underline"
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
              {t.attendance.wfh.emptyTitle}
            </div>
            <p className="mt-1.5 text-xs sm:text-sm text-[#7B8498] dark:text-slate-400 max-w-sm mx-auto">
              {t.attendance.wfh.emptyDesc}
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
              className="mt-1 px-3.5 py-2 rounded-xl bg-[#E8F8FE] dark:bg-[#38BDF8]/20 text-xs font-semibold text-[#0284C7] dark:text-[#7DD3FC]"
            >
              {t.attendance.filters.clearBtn}
            </button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
