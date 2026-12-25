/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useMemo, lazy, Suspense } from 'react';
import { MotionConfig } from 'motion/react';
import {
  initAuth, googleSignIn, logout, clearAccessToken
} from './lib/firebase';
import {
  getDriveFolders, getFolderContents, getFormDetails, getFormResponses, getFormResponsesAll,
  getLinkedSheetData, deleteSheetRow, deleteSheetRows, deleteAllSheetResponses, loadFolderSettings, saveFolderSettings,
  toggleFormAcceptingStatus
} from './lib/googleApi';
import {
  GoogleFormInfo, FormConfigSettings, DriveFolder, SystemNotification
} from './types';
import FormCard from './components/FormCard';
import FolderTree from './components/FolderTree';
import { ErrorBoundary } from './components/ErrorBoundary';
import { CompatibilityBanner } from './components/CompatibilityBanner';
import { detectBrowserEnvironment } from './lib/browserCompat';
import { copyTextSafely } from './lib/clipboard';
import { ToastContainer, ToastItem, MedEmptyState, MedBadge } from './components/ui';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';

const Dashboard = lazy(() => import('./components/Dashboard'));
const FormSettingsModal = lazy(() => import('./components/FormSettingsModal'));
const ResponsesList = lazy(() => import('./components/ResponsesList'));
const AppsScriptGuide = lazy(() => import('./components/AppsScriptGuide'));
const WordToFormCreator = lazy(() => import('./components/WordToFormCreator'));
const ExamModule = lazy(() => import('./components/exam/ExamModule').then((m) => ({ default: m.ExamModule })));
const ExamParticipantPortal = lazy(() => import('./components/exam/ExamParticipantPortal').then((m) => ({ default: m.ExamParticipantPortal })));
const BatchAutomationModule = lazy(() => import('./components/batch/BatchAutomationModule').then((m) => ({ default: m.BatchAutomationModule })));

import {
  FolderSync, ShieldCheck, LogOut, Grid, LayoutDashboard,
  Code2, Sparkles, RefreshCw, AlertCircle, Loader2,
  Activity, Search, X, FileText, Menu, Folder, ChevronRight,
  PanelLeftClose, PanelLeftOpen, CheckCircle2, Lock, Copy,
  GraduationCap, Workflow
} from 'lucide-react';

const parseScheduleDate = (localStr?: string, isoStr?: string): Date | null => {
  if (isoStr) {
    const dIso = new Date(isoStr);
    if (!isNaN(dIso.getTime())) return dIso;
  }
  if (!localStr) return null;
  const trimmed = localStr.trim();
  if (/(Z|[+-]\d{2}:\d{2})$/i.test(trimmed)) {
    const d = new Date(trimmed);
    return isNaN(d.getTime()) ? null : d;
  }
  const normalized = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)
    ? `${trimmed}:00+07:00`
    : `${trimmed}+07:00`;
  const parsed = new Date(normalized);
  return isNaN(parsed.getTime()) ? null : parsed;
};

const formatVietnamTimeLabel = (date: Date | null): string => {
  if (!date) return '';
  return date.toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
};

const shouldFilterByProcedure = (sheetTitle: string, formTitle: string): boolean => {
  if (!sheetTitle || !formTitle) return false;
  
  const normalizeStr = (str: string) => {
    return str
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '');
  };
  
  const normSheet = normalizeStr(sheetTitle);
  const normForm = normalizeStr(formTitle);
  
  // If the sheet tab title is specifically named after this form, this is a dedicated tab. Do NOT filter.
  if (normSheet.includes(normForm) || normForm.includes(normSheet)) {
    return false;
  }
  
  // Commonly used generic tab names where filtering is needed if they contain multiple forms' data:
  const genericTabs = [
    'formresponses', 'formresponses1', 'phanhoibieumau', 'phanhoibieumau1',
    'sheet1', 'sheet', 'trangtinh1', 'trangtinh', 'responses', 'tonghop'
  ];
  const isGeneric = genericTabs.some(gt => normSheet.includes(gt) || gt.includes(normSheet));
  
  // If the sheet title is not generic (e.g., custom tab "Quy trình..."), assume it's a dedicated tab and do not filter
  if (!isGeneric) {
    return false;
  }
  
  return true;
};

const isProcedureColumn = (header: string): boolean => {
  const h = header.toLowerCase().trim();
  if (h.length > 25) return false;
  if (/^\d+[\s\.)]/.test(h)) return false; // Starts with a number like "1. ", "2)", etc.
  if (h.includes('?') || h.includes(':')) return false;
  
  // Commonly used keywords for column containing procedure/form titles
  const validKeywords = [
    'tên quy trình', 'quy trình', 'chọn quy trình', 'quy trình kỹ thuật',
    'tên biểu mẫu', 'biểu mẫu', 'procedure name', 'procedure', 'form name', 'bài đánh giá'
  ];
  
  // Must match one of these keywords exactly or contain them closely
  const isMatch = validKeywords.some(keyword => {
    if (h === keyword) return true;
    if (h.includes(keyword)) {
      // Avoid matching questions like "chuẩn bị quy trình" or "các bước quy trình"
      const badKeywords = ['chuẩn bị', 'bước', 'đủ', 'thực hiện', 'nhận xét', 'góp ý', 'đóng góp', 'ý kiến', 'nội dung', 'kết quả'];
      return !badKeywords.some(bad => h.includes(bad));
    }
    return false;
  });
  
  return isMatch;
};

const ModuleLoadingFallback: React.FC<{ label: string }> = ({ label }) => (
  <div className="py-16 flex flex-col items-center justify-center bg-white rounded-2xl border border-slate-200 shadow-[var(--shadow-card)] text-center px-4">
    <Loader2 className="h-8 w-8 text-[#0F766E] animate-spin" />
    <p className="font-sans text-sm font-semibold text-[#172B3A] mt-3">{label}</p>
  </div>
);

export default function App() {
  const compatReport = useMemo(() => detectBrowserEnvironment(), []);
  const [user, setUser] = useState<any>(null);
  const [token, setToken] = useState<string | null>(null);
  const [needsAuth, setNeedsAuth] = useState(false);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [authErrorMessage, setAuthErrorMessage] = useState<string | null>(null);

  // Drive and Core Data
  const [folders, setFolders] = useState<DriveFolder[]>([]);
  const [selectedFolderId, setSelectedFolderId] = useState<string>('');
  const [selectedFolderName, setSelectedFolderName] = useState<string>('');
  const [isConnectingFolder, setIsConnectingFolder] = useState(false);
  const [isFolderLoaded, setIsFolderLoaded] = useState(false);
  const [showSidebarFolderTree, setShowSidebarFolderTree] = useState(false);
  const [pendingFolderId, setPendingFolderId] = useState<string>('');
  const [pendingFolderName, setPendingFolderName] = useState<string>('');

  // Forms in selected folder
  const [forms, setForms] = useState<GoogleFormInfo[]>([]);
  const [configFileId, setConfigFileId] = useState<string | null>(null);
  const [folderSettings, setFolderSettings] = useState<Record<string, FormConfigSettings>>({});
  const [globalAppsScriptUrl, setGlobalAppsScriptUrl] = useState<string>('');
  const [isSavingGlobalAppsScript, setIsSavingGlobalAppsScript] = useState<boolean>(false);

  // Sync global url state when folder settings finish loading
  useEffect(() => {
    if (folderSettings && folderSettings['_global_']) {
      setGlobalAppsScriptUrl(folderSettings['_global_'].appsScriptUrl || '');
    } else {
      setGlobalAppsScriptUrl('');
    }
  }, [folderSettings]);

  // Synchronize Google Form status periodically based on schedules & quotas
  useEffect(() => {
    if (!token || !selectedFolderId || forms.length === 0) return;

    let isChecking = false;

    const runScheduleCheck = async () => {
      if (isChecking) return;
      isChecking = true;
      try {
        const now = new Date();
        const formsToUpdate: { formId: string; nextStatus: boolean; originalTitle: string; message: string }[] = [];

        for (const form of forms) {
          const settings = form.settings;
          if (!settings) continue;
          if (!settings.enableTimeLimit && !settings.enableMaxResponses) continue;

          let calculatedStatus = form.isAcceptingResponses;
          let msg = '';

          if (settings.enableTimeLimit) {
            const start = parseScheduleDate(settings.startTime, settings.startTimeIso);
            const end = parseScheduleDate(settings.endTime, settings.endTimeIso);

            const notStarted = start ? now < start : false;
            const expired = end ? now > end : false;
            calculatedStatus = !(notStarted || expired);

            if (calculatedStatus !== form.isAcceptingResponses) {
              msg = calculatedStatus
                ? `Hệ thống tự động MỞ cổng nhận phản hồi của Form theo lịch hẹn giờ bắt đầu (${formatVietnamTimeLabel(start)} Giờ VN).`
                : (notStarted
                  ? `Hệ thống tự động ĐÓNG cổng phản hồi của Form vì chưa đến thời gian nhận (${formatVietnamTimeLabel(start)} Giờ VN).`
                  : `Hệ thống tự động ĐÓNG cổng phản hồi của Form vì đã ngoài thời hạn kết thúc nhận tin (${formatVietnamTimeLabel(end)} Giờ VN).`);
            }
          }

          // Tự động đóng cổng nhận phản hồi khi vượt hạn định tối đa và cấu hình đang bật
          if (settings.enableMaxResponses && form.responsesCount >= settings.maxResponses) {
            if (calculatedStatus || form.isAcceptingResponses) {
              calculatedStatus = false;
              msg = `Hệ thống tự động ĐÓNG cổng phản hồi của Form vì số lượng phản hồi hiện tại (${form.responsesCount}) đã đạt hoặc vượt mức tối đa cấu hình (${settings.maxResponses}).`;
            }
          }

          if (calculatedStatus !== form.isAcceptingResponses) {
            formsToUpdate.push({
              formId: form.id,
              nextStatus: calculatedStatus,
              originalTitle: form.title,
              message: msg
            });
          }
        }

        if (formsToUpdate.length === 0) return;

        // Plan update for all mismatched forms
        const updatedFolderSettings = { ...folderSettings };

        // Update local forms list inside state with settings updated
        setForms(prev => prev.map(f => {
          const match = formsToUpdate.find(up => up.formId === f.id);
          if (match) {
            const originalSettings = f.settings || {
              formId: f.id,
              enableTimeLimit: true,
              startTime: '',
              endTime: '',
              enableMaxResponses: false,
              maxResponses: 100,
              enableEmailWhitelist: false,
              emailWhitelist: '',
            };
            const updatedFormSetting = {
              ...originalSettings,
              isAcceptingResponses: match.nextStatus,
            };
            updatedFolderSettings[f.id] = updatedFormSetting;
            return {
              ...f,
              isAcceptingResponses: match.nextStatus,
              settings: updatedFormSetting
            };
          }
          return f;
        }));

        // Update folder settings local state to keep in-sync
        setFolderSettings(updatedFolderSettings);

        // Keep settings dialog modal completely in-sync
        setActiveFormForSettings(prev => {
          if (prev) {
            const match = formsToUpdate.find(up => up.formId === prev.id);
            if (match) {
              const originalSettings = prev.settings || {
                formId: prev.id,
                enableTimeLimit: true,
                startTime: '',
                endTime: '',
                enableMaxResponses: false,
                maxResponses: 100,
                enableEmailWhitelist: false,
                emailWhitelist: '',
              };
              return {
                ...prev,
                isAcceptingResponses: match.nextStatus,
                settings: {
                  ...originalSettings,
                  isAcceptingResponses: match.nextStatus,
                }
              };
            }
          }
          return prev;
        });

        // Save progress to Google Drive JSON once
        try {
          const savedFileId = await saveFolderSettings(token, selectedFolderId, updatedFolderSettings, configFileId);
          if (savedFileId) setConfigFileId(savedFileId);
        } catch (err) {
          console.error('Lỗi khi tự động lưu thiết lập tiến trình thời gian:', err);
        }

        for (const update of formsToUpdate) {
          const newNotif: SystemNotification = {
            id: Math.random().toString(),
            formName: update.originalTitle,
            type: update.nextStatus ? 'success' : 'warning',
            message: update.message,
            timestamp: new Date().toISOString(),
            read: false
          };
          setNotifications(prev => [newNotif, ...prev]);

          // Sync directly via Google Forms API v1 setPublishSettings
          await toggleFormAcceptingStatus(token, update.formId, update.nextStatus);

          // Also sync via Apps Script (supports legacy forms as well)
          const appsScriptUrl = updatedFolderSettings['_global_']?.appsScriptUrl || updatedFolderSettings[update.formId]?.appsScriptUrl;
          if (appsScriptUrl) {
            try {
              await fetch('/api/apps-script-proxy', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  url: appsScriptUrl,
                  payload: {
                    action: 'toggle_accepting',
                    formId: update.formId,
                    isAccepting: update.nextStatus,
                  }
                }),
              });
            } catch (scriptErr) {
              console.error(`Lỗi hệ thống khi cập nhật Apps Script tự động cho form ${update.formId}:`, scriptErr);
            }
          }
        }
      } finally {
        isChecking = false;
      }
    };

    const handleResumeCheck = () => {
      if (document.visibilityState === 'hidden') return;
      runScheduleCheck();
    };

    const interval = setInterval(runScheduleCheck, 8500);
    window.addEventListener('focus', handleResumeCheck);
    document.addEventListener('visibilitychange', handleResumeCheck);

    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', handleResumeCheck);
      document.removeEventListener('visibilitychange', handleResumeCheck);
    };
  }, [token, selectedFolderId, forms, folderSettings, configFileId]);

  // Navigation & View controllers
  const [activeTab, setActiveTab] = useState<'dashboard' | 'forms' | 'exam' | 'batch' | 'guide' | 'docx'>('forms');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [activeFormForResponses, setActiveFormForResponses] = useState<GoogleFormInfo | null>(null);
  const [formResponsesHeaders, setFormResponsesHeaders] = useState<string[]>([]);
  const [formResponsesRows, setFormResponsesRows] = useState<string[][]>([]);
  const [formResponsesList, setFormResponsesList] = useState<any[]>([]);
  const [isFetchingResponses, setIsFetchingResponses] = useState(false);

  // Search Filter State
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [showOnlyAcceptingResponses, setShowOnlyAcceptingResponses] = useState<boolean>(false);

  // Modals & Temp States
  const [activeFormForSettings, setActiveFormForSettings] = useState<GoogleFormInfo | null>(null);
  const [isDeletingResponse, setIsDeletingResponse] = useState(false);
  const [isDeletingAll, setIsDeletingAll] = useState(false);
  const [notifications, setNotifications] = useState<SystemNotification[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  const showToast = useCallback(
    (type: ToastItem['type'], message: string, title?: string) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts(prev => [...prev.slice(-3), { id, type, title, message }]);
      const duration = type === 'error' || type === 'warning' ? 6000 : 4200;
      window.setTimeout(() => {
        setToasts(prev => prev.filter(t => t.id !== id));
      }, duration);
    },
    []
  );

  // Close mobile drawer on Escape key
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [mobileMenuOpen]);

  // 1. Listen to Firebase login states
  useEffect(() => {
    const unsub = initAuth(
      async (u, t) => {
        setUser(u);
        setToken(t);
        setNeedsAuth(false);
        setIsLoadingAuth(false);
        setAuthErrorMessage(null);
        // Load user's folders once login returns
        try {
          const folderList = await getDriveFolders(t);
          setFolders(folderList);
        } catch (err: any) {
          const errMsg = err?.message || 'Không thể liên kết dữ liệu từ Google Drive.';
          if (errMsg.includes('TOKEN_EXPIRED')) {
            console.warn('Phiên xác thực Google đã hết hạn, yêu cầu đăng nhập lại.');
          } else {
            console.error('Lỗi định cấu danh sách thư mục Drive:', err);
          }
          setAuthErrorMessage(errMsg);
          
          // Reset session safely so user sees the login guide and can re-authenticate
          clearAccessToken();
          setUser(null);
          setToken(null);
          setNeedsAuth(true);
        }
      },
      () => {
        setUser(null);
        setToken(null);
        setNeedsAuth(true);
        setIsLoadingAuth(false);
      }
    );
    return () => unsub();
  }, []);


  const handleLogin = async () => {
    setIsLoadingAuth(true);
    setAuthErrorMessage(null);
    try {
      const res = await googleSignIn();
      if (res) {
        const folderList = await getDriveFolders(res.accessToken);
        setUser(res.user);
        setToken(res.accessToken);
        setFolders(folderList);
        setNeedsAuth(false);
      }
    } catch (e: any) {
      const errMsg = e?.message || 'Có lỗi xảy ra trong quá trình đăng nhập và nạp dữ liệu từ Google.';
      if (errMsg.includes('TOKEN_EXPIRED') || e?.code === 'auth/popup-closed-by-user') {
        console.warn('Đăng nhập chưa hoàn tất hoặc token hết hạn:', e?.code || errMsg);
      } else {
        console.error('Đăng nhập thất bại:', e);
      }
      clearAccessToken();
      setUser(null);
      setToken(null);
      setNeedsAuth(true);
      setAuthErrorMessage(errMsg);
    } finally {
      setIsLoadingAuth(false);
    }
  };

  const handleRefreshGoogleToken = async (): Promise<string | null> => {
    const res = await googleSignIn();
    if (!res) return null;
    setUser(res.user);
    setToken(res.accessToken);
    setNeedsAuth(false);
    setAuthErrorMessage(null);
    return res.accessToken;
  };

  const handleLogout = async () => {
    await logout();
    setIsFolderLoaded(false);
    setShowSidebarFolderTree(false);
    setPendingFolderId('');
    setPendingFolderName('');
    setForms([]);
    setNotifications([]);
  };

  const handleToggleSidebarFolderTree = () => {
    setShowSidebarFolderTree((prev) => {
      const next = !prev;
      if (next) {
        setSidebarCollapsed(false);
        setPendingFolderId(selectedFolderId);
        setPendingFolderName(selectedFolderName);
      }
      return next;
    });
  };

  const handleCancelFolderSwitch = () => {
    setShowSidebarFolderTree(false);
    setPendingFolderId(selectedFolderId);
    setPendingFolderName(selectedFolderName);
  };

  // 2. Fetch all Google Forms and settings in the connected Drive Folder
  const handleConnectFolder = async (targetFolderId?: string, targetFolderName?: string) => {
    const folderIdToLoad = targetFolderId || selectedFolderId;
    if (!folderIdToLoad || !token) return;

    const isSwitchingFolder = isFolderLoaded && folderIdToLoad !== selectedFolderId;
    const selectedObj = folders.find(f => f.id === folderIdToLoad);
    const folderNameToLoad =
      targetFolderName ||
      (selectedObj ? selectedObj.name : '') ||
      (folderIdToLoad === selectedFolderId ? selectedFolderName : '') ||
      'Thư mục đã chọn';

    setIsConnectingFolder(true);

    try {
      // Step A: Load stored settings from JSON config file inside the target folder
      const { settings, fileId } = await loadFolderSettings(token, folderIdToLoad);

      // Step B: Scan target folder AND all nested subfolders for forms and spreadsheets
      const { forms: scannedForms, sheets: scannedSheets } = await getFolderContents(token, folderIdToLoad, {
        includeSubfolders: true,
        knownFolders: folders,
      });

      // Step C: Detailed info loop for each form (batched for fast loading across subfolders)
      const fullyLoadedForms: GoogleFormInfo[] = [];
      let hasPendingSettingsSync = false;
      const FORM_BATCH_SIZE = 5;

      for (let i = 0; i < scannedForms.length; i += FORM_BATCH_SIZE) {
        const batch = scannedForms.slice(i, i + FORM_BATCH_SIZE);
        const batchResults = await Promise.all(
          batch.map(async (form): Promise<GoogleFormInfo | null> => {
            try {
              const detail = await getFormDetails(token, form.id);

              // Match settings
              const formSetting = settings[form.id] || {
                formId: form.id,
                enableTimeLimit: false,
                startTime: '',
                endTime: '',
                enableMaxResponses: false,
                maxResponses: 100,
                enableEmailWhitelist: false,
                emailWhitelist: '',
              };

              // Link Spreadsheet: Prioritize native Google Form linkedSheetId first.
              // Fallback to strict name-match, preferring a sheet in the same subfolder first.
              let matchedSheetId: string | null = detail.linkedSheetId || null;

              if (!matchedSheetId) {
                const titleLower = detail.title.trim().toLowerCase();
                const isSafeNameMatch = (sheetName: string) => {
                  const sLower = sheetName.trim().toLowerCase();
                  return (
                    titleLower.length >= 3 &&
                    sLower.length >= 3 &&
                    (sLower.includes(titleLower) || titleLower.includes(sLower))
                  );
                };
                const matchingSheet =
                  scannedSheets.find((s) => s.folderId === form.folderId && isSafeNameMatch(s.name)) ||
                  scannedSheets.find((s) => isSafeNameMatch(s.name));
                if (matchingSheet) {
                  matchedSheetId = matchingSheet.id;
                }
              }

          let responseCount = 0;
          let formHeaders: string[] = [];
          let formRows: string[][] = [];
          if (matchedSheetId) {
            try {
              const sheetTitleToMatch = detail.title || form.name;
              const sheetData = await getLinkedSheetData(token, matchedSheetId, sheetTitleToMatch);
              
              let currentRows = sheetData.rows;
              formHeaders = sheetData.headers;
              
              // Filter logic for multi-procedure single-sheet structures:
              const lowercaseHeaders = sheetData.headers.map(h => h.toLowerCase());
              const procIndex = lowercaseHeaders.findIndex((h, idx) => 
                isProcedureColumn(sheetData.headers[idx])
              );
              
              const isGenericOrShared = shouldFilterByProcedure(sheetData.sheetTitle, sheetTitleToMatch);
              
              if (procIndex !== -1 && sheetTitleToMatch && isGenericOrShared) {
                const normalizeStr = (str: string) => {
                  if (!str) return '';
                  return str
                    .toLowerCase()
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '')
                    .replace(/[^a-z0-9]/g, '');
                };
                const normTitle = normalizeStr(sheetTitleToMatch);
                currentRows = currentRows.filter(row => {
                  const val = row[procIndex];
                  if (!val) return false;
                  const normVal = normalizeStr(val);
                  return normVal === normTitle || normVal.includes(normTitle) || normTitle.includes(normVal);
                });
              }
              
              responseCount = currentRows.length;
              formRows = currentRows;
            } catch (e) {
              console.warn(`Lỗi khi đếm dòng từ Sheet của Form ${form.id}, kích hoạt phản hồi trực tiếp Forms API:`, e);
              try {
                const directResponses = await getFormResponses(token, form.id);
                responseCount = directResponses.length;
                if (directResponses.length > 0) {
                  formHeaders = ['Dấu thời gian', 'Email'].concat(detail.questions.map(q => q.title));
                  formRows = directResponses.map(resp => {
                    const row = [resp.timestamp || '', resp.email || 'Ẩn danh'];
                    detail.questions.forEach(q => {
                      row.push(resp.answers[q.id] || '');
                    });
                    return row;
                  });
                }
              } catch (formsErr) {
                console.warn(`Không thể lấy phản hồi trực tiếp từ Forms API sau lỗi Sheets:`, formsErr);
              }
            }
          } else {
            // Direct query using Google Forms Responses API (since there is no matching spreadsheet)
            try {
              const directResponses = await getFormResponses(token, form.id);
              responseCount = directResponses.length;
              if (directResponses.length > 0) {
                formHeaders = ['Dấu thời gian', 'Email'].concat(detail.questions.map(q => q.title));
                formRows = directResponses.map(resp => {
                  const row = [resp.timestamp || '', resp.email || 'Ẩn danh'];
                  detail.questions.forEach(q => {
                    row.push(resp.answers[q.id] || '');
                  });
                  return row;
                });
              }
            } catch (e) {
              console.warn(`Lỗi khi lấy phản hồi trực tiếp từ Forms API cho ${form.id}:`, e);
            }
          }

          let isAccepting = formSetting.isAcceptingResponses !== undefined
            ? formSetting.isAcceptingResponses
            : detail.isAcceptingResponses;

          if (formSetting.enableTimeLimit) {
            const now = new Date();
            const start = parseScheduleDate(formSetting.startTime, formSetting.startTimeIso);
            const end = parseScheduleDate(formSetting.endTime, formSetting.endTimeIso);

            const notStarted = start ? now < start : false;
            const expired = end ? now > end : false;

            if (notStarted || expired) {
              isAccepting = false;
            } else {
              isAccepting = true;
            }
          }

          // Kiểm tra giới hạn số lượng phản hồi tối đa khi nạp
          if (formSetting.enableMaxResponses && responseCount >= formSetting.maxResponses) {
            isAccepting = false;
          }

          const needsLiveSync =
            (formSetting.enableTimeLimit || formSetting.enableMaxResponses) &&
            (isAccepting !== detail.isAcceptingResponses || isAccepting !== formSetting.isAcceptingResponses);

          if (needsLiveSync) {
            hasPendingSettingsSync = true;
            formSetting.isAcceptingResponses = isAccepting;
            settings[form.id] = formSetting;
            toggleFormAcceptingStatus(token, form.id, isAccepting).catch(() => {});
            const appsScriptUrl = settings['_global_']?.appsScriptUrl || formSetting.appsScriptUrl;
            if (appsScriptUrl) {
              fetch('/api/apps-script-proxy', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  url: appsScriptUrl,
                  payload: {
                    action: 'toggle_accepting',
                    formId: form.id,
                    isAccepting,
                    ensureTrigger: Boolean(formSetting.enableTimeLimit),
                  },
                }),
              }).catch(() => {});
            }
          }

              return {
                ...detail,
                isAcceptingResponses: isAccepting,
                linkedSheetId: matchedSheetId,
                folderPath: form.folderPath || '',
                responsesCount: responseCount,
                settings: formSetting,
                headers: formHeaders,
                rawRows: formRows,
              };
            } catch (err) {
              console.error(`Không thể nạp chi tiết cho Form ${form.id}:`, err);
              return null;
            }
          })
        );

        batchResults.forEach((item) => {
          if (item) fullyLoadedForms.push(item);
        });
      }

      if (hasPendingSettingsSync) {
        saveFolderSettings(token, folderIdToLoad, settings, fileId)
          .then((savedId) => {
            if (savedId) setConfigFileId(savedId);
            setFolderSettings({ ...settings });
          })
          .catch(() => {});
      }

      // Commit the newly loaded folder atomically so the previous right-side view stays intact until confirmed & loaded
      setSelectedFolderId(folderIdToLoad);
      setSelectedFolderName(folderNameToLoad);
      setConfigFileId(fileId);
      setFolderSettings(settings);
      setForms(fullyLoadedForms);
      setNotifications([]);
      setIsFolderLoaded(true);
      setActiveTab('forms');

      if (isSwitchingFolder) {
        setActiveFormForResponses(null);
        setActiveFormForSettings(null);
        setSearchTerm('');
        setShowOnlyAcceptingResponses(false);
        setShowSidebarFolderTree(false);
        setPendingFolderId(folderIdToLoad);
        setPendingFolderName(folderNameToLoad);
        setMobileMenuOpen(false);
        showToast(
          'success',
          `Đã nạp ${fullyLoadedForms.length} biểu mẫu từ thư mục "${folderNameToLoad}".`,
          'Đã chuyển thư mục'
        );
      }
    } catch (err: any) {
      const errMsg = err?.message || '';
      if (errMsg.includes('TOKEN_EXPIRED') || errMsg.includes('401')) {
        console.warn('Phiên Google OAuth hết hạn khi kết nối thư mục.');
        clearAccessToken();
        setUser(null);
        setToken(null);
        setNeedsAuth(true);
        setAuthErrorMessage('TOKEN_EXPIRED: Phiên xác thực Google của bạn đã hết hạn. Vui lòng đăng nhập lại.');
      } else {
        console.error('Lỗi khi liên kết thư mục:', err);
        showToast('error', 'Không thể kết nối thư mục này. Vui lòng xác nhận quyền và thử lại.', 'Lỗi liên kết Google Drive');
      }
    } finally {
      setIsConnectingFolder(false);
    }
  };

  // 3. Save modified settings for a specific form
  const handleSaveFormSettings = async (newSettings: FormConfigSettings) => {
    if (!token || !selectedFolderId) return;

    const originalForm = forms.find(f => f.id === newSettings.formId);
    const currentAccepting = originalForm ? originalForm.isAcceptingResponses : true;

    // Check time limit alignment if enabled
    let determinedStatus = newSettings.isAcceptingResponses !== undefined 
      ? newSettings.isAcceptingResponses 
      : currentAccepting;
      
    let autoTimeLimitApplied = false;
    let autoTimeLimitMsg = '';

    if (newSettings.enableTimeLimit) {
      const now = new Date();
      const start = parseScheduleDate(newSettings.startTime, newSettings.startTimeIso);
      const end = parseScheduleDate(newSettings.endTime, newSettings.endTimeIso);
      
      const notStarted = start ? now < start : false;
      const expired = end ? now > end : false;

      if (notStarted || expired) {
        determinedStatus = false;
        autoTimeLimitApplied = true;
        autoTimeLimitMsg = notStarted 
          ? 'Hệ thống tự động ĐÓNG cổng phản hồi của Form vì chưa đến thời gian mở nhận cấu hình.' 
          : 'Hệ thống tự động ĐÓNG cổng phản hồi của Form vì đã ngoài thời hạn kết thúc nhận tin.';
      } else {
        determinedStatus = true;
        autoTimeLimitApplied = true;
        autoTimeLimitMsg = 'Hệ thống tự động MỞ cổng nhận câu hỏi của Form vì thời gian hiện tại nằm trong khoảng hợp lệ.';
      }
    }

    // Kiểm tra giới hạn số lượng phản hồi tối đa khi lưu thiết lập mới
    const currentCount = originalForm ? originalForm.responsesCount : 0;

    if (newSettings.enableMaxResponses && currentCount >= newSettings.maxResponses) {
      determinedStatus = false;
      autoTimeLimitApplied = true;
      autoTimeLimitMsg = `Hệ thống tự động ĐÓNG cổng phản hồi của Form vì số lượng phản hồi hiện tại (${currentCount}) đã đạt hoặc vượt mức tối đa cấu hình (${newSettings.maxResponses}).`;
    }

    const updatedFormSetting = {
      ...newSettings,
      isAcceptingResponses: determinedStatus,
    };

    // Update Local Settings State
    const updatedSettings = {
      ...folderSettings,
      [newSettings.formId]: updatedFormSetting,
    };

    try {
      // Save config JSON upload to Google Drive
      const savedFileId = await saveFolderSettings(token, selectedFolderId, updatedSettings, configFileId);
      setConfigFileId(savedFileId);
      setFolderSettings(updatedSettings);

      // Reflect change in local Forms status
      setForms(prev => prev.map(f => {
        if (f.id === newSettings.formId) {
          return { ...f, isAcceptingResponses: determinedStatus, settings: updatedFormSetting };
        }
        return f;
      }));

      // Keep settings dialog modal completely in-sync
      setActiveFormForSettings(prev => {
        if (prev && prev.id === newSettings.formId) {
          return { ...prev, isAcceptingResponses: determinedStatus, settings: updatedFormSetting };
        }
        return prev;
      });

      const title = originalForm ? originalForm.title : 'Biểu mẫu';

      // Push real status log
      const newNotif: SystemNotification = {
        id: Math.random().toString(),
        formName: title,
        type: autoTimeLimitApplied ? (determinedStatus ? 'success' : 'warning') : 'info',
        message: autoTimeLimitApplied 
          ? autoTimeLimitMsg 
          : 'Cập nhật và kích hoạt bộ rào chắn lọc: Hạn ngạch & Whitelist bảo mật.',
        timestamp: new Date().toISOString(),
        read: false
      };
      setNotifications(prev => [newNotif, ...prev]);

      // Apply acceptingResponses state directly via Google Forms API v1
      await toggleFormAcceptingStatus(token, newSettings.formId, determinedStatus);

      // Query Apps Script Web App url to apply state & activate 24/7 cloud time-driven trigger
      const appsScriptUrl = folderSettings['_global_']?.appsScriptUrl || updatedFormSetting.appsScriptUrl;
      if (appsScriptUrl) {
        try {
          await fetch('/api/apps-script-proxy', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              url: appsScriptUrl,
              payload: {
                action: 'toggle_accepting',
                formId: newSettings.formId,
                isAccepting: determinedStatus,
                ensureTrigger: Boolean(newSettings.enableTimeLimit),
              }
            }),
          });
        } catch (scriptErr) {
          console.error('Lỗi khi gửi yêu cầu đồng bộ đóng/mở nhận câu hỏi đến Google Apps Script:', scriptErr);
        }
      }

      showToast('success', `Đã lưu cấu hình cho biểu mẫu "${title}" lên Google Drive.`, 'Lưu cấu hình thành công');
    } catch (e) {
      console.error('Gặp sự cố khi ghi cấu hình lên Drive:', e);
      showToast('error', 'Không thể lưu cài đặt. Hãy kiểm tra kết nối Google Drive.', 'Lỗi lưu cấu hình');
    }
  };

  // 3b. Save global Apps Script Web App URL for the entire folder
  const handleSaveGlobalAppsScript = async () => {
    if (!token || !selectedFolderId) return;
    setIsSavingGlobalAppsScript(true);

    const updatedSettings = {
      ...folderSettings,
      _global_: {
        formId: '_global_',
        enableTimeLimit: false,
        startTime: '',
        endTime: '',
        enableMaxResponses: false,
        maxResponses: 0,
        enableEmailWhitelist: false,
        emailWhitelist: '',
        appsScriptUrl: globalAppsScriptUrl,
      },
    };

    try {
      const savedFileId = await saveFolderSettings(token, selectedFolderId, updatedSettings, configFileId);
      setConfigFileId(savedFileId);
      setFolderSettings(updatedSettings);

      if (globalAppsScriptUrl.trim()) {
        try {
          await fetch('/api/apps-script-proxy', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              url: globalAppsScriptUrl.trim(),
              payload: { action: 'ensure_time_trigger' },
            }),
          });
        } catch {
          // Non-blocking: older scripts without ensure_time_trigger will still work for manual toggle
        }
      }

      const newNotif: SystemNotification = {
        id: Math.random().toString(),
        formName: 'Cấu hình thư mục',
        type: 'success',
        message: 'Đã lưu cấu hình Google Apps Script Web App chung áp dụng cho toàn bộ thư mục.',
        timestamp: new Date().toISOString(),
        read: false
      };
      setNotifications(prev => [newNotif, ...prev]);
      showToast(
        'success',
        'Cập nhật địa chỉ Apps Script chung thành công! Các chức năng xóa phản hồi và hẹn giờ chạy ngầm 24/7 trong thư mục sẽ áp dụng địa chỉ này.',
        'Đã lưu cấu hình Apps Script'
      );
    } catch (err) {
      console.error('Lỗi khi ghi cấu hình Apps Script chung lên Drive:', err);
      showToast('error', 'Không thể lưu cấu hình chung. Vui lòng kiểm tra lại kết nối Google Drive.', 'Lỗi lưu cấu hình');
    } finally {
      setIsSavingGlobalAppsScript(false);
    }
  };

  // 4. Fetch response list for a specific form
  const handleViewResponses = async (form: GoogleFormInfo) => {
    if (!token) return;
    // Prevent showing stale rows from a previously opened form while loading a different form
    if (!activeFormForResponses || activeFormForResponses.id !== form.id) {
      setFormResponsesList([]);
      setFormResponsesHeaders([]);
      setFormResponsesRows([]);
    }
    setActiveFormForResponses(form);
    setIsFetchingResponses(true);

    const loadViaFormsApi = async (preserveCacheWhenEmpty = false) => {
      const apiResult = await getFormResponsesAll(token, form.id);
      if (apiResult.error && apiResult.responses.length === 0) {
        throw new Error(apiResult.error);
      }
      if (
        preserveCacheWhenEmpty &&
        apiResult.responses.length === 0 &&
        form.headers &&
        form.rawRows &&
        form.rawRows.length > 0
      ) {
        return { count: 0, preservedCache: true };
      }
      const headers = ['Dấu thời gian', 'Email'].concat(form.questions.map(q => q.title));
      const mappedList = apiResult.responses.map((resp, rIdx) => {
        const ts = resp.createTime || resp.lastSubmittedTime || '';
        const emailVal = resp.respondentEmail || 'Ẩn danh';
        const answers: Record<string, string> = {
          'Dấu thời gian': ts,
          'Email': emailVal,
        };
        form.questions.forEach(q => {
          answers[q.title] = resp.answers[q.id] || '';
        });
        return {
          responseId: resp.responseId || `form-res-${rIdx}`,
          originalIndex: rIdx,
          timestamp: ts,
          email: emailVal,
          answers,
          rowValues: [ts, emailVal].concat(form.questions.map(q => resp.answers[q.id] || '')),
        };
      });
      setFormResponsesHeaders(headers);
      setFormResponsesRows([]);
      setFormResponsesList(mappedList);
      setForms(prev => prev.map(f =>
        f.id === form.id
          ? {
              ...f,
              responsesCount: mappedList.length,
              headers,
              rawRows: mappedList.map(item => item.rowValues),
            }
          : f
      ));
      return { count: mappedList.length, preservedCache: false };
    };

    const restoreCachedRows = () => {
      if (!form.headers || !form.rawRows || form.rawRows.length === 0) return false;
      const lowercaseH = form.headers.map(h => h.toLowerCase());
      const eIdx = lowercaseH.findIndex(h =>
        ['email', 'mail', 'người nộp', 'người gửi', 'người đánh giá', 'tài khoản', 'respondent'].some(k => h.includes(k))
      );
      const tIdx = lowercaseH.findIndex(h =>
        ['dấu thời gian', 'thời gian', 'timestamp', 'ngày', 'date', 'time'].some(k => h.includes(k))
      );
      setFormResponsesHeaders(form.headers);
      setFormResponsesRows(form.rawRows);
      setFormResponsesList(
        form.rawRows.map((row, rIdx) => {
          const answers: Record<string, string> = {};
          form.headers!.forEach((h, cIdx) => {
            answers[h] = row[cIdx] || '';
          });
          return {
            responseId: `cached-${rIdx}`,
            originalIndex: rIdx,
            timestamp: row[tIdx >= 0 ? tIdx : 0] || '',
            email: row[eIdx >= 0 ? eIdx : 1] || 'Ẩn danh',
            answers,
            rowValues: row,
          };
        })
      );
      return true;
    };

    if (!form.linkedSheetId) {
      // Direct paginated query using Google Forms Responses API (no linked spreadsheet)
      try {
        await loadViaFormsApi(false);
        setIsFetchingResponses(false);
        return;
      } catch (e) {
        console.error('Lỗi khi nạp trực tiếp đầu ra từ Forms API:', e);
        showToast(
          'error',
          'Biểu mẫu chưa liên kết Google Sheet và xảy ra lỗi khi nạp câu trả lời trực tiếp từ Google Forms.',
          'Không thể nạp phản hồi'
        );
        setIsFetchingResponses(false);
        return;
      }
    }

    try {
      const { headers, rows, sheetTitle } = await getLinkedSheetData(token, form.linkedSheetId, form.title);
      setFormResponsesHeaders(headers);
      setFormResponsesRows(rows);

      const lowercaseHeaders = headers.map(h => h.toLowerCase());
      
      // Look for custom email/respondent column in Vietnamese/English
      let emailColIdx = 1; // Default to Column B
      const emailKeywords = ['email', 'mail', 'ngươi nộp', 'người nộp', 'người gửi', 'người đánh giá', 'tài khoản', 'account', 'respondent', 'username', 'đánh giá'];
      const foundEmailIdx = lowercaseHeaders.findIndex(h => 
        emailKeywords.some(keyword => h.includes(keyword))
      );
      if (foundEmailIdx !== -1) {
        emailColIdx = foundEmailIdx;
      }

      // Look for a timestamp/date column in Vietnamese/English
      let timestampColIdx = 0; // Default to Column A
      const timestampKeywords = ['dấu thời gian', 'thời gian', 'timestamp', 'ngày', 'giờ', 'date', 'time'];
      const foundTimeIdx = lowercaseHeaders.findIndex(h => 
        timestampKeywords.some(keyword => h.includes(keyword))
      );
      if (foundTimeIdx !== -1) {
        timestampColIdx = foundTimeIdx;
      }

      // Re-map row arrays to custom structured object representations
      const mappedList: any[] = rows.map((row, rIdx) => {
        const answers: Record<string, string> = {};
        headers.forEach((h, colIdx) => {
          answers[h] = row[colIdx] || '';
        });

        return {
          responseId: `res-${rIdx}`,
          originalIndex: rIdx,
          timestamp: row[timestampColIdx] || '',
          email: row[emailColIdx] || 'Ẩn danh',
          answers,
          rowValues: row,
        };
      });

      // Filter rows based on procedure/form name if there's a column for it
      let filteredList = mappedList;
      const procIndex = lowercaseHeaders.findIndex((h, idx) => 
        isProcedureColumn(headers[idx])
      );

      const isGenericOrShared = shouldFilterByProcedure(sheetTitle, form.title);

      if (procIndex !== -1 && isGenericOrShared) {
        const normalizeStr = (str: string) => {
          if (!str) return '';
          return str
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9]/g, '');
        };
        const normTitle = normalizeStr(form.title);
        filteredList = mappedList.filter(item => {
          const val = item.rowValues[procIndex];
          if (!val) return false;
          const normVal = normalizeStr(val);
          return normVal === normTitle || normVal.includes(normTitle) || normTitle.includes(normVal);
        });
      }

      setFormResponsesList(filteredList);

      // Sync freshly fetched sheet responses & headers back to the central forms state
      setForms(prev => prev.map(f => {
        if (f.id === form.id) {
          return {
            ...f,
            responsesCount: filteredList.length,
            headers: headers,
            rawRows: filteredList.map(item => item.rowValues)
          };
        }
        return f;
      }));
    } catch (err: any) {
      console.error('Lỗi nạp câu trả lời từ Google Sheets, thử chuyển sang Google Forms API:', err);
      const errMsg = err?.message || '';
      if (errMsg.includes('TOKEN_EXPIRED')) {
        showToast('error', 'Phiên xác thực Google đã hết hạn. Vui lòng đăng nhập lại.', 'Phiên hết hạn');
      } else {
        // Fallback seamlessly to full paginated Google Forms Responses API
        try {
          const { count, preservedCache } = await loadViaFormsApi(true);
          if (preservedCache) {
            restoreCachedRows();
            showToast(
              'warning',
              `Không làm mới được Google Sheets (${errMsg || 'lỗi đồng bộ'}). Đang giữ nguyên ${form.rawRows?.length || 0} bản ghi đã tải trước đó.`,
              'Hiển thị dữ liệu tạm lưu'
            );
          } else {
            showToast(
              'warning',
              `Không đọc được Google Sheets liên kết (${errMsg || 'lỗi truy cập'}). Hệ thống đã tự động tải ${count} phản hồi trực tiếp từ Google Forms API.`,
              'Đã chuyển nguồn đọc'
            );
          }
        } catch (fallbackErr: any) {
          console.error('Lỗi dự phòng Forms API:', fallbackErr);
          // If the form already has cached rows in memory, keep displaying them instead of wiping the screen
          if (restoreCachedRows()) {
            showToast(
              'warning',
              `Không làm mới được Google Sheets (${errMsg || 'lỗi đồng bộ'}). Đang hiển thị ${form.rawRows?.length || 0} bản ghi đã tải trước đó.`,
              'Hiển thị dữ liệu tạm lưu'
            );
          } else {
            showToast(
              'error',
              errMsg || 'Không thể đọc đồng bộ dữ liệu của Sheet liên kết. Vui lòng kiểm tra lại liên kết trang tính.',
              'Lỗi đọc Google Sheets'
            );
          }
        }
      }
    } finally {
      setIsFetchingResponses(false);
    }
  };

  // 5. Delete specific user response permanently (MANDATORY security compliant workflow with confirm popup on children)
  const handleDeleteResponse = async (
    responseId: string, 
    email: string, 
    timestamp: string, 
    rowIndex: number
  ) => {
    if (!token || !activeFormForResponses || !activeFormForResponses.linkedSheetId) return;
    if (formResponsesRows.length === 0) {
      showToast(
        'warning',
        'Dữ liệu hiện đang được đọc dự phòng từ Google Forms API (chưa đồng bộ dòng với Google Sheets), nên tạm khóa xóa theo số dòng để tránh xóa nhầm bản ghi.',
        'Tạm khóa xóa'
      );
      return;
    }
    setIsDeletingResponse(true);

    try {
      // 1. Fetch metadata sheets list of the spreadsheet to resolve exact correct sheet Tab Name
      const { sheetTitle } = await getLinkedSheetData(token, activeFormForResponses.linkedSheetId, activeFormForResponses.title);
      
      // 2. rowIndex is the parsed row matching location. Sheet lines are 1-based, first data line is row 2
      // rowIndex returned is 0-indexed representing the rows array, so target spreadsheet row number in sheet is: (rowIndex + 2)
      const targetSheetLine = rowIndex + 1; // rowIndex is relative to rows values offset-by-headers in getLinkedSheetData

      // 3. Delete from Google Form via Apps Script if Web App URL is configured
      let formDeleted = false;
      let formDeleteError = false;
      const appsScriptUrl = folderSettings['_global_']?.appsScriptUrl || activeFormForResponses.settings?.appsScriptUrl;
      if (appsScriptUrl) {
        try {
          // Send cross-origin POST request to Apps Script Web App via server proxy to trigger core Google Form response deletion
          await fetch('/api/apps-script-proxy', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              url: appsScriptUrl,
              payload: {
                action: 'delete_response',
                formId: activeFormForResponses.id,
                responseId: responseId,
              }
            }),
          });
          formDeleted = true;
        } catch (scriptErr) {
          console.error('Lỗi khi gọi Apps Script để xóa câu trả lời trên Google Form:', scriptErr);
          formDeleteError = true;
        }
      }
      
      const success = await deleteSheetRow(
        token, 
        activeFormForResponses.linkedSheetId, 
        sheetTitle, 
        targetSheetLine
      );

      if (success) {
        // Update Local Spreadsheet Cache Lists in memory and shift remaining originalIndex values
        const updatedRows = formResponsesRows.filter((_, i) => i !== rowIndex);
        setFormResponsesRows(updatedRows);

        const updatedList = formResponsesList
          .filter((item) => (item.originalIndex ?? -1) !== rowIndex)
          .map((item) => {
            const orig = item.originalIndex;
            if (typeof orig === 'number' && orig > rowIndex) {
              return { ...item, originalIndex: orig - 1 };
            }
            return item;
          });
        setFormResponsesList(updatedList);

        // Update counts in central Forms List
        setForms(prev => prev.map(f => {
          if (f.id === activeFormForResponses.id) {
            return { ...f, responsesCount: updatedList.length, rawRows: updatedRows };
          }
          return f;
        }));

        // Build notification message based on whether Apps Script is configured
        let notificationMsg = '';
        let notificationType: 'success' | 'warning' = 'success';
        
        if (appsScriptUrl) {
          if (formDeleteError) {
            notificationMsg = `Đã xóa dòng ${targetSheetLine + 1} của [${email}] trên Sheets, nhưng gặp trục trặc khi gọi Apps Script để xóa trong Google Forms.`;
            notificationType = 'warning';
          } else {
            notificationMsg = `Đã xóa triệt để phản hồi của [${email}] cả trên Google Sheets (dòng ${targetSheetLine + 1}) và trong Google Forms thành công.`;
          }
        } else {
          notificationMsg = `Đã xóa dòng ${targetSheetLine + 1} của [${email}] trên Sheets vĩnh viễn, nhưng chưa xóa trên Google Forms (hãy dán liên kết Apps Script trong cấu hình thư mục để xóa tự động cả hai nơi).`;
          notificationType = 'warning';
        }

        // Log actions in security firewalls notifications
        const clearAction: SystemNotification = {
          id: Math.random().toString(),
          formName: activeFormForResponses.title,
          type: notificationType,
          message: notificationMsg,
          timestamp: new Date().toISOString(),
          read: false
        };
        setNotifications(prev => [clearAction, ...prev]);
        
        // Notify the user on deletion result
        if (appsScriptUrl && !formDeleteError) {
          showToast('success', 'Đã xóa phản hồi thành công trên cả Google Sheets và Google Forms.', 'Đã xóa phản hồi');
        } else if (!appsScriptUrl) {
          showToast('warning', 'Đã xóa hàng dữ liệu trên Google Sheets. Cần kết nối Apps Script Web App ở cài đặt thư mục để xóa kèm trong Google Forms.', 'Đã xóa trên Sheets');
        } else {
          showToast('warning', 'Đã xóa hàng dữ liệu trên Google Sheets, nhưng gặp lỗi khi liên hệ Apps Script Web App để xóa trong Google Forms.', 'Xóa một phần');
        }
      } else {
        showToast('error', 'Có lỗi xảy ra khi yêu cầu Google Sheets API xóa hàng dữ liệu.', 'Lỗi xóa dữ liệu');
      }
    } catch (e) {
      console.error('Trục trặc khi xóa phản hồi:', e);
      showToast('error', 'Đã xảy ra lỗi khi thực hiện xóa phản hồi.', 'Lỗi hệ thống');
    } finally {
      setIsDeletingResponse(false);
    }
  };

  // 5c. Delete multiple specific user responses permanently (dual action: (1) Google Forms via Google Apps Script and (2) Google Sheet row deletion)
  const handleDeleteMultipleResponses = async (
    selectedItems: Array<{ responseId: string; email: string; timestamp: string; rowIndex: number }>
  ) => {
    if (!token || !activeFormForResponses || selectedItems.length === 0) return;
    const appsScriptUrl = folderSettings['_global_']?.appsScriptUrl || activeFormForResponses.settings?.appsScriptUrl;

    if (!activeFormForResponses.linkedSheetId && !appsScriptUrl) {
      showToast('warning', 'Biểu mẫu chưa liên kết Google Sheets hoặc Apps Script Web App nên không thể thực hiện xóa phản hồi.', 'Chưa thể xóa');
      return;
    }

    setIsDeletingResponse(true);

    try {
      // 1. Call Google Apps Script to delete responses from Google Form (in parallel if configured)
      let formErrors = 0;

      if (appsScriptUrl) {
        await Promise.all(
          selectedItems.map(async (item) => {
            try {
              const proxyRes = await fetch('/api/apps-script-proxy', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  url: appsScriptUrl,
                  payload: {
                    action: 'delete_response',
                    formId: activeFormForResponses.id,
                    responseId: item.responseId,
                  }
                }),
              });
              if (!proxyRes.ok) {
                formErrors++;
              }
            } catch (scriptErr) {
              console.error(`Lỗi khi gọi Apps Script để xóa câu trả lời ${item.responseId} trên Google Form:`, scriptErr);
              formErrors++;
            }
          })
        );
      }

      // 2. Delete matching rows from linked Google Sheet (if linked)
      let sheetSuccess = true;
      const validRowIndices = Array.from(
        new Set(selectedItems.map(item => item.rowIndex).filter(idx => Number.isInteger(idx) && idx >= 0))
      );

      if (activeFormForResponses.linkedSheetId && formResponsesRows.length === 0 && !appsScriptUrl) {
        showToast(
          'warning',
          'Dữ liệu hiện đang được đọc dự phòng từ Google Forms API (chưa đồng bộ dòng với Google Sheets), nên tạm khóa xóa theo số dòng để tránh xóa nhầm bản ghi.',
          'Tạm khóa xóa'
        );
        setIsDeletingResponse(false);
        return;
      }

      if (activeFormForResponses.linkedSheetId && formResponsesRows.length > 0 && validRowIndices.length > 0) {
        const { sheetTitle } = await getLinkedSheetData(
          token,
          activeFormForResponses.linkedSheetId,
          activeFormForResponses.title
        );
        sheetSuccess = await deleteSheetRows(
          token,
          activeFormForResponses.linkedSheetId,
          sheetTitle,
          validRowIndices
        );
      }

      if (sheetSuccess) {
        const deletedIndexSet = new Set(validRowIndices);
        const deletedResponseIdSet = new Set(selectedItems.map(item => item.responseId));

        // Update local rows and re-index remaining rows to keep subsequent deletions accurate
        const updatedRows = activeFormForResponses.linkedSheetId
          ? formResponsesRows.filter((_, i) => !deletedIndexSet.has(i))
          : formResponsesRows;
        setFormResponsesRows(updatedRows);

        const updatedList = formResponsesList
          .filter((item) => {
            if (activeFormForResponses.linkedSheetId && typeof item.originalIndex === 'number') {
              return !deletedIndexSet.has(item.originalIndex);
            }
            return !deletedResponseIdSet.has(item.responseId);
          })
          .map((item) => {
            const orig = item.originalIndex;
            if (activeFormForResponses.linkedSheetId && typeof orig === 'number') {
              const shift = validRowIndices.filter(delIdx => delIdx < orig).length;
              return { ...item, originalIndex: orig - shift };
            }
            return item;
          });
        setFormResponsesList(updatedList);

        // Update counts in central Forms List
        setForms(prev => prev.map(f => {
          if (f.id === activeFormForResponses.id) {
            return { ...f, responsesCount: updatedList.length, rawRows: updatedRows };
          }
          return f;
        }));

        // Notifications log
        let notificationMsg = '';
        let notificationType: 'success' | 'warning' = 'success';
        const totalRowsToDelete = selectedItems.length;

        if (appsScriptUrl) {
          if (formErrors > 0) {
            notificationMsg = `Đã xóa ${totalRowsToDelete} hàng trên Sheets, nhưng gặp trục trặc khi gọi Apps Script để xóa một số phản hồi trong Google Forms (${formErrors} lỗi).`;
            notificationType = 'warning';
          } else {
            notificationMsg = `Đã xóa triệt để ${totalRowsToDelete} phản hồi được chọn cả trên Google Sheets và Google Forms thành công.`;
          }
        } else {
          notificationMsg = `Đã xóa vĩnh viễn ${totalRowsToDelete} hàng trên Sheets thành công, nhưng chưa xóa trong Google Forms (hãy dán liên kết Apps Script trong cấu hình thư mục để xóa tự động cả hai nơi).`;
          notificationType = 'warning';
        }

        const clearAction: SystemNotification = {
          id: Math.random().toString(),
          formName: activeFormForResponses.title,
          type: notificationType,
          message: notificationMsg,
          timestamp: new Date().toISOString(),
          read: false
        };
        setNotifications(prev => [clearAction, ...prev]);

        if (appsScriptUrl && formErrors === 0) {
          showToast('success', `Đã xóa thành công ${totalRowsToDelete} phản hồi trên cả Google Sheets và Google Forms.`, 'Đã xóa hàng loạt');
        } else if (!appsScriptUrl) {
          showToast('warning', `Đã xóa ${totalRowsToDelete} dòng dữ liệu trên Google Sheets. Cần kết nối Apps Script Web App ở cài đặt thư mục để xóa hoàn toàn trong Google Forms.`, 'Đã xóa trên Sheets');
        } else {
          showToast('warning', `Đã xóa ${totalRowsToDelete} dòng dữ liệu trên Google Sheets, nhưng có lỗi khi liên hệ Apps Script Web App để xóa trong Google Forms.`, 'Xóa một phần');
        }
      } else {
        showToast('error', 'Có lỗi xảy ra khi yêu cầu Google Sheets API xóa hàng dữ liệu.', 'Lỗi xóa dữ liệu');
      }
    } catch (e) {
      console.error('Trục trặc khi xóa hàng loạt phản hồi:', e);
      showToast('error', 'Đã xảy ra lỗi khi thực hiện xóa hàng loạt phản hồi.', 'Lỗi hệ thống');
    } finally {
      setIsDeletingResponse(false);
    }
  };

  // 5b. Delete all responses (bulk clear)
  const handleDeleteAllResponses = async () => {
    if (!token || !activeFormForResponses || !activeFormForResponses.linkedSheetId) return;

    const count = formResponsesRows.length;
    if (count === 0) {
      showToast('info', 'Không có phản hồi nào để xóa.');
      return;
    }

    setIsDeletingAll(true);

    try {
      // 1. Fetch sheet metadata to resolve sheet title
      const { sheetTitle } = await getLinkedSheetData(token, activeFormForResponses.linkedSheetId, activeFormForResponses.title);

      // 2. Call Google Apps Script to delete all responses in Google Form if URL is configured
      let formDeleted = false;
      let formDeleteError = false;
      const appsScriptUrl = folderSettings['_global_']?.appsScriptUrl || activeFormForResponses.settings?.appsScriptUrl;
      
      if (appsScriptUrl) {
        try {
          await fetch('/api/apps-script-proxy', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              url: appsScriptUrl,
              payload: {
                action: 'delete_all_responses',
                formId: activeFormForResponses.id,
              }
            }),
          });
          formDeleted = true;
        } catch (scriptErr) {
          console.error('Lỗi khi gọi Apps Script để xóa toàn bộ phản hồi trên Form:', scriptErr);
          formDeleteError = true;
        }
      }

      // 3. Call Sheets API to delete all response rows (everything below header, up to rowCount)
      const success = await deleteAllSheetResponses(
        token,
        activeFormForResponses.linkedSheetId,
        sheetTitle,
        count
      );

      if (success) {
        // Clear in-memory state representing rows
        setFormResponsesRows([]);
        setFormResponsesList([]);

        // Balance / Update forms counts in central Forms List
        setForms(prev => prev.map(f => {
          if (f.id === activeFormForResponses.id) {
            return { ...f, responsesCount: 0, rawRows: [] };
          }
          return f;
        }));

        // Write system notification
        let notificationMsg = '';
        let notificationType: 'success' | 'warning' = 'success';

        if (appsScriptUrl) {
          if (formDeleteError) {
            notificationMsg = `Đã xóa toàn bộ ${count} phản hồi trên Sheets, nhưng gặp trục trặc khi gọi Apps Script để xóa trong Google Forms.`;
            notificationType = 'warning';
          } else {
            notificationMsg = `Đã xóa sạch triệt để toàn bộ ${count} phản hồi trên cả Google Sheets và Google Form thành công.`;
          }
        } else {
          notificationMsg = `Đã xóa toàn bộ ${count} phản hồi trên Sheets thành công, nhưng chưa xóa trong Google Forms (vui lòng cấu hình Apps Script để tự động xóa ở cả hai).`;
          notificationType = 'warning';
        }

        const logAction: SystemNotification = {
          id: Math.random().toString(),
          formName: activeFormForResponses.title,
          type: notificationType,
          message: notificationMsg,
          timestamp: new Date().toISOString(),
          read: false
        };
        setNotifications(prev => [logAction, ...prev]);

        if (appsScriptUrl && !formDeleteError) {
          showToast('success', 'Đã xóa toàn bộ phản hồi thành công trên cả Google Sheets và Google Forms.', 'Đã dọn sạch phản hồi');
        } else if (!appsScriptUrl) {
          showToast('warning', 'Đã xóa toàn bộ hàng dữ liệu trên Google Sheets. Hãy cấu hình Apps Script trong thư mục để xóa tự động trên Google Forms.', 'Đã xóa trên Sheets');
        } else {
          showToast('warning', 'Đã xóa toàn bộ hàng dữ liệu trên Google Sheets, nhưng có lỗi xảy ra khi liên hệ Apps Script Web App để xóa trên Google Forms.', 'Xóa một phần');
        }
      } else {
        showToast('error', 'Có lỗi xảy ra khi yêu cầu Google Sheets API xóa hàng dữ liệu.', 'Lỗi xóa dữ liệu');
      }
    } catch (e: any) {
      console.error('Lỗi khi xóa toàn bộ phản hồi:', e);
      showToast('error', `Đã xảy ra lỗi khi thực hiện xóa toàn bộ phản hồi: ${e?.message || 'Lỗi không xác định'}`, 'Lỗi hệ thống');
    } finally {
      setIsDeletingAll(false);
    }
  };

  const handleToggleFormStatus = async (formId: string, currentStatus: boolean) => {
    const nextStatus = !currentStatus;

    // 1. Update central forms list immediately
    setForms(prev => prev.map(f => {
      if (f.id === formId) {
        return { ...f, isAcceptingResponses: nextStatus };
      }
      return f;
    }));

    // 2. Keep settings dialog modal completely in-sync
    setActiveFormForSettings(prev => {
      if (prev && prev.id === formId) {
        return { ...prev, isAcceptingResponses: nextStatus };
      }
      return prev;
    });

    // 3. Resolve parent details and write a system notification audit trail
    const targetForm = forms.find(f => f.id === formId);
    const title = targetForm ? targetForm.title : 'Biểu mẫu';

    const statusLabel = nextStatus ? 'ĐANG MỞ NHẬN PHẢN HỒI' : 'TẠM DỪNG NHẬN PHẢN HỒI';
    const notifType = nextStatus ? 'success' : 'warning';

    const localLog: SystemNotification = {
      id: Math.random().toString(),
      formName: title,
      type: notifType,
      message: `Cổng tiếp nhận câu hỏi của Form đã được chuyển đổi trạng thái thành công: [${statusLabel}].`,
      timestamp: new Date().toISOString(),
      read: false
    };

    setNotifications(prev => [localLog, ...prev]);

    // 4. Save state change persistently on Google Drive settings file .gform_manager_settings.json
    if (token && selectedFolderId) {
      const currentFormSetting = folderSettings[formId] || {
        formId: formId,
        enableTimeLimit: false,
        startTime: '',
        endTime: '',
        enableMaxResponses: false,
        maxResponses: 100,
        enableEmailWhitelist: false,
        emailWhitelist: '',
      };

      const updatedFormSetting = {
        ...currentFormSetting,
        isAcceptingResponses: nextStatus,
      };

      const updatedSettings = {
        ...folderSettings,
        [formId]: updatedFormSetting,
      };

      try {
        const savedFileId = await saveFolderSettings(token, selectedFolderId, updatedSettings, configFileId);
        setConfigFileId(savedFileId);
        setFolderSettings(updatedSettings);

        // Update local forms list inside state with settings updated
        setForms(prev => prev.map(f => {
          if (f.id === formId) {
            return { ...f, isAcceptingResponses: nextStatus, settings: updatedFormSetting };
          }
          return f;
        }));
      } catch (err) {
        console.error('Lỗi khi ghi trạng thái nhận phản hồi mới lên Google Drive:', err);
      }
    }

    if (token) {
      await toggleFormAcceptingStatus(token, formId, nextStatus);
    }

    // 5. Query Apps Script Web App url to apply the acceptingResponses state change directly on Google Forms
    const appsScriptUrl = folderSettings['_global_']?.appsScriptUrl || targetForm?.settings?.appsScriptUrl;
    if (appsScriptUrl) {
      try {
        await fetch('/api/apps-script-proxy', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            url: appsScriptUrl,
            payload: {
              action: 'toggle_accepting',
              formId: formId,
              isAccepting: nextStatus,
            }
          }),
        });
      } catch (scriptErr) {
        console.error('Lỗi khi gửi yêu cầu đồng bộ đóng/mở nhận câu hỏi đến Google Apps Script:', scriptErr);
      }
    }
  };

  const isParticipantExamMode = useMemo(() => {
    try {
      return new URLSearchParams(window.location.search).get('exam') === '1';
    } catch {
      return false;
    }
  }, []);

  const renderAppView = () => {
    if (isParticipantExamMode) {
      return (
        <ErrorBoundary variant="section" sectionName="Phòng thi trực tuyến">
          <Suspense fallback={<ModuleLoadingFallback label="Đang tải phòng thi trực tuyến..." />}>
            <ExamParticipantPortal />
          </Suspense>
        </ErrorBoundary>
      );
    }

    if (compatReport.status === 'unsupported') {
      return (
        <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
          <CompatibilityBanner report={compatReport} />
          <div className="flex-1 flex flex-col items-center justify-center p-4 sm:p-6">
            <div className="w-full max-w-lg bg-white rounded-2xl border border-red-200 shadow-[var(--shadow-elevated)] p-6 sm:p-8 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-red-50 border border-red-200 text-red-600 flex items-center justify-center mx-auto">
                <AlertCircle className="h-6 w-6" />
              </div>
              <h1 className="font-display text-lg font-bold text-[#172B3A]">
                Trình duyệt chưa đáp ứng API tối thiểu cho MEDFORM OS
              </h1>
              <p className="text-xs sm:text-sm text-[#64748B] leading-relaxed">
                Để bảo vệ dữ liệu y tế và kết nối Google Drive/Forms an toàn, vui lòng sử dụng Google Chrome 109 trở lên, Microsoft Edge, Firefox hoặc Safari phiên bản mới.
              </p>
              <ul className="text-left text-xs text-red-700 bg-red-50 border border-red-100 rounded-xl p-3.5 space-y-1">
                {compatReport.blockingIssues.map((issue, idx) => (
                  <li key={idx}>• {issue}</li>
                ))}
              </ul>
            </div>
          </div>
          <ToastContainer toasts={toasts} onDismiss={dismissToast} />
        </div>
      );
    }

    // Trigger loading state screen
    if (isLoadingAuth) {
      return (
        <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center p-4">
          <div className="w-12 h-12 rounded-2xl bg-[#F0FDFA] border border-[#CCFBF1] flex items-center justify-center mb-4">
            <Loader2 className="h-6 w-6 text-[#0F766E] animate-spin" />
          </div>
          <p className="font-sans text-sm font-semibold text-[#172B3A]">Đang xác thực phiên làm việc MEDFORM OS...</p>
        </div>
      );
    }

    // LOGIN SCREEN
    if (needsAuth || !user) {
      return (
        <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
          <CompatibilityBanner report={compatReport} />
          <div className="flex-1 flex flex-col items-center justify-center p-4 sm:p-6">
            <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-[var(--shadow-elevated)] overflow-hidden relative">
              <div className="h-1.5 bg-[#0F766E]" />

          <div className="p-6 sm:p-8 text-center space-y-6">
            <div className="space-y-3">
              <div className="h-13 w-13 bg-[#F0FDFA] text-[#0F766E] flex items-center justify-center rounded-2xl mx-auto border border-[#CCFBF1]">
                <Activity className="h-7 w-7" />
              </div>

              <div className="space-y-1.5">
                <h1 className="font-display font-bold text-2xl text-[#172B3A] tracking-tight">
                  MEDFORM OS
                </h1>
                <p className="text-[#64748B] text-xs sm:text-sm max-w-xs mx-auto leading-relaxed">
                  Hệ thống quản lý, khảo sát lâm sàng và kiểm soát bảo mật biểu mẫu y tế trên Google Workspace.
                </p>
              </div>
            </div>

            <div className="bg-[#F0FDFA]/70 rounded-xl p-4 text-left border border-[#CCFBF1] space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-bold text-[#0F766E]">
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>Chức năng trọng tâm dành cho đơn vị y tế</span>
              </div>
              <ul className="text-[#172B3A] text-xs space-y-1.5 leading-relaxed">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#0F766E] shrink-0 mt-0.5" />
                  <span>Quản lý tập trung toàn bộ Google Form theo cây thư mục Drive và thư mục con.</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#0F766E] shrink-0 mt-0.5" />
                  <span>Hẹn giờ đóng/mở theo múi giờ Việt Nam (UTC+7), giới hạn số phản hồi và lọc Email.</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#0F766E] shrink-0 mt-0.5" />
                  <span>Tạo nhanh Google Form &amp; Google Sheet trực tiếp từ tài liệu Word (.docx).</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#0F766E] shrink-0 mt-0.5" />
                  <span>Rà soát, xuất PDF/Excel và xóa hàng loạt phản hồi đồng bộ hai chiều.</span>
                </li>
              </ul>
            </div>

            <button
              type="button"
              onClick={handleLogin}
              className="w-full min-h-[46px] gsi-material-button flex items-center justify-center active:scale-[0.99] transition-all cursor-pointer"
            >
              <div className="gsi-material-button-state" />
              <div className="gsi-material-button-content-wrapper shadow-sm">
                <div className="gsi-material-button-icon">
                  <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" style={{ display: 'block' }}>
                    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                  </svg>
                </div>
                <span className="gsi-material-button-contents font-sans font-semibold text-[#172B3A]">
                  Đăng nhập bằng tài khoản Google
                </span>
              </div>
            </button>

            <PWAInstallButton variant="login" />

            {authErrorMessage && (
              <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-left space-y-3 animate-in">
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="h-4.5 w-4.5 text-red-600 shrink-0 mt-0.5" />
                  <div className="space-y-1 min-w-0 flex-1">
                    <h4 className="text-xs font-bold text-red-800">
                      {authErrorMessage.includes('TOKEN_EXPIRED')
                        ? 'Phiên làm việc đã hết hạn'
                        : 'Không thể hoàn tất xác thực Google'}
                    </h4>
                    <p className="text-red-700 text-xs leading-relaxed">
                      {authErrorMessage.includes('unauthorized-domain') ? (
                        'Tên miền hiện tại chưa được cấp quyền đăng nhập OAuth trong cấu hình Firebase Authentication.'
                      ) : authErrorMessage.includes('popup-closed-by-user') ? (
                        'Cửa sổ đăng nhập Google đã bị chặn hoặc bị đóng trước khi hoàn tất xác thực.'
                      ) : authErrorMessage.includes('GOOGLE_API_DISABLED') ? (
                        <>
                          Yêu cầu truy cập Google Drive API bị từ chối do chưa bật các API nền tảng trên Google Cloud Console của dự án <strong>quanly-ggform</strong>.
                        </>
                      ) : authErrorMessage.includes('TOKEN_EXPIRED') ? (
                        <>
                          Phiên kết nối Google đã hết hạn bảo mật. Vui lòng bấm nút <strong>&quot;Đăng nhập bằng tài khoản Google&quot;</strong> ở trên để làm mới phiên làm việc.
                        </>
                      ) : (
                        authErrorMessage
                      )}
                    </p>
                  </div>
                </div>

                {(authErrorMessage.includes('unauthorized-domain') || authErrorMessage.includes('unauthorized')) && (
                  <div className="border-t border-red-200/70 pt-3 text-xs space-y-2.5 text-[#172B3A]">
                    <p className="font-bold text-red-900">Hướng dẫn cấp quyền tên miền trên Firebase:</p>
                    <div className="space-y-1.5 bg-white border border-red-100 rounded-xl p-3">
                      {[
                        typeof window !== 'undefined' ? window.location.hostname : '',
                        'quanly-g-gform.vercel.app',
                        'ais-dev-vrtk4kaelgu3b6o65c2kr2-634935350352.asia-southeast1.run.app',
                        'ais-pre-vrtk4kaelgu3b6o65c2kr2-634935350352.asia-southeast1.run.app'
                      ]
                        .filter((domain, index, self) => domain && self.indexOf(domain) === index && domain !== 'localhost')
                        .map((domain, idx) => (
                          <div key={idx} className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
                            <code className="text-[11px] font-mono font-semibold text-[#2563EB] select-all truncate">
                              {domain}
                            </code>
                            <button
                              type="button"
                              onClick={async () => {
                                if (typeof window !== 'undefined') {
                                  const copied = await copyTextSafely(domain);
                                  if (copied) {
                                    showToast('success', `Đã sao chép tên miền: ${domain}`, 'Đã sao chép');
                                  } else {
                                    showToast('error', `Trình duyệt chặn tự động sao chép. Vui lòng bôi đen và Ctrl+C: ${domain}`, 'Không thể sao chép');
                                  }
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#2563EB] hover:bg-blue-700 text-white rounded-md text-[11px] font-semibold transition-colors cursor-pointer shrink-0"
                            >
                              <Copy className="h-3 w-3" />
                              <span>Copy</span>
                            </button>
                          </div>
                        ))}
                    </div>
                    <ol className="list-decimal pl-4 space-y-1 text-[11px] text-[#64748B] leading-relaxed">
                      <li>
                        Mở{' '}
                        <a
                          href="https://console.firebase.google.com/project/quanly-ggform/authentication/settings"
                          target="_blank"
                          rel="noreferrer noopener"
                          className="underline font-semibold text-[#2563EB] hover:text-blue-800"
                        >
                          Cài đặt Authentication của Firebase
                        </a>.
                      </li>
                      <li>Chọn tab <strong>Settings</strong> → <strong>Authorized domains</strong> → bấm <strong>Add domain</strong> và dán các tên miền trên.</li>
                      <li>Tải lại trang (F5) và nhấn đăng nhập lại.</li>
                    </ol>
                  </div>
                )}

                {(authErrorMessage.includes('popup-closed-by-user') || authErrorMessage.includes('closed-by-user')) && (
                  <div className="border-t border-red-200/70 pt-2.5 text-[11px] space-y-1 text-[#64748B] leading-relaxed">
                    <p className="font-semibold text-red-900">Cách khắc phục:</p>
                    <p>• Giữ cửa sổ Popup mở cho tới khi chọn xong tài khoản Google.</p>
                    <p>• Kiểm tra trình duyệt (đặc biệt trên điện thoại/Safari) có đang chặn Pop-up hay không.</p>
                  </div>
                )}

                {authErrorMessage.includes('GOOGLE_API_DISABLED') && (
                  <div className="border-t border-red-200/70 pt-2.5 text-[11px] space-y-1.5 text-[#64748B]">
                    <p className="font-semibold text-[#172B3A]">Kích hoạt đủ 3 API sau trên Google Cloud:</p>
                    <div className="space-y-1 font-semibold text-[#0F766E]">
                      <div>
                        <a href="https://console.cloud.google.com/apis/library/drive.googleapis.com?project=quanly-ggform" target="_blank" rel="noreferrer noopener" className="underline hover:text-[#0D5E58]">
                          1. Kích hoạt Google Drive API
                        </a>
                      </div>
                      <div>
                        <a href="https://console.cloud.google.com/apis/library/sheets.googleapis.com?project=quanly-ggform" target="_blank" rel="noreferrer noopener" className="underline hover:text-[#0D5E58]">
                          2. Kích hoạt Google Sheets API
                        </a>
                      </div>
                      <div>
                        <a href="https://console.cloud.google.com/apis/library/forms.googleapis.com?project=quanly-ggform" target="_blank" rel="noreferrer noopener" className="underline hover:text-[#0D5E58]">
                          3. Kích hoạt Google Forms API
                        </a>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        </div>
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </div>
    );
  }

  // CONNECT DRIVE FOLDER STATE SCREEN
  if (!isFolderLoaded) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
        <CompatibilityBanner report={compatReport} />
        <div className="flex-1 flex flex-col items-center justify-center p-4 sm:p-6">
          <div className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-[var(--shadow-elevated)] overflow-hidden text-left">
            <div className="h-1.5 bg-[#0F766E]" />

          {/* Header bar */}
          <div className="px-5 py-4 sm:px-7 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#0F766E] text-white flex items-center justify-center shrink-0">
                <Activity className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="font-display font-bold text-sm text-[#172B3A] leading-none">MEDFORM OS</p>
                <p className="text-xs text-[#64748B] font-mono truncate mt-1">{user.email}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="min-h-[40px] px-3 py-2 inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-red-50 hover:border-red-200 text-xs font-semibold text-[#64748B] hover:text-red-600 transition-colors cursor-pointer shrink-0"
              title="Đăng xuất tài khoản Google"
            >
              <LogOut className="h-4 w-4" />
              <span>Đăng xuất</span>
            </button>
          </div>

          <div className="p-5 sm:p-7 space-y-5">
            <div className="space-y-1">
              <h2 className="font-display font-bold text-lg sm:text-xl text-[#172B3A]">
                Liên kết thư mục Google Drive
              </h2>
              <p className="text-xs sm:text-sm text-[#64748B] leading-relaxed">
                Chọn thư mục chứa các biểu mẫu khảo sát y tế (hệ thống tự động quét cả các thư mục con bên trong).
              </p>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#172B3A] block">
                Cây thư mục Google Drive
              </label>
              <FolderTree
                folders={folders}
                selectedFolderId={selectedFolderId}
                onSelectFolder={(id, name) => {
                  setSelectedFolderId(id);
                  setSelectedFolderName(name);
                }}
              />
            </div>

            {folders.length === 0 && (
              <div className="bg-amber-50 rounded-xl p-3.5 border border-amber-200 text-xs text-amber-800 flex items-start gap-2.5">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                <p className="leading-relaxed">
                  Không tìm thấy thư mục nào trên Google Drive. Vui lòng tạo thư mục trên Google Drive rồi tải lại trang.
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => handleConnectFolder()}
              disabled={!selectedFolderId || isConnectingFolder}
              className="w-full min-h-[48px] flex items-center justify-center gap-2 bg-[#0F766E] hover:bg-[#0D5E58] disabled:bg-slate-100 disabled:text-slate-400 text-white rounded-xl px-5 py-3 text-sm font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              {isConnectingFolder ? (
                <>
                  <RefreshCw className="h-4.5 w-4.5 animate-spin" />
                  <span>Đang quét biểu mẫu &amp; dữ liệu liên kết...</span>
                </>
              ) : (
                <>
                  <FolderSync className="h-4.5 w-4.5" />
                  <span>Nạp Dữ liệu Thư mục</span>
                </>
              )}
            </button>
          </div>
        </div>
        </div>
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </div>
    );
  }

  const filteredForms = forms.filter(form => {
    const term = searchTerm.toLowerCase().trim();
    const matchesSearch = !term ||
                          form.title.toLowerCase().includes(term) ||
                          form.id.toLowerCase().includes(term) ||
                          (form.folderPath || '').toLowerCase().includes(term);

    const matchesAccepting = !showOnlyAcceptingResponses || form.isAcceptingResponses;

    return matchesSearch && matchesAccepting;
  });

  const totalResponsesCount = forms.reduce((acc, f) => acc + f.responsesCount, 0);
  const acceptingFormsCount = forms.filter(f => f.isAcceptingResponses).length;
  const closedFormsCount = forms.length - acceptingFormsCount;

  // MAIN RUNNING APP WORKSPACE
  return (
    <div className="min-h-screen md:h-screen md:overflow-hidden bg-[#F8FAFC] flex flex-col md:flex-row font-sans text-[#172B3A]">

      {/* 1. Mobile Header (shown only on mobile screen widths) */}
      <header className="md:hidden bg-white border-b border-slate-200 px-3.5 py-2.5 flex items-center justify-between gap-2 sticky top-0 z-30">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 bg-[#0F766E] text-white rounded-xl flex items-center justify-center shrink-0">
            <Activity className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0 text-left">
            <h1 className="font-display font-bold text-sm text-[#172B3A] tracking-tight leading-none truncate">
              MEDFORM OS
            </h1>
            <p className="text-[11px] text-[#64748B] truncate mt-1">
              {selectedFolderName || 'Quản lý biểu mẫu y tế'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <PWAInstallButton variant="header-mobile" />
          <button
            type="button"
            onClick={() => handleConnectFolder()}
            disabled={isConnectingFolder}
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white text-[#64748B] hover:text-[#0F766E] hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
            title="Làm mới dữ liệu thư mục"
            aria-label="Làm mới dữ liệu thư mục"
          >
            <RefreshCw className={`h-4.5 w-4.5 ${isConnectingFolder ? 'animate-spin text-[#0F766E]' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 text-[#172B3A] transition-colors cursor-pointer"
            title="Mở menu điều khiển"
            aria-label="Mở menu điều khiển"
          >
            <Menu className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* 2. Responsive Collapsible Sidebar */}
      <aside
        className={`
          fixed md:relative top-0 left-0 z-40 md:z-20
          h-dvh-safe md:h-full shrink-0
          bg-[#101B2D] border-r border-slate-800/80 text-slate-200
          flex flex-col justify-between
          transition-[transform,width] duration-200 ease-out
          ${sidebarCollapsed ? 'w-72 md:w-[76px]' : showSidebarFolderTree ? 'w-[320px] max-w-[92vw] md:w-80' : 'w-72 md:w-64'}
          ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}
        `}
      >
        <div className={`flex flex-col flex-1 min-h-0 overflow-y-auto scrollbar-none ${sidebarCollapsed ? 'p-3 space-y-4' : 'p-4 sm:p-5 space-y-5'}`}>
          {/* Top Brand Row + Mobile Close / Desktop Collapse */}
          <div className={`flex items-center ${sidebarCollapsed ? 'justify-center md:flex-col md:gap-2.5' : 'justify-between gap-2'}`}>
            <div className={`flex items-center gap-3 min-w-0 ${sidebarCollapsed ? 'md:justify-center' : ''}`}>
              <div className="w-9 h-9 bg-[#0F766E] text-white rounded-xl flex items-center justify-center shrink-0">
                <Activity className="h-5 w-5" />
              </div>
              <div className={`min-w-0 text-left ${sidebarCollapsed ? 'md:hidden' : ''}`}>
                <h1 className="font-display font-bold text-sm text-white tracking-tight leading-none truncate">
                  MEDFORM OS
                </h1>
                <span className="text-[11px] text-[#5EEAD4] font-medium block mt-1 truncate">
                  Biểu mẫu &amp; Bảo mật Y tế
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="md:hidden min-w-[40px] min-h-[40px] inline-flex items-center justify-center hover:bg-slate-800 text-slate-400 hover:text-white rounded-xl transition-colors cursor-pointer"
              aria-label="Đóng menu"
            >
              <X className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={() => setSidebarCollapsed(prev => !prev)}
              className="hidden md:inline-flex w-8 h-8 items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
              title={sidebarCollapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
              aria-label={sidebarCollapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
            >
              {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>
          </div>

          {/* Active Folder Card */}
          {sidebarCollapsed ? (
            <button
              type="button"
              onClick={() => {
                setSidebarCollapsed(false);
                setPendingFolderId(selectedFolderId);
                setPendingFolderName(selectedFolderName);
                setShowSidebarFolderTree(true);
              }}
              className="hidden md:flex w-full h-11 items-center justify-center rounded-xl bg-slate-800/80 hover:bg-[#0F766E] text-slate-300 hover:text-white transition-colors cursor-pointer"
              title={`Thư mục: ${selectedFolderName || 'Chưa chọn'} (Nhấn để chuyển thư mục)`}
            >
              <FolderSync className="h-4.5 w-4.5" />
            </button>
          ) : null}

          <div className={`bg-slate-900/80 border border-slate-800 rounded-xl p-3.5 space-y-2.5 text-left ${sidebarCollapsed ? 'md:hidden' : ''}`}>
            <div className="flex items-center justify-between gap-2 text-slate-400">
              <div className="flex items-center gap-2 min-w-0">
                <Folder className="h-3.5 w-3.5 text-[#14B8A6] shrink-0" />
                <span className="text-[11px] font-semibold text-slate-400 truncate">Hồ sơ khảo sát chính</span>
              </div>
              {showSidebarFolderTree && (
                <button
                  type="button"
                  onClick={handleCancelFolderSwitch}
                  className="w-6 h-6 rounded-md inline-flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
                  title="Đóng cây thư mục"
                  aria-label="Đóng cây thư mục"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <div className="space-y-0.5 min-w-0">
              <p className="text-xs font-bold text-white leading-snug truncate" title={selectedFolderName}>
                {selectedFolderName || 'Chưa đồng bộ'}
              </p>
              <p className="text-[11px] text-slate-500 font-mono truncate">
                ID: {selectedFolderId ? `${selectedFolderId.substring(0, 14)}...` : '—'}
              </p>
            </div>
            <button
              type="button"
              onClick={handleToggleSidebarFolderTree}
              className={`w-full min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                showSidebarFolderTree
                  ? 'bg-[#0F766E]/25 border border-[#14B8A6]/40 text-[#5EEAD4] hover:bg-[#0F766E]/35'
                  : 'bg-slate-800 hover:bg-[#0F766E] text-slate-200 hover:text-white'
              }`}
              title={showSidebarFolderTree ? 'Ẩn cây thư mục Drive' : 'Mở cây thư mục Drive ngay trong menu'}
            >
              <FolderSync className="h-3.5 w-3.5" />
              <span>{showSidebarFolderTree ? 'Ẩn cây thư mục' : 'Chuyển thư mục'}</span>
            </button>

            {showSidebarFolderTree && (
              <div className="pt-2.5 mt-1 border-t border-slate-800 space-y-2.5">
                <FolderTree
                  variant="dark"
                  folders={folders}
                  selectedFolderId={pendingFolderId || selectedFolderId}
                  onSelectFolder={(id, name) => {
                    setPendingFolderId(id);
                    setPendingFolderName(name);
                  }}
                />

                {pendingFolderId && pendingFolderId !== selectedFolderId ? (
                  <p className="text-[11px] text-[#5EEAD4] leading-snug px-0.5">
                    Đã chọn thư mục mới:{' '}
                    <span className="font-semibold text-white">{pendingFolderName}</span>. Danh sách bên phải sẽ giữ nguyên cho đến khi xác nhận.
                  </p>
                ) : (
                  <p className="text-[11px] text-slate-400 leading-snug px-0.5">
                    Chọn một thư mục khác trên cây rồi nhấn xác nhận để nạp biểu mẫu mới.
                  </p>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCancelFolderSwitch}
                    disabled={isConnectingFolder}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    onClick={() => handleConnectFolder(pendingFolderId, pendingFolderName)}
                    disabled={!pendingFolderId || pendingFolderId === selectedFolderId || isConnectingFolder}
                    className="flex-1 min-h-[36px] px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D5E58] disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed inline-flex items-center justify-center gap-1.5"
                  >
                    {isConnectingFolder ? (
                      <>
                        <RefreshCw className="h-3.5 w-3.5 animate-spin shrink-0" />
                        <span>Đang tải...</span>
                      </>
                    ) : (
                      <>
                        <FolderSync className="h-3.5 w-3.5 shrink-0" />
                        <span>Xác nhận tải Form</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Navigation Menu */}
          <div className="space-y-4 text-left">
            <div className="space-y-1">
              {!sidebarCollapsed && (
                <span className="text-[11px] font-semibold text-slate-500 px-2 block mb-1.5">
                  Quản lý &amp; Giám sát
                </span>
              )}
              <nav className="space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('dashboard');
                    setActiveFormForResponses(null);
                    setMobileMenuOpen(false);
                  }}
                  title="Bảng vận hành"
                  className={`w-full min-h-[44px] flex items-center ${sidebarCollapsed ? 'md:justify-center md:px-0 justify-between px-3.5' : 'justify-between px-3.5'} py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === 'dashboard' && !activeFormForResponses
                      ? 'bg-[#0F766E] text-white'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <LayoutDashboard className="h-4 w-4 shrink-0" />
                    <span className={`truncate ${sidebarCollapsed ? 'md:hidden' : ''}`}>Bảng vận hành</span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold tabular-nums leading-none shrink-0 ${
                      sidebarCollapsed ? 'md:hidden' : ''
                    } ${
                      activeTab === 'dashboard' && !activeFormForResponses
                        ? 'bg-white/15 text-white'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {totalResponsesCount}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('forms');
                    setActiveFormForResponses(null);
                    setMobileMenuOpen(false);
                  }}
                  title="Hệ thống biểu mẫu"
                  className={`w-full min-h-[44px] flex items-center ${sidebarCollapsed ? 'md:justify-center md:px-0 justify-between px-3.5' : 'justify-between px-3.5'} py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === 'forms' && !activeFormForResponses
                      ? 'bg-[#0F766E] text-white'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Grid className="h-4 w-4 shrink-0" />
                    <span className={`truncate ${sidebarCollapsed ? 'md:hidden' : ''}`}>Hệ thống biểu mẫu</span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold tabular-nums leading-none shrink-0 ${
                      sidebarCollapsed ? 'md:hidden' : ''
                    } ${
                      activeTab === 'forms' && !activeFormForResponses
                        ? 'bg-white/15 text-white'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {forms.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('exam');
                    setActiveFormForResponses(null);
                    setMobileMenuOpen(false);
                  }}
                  title="Thi trực tuyến"
                  className={`w-full min-h-[44px] flex items-center ${sidebarCollapsed ? 'md:justify-center md:px-0 justify-between px-3.5' : 'justify-between px-3.5'} py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === 'exam' && !activeFormForResponses
                      ? 'bg-[#0F766E] text-white'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <GraduationCap className="h-4 w-4 shrink-0" />
                    <span className={`truncate ${sidebarCollapsed ? 'md:hidden' : ''}`}>Thi trực tuyến</span>
                  </div>
                  <ChevronRight className={`h-3.5 w-3.5 opacity-60 shrink-0 ${sidebarCollapsed ? 'md:hidden' : ''}`} />
                </button>
              </nav>
            </div>

            <div className="space-y-1">
              {!sidebarCollapsed && (
                <span className="text-[11px] font-semibold text-slate-500 px-2 block mb-1.5">
                  Tự động hóa
                </span>
              )}
              <nav className="space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('docx');
                    setActiveFormForResponses(null);
                    setMobileMenuOpen(false);
                  }}
                  title="Tạo Form từ Word"
                  className={`w-full min-h-[44px] flex items-center ${sidebarCollapsed ? 'md:justify-center md:px-0 justify-between px-3.5' : 'justify-between px-3.5'} py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === 'docx' && !activeFormForResponses
                      ? 'bg-[#0F766E] text-white'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileText className="h-4 w-4 shrink-0" />
                    <span className={`truncate ${sidebarCollapsed ? 'md:hidden' : ''}`}>Tạo Form từ Word</span>
                  </div>
                  <ChevronRight className={`h-3.5 w-3.5 opacity-60 shrink-0 ${sidebarCollapsed ? 'md:hidden' : ''}`} />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('batch');
                    setActiveFormForResponses(null);
                    setMobileMenuOpen(false);
                  }}
                  title="Tự động điền nhiều Form"
                  className={`w-full min-h-[44px] flex items-center ${sidebarCollapsed ? 'md:justify-center md:px-0 justify-between px-3.5' : 'justify-between px-3.5'} py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === 'batch' && !activeFormForResponses
                      ? 'bg-[#0F766E] text-white'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Workflow className="h-4 w-4 shrink-0" />
                    <span className={`truncate ${sidebarCollapsed ? 'md:hidden' : ''}`}>Tự động điền nhiều Form</span>
                  </div>
                  <ChevronRight className={`h-3.5 w-3.5 opacity-60 shrink-0 ${sidebarCollapsed ? 'md:hidden' : ''}`} />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('guide');
                    setActiveFormForResponses(null);
                    setMobileMenuOpen(false);
                  }}
                  title="Cấu hình Apps Script"
                  className={`w-full min-h-[44px] flex items-center ${sidebarCollapsed ? 'md:justify-center md:px-0 justify-between px-3.5' : 'justify-between px-3.5'} py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === 'guide' && !activeFormForResponses
                      ? 'bg-[#0F766E] text-white'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Code2 className="h-4 w-4 shrink-0" />
                    <span className={`truncate ${sidebarCollapsed ? 'md:hidden' : ''}`}>Cấu hình Apps Script</span>
                  </div>
                  <ChevronRight className={`h-3.5 w-3.5 opacity-60 shrink-0 ${sidebarCollapsed ? 'md:hidden' : ''}`} />
                </button>
              </nav>

              <div className="pt-3 mt-2 border-t border-slate-800/70">
                <PWAInstallButton
                  variant="sidebar"
                  sidebarCollapsed={sidebarCollapsed}
                  onAction={() => setMobileMenuOpen(false)}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Sidebar Footer: Active user + Logout */}
        <div className={`p-3.5 border-t border-slate-800/80 bg-slate-950/35 flex items-center ${sidebarCollapsed ? 'md:justify-center justify-between' : 'justify-between gap-2'} shrink-0`}>
          <div className={`min-w-0 flex-1 text-left ${sidebarCollapsed ? 'md:hidden' : ''}`}>
            <p className="text-xs text-white font-semibold truncate">
              {user.displayName || 'Tài khoản quản trị'}
            </p>
            <p className="text-[11px] text-[#5EEAD4] font-mono truncate mt-0.5" title={user.email}>
              {user.email}
            </p>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center hover:bg-slate-800 text-slate-400 hover:text-red-400 rounded-xl transition-colors cursor-pointer shrink-0"
            title="Đăng xuất tài khoản Google"
            aria-label="Đăng xuất tài khoản Google"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </aside>

      {/* Mobile Menu Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 bg-[#101B2D]/60 backdrop-blur-3xs z-30 md:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* 3. Right Side Workspace Content Area */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 md:h-full md:overflow-hidden">

        {/* Desktop Header */}
        <header className="hidden md:flex bg-white border-b border-slate-200 py-3.5 px-6 lg:px-8 shrink-0 items-center justify-between gap-4 z-10">
          <div className="text-left min-w-0">
            <div className="text-xs text-[#64748B] flex items-center gap-1.5 min-w-0">
              <span>MEDFORM OS</span>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              {activeFormForResponses ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveFormForResponses(null);
                      handleConnectFolder();
                    }}
                    className="hover:text-[#0F766E] transition-colors cursor-pointer shrink-0"
                  >
                    Hệ thống biểu mẫu
                  </button>
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span className="text-[#0F766E] font-semibold truncate">{activeFormForResponses.title}</span>
                </>
              ) : (
                <span className="text-[#0F766E] font-semibold truncate">
                  {activeTab === 'forms' && 'Hệ thống biểu mẫu'}
                  {activeTab === 'dashboard' && 'Bảng vận hành'}
                  {activeTab === 'exam' && 'Thi trực tuyến'}
                  {activeTab === 'batch' && 'Tự động điền nhiều Form'}
                  {activeTab === 'docx' && 'Tạo Form từ Word'}
                  {activeTab === 'guide' && 'Cấu hình Apps Script'}
                </span>
              )}
            </div>
            <h2 className="font-display text-lg font-bold text-[#172B3A] tracking-tight truncate mt-0.5">
              {activeFormForResponses
                ? 'Quản lý & xét duyệt phản hồi'
                : activeTab === 'forms'
                ? 'Hồ sơ toàn bộ biểu mẫu khảo sát'
                : activeTab === 'dashboard'
                ? 'Thống kê chỉ số vận hành y tế'
                : activeTab === 'exam'
                ? 'Chế độ Thi trực tuyến (Online Exam Mode)'
                : activeTab === 'batch'
                ? 'Tự động điền nhiều biểu mẫu liên tiếp'
                : activeTab === 'docx'
                ? 'Tạo Google Form tự động từ Word'
                : 'Cấu hình Apps Script Proxy'}
            </h2>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <MedBadge variant="teal" icon={<Folder className="h-3.5 w-3.5" />}>
              <span className="max-w-[180px] truncate">{selectedFolderName}</span>
            </MedBadge>
            <button
              type="button"
              onClick={() => handleConnectFolder()}
              disabled={isConnectingFolder}
              className="min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#172B3A] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              title="Quét lại toàn bộ thư mục và cập nhật số lượng phản hồi"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-[#0F766E] ${isConnectingFolder ? 'animate-spin' : ''}`} />
              <span>{isConnectingFolder ? 'Đang đồng bộ...' : 'Làm mới dữ liệu'}</span>
            </button>
          </div>
        </header>

        {/* Independent Right-Side Scroll Container */}
        <div className="flex-1 min-h-0 md:overflow-y-auto scrollbar-thin">
          {/* Browser / Device Compatibility Banner (Non-blocking) */}
          <CompatibilityBanner report={compatReport} />

          {/* Content Wrapper */}
          <main className="flex-1 p-3.5 sm:p-5 lg:p-8 max-w-7xl w-full mx-auto">
          {activeFormForResponses ? (
            isFetchingResponses ? (
              <div className="py-20 flex flex-col items-center justify-center bg-white rounded-2xl border border-slate-200 shadow-[var(--shadow-card)] text-center px-4">
                <Loader2 className="h-9 w-9 text-[#0F766E] animate-spin" />
                <p className="font-sans text-sm font-semibold text-[#172B3A] mt-4">
                  Đang tải dữ liệu phản hồi từ Google Sheets &amp; Forms...
                </p>
              </div>
            ) : (
              <ErrorBoundary
                variant="section"
                sectionName="Danh sách phản hồi"
                onResetSection={() => setActiveFormForResponses(null)}
              >
                <Suspense fallback={<ModuleLoadingFallback label="Đang khởi tạo trình xem phản hồi..." />}>
                  <ResponsesList
                    form={activeFormForResponses}
                    responses={formResponsesList}
                    headers={formResponsesHeaders}
                    rawRows={formResponsesRows}
                    onBack={() => {
                      setActiveFormForResponses(null);
                      handleConnectFolder();
                    }}
                    onRefresh={() => handleViewResponses(activeFormForResponses)}
                    onDeleteResponse={handleDeleteResponse}
                    onDeleteMultipleResponses={handleDeleteMultipleResponses}
                    isDeleting={isDeletingResponse}
                    onDeleteAllResponses={handleDeleteAllResponses}
                    isDeletingAll={isDeletingAll}
                  />
                </Suspense>
              </ErrorBoundary>
            )
          ) : (
            <div className="space-y-6">
              {activeTab === 'forms' && (
                <div className="space-y-5 text-left">
                  {/* Compact Quick Summary Strip */}
                  <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
                    <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 shadow-[var(--shadow-card)]">
                      <p className="text-[11px] sm:text-xs font-medium text-[#64748B] truncate">Tổng biểu mẫu</p>
                      <p className="text-lg sm:text-2xl font-bold text-[#172B3A] font-mono tabular-nums mt-1">
                        {forms.length}
                      </p>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 shadow-[var(--shadow-card)]">
                      <p className="text-[11px] sm:text-xs font-medium text-emerald-700 truncate">Đang nhận tin</p>
                      <p className="text-lg sm:text-2xl font-bold text-emerald-700 font-mono tabular-nums mt-1">
                        {acceptingFormsCount}
                      </p>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 shadow-[var(--shadow-card)]">
                      <p className="text-[11px] sm:text-xs font-medium text-red-700 truncate">Đã tạm khóa</p>
                      <p className="text-lg sm:text-2xl font-bold text-red-700 font-mono tabular-nums mt-1">
                        {closedFormsCount}
                      </p>
                    </div>
                  </div>

                  {/* Toolbar: Title + Filter & Search */}
                  <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-[var(--shadow-card)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <h3 className="font-display text-base sm:text-lg font-bold text-[#172B3A]">
                        Danh sách biểu mẫu trong thư mục
                      </h3>
                      <p className="text-xs text-[#64748B] leading-relaxed">
                        Thư mục đang liên kết: <span className="font-semibold text-[#172B3A]">{selectedFolderName}</span> · Cấu hình hẹn giờ (UTC+7), giới hạn lượt và quyền truy cập từng phiếu.
                      </p>
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
                      <div className="inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200">
                        <button
                          type="button"
                          onClick={() => setShowOnlyAcceptingResponses(false)}
                          className={`flex-1 sm:flex-initial min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                            !showOnlyAcceptingResponses
                              ? 'bg-white text-[#172B3A] shadow-xs'
                              : 'text-[#64748B] hover:text-[#172B3A]'
                          }`}
                        >
                          Tất cả ({forms.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowOnlyAcceptingResponses(true)}
                          className={`flex-1 sm:flex-initial min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap inline-flex items-center justify-center gap-1.5 ${
                            showOnlyAcceptingResponses
                              ? 'bg-white text-[#0F766E] shadow-xs'
                              : 'text-[#64748B] hover:text-[#172B3A]'
                          }`}
                        >
                          {showOnlyAcceptingResponses ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5 opacity-60" />}
                          <span>Đang mở ({acceptingFormsCount})</span>
                        </button>
                      </div>

                      <div className="relative w-full sm:w-64">
                        <Search className="h-4 w-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          placeholder="Tìm biểu mẫu, ID, thư mục..."
                          value={searchTerm}
                          onChange={(e) => setSearchTerm(e.target.value)}
                          className="w-full min-h-[44px] pl-10 pr-9 py-2 bg-slate-50 focus:bg-white border border-slate-200 rounded-xl text-xs font-medium text-[#172B3A] placeholder:text-slate-400 focus:ring-2 focus:ring-[#0F766E]/15 focus:border-[#0F766E] outline-none transition-colors"
                        />
                        {searchTerm && (
                          <button
                            type="button"
                            onClick={() => setSearchTerm('')}
                            className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-red-600 cursor-pointer"
                            title="Xóa từ khóa tìm kiếm"
                            aria-label="Xóa từ khóa tìm kiếm"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {forms.length === 0 ? (
                    <MedEmptyState
                      icon={<Folder className="h-6 w-6" />}
                      title="Thư mục chưa có Google Form nào"
                      description={`Thư mục "${selectedFolderName}" và các thư mục con hiện chưa chứa biểu mẫu Google Form nào. Bạn có thể tạo ngay biểu mẫu mới từ file Word hoặc chọn thư mục khác.`}
                      action={
                        <>
                          <button
                            type="button"
                            onClick={() => setActiveTab('docx')}
                            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 bg-[#0F766E] hover:bg-[#0D5E58] text-white rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                          >
                            <Sparkles className="h-4 w-4" />
                            <span>Tạo Form từ Word</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSidebarCollapsed(false);
                              setPendingFolderId(selectedFolderId);
                              setPendingFolderName(selectedFolderName);
                              setShowSidebarFolderTree(true);
                              setMobileMenuOpen(true);
                            }}
                            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 border border-slate-200 hover:bg-slate-50 text-[#172B3A] bg-white rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                          >
                            <FolderSync className="h-4 w-4" />
                            <span>Chọn thư mục khác</span>
                          </button>
                        </>
                      }
                    />
                  ) : filteredForms.length === 0 ? (
                    <MedEmptyState
                      icon={<Search className="h-6 w-6" />}
                      title="Không tìm thấy biểu mẫu phù hợp"
                      description={
                        searchTerm && showOnlyAcceptingResponses
                          ? `Không có phiếu khảo sát nào khớp với từ khóa "${searchTerm}" và đang nhận phản hồi.`
                          : searchTerm
                          ? `Không có phiếu khảo sát nào khớp với từ khóa "${searchTerm}".`
                          : 'Hiện không có biểu mẫu nào đang mở nhận phản hồi trong thư mục này.'
                      }
                      action={
                        <>
                          {searchTerm && (
                            <button
                              type="button"
                              onClick={() => setSearchTerm('')}
                              className="min-h-[42px] px-4 py-2 border border-slate-200 hover:bg-slate-50 text-[#172B3A] bg-white rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                            >
                              Xóa từ khóa
                            </button>
                          )}
                          {showOnlyAcceptingResponses && (
                            <button
                              type="button"
                              onClick={() => setShowOnlyAcceptingResponses(false)}
                              className="min-h-[42px] px-4 py-2 border border-slate-200 hover:bg-slate-50 text-[#172B3A] bg-white rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                            >
                              Hiển thị tất cả biểu mẫu
                            </button>
                          )}
                        </>
                      }
                    />
                  ) : (
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,310px),1fr))] gap-4 sm:gap-5">
                      {filteredForms.map(form => (
                        <FormCard
                          key={form.id}
                          form={form}
                          onOpenSettings={(f) => setActiveFormForSettings(f)}
                          onOpenResponses={(f) => handleViewResponses(f)}
                          onToggleStatus={handleToggleFormStatus}
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'dashboard' && (
                <ErrorBoundary
                  variant="section"
                  sectionName="Bảng vận hành"
                  onResetSection={() => setActiveTab('forms')}
                >
                  <Suspense fallback={<ModuleLoadingFallback label="Đang tải bảng thống kê vận hành..." />}>
                    <Dashboard
                      forms={forms}
                      folderName={selectedFolderName}
                      folderId={selectedFolderId}
                      token={token || undefined}
                      knownFolders={folders}
                      notifications={notifications}
                      onMarkNotificationRead={(id) => {
                        setNotifications(prev => prev.map(n => n.id === id ? { ...n, read: true } : n));
                      }}
                      onClearNotifications={() => setNotifications([])}
                      globalAppsScriptUrl={globalAppsScriptUrl}
                      onResponsesDeleted={(deletedByForm) => {
                        setForms((prev) =>
                          prev.map((f) => {
                            const dec = deletedByForm[f.id] || 0;
                            if (dec <= 0) return f;
                            return { ...f, responsesCount: Math.max(0, f.responsesCount - dec) };
                          })
                        );
                      }}
                    />
                  </Suspense>
                </ErrorBoundary>
              )}

              {activeTab === 'guide' && (
                <div className="text-left">
                  <ErrorBoundary
                    variant="section"
                    sectionName="Cấu hình Apps Script"
                    onResetSection={() => setActiveTab('forms')}
                  >
                    <Suspense fallback={<ModuleLoadingFallback label="Đang tải cấu hình Apps Script..." />}>
                      <AppsScriptGuide
                        folderId={selectedFolderId || ''}
                        folderName={selectedFolderName || ''}
                        globalAppsScriptUrl={globalAppsScriptUrl}
                        setGlobalAppsScriptUrl={setGlobalAppsScriptUrl}
                        onSaveGlobalAppsScript={handleSaveGlobalAppsScript}
                        isSavingGlobalAppsScript={isSavingGlobalAppsScript}
                      />
                    </Suspense>
                  </ErrorBoundary>
                </div>
              )}

              {activeTab === 'docx' && (
                <div className="text-left">
                  <ErrorBoundary
                    variant="section"
                    sectionName="Tạo Form từ Word"
                    onResetSection={() => setActiveTab('forms')}
                  >
                    <Suspense fallback={<ModuleLoadingFallback label="Đang nạp bộ đọc tài liệu Word (.docx)..." />}>
                      <WordToFormCreator
                        token={token || ''}
                        folderId={selectedFolderId || ''}
                        folderName={selectedFolderName || ''}
                        globalAppsScriptUrl={globalAppsScriptUrl}
                        onSuccess={() => {
                          setActiveTab('forms');
                          handleConnectFolder();
                        }}
                      />
                    </Suspense>
                  </ErrorBoundary>
                </div>
              )}

              {activeTab === 'exam' && (
                <div className="text-left">
                  <ErrorBoundary
                    variant="section"
                    sectionName="Thi trực tuyến"
                    onResetSection={() => setActiveTab('forms')}
                  >
                    <Suspense fallback={<ModuleLoadingFallback label="Đang tải module Thi trực tuyến..." />}>
                      <ExamModule
                        forms={forms}
                        token={token || ''}
                        folderId={selectedFolderId || ''}
                        folderName={selectedFolderName || ''}
                        userEmail={user?.email || ''}
                        globalAppsScriptUrl={globalAppsScriptUrl}
                        onOpenAppsScriptGuide={() => setActiveTab('guide')}
                        onToast={showToast}
                      />
                    </Suspense>
                  </ErrorBoundary>
                </div>
              )}

              {activeTab === 'batch' && (
                <div className="text-left">
                  <ErrorBoundary
                    variant="section"
                    sectionName="Tự động điền nhiều Form"
                    onResetSection={() => setActiveTab('forms')}
                  >
                    <Suspense fallback={<ModuleLoadingFallback label="Đang tải module Tự động điền nhiều Form..." />}>
                      <BatchAutomationModule
                        token={token || ''}
                        folderId={selectedFolderId || ''}
                        folderName={selectedFolderName || ''}
                        forms={forms}
                        globalAppsScriptUrl={globalAppsScriptUrl}
                        onNotify={showToast}
                        onOpenAppsScriptGuide={() => setActiveTab('guide')}
                        onReauthGoogle={handleRefreshGoogleToken}
                      />
                    </Suspense>
                  </ErrorBoundary>
                </div>
              )}
            </div>
          )}
          </main>
        </div>
      </div>

      {/* Settings Dialog Modal */}
      {activeFormForSettings && (
        <ErrorBoundary
          variant="section"
          sectionName="Cài đặt biểu mẫu"
          onResetSection={() => setActiveFormForSettings(null)}
        >
          <Suspense fallback={null}>
            <FormSettingsModal
              isOpen={!!activeFormForSettings}
              onClose={() => setActiveFormForSettings(null)}
              form={activeFormForSettings}
              onSave={handleSaveFormSettings}
              onToggleStatus={handleToggleFormStatus}
              token={token}
              globalAppsScriptUrl={globalAppsScriptUrl}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {/* Dismissible Mobile PWA Install Banner */}
      <PWAInstallButton variant="banner" />

      {/* Non-blocking System Toast Notifications */}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
  };

  return (
    <MotionConfig reducedMotion={compatReport.shouldReduceEffects ? 'always' : 'user'}>
      {renderAppView()}
      <OfflineIndicator />
    </MotionConfig>
  );
}
