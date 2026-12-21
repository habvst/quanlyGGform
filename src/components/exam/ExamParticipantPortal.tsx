/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  GraduationCap,
  Loader2,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import { callExamAppsScriptAction, fetchServerTime } from '../../lib/examApi';
import { formatCountdownHMS, formatVietnamDateTime } from '../../lib/examEngine';

interface ParticipantSession {
  participantId: string;
  sessionId: string;
  fullName: string;
  email: string;
  employeeCode: string;
  startTimeIso: string;
  personalDeadlineIso: string;
}

const isSafeGoogleFormUrl = (url: string): boolean => {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'docs.google.com' || parsed.hostname === 'forms.gle')
    );
  } catch {
    return false;
  }
};

const isSafeAppsScriptUrl = (url: string): boolean => {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'script.google.com' || parsed.hostname === 'script.googleusercontent.com')
    );
  } catch {
    return false;
  }
};

export const ExamParticipantPortal: React.FC = () => {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const examId = params.get('examId') || '';
  const sheetId = params.get('sheetId') || '';
  const examName = params.get('name') || 'Kỳ thi trực tuyến';
  const rawFormUrl = params.get('formUrl') || '';
  const rawAppsScriptUrl = params.get('as') || '';
  const startIso = params.get('start') || '';
  const endIso = params.get('end') || '';
  const durationMinutes = Number(params.get('dur') || 0);
  const allowLate = params.get('late') === '1';
  const lateGraceMinutes = Number(params.get('grace') || 0);
  const allowExtension = params.get('ext') === '1';

  const safeFormUrl = isSafeGoogleFormUrl(rawFormUrl) ? rawFormUrl : '';
  const safeAppsScriptUrl = isSafeAppsScriptUrl(rawAppsScriptUrl) ? rawAppsScriptUrl : '';
  const storageKey = `medform_exam_session_${examId}`;

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [employeeCode, setEmployeeCode] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isJoining, setIsJoining] = useState(false);
  const [trackingNotice, setTrackingNotice] = useState<string | null>(null);

  const [session, setSession] = useState<ParticipantSession | null>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      return saved ? (JSON.parse(saved) as ParticipantSession) : null;
    } catch {
      return null;
    }
  });

  const serverOffsetRef = useRef(0);
  const [nowServerMs, setNowServerMs] = useState(() => Date.now());
  const [serverSynced, setServerSynced] = useState(false);

  // Sync clock with authoritative server
  useEffect(() => {
    fetchServerTime()
      .then((res) => {
        serverOffsetRef.current = res.serverTimeMs - Date.now();
        setNowServerMs(res.serverTimeMs);
        setServerSynced(true);
      })
      .catch(() => {
        setServerSynced(false);
      });
  }, []);

  // Tick every 1s
  useEffect(() => {
    const t = window.setInterval(() => {
      setNowServerMs(Date.now() + serverOffsetRef.current);
    }, 1000);
    return () => window.clearInterval(t);
  }, []);

  // Send heartbeat every 45s while joined
  useEffect(() => {
    if (!session || !safeAppsScriptUrl || !sheetId || !examId) return;
    const sendHeartbeat = () => {
      callExamAppsScriptAction({
        appsScriptUrl: safeAppsScriptUrl,
        action: 'exam_heartbeat',
        payload: {
          examId,
          spreadsheetId: sheetId,
          participantId: session.participantId,
          sessionId: session.sessionId,
          email: session.email,
        },
      }).catch(() => {
        // Silent retry on next interval
      });
    };
    const hb = window.setInterval(sendHeartbeat, 45000);
    return () => window.clearInterval(hb);
  }, [session, safeAppsScriptUrl, sheetId, examId]);

  const startMs = startIso ? Date.parse(startIso) : NaN;
  const endMs = endIso ? Date.parse(endIso) : NaN;
  const graceMs = allowLate ? Math.max(0, lateGraceMinutes) * 60 * 1000 : 0;
  const effectiveEndMs = Number.isFinite(endMs) ? endMs + graceMs : NaN;

  const isBeforeStart = Number.isFinite(startMs) && nowServerMs < startMs;
  const isExamEnded = Number.isFinite(effectiveEndMs) && nowServerMs > effectiveEndMs;

  const personalDeadlineMs = session?.personalDeadlineIso
    ? Date.parse(session.personalDeadlineIso)
    : effectiveEndMs;
  const activeTargetEndMs = session ? personalDeadlineMs : effectiveEndMs;
  const remainingMs = isBeforeStart
    ? startMs - nowServerMs
    : Number.isFinite(activeTargetEndMs)
      ? Math.max(0, activeTargetEndMs - nowServerMs)
      : 0;
  const countdownText = formatCountdownHMS(remainingMs);
  const isWarning5Min = !isBeforeStart && !isExamEnded && remainingMs > 0 && remainingMs <= 5 * 60 * 1000;
  const isWarning10Min = !isBeforeStart && !isExamEnded && remainingMs > 0 && remainingMs <= 10 * 60 * 1000;

  const computeDeadlineIso = (startNowMs: number): string => {
    const individualEnd =
      durationMinutes > 0 ? startNowMs + durationMinutes * 60 * 1000 : Infinity;
    let finalEnd = effectiveEndMs;
    if (Number.isFinite(effectiveEndMs) && Number.isFinite(individualEnd)) {
      finalEnd = allowExtension
        ? Math.max(individualEnd, effectiveEndMs)
        : Math.min(individualEnd, effectiveEndMs);
    } else if (Number.isFinite(individualEnd)) {
      finalEnd = individualEnd;
    }
    return Number.isFinite(finalEnd) ? new Date(finalEnd).toISOString() : '';
  };

  const handleJoinExam = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setTrackingNotice(null);

    if (!fullName.trim()) {
      setFormError('Vui lòng nhập Họ và tên.');
      return;
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setFormError('Vui lòng nhập địa chỉ Email hợp lệ.');
      return;
    }
    if (!safeFormUrl) {
      setFormError('Đường dẫn Google Form không hợp lệ hoặc bị thiếu.');
      return;
    }

    setIsJoining(true);
    try {
      const serverNow = await fetchServerTime()
        .then((r) => {
          serverOffsetRef.current = r.serverTimeMs - Date.now();
          return r.serverTimeMs;
        })
        .catch(() => Date.now() + serverOffsetRef.current);

      const sessionId = `S-${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
      let participantId = `P-${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
      const startTimeIso = new Date(serverNow).toISOString();
      let personalDeadlineIso = computeDeadlineIso(serverNow);

      if (safeAppsScriptUrl && sheetId && examId) {
        try {
          const res = await callExamAppsScriptAction({
            appsScriptUrl: safeAppsScriptUrl,
            action: 'exam_register_participant',
            payload: {
              examId,
              spreadsheetId: sheetId,
              fullName: fullName.trim(),
              email: email.trim().toLowerCase(),
              employeeCode: employeeCode.trim(),
              sessionId,
            },
          });
          if (res?.participantId) participantId = String(res.participantId);
          if (res?.personalDeadlineIso) personalDeadlineIso = String(res.personalDeadlineIso);
        } catch {
          setTrackingNotice(
            'Chưa thể kết nối Apps Script để ghi nhận trạng thái trực tuyến, nhưng bạn vẫn có thể mở Google Form để làm bài bình thường.'
          );
        }
      } else {
        setTrackingNotice(
          'Kỳ thi chưa cấu hình Apps Script ghi nhận trực tuyến. Thời gian và bài nộp vẫn được ghi nhận trực tiếp trên Google Forms.'
        );
      }

      const newSession: ParticipantSession = {
        participantId,
        sessionId,
        fullName: fullName.trim(),
        email: email.trim().toLowerCase(),
        employeeCode: employeeCode.trim(),
        startTimeIso,
        personalDeadlineIso,
      };
      try {
        localStorage.setItem(storageKey, JSON.stringify(newSession));
      } catch {
        // Ignore storage error
      }
      setSession(newSession);
    } finally {
      setIsJoining(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-xl bg-white rounded-2xl border border-slate-200 shadow-lg overflow-hidden">
        {/* Header */}
        <div className="bg-[#101B2D] text-white px-6 py-5 space-y-2">
          <div className="flex items-center gap-2 text-[#5EEAD4] text-xs font-semibold">
            <GraduationCap className="h-4.5 w-4.5" />
            <span>PHÒNG THI TRỰC TUYẾN • MEDFORM OS</span>
          </div>
          <h1 className="font-display font-bold text-lg sm:text-xl leading-snug">{examName}</h1>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-300">
            {examId && <span className="font-mono">Mã: {examId}</span>}
            {durationMinutes > 0 && <span>Thời lượng: {durationMinutes} phút</span>}
            {serverSynced && <span className="text-emerald-300">Đã đồng bộ giờ máy chủ</span>}
          </div>
        </div>

        {/* Countdown strip */}
        <div
          className={`px-6 py-4 flex items-center justify-between border-b ${
            isExamEnded
              ? 'bg-red-50 border-red-200 text-red-800'
              : isWarning5Min
                ? 'bg-red-600 border-red-700 text-white'
                : isWarning10Min
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-[#F0FDFA] border-[#CCFBF1] text-[#0F766E]'
          }`}
        >
          <div className="flex items-center gap-2 text-xs font-semibold">
            <Clock className="h-4 w-4 shrink-0" />
            <span>
              {isExamEnded
                ? 'Đã hết thời gian làm bài'
                : isBeforeStart
                  ? 'Bắt đầu sau'
                  : 'Thời gian còn lại'}
            </span>
          </div>
          <span className="font-mono font-bold text-2xl tabular-nums">
            {isExamEnded ? '00:00:00' : countdownText}
          </span>
        </div>

        <div className="p-6 space-y-5 text-left">
          {/* Schedule info */}
          {(startIso || endIso) && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs text-[#475569] space-y-1">
              {startIso && (
                <p>
                  Mở đề (giờ VN UTC+7): <strong className="text-[#172B3A]">{formatVietnamDateTime(startIso)}</strong>
                </p>
              )}
              {endIso && (
                <p>
                  Đóng đề (giờ VN UTC+7): <strong className="text-[#172B3A]">{formatVietnamDateTime(endIso)}</strong>
                  {allowLate && lateGraceMinutes > 0 ? ` (+${lateGraceMinutes} phút ân hạn)` : ''}
                </p>
              )}
            </div>
          )}

          {!safeFormUrl ? (
            <div className="rounded-xl bg-red-50 border border-red-200 p-4 text-xs text-red-700 flex items-start gap-2.5">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>Đường dẫn Google Form không hợp lệ hoặc không thuộc tên miền Google Forms chính thức.</span>
            </div>
          ) : isExamEnded ? (
            <div className="rounded-xl bg-red-50 border border-red-200 p-4 text-xs text-red-800 space-y-2">
              <div className="flex items-center gap-2 font-bold">
                <AlertTriangle className="h-4 w-4" />
                <span>Kỳ thi đã kết thúc</span>
              </div>
              <p>Hệ thống không nhận thêm lượt bắt đầu mới. Nếu bạn đã nộp bài trước đó, vui lòng chờ kết quả từ ban tổ chức.</p>
            </div>
          ) : !session ? (
            <form onSubmit={handleJoinExam} className="space-y-4">
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-[#172B3A] mb-1">
                    Họ và tên <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Nguyễn Văn A"
                    className="w-full min-h-[42px] px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:border-[#0F766E] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#172B3A] mb-1">
                    Email <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="ten@benhvien.vn"
                    className="w-full min-h-[42px] px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:border-[#0F766E] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#172B3A] mb-1">
                    Mã nhân viên / Mã thí sinh (nếu có)
                  </label>
                  <input
                    type="text"
                    value={employeeCode}
                    onChange={(e) => setEmployeeCode(e.target.value)}
                    placeholder="NV-001"
                    className="w-full min-h-[42px] px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:border-[#0F766E] outline-none"
                  />
                </div>
              </div>

              {formError && (
                <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700 flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isJoining || isBeforeStart}
                className="w-full min-h-[46px] rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] disabled:bg-slate-200 disabled:text-slate-500 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {isJoining ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Đang ghi nhận vào phòng thi...</span>
                  </>
                ) : isBeforeStart ? (
                  <span>Chưa tới giờ mở đề</span>
                ) : (
                  <>
                    <UserCheck className="h-4 w-4" />
                    <span>Xác nhận thông tin &amp; Vào làm bài</span>
                  </>
                )}
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 space-y-1.5 text-xs text-emerald-900">
                <div className="flex items-center gap-2 font-bold text-emerald-800">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Đã ghi nhận thí sinh trong phòng thi</span>
                </div>
                <p>Họ và tên: <strong>{session.fullName}</strong></p>
                <p>Email: <strong>{session.email}</strong></p>
                {session.employeeCode && <p>Mã NV: <strong className="font-mono">{session.employeeCode}</strong></p>}
                <p>Bắt đầu lúc: <strong className="font-mono">{formatVietnamDateTime(session.startTimeIso, true)}</strong></p>
                {session.personalDeadlineIso && (
                  <p>Hạn nộp cá nhân: <strong className="font-mono">{formatVietnamDateTime(session.personalDeadlineIso, true)}</strong></p>
                )}
              </div>

              {trackingNotice && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800">
                  {trackingNotice}
                </div>
              )}

              <a
                href={safeFormUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[48px] rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] text-white font-semibold text-sm inline-flex items-center justify-center gap-2 shadow-sm"
              >
                <ExternalLink className="h-4.5 w-4.5" />
                <span>Mở đề thi trên Google Forms</span>
              </a>

              <p className="text-[11px] text-[#64748B] leading-relaxed text-center">
                Vui lòng giữ tab này mở trong lúc làm bài để hệ thống tiếp tục đồng hồ đếm ngược cá nhân. Hãy nhớ điền đúng Họ tên / Email trùng khớp khi nộp bài trên Google Form.
              </p>
            </div>
          )}

          {/* Honest note */}
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-[11px] text-[#64748B] flex items-start gap-2 leading-relaxed">
            <ShieldAlert className="h-4 w-4 text-slate-500 shrink-0 mt-0.5" />
            <span>
              Đề thi được lưu trên Google Forms tiêu chuẩn (không khóa trình duyệt hay tự thu hồi màn hình). Mọi bài nộp được chấm điểm và tính thời gian dựa trên dấu thời gian máy chủ của Google.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
