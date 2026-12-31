import {
  Building2,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Laptop,
  RotateCcw,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import type { AttendanceTabId } from '../../types/navigation';
import { formatMonthPrefixLabel } from '../../utils/dailyHistory';
import { formatVietnamTimeHHmmss } from '../../utils/vietnamTime';

interface DashboardPeriodBarProps {
  now: Date;
  displayName: string;
  selectedMonthPrefix: string;
  isCurrentMonth: boolean;
  officeStatusText: string;
  wfhStatusText: string;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onSelectMonth: (monthPrefix: string) => void;
  onJumpCurrentMonth: () => void;
  onOpenAttendanceTab: (tab: AttendanceTabId) => void;
}

export function DashboardPeriodBar({
  now,
  displayName,
  selectedMonthPrefix,
  isCurrentMonth,
  officeStatusText,
  wfhStatusText,
  onPrevMonth,
  onNextMonth,
  onSelectMonth,
  onJumpCurrentMonth,
  onOpenAttendanceTab,
}: DashboardPeriodBarProps) {
  const { locale, t } = useI18n();
  const formattedMonth = formatMonthPrefixLabel(selectedMonthPrefix, locale);
  const titleText = displayName.trim()
    ? `${t.dashboard.m4.title} · ${displayName.trim()}`
    : t.dashboard.m4.title;

  return (
    <section
      aria-labelledby="dashboard-page-heading"
      className="relative overflow-hidden rounded-3xl bg-white/95 dark:bg-[#141A2E]/95 p-5 sm:p-6 shadow-[0_18px_42px_-16px_rgba(79,107,255,0.16),0_4px_16px_-6px_rgba(19,24,48,0.05)] border border-white/80 dark:border-white/5"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-24 w-64 h-64 rounded-full bg-gradient-to-br from-[#4F6BFF]/14 to-[#8B5CF6]/16 blur-3xl"
      />

      <div className="relative space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="min-w-0">
            <h1
              id="dashboard-page-heading"
              className="text-2xl sm:text-3xl font-bold tracking-tight text-[#172033] dark:text-white leading-tight truncate"
            >
              {titleText}
            </h1>
            <p className="mt-1 text-sm text-[#5D6687] dark:text-slate-400">
              {t.dashboard.m4.subtitle}
            </p>
          </div>

          <div
            role="group"
            aria-label={t.dashboard.m4.monthPickerLabel}
            className="flex flex-wrap items-center gap-2 shrink-0"
          >
            <div className="inline-flex items-center gap-1 p-1 rounded-2xl bg-[#F2F4FC] dark:bg-white/5">
              <button
                type="button"
                onClick={onPrevMonth}
                aria-label={t.dashboard.m4.prevMonth}
                className="w-10 h-10 rounded-xl flex items-center justify-center text-[#4F5A7B] dark:text-slate-200 hover:bg-white dark:hover:bg-white/10 hover:text-[#4F6BFF] dark:hover:text-white transition-colors shrink-0"
              >
                <ChevronLeft className="w-4 h-4" strokeWidth={2.2} />
              </button>

              <label className="relative flex items-center gap-2 px-2.5 h-10 rounded-xl bg-white dark:bg-[#1B223C] text-[#172033] dark:text-white shadow-sm cursor-pointer">
                <CalendarDays
                  className="w-4 h-4 text-[#4F6BFF] dark:text-[#8195FF] shrink-0"
                  strokeWidth={2}
                />
                <span className="font-display text-sm font-semibold whitespace-nowrap">
                  {formattedMonth}
                </span>
                <input
                  type="month"
                  value={selectedMonthPrefix}
                  aria-label={t.dashboard.m4.monthPickerLabel}
                  onChange={(e) => {
                    if (e.target.value) {
                      onSelectMonth(e.target.value);
                    }
                  }}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                />
              </label>

              <button
                type="button"
                onClick={onNextMonth}
                aria-label={t.dashboard.m4.nextMonth}
                className="w-10 h-10 rounded-xl flex items-center justify-center text-[#4F5A7B] dark:text-slate-200 hover:bg-white dark:hover:bg-white/10 hover:text-[#4F6BFF] dark:hover:text-white transition-colors shrink-0"
              >
                <ChevronRight className="w-4 h-4" strokeWidth={2.2} />
              </button>
            </div>

            <button
              type="button"
              onClick={onJumpCurrentMonth}
              disabled={isCurrentMonth}
              className={`inline-flex items-center gap-1.5 px-3.5 h-12 rounded-2xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                isCurrentMonth
                  ? 'bg-[#F2F4FC] dark:bg-white/5 text-[#8A94B0] dark:text-slate-500 cursor-default'
                  : 'tf-gradient-bg text-white shadow-[0_8px_20px_-8px_rgba(79,107,255,0.55)] hover:opacity-95'
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} />
              <span>{t.dashboard.m4.currentMonthBtn}</span>
            </button>
          </div>
        </div>

        <div className="pt-3.5 border-t border-slate-100 dark:border-white/10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#5D6687] dark:text-slate-400">
            <span className="font-mono tabular-nums font-semibold text-[#172033] dark:text-slate-200">
              {formatVietnamTimeHHmmss(now)} VN
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {t.dashboard.m4.quickActions.officeLabel}:{' '}
              <span className="font-medium text-[#172033] dark:text-slate-200">
                {officeStatusText}
              </span>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {t.dashboard.m4.quickActions.wfhLabel}:{' '}
              <span className="font-medium text-[#172033] dark:text-slate-200">
                {wfhStatusText}
              </span>
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenAttendanceTab('office')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#EEF1FF] dark:bg-[#4F6BFF]/20 text-[#3B55E6] dark:text-[#A5B4FC] hover:bg-[#E2E7FF] dark:hover:bg-[#4F6BFF]/30 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[38px]"
            >
              <Building2 className="w-3.5 h-3.5 shrink-0" strokeWidth={2.1} />
              <span>{t.dashboard.m4.quickActions.openOffice}</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenAttendanceTab('wfh')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#E8F8FE] dark:bg-[#38BDF8]/15 text-[#0369A1] dark:text-[#7DD3FC] hover:bg-[#D5F1FC] dark:hover:bg-[#38BDF8]/25 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[38px]"
            >
              <Laptop className="w-3.5 h-3.5 shrink-0" strokeWidth={2.1} />
              <span>{t.dashboard.m4.quickActions.openWfh}</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
