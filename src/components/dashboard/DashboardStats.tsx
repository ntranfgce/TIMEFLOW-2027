import {
  CalendarCheck,
  Clock,
  Flame,
  TrendingUp,
  type LucideIcon,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import type { AggregatedAttendanceMetrics } from '../../utils/attendanceCalc';
import type { MonthlyAttendanceSummary } from '../../utils/dailyHistory';
import { formatMinutesAsDuration } from '../../utils/vietnamTime';

interface StatCardConfig {
  key: string;
  label: string;
  value: string;
  breakdown: string;
  icon: LucideIcon;
  iconSurfaceClass: string;
  iconColorClass: string;
}

interface DashboardStatsProps {
  metrics: AggregatedAttendanceMetrics;
  monthlySummary: MonthlyAttendanceSummary;
}

export function DashboardStats({
  metrics,
  monthlySummary,
}: DashboardStatsProps) {
  const { t } = useI18n();
  const fmt = (min: number) =>
    formatMinutesAsDuration(min, t.common.hoursShort, t.common.minutesShort);

  const monthDaysBreakdown = t.dashboard.stats.monthDaysLabel
    .replace('{office}', String(monthlySummary.officeDayCount))
    .replace('{wfh}', String(monthlySummary.wfhDayCount));

  const stats: readonly StatCardConfig[] = [
    {
      key: 'todayOt',
      label: t.dashboard.stats.todayOt,
      value: fmt(metrics.today.totalOtMinutes),
      breakdown: `${t.dashboard.stats.officeOtLabel} ${fmt(metrics.today.officeOtMinutes)} · ${t.dashboard.stats.remoteOtLabel} ${fmt(metrics.today.remoteOtMinutes)}`,
      icon: Flame,
      iconSurfaceClass: 'bg-[#EEF1FF] dark:bg-[#4F6BFF]/20',
      iconColorClass: 'text-[#4F6BFF] dark:text-[#8195FF]',
    },
    {
      key: 'weekOt',
      label: t.dashboard.stats.weekOt,
      value: fmt(metrics.week.totalOtMinutes),
      breakdown: `${t.dashboard.stats.officeOtLabel} ${fmt(metrics.week.officeOtMinutes)} · ${t.dashboard.stats.remoteOtLabel} ${fmt(metrics.week.remoteOtMinutes)}`,
      icon: TrendingUp,
      iconSurfaceClass: 'bg-[#F3EEFF] dark:bg-[#8B5CF6]/20',
      iconColorClass: 'text-[#8B5CF6] dark:text-[#C5AEFF]',
    },
    {
      key: 'monthOt',
      label: t.dashboard.stats.monthOt,
      value: fmt(monthlySummary.totalOtMinutes),
      breakdown: `${t.dashboard.stats.officeOtLabel} ${fmt(monthlySummary.officeOtMinutes)} · ${t.dashboard.stats.remoteOtLabel} ${fmt(monthlySummary.remoteOtMinutes)}`,
      icon: CalendarCheck,
      iconSurfaceClass: 'bg-[#E8F8FE] dark:bg-[#38BDF8]/15',
      iconColorClass: 'text-[#0284C7] dark:text-[#7DD3FC]',
    },
    {
      key: 'monthWorked',
      label: t.dashboard.stats.monthWorked,
      value: fmt(monthlySummary.totalActualWorkedMinutes),
      breakdown: `${t.dashboard.stats.todayWorkedPrefix}: ${fmt(metrics.today.totalWorkedMinutes)} · ${monthDaysBreakdown}`,
      icon: Clock,
      iconSurfaceClass: 'bg-[#EBF9F1] dark:bg-emerald-500/15',
      iconColorClass: 'text-emerald-600 dark:text-emerald-400',
    },
  ];

  return (
    <section aria-label={t.dashboard.summaryTitle}>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 sm:gap-5">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <article
              key={stat.key}
              className="rounded-2xl bg-white/95 dark:bg-[#141A2E]/95 p-5 shadow-[0_8px_28px_-12px_rgba(79,107,255,0.12),0_2px_10px_-4px_rgba(19,24,48,0.05)] border border-white/80 dark:border-white/5 flex flex-col justify-between gap-4"
            >
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${stat.iconSurfaceClass}`}
              >
                <Icon className={`w-5 h-5 ${stat.iconColorClass}`} strokeWidth={1.9} />
              </div>

              <div>
                <div className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-[#172033] dark:text-white leading-tight">
                  {stat.value}
                </div>
                <div className="mt-1 text-sm font-medium text-[#172033] dark:text-slate-200">
                  {stat.label}
                </div>
                <div className="mt-0.5 text-xs font-mono tabular-nums text-[#7B8498] dark:text-slate-400">
                  {stat.breakdown}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
