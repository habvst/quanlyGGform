/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import {
  FileSpreadsheet,
  Settings,
  Eye,
  Clock,
  ShieldCheck,
  Mail,
  ExternalLink,
  Folder,
  MoreVertical,
  Power,
  CheckCircle2,
  Lock,
} from 'lucide-react';
import { GoogleFormInfo } from '../types';

interface FormCardProps {
  key?: string | number | any;
  form: GoogleFormInfo;
  onOpenSettings: (form: GoogleFormInfo) => void | any;
  onOpenResponses: (form: GoogleFormInfo) => void | Promise<void> | any;
  onToggleStatus: (formId: string, currentStatus: boolean) => void | Promise<void> | any;
}

export default function FormCard({
  form,
  onOpenSettings,
  onOpenResponses,
  onToggleStatus,
}: FormCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [menuOpen]);

  const settings = form.settings;
  const isTimeLimitActive = settings?.enableTimeLimit;
  const isMaxResActive = settings?.enableMaxResponses;
  const isWhitelistActive = settings?.enableEmailWhitelist;

  return (
    <article className="bg-white rounded-2xl border border-slate-200 shadow-[var(--shadow-card)] hover:shadow-md hover:border-[#14B8A6] transition-all duration-200 overflow-hidden flex flex-col h-full min-w-0 group relative">
      {/* Top status indicator line */}
      <div
        className={`h-1 shrink-0 ${
          form.isAcceptingResponses ? 'bg-[#0F766E]' : 'bg-slate-300'
        }`}
      />

      <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
        <div className="space-y-3.5 text-left">
          {/* Top metadata row: Form ID + Status + Quick Menu */}
          <div className="flex items-start justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <span
                className="inline-flex items-center text-[11px] font-mono tabular-nums font-medium bg-slate-100 text-[#64748B] px-2 py-1 rounded-lg border border-slate-200/80 whitespace-nowrap shrink-0"
                title={`Form ID: ${form.id}`}
              >
                ID: {form.id.substring(0, 6)}
              </span>

              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border whitespace-nowrap shrink-0 ${
                  form.isAcceptingResponses
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-red-50 text-red-700 border-red-200'
                }`}
              >
                {form.isAcceptingResponses ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <Lock className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>{form.isAcceptingResponses ? 'Đang nhận' : 'Đã khóa'}</span>
              </span>
            </div>

            <div className="flex items-center gap-0.5 shrink-0 relative -mt-0.5 -mr-1" ref={menuRef}>
              <a
                href={`https://docs.google.com/forms/d/${form.id}/edit`}
                target="_blank"
                rel="noopener noreferrer"
                title="Mở Google Form gốc để chỉnh sửa"
                className="hidden sm:inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:bg-blue-50 px-2 py-1.5 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                <span>Sửa Form</span>
              </a>

              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                className="w-8 h-8 flex items-center justify-center rounded-lg text-[#64748B] hover:text-[#172B3A] hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
                aria-label="Tùy chọn biểu mẫu"
                aria-expanded={menuOpen}
              >
                <MoreVertical className="h-4 w-4" />
              </button>

              {menuOpen && (
                <div className="absolute right-0 top-10 z-20 w-52 bg-white rounded-xl border border-slate-200 shadow-lg py-1.5 animate-in">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onToggleStatus(form.id, form.isAcceptingResponses);
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-[#172B3A] hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                  >
                    <Power
                      className={`h-4 w-4 ${
                        form.isAcceptingResponses ? 'text-red-600' : 'text-emerald-600'
                      }`}
                    />
                    <span>
                      {form.isAcceptingResponses ? 'Tạm dừng nhận phản hồi' : 'Mở lại cổng nhận phản hồi'}
                    </span>
                  </button>
                  <a
                    href={`https://docs.google.com/forms/d/${form.id}/edit`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setMenuOpen(false)}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-[#2563EB] hover:bg-blue-50/50 flex items-center gap-2.5"
                  >
                    <ExternalLink className="h-4 w-4" />
                    <span>Mở Google Form gốc</span>
                  </a>
                </div>
              )}
            </div>
          </div>

          {/* Title & Connection status */}
          <div className="space-y-2">
            <h3
              className="font-display font-bold text-[15px] sm:text-base text-[#172B3A] line-clamp-2 leading-snug group-hover:text-[#0F766E] transition-colors"
              title={form.title}
            >
              {form.title}
            </h3>

            <div className="flex flex-wrap items-center gap-1.5">
              {form.linkedSheetId ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium bg-[#F0FDFA] text-[#0F766E] px-2 py-0.5 rounded-md border border-[#CCFBF1]">
                  <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
                  <span>Đã liên kết Google Sheet</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium bg-amber-50 text-amber-800 px-2 py-0.5 rounded-md border border-amber-200">
                  <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
                  <span>Chưa liên kết Google Sheet</span>
                </span>
              )}

              {form.folderPath && (
                <span
                  title={`Thư mục: ${form.folderPath}`}
                  className="inline-flex items-center gap-1 text-[11px] font-medium bg-slate-100 text-[#64748B] px-2 py-0.5 rounded-md border border-slate-200 max-w-full"
                >
                  <Folder className="h-3.5 w-3.5 text-[#0F766E] shrink-0" />
                  <span className="truncate max-w-[190px]">{form.folderPath}</span>
                </span>
              )}
            </div>

            <p className="text-[#64748B] text-xs line-clamp-2 min-h-[34px] leading-relaxed">
              {form.description || 'Chưa có mô tả chi tiết cho biểu mẫu này.'}
            </p>
          </div>

          {/* Numeric Summary Bar */}
          <div className="bg-[#F8FAFC] rounded-xl px-4 py-3 flex items-center justify-between border border-slate-200/80">
            <div>
              <span className="block text-[11px] font-medium text-[#64748B]">Tổng phản hồi</span>
              <span className="text-xl font-display font-bold tabular-nums text-[#172B3A] mt-0.5 block leading-tight">
                {form.responsesCount}
              </span>
            </div>

            <div className="h-8 w-px bg-slate-200" />

            <div className="text-right">
              <span className="block text-[11px] font-medium text-[#64748B]">Số câu hỏi</span>
              <span className="text-xl font-display font-bold tabular-nums text-[#172B3A] mt-0.5 block leading-tight">
                {form.questions.length}
              </span>
            </div>
          </div>

          {/* Protection Rules Summary */}
          <div className="space-y-1.5">
            <span className="block text-[11px] font-semibold text-[#64748B]">
              Cấu hình kiểm soát &amp; bảo mật
            </span>

            <div className="space-y-1.5">
              <div
                className={`flex items-center justify-between gap-2 text-xs px-3 py-2 rounded-xl border ${
                  isTimeLimitActive
                    ? 'bg-[#F0FDFA] border-[#99F6E4] text-[#0F766E]'
                    : 'bg-white border-slate-200/80 text-[#64748B]'
                }`}
              >
                <span className="flex items-center gap-2 font-medium truncate">
                  <Clock className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Giới hạn thời gian</span>
                </span>
                <span className="font-mono text-[11px] font-semibold shrink-0">
                  {isTimeLimitActive ? 'Đang bật' : 'Tắt'}
                </span>
              </div>

              <div
                className={`flex items-center justify-between gap-2 text-xs px-3 py-2 rounded-xl border ${
                  isMaxResActive
                    ? 'bg-blue-50/70 border-blue-200 text-[#2563EB]'
                    : 'bg-white border-slate-200/80 text-[#64748B]'
                }`}
              >
                <span className="flex items-center gap-2 font-medium truncate">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Hạn ngạch phản hồi</span>
                </span>
                <span className="font-mono tabular-nums text-[11px] font-semibold shrink-0">
                  {isMaxResActive ? `${settings?.maxResponses} lượt` : 'Tắt'}
                </span>
              </div>

              <div
                className={`flex items-center justify-between gap-2 text-xs px-3 py-2 rounded-xl border ${
                  isWhitelistActive
                    ? 'bg-emerald-50/70 border-emerald-200 text-emerald-700'
                    : 'bg-white border-slate-200/80 text-[#64748B]'
                }`}
              >
                <span className="flex items-center gap-2 font-medium truncate">
                  <Mail className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Whitelist Email</span>
                </span>
                <span className="font-mono text-[11px] font-semibold shrink-0">
                  {isWhitelistActive ? 'Đang bật' : 'Tắt'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions (touch-friendly >= 44px) */}
        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={() => onOpenSettings(form)}
            className="min-h-[44px] flex items-center justify-center gap-1.5 border border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50 text-[#172B3A] px-2.5 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap active:scale-98 transition-all cursor-pointer"
          >
            <Settings className="h-4 w-4 text-[#64748B] shrink-0" />
            <span className="truncate">Định cấu hình</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenResponses(form)}
            className="min-h-[44px] flex items-center justify-center gap-1.5 bg-[#0F766E] hover:bg-[#0D5E58] text-white px-2.5 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap active:scale-98 transition-all shadow-sm cursor-pointer"
          >
            <Eye className="h-4 w-4 shrink-0" />
            <span className="truncate">Xét phản hồi</span>
          </button>
        </div>
      </div>
    </article>
  );
}
