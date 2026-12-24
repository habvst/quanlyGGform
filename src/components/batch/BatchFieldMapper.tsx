/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  BookmarkPlus,
  Calendar,
  Clock,
  Info,
  Trash2,
} from 'lucide-react';
import {
  BatchCampaignConfig,
  BatchCampaignPreset,
  BatchEvalTimeConfig,
  BatchFieldValueRule,
  BatchFormExecutionPlan,
  BatchFormMetadata,
  BatchSharedField,
  BatchValueInputMode,
} from '../../lib/batchAutomationTypes';
import {
  getDefaultInputModeForType,
  getDefaultVnTodayDateLocal,
  isEvaluationTimeField,
  parseValueList,
} from '../../lib/batchAutomationEngine';
import { BatchEvalTimeAllocator } from './BatchEvalTimeAllocator';

interface BatchFieldMapperProps {
  sharedFields: BatchSharedField[];
  fieldValues: Record<string, BatchFieldValueRule>;
  presets: BatchCampaignPreset[];
  campaign?: BatchCampaignConfig;
  selectedMetas?: BatchFormMetadata[];
  onChangeRule: (fieldKey: string, next: BatchFieldValueRule) => void;
  onUpdateEvalConfig?: (next: BatchEvalTimeConfig) => void;
  onUpdateFormPlan?: (formId: string, patch: Partial<BatchFormExecutionPlan>) => void;
  onSwitchToRunNow?: () => void;
  onSavePreset: (name: string) => void;
  onApplyPreset: (preset: BatchCampaignPreset) => void;
  onDeletePreset: (id: string) => void;
}

const INPUT_MODE_OPTIONS: Array<{ value: BatchValueInputMode; label: string }> = [
  { value: 'single', label: '1 giá trị cố định' },
  { value: 'comma', label: 'Nhiều giá trị (phân tách dấu phẩy)' },
  { value: 'lines', label: 'Nâng cao: Mỗi dòng 1 giá trị' },
  { value: 'csv', label: 'Nâng cao: CSV có dấu ngoặc kép' },
];

export const BatchFieldMapper: React.FC<BatchFieldMapperProps> = ({
  sharedFields,
  fieldValues,
  presets,
  campaign,
  selectedMetas,
  onChangeRule,
  onUpdateEvalConfig,
  onUpdateFormPlan,
  onSwitchToRunNow,
  onSavePreset,
  onApplyPreset,
  onDeletePreset,
}) => {
  const [presetName, setPresetName] = useState('');
  const today = getDefaultVnTodayDateLocal();

  const canRenderEvalAllocator = Boolean(
    campaign && selectedMetas && onUpdateEvalConfig && onUpdateFormPlan
  );
  const evalField = canRenderEvalAllocator
    ? sharedFields.find((f) => isEvaluationTimeField(f))
    : undefined;

  const getRule = (field: BatchSharedField): BatchFieldValueRule => {
    return (
      fieldValues[field.fieldKey] || {
        fieldKey: field.fieldKey,
        inputMode: getDefaultInputModeForType(field.representativeType),
        rawText: '',
        parsedValues: [],
        dateStart: today,
        dateEnd: today,
        timeStart: '08:00',
        timeEnd: '17:00',
      }
    );
  };

  const handleSavePreset = () => {
    const trimmed = presetName.trim();
    if (!trimmed) return;
    onSavePreset(trimmed);
    setPresetName('');
  };

  return (
    <div className="space-y-5 text-left">
      {/* Header + Presets */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
        <div>
          <h3 className="font-display font-bold text-base text-[#172B3A]">
            Bước 3: Cấu hình dữ liệu dùng chung (Nhóm A)
          </h3>
          <p className="text-xs text-[#64748B] mt-0.5">
            Giá trị phân tách dấu phẩy hoặc nhiều dòng sẽ chạy <strong>luân phiên (round-robin)</strong> theo thứ tự lượt gửi trên toàn bộ chiến dịch.
          </p>
        </div>

        {/* Presets Bar */}
        <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-3.5 space-y-3">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              placeholder="Đặt tên bộ dữ liệu mẫu để tái sử dụng (VD: Danh sách khoa Nội)..."
              className="flex-1 min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-[#172B3A] focus:border-[#0F766E] outline-none"
            />
            <button
              type="button"
              onClick={handleSavePreset}
              disabled={!presetName.trim()}
              className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D5E58] disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-semibold cursor-pointer shrink-0"
            >
              <BookmarkPlus className="h-3.5 w-3.5" />
              Lưu bộ mẫu
            </button>
          </div>

          {presets.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {presets.map((p) => (
                <div
                  key={p.id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => onApplyPreset(p)}
                    className="font-semibold text-[#0F766E] hover:underline cursor-pointer"
                  >
                    {p.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeletePreset(p.id)}
                    className="text-slate-400 hover:text-red-600 cursor-pointer"
                    aria-label="Xóa bộ mẫu"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Shared Fields Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        {sharedFields.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#64748B]">
            Không có trường dùng chung (Nhóm A) nào cần nhập dữ liệu. Bạn có thể chuyển thẳng sang Bước 4.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left min-w-[780px]">
              <thead className="bg-[#F8FAFC] border-b border-slate-200 text-[#64748B]">
                <tr>
                  <th className="px-4 py-3 font-semibold w-[26%]">Trường dữ liệu</th>
                  <th className="px-4 py-3 font-semibold w-[44%]">Giá trị nhập</th>
                  <th className="px-4 py-3 font-semibold w-[18%]">Loại dữ liệu</th>
                  <th className="px-4 py-3 font-semibold w-[12%] text-center">Số Form</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sharedFields.map((field) => {
                  const rule = getRule(field);
                  const isDate = field.representativeType === 'DATE';
                  const isTime = field.representativeType === 'TIME';
                  const isDateTime = field.representativeType === 'DATETIME';
                  const isDateLike = isDate || isTime || isDateTime;
                  const isEvalFieldRow = Boolean(evalField && field.fieldKey === evalField.fieldKey);
                  const parsedVals =
                    isDateLike || isEvalFieldRow ? [] : parseValueList(rule.inputMode, rule.rawText);

                  return (
                    <tr key={field.fieldKey} className="align-top">
                      <td className="px-4 py-3.5">
                        <div className="font-semibold text-[#172B3A] leading-snug">
                          {field.displayTitle}
                          {field.requiredAny && <span className="text-red-600 ml-1">*</span>}
                        </div>
                        {field.optionsUnion.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {field.optionsUnion.slice(0, 6).map((opt) => (
                              <button
                                key={opt}
                                type="button"
                                onClick={() => {
                                  const nextRaw =
                                    rule.inputMode === 'single'
                                      ? opt
                                      : rule.rawText
                                        ? `${rule.rawText}${rule.inputMode === 'lines' ? '\n' : ', '}${opt}`
                                        : opt;
                                  onChangeRule(field.fieldKey, {
                                    ...rule,
                                    rawText: nextRaw,
                                    parsedValues: parseValueList(rule.inputMode, nextRaw),
                                  });
                                }}
                                className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-[#F0FDFA] hover:text-[#0F766E] text-[10px] text-[#64748B] border border-slate-200 cursor-pointer"
                                title="Nhấn để chèn nhanh lựa chọn có sẵn"
                              >
                                + {opt}
                              </button>
                            ))}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3.5 space-y-2">
                        {isEvalFieldRow ? (
                          campaign?.mode === 'scheduled' ? (
                            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-1.5">
                              <p className="text-xs font-semibold text-amber-800 flex items-start gap-1.5">
                                <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600" />
                                <span>
                                  Tự động điền theo <strong>thời gian phản hồi thực tế (Bước 4)</strong> vì đang chọn chế độ <strong>Chạy theo lịch (Apps Script)</strong>.
                                </span>
                              </p>
                              <div className="flex flex-wrap items-center gap-2 text-[11px] text-amber-900/80">
                                {onSwitchToRunNow && (
                                  <button
                                    type="button"
                                    onClick={onSwitchToRunNow}
                                    className="font-semibold text-[#0F766E] hover:underline cursor-pointer"
                                  >
                                    Chuyển sang nhập khoảng riêng (Chạy ngay liên tiếp)
                                  </button>
                                )}
                              </div>
                            </div>
                          ) : (
                            <div className="bg-[#F0FDFA] border border-[#CCFBF1] rounded-xl p-3 space-y-2">
                              <p className="text-xs font-semibold text-[#0F766E] flex items-start gap-1.5">
                                <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                                <span>
                                  Đang cấu hình bằng bảng <strong>PHÂN BỔ THỜI GIAN ĐÁNH GIÁ</strong> bên dưới (không phải thời gian gửi phản hồi).
                                </span>
                              </p>
                              <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#172B3A]/80">
                                {campaign?.evalTimeAllocation && field.representativeType !== 'TIME' && (
                                  <span className="font-mono bg-white border border-[#99F6E4] px-2 py-0.5 rounded-md">
                                    {campaign.evalTimeAllocation.startDate} → {campaign.evalTimeAllocation.endDate}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    document
                                      .getElementById('eval-time-allocator-panel')
                                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                                  }
                                  className="font-semibold text-[#0F766E] hover:underline cursor-pointer"
                                >
                                  Xem bảng phân bổ ↓
                                </button>
                              </div>
                            </div>
                          )
                        ) : isDateLike ? (
                          <div className="space-y-2.5 bg-[#F8FAFC] p-3 rounded-xl border border-slate-200">
                            {(isDate || isDateTime) && (
                              <div className="grid grid-cols-2 gap-2.5">
                                <label className="space-y-1">
                                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#64748B]">
                                    <Calendar className="h-3 w-3" /> Từ ngày
                                  </span>
                                  <input
                                    type="date"
                                    value={rule.dateStart || today}
                                    onChange={(e) =>
                                      onChangeRule(field.fieldKey, {
                                        ...rule,
                                        inputMode: isDateTime ? 'datetime_range' : 'date_range',
                                        dateStart: e.target.value,
                                      })
                                    }
                                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-[#172B3A]"
                                  />
                                </label>
                                <label className="space-y-1">
                                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#64748B]">
                                    <Calendar className="h-3 w-3" /> Đến ngày
                                  </span>
                                  <input
                                    type="date"
                                    value={rule.dateEnd || today}
                                    onChange={(e) =>
                                      onChangeRule(field.fieldKey, {
                                        ...rule,
                                        inputMode: isDateTime ? 'datetime_range' : 'date_range',
                                        dateEnd: e.target.value,
                                      })
                                    }
                                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-[#172B3A]"
                                  />
                                </label>
                              </div>
                            )}
                            {(isTime || isDateTime) && (
                              <div className="grid grid-cols-2 gap-2.5">
                                <label className="space-y-1">
                                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#64748B]">
                                    <Clock className="h-3 w-3" /> Từ giờ
                                  </span>
                                  <input
                                    type="time"
                                    value={rule.timeStart || '08:00'}
                                    onChange={(e) =>
                                      onChangeRule(field.fieldKey, {
                                        ...rule,
                                        inputMode: isDateTime ? 'datetime_range' : 'time_range',
                                        timeStart: e.target.value,
                                      })
                                    }
                                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-[#172B3A]"
                                  />
                                </label>
                                <label className="space-y-1">
                                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#64748B]">
                                    <Clock className="h-3 w-3" /> Đến giờ
                                  </span>
                                  <input
                                    type="time"
                                    value={rule.timeEnd || '17:00'}
                                    onChange={(e) =>
                                      onChangeRule(field.fieldKey, {
                                        ...rule,
                                        inputMode: isDateTime ? 'datetime_range' : 'time_range',
                                        timeEnd: e.target.value,
                                      })
                                    }
                                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-[#172B3A]"
                                  />
                                </label>
                              </div>
                            )}
                            <p className="text-[11px] text-[#0F766E] flex items-center gap-1">
                              <Info className="h-3 w-3 shrink-0" />
                              Chọn ngẫu nhiên giá trị hợp lệ trong khoảng (UTC+7), giữ nguyên kiểu {field.representativeType}.
                            </p>
                          </div>
                        ) : (
                          <>
                            <select
                              value={rule.inputMode}
                              onChange={(e) => {
                                const nextMode = e.target.value as BatchValueInputMode;
                                onChangeRule(field.fieldKey, {
                                  ...rule,
                                  inputMode: nextMode,
                                  parsedValues: parseValueList(nextMode, rule.rawText),
                                });
                              }}
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold text-[#172B3A] outline-none focus:border-[#0F766E]"
                            >
                              {INPUT_MODE_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>

                            {rule.inputMode === 'lines' || rule.inputMode === 'csv' ? (
                              <textarea
                                rows={3}
                                value={rule.rawText}
                                onChange={(e) =>
                                  onChangeRule(field.fieldKey, {
                                    ...rule,
                                    rawText: e.target.value,
                                    parsedValues: parseValueList(rule.inputMode, e.target.value),
                                  })
                                }
                                placeholder={
                                  rule.inputMode === 'lines'
                                    ? 'Nhập mỗi dòng một giá trị (giữ nguyên dấu phẩy bên trong)...'
                                    : 'VD: "Khoa Nội, Tầng 2", "Khoa Ngoại, Tầng 3"'
                                }
                                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-[#172B3A] focus:border-[#0F766E] outline-none font-mono"
                              />
                            ) : (
                              <input
                                type="text"
                                value={rule.rawText}
                                onChange={(e) =>
                                  onChangeRule(field.fieldKey, {
                                    ...rule,
                                    rawText: e.target.value,
                                    parsedValues: parseValueList(rule.inputMode, e.target.value),
                                  })
                                }
                                placeholder={
                                  rule.inputMode === 'comma'
                                    ? 'VD: Nguyễn Văn A, Trần Thị B, Lê Văn C'
                                    : 'Nhập giá trị dùng chung...'
                                }
                                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-[#172B3A] focus:border-[#0F766E] outline-none"
                              />
                            )}

                            {parsedVals.length > 0 && (
                              <p className="text-[11px] text-[#0F766E]">
                                Đã nhận <strong>{parsedVals.length}</strong> giá trị:{' '}
                                {parsedVals.slice(0, 4).join(' • ')}
                                {parsedVals.length > 4 ? ` (+${parsedVals.length - 4})` : ''}
                              </p>
                            )}
                          </>
                        )}
                      </td>

                      <td className="px-4 py-3.5 text-[#64748B]">
                        <span className="inline-block px-2 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[11px] text-[#172B3A]">
                          {field.representativeType}
                        </span>
                      </td>

                      <td className="px-4 py-3.5 text-center">
                        <span className="inline-flex items-center justify-center px-2.5 py-1 rounded-lg bg-[#F0FDFA] text-[#0F766E] font-bold font-mono">
                          {field.formsCount}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Dedicated Evaluation Time Allocation Panel when detected */}
      {evalField && campaign && selectedMetas && onUpdateEvalConfig && onUpdateFormPlan && (
        <div id="eval-time-allocator-panel">
          <BatchEvalTimeAllocator
            campaign={campaign}
            evalField={evalField}
            selectedMetas={selectedMetas}
            onUpdateEvalConfig={onUpdateEvalConfig}
            onUpdateFormPlan={onUpdateFormPlan}
            onSwitchToRunNow={onSwitchToRunNow}
          />
        </div>
      )}
    </div>
  );
};
