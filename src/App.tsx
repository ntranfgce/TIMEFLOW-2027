/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { ToastHost } from './components/common/ToastHost';
import { AppShell } from './components/layout/AppShell';
import { useAttendanceData } from './hooks/useAttendanceData';
import { useClock } from './hooks/useClock';
import { useDatabaseInit } from './hooks/useDatabaseInit';
import { useTheme } from './hooks/useTheme';
import { useToast } from './hooks/useToast';
import { I18nProvider, useI18n } from './i18n';
import { AttendancePage } from './pages/AttendancePage';
import { CalendarPage } from './pages/CalendarPage';
import { DashboardPage } from './pages/DashboardPage';
import { SettingsPage } from './pages/SettingsPage';
import {
  DEFAULT_OFFICE_SCHEDULE,
  DEFAULT_WORKING_DAYS,
  type AttendanceTabId,
  type PageId,
  type WeekdayKey,
} from './types/navigation';
import {
  normalizeWorkingDays,
  resolveScheduleForDate,
  resolveScheduleVersionForDate,
  type ScheduleDraftInput,
} from './utils/scheduleResolver';
import { getVietnamDateKey } from './utils/vietnamTime';

function TimeflowWorkspace() {
  const { language, t } = useI18n();
  const now = useClock();
  const todayKey = getVietnamDateKey(now);
  const { appearance, setAppearance } = useTheme();
  const dbStatus = useDatabaseInit();
  const { toast, showToast, dismissToast } = useToast();
  const attendance = useAttendanceData();

  const [activePage, setActivePage] = useState<PageId>('dashboard');
  const [activeAttendanceTab, setActiveAttendanceTab] =
    useState<AttendanceTabId>('office');
  const [displayName, setDisplayName] = useState<string>('');
  const [workingDaysFallback, setWorkingDaysFallback] = useState<WeekdayKey[]>(
    DEFAULT_WORKING_DAYS,
  );
  const [hydratedSettings, setHydratedSettings] = useState(false);

  // Hydrate persisted general preferences from IndexedDB v3 once loaded
  useEffect(() => {
    if (hydratedSettings || attendance.isLoading) {
      return;
    }
    if (attendance.persistedSettings) {
      setDisplayName(attendance.persistedSettings.displayName);
      setWorkingDaysFallback(
        normalizeWorkingDays(attendance.persistedSettings.workingDays),
      );
    }
    setHydratedSettings(true);
  }, [hydratedSettings, attendance.isLoading, attendance.persistedSettings]);

  const activeScheduleVersion = resolveScheduleVersionForDate(
    attendance.officeSchedules,
    todayKey,
  );
  const activeOfficeSchedule = resolveScheduleForDate(
    attendance.officeSchedules,
    todayKey,
  );
  const currentWorkingDays =
    activeScheduleVersion?.workingDays ?? workingDaysFallback;
  const hasTodayOfficeRecord = attendance.officeRecords.some(
    (r) => r.businessDate === todayKey,
  );

  const handleSaveGeneralSettings = async () => {
    const res = await attendance.persistSettings({
      displayName: displayName.trim(),
      language,
      appearance,
      workingHours: {
        startTime: activeOfficeSchedule.weekdayStart,
        endTime: activeOfficeSchedule.weekdayEnd,
        breakMinutes: 60,
      },
      workingDays: currentWorkingDays,
    });
    if (res.ok) {
      showToast(t.common.savedNotice);
    } else {
      showToast(t.common.errors[res.error.code]);
    }
  };

  const handleSaveScheduleVersion = async (draft: ScheduleDraftInput) => {
    const res = await attendance.saveScheduleVersion(draft);
    if (res.ok) {
      showToast(t.settings.workingHours.scheduleSavedToast);
    } else {
      showToast(t.common.errors[res.error.code]);
    }
    return res;
  };

  const handleResetDefaults = async () => {
    setDisplayName('');
    setWorkingDaysFallback(DEFAULT_WORKING_DAYS);
    setAppearance('light');

    const [settingsRes, scheduleRes] = await Promise.all([
      attendance.persistSettings({
        displayName: '',
        language,
        appearance: 'light',
        workingHours: {
          startTime: DEFAULT_OFFICE_SCHEDULE.weekdayStart,
          endTime: DEFAULT_OFFICE_SCHEDULE.weekdayEnd,
          breakMinutes: 60,
        },
        workingDays: DEFAULT_WORKING_DAYS,
      }),
      attendance.saveScheduleVersion({
        effectiveFrom: todayKey,
        weekdayStart: DEFAULT_OFFICE_SCHEDULE.weekdayStart,
        weekdayEnd: DEFAULT_OFFICE_SCHEDULE.weekdayEnd,
        saturdayStart: DEFAULT_OFFICE_SCHEDULE.saturdayStart,
        saturdayEnd: DEFAULT_OFFICE_SCHEDULE.saturdayEnd,
        workingDays: DEFAULT_WORKING_DAYS,
      }),
    ]);

    if (settingsRes.ok && scheduleRes.ok) {
      showToast(t.settings.workingHours.scheduleSavedToast);
    } else if (!scheduleRes.ok) {
      showToast(t.common.errors[scheduleRes.error.code]);
    } else if (!settingsRes.ok) {
      showToast(t.common.errors[settingsRes.error.code]);
    }
  };

  const handleNavigate = (page: PageId) => {
    setActivePage(page);
    window.scrollTo({ top: 0 });
  };

  const handleOpenAttendanceTab = (tab: AttendanceTabId) => {
    setActiveAttendanceTab(tab);
    setActivePage('attendance');
    window.scrollTo({ top: 0 });
  };

  return (
    <AppShell
      activePage={activePage}
      displayName={displayName}
      onNavigate={handleNavigate}
    >
      {activePage === 'dashboard' && (
        <DashboardPage
          now={now}
          displayName={displayName}
          officeSchedules={attendance.officeSchedules}
          officeRecords={attendance.officeRecords}
          wfhRecords={attendance.wfhRecords}
          adjustments={attendance.adjustments}
          onNavigate={handleNavigate}
          onOpenAttendanceTab={handleOpenAttendanceTab}
        />
      )}

      {activePage === 'attendance' && (
        <AttendancePage
          now={now}
          activeTab={activeAttendanceTab}
          onTabChange={setActiveAttendanceTab}
          officeSchedules={attendance.officeSchedules}
          officeRecords={attendance.officeRecords}
          wfhRecords={attendance.wfhRecords}
          adjustments={attendance.adjustments}
          onCheckInOffice={attendance.checkInOffice}
          onCheckOutOffice={attendance.checkOutOffice}
          onCheckInWfh={attendance.checkInWfh}
          onCheckOutWfh={attendance.checkOutWfh}
          onCorrectOffice={attendance.updateOfficeCorrection}
          onCorrectWfh={attendance.updateWfhCorrection}
          onAddAdjustment={attendance.createOtAdjustment}
          onRemoveAdjustment={attendance.deleteOtAdjustment}
          onToast={showToast}
        />
      )}

      {activePage === 'calendar' && (
        <CalendarPage
          today={now}
          workingDays={currentWorkingDays}
          officeSchedules={attendance.officeSchedules}
          officeRecords={attendance.officeRecords}
          wfhRecords={attendance.wfhRecords}
          adjustments={attendance.adjustments}
          dayMarkers={attendance.dayMarkers}
          onSaveMarker={attendance.setDayMarker}
          onClearMarker={attendance.clearDayMarker}
          onCorrectOffice={attendance.updateOfficeCorrection}
          onCorrectWfh={attendance.updateWfhCorrection}
          onAddAdjustment={attendance.createOtAdjustment}
          onRemoveAdjustment={attendance.deleteOtAdjustment}
          onToast={showToast}
        />
      )}

      {activePage === 'settings' && (
        <SettingsPage
          todayKey={todayKey}
          hasTodayOfficeRecord={hasTodayOfficeRecord}
          displayName={displayName}
          onDisplayNameChange={setDisplayName}
          officeSchedules={attendance.officeSchedules}
          activeSchedule={activeOfficeSchedule}
          activeWorkingDays={currentWorkingDays}
          appearance={appearance}
          onAppearanceChange={setAppearance}
          onSaveGeneralSettings={handleSaveGeneralSettings}
          onSaveScheduleVersion={handleSaveScheduleVersion}
          onResetDefaults={handleResetDefaults}
          dbStatus={dbStatus}
          recordCounts={{
            office: attendance.officeRecords.length,
            wfh: attendance.wfhRecords.length,
            adjustments: attendance.adjustments.length,
            schedules: attendance.officeSchedules.length,
          }}
        />
      )}

      <ToastHost toast={toast} onDismiss={dismissToast} />
    </AppShell>
  );
}

export default function App() {
  return (
    <I18nProvider>
      <TimeflowWorkspace />
    </I18nProvider>
  );
}
