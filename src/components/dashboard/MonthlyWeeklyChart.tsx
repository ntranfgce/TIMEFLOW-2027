import { BarChart3 } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { DashboardWeeklyBar } from '../../utils/dashboardAdapter';
import { formatMonthPrefixLabel } from '../../utils/dailyHistory';
import { formatMinutesAsDuration } from '../../utils/vietnamTime';

interface MonthlyWeeklyChartProps {
  monthPrefix: string;
  weeklyBars: readonly DashboardWeeklyBar[];
  totalMonthMinutes: number;
  onOpenAttendance: () => void;
}

function formatCompactHours(minutes: number): string {
  const hrs = minutes / 60;
  if (hrs === 0) {
    return '0';
  }
  return Number.isInteger(hrs) ? `${hrs}h` : `${hrs.toFixed(1)}h`;
}

function formatRangeShort(startDay: number, endDay: number, monthPrefix: string): string {
  const monthNum = monthPrefix.slice(5, 7);
  const s = String(startDay).padStart(2, '0');
  const e = String(endDay).padStart(2, '0');
  if (startDay === endDay) {
    return `${s}/${monthNum}`;
  }
  return `${s}–${e}`;
}

export function MonthlyWeeklyChart({
  monthPrefix,
  weeklyBars,
  totalMonthMinutes,
  onOpenAttendance,
}: MonthlyWeeklyChartProps) {
  const { locale, t } = useI18n();
  const fmt = (min: number) =>
    formatMinutesAsDuration(min, t.common.hoursShort, t.common.minutesShort);

  const hasData = totalMonthMinutes > 0;
  const maxBarMinutes = Math.max(
    480,
    ...weeklyBars.map((w) => w.totalWorkedMinutes),
  );
  const maxHours = Math.max(8, Math.ceil((maxBarMinutes / 60 + 1) / 4) * 4);
  const maxTotalMinutes = maxHours * 60;
  const ticks = [maxHours, Math.round(maxHours / 2), 0];

  const monthLabel = formatMonthPrefixLabel(monthPrefix, locale);
  const ariaLabel = t.dashboard.m4.weeklyChart.ariaLabel
    .replace('{month}', monthLabel)
    .replace('{total}', fmt(totalMonthMinutes));

  return (
    <section
      aria-labelledby="monthly-weekly-chart-heading"
      className="rounded-2xl bg-white/95 dark:bg-[#141A2E]/95 p-5 sm:p-6 shadow-[0_8px_28px_-12px_rgba(79,107,255,0.12),0_2px_10px_-4px_rgba(19,24,48,0.05)] border border-white/80 dark:border-white/5 flex flex-col justify-between h-full min-w-0"
    >
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 mb-5">
        <div className="min-w-0">
          <h2
            id="monthly-weekly-chart-heading"
            className="text-base sm:text-lg font-semibold text-[#172033] dark:text-white flex items-center gap-2"
          >
            <BarChart3
              className="w-5 h-5 text-[#4F6BFF] dark:text-[#8195FF] shrink-0"
              strokeWidth={2}
            />
            <span>{t.dashboard.m4.weeklyChart.title}</span>
          </h2>
          <p className="mt-1 text-xs sm:text-sm text-[#5D6687] dark:text-slate-400">
            {t.dashboard.m4.weeklyChart.subtitle}
          </p>
        </div>

        <div className="text-xs sm:text-sm text-[#5D6687] dark:text-slate-400 whitespace-nowrap shrink-0 tabular-nums">
          {t.dashboard.m4.weeklyChart.totalLabel}:{' '}
          <span className="font-mono font-semibold text-[#172033] dark:text-white">
            {fmt(totalMonthMinutes)}
          </span>
        </div>
      </div>

      {!hasData ? (
        <div className="flex-1 min-h-[220px] flex flex-col items-center justify-center text-center px-4 py-8 rounded-2xl bg-[#F6F7FC] dark:bg-white/[0.03]">
          <div className="w-11 h-11 rounded-xl bg-[#EEF1FF] dark:bg-[#4F6BFF]/20 flex items-center justify-center mb-3">
            <BarChart3
              className="w-5 h-5 text-[#4F6BFF] dark:text-[#8195FF]"
              strokeWidth={1.9}
            />
          </div>
          <h3 className="text-sm font-semibold text-[#172033] dark:text-white">
            {t.dashboard.m4.weeklyChart.emptyTitle}
          </h3>
          <p className="mt-1 text-xs text-[#5D6687] dark:text-slate-400 max-w-xs leading-relaxed">
            {t.dashboard.m4.weeklyChart.emptyDesc}
          </p>
          <button
            type="button"
            onClick={onOpenAttendance}
            className="mt-4 px-4 py-2 rounded-xl tf-gradient-bg text-white text-xs font-semibold hover:opacity-95 transition-opacity min-h-[38px]"
          >
            {t.dashboard.m4.weeklyChart.emptyAction}
          </button>
        </div>
      ) : (
        <>
          <div className="w-full min-w-0">
            <div className="flex gap-2.5 sm:gap-3 items-stretch">
              <div
                aria-hidden="true"
                className="flex flex-col justify-between pb-10 text-right font-mono tabular-nums text-[11px] text-[#7B8498] dark:text-slate-500 w-9 shrink-0"
              >
                {ticks.map((tick) => (
                  <span key={tick}>{tick}h</span>
                ))}
              </div>

              <div className="flex-1 min-w-0">
                <div
                  role="img"
                  aria-label={ariaLabel}
                  className="relative h-48 sm:h-52 w-full"
                >
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 flex flex-col justify-between"
                  >
                    {ticks.map((tick) => (
                      <div
                        key={`line-${tick}`}
                        className={`w-full border-t ${
                          tick === 0
                            ? 'border-slate-200 dark:border-white/15'
                            : 'border-dashed border-slate-200/80 dark:border-white/10'
                        }`}
                      />
                    ))}
                  </div>

                  <div
                    className="relative z-10 grid h-full items-end gap-2 sm:gap-3 px-0.5 sm:px-2"
                    style={{
                      gridTemplateColumns: `repeat(${weeklyBars.length}, minmax(0, 1fr))`,
                    }}
                  >
                    {weeklyBars.map((week) => {
                      const officePct =
                        (week.officeWorkedMinutes / maxTotalMinutes) * 100;
                      const wfhPct =
                        (week.wfhWorkedMinutes / maxTotalMinutes) * 100;
                      const tooltip = `${t.dashboard.m4.weeklyChart.weekPrefix}${week.weekIndex} (${week.startDateKey} → ${week.endDateKey})${
                        week.isPartial ? ` · ${t.dashboard.m4.weeklyChart.partialWeekTag}` : ''
                      } — ${t.dashboard.m4.weeklyChart.officeSeries}: ${fmt(
                        week.officeWorkedMinutes,
                      )}, ${t.dashboard.m4.weeklyChart.wfhSeries}: ${fmt(
                        week.wfhWorkedMinutes,
                      )}, ${t.dashboard.m4.kpi.totalWorked}: ${fmt(
                        week.totalWorkedMinutes,
                      )}`;

                      return (
                        <div
                          key={week.startDateKey}
                          title={tooltip}
                          className="flex flex-col-reverse items-center justify-start h-full min-w-0"
                        >
                          <div className="flex flex-col-reverse items-stretch w-full max-w-[44px] h-full gap-[2px]">
                            {officePct > 0 && (
                              <div
                                style={{ height: `${Math.max(officePct, 2)}%` }}
                                className="w-full rounded-[5px] bg-gradient-to-t from-[#4F6BFF] to-[#6B82FF] transition-opacity hover:opacity-90 shrink-0"
                              />
                            )}
                            {wfhPct > 0 && (
                              <div
                                style={{ height: `${Math.max(wfhPct, 2)}%` }}
                                className="w-full rounded-[5px] bg-gradient-to-t from-[#0EA5E9] to-[#38BDF8] transition-opacity hover:opacity-90 shrink-0"
                              />
                            )}
                            {week.totalWorkedMinutes > 0 && (
                              <div className="text-center font-mono tabular-nums text-[10px] sm:text-[11px] font-semibold text-[#172033] dark:text-slate-200 leading-tight mb-1 truncate">
                                {formatCompactHours(week.totalWorkedMinutes)}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div
                  className="grid gap-1 sm:gap-2 mt-2 text-center"
                  style={{
                    gridTemplateColumns: `repeat(${weeklyBars.length}, minmax(0, 1fr))`,
                  }}
                >
                  {weeklyBars.map((week) => (
                    <div key={`lbl-${week.startDateKey}`} className="min-w-0">
                      <div className="text-xs font-semibold text-[#172033] dark:text-slate-200 truncate">
                        {t.dashboard.m4.weeklyChart.weekPrefix}
                        {week.weekIndex}
                        {week.isPartial ? '*' : ''}
                      </div>
                      <div className="font-mono tabular-nums text-[10px] text-[#7B8498] dark:text-slate-400 truncate">
                        {formatRangeShort(week.startDay, week.endDay, monthPrefix)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs text-[#5D6687] dark:text-slate-400">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#4F6BFF]" />
                {t.dashboard.m4.weeklyChart.officeSeries}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#38BDF8]" />
                {t.dashboard.m4.weeklyChart.wfhSeries}
              </span>
            </div>

            {weeklyBars.some((w) => w.isPartial) && (
              <span className="text-[11px] text-[#7B8498] dark:text-slate-500">
                * {t.dashboard.m4.weeklyChart.partialWeekTag}
              </span>
            )}
          </div>

          <div className="sr-only">
            <table>
              <caption>{ariaLabel}</caption>
              <thead>
                <tr>
                  <th>Week</th>
                  <th>{t.dashboard.m4.weeklyChart.officeSeries}</th>
                  <th>{t.dashboard.m4.weeklyChart.wfhSeries}</th>
                  <th>{t.dashboard.m4.kpi.totalWorked}</th>
                </tr>
              </thead>
              <tbody>
                {weeklyBars.map((week) => (
                  <tr key={`sr-${week.startDateKey}`}>
                    <td>
                      {t.dashboard.m4.weeklyChart.weekPrefix}
                      {week.weekIndex} ({week.startDateKey} – {week.endDateKey})
                    </td>
                    <td>{fmt(week.officeWorkedMinutes)}</td>
                    <td>{fmt(week.wfhWorkedMinutes)}</td>
                    <td>{fmt(week.totalWorkedMinutes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
