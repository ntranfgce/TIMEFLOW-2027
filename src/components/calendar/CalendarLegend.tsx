import { useI18n } from '../../i18n';

export function CalendarLegend() {
  const { t } = useI18n();

  const items = [
    { key: 'office', label: t.calendar.legend.office, dotClass: 'bg-[#4F6BFF]' },
    { key: 'wfh', label: t.calendar.legend.wfh, dotClass: 'bg-[#38BDF8]' },
    {
      key: 'both',
      label: t.calendar.legend.both,
      dotClass: 'bg-gradient-to-r from-[#4F6BFF] to-[#38BDF8]',
    },
    {
      key: 'incomplete',
      label: t.calendar.legend.incomplete,
      dotClass: 'bg-amber-500',
    },
    {
      key: 'review',
      label: t.calendar.legend.review,
      dotClass: 'bg-orange-500',
    },
    {
      key: 'holiday',
      label: t.calendar.legend.holiday,
      dotClass: 'bg-rose-500',
    },
    {
      key: 'leave',
      label: t.calendar.legend.leave,
      dotClass: 'bg-[#8B5CF6]',
    },
    {
      key: 'dayOff',
      label: t.calendar.legend.dayOff,
      dotClass: 'bg-slate-300 dark:bg-slate-600',
    },
  ];

  return (
    <div className="pt-5 border-t border-slate-100 dark:border-white/10">
      <h3 className="text-xs font-semibold text-[#7B8498] dark:text-slate-400 mb-3">
        {t.calendar.legendTitle}
      </h3>
      <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-x-4 gap-y-2.5">
        {items.map((item) => (
          <li
            key={item.key}
            className="flex items-center gap-2 text-xs text-[#172033] dark:text-slate-200"
          >
            <span
              aria-hidden="true"
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${item.dotClass}`}
            />
            <span className="truncate">{item.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
