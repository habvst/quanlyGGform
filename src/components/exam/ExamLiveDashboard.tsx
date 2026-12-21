/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  History,
  Link2,
  Loader2,
  Lock,
  Pause,
  Play,
  QrCode,
  RefreshCw,
  Search,
  Settings2,
  ShieldAlert,
  Square,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import {
  ExamAiAnalysis,
  ExamConfig,
  ExamDashboardSnapshot,
  ExamStatus,
  ParticipantStatus,
} from '../../lib/examTypes';
import {
  appendExamLogToSheet,
  callExamAppsScriptAction,
  saveExamConfigToSheet,
  setExamFormAcceptingVerified,
  syncExamLiveSnapshot,
} from '../../lib/examApi';
import {
  computeExamLifecycleStatus,
  formatCountdownHMS,
  formatVietnamDateTime,
} from '../../lib/examEngine';
import { copyTextSafely } from '../../lib/clipboard';
import { ExamReportPanel } from './ExamReportPanel';

interface ExamLiveDashboardProps {
  exam: ExamConfig;
  token: string;
  folderId?: string;
  appsScriptUrl?: string;
  onBack: () => void;
  onExamUpdated: (updated: ExamConfig) => void;
  onOpenEditConfig: (exam: ExamConfig) => void;
  onToast: (type: 'success' | 'warning' | 'error' | 'info', message: string, title?: string) => void;
}

type ConfirmActionType = 'start' | 'pause' | 'resume' | 'end' | 'close_form';
type SubTab = 'ranking' | 'participants' | 'report' | 'logs';
type ResultFilter = 'all' | 'submitted' | 'unsubmitted' | 'overtime' | 'disconnected' | 'manual_review';

const CONFIRM_META: Record<
  ConfirmActionType,
  { title: string; message: string; buttonLabel: string; tone: string }
> = {
  start: {
    title: 'Xác nhận mở kỳ thi',
    message: 'Hệ thống sẽ mở nhận phản hồi trên Google Form và chuyển trạng thái kỳ thi sang Đang diễn ra.',
    buttonLabel: 'Mở kỳ thi ngay',
    tone: 'bg-[#0F766E] hover:bg-[#0D5E58]',
  },
  pause: {
    title: 'Xác nhận tạm dừng kỳ thi',
    message: 'Hệ thống sẽ tạm đóng nhận bài trên Google Form để tạm dừng kỳ thi. Thí sinh đang mở form sẽ không nộp được bài cho đến khi tiếp tục.',
    buttonLabel: 'Tạm dừng kỳ thi',
    tone: 'bg-amber-600 hover:bg-amber-700',
  },
  resume: {
    title: 'Xác nhận tiếp tục kỳ thi',
    message: 'Hệ thống sẽ mở lại nhận phản hồi trên Google Form và đưa kỳ thi về trạng thái Đang diễn ra.',
    buttonLabel: 'Tiếp tục kỳ thi',
    tone: 'bg-[#0F766E] hover:bg-[#0D5E58]',
  },
  end: {
    title: 'Xác nhận kết thúc kỳ thi',
    message: 'Hệ thống sẽ đóng nhận bài trên Google Form và chốt trạng thái kỳ thi thành Đã kết thúc. Hãy kiểm tra kỹ trước khi thực hiện.',
    buttonLabel: 'Kết thúc kỳ thi',
    tone: 'bg-red-600 hover:bg-red-700',
  },
  close_form: {
    title: 'Đóng Google Form ngay lập tức',
    message: 'Thao tác này sẽ ngắt nhận phản hồi trên Google Form ngay tức thì thông qua API / Apps Script (cần xác nhận phản hồi thành công mới cập nhật trạng thái).',
    buttonLabel: 'Đóng Form ngay',
    tone: 'bg-red-700 hover:bg-red-800',
  },
};

const PARTICIPANT_STATUS_LABEL: Record<ParticipantStatus, { label: string; cls: string }> = {
  not_started: { label: 'Chưa bắt đầu', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
  in_progress: { label: 'Đang làm bài', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  submitted: { label: 'Đã nộp bài', cls: 'bg-[#F0FDFA] text-[#0F766E] border-[#99F6E4]' },
  expired_unsubmitted: { label: 'Hết giờ chưa nộp', cls: 'bg-red-50 text-red-700 border-red-200' },
  disconnected: { label: 'Mất kết nối', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  cancelled: { label: 'Đã hủy', cls: 'bg-slate-100 text-slate-500 border-slate-200' },
};

const EXAM_STATUS_BADGE: Record<ExamStatus, { label: string; cls: string }> = {
  draft: { label: 'Bản nháp', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  scheduled: { label: 'Chưa bắt đầu', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  active: { label: 'Đang diễn ra', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  paused: { label: 'Đang tạm dừng', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  ended: { label: 'Đã kết thúc', cls: 'bg-red-50 text-red-700 border-red-200' },
};

export const ExamLiveDashboard: React.FC<ExamLiveDashboardProps> = ({
  exam: initialExam,
  token,
  folderId,
  appsScriptUrl,
  onBack,
  onExamUpdated,
  onOpenEditConfig,
  onToast,
}) => {
  const [exam, setExam] = useState<ExamConfig>(initialExam);
  const [snapshot, setSnapshot] = useState<ExamDashboardSnapshot | null>(null);
  const [aiAnalysis, setAiAnalysis] = useState<ExamAiAnalysis | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [autoPoll, setAutoPoll] = useState(true);
  const [subTab, setSubTab] = useState<SubTab>('ranking');
  const [searchTerm, setSearchTerm] = useState('');
  const [resultFilter, setResultFilter] = useState<ResultFilter>('all');

  const [confirmAction, setConfirmAction] = useState<ConfirmActionType | null>(null);
  const [isExecutingAction, setIsExecutingAction] = useState(false);

  const [showQrModal, setShowQrModal] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

  // Server-authoritative clock tracking (offset = serverNow - localNow)
  const serverOffsetRef = useRef<number>(0);
  const [nowServerMs, setNowServerMs] = useState<number>(() => Date.now());

  useEffect(() => {
    setExam(initialExam);
  }, [initialExam]);

  const fetchSnapshot = useCallback(
    async (silent = false) => {
      if (silent) setIsRefreshing(true);
      else setIsLoading(true);
      setSyncError(null);
      try {
        const snap = await syncExamLiveSnapshot(token, exam);
        serverOffsetRef.current = snap.serverTimeMs - Date.now();
        setNowServerMs(snap.serverTimeMs);
        setSnapshot(snap);
        setExam(snap.exam);
      } catch (err: any) {
        const msg = err?.message || 'Không thể đồng bộ dữ liệu kỳ thi.';
        setSyncError(msg);
        if (!silent) onToast('error', msg, 'Lỗi đồng bộ kỳ thi');
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [token, exam, onToast]
  );

  // Initial load
  useEffect(() => {
    fetchSnapshot(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialExam.examId]);

  // 1s authoritative countdown tick
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowServerMs(Date.now() + serverOffsetRef.current);
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Optional 15s polling when live
  useEffect(() => {
    if (!autoPoll) return;
    const poll = window.setInterval(() => {
      fetchSnapshot(true);
    }, 15000);
    return () => window.clearInterval(poll);
  }, [autoPoll, fetchSnapshot]);

  // Build standalone participant join URL (no admin credentials exposed)
  const participantJoinUrl = useMemo(() => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const params = new URLSearchParams({
      exam: '1',
      examId: exam.examId,
      sheetId: exam.spreadsheetId,
      formUrl: exam.formResponderUri || `https://docs.google.com/forms/d/${exam.formId}/viewform`,
      name: exam.examName,
      start: exam.startTimeIso || '',
      end: exam.endTimeIso || '',
      dur: String(exam.durationMinutes || 0),
      late: exam.allowLateSubmission ? '1' : '0',
      grace: String(exam.lateGraceMinutes || 0),
      ext: exam.allowExtension ? '1' : '0',
    });
    if (appsScriptUrl && appsScriptUrl.startsWith('https://script.google.com/')) {
      params.set('as', appsScriptUrl.trim());
    }
    return `${origin}/?${params.toString()}`;
  }, [exam, appsScriptUrl]);

  useEffect(() => {
    if (!showQrModal) return;
    QRCode.toDataURL(participantJoinUrl, { width: 280, margin: 2 })
      .then((url) => setQrDataUrl(url))
      .catch(() => setQrDataUrl(''));
  }, [showQrModal, participantJoinUrl]);

  const effectiveStatus = computeExamLifecycleStatus(exam, nowServerMs);
  const startMs = exam.startTimeIso ? Date.parse(exam.startTimeIso) : NaN;
  const endMs = exam.endTimeIso ? Date.parse(exam.endTimeIso) : NaN;
  const graceMs = exam.allowLateSubmission ? Math.max(0, exam.lateGraceMinutes || 0) * 60 * 1000 : 0;
  const effectiveEndMs = Number.isFinite(endMs) ? endMs + graceMs : NaN;

  const isBeforeStart = Number.isFinite(startMs) && nowServerMs < startMs && effectiveStatus === 'scheduled';
  const remainingMs = isBeforeStart
    ? startMs - nowServerMs
    : Number.isFinite(effectiveEndMs)
      ? Math.max(0, effectiveEndMs - nowServerMs)
      : 0;
  const countdownText = formatCountdownHMS(remainingMs);
  const isWarning10Min = !isBeforeStart && effectiveStatus === 'active' && remainingMs > 0 && remainingMs <= 10 * 60 * 1000;
  const isWarning5Min = !isBeforeStart && effectiveStatus === 'active' && remainingMs > 0 && remainingMs <= 5 * 60 * 1000;
  const isEndedByClock = Number.isFinite(effectiveEndMs) && nowServerMs > effectiveEndMs;

  const executeControlAction = async (action: ConfirmActionType) => {
    setIsExecutingAction(true);
    try {
      const targetAccepting = action === 'start' || action === 'resume';
      const targetStatus: ExamStatus =
        action === 'start' || action === 'resume'
          ? 'active'
          : action === 'pause'
            ? 'paused'
            : action === 'end'
              ? 'ended'
              : exam.status;

      const scriptActionMap: Record<ConfirmActionType, string> = {
        start: 'exam_start',
        pause: 'exam_pause',
        resume: 'exam_resume',
        end: 'exam_end',
        close_form: 'exam_close_form',
      };

      let confirmed = false;
      let methodLabel = '';
      if (appsScriptUrl) {
        try {
          await callExamAppsScriptAction({
            token,
            appsScriptUrl,
            action: scriptActionMap[action],
            payload: {
              examId: exam.examId,
              spreadsheetId: exam.spreadsheetId,
              formId: exam.formId,
            },
          });
          confirmed = true;
          methodLabel = 'Apps Script Web App';
        } catch (scriptErr: any) {
          // Fallback to direct Forms REST API verification so admin isn't blocked if Apps Script is old version
          if (action === 'close_form' || action === 'pause' || action === 'end' || action === 'start' || action === 'resume') {
            const restResult = await setExamFormAcceptingVerified({
              token,
              formId: exam.formId,
              isAccepting: targetAccepting,
            });
            confirmed = restResult.verified;
            methodLabel = 'Google Forms API (Apps Script báo lỗi: ' + (scriptErr?.message || 'chưa hỗ trợ') + ')';
          } else {
            throw scriptErr;
          }
        }
      } else {
        const restResult = await setExamFormAcceptingVerified({
          token,
          formId: exam.formId,
          isAccepting: targetAccepting,
        });
        confirmed = restResult.verified;
        methodLabel = 'Google Forms API';
      }

      if (!confirmed) {
        throw new Error('Không nhận được xác nhận trạng thái từ Google Forms/Apps Script.');
      }

      const nowIso = new Date(Date.now() + serverOffsetRef.current).toISOString();
      const updatedExam: ExamConfig = {
        ...exam,
        status: targetStatus,
        isFormAccepting: targetAccepting,
        actualOpenedAt: action === 'start' ? exam.actualOpenedAt || nowIso : exam.actualOpenedAt,
        actualClosedAt: action === 'end' || action === 'close_form' ? nowIso : exam.actualClosedAt,
        updatedAt: nowIso,
      };
      await saveExamConfigToSheet(token, updatedExam);
      await appendExamLogToSheet(token, updatedExam.spreadsheetId, {
        timestamp: nowIso,
        examId: updatedExam.examId,
        action: scriptActionMap[action].toUpperCase(),
        description: `Đã thực hiện "${CONFIRM_META[action].title}" qua ${methodLabel}.`,
        status: 'success',
      });
      setExam(updatedExam);
      onExamUpdated(updatedExam);
      onToast(
        'success',
        `Đã xác nhận "${CONFIRM_META[action].title}" qua ${methodLabel}.`,
        'Cập nhật thành công'
      );
      setConfirmAction(null);
      await fetchSnapshot(true);
    } catch (err: any) {
      const msg = err?.message || 'Không thể thực hiện thao tác điều khiển kỳ thi.';
      await appendExamLogToSheet(token, exam.spreadsheetId, {
        timestamp: new Date().toISOString(),
        examId: exam.examId,
        action: action.toUpperCase(),
        description: `Thất bại khi thực hiện "${CONFIRM_META[action].title}".`,
        status: 'error',
        errorMessage: msg,
      });
      onToast('error', msg, 'Thao tác chưa được xác nhận');
    } finally {
      setIsExecutingAction(false);
    }
  };

  const handleCopyJoinLink = async () => {
    const ok = await copyTextSafely(participantJoinUrl);
    if (ok) {
      setCopiedLink(true);
      onToast('success', 'Đã sao chép đường dẫn dành cho thí sinh.', 'Đã sao chép link');
      setTimeout(() => setCopiedLink(false), 2000);
    }
  };

  const filteredResults = useMemo(() => {
    if (!snapshot) return [];
    const term = searchTerm.trim().toLowerCase();
    return snapshot.results.filter((r) => {
      if (resultFilter === 'submitted' && r.status !== 'submitted') return false;
      if (resultFilter === 'unsubmitted' && r.status === 'submitted') return false;
      if (resultFilter === 'overtime' && !r.isOvertime && !r.isLate) return false;
      if (resultFilter === 'disconnected' && r.status !== 'disconnected') return false;
      if (resultFilter === 'manual_review' && r.resultStatus !== 'manual_review') return false;
      if (!term) return true;
      return (
        r.fullName.toLowerCase().includes(term) ||
        r.email.toLowerCase().includes(term) ||
        r.employeeCode.toLowerCase().includes(term)
      );
    });
  }, [snapshot, searchTerm, resultFilter]);

  const filteredParticipants = useMemo(() => {
    if (!snapshot) return [];
    const term = searchTerm.trim().toLowerCase();
    return snapshot.participants.filter((p) => {
      if (!term) return true;
      return (
        p.fullName.toLowerCase().includes(term) ||
        p.email.toLowerCase().includes(term) ||
        p.employeeCode.toLowerCase().includes(term)
      );
    });
  }, [snapshot, searchTerm]);

  const statusMeta = EXAM_STATUS_BADGE[effectiveStatus] || EXAM_STATUS_BADGE.scheduled;
  const stats = snapshot?.stats;

  return (
    <div className="space-y-5 text-left">
      {/* Top Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onBack}
              className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-[#172B3A] inline-flex items-center gap-1 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Danh sách</span>
            </button>
            <span className={`px-2.5 py-1 rounded-lg border text-xs font-semibold ${statusMeta.cls}`}>
              {statusMeta.label}
            </span>
            <span className="px-2 py-1 rounded-lg bg-slate-100 text-[#475569] font-mono text-[11px] font-semibold">
              {exam.examId}
            </span>
            {exam.isFormAccepting === false && (
              <span className="px-2 py-1 rounded-lg bg-red-50 border border-red-200 text-red-700 text-[11px] font-semibold inline-flex items-center gap-1">
                <Lock className="h-3 w-3" />
                Form đã đóng nhận bài
              </span>
            )}
            {exam.isFormAccepting === true && (
              <span className="px-2 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-semibold">
                Form đang mở nhận bài
              </span>
            )}
          </div>
          <h3 className="font-display font-bold text-lg sm:text-xl text-[#172B3A] leading-snug">
            {exam.examName}
          </h3>
          <p className="text-xs text-[#64748B]">
            Lịch thi (UTC+7): <strong className="text-[#172B3A]">{formatVietnamDateTime(exam.startTimeIso)}</strong> &rarr;{' '}
            <strong className="text-[#172B3A]">{formatVietnamDateTime(exam.endTimeIso)}</strong>
            {' • '}Thời lượng: <strong className="text-[#172B3A]">{exam.durationMinutes} phút</strong>
            {snapshot?.syncedAtIso && (
              <>
                {' • '}Đồng bộ lúc: <span className="font-mono">{formatVietnamDateTime(snapshot.syncedAtIso, true)}</span>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label className="min-h-[38px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium text-[#475569] inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoPoll}
              onChange={(e) => setAutoPoll(e.target.checked)}
              className="rounded text-[#0F766E] focus:ring-[#0F766E]"
            />
            <span>Tự cập nhật 15s</span>
          </label>
          <button
            type="button"
            onClick={() => fetchSnapshot(true)}
            disabled={isRefreshing}
            className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#172B3A] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenEditConfig(exam)}
            className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#172B3A] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Settings2 className="h-3.5 w-3.5" />
            <span>Cấu hình</span>
          </button>
        </div>
      </div>

      {/* Warning Banners */}
      {isWarning5Min && (
        <div className="rounded-2xl bg-red-600 text-white p-4 flex items-center gap-3 shadow-sm">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <p className="text-xs sm:text-sm font-bold">
            CẢNH BÁO KHẨN: Kỳ thi chỉ còn dưới 5 phút ({countdownText})! Hệ thống sẽ tự đóng nhận bài khi hết giờ.
          </p>
        </div>
      )}
      {!isWarning5Min && isWarning10Min && (
        <div className="rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 p-4 flex items-center gap-3">
          <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0" />
          <p className="text-xs sm:text-sm font-semibold">
            Cảnh báo thời gian: Kỳ thi còn dưới 10 phút ({countdownText}). Vui lòng chuẩn bị nhắc thí sinh nộp bài.
          </p>
        </div>
      )}
      {(effectiveStatus === 'ended' || isEndedByClock) && (
        <div className="rounded-2xl bg-slate-900 text-white p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs sm:text-sm font-semibold">
            <Clock className="h-5 w-5 text-red-400 shrink-0" />
            <span>Kỳ thi đã kết thúc theo cấu hình thời gian hoặc lệnh đóng thủ công.</span>
          </div>
          {exam.isFormAccepting && (
            <button
              type="button"
              onClick={() => setConfirmAction('close_form')}
              className="min-h-[36px] px-3.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
            >
              Đóng Form ngay lập tức
            </button>
          )}
        </div>
      )}

      {/* Countdown + Remote Controls */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-5 bg-[#101B2D] text-white rounded-2xl p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-300 uppercase tracking-wide">
              {isBeforeStart ? 'Đếm ngược tới giờ bắt đầu' : effectiveStatus === 'ended' ? 'Thời gian kỳ thi' : 'Thời gian còn lại (Server)'}
            </span>
            <Clock className="h-4.5 w-4.5 text-[#14B8A6]" />
          </div>
          <div
            className={`font-mono font-bold tabular-nums text-4xl sm:text-5xl tracking-wider ${
              isWarning5Min
                ? 'text-red-400'
                : isWarning10Min
                  ? 'text-amber-400'
                  : effectiveStatus === 'ended'
                    ? 'text-slate-400'
                    : 'text-[#5EEAD4]'
            }`}
          >
            {effectiveStatus === 'ended' && !isBeforeStart ? '00:00:00' : countdownText}
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            Đồng hồ đồng bộ trực tiếp theo máy chủ (UTC+7), không phụ thuộc giờ máy tính cá nhân.
            Trigger Apps Script chạy nền kiểm tra đóng/mở với sai số ~1 phút theo giới hạn Google Cloud.
          </p>
        </div>

        <div className="xl:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-display font-bold text-sm text-[#172B3A]">
                Điều khiển kỳ thi từ xa (có xác nhận an toàn)
              </h4>
              {!appsScriptUrl && (
                <span className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-lg font-medium">
                  Đang dùng Google Forms API trực tiếp (chưa liên kết Apps Script 24/7)
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setConfirmAction('start')}
                disabled={isExecutingAction || effectiveStatus === 'active'}
                className="min-h-[40px] px-3.5 rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Play className="h-3.5 w-3.5" />
                <span>MỞ KỲ THI</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmAction('pause')}
                disabled={isExecutingAction || effectiveStatus !== 'active'}
                className="min-h-[40px] px-3.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Pause className="h-3.5 w-3.5" />
                <span>TẠM DỪNG</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmAction('resume')}
                disabled={isExecutingAction || effectiveStatus !== 'paused'}
                className="min-h-[40px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Play className="h-3.5 w-3.5" />
                <span>TIẾP TỤC</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmAction('end')}
                disabled={isExecutingAction || effectiveStatus === 'ended'}
                className="min-h-[40px] px-3.5 rounded-xl bg-red-600 hover:bg-red-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Square className="h-3.5 w-3.5" />
                <span>KẾT THÚC KỲ THI</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmAction('close_form')}
                disabled={isExecutingAction}
                className="min-h-[40px] px-3.5 rounded-xl bg-[#101B2D] hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>ĐÓNG FORM NGAY LẬP TỨC</span>
              </button>
            </div>
          </div>

          {/* Shareable Participant Link */}
          <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3 flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <Link2 className="h-4 w-4 text-[#0F766E] shrink-0" />
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-[#172B3A]">Link phòng thi dành cho thí sinh (ghi nhận bắt đầu &amp; heartbeat)</p>
                <p className="text-[11px] font-mono text-[#64748B] truncate">{participantJoinUrl}</p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleCopyJoinLink}
                className="min-h-[36px] px-3 rounded-lg bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedLink ? 'Đã chép' : 'Sao chép'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowQrModal(true)}
                className="min-h-[36px] px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[#172B3A] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <QrCode className="h-3.5 w-3.5" />
                <span>QR</span>
              </button>
              <a
                href={exam.formResponderUri || `https://docs.google.com/forms/d/${exam.formId}/viewform`}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[36px] px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[#172B3A] text-xs font-semibold inline-flex items-center gap-1"
                title="Mở Google Form gốc"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Form</span>
              </a>
            </div>
          </div>
        </div>
      </div>

      {/* Honest Google Forms Limitation Notice */}
      <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3 text-[11px] text-[#475569] flex items-start gap-2.5 leading-relaxed">
        <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
        <p>
          <strong className="text-[#172B3A]">Lưu ý minh bạch kỹ thuật:</strong> Google Forms tiêu chuẩn không hỗ trợ khóa trình duyệt, chặn chuyển tab hoặc chặn sao chép nội dung. Trạng thái &ldquo;Đang thi&rdquo; và &ldquo;Mất kết nối&rdquo; được ghi nhận thông qua trang phòng thi trung gian ở trên; thí sinh vào trực tiếp link Google Form gốc vẫn được thống kê đầy đủ khi nộp bài.
        </p>
      </div>

      {syncError && (
        <div className="rounded-xl bg-red-50 border border-red-200 p-3.5 text-xs text-red-700 flex items-start gap-2">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{syncError}</span>
        </div>
      )}

      {snapshot?.warnings && snapshot.warnings.length > 0 && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-800 space-y-1">
          {snapshot.warnings.map((w, i) => (
            <p key={i} className="flex items-start gap-2">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <span>{w}</span>
            </p>
          ))}
        </div>
      )}

      {/* 4 Live KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-semibold text-[#64748B]">
            <span>Đang thi (trực tuyến)</span>
            <Activity className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="text-3xl font-bold font-mono tabular-nums text-emerald-700 mt-2">
            {isLoading ? '—' : stats?.activeTakingCount ?? 0}
          </p>
          <p className="text-[11px] text-[#64748B] mt-1">
            Mất kết nối: {stats?.disconnectedCount ?? 0}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-semibold text-[#64748B]">
            <span>Đã nộp bài</span>
            <CheckCircle2 className="h-4 w-4 text-[#0F766E]" />
          </div>
          <p className="text-3xl font-bold font-mono tabular-nums text-[#0F766E] mt-2">
            {isLoading ? '—' : stats?.submittedCount ?? 0}
          </p>
          <p className="text-[11px] text-[#64748B] mt-1">
            Hoàn thành: {stats?.completionRatePercent ?? 0}% • Điểm TB: {stats?.averageScore ?? '—'}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-semibold text-[#64748B]">
            <span>Chưa nộp bài</span>
            <Users className="h-4 w-4 text-amber-600" />
          </div>
          <p className="text-3xl font-bold font-mono tabular-nums text-amber-700 mt-2">
            {isLoading ? '—' : stats?.unsubmittedCount ?? 0}
          </p>
          <p className="text-[11px] text-[#64748B] mt-1">
            Hết giờ chưa nộp: {stats?.expiredUnsubmittedCount ?? 0}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#CCFBF1] bg-[#F0FDFA]/50 p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-semibold text-[#0F766E]">
            <span>TOP 3 xếp hạng</span>
            <Trophy className="h-4 w-4 text-amber-500" />
          </div>
          {snapshot && snapshot.top3.length > 0 ? (
            <div className="mt-2 space-y-1">
              {snapshot.top3.map((r) => (
                <div key={r.responseId} className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-semibold text-[#172B3A]">
                    #{r.rank} {r.fullName}
                  </span>
                  <span className="font-mono font-bold text-[#0F766E] shrink-0">
                    {r.score}/{r.maxScore}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[#64748B] mt-2">Chưa có bài chấm tự động để xếp hạng.</p>
          )}
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 bg-slate-100 p-1 rounded-xl w-fit">
        {[
          { id: 'ranking' as SubTab, label: 'Bảng xếp hạng & Kết quả', icon: Trophy },
          { id: 'participants' as SubTab, label: `Chi tiết thí sinh (${snapshot?.participants.length ?? 0})`, icon: Users },
          { id: 'report' as SubTab, label: 'Báo cáo & AI', icon: Activity },
          { id: 'logs' as SubTab, label: `Nhật ký (${snapshot?.logs.length ?? 0})`, icon: History },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                active ? 'bg-white text-[#0F766E] shadow-xs' : 'text-[#64748B] hover:text-[#172B3A]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Loading skeleton */}
      {isLoading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
          <Loader2 className="h-6 w-6 animate-spin text-[#0F766E] mx-auto" />
          <p className="text-xs font-medium text-[#64748B]">Đang đồng bộ dữ liệu thực tế từ Google Forms &amp; Google Sheets...</p>
        </div>
      ) : subTab === 'ranking' ? (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Tìm họ tên, email, mã nhân viên..."
                className="w-full min-h-[38px] pl-9 pr-3 py-1.5 text-xs border border-slate-200 rounded-xl focus:border-[#0F766E] outline-none"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'all' as ResultFilter, label: 'Tất cả' },
                { id: 'submitted' as ResultFilter, label: 'Đã nộp' },
                { id: 'unsubmitted' as ResultFilter, label: 'Chưa nộp' },
                { id: 'overtime' as ResultFilter, label: 'Quá giờ / Nộp muộn' },
                { id: 'disconnected' as ResultFilter, label: 'Mất kết nối' },
                { id: 'manual_review' as ResultFilter, label: 'Chờ chấm tay' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setResultFilter(f.id)}
                  className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                    resultFilter === f.id
                      ? 'bg-[#0F766E] text-white border-[#0F766E]'
                      : 'bg-white text-[#475569] border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {filteredResults.length === 0 ? (
            <div className="p-10 text-center text-xs text-[#64748B]">
              Chưa có bản ghi phù hợp với bộ lọc hiện tại.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[#475569]">
                    <th className="py-2.5 px-3 font-semibold">Hạng</th>
                    <th className="py-2.5 px-3 font-semibold">Họ và tên</th>
                    <th className="py-2.5 px-3 font-semibold">Email / Mã NV</th>
                    <th className="py-2.5 px-3 font-semibold">Thời điểm nộp</th>
                    <th className="py-2.5 px-3 font-semibold">Điểm số</th>
                    <th className="py-2.5 px-3 font-semibold">Thời gian làm bài</th>
                    <th className="py-2.5 px-3 font-semibold">Trạng thái</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredResults.map((row) => {
                    const pBadge = PARTICIPANT_STATUS_LABEL[row.status] || PARTICIPANT_STATUS_LABEL.submitted;
                    const isTop3 = row.rank !== null && row.rank <= 3;
                    return (
                      <tr
                        key={row.responseId || row.participantId}
                        className={`border-b border-slate-100 ${isTop3 ? 'bg-[#F0FDFA]/80' : 'hover:bg-slate-50/60'}`}
                      >
                        <td className="py-2.5 px-3 font-mono font-bold">
                          {row.rank ? (
                            <span className={isTop3 ? 'text-amber-600' : 'text-[#172B3A]'}>#{row.rank}</span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-[#172B3A]">{row.fullName}</td>
                        <td className="py-2.5 px-3 text-[#64748B]">
                          <div>{row.email}</div>
                          {row.employeeCode && (
                            <div className="text-[11px] font-mono text-slate-500">{row.employeeCode}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-[#475569] font-mono text-[11px]">
                          {row.submitTime ? formatVietnamDateTime(row.submitTime, true) : '—'}
                        </td>
                        <td className="py-2.5 px-3 font-mono font-bold text-[#0F766E]">
                          {row.score !== null ? (
                            <span>
                              {row.score}/{row.maxScore}
                              {row.scorePercent !== null ? ` (${row.scorePercent}%)` : ''}
                            </span>
                          ) : (
                            <span className="text-slate-400 font-normal">
                              {row.resultStatus === 'manual_review' ? 'Chờ chấm tay' : '—'}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-[#475569]">{row.durationLabel}</td>
                        <td className="py-2.5 px-3">
                          <div className="flex flex-wrap gap-1">
                            <span className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${pBadge.cls}`}>
                              {pBadge.label}
                            </span>
                            {row.resultStatus === 'manual_review' && (
                              <span className="px-2 py-0.5 rounded-md border text-[11px] font-semibold bg-amber-50 text-amber-700 border-amber-200">
                                Cần chấm tay
                              </span>
                            )}
                            {row.isLate && (
                              <span className="px-2 py-0.5 rounded-md border text-[11px] font-semibold bg-red-50 text-red-700 border-red-200">
                                Nộp muộn
                              </span>
                            )}
                            {row.isOvertime && !row.isLate && (
                              <span className="px-2 py-0.5 rounded-md border text-[11px] font-semibold bg-orange-50 text-orange-700 border-orange-200">
                                Quá giờ
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : subTab === 'participants' ? (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Tìm thí sinh đã vào phòng thi..."
                className="w-full min-h-[38px] pl-9 pr-3 py-1.5 text-xs border border-slate-200 rounded-xl focus:border-[#0F766E] outline-none"
              />
            </div>
          </div>
          {filteredParticipants.length === 0 ? (
            <div className="p-10 text-center text-xs text-[#64748B]">
              Chưa có thí sinh đăng ký qua link phòng thi trung gian. Hãy chia sẻ &ldquo;Link phòng thi&rdquo; phía trên để theo dõi thời gian thực từng thí sinh.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[#475569]">
                    <th className="py-2.5 px-3 font-semibold">Thí sinh</th>
                    <th className="py-2.5 px-3 font-semibold">Email / Mã NV</th>
                    <th className="py-2.5 px-3 font-semibold">Bắt đầu</th>
                    <th className="py-2.5 px-3 font-semibold">Tín hiệu gần nhất</th>
                    <th className="py-2.5 px-3 font-semibold">Hạn cá nhân</th>
                    <th className="py-2.5 px-3 font-semibold">Trạng thái</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredParticipants.map((p) => {
                    const b = PARTICIPANT_STATUS_LABEL[p.status] || PARTICIPANT_STATUS_LABEL.not_started;
                    return (
                      <tr key={p.participantId} className="border-b border-slate-100">
                        <td className="py-2.5 px-3 font-semibold text-[#172B3A]">{p.fullName}</td>
                        <td className="py-2.5 px-3 text-[#64748B]">
                          <div>{p.email}</div>
                          {p.employeeCode && <div className="font-mono text-[11px]">{p.employeeCode}</div>}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px]">{formatVietnamDateTime(p.startTime, true)}</td>
                        <td className="py-2.5 px-3 font-mono text-[11px]">{formatVietnamDateTime(p.lastHeartbeat, true)}</td>
                        <td className="py-2.5 px-3 font-mono text-[11px]">
                          {p.personalDeadlineIso ? formatVietnamDateTime(p.personalDeadlineIso, true) : '—'}
                        </td>
                        <td className="py-2.5 px-3">
                          <span className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${b.cls}`}>
                            {b.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : subTab === 'report' && snapshot ? (
        <ExamReportPanel
          snapshot={snapshot}
          token={token}
          folderId={folderId}
          appsScriptUrl={appsScriptUrl}
          aiAnalysis={aiAnalysis}
          onAiAnalysisChange={setAiAnalysis}
          onToast={onToast}
        />
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          {!snapshot?.logs || snapshot.logs.length === 0 ? (
            <div className="p-10 text-center text-xs text-[#64748B]">
              Chưa có nhật ký hoạt động trong sheet <code className="font-mono">EXAM_LOGS</code>.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[#475569]">
                    <th className="py-2.5 px-3 font-semibold">Thời gian</th>
                    <th className="py-2.5 px-3 font-semibold">Hành động</th>
                    <th className="py-2.5 px-3 font-semibold">Mô tả</th>
                    <th className="py-2.5 px-3 font-semibold">Kết quả</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.logs.map((l, idx) => (
                    <tr key={`${l.timestamp}-${idx}`} className="border-b border-slate-100">
                      <td className="py-2.5 px-3 font-mono text-[11px] text-[#64748B]">
                        {formatVietnamDateTime(l.timestamp, true)}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold text-[#172B3A]">{l.action}</td>
                      <td className="py-2.5 px-3 text-[#475569]">
                        <div>{l.description}</div>
                        {l.errorMessage && <div className="text-red-600 text-[11px] mt-0.5">{l.errorMessage}</div>}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                            l.status === 'success'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : l.status === 'error'
                                ? 'bg-red-50 text-red-700 border-red-200'
                                : l.status === 'warning'
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}
                        >
                          {l.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Confirm Action Modal (no window.confirm) */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 bg-[#101B2D]/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <h4 className="font-display font-bold text-base text-[#172B3A]">
                {CONFIRM_META[confirmAction].title}
              </h4>
              <button
                type="button"
                onClick={() => !isExecutingAction && setConfirmAction(null)}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>
            <p className="text-xs text-[#475569] leading-relaxed">
              {CONFIRM_META[confirmAction].message}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                disabled={isExecutingAction}
                className="min-h-[38px] px-4 rounded-xl border border-slate-200 text-xs font-semibold text-[#475569] hover:bg-slate-50 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => executeControlAction(confirmAction)}
                disabled={isExecutingAction}
                className={`min-h-[38px] px-4 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${CONFIRM_META[confirmAction].tone}`}
              >
                {isExecutingAction && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{CONFIRM_META[confirmAction].buttonLabel}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* QR Code Modal */}
      {showQrModal && (
        <div className="fixed inset-0 z-50 bg-[#101B2D]/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-sm p-6 text-center space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="font-display font-bold text-sm text-[#172B3A]">Mã QR Phòng thi</h4>
              <button
                type="button"
                onClick={() => setShowQrModal(false)}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>
            {qrDataUrl ? (
              <img src={qrDataUrl} alt="QR Code phòng thi" className="mx-auto rounded-xl border border-slate-200" />
            ) : (
              <div className="h-56 flex items-center justify-center text-xs text-[#64748B]">Đang tạo mã QR...</div>
            )}
            <p className="text-[11px] text-[#64748B]">
              Thí sinh quét mã để vào phòng thi trực tuyến <strong>{exam.examName}</strong>.
            </p>
            <button
              type="button"
              onClick={handleCopyJoinLink}
              className="w-full min-h-[40px] rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs font-semibold cursor-pointer"
            >
              Sao chép đường dẫn
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
