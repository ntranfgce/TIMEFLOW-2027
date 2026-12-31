import { Search, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  DEFAULT_HISTORY_FILTERS,
  formatMonthPrefixLabel,
  hasActiveHistoryFilters,
  type HistoryConditionFilter,
  type HistoryFilterCriteria,
} from '../../utils/dailyHistory';

interface AttendanceHistoryFiltersProps {
  filters: HistoryFilterCriteria;
  availableMonths: readonly string[];
  resultCount: number;
  onChange: (next: HistoryFilterCriteria) => void;
}

const CONDITION_OPTIONS: readonly HistoryConditionFilter[] = [
  'all',
  'complete',
  'incomplete',
  'ot',
  'review',
];

export function AttendanceHistoryFilters({
  filters,
  availableMonths,
  resultCount,
  onChange,
}: AttendanceHistoryFiltersProps) {
  const { locale, t } = useI18n();
  const isFiltered = hasActiveHistoryFilters(filters);

  const conditionLabel = (id: HistoryConditionFilter): string => {
    switch (id) {
      case 'all':
        return t.attendance.filters.all;
      case 'complete':
        return t.attendance.filters.complete;
      case 'incomplete':
        return t.attendance.filters.incomplete;
      case 'ot':
        return t.attendance.filters.withOt;
      case 'review':
        return t.attendance.filters.needsReview;
    }
  };

  return (
    <div className="mb-5 space-y-3 rounded-2xl bg-[#F6F7FC]/85 dark:bg-white/[0.03] border border-slate-200/60 dark:border-white/10 p-3.5 sm:p-4">
      <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
        <div className="md:col-span-5 relative">
          <Search
            className="w-4 h-4 text-[#7B8498] dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={filters.query}
            onChange={(e) => onChange({ ...filters, query: e.target.value })}
            placeholder={t.attendance.filters.searchPlaceholder}
            aria-label={t.attendance.filters.searchPlaceholder}
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-[#141A2E] border border-slate-200/80 dark:border-white/10 text-xs sm:text-sm text-[#172033] dark:text-white placeholder:text-[#8E96B3] min-h-[38px]"
          />
        </div>

        <div className="md:col-span-3">
          <select
            value={filters.month}
            onChange={(e) => onChange({ ...filters, month: e.target.value })}
            aria-label={t.attendance.filters.monthLabel}
            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#141A2E] border border-slate-200/80 dark:border-white/10 text-xs sm:text-sm text-[#172033] dark:text-white min-h-[38px]"
          >
            <option value="all">{t.attendance.filters.allMonths}</option>
            {availableMonths.map((mp) => (
              <option key={mp} value={mp}>
                {formatMonthPrefixLabel(mp, locale)}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-2">
          <input
            type="date"
            value={filters.dateFrom}
            onChange={(e) => onChange({ ...filters, dateFrom: e.target.value })}
            aria-label={t.attendance.filters.dateFromLabel}
            title={t.attendance.filters.dateFromLabel}
            className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-[#141A2E] border border-slate-200/80 dark:border-white/10 font-mono tabular-nums text-xs text-[#172033] dark:text-white min-h-[38px]"
          />
        </div>

        <div className="md:col-span-2">
          <input
            type="date"
            value={filters.dateTo}
            onChange={(e) => onChange({ ...filters, dateTo: e.target.value })}
            aria-label={t.attendance.filters.dateToLabel}
            title={t.attendance.filters.dateToLabel}
            className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-[#141A2E] border border-slate-200/80 dark:border-white/10 font-mono tabular-nums text-xs text-[#172033] dark:text-white min-h-[38px]"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label={t.attendance.filters.conditionLabel}
        >
          {CONDITION_OPTIONS.map((cond) => {
            const active = filters.condition === cond;
            return (
              <button
                key={cond}
                type="button"
                aria-pressed={active}
                onClick={() => onChange({ ...filters, condition: cond })}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap min-h-[32px] ${
                  active
                    ? 'tf-gradient-bg text-white shadow-sm'
                    : 'bg-white dark:bg-[#141A2E] text-[#5D6687] dark:text-slate-300 border border-slate-200/70 dark:border-white/10 hover:text-[#172033] dark:hover:text-white'
                }`}
              >
                {conditionLabel(cond)}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3 text-xs text-[#7B8498] dark:text-slate-400">
          <span className="font-mono tabular-nums">
            {t.attendance.filters.showingDays.replace('{count}', String(resultCount))}
          </span>
          {isFiltered && (
            <button
              type="button"
              onClick={() => onChange({ ...DEFAULT_HISTORY_FILTERS })}
              className="inline-flex items-center gap-1 font-semibold text-[#4F6BFF] dark:text-[#9CB0FF] hover:underline whitespace-nowrap"
            >
              <X className="w-3.5 h-3.5" />
              <span>{t.attendance.filters.clearBtn}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
