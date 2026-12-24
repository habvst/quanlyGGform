/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo } from 'react';
import { AlertCircle, CalendarClock, Clock, Play, Timer, Zap } from 'lucide-react';
import {
  BatchCampaignConfig,
  BatchFormExecutionPlan,
  BatchFormMetadata,
} from '../../lib/batchAutomationTypes';
import { generateInterleavedSchedule } from '../../lib/batchAutomationEngine';

interface BatchScheduleConfigProps {
  campaign: BatchCampaignConfig;
  selectedMetas: BatchFormMetadata[];
  onUpdateCampaign: (patch: Partial<BatchCampaignConfig>) => void;
  onUpdateFormPlan: (formId: string, patch: Partial<BatchFormExecutionPlan>) => void;
}

export const BatchScheduleConfig: React.FC<BatchScheduleConfigProps> = ({
  campaign,
  selectedMetas,
  onUpdateCampaign,
  onUpdateFormPlan,
}) => {
  const preview = useMemo(() => {
    const map = new Map<string, BatchFormMetadata>(selectedMetas.map((m) => [m.formId, m]));
    return generateInterleavedSchedule(campaign, map);
  }, [campaign, selectedMetas]);

  const planMap = new Map<string, BatchFormExecutionPlan>(campaign.formPlans.map((p) => [p.formId, p]));

  return (
    <div className="space-y-5 text-left">
      {/* Global Timing Settings */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
        <div>
          <h3 className="font-display font-bold text-base text-[#172B3A]">
            Bước 4: Cấu hình số lượng &amp; khoảng cách gửi
          </h3>
          <p className="text-xs text-[#64748B] mt-0.5">
            Hệ thống tự động <strong>xen kẽ (interleave)</strong> các biểu mẫu theo từng ngày và tuân thủ khoảng cách tối thiểu giữa 2 lượt của cùng 1 Form (giờ Việt Nam UTC+7).
          </p>
        </div>

        {/* Summary KPIs */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
            <p className="text-[11px] font-medium text-[#64748B]">Tổng số Form</p>
            <p className="text-xl font-bold text-[#172B3A] font-mono mt-0.5">
              {selectedMetas.length}
            </p>
          </div>
          <div className="rounded-xl bg-[#F0FDFA] border border-[#CCFBF1] p-3">
            <p className="text-[11px] font-medium text-[#0F766E]">Tổng lượt dự kiến</p>
            <p className="text-xl font-bold text-[#0F766E] font-mono mt-0.5">
              {preview.totalPlanned}
            </p>
          </div>
          <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
            <p className="text-[11px] font-medium text-[#64748B]">Thời gian ước tính</p>
            <p className="text-xl font-bold text-[#172B3A] font-mono mt-0.5">
              {preview.estimatedDays} ngày
            </p>
          </div>
          <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
            <p className="text-[11px] font-medium text-[#64748B]">Dự kiến kết thúc</p>
            <p className="text-xs font-bold text-[#172B3A] font-mono mt-1.5">
              {preview.estimatedEndLocal}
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
              onClick={() => onUpdateCampaign({ mode: 'run_now' })}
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
                  Gửi tuần tự ngay sau khi xác nhận, nghỉ giữa các lượt theo số giây thiết lập bên dưới.
                </p>
              </div>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={campaign.mode === 'scheduled'}
              onClick={() => onUpdateCampaign({ mode: 'scheduled' })}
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
                  Tự động rải lượt gửi theo ngày bắt đầu và khung giờ cố định trên Google Cloud (UTC+7).
                </p>
              </div>
            </button>
          </div>
        </div>

        {/* Timing Settings Panel */}
        <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-4 space-y-4">
          {campaign.mode === 'scheduled' && (
            <div className="space-y-3 pb-4 border-b border-slate-200">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#172B3A]">
                <CalendarClock className="h-3.5 w-3.5 text-[#0F766E]" />
                <span>Thiết lập thời gian chạy theo lịch (giờ Việt Nam UTC+7)</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="block space-y-1.5 min-w-0">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#475569]">
                    <CalendarClock className="h-3.5 w-3.5 text-[#64748B]" />
                    Bắt đầu (UTC+7)
                  </span>
                  <input
                    type="datetime-local"
                    value={campaign.startTimeLocal}
                    onChange={(e) => onUpdateCampaign({ startTimeLocal: e.target.value })}
                    className="w-full min-w-0 min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-[#172B3A] focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/10 outline-none"
                  />
                </label>

                <div className="space-y-1.5 min-w-0">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#475569]">
                    <Clock className="h-3.5 w-3.5 text-[#64748B]" />
                    Khung giờ gửi mỗi ngày
                  </span>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 min-w-0">
                    <input
                      type="time"
                      aria-label="Giờ bắt đầu trong ngày"
                      value={campaign.windowStart}
                      onChange={(e) => onUpdateCampaign({ windowStart: e.target.value })}
                      className="w-full min-w-0 min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-[#172B3A] focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/10 outline-none"
                    />
                    <span className="text-xs font-medium text-[#64748B] px-1">đến</span>
                    <input
                      type="time"
                      aria-label="Giờ kết thúc trong ngày"
                      value={campaign.windowEnd}
                      onChange={(e) => onUpdateCampaign({ windowEnd: e.target.value })}
                      className="w-full min-w-0 min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-[#172B3A] focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/10 outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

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
                  onUpdateCampaign({ cooldownSeconds: Math.max(5, Number(e.target.value || 15)) })
                }
                className="w-full min-w-0 min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-mono font-semibold text-[#172B3A] focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/10 outline-none"
              />
              <span className="block text-[11px] text-[#64748B]">
                Khoảng nghỉ an toàn từ 5 đến 600 giây giữa mỗi lượt gửi.
              </span>
            </label>

            <label className="block space-y-1.5 min-w-0">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#475569]">
                <AlertCircle className="h-3.5 w-3.5 text-[#64748B]" />
                Cảnh báo nếu vượt (ngày)
              </span>
              <input
                type="number"
                min={1}
                max={365}
                value={campaign.maxDurationDays}
                onChange={(e) =>
                  onUpdateCampaign({ maxDurationDays: Math.max(1, Number(e.target.value || 30)) })
                }
                className="w-full min-w-0 min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-mono font-semibold text-[#172B3A] focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/10 outline-none"
              />
              <span className="block text-[11px] text-[#64748B]">
                Hiển thị nhắc nhở nếu tổng thời gian dự kiến vượt quá ngưỡng này.
              </span>
            </label>
          </div>
        </div>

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

      {/* Per-form Counts & Gaps */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3 bg-[#F8FAFC] border-b border-slate-200">
          <h4 className="text-xs font-bold text-[#172B3A]">
            Cấu hình riêng cho từng biểu mẫu
          </h4>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left min-w-[600px]">
            <thead className="bg-slate-50 border-b border-slate-200 text-[#64748B]">
              <tr>
                <th className="px-4 py-3 font-semibold">#</th>
                <th className="px-4 py-3 font-semibold">Biểu mẫu</th>
                <th className="px-4 py-3 font-semibold w-36">Số lần gửi</th>
                <th className="px-4 py-3 font-semibold w-44">Cách nhau tối thiểu (ngày)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {selectedMetas.map((meta, idx) => {
                const plan = planMap.get(meta.formId);
                return (
                  <tr key={meta.formId}>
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
                          onUpdateFormPlan(meta.formId, {
                            targetCount: Math.max(0, Math.min(200, Math.floor(Number(e.target.value || 0)))),
                          })
                        }
                        className="w-28 px-3 py-1.5 rounded-lg border border-slate-200 font-mono text-xs text-[#172B3A] focus:border-[#0F766E] outline-none"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <div className="space-y-1">
                        <input
                          type="number"
                          min={0}
                          max={90}
                          disabled={campaign.mode === 'run_now'}
                          value={plan?.minGapDays ?? 0}
                          onChange={(e) =>
                            onUpdateFormPlan(meta.formId, {
                              minGapDays: Math.max(0, Math.min(90, Math.floor(Number(e.target.value || 0)))),
                            })
                          }
                          className="w-28 px-3 py-1.5 rounded-lg border border-slate-200 font-mono text-xs text-[#172B3A] focus:border-[#0F766E] outline-none disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed"
                        />
                        {campaign.mode === 'run_now' && (
                          <p className="text-[10px] text-[#64748B] leading-tight">
                            Chỉ áp dụng khi chạy theo lịch
                          </p>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Interleaved Timeline Preview */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3 bg-[#F8FAFC] border-b border-slate-200 flex items-center justify-between">
          <h4 className="text-xs font-bold text-[#172B3A] flex items-center gap-1.5">
            <Play className="h-3.5 w-3.5 text-[#0F766E]" />
            Xem trước lịch gửi xen kẽ ({preview.items.length} lượt)
          </h4>
          {preview.items.length > 25 && (
            <span className="text-[11px] text-[#64748B]">Hiển thị 25 lượt đầu tiên</span>
          )}
        </div>
        {preview.items.length === 0 ? (
          <div className="p-6 text-center text-xs text-[#64748B]">
            Chưa có lượt gửi nào trong lịch.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[340px]">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-[#64748B] sticky top-0">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Thứ tự</th>
                  <th className="px-4 py-2.5 font-semibold">Ngày (UTC+7)</th>
                  <th className="px-4 py-2.5 font-semibold">Giờ</th>
                  <th className="px-4 py-2.5 font-semibold">Biểu mẫu</th>
                  <th className="px-4 py-2.5 font-semibold">Lần #</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {preview.items.slice(0, 25).map((item) => (
                  <tr key={item.submissionKey}>
                    <td className="px-4 py-2 font-mono text-[#64748B]">#{item.globalIndex + 1}</td>
                    <td className="px-4 py-2 font-mono font-medium text-[#172B3A]">{item.plannedDateLocal}</td>
                    <td className="px-4 py-2 font-mono text-[#0F766E]">{item.plannedTimeLocal}</td>
                    <td className="px-4 py-2 text-[#172B3A]">{item.formTitle}</td>
                    <td className="px-4 py-2 font-mono text-[#64748B]">Lần {item.formSubmissionIndex}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
