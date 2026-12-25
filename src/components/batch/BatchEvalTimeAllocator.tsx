/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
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
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import {
  BatchCampaignConfig,
  BatchEvalTimeConfig,
  BatchFormExecutionPlan,
  BatchFormMetadata,
  BatchSharedField,
} from '../../lib/batchAutomationTypes';
import {
  expandExcludedDateRange,
  generateEvaluationTimeAllocation,
  getDefaultVnTodayDateLocal,
  parseExcludedDateList,
} from '../../lib/batchAutomationEngine';
import { BatchScheduleCalendar } from './BatchScheduleCalendar';

interface BatchEvalTimeAllocatorProps {
  campaign: BatchCampaignConfig;
  evalField: BatchSharedField;
  selectedMetas: BatchFormMetadata[];
  onUpdateEvalConfig: (next: BatchEvalTimeConfig) => void;
  onUpdateFormPlan: (formId: string, patch: Partial<BatchFormExecutionPlan>) => void;
  onSwitchToRunNow?: () => void;
}

const WEEKDAYS: Array<{ value: number; label: string }> = [
  { value: 1, label: 'Thứ 2' },
  { value: 2, label: 'Thứ 3' },
  { value: 3, label: 'Thứ 4' },
  { value: 4, label: 'Thứ 5' },
  { value: 5, label: 'Thứ 6' },
  { value: 6, label: 'Thứ 7' },
  { value: 0, label: 'Chủ nhật' },
];

function formatVnDate(dateLocal: string): string {
  const m = String(dateLocal || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : dateLocal;
}

function addDaysLocal(dateLocal: string, days: number): string {
  const d = new Date(`${dateLocal}T00:00:00+07:00`);
  const next = new Date(d.getTime() + days * 86400000 + 7 * 3600000);
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-${String(next.getUTCDate()).padStart(2, '0')}`;
}

export const BatchEvalTimeAllocator: React.FC<BatchEvalTimeAllocatorProps> = ({
  campaign,
  evalField,
  selectedMetas,
  onUpdateEvalConfig,
  onUpdateFormPlan,
  onSwitchToRunNow,
}) => {
  const [previewMode, setPreviewMode] = useState<'table' | 'calendar'>('table');
  const [formFilterId, setFormFilterId] = useState<string>('all');
  const [showAllRows, setShowAllRows] = useState(false);

  const [singleExcludeDate, setSingleExcludeDate] = useState('');
  const [singleExcludeEndDate, setSingleExcludeEndDate] = useState('');
  const [excludeRangeError, setExcludeRangeError] = useState('');
  const [showBulkInput, setShowBulkInput] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkMsg, setBulkMsg] = useState('');

  const today = getDefaultVnTodayDateLocal();
  const existingRule = campaign.fieldValues[evalField.fieldKey];

  const cfg: BatchEvalTimeConfig = campaign.evalTimeAllocation || {
    enabled: true,
    fieldKey: evalField.fieldKey,
    startDate: existingRule?.dateStart || today,
    endDate: existingRule?.dateEnd || addDaysLocal(today, 30),
    timeStart: existingRule?.timeStart || '07:00',
    timeEnd: existingRule?.timeEnd || '17:00',
    maxFormsPerDay: 3,
    excludedDates: [],
    excludedWeekdays: [],
    seed: 1,
    locked: false,
  };

  const isTimeOnly = evalField.representativeType === 'TIME';
  const hasTimeComponent =
    evalField.representativeType === 'TIME' || evalField.representativeType === 'DATETIME';

  const memberFormIds = useMemo(() => {
    const s = new Set<string>();
    for (const m of evalField.members) {
      if (campaign.selectedFormIds.includes(m.formId)) s.add(m.formId);
    }
    return s;
  }, [evalField.members, campaign.selectedFormIds]);

  const relevantMetas = useMemo(
    () => selectedMetas.filter((m) => memberFormIds.has(m.formId)),
    [selectedMetas, memberFormIds]
  );

  const planMap = useMemo(
    () => new Map<string, BatchFormExecutionPlan>(campaign.formPlans.map((p) => [p.formId, p])),
    [campaign.formPlans]
  );

  const effectiveCampaign: BatchCampaignConfig = useMemo(
    () => ({ ...campaign, evalTimeAllocation: cfg }),
    [campaign, cfg]
  );

  const result = useMemo(() => {
    const metaMap = new Map<string, BatchFormMetadata>(selectedMetas.map((m) => [m.formId, m]));
    return generateEvaluationTimeAllocation(effectiveCampaign, evalField, metaMap);
  }, [effectiveCampaign, evalField, selectedMetas]);

  const diagMap = useMemo(
    () => new Map(result.formDiagnostics.map((d) => [d.formId, d])),
    [result.formDiagnostics]
  );

  const distinctMonthsCount = useMemo(
    () => new Set(result.validDates.map((d) => d.slice(0, 7))).size,
    [result.validDates]
  );

  const patchCfg = (patch: Partial<BatchEvalTimeConfig>) => {
    onUpdateEvalConfig({ ...cfg, ...patch, fieldKey: evalField.fieldKey, locked: false });
  };

  const toggleWeekday = (wd: number) => {
    const exists = cfg.excludedWeekdays.includes(wd);
    const next = exists
      ? cfg.excludedWeekdays.filter((w) => w !== wd)
      : [...cfg.excludedWeekdays, wd].sort((a, b) => a - b);
    patchCfg({ excludedWeekdays: next });
  };

  const pendingRangePreview = useMemo(() => {
    if (!singleExcludeDate) return null;
    if (!singleExcludeEndDate) return { count: 1 };
    const { dates, error } = expandExcludedDateRange(singleExcludeDate, singleExcludeEndDate);
    if (error) return { count: 0, error };
    return { count: dates.length };
  }, [singleExcludeDate, singleExcludeEndDate]);

  const handleAddSingleDate = () => {
    setExcludeRangeError('');
    if (!singleExcludeDate) return;
    const { dates, error } = expandExcludedDateRange(singleExcludeDate, singleExcludeEndDate);
    if (error || dates.length === 0) {
      setExcludeRangeError(error || 'Khoảng ngày loại trừ không hợp lệ.');
      return;
    }
    const next = Array.from(new Set([...cfg.excludedDates, ...dates])).sort();
    patchCfg({ excludedDates: next });
    setSingleExcludeDate('');
    setSingleExcludeEndDate('');
  };

  const handleAddBulkDates = () => {
    setBulkMsg('');
    const { valid, invalid } = parseExcludedDateList(bulkText);
    if (valid.length === 0) {
      setBulkMsg(
        invalid.length > 0
          ? `Không nhận diện được ngày/chuỗi ngày: ${invalid.slice(0, 5).join(', ')}. Hỗ trợ DD/MM/YYYY, YYYY-MM-DD hoặc chuỗi "01/02/2027 - 07/02/2027".`
          : 'Vui lòng nhập ít nhất 1 ngày hoặc chuỗi ngày.'
      );
      return;
    }
    const next = Array.from(new Set([...cfg.excludedDates, ...valid])).sort();
    patchCfg({ excludedDates: next });
    setBulkText('');
    if (invalid.length > 0) {
      setBulkMsg(`Đã thêm ${valid.length} ngày hợp lệ. Bỏ qua: ${invalid.slice(0, 5).join(', ')}.`);
    } else {
      setShowBulkInput(false);
    }
  };

  const filteredEntries = useMemo(
    () =>
      formFilterId === 'all'
        ? result.entries
        : result.entries.filter((e) => e.formId === formFilterId),
    [result.entries, formFilterId]
  );
  const visibleEntries = showAllRows ? filteredEntries : filteredEntries.slice(0, 50);

  if (campaign.mode === 'scheduled') {
    return (
      <div className="bg-amber-50/70 rounded-2xl border-2 border-amber-200 overflow-hidden text-left shadow-sm">
        <div className="px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="font-display font-bold text-sm sm:text-base text-amber-800">
                THỜI GIAN ĐÁNH GIÁ — ĐANG ĐỒNG BỘ THEO THỜI GIAN PHẢN HỒI
              </h4>
              <span className="px-2 py-0.5 rounded-md bg-white border border-amber-200 text-[10px] font-bold text-amber-700 font-mono">
                {evalField.representativeType}
              </span>
            </div>
            <p className="text-xs text-amber-900/90 leading-relaxed flex items-start gap-1.5">
              <Info className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                Bạn đang chọn chế độ <strong>Chạy theo lịch (Apps Script)</strong> ở Bước 4 nên câu hỏi{' '}
                <strong>&ldquo;{evalField.displayTitle}&rdquo;</strong> sẽ tự động điền đúng{' '}
                <strong>ngày/giờ gửi phản hồi thực tế</strong> của từng lượt (đúng định dạng{' '}
                <code className="font-mono font-semibold">{evalField.representativeType}</code>).
                Cấu hình phân bổ riêng trước đó vẫn được giữ nguyên nếu bạn chuyển lại.
              </span>
            </p>
          </div>
          {onSwitchToRunNow && (
            <button
              type="button"
              onClick={onSwitchToRunNow}
              className="shrink-0 min-h-[38px] px-3.5 py-2 rounded-xl bg-white hover:bg-amber-100/70 border border-amber-300 text-xs font-bold text-amber-900 cursor-pointer"
            >
              Chuyển sang nhập riêng (Chạy ngay)
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-2xl border-2 border-[#0F766E]/30 overflow-hidden text-left shadow-sm">
      {/* Banner Header */}
      <div className="bg-[#F0FDFA] border-b border-[#CCFBF1] px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="font-display font-bold text-sm sm:text-base text-[#0F766E]">
              PHÂN BỔ THỜI GIAN ĐÁNH GIÁ
            </h4>
            <span className="px-2 py-0.5 rounded-md bg-white border border-[#99F6E4] text-[10px] font-bold text-[#0F766E] font-mono">
              {evalField.representativeType}
            </span>
            {cfg.locked && result.feasible && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-bold">
                <Lock className="h-3 w-3" /> Đã xác nhận
              </span>
            )}
          </div>
          <p className="text-xs text-[#172B3A]/80 leading-relaxed flex items-start gap-1.5">
            <Info className="h-3.5 w-3.5 text-[#0F766E] shrink-0 mt-0.5" />
            <span>
              Dùng để tạo <strong>giá trị điền vào câu hỏi &ldquo;{evalField.displayTitle}&rdquo;</strong> trong nội dung Google Forms — <strong>KHÔNG PHẢI thời gian chờ gửi phản hồi</strong>. Hệ thống vẫn gửi theo lịch chạy chiến dịch ở Bước 4.
            </span>
          </p>
        </div>
      </div>

      <div className="p-4 sm:p-5 space-y-5">
        {/* KPI Summary */}
        {!isTimeOnly && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl bg-[#F0FDFA] border border-[#CCFBF1] p-3">
              <p className="text-[11px] font-medium text-[#0F766E]">Tổng lượt đánh giá</p>
              <p className="text-xl font-bold text-[#0F766E] font-mono mt-0.5">
                {result.totalRequested}
              </p>
            </div>
            <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
              <p className="text-[11px] font-medium text-[#64748B]">Ngày đánh giá hợp lệ</p>
              <p className="text-xl font-bold text-[#172B3A] font-mono mt-0.5">
                {result.validDaysCount}
                <span className="text-xs font-medium text-[#64748B] ml-1">
                  / {result.totalDaysInRange} ngày
                </span>
              </p>
            </div>
            <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
              <p className="text-[11px] font-medium text-[#64748B]">Ngày bị loại trừ</p>
              <p className="text-xl font-bold text-[#172B3A] font-mono mt-0.5">
                {result.excludedDaysCount}
              </p>
            </div>
            <div
              className={`rounded-xl border p-3 ${
                result.feasible
                  ? 'bg-emerald-50/70 border-emerald-200'
                  : 'bg-red-50 border-red-200'
              }`}
            >
              <p
                className={`text-[11px] font-medium ${
                  result.feasible ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                Khả năng phân bổ
              </p>
              <p
                className={`text-sm font-bold mt-1.5 inline-flex items-center gap-1.5 ${
                  result.feasible ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {result.feasible ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    Hợp lệ ({result.totalAllocated}/{result.totalRequested})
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
        )}

        {/* Controls Panel */}
        <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-4 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {!isTimeOnly && (
              <>
                <label className="block space-y-1.5 min-w-0">
                  <span className="text-[11px] font-semibold text-[#475569]">
                    Ngày bắt đầu đánh giá
                  </span>
                  <input
                    type="date"
                    value={cfg.startDate}
                    onChange={(e) => patchCfg({ startDate: e.target.value })}
                    className="w-full min-w-0 min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-[#172B3A] focus:border-[#0F766E] outline-none"
                  />
                </label>

                <label className="block space-y-1.5 min-w-0">
                  <span className="text-[11px] font-semibold text-[#475569]">
                    Ngày kết thúc đánh giá
                  </span>
                  <input
                    type="date"
                    value={cfg.endDate}
                    min={cfg.startDate}
                    onChange={(e) => patchCfg({ endDate: e.target.value })}
                    className="w-full min-w-0 min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-[#172B3A] focus:border-[#0F766E] outline-none"
                  />
                </label>

                <label className="block space-y-1.5 min-w-0">
                  <span className="text-[11px] font-semibold text-[#475569]">
                    Số Form tối đa cùng ngày đánh giá
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={cfg.maxFormsPerDay}
                    onChange={(e) =>
                      patchCfg({
                        maxFormsPerDay: Math.max(1, Math.min(50, Math.floor(Number(e.target.value || 1)))),
                      })
                    }
                    className="w-full min-w-0 min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-mono font-bold text-[#0F766E] focus:border-[#0F766E] outline-none"
                  />
                </label>
              </>
            )}

            {hasTimeComponent && (
              <div className="space-y-1.5 min-w-0">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#475569]">
                  <Clock className="h-3.5 w-3.5 text-[#64748B]" />
                  Khung giờ đánh giá (UTC+7)
                </span>
                <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5 min-w-0">
                  <input
                    type="time"
                    value={cfg.timeStart}
                    onChange={(e) => patchCfg({ timeStart: e.target.value })}
                    className="w-full min-w-0 min-h-[42px] px-2 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-[#172B3A]"
                  />
                  <span className="text-[11px] text-[#64748B]">–</span>
                  <input
                    type="time"
                    value={cfg.timeEnd}
                    onChange={(e) => patchCfg({ timeEnd: e.target.value })}
                    className="w-full min-w-0 min-h-[42px] px-2 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-[#172B3A]"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Excluded Dates Manager (Only for DATE / DATETIME / TEXT date fields) */}
          {!isTimeOnly && (
            <div className="space-y-3 pt-3 border-t border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#172B3A]">
                  <CalendarX2 className="h-3.5 w-3.5 text-red-600" />
                  Ngày không được sử dụng làm thời gian đánh giá
                </span>
                <button
                  type="button"
                  onClick={() => setShowBulkInput((v) => !v)}
                  className="text-[11px] font-semibold text-[#0F766E] hover:underline cursor-pointer"
                >
                  {showBulkInput ? 'Ẩn nhập danh sách' : 'Nhập nhanh danh sách ngày'}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {WEEKDAYS.map((w) => {
                  const active = cfg.excludedWeekdays.includes(w.value);
                  return (
                    <button
                      key={w.value}
                      type="button"
                      onClick={() => toggleWeekday(w.value)}
                      className={`min-h-[34px] px-3 py-1 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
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

              <div className="space-y-1.5">
                <p className="text-[11px] text-[#64748B]">
                  Chọn 1 ngày hoặc chọn <strong>Từ ngày – Đến ngày</strong> để thêm cả chuỗi ngày nghỉ liên tiếp:
                </p>
                <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2">
                  <input
                    type="date"
                    aria-label="Từ ngày loại trừ"
                    value={singleExcludeDate}
                    min={cfg.startDate}
                    max={cfg.endDate}
                    onChange={(e) => {
                      setSingleExcludeDate(e.target.value);
                      setExcludeRangeError('');
                    }}
                    className="sm:w-44 min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs text-[#172B3A]"
                  />
                  <span className="text-xs text-[#64748B] font-medium text-center sm:text-left">–</span>
                  <input
                    type="date"
                    aria-label="Đến ngày loại trừ (tùy chọn)"
                    value={singleExcludeEndDate}
                    min={singleExcludeDate || cfg.startDate}
                    max={cfg.endDate}
                    onChange={(e) => {
                      setSingleExcludeEndDate(e.target.value);
                      setExcludeRangeError('');
                    }}
                    className="sm:w-44 min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs text-[#172B3A]"
                    title="Để trống nếu chỉ loại trừ 1 ngày"
                  />
                  <button
                    type="button"
                    onClick={handleAddSingleDate}
                    disabled={!singleExcludeDate || Boolean(pendingRangePreview?.error)}
                    className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-white hover:bg-red-50 disabled:opacity-40 text-red-700 border border-red-200 text-xs font-semibold cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {pendingRangePreview && pendingRangePreview.count > 1
                      ? `Thêm ${pendingRangePreview.count} ngày liên tiếp`
                      : 'Thêm ngày loại trừ'}
                  </button>
                  {cfg.excludedDates.length > 0 && (
                    <button
                      type="button"
                      onClick={() => patchCfg({ excludedDates: [] })}
                      className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#64748B] hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Xóa hết ({cfg.excludedDates.length})
                    </button>
                  )}
                </div>
                {(excludeRangeError || pendingRangePreview?.error) && (
                  <p className="text-[11px] text-red-600 font-medium">
                    {excludeRangeError || pendingRangePreview?.error}
                  </p>
                )}
              </div>

              {showBulkInput && (
                <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2">
                  <textarea
                    rows={3}
                    value={bulkText}
                    onChange={(e) => setBulkText(e.target.value)}
                    placeholder="Hỗ trợ ngày lẻ & chuỗi ngày liên tiếp (cách nhau bằng dấu phẩy hoặc xuống dòng). VD: 01/01/2027, 01/02/2027 - 07/02/2027, 2027-04-30..2027-05-01"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono text-[#172B3A]"
                  />
                  {bulkMsg && <p className="text-[11px] text-amber-700 font-medium">{bulkMsg}</p>}
                  <button
                    type="button"
                    onClick={handleAddBulkDates}
                    className="px-3.5 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs font-semibold cursor-pointer"
                  >
                    Áp dụng danh sách
                  </button>
                </div>
              )}

              {cfg.excludedDates.length > 0 && (
                <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
                  {cfg.excludedDates.map((d) => (
                    <span
                      key={d}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-50 border border-red-200 text-red-700 text-[11px] font-mono font-semibold"
                    >
                      {formatVnDate(d)}
                      <button
                        type="button"
                        onClick={() =>
                          patchCfg({ excludedDates: cfg.excludedDates.filter((x) => x !== d) })
                        }
                        className="hover:text-red-900 cursor-pointer"
                        aria-label={`Xóa ${d}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Feasibility Errors */}
        {!result.feasible && result.errors.length > 0 && (
          <div className="rounded-xl bg-red-50 border border-red-200 p-4 space-y-2 text-xs text-red-800">
            <div className="flex items-center gap-2 font-bold text-sm text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>Không thể phân bổ đủ thời gian đánh giá với cấu hình hiện tại</span>
            </div>
            <ul className="list-disc pl-5 space-y-1">
              {result.errors.map((err, i) => (
                <li key={i}>{err}</li>
              ))}
            </ul>
            {result.suggestions.length > 0 && (
              <div className="bg-white/85 border border-red-200/80 rounded-lg p-3 space-y-1">
                <p className="font-semibold text-[#172B3A]">Đề xuất điều chỉnh:</p>
                <ul className="list-disc pl-4 space-y-0.5 text-[#475569]">
                  {result.suggestions.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* Per-form Evaluation Spacing Table */}
        <div className="border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-2.5 bg-[#F8FAFC] border-b border-slate-200 flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#172B3A]">
              Khoảng cách đánh giá riêng từng Form ({relevantMetas.length})
            </span>
            <span className="text-[11px] text-[#64748B]">
              Số lần đánh giá tự đồng bộ từ Số lượt gửi (Bước 4)
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left min-w-[820px]">
              <thead className="bg-slate-50 border-b border-slate-200 text-[#64748B]">
                <tr>
                  <th className="px-4 py-2.5 font-semibold w-10">#</th>
                  <th className="px-4 py-2.5 font-semibold">Biểu mẫu</th>
                  <th className="px-4 py-2.5 font-semibold w-28">Số lần ĐG</th>
                  <th className="px-4 py-2.5 font-semibold w-36">Số lần / tháng</th>
                  <th className="px-4 py-2.5 font-semibold w-40">Cách tối thiểu (ngày)</th>
                  <th className="px-4 py-2.5 font-semibold w-52">Kết quả khoảng cách</th>
                  <th className="px-4 py-2.5 font-semibold w-24 text-right">Lọc</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {relevantMetas.map((meta, idx) => {
                  const plan = planMap.get(meta.formId);
                  const diag = diagMap.get(meta.formId);
                  const evalPerMonth = Math.max(0, Math.floor(Number(plan?.evalMaxPerMonth ?? 0)));
                  const suggestedTotal = evalPerMonth > 0 ? evalPerMonth * distinctMonthsCount : 0;
                  return (
                    <tr key={meta.formId} className={diag && !diag.feasible ? 'bg-red-50/50' : ''}>
                      <td className="px-4 py-2.5 font-mono font-bold text-[#0F766E]">{idx + 1}</td>
                      <td className="px-4 py-2.5">
                        <p className="font-semibold text-[#172B3A]">{meta.title}</p>
                      </td>
                      <td className="px-4 py-2.5">
                        <input
                          type="number"
                          min={0}
                          max={200}
                          value={plan?.targetCount ?? 1}
                          onChange={(e) => {
                            onUpdateFormPlan(meta.formId, {
                              targetCount: Math.max(
                                0,
                                Math.min(200, Math.floor(Number(e.target.value || 0)))
                              ),
                            });
                            patchCfg({ locked: false });
                          }}
                          className="w-20 px-2.5 py-1 rounded-lg border border-slate-200 font-mono text-xs text-[#172B3A]"
                        />
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="space-y-1">
                          <input
                            type="number"
                            min={0}
                            max={31}
                            disabled={isTimeOnly}
                            value={evalPerMonth}
                            onChange={(e) => {
                              onUpdateFormPlan(meta.formId, {
                                evalMaxPerMonth: Math.max(
                                  0,
                                  Math.min(31, Math.floor(Number(e.target.value || 0)))
                                ),
                              });
                              patchCfg({ locked: false });
                            }}
                            placeholder="0 = KGH"
                            title="Nhập 0 để không giới hạn số lần mỗi tháng"
                            className="w-20 px-2.5 py-1 rounded-lg border border-slate-200 font-mono text-xs text-[#172B3A] disabled:bg-slate-100 disabled:text-slate-400"
                          />
                          {!isTimeOnly && evalPerMonth > 0 && distinctMonthsCount > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                onUpdateFormPlan(meta.formId, {
                                  targetCount: Math.min(200, suggestedTotal),
                                });
                                patchCfg({ locked: false });
                              }}
                              className="block text-[10px] font-semibold text-[#0F766E] hover:underline cursor-pointer text-left leading-tight"
                            >
                              Đặt tổng: {suggestedTotal} lượt ({distinctMonthsCount}T)
                            </button>
                          )}
                          {!isTimeOnly && evalPerMonth === 0 && (
                            <p className="text-[10px] text-[#64748B] leading-tight">0 = KGH</p>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <input
                          type="number"
                          min={0}
                          max={180}
                          disabled={isTimeOnly}
                          value={plan?.evalMinGapDays ?? 0}
                          onChange={(e) => {
                            onUpdateFormPlan(meta.formId, {
                              evalMinGapDays: Math.max(
                                0,
                                Math.min(180, Math.floor(Number(e.target.value || 0)))
                              ),
                            });
                            patchCfg({ locked: false });
                          }}
                          className="w-24 px-2.5 py-1 rounded-lg border border-slate-200 font-mono text-xs text-[#172B3A] disabled:bg-slate-100 disabled:text-slate-400"
                        />
                      </td>
                      <td className="px-4 py-2.5">
                        {!diag ? (
                          <span className="text-[#64748B]">—</span>
                        ) : !diag.feasible ? (
                          <span className="text-[11px] font-bold text-red-700">
                            Tối đa {diag.maxPossibleCount}/{diag.requestedCount} lượt
                          </span>
                        ) : (
                          <div className="space-y-0.5">
                            {diag.actualMinGapDays !== null ? (
                              <p className="text-[11px] font-mono text-emerald-700 font-semibold">
                                Min {diag.actualMinGapDays} | TB {diag.actualAvgGapDays} | Max {diag.actualMaxGapDays} ngày
                              </p>
                            ) : (
                              <p className="text-[11px] text-emerald-700 font-semibold">Hợp lệ</p>
                            )}
                            {diag.actualMinPerMonth != null && diag.actualMaxPerMonth != null && !isTimeOnly && (
                              <p className="text-[10px] font-mono text-[#64748B]">
                                Theo tháng:{' '}
                                {diag.actualMinPerMonth === diag.actualMaxPerMonth
                                  ? `${diag.actualMaxPerMonth} lần/tháng`
                                  : `${diag.actualMinPerMonth}–${diag.actualMaxPerMonth} lần/tháng`}
                              </p>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setFormFilterId((p) => (p === meta.formId ? 'all' : meta.formId));
                            setPreviewMode('table');
                          }}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                            formFilterId === meta.formId
                              ? 'bg-[#0F766E] text-white border-[#0F766E]'
                              : 'bg-white text-[#475569] border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          <Filter className="h-3 w-3" />
                          Xem
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Preview Toolbar + Table / Calendar */}
        <div className="border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-2.5 bg-[#F8FAFC] border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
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
                  Bảng ({filteredEntries.length})
                </button>
                {!isTimeOnly && (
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
                )}
              </div>

              {formFilterId !== 'all' && (
                <button
                  type="button"
                  onClick={() => setFormFilterId('all')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F0FDFA] border border-[#CCFBF1] text-[#0F766E] text-[11px] font-semibold cursor-pointer"
                >
                  Bỏ lọc Form <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!result.feasible}
                onClick={() => patchCfg({ seed: cfg.seed + 1 })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-xs font-semibold text-[#172B3A] cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Tính toán lại
              </button>
              <button
                type="button"
                onClick={() => patchCfg({ seed: 1 })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#475569] cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Tạo lịch mới
              </button>
              <button
                type="button"
                disabled={!result.feasible}
                onClick={() =>
                  onUpdateEvalConfig({ ...cfg, fieldKey: evalField.fieldKey, locked: true })
                }
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-40 ${
                  cfg.locked
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    : 'bg-[#0F766E] hover:bg-[#0D5E58] text-white'
                }`}
              >
                {cfg.locked ? (
                  <>
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Đã xác nhận &amp; lưu lịch
                  </>
                ) : (
                  <>
                    <Unlock className="h-3.5 w-3.5" />
                    Xác nhận và lưu lịch
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="p-4">
            {previewMode === 'calendar' && !isTimeOnly ? (
              <BatchScheduleCalendar
                startDate={cfg.startDate}
                endDate={cfg.endDate}
                dailySummaries={result.dailySummaries}
                maxFormsPerDay={cfg.maxFormsPerDay}
              />
            ) : filteredEntries.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#64748B]">
                Chưa có dữ liệu phân bổ hợp lệ. Hãy điều chỉnh lại khoảng ngày, ngày loại trừ hoặc khoảng cách tối thiểu.
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="overflow-x-auto max-h-[380px] border border-slate-200 rounded-xl">
                  <table className="w-full text-xs text-left min-w-[640px]">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[#64748B] sticky top-0">
                      <tr>
                        <th className="px-4 py-2.5 font-semibold w-14">STT</th>
                        <th className="px-4 py-2.5 font-semibold">Form</th>
                        <th className="px-4 py-2.5 font-semibold w-32">Question ID</th>
                        <th className="px-4 py-2.5 font-semibold w-20 text-right">Lượt</th>
                        <th className="px-4 py-2.5 font-semibold w-44">
                          Giá trị Thời gian đánh giá
                        </th>
                        <th className="px-4 py-2.5 font-semibold w-32 text-right">
                          Cách lượt trước
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {visibleEntries.map((entry, idx) => (
                        <tr key={`${entry.formId}__${entry.formSubmissionIndex}`}>
                          <td className="px-4 py-2 font-mono text-[#64748B]">{idx + 1}</td>
                          <td className="px-4 py-2 text-[#172B3A] font-medium">
                            {entry.formTitle}
                          </td>
                          <td className="px-4 py-2 font-mono text-[11px] text-[#64748B]">
                            {entry.questionId}
                          </td>
                          <td className="px-4 py-2 font-mono text-right text-[#475569]">
                            {entry.formSubmissionIndex}
                          </td>
                          <td className="px-4 py-2 font-mono font-bold text-[#0F766E]">
                            {entry.questionType === 'DATE'
                              ? formatVnDate(entry.formattedValue)
                              : entry.formattedValue}
                          </td>
                          <td className="px-4 py-2 font-mono text-right text-[#64748B]">
                            {entry.gapFromPrevDays === null
                              ? '—'
                              : `${entry.gapFromPrevDays} ngày`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {filteredEntries.length > 50 && (
                  <div className="flex items-center justify-between text-xs text-[#64748B]">
                    <span>
                      Hiển thị {visibleEntries.length} / {filteredEntries.length} giá trị
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowAllRows((v) => !v)}
                      className="font-semibold text-[#0F766E] hover:underline cursor-pointer"
                    >
                      {showAllRows
                        ? 'Thu gọn (50 dòng đầu)'
                        : `Xem tất cả ${filteredEntries.length} dòng`}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
