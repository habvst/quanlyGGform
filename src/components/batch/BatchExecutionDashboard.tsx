/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Square,
  Zap,
} from 'lucide-react';
import { BatchDashboardSnapshot } from '../../lib/batchAutomationTypes';
import { exportBatchReportExcel } from '../../lib/batchAutomationApi';

interface BatchExecutionDashboardProps {
  snapshot: BatchDashboardSnapshot | null;
  isBusy: boolean;
  authExpired?: boolean;
  isReauthing?: boolean;
  onReauth?: () => void;
  onRefresh: () => void;
  onAction: (action: 'batch_start' | 'batch_pause' | 'batch_resume' | 'batch_stop' | 'batch_retry_failed' | 'batch_run_tick') => void;
  onBackToWizard: () => void;
}

const STATUS_STYLE: Record<string, { label: string; cls: string }> = {
  pending: { label: 'Chờ gửi', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  running: { label: 'Đang chạy', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  paused: { label: 'Tạm dừng', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  stopped: { label: 'Đã dừng', cls: 'bg-slate-200 text-slate-800 border-slate-300' },
  completed: { label: 'Hoàn thành', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  failed: { label: 'Thất bại', cls: 'bg-red-50 text-red-700 border-red-200' },
  skipped: { label: 'Bỏ qua', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
};

export const BatchExecutionDashboard: React.FC<BatchExecutionDashboardProps> = ({
  snapshot,
  isBusy,
  authExpired = false,
  isReauthing = false,
  onReauth,
  onRefresh,
  onAction,
  onBackToWizard,
}) => {
  const [confirmAction, setConfirmAction] = useState<'batch_stop' | 'batch_retry_failed' | null>(null);
  const [detailTab, setDetailTab] = useState<'forms' | 'responses' | 'logs'>('responses');

  if (!snapshot || !snapshot.campaign) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
        <p className="text-sm text-[#64748B]">Chưa có dữ liệu chiến dịch để hiển thị.</p>
        <button
          type="button"
          onClick={onBackToWizard}
          className="px-4 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-semibold cursor-pointer"
        >
          Quay lại thiết lập
        </button>
      </div>
    );
  }

  const c = snapshot.campaign;
  const completedCount = snapshot.schedules.filter((s) => s.status === 'completed').length;
  const failedCount = snapshot.schedules.filter((s) => s.status === 'failed').length;
  const pendingCount = snapshot.schedules.filter((s) => s.status === 'pending').length;
  const totalCount = snapshot.schedules.length || c.totalPlanned;
  const pct = totalCount > 0 ? Math.round(((completedCount + failedCount) / totalCount) * 100) : 0;
  const statusInfo = STATUS_STYLE[c.status] || STATUS_STYLE.pending;

  return (
    <div className="space-y-5 text-left">
      {/* Header Controls */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display font-bold text-lg text-[#172B3A]">{c.campaignName}</h3>
              <span className={`px-2.5 py-0.5 rounded-lg border text-xs font-bold whitespace-nowrap inline-block ${statusInfo.cls}`}>
                {statusInfo.label}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#64748B]">
              <span className="font-mono">{c.campaignId}</span>
              <span>Bắt đầu: {c.startTimeLocal}</span>
              {c.estimatedEndLocal && <span>Dự kiến xong: {c.estimatedEndLocal}</span>}
              {c.spreadsheetId && (
                <a
                  href={`https://docs.google.com/spreadsheets/d/${c.spreadsheetId}/edit`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[#0F766E] font-semibold hover:underline"
                >
                  Mở Google Sheets (7 tab BATCH_*) <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {c.status === 'running' && (
              <>
                <button
                  type="button"
                  disabled={isBusy || authExpired}
                  onClick={() => onAction('batch_run_tick')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
                  Chạy 1 đợt ngay
                </button>
                <button
                  type="button"
                  disabled={isBusy || authExpired}
                  onClick={() => onAction('batch_pause')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  <Pause className="h-3.5 w-3.5" />
                  Tạm dừng
                </button>
              </>
            )}

            {(c.status === 'paused' || c.status === 'ready') && (
              <button
                type="button"
                disabled={isBusy || authExpired}
                onClick={() => onAction(c.status === 'paused' ? 'batch_resume' : 'batch_start')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                {c.status === 'paused' ? 'Tiếp tục' : 'Bắt đầu'}
              </button>
            )}

            {failedCount > 0 && (
              <button
                type="button"
                disabled={isBusy || authExpired}
                onClick={() => setConfirmAction('batch_retry_failed')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Chạy lại thất bại ({failedCount})
              </button>
            )}

            {(c.status === 'running' || c.status === 'paused') && (
              <button
                type="button"
                disabled={isBusy || authExpired}
                onClick={() => setConfirmAction('batch_stop')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <Square className="h-3.5 w-3.5" />
                Dừng
              </button>
            )}

            <button
              type="button"
              disabled={isBusy || isReauthing}
              onClick={authExpired && onReauth ? onReauth : onRefresh}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-[#172B3A] cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isBusy || isReauthing ? 'animate-spin' : ''}`} />
              {authExpired ? 'Đăng nhập lại' : 'Làm mới'}
            </button>

            <button
              type="button"
              onClick={() => exportBatchReportExcel(snapshot)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#CCFBF1] bg-[#F0FDFA] hover:bg-[#CCFBF1]/60 text-[#0F766E] text-xs font-bold cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Xuất Excel
            </button>
          </div>
        </div>

        {/* Expired OAuth Banner */}
        {authExpired && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="text-xs text-amber-900 space-y-0.5">
                <p className="font-bold">Phiên đăng nhập Google đã hết hạn (HTTP 401)</p>
                <p className="text-amber-800">
                  Hệ thống đã tạm dừng tự động làm mới để tránh lỗi liên tục. Chiến dịch vẫn tiếp tục chạy ngầm trên Google Apps Script — hãy đăng nhập lại để cập nhật tiến độ trực tiếp.
                </p>
              </div>
            </div>
            {onReauth && (
              <button
                type="button"
                disabled={isReauthing}
                onClick={onReauth}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0 cursor-pointer disabled:opacity-50"
              >
                {isReauthing ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Đang đăng nhập...
                  </>
                ) : (
                  <>
                    <RefreshCw className="h-3.5 w-3.5" />
                    Đăng nhập lại Google
                  </>
                )}
              </button>
            )}
          </div>
        )}

        {/* KPI Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
            <p className="text-[11px] text-[#64748B]">Số Form</p>
            <p className="text-xl font-bold font-mono text-[#172B3A]">{snapshot.formsSummary.length}</p>
          </div>
          <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
            <p className="text-[11px] text-[#64748B]">Tổng dự kiến</p>
            <p className="text-xl font-bold font-mono text-[#172B3A]">{totalCount}</p>
          </div>
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
            <p className="text-[11px] text-emerald-700">Hoàn thành</p>
            <p className="text-xl font-bold font-mono text-emerald-700">{completedCount}</p>
          </div>
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-3">
            <p className="text-[11px] text-amber-700">Chờ xử lý</p>
            <p className="text-xl font-bold font-mono text-amber-700">{pendingCount}</p>
          </div>
          <div className="rounded-xl bg-red-50 border border-red-200 p-3">
            <p className="text-[11px] text-red-700">Thất bại</p>
            <p className="text-xl font-bold font-mono text-red-700">{failedCount}</p>
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex justify-between text-[11px] font-semibold text-[#64748B]">
            <span>Tiến độ tổng thể</span>
            <span className="font-mono text-[#0F766E]">{pct}%</span>
          </div>
          <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
            <div className="h-full bg-[#0F766E] transition-all duration-500" style={{ width: `${pct}%` }} />
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setDetailTab('responses')}
          className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
            detailTab === 'responses' ? 'bg-[#0F766E] text-white' : 'bg-white border border-slate-200 text-[#172B3A]'
          }`}
        >
          Chi tiết lượt gửi ({snapshot.schedules.length})
        </button>
        <button
          type="button"
          onClick={() => setDetailTab('forms')}
          className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
            detailTab === 'forms' ? 'bg-[#0F766E] text-white' : 'bg-white border border-slate-200 text-[#172B3A]'
          }`}
        >
          Tiến độ theo Form ({snapshot.formsSummary.length})
        </button>
        <button
          type="button"
          onClick={() => setDetailTab('logs')}
          className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
            detailTab === 'logs' ? 'bg-[#0F766E] text-white' : 'bg-white border border-slate-200 text-[#172B3A]'
          }`}
        >
          Nhật ký thực thi ({snapshot.logs.length})
        </button>
      </div>

      {/* Form Progress Table */}
      {detailTab === 'forms' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-xs text-left min-w-[680px]">
            <thead className="bg-[#F8FAFC] border-b border-slate-200 text-[#64748B]">
              <tr>
                <th className="px-4 py-3 font-semibold">Biểu mẫu</th>
                <th className="px-4 py-3 font-semibold text-center">Mục tiêu</th>
                <th className="px-4 py-3 font-semibold text-center">Hoàn thành</th>
                <th className="px-4 py-3 font-semibold text-center">Chờ xử lý</th>
                <th className="px-4 py-3 font-semibold text-center">Thất bại</th>
                <th className="px-4 py-3 font-semibold">Mục tiêu điểm</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {snapshot.formsSummary.map((f) => (
                <tr key={f.formId}>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-[#172B3A]">{f.formTitle}</p>
                    <p className="text-[10px] font-mono text-[#64748B]">{f.formId}</p>
                  </td>
                  <td className="px-4 py-3 text-center font-mono font-bold">{f.targetCount}</td>
                  <td className="px-4 py-3 text-center font-mono font-bold text-emerald-700">{f.completedCount}</td>
                  <td className="px-4 py-3 text-center font-mono text-amber-700">{f.pendingCount}</td>
                  <td className="px-4 py-3 text-center font-mono text-red-700">{f.failedCount}</td>
                  <td className="px-4 py-3 font-mono text-[#64748B]">
                    {f.isQuiz ? `${f.minScore} - ${f.maxScoreTarget} / ${f.maxScore}` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Detailed Submissions Log */}
      {detailTab === 'responses' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto max-h-[480px]">
          <table className="w-full text-xs text-left min-w-[900px]">
            <thead className="bg-[#F8FAFC] border-b border-slate-200 text-[#64748B] sticky top-0">
              <tr>
                <th className="px-3 py-3 font-semibold">Lịch (UTC+7)</th>
                <th className="px-3 py-3 font-semibold">Biểu mẫu</th>
                <th className="px-3 py-3 font-semibold text-center">Lượt</th>
                <th className="px-3 py-3 font-semibold text-center">Dự kiến</th>
                <th className="px-3 py-3 font-semibold text-center">Thực tế</th>
                <th className="px-3 py-3 font-semibold">Response ID</th>
                <th className="px-3 py-3 font-semibold">Trạng thái</th>
                <th className="px-3 py-3 font-semibold">Lỗi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {snapshot.schedules.map((s) => {
                const st = STATUS_STYLE[s.status] || STATUS_STYLE.pending;
                return (
                  <tr key={s.submissionKey}>
                    <td className="px-3 py-2.5 font-mono whitespace-nowrap">
                      {s.plannedDateLocal} {s.plannedTimeLocal}
                    </td>
                    <td className="px-3 py-2.5 font-medium text-[#172B3A]">{s.formTitle}</td>
                    <td className="px-3 py-2.5 text-center font-mono">#{s.formSubmissionIndex}</td>
                    <td className="px-3 py-2.5 text-center font-mono text-indigo-700">
                      {s.projectedScore ?? '—'}
                    </td>
                    <td className="px-3 py-2.5 text-center font-mono font-bold text-emerald-700">
                      {s.actualScore ?? (s.scoreStatus === 'manual_review' ? 'Thủ công' : '—')}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-[#64748B] max-w-[160px] truncate">
                      {s.responseId || '—'}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold whitespace-nowrap inline-block ${st.cls}`}>
                        {st.label}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-[11px] text-red-700 max-w-[260px] break-words" title={s.errorMessage || ''}>
                      {s.errorMessage || ''}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Logs Tab */}
      {detailTab === 'logs' && (
        <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
          {snapshot.logs.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#64748B]">Chưa có nhật ký thực thi.</div>
          ) : (
            snapshot.logs.map((l, idx) => (
              <div key={l.logId || idx} className="px-4 py-2.5 text-xs flex items-start gap-2.5">
                <CheckCircle2
                  className={`h-3.5 w-3.5 shrink-0 mt-0.5 ${
                    l.level === 'error'
                      ? 'text-red-600'
                      : l.level === 'warning'
                        ? 'text-amber-600'
                        : l.level === 'success'
                          ? 'text-emerald-600'
                          : 'text-slate-400'
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-[#172B3A]">{l.message}</p>
                  <p className="text-[10px] font-mono text-[#64748B]">{l.timestamp}</p>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Confirmation Modal */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-sm w-full p-5 space-y-4">
            <h4 className="font-display font-bold text-base text-[#172B3A]">
              {confirmAction === 'batch_stop' ? 'Xác nhận dừng chiến dịch' : 'Chạy lại tác vụ thất bại'}
            </h4>
            <p className="text-xs text-[#64748B]">
              {confirmAction === 'batch_stop'
                ? 'Chiến dịch sẽ ngừng gửi các lượt tiếp theo. Những lượt đã gửi thành công vẫn được giữ nguyên.'
                : `Đưa ${failedCount} lượt gửi thất bại trở lại hàng chờ và tiếp tục xử lý?`}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-[#172B3A] cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => {
                  const act = confirmAction;
                  setConfirmAction(null);
                  onAction(act);
                }}
                className={`px-3.5 py-2 rounded-xl text-white text-xs font-bold cursor-pointer ${
                  confirmAction === 'batch_stop' ? 'bg-red-600 hover:bg-red-700' : 'bg-indigo-600 hover:bg-indigo-700'
                }`}
              >
                Xác nhận
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
