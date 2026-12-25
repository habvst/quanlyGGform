/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Save,
  Calendar,
  ShieldCheck,
  Mail,
  Clock,
  AlertCircle,
  ToggleLeft,
  ToggleRight,
  Globe,
  Users,
  Loader2,
  Check,
  Trash2,
  Plus,
  Lock,
  Link,
  ExternalLink,
  QrCode,
  Download,
  RefreshCw,
  Zap,
} from 'lucide-react';
import QRCode from 'qrcode';
import { FormConfigSettings, GoogleFormInfo, FormPermission } from '../types';
import {
  getFormPermissions,
  addFormPermission,
  deleteFormPermission,
  updateFormGeneralAccess,
  DirectPermissionRole,
} from '../lib/googleApi';
import { copyTextSafely } from '../lib/clipboard';

interface FormSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  form: GoogleFormInfo;
  onSave: (settings: FormConfigSettings) => void;
  onToggleStatus?: (formId: string, currentStatus: boolean) => void;
  token?: string | null;
  globalAppsScriptUrl?: string;
}

const getDirectRoleFromPerm = (perm: FormPermission): DirectPermissionRole => {
  if (perm.role === 'writer' || perm.role === 'editor') return 'writer';
  if (perm.role === 'reader' && perm.view === 'published') return 'responder';
  return 'reader';
};

const getRoleLabel = (role: DirectPermissionRole): string => {
  if (role === 'responder') return 'Người trả lời';
  if (role === 'writer') return 'Người chỉnh sửa';
  return 'Người xem';
};

export default function FormSettingsModal({
  isOpen,
  onClose,
  form,
  onSave,
  onToggleStatus,
  token,
  globalAppsScriptUrl,
}: FormSettingsModalProps) {
  const [enableTimeLimit, setEnableTimeLimit] = useState(false);
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');

  const [enableMaxResponses, setEnableMaxResponses] = useState(false);
  const [maxResponses, setMaxResponses] = useState(100);

  const [enableEmailWhitelist, setEnableEmailWhitelist] = useState(false);
  const [emailWhitelist, setEmailWhitelist] = useState('');

  const [permissions, setPermissions] = useState<FormPermission[]>([]);
  const [isLoadingPermissions, setIsLoadingPermissions] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState<DirectPermissionRole>('responder');
  const [isAddingPermission, setIsAddingPermission] = useState(false);
  const [updatingPermissionId, setUpdatingPermissionId] = useState<string | null>(null);
  const [isDeletingPermissionId, setIsDeletingPermissionId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isSavingModal, setIsSavingModal] = useState(false);
  const [permissionMessage, setPermissionMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [timeRangeError, setTimeRangeError] = useState<string | null>(null);
  const [isTestingCloudTrigger, setIsTestingCloudTrigger] = useState(false);
  const [cloudTriggerMessage, setCloudTriggerMessage] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  // General Access (Quyền truy cập chung) States
  const [generalEditorRole, setGeneralEditorRole] = useState<'restricted' | 'writer'>('restricted');
  const [generalRespondentRole, setGeneralRespondentRole] = useState<'restricted' | 'reader'>('restricted');
  const [isUpdatingGeneralAccess, setIsUpdatingGeneralAccess] = useState(false);
  const [isRefreshingPermissions, setIsRefreshingPermissions] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string>('');
  const isFetchingPermsRef = useRef(false);
  const lastSyncTimestampRef = useRef(0);

  // Keyboard Escape handler
  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSavingModal) onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, isSavingModal, onClose]);

  const syncPermissionsState = useCallback((res: FormPermission[]) => {
    setPermissions(res);
    const editorAccess = res.find(
      (p) => p.type === 'anyone' && p.view !== 'published' && (p.role === 'writer' || p.role === 'editor')
    );
    const respondentAccess = res.find(
      (p) => p.type === 'anyone' && p.view === 'published' && (p.role === 'reader' || p.role === 'viewer')
    );
    setGeneralEditorRole(editorAccess ? 'writer' : 'restricted');
    setGeneralRespondentRole(respondentAccess ? 'reader' : 'restricted');
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    setLastSyncedAt(`${hh}:${mm}:${ss}`);
    lastSyncTimestampRef.current = Date.now();
  }, []);

  const refreshPermissions = useCallback(
    async (options?: { silent?: boolean; force?: boolean }) => {
      if (!token || !form.id || !isOpen) return;
      if (isFetchingPermsRef.current) return;
      if (!options?.force && Date.now() - lastSyncTimestampRef.current < 800) return;

      isFetchingPermsRef.current = true;
      if (options?.silent) {
        setIsRefreshingPermissions(true);
      } else {
        setIsLoadingPermissions(true);
      }

      try {
        const res = await getFormPermissions(token, form.id);
        syncPermissionsState(res);
      } catch (err: any) {
        console.error('Lỗi khi đồng bộ danh sách quyền từ Google Form:', err);
        if (!options?.silent || err?.message?.includes('TOKEN_EXPIRED')) {
          setPermissionMessage({
            type: 'error',
            text: err?.message?.includes('TOKEN_EXPIRED')
              ? 'Phiên đăng nhập Google đã hết hạn. Vui lòng đăng nhập lại để đồng bộ quyền thực tế.'
              : 'Không thể đồng bộ danh sách quyền thực tế từ Google Form.',
          });
        }
      } finally {
        isFetchingPermsRef.current = false;
        setIsLoadingPermissions(false);
        setIsRefreshingPermissions(false);
      }
    },
    [token, form.id, isOpen, syncPermissionsState]
  );

  useEffect(() => {
    if (form.responderUri) {
      QRCode.toDataURL(form.responderUri, {
        width: 300,
        margin: 1.5,
        color: {
          dark: '#101B2D',
          light: '#ffffff',
        },
      })
        .then((url) => {
          setQrCodeDataUrl(url);
        })
        .catch((err) => {
          console.error('Lỗi khi tạo mã QR:', err);
        });
    } else {
      setQrCodeDataUrl('');
    }
  }, [form.responderUri]);

  const downloadQrCode = () => {
    if (!qrCodeDataUrl) return;
    const link = document.createElement('a');
    link.href = qrCodeDataUrl;
    const safeTitle = form.title
      .toLowerCase()
      .replace(/[^a-z0-9àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ\s]/g, '')
      .replace(/\s+/g, '-')
      .slice(0, 40);
    link.download = `ma-qr-${safeTitle || 'bieu-mau'}.png`;
    link.click();
  };

  const handleToggleGeneralAccess = async (target: 'editor' | 'respondent', status: 'restricted' | 'active') => {
    if (!token || !form.id || isUpdatingGeneralAccess) return;

    setIsUpdatingGeneralAccess(true);
    setPermissionMessage(null);

    const isPublic = status === 'active';

    try {
      await updateFormGeneralAccess(token, form.id, target, isPublic);

      const refreshed = await getFormPermissions(token, form.id);
      syncPermissionsState(refreshed);

      setPermissionMessage({
        type: 'success',
        text: 'Đã kết nối Google Drive và cập nhật Quyền truy cập chung thành công.',
      });
    } catch (err: any) {
      console.error('Lỗi khi cấu hình Quyền truy cập chung:', err);
      setPermissionMessage({
        type: 'error',
        text: `Không thể thay đổi quyền truy cập chung: ${err.message || 'Lỗi hệ thống Google Drive'}`,
      });
    } finally {
      setIsUpdatingGeneralAccess(false);
    }
  };

  const handleAddDirectPermission = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!token || !form.id || !newEmail.trim() || isAddingPermission) return;

    setIsAddingPermission(true);
    setPermissionMessage(null);

    const emailToGrant = newEmail.trim().toLowerCase();

    try {
      await addFormPermission(token, form.id, emailToGrant, newRole);
      setNewEmail('');
      setPermissionMessage({
        type: 'success',
        text: `Đã cấp quyền "${getRoleLabel(newRole)}" cho tài khoản ${emailToGrant} thành công.`,
      });

      const refreshed = await getFormPermissions(token, form.id);
      syncPermissionsState(refreshed);
    } catch (err: any) {
      console.error('Lỗi khi thêm phân quyền trực tiếp:', err);
      let errMsg =
        'Vui lòng kiểm tra lại xem hòm thư đã đúng định dạng hòm thư Google (Gmail, Google Workspace) chưa.';
      if (err.message && err.message.includes('400')) {
        errMsg = 'Tài khoản không hợp lệ hoặc Google Form chưa hỗ trợ phân quyền Người trả lời cho địa chỉ này.';
      } else if (err.message && err.message.includes('404')) {
        errMsg = 'Không tìm thấy Form gốc hoặc không có quyền quản lý tệp này.';
      }
      setPermissionMessage({
        type: 'error',
        text: `Lỗi gán quyền: ${errMsg}`,
      });
    } finally {
      setIsAddingPermission(false);
    }
  };

  const handleChangeDirectPermissionRole = async (perm: FormPermission, targetRole: DirectPermissionRole) => {
    if (!token || !form.id || !perm.emailAddress || updatingPermissionId || isDeletingPermissionId) return;
    const currentRole = getDirectRoleFromPerm(perm);
    if (currentRole === targetRole) return;

    setUpdatingPermissionId(perm.id);
    setPermissionMessage(null);

    try {
      await addFormPermission(token, form.id, perm.emailAddress, targetRole);
      const refreshed = await getFormPermissions(token, form.id);
      syncPermissionsState(refreshed);
      setPermissionMessage({
        type: 'success',
        text: `Đã cập nhật quyền của ${perm.emailAddress} thành "${getRoleLabel(targetRole)}" trên Google Form.`,
      });
    } catch (err: any) {
      console.error('Lỗi khi đổi vai trò phân quyền:', err);
      setPermissionMessage({
        type: 'error',
        text: `Không thể đổi quyền của tài khoản ${perm.emailAddress}: ${err.message || 'Lỗi hệ thống Google Drive'}`,
      });
    } finally {
      setUpdatingPermissionId(null);
    }
  };

  const handleDeleteDirectPermission = async (permissionId: string, email: string) => {
    if (!token || !form.id || isDeletingPermissionId) return;

    setIsDeletingPermissionId(permissionId);
    setConfirmDeleteId(null);
    setPermissionMessage(null);

    try {
      await deleteFormPermission(token, form.id, permissionId);
      setPermissionMessage({
        type: 'success',
        text: `Đã thu hồi thành công quyền truy cập của tài khoản ${email}.`,
      });

      const refreshed = await getFormPermissions(token, form.id);
      syncPermissionsState(refreshed);
    } catch (err) {
      console.error('Lỗi khi xóa phân quyền trực tiếp:', err);
      setPermissionMessage({
        type: 'error',
        text: `Không thể thu hồi quyền của tài khoản ${email}. Đã xảy ra lỗi hệ thống.`,
      });
    } finally {
      setIsDeletingPermissionId(null);
    }
  };

  // Load permissions when modal opens, and auto-sync when user returns from editing Google Form in another tab
  useEffect(() => {
    setConfirmDeleteId(null);
    setPermissionMessage(null);
    setTimeRangeError(null);
    setCloudTriggerMessage(null);
    if (token && form.id && isOpen) {
      refreshPermissions({ force: true });

      const handleReturnSync = () => {
        if (document.visibilityState === 'hidden') return;
        refreshPermissions({ silent: true });
      };

      window.addEventListener('focus', handleReturnSync);
      document.addEventListener('visibilitychange', handleReturnSync);

      return () => {
        window.removeEventListener('focus', handleReturnSync);
        document.removeEventListener('visibilitychange', handleReturnSync);
      };
    } else {
      setPermissions([]);
      setGeneralEditorRole('restricted');
      setGeneralRespondentRole('restricted');
      setLastSyncedAt('');
    }
  }, [form.id, token, isOpen, refreshPermissions]);

  // Load existing settings when modal opens
  useEffect(() => {
    if (form.settings) {
      setEnableTimeLimit(form.settings.enableTimeLimit || false);
      setStartTime(form.settings.startTime || '');
      setEndTime(form.settings.endTime || '');
      setEnableMaxResponses(form.settings.enableMaxResponses || false);
      setMaxResponses(form.settings.maxResponses || 100);
      setEnableEmailWhitelist(form.settings.enableEmailWhitelist || false);
      setEmailWhitelist(form.settings.emailWhitelist || '');
    } else {
      setEnableTimeLimit(false);
      setStartTime('');
      setEndTime('');
      setEnableMaxResponses(false);
      setMaxResponses(100);
      setEnableEmailWhitelist(false);
      setEmailWhitelist('');
    }
  }, [form]);

  if (!isOpen) return null;

  const parseVietnamLocalDateTime = (localStr: string): Date | null => {
    if (!localStr) return null;
    const trimmed = localStr.trim();
    if (/(Z|[+-]\d{2}:\d{2})$/i.test(trimmed)) {
      const d = new Date(trimmed);
      return isNaN(d.getTime()) ? null : d;
    }
    const normalized = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)
      ? `${trimmed}:00+07:00`
      : `${trimmed}+07:00`;
    const d = new Date(normalized);
    return isNaN(d.getTime()) ? null : d;
  };

  const toValidIso = (localStr: string): string => {
    const d = parseVietnamLocalDateTime(localStr);
    return d ? d.toISOString() : '';
  };

  const formatVietnamDateTime = (localStr: string): string => {
    const d = parseVietnamLocalDateTime(localStr);
    if (!d) return localStr;
    return d.toLocaleString('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  };

  const getVietnamNowLabel = (): string => {
    return new Date().toLocaleString('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  };

  const isBrowserNotVietnamTz = new Date().getTimezoneOffset() !== -420;

  const handleTestCloudTrigger = async () => {
    if (!globalAppsScriptUrl || isTestingCloudTrigger) return;
    setIsTestingCloudTrigger(true);
    setCloudTriggerMessage(null);
    try {
      const res = await fetch('/api/apps-script-proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: globalAppsScriptUrl.trim(),
          payload: { action: 'ensure_time_trigger' },
        }),
      });
      const data = await res.json();
      if (data?.status === 'success' && data?.triggerActive) {
        setCloudTriggerMessage({
          type: 'success',
          text: data.created
            ? 'Đã kích hoạt bộ đếm giờ chạy ngầm 24/7 trên Google Cloud! Lịch sẽ chạy chính xác mỗi phút dù đóng app.'
            : 'Bộ đếm giờ chạy ngầm 24/7 trên Google Cloud đã sẵn sàng (kiểm tra tự động mỗi 1 phút).',
        });
      } else {
        setCloudTriggerMessage({
          type: 'warning',
          text: 'Apps Script hiện tại cần được cập nhật mã mới ở tab "Cấu hình Apps Script" và nhấn "Triển khai mới" để kích hoạt chạy ngầm 24/7.',
        });
      }
    } catch (err: any) {
      setCloudTriggerMessage({
        type: 'error',
        text: `Không kết nối được Apps Script: ${err?.message || 'Vui lòng kiểm tra lại URL Web App.'}`,
      });
    } finally {
      setIsTestingCloudTrigger(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingModal) return;

    if (enableTimeLimit && startTime && endTime) {
      const startParsed = parseVietnamLocalDateTime(startTime);
      const endParsed = parseVietnamLocalDateTime(endTime);
      if (startParsed && endParsed && startParsed >= endParsed) {
        setTimeRangeError('Thời gian kết thúc phải lớn hơn thời gian bắt đầu.');
        return;
      }
    }
    setTimeRangeError(null);

    const pendingEmail = newEmail.trim().toLowerCase();
    if (pendingEmail && token && form.id) {
      setIsSavingModal(true);
      setPermissionMessage(null);
      try {
        await addFormPermission(token, form.id, pendingEmail, newRole);
        setNewEmail('');
        const refreshed = await getFormPermissions(token, form.id);
        syncPermissionsState(refreshed);
      } catch (err: any) {
        setIsSavingModal(false);
        setPermissionMessage({
          type: 'error',
          text: `Không thể cấp quyền cho ${pendingEmail}: ${err?.message || 'Vui lòng kiểm tra lại email Google.'}`,
        });
        return;
      }
      setIsSavingModal(false);
    }

    onSave({
      formId: form.id,
      enableTimeLimit,
      startTime,
      endTime,
      startTimeIso: enableTimeLimit ? toValidIso(startTime) : '',
      endTimeIso: enableTimeLimit ? toValidIso(endTime) : '',
      enableMaxResponses,
      maxResponses: Number(maxResponses),
      enableEmailWhitelist,
      emailWhitelist,
    });
    onClose();
  };

  const directPermissions = permissions.filter((p) => p.type !== 'anyone');
  const timezoneLabel = 'Giờ VN (UTC+7)';
  const vietnamNowLabel = getVietnamNowLabel();

  return (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="form-settings-modal-title"
      >
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 bg-[#101B2D]/60 backdrop-blur-3xs"
        />

        <motion.div
          initial={{ scale: 0.97, opacity: 0, y: 12 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.97, opacity: 0, y: 12 }}
          className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full max-w-2xl border border-slate-200 overflow-hidden z-10 flex flex-col max-h-92dvh-safe"
        >
          {/* Sticky Header */}
          <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0 bg-[#F8FAFC]">
            <div className="min-w-0 text-left">
              <span className="inline-block text-[11px] font-semibold text-[#0F766E] bg-[#F0FDFA] px-2.5 py-0.5 rounded-md border border-[#CCFBF1]">
                Cấu hình &amp; Bảo mật Biểu mẫu
              </span>
              <h3
                id="form-settings-modal-title"
                className="font-display font-bold text-base sm:text-lg text-[#172B3A] mt-1.5 line-clamp-1"
                title={form.title}
              >
                {form.title}
              </h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-10 h-10 flex items-center justify-center hover:bg-slate-200/70 rounded-xl transition-colors text-[#64748B] hover:text-[#172B3A] shrink-0 cursor-pointer"
              aria-label="Đóng hộp thoại cấu hình"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Scrollable Body */}
          <form onSubmit={handleSubmit} className="overflow-y-auto flex-1 p-4 sm:p-6 space-y-6 text-left scrollbar-thin">
            {/* Accepting Responses Banner */}
            <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-200 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                      form.isAcceptingResponses
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-red-50 text-red-600 border-red-200'
                    }`}
                  >
                    <ShieldCheck className="h-5 w-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-[#172B3A]">
                      Cổng tiếp nhận câu hỏi
                    </h4>
                    <p className="text-xs text-[#64748B]">
                      Đồng bộ trạng thái đóng/mở trực tiếp trên Google Forms
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onToggleStatus && onToggleStatus(form.id, form.isAcceptingResponses)}
                  className={`min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold border cursor-pointer transition-colors shrink-0 ${
                    form.isAcceptingResponses
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-700'
                      : 'bg-red-600 hover:bg-red-700 text-white border-red-700'
                  }`}
                >
                  <span>{form.isAcceptingResponses ? 'Đang mở nhận' : 'Tạm dừng nhận'}</span>
                </button>
              </div>

              {!globalAppsScriptUrl ? (
                <div className="flex items-start gap-2.5 text-xs text-amber-800 bg-amber-50 p-3 rounded-xl border border-amber-200 leading-relaxed">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                  <div>
                    <strong className="font-semibold block mb-0.5">Chưa cấu hình Web App Apps Script</strong>
                    Vui lòng vào mục <strong className="text-[#0F766E]">Cấu hình Apps Script</strong> trên thanh menu để gắn URL Web App giúp đồng bộ đóng/mở tức thì và chạy ngầm 24/7.
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-2.5 text-xs text-[#64748B] bg-white p-3 rounded-xl border border-slate-200 leading-relaxed">
                  <Check className="h-4 w-4 shrink-0 mt-0.5 text-[#0F766E]" />
                  <div>
                    <strong className="font-semibold text-[#172B3A] block mb-0.5">Đã liên kết Apps Script Web App</strong>
                    Nếu Google Forms chưa đổi trạng thái ngay, hãy kiểm tra bạn đã triển khai mã mới nhất (chọn quyền <span className="font-medium text-[#172B3A]">"Anyone"</span>) trong Apps Script.
                  </div>
                </div>
              )}
            </div>

            {/* SECTION 1: Time limits */}
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Calendar className="h-4.5 w-4.5 text-[#0F766E] shrink-0" />
                  <label className="text-sm font-bold text-[#172B3A]">
                    Giới hạn thời gian đóng/mở biểu mẫu
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => setEnableTimeLimit(!enableTimeLimit)}
                  className="min-w-[44px] min-h-[36px] flex items-center justify-end focus:outline-none cursor-pointer"
                  aria-label="Bật hoặc tắt giới hạn thời gian"
                >
                  {enableTimeLimit ? (
                    <ToggleRight className="h-8 w-8 text-[#0F766E]" />
                  ) : (
                    <ToggleLeft className="h-8 w-8 text-slate-300" />
                  )}
                </button>
              </div>
              <p className="text-xs text-[#64748B] leading-relaxed pl-7">
                Tự động đóng biểu mẫu khi chưa đến giờ bắt đầu hoặc đã quá thời hạn kết thúc.
              </p>

              {enableTimeLimit && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="pl-0 sm:pl-7 pt-1 space-y-3 overflow-hidden"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <span className="text-xs font-medium text-[#64748B] flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-slate-400" />
                        <span>Ngày bắt đầu ({timezoneLabel})</span>
                      </span>
                      <input
                        type="datetime-local"
                        required={enableTimeLimit}
                        value={startTime}
                        onChange={(e) => {
                          setStartTime(e.target.value);
                          setTimeRangeError(null);
                        }}
                        className="w-full min-h-[42px] text-xs sm:text-sm border border-slate-200 rounded-xl px-3 py-2 bg-[#F8FAFC] focus:bg-white focus:border-[#0F766E] outline-none transition-colors text-[#172B3A] font-medium tabular-nums"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <span className="text-xs font-medium text-[#64748B] flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-slate-400" />
                        <span>Ngày kết thúc ({timezoneLabel})</span>
                      </span>
                      <input
                        type="datetime-local"
                        required={enableTimeLimit}
                        value={endTime}
                        onChange={(e) => {
                          setEndTime(e.target.value);
                          setTimeRangeError(null);
                        }}
                        className="w-full min-h-[42px] text-xs sm:text-sm border border-slate-200 rounded-xl px-3 py-2 bg-[#F8FAFC] focus:bg-white focus:border-[#0F766E] outline-none transition-colors text-[#172B3A] font-medium tabular-nums"
                      />
                    </div>
                  </div>

                  {timeRangeError && (
                    <div className="flex items-center gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2.5 font-medium">
                      <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                      <span>{timeRangeError}</span>
                    </div>
                  )}

                  {(startTime || endTime || isBrowserNotVietnamTz) && !timeRangeError && (
                    <div className="text-xs text-[#64748B] bg-[#F8FAFC] border border-slate-200 rounded-xl px-3.5 py-2.5 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
                        <span>
                          Giờ Việt Nam hiện tại:{' '}
                          <strong className="text-[#172B3A]">{vietnamNowLabel} (UTC+7)</strong>
                        </span>
                        {startTime && (
                          <span>
                            Mở: <strong className="text-[#0F766E]">{formatVietnamDateTime(startTime)}</strong>
                          </span>
                        )}
                        {endTime && (
                          <span>
                            Đóng: <strong className="text-red-600">{formatVietnamDateTime(endTime)}</strong>
                          </span>
                        )}
                      </div>
                      {isBrowserNotVietnamTz && (
                        <p className="text-[11px] text-[#2563EB] font-medium">
                          Thiết bị đang dùng múi giờ khác UTC+7 — hệ thống tự động quy đổi theo Giờ Việt Nam (Asia/Ho_Chi_Minh).
                        </p>
                      )}
                    </div>
                  )}

                  {!globalAppsScriptUrl ? (
                    <div className="flex items-start gap-2.5 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3 leading-relaxed">
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                      <div>
                        <strong className="font-semibold block">Lưu ý chạy ngầm khi đóng ứng dụng</strong>
                        Khi chưa gắn URL Web App Apps Script, lịch chỉ kiểm tra lúc trình duyệt mở. Hãy kết nối Apps Script ở mục <strong>Cấu hình Apps Script</strong> để chạy ngầm 24/7 trên Google Cloud.
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-emerald-800 bg-emerald-50/70 border border-emerald-200 rounded-xl p-3 leading-relaxed">
                        <div className="flex items-start gap-2">
                          <Zap className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
                          <div>
                            <strong className="font-semibold block">Tự động chạy ngầm 24/7 trên Google Cloud</strong>
                            Khi bấm <strong>Lưu cấu hình</strong>, hệ thống kích hoạt kiểm tra mỗi phút (<code className="bg-white px-1 rounded font-mono text-[11px]">checkScheduledForms</code>) kể cả khi tắt ứng dụng.
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={handleTestCloudTrigger}
                          disabled={isTestingCloudTrigger}
                          className="min-h-[38px] shrink-0 inline-flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-300 text-white px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                        >
                          {isTestingCloudTrigger ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              <span>Đang kiểm tra...</span>
                            </>
                          ) : (
                            <>
                              <Clock className="h-3.5 w-3.5" />
                              <span>Kiểm tra hẹn giờ 24/7</span>
                            </>
                          )}
                        </button>
                      </div>

                      {cloudTriggerMessage && (
                        <div
                          className={`flex items-start gap-2 text-xs rounded-xl border px-3 py-2.5 font-medium ${
                            cloudTriggerMessage.type === 'success'
                              ? 'bg-[#F0FDFA] text-[#0F766E] border-[#99F6E4]'
                              : cloudTriggerMessage.type === 'warning'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-red-50 text-red-700 border-red-200'
                          }`}
                        >
                          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                          <span>{cloudTriggerMessage.text}</span>
                        </div>
                      )}
                    </div>
                  )}
                </motion.div>
              )}
            </section>

            <hr className="border-slate-200" />

            {/* SECTION 2: Max response limit */}
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <ShieldCheck className="h-4.5 w-4.5 text-[#0F766E] shrink-0" />
                  <label className="text-sm font-bold text-[#172B3A]">
                    Giới hạn số lượt phản hồi tối đa
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => setEnableMaxResponses(!enableMaxResponses)}
                  className="min-w-[44px] min-h-[36px] flex items-center justify-end focus:outline-none cursor-pointer"
                  aria-label="Bật hoặc tắt giới hạn số lượt phản hồi"
                >
                  {enableMaxResponses ? (
                    <ToggleRight className="h-8 w-8 text-[#0F766E]" />
                  ) : (
                    <ToggleLeft className="h-8 w-8 text-slate-300" />
                  )}
                </button>
              </div>
              <p className="text-xs text-[#64748B] leading-relaxed pl-7">
                Tự động đóng biểu mẫu ngay khi tổng số phản hồi thu về đạt ngưỡng cài đặt.
              </p>

              {enableMaxResponses && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="pl-0 sm:pl-7 pt-1 overflow-hidden"
                >
                  <div className="space-y-1.5 max-w-[200px]">
                    <span className="text-xs font-semibold text-[#64748B]">Số lượng tối đa</span>
                    <input
                      type="number"
                      min={1}
                      required={enableMaxResponses}
                      value={maxResponses}
                      onChange={(e) => setMaxResponses(Math.max(1, Number(e.target.value)))}
                      className="w-full min-h-[42px] border border-slate-200 rounded-xl px-3.5 py-2 bg-[#F8FAFC] focus:bg-white focus:border-[#0F766E] outline-none transition-colors text-[#172B3A] font-bold font-mono tabular-nums text-sm"
                    />
                  </div>
                </motion.div>
              )}
            </section>

            <hr className="border-slate-200" />

            {/* SECTION 3: Email Whitelist config */}
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Mail className="h-4.5 w-4.5 text-[#0F766E] shrink-0" />
                  <label className="text-sm font-bold text-[#172B3A]">
                    Danh sách Email cho phép (Whitelist)
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => setEnableEmailWhitelist(!enableEmailWhitelist)}
                  className="min-w-[44px] min-h-[36px] flex items-center justify-end focus:outline-none cursor-pointer"
                  aria-label="Bật hoặc tắt whitelist email"
                >
                  {enableEmailWhitelist ? (
                    <ToggleRight className="h-8 w-8 text-[#0F766E]" />
                  ) : (
                    <ToggleLeft className="h-8 w-8 text-slate-300" />
                  )}
                </button>
              </div>
              <p className="text-xs text-[#64748B] leading-relaxed pl-7">
                Khai báo danh sách email hoặc tên miền hợp lệ (ngăn cách bởi dấu phẩy) phục vụ kiểm duyệt phản hồi. Tài khoản chủ sở hữu tạo Google Form và các lượt gửi tự động từ Batch Automation luôn được tự động cho phép (cần cập nhật Apps Script v4.0).
              </p>

              {enableEmailWhitelist && (
                <div className="pl-0 sm:pl-7 pt-1">
                  <textarea
                    rows={2}
                    placeholder="Ví dụ: @benhvien.vn, dieuduong@gmail.com"
                    value={emailWhitelist}
                    onChange={(e) => setEmailWhitelist(e.target.value)}
                    className="w-full text-xs sm:text-sm border border-slate-200 rounded-xl p-3 bg-[#F8FAFC] focus:bg-white focus:border-[#0F766E] outline-none transition-colors text-[#172B3A] font-mono"
                  />
                </div>
              )}
            </section>

            <hr className="border-slate-200" />

            {/* SECTION 4: General Access */}
            <section className="space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <Globe className="h-4.5 w-4.5 text-[#0F766E] shrink-0" />
                  <label className="text-sm font-bold text-[#172B3A]">
                    Quyền truy cập chung (Google Form &amp; Drive)
                  </label>
                </div>
                {isUpdatingGeneralAccess && (
                  <span className="flex items-center gap-1.5 text-xs text-[#0F766E] font-medium">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Đang lưu...</span>
                  </span>
                )}
              </div>

              <div className="bg-[#F8FAFC] border border-slate-200 rounded-2xl p-4 space-y-4 text-xs leading-relaxed">
                {/* Editor access */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div
                      className={`p-2 rounded-xl border shrink-0 ${
                        generalEditorRole === 'restricted'
                          ? 'bg-slate-100 text-[#64748B] border-slate-200'
                          : 'bg-blue-50 text-[#2563EB] border-blue-200'
                      }`}
                    >
                      {generalEditorRole === 'restricted' ? (
                        <Lock className="h-4 w-4" />
                      ) : (
                        <Users className="h-4 w-4" />
                      )}
                    </div>
                    <div className="space-y-0.5">
                      <h5 className="font-semibold text-[#172B3A]">
                        Chế độ xem cho Người chỉnh sửa
                      </h5>
                      <p className="text-xs text-[#64748B]">
                        {generalEditorRole === 'restricted'
                          ? 'Chỉ những tài khoản được cấp quyền mới mở được liên kết chỉnh sửa'
                          : 'Bất kỳ ai có đường liên kết đều có quyền chỉnh sửa biểu mẫu'}
                      </p>
                    </div>
                  </div>

                  <select
                    value={generalEditorRole}
                    disabled={isUpdatingGeneralAccess}
                    onChange={(e) =>
                      handleToggleGeneralAccess('editor', e.target.value === 'restricted' ? 'restricted' : 'active')
                    }
                    className="min-h-[40px] w-full sm:w-auto text-xs border border-slate-300 rounded-xl px-3 py-2 bg-white focus:border-[#0F766E] outline-none text-[#172B3A] font-semibold cursor-pointer disabled:opacity-60"
                  >
                    <option value="restricted">Hạn chế</option>
                    <option value="writer">Bất kỳ ai có đường liên kết</option>
                  </select>
                </div>

                <div className="border-t border-slate-200/80" />

                {/* Respondent access */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div
                      className={`p-2 rounded-xl border shrink-0 ${
                        generalRespondentRole === 'restricted'
                          ? 'bg-slate-100 text-[#64748B] border-slate-200'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}
                    >
                      {generalRespondentRole === 'restricted' ? (
                        <Lock className="h-4 w-4" />
                      ) : (
                        <Globe className="h-4 w-4" />
                      )}
                    </div>
                    <div className="space-y-0.5">
                      <h5 className="font-semibold text-[#172B3A]">
                        Chế độ xem cho Người trả lời
                      </h5>
                      <p className="text-xs text-[#64748B]">
                        {generalRespondentRole === 'restricted'
                          ? 'Chỉ người được cấp quyền trực tiếp mới điền được phiếu'
                          : 'Bất kỳ ai có đường liên kết đều có thể gửi phản hồi'}
                      </p>
                    </div>
                  </div>

                  <select
                    value={generalRespondentRole}
                    disabled={isUpdatingGeneralAccess}
                    onChange={(e) =>
                      handleToggleGeneralAccess('respondent', e.target.value === 'restricted' ? 'restricted' : 'active')
                    }
                    className="min-h-[40px] w-full sm:w-auto text-xs border border-slate-300 rounded-xl px-3 py-2 bg-white focus:border-[#0F766E] outline-none text-[#172B3A] font-semibold cursor-pointer disabled:opacity-60"
                  >
                    <option value="restricted">Hạn chế</option>
                    <option value="reader">Bất kỳ ai có đường liên kết</option>
                  </select>
                </div>

                {/* Action links */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  {form.responderUri && (
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await copyTextSafely(form.responderUri);
                        if (ok) {
                          setCopiedLink(true);
                          setTimeout(() => setCopiedLink(false), 2000);
                        }
                      }}
                      className="min-h-[42px] w-full flex items-center justify-center gap-2 border border-slate-200 hover:bg-slate-100 bg-white text-[#172B3A] font-semibold text-xs px-4 py-2 rounded-xl transition-colors cursor-pointer"
                    >
                      {copiedLink ? (
                        <>
                          <Check className="h-4 w-4 text-emerald-600" />
                          <span className="text-emerald-700">Đã sao chép liên kết</span>
                        </>
                      ) : (
                        <>
                          <Link className="h-4 w-4 text-[#0F766E]" />
                          <span>Sao chép link người trả lời</span>
                        </>
                      )}
                    </button>
                  )}

                  {form.id && (
                    <a
                      href={`https://docs.google.com/forms/d/${form.id}/edit`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[42px] w-full inline-flex items-center justify-center gap-2 border border-slate-200 hover:bg-blue-50/50 bg-white text-[#2563EB] font-semibold text-xs px-4 py-2 rounded-xl transition-colors cursor-pointer"
                    >
                      <ExternalLink className="h-4 w-4" />
                      <span>Mở trang chỉnh sửa Google Form</span>
                    </a>
                  )}
                </div>

                {/* QR Code */}
                {form.responderUri && (
                  <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row items-center sm:items-start justify-between gap-4">
                    <div className="flex items-start gap-3 text-left flex-1 min-w-0">
                      <div className="p-2 bg-[#F0FDFA] text-[#0F766E] border border-[#CCFBF1] rounded-xl shrink-0">
                        <QrCode className="h-4.5 w-4.5" />
                      </div>
                      <div className="space-y-1.5">
                        <h5 className="font-bold text-[#172B3A] text-xs">
                          Mã QR cho Người trả lời
                        </h5>
                        <p className="text-xs text-[#64748B] leading-relaxed">
                          Tải xuống hoặc in mã QR để người bệnh hoặc nhân viên y tế quét trực tiếp bằng điện thoại.
                        </p>
                        <button
                          type="button"
                          disabled={!qrCodeDataUrl}
                          onClick={downloadQrCode}
                          className="min-h-[38px] inline-flex items-center gap-1.5 bg-[#0F766E] hover:bg-[#0D5E58] text-white font-semibold text-xs px-3.5 py-1.5 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>Tải xuống mã QR</span>
                        </button>
                      </div>
                    </div>

                    {qrCodeDataUrl ? (
                      <div className="shrink-0 p-1.5 bg-[#F8FAFC] rounded-xl border border-slate-200">
                        <img
                          src={qrCodeDataUrl}
                          alt="Mã QR biểu mẫu"
                          referrerPolicy="no-referrer"
                          className="h-24 w-24 object-contain rounded-lg"
                        />
                      </div>
                    ) : (
                      <div className="shrink-0 h-24 w-24 bg-slate-100 rounded-xl flex items-center justify-center text-xs text-[#64748B] border border-dashed border-slate-300">
                        Đang tạo QR...
                      </div>
                    )}
                  </div>
                )}
              </div>
            </section>

            <hr className="border-slate-200" />

            {/* SECTION 5: Direct Access Authorization */}
            <section className="space-y-3.5">
              <div className="flex items-center gap-2.5">
                <Users className="h-4.5 w-4.5 text-[#2563EB] shrink-0" />
                <label className="text-sm font-bold text-[#172B3A]">
                  Quyền truy cập trực tiếp trên Google Form
                </label>
              </div>
              <p className="text-xs text-[#64748B] leading-relaxed pl-7">
                Quản lý trực tiếp danh sách tài khoản được cấp quyền Người trả lời, Người chỉnh sửa hoặc Người xem trên Google Form gốc.
              </p>

              <div className="pl-0 sm:pl-7 space-y-4">
                <div className="bg-[#F8FAFC] border border-slate-200 p-4 rounded-2xl space-y-3">
                  <span className="text-xs font-semibold text-[#172B3A] block">
                    Cấp quyền truy cập mới
                  </span>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="email"
                      placeholder="Nhập địa chỉ email Google (Gmail hoặc Workspace)..."
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value)}
                      className="flex-1 min-h-[42px] text-xs sm:text-sm border border-slate-200 rounded-xl px-3 py-2 bg-white focus:border-[#0F766E] outline-none text-[#172B3A] font-medium"
                    />
                    <div className="flex gap-2 shrink-0">
                      <select
                        value={newRole}
                        onChange={(e) => setNewRole(e.target.value as DirectPermissionRole)}
                        className="min-h-[42px] flex-1 sm:flex-none text-xs border border-slate-200 rounded-xl px-3 py-2 bg-white focus:border-[#0F766E] outline-none text-[#172B3A] font-semibold cursor-pointer"
                      >
                        <option value="responder">Người trả lời</option>
                        <option value="writer">Người chỉnh sửa</option>
                        <option value="reader">Người xem</option>
                      </select>

                      <button
                        type="button"
                        onClick={handleAddDirectPermission}
                        disabled={isAddingPermission || !newEmail.trim()}
                        className="min-h-[42px] text-xs bg-[#2563EB] hover:bg-blue-700 disabled:bg-slate-300 text-white px-4 py-2 rounded-xl font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-not-allowed shrink-0"
                      >
                        {isAddingPermission ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Plus className="h-3.5 w-3.5" />
                        )}
                        <span>Cấp quyền</span>
                      </button>
                    </div>
                  </div>
                </div>

                {permissionMessage && (
                  <div
                    className={`text-xs p-3 rounded-xl border flex items-start gap-2 text-left font-medium ${
                      permissionMessage.type === 'success'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-red-50 text-red-700 border-red-200'
                    }`}
                  >
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <div className="leading-relaxed">{permissionMessage.text}</div>
                  </div>
                )}

                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-[#172B3A]">
                        Danh sách tài khoản được phép
                      </span>
                      {lastSyncedAt && (
                        <span className="text-[11px] font-mono tabular-nums font-medium text-[#0F766E] bg-[#F0FDFA] px-2 py-0.5 rounded-md border border-[#CCFBF1]">
                          Đồng bộ lúc {lastSyncedAt}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-[#64748B] font-medium tabular-nums">
                        {directPermissions.length} thành viên
                      </span>
                      <button
                        type="button"
                        onClick={() => refreshPermissions({ silent: true, force: true })}
                        disabled={isLoadingPermissions || isRefreshingPermissions}
                        className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[#172B3A] hover:text-[#0F766E] text-xs font-semibold cursor-pointer transition-colors disabled:opacity-50"
                        title="Tải lại danh sách phân quyền thực tế từ Google Form"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${isRefreshingPermissions ? 'animate-spin text-[#0F766E]' : ''}`} />
                        <span>{isRefreshingPermissions ? 'Đang tải...' : 'Đồng bộ lại'}</span>
                      </button>
                    </div>
                  </div>

                  {isLoadingPermissions ? (
                    <div className="py-6 flex items-center justify-center gap-2 text-xs text-[#64748B] bg-[#F8FAFC] rounded-xl border border-dashed border-slate-200">
                      <Loader2 className="h-4 w-4 animate-spin text-[#0F766E]" />
                      <span>Đang tải danh sách quyền từ Google Form...</span>
                    </div>
                  ) : directPermissions.length === 0 ? (
                    <div className="text-xs text-[#64748B] py-5 text-center bg-[#F8FAFC] rounded-xl border border-dashed border-slate-200">
                      Chưa có tài khoản cụ thể nào được cấp quyền trực tiếp.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-72 overflow-y-auto pr-1 scrollbar-thin">
                      {directPermissions.map((perm) => {
                        const isOwner = perm.role === 'owner';
                        const directRole = getDirectRoleFromPerm(perm);
                        let roleLabel = getRoleLabel(directRole);
                        let roleColor = 'bg-slate-100 text-[#64748B] border-slate-200';

                        if (isOwner) {
                          roleLabel = 'Chủ sở hữu';
                          roleColor = 'bg-amber-50 text-amber-800 border-amber-200';
                        } else if (directRole === 'writer') {
                          roleColor = 'bg-blue-50 text-[#2563EB] border-blue-200';
                        } else if (directRole === 'responder') {
                          roleColor = 'bg-emerald-50 text-emerald-700 border-emerald-200';
                        }

                        return (
                          <div
                            key={perm.id}
                            className="flex flex-wrap sm:flex-nowrap items-center justify-between p-3 bg-white hover:bg-[#F8FAFC] rounded-xl border border-slate-200 text-xs transition-colors gap-2"
                          >
                            <div className="flex flex-col min-w-0 flex-1 pr-2">
                              <span className="font-semibold text-[#172B3A] truncate text-left">
                                {perm.displayName || 'Tài khoản Google'}
                              </span>
                              <span className="text-[11px] font-mono text-[#64748B] truncate mt-0.5 text-left">
                                {perm.emailAddress || 'Quyền chia sẻ theo nhóm / miền'}
                              </span>
                            </div>

                            <div className="flex items-center gap-2 shrink-0 ml-auto">
                              {isOwner ? (
                                <span className={`inline-flex px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${roleColor}`}>
                                  {roleLabel}
                                </span>
                              ) : perm.type === 'user' && perm.emailAddress ? (
                                updatingPermissionId === perm.id ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border bg-slate-50 text-[#64748B] border-slate-200">
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                    <span>Đang đổi...</span>
                                  </span>
                                ) : (
                                  <select
                                    value={directRole}
                                    disabled={updatingPermissionId !== null || isDeletingPermissionId !== null}
                                    onChange={(e) =>
                                      handleChangeDirectPermissionRole(perm, e.target.value as DirectPermissionRole)
                                    }
                                    className={`min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer outline-none ${roleColor}`}
                                    title="Đổi quyền trên Google Form"
                                  >
                                    <option value="responder" className="bg-white text-[#172B3A]">
                                      Người trả lời
                                    </option>
                                    <option value="writer" className="bg-white text-[#172B3A]">
                                      Người chỉnh sửa
                                    </option>
                                    <option value="reader" className="bg-white text-[#172B3A]">
                                      Người xem
                                    </option>
                                  </select>
                                )
                              ) : (
                                <span className={`inline-flex px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${roleColor}`}>
                                  {roleLabel}
                                </span>
                              )}

                              {!isOwner && (
                                <>
                                  {confirmDeleteId === perm.id ? (
                                    <div className="flex items-center gap-1 bg-red-50 border border-red-200 px-2 py-1 rounded-lg">
                                      <span className="text-[11px] font-semibold text-red-700">Xóa?</span>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteDirectPermission(perm.id, perm.emailAddress || '')}
                                        disabled={isDeletingPermissionId === perm.id}
                                        className="p-1.5 bg-red-600 hover:bg-red-700 text-white rounded-md cursor-pointer"
                                        title="Chắc chắn thu hồi quyền"
                                      >
                                        {isDeletingPermissionId === perm.id ? (
                                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                        ) : (
                                          <Check className="h-3.5 w-3.5" />
                                        )}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteId(null)}
                                        disabled={isDeletingPermissionId === perm.id}
                                        className="p-1.5 bg-slate-200 hover:bg-slate-300 text-[#172B3A] rounded-md cursor-pointer"
                                        title="Hủy"
                                      >
                                        <X className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={isDeletingPermissionId !== null || updatingPermissionId !== null}
                                      onClick={() => setConfirmDeleteId(perm.id)}
                                      className="w-9 h-9 flex items-center justify-center rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-600 transition-colors cursor-pointer"
                                      title="Thu hồi quyền truy cập"
                                      aria-label={`Thu hồi quyền của ${perm.emailAddress || perm.displayName}`}
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </section>
          </form>

          {/* Sticky Footer */}
          <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 bg-[#F8FAFC] shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={isSavingModal}
              className="min-h-[44px] px-4 py-2.5 bg-white hover:bg-slate-100 border border-slate-300 text-[#172B3A] rounded-xl text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
            >
              Hủy bỏ
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={isSavingModal}
              className="min-h-[44px] flex items-center justify-center gap-2 px-5 py-2.5 bg-[#0F766E] hover:bg-[#0D5E58] transition-colors text-white rounded-xl text-xs font-semibold shadow-sm cursor-pointer disabled:opacity-60"
            >
              {isSavingModal ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              <span>{isSavingModal ? 'Đang lưu...' : 'Lưu cấu hình'}</span>
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
