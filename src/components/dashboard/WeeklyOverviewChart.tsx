import { TrendingUp } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { WeeklyChartDayPoint } from '../../utils/attendanceCalc';
import { ORDERED_WEEKDAYS } from '../../utils/date';
import { formatMinutesAsDuration } from '../../utils/vietnamTime';

interface WeeklyOverviewChartProps {
  weeklySeries: readonly WeeklyChartDayPoint[];
  weeklyTotalMinutes: number;
}

export function WeeklyOverviewChart({
  weeklySeries,
  weeklyTotalMinutes,
}: WeeklyOverviewChartProps) {
  const { t } = useI18n();
  const hasAnyData = weeklyTotalMinutes > 0;
  const maxMinutes = Math.max(
    600,
    ...weeklySeries.map((pt) => pt.totalMinutes),
  );
  const maxHours = Math.ceil(maxMinutes / 60);
  const ticks = [
    maxHours,
    Math.round(maxHours * 0.66),
    Math.round(maxHours * 0.33),
    0,
  ];

  return (
    <section
      aria-labelledby="weekly-overview-heading"
      className="rounded-2xl bg-white/95 dark:bg-[#141A2E]/95 p-6 shadow-[0_8px_28px_-12px_rgba(79,107,255,0.12),0_2px_10px_-4px_rgba(19,24,48,0.05)] border border-white/80 dark:border-white/5 flex flex-col justify-between h-full"
    >
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 mb-5">
        <div>
          <h2
            id="weekly-overview-heading"
            className="text-lg font-semibold text-[#172033] dark:text-white flex items-center gap-2"
          >
            <TrendingUp className="w-5 h-5 text-[#4F6BFF] shrink-0" strokeWidth={2} />
            <span>{t.dashboard.weeklyTitle}</span>
          </h2>
          <p className="mt-1 text-sm text-[#7B8498] dark:text-slate-400">
            {t.dashboard.weeklySubtitle}
          </p>
        </div>
        <div className="text-sm font-medium text-[#7B8498] dark:text-slate-300 tabular-nums whitespace-nowrap shrink-0">
          {t.dashboard.weeklyTotalLabel}:{' '}
          <span className="font-mono font-semibold text-[#172033] dark:text-white">
            {formatMinutesAsDuration(
              weeklyTotalMinutes,
              t.common.hoursShort,
              t.common.minutesShort,
            )}
          </span>
        </div>
      </div>

      <div className="relative w-full">
        <div className="flex gap-3 items-stretch">
          <div className="flex flex-col justify-between pb-7 text-right font-mono tabular-nums text-[11px] text-[#7B8498] dark:text-slate-500 w-8 shrink-0">
            {ticks.map((tick, idx) => (
              <span key={`${tick}-${idx}`}>{tick}h</span>
            ))}
          </div>

          <div className="flex-1 min-w-0">
            <div
              role="img"
              aria-label={t.dashboard.weeklyTitle}
              className="relative h-44 sm:h-48 w-full"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex flex-col justify-between"
              >
                {ticks.map((tick, idx) => (
                  <div
                    key={`grid-${tick}-${idx}`}
                    className={`w-full border-t ${
                      tick === 0
                        ? 'border-slate-200 dark:border-white/15'
                        : 'border-dashed border-slate-200/80 dark:border-white/10'
                    }`}
                  />
                ))}
              </div>

              <div className="relative z-10 grid grid-cols-7 h-full items-end gap-2 sm:gap-3 px-1">
                {weeklySeries.map((pt) => {
                  const totalMax = maxHours * 60;
                  const stdPct = (pt.officeStandardMinutes / totalMax) * 100;
                  const offOtPct = (pt.officeOtMinutes / totalMax) * 100;
                  const wfhOtPct = (pt.remoteOtMinutes / totalMax) * 100;

                  return (
                    <div
                      key={pt.dateKey}
                      className="flex flex-col-reverse items-center justify-start h-full w-full"
                    >
                      <div className="flex flex-col-reverse items-stretch w-full max-w-[34px] h-full gap-[2px] overflow-hidden">
                        {stdPct > 0 && (
                          <div
                            style={{ height: `${stdPct}%` }}
                            className="w-full rounded-t-[4px] rounded-b-[4px] bg-[#4F6BFF]/90 shrink-0"
                          />
                        )}
                        {offOtPct > 0 && (
                          <div
                            style={{ height: `${offOtPct}%` }}
                            className="w-full rounded-[4px] bg-[#8B5CF6]/95 shrink-0"
                          />
                        )}
                        {wfhOtPct > 0 && (
                          <div
                            style={{ height: `${wfhOtPct}%` }}
                            className="w-full rounded-[4px] bg-[#38BDF8]/95 shrink-0"
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-7 mt-2 text-center">
              {ORDERED_WEEKDAYS.map((day) => (
                <span
                  key={day}
                  className="text-xs font-medium text-[#7B8498] dark:text-slate-400"
                >
                  {t.common.weekdaysShort[day]}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="mt-5 pt-4 border-t border-slate-100 dark:border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs text-[#7B8498] dark:text-slate-400">
        {hasAnyData ? (
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#4F6BFF]" />
              {t.dashboard.weeklyLegendOfficeStd}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#8B5CF6]" />
              {t.dashboard.weeklyLegendOfficeOt}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#38BDF8]" />
              {t.dashboard.weeklyLegendRemoteOt}
            </span>
          </div>
        ) : (
          <p>{t.dashboard.weeklyEmptyCaption}</p>
        )}
      </div>
    </section>
  );
}
