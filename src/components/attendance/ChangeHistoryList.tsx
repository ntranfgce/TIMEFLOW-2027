import { AlertTriangle, History, SlidersHorizontal } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { ChangeTimelineEntry } from '../../utils/dailyHistory';
import {
  formatMinutesAsDuration,
  formatVietnamDateTime,
  formatVietnamShortDate,
} from '../../utils/vietnamTime';

interface ChangeHistoryListProps {
  entries: readonly ChangeTimelineEntry[];
  compact?: boolean;
}

/**
 * Renders strictly authentic stored edit and manual OT adjustment history.
 * Never fabricates entries or hides unresolved warnings.
 */
export function ChangeHistoryList({
  entries,
  compact = false,
}: ChangeHistoryListProps) {
  const { locale, t } = useI18n();
  const fmt = (min: number) =>
    formatMinutesAsDuration(min, t.common.hoursShort, t.common.minutesShort);

  const formatDiffValue = (field: string, value: string): string => {
    if (!value) {
      return t.attendance.daily.emptyValue;
    }
    if (field === 'businessDate' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return formatVietnamShortDate(value, locale);
    }
    return value;
  };

  if (entries.length === 0) {
    return (
      <p className="text-xs text-[#7B8498] dark:text-slate-400">
        {t.attendance.daily.historyEmpty}
      </p>
    );
  }

  return (
    <ul className="space-y-2">
      {entries.map((entry) => {
        const isAdj = entry.kind === 'adjustment';
        const isOffice = entry.recordType === 'office';
        return (
          <li
            key={`${entry.kind}-${entry.id}`}
            className={`rounded-xl bg-[#F6F7FC] dark:bg-white/[0.03] ${
              compact ? 'p-2.5' : 'p-3'
            } text-xs space-y-1.5 border border-slate-100 dark:border-white/5`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#172033] dark:text-white">
                {isAdj ? (
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#8B5CF6] shrink-0" />
                ) : (
                  <History className="w-3.5 h-3.5 text-[#4F6BFF] shrink-0" />
                )}
                <span>
                  {isAdj
                    ? t.attendance.daily.adjustmentEntryLabel
                    : t.attendance.daily.correctionEntryLabel}
                </span>
                <span
                  className={`font-medium ${
                    isOffice
                      ? 'text-[#4F6BFF] dark:text-[#9CB0FF]'
                      : 'text-[#0284C7] dark:text-[#7DD3FC]'
                  }`}
                >
                  · {isOffice ? t.attendance.daily.officeTypeTag : t.attendance.daily.wfhTypeTag}
                </span>
              </span>
              <span className="font-mono tabular-nums text-[11px] text-[#7B8498] dark:text-slate-400">
                {formatVietnamDateTime(entry.timestamp, locale)}
              </span>
            </div>

            {isAdj ? (
              <div className="space-y-1 text-[#5D6687] dark:text-slate-300">
                <div className="font-mono tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-semibold text-[#6E40E8] dark:text-[#C5AEFF]">
                    -{fmt(entry.offsetMinutes ?? 0)}
                  </span>
                  {typeof entry.originalOtSnapshotMinutes === 'number' && (
                    <span className="font-sans text-[#7B8498] dark:text-slate-400">
                      ({t.attendance.daily.snapshotLabel}:{' '}
                      {fmt(entry.originalOtSnapshotMinutes)})
                    </span>
                  )}
                  {entry.adjustmentNeedsReview && (
                    <span className="inline-flex items-center gap-1 font-sans font-medium text-amber-700 dark:text-amber-400">
                      <AlertTriangle className="w-3 h-3 shrink-0" />
                      {t.attendance.daily.reviewStatusNeeded}
                    </span>
                  )}
                </div>
              </div>
            ) : entry.diffs && entry.diffs.length > 0 ? (
              <ul className="space-y-0.5 text-[#5D6687] dark:text-slate-300">
                {entry.diffs.map((diff, idx) => (
                  <li key={`${entry.id}-${diff.field}-${idx}`} className="font-mono tabular-nums">
                    <span className="font-sans font-medium text-[#7B8498] dark:text-slate-400">
                      {t.attendance.daily.changeFields[diff.field]}:
                    </span>{' '}
                    <span className="line-through opacity-75">
                      {formatDiffValue(diff.field, diff.before)}
                    </span>{' '}
                    →{' '}
                    <span className="font-semibold text-[#172033] dark:text-white">
                      {formatDiffValue(diff.field, diff.after)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}

            {entry.reason ? (
              <p className="text-[#5D6687] dark:text-slate-300 italic">
                “{entry.reason}”
              </p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
