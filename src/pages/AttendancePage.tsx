import { useMemo, useState } from 'react';
import { AlertTriangle, Building2, Globe, Laptop } from 'lucide-react';
import { DailyDetailModal } from '../components/attendance/DailyDetailModal';
import { OfficeAttendanceTab } from '../components/attendance/OfficeAttendanceTab';
import { RecordDetailModal } from '../components/attendance/RecordDetailModal';
import { WfhAttendanceTab } from '../components/attendance/WfhAttendanceTab';
import type {
  AttendanceAdjustmentRecord,
  OfficeAttendanceRecord,
  OfficeScheduleVersion,
  WfhAttendanceRecord,
} from '../db';
import { useI18n } from '../i18n';
import type {
  RecordCorrectionInput,
  ServiceResult,
} from '../services/attendanceService';
import type { AttendanceTabId } from '../types/navigation';
import { detectSessionOverlaps } from '../utils/attendanceCalc';
import {
  groupOfficeByDate,
  groupOverlapsByDate,
  groupWfhByDate,
} from '../utils/dailyHistory';
import {
  formatVietnamShortDate,
  getVietnamDateKey,
} from '../utils/vietnamTime';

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
  onCorrectOffice,
  onCorrectWfh,
  onAddAdjustment,
  onRemoveAdjustment,
  onToast,
}: AttendancePageProps) {
  const { locale, t } = useI18n();
  const todayKey = getVietnamDateKey(now);
  const [selectedRef, setSelectedRef] = useState<{
    type: 'office' | 'wfh';
    id: string;
  } | null>(null);
  const [selectedDaily, setSelectedDaily] = useState<{
    mode: 'office' | 'wfh';
    businessDate: string;
  } | null>(null);

  const selectedRecord =
    selectedRef === null
      ? null
      : selectedRef.type === 'office'
        ? officeRecords.find((r) => r.id === selectedRef.id) ?? null
        : wfhRecords.find((r) => r.id === selectedRef.id) ?? null;

  const overlaps = detectSessionOverlaps(officeRecords, wfhRecords, now.getTime());
  const latestOverlap = overlaps[0] ?? null;

  const officeDailyMap = useMemo(() => {
    const groups = groupOfficeByDate(
      officeRecords,
      adjustments,
      officeSchedules,
      todayKey,
    );
    return new Map(groups.map((g) => [g.businessDate, g]));
  }, [officeRecords, adjustments, officeSchedules, todayKey]);

  const wfhDailyMap = useMemo(() => {
    const groups = groupWfhByDate(wfhRecords, todayKey);
    return new Map(groups.map((g) => [g.businessDate, g]));
  }, [wfhRecords, todayKey]);

  const overlapsByDate = useMemo(
    () => groupOverlapsByDate(officeRecords, wfhRecords, now.getTime()),
    [officeRecords, wfhRecords, now],
  );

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

      {/* Non-destructive Office & WFH Overlap Warning */}
      {latestOverlap && (
        <div
          role="alert"
          className="rounded-2xl bg-sky-50 dark:bg-[#38BDF8]/10 border border-sky-200 dark:border-[#38BDF8]/30 px-4 py-3.5 flex items-start gap-3"
        >
          <AlertTriangle className="w-5 h-5 text-[#0284C7] dark:text-[#7DD3FC] shrink-0 mt-0.5" />
          <div className="text-sm text-sky-950 dark:text-sky-100">
            <div className="font-semibold">{t.attendance.overlapWarningTitle}</div>
            <p className="mt-0.5 text-xs leading-relaxed text-sky-900 dark:text-sky-200">
              {t.attendance.overlapWarningDesc
                .replace('{minutes}', String(latestOverlap.overlapMinutes))
                .replace(
                  '{date}',
                  formatVietnamShortDate(latestOverlap.businessDate, locale),
                )}
            </p>
          </div>
        </div>
      )}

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
          onToast={onToast}
        />
      )}

      {selectedDaily && !selectedRecord && (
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
