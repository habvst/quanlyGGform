/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileSpreadsheet,
  GraduationCap,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Trash2,
} from 'lucide-react';
import { GoogleFormInfo } from '../../types';
import {
  ExamConfig,
  ExamFormAudit,
  ExamNotificationSettings,
  ExamStatus,
} from '../../lib/examTypes';
import {
  appendExamLogToSheet,
  auditFormForExam,
  callExamAppsScriptAction,
  createExamSpreadsheetInFolder,
  loadExamsFromSpreadsheets,
  saveExamConfigToSheet,
} from '../../lib/examApi';
import {
  computeExamLifecycleStatus,
  formatVietnamDateTime,
  generateExamId,
  parseEmailList,
  vietnamLocalToUtcIso,
} from '../../lib/examEngine';
import { ExamLiveDashboard } from './ExamLiveDashboard';

interface ExamModuleProps {
  forms: GoogleFormInfo[];
  token: string;
  folderId?: string;
  folderName?: string;
  userEmail?: string;
  globalAppsScriptUrl?: string;
  onOpenAppsScriptGuide: () => void;
  onToast: (type: 'success' | 'warning' | 'error' | 'info', message: string, title?: string) => void;
}

type ModuleView = 'list' | 'select_form' | 'configure' | 'dashboard';
type ListFilter = 'all' | 'upcoming' | 'active' | 'ended';

const EXAM_REGISTRY_STORAGE_KEY = 'medform_exam_sheet_ids';

const getStoredExamSheetIds = (): string[] => {
  try {
    const raw = localStorage.getItem(EXAM_REGISTRY_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((s) => typeof s === 'string' && s.trim()) : [];
  } catch {
    return [];
  }
};

const rememberExamSheetId = (sheetId: string) => {
  if (!sheetId) return;
  try {
    const next = Array.from(new Set([sheetId, ...getStoredExamSheetIds()])).slice(0, 50);
    localStorage.setItem(EXAM_REGISTRY_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage error
  }
};

const getDefaultVnDateTime = (offsetMinutes: number): { date: string; dateTime: string } => {
  const vnNow = new Date(Date.now() + offsetMinutes * 60 * 1000 + 7 * 60 * 60 * 1000);
  const iso = vnNow.toISOString();
  return {
    date: iso.slice(0, 10),
    dateTime: iso.slice(0, 16),
  };
};

export const ExamModule: React.FC<ExamModuleProps> = ({
  forms,
  token,
  folderId,
  folderName,
  userEmail,
  globalAppsScriptUrl,
  onOpenAppsScriptGuide,
  onToast,
}) => {
  const [view, setView] = useState<ModuleView>('list');
  const [exams, setExams] = useState<ExamConfig[]>([]);
  const [isLoadingExams, setIsLoadingExams] = useState(false);
  const [listFilter, setListFilter] = useState<ListFilter>('all');
  const [listSearch, setListSearch] = useState('');

  // Step 1: Select & Audit Google Form
  const [formSearch, setFormSearch] = useState('');
  const [selectedForm, setSelectedForm] = useState<GoogleFormInfo | null>(null);
  const [formAudit, setFormAudit] = useState<ExamFormAudit | null>(null);
  const [isAuditingForm, setIsAuditingForm] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [isCreatingSheet, setIsCreatingSheet] = useState(false);
  const [overrideSheetId, setOverrideSheetId] = useState<string>('');

  // Step 2: Config Wizard
  const [editingExam, setEditingExam] = useState<ExamConfig | null>(null);
  const [examId, setExamId] = useState('');
  const [examName, setExamName] = useState('');
  const [description, setDescription] = useState('');
  const [organizer, setOrganizer] = useState(folderName || '');
  const [adminEmailsText, setAdminEmailsText] = useState(userEmail || '');
  const [reportEmailsText, setReportEmailsText] = useState(userEmail || '');
  const [examDate, setExamDate] = useState(() => getDefaultVnDateTime(15).date);
  const [startTimeLocal, setStartTimeLocal] = useState(() => getDefaultVnDateTime(15).dateTime);
  const [endTimeLocal, setEndTimeLocal] = useState(() => getDefaultVnDateTime(75).dateTime);
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [allowLateSubmission, setAllowLateSubmission] = useState(false);
  const [lateGraceMinutes, setLateGraceMinutes] = useState(5);
  const [enforceTimeLimit, setEnforceTimeLimit] = useState(true);
  const [singleAttempt, setSingleAttempt] = useState(true);
  const [requireFullName, setRequireFullName] = useState(true);
  const [requireEmail, setRequireEmail] = useState(true);
  const [requireEmployeeCode, setRequireEmployeeCode] = useState(false);
  const [autoRecordStart, setAutoRecordStart] = useState(true);
  const [autoRecordSubmit, setAutoRecordSubmit] = useState(true);
  const [flagOvertime, setFlagOvertime] = useState(true);
  const [allowExtension, setAllowExtension] = useState(false);
  const [passScorePercent, setPassScorePercent] = useState(50);
  const [notifications, setNotifications] = useState<ExamNotificationSettings>({
    onSubmission: true,
    onStart: true,
    onEnd: true,
    onAutoClose: true,
    sendTop3: true,
    sendAiReport: true,
  });
  const [isSavingExam, setIsSavingExam] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);

  // Active exam in dashboard
  const [activeExam, setActiveExam] = useState<ExamConfig | null>(null);

  const loadAllExams = useCallback(async () => {
    if (!token) return;
    setIsLoadingExams(true);
    try {
      const sheetIds = [
        ...getStoredExamSheetIds(),
        ...forms.map((f) => f.linkedSheetId).filter((id): id is string => Boolean(id)),
      ];
      if (sheetIds.length === 0) {
        setExams([]);
        return;
      }
      const list = await loadExamsFromSpreadsheets(token, sheetIds);
      setExams(list);
    } catch (err: any) {
      onToast('error', err?.message || 'Không thể tải danh sách kỳ thi từ Google Sheets.', 'Lỗi tải kỳ thi');
    } finally {
      setIsLoadingExams(false);
    }
  }, [token, forms, onToast]);

  useEffect(() => {
    loadAllExams();
  }, [loadAllExams]);

  const handlePickForm = async (form: GoogleFormInfo) => {
    setSelectedForm(form);
    setFormAudit(null);
    setAuditError(null);
    setOverrideSheetId(form.linkedSheetId || '');
    setIsAuditingForm(true);
    try {
      const audit = await auditFormForExam(token, form.id);
      setFormAudit(audit);
      if (audit.linkedSheetId) setOverrideSheetId(audit.linkedSheetId);
    } catch (err: any) {
      setAuditError(err?.message || 'Không thể kiểm tra cấu trúc Google Form.');
    } finally {
      setIsAuditingForm(false);
    }
  };

  const handleCreateExamSheet = async () => {
    if (!selectedForm || !formAudit) return;
    setIsCreatingSheet(true);
    try {
      const ssId = await createExamSpreadsheetInFolder(token, formAudit.title || selectedForm.title, folderId);
      rememberExamSheetId(ssId);
      setOverrideSheetId(ssId);
      setFormAudit((prev) => (prev ? { ...prev, canAccessSheet: true } : prev));
      onToast(
        'success',
        'Đã tạo Google Sheet quản lý kỳ thi với đầy đủ 6 tab chuyên biệt (EXAM_CONFIG, PARTICIPANTS, RESULTS, RANKING, LOGS, REPORTS).',
        'Tạo Sheet thành công'
      );
    } catch (err: any) {
      onToast('error', err?.message || 'Không thể tạo Google Sheet quản lý kỳ thi.', 'Lỗi tạo Sheet');
    } finally {
      setIsCreatingSheet(false);
    }
  };

  const openConfigureFromAudit = () => {
    if (!selectedForm || !formAudit) return;
    const targetSheet = overrideSheetId || formAudit.linkedSheetId || '';
    if (!targetSheet) {
      onToast('warning', 'Vui lòng tạo Google Sheet quản lý kỳ thi trước khi tiếp tục.', 'Thiếu Google Sheet');
      return;
    }
    const defStart = getDefaultVnDateTime(15);
    const defEnd = getDefaultVnDateTime(75);
    setEditingExam(null);
    setExamId(generateExamId(defStart.date));
    setExamName(formAudit.title || selectedForm.title);
    setDescription(formAudit.description || '');
    setOrganizer(folderName || '');
    setAdminEmailsText(userEmail || '');
    setReportEmailsText(userEmail || '');
    setExamDate(defStart.date);
    setStartTimeLocal(defStart.dateTime);
    setEndTimeLocal(defEnd.dateTime);
    setDurationMinutes(60);
    setAllowLateSubmission(false);
    setLateGraceMinutes(5);
    setEnforceTimeLimit(true);
    setSingleAttempt(true);
    setRequireFullName(true);
    setRequireEmail(true);
    setRequireEmployeeCode(false);
    setAutoRecordStart(true);
    setAutoRecordSubmit(true);
    setFlagOvertime(true);
    setAllowExtension(false);
    setPassScorePercent(50);
    setNotifications({
      onSubmission: true,
      onStart: true,
      onEnd: true,
      onAutoClose: true,
      sendTop3: true,
      sendAiReport: true,
    });
    setConfigError(null);
    setView('configure');
  };

  const openEditExistingExam = (exam: ExamConfig) => {
    setEditingExam(exam);
    setSelectedForm(forms.find((f) => f.id === exam.formId) || null);
    setOverrideSheetId(exam.spreadsheetId);
    setExamId(exam.examId);
    setExamName(exam.examName);
    setDescription(exam.description || '');
    setOrganizer(exam.organizer || '');
    setAdminEmailsText((exam.adminEmails || []).join(', '));
    setReportEmailsText((exam.reportEmails || []).join(', '));
    setExamDate(exam.examDate || exam.startTimeLocal?.slice(0, 10) || '');
    setStartTimeLocal(exam.startTimeLocal || '');
    setEndTimeLocal(exam.endTimeLocal || '');
    setDurationMinutes(exam.durationMinutes || 60);
    setAllowLateSubmission(Boolean(exam.allowLateSubmission));
    setLateGraceMinutes(exam.lateGraceMinutes || 0);
    setEnforceTimeLimit(Boolean(exam.enforceTimeLimit));
    setSingleAttempt(Boolean(exam.singleAttempt));
    setRequireFullName(Boolean(exam.requireFullName));
    setRequireEmail(Boolean(exam.requireEmail));
    setRequireEmployeeCode(Boolean(exam.requireEmployeeCode));
    setAutoRecordStart(Boolean(exam.autoRecordStart));
    setAutoRecordSubmit(Boolean(exam.autoRecordSubmit));
    setFlagOvertime(Boolean(exam.flagOvertime));
    setAllowExtension(Boolean(exam.allowExtension));
    setPassScorePercent(exam.passScorePercent ?? 50);
    setNotifications(
      exam.notifications || {
        onSubmission: true,
        onStart: true,
        onEnd: true,
        onAutoClose: true,
        sendTop3: true,
        sendAiReport: true,
      }
    );
    setConfigError(null);
    setView('configure');
  };

  const handleSaveExam = async (e: React.FormEvent) => {
    e.preventDefault();
    setConfigError(null);

    if (!examName.trim()) {
      setConfigError('Vui lòng nhập Tên kỳ thi.');
      return;
    }
    const startIso = vietnamLocalToUtcIso(startTimeLocal);
    const endIso = vietnamLocalToUtcIso(endTimeLocal);
    if (!startIso || !endIso) {
      setConfigError('Vui lòng chọn đầy đủ thời gian bắt đầu và kết thúc hợp lệ (giờ VN UTC+7).');
      return;
    }
    if (Date.parse(endIso) <= Date.parse(startIso)) {
      setConfigError('Thời gian kết thúc phải lớn hơn thời gian bắt đầu.');
      return;
    }
    const targetSheetId = editingExam?.spreadsheetId || overrideSheetId || formAudit?.linkedSheetId || '';
    if (!targetSheetId) {
      setConfigError('Thiếu Google Sheet quản lý kỳ thi.');
      return;
    }

    const nowIso = new Date().toISOString();
    const status: ExamStatus = editingExam?.status || (Date.now() < Date.parse(startIso) ? 'scheduled' : 'active');
    const newConfig: ExamConfig = {
      examId: examId.trim() || generateExamId(examDate),
      formId: editingExam?.formId || formAudit?.formId || selectedForm?.id || '',
      formTitle: editingExam?.formTitle || formAudit?.title || selectedForm?.title || '',
      formResponderUri: editingExam?.formResponderUri || formAudit?.responderUri || '',
      spreadsheetId: targetSheetId,
      folderId: folderId || editingExam?.folderId,
      examName: examName.trim(),
      description: description.trim(),
      organizer: organizer.trim(),
      adminEmails: parseEmailList(adminEmailsText),
      reportEmails: parseEmailList(reportEmailsText),
      examDate: examDate || startTimeLocal.slice(0, 10),
      startTimeLocal,
      endTimeLocal,
      startTimeIso: startIso,
      endTimeIso: endIso,
      durationMinutes: Math.max(1, Number(durationMinutes) || 60),
      allowLateSubmission,
      lateGraceMinutes: allowLateSubmission ? Math.max(0, Number(lateGraceMinutes) || 0) : 0,
      enforceTimeLimit,
      singleAttempt,
      requireFullName,
      requireEmail,
      requireEmployeeCode,
      autoRecordStart,
      autoRecordSubmit,
      flagOvertime,
      allowExtension,
      passScorePercent: Math.min(100, Math.max(0, Number(passScorePercent) || 0)),
      isQuizForm: editingExam ? editingExam.isQuizForm : Boolean(formAudit?.isQuiz),
      maxScore: editingExam ? editingExam.maxScore : formAudit?.maxScore || 0,
      collectsEmail: editingExam ? editingExam.collectsEmail : Boolean(formAudit?.collectsEmail),
      missingFieldsWarning: editingExam
        ? editingExam.missingFieldsWarning
        : formAudit?.missingFieldsWarning || [],
      hasOldResponsesBaseline: editingExam
        ? editingExam.hasOldResponsesBaseline
        : Boolean(formAudit && formAudit.existingResponsesCount > 0),
      oldResponsesCount: editingExam
        ? editingExam.oldResponsesCount
        : formAudit?.existingResponsesCount || 0,
      baselineResponseIds: editingExam
        ? editingExam.baselineResponseIds
        : formAudit?.existingResponseIds || [],
      baselineCutoffIso: editingExam?.baselineCutoffIso || nowIso,
      notifications,
      status,
      isFormAccepting: editingExam ? editingExam.isFormAccepting : formAudit?.isAcceptingResponses,
      createdAt: editingExam?.createdAt || nowIso,
      updatedAt: nowIso,
      createdByEmail: editingExam?.createdByEmail || userEmail,
    };

    setIsSavingExam(true);
    try {
      await saveExamConfigToSheet(token, newConfig);
      rememberExamSheetId(newConfig.spreadsheetId);
      await appendExamLogToSheet(token, newConfig.spreadsheetId, {
        timestamp: nowIso,
        examId: newConfig.examId,
        action: editingExam ? 'UPDATE_EXAM' : 'CREATE_EXAM',
        description: editingExam
          ? `Đã cập nhật cấu hình kỳ thi "${newConfig.examName}".`
          : `Đã tạo kỳ thi mới "${newConfig.examName}" (${newConfig.oldResponsesCount > 0 ? `tách biệt ${newConfig.oldResponsesCount} phản hồi cũ` : 'chưa có phản hồi cũ'}).`,
        status: 'success',
      });

      // Register with Apps Script 24/7 engine if connected
      if (globalAppsScriptUrl) {
        try {
          await callExamAppsScriptAction({
            token,
            appsScriptUrl: globalAppsScriptUrl,
            action: editingExam ? 'exam_update_config' : 'exam_create',
            payload: {
              spreadsheetId: newConfig.spreadsheetId,
              examConfig: newConfig,
            },
          });
          await callExamAppsScriptAction({
            token,
            appsScriptUrl: globalAppsScriptUrl,
            action: 'exam_ensure_triggers',
            payload: { spreadsheetId: newConfig.spreadsheetId },
          });
        } catch (scriptErr: any) {
          onToast(
            'warning',
            `Đã lưu kỳ thi vào Google Sheets nhưng Apps Script chưa xác nhận trigger 24/7 (${scriptErr?.message || 'kiểm tra bản triển khai v3.0'}).`,
            'Lưu ý Apps Script'
          );
        }
      }

      setExams((prev) => {
        const rest = prev.filter((x) => x.examId !== newConfig.examId);
        return [newConfig, ...rest];
      });
      setActiveExam(newConfig);
      setView('dashboard');
      onToast(
        'success',
        editingExam ? 'Đã cập nhật cấu hình kỳ thi.' : 'Đã tạo kỳ thi trực tuyến thành công!',
        'Hoàn tất lưu cấu hình'
      );
    } catch (err: any) {
      const msg = err?.message || 'Không thể lưu cấu hình kỳ thi vào Google Sheets.';
      setConfigError(msg);
      onToast('error', msg, 'Lỗi lưu kỳ thi');
    } finally {
      setIsSavingExam(false);
    }
  };

  const filteredExams = useMemo(() => {
    const nowMs = Date.now();
    const term = listSearch.trim().toLowerCase();
    return exams.filter((ex) => {
      const eff = computeExamLifecycleStatus(ex, nowMs);
      if (listFilter === 'upcoming' && eff !== 'scheduled' && eff !== 'draft') return false;
      if (listFilter === 'active' && eff !== 'active' && eff !== 'paused') return false;
      if (listFilter === 'ended' && eff !== 'ended') return false;
      if (!term) return true;
      return (
        ex.examName.toLowerCase().includes(term) ||
        ex.examId.toLowerCase().includes(term) ||
        ex.formTitle.toLowerCase().includes(term)
      );
    });
  }, [exams, listFilter, listSearch]);

  const filteredForms = useMemo(() => {
    const term = formSearch.trim().toLowerCase();
    if (!term) return forms;
    return forms.filter(
      (f) => f.title.toLowerCase().includes(term) || f.id.toLowerCase().includes(term)
    );
  }, [forms, formSearch]);

  if (view === 'dashboard' && activeExam) {
    return (
      <ExamLiveDashboard
        exam={activeExam}
        token={token}
        folderId={folderId}
        appsScriptUrl={globalAppsScriptUrl}
        onBack={() => {
          setView('list');
          loadAllExams();
        }}
        onExamUpdated={(updated) => {
          setActiveExam(updated);
          setExams((prev) => prev.map((x) => (x.examId === updated.examId ? updated : x)));
        }}
        onOpenEditConfig={openEditExistingExam}
        onToast={onToast}
      />
    );
  }

  return (
    <div className="space-y-5 text-left">
      {/* Header Banner */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="p-2.5 rounded-xl bg-[#F0FDFA] border border-[#CCFBF1] text-[#0F766E] shrink-0">
            <GraduationCap className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h3 className="font-display font-bold text-lg text-[#172B3A]">
              Chế độ Thi trực tuyến (Online Exam Mode)
            </h3>
            <p className="text-xs text-[#64748B] mt-0.5 leading-relaxed">
              Quản lý lịch thi tự động 24/7, đếm ngược thời gian thực, xếp hạng TOP 3, gửi báo cáo PDF qua Gmail và phân tích Gemini AI trên nền Google Forms &amp; Google Sheets.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          {view !== 'list' && (
            <button
              type="button"
              onClick={() => setView('list')}
              className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#172B3A] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Quay lại danh sách</span>
            </button>
          )}
          {!globalAppsScriptUrl && (
            <button
              type="button"
              onClick={onOpenAppsScriptGuide}
              className="min-h-[40px] px-3.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Settings2 className="h-4 w-4" />
              <span>Cấu hình Apps Script 24/7</span>
            </button>
          )}
          {view === 'list' && (
            <button
              type="button"
              onClick={() => {
                setSelectedForm(null);
                setFormAudit(null);
                setAuditError(null);
                setView('select_form');
              }}
              className="min-h-[40px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
            >
              <Plus className="h-4 w-4" />
              <span>Tạo kỳ thi mới</span>
            </button>
          )}
        </div>
      </div>

      {/* VIEW: Exam List */}
      {view === 'list' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'all' as ListFilter, label: `Tất cả (${exams.length})` },
                { id: 'upcoming' as ListFilter, label: 'Sắp diễn ra' },
                { id: 'active' as ListFilter, label: 'Đang diễn ra' },
                { id: 'ended' as ListFilter, label: 'Đã kết thúc' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setListFilter(t.id)}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold border cursor-pointer ${
                    listFilter === t.id
                      ? 'bg-[#0F766E] text-white border-[#0F766E]'
                      : 'bg-white text-[#475569] border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <div className="relative flex-1 md:w-64">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={listSearch}
                  onChange={(e) => setListSearch(e.target.value)}
                  placeholder="Tìm tên hoặc mã kỳ thi..."
                  className="w-full min-h-[36px] pl-9 pr-3 text-xs border border-slate-200 rounded-xl focus:border-[#0F766E] outline-none"
                />
              </div>
              <button
                type="button"
                onClick={loadAllExams}
                disabled={isLoadingExams}
                className="min-h-[36px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#172B3A] inline-flex items-center gap-1 cursor-pointer"
                title="Làm mới danh sách kỳ thi"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isLoadingExams ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {isLoadingExams ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
              <Loader2 className="h-6 w-6 animate-spin text-[#0F766E] mx-auto" />
              <p className="text-xs text-[#64748B]">Đang tải danh sách kỳ thi từ Google Sheets...</p>
            </div>
          ) : filteredExams.length === 0 ? (
            <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center space-y-3">
              <ClipboardCheck className="h-8 w-8 text-[#0F766E] mx-auto" />
              <h4 className="font-display font-bold text-sm text-[#172B3A]">
                Chưa có kỳ thi trực tuyến nào
              </h4>
              <p className="text-xs text-[#64748B] max-w-md mx-auto">
                Chọn một Google Form có sẵn trong thư mục <strong className="text-[#172B3A]">{folderName}</strong> để kiểm tra cấu trúc Quiz, tạo Google Sheet quản lý và bắt đầu thiết lập lịch thi.
              </p>
              <button
                type="button"
                onClick={() => setView('select_form')}
                className="min-h-[40px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Chọn Google Form &amp; Tạo kỳ thi</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredExams.map((ex) => {
                const eff: ExamStatus = computeExamLifecycleStatus(ex, Date.now());
                const badgeCls =
                  eff === 'active'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : eff === 'paused'
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : eff === 'ended'
                        ? 'bg-red-50 text-red-700 border-red-200'
                        : 'bg-slate-100 text-slate-700 border-slate-200';
                const badgeText =
                  eff === 'active'
                    ? 'Đang diễn ra'
                    : eff === 'paused'
                      ? 'Tạm dừng'
                      : eff === 'ended'
                        ? 'Đã kết thúc'
                        : 'Chưa bắt đầu';

                return (
                  <div
                    key={ex.examId}
                    className="bg-white rounded-2xl border border-slate-200 hover:border-[#0F766E]/50 transition-colors p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className={`px-2.5 py-0.5 rounded-lg border text-[11px] font-semibold ${badgeCls}`}>
                          {badgeText}
                        </span>
                        <span className="font-mono text-[11px] text-[#64748B]">{ex.examId}</span>
                      </div>
                      <h4 className="font-display font-bold text-base text-[#172B3A]">{ex.examName}</h4>
                      <p className="text-xs text-[#64748B] truncate">Form: {ex.formTitle || ex.formId}</p>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#475569] pt-1">
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="h-3.5 w-3.5 text-[#0F766E]" />
                          {formatVietnamDateTime(ex.startTimeIso)}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5 text-[#0F766E]" />
                          {ex.durationMinutes} phút
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveExam(ex);
                          setView('dashboard');
                        }}
                        className="flex-1 min-h-[38px] px-3.5 rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs font-semibold cursor-pointer"
                      >
                        Mở bảng điều khiển thi
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditExistingExam(ex)}
                        className="min-h-[38px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#172B3A] cursor-pointer"
                      >
                        Cấu hình
                      </button>
                      {ex.lastReportUrl && (
                        <span className="px-2 py-1 rounded-lg bg-blue-50 border border-blue-200 text-blue-700 text-[11px] font-semibold">
                          Có báo cáo
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* VIEW: Step 1 — Select & Audit Google Form */}
      {view === 'select_form' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="p-4 border-b border-slate-200 space-y-2.5">
              <h4 className="font-display font-bold text-sm text-[#172B3A]">
                Bước 1 — Chọn Google Form có sẵn ({filteredForms.length})
              </h4>
              <div className="relative">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={formSearch}
                  onChange={(e) => setFormSearch(e.target.value)}
                  placeholder="Tìm kiếm tên biểu mẫu hoặc Form ID..."
                  className="w-full min-h-[38px] pl-9 pr-3 text-xs border border-slate-200 rounded-xl focus:border-[#0F766E] outline-none"
                />
              </div>
            </div>
            <div className="max-h-[480px] overflow-y-auto divide-y divide-slate-100">
              {filteredForms.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#64748B]">
                  Không tìm thấy Google Form nào trong thư mục hiện tại.
                </div>
              ) : (
                filteredForms.map((f) => {
                  const selected = selectedForm?.id === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => handlePickForm(f)}
                      className={`w-full text-left p-4 transition-colors cursor-pointer ${
                        selected ? 'bg-[#F0FDFA] border-l-4 border-[#0F766E]' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-semibold text-xs text-[#172B3A] leading-snug">{f.title}</p>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-semibold shrink-0 border ${
                            f.isAcceptingResponses
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-red-50 text-red-700 border-red-200'
                          }`}
                        >
                          {f.isAcceptingResponses ? 'Đang mở' : 'Đang đóng'}
                        </span>
                      </div>
                      <p className="text-[11px] font-mono text-[#64748B] mt-1 truncate">ID: {f.id}</p>
                      <div className="flex flex-wrap gap-3 text-[11px] text-[#475569] mt-1.5">
                        <span>{f.questionCount ?? '—'} câu hỏi</span>
                        <span>{f.responseCount ?? 0} phản hồi</span>
                        <span>{f.linkedSheetId ? 'Đã liên kết Sheet' : 'Chưa liên kết Sheet'}</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <h4 className="font-display font-bold text-sm text-[#172B3A]">
              Kết quả kiểm tra điều kiện tổ chức thi
            </h4>

            {!selectedForm ? (
              <div className="py-16 text-center text-xs text-[#64748B]">
                Chọn một Google Form ở cột bên trái để hệ thống tự động đọc cấu trúc câu hỏi, chế độ Quiz, điểm tối đa và Google Sheet liên kết.
              </div>
            ) : isAuditingForm ? (
              <div className="py-16 text-center space-y-2">
                <Loader2 className="h-6 w-6 animate-spin text-[#0F766E] mx-auto" />
                <p className="text-xs text-[#64748B]">Đang kiểm tra Google Form &amp; Google Sheets thực tế...</p>
              </div>
            ) : auditError ? (
              <div className="rounded-xl bg-red-50 border border-red-200 p-4 text-xs text-red-700 flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{auditError}</span>
              </div>
            ) : formAudit ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-xl border border-slate-200 p-3">
                    <p className="text-[#64748B]">Chế độ Quiz (tự chấm)</p>
                    <p className={`font-bold mt-0.5 ${formAudit.isQuiz ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {formAudit.isQuiz ? `Đã bật (${formAudit.maxScore} điểm)` : 'Chưa bật Quiz'}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 p-3">
                    <p className="text-[#64748B]">Số câu hỏi / Phản hồi cũ</p>
                    <p className="font-bold text-[#172B3A] mt-0.5">
                      {formAudit.questionsCount} câu • {formAudit.existingResponsesCount} cũ
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 p-3">
                    <p className="text-[#64748B]">Thu thập Email</p>
                    <p className={`font-bold mt-0.5 ${formAudit.collectsEmail || formAudit.detectedFields.hasEmail ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {formAudit.collectsEmail ? 'Đã bật (Google Form)' : formAudit.detectedFields.hasEmail ? 'Có trường nhập Email' : 'Chưa có'}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 p-3">
                    <p className="text-[#64748B]">Google Sheet quản lý</p>
                    <p className={`font-bold mt-0.5 ${overrideSheetId ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {overrideSheetId ? 'Sẵn sàng' : 'Chưa có Sheet'}
                    </p>
                  </div>
                </div>

                {/* Detected fields */}
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs space-y-1.5">
                  <p className="font-semibold text-[#172B3A]">Trường nhận diện thí sinh:</p>
                  <div className="flex flex-wrap gap-2">
                    <span className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${formAudit.detectedFields.hasFullName ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
                      Họ tên: {formAudit.detectedFields.hasFullName ? 'Có' : 'Thiếu'}
                    </span>
                    <span className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${formAudit.detectedFields.hasEmail ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
                      Email: {formAudit.detectedFields.hasEmail ? 'Có' : 'Thiếu'}
                    </span>
                    <span className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${formAudit.detectedFields.hasEmployeeCode ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-200'}`}>
                      Mã NV: {formAudit.detectedFields.hasEmployeeCode ? 'Có' : 'Không bắt buộc'}
                    </span>
                  </div>
                </div>

                {formAudit.warnings.length > 0 && (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-800 space-y-1.5">
                    {formAudit.warnings.map((w, i) => (
                      <p key={i} className="flex items-start gap-2">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                        <span>{w}</span>
                      </p>
                    ))}
                  </div>
                )}

                {!overrideSheetId && (
                  <button
                    type="button"
                    onClick={handleCreateExamSheet}
                    disabled={isCreatingSheet}
                    className="w-full min-h-[42px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    {isCreatingSheet ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}
                    <span>Tạo Google Sheet quản lý kỳ thi (6 tab tự động)</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={openConfigureFromAudit}
                  disabled={!overrideSheetId}
                  className="w-full min-h-[44px] rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] disabled:bg-slate-200 disabled:text-slate-400 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Tiếp tục cấu hình kỳ thi (Bước 2)</span>
                </button>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* VIEW: Step 2 — Configure Exam */}
      {view === 'configure' && (
        <form onSubmit={handleSaveExam} className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-6">
          <div className="flex items-center justify-between border-b border-slate-200 pb-4">
            <div>
              <h4 className="font-display font-bold text-base text-[#172B3A]">
                {editingExam ? `Cập nhật kỳ thi: ${editingExam.examId}` : 'Bước 2 — Thiết lập thông số kỳ thi'}
              </h4>
              <p className="text-xs text-[#64748B] mt-0.5">
                Múi giờ chuẩn: <strong>Asia/Ho_Chi_Minh (UTC+7)</strong>. Dữ liệu cấu hình lưu trực tiếp vào tab <code className="font-mono">EXAM_CONFIG</code>.
              </p>
            </div>
            {editingExam && (
              <button
                type="button"
                onClick={() => {
                  setActiveExam(editingExam);
                  setView('dashboard');
                }}
                className="min-h-[36px] px-3 rounded-xl border border-slate-200 text-xs font-semibold text-[#475569] hover:bg-slate-50 cursor-pointer"
              >
                Quay lại Dashboard
              </button>
            )}
          </div>

          {configError && (
            <div className="rounded-xl bg-red-50 border border-red-200 p-3.5 text-xs text-red-700 flex items-start gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{configError}</span>
            </div>
          )}

          {/* Section 1: Basic Info */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-[#172B3A] mb-1">Tên kỳ thi *</label>
              <input
                type="text"
                required
                value={examName}
                onChange={(e) => setExamName(e.target.value)}
                className="w-full min-h-[40px] px-3.5 text-sm border border-slate-200 rounded-xl focus:border-[#0F766E] outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#172B3A] mb-1">Mã kỳ thi (Exam ID)</label>
              <input
                type="text"
                value={examId}
                disabled={Boolean(editingExam)}
                onChange={(e) => setExamId(e.target.value)}
                className="w-full min-h-[40px] px-3.5 text-sm font-mono border border-slate-200 rounded-xl bg-slate-50 disabled:text-slate-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#172B3A] mb-1">Đơn vị tổ chức</label>
              <input
                type="text"
                value={organizer}
                onChange={(e) => setOrganizer(e.target.value)}
                className="w-full min-h-[40px] px-3.5 text-sm border border-slate-200 rounded-xl focus:border-[#0F766E] outline-none"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-[#172B3A] mb-1">Mô tả kỳ thi</label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full p-3 text-xs border border-slate-200 rounded-xl focus:border-[#0F766E] outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#172B3A] mb-1">Email quản trị viên (cách nhau bằng dấu phẩy)</label>
              <input
                type="text"
                value={adminEmailsText}
                onChange={(e) => setAdminEmailsText(e.target.value)}
                placeholder="admin1@benhvien.vn, admin2@benhvien.vn"
                className="w-full min-h-[40px] px-3.5 text-xs border border-slate-200 rounded-xl focus:border-[#0F766E] outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#172B3A] mb-1">Email nhận báo cáo &amp; TOP 3 (cách nhau bằng dấu phẩy)</label>
              <input
                type="text"
                value={reportEmailsText}
                onChange={(e) => setReportEmailsText(e.target.value)}
                placeholder="truongkhoa@benhvien.vn, qlcl@benhvien.vn"
                className="w-full min-h-[40px] px-3.5 text-xs border border-slate-200 rounded-xl focus:border-[#0F766E] outline-none"
              />
            </div>
          </div>

          {/* Section 2: Schedule */}
          <div className="border-t border-slate-200 pt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#172B3A] mb-1">Ngày thi</label>
              <input
                type="date"
                value={examDate}
                onChange={(e) => setExamDate(e.target.value)}
                className="w-full min-h-[40px] px-3 text-xs border border-slate-200 rounded-xl focus:border-[#0F766E] outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#172B3A] mb-1">Giờ bắt đầu (UTC+7) *</label>
              <input
                type="datetime-local"
                required
                value={startTimeLocal}
                onChange={(e) => setStartTimeLocal(e.target.value)}
                className="w-full min-h-[40px] px-3 text-xs border border-slate-200 rounded-xl focus:border-[#0F766E] outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#172B3A] mb-1">Giờ kết thúc (UTC+7) *</label>
              <input
                type="datetime-local"
                required
                value={endTimeLocal}
                onChange={(e) => setEndTimeLocal(e.target.value)}
                className="w-full min-h-[40px] px-3 text-xs border border-slate-200 rounded-xl focus:border-[#0F766E] outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#172B3A] mb-1">Thời lượng làm bài (phút)</label>
              <input
                type="number"
                min={1}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full min-h-[40px] px-3 text-xs border border-slate-200 rounded-xl focus:border-[#0F766E] outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#172B3A] mb-1">Ngưỡng điểm Đạt (%)</label>
              <input
                type="number"
                min={0}
                max={100}
                value={passScorePercent}
                onChange={(e) => setPassScorePercent(Number(e.target.value))}
                className="w-full min-h-[40px] px-3 text-xs border border-slate-200 rounded-xl focus:border-[#0F766E] outline-none"
              />
            </div>
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-xs text-[#172B3A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowLateSubmission}
                  onChange={(e) => setAllowLateSubmission(e.target.checked)}
                />
                <span>Cho phép nộp muộn (ân hạn)</span>
              </label>
            </div>
            {allowLateSubmission && (
              <div>
                <label className="block text-xs font-semibold text-[#172B3A] mb-1">Số phút ân hạn</label>
                <input
                  type="number"
                  min={0}
                  value={lateGraceMinutes}
                  onChange={(e) => setLateGraceMinutes(Number(e.target.value))}
                  className="w-full min-h-[40px] px-3 text-xs border border-slate-200 rounded-xl focus:border-[#0F766E] outline-none"
                />
              </div>
            )}
          </div>

          {/* Section 3: Rules & Notifications */}
          <div className="border-t border-slate-200 pt-5 grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
            <div className="space-y-2.5">
              <h5 className="font-bold text-[#172B3A]">Quy tắc thi</h5>
              {[
                { label: 'Giới hạn thời gian làm bài cá nhân', checked: enforceTimeLimit, set: setEnforceTimeLimit },
                { label: 'Chỉ cho phép làm 1 lần (cảnh báo trùng email)', checked: singleAttempt, set: setSingleAttempt },
                { label: 'Yêu cầu Họ và tên', checked: requireFullName, set: setRequireFullName },
                { label: 'Yêu cầu Email', checked: requireEmail, set: setRequireEmail },
                { label: 'Yêu cầu Mã nhân viên / Mã thí sinh', checked: requireEmployeeCode, set: setRequireEmployeeCode },
                { label: 'Ghi nhận thời điểm bắt đầu qua link phòng thi', checked: autoRecordStart, set: setAutoRecordStart },
                { label: 'Tự động ghi nhận thời điểm nộp bài', checked: autoRecordSubmit, set: setAutoRecordSubmit },
                { label: 'Đánh dấu bài nộp quá giờ', checked: flagOvertime, set: setFlagOvertime },
                { label: 'Cho phép gia hạn cá nhân vượt giờ đóng chung', checked: allowExtension, set: setAllowExtension },
              ].map((item) => (
                <label key={item.label} className="flex items-center gap-2 text-[#475569] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={item.checked}
                    onChange={(e) => item.set(e.target.checked)}
                    className="rounded text-[#0F766E]"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>

            <div className="space-y-2.5">
              <h5 className="font-bold text-[#172B3A]">Thông báo Gmail tự động (qua Apps Script)</h5>
              {[
                { key: 'onSubmission', label: 'Gửi email thông báo khi có thí sinh nộp bài' },
                { key: 'onStart', label: 'Gửi thông báo khi bắt đầu kỳ thi' },
                { key: 'onEnd', label: 'Gửi thông báo khi kết thúc kỳ thi' },
                { key: 'onAutoClose', label: 'Gửi thông báo khi tự động đóng Google Form' },
                { key: 'sendTop3', label: 'Gửi bảng xếp hạng TOP 3' },
                { key: 'sendAiReport', label: 'Đính kèm báo cáo PDF tổng kết khi kết thúc' },
              ].map((item) => (
                <label key={item.key} className="flex items-center gap-2 text-[#475569] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notifications[item.key as keyof ExamNotificationSettings]}
                    onChange={(e) =>
                      setNotifications((prev) => ({
                        ...prev,
                        [item.key]: e.target.checked,
                      }))
                    }
                    className="rounded text-[#0F766E]"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setView('list')}
              className="min-h-[42px] px-4 rounded-xl border border-slate-200 text-xs font-semibold text-[#475569] hover:bg-slate-50 cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isSavingExam}
              className="min-h-[42px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {isSavingExam && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{editingExam ? 'Lưu thay đổi' : 'Tạo kỳ thi & Mở bảng điều khiển'}</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
