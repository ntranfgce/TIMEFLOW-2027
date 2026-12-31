import { AlertTriangle, CalendarDays, ClipboardList } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { DashboardDataWarnings } from '../../utils/dashboardAdapter';

interface DataWarningsBannerProps {
  warnings: DashboardDataWarnings;
  onOpenCalendar: () => void;
  onOpenAttendance: () => void;
}

export function DataWarningsBanner({
  warnings,
  onOpenCalendar,
  onOpenAttendance,
}: DataWarningsBannerProps) {
  const { t } = useI18n();

  if (!warnings.hasWarnings) {
    return null;
  }

  const parts: string[] = [];
  if (warnings.incompleteDayCount > 0) {
    parts.push(
      t.dashboard.m4.warnings.incompleteCount.replace(
        '{count}',
        String(warnings.incompleteDayCount),
      ),
    );
  }
  if (warnings.reviewDayCount > 0) {
    parts.push(
      t.dashboard.m4.warnings.reviewCount.replace(
        '{count}',
        String(warnings.reviewDayCount),
      ),
    );
  }
  if (warnings.overlapDayCount > 0) {
    parts.push(
      t.dashboard.m4.warnings.overlapCount.replace(
        '{count}',
        String(warnings.overlapDayCount),
      ),
    );
  }

  return (
    <section
      role="status"
      aria-labelledby="dashboard-warnings-heading"
      className="rounded-2xl bg-amber-50/90 dark:bg-amber-500/10 border border-amber-200/90 dark:border-amber-400/25 px-4 py-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
    >
      <div className="flex items-start gap-3 min-w-0">
        <AlertTriangle
          className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5"
          strokeWidth={2}
        />
        <div className="min-w-0">
          <h2
            id="dashboard-warnings-heading"
            className="text-sm font-semibold text-amber-950 dark:text-amber-100"
          >
            {t.dashboard.m4.warnings.title}
          </h2>
          <p className="mt-0.5 text-xs text-amber-900/90 dark:text-amber-200/90 tabular-nums">
            {parts.join(' · ')}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onOpenCalendar}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-[#1B223C] text-amber-900 dark:text-amber-100 border border-amber-200 dark:border-amber-400/30 hover:bg-amber-100/60 dark:hover:bg-amber-500/20 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[38px]"
        >
          <CalendarDays className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
          <span>{t.dashboard.m4.warnings.openCalendarBtn}</span>
        </button>

        <button
          type="button"
          onClick={onOpenAttendance}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-600 dark:bg-amber-500 text-white hover:bg-amber-700 dark:hover:bg-amber-400 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[38px]"
        >
          <ClipboardList className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
          <span>{t.dashboard.m4.warnings.openAttendanceBtn}</span>
        </button>
      </div>
    </section>
  );
}
