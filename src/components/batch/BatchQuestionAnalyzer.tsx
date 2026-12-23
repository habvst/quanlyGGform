/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  AlertTriangle,
  Award,
  Check,
  ChevronDown,
  ChevronUp,
  Layers,
  Loader2,
  Merge,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  BatchFormMetadata,
  BatchNearMatchSuggestion,
  BatchSharedField,
} from '../../lib/batchAutomationTypes';

interface BatchQuestionAnalyzerProps {
  selectedMetas: BatchFormMetadata[];
  sharedFields: BatchSharedField[];
  nearMatchSuggestions: BatchNearMatchSuggestion[];
  isScanning: boolean;
  scanProgress: { current: number; total: number; currentTitle: string };
  onRescanAll: () => void;
  onAcceptNearMatch: (suggestionId: string) => void;
  onDismissNearMatch: (suggestionId: string) => void;
}

const TYPE_LABEL_MAP: Record<string, string> = {
  TEXT: 'Văn bản ngắn',
  PARAGRAPH_TEXT: 'Đoạn văn',
  MULTIPLE_CHOICE: 'Trắc nghiệm (1 đáp án)',
  CHECKBOX: 'Hộp kiểm (nhiều đáp án)',
  DROP_DOWN: 'Danh sách thả xuống',
  SCALE: 'Thang điểm',
  DATE: 'Ngày',
  TIME: 'Giờ',
  DATETIME: 'Ngày & giờ',
  FILE_UPLOAD: 'Tải tệp lên (Không hỗ trợ)',
  GRID: 'Lưới trắc nghiệm (Chưa hỗ trợ)',
  CHECKBOX_GRID: 'Lưới hộp kiểm (Chưa hỗ trợ)',
  UNSUPPORTED: 'Chưa hỗ trợ',
};

export const BatchQuestionAnalyzer: React.FC<BatchQuestionAnalyzerProps> = ({
  selectedMetas,
  sharedFields,
  nearMatchSuggestions,
  isScanning,
  scanProgress,
  onRescanAll,
  onAcceptNearMatch,
  onDismissNearMatch,
}) => {
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<'groupA' | 'groupB' | 'unsupported'>('groupA');

  const gradedQuestions = selectedMetas.flatMap((m) =>
    m.questions
      .filter((q) => q.isGraded)
      .map((q) => ({ ...q, formTitle: m.title }))
  );

  const unsupportedQuestions = selectedMetas.flatMap((m) =>
    m.questions
      .filter((q) => !q.canAutoSubmit)
      .map((q) => ({ ...q, formTitle: m.title }))
  );

  const pendingSuggestions = nearMatchSuggestions.filter((s) => s.status === 'pending');

  if (isScanning) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
        <Loader2 className="h-9 w-9 text-[#0F766E] animate-spin mx-auto" />
        <h3 className="font-display font-bold text-base text-[#172B3A]">
          Đang phân tích cấu trúc Google Form ({scanProgress.current}/{scanProgress.total})
        </h3>
        <p className="text-xs text-[#64748B] truncate max-w-md mx-auto">
          {scanProgress.currentTitle || 'Đang đọc câu hỏi và cấu hình chấm điểm Quiz...'}
        </p>
        <div className="w-full max-w-sm h-2 bg-slate-100 rounded-full mx-auto overflow-hidden">
          <div
            className="h-full bg-[#0F766E] transition-all duration-300"
            style={{
              width: `${scanProgress.total ? Math.round((scanProgress.current / scanProgress.total) * 100) : 0}%`,
            }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 text-left">
      {/* Summary Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-display font-bold text-base text-[#172B3A]">
              Bước 2: Phân tích &amp; phân loại câu hỏi
            </h3>
            <p className="text-xs text-[#64748B] mt-0.5">
              Phân tách tuyệt đối giữa <strong>Nhóm A (Không tính điểm)</strong> và <strong>Nhóm B (Có tính điểm Quiz)</strong> theo cấu hình thực tế của Google Forms API.
            </p>
          </div>
          <button
            type="button"
            onClick={onRescanAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-[#172B3A] transition-colors cursor-pointer shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Quét lại tất cả Form
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
            <p className="text-[11px] font-medium text-[#64748B]">Biểu mẫu đã quét</p>
            <p className="text-xl font-bold text-[#172B3A] font-mono mt-0.5">{selectedMetas.length}</p>
          </div>
          <div className="rounded-xl bg-[#F0FDFA] border border-[#CCFBF1] p-3">
            <p className="text-[11px] font-medium text-[#0F766E]">Nhóm A (Dùng chung)</p>
            <p className="text-xl font-bold text-[#0F766E] font-mono mt-0.5">{sharedFields.length}</p>
          </div>
          <div className="rounded-xl bg-indigo-50 border border-indigo-200 p-3">
            <p className="text-[11px] font-medium text-indigo-700">Nhóm B (Tính điểm)</p>
            <p className="text-xl font-bold text-indigo-700 font-mono mt-0.5">{gradedQuestions.length}</p>
          </div>
          <div className={`rounded-xl border p-3 ${unsupportedQuestions.length > 0 ? 'bg-amber-50 border-amber-200' : 'bg-[#F8FAFC] border-slate-200'}`}>
            <p className={`text-[11px] font-medium ${unsupportedQuestions.length > 0 ? 'text-amber-700' : 'text-[#64748B]'}`}>
              Mục không hỗ trợ
            </p>
            <p className={`text-xl font-bold font-mono mt-0.5 ${unsupportedQuestions.length > 0 ? 'text-amber-700' : 'text-[#172B3A]'}`}>
              {unsupportedQuestions.length}
            </p>
          </div>
        </div>
      </div>

      {/* Near-Match Confirmation Suggestions */}
      {pendingSuggestions.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-start gap-2.5">
            <Merge className="h-4.5 w-4.5 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <h4 className="text-sm font-bold text-amber-900">
                Gợi ý gộp trường gần giống ({pendingSuggestions.length})
              </h4>
              <p className="text-xs text-amber-800 mt-0.5">
                Hệ thống <strong>không tự động gộp</strong> các câu hỏi hơi khác nhau. Hãy xem xét và nhấn "Xác nhận gộp" chỉ khi hai câu có cùng ý nghĩa.
              </p>
            </div>
          </div>

          <div className="space-y-2">
            {pendingSuggestions.map((s) => (
              <div
                key={s.id}
                className="bg-white rounded-xl border border-amber-200 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="text-xs space-y-0.5 min-w-0">
                  <p className="text-[#172B3A]">
                    <strong>&ldquo;{s.sourceTitle}&rdquo;</strong> &harr;{' '}
                    <strong>&ldquo;{s.targetTitle}&rdquo;</strong>
                  </p>
                  <p className="text-[11px] text-[#64748B]">
                    Độ tương đồng: {Math.round(s.similarity * 100)}% &bull; Từ khóa chung: {s.sharedTokens.join(', ')}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onAcceptNearMatch(s.id)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs font-semibold cursor-pointer"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Xác nhận gộp
                  </button>
                  <button
                    type="button"
                    onClick={() => onDismissNearMatch(s.id)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-[#64748B] text-xs font-semibold cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                    Giữ riêng
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Group Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveView('groupA')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
            activeView === 'groupA'
              ? 'bg-[#0F766E] text-white'
              : 'bg-white border border-slate-200 text-[#172B3A] hover:bg-slate-50'
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          Nhóm A – Không tính điểm ({sharedFields.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveView('groupB')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
            activeView === 'groupB'
              ? 'bg-indigo-600 text-white'
              : 'bg-white border border-slate-200 text-[#172B3A] hover:bg-slate-50'
          }`}
        >
          <Award className="h-3.5 w-3.5" />
          Nhóm B – Có tính điểm ({gradedQuestions.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveView('unsupported')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
            activeView === 'unsupported'
              ? 'bg-amber-600 text-white'
              : 'bg-white border border-slate-200 text-[#172B3A] hover:bg-slate-50'
          }`}
        >
          <ShieldAlert className="h-3.5 w-3.5" />
          Không hỗ trợ ({unsupportedQuestions.length})
        </button>
      </div>

      {/* Nhóm A Viewer */}
      {activeView === 'groupA' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          {sharedFields.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#64748B]">
              Không có câu hỏi không tính điểm nào trong các biểu mẫu đã chọn.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {sharedFields.map((field) => {
                const isExpanded = expandedKey === field.fieldKey;
                return (
                  <div key={field.fieldKey}>
                    <button
                      type="button"
                      onClick={() => setExpandedKey(isExpanded ? null : field.fieldKey)}
                      className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 text-left cursor-pointer"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-sm text-[#172B3A]">
                            {field.displayTitle}
                          </span>
                          {field.requiredAny && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-red-50 text-red-600 border border-red-200">
                              Bắt buộc
                            </span>
                          )}
                          {field.isManuallyMerged && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                              Đã gộp thủ công
                            </span>
                          )}
                          {field.hasTypeMismatch && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                              <AlertTriangle className="h-3 w-3" />
                              Khác kiểu câu hỏi
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#64748B]">
                          Kiểu: <strong className="text-[#172B3A]">{TYPE_LABEL_MAP[field.representativeType] || field.representativeType}</strong> &bull; Sử dụng ở <strong className="text-[#0F766E]">{field.formsCount} Form</strong> ({field.members.length} câu hỏi thành viên)
                        </p>
                      </div>
                      {isExpanded ? (
                        <ChevronUp className="h-4 w-4 text-slate-400 shrink-0" />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
                      )}
                    </button>

                    {isExpanded && (
                      <div className="px-4 pb-4 pt-1 bg-[#F8FAFC] border-t border-slate-100">
                        <p className="text-[11px] font-semibold text-[#64748B] mb-2">
                          Chi tiết các câu hỏi trong nhóm:
                        </p>
                        <div className="space-y-1.5">
                          {field.members.map((m, idx) => (
                            <div
                              key={`${m.formId}-${m.questionId}-${idx}`}
                              className="bg-white rounded-lg border border-slate-200 px-3 py-2 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-1"
                            >
                              <div>
                                <span className="font-semibold text-[#172B3A]">{m.originalTitle}</span>
                                <span className="text-[#64748B]"> &mdash; {m.formTitle}</span>
                              </div>
                              <span className="text-[11px] font-mono text-[#64748B] shrink-0">
                                {TYPE_LABEL_MAP[m.type] || m.type}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Nhóm B Viewer */}
      {activeView === 'groupB' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          {gradedQuestions.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#64748B]">
              Không có câu hỏi tính điểm Quiz nào trong các biểu mẫu đã chọn.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#F8FAFC] border-b border-slate-200 text-[#64748B]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Biểu mẫu</th>
                    <th className="px-4 py-3 font-semibold">Câu hỏi tính điểm</th>
                    <th className="px-4 py-3 font-semibold">Loại</th>
                    <th className="px-4 py-3 font-semibold">Điểm</th>
                    <th className="px-4 py-3 font-semibold">Chấm điểm</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {gradedQuestions.map((q, idx) => (
                    <tr key={`${q.formId}-${q.questionId}-${idx}`}>
                      <td className="px-4 py-3 font-medium text-[#172B3A]">{q.formTitle}</td>
                      <td className="px-4 py-3 text-[#172B3A]">{q.title}</td>
                      <td className="px-4 py-3 text-[#64748B]">{TYPE_LABEL_MAP[q.type] || q.type}</td>
                      <td className="px-4 py-3 font-mono font-bold text-indigo-700">{q.maxPoints}</td>
                      <td className="px-4 py-3">
                        {q.isManualGraded ? (
                          <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 font-semibold text-[11px]">
                            Chấm thủ công / thiếu đáp án
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold text-[11px]">
                            Tự động ({q.correctAnswers.length} đáp án đúng)
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Unsupported Items Viewer */}
      {activeView === 'unsupported' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          {unsupportedQuestions.length === 0 ? (
            <div className="p-8 text-center text-sm text-emerald-700">
              Tất cả câu hỏi trong các biểu mẫu đã chọn đều được hỗ trợ tự động gửi qua FormApp.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {unsupportedQuestions.map((q, idx) => (
                <div key={`${q.formId}-${q.questionId}-${idx}`} className="p-4 flex items-start gap-3">
                  <AlertTriangle className="h-4.5 w-4.5 text-amber-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5 text-xs">
                    <p className="font-semibold text-[#172B3A]">
                      {q.title} {q.required && <span className="text-red-600">(Bắt buộc — sẽ chặn chạy)</span>}
                    </p>
                    <p className="text-[#64748B]">Biểu mẫu: {q.formTitle} &bull; Loại: {TYPE_LABEL_MAP[q.type] || q.type}</p>
                    <p className="text-amber-700">{q.unsupportedReason}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
