import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { WeekdayKey } from '../../types/navigation';
import type {
  CalendarModeFilter,
  DailyCombinedOverview,
} from '../../utils/dailyHistory';
import {
  buildMonthGrid,
  formatMonthYear,
  ORDERED_WEEKDAYS,
} from '../../utils/date';
import { formatMinutesAsDuration } from '../../utils/vietnamTime';

export type CalendarHighlightFilter = 'all' | 'ot' | 'incomplete' | 'review';

interface MonthCalendarProps {
  year: number;
  monthIndex: number;
  todayDateKey: string;
  selectedDateKey: string;
  workingDays: readonly WeekdayKey[];
  overviewMap: ReadonlyMap<string, DailyCombinedOverview>;
  modeFilter: CalendarModeFilter;
  highlightFilter: CalendarHighlightFilter;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onJumpToday: () => void;
  onSelectDateKey: (dateKey: string) => void;
}

export function MonthCalendar({
  year,
  monthIndex,
  todayDateKey,
  selectedDateKey,
  workingDays,
  overviewMap,
  modeFilter,
  highlightFilter,
  onPrevMonth,
  onNextMonth,
  onJumpToday,
  onSelectDateKey,
}: MonthCalendarProps) {
  const { locale, t } = useI18n();
  const cells = buildMonthGrid(year, monthIndex, todayDateKey);
  const workingDaySet = new Set(workingDays);

  const fmtCompact = (min: number) =>
    formatMinutesAsDuration(min, t.common.hoursShort, t.common.minutesShort);

  const matchesHighlight = (
    overview: DailyCombinedOverview | undefined,
    showOffice: boolean,
    showWfh: boolean,
  ): boolean => {
    if (highlightFilter === 'all') {
      return true;
    }
    if (!overview) {
      return false;
    }
    if (highlightFilter === 'ot') {
      if (modeFilter === 'office') {
        return overview.officeOtMinutes > 0;
      }
      if (modeFilter === 'wfh') {
        return overview.remoteOtMinutes > 0;
      }
      return overview.hasOt;
    }
    if (highlightFilter === 'incomplete') {
      if (modeFilter === 'office') {
        return Boolean(overview.office?.hasIncomplete);
      }
      if (modeFilter === 'wfh') {
        return Boolean(overview.wfh?.hasIncomplete);
      }
      return overview.hasIncomplete;
    }
    if (highlightFilter === 'review') {
      if (modeFilter === 'office') {
        return Boolean(
          overview.office?.needsReview || overview.overlapWarnings.length > 0,
        );
      }
      if (modeFilter === 'wfh') {
        return Boolean(
          overview.wfh?.needsReview || overview.overlapWarnings.length > 0,
        );
      }
      return overview.needsReview;
    }
    return showOffice || showWfh;
  };

  return (
    <section
      aria-label={t.calendar.title}
      className="rounded-2xl bg-white/95 dark:bg-[#141A2E]/95 p-4 sm:p-6 shadow-[0_8px_28px_-12px_rgba(79,107,255,0.12),0_2px_10px_-4px_rgba(19,24,48,0.05)] border border-white/80 dark:border-white/5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onPrevMonth}
            aria-label={t.calendar.prevMonth}
            className="w-10 h-10 rounded-xl bg-[#F3F5FC] dark:bg-white/10 text-[#172033] dark:text-white flex items-center justify-center hover:bg-[#E7EBF8] dark:hover:bg-white/15 transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <h2 className="font-display text-lg sm:text-xl font-bold text-[#172033] dark:text-white min-w-[155px] sm:min-w-[175px] text-center">
            {formatMonthYear(year, monthIndex, locale)}
          </h2>
          <button
            type="button"
            onClick={onNextMonth}
            aria-label={t.calendar.nextMonth}
            className="w-10 h-10 rounded-xl bg-[#F3F5FC] dark:bg-white/10 text-[#172033] dark:text-white flex items-center justify-center hover:bg-[#E7EBF8] dark:hover:bg-white/15 transition-colors"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <button
          type="button"
          onClick={onJumpToday}
          className="px-4 py-2 rounded-xl bg-[#EEF1FF] dark:bg-[#4F6BFF]/20 text-[#4F6BFF] dark:text-[#A0B0FF] text-xs font-semibold hover:bg-[#E2E7FF] dark:hover:bg-[#4F6BFF]/30 transition-colors whitespace-nowrap min-h-[40px]"
        >
          {t.calendar.jumpToday}
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 sm:gap-2 mb-2 text-center">
        {ORDERED_WEEKDAYS.map((day) => {
          const isDayOff = !workingDaySet.has(day);
          return (
            <div
              key={day}
              className={`py-2 text-xs font-semibold ${
                isDayOff
                  ? 'text-[#8B5CF6] dark:text-[#B191FF]'
                  : 'text-[#7B8498] dark:text-slate-400'
              }`}
            >
              {t.common.weekdaysShort[day]}
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-7 gap-1 sm:gap-2" role="grid">
        {cells.map((cell) => {
          const overview = overviewMap.get(cell.dateKey);
          const isSelected = cell.dateKey === selectedDateKey;
          const isDayOff = overview
            ? !overview.isWorkingDay
            : !workingDaySet.has(cell.weekdayKey);
          const marker = overview?.marker ?? null;

          const hasOffice = Boolean(overview?.hasOffice);
          const hasWfh = Boolean(overview?.hasWfh);

          const showOffice = hasOffice && modeFilter !== 'wfh';
          const showWfh = hasWfh && modeFilter !== 'office';
          const isMixedVisible = showOffice && showWfh;

          const hasIncomplete =
            modeFilter === 'office'
              ? Boolean(overview?.office?.hasIncomplete)
              : modeFilter === 'wfh'
                ? Boolean(overview?.wfh?.hasIncomplete)
                : Boolean(overview?.hasIncomplete);

          const needsReview =
            modeFilter === 'office'
              ? Boolean(
                  overview?.office?.needsReview ||
                    (overview && overview.hasOffice && overview.overlapWarnings.length > 0),
                )
              : modeFilter === 'wfh'
                ? Boolean(
                    overview?.wfh?.needsReview ||
                      (overview && overview.hasWfh && overview.overlapWarnings.length > 0),
                  )
                : Boolean(overview?.needsReview);

          const displayWorkedMinutes =
            modeFilter === 'office'
              ? overview?.office?.actualWorkedMinutes ?? 0
              : modeFilter === 'wfh'
                ? overview?.wfh?.actualWorkedMinutes ?? 0
                : overview?.totalActualWorkedMinutes ?? 0;

          const displayOtMinutes =
            modeFilter === 'office'
              ? overview?.officeOtMinutes ?? 0
              : modeFilter === 'wfh'
                ? overview?.remoteOtMinutes ?? 0
                : overview?.totalOtMinutes ?? 0;

          const matchesMode =
            modeFilter === 'all' ||
            (modeFilter === 'office' && hasOffice) ||
            (modeFilter === 'wfh' && hasWfh);

          const isFilterActive =
            modeFilter !== 'all' || highlightFilter !== 'all';
          const isHighlighted =
            matchesMode && matchesHighlight(overview, showOffice, showWfh);
          const isDimmed =
            isFilterActive && cell.inCurrentMonth && !isHighlighted && !isSelected;

          let cellStyleClass =
            'text-[#172033] dark:text-slate-100 hover:bg-[#F1F3FC] dark:hover:bg-white/10';
          if (!cell.inCurrentMonth) {
            cellStyleClass =
              'text-[#A1A8C3] dark:text-slate-600 hover:bg-[#F5F7FC] dark:hover:bg-white/5';
          } else if (cell.isToday) {
            cellStyleClass =
              'tf-gradient-bg text-white font-bold shadow-[0_8px_18px_-8px_rgba(79,107,255,0.6)]';
          } else if (isSelected) {
            cellStyleClass =
              'bg-[#172033] dark:bg-white text-white dark:text-[#172033] font-bold';
          } else if (marker?.kind === 'holiday') {
            cellStyleClass =
              'bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-500/20';
          } else if (marker?.kind === 'leave') {
            cellStyleClass =
              'bg-violet-50 dark:bg-[#8B5CF6]/15 text-[#6D3BE2] dark:text-[#C5AEFF] hover:bg-violet-100 dark:hover:bg-[#8B5CF6]/25';
          } else if (isMixedVisible) {
            cellStyleClass =
              'bg-gradient-to-br from-[#EEF1FF] to-[#E8F8FE] dark:from-[#4F6BFF]/20 dark:to-[#38BDF8]/15 text-[#172033] dark:text-white hover:opacity-90';
          } else if (showOffice) {
            cellStyleClass =
              'bg-[#EEF1FF]/70 dark:bg-[#4F6BFF]/15 text-[#172033] dark:text-white hover:bg-[#E4E9FF] dark:hover:bg-[#4F6BFF]/25';
          } else if (showWfh) {
            cellStyleClass =
              'bg-[#E8F8FE]/80 dark:bg-[#38BDF8]/12 text-[#172033] dark:text-white hover:bg-[#DCF3FD] dark:hover:bg-[#38BDF8]/20';
          } else if (isDayOff) {
            cellStyleClass =
              'bg-[#F7F6FC] dark:bg-white/[0.03] text-[#7B8498] dark:text-slate-400 hover:bg-[#EFEFFB] dark:hover:bg-white/10';
          }

          return (
            <button
              key={cell.dateKey}
              type="button"
              onClick={() => onSelectDateKey(cell.dateKey)}
              aria-pressed={isSelected}
              aria-current={cell.isToday ? 'date' : undefined}
              data-date-key={cell.dateKey}
              className={`relative min-h-[48px] sm:min-h-[78px] rounded-xl p-1 sm:p-2 flex flex-col items-center sm:items-stretch justify-between font-mono tabular-nums text-sm transition-all duration-150 ${cellStyleClass} ${
                isDimmed ? 'opacity-35' : ''
              } ${
                isSelected && !cell.isToday
                  ? 'ring-2 ring-[#4F6BFF]/50 ring-offset-2 ring-offset-white dark:ring-offset-[#141A2E]'
                  : ''
              } ${
                isSelected && cell.isToday
                  ? 'ring-2 ring-[#8B5CF6]/55 ring-offset-2 ring-offset-white dark:ring-offset-[#141A2E]'
                  : ''
              }`}
            >
              <div className="flex items-center justify-center sm:justify-between gap-1 w-full">
                <span className="text-xs sm:text-sm leading-none">
                  {cell.dayNumber}
                </span>

                {/* Desktop status dots */}
                <span
                  aria-hidden="true"
                  className="hidden sm:flex items-center gap-1"
                >
                  {showOffice && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        cell.isToday || isSelected
                          ? 'bg-white dark:bg-[#4F6BFF]'
                          : 'bg-[#4F6BFF]'
                      }`}
                    />
                  )}
                  {showWfh && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        cell.isToday || isSelected
                          ? 'bg-[#7DD3FC] dark:bg-[#0284C7]'
                          : 'bg-[#38BDF8]'
                      }`}
                    />
                  )}
                  {hasIncomplete && (
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                  )}
                  {needsReview && !hasIncomplete && (
                    <span className="w-1.5 h-1.5 rounded-full bg-orange-500" />
                  )}
                  {!showOffice && !showWfh && marker && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        marker.kind === 'holiday'
                          ? 'bg-rose-500'
                          : 'bg-[#8B5CF6]'
                      }`}
                    />
                  )}
                </span>
              </div>

              {/* Desktop compact worked duration & OT indicator */}
              {(displayWorkedMinutes > 0 || displayOtMinutes > 0) && (
                <div className="hidden sm:flex flex-col items-start gap-0.5 text-[10px] leading-tight mt-auto w-full overflow-hidden">
                  {displayWorkedMinutes > 0 && (
                    <span
                      className={`truncate font-semibold ${
                        cell.isToday || isSelected
                          ? 'text-white/95 dark:text-[#172033]'
                          : 'text-[#172033] dark:text-slate-100'
                      }`}
                    >
                      {fmtCompact(displayWorkedMinutes)}
                    </span>
                  )}
                  {displayOtMinutes > 0 && (
                    <span
                      className={`truncate font-semibold ${
                        cell.isToday || isSelected
                          ? 'text-[#E0E7FF] dark:text-[#4F6BFF]'
                          : modeFilter === 'wfh'
                            ? 'text-[#0284C7] dark:text-[#7DD3FC]'
                            : 'text-[#6D3BE2] dark:text-[#C5AEFF]'
                      }`}
                    >
                      +{fmtCompact(displayOtMinutes)} OT
                    </span>
                  )}
                </div>
              )}

              {/* Desktop fallback label for incomplete / manual marker with 0 worked mins */}
              {displayWorkedMinutes === 0 &&
                displayOtMinutes === 0 &&
                (hasIncomplete || marker) && (
                  <div className="hidden sm:block text-[10px] font-sans font-medium truncate text-left w-full mt-auto opacity-85">
                    {hasIncomplete
                      ? t.common.status.incomplete
                      : marker?.label ||
                        (marker?.kind === 'holiday'
                          ? t.calendar.markerKindHoliday
                          : t.calendar.markerKindLeave)}
                  </div>
                )}

              {/* Mobile status dots */}
              {(showOffice || showWfh || hasIncomplete || needsReview || marker) && (
                <span
                  aria-hidden="true"
                  className="sm:hidden mt-1 flex items-center justify-center gap-0.5"
                >
                  {showOffice && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        cell.isToday || isSelected
                          ? 'bg-white dark:bg-[#4F6BFF]'
                          : 'bg-[#4F6BFF]'
                      }`}
                    />
                  )}
                  {showWfh && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        cell.isToday || isSelected
                          ? 'bg-[#7DD3FC] dark:bg-[#0284C7]'
                          : 'bg-[#38BDF8]'
                      }`}
                    />
                  )}
                  {hasIncomplete && (
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                  )}
                  {needsReview && !hasIncomplete && (
                    <span className="w-1.5 h-1.5 rounded-full bg-orange-500" />
                  )}
                  {!showOffice && !showWfh && marker && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        marker.kind === 'holiday'
                          ? 'bg-rose-500'
                          : 'bg-[#8B5CF6]'
                      }`}
                    />
                  )}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}
