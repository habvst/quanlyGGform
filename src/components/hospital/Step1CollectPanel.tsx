/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  FolderSearch,
  Loader2,
  Search,
} from 'lucide-react';
import { DateBasis, DateRangeBounds, DateRangePreset } from '../../lib/hospitalAnalyticsTypes';
import { Step1CollectedResponsesSummary, formatVnDate } from '../../lib/hospitalAnalyticsEngine';

export interface LiveScanProgress {
  completed: number;
  total: number;
  inProgress: number;
  currentTitle: string;
  totalFoundResponses: number;
  duplicateRemoved: number;
  errorCount: number;
}

const DATE_PRESETS: Array<{ value: DateRangePreset; label: string }> = [
  { value: 'today', label: 'Hôm nay' },
  { value: 'last_7_days', label: '7 ngày gần nhất' },
  { value: 'last_30_days', label: '30 ngày gần nhất' },
  { value: 'this_month', label: 'Tháng hiện tại' },
  { value: 'last_month', label: 'Tháng trước' },
  { value: 'this_quarter', label: 'Quý hiện tại' },
  { value: 'last_quarter', label: 'Quý trước' },
  { value: 'last_6_months', label: '6 tháng gần nhất' },
  { value: 'this_year', label: 'Năm hiện tại' },
  { value: 'last_year', label: 'Năm trước' },
  { value: 'custom', label: 'Tùy chỉnh' },
];

interface Step1CollectPanelProps {
  folderName: string;
  hasDriveConnection: boolean;
  includeSubfolders: boolean;
  onToggleSubfolders: (checked: boolean) => void;
  preset: DateRangePreset;
  onChangePreset: (preset: DateRangePreset) => void;
  customStart: string;
  customEnd: string;
  onChangeCustomStart: (val: string) => void;
  onChangeCustomEnd: (val: string) => void;
  dateBasis: DateBasis;
  onChangeDateBasis: (basis: DateBasis) => void;
  activeDateRange: DateRangeBounds;
  isScanning: boolean;
  scanProgress: LiveScanProgress | null;
  scanError: string | null;
  onDismissError: () => void;
  onStartScan: () => void;
  collectedSummary: Step1CollectedResponsesSummary | null;
  collectedRangeLabel: string | null;
  collectedAt: string | null;
  isRangeDirtySinceScan: boolean;
  hasStep2Selection: boolean;
  step2SelectedCount: number;
  detectedDataSpan?: { startDateStr: string; endDateStr: string; count: number } | null;
  onApplyDetectedSpan?: (start: string, end: string) => void;
  onProceedToStep2: () => void;
}

export const Step1CollectPanel: React.FC<Step1CollectPanelProps> = ({
  folderName,
  hasDriveConnection,
  includeSubfolders,
  onToggleSubfolders,
  preset,
  onChangePreset,
  customStart,
  customEnd,
  onChangeCustomStart,
  onChangeCustomEnd,
  dateBasis,
  onChangeDateBasis,
  activeDateRange,
  isScanning,
  scanProgress,
  scanError,
  onDismissError,
  onStartScan,
  collectedSummary,
  collectedRangeLabel,
  collectedAt,
  isRangeDirtySinceScan,
  hasStep2Selection,
  step2SelectedCount,
  detectedDataSpan,
  onApplyDetectedSpan,
  onProceedToStep2,
}) => {
  const [confirmRescanOpen, setConfirmRescanOpen] = React.useState(false);

  const handleScanClick = () => {
    if (collectedSummary && hasStep2Selection && isRangeDirtySinceScan) {
      setConfirmRescanOpen(true);
      return;
    }
    onStartScan();
  };

  const pctReal =
    scanProgress && scanProgress.total > 0
      ? Math.min(100, Math.round((scanProgress.completed / scanProgress.total) * 100))
      : 0;

  const canProceed =
    Boolean(collectedSummary) &&
    !isScanning &&
    !isRangeDirtySinceScan &&
    (collectedSummary?.validResponses.length || 0) > 0;

  return (
    <div className="space-y-5">
      {/* Main Config Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-[var(--shadow-card)] space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="space-y-1">
            <h4 className="font-display font-bold text-base sm:text-lg text-[#172B3A] flex items-center gap-2">
              <FolderSearch className="h-5 w-5 text-[#0F766E] shrink-0" />
              <span>Bước 1: Chọn khoảng thời gian và thu thập phản hồi</span>
            </h4>
            <p className="text-xs text-[#64748B] leading-relaxed">
              Thư mục Google Drive đang liên kết:{' '}
              <strong className="text-[#172B3A]">{folderName || 'Chưa chọn thư mục'}</strong> • Múi giờ Việt Nam (
              <span className="font-mono">Asia/Ho_Chi_Minh, UTC+7</span>)
            </p>
          </div>

          <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-medium text-[#172B3A] bg-[#F8FAFC] border border-slate-200 px-3 py-2 rounded-xl shrink-0 self-start">
            <input
              type="checkbox"
              checked={includeSubfolders}
              onChange={(e) => onToggleSubfolders(e.target.checked)}
              disabled={isScanning}
              className="h-4 w-4 accent-[#0F766E]"
            />
            <span>Quét cả thư mục con</span>
          </label>
        </div>

        {/* Date Picker Grid */}
        <div className="space-y-3">
          <p className="text-xs font-bold text-[#172B3A] flex items-center gap-1.5">
            <Calendar className="h-4 w-4 text-[#0F766E]" />
            <span>1. Chọn khoảng thời gian thu thập</span>
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {DATE_PRESETS.map((p) => {
              const active = preset === p.value;
              return (
                <button
                  key={p.value}
                  type="button"
                  disabled={isScanning}
                  onClick={() => onChangePreset(p.value)}
                  className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                    active
                      ? 'bg-[#0F766E] text-white border-[#0F766E] shadow-sm'
                      : 'bg-[#F8FAFC] text-[#172B3A] border-slate-200 hover:border-[#14B8A6] hover:bg-[#F0FDFA]'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-1 text-xs">
            {preset === 'custom' && (
              <>
                <div>
                  <label className="font-semibold text-[#64748B] block mb-1">Ngày bắt đầu</label>
                  <input
                    type="date"
                    value={customStart}
                    onChange={(e) => onChangeCustomStart(e.target.value)}
                    disabled={isScanning}
                    className="w-full min-h-[40px] px-3 py-1.5 border border-slate-200 rounded-xl bg-white font-medium text-[#172B3A]"
                  />
                </div>
                <div>
                  <label className="font-semibold text-[#64748B] block mb-1">Ngày kết thúc</label>
                  <input
                    type="date"
                    value={customEnd}
                    onChange={(e) => onChangeCustomEnd(e.target.value)}
                    disabled={isScanning}
                    className="w-full min-h-[40px] px-3 py-1.5 border border-slate-200 rounded-xl bg-white font-medium text-[#172B3A]"
                  />
                </div>
              </>
            )}

            <div>
              <label className="font-semibold text-[#64748B] block mb-1 flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" /> Mốc kiểm tra thời gian
              </label>
              <select
                value={dateBasis}
                onChange={(e) => onChangeDateBasis(e.target.value as DateBasis)}
                disabled={isScanning}
                className="w-full min-h-[40px] px-3 py-1.5 border border-slate-200 rounded-xl bg-[#F8FAFC] font-semibold text-[#172B3A]"
              >
                <option value="submitted">Theo thời điểm gửi biểu mẫu</option>
                <option value="evaluated_or_submitted">Ưu tiên ngày được đánh giá</option>
              </select>
            </div>
          </div>

          <div className="bg-[#F8FAFC] border border-slate-200/80 rounded-xl px-3.5 py-2.5 text-xs text-[#172B3A] flex flex-wrap items-center justify-between gap-2">
            <span>
              Khoảng áp dụng: <strong className="text-[#0F766E]">{activeDateRange.label}</strong> (
              <span className="font-mono">
                {formatVnDate(activeDateRange.startDateStr)} → {formatVnDate(activeDateRange.endDateStr)}
              </span>
              )
            </span>
            {!hasDriveConnection && (
              <span className="text-[11px] font-semibold text-amber-700">
                Chưa có phiên Drive trực tiếp — sẽ dùng dữ liệu đã đồng bộ sẵn trong ứng dụng
              </span>
            )}
          </div>
        </div>

        {/* Confirm rescan warning when Step 2 already has selections */}
        {confirmRescanOpen && (
          <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 space-y-3 text-xs text-amber-950">
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-4.5 w-4.5 text-amber-600 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                Bạn đang thay đổi khoảng thời gian hoặc phạm vi quét. Quét lại dữ liệu sẽ{' '}
                <strong>xóa lựa chọn hiện tại ở Bước 2 ({step2SelectedCount} phản hồi đã chọn)</strong> để đảm bảo báo cáo chỉ chứa dữ liệu hợp lệ trong khoảng mới.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setConfirmRescanOpen(false);
                  onStartScan();
                }}
                className="min-h-[36px] px-4 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer"
              >
                Xác nhận quét lại
              </button>
              <button
                type="button"
                onClick={() => setConfirmRescanOpen(false)}
                className="min-h-[36px] px-4 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-900 font-semibold cursor-pointer"
              >
                Hủy
              </button>
            </div>
          </div>
        )}

        {/* Primary Action Button */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <button
            type="button"
            disabled={isScanning}
            onClick={handleScanClick}
            className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:bg-slate-400 shadow-sm"
          >
            {isScanning ? <Loader2 className="h-4.5 w-4.5 animate-spin" /> : <Search className="h-4.5 w-4.5" />}
            <span>{isScanning ? 'ĐANG QUÉT DỮ LIỆU...' : 'QUÉT VÀ THU THẬP PHẢN HỒI'}</span>
          </button>

          {isRangeDirtySinceScan && collectedSummary && (
            <p className="text-xs font-semibold text-amber-700 flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              Khoảng thời gian đã thay đổi — vui lòng nhấn quét lại trước khi sang Bước 2.
            </p>
          )}
        </div>
      </div>

      {/* Real-time Scan Progress */}
      {isScanning && scanProgress && (
        <div className="bg-white rounded-2xl border border-[#99F6E4] p-5 shadow-[var(--shadow-card)] space-y-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs sm:text-sm font-bold text-[#0F766E] flex items-center gap-2 min-w-0">
              <Loader2 className="h-4 w-4 animate-spin shrink-0" />
              <span className="truncate">Đang xử lý: {scanProgress.currentTitle}</span>
            </p>
            <span className="text-xs font-mono font-bold text-[#172B3A] shrink-0">
              {scanProgress.completed}/{scanProgress.total} ({pctReal}%)
            </span>
          </div>

          <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full bg-[#0F766E] transition-all duration-300"
              style={{ width: `${pctReal}%` }}
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
            <div className="p-2.5 rounded-xl bg-[#F8FAFC] border border-slate-200">
              <p className="text-[11px] text-[#64748B]">Biểu mẫu phát hiện</p>
              <p className="font-mono font-bold text-base text-[#172B3A]">{scanProgress.total}</p>
            </div>
            <div className="p-2.5 rounded-xl bg-[#F0FDFA] border border-[#CCFBF1]">
              <p className="text-[11px] text-[#0F766E]">Đã xử lý</p>
              <p className="font-mono font-bold text-base text-[#0F766E]">{scanProgress.completed}</p>
            </div>
            <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-200">
              <p className="text-[11px] text-blue-700">Đang xử lý</p>
              <p className="font-mono font-bold text-base text-blue-800">{scanProgress.inProgress}</p>
            </div>
            <div className="p-2.5 rounded-xl bg-[#F8FAFC] border border-slate-200">
              <p className="text-[11px] text-[#64748B]">Phản hồi đã thấy</p>
              <p className="font-mono font-bold text-base text-[#172B3A]">{scanProgress.totalFoundResponses}</p>
            </div>
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200">
              <p className="text-[11px] text-amber-700">Trùng lặp đã loại</p>
              <p className="font-mono font-bold text-base text-amber-800">{scanProgress.duplicateRemoved}</p>
            </div>
            <div className="p-2.5 rounded-xl bg-red-50 border border-red-200">
              <p className="text-[11px] text-red-700">Lỗi đọc biểu mẫu</p>
              <p className="font-mono font-bold text-base text-red-800">{scanProgress.errorCount}</p>
            </div>
          </div>
        </div>
      )}

      {/* Scan Error */}
      {scanError && (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-4 text-xs sm:text-sm text-red-800 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2">
            <AlertCircle className="h-4.5 w-4.5 shrink-0 mt-0.5" />
            <span>{scanError}</span>
          </div>
          <button type="button" onClick={onDismissError} className="font-bold underline shrink-0 cursor-pointer">
            Đóng
          </button>
        </div>
      )}

      {/* Scan Result Summary */}
      {collectedSummary && !isScanning && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-[var(--shadow-card)] space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="space-y-0.5">
              <h4 className="font-display font-bold text-sm sm:text-base text-[#172B3A] flex items-center gap-2">
                <CheckCircle2 className="h-4.5 w-4.5 text-emerald-600 shrink-0" />
                <span>Kết quả thu thập dữ liệu</span>
              </h4>
              <p className="text-[11px] text-[#64748B]">
                Khoảng đã quét: <strong>{collectedRangeLabel}</strong>
                {collectedAt && (
                  <>
                    {' '}• Hoàn tất lúc{' '}
                    {new Date(collectedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200">
              <p className="text-[11px] font-semibold text-[#64748B]">Biểu mẫu đã quét</p>
              <p className="font-display font-bold text-2xl text-[#172B3A] tabular-nums mt-0.5">
                {collectedSummary.totalFormsScanned}
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200">
              <p className="text-[11px] font-semibold text-[#64748B]">Tổng phản hồi thấy</p>
              <p className="font-display font-bold text-2xl text-[#172B3A] tabular-nums mt-0.5">
                {collectedSummary.totalRawResponses}
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-[#F0FDFA] border border-[#99F6E4]">
              <p className="text-[11px] font-semibold text-[#0F766E]">Hợp lệ trong kỳ</p>
              <p className="font-display font-bold text-2xl text-[#0F766E] tabular-nums mt-0.5">
                {collectedSummary.validResponses.length}
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-[11px] font-semibold text-[#64748B]">Bị loại (ngoài kỳ)</p>
              <p className="font-display font-bold text-2xl text-slate-700 tabular-nums mt-0.5">
                {collectedSummary.excludedOutOfRangeCount}
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200">
              <p className="text-[11px] font-semibold text-amber-700">Ngày lỗi / không hợp lệ</p>
              <p className="font-display font-bold text-2xl text-amber-800 tabular-nums mt-0.5">
                {collectedSummary.excludedInvalidDateCount}
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200">
              <p className="text-[11px] font-semibold text-blue-700">Trùng lặp đã loại</p>
              <p className="font-display font-bold text-2xl text-blue-800 tabular-nums mt-0.5">
                {collectedSummary.duplicateRemovedCount}
              </p>
            </div>
          </div>

          {/* Per-form breakdown table */}
          {collectedSummary.perFormStats.length > 0 && (
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto max-h-64 overflow-y-auto scrollbar-thin">
                <table className="w-full text-left border-collapse text-xs min-w-[640px]">
                  <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-slate-200 sticky top-0">
                    <tr>
                      <th className="py-2.5 px-3">Biểu mẫu</th>
                      <th className="py-2.5 px-3">Nguồn</th>
                      <th className="py-2.5 px-3 text-right">Tổng</th>
                      <th className="py-2.5 px-3 text-right">Trong kỳ</th>
                      <th className="py-2.5 px-3 text-right">Ngoài kỳ</th>
                      <th className="py-2.5 px-3 text-right">Ngày lỗi</th>
                      <th className="py-2.5 px-3 text-right">Trùng lặp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {collectedSummary.perFormStats.map((f) => (
                      <tr key={f.formId} className="hover:bg-slate-50/70">
                        <td className="py-2 px-3 font-medium text-[#172B3A]">
                          {f.title}
                          {f.syncStatus === 'error' && (
                            <span className="block text-[10px] text-red-600 font-normal">
                              Lỗi: {f.errorMessage || 'Không thể tải'}
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 font-mono text-[11px] text-[#64748B]">
                          {f.source === 'sheets_api'
                            ? 'Google Sheets'
                            : f.source === 'forms_api'
                            ? 'Forms API'
                            : 'Trống'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono">{f.rawCount}</td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-[#0F766E]">
                          {f.validCount}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-slate-600">
                          {f.outOfRangeCount}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-amber-700">
                          {f.invalidDateCount}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-blue-700">
                          {f.duplicateRemovedCount}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {collectedSummary.validResponses.length === 0 ? (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-xs sm:text-sm text-amber-900 flex items-start gap-2.5">
              <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-2">
                <p className="font-bold">
                  {collectedSummary.totalFormsScanned === 0
                    ? 'Không phát hiện biểu mẫu Google Forms nào trong phạm vi đã quét.'
                    : 'Không tìm thấy phản hồi hợp lệ trong khoảng thời gian đã chọn.'}
                </p>
                {collectedSummary.totalFormsScanned === 0 ? (
                  <p className="text-amber-800">
                    Vui lòng kiểm tra lại thư mục Google Drive đang liên kết, tích chọn{' '}
                    <strong>&quot;Quét cả thư mục con&quot;</strong>, hoặc xác nhận tài khoản Google còn phiên đăng nhập hợp lệ rồi nhấn quét lại.
                  </p>
                ) : detectedDataSpan && onApplyDetectedSpan ? (
                  <div className="space-y-2">
                    <p className="text-amber-800">
                      Hệ thống tìm thấy <strong>{detectedDataSpan.count}</strong> phản hồi thực tế nằm trong khoảng từ{' '}
                      <strong className="font-mono">{formatVnDate(detectedDataSpan.startDateStr)}</strong> đến{' '}
                      <strong className="font-mono">{formatVnDate(detectedDataSpan.endDateStr)}</strong>.
                    </p>
                    <button
                      type="button"
                      onClick={() => onApplyDetectedSpan(detectedDataSpan.startDateStr, detectedDataSpan.endDateStr)}
                      className="min-h-[36px] px-4 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Calendar className="h-3.5 w-3.5" />
                      <span>
                        Chuyển đến khoảng có dữ liệu ({formatVnDate(detectedDataSpan.startDateStr)} →{' '}
                        {formatVnDate(detectedDataSpan.endDateStr)})
                      </span>
                    </button>
                  </div>
                ) : (
                  <p className="text-amber-800">
                    Vui lòng thử mở rộng khoảng thời gian (ví dụ: 6 tháng gần nhất, Năm hiện tại hoặc Tùy chỉnh ngày), đổi mốc lọc thời gian, hoặc tích chọn &quot;Quét cả thư mục con&quot; rồi nhấn quét lại.
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <p className="text-xs text-[#64748B]">
                Đã sẵn sàng <strong className="text-[#0F766E]">{collectedSummary.validResponses.length}</strong> phản hồi hợp lệ để lọc và lựa chọn ở Bước 2.
              </p>
              <button
                type="button"
                disabled={!canProceed}
                onClick={onProceedToStep2}
                className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:bg-slate-300 shadow-sm"
              >
                <span>TIẾP TỤC ĐẾN BƯỚC 2</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default Step1CollectPanel;
