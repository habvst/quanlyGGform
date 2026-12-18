/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { AlertTriangle, ShieldAlert, CheckCircle2, Info, X, ChevronDown, ChevronUp, Monitor } from 'lucide-react';
import { BrowserCompatibilityReport } from '../lib/browserCompat';

interface CompatibilityBannerProps {
  report: BrowserCompatibilityReport;
}

const DISMISS_SESSION_KEY = 'medform_compat_banner_dismissed';

export const CompatibilityBanner: React.FC<CompatibilityBannerProps> = ({ report }) => {
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return typeof sessionStorage !== 'undefined' && sessionStorage.getItem(DISMISS_SESSION_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [showDetails, setShowDetails] = useState(false);

  useEffect(() => {
    if (!showDetails) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowDetails(false);
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [showDetails]);

  if (report.status === 'fully_supported' && !report.isLowSpecDevice) {
    return null;
  }

  if (dismissed && report.status !== 'unsupported') {
    return null;
  }

  const handleDismiss = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem(DISMISS_SESSION_KEY, '1');
    } catch {
      // Ignore if sessionStorage is unavailable
    }
  };

  const isUnsupported = report.status === 'unsupported';

  return (
    <div
      role="region"
      aria-label="Thông báo tương thích trình duyệt"
      className={`border-b px-3.5 sm:px-6 lg:px-8 py-2.5 text-left ${
        isUnsupported
          ? 'bg-red-50 border-red-200 text-red-900'
          : 'bg-amber-50 border-amber-200 text-amber-950'
      }`}
    >
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-start sm:items-center gap-2.5 min-w-0">
          {isUnsupported ? (
            <ShieldAlert className="h-4.5 w-4.5 text-red-600 shrink-0 mt-0.5 sm:mt-0" />
          ) : (
            <AlertTriangle className="h-4.5 w-4.5 text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
          )}
          <div className="min-w-0 text-xs leading-relaxed">
            <span className="font-bold">
              {isUnsupported
                ? 'Trình duyệt thiếu API nền tảng bắt buộc: '
                : 'MEDFORM OS đang chạy trong chế độ tương thích môi trường cũ '}
            </span>
            <span className="text-[#172B3A]">
              {isUnsupported
                ? report.blockingIssues.join(' ')
                : `(${report.browserName}${report.browserVersion ? ` ${report.browserVersion}` : ''} · ${report.osName}). Một số hiệu ứng hình ảnh đã được tối giản để giữ tốc độ ổn định; để đảm bảo an toàn dữ liệu y tế, nên nâng cấp trình duyệt/hệ điều hành khi có điều kiện.`}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
          <button
            type="button"
            onClick={() => setShowDetails((prev) => !prev)}
            className="min-h-[34px] px-2.5 py-1 rounded-lg bg-white border border-amber-300/80 hover:bg-amber-100/50 text-xs font-semibold text-[#172B3A] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Monitor className="h-3.5 w-3.5 text-[#0F766E]" />
            <span>Chi tiết môi trường</span>
            {showDetails ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>

          {!isUnsupported && (
            <button
              type="button"
              onClick={handleDismiss}
              className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-lg hover:bg-amber-200/50 text-amber-800 cursor-pointer"
              title="Ẩn thông báo trong phiên này"
              aria-label="Ẩn thông báo tương thích"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {showDetails && (
        <div className="max-w-7xl mx-auto mt-3 pt-3 border-t border-amber-200/80 grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
          <div className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-2">
            <p className="font-bold text-[#172B3A] flex items-center gap-1.5">
              <Info className="h-4 w-4 text-[#0F766E]" />
              <span>Kết quả kiểm tra tính năng (Feature Detection)</span>
            </p>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
              {[
                { label: 'Fetch / Google REST API', ok: report.features.fetchApi },
                { label: 'LocalStorage phiên', ok: report.features.localStorage },
                { label: 'File / Blob / Xuất Excel-PDF', ok: report.features.urlAndBlob && report.features.fileReader },
                { label: 'CSS Grid & Variables', ok: report.features.cssGrid && report.features.cssVariables },
                { label: 'Clipboard (hoặc dự phòng)', ok: report.features.clipboardAsync, fallback: true },
                { label: 'CSS color-mix / backdrop', ok: report.features.cssColorMix && report.features.cssBackdropFilter, fallback: true },
              ].map((item, idx) => (
                <div key={idx} className="flex items-center gap-1.5 text-[#172B3A]">
                  <CheckCircle2
                    className={`h-3.5 w-3.5 shrink-0 ${
                      item.ok ? 'text-emerald-600' : item.fallback ? 'text-amber-600' : 'text-red-600'
                    }`}
                  />
                  <span className="truncate">
                    {item.label}
                    {!item.ok && item.fallback ? ' (Fallback)' : ''}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-2">
            <p className="font-bold text-[#172B3A] flex items-center gap-1.5">
              <ShieldAlert className="h-4 w-4 text-amber-600" />
              <span>Khuyến nghị an toàn &amp; vận hành cho Windows 7 / Chrome 109</span>
            </p>
            <ul className="space-y-1 text-[11px] text-[#64748B] leading-relaxed">
              {report.securityNotes.map((note, idx) => (
                <li key={idx}>• {note}</li>
              ))}
              <li>
                • Nếu bảng có nhiều phản hồi trên máy RAM 2GB–4GB, nên bật chế độ <strong>Rút gọn</strong> và dùng phân trang 25 dòng/trang.
              </li>
              <li>
                • Không nhấn &quot;Tiếp tục truy cập không an toàn&quot; nếu trình duyệt báo lỗi chứng chỉ SSL/HTTPS.
              </li>
            </ul>
          </div>
        </div>
      )}
    </div>
  );
};

export default CompatibilityBanner;
