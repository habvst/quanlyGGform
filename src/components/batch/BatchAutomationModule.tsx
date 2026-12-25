/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Check,
  History,
  Loader2,
  Plus,
  Workflow,
} from 'lucide-react';
import { GoogleFormInfo } from '../../types';
import {
  BatchCampaignConfig,
  BatchCampaignPreset,
  BatchDashboardSnapshot,
  BatchDryRunResult,
  BatchEvalTimeConfig,
  BatchFieldValueRule,
  BatchFormExecutionPlan,
  BatchFormMetadata,
} from '../../lib/batchAutomationTypes';
import {
  buildDryRunSimulation,
  generateCampaignId,
  getDefaultInputModeForType,
  getDefaultVnStartTimeLocal,
  getDefaultVnTodayDateLocal,
  groupUngradedQuestions,
  isEvaluationTimeField,
  mergeSharedFieldGroups,
} from '../../lib/batchAutomationEngine';
import {
  clearAccessToken,
  getAccessToken,
  googleSignIn,
} from '../../lib/firebase';
import {
  BatchCampaignPointer,
  callBatchAppsScript,
  createBatchCampaignSpreadsheet,
  isBatchAuthExpiredError,
  loadBatchCampaignPointers,
  loadBatchDashboardSnapshot,
  loadBatchPresets,
  saveBatchCampaignToSheets,
  saveBatchPresets,
  scanFormForBatch,
  upsertBatchCampaignPointer,
} from '../../lib/batchAutomationApi';
import { BatchFormSelector } from './BatchFormSelector';
import { BatchQuestionAnalyzer } from './BatchQuestionAnalyzer';
import { BatchFieldMapper } from './BatchFieldMapper';
import { BatchScheduleConfig } from './BatchScheduleConfig';
import { BatchScoreConfig } from './BatchScoreConfig';
import { BatchExecutionDashboard } from './BatchExecutionDashboard';

interface BatchAutomationModuleProps {
  token: string;
  folderId: string;
  folderName: string;
  forms: GoogleFormInfo[];
  globalAppsScriptUrl: string;
  onNotify: (type: 'success' | 'error' | 'warning' | 'info', message: string, title?: string) => void;
  onOpenAppsScriptGuide: () => void;
  onReauthGoogle?: () => Promise<string | null>;
}

const STEP_LABELS = [
  'Chọn Google Form',
  'Phân tích câu hỏi',
  'Dữ liệu dùng chung',
  'Số lượng & lịch gửi',
  'Điểm Quiz & chạy',
];

function createEmptyCampaign(): BatchCampaignConfig {
  const nowIso = new Date().toISOString();
  const today = getDefaultVnTodayDateLocal();
  const defaultEndDate = new Date(
    new Date(`${today}T00:00:00+07:00`).getTime() + 30 * 24 * 60 * 60 * 1000 + 7 * 60 * 60 * 1000
  );
  const endStr = `${defaultEndDate.getUTCFullYear()}-${String(defaultEndDate.getUTCMonth() + 1).padStart(2, '0')}-${String(defaultEndDate.getUTCDate()).padStart(2, '0')}`;
  return {
    campaignId: generateCampaignId(),
    campaignName: '',
    status: 'draft',
    mode: 'scheduled',
    createdAt: nowIso,
    updatedAt: nowIso,
    startTimeLocal: getDefaultVnStartTimeLocal(),
    scheduleStartDate: today,
    scheduleEndDate: endStr,
    maxFormsPerDay: 3,
    excludedDates: [],
    excludedWeekdays: [],
    scheduleSeed: 1,
    scheduleLocked: false,
    windowStart: '08:00',
    windowEnd: '17:30',
    cooldownSeconds: 20,
    maxDurationDays: 365,
    selectedFormIds: [],
    formPlans: [],
    sharedFields: [],
    nearMatchSuggestions: [],
    fieldValues: {},
    authorizedConfirmed: false,
    totalPlanned: 0,
    completedCount: 0,
    failedCount: 0,
  };
}

export const BatchAutomationModule: React.FC<BatchAutomationModuleProps> = ({
  token,
  folderId,
  forms,
  globalAppsScriptUrl,
  onNotify,
  onOpenAppsScriptGuide,
  onReauthGoogle,
}) => {
  const [viewMode, setViewMode] = useState<'wizard' | 'dashboard' | 'history'>('wizard');
  const [step, setStep] = useState<number>(1);
  const [campaign, setCampaign] = useState<BatchCampaignConfig>(createEmptyCampaign);
  const [scannedMetaMap, setScannedMetaMap] = useState<Record<string, BatchFormMetadata>>({});
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState({ current: 0, total: 0, currentTitle: '' });
  const [dryRunResult, setDryRunResult] = useState<BatchDryRunResult | null>(null);
  const [isLaunching, setIsLaunching] = useState(false);
  const [isDashBusy, setIsDashBusy] = useState(false);
  const [authExpired, setAuthExpired] = useState(false);
  const [isReauthing, setIsReauthing] = useState(false);
  const [presets, setPresets] = useState<BatchCampaignPreset[]>(() => loadBatchPresets());
  const [pointers, setPointers] = useState<BatchCampaignPointer[]>(() => loadBatchCampaignPointers());
  const [activeSpreadsheetId, setActiveSpreadsheetId] = useState<string>('');
  const [snapshot, setSnapshot] = useState<BatchDashboardSnapshot | null>(null);

  useEffect(() => {
    if (token) setAuthExpired(false);
  }, [token]);

  const selectedMetas = useMemo(
    () =>
      campaign.selectedFormIds
        .map((id) => scannedMetaMap[id])
        .filter((m): m is BatchFormMetadata => Boolean(m)),
    [campaign.selectedFormIds, scannedMetaMap]
  );

  // Scan selected forms via Google Forms REST API v1
  const runScanForms = useCallback(
    async (idsToScan: string[]) => {
      if (!token || idsToScan.length === 0) return;
      setIsScanning(true);
      setScanProgress({ current: 0, total: idsToScan.length, currentTitle: '' });

      const nextMap: Record<string, BatchFormMetadata> = { ...scannedMetaMap };
      for (let i = 0; i < idsToScan.length; i++) {
        const fid = idsToScan[i];
        const fallbackTitle = forms.find((f) => f.id === fid)?.title || fid;
        setScanProgress({ current: i + 1, total: idsToScan.length, currentTitle: fallbackTitle });
        const meta = await scanFormForBatch(token, fid, fallbackTitle);
        nextMap[fid] = meta;
      }

      setScannedMetaMap(nextMap);

      const metasForGroup = idsToScan
        .map((id) => nextMap[id])
        .filter((m): m is BatchFormMetadata => Boolean(m) && m.hasAccess);
      const grouped = groupUngradedQuestions(metasForGroup);
      const today = getDefaultVnTodayDateLocal();

      setCampaign((prev) => {
        const nextFieldValues = { ...prev.fieldValues };
        for (const sf of grouped.sharedFields) {
          if (!nextFieldValues[sf.fieldKey]) {
            nextFieldValues[sf.fieldKey] = {
              fieldKey: sf.fieldKey,
              inputMode: getDefaultInputModeForType(sf.representativeType),
              rawText: '',
              parsedValues: [],
              dateStart: today,
              dateEnd: today,
              timeStart: '08:00',
              timeEnd: '17:00',
            };
          }
        }

        const existingPlanMap = new Map<string, BatchFormExecutionPlan>(prev.formPlans.map((p) => [p.formId, p]));
        const nextPlans: BatchFormExecutionPlan[] = idsToScan.map((fid, idx) => {
          const ex = existingPlanMap.get(fid);
          const meta = nextMap[fid];
          const maxAuto = meta?.autoGradableMaxScore ?? 0;
          return (
            ex || {
              formId: fid,
              order: idx,
              targetCount: 1,
              minGapDays: 0,
              maxPerMonth: 0,
              evalMinGapDays: 0,
              evalMaxPerMonth: 0,
              scoreTargetEnabled: Boolean(meta?.isQuiz && maxAuto > 0),
              minScore: meta?.isQuiz ? Math.max(0, Math.round(maxAuto * 0.6 * 10) / 10) : 0,
              maxScore: meta?.isQuiz ? maxAuto : 0,
            }
          );
        });

        const detectedEvalField = grouped.sharedFields.find((f) => isEvaluationTimeField(f));
        const defaultEndDateObj = new Date(
          new Date(`${today}T00:00:00+07:00`).getTime() + 30 * 24 * 60 * 60 * 1000 + 7 * 60 * 60 * 1000
        );
        const defaultEndStr = `${defaultEndDateObj.getUTCFullYear()}-${String(defaultEndDateObj.getUTCMonth() + 1).padStart(2, '0')}-${String(defaultEndDateObj.getUTCDate()).padStart(2, '0')}`;
        const existingEvalRule = detectedEvalField
          ? prev.fieldValues[detectedEvalField.fieldKey]
          : undefined;
        const nextEvalAllocation: BatchEvalTimeConfig | undefined = detectedEvalField
          ? prev.evalTimeAllocation && prev.evalTimeAllocation.fieldKey === detectedEvalField.fieldKey
            ? prev.evalTimeAllocation
            : {
                enabled: true,
                fieldKey: detectedEvalField.fieldKey,
                startDate: existingEvalRule?.dateStart || today,
                endDate: existingEvalRule?.dateEnd || defaultEndStr,
                timeStart: existingEvalRule?.timeStart || '07:00',
                timeEnd: existingEvalRule?.timeEnd || '17:00',
                maxFormsPerDay: 3,
                excludedDates: [],
                excludedWeekdays: [],
                seed: 1,
                locked: false,
              }
          : undefined;
        if (detectedEvalField && nextEvalAllocation && nextFieldValues[detectedEvalField.fieldKey]) {
          nextFieldValues[detectedEvalField.fieldKey] = {
            ...nextFieldValues[detectedEvalField.fieldKey],
            dateStart: nextEvalAllocation.startDate,
            dateEnd: nextEvalAllocation.endDate,
            timeStart: nextEvalAllocation.timeStart,
            timeEnd: nextEvalAllocation.timeEnd,
          };
        }

        return {
          ...prev,
          sharedFields: grouped.sharedFields,
          nearMatchSuggestions: grouped.nearMatchSuggestions,
          fieldValues: nextFieldValues,
          formPlans: nextPlans,
          evalTimeAllocation: nextEvalAllocation,
          updatedAt: new Date().toISOString(),
        };
      });

      setDryRunResult(null);
      setIsScanning(false);
    },
    [token, forms, scannedMetaMap]
  );

  // Step 1 handlers
  const handleToggleForm = (formId: string) => {
    setCampaign((prev) => {
      const exists = prev.selectedFormIds.includes(formId);
      const nextIds = exists
        ? prev.selectedFormIds.filter((id) => id !== formId)
        : [...prev.selectedFormIds, formId];
      return { ...prev, selectedFormIds: nextIds };
    });
    setDryRunResult(null);
  };

  const handleMoveForm = (formId: string, dir: 'up' | 'down') => {
    setCampaign((prev) => {
      const idx = prev.selectedFormIds.indexOf(formId);
      if (idx === -1) return prev;
      const swap = dir === 'up' ? idx - 1 : idx + 1;
      if (swap < 0 || swap >= prev.selectedFormIds.length) return prev;
      const nextIds = [...prev.selectedFormIds];
      [nextIds[idx], nextIds[swap]] = [nextIds[swap], nextIds[idx]];
      return {
        ...prev,
        selectedFormIds: nextIds,
        formPlans: prev.formPlans.map((p) => ({
          ...p,
          order: nextIds.indexOf(p.formId),
        })),
      };
    });
  };

  // Step 2 near-match handlers
  const handleAcceptNearMatch = (suggestionId: string) => {
    setCampaign((prev) => {
      const s = prev.nearMatchSuggestions.find((x) => x.id === suggestionId);
      if (!s) return prev;
      const mergedFields = mergeSharedFieldGroups(prev.sharedFields, s.sourceKey, s.targetKey);
      return {
        ...prev,
        sharedFields: mergedFields,
        nearMatchSuggestions: prev.nearMatchSuggestions.map((x) =>
          x.id === suggestionId ? { ...x, status: 'accepted' } : x
        ),
      };
    });
    setDryRunResult(null);
  };

  const handleDismissNearMatch = (suggestionId: string) => {
    setCampaign((prev) => ({
      ...prev,
      nearMatchSuggestions: prev.nearMatchSuggestions.map((x) =>
        x.id === suggestionId ? { ...x, status: 'dismissed' } : x
      ),
    }));
  };

  // Step 3 field values & presets
  const handleChangeRule = (fieldKey: string, next: BatchFieldValueRule) => {
    setCampaign((prev) => ({
      ...prev,
      fieldValues: { ...prev.fieldValues, [fieldKey]: next },
    }));
    setDryRunResult(null);
  };

  const handleSavePreset = (name: string) => {
    const newPreset: BatchCampaignPreset = {
      id: `preset_${Date.now()}`,
      name,
      updatedAt: new Date().toISOString(),
      fieldValues: campaign.fieldValues,
    };
    const next = [newPreset, ...presets];
    setPresets(next);
    saveBatchPresets(next);
    onNotify('success', `Đã lưu bộ dữ liệu mẫu "${name}".`);
  };

  const handleApplyPreset = (preset: BatchCampaignPreset) => {
    setCampaign((prev) => ({
      ...prev,
      fieldValues: { ...prev.fieldValues, ...preset.fieldValues },
    }));
    setDryRunResult(null);
    onNotify('info', `Đã áp dụng bộ mẫu "${preset.name}".`);
  };

  const handleDeletePreset = (id: string) => {
    const next = presets.filter((p) => p.id !== id);
    setPresets(next);
    saveBatchPresets(next);
  };

  // Step 4 & 5 updates
  const handleUpdateCampaign = (patch: Partial<BatchCampaignConfig>) => {
    if (patch.mode && patch.mode !== campaign.mode) {
      const hasEval = campaign.sharedFields.some(
        (f) =>
          f.members.some((m) => campaign.selectedFormIds.includes(m.formId)) &&
          isEvaluationTimeField(f)
      );
      if (hasEval) {
        if (patch.mode === 'scheduled') {
          onNotify(
            'info',
            'Mục "Thời gian đánh giá" ở Bước 3 đã chuyển sang tự động nhập theo thời gian gửi phản hồi của lịch Apps Script.',
            'Đã đồng bộ Thời gian đánh giá'
          );
        } else {
          onNotify(
            'info',
            'Bạn có thể quay lại Bước 3 để cấu hình khoảng Thời gian đánh giá độc lập.',
            'Đã tách riêng Thời gian đánh giá'
          );
        }
      }
    }
    setCampaign((prev) => ({ ...prev, ...patch }));
    if (!('authorizedConfirmed' in patch) && !('campaignName' in patch)) {
      setDryRunResult(null);
    }
  };

  const handleUpdateEvalConfig = (next: BatchEvalTimeConfig) => {
    setCampaign((prev) => {
      const existingRule = prev.fieldValues[next.fieldKey];
      const nextFieldValues = existingRule
        ? {
            ...prev.fieldValues,
            [next.fieldKey]: {
              ...existingRule,
              dateStart: next.startDate,
              dateEnd: next.endDate,
              timeStart: next.timeStart,
              timeEnd: next.timeEnd,
            },
          }
        : prev.fieldValues;
      return {
        ...prev,
        evalTimeAllocation: next,
        fieldValues: nextFieldValues,
      };
    });
    setDryRunResult(null);
  };

  const handleUpdateFormPlan = (formId: string, patch: Partial<BatchFormExecutionPlan>) => {
    setCampaign((prev) => {
      const touchesEval =
        'targetCount' in patch || 'evalMinGapDays' in patch || 'evalMaxPerMonth' in patch;
      return {
        ...prev,
        formPlans: prev.formPlans.map((p) => (p.formId === formId ? { ...p, ...patch } : p)),
        evalTimeAllocation:
          touchesEval && prev.evalTimeAllocation
            ? { ...prev.evalTimeAllocation, locked: false }
            : prev.evalTimeAllocation,
      };
    });
    setDryRunResult(null);
  };

  const handleRunDryRun = () => {
    const res = buildDryRunSimulation(campaign, selectedMetas);
    setDryRunResult(res);
    setCampaign((prev) => ({
      ...prev,
      dryRunVerifiedAt: res.generatedAt,
      totalPlanned: res.totalPlanned,
      estimatedEndLocal: res.estimatedEndLocal,
    }));
    if (res.canExecute) {
      onNotify('success', `DRY RUN thành công: ${res.totalPlanned} lượt gửi hợp lệ.`);
    } else {
      onNotify('warning', `DRY RUN phát hiện ${res.errors.length} lỗi cần khắc phục.`);
    }
  };

  const markAuthExpired = useCallback(
    (message?: string) => {
      clearAccessToken();
      setAuthExpired((alreadyExpired) => {
        if (!alreadyExpired) {
          onNotify(
            'warning',
            message ||
              'Phiên đăng nhập Google đã hết hạn (sau khoảng 50–60 phút). Chiến dịch vẫn tiếp tục chạy ngầm trên Google Apps Script — vui lòng bấm "Đăng nhập lại Google" để tiếp tục theo dõi.'
          );
        }
        return true;
      });
    },
    [onNotify]
  );

  const refreshDashboard = useCallback(
    async (ssId?: string, overrideToken?: string) => {
      const targetId = ssId || activeSpreadsheetId;
      if (!targetId) return;
      const effectiveToken = overrideToken || (await getAccessToken()) || '';
      if (!effectiveToken) {
        markAuthExpired();
        return;
      }
      setIsDashBusy(true);
      try {
        const snap = await loadBatchDashboardSnapshot(effectiveToken, targetId);
        setAuthExpired(false);
        setSnapshot(snap);
        if (snap.campaign) {
          setPointers(
            upsertBatchCampaignPointer({
              campaignId: snap.campaign.campaignId,
              campaignName: snap.campaign.campaignName,
              spreadsheetId: targetId,
              status: snap.campaign.status,
              updatedAt: new Date().toISOString(),
              totalPlanned: snap.schedules.length || snap.campaign.totalPlanned,
              completedCount: snap.schedules.filter((s) => s.status === 'completed').length,
            })
          );
        }
      } catch (err: any) {
        if (isBatchAuthExpiredError(err)) {
          markAuthExpired();
        } else {
          onNotify('error', err?.message || 'Không thể tải tiến độ chiến dịch.');
        }
      } finally {
        setIsDashBusy(false);
      }
    },
    [activeSpreadsheetId, onNotify, markAuthExpired]
  );

  const handleReauth = useCallback(async () => {
    setIsReauthing(true);
    try {
      let freshToken: string | null = null;
      if (onReauthGoogle) {
        freshToken = await onReauthGoogle();
      } else {
        const res = await googleSignIn();
        freshToken = res?.accessToken || null;
      }
      if (freshToken) {
        setAuthExpired(false);
        onNotify('success', 'Đã gia hạn phiên đăng nhập Google thành công.');
        if (activeSpreadsheetId) {
          await refreshDashboard(activeSpreadsheetId, freshToken);
        }
      }
    } catch (err: any) {
      if (err?.code !== 'auth/popup-closed-by-user') {
        onNotify('error', err?.message || 'Không thể đăng nhập lại Google.');
      }
    } finally {
      setIsReauthing(false);
    }
  }, [onReauthGoogle, activeSpreadsheetId, refreshDashboard, onNotify]);

  const handleLaunchCampaign = async () => {
    if (!dryRunResult || !dryRunResult.canExecute) {
      onNotify('warning', 'Vui lòng chạy DRY RUN hợp lệ trước khi khởi chạy.');
      return;
    }
    if (!globalAppsScriptUrl.trim()) {
      onNotify('error', 'Chưa cấu hình URL Google Apps Script Web App v4.0.');
      onOpenAppsScriptGuide();
      return;
    }

    setIsLaunching(true);
    try {
      const sheetTitle = `[MEDFORM BATCH] ${campaign.campaignName.trim()} (${campaign.campaignId})`;
      const created = await createBatchCampaignSpreadsheet(token, sheetTitle, folderId);

      const finalCampaign: BatchCampaignConfig = {
        ...campaign,
        status: 'ready',
        spreadsheetId: created.spreadsheetId,
        totalPlanned: dryRunResult.totalPlanned,
        estimatedEndLocal: dryRunResult.estimatedEndLocal,
        updatedAt: new Date().toISOString(),
      };

      await saveBatchCampaignToSheets(
        token,
        created.spreadsheetId,
        finalCampaign,
        selectedMetas,
        dryRunResult.schedule,
        { skipEnsureTabs: true }
      );

      setPointers(
        upsertBatchCampaignPointer({
          campaignId: finalCampaign.campaignId,
          campaignName: finalCampaign.campaignName,
          spreadsheetId: created.spreadsheetId,
          status: 'ready',
          updatedAt: new Date().toISOString(),
          totalPlanned: finalCampaign.totalPlanned,
          completedCount: 0,
        })
      );
      setActiveSpreadsheetId(created.spreadsheetId);
      setCampaign(finalCampaign);
      setViewMode('dashboard');

      try {
        await callBatchAppsScript(token, globalAppsScriptUrl, 'batch_start', {
          spreadsheetId: created.spreadsheetId,
          campaignId: finalCampaign.campaignId,
        });
        await refreshDashboard(created.spreadsheetId);
        onNotify(
          'success',
          'Đã tạo Google Sheet 7 tab BATCH_* và kích hoạt chiến dịch trên Google Apps Script v4.0!'
        );
      } catch (startErr: any) {
        await refreshDashboard(created.spreadsheetId);
        onNotify(
          'warning',
          `Đã lưu sẵn Google Sheet chiến dịch nhưng chưa kích hoạt được Apps Script: ${startErr?.message || 'Hãy cập nhật mã Apps Script v4.0 rồi nhấn Bắt đầu.'}`
        );
      }
    } catch (err: any) {
      if (isBatchAuthExpiredError(err)) {
        markAuthExpired();
      } else {
        onNotify('error', err?.message || 'Lỗi khởi chạy chiến dịch tự động.');
      }
    } finally {
      setIsLaunching(false);
    }
  };

  const handleDashboardAction = async (
    action:
      | 'batch_start'
      | 'batch_pause'
      | 'batch_resume'
      | 'batch_stop'
      | 'batch_retry_failed'
      | 'batch_run_tick'
  ) => {
    if (!activeSpreadsheetId || !snapshot?.campaign) return;
    if (!globalAppsScriptUrl.trim()) {
      onNotify('error', 'Chưa cấu hình URL Google Apps Script Web App v4.0.');
      return;
    }
    const effectiveToken = (await getAccessToken()) || '';
    if (!effectiveToken) {
      markAuthExpired();
      return;
    }
    setIsDashBusy(true);
    try {
      const res = await callBatchAppsScript(effectiveToken, globalAppsScriptUrl, action, {
        spreadsheetId: activeSpreadsheetId,
        campaignId: snapshot.campaign.campaignId,
        maxItemsPerTick: 3,
      });
      if (action === 'batch_run_tick') {
        onNotify(
          'success',
          `Đã xử lý ${res.processed || 0} lượt (thành công: ${res.succeeded || 0}, lỗi: ${res.failed || 0}).`
        );
      } else {
        onNotify('success', 'Đã cập nhật trạng thái chiến dịch thành công.');
      }
      await refreshDashboard(activeSpreadsheetId);
    } catch (err: any) {
      if (isBatchAuthExpiredError(err)) {
        markAuthExpired();
      } else {
        onNotify('error', err?.message || 'Lỗi gửi lệnh điều khiển tới Apps Script.');
      }
      setIsDashBusy(false);
    }
  };

  // Light polling while dashboard displays a running campaign (stops automatically on expired OAuth token)
  useEffect(() => {
    if (
      viewMode !== 'dashboard' ||
      !activeSpreadsheetId ||
      snapshot?.campaign?.status !== 'running' ||
      authExpired
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      refreshDashboard(activeSpreadsheetId);
    }, 15000);
    return () => window.clearInterval(timer);
  }, [viewMode, activeSpreadsheetId, snapshot?.campaign?.status, authExpired, refreshDashboard]);

  const handleNextStep = async () => {
    if (step === 1) {
      if (campaign.selectedFormIds.length === 0) {
        onNotify('warning', 'Vui lòng chọn ít nhất 1 Google Form.');
        return;
      }
      setStep(2);
      await runScanForms(campaign.selectedFormIds);
      return;
    }
    if (step === 2) {
      const usable = selectedMetas.filter((m) => m.canProceed);
      if (usable.length === 0) {
        onNotify('error', 'Không có biểu mẫu hợp lệ nào để tiếp tục.');
        return;
      }
    }
    setStep((s) => Math.min(5, s + 1));
  };

  return (
    <div className="space-y-5">
      {/* Top Module Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-[#F0FDFA] border border-[#CCFBF1] text-[#0F766E] shrink-0">
            <Workflow className="h-5 w-5" />
          </div>
          <div className="text-left">
            <h2 className="font-display font-bold text-lg text-[#172B3A]">
              Tự động điền nhiều Google Form liên tiếp
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Quy trình 5 bước tích hợp Google Forms API, 7 trang tính <code className="font-mono">BATCH_*</code> và Google Apps Script <code className="font-mono">FormApp</code> v4.0.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setViewMode('wizard')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
              viewMode === 'wizard'
                ? 'bg-[#0F766E] text-white'
                : 'border border-slate-200 text-[#172B3A] hover:bg-slate-50'
            }`}
          >
            <Plus className="h-3.5 w-3.5" />
            Chiến dịch mới
          </button>
          <button
            type="button"
            onClick={() => {
              setViewMode('history');
              setPointers(loadBatchCampaignPointers());
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
              viewMode === 'history'
                ? 'bg-[#0F766E] text-white'
                : 'border border-slate-200 text-[#172B3A] hover:bg-slate-50'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            Chiến dịch đã tạo ({pointers.length})
          </button>
          {snapshot && (
            <button
              type="button"
              onClick={() => setViewMode('dashboard')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                viewMode === 'dashboard'
                  ? 'bg-[#0F766E] text-white'
                  : 'border border-slate-200 text-[#172B3A] hover:bg-slate-50'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              Bảng theo dõi
            </button>
          )}
        </div>
      </div>

      {/* History List */}
      {viewMode === 'history' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden text-left">
          <div className="px-4 py-3 bg-[#F8FAFC] border-b border-slate-200">
            <h3 className="text-xs font-bold text-[#172B3A]">
              Danh sách chiến dịch gần đây
            </h3>
          </div>
          {pointers.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#64748B]">
              Chưa có chiến dịch nào được khởi chạy trên trình duyệt này.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {pointers.map((p) => (
                <div
                  key={p.campaignId}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <p className="font-semibold text-sm text-[#172B3A]">{p.campaignName}</p>
                    <p className="text-[11px] font-mono text-[#64748B]">
                      {p.campaignId} &bull; {p.completedCount}/{p.totalPlanned} lượt &bull; {p.status}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      setActiveSpreadsheetId(p.spreadsheetId);
                      setViewMode('dashboard');
                      await refreshDashboard(p.spreadsheetId);
                    }}
                    className="px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs font-bold cursor-pointer shrink-0"
                  >
                    Mở bảng theo dõi
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Dashboard View */}
      {viewMode === 'dashboard' && (
        <BatchExecutionDashboard
          snapshot={snapshot}
          isBusy={isDashBusy}
          authExpired={authExpired}
          isReauthing={isReauthing}
          onReauth={handleReauth}
          onRefresh={() => refreshDashboard(activeSpreadsheetId)}
          onAction={handleDashboardAction}
          onBackToWizard={() => setViewMode('wizard')}
        />
      )}

      {/* 5-Step Wizard View */}
      {viewMode === 'wizard' && (
        <div className="space-y-5">
          {/* Stepper */}
          <div className="bg-white rounded-2xl border border-slate-200 p-3 sm:p-4 overflow-x-auto">
            <div className="flex items-center justify-between gap-2 min-w-[600px]">
              {STEP_LABELS.map((label, idx) => {
                const sNum = idx + 1;
                const active = step === sNum;
                const done = step > sNum;
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => {
                      if (sNum <= step) setStep(sNum);
                    }}
                    className={`flex-1 flex items-center gap-2 px-3 py-2 rounded-xl border text-left transition-colors ${
                      active
                        ? 'bg-[#F0FDFA] border-[#0F766E] text-[#0F766E]'
                        : done
                          ? 'bg-emerald-50/70 border-emerald-200 text-emerald-700 cursor-pointer'
                          : 'bg-slate-50 border-slate-200 text-[#64748B] cursor-default'
                    }`}
                  >
                    <span
                      className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 font-mono ${
                        active
                          ? 'bg-[#0F766E] text-white'
                          : done
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {done ? <Check className="h-3.5 w-3.5" /> : sNum}
                    </span>
                    <span className="text-xs font-semibold truncate">{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active Step Panel */}
          {step === 1 && (
            <BatchFormSelector
              availableForms={forms}
              scannedMetaMap={scannedMetaMap}
              selectedFormIds={campaign.selectedFormIds}
              isScanningMeta={isScanning}
              onToggleForm={handleToggleForm}
              onSelectAll={(ids) => {
                setCampaign((prev) => ({ ...prev, selectedFormIds: ids }));
                setDryRunResult(null);
              }}
              onDeselectAll={() => {
                setCampaign((prev) => ({ ...prev, selectedFormIds: [] }));
                setDryRunResult(null);
              }}
              onMoveForm={handleMoveForm}
              onRescanSelected={() => runScanForms(campaign.selectedFormIds)}
            />
          )}

          {step === 2 && (
            <BatchQuestionAnalyzer
              selectedMetas={selectedMetas}
              sharedFields={campaign.sharedFields}
              nearMatchSuggestions={campaign.nearMatchSuggestions}
              isScanning={isScanning}
              scanProgress={scanProgress}
              onRescanAll={() => runScanForms(campaign.selectedFormIds)}
              onAcceptNearMatch={handleAcceptNearMatch}
              onDismissNearMatch={handleDismissNearMatch}
            />
          )}

          {step === 3 && (
            <BatchFieldMapper
              sharedFields={campaign.sharedFields}
              fieldValues={campaign.fieldValues}
              presets={presets}
              campaign={campaign}
              selectedMetas={selectedMetas}
              onChangeRule={handleChangeRule}
              onUpdateEvalConfig={handleUpdateEvalConfig}
              onUpdateFormPlan={handleUpdateFormPlan}
              onSwitchToRunNow={() => handleUpdateCampaign({ mode: 'run_now' })}
              onSavePreset={handleSavePreset}
              onApplyPreset={handleApplyPreset}
              onDeletePreset={handleDeletePreset}
            />
          )}

          {step === 4 && (
            <BatchScheduleConfig
              campaign={campaign}
              selectedMetas={selectedMetas}
              onUpdateCampaign={handleUpdateCampaign}
              onUpdateFormPlan={handleUpdateFormPlan}
            />
          )}

          {step === 5 && (
            <BatchScoreConfig
              campaign={campaign}
              selectedMetas={selectedMetas}
              dryRunResult={dryRunResult}
              globalAppsScriptUrl={globalAppsScriptUrl}
              isLaunching={isLaunching}
              onUpdateCampaign={handleUpdateCampaign}
              onUpdateFormPlan={handleUpdateFormPlan}
              onRunDryRun={handleRunDryRun}
              onLaunchCampaign={handleLaunchCampaign}
            />
          )}

          {/* Bottom Step Navigation */}
          <div className="bg-white rounded-2xl border border-slate-200 px-4 py-3.5 flex items-center justify-between gap-3">
            <button
              type="button"
              disabled={step === 1 || isScanning}
              onClick={() => setStep((s) => Math.max(1, s - 1))}
              className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 disabled:opacity-40 text-xs font-bold text-[#172B3A] cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
              Quay lại
            </button>

            {step < 5 ? (
              <button
                type="button"
                disabled={isScanning}
                onClick={handleNextStep}
                className="min-h-[42px] inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                {isScanning ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Đang phân tích...
                  </>
                ) : (
                  <>
                    Tiếp tục bước {step + 1}
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            ) : (
              <span className="text-xs text-[#64748B]">
                Kiểm tra DRY RUN &amp; xác nhận ở phía trên để bắt đầu
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
