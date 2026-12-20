/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownRight,
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  Building2,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  History,
  Loader2,
  Minus,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  ALL_CHART_META,
  AiHospitalAnalysisResult,
  HospitalAnalyticsFilter,
  HospitalAnalyticsResult,
  HospitalChartId,
  HospitalReportConfig,
  SavedHospitalReport,
  TrendGranularity,
} from '../../lib/hospitalAnalyticsTypes';
import HospitalChartsPanel from './HospitalChartsPanel';
import HospitalReportPreview from './HospitalReportPreview';

export const REPORT_TYPE_OPTIONS = [
  { id: 'comprehensive', label: 'Báo cáo tổng hợp toàn diện' },
  { id: 'by_department', label: 'Báo cáo theo khoa/phòng' },
  { id: 'by_form', label: 'Báo cáo theo từng biểu mẫu' },
  { id: 'by_evaluator', label: 'Báo cáo theo người đánh giá' },
  { id: 'by_employee', label: 'Báo cáo theo người được đánh giá' },
  { id: 'compare_departments', label: 'Báo cáo so sánh giữa các khoa/phòng' },
  { id: 'compare_periods', label: 'Báo cáo so sánh giữa các kỳ' },
  { id: 'qualitative_feedback', label: 'Báo cáo phân tích ý kiến và kiến nghị' },
  { id: 'quality_overall', label: 'Báo cáo đánh giá chất lượng tổng hợp' },
] as const;

export const REPORT_CONTENT_OPTIONS = [
  { id: 'overview', label: 'Tổng quan kết quả' },
  { id: 'response_stats', label: 'Thống kê số lượng phản hồi' },
  { id: 'score_analysis', label: 'Phân tích điểm đánh giá' },
  { id: 'dept_analysis', label: 'Phân tích theo khoa/phòng' },
  { id: 'form_analysis', label: 'Phân tích theo biểu mẫu' },
  { id: 'evaluator_analysis', label: 'Phân tích theo người đánh giá' },
  { id: 'employee_analysis', label: 'Phân tích theo người được đánh giá' },
  { id: 'comparisons', label: 'So sánh và đánh giá' },
  { id: 'feedback_analysis', label: 'Phân tích ý kiến phản hồi' },
  { id: 'limitations', label: 'Nhận diện hạn chế' },
  { id: 'recommendations', label: 'Đề xuất giải pháp cải tiến' },
  { id: 'conclusion', label: 'Kết luận và kiến nghị' },
] as const;

type Step3InnerTab = 'config' | 'charts' | 'breakdown' | 'ai' | 'report' | 'history';

interface Step3ReportBuilderPanelProps {
  dateRangeLabel: string;
  totalCollectedCount: number;
  filteredCount: number;
  selectedCount: number;
  selectedDepartments: string[];
  selectedFormsTitles: string[];
  evaluatorCount: number;
  employeeCount: number;
  analytics: HospitalAnalyticsResult;
  selectedReportTypes: string[];
  onToggleReportType: (id: string) => void;
  selectedContentSections: string[];
  onToggleContentSection: (id: string) => void;
  includedCharts: HospitalChartId[];
  onToggleChart: (id: HospitalChartId) => void;
  onRegisterChartContainer: (id: HospitalChartId, el: HTMLDivElement | null) => void;
  granularity: TrendGranularity;
  onChangeGranularity: (g: TrendGranularity) => void;
  comparisonMode: HospitalAnalyticsFilter['comparisonMode'];
  onChangeComparisonMode: (m: HospitalAnalyticsFilter['comparisonMode']) => void;
  passThresholdInput: string;
  onChangePassThresholdInput: (val: string) => void;
  reportConfig: HospitalReportConfig;
  onUpdateReportConfig: (patch: Partial<HospitalReportConfig>) => void;
  aiAnalysis: AiHospitalAnalysisResult | null;
  onUpdateAiAnalysis: (next: AiHospitalAnalysisResult) => void;
  isGeneratingAi: boolean;
  regeneratingSection: string | null;
  aiError: string | null;
  onDismissAiError: () => void;
  onGenerateFullAiReport: () => Promise<void>;
  onRegenerateSection: (
    section:
      | 'executiveSummary'
      | 'overallAssessment'
      | 'criteriaAssessments'
      | 'anomalies'
      | 'qualitativeSynthesis'
      | 'improvementPlans'
      | 'conclusion'
  ) => void;
  onSaveVersion: () => void;
  onExportWord: () => Promise<void>;
  onExportPdf: () => Promise<void>;
  onExportExcel: () => void;
  isExporting: 'word' | 'pdf' | null;
  savedReports: SavedHospitalReport[];
  onRestoreSavedReport: (r: SavedHospitalReport) => void;
  onDeleteSavedReport: (id: string) => void;
  onBackToStep2: () => void;
  activeTab: Step3InnerTab;
  onChangeActiveTab: (tab: Step3InnerTab) => void;
}

export const Step3ReportBuilderPanel: React.FC<Step3ReportBuilderPanelProps> = ({
  dateRangeLabel,
  totalCollectedCount,
  filteredCount,
  selectedCount,
  selectedDepartments,
  selectedFormsTitles,
  evaluatorCount,
  employeeCount,
  analytics,
  selectedReportTypes,
  onToggleReportType,
  selectedContentSections,
  onToggleContentSection,
  includedCharts,
  onToggleChart,
  onRegisterChartContainer,
  granularity,
  onChangeGranularity,
  comparisonMode,
  onChangeComparisonMode,
  passThresholdInput,
  onChangePassThresholdInput,
  reportConfig,
  onUpdateReportConfig,
  aiAnalysis,
  onUpdateAiAnalysis,
  isGeneratingAi,
  regeneratingSection,
  aiError,
  onDismissAiError,
  onGenerateFullAiReport,
  onRegenerateSection,
  onSaveVersion,
  onExportWord,
  onExportPdf,
  onExportExcel,
  isExporting,
  savedReports,
  onRestoreSavedReport,
  onDeleteSavedReport,
  onBackToStep2,
  activeTab,
  onChangeActiveTab,
}) => {
  const [compareIds, setCompareIds] = useState<[string, string]>(['', '']);

  // Check real data eligibility for each chart type
  const chartEligibility = useMemo(() => {
    const map: Record<HospitalChartId, { eligible: boolean; reason?: string }> = {
      formCountBar: {
        eligible: analytics.forms.some((f) => f.validInRange > 0),
        reason: 'Chưa có phản hồi nào theo biểu mẫu',
      },
      deptPie: {
        eligible: analytics.departments.length > 0,
        reason: 'Chưa có dữ liệu khoa/phòng',
      },
      trendLine: {
        eligible: analytics.trendSeries.length >= 1,
        reason: 'Chưa có mốc thời gian hợp lệ',
      },
      criteriaAvgBar: {
        eligible: analytics.criteria.some((c) => c.normalizedAvg100 !== null),
        reason: 'Chưa có tiêu chí định lượng/điểm',
      },
      deptCompareHorizBar: {
        eligible: analytics.departments.some((d) => d.avgScore100 !== null || d.responseCount > 0),
        reason: 'Chưa có dữ liệu so sánh khoa/phòng',
      },
      criteriaRadar: {
        eligible: analytics.criteria.filter((c) => c.normalizedAvg100 !== null).length >= 3,
        reason: 'Cần tối thiểu 3 tiêu chí có điểm để vẽ Radar',
      },
      periodCompareGroupedBar: {
        eligible: analytics.periodComparisons.some(
          (p) => p.currentValue !== null && p.previousValue !== null
        ),
        reason: 'Chưa đủ dữ liệu so sánh kỳ trước',
      },
      improvementLine: {
        eligible: analytics.trendSeries.filter((p) => p.avgScore100 !== null).length >= 2,
        reason: 'Cần ≥ 2 mốc thời gian có điểm số',
      },
      scoreDistBar: {
        eligible: analytics.scoreDistribution.some((b) => b.count > 0),
        reason: 'Các biểu mẫu đã chọn không có điểm số chuẩn',
      },
      issuePareto: {
        eligible: analytics.paretoIssues.length > 0,
        reason: 'Chưa có tiêu chí "Không đạt" để vẽ Pareto',
      },
    };
    return map;
  }, [analytics]);

  const fmtVal = (v: number | null, suffix = '') =>
    v === null || v === undefined ? '—' : `${Number(v.toFixed(1))}${suffix}`;

  const compareA = savedReports.find((r) => r.id === compareIds[0]);
  const compareB = savedReports.find((r) => r.id === compareIds[1]);

  return (
    <div className="space-y-5">
      {/* Input Data Summary Banner */}
      <div className="bg-[#101B2D] text-white rounded-2xl p-5 shadow-[var(--shadow-card)] space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
          <div className="space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#5EEAD4]">
              Bước 3 • Dữ liệu đầu vào đã khóa từ Bước 2
            </p>
            <h4 className="font-display font-bold text-base sm:text-lg leading-snug">
              Xây dựng báo cáo AI từ đúng {selectedCount} phản hồi đã lựa chọn
            </h4>
            <p className="text-xs text-slate-300">
              Khoảng thời gian: <strong className="text-white">{dateRangeLabel}</strong> • Không sử dụng bất kỳ phản hồi nào ngoài danh sách Bước 2
            </p>
          </div>
          <button
            type="button"
            onClick={onBackToStep2}
            className="min-h-[38px] px-4 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 self-start cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Quay lại Bước 2 điều chỉnh</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
          <div className="bg-slate-800/80 border border-slate-700 rounded-xl p-3">
            <p className="text-[11px] text-slate-300">Tổng đã thu thập</p>
            <p className="font-mono font-bold text-lg text-white">{totalCollectedCount}</p>
          </div>
          <div className="bg-slate-800/80 border border-slate-700 rounded-xl p-3">
            <p className="text-[11px] text-slate-300">Sau bộ lọc B2</p>
            <p className="font-mono font-bold text-lg text-white">{filteredCount}</p>
          </div>
          <div className="bg-[#0F766E]/40 border border-[#5EEAD4]/50 rounded-xl p-3">
            <p className="text-[11px] text-[#99F6E4] font-semibold">Đã chọn lập BC</p>
            <p className="font-mono font-bold text-lg text-[#5EEAD4]">{selectedCount}</p>
          </div>
          <div className="bg-slate-800/80 border border-slate-700 rounded-xl p-3">
            <p className="text-[11px] text-slate-300">Khoa / phòng</p>
            <p className="font-mono font-bold text-lg text-white">{selectedDepartments.length}</p>
          </div>
          <div className="bg-slate-800/80 border border-slate-700 rounded-xl p-3">
            <p className="text-[11px] text-slate-300">Người đánh giá</p>
            <p className="font-mono font-bold text-lg text-white">{evaluatorCount}</p>
          </div>
          <div className="bg-slate-800/80 border border-slate-700 rounded-xl p-3">
            <p className="text-[11px] text-slate-300">Người được ĐG</p>
            <p className="font-mono font-bold text-lg text-white">{employeeCount}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-[11px] text-slate-300">
          <p className="bg-slate-800/50 rounded-lg px-3 py-2 border border-slate-700/70">
            <span className="font-semibold text-white">Biểu mẫu ({selectedFormsTitles.length}): </span>
            {selectedFormsTitles.slice(0, 4).join('; ')}
            {selectedFormsTitles.length > 4 && ` và ${selectedFormsTitles.length - 4} biểu mẫu khác`}
          </p>
          <p className="bg-slate-800/50 rounded-lg px-3 py-2 border border-slate-700/70">
            <span className="font-semibold text-white">Khoa/phòng ({selectedDepartments.length}): </span>
            {selectedDepartments.slice(0, 5).join(', ')}
            {selectedDepartments.length > 5 && ` và ${selectedDepartments.length - 5} khoa/phòng khác`}
          </p>
        </div>
      </div>

      {/* KPI Strip from Selected Responses */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {analytics.periodComparisons.map((m) => (
          <div
            key={m.key}
            className="bg-white rounded-2xl border border-slate-200 p-4 shadow-[var(--shadow-card)] space-y-1.5"
          >
            <p className="text-xs font-semibold text-[#64748B] truncate">{m.label}</p>
            <p className="font-display font-bold text-2xl text-[#172B3A] tabular-nums">
              {m.currentValue === null ? '—' : `${Number(m.currentValue.toFixed(1))}`}
              {m.currentValue !== null && (
                <span className="text-xs font-sans font-medium text-[#64748B] ml-1">{m.unit}</span>
              )}
            </p>
            <p
              className={`text-[11px] font-semibold flex items-center gap-1 ${
                m.trend === 'up'
                  ? 'text-emerald-700'
                  : m.trend === 'down'
                  ? 'text-red-600'
                  : 'text-[#64748B]'
              }`}
            >
              {m.trend === 'up' && <ArrowUpRight className="h-3.5 w-3.5" />}
              {m.trend === 'down' && <ArrowDownRight className="h-3.5 w-3.5" />}
              {m.trend === 'stable' && <Minus className="h-3.5 w-3.5" />}
              <span className="truncate">{m.statusNote}</span>
            </p>
          </div>
        ))}
      </div>

      {/* Error Notice */}
      {aiError && (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-4 text-xs sm:text-sm text-red-800 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2">
            <AlertCircle className="h-4.5 w-4.5 shrink-0 mt-0.5" />
            <span>{aiError}</span>
          </div>
          <button type="button" onClick={onDismissAiError} className="font-bold underline shrink-0 cursor-pointer">
            Đóng
          </button>
        </div>
      )}

      {/* Sub-tabs for Step 3 */}
      <div className="bg-white rounded-2xl border border-slate-200 p-2 shadow-[var(--shadow-card)] flex flex-wrap gap-1.5">
        {[
          { id: 'config', label: 'Tùy chọn & Tạo báo cáo AI', icon: <SlidersHorizontal className="h-4 w-4" /> },
          { id: 'report', label: 'Xem trước & Xuất báo cáo', icon: <FileText className="h-4 w-4" /> },
          { id: 'charts', label: 'Biểu đồ tương tác', icon: <BarChart3 className="h-4 w-4" /> },
          { id: 'breakdown', label: 'Bảng số liệu chi tiết', icon: <Building2 className="h-4 w-4" /> },
          { id: 'ai', label: 'Nhận xét AI chuyên sâu', icon: <Sparkles className="h-4 w-4" /> },
          { id: 'history', label: `Lịch sử (${savedReports.length})`, icon: <History className="h-4 w-4" /> },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onChangeActiveTab(t.id as Step3InnerTab)}
            className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === t.id
                ? 'bg-[#0F766E] text-white'
                : 'text-[#64748B] hover:text-[#172B3A] hover:bg-slate-100'
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* TAB: REPORT OPTIONS & GENERATE */}
      {activeTab === 'config' && (
        <div className="space-y-4">
          {/* 1. Report Types */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-[var(--shadow-card)] space-y-3">
            <h5 className="font-display font-bold text-sm text-[#172B3A]">
              1. Lựa chọn loại báo cáo (có thể chọn nhiều)
            </h5>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
              {REPORT_TYPE_OPTIONS.map((opt) => {
                const checked = selectedReportTypes.includes(opt.id);
                return (
                  <label
                    key={opt.id}
                    className={`flex items-center gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                      checked
                        ? 'bg-[#F0FDFA] border-[#0F766E] text-[#0F766E] font-semibold'
                        : 'bg-[#F8FAFC] border-slate-200 text-[#172B3A] hover:border-slate-300'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => onToggleReportType(opt.id)}
                      className="h-4 w-4 accent-[#0F766E] shrink-0"
                    />
                    <span>{opt.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* 2. Content Sections */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-[var(--shadow-card)] space-y-3">
            <h5 className="font-display font-bold text-sm text-[#172B3A]">
              2. Tùy chọn nội dung đưa vào báo cáo
            </h5>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
              {REPORT_CONTENT_OPTIONS.map((opt) => {
                const checked = selectedContentSections.includes(opt.id);
                return (
                  <label
                    key={opt.id}
                    className={`flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer ${
                      checked
                        ? 'bg-[#F0FDFA] border-[#14B8A6] text-[#172B3A] font-medium'
                        : 'bg-[#F8FAFC] border-slate-200 text-[#64748B]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => onToggleContentSection(opt.id)}
                      className="h-3.5 w-3.5 accent-[#0F766E] shrink-0"
                    />
                    <span>{opt.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* 3. Chart Selection + Analysis Controls */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 p-5 shadow-[var(--shadow-card)] space-y-3">
              <h5 className="font-display font-bold text-sm text-[#172B3A]">
                3. Tùy chọn biểu đồ đưa vào báo cáo
              </h5>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                {ALL_CHART_META.map((c) => {
                  const elig = chartEligibility[c.id];
                  const checked = includedCharts.includes(c.id) && elig.eligible;
                  return (
                    <label
                      key={c.id}
                      className={`flex items-start gap-2.5 p-2.5 rounded-xl border ${
                        !elig.eligible
                          ? 'bg-slate-50 border-slate-200/70 opacity-65 cursor-not-allowed'
                          : checked
                          ? 'bg-[#F0FDFA] border-[#14B8A6] cursor-pointer'
                          : 'bg-[#F8FAFC] border-slate-200 cursor-pointer'
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={!elig.eligible}
                        checked={checked}
                        onChange={() => elig.eligible && onToggleChart(c.id)}
                        className="h-3.5 w-3.5 accent-[#0F766E] shrink-0 mt-0.5"
                      />
                      <span className="min-w-0">
                        <span className="font-medium text-[#172B3A] block">{c.title}</span>
                        {!elig.eligible && (
                          <span className="text-[10px] text-amber-700 block">{elig.reason}</span>
                        )}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-5 shadow-[var(--shadow-card)] space-y-3 text-xs">
              <h5 className="font-display font-bold text-sm text-[#172B3A]">
                Tham số tính toán bổ sung
              </h5>
              <div>
                <label className="font-semibold text-[#64748B] block mb-1">Chu kỳ biểu đồ xu hướng</label>
                <select
                  value={granularity}
                  onChange={(e) => onChangeGranularity(e.target.value as TrendGranularity)}
                  className="w-full min-h-[38px] px-3 py-1.5 border border-slate-200 rounded-xl bg-[#F8FAFC]"
                >
                  <option value="day">Theo ngày</option>
                  <option value="week">Theo tuần</option>
                  <option value="month">Theo tháng</option>
                  <option value="quarter">Theo quý</option>
                  <option value="year">Theo năm</option>
                </select>
              </div>
              <div>
                <label className="font-semibold text-[#64748B] block mb-1">Kỳ so sánh</label>
                <select
                  value={comparisonMode}
                  onChange={(e) =>
                    onChangeComparisonMode(e.target.value as HospitalAnalyticsFilter['comparisonMode'])
                  }
                  className="w-full min-h-[38px] px-3 py-1.5 border border-slate-200 rounded-xl bg-[#F8FAFC]"
                >
                  <option value="auto_previous">Khoảng tương đương liền trước</option>
                  <option value="prev_month">Tháng trước</option>
                  <option value="prev_quarter">Quý trước</option>
                  <option value="prev_year">Năm trước</option>
                </select>
              </div>
              <div>
                <label className="font-semibold text-[#64748B] block mb-1">
                  Ngưỡng điểm Đạt (%, tùy chọn)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={passThresholdInput}
                  onChange={(e) => onChangePassThresholdInput(e.target.value)}
                  placeholder="Để trống nếu không áp ngưỡng"
                  className="w-full min-h-[38px] px-3 py-1.5 border border-slate-200 rounded-xl bg-[#F8FAFC] focus:bg-white"
                />
              </div>
            </div>
          </div>

          {/* Primary Action Card */}
          <div className="bg-white rounded-2xl border border-[#99F6E4] p-5 shadow-[var(--shadow-card)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1 text-xs">
              <p className="font-bold text-[#172B3A] flex items-center gap-1.5">
                <ShieldAlert className="h-4 w-4 text-[#0F766E]" />
                <span>Cam kết bảo mật &amp; độ chính xác dữ liệu</span>
              </p>
              <p className="text-[#64748B] leading-relaxed">
                Hệ thống tính toán thống kê bằng chương trình từ đúng <strong>{selectedCount}</strong> phản hồi đã chọn, tự động ẩn thông tin cá nhân (email, SĐT, CCCD/CMND) trong <strong>{analytics.redactedTextSamples.length}</strong> trích đoạn văn bản tự do trước khi gửi cho Gemini AI.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onExportExcel}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>Xuất Excel (.xlsx)</span>
              </button>
              <button
                type="button"
                onClick={onGenerateFullAiReport}
                disabled={isGeneratingAi || analytics.validResponseCount === 0}
                className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:bg-slate-300 shadow-sm"
              >
                {isGeneratingAi ? <Loader2 className="h-4.5 w-4.5 animate-spin" /> : <Sparkles className="h-4.5 w-4.5" />}
                <span>{isGeneratingAi ? 'ĐANG TẠO BÁO CÁO...' : 'TẠO BÁO CÁO BẰNG GEMINI AI'}</span>
              </button>
            </div>
          </div>

          {analytics.dataQualityWarnings.length > 0 && (
            <div className="bg-amber-50/80 border border-amber-200 rounded-2xl p-3.5 space-y-1 text-xs text-amber-950">
              {analytics.dataQualityWarnings.map((w, i) => (
                <p key={i} className="flex items-start gap-2">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0 mt-0.5" />
                  <span>{w.message}</span>
                </p>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB: FULL REPORT PREVIEW & EXPORT */}
      {activeTab === 'report' && (
        <HospitalReportPreview
          reportConfig={reportConfig}
          onUpdateConfig={onUpdateReportConfig}
          analytics={analytics}
          aiAnalysis={aiAnalysis}
          onUpdateAiAnalysis={onUpdateAiAnalysis}
          includedCharts={includedCharts.filter((id) => chartEligibility[id].eligible)}
          onToggleChart={onToggleChart}
          onGenerateFullAiReport={onGenerateFullAiReport}
          onRegenerateSection={onRegenerateSection}
          isGeneratingAi={isGeneratingAi}
          regeneratingSection={regeneratingSection}
          onSaveVersion={onSaveVersion}
          onExportWord={onExportWord}
          onExportPdf={onExportPdf}
          onExportExcel={onExportExcel}
          isExporting={isExporting}
        />
      )}

      {/* Always keep charts mounted in hidden container only if exporting from report? Render visibly in charts tab */}
      {activeTab === 'charts' && (
        <HospitalChartsPanel
          analytics={analytics}
          includedCharts={includedCharts}
          onToggleChart={onToggleChart}
          onRegisterChartContainer={onRegisterChartContainer}
        />
      )}

      {/* TAB: BREAKDOWN */}
      {activeTab === 'breakdown' && (
        <div className="space-y-5">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-[var(--shadow-card)] overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
              <h4 className="font-display font-bold text-sm text-[#172B3A]">
                Tổng hợp theo từng biểu mẫu ({analytics.forms.length})
              </h4>
              <button
                type="button"
                onClick={onExportExcel}
                className="text-xs font-semibold text-emerald-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" /> Xuất Excel
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs min-w-[680px]">
                <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3">Biểu mẫu</th>
                    <th className="py-2.5 px-3">Nguồn</th>
                    <th className="py-2.5 px-3">Đã chọn / Tổng</th>
                    <th className="py-2.5 px-3">Hoàn thành</th>
                    <th className="py-2.5 px-3">Điểm TB</th>
                    <th className="py-2.5 px-3">Tỷ lệ đạt</th>
                    <th className="py-2.5 px-3">Hài lòng</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analytics.forms.map((f) => (
                    <tr key={f.formId}>
                      <td className="py-2.5 px-3 font-semibold text-[#172B3A]">{f.formTitle}</td>
                      <td className="py-2.5 px-3 font-mono text-[11px]">{f.source}</td>
                      <td className="py-2.5 px-3 font-mono">
                        {f.validInRange} / {f.totalResponses}
                      </td>
                      <td className="py-2.5 px-3 font-mono">{f.avgCompletionRate}%</td>
                      <td className="py-2.5 px-3 font-mono">
                        {f.avgScore !== null ? `${f.avgScore} (${f.scaleLabel || ''})` : '—'}
                      </td>
                      <td className="py-2.5 px-3 font-mono">{fmtVal(f.passRate, '%')}</td>
                      <td className="py-2.5 px-3 font-mono">{fmtVal(f.satisfactionRate, '%')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-[var(--shadow-card)] overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100">
              <h4 className="font-display font-bold text-sm text-[#172B3A]">
                So sánh theo khoa / phòng ({analytics.departments.length})
              </h4>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs min-w-[680px]">
                <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3">Khoa / Phòng</th>
                    <th className="py-2.5 px-3">Số lượt</th>
                    <th className="py-2.5 px-3">Tỷ trọng</th>
                    <th className="py-2.5 px-3">Điểm TB (/100)</th>
                    <th className="py-2.5 px-3">So kỳ trước</th>
                    <th className="py-2.5 px-3">Tỷ lệ đạt</th>
                    <th className="py-2.5 px-3">Tiêu chí hạn chế</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analytics.departments.map((d) => (
                    <tr key={d.department}>
                      <td className="py-2.5 px-3 font-semibold text-[#172B3A]">{d.department}</td>
                      <td className="py-2.5 px-3 font-mono">{d.responseCount}</td>
                      <td className="py-2.5 px-3 font-mono">{d.sharePercent}%</td>
                      <td className="py-2.5 px-3 font-mono font-bold">{fmtVal(d.avgScore100)}</td>
                      <td className="py-2.5 px-3 font-mono">
                        {d.deltaScore100 !== null ? `${d.deltaScore100 > 0 ? '+' : ''}${d.deltaScore100}` : '—'}
                      </td>
                      <td className="py-2.5 px-3 font-mono">{fmtVal(d.passRate, '%')}</td>
                      <td className="py-2.5 px-3 text-[#64748B] max-w-xs truncate" title={d.weakCriteria.join('; ')}>
                        {d.weakCriteria.join('; ') || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-[var(--shadow-card)] overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100">
              <h4 className="font-display font-bold text-sm text-[#172B3A]">
                Phân tích từng tiêu chí đánh giá ({analytics.criteria.length})
              </h4>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs min-w-[700px]">
                <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3">Tiêu chí</th>
                    <th className="py-2.5 px-3">Loại</th>
                    <th className="py-2.5 px-3">Hợp lệ / Trống</th>
                    <th className="py-2.5 px-3">Điểm TB (/100)</th>
                    <th className="py-2.5 px-3">Tỷ lệ đạt</th>
                    <th className="py-2.5 px-3">Phổ biến nhất</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analytics.criteria.slice(0, 60).map((c) => (
                    <tr key={c.id}>
                      <td className="py-2.5 px-3">
                        <p className="font-semibold text-[#172B3A]">{c.criteriaTitle}</p>
                        <p className="text-[10px] text-[#64748B]">{c.formTitle}</p>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px]">{c.kind}</td>
                      <td className="py-2.5 px-3 font-mono">
                        {c.validAnswers} / {c.blankAnswers}
                      </td>
                      <td className="py-2.5 px-3 font-mono">{fmtVal(c.normalizedAvg100)}</td>
                      <td className="py-2.5 px-3 font-mono">{fmtVal(c.passRate, '%')}</td>
                      <td className="py-2.5 px-3 text-[#64748B]">
                        {c.topOptions[0] ? `${c.topOptions[0].label} (${c.topOptions[0].percent}%)` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB: AI INSIGHTS */}
      {activeTab === 'ai' && (
        <div className="space-y-4">
          {!aiAnalysis ? (
            <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center space-y-3">
              <CheckCircle2 className="h-8 w-8 text-[#0F766E] mx-auto" />
              <p className="font-display font-bold text-base text-[#172B3A]">
                Chưa tạo báo cáo AI cho tập dữ liệu này
              </p>
              <p className="text-xs sm:text-sm text-[#64748B] max-w-xl mx-auto">
                Hệ thống không tự động chạy AI khi chưa có yêu cầu. Nhấn nút bên dưới khi bạn sẵn sàng phân tích đúng <strong>{selectedCount}</strong> phản hồi đã chọn.
              </p>
              <button
                type="button"
                onClick={onGenerateFullAiReport}
                disabled={isGeneratingAi || analytics.validResponseCount === 0}
                className="min-h-[42px] px-5 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer disabled:bg-slate-300"
              >
                {isGeneratingAi ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                <span>TẠO BÁO CÁO BẰNG GEMINI AI</span>
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-[var(--shadow-card)] space-y-2">
                <h4 className="font-display font-bold text-sm text-[#0F766E]">Đánh giá tổng quan</h4>
                <p className="text-xs sm:text-sm leading-relaxed text-[#172B3A]">
                  {aiAnalysis.overallAssessment.summary}
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 text-xs">
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1">
                    <p className="font-bold text-emerald-900">Điểm mạnh nổi bật</p>
                    {aiAnalysis.overallAssessment.strongPoints.map((s, i) => <p key={i}>• {s}</p>)}
                  </div>
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 space-y-1">
                    <p className="font-bold text-red-900">Hạn chế cần cải thiện</p>
                    {aiAnalysis.overallAssessment.weakPoints.map((s, i) => <p key={i}>• {s}</p>)}
                  </div>
                </div>
              </div>

              {aiAnalysis.anomalies.length > 0 && (
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-[var(--shadow-card)] space-y-2.5">
                  <h4 className="font-display font-bold text-sm text-amber-800">
                    Dấu hiệu bất thường cần xác minh thực tế
                  </h4>
                  {aiAnalysis.anomalies.map((a, i) => (
                    <div key={i} className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs space-y-1">
                      <p className="font-bold text-amber-950">[{a.severity}] {a.title}</p>
                      <p>{a.evidence}</p>
                      <p className="italic text-amber-800">{a.verificationNote}</p>
                    </div>
                  ))}
                </div>
              )}

              {aiAnalysis.qualitativeSynthesis.themes.length > 0 && (
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-[var(--shadow-card)] space-y-2.5">
                  <h4 className="font-display font-bold text-sm text-[#0F766E]">
                    Nhóm chủ đề phản hồi tự do
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    {aiAnalysis.qualitativeSynthesis.themes.map((th, i) => (
                      <div key={i} className="p-3 rounded-xl bg-[#F8FAFC] border border-slate-200">
                        <p className="font-bold text-[#172B3A]">
                          {th.theme} <span className="text-[#0F766E] font-normal">({th.frequencyNote})</span>
                        </p>
                        <p className="text-[#64748B] mt-1">{th.summary}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB: HISTORY WITH AUDIT METADATA */}
      {activeTab === 'history' && (
        <div className="space-y-5">
          {savedReports.length === 0 ? (
            <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center text-xs sm:text-sm text-[#64748B]">
              Chưa có phiên bản báo cáo nào được lưu. Sau khi AI tạo báo cáo, hãy nhấn{' '}
              <strong>&quot;Lưu phiên bản báo cáo&quot;</strong> để lưu trữ kèm danh sách ID phản hồi đầu vào và bộ lọc đã dùng.
            </div>
          ) : (
            <>
              <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 shadow-[var(--shadow-card)] overflow-hidden">
                {savedReports.map((r) => (
                  <div
                    key={r.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1 min-w-0">
                      <p className="font-bold text-[#172B3A]">
                        v{r.version} — {r.reportConfig.reportTitle}
                      </p>
                      <p className="text-[#64748B]">
                        Kỳ: {r.periodLabel} • {r.analyticsSnapshot.validResponseCount} phản hồi
                        {r.inputResponseIds ? ` (${r.inputResponseIds.length} ID lưu vết)` : ''} • Lưu lúc{' '}
                        {new Date(r.savedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
                      </p>
                      {r.appliedFiltersSummary && (
                        <p className="text-[11px] text-slate-500 truncate" title={r.appliedFiltersSummary}>
                          Bộ lọc: {r.appliedFiltersSummary}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onRestoreSavedReport(r)}
                        className="px-3 py-1.5 rounded-lg bg-[#F0FDFA] border border-[#99F6E4] text-[#0F766E] font-semibold cursor-pointer"
                      >
                        Xem / Chỉnh sửa
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSavedReport(r.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                        title="Xóa bản lưu"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {savedReports.length >= 2 && (
                <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-[var(--shadow-card)] space-y-3 text-xs">
                  <h4 className="font-display font-bold text-sm text-[#172B3A]">
                    So sánh hai phiên bản báo cáo
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <select
                      value={compareIds[0]}
                      onChange={(e) => setCompareIds([e.target.value, compareIds[1]])}
                      className="min-h-[38px] px-3 py-1.5 border border-slate-200 rounded-xl bg-[#F8FAFC]"
                    >
                      <option value="">Chọn phiên bản A...</option>
                      {savedReports.map((r) => (
                        <option key={r.id} value={r.id}>
                          v{r.version} — {r.periodLabel}
                        </option>
                      ))}
                    </select>
                    <select
                      value={compareIds[1]}
                      onChange={(e) => setCompareIds([compareIds[0], e.target.value])}
                      className="min-h-[38px] px-3 py-1.5 border border-slate-200 rounded-xl bg-[#F8FAFC]"
                    >
                      <option value="">Chọn phiên bản B...</option>
                      {savedReports.map((r) => (
                        <option key={r.id} value={r.id}>
                          v{r.version} — {r.periodLabel}
                        </option>
                      ))}
                    </select>
                  </div>

                  {compareA && compareB && (
                    <div className="overflow-x-auto border border-slate-200 rounded-xl">
                      <table className="w-full text-left border-collapse">
                        <thead className="bg-[#F8FAFC] border-b border-slate-200">
                          <tr>
                            <th className="py-2 px-3">Chỉ số</th>
                            <th className="py-2 px-3">v{compareA.version} ({compareA.periodLabel})</th>
                            <th className="py-2 px-3">v{compareB.version} ({compareB.periodLabel})</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-mono">
                          <tr>
                            <td className="py-2 px-3 font-sans font-medium">Phản hồi đầu vào</td>
                            <td className="py-2 px-3">{compareA.analyticsSnapshot.validResponseCount}</td>
                            <td className="py-2 px-3">{compareB.analyticsSnapshot.validResponseCount}</td>
                          </tr>
                          <tr>
                            <td className="py-2 px-3 font-sans font-medium">Điểm TB (/100)</td>
                            <td className="py-2 px-3">{fmtVal(compareA.analyticsSnapshot.avgScore100)}</td>
                            <td className="py-2 px-3">{fmtVal(compareB.analyticsSnapshot.avgScore100)}</td>
                          </tr>
                          <tr>
                            <td className="py-2 px-3 font-sans font-medium">Tỷ lệ đạt</td>
                            <td className="py-2 px-3">{fmtVal(compareA.analyticsSnapshot.passRate, '%')}</td>
                            <td className="py-2 px-3">{fmtVal(compareB.analyticsSnapshot.passRate, '%')}</td>
                          </tr>
                          <tr>
                            <td className="py-2 px-3 font-sans font-medium">Tỷ lệ hài lòng</td>
                            <td className="py-2 px-3">{fmtVal(compareA.analyticsSnapshot.satisfactionRate, '%')}</td>
                            <td className="py-2 px-3">{fmtVal(compareB.analyticsSnapshot.satisfactionRate, '%')}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};

export default Step3ReportBuilderPanel;
