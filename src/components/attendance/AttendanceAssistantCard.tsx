import { AlertTriangle, CheckCircle2, Sparkles } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { AttendanceAssistantItem } from '../../utils/sessionValidation';
import {
  formatVietnamShortDate,
  formatVietnamTimeHHmm,
} from '../../utils/vietnamTime';

interface AttendanceAssistantCardProps {
  items: readonly AttendanceAssistantItem[];
  onInspectItem: (item: AttendanceAssistantItem) => void;
}

export function AttendanceAssistantCard({
  items,
  onInspectItem,
}: AttendanceAssistantCardProps) {
  const { locale, t } = useI18n();

  if (items.length === 0) {
    return (
      <section
        aria-label={t.attendance.assistant.title}
        className="rounded-2xl bg-white/85 dark:bg-[#141A2E]/85 border border-white/80 dark:border-white/5 px-4 py-3 flex items-center gap-2.5 text-xs text-[#5D6687] dark:text-slate-300"
      >
        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
        <span className="font-medium text-[#172033] dark:text-white">
          {t.attendance.assistant.title}:
        </span>
        <span>{t.attendance.assistant.allClear}</span>
      </section>
    );
  }

  const getTypeLabel = (type: AttendanceAssistantItem['recordType']) =>
    type === 'office'
      ? t.attendance.daily.officeTypeTag
      : type === 'wfh'
        ? t.attendance.daily.wfhTypeTag
        : `${t.attendance.daily.officeTypeTag} / ${t.attendance.daily.wfhTypeTag}`;

  const getDescription = (item: AttendanceAssistantItem) => {
    const dateLabel = formatVietnamShortDate(item.dateKey, locale);
    switch (item.kind) {
      case 'missing_checkout':
        return {
          title: t.attendance.assistant.items.missingCheckoutTitle,
          detail: t.attendance.assistant.items.missingCheckoutDesc
            .replace('{type}', getTypeLabel(item.recordType))
            .replace('{date}', dateLabel)
            .replace(
              '{time}',
              item.checkInAt ? formatVietnamTimeHHmm(item.checkInAt) : '--:--',
            ),
          action: t.attendance.assistant.items.missingCheckoutAction,
        };
      case 'invalid_range':
        return {
          title: t.attendance.assistant.items.invalidRangeTitle,
          detail: t.attendance.assistant.items.invalidRangeDesc
            .replace('{type}', getTypeLabel(item.recordType))
            .replace('{date}', dateLabel),
          action: t.attendance.assistant.items.invalidRangeAction,
        };
      case 'adjustment_review':
        return {
          title: t.attendance.assistant.items.adjustmentReviewTitle,
          detail: t.attendance.assistant.items.adjustmentReviewDesc.replace(
            '{date}',
            dateLabel,
          ),
          action: t.attendance.assistant.items.adjustmentReviewAction,
        };
      case 'overlap':
      default:
        return {
          title: t.attendance.assistant.items.overlapTitle,
          detail: t.attendance.assistant.items.overlapDesc
            .replace('{date}', dateLabel)
            .replace('{minutes}', String(item.overlapMinutes ?? 0)),
          action: t.attendance.assistant.items.overlapAction,
        };
    }
  };

  return (
    <section
      aria-label={t.attendance.assistant.title}
      className="rounded-2xl bg-white/95 dark:bg-[#141A2E]/95 border border-amber-200/80 dark:border-amber-500/25 shadow-[0_8px_24px_-14px_rgba(245,158,11,0.18)] p-4 sm:p-5 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-[#172033] dark:text-white flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[#8B5CF6] shrink-0" />
          <span>{t.attendance.assistant.title}</span>
        </h2>
        <span className="text-xs font-medium text-amber-700 dark:text-amber-300">
          {t.attendance.assistant.countLabel.replace('{count}', String(items.length))}
        </span>
      </div>

      <p className="text-xs text-[#7B8498] dark:text-slate-400">
        {t.attendance.assistant.readOnlyNote}
      </p>

      <ul className="divide-y divide-slate-100 dark:divide-white/10">
        {items.slice(0, 6).map((item) => {
          const copy = getDescription(item);
          return (
            <li
              key={item.id}
              className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertTriangle
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    item.severity === 'high'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-[#8B5CF6] dark:text-[#C5AEFF]'
                  }`}
                />
                <div className="min-w-0 text-xs">
                  <div className="font-semibold text-[#172033] dark:text-white">
                    {copy.title}
                  </div>
                  <p className="mt-0.5 text-[#5D6687] dark:text-slate-300 leading-relaxed">
                    {copy.detail}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onInspectItem(item)}
                className="px-3 py-1.5 rounded-xl bg-[#F3F5FC] dark:bg-white/10 text-xs font-semibold text-[#4F6BFF] dark:text-[#9CB0FF] hover:bg-[#E7EBF8] dark:hover:bg-white/15 transition-colors whitespace-nowrap self-start sm:self-center shrink-0 min-h-[34px]"
              >
                {copy.action}
              </button>
            </li>
          );
        })}
      </ul>
      {items.length > 6 && (
        <p className="text-[11px] text-[#7B8498] dark:text-slate-400">
          {t.attendance.assistant.moreCountLabel.replace(
            '{count}',
            String(items.length - 6),
          )}
        </p>
      )}
    </section>
  );
}
