import { useCallback, useEffect, useState } from 'react';
import type {
  AppSettingsRecord,
  AttendanceAdjustmentRecord,
  DayMarkerKind,
  DayMarkerRecord,
  OfficeAttendanceRecord,
  OfficeScheduleVersion,
  ReminderPreferences,
  WfhAttendanceRecord,
} from '../db';
import {
  addManualOfficeSession,
  addManualOtAdjustment,
  addManualWfhSession,
  correctOfficeRecord,
  correctWfhRecord,
  deleteDayMarker,
  loadWorkspaceData,
  officeCheckIn,
  officeCheckOut,
  removeManualOtAdjustment,
  saveAppSettings,
  saveDayMarker,
  saveOfficeScheduleVersion,
  saveReminderPreferences,
  wfhCheckIn,
  wfhCheckOut,
  type ManualSessionInput,
  type RecordCorrectionInput,
  type ServiceResult,
} from '../services/attendanceService';
import type { ScheduleDraftInput } from '../utils/scheduleResolver';

export interface UseAttendanceDataResult {
  isLoading: boolean;
  loadError: string | null;
  officeRecords: OfficeAttendanceRecord[];
  wfhRecords: WfhAttendanceRecord[];
  adjustments: AttendanceAdjustmentRecord[];
  dayMarkers: DayMarkerRecord[];
  officeSchedules: OfficeScheduleVersion[];
  persistedSettings: AppSettingsRecord | null;
  reload: () => Promise<void>;
  checkInOffice: (note?: string) => Promise<ServiceResult<OfficeAttendanceRecord>>;
  checkOutOffice: (
    recordId: string,
    note?: string,
  ) => Promise<ServiceResult<OfficeAttendanceRecord>>;
  checkInWfh: (note?: string) => Promise<ServiceResult<WfhAttendanceRecord>>;
  checkOutWfh: (
    recordId: string,
    note?: string,
  ) => Promise<ServiceResult<WfhAttendanceRecord>>;
  addOfficeManual: (
    input: ManualSessionInput,
  ) => Promise<ServiceResult<OfficeAttendanceRecord>>;
  addWfhManual: (
    input: ManualSessionInput,
  ) => Promise<ServiceResult<WfhAttendanceRecord>>;
  updateOfficeCorrection: (
    recordId: string,
    input: RecordCorrectionInput,
  ) => Promise<ServiceResult<OfficeAttendanceRecord>>;
  updateWfhCorrection: (
    recordId: string,
    input: RecordCorrectionInput,
  ) => Promise<ServiceResult<WfhAttendanceRecord>>;
  createOtAdjustment: (
    officeRecordId: string,
    offsetMinutes: number,
    reason: string,
  ) => Promise<ServiceResult<AttendanceAdjustmentRecord>>;
  deleteOtAdjustment: (adjustmentId: string) => Promise<ServiceResult<string>>;
  setDayMarker: (
    date: string,
    kind: DayMarkerKind,
    label: string,
  ) => Promise<ServiceResult<DayMarkerRecord>>;
  clearDayMarker: (date: string) => Promise<ServiceResult<string>>;
  saveScheduleVersion: (
    draft: ScheduleDraftInput,
  ) => Promise<ServiceResult<OfficeScheduleVersion>>;
  persistSettings: (
    record: Omit<AppSettingsRecord, 'id' | 'updatedAt' | 'officeSchedule'>,
  ) => Promise<ServiceResult<AppSettingsRecord>>;
  persistReminders: (
    reminders: ReminderPreferences,
  ) => Promise<ServiceResult<AppSettingsRecord>>;
}

export function useAttendanceData(): UseAttendanceDataResult {
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [officeRecords, setOfficeRecords] = useState<OfficeAttendanceRecord[]>([]);
  const [wfhRecords, setWfhRecords] = useState<WfhAttendanceRecord[]>([]);
  const [adjustments, setAdjustments] = useState<AttendanceAdjustmentRecord[]>([]);
  const [dayMarkers, setDayMarkers] = useState<DayMarkerRecord[]>([]);
  const [officeSchedules, setOfficeSchedules] = useState<OfficeScheduleVersion[]>(
    [],
  );
  const [persistedSettings, setPersistedSettings] =
    useState<AppSettingsRecord | null>(null);

  const reload = useCallback(async () => {
    const res = await loadWorkspaceData();
    if (!res.ok) {
      setLoadError(res.error.message);
      setIsLoading(false);
      return;
    }
    setLoadError(null);
    setOfficeRecords(res.data.officeRecords);
    setWfhRecords(res.data.wfhRecords);
    setAdjustments(res.data.adjustments);
    setDayMarkers(res.data.dayMarkers);
    setOfficeSchedules(res.data.officeSchedules);
    setPersistedSettings(res.data.settings);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const checkInOffice = useCallback(
    async (note = '') => {
      const res = await officeCheckIn(new Date().toISOString(), note);
      if (res.ok) {
        await reload();
      }
      return res;
    },
    [reload],
  );

  const checkOutOffice = useCallback(
    async (recordId: string, note?: string) => {
      const res = await officeCheckOut(recordId, new Date().toISOString(), note);
      if (res.ok) {
        await reload();
      }
      return res;
    },
    [reload],
  );

  const checkInWfh = useCallback(
    async (note = '') => {
      const res = await wfhCheckIn(new Date().toISOString(), note);
      if (res.ok) {
        await reload();
      }
      return res;
    },
    [reload],
  );

  const checkOutWfh = useCallback(
    async (recordId: string, note?: string) => {
      const res = await wfhCheckOut(recordId, new Date().toISOString(), note);
      if (res.ok) {
        await reload();
      }
      return res;
    },
    [reload],
  );

  const updateOfficeCorrection = useCallback(
    async (recordId: string, input: RecordCorrectionInput) => {
      const res = await correctOfficeRecord(recordId, input);
      if (res.ok) {
        await reload();
      }
      return res;
    },
    [reload],
  );

  const updateWfhCorrection = useCallback(
    async (recordId: string, input: RecordCorrectionInput) => {
      const res = await correctWfhRecord(recordId, input);
      if (res.ok) {
        await reload();
      }
      return res;
    },
    [reload],
  );

  const createOtAdjustment = useCallback(
    async (officeRecordId: string, offsetMinutes: number, reason: string) => {
      const res = await addManualOtAdjustment(
        officeRecordId,
        offsetMinutes,
        reason,
      );
      if (res.ok) {
        await reload();
      }
      return res;
    },
    [reload],
  );

  const deleteOtAdjustment = useCallback(
    async (adjustmentId: string) => {
      const res = await removeManualOtAdjustment(adjustmentId);
      if (res.ok) {
        await reload();
      }
      return res;
    },
    [reload],
  );

  const setDayMarker = useCallback(
    async (date: string, kind: DayMarkerKind, label: string) => {
      const res = await saveDayMarker({ date, kind, label });
      if (res.ok) {
        await reload();
      }
      return res;
    },
    [reload],
  );

  const clearDayMarker = useCallback(
    async (date: string) => {
      const res = await deleteDayMarker(date);
      if (res.ok) {
        await reload();
      }
      return res;
    },
    [reload],
  );

  const saveScheduleVersion = useCallback(
    async (draft: ScheduleDraftInput) => {
      const res = await saveOfficeScheduleVersion(draft);
      if (res.ok) {
        await reload();
      }
      return res;
    },
    [reload],
  );

  const addOfficeManual = useCallback(
    async (input: ManualSessionInput) => {
      const res = await addManualOfficeSession(input);
      if (res.ok) {
        await reload();
      }
      return res;
    },
    [reload],
  );

  const addWfhManual = useCallback(
    async (input: ManualSessionInput) => {
      const res = await addManualWfhSession(input);
      if (res.ok) {
        await reload();
      }
      return res;
    },
    [reload],
  );

  const persistSettings = useCallback(
    async (record: Omit<AppSettingsRecord, 'id' | 'updatedAt' | 'officeSchedule'>) => {
      const res = await saveAppSettings(record);
      if (res.ok) {
        setPersistedSettings(res.data);
      }
      return res;
    },
    [],
  );

  const persistReminders = useCallback(async (reminders: ReminderPreferences) => {
    const res = await saveReminderPreferences(reminders);
    if (res.ok) {
      setPersistedSettings(res.data);
    }
    return res;
  }, []);

  return {
    isLoading,
    loadError,
    officeRecords,
    wfhRecords,
    adjustments,
    dayMarkers,
    officeSchedules,
    persistedSettings,
    reload,
    checkInOffice,
    checkOutOffice,
    checkInWfh,
    checkOutWfh,
    addOfficeManual,
    addWfhManual,
    updateOfficeCorrection,
    updateWfhCorrection,
    createOtAdjustment,
    deleteOtAdjustment,
    setDayMarker,
    clearDayMarker,
    saveScheduleVersion,
    persistSettings,
    persistReminders,
  };
}
