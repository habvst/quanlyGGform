/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  HardDriveUpload,
  Loader2,
  Mail,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { ExamAiAnalysis, ExamDashboardSnapshot } from '../../lib/examTypes';
import {
  createExamReportPdfBlob,
  exportExamReportExcel,
  exportExamReportPdf,
} from '../../lib/examReportExporters';
import {
  callExamAppsScriptAction,
  generateExamAiReport,
  uploadExamPdfToDrive,
} from '../../lib/examApi';
import { formatVietnamDateTime } from '../../lib/examEngine';

interface ExamReportPanelProps {
  snapshot: ExamDashboardSnapshot;
  token: string;
  folderId?: string;
  appsScriptUrl?: string;
  aiAnalysis: ExamAiAnalysis | null;
  onAiAnalysisChange: (analysis: ExamAiAnalysis | null) => void;
  onToast: (type: 'success' | 'warning' | 'error' | 'info', message: string, title?: string) => void;
}

const PIE_COLORS = ['#0F766E', '#F59E0B', '#EF4444'];

export const ExamReportPanel: React.FC<ExamReportPanelProps> = ({
  snapshot,
  token,
  folderId,
  appsScriptUrl,
  aiAnalysis,
  onAiAnalysisChange,
  onToast,
}) => {
  const { exam, stats, ranking } = snapshot;
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [isUploadingDrive, setIsUploadingDrive] = useState(false);
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [savedDriveLink, setSavedDriveLink] = useState<string>(exam.lastReportUrl || '');
  const [aiError, setAiError] = useState<string | null>(null);

  const completionData = [
    { name: 'Đã nộp bài', value: stats.submittedCount },
    { name: 'Đang thi / Chưa nộp', value: Math.max(0, stats.activeTakingCount + stats.disconnectedCount) },
    { name: 'Hết giờ chưa nộp', value: stats.expiredUnsubmittedCount },
  ].filter((d) => d.value > 0);

  const handleGenerateAi = async () => {
    setIsGeneratingAi(true);
    setAiError(null);
    try {
      const result = await generateExamAiReport(snapshot);
      onAiAnalysisChange(result);
      onToast('success', 'Gemini AI đã hoàn thành phân tích kết quả kỳ thi từ số liệu thực tế.', 'Đã tạo phân tích AI');
    } catch (err: any) {
      const msg = err?.message || 'Không thể tạo phân tích AI.';
      setAiError(msg);
      onToast('error', msg, 'Lỗi tạo báo cáo AI');
    } finally {
      setIsGeneratingAi(false);
    }
  };

  const handleExportPdf = () => {
    try {
      const { fileName } = exportExamReportPdf(snapshot, aiAnalysis);
      onToast('success', `Đã tải xuống báo cáo PDF: ${fileName}`, 'Xuất PDF thành công');
    } catch (err: any) {
      onToast('error', err?.message || 'Không thể xuất file PDF.', 'Lỗi xuất PDF');
    }
  };

  const handleExportExcel = () => {
    try {
      const fileName = exportExamReportExcel(snapshot, aiAnalysis);
      onToast('success', `Đã tải xuống file Excel: ${fileName}`, 'Xuất Excel thành công');
    } catch (err: any) {
      onToast('error', err?.message || 'Không thể xuất file Excel.', 'Lỗi xuất Excel');
    }
  };

  const handleSaveToDrive = async () => {
    setIsUploadingDrive(true);
    try {
      const { blob, fileName } = createExamReportPdfBlob(snapshot, aiAnalysis);
      const uploaded = await uploadExamPdfToDrive(token, fileName, blob, folderId);
      setSavedDriveLink(uploaded.webViewLink);
      onToast('success', `Đã lưu báo cáo ${fileName} vào Google Drive.`, 'Đã lưu Drive');
    } catch (err: any) {
      onToast('error', err?.message || 'Không thể lưu báo cáo lên Google Drive.', 'Lỗi lưu Drive');
    } finally {
      setIsUploadingDrive(false);
    }
  };

  const handleSendEmailReport = async () => {
    if (!appsScriptUrl) {
      onToast(
        'warning',
        'Chưa liên kết Google Apps Script Web App. Vui lòng dán URL Web App ở mục Cấu hình Apps Script để gửi email báo cáo PDF.',
        'Thiếu Apps Script'
      );
      return;
    }
    setIsSendingEmail(true);
    try {
      const res = await callExamAppsScriptAction({
        token,
        appsScriptUrl,
        action: 'exam_report',
        payload: {
          examId: exam.examId,
          spreadsheetId: exam.spreadsheetId,
          aiAnalysis,
          sendEmail: true,
        },
      });
      if (res?.report?.reportUrl) {
        setSavedDriveLink(res.report.reportUrl);
      }
      if (res?.email?.status === 'sent' || res?.email?.status === 'already_sent') {
        onToast(
          'success',
          res.email.status === 'already_sent'
            ? 'Báo cáo này đã được gửi email trước đó (chống gửi trùng).'
            : 'Đã tạo PDF trên Drive và gửi email báo cáo đến danh sách người nhận.',
          'Đã gửi báo cáo'
        );
      } else {
        onToast('warning', 'Đã tạo báo cáo PDF nhưng chưa xác nhận được trạng thái gửi email.', 'Cần kiểm tra email');
      }
    } catch (err: any) {
      onToast('error', err?.message || 'Không thể gửi email báo cáo.', 'Lỗi gửi email');
    } finally {
      setIsSendingEmail(false);
    }
  };

  return (
    <div className="space-y-5 text-left">
      {/* Action Toolbar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h4 className="font-display font-bold text-base text-[#172B3A]">
            Báo cáo kết quả &amp; Phân tích Gemini AI
          </h4>
          <p className="text-xs text-[#64748B] mt-0.5">
            Số liệu thống kê trích xuất trực tiếp từ Google Forms &amp; Google Sheets. Phân tích AI chỉ sử dụng số liệu đã xác minh.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleGenerateAi}
            disabled={isGeneratingAi}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            {isGeneratingAi ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            <span>{aiAnalysis ? 'Phân tích lại bằng AI' : 'Tạo phân tích Gemini AI'}</span>
          </button>

          <button
            type="button"
            onClick={handleExportPdf}
            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[#172B3A] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <FileText className="h-4 w-4 text-red-600" />
            <span>Xuất PDF</span>
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[#172B3A] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
            <span>Xuất Excel</span>
          </button>

          <button
            type="button"
            onClick={handleSaveToDrive}
            disabled={isUploadingDrive}
            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[#172B3A] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            {isUploadingDrive ? <Loader2 className="h-4 w-4 animate-spin" /> : <HardDriveUpload className="h-4 w-4 text-blue-600" />}
            <span>Lưu Google Drive</span>
          </button>

          <button
            type="button"
            onClick={handleSendEmailReport}
            disabled={isSendingEmail}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            {isSendingEmail ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
            <span>Gửi Email PDF</span>
          </button>
        </div>
      </div>

      {savedDriveLink && (
        <div className="rounded-xl bg-blue-50 border border-blue-200 p-3.5 text-xs text-blue-900 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-blue-600 shrink-0" />
            <span>Báo cáo PDF đã được lưu trữ trên Google Drive.</span>
          </div>
          <a
            href={savedDriveLink}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-blue-700 hover:underline inline-flex items-center gap-1"
          >
            <Download className="h-3.5 w-3.5" />
            Mở báo cáo cũ trên Drive
          </a>
        </div>
      )}

      {aiError && (
        <div className="rounded-xl bg-red-50 border border-red-200 p-3.5 text-xs text-red-700 flex items-start gap-2">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{aiError}</span>
        </div>
      )}

      {/* PART A: Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Tổng tham gia', value: stats.totalRegisteredOrStarted, color: 'text-[#172B3A]' },
          { label: 'Đã nộp bài', value: stats.submittedCount, color: 'text-[#0F766E]' },
          { label: 'Tỷ lệ hoàn thành', value: `${stats.completionRatePercent}%`, color: 'text-emerald-700' },
          { label: 'Điểm trung bình', value: stats.averageScore ?? '—', color: 'text-blue-700' },
          { label: 'Cao nhất / Thấp nhất', value: stats.highestScore !== null ? `${stats.highestScore} / ${stats.lowestScore}` : '—', color: 'text-[#172B3A]' },
          { label: 'Tỷ lệ Đạt', value: stats.passRatePercent !== null ? `${stats.passRatePercent}%` : '—', color: 'text-teal-700' },
        ].map((card) => (
          <div key={card.label} className="bg-white rounded-xl border border-slate-200 p-3.5">
            <p className="text-[11px] font-medium text-[#64748B]">{card.label}</p>
            <p className={`text-lg font-bold font-mono tabular-nums mt-1 ${card.color}`}>{card.value}</p>
          </div>
        ))}
      </div>

      {/* Charts: Score Distribution & Completion */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5">
          <h5 className="font-display font-bold text-sm text-[#172B3A] mb-3">
            Biểu đồ phân bố điểm số (thực tế)
          </h5>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.scoreBuckets}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip formatter={(val: any) => [`${val} bài`, 'Số lượng']} />
                <Bar dataKey="count" fill="#0F766E" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5">
          <h5 className="font-display font-bold text-sm text-[#172B3A] mb-3">
            Biểu đồ tỷ lệ hoàn thành kỳ thi
          </h5>
          {completionData.length === 0 ? (
            <div className="h-60 flex items-center justify-center text-xs text-[#64748B]">
              Chưa có dữ liệu thí sinh tham gia kỳ thi này.
            </div>
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={completionData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    outerRadius={80}
                    label={(entry) => `${entry.name}: ${entry.value}`}
                  >
                    {completionData.map((_, index) => (
                      <Cell key={index} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* PART B: Top Ranking Preview */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Trophy className="h-4.5 w-4.5 text-amber-500" />
          <h5 className="font-display font-bold text-sm text-[#172B3A]">
            Phần B — Bảng xếp hạng chính thức ({ranking.length} bài đã chấm tự động)
          </h5>
        </div>
        {ranking.length === 0 ? (
          <p className="text-xs text-[#64748B]">
            Chưa có bài thi nào được chấm điểm tự động để đưa vào bảng xếp hạng chính thức.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-y border-slate-200 text-[#475569]">
                  <th className="py-2.5 px-3 font-semibold">Hạng</th>
                  <th className="py-2.5 px-3 font-semibold">Họ và tên</th>
                  <th className="py-2.5 px-3 font-semibold">Email</th>
                  <th className="py-2.5 px-3 font-semibold">Điểm</th>
                  <th className="py-2.5 px-3 font-semibold">Thời gian làm bài</th>
                  <th className="py-2.5 px-3 font-semibold">Nộp lúc</th>
                </tr>
              </thead>
              <tbody>
                {ranking.slice(0, 20).map((r) => (
                  <tr
                    key={r.responseId}
                    className={`border-b border-slate-100 ${r.rank <= 3 ? 'bg-[#F0FDFA]/70' : ''}`}
                  >
                    <td className="py-2.5 px-3 font-bold font-mono">#{r.rank}</td>
                    <td className="py-2.5 px-3 font-semibold text-[#172B3A]">{r.fullName}</td>
                    <td className="py-2.5 px-3 text-[#64748B]">{r.email}</td>
                    <td className="py-2.5 px-3 font-bold text-[#0F766E] font-mono">
                      {r.score}/{r.maxScore} ({r.scorePercent}%)
                    </td>
                    <td className="py-2.5 px-3 text-[#475569]">{r.durationLabel}</td>
                    <td className="py-2.5 px-3 text-[#64748B]">{formatVietnamDateTime(r.submitTime, true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* PART C & D: Gemini AI Analysis */}
      {aiAnalysis ? (
        <div className="bg-white rounded-2xl border border-[#CCFBF1] shadow-sm overflow-hidden">
          <div className="bg-[#F0FDFA] border-b border-[#CCFBF1] px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[#0F766E] font-bold text-sm">
              <Sparkles className="h-4.5 w-4.5" />
              <span>Phần C &amp; D — Phân tích, Kết luận &amp; Đề xuất từ Gemini AI</span>
            </div>
            <span className="text-[11px] text-[#0F766E]/80 font-mono">
              {aiAnalysis.generatedAt ? formatVietnamDateTime(aiAnalysis.generatedAt, true) : ''}
            </span>
          </div>
          <div className="p-5 space-y-4 text-xs text-[#334155] leading-relaxed">
            <div>
              <h6 className="font-bold text-[#172B3A] text-xs uppercase tracking-wide mb-1">
                Tổng quan đánh giá
              </h6>
              <p>{aiAnalysis.overviewSummary}</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-1">
                <h6 className="font-bold text-[#172B3A]">Mức độ hoàn thành</h6>
                <p>{aiAnalysis.completionAssessment}</p>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-1">
                <h6 className="font-bold text-[#172B3A]">Phân bố điểm số &amp; Tỷ lệ Đạt</h6>
                <p>{aiAnalysis.scoreDistributionAnalysis}</p>
                <p className="pt-1 text-[#0F766E] font-medium">{aiAnalysis.passFailAnalysis}</p>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
                <p className="font-bold text-emerald-800">Nhóm điểm cao (≥80%)</p>
                <p className="mt-1 text-emerald-900">{aiAnalysis.tierAnalysis.highGroup}</p>
              </div>
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3">
                <p className="font-bold text-amber-800">Nhóm trung bình (50–79%)</p>
                <p className="mt-1 text-amber-900">{aiAnalysis.tierAnalysis.mediumGroup}</p>
              </div>
              <div className="rounded-xl bg-red-50 border border-red-200 p-3">
                <p className="font-bold text-red-800">Nhóm điểm thấp (&lt;50%)</p>
                <p className="mt-1 text-red-900">{aiAnalysis.tierAnalysis.lowGroup}</p>
              </div>
            </div>
            {aiAnalysis.keyObservations?.length > 0 && (
              <div>
                <h6 className="font-bold text-[#172B3A] mb-1.5">Các vấn đề cần lưu ý</h6>
                <ul className="list-disc pl-5 space-y-1">
                  {aiAnalysis.keyObservations.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="rounded-xl bg-[#F0FDFA] border border-[#CCFBF1] p-4 space-y-2">
              <h6 className="font-bold text-[#0F766E]">Kết luận &amp; Đề xuất</h6>
              <p>{aiAnalysis.conclusion}</p>
              {aiAnalysis.recommendations?.length > 0 && (
                <ul className="list-disc pl-5 space-y-1">
                  {aiAnalysis.recommendations.map((rec, i) => (
                    <li key={i}>{rec}</li>
                  ))}
                </ul>
              )}
            </div>
            <p className="text-[11px] text-[#64748B] italic border-t border-slate-100 pt-2">
              Lưu ý minh bạch: {aiAnalysis.dataIntegrityNote}
            </p>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center space-y-2">
          <Sparkles className="h-6 w-6 text-[#0F766E] mx-auto" />
          <p className="text-xs font-semibold text-[#172B3A]">
            Chưa có bản phân tích AI cho kỳ thi này
          </p>
          <p className="text-xs text-[#64748B] max-w-md mx-auto">
            Nhấn nút <strong>&ldquo;Tạo phân tích Gemini AI&rdquo;</strong> ở trên để tổng hợp nhận định, phân bố điểm và đề xuất dựa trên dữ liệu thực tế đã thu thập.
          </p>
        </div>
      )}
    </div>
  );
};
