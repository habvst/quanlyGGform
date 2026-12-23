/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { DriveFolder, GoogleFormInfo } from '../../types';
import { collectHospitalFormsDataset } from '../../lib/googleApi';
import {
  Step1CollectedResponsesSummary,
  collectNormalizedResponsesForRange,
  computeHospitalAnalytics,
  formatIctYmd,
  ictEndOfDayMs,
  ictStartOfDayMs,
  resolveDateRange,
  stripAccents,
} from '../../lib/hospitalAnalyticsEngine';
import {
  ALL_CHART_META,
  AiHospitalAnalysisResult,
  DateBasis,
  DateRangeBounds,
  DateRangePreset,
  HospitalAnalyticsFilter,
  HospitalChartId,
  HospitalDataset,
  HospitalReportConfig,
  NormalizedHospitalResponse,
  SavedHospitalReport,
  TrendGranularity,
} from '../../lib/hospitalAnalyticsTypes';
import {
  BatchDeleteProgress,
  BatchDeleteReport,
  executeBatchDeleteResponses,
} from '../../lib/batchDeleteResponses';
import { exportChartSvgToPngDataUrl } from '../../lib/chartExport';
import {
  exportHospitalReportDocx,
  exportHospitalReportExcel,
  exportHospitalReportPdf,
} from '../../lib/hospitalReportExporters';
import HospitalStepperHeader, { WorkflowStep } from './HospitalStepperHeader';
import Step1CollectPanel, { LiveScanProgress } from './Step1CollectPanel';
import Step2FilterSelectPanel, { Step2FilterState } from './Step2FilterSelectPanel';
import Step3ReportBuilderPanel, {
  REPORT_CONTENT_OPTIONS,
  REPORT_TYPE_OPTIONS,
} from './Step3ReportBuilderPanel';
import {
  BatchDeleteConfirmModal,
  BatchDeleteResultModal,
} from './BatchDeleteModals';

const SAVED_REPORTS_KEY = 'medform_hospital_reports_v1';
const REPORT_CONFIG_KEY = 'medform_hospital_report_config_v1';

interface HospitalAnalyticsPanelProps {
  token?: string;
  folderId?: string;
  folderName: string;
  knownFolders?: DriveFolder[];
  fallbackForms: GoogleFormInfo[];
  globalAppsScriptUrl?: string;
  onResponsesDeleted?: (deletedByForm: Record<string, number>) => void;
}

function buildFallbackDataset(
  forms: GoogleFormInfo[],
  folderId: string,
  folderName: string
): HospitalDataset {
  return {
    folderId,
    folderName,
    includeSubfolders: false,
    syncedAt: new Date().toISOString(),
    totalFormsScanned: forms.length,
    totalRawResponses: forms.reduce((s, f) => s + (f.rawRows?.length || 0), 0),
    forms: forms.map((f) => ({
      formId: f.id,
      title: f.title,
      description: f.description || '',
      folderPath: f.folderPath || '',
      isAcceptingResponses: f.isAcceptingResponses,
      linkedSheetId: f.linkedSheetId || null,
      source: f.headers && f.rawRows ? 'sheets_api' : 'none',
      syncStatus: f.rawRows && f.rawRows.length > 0 ? 'ok' : 'empty',
      headers: f.headers || [],
      rows: f.rawRows || [],
      responseIds: (f.rawRows || []).map((_, i) => `cached_${f.id}_${i}`),
      questions: f.questions || [],
      syncedAt: new Date().toISOString(),
      rawResponseCount: f.rawRows?.length || 0,
      duplicateRemovedCount: 0,
    })),
  };
}

function loadInitialReportConfig(): HospitalReportConfig {
  const defaults: HospitalReportConfig = {
    hospitalName: '',
    parentOrganization: '',
    includeNationalHeader: true,
    reportTitle: 'Báo cáo phân tích và đánh giá chất lượng hoạt động bệnh viện',
    reportCode: `BC-QLCL/${new Date().getFullYear()}`,
    departmentName: 'Phòng Quản lý Chất lượng',
    preparedBy: '',
    signerTitle: 'BAN GIÁM ĐỐC / LÃNH ĐẠO PHÊ DUYỆT',
    signerName: '',
    locationName: '',
    allowEmployeeBreakdown: false,
  };
  try {
    const raw = window.localStorage.getItem(REPORT_CONFIG_KEY);
    if (!raw) return defaults;
    return { ...defaults, ...JSON.parse(raw) };
  } catch {
    return defaults;
  }
}

function parseYmdToStartEnd(ymd: string, mode: 'start' | 'end'): number | null {
  const m = (ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  return mode === 'start' ? ictStartOfDayMs(y, mo, d) : ictEndOfDayMs(y, mo, d);
}

export const HospitalAnalyticsPanel: React.FC<HospitalAnalyticsPanelProps> = ({
  token,
  folderId,
  folderName,
  knownFolders,
  fallbackForms,
  globalAppsScriptUrl,
  onResponsesDeleted,
}) => {
  // Active 3-step workflow state
  const [activeStep, setActiveStep] = useState<WorkflowStep>(1);
  const [step3Tab, setStep3Tab] = useState<'config' | 'charts' | 'breakdown' | 'ai' | 'report' | 'history'>('config');

  // ---------- STEP 1: Date range & collection ----------
  const todayStr = useMemo(() => formatIctYmd(Date.now()), []);
  const monthAgoStr = useMemo(() => formatIctYmd(Date.now() - 29 * 86400000), []);
  const [preset, setPreset] = useState<DateRangePreset>('last_30_days');
  const [customStart, setCustomStart] = useState(monthAgoStr);
  const [customEnd, setCustomEnd] = useState(todayStr);
  const [dateBasis, setDateBasis] = useState<DateBasis>('submitted');
  // Match App.tsx folder loading behavior: forms commonly live inside subfolders
  const [includeSubfolders, setIncludeSubfolders] = useState(true);

  const [dataset, setDataset] = useState<HospitalDataset | null>(null);
  const [collectedSummary, setCollectedSummary] = useState<Step1CollectedResponsesSummary | null>(null);
  const [collectedRange, setCollectedRange] = useState<DateRangeBounds | null>(null);
  const [collectedKey, setCollectedKey] = useState<string>('');
  const [collectedAt, setCollectedAt] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<LiveScanProgress | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // ---------- STEP 2: Filter & selection ----------
  const [step2Filters, setStep2Filters] = useState<Step2FilterState>({
    searchTerm: '',
    selectedDepartments: [],
    selectedFormIds: [],
    emailQuery: '',
    evaluatorQuery: '',
    employeeQuery: '',
    narrowStart: monthAgoStr,
    narrowEnd: todayStr,
    sortOrder: 'desc',
  });
  const [selectedUids, setSelectedUids] = useState<Set<string>>(new Set());

  // ---------- Batch Deletion State (Step 2) ----------
  const [pendingDeleteItems, setPendingDeleteItems] = useState<NormalizedHospitalResponse[] | null>(null);
  const [isDeletingBatch, setIsDeletingBatch] = useState(false);
  const [deleteProgress, setDeleteProgress] = useState<BatchDeleteProgress | null>(null);
  const [deleteReport, setDeleteReport] = useState<BatchDeleteReport | null>(null);

  // ---------- STEP 3: Report builder & AI ----------
  const [selectedReportTypes, setSelectedReportTypes] = useState<string[]>(['comprehensive', 'quality_overall']);
  const [selectedContentSections, setSelectedContentSections] = useState<string[]>(
    REPORT_CONTENT_OPTIONS.map((o) => o.id)
  );
  const [includedCharts, setIncludedCharts] = useState<HospitalChartId[]>(
    ALL_CHART_META.map((c) => c.id)
  );
  const chartContainerRefs = useRef<Partial<Record<HospitalChartId, HTMLDivElement | null>>>({});
  const [granularity, setGranularity] = useState<TrendGranularity>('day');
  const [comparisonMode, setComparisonMode] =
    useState<HospitalAnalyticsFilter['comparisonMode']>('auto_previous');
  const [passThresholdInput, setPassThresholdInput] = useState('');

  const [reportConfig, setReportConfig] = useState<HospitalReportConfig>(loadInitialReportConfig);
  const [aiAnalysis, setAiAnalysis] = useState<AiHospitalAnalysisResult | null>(null);
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [regeneratingSection, setRegeneratingSection] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState<'word' | 'pdf' | null>(null);

  const [savedReports, setSavedReports] = useState<SavedHospitalReport[]>(() => {
    try {
      const raw = window.localStorage.getItem(SAVED_REPORTS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  // Persist report config preferences
  useEffect(() => {
    try {
      window.localStorage.setItem(REPORT_CONFIG_KEY, JSON.stringify(reportConfig));
    } catch {
      // Ignore quota errors
    }
  }, [reportConfig]);

  // Reset collected workflow cleanly when linked Drive folder changes
  const prevFolderIdRef = useRef(folderId);
  useEffect(() => {
    if (prevFolderIdRef.current !== folderId) {
      prevFolderIdRef.current = folderId;
      setDataset(null);
      setCollectedSummary(null);
      setCollectedRange(null);
      setCollectedKey('');
      setCollectedAt(null);
      setSelectedUids(new Set());
      setAiAnalysis(null);
      setActiveStep(1);
    }
  }, [folderId]);

  const activeDateRange = useMemo(
    () => resolveDateRange(preset, customStart, customEnd),
    [preset, customStart, customEnd]
  );

  // Detect the real min/max date span across all scanned responses so Step 1 can guide the user if chosen range has 0 rows
  const detectedDataSpan = useMemo<{ startDateStr: string; endDateStr: string; count: number } | null>(() => {
    if (!dataset || dataset.forms.length === 0) return null;
    const wideRange = resolveDateRange('custom', '2000-01-01', '2100-12-31');
    const allNorm = collectNormalizedResponsesForRange(dataset, wideRange, dateBasis).validResponses;
    if (allNorm.length === 0) return null;
    let minMs = Infinity;
    let maxMs = -Infinity;
    for (const r of allNorm) {
      if (r.effectiveDateMs === null) continue;
      if (r.effectiveDateMs < minMs) minMs = r.effectiveDateMs;
      if (r.effectiveDateMs > maxMs) maxMs = r.effectiveDateMs;
    }
    if (!Number.isFinite(minMs) || !Number.isFinite(maxMs)) return null;
    return {
      startDateStr: formatIctYmd(minMs),
      endDateStr: formatIctYmd(maxMs),
      count: allNorm.length,
    };
  }, [dataset, dateBasis]);

  const currentScanConfigKey = `${folderId || 'local'}::${includeSubfolders ? 'sub' : 'root'}::${dateBasis}::${activeDateRange.startDateStr}::${activeDateRange.endDateStr}`;
  const isRangeDirtySinceScan = Boolean(collectedKey && collectedKey !== currentScanConfigKey);

  // ---------- STEP 1 SCAN ACTION ----------
  const handleStartScan = async () => {
    setIsScanning(true);
    setScanError(null);
    setStatusNotice(null);
    setScanProgress({
      completed: 0,
      total: fallbackForms.length || 1,
      inProgress: 0,
      currentTitle: 'Đang kiểm tra danh sách biểu mẫu trong thư mục...',
      totalFoundResponses: 0,
      duplicateRemoved: 0,
      errorCount: 0,
    });

    try {
      let freshDataset: HospitalDataset;
      if (token && folderId) {
        freshDataset = await collectHospitalFormsDataset(token, folderId, folderName, {
          includeSubfolders,
          knownFolders,
          fallbackForms: fallbackForms.map((f) => ({
            id: f.id,
            title: f.title,
            linkedSheetId: f.linkedSheetId || null,
            folderPath: f.folderPath || '',
          })),
          concurrency: 4,
          onProgress: (p) => setScanProgress(p),
        });
        // Extra safety net: if Drive API returned 0 forms while App.tsx already holds loaded forms
        if (freshDataset.forms.length === 0 && fallbackForms.length > 0 && includeSubfolders) {
          freshDataset = buildFallbackDataset(fallbackForms, folderId, folderName);
        }
      } else {
        freshDataset = buildFallbackDataset(fallbackForms, folderId || 'current', folderName);
        setScanProgress({
          completed: freshDataset.totalFormsScanned,
          total: freshDataset.totalFormsScanned || 1,
          inProgress: 0,
          currentTitle: 'Hoàn tất tổng hợp dữ liệu sẵn có',
          totalFoundResponses: freshDataset.totalRawResponses,
          duplicateRemoved: 0,
          errorCount: 0,
        });
      }

      // Also enrich any form that returned 0 rows with no error from already-loaded fallback rows
      if (fallbackForms.length > 0) {
        const fbMap = new Map<string, GoogleFormInfo>(fallbackForms.map((f) => [f.id, f]));
        freshDataset = {
          ...freshDataset,
          forms: freshDataset.forms.map((f) => {
            const fb = fbMap.get(f.formId);
            if (f.rows.length === 0 && fb && fb.rawRows && fb.rawRows.length > 0 && fb.headers && fb.headers.length > 0) {
              return {
                ...f,
                source: 'sheets_api',
                syncStatus: 'ok',
                headers: fb.headers,
                rows: fb.rawRows,
                responseIds: fb.rawRows.map((_, i) => `cached_${f.formId}_${i}`),
                rawResponseCount: fb.rawRows.length,
              };
            }
            return f;
          }),
        };
      }

      const rangeSnapshot = resolveDateRange(preset, customStart, customEnd);
      const summary = collectNormalizedResponsesForRange(freshDataset, rangeSnapshot, dateBasis);

      setDataset(freshDataset);
      setCollectedRange(rangeSnapshot);
      setCollectedSummary(summary);
      setCollectedKey(currentScanConfigKey);
      setCollectedAt(new Date().toISOString());

      // Reset Step 2 filters & selections cleanly to match the new Step 1 range
      setStep2Filters({
        searchTerm: '',
        selectedDepartments: [],
        selectedFormIds: [],
        emailQuery: '',
        evaluatorQuery: '',
        employeeQuery: '',
        narrowStart: rangeSnapshot.startDateStr,
        narrowEnd: rangeSnapshot.endDateStr,
        sortOrder: 'desc',
      });
      setSelectedUids(new Set(summary.validResponses.map((r) => r.uid)));
      setAiAnalysis(null);
      setStep3Tab('config');

      setStatusNotice(
        `Đã quét ${summary.totalFormsScanned} biểu mẫu: tìm thấy ${summary.validResponses.length} phản hồi hợp lệ trong khoảng ${rangeSnapshot.label}.`
      );
    } catch (err: any) {
      setScanError(err?.message || 'Không thể thu thập phản hồi từ Google Drive / Forms.');
    } finally {
      setIsScanning(false);
    }
  };

  // ---------- STEP 2 FILTERING ----------
  const allCollectedResponses = collectedSummary?.validResponses || [];

  const filteredResponses = useMemo(() => {
    if (!collectedRange) return [];
    const termNorm = stripAccents(step2Filters.searchTerm);
    const emailNorm = stripAccents(step2Filters.emailQuery);
    const evaluatorNorm = stripAccents(step2Filters.evaluatorQuery);
    const employeeNorm = stripAccents(step2Filters.employeeQuery);
    const deptSet = new Set(step2Filters.selectedDepartments);
    const formSet = new Set(step2Filters.selectedFormIds);

    const nStartMs = parseYmdToStartEnd(step2Filters.narrowStart, 'start') ?? collectedRange.startMs;
    const nEndMs = parseYmdToStartEnd(step2Filters.narrowEnd, 'end') ?? collectedRange.endMs;
    const clampedStart = Math.max(collectedRange.startMs, Math.min(nStartMs, nEndMs));
    const clampedEnd = Math.min(collectedRange.endMs, Math.max(nStartMs, nEndMs));

    const result = allCollectedResponses.filter((r) => {
      if (deptSet.size > 0 && !deptSet.has(r.department)) return false;
      if (formSet.size > 0 && !formSet.has(r.formId)) return false;
      if (emailNorm && !stripAccents(r.respondentEmail).includes(emailNorm)) return false;
      if (evaluatorNorm && !stripAccents(r.evaluator).includes(evaluatorNorm)) return false;
      if (employeeNorm && !stripAccents(r.employee).includes(employeeNorm)) return false;
      if (r.effectiveDateMs !== null && (r.effectiveDateMs < clampedStart || r.effectiveDateMs > clampedEnd)) {
        return false;
      }
      if (termNorm) {
        const contentBlob = Object.values(r.answersByHeader).join(' ');
        const haystack = stripAccents(
          `${r.formTitle} ${r.department} ${r.respondentEmail} ${r.evaluator} ${r.employee} ${contentBlob}`
        );
        if (!haystack.includes(termNorm)) return false;
      }
      return true;
    });

    result.sort((a, b) =>
      step2Filters.sortOrder === 'desc'
        ? (b.effectiveDateMs || 0) - (a.effectiveDateMs || 0)
        : (a.effectiveDateMs || 0) - (b.effectiveDateMs || 0)
    );
    return result;
  }, [allCollectedResponses, collectedRange, step2Filters]);

  // Strict intersection: ONLY responses both checked AND inside active filter enter Step 3
  const selectedFilteredResponses = useMemo(
    () => filteredResponses.filter((r) => selectedUids.has(r.uid)),
    [filteredResponses, selectedUids]
  );

  const selectedInFilterUids = useMemo(
    () => selectedFilteredResponses.map((r) => r.uid),
    [selectedFilteredResponses]
  );

  const selectedOutsideFilterCount = Math.max(0, selectedUids.size - selectedInFilterUids.length);

  // Derived summary metadata for Step 3
  const step3Meta = useMemo(() => {
    const depts = new Set<string>();
    const formIds = new Set<string>();
    const formTitles = new Set<string>();
    const evaluators = new Set<string>();
    const employees = new Set<string>();
    selectedFilteredResponses.forEach((r) => {
      depts.add(r.department);
      formIds.add(r.formId);
      formTitles.add(r.formTitle);
      if (r.evaluator) evaluators.add(r.evaluator);
      if (r.employee) employees.add(r.employee);
    });
    return {
      departments: Array.from(depts).sort((a, b) => a.localeCompare(b, 'vi')),
      formIds: Array.from(formIds),
      formTitles: Array.from(formTitles),
      evaluatorCount: evaluators.size,
      employeeCount: employees.size,
    };
  }, [selectedFilteredResponses]);

  // Clear AI analysis whenever the Step 2 selection changes so stale reports are never confused with new inputs
  const handleUpdateSelectedUids = (next: Set<string>) => {
    setSelectedUids(next);
    setAiAnalysis(null);
  };

  // ---------- STEP 3 DETERMINISTIC ANALYTICS (Strictly locked to Step 2 selection) ----------
  const step3Filter: HospitalAnalyticsFilter | null = useMemo(() => {
    if (!collectedRange) return null;
    const parsedThresh = Number(passThresholdInput);
    return {
      selectedFormIds: step3Meta.formIds,
      dateRange: collectedRange,
      dateBasis,
      aggregationMode: 'all',
      departmentFilter: 'all',
      granularity,
      passThresholdPercent:
        passThresholdInput.trim() !== '' && Number.isFinite(parsedThresh)
          ? Math.max(0, Math.min(100, parsedThresh))
          : null,
      comparisonMode,
      selectedResponseUids: selectedInFilterUids,
    };
  }, [collectedRange, step3Meta.formIds, dateBasis, granularity, passThresholdInput, comparisonMode, selectedInFilterUids]);

  const analytics = useMemo(() => {
    if (!dataset || !step3Filter) return null;
    return computeHospitalAnalytics(dataset, step3Filter);
  }, [dataset, step3Filter]);

  const buildFiltersSummaryText = () => {
    const parts: string[] = [];
    if (collectedRange) parts.push(`Thời gian: ${collectedRange.label}`);
    if (step2Filters.selectedDepartments.length > 0) {
      parts.push(`Khoa/phòng: ${step2Filters.selectedDepartments.join(', ')}`);
    }
    if (step2Filters.selectedFormIds.length > 0) {
      parts.push(`Số biểu mẫu lọc: ${step2Filters.selectedFormIds.length}`);
    }
    if (step2Filters.emailQuery) parts.push(`Email: ${step2Filters.emailQuery}`);
    if (step2Filters.evaluatorQuery) parts.push(`Người ĐG: ${step2Filters.evaluatorQuery}`);
    if (step2Filters.employeeQuery) parts.push(`Người được ĐG: ${step2Filters.employeeQuery}`);
    if (step2Filters.searchTerm) parts.push(`Từ khóa: "${step2Filters.searchTerm}"`);
    parts.push(`Số phản hồi đầu vào: ${selectedInFilterUids.length}/${allCollectedResponses.length}`);
    return parts.join(' | ');
  };

  const buildCompactAiStatsPayload = () => {
    if (!analytics) return null;
    return {
      periodLabel: analytics.filter.dateRange.label,
      previousPeriodLabel: analytics.previousRange.label,
      totalFormsSelected: analytics.totalFormsSelected,
      formsWithDataCount: analytics.formsWithDataCount,
      validResponseCount: analytics.validResponseCount,
      excludedOutOfRangeCount: analytics.excludedOutOfRangeCount,
      unknownDepartmentCount: analytics.unknownDepartmentCount,
      avgCompletionRate: analytics.avgCompletionRate,
      avgScore100: analytics.avgScore100,
      maxScore100: analytics.maxScore100,
      minScore100: analytics.minScore100,
      passRate: analytics.passRate,
      satisfactionRate: analytics.satisfactionRate,
      trendDirection: analytics.trendDirection,
      trendSummaryNote: analytics.trendSummaryNote,
      forms: analytics.forms.slice(0, 20).map((f) => ({
        title: f.formTitle,
        validInRange: f.validInRange,
        avgScore: f.avgScore,
        scaleLabel: f.scaleLabel,
        passRate: f.passRate,
        satisfactionRate: f.satisfactionRate,
      })),
      departments: analytics.departments.slice(0, 20).map((d) => ({
        department: d.department,
        responseCount: d.responseCount,
        avgScore100: d.avgScore100,
        passRate: d.passRate,
        deltaScore100: d.deltaScore100,
        weakCriteria: d.weakCriteria,
      })),
      topCriteria: analytics.criteria.slice(0, 25).map((c) => ({
        formTitle: c.formTitle,
        criteriaTitle: c.criteriaTitle,
        kind: c.kind,
        validAnswers: c.validAnswers,
        normalizedAvg100: c.normalizedAvg100,
        passRate: c.passRate,
      })),
      periodComparisons: analytics.periodComparisons,
      paretoTopIssues: analytics.paretoIssues.slice(0, 8),
      dataQualityWarnings: analytics.dataQualityWarnings.map((w) => w.message),
      totalFreeTextCount: analytics.totalFreeTextCount,
    };
  };

  const handleGenerateFullAiReport = async () => {
    if (!analytics || analytics.validResponseCount === 0) {
      setAiError('Không có phản hồi được chọn để tạo báo cáo AI.');
      return;
    }
    setIsGeneratingAi(true);
    setAiError(null);
    try {
      const selectedTypeLabels = REPORT_TYPE_OPTIONS.filter((o) =>
        selectedReportTypes.includes(o.id)
      ).map((o) => o.label);
      const selectedSectionLabels = REPORT_CONTENT_OPTIONS.filter((o) =>
        selectedContentSections.includes(o.id)
      ).map((o) => o.label);

      const res = await fetch('/api/gemini/hospital-analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reportConfig,
          stats: buildCompactAiStatsPayload(),
          textSamples: analytics.redactedTextSamples,
          selectedReportTypes: selectedTypeLabels,
          selectedContentSections: selectedSectionLabels,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAiError(data?.error || `Không thể tạo phân tích AI (HTTP ${res.status}).`);
        return;
      }
      setAiAnalysis(data as AiHospitalAnalysisResult);
      setStatusNotice(
        `Đã hoàn tất tạo báo cáo bằng Gemini AI từ đúng ${analytics.validResponseCount} phản hồi đã chọn.`
      );
      setStep3Tab('report');
    } catch (err: any) {
      setAiError(err?.message || 'Lỗi kết nối tới dịch vụ AI phân tích báo cáo.');
    } finally {
      setIsGeneratingAi(false);
    }
  };

  const handleRegenerateSection = async (
    section:
      | 'executiveSummary'
      | 'overallAssessment'
      | 'criteriaAssessments'
      | 'anomalies'
      | 'qualitativeSynthesis'
      | 'improvementPlans'
      | 'conclusion'
  ) => {
    if (!aiAnalysis || !analytics) return;
    setRegeneratingSection(section);
    setAiError(null);
    try {
      const res = await fetch('/api/gemini/hospital-regenerate-section', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          section,
          reportConfig,
          stats: buildCompactAiStatsPayload(),
          textSamples: analytics.redactedTextSamples,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAiError(data?.error || 'Không thể tạo lại phần báo cáo này.');
        return;
      }
      setAiAnalysis((prev) => (prev ? { ...prev, [section]: data.value } : prev));
    } catch (err: any) {
      setAiError(err?.message || 'Lỗi kết nối khi tạo lại nội dung AI.');
    } finally {
      setRegeneratingSection(null);
    }
  };

  const captureRenderedCharts = async (): Promise<Partial<Record<HospitalChartId, string>>> => {
    const map: Partial<Record<HospitalChartId, string>> = {};
    if (!analytics) return map;
    for (const id of includedCharts) {
      const el = chartContainerRefs.current[id];
      const meta = ALL_CHART_META.find((m) => m.id === id);
      if (el && meta) {
        const png = await exportChartSvgToPngDataUrl(
          el,
          meta.title,
          `Kỳ báo cáo: ${analytics.filter.dateRange.label}`
        );
        if (png) map[id] = png;
      }
    }
    return map;
  };

  const handleExportWord = async () => {
    if (!aiAnalysis || !analytics) return;
    setIsExporting('word');
    try {
      const captured = await captureRenderedCharts();
      const { validResponses: _v, redactedTextSamples: _r, ...summary } = analytics;
      await exportHospitalReportDocx({
        reportConfig,
        analytics: summary,
        aiAnalysis,
        includedCharts,
        capturedChartPngs: captured,
      });
      setStatusNotice('Đã xuất báo cáo Microsoft Word (.docx) thành công.');
    } catch (err: any) {
      setAiError(err?.message || 'Không thể xuất tệp Word (.docx).');
    } finally {
      setIsExporting(null);
    }
  };

  const handleExportPdf = async () => {
    if (!aiAnalysis || !analytics) return;
    setIsExporting('pdf');
    try {
      const captured = await captureRenderedCharts();
      const { validResponses: _v, redactedTextSamples: _r, ...summary } = analytics;
      await exportHospitalReportPdf({
        reportConfig,
        analytics: summary,
        aiAnalysis,
        includedCharts,
        capturedChartPngs: captured,
      });
      setStatusNotice('Đã xuất báo cáo PDF thành công.');
    } catch (err: any) {
      setAiError(err?.message || 'Không thể xuất tệp PDF.');
    } finally {
      setIsExporting(null);
    }
  };

  const handleExportExcel = () => {
    if (!analytics) return;
    try {
      exportHospitalReportExcel({
        reportConfig,
        analytics,
        aiAnalysis,
      });
      setStatusNotice('Đã xuất tệp Excel (.xlsx) gồm 7 sheet thống nhất.');
    } catch (err: any) {
      setAiError(err?.message || 'Không thể xuất tệp Excel.');
    }
  };

  const handleSaveVersion = () => {
    if (!aiAnalysis || !analytics) return;
    const { validResponses: _v, redactedTextSamples: _r, ...snapshot } = analytics;
    const nextVersion =
      savedReports.length > 0 ? Math.max(...savedReports.map((r) => r.version)) + 1 : 1;
    const record: SavedHospitalReport = {
      id: `rpt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      version: nextVersion,
      savedAt: new Date().toISOString(),
      reportConfig: { ...reportConfig },
      periodLabel: analytics.filter.dateRange.label,
      folderName,
      includedCharts: [...includedCharts],
      analyticsSnapshot: snapshot,
      aiAnalysis: JSON.parse(JSON.stringify(aiAnalysis)),
      inputResponseIds: [...selectedInFilterUids],
      appliedFiltersSummary: buildFiltersSummaryText(),
      selectedReportTypes: [...selectedReportTypes],
      selectedContentSections: [...selectedContentSections],
    };
    const nextList = [record, ...savedReports].slice(0, 25);
    setSavedReports(nextList);
    try {
      window.localStorage.setItem(SAVED_REPORTS_KEY, JSON.stringify(nextList));
    } catch {
      // Ignore quota
    }
    setStatusNotice(
      `Đã lưu phiên bản v${nextVersion} kèm ${selectedInFilterUids.length} ID phản hồi đầu vào vào lịch sử.`
    );
  };

  const handleDeleteSavedReport = (id: string) => {
    const next = savedReports.filter((r) => r.id !== id);
    setSavedReports(next);
    try {
      window.localStorage.setItem(SAVED_REPORTS_KEY, JSON.stringify(next));
    } catch {
      // Ignore
    }
  };

  const toggleReportType = (id: string) => {
    setSelectedReportTypes((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleContentSection = (id: string) => {
    setSelectedContentSections((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleChart = (id: HospitalChartId) => {
    setIncludedCharts((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const step1Completed = Boolean(collectedSummary) && !isRangeDirtySinceScan && allCollectedResponses.length > 0;
  const canEnterStep2 = step1Completed;
  const canEnterStep3 = step1Completed && selectedInFilterUids.length > 0;

  return (
    <div className="space-y-5">
      {/* Compact Header */}
      <div className="bg-[#101B2D] text-white rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-[var(--shadow-card)]">
        <div className="space-y-0.5 min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#5EEAD4]">
            Phân hệ Quản lý Chất lượng Bệnh viện • Quy trình 3 bước
          </p>
          <h3 className="font-display text-base sm:text-lg font-bold leading-snug">
            TỔNG HỢP PHẢN HỒI &amp; BÁO CÁO PHÂN TÍCH BẰNG GEMINI AI
          </h3>
        </div>
        <p className="text-[11px] text-slate-300 shrink-0">
          Thư mục: <strong className="text-white">{folderName || 'Chưa liên kết'}</strong>
        </p>
      </div>

      {/* 3-Step Workflow Progress Bar */}
      <HospitalStepperHeader
        activeStep={activeStep}
        step1Completed={step1Completed}
        step2Completed={canEnterStep3 && activeStep === 3}
        canEnterStep2={canEnterStep2}
        canEnterStep3={canEnterStep3}
        step1CountLabel={
          collectedSummary ? `${collectedSummary.validResponses.length} phản hồi hợp lệ` : undefined
        }
        step2CountLabel={
          step1Completed ? `${selectedInFilterUids.length} / ${filteredResponses.length} đã chọn` : undefined
        }
        step3StatusLabel={aiAnalysis ? 'Đã tạo báo cáo AI' : undefined}
        onSelectStep={(step) => {
          if (step === 1) setActiveStep(1);
          else if (step === 2 && canEnterStep2) setActiveStep(2);
          else if (step === 3 && canEnterStep3) setActiveStep(3);
        }}
      />

      {/* Transient Status Toast */}
      {statusNotice && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl px-4 py-3 text-xs text-emerald-900 flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            {statusNotice}
          </span>
          <button type="button" onClick={() => setStatusNotice(null)} className="font-bold underline cursor-pointer">
            Đóng
          </button>
        </div>
      )}

      {/* STEP 1 */}
      {activeStep === 1 && (
        <Step1CollectPanel
          folderName={folderName}
          hasDriveConnection={Boolean(token && folderId)}
          includeSubfolders={includeSubfolders}
          onToggleSubfolders={setIncludeSubfolders}
          preset={preset}
          onChangePreset={setPreset}
          customStart={customStart}
          customEnd={customEnd}
          onChangeCustomStart={setCustomStart}
          onChangeCustomEnd={setCustomEnd}
          dateBasis={dateBasis}
          onChangeDateBasis={setDateBasis}
          activeDateRange={activeDateRange}
          isScanning={isScanning}
          scanProgress={scanProgress}
          scanError={scanError}
          onDismissError={() => setScanError(null)}
          onStartScan={handleStartScan}
          collectedSummary={collectedSummary}
          collectedRangeLabel={collectedRange?.label || null}
          collectedAt={collectedAt}
          isRangeDirtySinceScan={isRangeDirtySinceScan}
          hasStep2Selection={selectedUids.size > 0}
          step2SelectedCount={selectedUids.size}
          detectedDataSpan={detectedDataSpan}
          onApplyDetectedSpan={(start, end) => {
            setPreset('custom');
            setCustomStart(start);
            setCustomEnd(end);
            if (dataset) {
              const nextRange = resolveDateRange('custom', start, end);
              const nextSummary = collectNormalizedResponsesForRange(dataset, nextRange, dateBasis);
              const nextKey = `${folderId || 'local'}::${includeSubfolders ? 'sub' : 'root'}::${dateBasis}::${nextRange.startDateStr}::${nextRange.endDateStr}`;
              setCollectedRange(nextRange);
              setCollectedSummary(nextSummary);
              setCollectedKey(nextKey);
              setStep2Filters({
                searchTerm: '',
                selectedDepartments: [],
                selectedFormIds: [],
                emailQuery: '',
                evaluatorQuery: '',
                employeeQuery: '',
                narrowStart: nextRange.startDateStr,
                narrowEnd: nextRange.endDateStr,
                sortOrder: 'desc',
              });
              setSelectedUids(new Set(nextSummary.validResponses.map((r) => r.uid)));
              setAiAnalysis(null);
              setStatusNotice(`Đã áp dụng khoảng dữ liệu thực tế (${nextRange.label}): ${nextSummary.validResponses.length} phản hồi hợp lệ.`);
            }
          }}
          onProceedToStep2={() => canEnterStep2 && setActiveStep(2)}
        />
      )}

      {/* STEP 2 */}
      {activeStep === 2 && collectedRange && (
        <Step2FilterSelectPanel
          allCollectedResponses={allCollectedResponses}
          step1Range={collectedRange}
          filters={step2Filters}
          onChangeFilters={setStep2Filters}
          selectedUids={selectedUids}
          onChangeSelectedUids={handleUpdateSelectedUids}
          filteredResponses={filteredResponses}
          selectedInFilterCount={selectedInFilterUids.length}
          selectedOutsideFilterCount={selectedOutsideFilterCount}
          onBackToStep1={() => setActiveStep(1)}
          onProceedToStep3={() => canEnterStep3 && setActiveStep(3)}
          isDeleting={isDeletingBatch}
          onRequestDeleteResponses={(items) => {
            if (!token) {
              setScanError('Vui lòng đăng nhập Google để thực hiện xóa phản hồi.');
              return;
            }
            setPendingDeleteItems(items);
          }}
        />
      )}

      {/* Batch Delete Confirmation Modal */}
      {pendingDeleteItems && pendingDeleteItems.length > 0 && (
        <BatchDeleteConfirmModal
          items={pendingDeleteItems}
          hiddenOutsideFilterCount={selectedOutsideFilterCount}
          appsScriptConfigured={Boolean(globalAppsScriptUrl)}
          isDeleting={isDeletingBatch}
          progress={deleteProgress}
          onCancel={() => {
            if (!isDeletingBatch) setPendingDeleteItems(null);
          }}
          onConfirm={async () => {
            if (!token || !dataset || isDeletingBatch) return;
            setIsDeletingBatch(true);
            setDeleteProgress(null);
            try {
              const report = await executeBatchDeleteResponses({
                token,
                items: pendingDeleteItems,
                datasetForms: dataset.forms,
                appsScriptUrl: globalAppsScriptUrl,
                onProgress: (p) => setDeleteProgress(p),
              });

              if (report.deletedUids.length > 0) {
                const deletedSet = new Set(report.deletedUids);
                setCollectedSummary((prev) =>
                  prev
                    ? {
                        ...prev,
                        validResponses: prev.validResponses.filter((r) => !deletedSet.has(r.uid)),
                      }
                    : prev
                );
                setSelectedUids((prev) => {
                  const next = new Set(prev);
                  deletedSet.forEach((uid) => next.delete(uid));
                  return next;
                });
                setDataset((prev) => {
                  if (!prev) return prev;
                  return {
                    ...prev,
                    forms: prev.forms.map((f) => {
                      const removedCount = report.deletedByForm[f.formId] || 0;
                      if (removedCount === 0) return f;
                      const deletedIdsForForm = new Set(
                        pendingDeleteItems
                          .filter((it) => it.formId === f.formId && deletedSet.has(it.uid))
                          .map((it) => it.responseId)
                      );
                      const keepIndices: number[] = [];
                      f.responseIds.forEach((rid, i) => {
                        if (!deletedIdsForForm.has(rid)) keepIndices.push(i);
                      });
                      return {
                        ...f,
                        rows: keepIndices.map((i) => f.rows[i]),
                        responseIds: keepIndices.map((i) => f.responseIds[i]),
                        rawResponseCount: Math.max(0, f.rawResponseCount - removedCount),
                      };
                    }),
                    totalRawResponses: Math.max(0, prev.totalRawResponses - report.deletedUids.length),
                  };
                });
                setAiAnalysis(null);
                onResponsesDeleted?.(report.deletedByForm);
              }

              setPendingDeleteItems(null);
              setDeleteReport(report);
              setStatusNotice(
                report.totalFailed === 0
                  ? `Đã xóa thành công ${report.deletedUids.length} phản hồi từ ${report.formSummaries.length} biểu mẫu.`
                  : `Hoàn tất xóa: thành công ${report.deletedUids.length}, thất bại/bỏ qua ${report.totalFailed} phản hồi.`
              );
            } catch (err: any) {
              setScanError(err?.message || 'Đã xảy ra lỗi trong quá trình xóa phản hồi.');
              setPendingDeleteItems(null);
            } finally {
              setIsDeletingBatch(false);
              setDeleteProgress(null);
            }
          }}
        />
      )}

      {/* Batch Delete Result Table Modal */}
      {deleteReport && (
        <BatchDeleteResultModal
          report={deleteReport}
          onClose={() => setDeleteReport(null)}
        />
      )}

      {/* STEP 3 */}
      {activeStep === 3 && collectedRange && analytics && (
        <Step3ReportBuilderPanel
          dateRangeLabel={collectedRange.label}
          totalCollectedCount={allCollectedResponses.length}
          filteredCount={filteredResponses.length}
          selectedCount={selectedInFilterUids.length}
          selectedDepartments={step3Meta.departments}
          selectedFormsTitles={step3Meta.formTitles}
          evaluatorCount={step3Meta.evaluatorCount}
          employeeCount={step3Meta.employeeCount}
          analytics={analytics}
          selectedReportTypes={selectedReportTypes}
          onToggleReportType={toggleReportType}
          selectedContentSections={selectedContentSections}
          onToggleContentSection={toggleContentSection}
          includedCharts={includedCharts}
          onToggleChart={toggleChart}
          onRegisterChartContainer={(id, el) => {
            chartContainerRefs.current[id] = el;
          }}
          granularity={granularity}
          onChangeGranularity={setGranularity}
          comparisonMode={comparisonMode}
          onChangeComparisonMode={setComparisonMode}
          passThresholdInput={passThresholdInput}
          onChangePassThresholdInput={setPassThresholdInput}
          reportConfig={reportConfig}
          onUpdateReportConfig={(patch) => setReportConfig((prev) => ({ ...prev, ...patch }))}
          aiAnalysis={aiAnalysis}
          onUpdateAiAnalysis={setAiAnalysis}
          isGeneratingAi={isGeneratingAi}
          regeneratingSection={regeneratingSection}
          aiError={aiError}
          onDismissAiError={() => setAiError(null)}
          onGenerateFullAiReport={handleGenerateFullAiReport}
          onRegenerateSection={handleRegenerateSection}
          onSaveVersion={handleSaveVersion}
          onExportWord={handleExportWord}
          onExportPdf={handleExportPdf}
          onExportExcel={handleExportExcel}
          isExporting={isExporting}
          savedReports={savedReports}
          onRestoreSavedReport={(r) => {
            setReportConfig(r.reportConfig);
            setAiAnalysis(r.aiAnalysis);
            setIncludedCharts(r.includedCharts);
            if (r.selectedReportTypes) setSelectedReportTypes(r.selectedReportTypes);
            if (r.selectedContentSections) setSelectedContentSections(r.selectedContentSections);
            setStep3Tab('report');
          }}
          onDeleteSavedReport={handleDeleteSavedReport}
          onBackToStep2={() => setActiveStep(2)}
          activeTab={step3Tab}
          onChangeActiveTab={setStep3Tab}
        />
      )}
    </div>
  );
};

export default HospitalAnalyticsPanel;
