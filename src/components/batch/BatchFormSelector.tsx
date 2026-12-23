/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  Search,
  CheckSquare,
  Square,
  ArrowUp,
  ArrowDown,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Award,
  FileText,
  RefreshCw,
} from 'lucide-react';
import { GoogleFormInfo } from '../../types';
import { BatchFormMetadata } from '../../lib/batchAutomationTypes';

interface BatchFormSelectorProps {
  availableForms: GoogleFormInfo[];
  scannedMetaMap: Record<string, BatchFormMetadata>;
  selectedFormIds: string[];
  isScanningMeta: boolean;
  onToggleForm: (formId: string) => void;
  onSelectAll: (ids: string[]) => void;
  onDeselectAll: () => void;
  onMoveForm: (formId: string, direction: 'up' | 'down') => void;
  onRescanSelected: () => void;
}

export const BatchFormSelector: React.FC<BatchFormSelectorProps> = ({
  availableForms,
  scannedMetaMap,
  selectedFormIds,
  isScanningMeta,
  onToggleForm,
  onSelectAll,
  onDeselectAll,
  onMoveForm,
  onRescanSelected,
}) => {
  const [searchTerm, setSearchTerm] = useState('');

  const filteredForms = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return availableForms;
    return availableForms.filter(
      (f) => f.title.toLowerCase().includes(q) || f.id.toLowerCase().includes(q)
    );
  }, [availableForms, searchTerm]);

  const allFilteredIds = filteredForms.map((f) => f.id);
  const allFilteredSelected =
    allFilteredIds.length > 0 && allFilteredIds.every((id) => selectedFormIds.includes(id));

  const selectedFormsOrdered = selectedFormIds
    .map((id) => availableForms.find((f) => f.id === id))
    .filter((f): f is GoogleFormInfo => Boolean(f));

  const blockedCount = selectedFormIds.filter((id) => {
    const meta = scannedMetaMap[id];
    const form = availableForms.find((f) => f.id === id);
    if (meta && !meta.canProceed) return true;
    if (form && !form.isAcceptingResponses) return true;
    return false;
  }).length;

  return (
    <div className="space-y-5 text-left">
      {/* Toolbar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-display font-bold text-base text-[#172B3A]">
              Bước 1: Chọn nhiều Google Form
            </h3>
            <p className="text-xs text-[#64748B] mt-0.5">
              Chọn các biểu mẫu trong thư mục Drive đã kết nối và sắp xếp thứ tự chạy liên tiếp.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F0FDFA] border border-[#CCFBF1] text-[#0F766E] text-xs font-semibold">
              Đã chọn: {selectedFormIds.length} / {availableForms.length} Form
            </span>
            {selectedFormIds.length > 0 && (
              <button
                type="button"
                onClick={onRescanSelected}
                disabled={isScanningMeta}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-[#172B3A] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                {isScanningMeta ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                Quét cấu trúc đã chọn
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Tìm theo tên biểu mẫu hoặc Form ID..."
              className="w-full min-h-[42px] pl-10 pr-4 py-2 text-sm border border-slate-200 rounded-xl focus:border-[#0F766E] outline-none text-[#172B3A]"
            />
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                onSelectAll(
                  allFilteredSelected
                    ? selectedFormIds.filter((id) => !allFilteredIds.includes(id))
                    : Array.from(new Set([...selectedFormIds, ...allFilteredIds]))
                )
              }
              className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 hover:border-[#0F766E] hover:bg-[#F0FDFA] text-xs font-semibold text-[#172B3A] transition-colors cursor-pointer"
            >
              {allFilteredSelected ? 'Bỏ chọn đang lọc' : 'Chọn tất cả'}
            </button>
            <button
              type="button"
              onClick={onDeselectAll}
              disabled={selectedFormIds.length === 0}
              className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-[#64748B] disabled:opacity-40 transition-colors cursor-pointer"
            >
              Bỏ chọn hết
            </button>
          </div>
        </div>

        {blockedCount > 0 && (
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
            <span>
              Có <strong>{blockedCount}</strong> biểu mẫu đã chọn đang ngừng nhận phản hồi hoặc bị chặn quyền/cấu trúc. Hãy bỏ chọn hoặc kiểm tra lại trước khi sang bước tiếp theo.
            </span>
          </div>
        )}
      </div>

      {/* Form List + Selected Order Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-4 py-3 bg-[#F8FAFC] border-b border-slate-200 flex items-center justify-between">
            <span className="text-xs font-bold text-[#172B3A]">
              Danh sách Google Form ({filteredForms.length})
            </span>
            <span className="text-[11px] text-[#64748B]">
              Nhấn dòng để chọn / bỏ chọn
            </span>
          </div>

          {filteredForms.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#64748B]">
              <FileText className="h-8 w-8 mx-auto text-slate-300 mb-2" />
              Không tìm thấy biểu mẫu phù hợp trong thư mục đã kết nối.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto">
              {filteredForms.map((form) => {
                const isSelected = selectedFormIds.includes(form.id);
                const meta = scannedMetaMap[form.id];
                const isAccepting = meta ? meta.isAcceptingResponses : form.isAcceptingResponses;
                const isBlocked = meta ? !meta.canProceed : !form.isAcceptingResponses;

                return (
                  <button
                    key={form.id}
                    type="button"
                    onClick={() => onToggleForm(form.id)}
                    className={`w-full text-left px-4 py-3.5 flex items-start gap-3 transition-colors cursor-pointer ${
                      isSelected ? 'bg-[#F0FDFA]/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="pt-0.5 shrink-0">
                      {isSelected ? (
                        <CheckSquare className="h-5 w-5 text-[#0F766E]" />
                      ) : (
                        <Square className="h-5 w-5 text-slate-300" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-[#172B3A] leading-snug">
                          {form.title}
                        </span>
                        {isAccepting ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="h-3 w-3" />
                            Đang nhận
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-red-50 text-red-700 border border-red-200">
                            <AlertCircle className="h-3 w-3" />
                            Ngừng nhận
                          </span>
                        )}
                        {meta?.isQuiz && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                            <Award className="h-3 w-3" />
                            Quiz ({meta.maxScore}đ)
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#64748B]">
                        <span className="font-mono truncate max-w-[220px]">ID: {form.id}</span>
                        {meta ? (
                          <>
                            <span>
                              Câu hỏi: <strong className="text-[#172B3A]">{meta.totalQuestions}</strong>
                            </span>
                            <span>
                              Tính điểm: <strong className="text-[#172B3A]">{meta.gradedQuestionsCount}</strong>
                            </span>
                            {meta.isQuiz && (
                              <span>
                                Tổng điểm tối đa: <strong className="text-[#0F766E]">{meta.maxScore}</strong>
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="italic">Sẽ quét chi tiết câu hỏi ở Bước 2</span>
                        )}
                      </div>

                      {isBlocked && (
                        <p className="text-[11px] text-amber-700 font-medium">
                          {meta?.blockReason || (!form.isAcceptingResponses ? 'Cần mở nhận phản hồi trước khi tự động gửi.' : '')}
                        </p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Execution Sequence Panel */}
        <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 overflow-hidden flex flex-col">
          <div className="px-4 py-3 bg-[#F8FAFC] border-b border-slate-200">
            <h4 className="text-xs font-bold text-[#172B3A]">
              Thứ tự chạy biểu mẫu ({selectedFormsOrdered.length})
            </h4>
            <p className="text-[11px] text-[#64748B] mt-0.5">
              Dùng mũi tên lên/xuống để thay đổi thứ tự ưu tiên.
            </p>
          </div>
          {selectedFormsOrdered.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#64748B] flex-1 flex items-center justify-center">
              Chưa chọn biểu mẫu nào.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto">
              {selectedFormsOrdered.map((form, idx) => (
                <div key={form.id} className="px-3.5 py-2.5 flex items-center gap-2.5">
                  <span className="w-6 h-6 rounded-lg bg-[#0F766E] text-white text-[11px] font-bold flex items-center justify-center shrink-0 font-mono">
                    {idx + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-[#172B3A] truncate">{form.title}</p>
                    <p className="text-[10px] font-mono text-[#64748B] truncate">{form.id}</p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onMoveForm(form.id, 'up')}
                      disabled={idx === 0}
                      className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                      aria-label="Lên trên"
                    >
                      <ArrowUp className="h-3.5 w-3.5 text-[#172B3A]" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onMoveForm(form.id, 'down')}
                      disabled={idx === selectedFormsOrdered.length - 1}
                      className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                      aria-label="Xuống dưới"
                    >
                      <ArrowDown className="h-3.5 w-3.5 text-[#172B3A]" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
