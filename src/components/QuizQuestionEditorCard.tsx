/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  EyeOff,
  Flag,
  HelpCircle,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  ParsedQuizQuestion,
  QuizQuestionType,
} from '../lib/quizTypes';

const LABELS = 'ABCDEFGHIJKL'.split('');

interface QuizQuestionEditorCardProps {
  question: ParsedQuizQuestion;
  displayIndex: number;
  isFirstInList: boolean;
  isLastInList: boolean;
  computedPoints: number;
  isQuizMode: boolean;
  onUpdate: (id: string, patch: Partial<ParsedQuizQuestion>) => void;
  onMove: (id: string, direction: 'up' | 'down') => void;
  onDelete: (id: string) => void;
  onApplyAiSuggestion?: (id: string) => void;
}

const QUESTION_TYPE_OPTIONS: Array<{ value: QuizQuestionType; label: string }> = [
  { value: 'MULTIPLE_CHOICE', label: 'Trắc nghiệm (1 đáp án)' },
  { value: 'CHECKBOX', label: 'Hộp kiểm (nhiều đáp án)' },
  { value: 'DROP_DOWN', label: 'Danh sách thả xuống' },
  { value: 'TEXT', label: 'Trả lời ngắn' },
  { value: 'PARAGRAPH', label: 'Đoạn văn / tự luận' },
];

export const QuizQuestionEditorCard: React.FC<QuizQuestionEditorCardProps> = ({
  question,
  displayIndex,
  isFirstInList,
  isLastInList,
  computedPoints,
  isQuizMode,
  onUpdate,
  onMove,
  onDelete,
  onApplyAiSuggestion,
}) => {
  const [showRaw, setShowRaw] = useState(false);

  const isChoice =
    question.type === 'MULTIPLE_CHOICE' ||
    question.type === 'CHECKBOX' ||
    question.type === 'DROP_DOWN';

  const hasError = question.warnings.some((w) => w.severity === 'error');
  const hasWarning = question.warnings.some((w) => w.severity === 'warning');

  const statusMeta =
    question.answerStatus === 'verified'
      ? {
          label: 'Đã xác định',
          cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
          icon: <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />,
        }
      : question.answerStatus === 'needs_review'
      ? {
          label: 'Cần kiểm tra',
          cls: 'bg-amber-50 text-amber-800 border-amber-200',
          icon: <AlertTriangle className="h-3.5 w-3.5 shrink-0" />,
        }
      : {
          label: 'Chưa có đáp án',
          cls: 'bg-slate-100 text-slate-700 border-slate-300',
          icon: <HelpCircle className="h-3.5 w-3.5 shrink-0" />,
        };

  const handleOptionTextChange = (optIdx: number, value: string) => {
    const nextOptions = question.options.map((opt, idx) =>
      idx === optIdx ? { ...opt, text: value } : opt
    );
    const nextCorrectTexts = question.correctAnswerIndices
      .map((i) => nextOptions[i]?.text)
      .filter((t): t is string => Boolean(t));
    onUpdate(question.id, {
      options: nextOptions,
      correctAnswers: nextCorrectTexts,
      correctAnswer: nextCorrectTexts[0] || '',
    });
  };

  const handleAddOption = () => {
    const nextLabel = LABELS[question.options.length] || String(question.options.length + 1);
    onUpdate(question.id, {
      options: [
        ...question.options,
        {
          id: `opt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          label: nextLabel,
          text: '',
          confidence: 100,
        },
      ],
    });
  };

  const handleRemoveOption = (optIdx: number) => {
    const nextOptions = question.options
      .filter((_, idx) => idx !== optIdx)
      .map((opt, idx) => ({ ...opt, label: LABELS[idx] || String(idx + 1) }));

    const nextCorrectIndices = question.correctAnswerIndices
      .filter((i) => i !== optIdx)
      .map((i) => (i > optIdx ? i - 1 : i));

    const nextCorrectTexts = nextCorrectIndices
      .map((i) => nextOptions[i]?.text)
      .filter((t): t is string => Boolean(t));

    onUpdate(question.id, {
      options: nextOptions,
      correctAnswerIndices: nextCorrectIndices,
      correctAnswers: nextCorrectTexts,
      correctAnswer: nextCorrectTexts[0] || '',
      answerStatus: nextCorrectIndices.length > 0 ? question.answerStatus : 'missing',
      answerSource: nextCorrectIndices.length > 0 ? 'manual' : 'none',
    });
  };

  const handleToggleCorrectOption = (optIdx: number) => {
    let nextIndices: number[];
    if (question.type === 'CHECKBOX') {
      nextIndices = question.correctAnswerIndices.includes(optIdx)
        ? question.correctAnswerIndices.filter((i) => i !== optIdx)
        : [...question.correctAnswerIndices, optIdx].sort((a, b) => a - b);
    } else {
      nextIndices =
        question.correctAnswerIndices.length === 1 && question.correctAnswerIndices[0] === optIdx
          ? []
          : [optIdx];
    }

    const nextCorrectTexts = nextIndices
      .map((i) => question.options[i]?.text)
      .filter((t): t is string => Boolean(t));
    const nextLabels = nextIndices.map((i) => question.options[i]?.label || LABELS[i] || '').join(', ');

    onUpdate(question.id, {
      correctAnswerIndices: nextIndices,
      correctAnswers: nextCorrectTexts,
      correctAnswer: nextCorrectTexts[0] || '',
      answerStatus: nextIndices.length > 0 ? 'verified' : 'missing',
      answerSource: nextIndices.length > 0 ? 'manual' : 'none',
      answerKeyLabel: nextLabels,
      answerConfidence: nextIndices.length > 0 ? 100 : 0,
      notGraded: nextIndices.length > 0 ? false : question.notGraded,
      markedForReview: nextIndices.length > 0 ? false : question.markedForReview,
    });
  };

  const handleTypeChange = (nextType: QuizQuestionType) => {
    const needsOpts = nextType === 'MULTIPLE_CHOICE' || nextType === 'CHECKBOX' || nextType === 'DROP_DOWN';
    const nextOptions =
      needsOpts && question.options.length === 0
        ? [
            { id: `opt_${Date.now()}_a`, label: 'A', text: '', confidence: 100 },
            { id: `opt_${Date.now()}_b`, label: 'B', text: '', confidence: 100 },
          ]
        : question.options;

    const nextIndices =
      nextType === 'MULTIPLE_CHOICE' && question.correctAnswerIndices.length > 1
        ? [question.correctAnswerIndices[0]]
        : question.correctAnswerIndices;

    onUpdate(question.id, {
      type: nextType,
      options: nextOptions,
      correctAnswerIndices: nextIndices,
      correctAnswers: nextIndices.map((i) => nextOptions[i]?.text).filter((t): t is string => Boolean(t)),
      correctAnswer: nextOptions[nextIndices[0]]?.text || '',
    });
  };

  return (
    <div
      className={`rounded-2xl border bg-white transition-colors shadow-[var(--shadow-card)] overflow-hidden ${
        question.excluded
          ? 'border-slate-200 opacity-60 bg-slate-50'
          : hasError
          ? 'border-red-300'
          : hasWarning || question.markedForReview
          ? 'border-amber-300'
          : 'border-slate-200'
      }`}
    >
      {/* Top Question Meta Header */}
      <div className="px-4 py-3 bg-[#F8FAFC] border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="inline-flex items-center justify-center min-w-[28px] h-7 px-2 rounded-lg bg-[#101B2D] text-white text-xs font-mono font-bold tabular-nums shrink-0">
            Câu {question.sourceQuestionNumber ?? displayIndex + 1}
          </span>

          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${statusMeta.cls}`}>
            {statusMeta.icon}
            <span>{statusMeta.label}</span>
          </span>

          {question.answerSource === 'answer_key' && (
            <span className="text-[11px] font-medium text-[#0F766E] bg-[#F0FDFA] border border-[#CCFBF1] px-2 py-0.5 rounded-md">
              Nguồn: Bảng đáp án
            </span>
          )}
          {question.answerSource === 'inline_marker' && (
            <span className="text-[11px] font-medium text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-md">
              Nguồn: Đánh dấu trong câu
            </span>
          )}
          {question.answerSource === 'manual' && (
            <span className="text-[11px] font-medium text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-md">
              Đã chỉnh sửa thủ công
            </span>
          )}

          {question.notGraded && (
            <span className="text-[11px] font-semibold text-slate-600 bg-slate-200/70 px-2 py-0.5 rounded-md">
              Không tính điểm
            </span>
          )}

          {question.sourcePage !== undefined && (
            <span className="text-[11px] text-[#64748B] font-mono">
              Trang {question.sourcePage}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onMove(question.id, 'up')}
            disabled={isFirstInList}
            className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-slate-500 hover:text-[#172B3A] hover:bg-slate-200/70 disabled:opacity-30 cursor-pointer"
            title="Di chuyển lên"
            aria-label="Di chuyển câu hỏi lên"
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onMove(question.id, 'down')}
            disabled={isLastInList}
            className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-slate-500 hover:text-[#172B3A] hover:bg-slate-200/70 disabled:opacity-30 cursor-pointer"
            title="Di chuyển xuống"
            aria-label="Di chuyển câu hỏi xuống"
          >
            <ArrowDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onUpdate(question.id, { markedForReview: !question.markedForReview })}
            className={`w-8 h-8 rounded-lg inline-flex items-center justify-center transition-colors cursor-pointer ${
              question.markedForReview
                ? 'bg-amber-100 text-amber-700'
                : 'text-slate-500 hover:text-amber-700 hover:bg-amber-50'
            }`}
            title="Đánh dấu cần kiểm tra lại"
            aria-label="Đánh dấu cần kiểm tra"
          >
            <Flag className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onUpdate(question.id, { excluded: !question.excluded })}
            className={`w-8 h-8 rounded-lg inline-flex items-center justify-center transition-colors cursor-pointer ${
              question.excluded
                ? 'bg-slate-700 text-white'
                : 'text-slate-500 hover:text-slate-800 hover:bg-slate-200/70'
            }`}
            title={question.excluded ? 'Khôi phục câu hỏi vào Form' : 'Loại tạm khỏi biểu mẫu'}
            aria-label={question.excluded ? 'Khôi phục câu hỏi' : 'Loại câu hỏi khỏi biểu mẫu'}
          >
            <EyeOff className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDelete(question.id)}
            className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
            title="Xóa câu hỏi này"
            aria-label="Xóa câu hỏi"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="p-4 space-y-3.5">
        {/* Per-question Confidence Micro-metrics */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#64748B]">
          <span>
            Tin cậy câu hỏi:{' '}
            <strong className={question.confidence >= 80 ? 'text-emerald-700' : question.confidence >= 60 ? 'text-amber-700' : 'text-red-600'}>
              {Math.round(question.confidence)}%
            </strong>
          </span>
          {isChoice && (
            <span>
              Phương án:{' '}
              <strong className={question.optionConfidence >= 80 ? 'text-emerald-700' : question.optionConfidence >= 60 ? 'text-amber-700' : 'text-red-600'}>
                {Math.round(question.optionConfidence)}%
              </strong>
            </span>
          )}
          <span>
            Đáp án:{' '}
            <strong className={question.answerConfidence >= 80 ? 'text-emerald-700' : question.answerConfidence >= 50 ? 'text-amber-700' : 'text-slate-500'}>
              {question.answerStatus === 'missing' ? 'Chưa có' : `${Math.round(question.answerConfidence)}%`}
            </strong>
          </span>
        </div>

        {/* Inline Warnings */}
        {question.warnings.length > 0 && (
          <div className="space-y-1.5">
            {question.warnings.map((w, idx) => (
              <div
                key={idx}
                className={`text-xs rounded-xl px-3 py-2 border flex items-start gap-2 ${
                  w.severity === 'error'
                    ? 'bg-red-50 border-red-200 text-red-800'
                    : w.severity === 'warning'
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : 'bg-blue-50 border-blue-200 text-blue-800'
                }`}
              >
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                <span>{w.message}</span>
              </div>
            ))}
          </div>
        )}

        {/* Question text + Type + Points */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-8">
            <label className="text-[11px] font-semibold text-[#64748B] block mb-1">
              Nội dung câu hỏi
            </label>
            <textarea
              value={question.title}
              onChange={(e) => onUpdate(question.id, { title: e.target.value })}
              rows={2}
              className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs sm:text-sm font-medium text-[#172B3A] bg-[#F8FAFC] focus:bg-white focus:border-[#0F766E] focus:outline-none resize-y"
              placeholder="Nhập nội dung câu hỏi..."
            />
          </div>

          <div className="lg:col-span-4 grid grid-cols-2 gap-2">
            <div>
              <label className="text-[11px] font-semibold text-[#64748B] block mb-1">
                Loại câu hỏi
              </label>
              <select
                value={question.type}
                onChange={(e) => handleTypeChange(e.target.value as QuizQuestionType)}
                className="w-full min-h-[38px] px-2.5 py-1.5 border border-slate-200 rounded-xl text-xs font-semibold text-[#172B3A] bg-[#F8FAFC] focus:bg-white focus:border-[#0F766E] focus:outline-none cursor-pointer"
              >
                {QUESTION_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[11px] font-semibold text-[#64748B] block mb-1">
                Điểm số
              </label>
              <input
                type="number"
                min={0}
                value={isQuizMode && !question.notGraded ? computedPoints : 0}
                disabled={!isQuizMode || question.notGraded}
                onChange={(e) => onUpdate(question.id, { points: Math.max(0, Number(e.target.value) || 0) })}
                className="w-full min-h-[38px] px-2.5 py-1.5 border border-slate-200 rounded-xl text-xs font-mono font-bold text-[#172B3A] bg-[#F8FAFC] focus:bg-white focus:border-[#0F766E] focus:outline-none disabled:opacity-50"
              />
            </div>
          </div>
        </div>

        {/* Options list */}
        {isChoice && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[#64748B]">
                Phương án trả lời ({question.options.length}) — Nhấn vào chữ cái A/B/C/D để chọn đáp án đúng
              </span>
              <button
                type="button"
                onClick={handleAddOption}
                className="text-[11px] font-semibold text-[#0F766E] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Thêm phương án</span>
              </button>
            </div>

            <div className="space-y-1.5">
              {question.options.map((opt, oIdx) => {
                const isSelectedCorrect = question.correctAnswerIndices.includes(oIdx);
                return (
                  <div key={opt.id} className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleCorrectOption(oIdx)}
                      title={isSelectedCorrect ? 'Bỏ chọn đáp án đúng' : 'Đặt làm đáp án đúng'}
                      className={`w-9 h-9 rounded-xl border text-xs font-bold shrink-0 transition-colors cursor-pointer flex items-center justify-center ${
                        isSelectedCorrect
                          ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
                          : 'bg-white border-slate-300 text-[#172B3A] hover:border-[#0F766E] hover:text-[#0F766E]'
                      }`}
                    >
                      {opt.label || LABELS[oIdx]}
                    </button>

                    <input
                      type="text"
                      value={opt.text}
                      onChange={(e) => handleOptionTextChange(oIdx, e.target.value)}
                      placeholder={`Nội dung phương án ${opt.label || LABELS[oIdx]}`}
                      className={`flex-1 min-h-[38px] px-3 py-1.5 rounded-xl border text-xs sm:text-sm focus:outline-none ${
                        isSelectedCorrect
                          ? 'border-emerald-300 bg-emerald-50/60 font-semibold text-emerald-950 focus:border-emerald-500'
                          : 'border-slate-200 bg-[#F8FAFC] focus:bg-white text-[#172B3A] focus:border-[#0F766E]'
                      }`}
                    />

                    <button
                      type="button"
                      onClick={() => handleRemoveOption(oIdx)}
                      className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer shrink-0"
                      title="Xóa phương án"
                      aria-label="Xóa phương án"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Separated AI Suggestion Banner (Never auto-applied as verified source answer) */}
        {question.aiSuggestedAnswerLabels && question.aiSuggestedAnswerLabels.length > 0 && (
          <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="min-w-0 space-y-0.5">
              <p className="font-bold text-indigo-900 flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                <span>Đề xuất tham khảo từ AI (chưa áp dụng): {question.aiSuggestedAnswerLabels.join(', ')}</span>
              </p>
              {question.aiSuggestedExplanation && (
                <p className="text-indigo-800 leading-relaxed">{question.aiSuggestedExplanation}</p>
              )}
            </div>
            {onApplyAiSuggestion && (
              <button
                type="button"
                onClick={() => onApplyAiSuggestion(question.id)}
                className="min-h-[34px] px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold shrink-0 cursor-pointer whitespace-nowrap"
              >
                Áp dụng gợi ý
              </button>
            )}
          </div>
        )}

        {/* Explanation / Feedback + Toggles */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-1">
          <div className="lg:col-span-8">
            <input
              type="text"
              value={question.explanation || ''}
              onChange={(e) => onUpdate(question.id, { explanation: e.target.value })}
              placeholder="Giải thích đáp án (tùy chọn — hiển thị sau khi chấm điểm Quiz)..."
              className="w-full min-h-[36px] px-3 py-1.5 border border-slate-200 rounded-xl text-xs text-[#172B3A] bg-[#F8FAFC] focus:bg-white focus:border-[#0F766E] focus:outline-none"
            />
          </div>
          <div className="lg:col-span-4 flex items-center justify-between gap-3 text-xs">
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-[#172B3A] font-medium">
              <input
                type="checkbox"
                checked={question.required}
                onChange={(e) => onUpdate(question.id, { required: e.target.checked })}
                className="h-3.5 w-3.5 rounded accent-[#0F766E]"
              />
              <span>Bắt buộc</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-[#64748B] font-medium">
              <input
                type="checkbox"
                checked={question.notGraded}
                onChange={(e) => onUpdate(question.id, { notGraded: e.target.checked })}
                className="h-3.5 w-3.5 rounded accent-slate-700"
              />
              <span>Không tính điểm</span>
            </label>
          </div>
        </div>

        {/* Raw extracted text inspection */}
        <div className="pt-1 border-t border-slate-100">
          <button
            type="button"
            onClick={() => setShowRaw((prev) => !prev)}
            className="text-[11px] font-semibold text-[#64748B] hover:text-[#172B3A] inline-flex items-center gap-1 cursor-pointer"
          >
            {showRaw ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            <span>{showRaw ? 'Ẩn văn bản gốc trích xuất' : 'Xem văn bản gốc trích xuất'}</span>
          </button>
          {showRaw && (
            <pre className="mt-2 p-3 rounded-xl bg-slate-900 text-slate-100 text-[11px] font-mono whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
              {question.rawExtractedText || '(Không có dữ liệu gốc)'}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
};

export default QuizQuestionEditorCard;
