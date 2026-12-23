/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Award,
  CheckCircle2,
  Eye,
  Loader2,
  Play,
  ShieldCheck,
} from 'lucide-react';
import {
  BatchCampaignConfig,
  BatchDryRunResult,
  BatchFormExecutionPlan,
  BatchFormMetadata,
} from '../../lib/batchAutomationTypes';

interface BatchScoreConfigProps {
  campaign: BatchCampaignConfig;
  selectedMetas: BatchFormMetadata[];
  dryRunResult: BatchDryRunResult | null;
  globalAppsScriptUrl: string;
  isLaunching: boolean;
  onUpdateCampaign: (patch: Partial<BatchCampaignConfig>) => void;
  onUpdateFormPlan: (formId: string, patch: Partial<BatchFormExecutionPlan>) => void;
  onRunDryRun: () => void;
  onLaunchCampaign: () => void;
}

export const BatchScoreConfig: React.FC<BatchScoreConfigProps> = ({
  campaign,
  selectedMetas,
  dryRunResult,
  globalAppsScriptUrl,
  isLaunching,
  onUpdateCampaign,
  onUpdateFormPlan,
  onRunDryRun,
  onLaunchCampaign,
}) => {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const planMap = new Map<string, BatchFormExecutionPlan>(campaign.formPlans.map((p) => [p.formId, p]));
  const quizForms = selectedMetas.filter((m) => m.isQuiz);

  const canStartRealRun =
    Boolean(dryRunResult?.canExecute) &&
    campaign.authorizedConfirmed &&
    Boolean(globalAppsScriptUrl.trim()) &&
    Boolean(campaign.campaignName.trim());

  return (
    <div className="space-y-5 text-left">
      {/* Campaign Name & Quiz Score Config */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
        <div>
          <h3 className="font-display font-bold text-base text-[#172B3A]">
            Bước 5: Cấu hình tổng điểm (Quiz), DRY RUN &amp; Thực hiện
          </h3>
          <p className="text-xs text-[#64748B] mt-0.5">
            Chạy kiểm tra cấu hình <strong>(DRY RUN)</strong> bắt buộc trước khi gửi thật. Hệ thống chỉ sử dụng đáp án chuẩn thực tế từ Google Forms API và không gửi bất kỳ phản hồi nào khi DRY RUN.
          </p>
        </div>

        <label className="block space-y-1">
          <span className="text-xs font-semibold text-[#172B3A]">Tên chiến dịch *</span>
          <input
            type="text"
            value={campaign.campaignName}
            onChange={(e) => onUpdateCampaign({ campaignName: e.target.value })}
            placeholder="VD: Kiểm tra thử nghiệm đợt 1 - Khoa Nội"
            className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 text-sm text-[#172B3A] focus:border-[#0F766E] outline-none"
          />
        </label>

        {!globalAppsScriptUrl.trim() && (
          <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
            <span>
              Chưa liên kết URL <strong>Google Apps Script Web App v4.0</strong>. Google Forms REST API không có endpoint gửi phản hồi mới nên bắt buộc phải dùng Apps Script (<code className="font-mono">FormApp</code>). Hãy cấu hình trong mục <strong>Cấu hình Apps Script</strong> trước khi chạy thật.
            </span>
          </div>
        )}
      </div>

      {/* Per-Form Quiz Score Target Settings */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3 bg-[#F8FAFC] border-b border-slate-200 flex items-center justify-between">
          <h4 className="text-xs font-bold text-[#172B3A] flex items-center gap-1.5">
            <Award className="h-4 w-4 text-indigo-600" />
            Mục tiêu tổng điểm cho các Form Quiz ({quizForms.length})
          </h4>
        </div>

        {quizForms.length === 0 ? (
          <div className="p-6 text-xs text-[#64748B]">
            Không có biểu mẫu Quiz nào trong chiến dịch này. Bạn có thể nhấn <strong>Kiểm tra cấu hình (DRY RUN)</strong> ngay bên dưới.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {quizForms.map((meta) => {
              const plan = planMap.get(meta.formId);
              const enabled = Boolean(plan?.scoreTargetEnabled);
              const summary = dryRunResult?.formSummaries.find((s) => s.formId === meta.formId);

              return (
                <div key={meta.formId} className="p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-sm text-[#172B3A]">{meta.title}</p>
                      <p className="text-[11px] text-[#64748B]">
                        Tổng điểm Quiz: <strong className="text-[#172B3A]">{meta.maxScore}</strong> &bull; Chấm tự động tối đa: <strong className="text-[#0F766E]">{meta.autoGradableMaxScore}</strong>
                        {meta.manualGradedCount > 0 && (
                          <span className="text-amber-700 font-semibold">
                            {' '}
                            &bull; {meta.manualGradedCount} câu chấm thủ công
                          </span>
                        )}
                      </p>
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#172B3A] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={enabled}
                        onChange={(e) =>
                          onUpdateFormPlan(meta.formId, { scoreTargetEnabled: e.target.checked })
                        }
                        className="rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E]"
                      />
                      Bật mục tiêu điểm
                    </label>
                  </div>

                  {enabled && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-[#F8FAFC] border border-slate-200 rounded-xl p-3">
                      <label className="space-y-1">
                        <span className="text-[11px] font-semibold text-[#64748B]">Điểm tối thiểu</span>
                        <input
                          type="number"
                          step="0.5"
                          min={0}
                          max={meta.autoGradableMaxScore}
                          value={plan?.minScore ?? 0}
                          onChange={(e) =>
                            onUpdateFormPlan(meta.formId, {
                              minScore: Math.max(0, Number(e.target.value || 0)),
                            })
                          }
                          className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-mono text-xs text-[#172B3A]"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] font-semibold text-[#64748B]">Điểm tối đa</span>
                        <input
                          type="number"
                          step="0.5"
                          min={0}
                          max={meta.autoGradableMaxScore}
                          value={plan?.maxScore ?? meta.autoGradableMaxScore}
                          onChange={(e) =>
                            onUpdateFormPlan(meta.formId, {
                              maxScore: Math.max(0, Number(e.target.value || 0)),
                            })
                          }
                          className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-mono text-xs text-[#172B3A]"
                        />
                      </label>
                      <div className="flex flex-col justify-end text-[11px]">
                        {summary && !summary.scoreReachable ? (
                          <div className="text-red-700 space-y-1">
                            <p className="font-semibold">Không thể đạt khoảng điểm này</p>
                            {summary.suggestedRange && (
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateFormPlan(meta.formId, {
                                    minScore: summary.suggestedRange!.min,
                                    maxScore: summary.suggestedRange!.max,
                                  })
                                }
                                className="px-2 py-1 rounded bg-red-100 hover:bg-red-200 text-red-800 font-semibold cursor-pointer"
                              >
                                Dùng gợi ý [{summary.suggestedRange.min} - {summary.suggestedRange.max}]
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-[#0F766E] font-medium">
                            Lưu ý: Checkbox được Google Forms chấm all-or-nothing (chọn đủ mới có điểm).
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* DRY RUN Action Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h4 className="font-display font-bold text-sm text-[#172B3A]">
            Kiểm tra cấu hình mô phỏng (DRY RUN)
          </h4>
          <p className="text-xs text-[#64748B] mt-0.5">
            Xem trước toàn bộ dữ liệu điền, lịch gửi và tổng điểm dự kiến trước khi khởi chạy thật.
          </p>
        </div>
        <button
          type="button"
          onClick={onRunDryRun}
          className="min-h-[42px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#172B3A] hover:bg-[#0F1E2A] text-white text-xs font-bold cursor-pointer shrink-0"
        >
          <Eye className="h-4 w-4" />
          Chạy KIỂM TRA (DRY RUN)
        </button>
      </div>

      {/* DRY RUN Output */}
      {dryRunResult && (
        <div className="space-y-4">
          {/* Status Banner */}
          <div
            className={`rounded-2xl border p-4 space-y-2 ${
              dryRunResult.canExecute
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            <div className="flex items-center gap-2 font-bold text-sm">
              {dryRunResult.canExecute ? (
                <>
                  <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                  <span>Cấu hình hợp lệ! Sẵn sàng tạo chiến dịch ({dryRunResult.totalPlanned} lượt gửi trong ~{dryRunResult.estimatedDays} ngày)</span>
                </>
              ) : (
                <>
                  <AlertCircle className="h-5 w-5 text-red-600" />
                  <span>Phát hiện {dryRunResult.errors.length} lỗi chặn thực thi — vui lòng sửa trước khi chạy</span>
                </>
              )}
            </div>
            {dryRunResult.errors.length > 0 && (
              <ul className="list-disc pl-5 text-xs space-y-1">
                {dryRunResult.errors.map((err, i) => (
                  <li key={i}>{err.message}</li>
                ))}
              </ul>
            )}
            {dryRunResult.warnings.length > 0 && (
              <div className="pt-2 border-t border-black/10 space-y-1">
                <p className="text-xs font-semibold flex items-center gap-1 text-amber-800">
                  <AlertTriangle className="h-3.5 w-3.5" /> Cảnh báo ({dryRunResult.warnings.length}):
                </p>
                <ul className="list-disc pl-5 text-xs text-amber-800 space-y-0.5">
                  {dryRunResult.warnings.map((w, i) => (
                    <li key={i}>{w.message}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Preview Rows */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 bg-[#F8FAFC] border-b border-slate-200 flex items-center justify-between">
              <h4 className="text-xs font-bold text-[#172B3A]">
                Xem trước mô phỏng từng lượt gửi ({dryRunResult.schedule.length})
              </h4>
              {dryRunResult.schedule.length > 30 && (
                <span className="text-[11px] text-[#64748B]">Hiển thị 30 lượt đầu</span>
              )}
            </div>
            <div className="overflow-x-auto max-h-[380px]">
              <table className="w-full text-xs text-left min-w-[760px]">
                <thead className="bg-slate-50 border-b border-slate-200 text-[#64748B] sticky top-0">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">#</th>
                    <th className="px-3 py-2.5 font-semibold">Lịch (UTC+7)</th>
                    <th className="px-3 py-2.5 font-semibold">Biểu mẫu</th>
                    <th className="px-3 py-2.5 font-semibold">Dữ liệu Nhóm A dự kiến</th>
                    <th className="px-3 py-2.5 font-semibold">Điểm dự kiến</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {dryRunResult.schedule.slice(0, 30).map((row) => (
                    <tr key={row.submissionKey}>
                      <td className="px-3 py-2 font-mono text-[#64748B]">
                        {row.globalIndex + 1}
                      </td>
                      <td className="px-3 py-2 font-mono whitespace-nowrap">
                        {row.plannedDateLocal} {row.plannedTimeLocal}
                      </td>
                      <td className="px-3 py-2 font-medium text-[#172B3A]">
                        {row.formTitle} <span className="text-[#64748B]">(#{row.formSubmissionIndex})</span>
                      </td>
                      <td className="px-3 py-2 text-[#64748B] max-w-[300px]">
                        {Object.entries(row.fieldDisplayMap).length === 0
                          ? '—'
                          : Object.entries(row.fieldDisplayMap)
                              .slice(0, 3)
                              .map(([k, v]) => `${k}: ${v}`)
                              .join(' | ')}
                      </td>
                      <td className="px-3 py-2 font-mono font-bold text-indigo-700 whitespace-nowrap">
                        {row.projectedScore !== null ? `${row.projectedScore}` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Authorization Confirmation */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={campaign.authorizedConfirmed}
                onChange={(e) => onUpdateCampaign({ authorizedConfirmed: e.target.checked })}
                className="mt-1 rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E]"
              />
              <span className="text-xs text-[#172B3A] leading-relaxed">
                <strong className="inline-flex items-center gap-1 text-[#0F766E]">
                  <ShieldCheck className="h-3.5 w-3.5" /> Xác nhận quyền sở hữu &amp; mục đích kiểm thử:
                </strong>{' '}
                Tôi xác nhận tôi là chủ sở hữu hoặc được ủy quyền kiểm thử toàn bộ các Google Form đã chọn, và đồng ý lưu cấu hình/nhật ký chiến dịch vào một tệp Google Sheets riêng biệt (7 trang <code className="font-mono">BATCH_*</code>).
              </span>
            </label>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={!canStartRealRun || isLaunching}
                onClick={() => setConfirmOpen(true)}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] disabled:bg-slate-200 disabled:text-slate-400 text-white text-sm font-bold cursor-pointer shadow-sm"
              >
                {isLaunching ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Đang khởi tạo...
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4" />
                    Khởi chạy chiến dịch tự động
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* In-app Confirmation Modal (NO window.confirm) */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-5 space-y-4">
            <h4 className="font-display font-bold text-base text-[#172B3A]">
              Xác nhận bắt đầu gửi tự động
            </h4>
            <p className="text-xs text-[#64748B] leading-relaxed">
              Hệ thống sẽ tạo tệp Google Sheets riêng cho chiến dịch{' '}
              <strong className="text-[#172B3A]">{campaign.campaignName}</strong> gồm{' '}
              <strong className="text-[#0F766E]">{dryRunResult?.totalPlanned || 0} lượt gửi</strong>{' '}
              qua Google Apps Script <code className="font-mono">FormApp</code>. Bạn có thể tạm dừng hoặc dừng hẳn bất kỳ lúc nào trên bảng điều khiển.
            </p>
            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-[#172B3A] cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmOpen(false);
                  onLaunchCampaign();
                }}
                className="px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs font-bold cursor-pointer"
              >
                Xác nhận chạy ngay
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
