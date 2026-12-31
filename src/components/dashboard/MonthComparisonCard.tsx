import { ArrowDownRight, ArrowUpRight, Minus, Scale } from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  formatSignedDuration,
  formatSignedPercent,
  type ComparisonMetricItem,
  type DashboardMonthComparison,
} from '../../utils/dashboardAdapter';
import { formatMonthPrefixLabel } from '../../utils/dailyHistory';
import { formatMinutesAsDuration } from '../../utils/vietnamTime';

interface MonthComparisonCardProps {
  comparison: DashboardMonthComparison;
}

export function MonthComparisonCard({ comparison }: MonthComparisonCardProps) {
  const { locale, t } = useI18n();
  const prevMonthLabel = formatMonthPrefixLabel(
    comparison.previousMonthPrefix,
    locale,
  );
  const fmt = (min: number) =>
    formatMinutesAsDuration(min, t.common.hoursShort, t.common.minutesShort);

  const renderDelta = (item: ComparisonMetricItem) => {
    const signedDiff = formatSignedDuration(
      item.diffMinutes,
      t.common.hoursShort,
      t.common.minutesShort,
    );
    const signedPct = formatSignedPercent(item.percentChange);

    if (item.status === 'zero_baseline') {
      if (item.diffMinutes === 0) {
        return (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#5D6687] dark:text-slate-400">
            <Minus className="w-3.5 h-3.5 shrink-0" />
            <span>{t.dashboard.m4.comparison.noChange}</span>
          </span>
        );
      }
      return (
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
          <span className="font-mono tabular-nums font-semibold text-[#172033] dark:text-slate-200">
            {signedDiff}
          </span>
          <span className="text-[#7B8498] dark:text-slate-400">
            {t.dashboard.m4.comparison.zeroBaseline}
          </span>
        </div>
      );
    }

    const isPositive = item.diffMinutes > 0;
    const isNegative = item.diffMinutes < 0;
    const Icon = isPositive ? ArrowUpRight : isNegative ? ArrowDownRight : Minus;
    const toneClass = isPositive
      ? 'text-[#4F6BFF] dark:text-[#9CB0FF]'
      : isNegative
        ? 'text-[#5D6687] dark:text-slate-300'
        : 'text-[#7B8498] dark:text-slate-400';

    return (
      <div className={`inline-flex items-center gap-1 text-xs font-mono tabular-nums font-semibold ${toneClass}`}>
        <Icon className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} />
        <span>{signedDiff}</span>
        {signedPct && (
          <span className="font-normal opacity-90">({signedPct})</span>
        )}
      </div>
    );
  };

  return (
    <section
      aria-labelledby="month-comparison-heading"
      className="rounded-2xl bg-white/95 dark:bg-[#141A2E]/95 p-5 sm:p-6 shadow-[0_8px_28px_-12px_rgba(79,107,255,0.12),0_2px_10px_-4px_rgba(19,24,48,0.05)] border border-white/80 dark:border-white/5"
    >
      <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1 mb-4">
        <h2
          id="month-comparison-heading"
          className="text-base sm:text-lg font-semibold text-[#172033] dark:text-white flex items-center gap-2"
        >
          <Scale
            className="w-5 h-5 text-[#4F6BFF] dark:text-[#8195FF] shrink-0"
            strokeWidth={2}
          />
          <span>{t.dashboard.m4.comparison.title}</span>
        </h2>
        <span className="text-xs font-medium text-[#5D6687] dark:text-slate-400">
          {t.dashboard.m4.comparison.vsLabel.replace('{month}', prevMonthLabel)}
        </span>
      </div>

      {!comparison.hasUsablePreviousData ? (
        <div className="rounded-xl bg-[#F6F7FC] dark:bg-white/[0.03] px-4 py-4">
          <div className="text-sm font-semibold text-[#172033] dark:text-slate-200">
            {t.dashboard.m4.comparison.noDataTitle}
          </div>
          <p className="mt-0.5 text-xs text-[#5D6687] dark:text-slate-400 leading-relaxed">
            {t.dashboard.m4.comparison.noDataDesc.replace(
              '{month}',
              prevMonthLabel,
            )}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:gap-x-6 sm:gap-y-4 divide-slate-100 dark:divide-white/10">
          {comparison.items.map((item) => (
            <div
              key={item.key}
              className="py-3 sm:py-1 first:pt-0 last:pb-0 sm:first:pt-1 sm:last:pb-1 space-y-1 min-w-0"
            >
              <div className="text-xs font-medium text-[#5D6687] dark:text-slate-400">
                {t.dashboard.m4.comparison.metrics[item.key]}
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-mono tabular-nums text-lg font-bold text-[#172033] dark:text-white">
                  {fmt(item.currentMinutes)}
                </span>
                <span className="font-mono tabular-nums text-[11px] text-[#7B8498] dark:text-slate-400 whitespace-nowrap">
                  {t.dashboard.m4.comparison.previousLabel}:{' '}
                  {fmt(item.previousMinutes)}
                </span>
              </div>
              <div>{renderDelta(item)}</div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
