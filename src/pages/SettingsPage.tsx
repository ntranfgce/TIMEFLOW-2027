import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CalendarRange,
  Clock,
  Globe,
  History,
  Lock,
  Monitor,
  Moon,
  RotateCcw,
  Sun,
} from 'lucide-react';
import { DataReportsSection } from '../components/settings/DataReportsSection';
import type {
  AppSettingsRecord,
  AttendanceAdjustmentRecord,
  DayMarkerRecord,
  OfficeAttendanceRecord,
  OfficeScheduleVersion,
  ReminderPreferences,
  WfhAttendanceRecord,
} from '../db';
import type { DatabaseStatus } from '../hooks/useDatabaseInit';
import { useI18n, type Language } from '../i18n';
import type { ServiceResult } from '../services/attendanceService';
import {
  getBrowserNotificationState,
  type NotificationPermissionState,
} from '../utils/reminders';
import {
  FIXED_OFFICE_BREAK_END,
  FIXED_OFFICE_BREAK_START,
  type AppearanceMode,
  type OfficeScheduleConfig,
  type WeekdayKey,
} from '../types/navigation';
import { calculateNetOfficeWeekdayMinutes } from '../utils/attendanceCalc';
import { ORDERED_WEEKDAYS } from '../utils/date';
import {
  resolveScheduleForDate,
  resolveScheduleVersionForDate,
  sortSchedulesByEffectiveDate,
  type ScheduleDraftInput,
} from '../utils/scheduleResolver';
import { formatVietnamShortDate } from '../utils/vietnamTime';

interface SettingsPageProps {
  todayKey: string;
  hasTodayOfficeRecord: boolean;
  displayName: string;
  onDisplayNameChange: (name: string) => void;
  officeSchedules: readonly OfficeScheduleVersion[];
  activeSchedule: OfficeScheduleConfig;
  activeWorkingDays: readonly WeekdayKey[];
  appearance: AppearanceMode;
  onAppearanceChange: (mode: AppearanceMode) => void;
  onSaveGeneralSettings: () => Promise<void>;
  onSaveScheduleVersion: (
    draft: ScheduleDraftInput,
  ) => Promise<ServiceResult<OfficeScheduleVersion>>;
  reminders: ReminderPreferences;
  onSaveReminders: (
    next: ReminderPreferences,
  ) => Promise<ServiceResult<AppSettingsRecord>>;
  onResetDefaults: () => Promise<void>;
  dbStatus: DatabaseStatus;
  officeRecords: readonly OfficeAttendanceRecord[];
  wfhRecords: readonly WfhAttendanceRecord[];
  adjustments: readonly AttendanceAdjustmentRecord[];
  dayMarkers: readonly DayMarkerRecord[];
  recordCounts: {
    office: number;
    wfh: number;
    adjustments: number;
    schedules: number;
  };
  onAfterRestore: () => Promise<void>;
  onToast: (message: string) => void;
}

export function SettingsPage({
  todayKey,
  hasTodayOfficeRecord,
  displayName,
  onDisplayNameChange,
  officeSchedules,
  activeSchedule,
  activeWorkingDays,
  appearance,
  onAppearanceChange,
  onSaveGeneralSettings,
  onSaveScheduleVersion,
  reminders,
  onSaveReminders,
  onResetDefaults,
  dbStatus,
  officeRecords,
  wfhRecords,
  adjustments,
  dayMarkers,
  recordCounts,
  onAfterRestore,
  onToast,
}: SettingsPageProps) {
  const { language, setLanguage, locale, t } = useI18n();
  const [notifPermission, setNotifPermission] =
    useState<NotificationPermissionState>(() => getBrowserNotificationState());
  const [savingReminders, setSavingReminders] = useState(false);

  const handleToggleReminder = async (patch: Partial<ReminderPreferences>) => {
    const next: ReminderPreferences = { ...reminders, ...patch };
    setSavingReminders(true);
    await onSaveReminders(next);
    setSavingReminders(false);
  };

  const handleRequestNotifPermission = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotifPermission('unsupported');
      return;
    }
    try {
      const perm = await window.Notification.requestPermission();
      setNotifPermission(perm);
    } catch {
      setNotifPermission(getBrowserNotificationState());
    }
  };

  const [effectiveFrom, setEffectiveFrom] = useState<string>(todayKey);
  const [weekdayStart, setWeekdayStart] = useState<string>(
    activeSchedule.weekdayStart,
  );
  const [weekdayEnd, setWeekdayEnd] = useState<string>(activeSchedule.weekdayEnd);
  const [saturdayStart, setSaturdayStart] = useState<string>(
    activeSchedule.saturdayStart,
  );
  const [saturdayEnd, setSaturdayEnd] = useState<string>(
    activeSchedule.saturdayEnd,
  );
  const [draftWorkingDays, setDraftWorkingDays] = useState<WeekdayKey[]>([
    ...activeWorkingDays,
  ]);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [savingSchedule, setSavingSchedule] = useState(false);

  const resolvedVersionForEffectiveDate = resolveScheduleVersionForDate(
    officeSchedules,
    effectiveFrom,
  );
  const resolvedScheduleForEffectiveDate = resolveScheduleForDate(
    officeSchedules,
    effectiveFrom,
  );
  const resolvedWorkingDaysForEffectiveDate =
    resolvedVersionForEffectiveDate?.workingDays ?? activeWorkingDays;
  const resolvedSignature = [
    resolvedScheduleForEffectiveDate.weekdayStart,
    resolvedScheduleForEffectiveDate.weekdayEnd,
    resolvedScheduleForEffectiveDate.saturdayStart,
    resolvedScheduleForEffectiveDate.saturdayEnd,
    resolvedWorkingDaysForEffectiveDate.join(','),
  ].join('|');

  // Sync draft editor against the schedule effective on `effectiveFrom` so saving
  // a future schedule keeps that saved future schedule visible instead of snapping
  // back to today's active schedule.
  useEffect(() => {
    setWeekdayStart(resolvedScheduleForEffectiveDate.weekdayStart);
    setWeekdayEnd(resolvedScheduleForEffectiveDate.weekdayEnd);
    setSaturdayStart(resolvedScheduleForEffectiveDate.saturdayStart);
    setSaturdayEnd(resolvedScheduleForEffectiveDate.saturdayEnd);
    setDraftWorkingDays([...resolvedWorkingDaysForEffectiveDate]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedSignature]);

  const draftScheduleConfig: OfficeScheduleConfig = {
    weekdayStart,
    weekdayEnd,
    saturdayStart,
    saturdayEnd,
    breakStart: FIXED_OFFICE_BREAK_START,
    breakEnd: FIXED_OFFICE_BREAK_END,
  };

  const netMinutes = calculateNetOfficeWeekdayMinutes(draftScheduleConfig);
  const netHours = Math.floor(netMinutes / 60);
  const netRemainderMinutes = netMinutes % 60;

  const scheduleHistoryDesc = [
    ...sortSchedulesByEffectiveDate(officeSchedules),
  ].reverse();

  const toggleDraftWorkingDay = (day: WeekdayKey) => {
    setDraftWorkingDays((prev) =>
      prev.includes(day) ? prev.filter((item) => item !== day) : [...prev, day],
    );
    setShowPreview(false);
  };

  const handleOpenPreview = () => {
    setDraftError(null);
    if (
      !effectiveFrom ||
      effectiveFrom < todayKey ||
      !weekdayStart ||
      !weekdayEnd ||
      weekdayStart >= weekdayEnd ||
      !saturdayStart ||
      !saturdayEnd ||
      saturdayStart >= saturdayEnd
    ) {
      setDraftError(t.common.errors.INVALID_SCHEDULE);
      setShowPreview(false);
      return;
    }
    setShowPreview(true);
  };

  const handleConfirmSchedule = async () => {
    setSavingSchedule(true);
    setDraftError(null);
    const res = await onSaveScheduleVersion({
      effectiveFrom,
      weekdayStart,
      weekdayEnd,
      saturdayStart,
      saturdayEnd,
      workingDays: draftWorkingDays,
    });
    setSavingSchedule(false);
    if (!res.ok) {
      setDraftError(t.common.errors[res.error.code]);
      return;
    }
    setShowPreview(false);
  };

  const appearanceOptions: readonly {
    id: AppearanceMode;
    label: string;
    icon: typeof Sun;
  }[] = [
    { id: 'light', label: t.settings.appearance.light, icon: Sun },
    { id: 'dark', label: t.settings.appearance.dark, icon: Moon },
    { id: 'system', label: t.settings.appearance.system, icon: Monitor },
  ];

  const languageOptions: readonly { id: Language; label: string }[] = [
    { id: 'vi', label: t.settings.general.viOption },
    { id: 'en', label: t.settings.general.enOption },
  ];

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#172033] dark:text-white">
            {t.settings.title}
          </h1>
          <p className="mt-1.5 text-sm text-[#7B8498] dark:text-slate-400">
            {t.settings.subtitle}
          </p>
        </div>
        <div className="flex flex-col items-start sm:items-end gap-1">
          <button
            type="button"
            onClick={() => {
              setEffectiveFrom(todayKey);
              setShowPreview(false);
              setDraftError(null);
              void onResetDefaults();
            }}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white/90 dark:bg-white/10 text-xs font-semibold text-[#5D6687] dark:text-slate-200 border border-slate-200/80 dark:border-white/10 hover:text-[#172033] dark:hover:text-white transition-colors whitespace-nowrap min-h-[40px]"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{t.common.reset}</span>
          </button>
          <p className="text-[11px] text-[#7B8498] dark:text-slate-400 max-w-xs sm:text-right">
            {t.settings.workingHours.resetScheduleNote}
          </p>
        </div>
      </div>

      {/* General & Language */}
      <section className="rounded-2xl bg-white/95 dark:bg-[#141A2E]/95 p-6 shadow-[0_8px_28px_-12px_rgba(79,107,255,0.12),0_2px_10px_-4px_rgba(19,24,48,0.05)] border border-white/80 dark:border-white/5 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-[#172033] dark:text-white flex items-center gap-2">
              <Globe className="w-5 h-5 text-[#4F6BFF]" strokeWidth={2} />
              <span>{t.settings.general.title}</span>
            </h2>
            <p className="mt-1 text-sm text-[#7B8498] dark:text-slate-400">
              {t.settings.general.description}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void onSaveGeneralSettings()}
            className="px-4 py-2 rounded-xl bg-[#F3F5FC] dark:bg-white/10 text-xs font-semibold text-[#172033] dark:text-white hover:bg-[#E7EBF8] dark:hover:bg-white/15 transition-colors whitespace-nowrap min-h-[38px]"
          >
            {t.common.save}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-2">
            <label
              htmlFor="tf-display-name"
              className="block text-sm font-medium text-[#172033] dark:text-slate-200"
            >
              {t.settings.general.displayNameLabel}
            </label>
            <input
              id="tf-display-name"
              type="text"
              value={displayName}
              onChange={(event) => onDisplayNameChange(event.target.value)}
              placeholder={t.settings.general.displayNamePlaceholder}
              className="w-full px-4 py-2.5 rounded-xl bg-[#F6F7FC] dark:bg-white/5 border border-slate-200/80 dark:border-white/10 text-sm text-[#172033] dark:text-white placeholder:text-[#8E96B3] focus:outline-none focus:ring-2 focus:ring-[#4F6BFF]/40"
            />
          </div>

          <div className="space-y-2">
            <span className="block text-sm font-medium text-[#172033] dark:text-slate-200">
              {t.settings.general.languageLabel}
            </span>
            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#F0F2FA] dark:bg-white/5">
              {languageOptions.map((option) => {
                const active = language === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => setLanguage(option.id)}
                    aria-pressed={active}
                    className={`py-2 px-3 rounded-lg text-sm font-semibold transition-all duration-150 min-h-[40px] ${
                      active
                        ? 'tf-gradient-bg text-white shadow-[0_6px_14px_-6px_rgba(79,107,255,0.6)]'
                        : 'text-[#7B8498] dark:text-slate-300 hover:text-[#172033] dark:hover:text-white'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-[#7B8498] dark:text-slate-400">
              {t.settings.general.languageHint}
            </p>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100 dark:border-white/10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
          <div>
            <span className="font-semibold text-[#172033] dark:text-slate-200">
              {t.settings.general.timezoneLabel}:{' '}
            </span>
            <span className="font-mono font-semibold text-[#4F6BFF] dark:text-[#9CB0FF]">
              {t.settings.general.timezoneValue}
            </span>
          </div>
          <span className="text-[#7B8498] dark:text-slate-400">
            {t.settings.general.timezoneNote}
          </span>
        </div>
      </section>

      {/* Effective-Dated Office Work Schedule */}
      <section className="rounded-2xl bg-white/95 dark:bg-[#141A2E]/95 p-6 shadow-[0_8px_28px_-12px_rgba(79,107,255,0.12),0_2px_10px_-4px_rgba(19,24,48,0.05)] border border-white/80 dark:border-white/5 space-y-6">
        <div>
          <h2 className="text-lg font-semibold text-[#172033] dark:text-white flex items-center gap-2">
            <Clock className="w-5 h-5 text-[#4F6BFF]" strokeWidth={2} />
            <span>{t.settings.workingHours.title}</span>
          </h2>
          <p className="mt-1 text-sm text-[#7B8498] dark:text-slate-400">
            {t.settings.workingHours.description}
          </p>
        </div>

        {/* Effective date & read-only fixed break */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label
              htmlFor="tf-effective-from"
              className="block text-xs font-semibold text-[#172033] dark:text-slate-200"
            >
              {t.settings.workingHours.effectiveDateLabel}
            </label>
            <input
              id="tf-effective-from"
              type="date"
              min={todayKey}
              value={effectiveFrom}
              onChange={(e) => {
                setEffectiveFrom(e.target.value);
                setShowPreview(false);
                setDraftError(null);
              }}
              className="w-full px-3 py-2 rounded-xl bg-[#F6F7FC] dark:bg-white/5 border border-slate-200/80 dark:border-white/10 font-mono tabular-nums text-sm text-[#172033] dark:text-white"
            />
            <p className="text-[11px] text-[#7B8498] dark:text-slate-400">
              {t.settings.workingHours.effectiveDateHint}
            </p>
          </div>

          <div className="space-y-1.5">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-[#172033] dark:text-slate-200">
              <Lock className="w-3.5 h-3.5 text-[#7B8498]" />
              <span>{t.settings.workingHours.fixedBreakLabel}</span>
            </span>
            <div className="w-full px-3 py-2 rounded-xl bg-[#F0F2FA] dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/10 font-mono tabular-nums text-sm font-semibold text-[#5D6687] dark:text-slate-300">
              {FIXED_OFFICE_BREAK_START} – {FIXED_OFFICE_BREAK_END}
            </div>
            <p className="text-[11px] text-[#7B8498] dark:text-slate-400">
              {t.settings.workingHours.breakRuleNote}
            </p>
          </div>
        </div>

        {/* Weekday hours */}
        <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-white/10">
          <h3 className="text-xs font-semibold text-[#4F6BFF] dark:text-[#9CB0FF]">
            {t.settings.workingHours.weekdayHeading}
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="space-y-1.5">
              <label
                htmlFor="tf-wd-start"
                className="block text-xs font-medium text-[#172033] dark:text-slate-200"
              >
                {t.settings.workingHours.weekdayStartLabel}
              </label>
              <input
                id="tf-wd-start"
                type="time"
                value={weekdayStart}
                onChange={(e) => {
                  setWeekdayStart(e.target.value);
                  setShowPreview(false);
                }}
                className="w-full px-3 py-2 rounded-xl bg-[#F6F7FC] dark:bg-white/5 border border-slate-200/80 dark:border-white/10 font-mono tabular-nums text-sm text-[#172033] dark:text-white"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="tf-wd-end"
                className="block text-xs font-medium text-[#172033] dark:text-slate-200"
              >
                {t.settings.workingHours.weekdayEndLabel}
              </label>
              <input
                id="tf-wd-end"
                type="time"
                value={weekdayEnd}
                onChange={(e) => {
                  setWeekdayEnd(e.target.value);
                  setShowPreview(false);
                }}
                className="w-full px-3 py-2 rounded-xl bg-[#F6F7FC] dark:bg-white/5 border border-slate-200/80 dark:border-white/10 font-mono tabular-nums text-sm text-[#172033] dark:text-white"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="tf-sat-start"
                className="block text-xs font-medium text-[#8B5CF6] dark:text-[#C5AEFF]"
              >
                {t.settings.workingHours.saturdayStartLabel}
              </label>
              <input
                id="tf-sat-start"
                type="time"
                value={saturdayStart}
                onChange={(e) => {
                  setSaturdayStart(e.target.value);
                  setShowPreview(false);
                }}
                className="w-full px-3 py-2 rounded-xl bg-[#F6F7FC] dark:bg-white/5 border border-slate-200/80 dark:border-white/10 font-mono tabular-nums text-sm text-[#172033] dark:text-white"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="tf-sat-end"
                className="block text-xs font-medium text-[#8B5CF6] dark:text-[#C5AEFF]"
              >
                {t.settings.workingHours.saturdayEndLabel}
              </label>
              <input
                id="tf-sat-end"
                type="time"
                value={saturdayEnd}
                onChange={(e) => {
                  setSaturdayEnd(e.target.value);
                  setShowPreview(false);
                }}
                className="w-full px-3 py-2 rounded-xl bg-[#F6F7FC] dark:bg-white/5 border border-slate-200/80 dark:border-white/10 font-mono tabular-nums text-sm text-[#172033] dark:text-white"
              />
            </div>
          </div>
          <p className="text-xs text-[#7B8498] dark:text-slate-400">
            {t.settings.workingHours.sundayNote}
          </p>
        </div>

        {/* Working Days bound to this schedule version */}
        <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-white/10">
          <div className="flex items-center gap-2">
            <CalendarRange className="w-4 h-4 text-[#8B5CF6]" strokeWidth={2} />
            <h3 className="text-xs font-semibold text-[#172033] dark:text-slate-200">
              {t.settings.workingDays.title}
            </h3>
          </div>
          <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
            {ORDERED_WEEKDAYS.map((day) => {
              const active = draftWorkingDays.includes(day);
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => toggleDraftWorkingDay(day)}
                  aria-pressed={active}
                  title={t.common.weekdaysFull[day]}
                  className={`py-2.5 px-2 rounded-xl text-xs font-semibold transition-all duration-150 min-h-[42px] ${
                    active
                      ? 'tf-gradient-bg text-white shadow-[0_6px_14px_-6px_rgba(79,107,255,0.55)]'
                      : 'bg-[#F3F5FC] dark:bg-white/5 text-[#7B8498] dark:text-slate-400 hover:bg-[#E7EBF8] dark:hover:bg-white/10'
                  }`}
                >
                  {t.common.weekdaysShort[day]}
                </button>
              );
            })}
          </div>
          <p className="text-xs text-[#7B8498] dark:text-slate-400">
            {t.settings.workingDays.selectedSummary}:{' '}
            <strong className="font-mono tabular-nums text-[#172033] dark:text-white">
              {draftWorkingDays.length}
            </strong>{' '}
            / 7
          </p>
        </div>

        {draftError && (
          <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
            {draftError}
          </p>
        )}

        {/* Inline Preview & Confirmation */}
        {showPreview && (
          <div
            role="region"
            aria-label={t.settings.workingHours.previewTitle}
            className="rounded-xl bg-[#EEF1FF]/70 dark:bg-[#4F6BFF]/10 border border-[#4F6BFF]/25 p-4 space-y-3 text-xs"
          >
            <div className="font-semibold text-[#172033] dark:text-white">
              {t.settings.workingHours.previewTitle}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[#5D6687] dark:text-slate-200 font-mono tabular-nums">
              <div>
                {t.settings.workingHours.effectiveDateLabel}:{' '}
                <strong>{formatVietnamShortDate(effectiveFrom, locale)}</strong>
              </div>
              <div>
                T2–T6:{' '}
                <strong>
                  {weekdayStart}–{weekdayEnd}
                </strong>
              </div>
              <div>
                T7:{' '}
                <strong>
                  {saturdayStart}–{saturdayEnd}
                </strong>
              </div>
              <div>
                {t.attendance.office.breakExcluded}:{' '}
                <strong>
                  {FIXED_OFFICE_BREAK_START}–{FIXED_OFFICE_BREAK_END}
                </strong>
              </div>
            </div>
            <p className="text-[#5D6687] dark:text-slate-300 leading-relaxed">
              {t.settings.workingHours.previewNoRetroNote.replace(
                '{date}',
                formatVietnamShortDate(effectiveFrom, locale),
              )}
            </p>
            {effectiveFrom === todayKey && hasTodayOfficeRecord && (
              <div className="rounded-lg bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 p-2.5 flex items-start gap-2 text-amber-900 dark:text-amber-100">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <span>{t.settings.workingHours.previewTodayWarning}</span>
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowPreview(false)}
                className="px-3.5 py-2 rounded-xl bg-white dark:bg-white/10 text-[#5D6687] dark:text-slate-200 font-semibold min-h-[38px]"
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                disabled={savingSchedule}
                onClick={() => void handleConfirmSchedule()}
                className="px-4 py-2 rounded-xl tf-gradient-bg text-white font-semibold hover:opacity-95 disabled:opacity-60 min-h-[38px]"
              >
                {t.common.confirm}
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-slate-100 dark:border-white/10">
          <div className="text-sm text-[#7B8498] dark:text-slate-300">
            {t.settings.workingHours.scheduledSummary}:{' '}
            <strong className="font-mono tabular-nums text-[#172033] dark:text-white">
              {netHours}
              {t.common.hoursShort}{' '}
              {String(netRemainderMinutes).padStart(2, '0')}
              {t.common.minutesShort}
            </strong>
          </div>
          {!showPreview && (
            <button
              type="button"
              onClick={handleOpenPreview}
              className="px-4 py-2 rounded-xl tf-gradient-bg text-white text-xs font-semibold shadow-[0_8px_18px_-8px_rgba(79,107,255,0.55)] hover:opacity-95 transition-opacity whitespace-nowrap min-h-[40px]"
            >
              {t.settings.workingHours.previewBtn}
            </button>
          )}
        </div>

        {/* Simple Schedule History List */}
        <div className="pt-4 border-t border-slate-100 dark:border-white/10 space-y-3">
          <h3 className="text-sm font-semibold text-[#172033] dark:text-white flex items-center gap-2">
            <History className="w-4 h-4 text-[#4F6BFF]" />
            <span>{t.settings.workingHours.historyTitle}</span>
          </h3>
          {scheduleHistoryDesc.length === 0 ? (
            <p className="text-xs text-[#7B8498] dark:text-slate-400">
              {t.settings.workingHours.historyEmpty}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-white/10 rounded-xl bg-[#F6F7FC] dark:bg-white/[0.03] px-4">
              {scheduleHistoryDesc.map((ver) => {
                const isLegacyBreak =
                  ver.breakStart !== FIXED_OFFICE_BREAK_START ||
                  ver.breakEnd !== FIXED_OFFICE_BREAK_END;
                return (
                  <li
                    key={ver.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="font-mono tabular-nums font-semibold text-[#172033] dark:text-white flex flex-wrap items-center gap-2">
                        <span>
                          {formatVietnamShortDate(ver.effectiveFrom, locale)} →{' '}
                          {ver.effectiveTo
                            ? formatVietnamShortDate(ver.effectiveTo, locale)
                            : t.settings.workingHours.historyOngoing}
                        </span>
                        {isLegacyBreak && (
                          <span className="font-sans font-medium text-amber-700 dark:text-amber-400">
                            · {t.settings.workingHours.historyLegacyBreakBadge}
                          </span>
                        )}
                      </div>
                      <div className="font-mono tabular-nums text-[#5D6687] dark:text-slate-300">
                        T2–T6: {ver.weekdayStart}–{ver.weekdayEnd} · T7:{' '}
                        {ver.saturdayStart}–{ver.saturdayEnd} ·{' '}
                        {ver.breakStart}–{ver.breakEnd}
                      </div>
                    </div>
                    <div className="text-[#7B8498] dark:text-slate-400">
                      {ver.workingDays
                        .map((d) => t.common.weekdaysShort[d])
                        .join(', ')}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>

      {/* Local Office Attendance Reminders */}
      <section className="rounded-2xl bg-white/95 dark:bg-[#141A2E]/95 p-6 shadow-[0_8px_28px_-12px_rgba(79,107,255,0.12),0_2px_10px_-4px_rgba(19,24,48,0.05)] border border-white/80 dark:border-white/5 space-y-5">
        <div>
          <h2 className="text-lg font-semibold text-[#172033] dark:text-white flex items-center gap-2">
            <Bell className="w-5 h-5 text-[#8B5CF6]" strokeWidth={2} />
            <span>{t.settings.reminders.title}</span>
          </h2>
          <p className="mt-1 text-sm text-[#7B8498] dark:text-slate-400">
            {t.settings.reminders.description}
          </p>
        </div>

        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <label className="flex items-start gap-3 p-3.5 rounded-xl bg-[#F6F7FC] dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/10 cursor-pointer">
              <input
                type="checkbox"
                disabled={savingReminders}
                checked={reminders.checkInEnabled}
                onChange={(e) =>
                  void handleToggleReminder({ checkInEnabled: e.target.checked })
                }
                className="mt-0.5 rounded border-slate-300"
              />
              <span className="text-xs sm:text-sm font-medium text-[#172033] dark:text-white">
                {t.settings.reminders.checkInToggle}
              </span>
            </label>

            <label className="flex items-start gap-3 p-3.5 rounded-xl bg-[#F6F7FC] dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/10 cursor-pointer">
              <input
                type="checkbox"
                disabled={savingReminders}
                checked={reminders.checkOutEnabled}
                onChange={(e) =>
                  void handleToggleReminder({ checkOutEnabled: e.target.checked })
                }
                className="mt-0.5 rounded border-slate-300"
              />
              <span className="text-xs sm:text-sm font-medium text-[#172033] dark:text-white">
                {t.settings.reminders.checkOutToggle}
              </span>
            </label>
          </div>

          <label className="inline-flex items-center gap-2.5 text-xs sm:text-sm text-[#5D6687] dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              disabled={savingReminders}
              checked={reminders.followOfficeSchedule}
              onChange={(e) =>
                void handleToggleReminder({
                  followOfficeSchedule: e.target.checked,
                })
              }
              className="rounded border-slate-300"
            />
            <span>{t.settings.reminders.followScheduleLabel}</span>
          </label>

          {!reminders.followOfficeSchedule ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1">
                <label
                  htmlFor="tf-rem-in-time"
                  className="block text-xs font-medium text-[#5D6687] dark:text-slate-300"
                >
                  {t.settings.reminders.checkInTimeLabel}
                </label>
                <input
                  id="tf-rem-in-time"
                  type="time"
                  value={reminders.checkInTime}
                  onChange={(e) =>
                    void handleToggleReminder({ checkInTime: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl bg-[#F6F7FC] dark:bg-white/5 border border-slate-200/80 dark:border-white/10 font-mono tabular-nums text-sm"
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="tf-rem-out-time"
                  className="block text-xs font-medium text-[#5D6687] dark:text-slate-300"
                >
                  {t.settings.reminders.checkOutTimeLabel}
                </label>
                <input
                  id="tf-rem-out-time"
                  type="time"
                  value={reminders.checkOutTime}
                  onChange={(e) =>
                    void handleToggleReminder({ checkOutTime: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl bg-[#F6F7FC] dark:bg-white/5 border border-slate-200/80 dark:border-white/10 font-mono tabular-nums text-sm"
                />
              </div>
            </div>
          ) : (
            <p className="text-xs font-mono tabular-nums text-[#5D6687] dark:text-slate-300">
              {t.settings.reminders.followingScheduleHint
                .replace('{wdStart}', activeSchedule.weekdayStart)
                .replace('{wdEnd}', activeSchedule.weekdayEnd)
                .replace('{satStart}', activeSchedule.saturdayStart)
                .replace('{satEnd}', activeSchedule.saturdayEnd)}
            </p>
          )}

          <div className="pt-3 border-t border-slate-100 dark:border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="text-[#5D6687] dark:text-slate-300">
              <span>{t.settings.reminders.permissionLabel}: </span>
              <strong className="text-[#172033] dark:text-white">
                {notifPermission === 'granted'
                  ? t.settings.reminders.permissionGranted
                  : notifPermission === 'denied'
                    ? t.settings.reminders.permissionDenied
                    : notifPermission === 'default'
                      ? t.settings.reminders.permissionDefault
                      : t.settings.reminders.permissionUnsupported}
              </strong>
            </div>

            {notifPermission === 'default' && (
              <button
                type="button"
                onClick={() => void handleRequestNotifPermission()}
                className="px-3.5 py-2 rounded-xl bg-[#EEF1FF] dark:bg-[#4F6BFF]/20 text-xs font-semibold text-[#4F6BFF] dark:text-[#9CB0FF] hover:bg-[#E0E5FF] dark:hover:bg-[#4F6BFF]/30 transition-colors min-h-[36px]"
              >
                {t.settings.reminders.enableBrowserNotifBtn}
              </button>
            )}
          </div>

          <p className="text-xs text-[#7B8498] dark:text-slate-400 leading-relaxed">
            {t.settings.reminders.limitationNote}
          </p>
        </div>
      </section>

      {/* Appearance */}
      <section className="rounded-2xl bg-white/95 dark:bg-[#141A2E]/95 p-6 shadow-[0_8px_28px_-12px_rgba(79,107,255,0.12),0_2px_10px_-4px_rgba(19,24,48,0.05)] border border-white/80 dark:border-white/5 space-y-5">
        <div>
          <h2 className="text-lg font-semibold text-[#172033] dark:text-white">
            {t.settings.appearance.title}
          </h2>
          <p className="mt-1 text-sm text-[#7B8498] dark:text-slate-400">
            {t.settings.appearance.description}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {appearanceOptions.map(({ id, label, icon: Icon }) => {
            const active = appearance === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onAppearanceChange(id)}
                aria-pressed={active}
                className={`flex items-center justify-center gap-2.5 px-4 py-3 rounded-xl text-sm font-semibold transition-all duration-150 min-h-[48px] ${
                  active
                    ? 'bg-[#172033] dark:bg-white text-white dark:text-[#172033] shadow-sm'
                    : 'bg-[#F3F5FC] dark:bg-white/5 text-[#7B8498] dark:text-slate-300 hover:bg-[#E7EBF8] dark:hover:bg-white/10'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3 text-xs text-[#7B8498] dark:text-slate-400">
          <span
            aria-hidden="true"
            className="w-6 h-3 rounded-full tf-gradient-bg shrink-0"
          />
          <span>{t.settings.appearance.accentNote}</span>
        </div>
      </section>

      {/* Data & Reports (Excel / PDF / Full Backup & Restore) */}
      <DataReportsSection
        todayKey={todayKey}
        dbStatus={dbStatus}
        officeRecords={officeRecords}
        wfhRecords={wfhRecords}
        adjustments={adjustments}
        dayMarkers={dayMarkers}
        officeSchedules={officeSchedules}
        workingDaysFallback={activeWorkingDays}
        recordCounts={recordCounts}
        onAfterRestore={onAfterRestore}
        onToast={onToast}
      />
    </div>
  );
}
