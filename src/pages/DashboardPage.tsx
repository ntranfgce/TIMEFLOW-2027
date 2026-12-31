import { useMemo, useState } from 'react';
import { DashboardPeriodBar } from '../components/dashboard/DashboardPeriodBar';
import { DashboardStats } from '../components/dashboard/DashboardStats';
import { DataWarningsBanner } from '../components/dashboard/DataWarningsBanner';
import { MonthComparisonCard } from '../components/dashboard/MonthComparisonCard';
import { MonthlyWeeklyChart } from '../components/dashboard/MonthlyWeeklyChart';
import { OvertimeDistributionChart } from '../components/dashboard/OvertimeDistributionChart';
import type {
  AttendanceAdjustmentRecord,
  OfficeAttendanceRecord,
  OfficeScheduleVersion,
  WfhAttendanceRecord,
} from '../db';
import { useI18n } from '../i18n';
import type { AttendanceTabId } from '../types/navigation';
import {
  groupOfficeByDate,
  groupOverlapsByDate,
  groupWfhByDate,
} from '../utils/dailyHistory';
import {
  buildDashboardMonthModel,
  shiftMonthPrefix,
} from '../utils/dashboardAdapter';
import { getVietnamDateKey, getVietnamMonthPrefix } from '../utils/vietnamTime';

export interface CalendarJumpRequest {
  monthPrefix: string;
  dateKey?: string;
  highlight?: 'all' | 'incomplete' | 'review';
}

interface DashboardPageProps {
  now: Date;
  displayName: string;
  isLoading?: boolean;
  officeSchedules: readonly OfficeScheduleVersion[];
  officeRecords: readonly OfficeAttendanceRecord[];
  wfhRecords: readonly WfhAttendanceRecord[];
  adjustments: readonly AttendanceAdjustmentRecord[];
  onOpenAttendanceTab: (tab: AttendanceTabId) => void;
  onOpenCalendar: (target?: CalendarJumpRequest) => void;
}

export function DashboardPage({
  now,
  displayName,
  isLoading = false,
  officeSchedules,
  officeRecords,
  wfhRecords,
  adjustments,
  onOpenAttendanceTab,
  onOpenCalendar,
}: DashboardPageProps) {
  const { t } = useI18n();
  const todayKey = getVietnamDateKey(now);
  const currentMonthPrefix = getVietnamMonthPrefix(todayKey);

  const [selectedMonthPrefix, setSelectedMonthPrefix] =
    useState<string>(currentMonthPrefix);

  // Authoritative M3 grouped daily summaries
  const officeDaily = useMemo(
    () => groupOfficeByDate(officeRecords, adjustments, officeSchedules, todayKey),
    [officeRecords, adjustments, officeSchedules, todayKey],
  );
  const wfhDaily = useMemo(
    () => groupWfhByDate(wfhRecords, todayKey),
    [wfhRecords, todayKey],
  );
  const overlapsByDate = useMemo(
    () => groupOverlapsByDate(officeRecords, wfhRecords, now.getTime()),
    [officeRecords, wfhRecords, now],
  );

  // Pure read-only M4 presentation model
  const model = useMemo(
    () =>
      buildDashboardMonthModel(
        selectedMonthPrefix,
        currentMonthPrefix,
        officeDaily,
        wfhDaily,
        overlapsByDate,
      ),
    [selectedMonthPrefix, currentMonthPrefix, officeDaily, wfhDaily, overlapsByDate],
  );

  const activeOffice = officeRecords.find((r) => r.checkOutAt === null) ?? null;
  const hasTodayCompletedOffice = officeRecords.some(
    (r) => r.businessDate === todayKey && r.checkOutAt !== null,
  );
  const officeStatusText = activeOffice
    ? activeOffice.businessDate !== todayKey
      ? t.common.status.incomplete
      : t.common.status.working
    : hasTodayCompletedOffice
      ? t.common.status.completed
      : t.common.status.notStarted;

  const activeWfh = wfhRecords.find((r) => r.checkOutAt === null) ?? null;
  const hasTodayWfh = wfhRecords.some((r) => r.businessDate === todayKey);
  const wfhStatusText = activeWfh
    ? t.common.status.working
    : hasTodayWfh
      ? t.common.status.completed
      : t.common.status.notStarted;

  const handleOpenCalendarWarnings = () => {
    const highlight: CalendarJumpRequest['highlight'] =
      model.warnings.incompleteDayCount > 0 ? 'incomplete' : 'review';
    onOpenCalendar({
      monthPrefix: model.monthPrefix,
      dateKey: model.warnings.firstWarningDateKey ?? undefined,
      highlight,
    });
  };

  if (isLoading) {
    return (
      <div
        role="status"
        aria-label={t.dashboard.m4.loadingLabel}
        className="space-y-5"
      >
        <div className="h-32 rounded-3xl bg-white/80 dark:bg-[#141A2E]/80 animate-pulse" />
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-24 rounded-2xl bg-white/80 dark:bg-[#141A2E]/80 animate-pulse"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          <div className="xl:col-span-7 h-72 rounded-2xl bg-white/80 dark:bg-[#141A2E]/80 animate-pulse" />
          <div className="xl:col-span-5 h-72 rounded-2xl bg-white/80 dark:bg-[#141A2E]/80 animate-pulse" />
        </div>
        <div className="h-32 rounded-2xl bg-white/80 dark:bg-[#141A2E]/80 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <DashboardPeriodBar
        now={now}
        displayName={displayName}
        selectedMonthPrefix={model.monthPrefix}
        isCurrentMonth={model.isCurrentMonth}
        officeStatusText={officeStatusText}
        wfhStatusText={wfhStatusText}
        onPrevMonth={() =>
          setSelectedMonthPrefix((prev) => shiftMonthPrefix(prev, -1))
        }
        onNextMonth={() =>
          setSelectedMonthPrefix((prev) => shiftMonthPrefix(prev, 1))
        }
        onSelectMonth={(next) => setSelectedMonthPrefix(next)}
        onJumpCurrentMonth={() => setSelectedMonthPrefix(currentMonthPrefix)}
        onOpenAttendanceTab={onOpenAttendanceTab}
      />

      <DashboardStats model={model} />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <div className="xl:col-span-7 min-w-0">
          <MonthlyWeeklyChart
            monthPrefix={model.monthPrefix}
            weeklyBars={model.weeklyBars}
            totalMonthMinutes={model.summary.totalActualWorkedMinutes}
            onOpenAttendance={() => onOpenAttendanceTab('office')}
          />
        </div>

        <div className="xl:col-span-5 min-w-0">
          <OvertimeDistributionChart
            monthPrefix={model.monthPrefix}
            distribution={model.otDistribution}
          />
        </div>
      </div>

      <MonthComparisonCard comparison={model.comparison} />

      {model.warnings.hasWarnings && (
        <DataWarningsBanner
          warnings={model.warnings}
          onOpenCalendar={handleOpenCalendarWarnings}
          onOpenAttendance={() =>
            onOpenAttendanceTab(model.warnings.firstWarningTab)
          }
        />
      )}
    </div>
  );
}
