/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, useState } from 'react';
import {
  PieChart,
  Pie,
  Cell,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import {
  Folder,
  ShieldCheck,
  FileSpreadsheet,
  Bell,
  Lock,
  Users,
  ClipboardCheck,
  FileText,
  AlertTriangle,
  LayoutDashboard,
  Sparkles,
  Loader2,
} from 'lucide-react';
import { DriveFolder, GoogleFormInfo, SystemNotification } from '../types';
import { ErrorBoundary } from './ErrorBoundary';

const HospitalAnalyticsPanel = React.lazy(
  () => import('./hospital/HospitalAnalyticsPanel')
);

interface DashboardProps {
  forms: GoogleFormInfo[];
  folderName: string;
  folderId?: string;
  token?: string;
  knownFolders?: DriveFolder[];
  notifications: SystemNotification[];
  onMarkNotificationRead: (id: string) => void;
  onClearNotifications: () => void;
  globalAppsScriptUrl?: string;
  onResponsesDeleted?: (deletedByForm: Record<string, number>) => void;
}

type DashboardSubView = 'overview' | 'hospital-ai';

export default function Dashboard({
  forms,
  folderName,
  folderId,
  token,
  knownFolders,
  notifications,
  onMarkNotificationRead,
  onClearNotifications,
  globalAppsScriptUrl,
  onResponsesDeleted,
}: DashboardProps) {
  const [subView, setSubView] = useState<DashboardSubView>('overview');
  const totalResponses = forms.reduce((acc, f) => acc + f.responsesCount, 0);
  const activeFormsCount = forms.filter((f) => f.isAcceptingResponses).length;
  const closedFormsCount = Math.max(0, forms.length - activeFormsCount);
  const alertCount = notifications.filter((n) => n.type === 'warning' || n.type === 'error').length;

  const sortedForms = [...forms].sort((a, b) => b.responsesCount - a.responsesCount);

  const normalizeStrForMatch = (str: string) => {
    if (!str) return '';
    return str
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  };

  const evaluatorCounts: Record<string, number> = {};

  forms.forEach((f) => {
    if (!f.headers || !f.rawRows || f.rawRows.length === 0) return;

    let colIdx = f.headers.findIndex((h) => {
      const norm = normalizeStrForMatch(h);
      return norm.includes('nguoi danh gia') || norm.includes('danh gia');
    });

    if (colIdx === -1) {
      colIdx = f.headers.findIndex((h) => {
        const norm = normalizeStrForMatch(h);
        return norm.startsWith('khoa') || norm.includes('khoa /') || norm.includes('khoa/');
      });
    }

    if (colIdx === -1) {
      colIdx = f.headers.findIndex((h) => {
        const norm = normalizeStrForMatch(h);
        return norm.includes('bo phan') || norm.includes('phong ban');
      });
    }

    if (colIdx !== -1) {
      f.rawRows.forEach((row) => {
        const val = row[colIdx];
        if (val && val.trim()) {
          const trimmedVal = val.trim();
          evaluatorCounts[trimmedVal] = (evaluatorCounts[trimmedVal] || 0) + 1;
        }
      });
    }
  });

  const hasRealEvaluatorData = Object.keys(evaluatorCounts).length > 0;
  const chartColors = [
    '#0F766E',
    '#14B8A6',
    '#2563EB',
    '#16A34A',
    '#D97706',
    '#0891B2',
    '#4F46E5',
    '#64748B',
  ];

  let domainData: Array<{ name: string; value: number; color: string }> = [];

  if (hasRealEvaluatorData) {
    const sortedEvaluators = Object.entries(evaluatorCounts).sort((a, b) => b[1] - a[1]);

    const maxItems = 5;
    if (sortedEvaluators.length <= maxItems) {
      domainData = sortedEvaluators.map(([name, val], idx) => ({
        name,
        value: val,
        color: chartColors[idx % chartColors.length],
      }));
    } else {
      const topItems = sortedEvaluators.slice(0, 4);
      const remainingSum = sortedEvaluators.slice(4).reduce((sum, item) => sum + item[1], 0);

      domainData = topItems.map(([name, val], idx) => ({
        name,
        value: val,
        color: chartColors[idx % chartColors.length],
      }));

      domainData.push({
        name: 'Đối tượng / Khoa phòng khác',
        value: remainingSum,
        color: '#64748B',
      });
    }
  }

  return (
    <div className="space-y-6">
      {/* Sub-module Switcher inside Bảng vận hành */}
      <div className="bg-white border border-slate-200 rounded-2xl p-2 shadow-[var(--shadow-card)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div
          role="tablist"
          aria-label="Phân hệ Bảng vận hành"
          className="inline-flex flex-wrap items-center gap-1.5 bg-slate-100/90 p-1 rounded-xl"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'overview'}
            onClick={() => setSubView('overview')}
            className={`min-h-[38px] inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
              subView === 'overview'
                ? 'bg-white text-[#172B3A] shadow-sm border border-slate-200/70'
                : 'text-[#64748B] hover:text-[#172B3A]'
            }`}
          >
            <LayoutDashboard className="h-4 w-4 shrink-0 text-[#0F766E]" />
            <span>Tổng quan vận hành</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'hospital-ai'}
            onClick={() => setSubView('hospital-ai')}
            className={`min-h-[38px] inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
              subView === 'hospital-ai'
                ? 'bg-[#0F766E] text-white shadow-sm'
                : 'text-[#64748B] hover:text-[#0F766E]'
            }`}
          >
            <Sparkles className="h-4 w-4 shrink-0" />
            <span>Báo cáo &amp; Phân tích AI</span>
          </button>
        </div>

        <p className="text-[11px] sm:text-xs text-[#64748B] px-2 text-left sm:text-right">
          {subView === 'overview'
            ? 'Theo dõi trạng thái tiếp nhận phản hồi và nhật ký phiên làm việc'
            : 'Tổng hợp đa biểu mẫu, phân tích chất lượng bệnh viện & xuất báo cáo chuẩn'}
        </p>
      </div>

      {subView === 'hospital-ai' ? (
        <ErrorBoundary
          variant="section"
          sectionName="Báo cáo phân tích chất lượng bệnh viện bằng AI"
          onResetSection={() => setSubView('overview')}
        >
          <Suspense
            fallback={
              <div className="bg-white border border-slate-200 rounded-2xl p-12 flex flex-col items-center justify-center gap-3 text-[#64748B] shadow-[var(--shadow-card)]">
                <Loader2 className="h-7 w-7 animate-spin text-[#0F766E]" />
                <p className="text-sm font-semibold text-[#172B3A]">
                  Đang tải phân hệ báo cáo &amp; phân tích AI...
                </p>
              </div>
            }
          >
            <HospitalAnalyticsPanel
              token={token}
              folderId={folderId}
              folderName={folderName}
              knownFolders={knownFolders}
              fallbackForms={forms}
              globalAppsScriptUrl={globalAppsScriptUrl}
              onResponsesDeleted={onResponsesDeleted}
            />
          </Suspense>
        </ErrorBoundary>
      ) : (
        <>
      {/* KPI Overviews (Clean 4-column Medical SaaS Grid) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-[var(--shadow-card)] text-left flex items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <p className="text-xs font-semibold text-[#64748B]">Tổng số biểu mẫu</p>
            <p className="text-2xl sm:text-3xl font-display font-bold text-[#172B3A] tabular-nums leading-tight">
              {forms.length}
            </p>
            <p className="text-xs text-[#64748B] truncate flex items-center gap-1" title={folderName}>
              <Folder className="h-3.5 w-3.5 text-[#0F766E] shrink-0" />
              <span className="truncate">{folderName || 'Chưa chọn thư mục'}</span>
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[#F0FDFA] border border-[#CCFBF1] text-[#0F766E] flex items-center justify-center shrink-0">
            <FileText className="h-5 w-5" />
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-[var(--shadow-card)] text-left flex items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <p className="text-xs font-semibold text-[#64748B]">Biểu mẫu đang mở</p>
            <p className="text-2xl sm:text-3xl font-display font-bold text-[#172B3A] tabular-nums leading-tight">
              {activeFormsCount}
              <span className="text-sm font-medium text-[#64748B] ml-1">/ {forms.length}</span>
            </p>
            <p className="text-xs font-medium text-emerald-700">Đang tiếp nhận phản hồi</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
            <ShieldCheck className="h-5 w-5" />
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-[var(--shadow-card)] text-left flex items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <p className="text-xs font-semibold text-[#64748B]">Tổng số phản hồi</p>
            <p className="text-2xl sm:text-3xl font-display font-bold text-[#172B3A] tabular-nums leading-tight">
              {totalResponses}
            </p>
            <p className="text-xs font-medium text-[#2563EB]">Đã đồng bộ từ Sheets &amp; Forms</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 text-[#2563EB] flex items-center justify-center shrink-0">
            <FileSpreadsheet className="h-5 w-5" />
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-[var(--shadow-card)] text-left flex items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <p className="text-xs font-semibold text-[#64748B]">Đã khóa / Cảnh báo</p>
            <p className="text-2xl sm:text-3xl font-display font-bold text-[#172B3A] tabular-nums leading-tight">
              {closedFormsCount}
              <span className="text-sm font-medium text-[#64748B] ml-1.5">form</span>
            </p>
            <p className="text-xs font-medium text-amber-700 tabular-nums">
              {alertCount} sự kiện cảnh báo phiên này
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
            <Lock className="h-5 w-5" />
          </div>
        </div>
      </div>

      {/* Main Analytics Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Forms & Response Distribution */}
        <div className="lg:col-span-8 bg-white border border-slate-200 p-5 sm:p-6 rounded-2xl shadow-[var(--shadow-card)] space-y-4 text-left flex flex-col">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-4">
            <div>
              <h3 className="font-display font-bold text-base sm:text-lg text-[#172B3A]">
                Quy mô &amp; Thống kê Phản hồi theo Biểu mẫu
              </h3>
              <p className="text-xs text-[#64748B] mt-0.5">
                Sắp xếp theo số lượng phiếu khảo sát thực tế đã thu thập
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums font-semibold text-[#0F766E] bg-[#F0FDFA] border border-[#CCFBF1] px-2.5 py-1 rounded-lg self-start sm:self-auto">
              {forms.length} biểu mẫu
            </span>
          </div>

          <div className="w-full max-h-[420px] overflow-y-auto pr-1 space-y-3 scrollbar-thin">
            {forms.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center text-[#64748B] space-y-2">
                <FileText className="h-9 w-9 text-slate-300" />
                <p className="text-sm font-semibold text-[#172B3A]">Chưa có dữ liệu biểu mẫu</p>
                <p className="text-xs max-w-sm">
                  Thư mục hiện chưa có Google Form nào để thống kê phản hồi.
                </p>
              </div>
            ) : (
              (() => {
                const maxResponses = Math.max(...forms.map((f) => f.responsesCount), 1);
                return sortedForms.map((form) => {
                  const percent = Math.min(100, Math.round((form.responsesCount / maxResponses) * 100));
                  return (
                    <div
                      key={form.id}
                      className="p-3.5 sm:p-4 rounded-xl border border-slate-200/80 hover:border-[#14B8A6] bg-[#F8FAFC]/60 hover:bg-[#F0FDFA]/30 transition-colors space-y-2.5"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
                                form.isAcceptingResponses
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-red-50 text-red-700 border-red-200'
                              }`}
                            >
                              {form.isAcceptingResponses ? 'Đang mở' : 'Đã khóa'}
                            </span>
                            <span className="text-[11px] font-mono tabular-nums text-[#64748B]">
                              ID: {form.id.substring(0, 8)}...
                            </span>
                          </div>
                          <h4 className="font-semibold text-sm text-[#172B3A] leading-snug break-words">
                            {form.title}
                          </h4>
                        </div>

                        <div className="shrink-0 self-start">
                          <span className="inline-flex items-baseline gap-1 font-mono tabular-nums text-sm font-bold text-[#0F766E] bg-white px-3 py-1 rounded-lg border border-slate-200">
                            {form.responsesCount}
                            <span className="text-xs font-sans font-medium text-[#64748B]">phản hồi</span>
                          </span>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="w-full bg-slate-200/70 rounded-full h-2 overflow-hidden">
                          <div
                            className="bg-[#0F766E] h-full rounded-full transition-all duration-500"
                            style={{ width: `${percent}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-xs text-[#64748B] tabular-nums">
                          <span className="font-medium text-[#0F766E]">Tỷ trọng: {percent}%</span>
                          <span>{form.questions.length} câu hỏi</span>
                        </div>
                      </div>
                    </div>
                  );
                });
              })()
            )}
          </div>
        </div>

        {/* Right Column: Evaluator / Department Breakdown */}
        <div className="lg:col-span-4 bg-white border border-slate-200 p-5 sm:p-6 rounded-2xl shadow-[var(--shadow-card)] flex flex-col justify-between text-left">
          <div className="border-b border-slate-100 pb-4">
            <h3 className="font-display font-bold text-base sm:text-lg text-[#172B3A]">
              Phân bổ Người đánh giá / Khoa
            </h3>
            <p className="text-xs text-[#64748B] mt-0.5">
              Tổng hợp tự động từ cột Người đánh giá hoặc Khoa phòng trong Sheets
            </p>
          </div>

          {!hasRealEvaluatorData ? (
            <div className="flex-1 min-h-[240px] flex flex-col items-center justify-center text-center text-[#64748B] px-3 py-8 space-y-2.5">
              <div className="w-11 h-11 rounded-xl bg-slate-100 text-[#64748B] flex items-center justify-center">
                <Users className="h-5 w-5" />
              </div>
              <p className="text-xs sm:text-sm font-semibold text-[#172B3A]">
                Chưa có dữ liệu phân nhóm theo Khoa/Người đánh giá
              </p>
              <p className="text-xs text-[#64748B] leading-relaxed">
                Khi biểu mẫu có phản hồi chứa cột "Người đánh giá", "Khoa" hoặc "Phòng ban", biểu đồ tỷ lệ thực tế sẽ hiển thị tại đây.
              </p>
            </div>
          ) : (
            <div className="flex-1 flex flex-col justify-between pt-3">
              <div className="h-[190px] w-full flex justify-center items-center">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={domainData}
                      cx="50%"
                      cy="50%"
                      innerRadius={50}
                      outerRadius={76}
                      paddingAngle={3}
                      dataKey="value"
                    >
                      {domainData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        borderRadius: '12px',
                        border: '1px solid #e2e8f0',
                        fontSize: '12px',
                        boxShadow: '0 4px 12px rgba(16,27,45,0.08)',
                      }}
                      formatter={(value, name) => [`${value} phản hồi`, name]}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="space-y-2 mt-4 text-left text-xs text-[#172B3A] border-t border-slate-100 pt-3">
                {(() => {
                  const currentTotal = domainData.reduce((sum, d) => sum + d.value, 0) || 1;
                  return domainData.map((item, idx) => {
                    const pct = ((item.value / currentTotal) * 100).toFixed(1);
                    return (
                      <div
                        key={idx}
                        className="flex items-center justify-between py-1 px-1.5 rounded-lg hover:bg-slate-50 transition-colors gap-2"
                      >
                        <span className="flex items-center gap-2 min-w-0 flex-1">
                          <span
                            className="h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: item.color }}
                          />
                          <span className="truncate font-medium text-[#172B3A]" title={item.name}>
                            {item.name}
                          </span>
                        </span>
                        <span className="font-mono tabular-nums text-[#64748B] font-semibold shrink-0 flex items-center gap-1.5">
                          <span>{item.value}</span>
                          <span className="text-slate-300">|</span>
                          <span className="text-[#0F766E] font-bold">{pct}%</span>
                        </span>
                      </div>
                    );
                  });
                })()}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Activity & Security Audit Log Panel (Clean Healthcare Surface) */}
      <div className="bg-white border border-slate-200 p-5 sm:p-6 rounded-2xl shadow-[var(--shadow-card)] text-left">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div className="space-y-1">
            <h3 className="font-display font-bold text-[#172B3A] text-base sm:text-lg flex items-center gap-2">
              <Bell className="h-4.5 w-4.5 text-[#0F766E] shrink-0" />
              <span>Nhật ký Hoạt động &amp; Kiểm soát Bảo mật</span>
            </h3>
            <p className="text-xs text-[#64748B]">
              Ghi nhận các thay đổi cấu hình, lịch đóng/mở tự động và đồng bộ dữ liệu thực tế trong phiên làm việc
            </p>
          </div>

          {notifications.length > 0 && (
            <button
              type="button"
              onClick={onClearNotifications}
              className="min-h-[38px] text-xs text-[#64748B] hover:text-red-600 font-semibold border border-slate-200 hover:border-red-200 hover:bg-red-50/50 px-3.5 py-1.5 rounded-xl transition-colors cursor-pointer self-start sm:self-auto"
            >
              Xóa nhật ký phiên
            </button>
          )}
        </div>

        <div className="divide-y divide-slate-100 max-h-[320px] overflow-y-auto mt-2 scrollbar-thin">
          {notifications.length === 0 ? (
            <div className="py-12 text-center text-[#64748B] space-y-2">
              <ClipboardCheck className="h-9 w-9 text-[#0F766E] mx-auto opacity-80" />
              <p className="text-sm font-semibold text-[#172B3A]">Chưa có sự kiện mới trong phiên này</p>
              <p className="text-xs text-[#64748B] max-w-md mx-auto">
                Các thao tác lưu cấu hình, đóng/mở cổng nhận phản hồi, hẹn giờ tự động hoặc xóa dữ liệu sẽ được ghi lại tại đây.
              </p>
            </div>
          ) : (
            notifications.map((notif) => (
              <div
                key={notif.id}
                className={`py-3.5 px-2 flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 ${
                  !notif.read ? 'bg-[#F0FDFA]/40 rounded-xl my-1 px-3' : ''
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span className="shrink-0 mt-0.5">
                    {notif.type === 'warning' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-amber-50 text-amber-800 border border-amber-200 rounded-md text-[11px] font-semibold">
                        <AlertTriangle className="h-3 w-3" />
                        Cảnh báo
                      </span>
                    )}
                    {notif.type === 'error' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-red-50 text-red-700 border border-red-200 rounded-md text-[11px] font-semibold">
                        Lỗi
                      </span>
                    )}
                    {notif.type === 'success' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-md text-[11px] font-semibold">
                        Đồng bộ
                      </span>
                    )}
                    {notif.type === 'info' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-blue-50 text-[#2563EB] border border-blue-200 rounded-md text-[11px] font-semibold">
                        Thông tin
                      </span>
                    )}
                  </span>

                  <div className="min-w-0 flex-1">
                    <h5 className="font-semibold text-xs sm:text-sm text-[#172B3A] break-words">
                      {notif.formName}
                    </h5>
                    <p className="text-[#64748B] leading-relaxed mt-0.5 text-xs break-words">
                      {notif.message}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0 self-end sm:self-start">
                  <span className="text-[11px] font-mono tabular-nums text-[#64748B]">
                    {new Date(notif.timestamp).toLocaleTimeString('vi-VN', {
                      timeZone: 'Asia/Ho_Chi_Minh',
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                      hour12: false,
                    })}
                  </span>
                  {!notif.read && (
                    <button
                      type="button"
                      onClick={() => onMarkNotificationRead(notif.id)}
                      className="text-[11px] font-semibold text-[#0F766E] hover:underline cursor-pointer"
                      title="Đánh dấu đã đọc"
                    >
                      Đã xem
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
        </>
      )}
    </div>
  );
}
