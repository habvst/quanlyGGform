/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import { NormalizedHospitalResponse } from '../../lib/hospitalAnalyticsTypes';
import {
  BatchDeleteProgress,
  BatchDeleteReport,
} from '../../lib/batchDeleteResponses';

interface BatchDeleteConfirmModalProps {
  items: NormalizedHospitalResponse[];
  hiddenOutsideFilterCount: number;
  appsScriptConfigured: boolean;
  isDeleting: boolean;
  progress: BatchDeleteProgress | null;
  onCancel: () => void;
  onConfirm: () => void;
}

export const BatchDeleteConfirmModal: React.FC<BatchDeleteConfirmModalProps> = ({
  items,
  hiddenOutsideFilterCount,
  appsScriptConfigured,
  isDeleting,
  progress,
  onCancel,
  onConfirm,
}) => {
  const formBreakdown = useMemo(() => {
    const map = new Map<string, { formId: string; title: string; count: number }>();
    items.forEach((it) => {
      const existing = map.get(it.formId);
      if (existing) existing.count += 1;
      else map.set(it.formId, { formId: it.formId, title: it.formTitle, count: 1 });
    });
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [items]);

  const progressPct =
    progress && progress.totalResponses > 0
      ? Math.round((progress.completedResponses / progress.totalResponses) * 100)
      : 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#101B2D]/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => {
        if (!isDeleting) onCancel();
      }}
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-xl max-h-[88vh] flex flex-col overflow-hidden text-left"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3 bg-red-50/70">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-red-100 text-red-600 shrink-0">
              <Trash2 className="h-4.5 w-4.5" />
            </div>
            <div>
              <h5 className="font-display font-bold text-base text-[#172B3A]">
                Xác nhận xóa {items.length} phản hồi đã chọn
              </h5>
              <p className="text-xs text-red-700 mt-0.5">
                Hành động xóa vĩnh viễn trên {formBreakdown.length} biểu mẫu — không thể hoàn tác.
              </p>
            </div>
          </div>
          {!isDeleting && (
            <button
              type="button"
              onClick={onCancel}
              className="p-1.5 rounded-lg hover:bg-red-100/70 text-slate-500 cursor-pointer"
            >
              <X className="h-4.5 w-4.5" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs scrollbar-thin">
          {!isDeleting ? (
            <>
              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <div className="bg-slate-50 px-3.5 py-2 border-b border-slate-200 font-semibold text-[#475569] flex items-center justify-between">
                  <span>Phân bổ theo từng biểu mẫu</span>
                  <span>Số phản hồi</span>
                </div>
                <div className="max-h-52 overflow-y-auto divide-y divide-slate-100">
                  {formBreakdown.map((f) => (
                    <div
                      key={f.formId}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                    >
                      <span className="font-medium text-[#172B3A] line-clamp-2">{f.title}</span>
                      <span className="px-2 py-0.5 rounded-md bg-red-50 border border-red-200 text-red-700 font-mono font-bold shrink-0">
                        {f.count}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {hiddenOutsideFilterCount > 0 && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-amber-900 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    Lưu ý: Có <strong>{hiddenOutsideFilterCount}</strong> phản hồi đang tích chọn nhưng nằm ngoài bộ lọc hiện tại sẽ <strong>không bị xóa</strong> để tránh nhầm lẫn.
                  </span>
                </div>
              )}

              {appsScriptConfigured ? (
                <div className="rounded-xl bg-[#F0FDFA] border border-[#CCFBF1] p-3 text-[#0F766E] flex items-start gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>
                    Đã kết nối Google Apps Script: Hệ thống sẽ đối chiếu chính xác từng dòng trên <strong>Google Sheets</strong> và đồng bộ xóa trên <strong>Google Forms</strong> khi tìm được mã phản hồi duy nhất.
                  </span>
                </div>
              ) : (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-amber-900 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    Chưa liên kết Apps Script Web App: Hệ thống sẽ chỉ xóa các dòng dữ liệu tương ứng trên <strong>Google Sheets</strong> (chưa xóa bản ghi gốc trong Google Forms).
                  </span>
                </div>
              )}
            </>
          ) : (
            <div className="py-4 space-y-4">
              <div className="flex items-center gap-3 text-[#172B3A]">
                <Loader2 className="h-5 w-5 animate-spin text-red-600 shrink-0" />
                <div className="min-w-0">
                  <p className="font-bold text-sm">Đang thực hiện xóa phản hồi...</p>
                  <p className="text-xs text-[#64748B] truncate mt-0.5">
                    {progress
                      ? `Biểu mẫu ${progress.currentFormIndex}/${progress.totalForms}: ${progress.currentFormTitle}`
                      : 'Đang chuẩn bị đối chiếu dữ liệu Google Sheets...'}
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-red-600 transition-all duration-300"
                    style={{ width: `${Math.max(8, progressPct)}%` }}
                  />
                </div>
                <p className="text-[11px] font-mono text-[#64748B] text-right">
                  {progress?.completedResponses ?? 0} / {items.length} phản hồi ({progressPct}%)
                </p>
              </div>
              <p className="text-[11px] text-[#64748B]">
                Vui lòng giữ nguyên cửa sổ cho đến khi hệ thống hoàn tất và hiển thị bảng kết quả.
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-100 flex items-center justify-end gap-2 bg-slate-50/70">
          <button
            type="button"
            disabled={isDeleting}
            onClick={onCancel}
            className="min-h-[38px] px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#475569] cursor-pointer disabled:opacity-50"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={isDeleting}
            onClick={onConfirm}
            className="min-h-[38px] px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            {isDeleting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Đang xóa...</span>
              </>
            ) : (
              <>
                <Trash2 className="h-3.5 w-3.5" />
                <span>Xác nhận xóa vĩnh viễn ({items.length})</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

interface BatchDeleteResultModalProps {
  report: BatchDeleteReport;
  onClose: () => void;
}

const STATUS_BADGE: Record<
  BatchDeleteReport['formSummaries'][number]['status'],
  { label: string; cls: string }
> = {
  full_success: { label: 'Thành công (Sheets + Forms)', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  sheet_only: { label: 'Đã xóa trên Sheets', cls: 'bg-[#F0FDFA] text-[#0F766E] border-[#99F6E4]' },
  partial: { label: 'Thành công một phần', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  failed: { label: 'Thất bại', cls: 'bg-red-50 text-red-700 border-red-200' },
};

export const BatchDeleteResultModal: React.FC<BatchDeleteResultModalProps> = ({
  report,
  onClose,
}) => {
  const [expandedFormId, setExpandedFormId] = useState<string | null>(null);
  const allOk = report.totalFailed === 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#101B2D]/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden text-left"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className={`px-5 py-4 border-b flex items-start justify-between gap-3 ${
            allOk ? 'bg-[#F0FDFA] border-[#CCFBF1]' : 'bg-amber-50 border-amber-200'
          }`}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            {allOk ? (
              <CheckCircle2 className="h-5 w-5 text-[#0F766E] shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
            )}
            <div>
              <h5 className="font-display font-bold text-base text-[#172B3A]">
                Kết quả xóa phản hồi hàng loạt
              </h5>
              <p className="text-xs text-[#64748B] mt-0.5">
                Hoàn tất lúc{' '}
                {new Date(report.executedAt).toLocaleString('vi-VN', {
                  timeZone: 'Asia/Ho_Chi_Minh',
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                  day: '2-digit',
                  month: '2-digit',
                  year: 'numeric',
                  hour12: false,
                })}{' '}
                • {report.formSummaries.length} biểu mẫu đã xử lý
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/70 text-slate-500 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Summary KPIs */}
        <div className="p-5 overflow-y-auto space-y-4 scrollbar-thin">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <p className="text-[#64748B]">Tổng yêu cầu xóa</p>
              <p className="font-display font-bold text-xl text-[#172B3A] tabular-nums mt-0.5">
                {report.totalRequested}
              </p>
            </div>
            <div className="rounded-xl border border-[#CCFBF1] bg-[#F0FDFA] p-3">
              <p className="text-[#0F766E] font-medium">Đã xóa Google Sheets</p>
              <p className="font-display font-bold text-xl text-[#0F766E] tabular-nums mt-0.5">
                {report.totalSheetDeleted}
              </p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
              <p className="text-emerald-700 font-medium">Đồng bộ Google Forms</p>
              <p className="font-display font-bold text-xl text-emerald-700 tabular-nums mt-0.5">
                {report.appsScriptConfigured ? report.totalFormDeleted : '—'}
              </p>
            </div>
            <div
              className={`rounded-xl border p-3 ${
                report.totalFailed > 0
                  ? 'border-red-200 bg-red-50'
                  : 'border-slate-200 bg-white'
              }`}
            >
              <p className={report.totalFailed > 0 ? 'text-red-700 font-medium' : 'text-[#64748B]'}>
                Thất bại / Bỏ qua
              </p>
              <p
                className={`font-display font-bold text-xl tabular-nums mt-0.5 ${
                  report.totalFailed > 0 ? 'text-red-700' : 'text-[#172B3A]'
                }`}
              >
                {report.totalFailed}
              </p>
            </div>
          </div>

          {/* Per-form breakdown table */}
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200 text-[#475569]">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold">Biểu mẫu</th>
                    <th className="py-2.5 px-2 font-semibold text-center">Chọn xóa</th>
                    <th className="py-2.5 px-2 font-semibold text-center">Xóa Sheets</th>
                    <th className="py-2.5 px-2 font-semibold text-center">Xóa Forms</th>
                    <th className="py-2.5 px-2 font-semibold text-center">Thất bại</th>
                    <th className="py-2.5 px-3 font-semibold">Kết quả / Ghi chú</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.formSummaries.map((fs) => {
                    const badge = STATUS_BADGE[fs.status];
                    const isExpanded = expandedFormId === fs.formId;
                    return (
                      <React.Fragment key={fs.formId}>
                        <tr className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3 font-semibold text-[#172B3A] max-w-[230px]">
                            <span className="line-clamp-2">{fs.formTitle}</span>
                          </td>
                          <td className="py-2.5 px-2 text-center font-mono font-semibold text-[#172B3A]">
                            {fs.requestedCount}
                          </td>
                          <td className="py-2.5 px-2 text-center font-mono font-bold text-[#0F766E]">
                            {fs.sheetDeletedCount}
                          </td>
                          <td className="py-2.5 px-2 text-center font-mono font-semibold text-emerald-700">
                            {report.appsScriptConfigured ? fs.formDeletedCount : '—'}
                          </td>
                          <td
                            className={`py-2.5 px-2 text-center font-mono font-bold ${
                              fs.failedCount > 0 ? 'text-red-600' : 'text-slate-400'
                            }`}
                          >
                            {fs.failedCount}
                          </td>
                          <td className="py-2.5 px-3 space-y-1">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-md border text-[11px] font-semibold ${badge.cls}`}
                            >
                              {badge.label}
                            </span>
                            {fs.note && (
                              <p className="text-[11px] text-[#64748B] leading-snug">{fs.note}</p>
                            )}
                            {fs.failedItems.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setExpandedFormId(isExpanded ? null : fs.formId)}
                                className="text-[11px] font-semibold text-red-600 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                              >
                                {isExpanded ? (
                                  <>
                                    <ChevronUp className="h-3 w-3" /> Ẩn chi tiết lỗi
                                  </>
                                ) : (
                                  <>
                                    <ChevronDown className="h-3 w-3" /> Xem {fs.failedItems.length} mục lỗi
                                  </>
                                )}
                              </button>
                            )}
                          </td>
                        </tr>
                        {isExpanded && fs.failedItems.length > 0 && (
                          <tr className="bg-red-50/40">
                            <td colSpan={6} className="px-4 py-2.5">
                              <ul className="space-y-1 text-[11px] text-red-800">
                                {fs.failedItems.map((fi) => (
                                  <li key={fi.uid} className="flex flex-col sm:flex-row sm:gap-2">
                                    <span className="font-mono font-semibold shrink-0">{fi.label}:</span>
                                    <span>{fi.reason}</span>
                                  </li>
                                ))}
                              </ul>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-100 flex items-center justify-end bg-slate-50/70">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-6 rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs font-bold cursor-pointer"
          >
            Đóng bảng kết quả
          </button>
        </div>
      </div>
    </div>
  );
};
