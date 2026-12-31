import { useEffect, useMemo, useState } from 'react';
import { ManualSessionModal } from '../components/attendance/ManualSessionModal';
import { RecordDetailModal } from '../components/attendance/RecordDetailModal';
import { DayDetailPanel } from '../components/calendar/DayDetailPanel';
import {
  MonthCalendar,
  type CalendarHighlightFilter,
} from '../components/calendar/MonthCalendar';
import type {
  AttendanceAdjustmentRecord,
  DayMarkerKind,
  DayMarkerRecord,
  OfficeAttendanceRecord,
  OfficeScheduleVersion,
  WfhAttendanceRecord,
} from '../db';
import { useI18n } from '../i18n';
import type {
  ManualSessionInput,
  RecordCorrectionInput,
  ServiceResult,
} from '../services/attendanceService';
import type { WeekdayKey } from '../types/navigation';
import {
  buildDailyCombinedOverview,
  computeMonthlyAttendanceSummary,
  getMonthPrefixFromParts,
  groupOfficeByDate,
  groupOverlapsByDate,
  groupWfhByDate,
  type CalendarModeFilter,
  type DailyCombinedOverview,
  type DailyOfficeSummary,
  type DailyWfhSummary,
} from '../utils/dailyHistory';
import { buildMonthGrid } from '../utils/date';
import {
  formatMinutesAsDuration,
  getVietnamDateKey,
  parseDateKeyParts,
} from '../utils/vietnamTime';

interface CalendarPageProps {
  today: Date;
  workingDays: readonly WeekdayKey[];
  officeSchedules: readonly OfficeScheduleVersion[];
  officeRecords: readonly OfficeAttendanceRecord[];
  wfhRecords: readonly WfhAttendanceRecord[];
  adjustments: readonly AttendanceAdjustmentRecord[];
  dayMarkers: readonly DayMarkerRecord[];
  jumpTarget?: {
    monthPrefix: string;
    dateKey?: string;
    highlight?: CalendarHighlightFilter;
    nonce: number;
  } | null;
  onSaveMarker: (
    date: string,
    kind: DayMarkerKind,
    label: string,
  ) => Promise<ServiceResult<DayMarkerRecord>>;
  onClearMarker: (date: string) => Promise<ServiceResult<string>>;
  onAddOfficeManual: (
    input: ManualSessionInput,
  ) => Promise<ServiceResult<OfficeAttendanceRecord>>;
  onAddWfhManual: (
    input: ManualSessionInput,
  ) => Promise<ServiceResult<WfhAttendanceRecord>>;
  onCorrectOffice: (
    recordId: string,
    input: RecordCorrectionInput,
  ) => Promise<ServiceResult<OfficeAttendanceRecord>>;
  onCorrectWfh: (
    recordId: string,
    input: RecordCorrectionInput,
  ) => Promise<ServiceResult<WfhAttendanceRecord>>;
  onAddAdjustment: (
    officeRecordId: string,
    offsetMinutes: number,
    reason: string,
  ) => Promise<ServiceResult<AttendanceAdjustmentRecord>>;
  onRemoveAdjustment: (adjustmentId: string) => Promise<ServiceResult<string>>;
  onToast: (message: string) => void;
}

export function CalendarPage({
  today,
  workingDays,
  officeSchedules,
  officeRecords,
  wfhRecords,
  adjustments,
  dayMarkers,
  jumpTarget,
  onSaveMarker,
  onClearMarker,
  onAddOfficeManual,
  onAddWfhManual,
  onCorrectOffice,
  onCorrectWfh,
  onAddAdjustment,
  onRemoveAdjustment,
  onToast,
}: CalendarPageProps) {
  const { t } = useI18n();
  const todayDateKey = getVietnamDateKey(today);
  const todayParts = parseDateKeyParts(todayDateKey);

  const [viewYear, setViewYear] = useState<number>(todayParts.year);
  const [viewMonth, setViewMonth] = useState<number>(todayParts.monthIndex);
  const [selectedDateKey, setSelectedDateKey] = useState<string>(todayDateKey);
  const [modeFilter, setModeFilter] = useState<CalendarModeFilter>('all');
  const [highlightFilter, setHighlightFilter] =
    useState<CalendarHighlightFilter>('all');
  const [editingRef, setEditingRef] = useState<{
    type: 'office' | 'wfh';
    id: string;
  } | null>(null);
  const [manualAddDate, setManualAddDate] = useState<string | null>(null);

  useEffect(() => {
    if (!jumpTarget) {
      return;
    }
    const [yStr, mStr] = jumpTarget.monthPrefix.split('-');
    const y = Number(yStr);
    const m = Number(mStr) - 1;
    if (Number.isFinite(y) && Number.isFinite(m) && m >= 0 && m <= 11) {
      setViewYear(y);
      setViewMonth(m);
      setSelectedDateKey(
        jumpTarget.dateKey ?? `${jumpTarget.monthPrefix}-01`,
      );
    }
    if (jumpTarget.highlight) {
      setHighlightFilter(jumpTarget.highlight);
    }
    setModeFilter('all');
  }, [jumpTarget]);

  const officeDaily = useMemo(
    () => groupOfficeByDate(officeRecords, adjustments, officeSchedules, todayDateKey),
    [officeRecords, adjustments, officeSchedules, todayDateKey],
  );
  const wfhDaily = useMemo(
    () => groupWfhByDate(wfhRecords, todayDateKey),
    [wfhRecords, todayDateKey],
  );
  const overlapsByDate = useMemo(
    () => groupOverlapsByDate(officeRecords, wfhRecords, today.getTime()),
    [officeRecords, wfhRecords, today],
  );

  const officeByDate = useMemo(() => {
    const map = new Map<string, DailyOfficeSummary>();
    for (const d of officeDaily) {
      map.set(d.businessDate, d);
    }
    return map;
  }, [officeDaily]);

  const wfhByDate = useMemo(() => {
    const map = new Map<string, DailyWfhSummary>();
    for (const d of wfhDaily) {
      map.set(d.businessDate, d);
    }
    return map;
  }, [wfhDaily]);

  const markerByDate = useMemo(() => {
    const map = new Map<string, DayMarkerRecord>();
    for (const m of dayMarkers) {
      map.set(m.date, m);
    }
    return map;
  }, [dayMarkers]);

  const overviewMap = useMemo(() => {
    const map = new Map<string, DailyCombinedOverview>();
    const grid = buildMonthGrid(viewYear, viewMonth, todayDateKey);
    const dateKeys = new Set<string>(grid.map((c) => c.dateKey));
    dateKeys.add(selectedDateKey);
    for (const dk of dateKeys) {
      map.set(
        dk,
        buildDailyCombinedOverview(
          dk,
          officeByDate,
          wfhByDate,
          markerByDate,
          overlapsByDate,
          officeSchedules,
          workingDays,
        ),
      );
    }
    return map;
  }, [
    viewYear,
    viewMonth,
    todayDateKey,
    selectedDateKey,
    officeByDate,
    wfhByDate,
    markerByDate,
    overlapsByDate,
    officeSchedules,
    workingDays,
  ]);

  const selectedOverview = useMemo(
    () =>
      overviewMap.get(selectedDateKey) ??
      buildDailyCombinedOverview(
        selectedDateKey,
        officeByDate,
        wfhByDate,
        markerByDate,
        overlapsByDate,
        officeSchedules,
        workingDays,
      ),
    [
      overviewMap,
      selectedDateKey,
      officeByDate,
      wfhByDate,
      markerByDate,
      overlapsByDate,
      officeSchedules,
      workingDays,
    ],
  );

  const monthPrefix = getMonthPrefixFromParts(viewYear, viewMonth);
  const monthlySummary = useMemo(
    () =>
      computeMonthlyAttendanceSummary(
        monthPrefix,
        officeDaily,
        wfhDaily,
        overlapsByDate,
      ),
    [monthPrefix, officeDaily, wfhDaily, overlapsByDate],
  );

  const editingRecord = useMemo(() => {
    if (!editingRef) {
      return null;
    }
    return editingRef.type === 'office'
      ? officeRecords.find((r) => r.id === editingRef.id) ?? null
      : wfhRecords.find((r) => r.id === editingRef.id) ?? null;
  }, [editingRef, officeRecords, wfhRecords]);

  const fmt = (min: number) =>
    formatMinutesAsDuration(min, t.common.hoursShort, t.common.minutesShort);

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleJumpToday = () => {
    setViewYear(todayParts.year);
    setViewMonth(todayParts.monthIndex);
    setSelectedDateKey(todayDateKey);
  };

  const handleSelectDateKey = (dateKey: string) => {
    const parts = parseDateKeyParts(dateKey);
    setSelectedDateKey(dateKey);
    setViewYear(parts.year);
    setViewMonth(parts.monthIndex);
  };

  const modeOptions: { id: CalendarModeFilter; label: string }[] = [
    { id: 'all', label: t.calendar.modeAll },
    { id: 'office', label: t.calendar.modeOffice },
    { id: 'wfh', label: t.calendar.modeWfh },
  ];

  const highlightOptions: { id: CalendarHighlightFilter; label: string }[] = [
    { id: 'all', label: t.calendar.highlightAll },
    { id: 'ot', label: t.calendar.highlightOt },
    { id: 'incomplete', label: t.calendar.highlightIncomplete },
    { id: 'review', label: t.calendar.highlightReview },
  ];

  const summaryItems = [
    {
      key: 'worked',
      label: t.calendar.monthlyWorked,
      value: fmt(monthlySummary.totalActualWorkedMinutes),
      accent: 'text-[#172033] dark:text-white',
    },
    {
      key: 'officeOt',
      label: t.calendar.monthlyOfficeOt,
      value: fmt(monthlySummary.officeOtMinutes),
      accent: 'text-[#4F6BFF] dark:text-[#9CB0FF]',
    },
    {
      key: 'remoteOt',
      label: t.calendar.monthlyRemoteOt,
      value: fmt(monthlySummary.remoteOtMinutes),
      accent: 'text-[#0284C7] dark:text-[#7DD3FC]',
    },
    {
      key: 'officeDays',
      label: t.calendar.monthlyOfficeDays,
      value: `${monthlySummary.officeDayCount} ${t.calendar.daysUnit}`,
      accent: 'text-[#172033] dark:text-white',
    },
    {
      key: 'wfhDays',
      label: t.calendar.monthlyWfhDays,
      value: `${monthlySummary.wfhDayCount} ${t.calendar.daysUnit}`,
      accent: 'text-[#172033] dark:text-white',
    },
    {
      key: 'reviewDays',
      label: t.calendar.monthlyReviewDays,
      value: `${monthlySummary.incompleteOrReviewDayCount} ${t.calendar.daysUnit}`,
      accent:
        monthlySummary.incompleteOrReviewDayCount > 0
          ? 'text-amber-600 dark:text-amber-400'
          : 'text-[#7B8498] dark:text-slate-400',
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#172033] dark:text-white">
          {t.calendar.title}
        </h1>
        <p className="mt-1.5 text-sm text-[#7B8498] dark:text-slate-400">
          {t.calendar.subtitle}
        </p>
      </div>

      {/* Compact Monthly Summary Strip */}
      <section
        aria-label={t.calendar.monthlySummaryTitle}
        className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3"
      >
        {summaryItems.map((item) => (
          <div
            key={item.key}
            className="rounded-2xl bg-white/95 dark:bg-[#141A2E]/95 px-4 py-3 shadow-[0_6px_20px_-12px_rgba(79,107,255,0.12)] border border-white/80 dark:border-white/5"
          >
            <div className="text-[11px] font-medium text-[#7B8498] dark:text-slate-400 truncate">
              {item.label}
            </div>
            <div
              className={`mt-1 font-mono tabular-nums text-base sm:text-lg font-bold ${item.accent}`}
            >
              {item.value}
            </div>
          </div>
        ))}
      </section>

      {/* Quick Mode & Highlight Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white/80 dark:bg-[#141A2E]/80 px-4 py-3 border border-white/80 dark:border-white/5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-[#7B8498] dark:text-slate-400">
            {t.calendar.modeFilterLabel}:
          </span>
          <div className="inline-flex rounded-xl bg-[#F0F2FA] dark:bg-white/5 p-1 gap-1">
            {modeOptions.map((opt) => {
              const active = modeFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setModeFilter(opt.id)}
                  aria-pressed={active}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors min-h-[30px] ${
                    active
                      ? 'tf-gradient-bg text-white shadow-sm'
                      : 'text-[#5D6687] dark:text-slate-300 hover:text-[#172033] dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-semibold text-[#7B8498] dark:text-slate-400 mr-1">
            {t.calendar.highlightLabel}:
          </span>
          {highlightOptions.map((opt) => {
            const active = highlightFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setHighlightFilter(opt.id)}
                aria-pressed={active}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors min-h-[30px] ${
                  active
                    ? 'bg-[#172033] dark:bg-white text-white dark:text-[#172033]'
                    : 'bg-[#F3F5FC] dark:bg-white/5 text-[#5D6687] dark:text-slate-300 hover:bg-[#E7EBF8] dark:hover:bg-white/10'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <div className="xl:col-span-8">
          <MonthCalendar
            year={viewYear}
            monthIndex={viewMonth}
            todayDateKey={todayDateKey}
            selectedDateKey={selectedDateKey}
            workingDays={workingDays}
            overviewMap={overviewMap}
            modeFilter={modeFilter}
            highlightFilter={highlightFilter}
            onPrevMonth={handlePrevMonth}
            onNextMonth={handleNextMonth}
            onJumpToday={handleJumpToday}
            onSelectDateKey={handleSelectDateKey}
          />
        </div>
        <div className="xl:col-span-4">
          <DayDetailPanel
            selectedDateKey={selectedDateKey}
            overview={selectedOverview}
            onEditSession={(rec) =>
              setEditingRef({ type: rec.recordType, id: rec.id })
            }
            onAddSession={(dateKey) => setManualAddDate(dateKey)}
            onSaveMarker={onSaveMarker}
            onClearMarker={onClearMarker}
            onToast={onToast}
          />
        </div>
      </div>

      {manualAddDate && (
        <ManualSessionModal
          initialType={modeFilter === 'wfh' ? 'wfh' : 'office'}
          initialDate={manualAddDate}
          officeRecords={officeRecords}
          wfhRecords={wfhRecords}
          officeSchedules={officeSchedules}
          referenceNowMs={today.getTime()}
          onClose={() => setManualAddDate(null)}
          onAddOffice={onAddOfficeManual}
          onAddWfh={onAddWfhManual}
          onOpenExistingRecord={(rec) =>
            setEditingRef({ type: rec.recordType, id: rec.id })
          }
          onToast={onToast}
        />
      )}

      {editingRecord && (
        <RecordDetailModal
          record={editingRecord}
          adjustments={adjustments}
          officeSchedules={officeSchedules}
          onClose={() => setEditingRef(null)}
          onCorrectOffice={onCorrectOffice}
          onCorrectWfh={onCorrectWfh}
          onAddAdjustment={onAddAdjustment}
          onRemoveAdjustment={onRemoveAdjustment}
          onToast={onToast}
        />
      )}
    </div>
  );
}
