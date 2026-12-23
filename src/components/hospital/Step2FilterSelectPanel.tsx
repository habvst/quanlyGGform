/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Building2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileText,
  Filter,
  Mail,
  RotateCcw,
  Search,
  Square,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { DateRangeBounds, NormalizedHospitalResponse } from '../../lib/hospitalAnalyticsTypes';
import { formatVnDate, stripAccents } from '../../lib/hospitalAnalyticsEngine';

export interface Step2FilterState {
  searchTerm: string;
  selectedDepartments: string[]; // empty = all
  selectedFormIds: string[]; // empty = all
  emailQuery: string;
  evaluatorQuery: string;
  employeeQuery: string;
  narrowStart: string; // YYYY-MM-DD clamped within step 1
  narrowEnd: string;   // YYYY-MM-DD clamped within step 1
  sortOrder: 'desc' | 'asc';
}

interface Step2FilterSelectPanelProps {
  allCollectedResponses: NormalizedHospitalResponse[];
  step1Range: DateRangeBounds;
  filters: Step2FilterState;
  onChangeFilters: (next: Step2FilterState) => void;
  selectedUids: Set<string>;
  onChangeSelectedUids: (next: Set<string>) => void;
  filteredResponses: NormalizedHospitalResponse[];
  selectedInFilterCount: number;
  selectedOutsideFilterCount: number;
  onBackToStep1: () => void;
  onProceedToStep3: () => void;
  onRequestDeleteResponses?: (items: NormalizedHospitalResponse[]) => void;
  isDeleting?: boolean;
}

function formatResponseTime(r: NormalizedHospitalResponse): string {
  if (r.effectiveDateMs !== null) {
    return new Date(r.effectiveDateMs).toLocaleString('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }
  return r.submittedAtRaw || r.evaluatedAtRaw || '—';
}

function getContentPreview(r: NormalizedHospitalResponse): string {
  if (r.freeTextEntries.length > 0) {
    return r.freeTextEntries[0].rawText;
  }
  const vals = Object.entries(r.answersByHeader)
    .filter(([, v]) => v && v.trim())
    .slice(0, 3)
    .map(([k, v]) => `${k.slice(0, 24)}: ${v}`);
  return vals.join(' | ') || '—';
}

export const Step2FilterSelectPanel: React.FC<Step2FilterSelectPanelProps> = ({
  allCollectedResponses,
  step1Range,
  filters,
  onChangeFilters,
  selectedUids,
  onChangeSelectedUids,
  filteredResponses,
  selectedInFilterCount,
  selectedOutsideFilterCount,
  onBackToStep1,
  onProceedToStep3,
  onRequestDeleteResponses,
  isDeleting = false,
}) => {
  const [pageSize, setPageSize] = useState(25);
  const [currentPage, setCurrentPage] = useState(1);
  const [showDeptPopover, setShowDeptPopover] = useState(false);
  const [showFormPopover, setShowFormPopover] = useState(false);
  const [deptSearch, setDeptSearch] = useState('');
  const [formSearch, setFormSearch] = useState('');
  const [detailItem, setDetailItem] = useState<NormalizedHospitalResponse | null>(null);

  // Derive unique real options from Step 1 collected data
  const options = useMemo(() => {
    const deptSet = new Set<string>();
    const formMap = new Map<string, string>();
    const emailSet = new Set<string>();
    const evaluatorSet = new Set<string>();
    const employeeSet = new Set<string>();

    allCollectedResponses.forEach((r) => {
      deptSet.add(r.department);
      formMap.set(r.formId, r.formTitle);
      if (r.respondentEmail) emailSet.add(r.respondentEmail);
      if (r.evaluator) evaluatorSet.add(r.evaluator);
      if (r.employee) employeeSet.add(r.employee);
    });

    return {
      departments: Array.from(deptSet).sort((a, b) => a.localeCompare(b, 'vi')),
      forms: Array.from(formMap.entries()).map(([formId, title]) => ({ formId, title })),
      emails: Array.from(emailSet).sort(),
      evaluators: Array.from(evaluatorSet).sort((a, b) => a.localeCompare(b, 'vi')),
      employees: Array.from(employeeSet).sort((a, b) => a.localeCompare(b, 'vi')),
    };
  }, [allCollectedResponses]);

  // Dynamic stats for filtered results
  const filteredStats = useMemo(() => {
    const depts = new Set<string>();
    const forms = new Set<string>();
    const evaluators = new Set<string>();
    const employees = new Set<string>();
    filteredResponses.forEach((r) => {
      depts.add(r.department);
      forms.add(r.formId);
      if (r.evaluator) evaluators.add(r.evaluator);
      if (r.employee) employees.add(r.employee);
    });
    return {
      deptCount: depts.size,
      formCount: forms.size,
      evaluatorCount: evaluators.size,
      employeeCount: employees.size,
    };
  }, [filteredResponses]);

  const totalPages = Math.max(1, Math.ceil(filteredResponses.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const pageStart = (safePage - 1) * pageSize;
  const pageRows = filteredResponses.slice(pageStart, pageStart + pageSize);

  const updateFilters = (patch: Partial<Step2FilterState>) => {
    setCurrentPage(1);
    onChangeFilters({ ...filters, ...patch });
  };

  const resetAllFilters = () => {
    setCurrentPage(1);
    onChangeFilters({
      searchTerm: '',
      selectedDepartments: [],
      selectedFormIds: [],
      emailQuery: '',
      evaluatorQuery: '',
      employeeQuery: '',
      narrowStart: step1Range.startDateStr,
      narrowEnd: step1Range.endDateStr,
      sortOrder: 'desc',
    });
  };

  const toggleDept = (dept: string) => {
    const cur = filters.selectedDepartments;
    const next = cur.includes(dept) ? cur.filter((d) => d !== dept) : [...cur, dept];
    updateFilters({ selectedDepartments: next });
  };

  const toggleForm = (formId: string) => {
    const cur = filters.selectedFormIds;
    const next = cur.includes(formId) ? cur.filter((id) => id !== formId) : [...cur, formId];
    updateFilters({ selectedFormIds: next });
  };

  const toggleOneRow = (uid: string) => {
    const next = new Set(selectedUids);
    if (next.has(uid)) next.delete(uid);
    else next.add(uid);
    onChangeSelectedUids(next);
  };

  const selectAllFiltered = () => {
    const next = new Set(selectedUids);
    filteredResponses.forEach((r) => next.add(r.uid));
    onChangeSelectedUids(next);
  };

  const selectCurrentPage = () => {
    const next = new Set(selectedUids);
    pageRows.forEach((r) => next.add(r.uid));
    onChangeSelectedUids(next);
  };

  const deselectCurrentPage = () => {
    const next = new Set(selectedUids);
    pageRows.forEach((r) => next.delete(r.uid));
    onChangeSelectedUids(next);
  };

  const clearAllSelection = () => {
    onChangeSelectedUids(new Set());
  };

  const keepOnlyInFilter = () => {
    const allowed = new Set(filteredResponses.map((r) => r.uid));
    const next = new Set<string>();
    selectedUids.forEach((uid) => {
      if (allowed.has(uid)) next.add(uid);
    });
    onChangeSelectedUids(next);
  };

  const allPageSelected = pageRows.length > 0 && pageRows.every((r) => selectedUids.has(r.uid));

  const visibleDepts = options.departments.filter((d) =>
    stripAccents(d).includes(stripAccents(deptSearch))
  );
  const visibleForms = options.forms.filter((f) =>
    stripAccents(f.title).includes(stripAccents(formSearch))
  );

  // Clamp narrowed date inputs strictly inside Step 1 range
  const handleNarrowStartChange = (val: string) => {
    if (!val) {
      updateFilters({ narrowStart: step1Range.startDateStr });
      return;
    }
    const clamped =
      val < step1Range.startDateStr
        ? step1Range.startDateStr
        : val > step1Range.endDateStr
        ? step1Range.endDateStr
        : val;
    updateFilters({ narrowStart: clamped });
  };

  const handleNarrowEndChange = (val: string) => {
    if (!val) {
      updateFilters({ narrowEnd: step1Range.endDateStr });
      return;
    }
    const clamped =
      val > step1Range.endDateStr
        ? step1Range.endDateStr
        : val < step1Range.startDateStr
        ? step1Range.startDateStr
        : val;
    updateFilters({ narrowEnd: clamped });
  };

  return (
    <div className="space-y-4">
      {/* Search + Multi-filter Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-[var(--shadow-card)] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h4 className="font-display font-bold text-base text-[#172B3A] flex items-center gap-2">
              <Filter className="h-4.5 w-4.5 text-[#0F766E]" />
              <span>Bước 2: Lọc, tìm kiếm và lựa chọn phản hồi</span>
            </h4>
            <p className="text-[11px] text-[#64748B] mt-0.5">
              Phạm vi thời gian Bước 1:{' '}
              <strong className="text-[#172B3A]">
                {formatVnDate(step1Range.startDateStr)} → {formatVnDate(step1Range.endDateStr)}
              </strong>{' '}
              (chỉ có thể thu hẹp, không mở rộng ngoài dữ liệu đã quét)
            </p>
          </div>
          <button
            type="button"
            onClick={resetAllFilters}
            className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-[#64748B] hover:text-[#172B3A] hover:bg-slate-50 inline-flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Đặt lại bộ lọc</span>
          </button>
        </div>

        {/* Prominent Quick Search */}
        <div className="relative">
          <Search className="h-4.5 w-4.5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={filters.searchTerm}
            onChange={(e) => updateFilters({ searchTerm: e.target.value })}
            placeholder="Tìm kiếm theo tên, email, khoa/phòng, biểu mẫu hoặc nội dung phản hồi..."
            className="w-full min-h-[44px] pl-10 pr-10 py-2 border border-slate-300 focus:border-[#0F766E] rounded-xl bg-[#F8FAFC] focus:bg-white text-xs sm:text-sm text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
          />
          {filters.searchTerm && (
            <button
              type="button"
              onClick={() => updateFilters({ searchTerm: '' })}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              title="Xóa từ khóa"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Multi-facet Filter Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {/* A. Multi-select Department */}
          <div className="relative">
            <label className="font-semibold text-[#64748B] block mb-1 flex items-center gap-1">
              <Building2 className="h-3.5 w-3.5" /> Khoa / Phòng
            </label>
            <button
              type="button"
              onClick={() => {
                setShowDeptPopover((p) => !p);
                setShowFormPopover(false);
              }}
              className="w-full min-h-[38px] px-3 py-1.5 border border-slate-200 rounded-xl bg-[#F8FAFC] text-left font-semibold text-[#172B3A] flex items-center justify-between gap-2 cursor-pointer"
            >
              <span className="truncate">
                {filters.selectedDepartments.length === 0
                  ? `Tất cả khoa/phòng (${options.departments.length})`
                  : `Đã chọn ${filters.selectedDepartments.length} khoa/phòng`}
              </span>
              <span className="text-[10px] text-[#0F766E]">▼</span>
            </button>
            {showDeptPopover && (
              <div className="absolute z-30 mt-1 w-full bg-white border border-slate-200 rounded-xl shadow-lg p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <input
                    type="text"
                    value={deptSearch}
                    onChange={(e) => setDeptSearch(e.target.value)}
                    placeholder="Tìm khoa/phòng..."
                    className="flex-1 px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setShowDeptPopover(false)}
                    className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="flex items-center gap-3 text-[11px]">
                  <button
                    type="button"
                    onClick={() => updateFilters({ selectedDepartments: [] })}
                    className="font-semibold text-[#0F766E] hover:underline cursor-pointer"
                  >
                    Chọn tất cả
                  </button>
                  <button
                    type="button"
                    onClick={() => updateFilters({ selectedDepartments: options.departments })}
                    className="font-semibold text-slate-600 hover:underline cursor-pointer"
                  >
                    Tích hết ({options.departments.length})
                  </button>
                </div>
                <div className="max-h-48 overflow-y-auto space-y-1 scrollbar-thin">
                  {visibleDepts.map((d) => (
                    <label
                      key={d}
                      className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-50 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={filters.selectedDepartments.includes(d)}
                        onChange={() => toggleDept(d)}
                        className="h-3.5 w-3.5 accent-[#0F766E] shrink-0"
                      />
                      <span className="truncate text-[#172B3A]">{d}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* B. Multi-select Forms */}
          <div className="relative">
            <label className="font-semibold text-[#64748B] block mb-1 flex items-center gap-1">
              <FileText className="h-3.5 w-3.5" /> Biểu mẫu
            </label>
            <button
              type="button"
              onClick={() => {
                setShowFormPopover((p) => !p);
                setShowDeptPopover(false);
              }}
              className="w-full min-h-[38px] px-3 py-1.5 border border-slate-200 rounded-xl bg-[#F8FAFC] text-left font-semibold text-[#172B3A] flex items-center justify-between gap-2 cursor-pointer"
            >
              <span className="truncate">
                {filters.selectedFormIds.length === 0
                  ? `Tất cả biểu mẫu (${options.forms.length})`
                  : `Đã chọn ${filters.selectedFormIds.length} biểu mẫu`}
              </span>
              <span className="text-[10px] text-[#0F766E]">▼</span>
            </button>
            {showFormPopover && (
              <div className="absolute z-30 mt-1 w-full sm:w-80 bg-white border border-slate-200 rounded-xl shadow-lg p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <input
                    type="text"
                    value={formSearch}
                    onChange={(e) => setFormSearch(e.target.value)}
                    placeholder="Tìm biểu mẫu..."
                    className="flex-1 px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setShowFormPopover(false)}
                    className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="flex items-center gap-3 text-[11px]">
                  <button
                    type="button"
                    onClick={() => updateFilters({ selectedFormIds: [] })}
                    className="font-semibold text-[#0F766E] hover:underline cursor-pointer"
                  >
                    Tất cả biểu mẫu
                  </button>
                </div>
                <div className="max-h-48 overflow-y-auto space-y-1 scrollbar-thin">
                  {visibleForms.map((f) => (
                    <label
                      key={f.formId}
                      className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-50 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={filters.selectedFormIds.includes(f.formId)}
                        onChange={() => toggleForm(f.formId)}
                        className="h-3.5 w-3.5 accent-[#0F766E] shrink-0"
                      />
                      <span className="truncate text-[#172B3A]" title={f.title}>
                        {f.title}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* C. Email filter (searchable datalist) */}
          <div>
            <label className="font-semibold text-[#64748B] block mb-1 flex items-center gap-1">
              <Mail className="h-3.5 w-3.5" /> Email phản hồi
            </label>
            <input
              type="text"
              list="step2-email-options"
              value={filters.emailQuery}
              onChange={(e) => updateFilters({ emailQuery: e.target.value })}
              placeholder={options.emails.length > 0 ? 'Tất cả hoặc gõ email...' : 'Không có cột email'}
              className="w-full min-h-[38px] px-3 py-1.5 border border-slate-200 rounded-xl bg-[#F8FAFC] focus:bg-white text-[#172B3A]"
            />
            <datalist id="step2-email-options">
              {options.emails.map((em) => (
                <option key={em} value={em} />
              ))}
            </datalist>
          </div>

          {/* D. Evaluator filter */}
          <div>
            <label className="font-semibold text-[#64748B] block mb-1 flex items-center gap-1">
              <UserCheck className="h-3.5 w-3.5" /> Người đánh giá
            </label>
            <input
              type="text"
              list="step2-evaluator-options"
              value={filters.evaluatorQuery}
              onChange={(e) => updateFilters({ evaluatorQuery: e.target.value })}
              placeholder={
                options.evaluators.length > 0 ? 'Tất cả hoặc gõ tên...' : 'Không có cột người đánh giá'
              }
              className="w-full min-h-[38px] px-3 py-1.5 border border-slate-200 rounded-xl bg-[#F8FAFC] focus:bg-white text-[#172B3A]"
            />
            <datalist id="step2-evaluator-options">
              {options.evaluators.map((ev) => (
                <option key={ev} value={ev} />
              ))}
            </datalist>
          </div>

          {/* E. Employee filter */}
          <div>
            <label className="font-semibold text-[#64748B] block mb-1 flex items-center gap-1">
              <Users className="h-3.5 w-3.5" /> Người được đánh giá
            </label>
            <input
              type="text"
              list="step2-employee-options"
              value={filters.employeeQuery}
              onChange={(e) => updateFilters({ employeeQuery: e.target.value })}
              placeholder={
                options.employees.length > 0 ? 'Tất cả hoặc gõ tên...' : 'Không có cột người được đánh giá'
              }
              className="w-full min-h-[38px] px-3 py-1.5 border border-slate-200 rounded-xl bg-[#F8FAFC] focus:bg-white text-[#172B3A]"
            />
            <datalist id="step2-employee-options">
              {options.employees.map((ep) => (
                <option key={ep} value={ep} />
              ))}
            </datalist>
          </div>

          {/* F. Narrow date range (clamped within Step 1) */}
          <div>
            <label className="font-semibold text-[#64748B] block mb-1">Thu hẹp từ ngày</label>
            <input
              type="date"
              min={step1Range.startDateStr}
              max={step1Range.endDateStr}
              value={filters.narrowStart}
              onChange={(e) => handleNarrowStartChange(e.target.value)}
              className="w-full min-h-[38px] px-3 py-1.5 border border-slate-200 rounded-xl bg-white text-[#172B3A]"
            />
          </div>
          <div>
            <label className="font-semibold text-[#64748B] block mb-1">Thu hẹp đến ngày</label>
            <input
              type="date"
              min={step1Range.startDateStr}
              max={step1Range.endDateStr}
              value={filters.narrowEnd}
              onChange={(e) => handleNarrowEndChange(e.target.value)}
              className="w-full min-h-[38px] px-3 py-1.5 border border-slate-200 rounded-xl bg-white text-[#172B3A]"
            />
          </div>

          {/* Sort order */}
          <div>
            <label className="font-semibold text-[#64748B] block mb-1">Sắp xếp thời gian</label>
            <button
              type="button"
              onClick={() => updateFilters({ sortOrder: filters.sortOrder === 'desc' ? 'asc' : 'desc' })}
              className="w-full min-h-[38px] px-3 py-1.5 border border-slate-200 rounded-xl bg-[#F8FAFC] hover:bg-slate-100 font-semibold text-[#172B3A] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {filters.sortOrder === 'desc' ? (
                <>
                  <ArrowDown className="h-3.5 w-3.5 text-[#0F766E]" /> Mới nhất trước
                </>
              ) : (
                <>
                  <ArrowUp className="h-3.5 w-3.5 text-[#0F766E]" /> Cũ nhất trước
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Dynamic Stats Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 text-xs">
        <div className="bg-white rounded-xl border border-slate-200 p-3">
          <p className="text-[11px] text-[#64748B]">Tổng đã thu thập</p>
          <p className="font-display font-bold text-lg text-[#172B3A] tabular-nums">
            {allCollectedResponses.length}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3">
          <p className="text-[11px] text-[#64748B]">Sau khi lọc</p>
          <p className="font-display font-bold text-lg text-[#2563EB] tabular-nums">
            {filteredResponses.length}
          </p>
        </div>
        <div className="bg-[#F0FDFA] rounded-xl border border-[#99F6E4] p-3">
          <p className="text-[11px] font-semibold text-[#0F766E]">Đã chọn đưa vào BC</p>
          <p className="font-display font-bold text-lg text-[#0F766E] tabular-nums">
            {selectedInFilterCount}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3">
          <p className="text-[11px] text-[#64748B]">Khoa/phòng</p>
          <p className="font-display font-bold text-lg text-[#172B3A] tabular-nums">
            {filteredStats.deptCount}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3">
          <p className="text-[11px] text-[#64748B]">Biểu mẫu</p>
          <p className="font-display font-bold text-lg text-[#172B3A] tabular-nums">
            {filteredStats.formCount}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3">
          <p className="text-[11px] text-[#64748B]">Người đánh giá</p>
          <p className="font-display font-bold text-lg text-[#172B3A] tabular-nums">
            {filteredStats.evaluatorCount}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3">
          <p className="text-[11px] text-[#64748B]">Người được ĐG</p>
          <p className="font-display font-bold text-lg text-[#172B3A] tabular-nums">
            {filteredStats.employeeCount}
          </p>
        </div>
      </div>

      {/* Warning if some selected responses are currently hidden by active filter */}
      {selectedOutsideFilterCount > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span className="flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              Có <strong>{selectedOutsideFilterCount}</strong> phản hồi đã đánh dấu nhưng hiện nằm ngoài bộ lọc. Hệ thống{' '}
              <strong>sẽ KHÔNG đưa</strong> chúng vào báo cáo Bước 3 (chỉ dùng {selectedInFilterCount} phản hồi thuộc kết quả lọc).
            </span>
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={keepOnlyInFilter}
              className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold cursor-pointer"
            >
              Loại bỏ {selectedOutsideFilterCount} mục ngoài lọc
            </button>
          </div>
        </div>
      )}

      {/* Selection Toolbar + Paginated Data Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-[var(--shadow-card)] overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={selectAllFiltered}
              disabled={filteredResponses.length === 0}
              className="min-h-[34px] px-3 py-1 rounded-lg bg-[#0F766E] hover:bg-[#0D5E58] text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:bg-slate-300"
            >
              <CheckSquare className="h-3.5 w-3.5" />
              <span>Chọn tất cả kết quả lọc ({filteredResponses.length})</span>
            </button>
            <button
              type="button"
              onClick={selectCurrentPage}
              disabled={pageRows.length === 0}
              className="min-h-[34px] px-3 py-1 rounded-lg bg-[#F0FDFA] border border-[#99F6E4] text-[#0F766E] font-semibold cursor-pointer disabled:opacity-50"
            >
              Chọn trang này ({pageRows.length})
            </button>
            <button
              type="button"
              onClick={deselectCurrentPage}
              disabled={pageRows.length === 0}
              className="min-h-[34px] px-3 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[#172B3A] font-semibold cursor-pointer disabled:opacity-50"
            >
              Bỏ chọn trang này
            </button>
            <button
              type="button"
              onClick={clearAllSelection}
              disabled={selectedUids.size === 0 || isDeleting}
              className="min-h-[34px] px-3 py-1 rounded-lg border border-slate-200 text-slate-600 hover:text-red-600 hover:border-red-200 font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <Square className="h-3.5 w-3.5" />
              <span>Bỏ chọn tất cả</span>
            </button>
            {onRequestDeleteResponses && (
              <button
                type="button"
                onClick={() => {
                  const toDelete = filteredResponses.filter((r) => selectedUids.has(r.uid));
                  if (toDelete.length > 0) onRequestDeleteResponses(toDelete);
                }}
                disabled={selectedInFilterCount === 0 || isDeleting}
                className="min-h-[34px] px-3 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed shadow-xs"
                title="Xóa vĩnh viễn các phản hồi đang được tích chọn trong kết quả lọc hiện tại"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Xóa đã chọn ({selectedInFilterCount})</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 text-[#64748B] shrink-0">
            <span>Hiển thị</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setCurrentPage(1);
              }}
              className="px-2 py-1 border border-slate-200 rounded-lg bg-[#F8FAFC] font-semibold text-[#172B3A]"
            >
              {[10, 25, 50, 100].map((n) => (
                <option key={n} value={n}>
                  {n} dòng
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs min-w-[980px]">
            <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-3 w-10">
                  <input
                    type="checkbox"
                    checked={allPageSelected}
                    onChange={(e) => (e.target.checked ? selectCurrentPage() : deselectCurrentPage())}
                    className="h-4 w-4 accent-[#0F766E] cursor-pointer"
                    title="Chọn / bỏ chọn toàn bộ trang hiện tại"
                  />
                </th>
                <th className="py-2.5 px-2 w-12">STT</th>
                <th className="py-2.5 px-3 w-36">Thời gian phản hồi</th>
                <th className="py-2.5 px-3 w-48">Biểu mẫu</th>
                <th className="py-2.5 px-3 w-36">Khoa/phòng</th>
                <th className="py-2.5 px-3 w-44">Email phản hồi</th>
                <th className="py-2.5 px-3 w-36">Người đánh giá</th>
                <th className="py-2.5 px-3 w-36">Người được ĐG</th>
                <th className="py-2.5 px-3">Nội dung</th>
                <th className="py-2.5 px-3 w-28 text-center">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pageRows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-12 text-center text-[#64748B]">
                    Không có phản hồi nào khớp với bộ lọc hiện tại. Hãy thử xóa bớt từ khóa hoặc đặt lại bộ lọc.
                  </td>
                </tr>
              ) : (
                pageRows.map((r, idx) => {
                  const checked = selectedUids.has(r.uid);
                  const preview = getContentPreview(r);
                  return (
                    <tr
                      key={r.uid}
                      className={`transition-colors ${
                        checked ? 'bg-[#F0FDFA]/70 hover:bg-[#CCFBF1]/40' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-2.5 px-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleOneRow(r.uid)}
                          className="h-4 w-4 accent-[#0F766E] cursor-pointer"
                        />
                      </td>
                      <td className="py-2.5 px-2 font-mono text-[#64748B]">{pageStart + idx + 1}</td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-[#172B3A] whitespace-nowrap">
                        {formatResponseTime(r)}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-[#172B3A]">
                        <span className="line-clamp-2" title={r.formTitle}>
                          {r.formTitle}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-medium ${
                            r.departmentIdentified
                              ? 'bg-slate-100 text-[#172B3A]'
                              : 'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {r.department}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-[#64748B] truncate max-w-[180px]" title={r.respondentEmail}>
                        {r.respondentEmail || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-[#172B3A]">{r.evaluator || '—'}</td>
                      <td className="py-2.5 px-3 text-[#172B3A]">{r.employee || '—'}</td>
                      <td className="py-2.5 px-3 text-[#64748B] max-w-[240px]">
                        <span className="line-clamp-2" title={preview}>
                          {preview}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDetailItem(r)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:border-[#0F766E] hover:text-[#0F766E] font-semibold cursor-pointer"
                            title="Xem chi tiết phản hồi"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>Xem</span>
                          </button>
                          {onRequestDeleteResponses && (
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => onRequestDeleteResponses([r])}
                              className="inline-flex items-center justify-center p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-red-600 hover:border-red-200 hover:bg-red-50 cursor-pointer disabled:opacity-40"
                              title="Xóa phản hồi này"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        <div className="px-4 py-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#64748B]">
          <span>
            Đang xem{' '}
            <strong className="text-[#172B3A]">
              {filteredResponses.length === 0 ? 0 : pageStart + 1}–
              {Math.min(pageStart + pageSize, filteredResponses.length)}
            </strong>{' '}
            / <strong className="text-[#172B3A]">{filteredResponses.length}</strong> phản hồi phù hợp
          </span>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="px-2 font-mono font-semibold text-[#172B3A]">
              Trang {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Step Navigation */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-[var(--shadow-card)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackToStep1}
          className="min-h-[42px] px-5 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-[#172B3A] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>QUAY LẠI BƯỚC 1</span>
        </button>

        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          {selectedInFilterCount === 0 && (
            <span className="text-xs font-semibold text-amber-700">
              Vui lòng chọn ít nhất 1 phản hồi để chuyển sang Bước 3.
            </span>
          )}
          <button
            type="button"
            disabled={selectedInFilterCount === 0}
            onClick={onProceedToStep3}
            className="min-h-[42px] px-6 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:bg-slate-300 shadow-sm"
          >
            <span>TIẾP TỤC ĐẾN BƯỚC 3 ({selectedInFilterCount} đã chọn)</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Detail Modal */}
      {detailItem && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          onClick={() => setDetailItem(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
              <div className="space-y-0.5 min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#0F766E]">
                  Chi tiết phản hồi
                </p>
                <h5 className="font-display font-bold text-base text-[#172B3A]">
                  {detailItem.formTitle}
                </h5>
                <p className="text-xs text-[#64748B] font-mono">
                  {formatResponseTime(detailItem)} • ID: {detailItem.responseId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailItem(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs scrollbar-thin">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-[#F8FAFC] p-3.5 rounded-xl border border-slate-200">
                <p>
                  <span className="text-[#64748B]">Khoa/phòng:</span>{' '}
                  <strong className="text-[#172B3A]">{detailItem.department}</strong>
                </p>
                <p>
                  <span className="text-[#64748B]">Email:</span>{' '}
                  <strong className="text-[#172B3A]">{detailItem.respondentEmail || '—'}</strong>
                </p>
                <p>
                  <span className="text-[#64748B]">Người đánh giá:</span>{' '}
                  <strong className="text-[#172B3A]">{detailItem.evaluator || '—'}</strong>
                </p>
                <p>
                  <span className="text-[#64748B]">Người được đánh giá:</span>{' '}
                  <strong className="text-[#172B3A]">{detailItem.employee || '—'}</strong>
                </p>
                {detailItem.score !== null && (
                  <p>
                    <span className="text-[#64748B]">Điểm số:</span>{' '}
                    <strong className="text-[#0F766E]">
                      {detailItem.score}
                      {detailItem.maxScore ? ` / ${detailItem.maxScore}` : ''}
                    </strong>
                  </p>
                )}
              </div>

              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {Object.entries(detailItem.answersByHeader).map(([question, answer]) => (
                  <div key={question} className="p-3 space-y-1">
                    <p className="font-semibold text-[#64748B]">{question}</p>
                    <p className="text-[#172B3A] whitespace-pre-wrap break-words">
                      {answer || <span className="italic text-slate-400">(Để trống)</span>}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Step2FilterSelectPanel;
