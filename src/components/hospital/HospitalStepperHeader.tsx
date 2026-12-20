/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Check, ChevronRight, Database, Filter, FileBarChart2 } from 'lucide-react';

export type WorkflowStep = 1 | 2 | 3;

interface HospitalStepperHeaderProps {
  activeStep: WorkflowStep;
  step1Completed: boolean;
  step2Completed: boolean;
  canEnterStep2: boolean;
  canEnterStep3: boolean;
  step1CountLabel?: string;
  step2CountLabel?: string;
  step3StatusLabel?: string;
  onSelectStep: (step: WorkflowStep) => void;
}

export const HospitalStepperHeader: React.FC<HospitalStepperHeaderProps> = ({
  activeStep,
  step1Completed,
  step2Completed,
  canEnterStep2,
  canEnterStep3,
  step1CountLabel,
  step2CountLabel,
  step3StatusLabel,
  onSelectStep,
}) => {
  const steps: Array<{
    step: WorkflowStep;
    title: string;
    subtitle: string;
    icon: React.ReactNode;
    completed: boolean;
    unlocked: boolean;
    badge?: string;
  }> = [
    {
      step: 1,
      title: 'Bước 1 – Thu thập dữ liệu',
      subtitle: 'Chọn thời gian & quét toàn bộ biểu mẫu',
      icon: <Database className="h-4 w-4 shrink-0" />,
      completed: step1Completed,
      unlocked: true,
      badge: step1CountLabel,
    },
    {
      step: 2,
      title: 'Bước 2 – Lọc phản hồi',
      subtitle: 'Tìm kiếm & chọn danh sách cần phân tích',
      icon: <Filter className="h-4 w-4 shrink-0" />,
      completed: step2Completed,
      unlocked: canEnterStep2,
      badge: step2CountLabel,
    },
    {
      step: 3,
      title: 'Bước 3 – Tạo báo cáo',
      subtitle: 'Tùy chọn báo cáo, phân tích AI & xuất tệp',
      icon: <FileBarChart2 className="h-4 w-4 shrink-0" />,
      completed: false,
      unlocked: canEnterStep3,
      badge: step3StatusLabel,
    },
  ];

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-3 sm:p-4 shadow-[var(--shadow-card)]">
      <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-1">
        {steps.map((item, idx) => {
          const isActive = activeStep === item.step;
          const isDone = item.completed && !isActive;
          const isPending = !isActive && !isDone;

          const statusText = isActive
            ? 'Đang thực hiện'
            : isDone
            ? 'Đã hoàn thành'
            : item.unlocked
            ? 'Sẵn sàng'
            : 'Chưa thực hiện';

          return (
            <React.Fragment key={item.step}>
              <button
                type="button"
                disabled={!item.unlocked}
                onClick={() => item.unlocked && onSelectStep(item.step)}
                className={`flex-1 min-w-0 text-left rounded-xl p-3 border transition-all flex items-center gap-3 ${
                  isActive
                    ? 'bg-[#F0FDFA] border-[#0F766E] ring-1 ring-[#0F766E]/30 cursor-pointer'
                    : isDone
                    ? 'bg-emerald-50/60 border-emerald-200 hover:border-emerald-400 cursor-pointer'
                    : item.unlocked
                    ? 'bg-slate-50 border-slate-200 hover:border-slate-300 cursor-pointer'
                    : 'bg-slate-50/60 border-slate-200/70 opacity-65 cursor-not-allowed'
                }`}
              >
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 font-bold text-xs ${
                    isActive
                      ? 'bg-[#0F766E] text-white'
                      : isDone
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {isDone ? <Check className="h-4.5 w-4.5" /> : item.icon}
                </div>

                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`text-xs font-bold leading-tight ${
                        isActive
                          ? 'text-[#0F766E]'
                          : isDone
                          ? 'text-emerald-800'
                          : 'text-[#172B3A]'
                      }`}
                    >
                      {item.title}
                    </span>
                    <span
                      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md ${
                        isActive
                          ? 'bg-[#0F766E] text-white'
                          : isDone
                          ? 'bg-emerald-100 text-emerald-800'
                          : isPending && item.unlocked
                          ? 'bg-slate-200 text-slate-700'
                          : 'bg-slate-200/70 text-slate-500'
                      }`}
                    >
                      {statusText}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#64748B] truncate">{item.subtitle}</p>
                  {item.badge && (
                    <p
                      className={`text-[10px] font-mono font-semibold ${
                        isActive ? 'text-[#0F766E]' : isDone ? 'text-emerald-700' : 'text-slate-500'
                      }`}
                    >
                      {item.badge}
                    </p>
                  )}
                </div>
              </button>

              {idx < steps.length - 1 && (
                <ChevronRight className="hidden md:block h-4 w-4 text-slate-300 shrink-0" />
              )}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};

export default HospitalStepperHeader;
