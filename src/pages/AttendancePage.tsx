import { useMemo, useState } from 'react';
import { Building2, Globe, Laptop } from 'lucide-react';
import { AttendanceAssistantCard } from '../components/attendance/AttendanceAssistantCard';
import { DailyDetailModal } from '../components/attendance/DailyDetailModal';
import { ManualSessionModal } from '../components/attendance/ManualSessionModal';
import { OfficeAttendanceTab } from '../components/attendance/OfficeAttendanceTab';
import { RecordDetailModal } from '../components/attendance/RecordDetailModal';
import { WfhAttendanceTab } from '../components/attendance/WfhAttendanceTab';
import type {
  AttendanceAdjustmentRecord,
  OfficeAttendanceRecord,
  OfficeScheduleVersion,
  RecordType,
  WfhAttendanceRecord,
} from '../db';
import { useI18n } from '../i18n';
import type {
  ManualSessionInput,
  RecordCorrectionInput,
  ServiceResult,
} from '../services/attendanceService';
import type { AttendanceTabId } from '../types/navigation';
import {
  groupOfficeByDate,
  groupOverlapsByDate,
  groupWfhByDate,
} from '../utils/dailyHistory';
import {
  buildAttendanceAssistantItems,
  type AttendanceAssistantItem,
} from '../utils/sessionValidation';
import { getVietnamDateKey } from '../utils/vietnamTime';

interface AttendancePageProps {
  now: Date;
  activeTab: AttendanceTabId;
  onTabChange: (tab: AttendanceTabId) => void;
  officeSchedules: readonly OfficeScheduleVersion[];
  officeRecords: readonly OfficeAttendanceRecord[];
  wfhRecords: readonly WfhAttendanceRecord[];
  adjustments: readonly AttendanceAdjustmentRecord[];
  onCheckInOffice: (note?: string) => Promise<ServiceResult<OfficeAttendanceRecord>>;
  onCheckOutOffice: (
    recordId: string,
    note?: string,
  ) => Promise<ServiceResult<OfficeAttendanceRecord>>;
  onCheckInWfh: (note?: string) => Promise<ServiceResult<WfhAttendanceRecord>>;
  onCheckOutWfh: (
    recordId: string,
    note?: string,
  ) => Promise<ServiceResult<WfhAttendanceRecord>>;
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

export function AttendancePage({
  now,
  activeTab,
  onTabChange,
  officeSchedules,
  officeRecords,
  wfhRecords,
  adjustments,
  onCheckInOffice,
  onCheckOutOffice,
  onCheckInWfh,
  onCheckOutWfh,
  onAddOfficeManual,
  onAddWfhManual,
  onCorrectOffice,
  onCorrectWfh,
  onAddAdjustment,
  onRemoveAdjustment,
  onToast,
}: AttendancePageProps) {
  const { t } = useI18n();
  const todayKey = getVietnamDateKey(now);
  const [selectedRef, setSelectedRef] = useState<{
    type: 'office' | 'wfh';
    id: string;
  } | null>(null);
  const [selectedDaily, setSelectedDaily] = useState<{
    mode: 'office' | 'wfh';
    businessDate: string;
  } | null>(null);
  const [manualModalTarget, setManualModalTarget] = useState<{
    type: RecordType;
    date: string;
  } | null>(null);

  const selectedRecord =
    selectedRef === null
      ? null
      : selectedRef.type === 'office'
        ? officeRecords.find((r) => r.id === selectedRef.id) ?? null
        : wfhRecords.find((r) => r.id === selectedRef.id) ?? null;

  const officeDailyGroups = useMemo(
    () => groupOfficeByDate(officeRecords, adjustments, officeSchedules, todayKey),
    [officeRecords, adjustments, officeSchedules, todayKey],
  );
  const officeDailyMap = useMemo(
    () => new Map(officeDailyGroups.map((g) => [g.businessDate, g])),
    [officeDailyGroups],
  );

  const wfhDailyGroups = useMemo(
    () => groupWfhByDate(wfhRecords, todayKey),
    [wfhRecords, todayKey],
  );
  const wfhDailyMap = useMemo(
    () => new Map(wfhDailyGroups.map((g) => [g.businessDate, g])),
    [wfhDailyGroups],
  );

  const overlapsByDate = useMemo(
    () => groupOverlapsByDate(officeRecords, wfhRecords, now.getTime()),
    [officeRecords, wfhRecords, now],
  );

  const assistantItems = useMemo(
    () =>
      buildAttendanceAssistantItems(
        officeDailyGroups,
        wfhDailyGroups,
        overlapsByDate,
      ),
    [officeDailyGroups, wfhDailyGroups, overlapsByDate],
  );

  const handleInspectAssistantItem = (item: AttendanceAssistantItem) => {
    if (item.recordType === 'both') {
      setSelectedDaily({ mode: 'office', businessDate: item.dateKey });
      return;
    }
    if (item.recordId) {
      onTabChange(item.recordType);
      setSelectedRef({ type: item.recordType, id: item.recordId });
      return;
    }
    onTabChange(item.recordType);
    setSelectedDaily({ mode: item.recordType, businessDate: item.dateKey });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#172033] dark:text-white">
            {t.attendance.title}
          </h1>
          <p className="mt-1.5 text-sm text-[#7B8498] dark:text-slate-400">
            {t.attendance.subtitle}
          </p>
        </div>

        <div className="inline-flex items-center gap-2 text-xs font-medium text-[#7B8498] dark:text-slate-300 bg-white/85 dark:bg-white/5 px-3.5 py-2 rounded-xl border border-slate-200/70 dark:border-white/10 self-start sm:self-auto">
          <Globe className="w-3.5 h-3.5 text-[#4F6BFF] shrink-0" />
          <span>{t.attendance.timezoneHint}</span>
        </div>
      </div>

      {/* Prominent Office / WFH Tab Switcher */}
      <div
        role="tablist"
        aria-label={t.attendance.title}
        className="grid grid-cols-2 gap-1.5 p-1.5 rounded-2xl bg-[#ECEFFA] dark:bg-white/10 max-w-md"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'office'}
          onClick={() => onTabChange('office')}
          className={`flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold transition-all duration-150 min-h-[44px] whitespace-nowrap ${
            activeTab === 'office'
              ? 'tf-gradient-bg text-white shadow-[0_8px_18px_-8px_rgba(79,107,255,0.6)]'
              : 'text-[#5D6687] dark:text-slate-300 hover:text-[#172033] dark:hover:text-white'
          }`}
        >
          <Building2 className="w-4 h-4 shrink-0" />
          <span className="truncate">{t.attendance.tabs.office}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'wfh'}
          onClick={() => onTabChange('wfh')}
          className={`flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold transition-all duration-150 min-h-[44px] whitespace-nowrap ${
            activeTab === 'wfh'
              ? 'bg-gradient-to-r from-[#0EA5E9] to-[#4F6BFF] text-white shadow-[0_8px_18px_-8px_rgba(14,165,233,0.55)]'
              : 'text-[#5D6687] dark:text-slate-300 hover:text-[#172033] dark:hover:text-white'
          }`}
        >
          <Laptop className="w-4 h-4 shrink-0" />
          <span className="sm:hidden">WFH</span>
          <span className="hidden sm:inline">{t.attendance.tabs.wfh}</span>
        </button>
      </div>

      {/* Contextual Attendance Assistant (reusing M2/M3 warnings) */}
      <AttendanceAssistantCard
        items={assistantItems}
        onInspectItem={handleInspectAssistantItem}
      />

      {activeTab === 'office' ? (
        <OfficeAttendanceTab
          now={now}
          officeSchedules={officeSchedules}
          records={officeRecords}
          adjustments={adjustments}
          onCheckIn={onCheckInOffice}
          onCheckOut={onCheckOutOffice}
          onInspectRecord={(rec) => setSelectedRef({ type: 'office', id: rec.id })}
          onInspectDate={(businessDate) =>
            setSelectedDaily({ mode: 'office', businessDate })
          }
          onOpenManualAdd={() =>
            setManualModalTarget({ type: 'office', date: todayKey })
          }
          onToast={onToast}
        />
      ) : (
        <WfhAttendanceTab
          now={now}
          records={wfhRecords}
          onCheckIn={onCheckInWfh}
          onCheckOut={onCheckOutWfh}
          onInspectRecord={(rec) => setSelectedRef({ type: 'wfh', id: rec.id })}
          onInspectDate={(businessDate) =>
            setSelectedDaily({ mode: 'wfh', businessDate })
          }
          onOpenManualAdd={() =>
            setManualModalTarget({ type: 'wfh', date: todayKey })
          }
          onToast={onToast}
        />
      )}

      {selectedDaily && !selectedRecord && !manualModalTarget && (
        <DailyDetailModal
          mode={selectedDaily.mode}
          businessDate={selectedDaily.businessDate}
          officeSummary={officeDailyMap.get(selectedDaily.businessDate) ?? null}
          wfhSummary={wfhDailyMap.get(selectedDaily.businessDate) ?? null}
          officeSchedules={officeSchedules}
          overlapWarnings={overlapsByDate.get(selectedDaily.businessDate) ?? []}
          onClose={() => setSelectedDaily(null)}
          onEditSession={(rec) =>
            setSelectedRef({ type: rec.recordType, id: rec.id })
          }
          onAddSession={(businessDate, mode) =>
            setManualModalTarget({ type: mode, date: businessDate })
          }
        />
      )}

      {manualModalTarget && (
        <ManualSessionModal
          initialType={manualModalTarget.type}
          initialDate={manualModalTarget.date}
          officeRecords={officeRecords}
          wfhRecords={wfhRecords}
          officeSchedules={officeSchedules}
          referenceNowMs={now.getTime()}
          onClose={() => setManualModalTarget(null)}
          onAddOffice={onAddOfficeManual}
          onAddWfh={onAddWfhManual}
          onOpenExistingRecord={(rec) =>
            setSelectedRef({ type: rec.recordType, id: rec.id })
          }
          onToast={onToast}
        />
      )}

      {selectedRecord && (
        <RecordDetailModal
          record={selectedRecord}
          adjustments={adjustments}
          officeSchedules={officeSchedules}
          onClose={() => setSelectedRef(null)}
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
