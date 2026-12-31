import { Building2, Laptop } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { AttendanceTabId } from '../../types/navigation';
import {
  formatVietnamFullDate,
  getVietnamDateTimeParts,
} from '../../utils/vietnamTime';
import { DigitalClock } from '../common/DigitalClock';

interface AttendanceVisualCardProps {
  now: Date;
  displayName: string;
  officeStatusText: string;
  wfhStatusText: string;
  onOpenTab: (tab: AttendanceTabId) => void;
}

export function AttendanceVisualCard({
  now,
  displayName,
  officeStatusText,
  wfhStatusText,
  onOpenTab,
}: AttendanceVisualCardProps) {
  const { locale, t } = useI18n();
  const { hour } = getVietnamDateTimeParts(now);
  const greeting =
    hour < 12
      ? t.dashboard.greetings.morning
      : hour < 18
        ? t.dashboard.greetings.afternoon
        : t.dashboard.greetings.evening;

  const headingText = displayName.trim()
    ? `${greeting}, ${displayName.trim()}`
    : greeting;

  return (
    <section
      aria-labelledby="dashboard-welcome-heading"
      className="relative overflow-hidden rounded-3xl bg-white/95 dark:bg-[#141A2E]/95 p-6 sm:p-8 shadow-[0_18px_42px_-16px_rgba(79,107,255,0.18),0_4px_16px_-6px_rgba(19,24,48,0.06)] border border-white/80 dark:border-white/5"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full bg-gradient-to-br from-[#4F6BFF]/18 to-[#8B5CF6]/20 blur-3xl"
      />

      <div className="relative flex flex-col lg:flex-row lg:items-center lg:justify-between gap-8">
        <div className="space-y-5 min-w-0">
          <div>
            <p className="text-sm font-medium text-[#4F6BFF] dark:text-[#8195FF]">
              {formatVietnamFullDate(now, locale)}
            </p>
            <h1
              id="dashboard-welcome-heading"
              className="mt-1.5 text-2xl sm:text-3xl lg:text-[2.1rem] font-bold tracking-tight text-[#172033] dark:text-white leading-tight"
            >
              {headingText}
            </h1>
            <p className="mt-2 text-sm sm:text-[15px] text-[#7B8498] dark:text-slate-400 max-w-xl leading-relaxed">
              {t.dashboard.subtitle}
            </p>
          </div>

          <DigitalClock now={now} size="lg" label={t.dashboard.clockLabel} />
        </div>

        <div className="lg:w-[340px] xl:w-[370px] shrink-0 flex flex-col gap-5 lg:pl-8 lg:border-l border-slate-200/70 dark:border-white/10">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <div className="text-xs font-medium text-[#7B8498] dark:text-slate-400">
                {t.dashboard.officeStatusLabel}
              </div>
              <div className="mt-1 text-base font-display font-semibold text-[#172033] dark:text-white">
                {officeStatusText}
              </div>
            </div>
            <div>
              <div className="text-xs font-medium text-[#7B8498] dark:text-slate-400">
                {t.dashboard.wfhStatusLabel}
              </div>
              <div className="mt-1 text-base font-display font-semibold text-[#172033] dark:text-white">
                {wfhStatusText}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => onOpenTab('office')}
              className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl tf-gradient-bg text-white text-sm font-semibold shadow-[0_10px_24px_-8px_rgba(98,97,249,0.5)] hover:opacity-95 active:scale-[0.99] transition-all whitespace-nowrap min-h-[46px]"
            >
              <Building2 className="w-4 h-4 shrink-0" strokeWidth={2.2} />
              <span>{t.dashboard.openOfficeBtn}</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenTab('wfh')}
              className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#4F6BFF] text-white text-sm font-semibold shadow-[0_10px_24px_-8px_rgba(14,165,233,0.45)] hover:opacity-95 active:scale-[0.99] transition-all whitespace-nowrap min-h-[46px]"
            >
              <Laptop className="w-4 h-4 shrink-0" strokeWidth={2.1} />
              <span>{t.dashboard.openWfhBtn}</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
