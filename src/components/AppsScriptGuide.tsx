/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Clipboard, Check, HelpCircle, Activity, FileCode, Calendar, Globe, Save, AlertCircle, Loader2, Clock, Zap } from 'lucide-react';
import { copyTextSafely } from '../lib/clipboard';
import { buildUnifiedAppsScriptCode } from '../lib/examAppsScriptTemplate';

interface AppsScriptGuideProps {
  folderId: string;
  folderName: string;
  globalAppsScriptUrl: string;
  setGlobalAppsScriptUrl: (url: string) => void;
  onSaveGlobalAppsScript: () => void;
  isSavingGlobalAppsScript: boolean;
}

export default function AppsScriptGuide({ 
  folderId, 
  folderName,
  globalAppsScriptUrl,
  setGlobalAppsScriptUrl,
  onSaveGlobalAppsScript,
  isSavingGlobalAppsScript
}: AppsScriptGuideProps) {
  const [copied, setCopied] = useState(false);
  const [isTestingTrigger, setIsTestingTrigger] = useState(false);
  const [triggerStatus, setTriggerStatus] = useState<{ type: 'success' | 'warning' | 'error'; text: string } | null>(null);

  // Unified Google Apps Script v3.0 (Form Manager + Online Exam Mode 24/7 Engine)
  const appsScriptCode = buildUnifiedAppsScriptCode(folderId, folderName);

  const copyToClipboard = async () => {
    const ok = await copyTextSafely(appsScriptCode);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const isSafeAppsScriptUrl = (raw: string): boolean => {
    try {
      const u = new URL(raw);
      return (
        u.protocol === 'https:' &&
        (u.hostname === 'script.google.com' || u.hostname === 'script.googleusercontent.com')
      );
    } catch {
      return false;
    }
  };

  const handleVerifyAndEnableCloudTrigger = async () => {
    const cleanUrl = globalAppsScriptUrl.trim();
    if (!cleanUrl || isTestingTrigger) return;
    if (!isSafeAppsScriptUrl(cleanUrl)) {
      setTriggerStatus({
        type: 'error',
        text: 'URL không hợp lệ. Chỉ chấp nhận liên kết https://script.google.com/macros/s/.../exec',
      });
      return;
    }
    if (/\/dev(\?|$)/i.test(cleanUrl)) {
      setTriggerStatus({
        type: 'warning',
        text: 'URL bạn dán đang là bản thử nghiệm (/dev) nên Google chặn truy cập tự động. Vui lòng chọn Triển khai → Triển khai mới (Web App, quyền truy cập: Anyone) và dán URL kết thúc bằng /exec.',
      });
      return;
    }

    setIsTestingTrigger(true);
    setTriggerStatus(null);
    try {
      const res = await fetch('/api/apps-script-proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: cleanUrl,
          payload: { action: 'ensure_time_trigger' },
        }),
      });
      const rawText = await res.text();
      let data: any = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        data = null;
      }

      // Fallback: if proxy returned non-JSON (e.g., platform proxy intercept), try safe CORS-simple direct POST
      if (!data) {
        try {
          const directRes = await fetch(cleanUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            redirect: 'follow',
            body: JSON.stringify({ action: 'ensure_time_trigger' }),
          });
          const directText = await directRes.text();
          try {
            data = directText.trim() ? JSON.parse(directText.trim()) : null;
          } catch {
            data = null;
          }
          if (!data) {
            setTriggerStatus({
              type: 'warning',
              text: `Chưa nhận được JSON từ Apps Script (mã proxy HTTP ${res.status}, trực tiếp HTTP ${directRes.status}, độ dài ${directText.trim().length}). Hãy đảm bảo bạn đã dán mã v4.0, lưu (Ctrl+S), chọn Triển khai → Triển khai mới (Web App, Anyone) và kiểm tra đúng URL /exec.`,
            });
            return;
          }
        } catch (directErr: any) {
          const preview = rawText.trim().replace(/\s+/g, ' ').slice(0, 120);
          setTriggerStatus({
            type: 'warning',
            text: `Phản hồi máy chủ trung gian không đúng JSON (HTTP ${res.status}${preview ? `, "${preview}"` : ''}) và gọi trực tiếp bị chặn (${directErr?.message || 'CORS'}). Hãy kiểm tra quyền Web App là "Anyone" và dùng URL /exec.`,
          });
          return;
        }
      }

      if (data?.status === 'success' && data?.triggerActive) {
        setTriggerStatus({
          type: 'success',
          text: data.created
            ? 'Đã kích hoạt mới bộ đếm giờ chạy ngầm 24/7 trên Google Cloud! Lịch đóng/mở biểu mẫu sẽ chạy chính xác mỗi phút ngay cả khi tắt ứng dụng và máy tính.'
            : 'Bộ đếm giờ chạy ngầm 24/7 trên Google Cloud đang hoạt động bình thường (kiểm tra tự động mỗi 1 phút).',
        });
      } else if (data?.status === 'success' && data?.triggerActive === false) {
        const rawMsg = String(data?.triggerError || data?.message || '');
        const isMissingScriptAppScope =
          /script\.scriptapp|getProjectTriggers|Không có quyền|Bạn không có quyền/i.test(rawMsg);
        setTriggerStatus({
          type: 'warning',
          text: isMissingScriptAppScope
            ? 'Apps Script chưa được cấp quyền tạo Trigger tự động (script.scriptapp). Cách sửa trong 10 giây: (1) Mở trình soạn thảo Apps Script → chọn hàm setupAllTriggers ở thanh trên → nhấn Chạy (Run) → Xem lại quyền → Cho phép (Allow). (2) Sau đó chọn Triển khai → Quản lý bản triển khai → biểu tượng bút chì → Phiên bản mới → Triển khai. (3) Quay lại đây nhấn Kích hoạt hẹn giờ 24/7.'
            : rawMsg || 'Web App đã phản hồi nhưng chưa cấp quyền tạo Trigger tự động. Hãy bật Trigger thủ công cho hàm checkScheduledForms theo Bước 3.',
        });
      } else if (
        data?.status === 'empty_response' ||
        data?.status === 'invalid_json'
      ) {
        setTriggerStatus({
          type: 'warning',
          text: data?.error || 'Apps Script trả về phản hồi rỗng hoặc không hợp lệ.',
        });
      } else if (
        data?.status === 'auth_required' ||
        data?.status === 'html_error' ||
        data?.status === 'not_found' ||
        data?.status === 'network_error'
      ) {
        setTriggerStatus({
          type: 'error',
          text: data?.error || 'Không thể kết nối tới Web App Apps Script.',
        });
      } else if (data?.error) {
        setTriggerStatus({
          type: 'error',
          text: data.error,
        });
      } else {
        setTriggerStatus({
          type: 'warning',
          text: 'Apps Script hiện tại là phiên bản cũ (chưa có hàm checkScheduledForms). Vui lòng sao chép lại mã mới bên dưới, dán vào Apps Script và chọn "Triển khai mới (New deployment)".',
        });
      }
    } catch (err: any) {
      setTriggerStatus({
        type: 'error',
        text: `Không thể kết nối tới Web App Apps Script: ${err?.message || 'Vui lòng kiểm tra lại URL và quyền truy cập Anyone.'}`,
      });
    } finally {
      setIsTestingTrigger(false);
    }
  };

  return (
    <div id="apps-script-guide" className="bg-white rounded-2xl border border-slate-200 shadow-[var(--shadow-card)] overflow-hidden mb-8 text-left">
      {/* Header Banner */}
      <div className="bg-[#101B2D] border-b border-slate-800 px-5 sm:px-6 py-5 text-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="p-2.5 bg-[#0F766E]/25 border border-[#14B8A6]/30 rounded-xl text-[#14B8A6] shrink-0">
            <Activity className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h3 className="font-display font-bold text-base sm:text-lg text-white leading-snug">
              Đồng bộ tự động Google Apps Script v4.0
            </h3>
            <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">
              Bao gồm đầy đủ quản lý biểu mẫu, tự động đóng/mở 24/7, Thi trực tuyến v3.0 và Tự động điền nhiều Form (Batch v4.0)
            </p>
          </div>
        </div>
        <div className="shrink-0 self-start sm:self-center">
          {globalAppsScriptUrl ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              <Check className="h-3.5 w-3.5" />
              <span>Đã kết nối Web App</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
              <AlertCircle className="h-3.5 w-3.5" />
              <span>Chưa liên kết Web App</span>
            </span>
          )}
        </div>
      </div>

      <div className="p-4 sm:p-6 space-y-6">
        {/* Global Apps Script Connection Section */}
        <div className="bg-[#F8FAFC] border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex items-start gap-3 text-left">
            <div className="p-2.5 bg-[#F0FDFA] text-[#0F766E] rounded-xl border border-[#CCFBF1] shrink-0">
              <Globe className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h4 className="font-display font-bold text-sm text-[#172B3A]">
                Liên kết địa chỉ Google Apps Script Web App
              </h4>
              <p className="text-xs text-[#64748B] mt-1 max-w-3xl leading-relaxed">
                Dán URL <strong className="font-semibold text-[#172B3A]">Web App (/exec)</strong> sau khi triển khai trong Apps Script. Địa chỉ này áp dụng chung cho toàn bộ biểu mẫu trong thư mục <strong className="text-[#0F766E]">{folderName}</strong>.
              </p>
            </div>
          </div>

          <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center">
            <div className="flex-1 min-w-0">
              <input
                type="url"
                placeholder="https://script.google.com/macros/s/.../exec"
                value={globalAppsScriptUrl}
                onChange={(e) => setGlobalAppsScriptUrl(e.target.value)}
                className="w-full min-h-[44px] text-xs sm:text-sm border border-slate-200 rounded-xl px-4 py-2.5 bg-white focus:border-[#0F766E] outline-none transition-colors text-[#172B3A] font-medium font-mono"
              />
            </div>
            <button
              type="button"
              onClick={onSaveGlobalAppsScript}
              disabled={isSavingGlobalAppsScript}
              className="min-h-[44px] md:w-44 shrink-0 flex items-center justify-center gap-2 bg-[#0F766E] hover:bg-[#0D5E58] disabled:bg-slate-200 disabled:text-slate-400 text-white rounded-xl px-4 py-2.5 text-xs font-semibold transition-colors cursor-pointer shadow-sm"
            >
              {isSavingGlobalAppsScript ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Đang lưu...</span>
                </>
              ) : (
                <>
                  <Save className="h-4 w-4" />
                  <span>Lưu liên kết</span>
                </>
              )}
            </button>
          </div>

          {!globalAppsScriptUrl ? (
            <div className="flex items-start gap-2.5 text-xs text-amber-800 bg-amber-50 rounded-xl border border-amber-200 p-3.5">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
              <p className="leading-relaxed">
                Chưa có liên kết Apps Script Web App chung. Khi chưa kết nối, tính năng <strong className="font-semibold">hẹn giờ đóng/mở Form chỉ chạy khi trình duyệt mở</strong> và thao tác xóa phản hồi chỉ thực hiện trên Google Sheets.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-emerald-800 bg-emerald-50/70 rounded-xl border border-emerald-200 p-3.5">
                <div className="flex items-start gap-2.5">
                  <Check className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
                  <p className="leading-relaxed">
                    Đã liên kết Web App. Sau khi dán mã mới và chọn <strong className="font-semibold">Triển khai mới (New deployment)</strong>, hãy nhấn nút bên cạnh để kích hoạt bộ đếm giờ chạy ngầm 24/7 trên Google Cloud.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleVerifyAndEnableCloudTrigger}
                  disabled={isTestingTrigger}
                  className="min-h-[40px] shrink-0 inline-flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-300 text-white px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                >
                  {isTestingTrigger ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Đang kích hoạt...</span>
                    </>
                  ) : (
                    <>
                      <Clock className="h-3.5 w-3.5" />
                      <span>Kích hoạt hẹn giờ 24/7</span>
                    </>
                  )}
                </button>
              </div>

              {triggerStatus && (
                <div
                  className={`flex items-start gap-2.5 text-xs rounded-xl border p-3.5 ${
                    triggerStatus.type === 'success'
                      ? 'bg-[#F0FDFA] text-[#0F766E] border-[#99F6E4]'
                      : triggerStatus.type === 'warning'
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-red-50 text-red-700 border-red-200'
                  }`}
                >
                  {triggerStatus.type === 'success' ? (
                    <Zap className="h-4 w-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  )}
                  <p className="leading-relaxed font-medium">{triggerStatus.text}</p>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Instructions Column */}
          <div className="lg:col-span-5 space-y-4">
            <h4 className="font-display font-bold text-sm text-[#172B3A] flex items-center gap-2">
              <FileCode className="h-4.5 w-4.5 text-[#0F766E]" />
              <span>Quy trình cài đặt 3 bước</span>
            </h4>

            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <span className="flex items-center justify-center font-mono tabular-nums font-bold text-xs bg-slate-100 text-[#172B3A] h-7 w-7 rounded-lg shrink-0 border border-slate-200">
                  01
                </span>
                <p className="text-[#64748B] text-xs leading-relaxed pt-0.5">
                  Mở tệp <strong className="text-[#172B3A] font-semibold">Google Sheets</strong> chứa dữ liệu trả lời của biểu mẫu, chọn <strong className="text-[#172B3A] font-semibold">Tiện ích mở rộng &rarr; Apps Script</strong>.
                </p>
              </div>

              <div className="flex items-start gap-3">
                <span className="flex items-center justify-center font-mono tabular-nums font-bold text-xs bg-slate-100 text-[#172B3A] h-7 w-7 rounded-lg shrink-0 border border-slate-200">
                  02
                </span>
                <p className="text-[#64748B] text-xs leading-relaxed pt-0.5">
                  Xóa mã mặc định, <strong className="text-[#0F766E] font-semibold">dán đoạn mã bên phải</strong> vào và nhấn <kbd className="bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded text-[11px] font-mono font-semibold text-[#172B3A]">Ctrl + S</kbd>. Sau đó chọn <strong className="text-[#172B3A] font-semibold">Triển khai &rarr; Triển khai mới (Web App, quyền truy cập: Anyone)</strong> và dán URL vào ô phía trên.
                </p>
              </div>

              <div className="flex items-start gap-3">
                <span className="flex items-center justify-center font-mono tabular-nums font-bold text-xs bg-[#0F766E] text-white h-7 w-7 rounded-lg shrink-0">
                  03
                </span>
                <div className="text-[#64748B] text-xs leading-relaxed pt-0.5 space-y-1.5">
                  <p className="font-semibold text-[#172B3A]">
                    Bật bộ kích hoạt theo dõi &amp; Hẹn giờ 24/7:
                  </p>
                  <ul className="list-disc pl-4 space-y-1">
                    <li>
                      Nhấn nút <strong className="text-emerald-700">"Kích hoạt hẹn giờ 24/7"</strong> ở trên để tự đăng ký hàm <code className="font-mono text-[11px] text-[#172B3A] bg-slate-100 px-1 rounded">checkScheduledForms</code> chạy mỗi phút trên Google Cloud. Nếu Google báo thiếu quyền <code className="font-mono text-[11px] text-[#172B3A] bg-slate-100 px-1 rounded">script.scriptapp</code>, hãy chọn hàm <code className="font-mono text-[11px] text-[#172B3A] bg-slate-100 px-1 rounded">setupAllTriggers</code> trong trình soạn thảo Apps Script và nhấn <strong className="text-[#172B3A]">Chạy (Run)</strong> 1 lần để cấp quyền.
                    </li>
                    <li>
                      Để lọc phản hồi tức thì khi nộp bài, vào mục <strong className="text-[#2563EB]">Trình kích hoạt (Triggers)</strong> &rarr; Thêm cho hàm <code className="font-mono text-[11px] text-[#172B3A] bg-slate-100 px-1 rounded">onFormSubmitTrigger</code> (Sự kiện: Khi gửi biểu mẫu).
                    </li>
                    <li>
                      <strong className="text-[#0F766E]">v3.0 — Thi trực tuyến:</strong> Hệ thống tự tạo 6 tab <code className="font-mono text-[11px] text-[#172B3A] bg-slate-100 px-1 rounded">EXAM_*</code>, tự điều hướng <code className="font-mono text-[11px] text-[#172B3A] bg-slate-100 px-1 rounded">onFormSubmitTrigger</code> sang <code className="font-mono text-[11px] text-[#172B3A] bg-slate-100 px-1 rounded">onExamFormSubmit</code> để chấm điểm &amp; gửi Gmail TOP 3.
                    </li>
                    <li>
                      <strong className="text-[#0F766E]">Mới (v4.0 — Tự động điền nhiều Form):</strong> Hỗ trợ 7 tab <code className="font-mono text-[11px] text-[#172B3A] bg-slate-100 px-1 rounded">BATCH_*</code>, gửi biểu mẫu qua <code className="font-mono text-[11px] text-[#172B3A] bg-slate-100 px-1 rounded">FormApp.createResponse()</code>, chống gửi trùng bằng <code className="font-mono text-[11px] text-[#172B3A] bg-slate-100 px-1 rounded">SubmissionKey</code> và chia đợt tự động qua hàm <code className="font-mono text-[11px] text-[#172B3A] bg-slate-100 px-1 rounded">batchScheduledWorker</code>.
                    </li>
                  </ul>
                </div>
              </div>
            </div>

            <div className="bg-[#F0FDFA] rounded-xl border border-[#CCFBF1] p-4">
              <div className="flex gap-2.5 items-start">
                <HelpCircle className="h-4.5 w-4.5 text-[#0F766E] shrink-0 mt-0.5" />
                <div>
                  <h5 className="text-xs font-bold text-[#0F766E]">Chạy ngầm 24/7 trên Google Cloud (Giờ VN UTC+7)</h5>
                  <p className="text-[#172B3A]/80 text-xs leading-relaxed mt-1">
                    Nhờ mã UTC ISO chuẩn múi giờ và hàm <code className="font-mono bg-white px-1 rounded text-[11px]">checkScheduledForms</code>, biểu mẫu tự động mở và đóng đúng giờ Việt Nam ngay cả khi bạn tắt ứng dụng hoặc máy tính.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Code Viewer Column */}
          <div className="lg:col-span-7 min-w-0 flex flex-col h-[420px] sm:h-[460px] border border-slate-200 rounded-2xl overflow-hidden shadow-sm bg-[#101B2D]">
            <div className="bg-[#0B1320] px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0 select-none">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full bg-red-400/80 shrink-0" />
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400/80 shrink-0" />
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400/80 shrink-0" />
                <span className="text-xs font-mono text-slate-300 pl-1.5 truncate">
                  {folderName
                    ? `medform_${folderName.toLowerCase().replace(/[^a-z0-9]/g, '_') || 'script'}.gs`
                    : 'medform_script.gs'}
                </span>
              </div>
              <button
                type="button"
                onClick={copyToClipboard}
                className="min-h-[36px] flex items-center gap-1.5 px-3 py-1.5 bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer shrink-0"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-300" />
                    <span>Đã sao chép</span>
                  </>
                ) : (
                  <>
                    <Clipboard className="h-3.5 w-3.5" />
                    <span>Sao chép mã</span>
                  </>
                )}
              </button>
            </div>
            <pre className="p-4 text-xs font-mono overflow-auto select-all leading-relaxed flex-1 text-left bg-[#101B2D] text-slate-100 scrollbar-thin">
              {appsScriptCode}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
