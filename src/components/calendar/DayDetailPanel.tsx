import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CalendarDays,
  Clock,
  History,
  Laptop,
  Pencil,
  Plus,
  SlidersHorizontal,
  Tag,
} from 'lucide-react';
import type {
  DayMarkerKind,
  DayMarkerRecord,
  OfficeAttendanceRecord,
  WfhAttendanceRecord,
} from '../../db';
import { useI18n } from '../../i18n';
import type { ServiceResult } from '../../services/attendanceService';
import {
  buildDayChangeTimeline,
  type DailyCombinedOverview,
} from '../../utils/dailyHistory';
import {
  formatMinutesAsDuration,
  formatVietnamDateKeyFull,
  formatVietnamDateTime,
  formatVietnamTimeHHmm,
  getVietnamWeekdayKey,
} from '../../utils/vietnamTime';
import { getSessionOriginKinds } from '../../utils/sessionValidation';
import { ChangeHistoryList } from '../attendance/ChangeHistoryList';
import { CalendarLegend } from './CalendarLegend';

interface DayDetailPanelProps {
  selectedDateKey: string;
  overview: DailyCombinedOverview;
  onEditSession: (record: OfficeAttendanceRecord | WfhAttendanceRecord) => void;
  onAddSession?: (dateKey: string) => void;
  onSaveMarker: (
    date: string,
    kind: DayMarkerKind,
    label: string,
  ) => Promise<ServiceResult<DayMarkerRecord>>;
  onClearMarker: (date: string) => Promise<ServiceResult<string>>;
  onToast: (message: string) => void;
}

export function DayDetailPanel({
  selectedDateKey,
  overview,
  onEditSession,
  onAddSession,
  onSaveMarker,
  onClearMarker,
  onToast,
}: DayDetailPanelProps) {
  const { locale, t } = useI18n();
  const weekday = getVietnamWeekdayKey(selectedDateKey);
  const { office, wfh, marker, schedule, isWorkingDay, overlapWarnings } =
    overview;

  const [markerKind, setMarkerKind] = useState<DayMarkerKind>(
    marker?.kind ?? 'holiday',
  );
  const [markerLabel, setMarkerLabel] = useState<string>(marker?.label ?? '');

  useEffect(() => {
    setMarkerKind(marker?.kind ?? 'holiday');
    setMarkerLabel(marker?.label ?? '');
  }, [selectedDateKey, marker]);

  const fmt = (min: number) =>
    formatMinutesAsDuration(min, t.common.hoursShort, t.common.minutesShort);

  const scheduleLabel =
    weekday === 'sun'
      ? t.common.status.dayOff
      : weekday === 'sat'
        ? `${schedule.saturdayStart} – ${schedule.saturdayEnd}`
        : `${schedule.weekdayStart} – ${schedule.weekdayEnd}`;

  const timeline = buildDayChangeTimeline(
    office?.sessions ?? [],
    wfh?.sessions ?? [],
  );

  const handleSaveMarker = async () => {
    const res = await onSaveMarker(selectedDateKey, markerKind, markerLabel);
    if (res.ok) {
      onToast(t.calendar.markerSavedToast);
    } else {
      onToast(t.common.errors[res.error.code]);
    }
  };

  const handleClearMarker = async () => {
    const res = await onClearMarker(selectedDateKey);
    if (res.ok) {
      onToast(t.calendar.markerClearedToast);
    } else {
      onToast(t.common.errors[res.error.code]);
    }
  };

  return (
    <aside
      aria-labelledby="day-detail-heading"
      className="rounded-2xl bg-white/95 dark:bg-[#141A2E]/95 p-5 sm:p-6 shadow-[0_8px_28px_-12px_rgba(79,107,255,0.12),0_2px_10px_-4px_rgba(19,24,48,0.05)] border border-white/80 dark:border-white/5 flex flex-col justify-between gap-6 h-full"
    >
      <div className="space-y-5">
        {/* Heading */}
        <div>
          <h2
            id="day-detail-heading"
            className="text-lg font-semibold text-[#172033] dark:text-white flex items-center gap-2"
          >
            <CalendarDays className="w-5 h-5 text-[#4F6BFF]" strokeWidth={2} />
            <span>{t.calendar.detailTitle}</span>
          </h2>
          <p className="mt-2 text-base font-display font-bold text-[#172033] dark:text-white">
            {formatVietnamDateKeyFull(selectedDateKey, locale)}
          </p>
          <p className="mt-1 text-xs font-medium text-[#7B8498] dark:text-slate-400">
            {marker
              ? `${marker.kind === 'holiday' ? t.common.status.holiday : t.common.status.leave}${marker.label ? ` · ${marker.label}` : ''}`
              : isWorkingDay
                ? t.calendar.dayTypeWorking
                : t.calendar.dayTypeOff}
          </p>
          {onAddSession && (
            <button
              type="button"
              onClick={() => onAddSession(selectedDateKey)}
              className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F3F5FC] dark:bg-white/10 text-xs font-semibold text-[#4F6BFF] dark:text-[#9CB0FF] hover:bg-[#E7EBF8] dark:hover:bg-white/15 transition-colors whitespace-nowrap min-h-[34px]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t.attendance.manual.addForDateBtn}</span>
            </button>
          )}
        </div>

        {/* Schedule + Daily total */}
        <div className="space-y-2 py-3 border-y border-slate-100 dark:border-white/10 text-xs">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[#7B8498] dark:text-slate-400 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 shrink-0" />
              {t.calendar.detailScheduleLabel}
            </span>
            <span className="font-mono tabular-nums font-medium text-[#172033] dark:text-white">
              {scheduleLabel}
            </span>
          </div>

          {(overview.hasOffice || overview.hasWfh) && (
            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-[#7B8498] dark:text-slate-400">
                {t.calendar.dayTotalLabel}
              </span>
              <span className="font-mono tabular-nums font-bold text-[#172033] dark:text-white">
                {fmt(overview.totalActualWorkedMinutes)}
                {overview.totalOtMinutes > 0
                  ? ` · +${fmt(overview.totalOtMinutes)} OT`
                  : ''}
              </span>
            </div>
          )}
        </div>

        {/* Warnings */}
        {(overview.hasIncomplete ||
          overview.office?.hasInvalidRange ||
          overview.wfh?.hasInvalidRange ||
          overview.office?.adjustmentNeedsReview ||
          overlapWarnings.length > 0) && (
          <div className="space-y-2">
            {overview.hasIncomplete && (
              <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 p-3 flex items-start gap-2 text-xs text-amber-900 dark:text-amber-100">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <span>{t.attendance.daily.incompleteWarning}</span>
              </div>
            )}
            {(overview.office?.hasInvalidRange ||
              overview.wfh?.hasInvalidRange) && (
              <div className="rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 p-3 flex items-start gap-2 text-xs text-rose-900 dark:text-rose-100">
                <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <span>{t.attendance.daily.invalidRangeWarning}</span>
              </div>
            )}
            {overview.office?.adjustmentNeedsReview && (
              <div className="rounded-xl bg-orange-50 dark:bg-orange-500/10 border border-orange-200 dark:border-orange-500/30 p-3 flex items-start gap-2 text-xs text-orange-900 dark:text-orange-100">
                <AlertTriangle className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0 mt-0.5" />
                <span>{t.attendance.detailModal.adjustmentReviewWarningTitle}</span>
              </div>
            )}
            {overlapWarnings.map((w) => (
              <div
                key={`${w.officeRecordId}-${w.wfhRecordId}`}
                className="rounded-xl bg-orange-50 dark:bg-orange-500/10 border border-orange-200 dark:border-orange-500/30 p-3 flex items-start gap-2 text-xs text-orange-900 dark:text-orange-100"
              >
                <AlertTriangle className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0 mt-0.5" />
                <span>
                  {t.attendance.daily.overlapBadge.replace(
                    '{minutes}',
                    String(w.overlapMinutes),
                  )}
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Office Sessions */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-[#4F6BFF] dark:text-[#9CB0FF] flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5" />
              <span>{t.calendar.officeSummaryHeading}</span>
            </h3>
            {office && (
              <span className="font-mono tabular-nums text-[11px] font-semibold text-[#5D6687] dark:text-slate-300">
                {fmt(office.actualWorkedMinutes)} · OT {fmt(office.originalOtMinutes)}
              </span>
            )}
          </div>
          {office && office.sessions.length > 0 ? (
            <ul className="space-y-2">
              {office.sessions.map(({ record, calc }) => (
                <li
                  key={record.id}
                  className="rounded-xl bg-[#EEF1FF]/70 dark:bg-[#4F6BFF]/10 p-3 text-xs space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono tabular-nums font-semibold text-[#172033] dark:text-white">
                      {formatVietnamTimeHHmm(record.checkInAt)} →{' '}
                      {record.checkOutAt
                        ? formatVietnamTimeHHmm(record.checkOutAt)
                        : t.common.status.incomplete}
                    </span>
                    <button
                      type="button"
                      onClick={() => onEditSession(record)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/90 dark:bg-white/10 text-[11px] font-semibold text-[#4F6BFF] dark:text-[#9CB0FF] hover:bg-white dark:hover:bg-white/20 transition-colors shrink-0"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>{t.common.edit}</span>
                    </button>
                  </div>
                  {calc.isComplete && (
                    <div className="font-mono tabular-nums text-[#5D6687] dark:text-slate-300">
                      {fmt(calc.actualWorkedMinutes)} · OT{' '}
                      {fmt(calc.originalOtMinutes)}
                      {calc.missingStandardMinutes > 0
                        ? ` · ${t.attendance.office.missingStandard}: ${fmt(calc.remainingMissingMinutes)}`
                        : ''}
                    </div>
                  )}
                  {(() => {
                    const origin = getSessionOriginKinds(record);
                    if (!origin.isManualAddition && !origin.isCorrected) {
                      return null;
                    }
                    return (
                      <div className="text-[11px] font-medium text-[#5D6687] dark:text-slate-300 flex flex-wrap gap-1.5">
                        {origin.isManualAddition && (
                          <span className="text-[#8B5CF6] dark:text-[#C5AEFF]">
                            {t.attendance.manual.originManual}
                          </span>
                        )}
                        {origin.isCorrected && (
                          <span className="text-amber-700 dark:text-amber-300">
                            {origin.isManualAddition ? '· ' : ''}
                            {t.attendance.manual.originCorrected}
                          </span>
                        )}
                      </div>
                    );
                  })()}
                  {record.note && (
                    <p className="text-[#5D6687] dark:text-slate-300 truncate">
                      {record.note}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-[#7B8498] dark:text-slate-400">
              {t.calendar.noRecord}
            </p>
          )}
        </div>

        {/* Manual OT Adjustments summary (Office only — non-destructive) */}
        {office && office.adjustments.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-[#6E40E8] dark:text-[#C5AEFF] flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>{t.attendance.daily.adjustmentsHeading}</span>
            </h3>
            <ul className="space-y-1.5">
              {office.adjustments.map((adj) => (
                <li
                  key={adj.id}
                  className="rounded-xl bg-[#F3EEFF]/70 dark:bg-[#8B5CF6]/10 px-3 py-2 text-xs space-y-0.5"
                >
                  <div className="flex items-center justify-between gap-2 font-mono tabular-nums">
                    <span className="font-semibold text-[#6E40E8] dark:text-[#C5AEFF]">
                      -{fmt(adj.offsetMinutes)}
                    </span>
                    <span className="text-[11px] text-[#7B8498] dark:text-slate-400">
                      {formatVietnamDateTime(adj.createdAt, locale)}
                    </span>
                  </div>
                  {adj.reason && (
                    <p className="text-[#5D6687] dark:text-slate-300">
                      {adj.reason}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* WFH Sessions */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-[#0284C7] dark:text-[#7DD3FC] flex items-center gap-1.5">
              <Laptop className="w-3.5 h-3.5" />
              <span>{t.calendar.wfhSummaryHeading}</span>
            </h3>
            {wfh && (
              <span className="font-mono tabular-nums text-[11px] font-semibold text-[#0284C7] dark:text-[#7DD3FC]">
                Remote OT {fmt(wfh.remoteOtMinutes)}
              </span>
            )}
          </div>
          {wfh && wfh.sessions.length > 0 ? (
            <ul className="space-y-2">
              {wfh.sessions.map(({ record, calc }) => (
                <li
                  key={record.id}
                  className="rounded-xl bg-[#E8F8FE]/80 dark:bg-[#38BDF8]/10 p-3 text-xs space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono tabular-nums font-semibold text-[#172033] dark:text-white">
                      {formatVietnamTimeHHmm(record.checkInAt)} →{' '}
                      {record.checkOutAt
                        ? formatVietnamTimeHHmm(record.checkOutAt)
                        : record.businessDate === overview.businessDate &&
                            wfh.hasWorking
                          ? t.common.status.working
                          : t.common.status.incomplete}
                    </span>
                    <button
                      type="button"
                      onClick={() => onEditSession(record)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/90 dark:bg-white/10 text-[11px] font-semibold text-[#0284C7] dark:text-[#7DD3FC] hover:bg-white dark:hover:bg-white/20 transition-colors shrink-0"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>{t.common.edit}</span>
                    </button>
                  </div>
                  {calc.isComplete && (
                    <div className="font-mono tabular-nums text-[#0284C7] dark:text-[#7DD3FC]">
                      Remote OT: {fmt(calc.remoteOtMinutes)}
                    </div>
                  )}
                  {(() => {
                    const origin = getSessionOriginKinds(record);
                    if (!origin.isManualAddition && !origin.isCorrected) {
                      return null;
                    }
                    return (
                      <div className="text-[11px] font-medium text-[#5D6687] dark:text-slate-300 flex flex-wrap gap-1.5">
                        {origin.isManualAddition && (
                          <span className="text-[#8B5CF6] dark:text-[#C5AEFF]">
                            {t.attendance.manual.originManual}
                          </span>
                        )}
                        {origin.isCorrected && (
                          <span className="text-amber-700 dark:text-amber-300">
                            {origin.isManualAddition ? '· ' : ''}
                            {t.attendance.manual.originCorrected}
                          </span>
                        )}
                      </div>
                    );
                  })()}
                  {record.note && (
                    <p className="text-[#5D6687] dark:text-slate-300 truncate">
                      {record.note}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-[#7B8498] dark:text-slate-400">
              {t.calendar.noRecord}
            </p>
          )}
        </div>

        {/* Authentic Edit & Adjustment History */}
        {timeline.length > 0 && (
          <div className="pt-4 border-t border-slate-100 dark:border-white/10 space-y-2">
            <h3 className="text-xs font-semibold text-[#172033] dark:text-white flex items-center gap-1.5">
              <History className="w-3.5 h-3.5 text-[#4F6BFF]" />
              <span>{t.attendance.daily.historyHeading}</span>
            </h3>
            <ChangeHistoryList entries={timeline} compact />
          </div>
        )}

        {/* Manual Day Marker */}
        <div className="pt-4 border-t border-slate-100 dark:border-white/10 space-y-2.5">
          <h3 className="text-xs font-semibold text-[#172033] dark:text-white flex items-center gap-1.5">
            <Tag className="w-3.5 h-3.5 text-[#8B5CF6]" />
            <span>{t.calendar.markerHeading}</span>
          </h3>
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#F3F5FC] dark:bg-white/5">
            <button
              type="button"
              onClick={() => setMarkerKind('holiday')}
              aria-pressed={markerKind === 'holiday'}
              className={`py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                markerKind === 'holiday'
                  ? 'bg-rose-500 text-white'
                  : 'text-[#7B8498] dark:text-slate-300'
              }`}
            >
              {t.calendar.markerKindHoliday}
            </button>
            <button
              type="button"
              onClick={() => setMarkerKind('leave')}
              aria-pressed={markerKind === 'leave'}
              className={`py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                markerKind === 'leave'
                  ? 'bg-[#8B5CF6] text-white'
                  : 'text-[#7B8498] dark:text-slate-300'
              }`}
            >
              {t.calendar.markerKindLeave}
            </button>
          </div>
          <input
            type="text"
            value={markerLabel}
            onChange={(e) => setMarkerLabel(e.target.value)}
            placeholder={t.calendar.markerLabelPlaceholder}
            className="w-full px-3 py-2 rounded-xl bg-[#F6F7FC] dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs text-[#172033] dark:text-white"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void handleSaveMarker()}
              className="flex-1 py-2 rounded-xl tf-gradient-bg text-white text-xs font-semibold hover:opacity-95 transition-opacity min-h-[36px]"
            >
              {t.calendar.saveMarkerBtn}
            </button>
            {marker && (
              <button
                type="button"
                onClick={() => void handleClearMarker()}
                className="px-3 py-2 rounded-xl bg-[#F3F5FC] dark:bg-white/10 text-xs font-semibold text-[#7B8498] dark:text-slate-200 min-h-[36px]"
              >
                {t.calendar.clearMarkerBtn}
              </button>
            )}
          </div>
        </div>
      </div>

      <CalendarLegend />
    </aside>
  );
}
