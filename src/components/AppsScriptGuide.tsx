/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Clipboard, Check, HelpCircle, Activity, FileCode, Calendar, Globe, Save, AlertCircle, Loader2, Clock, Zap, PowerOff, RefreshCw, X } from 'lucide-react';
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
  const [activeAction, setActiveAction] = useState<'enable' | 'disable' | 'check' | null>(null);
  const [triggerActiveState, setTriggerActiveState] = useState<'unknown' | 'active' | 'inactive'>('unknown');
  const [triggerDetail, setTriggerDetail] = useState<{ examCount: number; batchCount: number } | null>(null);
  const [showDisableConfirm, setShowDisableConfirm] = useState(false);
  const [triggerStatus, setTriggerStatus] = useState<{ type: 'success' | 'warning' | 'error'; text: string } | null>(null);

  const isBusy = activeAction !== null;

  // Unified Google Apps Script v4.0 (Form Manager + Online Exam v3.0 + Batch Automation v4.0)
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

  const validateCleanUrl = (): string | null => {
    const cleanUrl = globalAppsScriptUrl.trim();
    if (!cleanUrl) return null;
    if (!isSafeAppsScriptUrl(cleanUrl)) {
      setTriggerStatus({
        type: 'error',
        text: 'URL không hợp lệ. Chỉ chấp nhận liên kết https://script.google.com/macros/s/.../exec',
      });
      return null;
    }
    if (/\/dev(\?|$)/i.test(cleanUrl)) {
      setTriggerStatus({
        type: 'warning',
        text: 'URL bạn dán đang là bản thử nghiệm (/dev) nên Google chặn truy cập tự động. Vui lòng chọn Triển khai → Triển khai mới (Web App, quyền truy cập: Anyone) và dán URL kết thúc bằng /exec.',
      });
      return null;
    }
    return cleanUrl;
  };

  const sendAppsScriptAction = async (
    cleanUrl: string,
    payload: Record<string, unknown>
  ): Promise<{ data: any | null; warningText?: string }> => {
    const res = await fetch('/api/apps-script-proxy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: cleanUrl, payload }),
    });
    const rawText = await res.text();
    let data: any = null;
    try {
      data = rawText ? JSON.parse(rawText) : null;
    } catch {
      data = null;
    }

    // Fallback: if proxy returned non-JSON (e.g., 405 on static host), try safe CORS-simple direct POST
    if (!data) {
      try {
        const directRes = await fetch(cleanUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          redirect: 'follow',
          body: JSON.stringify(payload),
        });
        const directText = await directRes.text();
        try {
          data = directText.trim() ? JSON.parse(directText.trim()) : null;
        } catch {
          data = null;
        }
        if (!data) {
          return {
            data: null,
            warningText: `Chưa nhận được JSON từ Apps Script (mã proxy HTTP ${res.status}, trực tiếp HTTP ${directRes.status}, độ dài ${directText.trim().length}). Hãy đảm bảo bạn đã dán mã v4.0, lưu (Ctrl+S), chọn Triển khai → Triển khai mới (Web App, Anyone) và kiểm tra đúng URL /exec.`,
          };
        }
      } catch (directErr: any) {
        const preview = rawText.trim().replace(/\s+/g, ' ').slice(0, 120);
        return {
          data: null,
          warningText: `Phản hồi máy chủ trung gian không đúng JSON (HTTP ${res.status}${preview ? `, "${preview}"` : ''}) và gọi trực tiếp bị chặn (${directErr?.message || 'CORS'}). Hãy kiểm tra quyền Web App là "Anyone" và dùng URL /exec.`,
        };
      }
    }

    return { data };
  };

  const getPermissionOrFallbackWarning = (rawMsg: string, fallback: string): string => {
    const isMissingScriptAppScope =
      /script\.scriptapp|getProjectTriggers|deleteTrigger|Không có quyền|Bạn không có quyền/i.test(rawMsg);
    return isMissingScriptAppScope
      ? 'Apps Script chưa được cấp quyền quản lý Trigger (script.scriptapp). Cách sửa trong 10 giây: (1) Mở trình soạn thảo Apps Script → chọn hàm setupAllTriggers ở thanh trên → nhấn Chạy (Run) → Xem lại quyền → Cho phép (Allow). (2) Sau đó chọn Triển khai → Quản lý bản triển khai → biểu tượng bút chì → Phiên bản mới → Triển khai. (3) Quay lại đây thực hiện lại thao tác.'
      : rawMsg || fallback;
  };

  const handleCommonErrorResponse = (data: any): boolean => {
    if (data?.status === 'empty_response' || data?.status === 'invalid_json') {
      setTriggerStatus({
        type: 'warning',
        text: data?.error || 'Apps Script trả về phản hồi rỗng hoặc không hợp lệ.',
      });
      return true;
    }
    if (
      data?.status === 'auth_required' ||
      data?.status === 'html_error' ||
      data?.status === 'not_found' ||
      data?.status === 'network_error'
    ) {
      setTriggerStatus({
        type: 'error',
        text: data?.error || 'Không thể kết nối tới Web App Apps Script.',
      });
      return true;
    }
    if (data?.error && data?.status !== 'success') {
      setTriggerStatus({ type: 'error', text: data.error });
      return true;
    }
    return false;
  };

  const updateTriggerDetailFromData = (data: any) => {
    if (typeof data?.examTriggerCount === 'number' || typeof data?.batchTriggerCount === 'number') {
      setTriggerDetail({
        examCount: Number(data?.examTriggerCount || 0),
        batchCount: Number(data?.batchTriggerCount || 0),
      });
    }
  };

  const handleVerifyAndEnableCloudTrigger = async () => {
    if (isBusy) return;
    const cleanUrl = validateCleanUrl();
    if (!cleanUrl) return;

    setActiveAction('enable');
    setTriggerStatus(null);
    try {
      const { data, warningText } = await sendAppsScriptAction(cleanUrl, {
        action: 'ensure_time_trigger',
      });
      if (!data) {
        setTriggerStatus({ type: 'warning', text: warningText || 'Không nhận được phản hồi hợp lệ.' });
        return;
      }

      if (data?.status === 'success' && data?.triggerActive) {
        setTriggerActiveState('active');
        updateTriggerDetailFromData(data);
        setTriggerStatus({
          type: 'success',
          text: data.created
            ? 'Đã kích hoạt mới bộ đếm giờ chạy ngầm 24/7 trên Google Cloud! Lịch đóng/mở biểu mẫu sẽ chạy chính xác mỗi phút ngay cả khi tắt ứng dụng và máy tính.'
            : 'Bộ đếm giờ chạy ngầm 24/7 trên Google Cloud đang hoạt động bình thường (kiểm tra tự động mỗi 1 phút).',
        });
      } else if (data?.status === 'success' && data?.triggerActive === false) {
        const rawMsg = String(data?.triggerError || data?.message || '');
        setTriggerStatus({
          type: 'warning',
          text: getPermissionOrFallbackWarning(
            rawMsg,
            'Web App đã phản hồi nhưng chưa cấp quyền tạo Trigger tự động. Hãy bật Trigger thủ công cho hàm checkScheduledForms theo Bước 3.'
          ),
        });
      } else if (!handleCommonErrorResponse(data)) {
        setTriggerStatus({
          type: 'warning',
          text: 'Apps Script hiện tại là phiên bản cũ (chưa có hàm checkScheduledForms). Vui lòng sao chép lại mã v4.0 bên dưới, dán vào Apps Script và chọn "Triển khai mới (New deployment)".',
        });
      }
    } catch (err: any) {
      setTriggerStatus({
        type: 'error',
        text: `Không thể kết nối tới Web App Apps Script: ${err?.message || 'Vui lòng kiểm tra lại URL và quyền truy cập Anyone.'}`,
      });
    } finally {
      setActiveAction(null);
    }
  };

  const handleCheckTriggerStatus = async () => {
    if (isBusy) return;
    const cleanUrl = validateCleanUrl();
    if (!cleanUrl) return;

    setActiveAction('check');
    setTriggerStatus(null);
    try {
      const { data, warningText } = await sendAppsScriptAction(cleanUrl, {
        action: 'get_time_trigger_status',
      });
      if (!data) {
        setTriggerStatus({ type: 'warning', text: warningText || 'Không nhận được phản hồi hợp lệ.' });
        return;
      }

      if (data?.status === 'success' && data?.ok === true) {
        const isActive = Boolean(data?.triggerActive);
        setTriggerActiveState(isActive ? 'active' : 'inactive');
        updateTriggerDetailFromData(data);
        setTriggerStatus({
          type: isActive ? 'success' : 'warning',
          text:
            data?.message ||
            (isActive
              ? 'Bộ đếm giờ chạy ngầm 24/7 đang hoạt động trên Google Cloud.'
              : 'Bộ đếm giờ chạy ngầm 24/7 hiện đang tắt.'),
        });
      } else if (data?.status === 'success' && data?.ok === false) {
        const rawMsg = String(data?.triggerError || data?.error || data?.message || '');
        setTriggerStatus({
          type: 'warning',
          text: getPermissionOrFallbackWarning(rawMsg, 'Không thể kiểm tra trạng thái Trigger hiện tại.'),
        });
      } else if (!handleCommonErrorResponse(data)) {
        setTriggerStatus({
          type: 'warning',
          text: 'Bản triển khai Apps Script hiện tại chưa có thao tác kiểm tra trạng thái (get_time_trigger_status). Vui lòng sao chép mã v4.0 mới, dán vào Apps Script, lưu và cập nhật bản triển khai (Phiên bản mới).',
        });
      }
    } catch (err: any) {
      setTriggerStatus({
        type: 'error',
        text: `Không thể kiểm tra trạng thái Trigger: ${err?.message || 'Vui lòng kiểm tra lại kết nối.'}`,
      });
    } finally {
      setActiveAction(null);
    }
  };

  const handleConfirmDisableTrigger = async () => {
    setShowDisableConfirm(false);
    if (isBusy) return;
    const cleanUrl = validateCleanUrl();
    if (!cleanUrl) return;

    setActiveAction('disable');
    setTriggerStatus(null);
    try {
      const { data, warningText } = await sendAppsScriptAction(cleanUrl, {
        action: 'disable_time_trigger',
        includeBatch: true,
      });
      if (!data) {
        setTriggerStatus({ type: 'warning', text: warningText || 'Không nhận được phản hồi hợp lệ.' });
        return;
      }

      if (data?.status === 'success' && data?.ok === true) {
        setTriggerActiveState(data?.triggerActive ? 'active' : 'inactive');
        updateTriggerDetailFromData(data);
        setTriggerStatus({
          type: 'success',
          text:
            data?.message ||
            'Đã hủy bộ đếm giờ chạy ngầm 24/7 trên Google Cloud. Bạn có thể nhấn "Kích hoạt lại 24/7" bất cứ lúc nào khi cần kiểm tra.',
        });
      } else if (data?.status === 'success' && data?.ok === false) {
        const rawMsg = String(data?.triggerError || data?.error || data?.message || '');
        setTriggerStatus({
          type: 'warning',
          text: getPermissionOrFallbackWarning(rawMsg, 'Không thể hủy Trigger tự động.'),
        });
      } else if (!handleCommonErrorResponse(data)) {
        setTriggerStatus({
          type: 'warning',
          text: 'Bản triển khai Apps Script hiện tại chưa có thao tác hủy kích hoạt (disable_time_trigger). Vui lòng sao chép mã v4.0 mới, dán vào Apps Script, lưu và cập nhật bản triển khai (Phiên bản mới).',
        });
      }
    } catch (err: any) {
      setTriggerStatus({
        type: 'error',
        text: `Không thể hủy Trigger 24/7: ${err?.message || 'Vui lòng kiểm tra lại kết nối.'}`,
      });
    } finally {
      setActiveAction(null);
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
                onChange={(e) => {
                  setGlobalAppsScriptUrl(e.target.value);
                  setTriggerActiveState('unknown');
                  setTriggerDetail(null);
                  setTriggerStatus(null);
                }}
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
              <div className="space-y-3 text-xs bg-white rounded-xl border border-slate-200 p-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Check className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
                    <p className="text-[#475569] leading-relaxed">
                      Đã liên kết Web App. Bạn có thể <strong className="font-semibold text-[#172B3A]">bật / tắt bộ đếm giờ chạy ngầm 24/7</strong> bất cứ lúc nào để tiết kiệm hạn mức chạy mỗi ngày của Google Apps Script.
                    </p>
                  </div>
                  <span
                    className={`shrink-0 self-start sm:self-center inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                      triggerActiveState === 'active'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : triggerActiveState === 'inactive'
                        ? 'bg-slate-100 text-slate-600 border-slate-200'
                        : 'bg-amber-50 text-amber-700 border-amber-200'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        triggerActiveState === 'active'
                          ? 'bg-emerald-500'
                          : triggerActiveState === 'inactive'
                          ? 'bg-slate-400'
                          : 'bg-amber-500'
                      }`}
                    />
                    {triggerActiveState === 'active'
                      ? 'Đang bật 24/7'
                      : triggerActiveState === 'inactive'
                      ? 'Đang tắt 24/7'
                      : 'Chưa kiểm tra'}
                  </span>
                </div>

                {triggerDetail && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#64748B] bg-[#F8FAFC] border border-slate-200/80 rounded-lg px-3 py-2">
                    <span>
                      Hẹn giờ Form / Thi (<code className="font-mono text-[#172B3A]">checkScheduledForms</code>):{' '}
                      <strong className={triggerDetail.examCount > 0 ? 'text-emerald-700' : 'text-slate-500'}>
                        {triggerDetail.examCount > 0 ? `Đang bật (${triggerDetail.examCount})` : 'Đang tắt'}
                      </strong>
                    </span>
                    <span>
                      Tự động điền Batch (<code className="font-mono text-[#172B3A]">batchScheduledWorker</code>):{' '}
                      <strong className={triggerDetail.batchCount > 0 ? 'text-emerald-700' : 'text-slate-500'}>
                        {triggerDetail.batchCount > 0 ? `Đang bật (${triggerDetail.batchCount})` : 'Đang tắt'}
                      </strong>
                    </span>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
                  <button
                    type="button"
                    onClick={handleVerifyAndEnableCloudTrigger}
                    disabled={isBusy}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-300 text-white px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                  >
                    {activeAction === 'enable' ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Đang kích hoạt...</span>
                      </>
                    ) : (
                      <>
                        <Clock className="h-3.5 w-3.5" />
                        <span>
                          {triggerActiveState === 'inactive'
                            ? 'Kích hoạt lại 24/7'
                            : 'Kích hoạt hẹn giờ 24/7'}
                        </span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowDisableConfirm(true)}
                    disabled={isBusy}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 bg-white hover:bg-red-50 disabled:opacity-50 text-red-600 border border-red-200 px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                  >
                    {activeAction === 'disable' ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Đang hủy...</span>
                      </>
                    ) : (
                      <>
                        <PowerOff className="h-3.5 w-3.5" />
                        <span>Hủy kích hoạt 24/7</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleCheckTriggerStatus}
                    disabled={isBusy}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 bg-white hover:bg-slate-50 disabled:opacity-50 text-[#172B3A] border border-slate-200 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                  >
                    {activeAction === 'check' ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Đang kiểm tra...</span>
                      </>
                    ) : (
                      <>
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Kiểm tra trạng thái</span>
                      </>
                    )}
                  </button>
                </div>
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
                      Nhấn nút <strong className="text-emerald-700">"Kích hoạt hẹn giờ 24/7"</strong> ở trên để tự đăng ký hàm <code className="font-mono text-[11px] text-[#172B3A] bg-slate-100 px-1 rounded">checkScheduledForms</code> chạy mỗi phút trên Google Cloud; khi không cần đến, nhấn <strong className="text-red-600">"Hủy kích hoạt 24/7"</strong> để tắt và tiết kiệm hạn mức ngày (sau này bật lại bất cứ lúc nào). Nếu Google báo thiếu quyền <code className="font-mono text-[11px] text-[#172B3A] bg-slate-100 px-1 rounded">script.scriptapp</code>, hãy chọn hàm <code className="font-mono text-[11px] text-[#172B3A] bg-slate-100 px-1 rounded">setupAllTriggers</code> trong trình soạn thảo Apps Script và nhấn <strong className="text-[#172B3A]">Chạy (Run)</strong> 1 lần để cấp quyền.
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

      {showDisableConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="disable-trigger-modal-title"
          onClick={() => setShowDisableConfirm(false)}
        >
          <div
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden text-left"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2 bg-red-50 border border-red-100 text-red-600 rounded-xl shrink-0">
                  <PowerOff className="h-5 w-5" />
                </div>
                <h4
                  id="disable-trigger-modal-title"
                  className="font-display font-bold text-base text-[#172B3A] leading-snug"
                >
                  Hủy kích hoạt chạy ngầm 24/7?
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setShowDisableConfirm(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                aria-label="Đóng"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="px-5 pb-5 space-y-3 text-xs text-[#475569] leading-relaxed">
              <p>
                Thao tác này sẽ tạm tắt các bộ đếm giờ chạy tự động mỗi phút (<code className="font-mono text-[#172B3A] bg-slate-100 px-1 rounded">checkScheduledForms</code> và <code className="font-mono text-[#172B3A] bg-slate-100 px-1 rounded">batchScheduledWorker</code>) trên Google Cloud để tiết kiệm hạn mức ngày của Google Apps Script.
              </p>
              <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-3 text-[#64748B]">
                <strong className="text-[#172B3A]">An toàn dữ liệu:</strong> Không xóa biểu mẫu, câu trả lời, cấu hình lịch hay trigger <code className="font-mono text-[#172B3A]">onFormSubmitTrigger</code>. Bạn có thể nhấn <strong className="text-emerald-700">"Kích hoạt lại 24/7"</strong> bất cứ lúc nào khi cần kiểm tra.
              </div>
              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowDisableConfirm(false)}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[#172B3A] text-xs font-semibold transition-colors cursor-pointer"
                >
                  Giữ nguyên
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDisableTrigger}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5"
                >
                  <PowerOff className="h-3.5 w-3.5" />
                  <span>Xác nhận hủy 24/7</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
