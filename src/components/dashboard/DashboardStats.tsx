import { useI18n } from '../../i18n';
import type { DashboardMonthModel } from '../../utils/dashboardAdapter';
import { formatMinutesAsDuration } from '../../utils/vietnamTime';

interface DashboardStatsProps {
  model: DashboardMonthModel;
}

export function DashboardStats({ model }: DashboardStatsProps) {
  const { t } = useI18n();
  const { summary, avgWorkedMinutesPerDay, activeWorkedDayCount } = model;

  const fmt = (min: number) =>
    formatMinutesAsDuration(min, t.common.hoursShort, t.common.minutesShort);

  const primaryMetrics = [
    {
      key: 'totalWorked',
      label: t.dashboard.m4.kpi.totalWorked,
      value: fmt(summary.totalActualWorkedMinutes),
      accentClass: 'text-[#172033] dark:text-white',
    },
    {
      key: 'totalOt',
      label: t.dashboard.m4.kpi.totalOt,
      value: fmt(summary.totalOtMinutes),
      accentClass: 'tf-gradient-text',
    },
    {
      key: 'officeOt',
      label: t.dashboard.m4.kpi.officeOt,
      value: fmt(summary.officeOtMinutes),
      accentClass: 'text-[#8B5CF6] dark:text-[#C5AEFF]',
    },
    {
      key: 'remoteOt',
      label: t.dashboard.m4.kpi.remoteOt,
      value: fmt(summary.remoteOtMinutes),
      accentClass: 'text-[#0284C7] dark:text-[#7DD3FC]',
    },
    {
      key: 'officeDays',
      label: t.dashboard.m4.kpi.officeDays,
      value: `${summary.officeDayCount} ${t.dashboard.m4.kpi.daysUnit}`,
      accentClass: 'text-[#4F6BFF] dark:text-[#9CB0FF]',
    },
    {
      key: 'wfhDays',
      label: t.dashboard.m4.kpi.wfhDays,
      value: `${summary.wfhDayCount} ${t.dashboard.m4.kpi.daysUnit}`,
      accentClass: 'text-[#0284C7] dark:text-[#7DD3FC]',
    },
  ] as const;

  const avgText =
    avgWorkedMinutesPerDay !== null
      ? t.dashboard.m4.kpi.avgPerDayValue
          .replace('{avg}', fmt(avgWorkedMinutesPerDay))
          .replace('{days}', String(activeWorkedDayCount))
      : t.dashboard.m4.kpi.avgPerDayEmpty;

  return (
    <section aria-label={t.dashboard.summaryTitle} className="space-y-2.5">
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-3.5">
        {primaryMetrics.map((item) => (
          <article
            key={item.key}
            className="rounded-2xl bg-white/95 dark:bg-[#141A2E]/95 px-4 py-4 shadow-[0_8px_24px_-14px_rgba(79,107,255,0.14),0_2px_8px_-4px_rgba(19,24,48,0.04)] border border-white/80 dark:border-white/5 flex flex-col justify-between gap-1.5 min-w-0"
          >
            <div className="text-xs font-medium text-[#5D6687] dark:text-slate-400 truncate">
              {item.label}
            </div>
            <div
              className={`font-mono tabular-nums text-xl sm:text-2xl font-bold leading-tight whitespace-nowrap truncate ${item.accentClass}`}
            >
              {item.value}
            </div>
          </article>
        ))}
      </div>

      <p className="px-1 text-xs text-[#5D6687] dark:text-slate-400 tabular-nums">
        <span>{t.dashboard.m4.kpi.avgPerDayLabel}</span>
        <span aria-hidden="true" className="mx-1.5">
          ·
        </span>
        <span className="font-mono font-medium text-[#172033] dark:text-slate-200">
          {avgText}
        </span>
      </p>
    </section>
  );
}
