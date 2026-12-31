import { PieChart } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { DashboardOtDistribution } from '../../utils/dashboardAdapter';
import { formatMonthPrefixLabel } from '../../utils/dailyHistory';
import { formatMinutesAsDuration } from '../../utils/vietnamTime';

interface OvertimeDistributionChartProps {
  monthPrefix: string;
  distribution: DashboardOtDistribution;
}

const RADIUS = 54;
const STROKE = 18;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

function formatPercent(val: number): string {
  return Number.isInteger(val) ? `${val}%` : `${val.toFixed(1)}%`;
}

export function OvertimeDistributionChart({
  monthPrefix,
  distribution,
}: OvertimeDistributionChartProps) {
  const { locale, t } = useI18n();
  const fmt = (min: number) =>
    formatMinutesAsDuration(min, t.common.hoursShort, t.common.minutesShort);

  const officeLen = distribution.hasOt
    ? (distribution.officePercent / 100) * CIRCUMFERENCE
    : 0;
  const remoteLen = distribution.hasOt
    ? (distribution.remotePercent / 100) * CIRCUMFERENCE
    : 0;

  const monthLabel = formatMonthPrefixLabel(monthPrefix, locale);
  const ariaLabel = t.dashboard.m4.otChart.ariaLabel
    .replace('{month}', monthLabel)
    .replace('{office}', fmt(distribution.officeOtMinutes))
    .replace('{remote}', fmt(distribution.remoteOtMinutes));

  const categories = [
    {
      key: 'office',
      label: t.dashboard.m4.otChart.officeOt,
      minutes: distribution.officeOtMinutes,
      percent: distribution.officePercent,
      swatchClass: 'bg-[#8B5CF6]',
      valueClass: 'text-[#6D28D9] dark:text-[#C5AEFF]',
    },
    {
      key: 'remote',
      label: t.dashboard.m4.otChart.remoteOt,
      minutes: distribution.remoteOtMinutes,
      percent: distribution.remotePercent,
      swatchClass: 'bg-[#38BDF8]',
      valueClass: 'text-[#0369A1] dark:text-[#7DD3FC]',
    },
  ] as const;

  return (
    <section
      aria-labelledby="ot-distribution-heading"
      className="rounded-2xl bg-white/95 dark:bg-[#141A2E]/95 p-5 sm:p-6 shadow-[0_8px_28px_-12px_rgba(79,107,255,0.12),0_2px_10px_-4px_rgba(19,24,48,0.05)] border border-white/80 dark:border-white/5 flex flex-col justify-between h-full min-w-0"
    >
      <div className="mb-4">
        <h2
          id="ot-distribution-heading"
          className="text-base sm:text-lg font-semibold text-[#172033] dark:text-white flex items-center gap-2"
        >
          <PieChart
            className="w-5 h-5 text-[#8B5CF6] dark:text-[#C5AEFF] shrink-0"
            strokeWidth={2}
          />
          <span>{t.dashboard.m4.otChart.title}</span>
        </h2>
        <p className="mt-1 text-xs sm:text-sm text-[#5D6687] dark:text-slate-400">
          {t.dashboard.m4.otChart.subtitle}
        </p>
      </div>

      {!distribution.hasOt ? (
        <div className="flex-1 min-h-[220px] flex flex-col items-center justify-center text-center px-4 py-8 rounded-2xl bg-[#F6F7FC] dark:bg-white/[0.03]">
          <div className="w-11 h-11 rounded-xl bg-[#F3EEFF] dark:bg-[#8B5CF6]/20 flex items-center justify-center mb-3">
            <PieChart
              className="w-5 h-5 text-[#8B5CF6] dark:text-[#C5AEFF]"
              strokeWidth={1.9}
            />
          </div>
          <h3 className="text-sm font-semibold text-[#172033] dark:text-white">
            {t.dashboard.m4.otChart.emptyTitle}
          </h3>
          <p className="mt-1 text-xs text-[#5D6687] dark:text-slate-400 max-w-xs leading-relaxed">
            {t.dashboard.m4.otChart.emptyDesc}
          </p>
        </div>
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center gap-6">
          <div className="relative w-40 h-40 shrink-0">
            <svg
              viewBox="0 0 144 144"
              className="w-full h-full -rotate-90"
              role="img"
              aria-label={ariaLabel}
            >
              <circle
                cx="72"
                cy="72"
                r={RADIUS}
                fill="none"
                strokeWidth={STROKE}
                className="stroke-slate-100 dark:stroke-white/10"
              />
              {officeLen > 0 && (
                <circle
                  cx="72"
                  cy="72"
                  r={RADIUS}
                  fill="none"
                  stroke="#8B5CF6"
                  strokeWidth={STROKE}
                  strokeDasharray={`${officeLen} ${CIRCUMFERENCE}`}
                  strokeDashoffset={0}
                  strokeLinecap="butt"
                />
              )}
              {remoteLen > 0 && (
                <circle
                  cx="72"
                  cy="72"
                  r={RADIUS}
                  fill="none"
                  stroke="#38BDF8"
                  strokeWidth={STROKE}
                  strokeDasharray={`${remoteLen} ${CIRCUMFERENCE}`}
                  strokeDashoffset={-officeLen}
                  strokeLinecap="butt"
                />
              )}
            </svg>

            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-2">
              <span className="text-[11px] font-medium text-[#5D6687] dark:text-slate-400">
                {t.dashboard.m4.otChart.totalLabel}
              </span>
              <span className="font-mono tabular-nums text-lg font-bold text-[#172033] dark:text-white leading-tight mt-0.5">
                {fmt(distribution.totalOtMinutes)}
              </span>
            </div>
          </div>

          <div className="w-full divide-y divide-slate-100 dark:divide-white/10">
            {categories.map((cat) => (
              <div
                key={cat.key}
                className="flex items-center justify-between gap-3 py-2.5"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    aria-hidden="true"
                    className={`w-3 h-3 rounded-sm shrink-0 ${cat.swatchClass}`}
                  />
                  <span className="text-sm font-medium text-[#172033] dark:text-slate-200 truncate">
                    {cat.label}
                  </span>
                </div>
                <div className="flex items-baseline gap-2.5 shrink-0 font-mono tabular-nums">
                  <span className={`text-sm font-bold ${cat.valueClass}`}>
                    {fmt(cat.minutes)}
                  </span>
                  <span className="text-xs text-[#5D6687] dark:text-slate-400 w-12 text-right">
                    {formatPercent(cat.percent)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
