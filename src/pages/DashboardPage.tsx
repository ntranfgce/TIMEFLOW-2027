import { CalendarClock, ChevronRight } from 'lucide-react';
import { AttendanceVisualCard } from '../components/dashboard/AttendanceVisualCard';
import { DashboardStats } from '../components/dashboard/DashboardStats';
import { WeeklyOverviewChart } from '../components/dashboard/WeeklyOverviewChart';
import type {
  AttendanceAdjustmentRecord,
  OfficeAttendanceRecord,
  OfficeScheduleVersion,
  WfhAttendanceRecord,
} from '../db';
import { useI18n } from '../i18n';
import type { AttendanceTabId, PageId } from '../types/navigation';
import {
  aggregateAttendanceMetrics,
  calculateOfficeRecord,
  calculateWfhRecord,
} from '../utils/attendanceCalc';
import {
  computeMonthlyAttendanceSummary,
  groupOfficeByDate,
  groupWfhByDate,
} from '../utils/dailyHistory';
import {
  formatMinutesAsDuration,
  formatVietnamShortDate,
  formatVietnamTimeHHmm,
  getVietnamDateKey,
  getVietnamMonthPrefix,
} from '../utils/vietnamTime';

interface DashboardPageProps {
  now: Date;
  displayName: string;
  officeSchedules: readonly OfficeScheduleVersion[];
  officeRecords: readonly OfficeAttendanceRecord[];
  wfhRecords: readonly WfhAttendanceRecord[];
  adjustments: readonly AttendanceAdjustmentRecord[];
  onNavigate: (page: PageId) => void;
  onOpenAttendanceTab: (tab: AttendanceTabId) => void;
}

export function DashboardPage({
  now,
  displayName,
  officeSchedules,
  officeRecords,
  wfhRecords,
  adjustments,
  onNavigate,
  onOpenAttendanceTab,
}: DashboardPageProps) {
  const { locale, t } = useI18n();
  const todayKey = getVietnamDateKey(now);

  const metrics = aggregateAttendanceMetrics(
    officeRecords,
    wfhRecords,
    adjustments,
    officeSchedules,
    todayKey,
  );
  const officeDaily = groupOfficeByDate(
    officeRecords,
    adjustments,
    officeSchedules,
    todayKey,
  );
  const wfhDaily = groupWfhByDate(wfhRecords, todayKey);
  const monthlySummary = computeMonthlyAttendanceSummary(
    getVietnamMonthPrefix(todayKey),
    officeDaily,
    wfhDaily,
  );

  const activeOffice = officeRecords.find((r) => r.checkOutAt === null) ?? null;
  const officeStatusText = activeOffice
    ? activeOffice.businessDate !== todayKey
      ? t.common.status.incomplete
      : t.common.status.working
    : metrics.todayOfficeRecord?.checkOutAt
      ? t.common.status.completed
      : t.common.status.notStarted;

  const activeWfh = wfhRecords.find((r) => r.checkOutAt === null) ?? null;
  const wfhStatusText = activeWfh
    ? t.common.status.working
    : metrics.todayWfhRecords.length > 0
      ? t.common.status.completed
      : t.common.status.notStarted;

  const recentCombined = [
    ...officeRecords.map((rec) => ({ type: 'office' as const, rec })),
    ...wfhRecords.map((rec) => ({ type: 'wfh' as const, rec })),
  ]
    .sort((a, b) => b.rec.checkInAt.localeCompare(a.rec.checkInAt))
    .slice(0, 5);

  const fmt = (min: number) =>
    formatMinutesAsDuration(min, t.common.hoursShort, t.common.minutesShort);

  return (
    <div className="space-y-6">
      <AttendanceVisualCard
        now={now}
        displayName={displayName}
        officeStatusText={officeStatusText}
        wfhStatusText={wfhStatusText}
        onOpenTab={onOpenAttendanceTab}
      />

      <DashboardStats metrics={metrics} monthlySummary={monthlySummary} />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <div className="xl:col-span-7">
          <WeeklyOverviewChart
            weeklySeries={metrics.weeklySeries}
            weeklyTotalMinutes={metrics.week.totalWorkedMinutes}
          />
        </div>

        <section
          aria-labelledby="recent-attendance-heading"
          className="xl:col-span-5 rounded-2xl bg-white/95 dark:bg-[#141A2E]/95 p-6 shadow-[0_8px_28px_-12px_rgba(79,107,255,0.12),0_2px_10px_-4px_rgba(19,24,48,0.05)] border border-white/80 dark:border-white/5 flex flex-col"
        >
          <div className="flex items-center justify-between gap-3 mb-4">
            <h2
              id="recent-attendance-heading"
              className="text-lg font-semibold text-[#172033] dark:text-white"
            >
              {t.dashboard.recentTitle}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('attendance')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#4F6BFF] dark:text-[#8195FF] hover:underline whitespace-nowrap shrink-0"
            >
              <span>{t.dashboard.recentViewAll}</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {recentCombined.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-8 px-4 rounded-xl bg-[#F6F7FC] dark:bg-white/[0.03]">
              <div className="w-12 h-12 rounded-2xl bg-[#EEF1FF] dark:bg-[#4F6BFF]/20 flex items-center justify-center mb-3.5">
                <CalendarClock
                  className="w-6 h-6 text-[#4F6BFF] dark:text-[#8195FF]"
                  strokeWidth={1.8}
                />
              </div>
              <h3 className="text-sm font-semibold text-[#172033] dark:text-white">
                {t.dashboard.recentEmptyTitle}
              </h3>
              <p className="mt-1.5 text-xs sm:text-sm text-[#7B8498] dark:text-slate-400 max-w-xs leading-relaxed">
                {t.dashboard.recentEmptyDesc}
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-white/10">
              {recentCombined.map(({ type, rec }) => {
                const isOffice = type === 'office';
                const durationMin = isOffice
                  ? calculateOfficeRecord(
                      rec,
                      officeSchedules,
                      adjustments.filter((a) => a.officeRecordId === rec.id),
                    ).actualWorkedMinutes
                  : calculateWfhRecord(rec).actualWorkedMinutes;

                return (
                  <li key={`${type}-${rec.id}`}>
                    <button
                      type="button"
                      onClick={() => onOpenAttendanceTab(type)}
                      className="w-full flex items-center justify-between gap-3 py-3 text-left hover:bg-[#F6F7FC]/70 dark:hover:bg-white/[0.03] rounded-xl px-2 -mx-2 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#172033] dark:text-white flex items-center gap-2">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              isOffice ? 'bg-[#4F6BFF]' : 'bg-[#38BDF8]'
                            }`}
                          />
                          <span className="truncate">
                            {isOffice ? t.dashboard.officeTag : t.dashboard.wfhTag}
                          </span>
                          <span className="font-mono tabular-nums text-xs font-normal text-[#7B8498] dark:text-slate-400">
                            {formatVietnamShortDate(rec.businessDate, locale)}
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs font-mono tabular-nums text-[#7B8498] dark:text-slate-400">
                          {formatVietnamTimeHHmm(rec.checkInAt)} →{' '}
                          {rec.checkOutAt
                            ? formatVietnamTimeHHmm(rec.checkOutAt)
                            : t.common.status.working}
                        </div>
                      </div>
                      <div className="font-mono tabular-nums text-sm font-semibold text-[#172033] dark:text-white whitespace-nowrap shrink-0">
                        {rec.checkOutAt ? fmt(durationMin) : '—'}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
