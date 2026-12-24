/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { BatchScheduleDaySummary } from '../../lib/batchAutomationTypes';

interface BatchScheduleCalendarProps {
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  dailySummaries: BatchScheduleDaySummary[];
  maxFormsPerDay: number;
  completedDates?: Set<string>;
}

const WEEKDAY_HEADERS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function getMonthKey(dateLocal: string): string {
  return /^\d{4}-\d{2}/.test(dateLocal) ? dateLocal.slice(0, 7) : '2027-01';
}

function parseMonthKey(key: string): { year: number; month: number } {
  const [y, m] = key.split('-').map(Number);
  return { year: y || 2027, month: m || 1 };
}

function shiftMonth(key: string, delta: number): string {
  const { year, month } = parseMonthKey(key);
  const dt = new Date(Date.UTC(year, month - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}`;
}

function formatMonthLabel(key: string): string {
  const { year, month } = parseMonthKey(key);
  return `Tháng ${month}/${year}`;
}

function formatVnDate(dateLocal: string): string {
  const m = dateLocal.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : dateLocal;
}

export const BatchScheduleCalendar: React.FC<BatchScheduleCalendarProps> = ({
  startDate,
  endDate,
  dailySummaries,
  maxFormsPerDay,
  completedDates,
}) => {
  const initialMonth = useMemo(() => {
    const firstScheduled = dailySummaries.find((d) => d.count > 0)?.dateLocal;
    return getMonthKey(firstScheduled || startDate || new Date().toISOString().slice(0, 10));
  }, [dailySummaries, startDate]);

  const [monthKey, setMonthKey] = useState<string>(initialMonth);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);

  const summaryMap = useMemo(
    () => new Map<string, BatchScheduleDaySummary>(dailySummaries.map((d) => [d.dateLocal, d])),
    [dailySummaries]
  );

  const minMonth = getMonthKey(startDate || initialMonth);
  const maxMonth = getMonthKey(endDate || initialMonth);

  const cells = useMemo(() => {
    const { year, month } = parseMonthKey(monthKey);
    const firstDayUtc = new Date(Date.UTC(year, month - 1, 1));
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    // Monday-first grid offset (0 = Monday .. 6 = Sunday)
    const jsDay = firstDayUtc.getUTCDay();
    const offset = jsDay === 0 ? 6 : jsDay - 1;

    const list: Array<{ dateLocal: string; day: number } | null> = [];
    for (let i = 0; i < offset; i++) list.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      list.push({ dateLocal: `${year}-${pad2(month)}-${pad2(d)}`, day: d });
    }
    return list;
  }, [monthKey]);

  const selectedSummary = selectedDay ? summaryMap.get(selectedDay) : null;

  return (
    <div className="space-y-4">
      {/* Month Navigation + Legend */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-2">
          <button
            type="button"
            disabled={monthKey <= minMonth}
            onClick={() => setMonthKey((k) => shiftMonth(k, -1))}
            className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-35 cursor-pointer"
            aria-label="Tháng trước"
          >
            <ChevronLeft className="h-4 w-4 text-[#172B3A]" />
          </button>
          <span className="min-w-[130px] text-center text-sm font-bold text-[#172B3A] inline-flex items-center justify-center gap-1.5">
            <CalendarDays className="h-4 w-4 text-[#0F766E]" />
            {formatMonthLabel(monthKey)}
          </span>
          <button
            type="button"
            disabled={monthKey >= maxMonth}
            onClick={() => setMonthKey((k) => shiftMonth(k, 1))}
            className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-35 cursor-pointer"
            aria-label="Tháng sau"
          >
            <ChevronRight className="h-4 w-4 text-[#172B3A]" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#475569]">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded bg-[#CCFBF1] border border-[#0F766E]/40" />
            Có lịch
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded bg-indigo-100 border border-indigo-400/50" />
            Đủ tối đa ({maxFormsPerDay} Form)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded bg-red-100 border border-red-300" />
            Bị loại trừ
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded bg-emerald-100 border border-emerald-400" />
            Đã hoàn thành
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded bg-white border border-slate-200" />
            Trống
          </span>
        </div>
      </div>

      {/* Calendar Grid */}
      <div className="overflow-x-auto">
        <div className="min-w-[600px] border border-slate-200 rounded-xl overflow-hidden bg-slate-200 gap-px grid grid-cols-7">
          {WEEKDAY_HEADERS.map((h, i) => (
            <div
              key={h}
              className={`py-2 text-center text-[11px] font-bold ${
                i === 6 ? 'bg-red-50 text-red-700' : 'bg-[#F8FAFC] text-[#475569]'
              }`}
            >
              {h}
            </div>
          ))}

          {cells.map((cell, idx) => {
            if (!cell) {
              return <div key={`empty_${idx}`} className="bg-slate-50/70 min-h-[82px]" />;
            }

            const inRange = cell.dateLocal >= startDate && cell.dateLocal <= endDate;
            const info = summaryMap.get(cell.dateLocal);
            const isExcluded = Boolean(info?.isExcluded);
            const count = info?.count ?? 0;
            const isFull = count > 0 && count >= maxFormsPerDay;
            const isCompleted = completedDates?.has(cell.dateLocal) ?? false;
            const isSelected = selectedDay === cell.dateLocal;

            let bgCls = 'bg-white';
            if (!inRange) bgCls = 'bg-slate-50 opacity-50';
            else if (isExcluded) bgCls = 'bg-red-50/90';
            else if (isCompleted) bgCls = 'bg-emerald-50';
            else if (isFull) bgCls = 'bg-indigo-50/90';
            else if (count > 0) bgCls = 'bg-[#F0FDFA]';

            return (
              <button
                key={cell.dateLocal}
                type="button"
                disabled={!inRange}
                onClick={() => setSelectedDay(isSelected ? null : cell.dateLocal)}
                className={`min-h-[82px] p-1.5 text-left flex flex-col justify-between transition-all ${bgCls} ${
                  inRange ? 'hover:brightness-95 cursor-pointer' : 'cursor-default'
                } ${isSelected ? 'ring-2 ring-inset ring-[#0F766E]' : ''}`}
              >
                <div className="flex items-center justify-between gap-1 w-full">
                  <span
                    className={`text-[11px] font-mono font-bold ${
                      isExcluded ? 'text-red-700' : count > 0 ? 'text-[#0F766E]' : 'text-[#475569]'
                    }`}
                  >
                    {cell.day}
                  </span>
                  {count > 0 && (
                    <span
                      className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${
                        isCompleted
                          ? 'bg-emerald-600 text-white'
                          : isFull
                          ? 'bg-indigo-600 text-white'
                          : 'bg-[#0F766E] text-white'
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </div>

                <div className="mt-1 space-y-0.5 w-full">
                  {isExcluded ? (
                    <span className="block text-[10px] font-semibold text-red-600 truncate">
                      {info?.exclusionReason === 'date' ? 'Ngày nghỉ' : 'Nghỉ định kỳ'}
                    </span>
                  ) : count > 0 ? (
                    <>
                      {info!.formTitles.slice(0, 2).map((t, ti) => (
                        <span
                          key={ti}
                          className="block text-[10px] leading-tight text-[#172B3A] bg-white/85 border border-slate-200/80 rounded px-1 py-0.5 truncate"
                          title={t}
                        >
                          {t}
                        </span>
                      ))}
                      {info!.formTitles.length > 2 && (
                        <span className="block text-[10px] font-semibold text-[#0F766E] pl-0.5">
                          +{info!.formTitles.length - 2} Form khác
                        </span>
                      )}
                    </>
                  ) : null}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Day Detail Drawer */}
      {selectedDay && selectedSummary && (
        <div className="rounded-xl border border-[#CCFBF1] bg-[#F0FDFA] p-3.5 text-xs space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="font-bold text-[#0F766E]">
              Chi tiết ngày {formatVnDate(selectedDay)}
            </p>
            <button
              type="button"
              onClick={() => setSelectedDay(null)}
              className="p-1 rounded text-[#0F766E] hover:bg-white/70 cursor-pointer"
              aria-label="Đóng chi tiết ngày"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {selectedSummary.isExcluded ? (
            <p className="text-red-700 font-medium">
              Ngày này bị loại trừ ({selectedSummary.exclusionReason === 'date' ? 'ngày nghỉ cụ thể đã chọn' : 'ngày nghỉ cố định trong tuần'}) — hệ thống không gửi bất kỳ biểu mẫu nào.
            </p>
          ) : selectedSummary.count === 0 ? (
            <p className="text-[#64748B]">Không có biểu mẫu nào được phân bổ vào ngày này.</p>
          ) : (
            <ul className="space-y-1">
              {selectedSummary.formTitles.map((title, idx) => (
                <li
                  key={idx}
                  className="bg-white border border-slate-200 rounded-lg px-3 py-1.5 font-medium text-[#172B3A]"
                >
                  {idx + 1}. {title}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
