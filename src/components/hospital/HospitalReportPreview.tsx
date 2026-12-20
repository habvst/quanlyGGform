/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileDown,
  FileSpreadsheet,
  FileText,
  Loader2,
  RefreshCw,
  Save,
  Sparkles,
} from 'lucide-react';
import {
  ALL_CHART_META,
  AiHospitalAnalysisResult,
  HospitalAnalyticsResult,
  HospitalChartId,
  HospitalReportConfig,
} from '../../lib/hospitalAnalyticsTypes';

interface HospitalReportPreviewProps {
  reportConfig: HospitalReportConfig;
  onUpdateConfig: (patch: Partial<HospitalReportConfig>) => void;
  analytics: HospitalAnalyticsResult;
  aiAnalysis: AiHospitalAnalysisResult | null;
  onUpdateAiAnalysis: (next: AiHospitalAnalysisResult) => void;
  includedCharts: HospitalChartId[];
  onToggleChart: (id: HospitalChartId) => void;
  onGenerateFullAiReport: () => void;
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
  isGeneratingAi: boolean;
  regeneratingSection: string | null;
  onSaveVersion: () => void;
  onExportWord: () => Promise<void>;
  onExportPdf: () => Promise<void>;
  onExportExcel: () => void;
  isExporting: 'word' | 'pdf' | null;
}

export const HospitalReportPreview: React.FC<HospitalReportPreviewProps> = ({
  reportConfig,
  onUpdateConfig,
  analytics,
  aiAnalysis,
  onUpdateAiAnalysis,
  includedCharts,
  onToggleChart,
  onGenerateFullAiReport,
  onRegenerateSection,
  isGeneratingAi,
  regeneratingSection,
  onSaveVersion,
  onExportWord,
  onExportPdf,
  onExportExcel,
  isExporting,
}) => {
  const [showConfigEditor, setShowConfigEditor] = useState(true);

  const fmt = (v: number | null, suffix = '') =>
    v === null || v === undefined ? 'Chưa có dữ liệu' : `${Number(v.toFixed(1))}${suffix}`;

  return (
    <div className="space-y-5">
      {/* Action Toolbar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-[var(--shadow-card)] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onGenerateFullAiReport}
            disabled={isGeneratingAi || analytics.validResponseCount === 0}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:bg-slate-300"
          >
            {isGeneratingAi ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            <span>{aiAnalysis ? 'Tạo lại toàn bộ báo cáo bằng AI' : 'TẠO BÁO CÁO BẰNG AI'}</span>
          </button>

          <button
            type="button"
            onClick={onSaveVersion}
            disabled={!aiAnalysis}
            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[#172B3A] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
          >
            <Save className="h-3.5 w-3.5 text-[#0F766E]" />
            <span>Lưu phiên bản báo cáo</span>
          </button>

          <button
            type="button"
            onClick={() => setShowConfigEditor((p) => !p)}
            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] hover:bg-slate-100 text-[#172B3A] text-xs font-semibold cursor-pointer"
          >
            {showConfigEditor ? 'Ẩn cấu hình tiêu đề' : 'Cấu hình tiêu đề & ký tên'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onExportWord}
            disabled={!aiAnalysis || isExporting !== null}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:bg-slate-300"
          >
            {isExporting === 'word' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileText className="h-3.5 w-3.5" />}
            <span>Xuất Word (.docx)</span>
          </button>
          <button
            type="button"
            onClick={onExportPdf}
            disabled={!aiAnalysis || isExporting !== null}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:bg-slate-300"
          >
            {isExporting === 'pdf' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileDown className="h-3.5 w-3.5" />}
            <span>Xuất PDF</span>
          </button>
          <button
            type="button"
            onClick={onExportExcel}
            disabled={analytics.forms.length === 0}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:bg-slate-300"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>Xuất Excel (.xlsx)</span>
          </button>
        </div>
      </div>

      {/* Report Metadata Configuration */}
      {showConfigEditor && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-[var(--shadow-card)] space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="font-semibold text-[#64748B] block mb-1">Tên bệnh viện *</label>
              <input
                type="text"
                value={reportConfig.hospitalName}
                onChange={(e) => onUpdateConfig({ hospitalName: e.target.value })}
                placeholder="Nhập tên bệnh viện chính thức..."
                className="w-full min-h-[38px] px-3 py-1.5 border border-slate-200 rounded-xl bg-[#F8FAFC] focus:bg-white focus:border-[#0F766E] focus:outline-none"
              />
            </div>
            <div>
              <label className="font-semibold text-[#64748B] block mb-1">Cơ quan chủ quản</label>
              <input
                type="text"
                value={reportConfig.parentOrganization}
                onChange={(e) => onUpdateConfig({ parentOrganization: e.target.value })}
                placeholder="VD: Sở Y tế ..."
                className="w-full min-h-[38px] px-3 py-1.5 border border-slate-200 rounded-xl bg-[#F8FAFC] focus:bg-white focus:border-[#0F766E] focus:outline-none"
              />
            </div>
            <div>
              <label className="font-semibold text-[#64748B] block mb-1">Bộ phận lập báo cáo</label>
              <input
                type="text"
                value={reportConfig.departmentName}
                onChange={(e) => onUpdateConfig({ departmentName: e.target.value })}
                placeholder="VD: Phòng Quản lý Chất lượng"
                className="w-full min-h-[38px] px-3 py-1.5 border border-slate-200 rounded-xl bg-[#F8FAFC] focus:bg-white focus:border-[#0F766E] focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="font-semibold text-[#64748B] block mb-1">Tên báo cáo</label>
              <input
                type="text"
                value={reportConfig.reportTitle}
                onChange={(e) => onUpdateConfig({ reportTitle: e.target.value })}
                className="w-full min-h-[38px] px-3 py-1.5 border border-slate-200 rounded-xl bg-[#F8FAFC] focus:bg-white focus:border-[#0F766E] focus:outline-none font-semibold"
              />
            </div>
            <div>
              <label className="font-semibold text-[#64748B] block mb-1">Số hiệu / Mã báo cáo</label>
              <input
                type="text"
                value={reportConfig.reportCode}
                onChange={(e) => onUpdateConfig({ reportCode: e.target.value })}
                placeholder="VD: BC-QLCL/2026"
                className="w-full min-h-[38px] px-3 py-1.5 border border-slate-200 rounded-xl bg-[#F8FAFC] focus:bg-white focus:border-[#0F766E] focus:outline-none"
              />
            </div>
            <div>
              <label className="font-semibold text-[#64748B] block mb-1">Người lập báo cáo</label>
              <input
                type="text"
                value={reportConfig.preparedBy}
                onChange={(e) => onUpdateConfig({ preparedBy: e.target.value })}
                className="w-full min-h-[38px] px-3 py-1.5 border border-slate-200 rounded-xl bg-[#F8FAFC] focus:bg-white focus:border-[#0F766E] focus:outline-none"
              />
            </div>
            <div>
              <label className="font-semibold text-[#64748B] block mb-1">Chức danh người ký duyệt</label>
              <input
                type="text"
                value={reportConfig.signerTitle}
                onChange={(e) => onUpdateConfig({ signerTitle: e.target.value })}
                placeholder="VD: GIÁM ĐỐC BỆNH VIỆN"
                className="w-full min-h-[38px] px-3 py-1.5 border border-slate-200 rounded-xl bg-[#F8FAFC] focus:bg-white focus:border-[#0F766E] focus:outline-none"
              />
            </div>
            <div>
              <label className="font-semibold text-[#64748B] block mb-1">Họ tên người ký / Địa danh</label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={reportConfig.signerName}
                  onChange={(e) => onUpdateConfig({ signerName: e.target.value })}
                  placeholder="Họ tên"
                  className="w-full min-h-[38px] px-2.5 py-1.5 border border-slate-200 rounded-xl bg-[#F8FAFC] focus:bg-white focus:border-[#0F766E] focus:outline-none"
                />
                <input
                  type="text"
                  value={reportConfig.locationName}
                  onChange={(e) => onUpdateConfig({ locationName: e.target.value })}
                  placeholder="Địa danh"
                  className="w-full min-h-[38px] px-2.5 py-1.5 border border-slate-200 rounded-xl bg-[#F8FAFC] focus:bg-white focus:border-[#0F766E] focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-slate-100 text-xs">
            <label className="inline-flex items-center gap-2 cursor-pointer font-medium">
              <input
                type="checkbox"
                checked={reportConfig.includeNationalHeader}
                onChange={(e) => onUpdateConfig({ includeNationalHeader: e.target.checked })}
                className="h-4 w-4 accent-[#0F766E]"
              />
              <span>Hiển thị Quốc hiệu &amp; Tiêu ngữ trên trang bìa</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer font-medium">
              <input
                type="checkbox"
                checked={reportConfig.allowEmployeeBreakdown}
                onChange={(e) => onUpdateConfig({ allowEmployeeBreakdown: e.target.checked })}
                className="h-4 w-4 accent-[#0F766E]"
              />
              <span>Đưa thống kê theo nhân viên vào báo cáo (khi có quyền)</span>
            </label>
          </div>

          {/* Select Charts to Include */}
          <div className="pt-2 border-t border-slate-100">
            <p className="text-[11px] font-bold text-[#64748B] mb-2">
              Chọn biểu đồ đưa vào báo cáo Word &amp; PDF ({includedCharts.length}/{ALL_CHART_META.length})
            </p>
            <div className="flex flex-wrap gap-2">
              {ALL_CHART_META.map((ch) => {
                const active = includedCharts.includes(ch.id);
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => onToggleChart(ch.id)}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#F0FDFA] border-[#99F6E4] text-[#0F766E]'
                        : 'bg-white border-slate-200 text-slate-500'
                    }`}
                  >
                    {active ? '✓ ' : '+ '}
                    {ch.title}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 10-Section Hospital Report Preview Document */}
      {!aiAnalysis ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center space-y-3">
          <Sparkles className="h-8 w-8 text-[#0F766E] mx-auto" />
          <p className="font-display font-bold text-base text-[#172B3A]">
            Chưa có nội dung báo cáo AI cho kỳ này
          </p>
          <p className="text-xs sm:text-sm text-[#64748B] max-w-lg mx-auto leading-relaxed">
            Nhấn nút <strong>&quot;TẠO BÁO CÁO BẰNG AI&quot;</strong> ở trên để Gemini AI tổng hợp toàn bộ 10 phần báo cáo chuẩn bệnh viện dựa trên số liệu thực tế đã xác minh.
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-8 shadow-[var(--shadow-elevated)] space-y-7 text-[#172B3A]">
          {/* Formal Preview Header */}
          <div className="text-center border-b-2 border-[#0F766E] pb-5 space-y-1.5">
            {reportConfig.includeNationalHeader && (
              <div className="text-xs font-bold uppercase tracking-wide text-slate-700">
                <p>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</p>
                <p className="normal-case font-semibold">Độc lập - Tự do - Hạnh phúc</p>
              </div>
            )}
            <p className="text-sm font-bold text-[#0F766E] uppercase pt-2">
              {reportConfig.hospitalName || 'TÊN BỆNH VIỆN (CHƯA CẤU HÌNH)'}
            </p>
            <h3 className="font-display text-xl sm:text-2xl font-bold text-[#101B2D] uppercase">
              {reportConfig.reportTitle}
            </h3>
            <p className="text-xs sm:text-sm text-[#64748B]">
              Kỳ báo cáo: <strong>{analytics.filter.dateRange.label}</strong> • Bộ phận: {reportConfig.departmentName}
            </p>
          </div>

          {/* Section 1 */}
          <section className="space-y-2">
            <h4 className="font-display font-bold text-sm sm:text-base text-[#0F766E]">
              PHẦN 1. THÔNG TIN CHUNG
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs bg-[#F8FAFC] p-4 rounded-xl border border-slate-200">
              <div><span className="text-[#64748B] block">Biểu mẫu phân tích</span><strong>{analytics.totalFormsSelected} biểu mẫu ({analytics.formsWithDataCount} có dữ liệu)</strong></div>
              <div><span className="text-[#64748B] block">Phản hồi hợp lệ</span><strong>{analytics.validResponseCount} lượt</strong></div>
              <div><span className="text-[#64748B] block">Bị loại ngoài kỳ</span><strong>{analytics.excludedOutOfRangeCount} lượt</strong></div>
              <div><span className="text-[#64748B] block">Điểm TB quy đổi /100</span><strong>{fmt(analytics.avgScore100)}</strong></div>
            </div>
          </section>

          {/* Section 2: Editable Executive Summary */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-display font-bold text-sm sm:text-base text-[#0F766E]">
                PHẦN 2. TÓM TẮT ĐIỀU HÀNH
              </h4>
              <button
                type="button"
                disabled={regeneratingSection === 'executiveSummary'}
                onClick={() => onRegenerateSection('executiveSummary')}
                className="text-[11px] font-semibold text-[#0F766E] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`h-3 w-3 ${regeneratingSection === 'executiveSummary' ? 'animate-spin' : ''}`} />
                <span>Tạo lại phần này</span>
              </button>
            </div>
            <textarea
              rows={3}
              value={aiAnalysis.executiveSummary.overview}
              onChange={(e) =>
                onUpdateAiAnalysis({
                  ...aiAnalysis,
                  executiveSummary: { ...aiAnalysis.executiveSummary, overview: e.target.value },
                })
              }
              className="w-full p-3 rounded-xl border border-slate-200 bg-[#F8FAFC] focus:bg-white focus:border-[#0F766E] text-xs sm:text-sm leading-relaxed focus:outline-none"
            />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3 space-y-1">
                <p className="font-bold text-emerald-900">Điểm nổi bật:</p>
                {aiAnalysis.executiveSummary.highlights.map((h, i) => (
                  <p key={i} className="text-emerald-900">• {h}</p>
                ))}
              </div>
              <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3 space-y-1">
                <p className="font-bold text-amber-900">Hạn chế &amp; Cần lưu ý:</p>
                {aiAnalysis.executiveSummary.limitations.map((l, i) => (
                  <p key={i} className="text-amber-900">• {l}</p>
                ))}
              </div>
            </div>
          </section>

          {/* Section 3–5 Summaries */}
          <section className="space-y-2.5">
            <h4 className="font-display font-bold text-sm sm:text-base text-[#0F766E]">
              PHẦN 3 – 5. SỐ LIỆU THU THẬP, ĐÁNH GIÁ &amp; SO SÁNH KỲ
            </h4>
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse text-xs min-w-[600px]">
                <thead className="bg-[#0F766E] text-white">
                  <tr>
                    <th className="py-2 px-3">Chỉ số so sánh</th>
                    <th className="py-2 px-3">Kỳ trước</th>
                    <th className="py-2 px-3">Kỳ hiện tại</th>
                    <th className="py-2 px-3">Thay đổi %</th>
                    <th className="py-2 px-3">Nhận xét</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analytics.periodComparisons.map((m) => (
                    <tr key={m.key}>
                      <td className="py-2 px-3 font-semibold">{m.label}</td>
                      <td className="py-2 px-3 font-mono">{fmt(m.previousValue, ` ${m.unit}`)}</td>
                      <td className="py-2 px-3 font-mono font-bold">{fmt(m.currentValue, ` ${m.unit}`)}</td>
                      <td className="py-2 px-3 font-mono">
                        {m.percentChange !== null ? `${m.percentChange > 0 ? '+' : ''}${m.percentChange}%` : 'K/XĐ'}
                      </td>
                      <td className="py-2 px-3 text-[#64748B]">{m.statusNote}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Section 6: Qualitative Feedback */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-display font-bold text-sm sm:text-base text-[#0F766E]">
                PHẦN 6. PHÂN TÍCH Ý KIẾN VÀ PHẢN HỒI TỰ DO
              </h4>
              <button
                type="button"
                disabled={regeneratingSection === 'qualitativeSynthesis'}
                onClick={() => onRegenerateSection('qualitativeSynthesis')}
                className="text-[11px] font-semibold text-[#0F766E] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`h-3 w-3 ${regeneratingSection === 'qualitativeSynthesis' ? 'animate-spin' : ''}`} />
                <span>Tạo lại</span>
              </button>
            </div>
            {aiAnalysis.qualitativeSynthesis.dataLimitationNote && (
              <p className="text-xs italic text-[#64748B]">{aiAnalysis.qualitativeSynthesis.dataLimitationNote}</p>
            )}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1">
                <p className="font-bold text-emerald-900">Tích cực</p>
                {aiAnalysis.qualitativeSynthesis.positiveFeedback.length > 0 ? (
                  aiAnalysis.qualitativeSynthesis.positiveFeedback.map((x, i) => <p key={i}>• {x}</p>)
                ) : (
                  <p className="text-slate-500">Không có ghi nhận cụ thể</p>
                )}
              </div>
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 space-y-1">
                <p className="font-bold text-red-900">Tồn tại / Phản ánh</p>
                {aiAnalysis.qualitativeSynthesis.negativeFeedback.length > 0 ? (
                  aiAnalysis.qualitativeSynthesis.negativeFeedback.map((x, i) => <p key={i}>• {x}</p>)
                ) : (
                  <p className="text-slate-500">Không có phản ánh hạn chế</p>
                )}
              </div>
              <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 space-y-1">
                <p className="font-bold text-blue-900">Kiến nghị đề xuất</p>
                {aiAnalysis.qualitativeSynthesis.suggestions.length > 0 ? (
                  aiAnalysis.qualitativeSynthesis.suggestions.map((x, i) => <p key={i}>• {x}</p>)
                ) : (
                  <p className="text-slate-500">Không có kiến nghị</p>
                )}
              </div>
            </div>
          </section>

          {/* Section 7: Editable AI Overall Assessment + Anomalies */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-display font-bold text-sm sm:text-base text-[#0F766E]">
                PHẦN 7. ĐÁNH GIÁ CHUYÊN SÂU CỦA AI
              </h4>
              <button
                type="button"
                disabled={regeneratingSection === 'overallAssessment'}
                onClick={() => onRegenerateSection('overallAssessment')}
                className="text-[11px] font-semibold text-[#0F766E] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`h-3 w-3 ${regeneratingSection === 'overallAssessment' ? 'animate-spin' : ''}`} />
                <span>Tạo lại</span>
              </button>
            </div>
            <textarea
              rows={3}
              value={aiAnalysis.overallAssessment.summary}
              onChange={(e) =>
                onUpdateAiAnalysis({
                  ...aiAnalysis,
                  overallAssessment: { ...aiAnalysis.overallAssessment, summary: e.target.value },
                })
              }
              className="w-full p-3 rounded-xl border border-slate-200 bg-[#F8FAFC] focus:bg-white focus:border-[#0F766E] text-xs sm:text-sm leading-relaxed focus:outline-none"
            />
            {aiAnalysis.anomalies.length > 0 && (
              <div className="space-y-1.5">
                {aiAnalysis.anomalies.map((a, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-xl border border-amber-200 bg-amber-50 text-xs flex items-start gap-2"
                  >
                    <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold text-amber-950">
                        [{a.severity}] {a.title}
                      </p>
                      <p className="text-amber-900 mt-0.5">Bằng chứng: {a.evidence}</p>
                      <p className="text-amber-800 italic mt-0.5">{a.verificationNote}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Section 8: Improvement Plans */}
          <section className="space-y-2.5">
            <h4 className="font-display font-bold text-sm sm:text-base text-[#0F766E]">
              PHẦN 8. KIẾN NGHỊ VÀ KẾ HOẠCH CẢI TIẾN (ĐỀ XUẤT THAM KHẢO)
            </h4>
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse text-xs min-w-[740px]">
                <thead className="bg-[#101B2D] text-white">
                  <tr>
                    <th className="py-2 px-3">Ưu tiên</th>
                    <th className="py-2 px-3">Vấn đề &amp; Bằng chứng</th>
                    <th className="py-2 px-3">Giải pháp đề xuất</th>
                    <th className="py-2 px-3">Đơn vị gợi ý</th>
                    <th className="py-2 px-3">Chỉ số theo dõi</th>
                    <th className="py-2 px-3">Thời hạn gợi ý</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {aiAnalysis.improvementPlans.map((p, i) => (
                    <tr key={i}>
                      <td className="py-2 px-3 font-bold whitespace-nowrap">{p.priority}</td>
                      <td className="py-2 px-3">
                        <p className="font-semibold">{p.issue}</p>
                        <p className="text-[11px] text-[#64748B] mt-0.5">{p.evidence}</p>
                      </td>
                      <td className="py-2 px-3">{p.proposedSolution}</td>
                      <td className="py-2 px-3">{p.suggestedUnit}</td>
                      <td className="py-2 px-3">{p.trackingMetric}</td>
                      <td className="py-2 px-3 whitespace-nowrap">{p.suggestedTimeline}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Section 9: Editable Conclusion + Manual Notes */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-display font-bold text-sm sm:text-base text-[#0F766E]">
                PHẦN 9. KẾT LUẬN &amp; BỔ SUNG THỦ CÔNG
              </h4>
              <button
                type="button"
                disabled={regeneratingSection === 'conclusion'}
                onClick={() => onRegenerateSection('conclusion')}
                className="text-[11px] font-semibold text-[#0F766E] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`h-3 w-3 ${regeneratingSection === 'conclusion' ? 'animate-spin' : ''}`} />
                <span>Tạo lại</span>
              </button>
            </div>
            <textarea
              rows={3}
              value={aiAnalysis.conclusion}
              onChange={(e) => onUpdateAiAnalysis({ ...aiAnalysis, conclusion: e.target.value })}
              className="w-full p-3 rounded-xl border border-slate-200 bg-[#F8FAFC] focus:bg-white focus:border-[#0F766E] text-xs sm:text-sm leading-relaxed focus:outline-none"
            />
            <textarea
              rows={2}
              value={aiAnalysis.manualNotes || ''}
              onChange={(e) => onUpdateAiAnalysis({ ...aiAnalysis, manualNotes: e.target.value })}
              placeholder="Ghi chú bổ sung thủ công của người lập báo cáo (sẽ hiển thị khi xuất Word/PDF)..."
              className="w-full p-3 rounded-xl border border-dashed border-slate-300 bg-white focus:border-[#0F766E] text-xs leading-relaxed focus:outline-none"
            />
          </section>

          {/* Section 10: Appendix Meta */}
          <section className="space-y-1.5 text-xs text-[#64748B] border-t border-slate-200 pt-4">
            <p className="font-bold text-[#172B3A]">
              PHẦN 10. PHỤ LỤC &amp; NGUỒN GỐC SỐ LIỆU
            </p>
            <p>
              <CheckCircle2 className="h-3.5 w-3.5 inline text-emerald-600 mr-1" />
              Mô hình AI phân tích: <strong>{aiAnalysis.modelUsed}</strong> • Tạo lúc:{' '}
              {new Date(aiAnalysis.generatedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
            </p>
            <p>
              Đã chọn xuất <strong>{includedCharts.length}</strong> biểu đồ vào tài liệu Word (.docx) và PDF. Số liệu trong Word, PDF và Excel sử dụng chung một nguồn tính toán xác minh.
            </p>
          </section>
        </div>
      )}
    </div>
  );
};

export default HospitalReportPreview;
