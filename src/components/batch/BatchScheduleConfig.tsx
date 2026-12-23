/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo } from 'react';
import { AlertCircle, CalendarClock, Clock, Play, Timer } from 'lucide-react';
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

        {/* Mode + Schedule Controls */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3 pt-1">
          <label className="space-y-1">
            <span className="text-[11px] font-semibold text-[#64748B]">Chế độ thực thi</span>
            <select
              value={campaign.mode}
              onChange={(e) =>
                onUpdateCampaign({ mode: e.target.value as BatchCampaignConfig['mode'] })
              }
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-[#172B3A] bg-white focus:border-[#0F766E] outline-none"
            >
              <option value="scheduled">Chạy theo lịch (Apps Script)</option>
              <option value="run_now">Chạy ngay liên tiếp</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#64748B]">
              <CalendarClock className="h-3 w-3" /> Bắt đầu (UTC+7)
            </span>
            <input
              type="datetime-local"
              value={campaign.startTimeLocal}
              onChange={(e) => onUpdateCampaign({ startTimeLocal: e.target.value })}
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 text-xs text-[#172B3A] focus:border-[#0F766E] outline-none"
            />
          </label>

          <label className="space-y-1">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#64748B]">
              <Clock className="h-3 w-3" /> Khung giờ gửi
            </span>
            <div className="flex items-center gap-1.5">
              <input
                type="time"
                value={campaign.windowStart}
                onChange={(e) => onUpdateCampaign({ windowStart: e.target.value })}
                className="w-full min-h-[40px] px-2 py-2 rounded-xl border border-slate-200 text-xs text-[#172B3A]"
              />
              <span className="text-slate-400">-</span>
              <input
                type="time"
                value={campaign.windowEnd}
                onChange={(e) => onUpdateCampaign({ windowEnd: e.target.value })}
                className="w-full min-h-[40px] px-2 py-2 rounded-xl border border-slate-200 text-xs text-[#172B3A]"
              />
            </div>
          </label>

          <label className="space-y-1">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#64748B]">
              <Timer className="h-3 w-3" /> Nghỉ giữa 2 lượt (giây)
            </span>
            <input
              type="number"
              min={5}
              max={600}
              value={campaign.cooldownSeconds}
              onChange={(e) =>
                onUpdateCampaign({ cooldownSeconds: Math.max(5, Number(e.target.value || 15)) })
              }
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono text-[#172B3A]"
            />
          </label>

          <label className="space-y-1">
            <span className="text-[11px] font-semibold text-[#64748B]">Cảnh báo nếu vượt (ngày)</span>
            <input
              type="number"
              min={1}
              max={365}
              value={campaign.maxDurationDays}
              onChange={(e) =>
                onUpdateCampaign({ maxDurationDays: Math.max(1, Number(e.target.value || 30)) })
              }
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono text-[#172B3A]"
            />
          </label>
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
                      <input
                        type="number"
                        min={0}
                        max={90}
                        value={plan?.minGapDays ?? 0}
                        onChange={(e) =>
                          onUpdateFormPlan(meta.formId, {
                            minGapDays: Math.max(0, Math.min(90, Math.floor(Number(e.target.value || 0)))),
                          })
                        }
                        className="w-28 px-3 py-1.5 rounded-lg border border-slate-200 font-mono text-xs text-[#172B3A] focus:border-[#0F766E] outline-none"
                      />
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
