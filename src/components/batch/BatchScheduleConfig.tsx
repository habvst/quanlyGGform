/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  CalendarDays,
  CalendarX2,
  CheckCircle2,
  Clock,
  Filter,
  Info,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Table2,
  Timer,
  Trash2,
  Unlock,
  X,
  Zap,
} from 'lucide-react';
import {
  BatchCampaignConfig,
  BatchFormExecutionPlan,
  BatchFormMetadata,
} from '../../lib/batchAutomationTypes';
import {
  expandExcludedDateRange,
  generateInterleavedSchedule,
  getDefaultVnTodayDateLocal,
  isEvaluationTimeField,
  parseExcludedDateList,
} from '../../lib/batchAutomationEngine';
import { BatchScheduleCalendar } from './BatchScheduleCalendar';

interface BatchScheduleConfigProps {
  campaign: BatchCampaignConfig;
  selectedMetas: BatchFormMetadata[];
  onUpdateCampaign: (patch: Partial<BatchCampaignConfig>) => void;
  onUpdateFormPlan: (formId: string, patch: Partial<BatchFormExecutionPlan>) => void;
}

const WEEKDAYS: Array<{ value: number; short: string; label: string }> = [
  { value: 1, short: 'T2', label: 'Thứ 2' },
  { value: 2, short: 'T3', label: 'Thứ 3' },
  { value: 3, short: 'T4', label: 'Thứ 4' },
  { value: 4, short: 'T5', label: 'Thứ 5' },
  { value: 5, short: 'T6', label: 'Thứ 6' },
  { value: 6, short: 'T7', label: 'Thứ 7' },
  { value: 0, short: 'CN', label: 'Chủ nhật' },
];

function formatVnDate(dateLocal: string): string {
  const m = String(dateLocal || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : dateLocal;
}

export const BatchScheduleConfig: React.FC<BatchScheduleConfigProps> = ({
  campaign,
  selectedMetas,
  onUpdateCampaign,
  onUpdateFormPlan,
}) => {
  const [previewMode, setPreviewMode] = useState<'table' | 'calendar'>('table');
  const [formFilterId, setFormFilterId] = useState<string>('all');
  const [showAllRows, setShowAllRows] = useState(false);

  const [singleExcludeDate, setSingleExcludeDate] = useState<string>('');
  const [singleExcludeEndDate, setSingleExcludeEndDate] = useState<string>('');
  const [excludeRangeError, setExcludeRangeError] = useState<string>('');
  const [bulkExcludeText, setBulkExcludeText] = useState<string>('');
  const [bulkErrorMsg, setBulkErrorMsg] = useState<string>('');
  const [showBulkInput, setShowBulkInput] = useState(false);

  const isScheduled = campaign.mode === 'scheduled';
  const hasEvalField = useMemo(
    () =>
      campaign.sharedFields.some(
        (f) =>
          f.members.some((m) => campaign.selectedFormIds.includes(m.formId)) &&
          isEvaluationTimeField(f)
      ),
    [campaign.sharedFields, campaign.selectedFormIds]
  );
  const evalFieldTitle = useMemo(() => {
    const f = campaign.sharedFields.find(
      (x) =>
        x.members.some((m) => campaign.selectedFormIds.includes(m.formId)) &&
        isEvaluationTimeField(x)
    );
    return f?.displayTitle || 'Thời gian đánh giá';
  }, [campaign.sharedFields, campaign.selectedFormIds]);
  const startDate =
    campaign.scheduleStartDate ||
    (campaign.startTimeLocal ? campaign.startTimeLocal.slice(0, 10) : getDefaultVnTodayDateLocal());
  const endDate = campaign.scheduleEndDate || startDate;
  const maxFormsPerDay = Math.max(1, Number(campaign.maxFormsPerDay || 3));
  const excludedDates = campaign.excludedDates || [];
  const excludedWeekdays = campaign.excludedWeekdays || [];

  const preview = useMemo(() => {
    const map = new Map<string, BatchFormMetadata>(selectedMetas.map((m) => [m.formId, m]));
    return generateInterleavedSchedule(campaign, map);
  }, [campaign, selectedMetas]);

  const planMap = useMemo(
    () => new Map<string, BatchFormExecutionPlan>(campaign.formPlans.map((p) => [p.formId, p])),
    [campaign.formPlans]
  );

  const diagnosticMap = useMemo(
    () => new Map(preview.formDiagnostics.map((d) => [d.formId, d])),
    [preview.formDiagnostics]
  );

  const distinctMonthsCount = useMemo(
    () => new Set(preview.validDates.map((d) => d.slice(0, 7))).size,
    [preview.validDates]
  );

  const updateScheduleParam = (patch: Partial<BatchCampaignConfig>) => {
    onUpdateCampaign({
      ...patch,
      scheduleLocked: false,
    });
  };

  const handleUpdatePlanParam = (formId: string, patch: Partial<BatchFormExecutionPlan>) => {
    onUpdateFormPlan(formId, patch);
    if (campaign.scheduleLocked) {
      onUpdateCampaign({ scheduleLocked: false });
    }
  };

  const toggleWeekday = (day: number) => {
    const exists = excludedWeekdays.includes(day);
    const next = exists
      ? excludedWeekdays.filter((d) => d !== day)
      : [...excludedWeekdays, day].sort((a, b) => a - b);
    updateScheduleParam({ excludedWeekdays: next });
  };

  const pendingExcludeRangePreview = useMemo(() => {
    if (!singleExcludeDate) return null;
    if (!singleExcludeEndDate) return { count: 1 };
    const { dates, error } = expandExcludedDateRange(singleExcludeDate, singleExcludeEndDate);
    if (error) return { count: 0, error };
    return { count: dates.length };
  }, [singleExcludeDate, singleExcludeEndDate]);

  const handleAddSingleExcludedDate = () => {
    setExcludeRangeError('');
    if (!singleExcludeDate) return;
    const { dates, error } = expandExcludedDateRange(singleExcludeDate, singleExcludeEndDate);
    if (error || dates.length === 0) {
      setExcludeRangeError(error || 'Khoảng ngày loại trừ không hợp lệ.');
      return;
    }
    const next = Array.from(new Set([...excludedDates, ...dates])).sort();
    updateScheduleParam({ excludedDates: next });
    setSingleExcludeDate('');
    setSingleExcludeEndDate('');
  };

  const handleAddBulkExcludedDates = () => {
    setBulkErrorMsg('');
    const { valid, invalid } = parseExcludedDateList(bulkExcludeText);
    if (valid.length === 0) {
      setBulkErrorMsg(
        invalid.length > 0
          ? `Không nhận diện được định dạng ngày/chuỗi ngày: ${invalid.slice(0, 5).join(', ')}. Dùng DD/MM/YYYY, YYYY-MM-DD hoặc "01/02/2027 - 07/02/2027".`
          : 'Vui lòng nhập ít nhất 1 ngày hoặc chuỗi ngày cần loại trừ.'
      );
      return;
    }
    const next = Array.from(new Set([...excludedDates, ...valid])).sort();
    updateScheduleParam({ excludedDates: next });
    setBulkExcludeText('');
    if (invalid.length > 0) {
      setBulkErrorMsg(`Đã thêm ${valid.length} ngày hợp lệ. Bỏ qua giá trị sai: ${invalid.slice(0, 5).join(', ')}.`);
    } else {
      setShowBulkInput(false);
    }
  };

  const handleRemoveExcludedDate = (dateLocal: string) => {
    updateScheduleParam({ excludedDates: excludedDates.filter((d) => d !== dateLocal) });
  };

  const handleReallocate = () => {
    onUpdateCampaign({
      scheduleSeed: Number(campaign.scheduleSeed || 1) + 1,
      scheduleLocked: false,
    });
  };

  const handleResetScheduleSeed = () => {
    onUpdateCampaign({
      scheduleSeed: 1,
      scheduleLocked: false,
    });
  };

  const handleConfirmSchedule = () => {
    if (!preview.feasible) return;
    onUpdateCampaign({
      scheduleLocked: true,
      totalPlanned: preview.totalPlanned,
      estimatedEndLocal: preview.estimatedEndLocal,
    });
  };

  const filteredItems = useMemo(
    () =>
      formFilterId === 'all'
        ? preview.items
        : preview.items.filter((item) => item.formId === formFilterId),
    [preview.items, formFilterId]
  );

  const visibleItems = showAllRows ? filteredItems : filteredItems.slice(0, 50);

  return (
    <div className="space-y-5 text-left">
      {/* Header + Summary KPIs */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="font-display font-bold text-base text-[#172B3A]">
              Bước 4: Phân bổ thời gian &amp; Lập lịch gửi tối ưu
            </h3>
            <p className="text-xs text-[#64748B] mt-0.5">
              {isScheduled && hasEvalField ? (
                <>
                  Đang ở chế độ <strong>Chạy theo lịch (Apps Script)</strong>: mục{' '}
                  <strong>&ldquo;{evalFieldTitle}&rdquo;</strong> ở Bước 3 sẽ tự động điền theo{' '}
                  <strong>thời điểm gửi phản hồi thực tế</strong> của lịch bên dưới (UTC+7).
                </>
              ) : (
                <>
                  Cấu hình <strong>thời điểm gửi phản hồi thực tế</strong> (Submission Timestamp) — độc lập hoàn toàn với giá trị <strong>Thời gian đánh giá</strong> điền bên trong Form (Bước 3). Thuật toán phân bổ <strong>cách đều và xa nhất có thể</strong> theo giờ Việt Nam (UTC+7).
                </>
              )}
            </p>
          </div>
          {campaign.scheduleLocked && preview.feasible && (
            <span className="self-start sm:self-center inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
              <Lock className="h-3.5 w-3.5" />
              Đã xác nhận lịch
            </span>
          )}
        </div>

        {/* Summary KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl bg-[#F0FDFA] border border-[#CCFBF1] p-3">
            <p className="text-[11px] font-medium text-[#0F766E]">Tổng lượt phản hồi</p>
            <p className="text-xl font-bold text-[#0F766E] font-mono mt-0.5">
              {preview.totalRequested}
            </p>
          </div>

          <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
            <p className="text-[11px] font-medium text-[#64748B]">
              {isScheduled ? 'Ngày hợp lệ' : 'Thời gian ước tính'}
            </p>
            <p className="text-xl font-bold text-[#172B3A] font-mono mt-0.5">
              {isScheduled ? (
                <>
                  {preview.validDaysCount}
                  <span className="text-xs font-medium text-[#64748B] ml-1">
                    / {preview.totalDaysInRange} ngày
                  </span>
                </>
              ) : (
                `${preview.estimatedDays} ngày`
              )}
            </p>
          </div>

          <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
            <p className="text-[11px] font-medium text-[#64748B]">
              {isScheduled ? 'Ngày bị loại trừ' : 'Số Form tham gia'}
            </p>
            <p className="text-xl font-bold text-[#172B3A] font-mono mt-0.5">
              {isScheduled ? preview.excludedDaysCount : selectedMetas.length}
            </p>
          </div>

          <div
            className={`rounded-xl border p-3 ${
              preview.feasible
                ? 'bg-emerald-50/70 border-emerald-200'
                : 'bg-red-50 border-red-200'
            }`}
          >
            <p
              className={`text-[11px] font-medium ${
                preview.feasible ? 'text-emerald-700' : 'text-red-700'
              }`}
            >
              Khả năng đáp ứng
            </p>
            <p
              className={`text-sm font-bold mt-1.5 inline-flex items-center gap-1.5 ${
                preview.feasible ? 'text-emerald-700' : 'text-red-700'
              }`}
            >
              {preview.feasible ? (
                <>
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  Đáp ứng đầy đủ
                </>
              ) : (
                <>
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  Không đủ điều kiện
                </>
              )}
            </p>
          </div>
        </div>

        {/* Execution Mode Selector */}
        <div className="space-y-2 pt-1">
          <p className="text-xs font-semibold text-[#172B3A]">Chế độ thực thi</p>
          <div
            className="grid grid-cols-1 sm:grid-cols-2 gap-3"
            role="radiogroup"
            aria-label="Chế độ thực thi"
          >
            <button
              type="button"
              role="radio"
              aria-checked={campaign.mode === 'run_now'}
              onClick={() => updateScheduleParam({ mode: 'run_now' })}
              className={`flex items-start gap-3 p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                campaign.mode === 'run_now'
                  ? 'border-[#0F766E] bg-[#F0FDFA] ring-1 ring-[#0F766E]'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div
                className={`p-2 rounded-lg shrink-0 ${
                  campaign.mode === 'run_now'
                    ? 'bg-[#0F766E] text-white'
                    : 'bg-slate-100 text-[#64748B]'
                }`}
              >
                <Zap className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-xs font-bold ${
                      campaign.mode === 'run_now' ? 'text-[#0F766E]' : 'text-[#172B3A]'
                    }`}
                  >
                    Chạy ngay liên tiếp
                  </span>
                  <span
                    className={`h-4 w-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                      campaign.mode === 'run_now'
                        ? 'border-[#0F766E] bg-[#0F766E]'
                        : 'border-slate-300 bg-white'
                    }`}
                  >
                    {campaign.mode === 'run_now' && (
                      <span className="h-1.5 w-1.5 rounded-full bg-white" />
                    )}
                  </span>
                </div>
                <p className="text-[11px] text-[#64748B] mt-1 leading-relaxed">
                  Gửi tuần tự ngay sau khi xác nhận, chỉ nghỉ giữa các lượt theo số giây thiết lập bên dưới.
                </p>
              </div>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={campaign.mode === 'scheduled'}
              onClick={() => updateScheduleParam({ mode: 'scheduled' })}
              className={`flex items-start gap-3 p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                campaign.mode === 'scheduled'
                  ? 'border-[#0F766E] bg-[#F0FDFA] ring-1 ring-[#0F766E]'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div
                className={`p-2 rounded-lg shrink-0 ${
                  campaign.mode === 'scheduled'
                    ? 'bg-[#0F766E] text-white'
                    : 'bg-slate-100 text-[#64748B]'
                }`}
              >
                <CalendarClock className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-xs font-bold ${
                      campaign.mode === 'scheduled' ? 'text-[#0F766E]' : 'text-[#172B3A]'
                    }`}
                  >
                    Chạy theo lịch (Apps Script)
                  </span>
                  <span
                    className={`h-4 w-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                      campaign.mode === 'scheduled'
                        ? 'border-[#0F766E] bg-[#0F766E]'
                        : 'border-slate-300 bg-white'
                    }`}
                  >
                    {campaign.mode === 'scheduled' && (
                      <span className="h-1.5 w-1.5 rounded-full bg-white" />
                    )}
                  </span>
                </div>
                <p className="text-[11px] text-[#64748B] mt-1 leading-relaxed">
                  Tự động phân bổ đều trong khoảng ngày, loại trừ ngày nghỉ và giới hạn số Form/ngày trên Google Cloud.
                </p>
              </div>
            </button>
          </div>

          {isScheduled && hasEvalField && (
            <div className="mt-2.5 flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed">
              <Info className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-amber-800">
                  Mục &ldquo;{evalFieldTitle}&rdquo; ở Bước 3 đã chuyển sang nhập theo thời gian phản hồi
                </p>
                <p className="mt-0.5 text-amber-800/90">
                  Khi chọn chế độ <strong>Chạy theo lịch (Apps Script)</strong>, hệ thống sẽ tự động lấy đúng ngày/giờ gửi phản hồi thực tế trong lịch bên dưới để điền vào ô &ldquo;{evalFieldTitle}&rdquo; (giữ nguyên định dạng câu hỏi của Google Forms). Nếu muốn nhập khoảng thời gian đánh giá riêng biệt, hãy chuyển lại chế độ <strong>Chạy ngay liên tiếp</strong>.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Timing Settings Panel */}
        <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-4 space-y-4">
          {isScheduled && (
            <>
              <div className="space-y-3 pb-4 border-b border-slate-200">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#172B3A]">
                  <CalendarDays className="h-3.5 w-3.5 text-[#0F766E]" />
                  <span>Khoảng thời gian thực hiện (UTC+7)</span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-4">
                  <label className="block space-y-1.5 min-w-0 lg:col-span-3">
                    <span className="text-[11px] font-semibold text-[#475569]">Ngày bắt đầu</span>
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => {
                        const nextStart = e.target.value;
                        updateScheduleParam({
                          scheduleStartDate: nextStart,
                          startTimeLocal: `${nextStart}T${campaign.windowStart || '08:00'}`,
                        });
                      }}
                      className="w-full min-w-0 min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-[#172B3A] focus:border-[#0F766E] outline-none"
                    />
                  </label>

                  <label className="block space-y-1.5 min-w-0 lg:col-span-3">
                    <span className="text-[11px] font-semibold text-[#475569]">Ngày kết thúc</span>
                    <input
                      type="date"
                      value={endDate}
                      min={startDate}
                      onChange={(e) => updateScheduleParam({ scheduleEndDate: e.target.value })}
                      className="w-full min-w-0 min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-[#172B3A] focus:border-[#0F766E] outline-none"
                    />
                  </label>

                  <div className="space-y-1.5 min-w-0 lg:col-span-4">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#475569]">
                      <Clock className="h-3.5 w-3.5 text-[#64748B]" />
                      Khung giờ gửi
                    </span>
                    <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5 min-w-0">
                      <input
                        type="time"
                        aria-label="Giờ bắt đầu trong ngày"
                        value={campaign.windowStart}
                        onChange={(e) => updateScheduleParam({ windowStart: e.target.value })}
                        className="w-full min-w-0 min-h-[42px] px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-[#172B3A] focus:border-[#0F766E] outline-none"
                      />
                      <span className="text-[11px] font-medium text-[#64748B]">–</span>
                      <input
                        type="time"
                        aria-label="Giờ kết thúc trong ngày"
                        value={campaign.windowEnd}
                        onChange={(e) => updateScheduleParam({ windowEnd: e.target.value })}
                        className="w-full min-w-0 min-h-[42px] px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-[#172B3A] focus:border-[#0F766E] outline-none"
                      />
                    </div>
                  </div>

                  <label className="block space-y-1.5 min-w-0 lg:col-span-2">
                    <span className="text-[11px] font-semibold text-[#475569]">
                      Số Form tối đa / ngày
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={maxFormsPerDay}
                      onChange={(e) =>
                        updateScheduleParam({
                          maxFormsPerDay: Math.max(1, Math.min(50, Math.floor(Number(e.target.value || 1)))),
                        })
                      }
                      className="w-full min-w-0 min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-mono font-bold text-[#0F766E] focus:border-[#0F766E] outline-none"
                    />
                  </label>
                </div>
              </div>

              {/* Exclusions Manager */}
              <div className="space-y-3 pb-4 border-b border-slate-200">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#172B3A]">
                    <CalendarX2 className="h-3.5 w-3.5 text-red-600" />
                    <span>Ngày không được phép gửi phản hồi</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowBulkInput((v) => !v)}
                    className="text-[11px] font-semibold text-[#0F766E] hover:underline cursor-pointer"
                  >
                    {showBulkInput ? 'Ẩn nhập danh sách' : 'Nhập nhanh danh sách ngày'}
                  </button>
                </div>

                {/* Fixed Weekly Rest Days */}
                <div className="space-y-1.5">
                  <p className="text-[11px] font-medium text-[#64748B]">
                    Ngày nghỉ cố định trong tuần:
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {WEEKDAYS.map((w) => {
                      const active = excludedWeekdays.includes(w.value);
                      return (
                        <button
                          key={w.value}
                          type="button"
                          onClick={() => toggleWeekday(w.value)}
                          title={w.label}
                          className={`min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                            active
                              ? 'bg-red-600 text-white border-red-600'
                              : 'bg-white text-[#475569] border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          {w.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Single Date or Consecutive Range Picker */}
                <div className="space-y-1.5">
                  <p className="text-[11px] text-[#64748B]">
                    Chọn 1 ngày hoặc chọn <strong>Từ ngày – Đến ngày</strong> để thêm cả chuỗi ngày nghỉ liên tiếp:
                  </p>
                  <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2">
                    <input
                      type="date"
                      aria-label="Từ ngày loại trừ"
                      value={singleExcludeDate}
                      min={startDate}
                      max={endDate}
                      onChange={(e) => {
                        setSingleExcludeDate(e.target.value);
                        setExcludeRangeError('');
                      }}
                      className="sm:w-44 min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-[#172B3A] focus:border-[#0F766E] outline-none"
                    />
                    <span className="text-xs text-[#64748B] font-medium text-center sm:text-left">–</span>
                    <input
                      type="date"
                      aria-label="Đến ngày loại trừ (tùy chọn)"
                      value={singleExcludeEndDate}
                      min={singleExcludeDate || startDate}
                      max={endDate}
                      onChange={(e) => {
                        setSingleExcludeEndDate(e.target.value);
                        setExcludeRangeError('');
                      }}
                      title="Để trống nếu chỉ loại trừ 1 ngày"
                      className="sm:w-44 min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-[#172B3A] focus:border-[#0F766E] outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleAddSingleExcludedDate}
                      disabled={!singleExcludeDate || Boolean(pendingExcludeRangePreview?.error)}
                      className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-white hover:bg-red-50 disabled:opacity-40 text-red-700 border border-red-200 text-xs font-semibold cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {pendingExcludeRangePreview && pendingExcludeRangePreview.count > 1
                        ? `Thêm ${pendingExcludeRangePreview.count} ngày liên tiếp`
                        : 'Thêm ngày loại trừ'}
                    </button>
                    {excludedDates.length > 0 && (
                      <button
                        type="button"
                        onClick={() => updateScheduleParam({ excludedDates: [] })}
                        className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-[#64748B] hover:text-red-600 text-xs font-semibold cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Xóa hết ({excludedDates.length})
                      </button>
                    )}
                  </div>
                  {(excludeRangeError || pendingExcludeRangePreview?.error) && (
                    <p className="text-[11px] text-red-600 font-medium">
                      {excludeRangeError || pendingExcludeRangePreview?.error}
                    </p>
                  )}
                </div>

                {/* Bulk Input */}
                {showBulkInput && (
                  <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2">
                    <textarea
                      rows={3}
                      value={bulkExcludeText}
                      onChange={(e) => setBulkExcludeText(e.target.value)}
                      placeholder="Hỗ trợ ngày lẻ & chuỗi ngày liên tiếp (cách nhau bằng dấu phẩy hoặc xuống dòng). VD: 01/01/2027, 01/02/2027 - 07/02/2027, 2027-04-30..2027-05-01"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono text-[#172B3A] focus:border-[#0F766E] outline-none"
                    />
                    {bulkErrorMsg && (
                      <p className="text-[11px] text-amber-700 font-medium">{bulkErrorMsg}</p>
                    )}
                    <button
                      type="button"
                      onClick={handleAddBulkExcludedDates}
                      className="px-3.5 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs font-semibold cursor-pointer"
                    >
                      Áp dụng danh sách ngày
                    </button>
                  </div>
                )}

                {/* Excluded Date Chips */}
                {excludedDates.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
                    {excludedDates.map((d) => (
                      <span
                        key={d}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-50 border border-red-200 text-red-700 text-[11px] font-mono font-semibold"
                      >
                        {formatVnDate(d)}
                        <button
                          type="button"
                          onClick={() => handleRemoveExcludedDate(d)}
                          className="hover:text-red-900 cursor-pointer"
                          aria-label={`Xóa ngày ${d}`}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {/* Cooldown Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5 min-w-0">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#475569]">
                <Timer className="h-3.5 w-3.5 text-[#64748B]" />
                Nghỉ giữa 2 lượt (giây)
              </span>
              <input
                type="number"
                min={5}
                max={600}
                value={campaign.cooldownSeconds}
                onChange={(e) =>
                  updateScheduleParam({
                    cooldownSeconds: Math.max(5, Number(e.target.value || 15)),
                  })
                }
                className="w-full min-w-0 min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-mono font-semibold text-[#172B3A] focus:border-[#0F766E] outline-none"
              />
              <span className="block text-[11px] text-[#64748B]">
                Khoảng nghỉ an toàn (5–600 giây) khi Apps Script gửi nhiều Form gần nhau.
              </span>
            </label>

            {isScheduled && (
              <div className="flex items-end">
                <div className="w-full rounded-xl bg-white border border-slate-200 px-3.5 py-2.5 text-[11px] text-[#475569] leading-relaxed">
                  Sức chứa toàn khoảng:{' '}
                  <strong className="font-mono text-[#172B3A]">
                    {preview.validDaysCount} × {maxFormsPerDay} = {preview.validDaysCount * maxFormsPerDay} lượt
                  </strong>{' '}
                  (mỗi Form tối đa 1 lượt/ngày, không bao giờ gửi vào ngày bị loại trừ).
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Feasibility Errors & Actionable Suggestions */}
        {!preview.feasible && preview.errors.length > 0 && (
          <div className="rounded-xl bg-red-50 border border-red-200 p-4 space-y-2.5 text-xs text-red-800">
            <div className="flex items-center gap-2 font-bold text-sm text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>Không thể lập lịch với cấu hình hiện tại</span>
            </div>
            <ul className="list-disc pl-5 space-y-1">
              {preview.errors.map((err, idx) => (
                <li key={idx}>{err}</li>
              ))}
            </ul>
            {preview.suggestions.length > 0 && (
              <div className="bg-white/80 border border-red-200/80 rounded-lg p-3 space-y-1">
                <p className="font-semibold text-[#172B3A]">Đề xuất điều chỉnh:</p>
                <ul className="list-disc pl-4 space-y-0.5 text-[#475569]">
                  {preview.suggestions.map((s, idx) => (
                    <li key={idx}>{s}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {preview.warnings.length > 0 && (
          <div className="space-y-2">
            {preview.warnings.map((w, idx) => (
              <div
                key={idx}
                className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                <span>{w}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Per-form Counts & Min Gaps */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3 bg-[#F8FAFC] border-b border-slate-200 flex items-center justify-between gap-2">
          <h4 className="text-xs font-bold text-[#172B3A]">
            Cấu hình riêng cho từng biểu mẫu ({selectedMetas.length})
          </h4>
          {isScheduled && (
            <span className="text-[11px] text-[#64748B]">
              Khoảng cách được tính độc lập theo từng Form
            </span>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left min-w-[880px]">
            <thead className="bg-slate-50 border-b border-slate-200 text-[#64748B]">
              <tr>
                <th className="px-4 py-3 font-semibold w-10">#</th>
                <th className="px-4 py-3 font-semibold">Biểu mẫu</th>
                <th className="px-4 py-3 font-semibold w-28">Số lần gửi</th>
                <th className="px-4 py-3 font-semibold w-36">Số lần / tháng</th>
                <th className="px-4 py-3 font-semibold w-36">Cách nhau tối thiểu (ngày)</th>
                <th className="px-4 py-3 font-semibold w-52">Phân bổ &amp; Khoảng cách thực tế</th>
                <th className="px-4 py-3 font-semibold w-24 text-right">Lọc xem</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {selectedMetas.map((meta, idx) => {
                const plan = planMap.get(meta.formId);
                const diag = diagnosticMap.get(meta.formId);
                const perMonth = Math.max(0, Math.floor(Number(plan?.maxPerMonth ?? 0)));
                const suggestedTotal = perMonth > 0 ? perMonth * distinctMonthsCount : 0;
                return (
                  <tr key={meta.formId} className={diag && !diag.feasible ? 'bg-red-50/50' : ''}>
                    <td className="px-4 py-3 font-mono font-bold text-[#0F766E]">{idx + 1}</td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#172B3A]">{meta.title}</p>
                      <p className="text-[10px] font-mono text-[#64748B]">{meta.formId}</p>
                    </td>
                    <td className="px-4 py-3">
                      <input
                        type="number"
                        min={0}
                        max={200}
                        value={plan?.targetCount ?? 1}
                        onChange={(e) =>
                          handleUpdatePlanParam(meta.formId, {
                            targetCount: Math.max(
                              0,
                              Math.min(200, Math.floor(Number(e.target.value || 0)))
                            ),
                          })
                        }
                        className="w-24 px-3 py-1.5 rounded-lg border border-slate-200 font-mono text-xs text-[#172B3A] focus:border-[#0F766E] outline-none"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <div className="space-y-1">
                        <input
                          type="number"
                          min={0}
                          max={31}
                          disabled={!isScheduled}
                          value={perMonth}
                          onChange={(e) =>
                            handleUpdatePlanParam(meta.formId, {
                              maxPerMonth: Math.max(
                                0,
                                Math.min(31, Math.floor(Number(e.target.value || 0)))
                              ),
                            })
                          }
                          title="Nhập 0 để không giới hạn số lần mỗi tháng"
                          className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono text-xs text-[#172B3A] focus:border-[#0F766E] outline-none disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed"
                        />
                        {!isScheduled ? (
                          <p className="text-[10px] text-[#64748B] leading-tight">
                            Chỉ dùng khi chạy theo lịch
                          </p>
                        ) : perMonth > 0 && distinctMonthsCount > 0 ? (
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdatePlanParam(meta.formId, {
                                targetCount: Math.min(200, suggestedTotal),
                              })
                            }
                            className="block text-[10px] font-semibold text-[#0F766E] hover:underline cursor-pointer text-left leading-tight"
                          >
                            Đặt tổng: {suggestedTotal} lượt ({distinctMonthsCount}T)
                          </button>
                        ) : (
                          <p className="text-[10px] text-[#64748B] leading-tight">0 = KGH</p>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="space-y-1">
                        <input
                          type="number"
                          min={0}
                          max={180}
                          disabled={!isScheduled}
                          value={plan?.minGapDays ?? 0}
                          onChange={(e) =>
                            handleUpdatePlanParam(meta.formId, {
                              minGapDays: Math.max(
                                0,
                                Math.min(180, Math.floor(Number(e.target.value || 0)))
                              ),
                            })
                          }
                          className="w-24 px-3 py-1.5 rounded-lg border border-slate-200 font-mono text-xs text-[#172B3A] focus:border-[#0F766E] outline-none disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed"
                        />
                        {!isScheduled && (
                          <p className="text-[10px] text-[#64748B] leading-tight">
                            Chỉ dùng khi chạy theo lịch
                          </p>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {!diag ? (
                        <span className="text-[#64748B]">—</span>
                      ) : !diag.feasible ? (
                        <div className="text-[11px] text-red-700 space-y-0.5">
                          <p className="font-bold">
                            Vượt giới hạn (tối đa {diag.maxPossibleCount} lượt)
                          </p>
                          <p className="text-[10px] leading-snug">Yêu cầu: {diag.requestedCount} lượt</p>
                        </div>
                      ) : isScheduled ? (
                        <div className="text-[11px] space-y-0.5">
                          <p className="font-semibold text-emerald-700">
                            Hợp lệ (tối đa {diag.maxPossibleCount} lượt)
                          </p>
                          {diag.actualMinGapDays !== null && (
                            <p className="text-[10px] text-[#64748B] font-mono">
                              Min: {diag.actualMinGapDays} | TB: {diag.actualAvgGapDays} | Max: {diag.actualMaxGapDays} ngày
                            </p>
                          )}
                          {diag.actualMinPerMonth != null && diag.actualMaxPerMonth != null && (
                            <p className="text-[10px] text-[#64748B] font-mono">
                              Theo tháng:{' '}
                              {diag.actualMinPerMonth === diag.actualMaxPerMonth
                                ? `${diag.actualMaxPerMonth} lần/tháng`
                                : `${diag.actualMinPerMonth}–${diag.actualMaxPerMonth} lần/tháng`}
                            </p>
                          )}
                        </div>
                      ) : (
                        <span className="text-[11px] text-emerald-700 font-medium">
                          Chạy liên tiếp hôm nay
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setFormFilterId((prev) => (prev === meta.formId ? 'all' : meta.formId));
                          setPreviewMode('table');
                        }}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                          formFilterId === meta.formId
                            ? 'bg-[#0F766E] text-white border-[#0F766E]'
                            : 'bg-white text-[#475569] border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <Filter className="h-3 w-3" />
                        {formFilterId === meta.formId ? 'Đang lọc' : 'Chi tiết'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Preview Controls + Dual View (Table / Monthly Calendar) */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3 bg-[#F8FAFC] border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5">
              <button
                type="button"
                onClick={() => setPreviewMode('table')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  previewMode === 'table'
                    ? 'bg-[#0F766E] text-white'
                    : 'text-[#475569] hover:text-[#172B3A]'
                }`}
              >
                <Table2 className="h-3.5 w-3.5" />
                Bảng ({filteredItems.length})
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('calendar')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  previewMode === 'calendar'
                    ? 'bg-[#0F766E] text-white'
                    : 'text-[#475569] hover:text-[#172B3A]'
                }`}
              >
                <CalendarDays className="h-3.5 w-3.5" />
                Lịch tháng
              </button>
            </div>

            {formFilterId !== 'all' && (
              <button
                type="button"
                onClick={() => setFormFilterId('all')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#F0FDFA] border border-[#CCFBF1] text-[#0F766E] text-[11px] font-semibold cursor-pointer"
              >
                Đang lọc 1 Form <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isScheduled && (
              <>
                <button
                  type="button"
                  onClick={handleReallocate}
                  disabled={!preview.feasible}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-xs font-semibold text-[#172B3A] cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Phân bổ lại lịch
                </button>
                <button
                  type="button"
                  onClick={handleResetScheduleSeed}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#475569] cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Tạo lịch mới
                </button>
              </>
            )}

            <button
              type="button"
              disabled={!preview.feasible}
              onClick={handleConfirmSchedule}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-40 ${
                campaign.scheduleLocked
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  : 'bg-[#0F766E] hover:bg-[#0D5E58] text-white'
              }`}
            >
              {campaign.scheduleLocked ? (
                <>
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Đã xác nhận lịch
                </>
              ) : (
                <>
                  <Unlock className="h-3.5 w-3.5" />
                  Xác nhận lịch
                </>
              )}
            </button>
          </div>
        </div>

        <div className="p-4">
          {previewMode === 'calendar' ? (
            <BatchScheduleCalendar
              startDate={isScheduled ? startDate : preview.validDates[0] || startDate}
              endDate={
                isScheduled
                  ? endDate
                  : preview.validDates[preview.validDates.length - 1] || startDate
              }
              dailySummaries={preview.dailySummaries}
              maxFormsPerDay={preview.maxFormsPerDay}
            />
          ) : filteredItems.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#64748B]">
              {preview.feasible
                ? 'Chưa có lượt gửi nào trong bộ lọc hiện tại.'
                : 'Không hiển thị lịch vì cấu hình hiện tại chưa hợp lệ. Hãy điều chỉnh thông số ở trên.'}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="overflow-x-auto max-h-[420px] border border-slate-200 rounded-xl">
                <table className="w-full text-xs text-left min-w-[600px]">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[#64748B] sticky top-0">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold w-16">STT</th>
                      <th className="px-4 py-2.5 font-semibold w-32">Ngày thực hiện</th>
                      <th className="px-4 py-2.5 font-semibold w-20">Giờ</th>
                      <th className="px-4 py-2.5 font-semibold">Biểu mẫu</th>
                      <th className="px-4 py-2.5 font-semibold w-24 text-right">Lượt gửi</th>
                      <th className="px-4 py-2.5 font-semibold w-36 text-right">
                        Cách lượt trước
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleItems.map((item, idx) => (
                      <tr key={item.submissionKey}>
                        <td className="px-4 py-2 font-mono text-[#64748B]">{idx + 1}</td>
                        <td className="px-4 py-2 font-mono font-medium text-[#172B3A]">
                          {formatVnDate(item.plannedDateLocal)}
                        </td>
                        <td className="px-4 py-2 font-mono text-[#0F766E]">
                          {item.plannedTimeLocal}
                        </td>
                        <td className="px-4 py-2 text-[#172B3A]">{item.formTitle}</td>
                        <td className="px-4 py-2 font-mono text-right text-[#475569]">
                          Lần {item.formSubmissionIndex}
                        </td>
                        <td className="px-4 py-2 font-mono text-right text-[#64748B]">
                          {item.gapFromPrevDays === null || item.gapFromPrevDays === undefined
                            ? '—'
                            : `${item.gapFromPrevDays} ngày`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {filteredItems.length > 50 && (
                <div className="flex items-center justify-between text-xs text-[#64748B]">
                  <span>
                    Đang hiển thị {visibleItems.length} / {filteredItems.length} lượt gửi
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAllRows((v) => !v)}
                    className="font-semibold text-[#0F766E] hover:underline cursor-pointer"
                  >
                    {showAllRows ? 'Thu gọn (50 lượt đầu)' : `Xem tất cả ${filteredItems.length} lượt`}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
