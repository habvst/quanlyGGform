/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as XLSX from 'xlsx';
import { createSpreadsheetREST } from './googleApi';
import { normalizeQuestionTitleKey } from './batchAutomationEngine';
import {
  BATCH_SHEET_HEADERS,
  BATCH_SHEET_TABS,
  BatchCampaignConfig,
  BatchCampaignPreset,
  BatchDashboardSnapshot,
  BatchFormMetadata,
  BatchLogEntry,
  BatchQuestionItem,
  BatchQuestionType,
  BatchResponseLog,
  BatchScheduleItem,
} from './batchAutomationTypes';

const PRESETS_STORAGE_KEY = 'medform_batch_presets_v1';
const CAMPAIGNS_CACHE_KEY = 'medform_batch_campaigns_cache_v1';

export const BATCH_TOKEN_EXPIRED_CODE = 'TOKEN_EXPIRED';

export function isBatchAuthExpiredError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return msg.includes(BATCH_TOKEN_EXPIRED_CODE);
}

function createBatchTokenExpiredError(context?: string): Error {
  return new Error(
    `${BATCH_TOKEN_EXPIRED_CODE}: Phiên đăng nhập Google đã hết hạn (sau khoảng 50–60 phút). ${context ? `${context} ` : ''}Vui lòng đăng nhập lại Google để tiếp tục.`
  );
}

/**
 * Maps a raw Google Forms REST API item to our strongly-typed BatchQuestionItem.
 * Strictly reads real `grading` config — never guesses graded status from title.
 */
function parseGoogleFormItem(formId: string, isQuizForm: boolean, item: any): BatchQuestionItem | null {
  if (!item) return null;
  if (item.pageBreakItem || item.textItem || item.imageItem || item.videoItem) return null;

  if (item.questionGroupItem) {
    const qg = item.questionGroupItem;
    const isCheckbox = qg.grid?.columns?.type === 'CHECKBOX';
    return {
      formId,
      itemId: String(item.itemId || ''),
      questionId: String(qg.questions?.[0]?.questionId || item.itemId || ''),
      title: String(item.title || 'Câu hỏi dạng lưới').trim(),
      normalizedTitle: normalizeQuestionTitleKey(String(item.title || '')),
      type: isCheckbox ? 'CHECKBOX_GRID' : 'GRID',
      required: Boolean(qg.questions?.some((q: any) => q.required)),
      isGraded: false,
      maxPoints: 0,
      options: (qg.grid?.columns?.options || []).map((o: any) => String(o.value || '')),
      correctAnswers: [],
      hasCorrectAnswersConfig: false,
      isManualGraded: false,
      canAutoSubmit: false,
      unsupportedReason: 'Dạng câu hỏi lưới chưa hỗ trợ tự động điền hàng loạt qua module này.',
    };
  }

  const q = item.questionItem?.question;
  if (!q) return null;

  const questionId = String(q.questionId || item.itemId || '');
  const title = String(item.title || '').trim() || `Câu hỏi ${questionId}`;
  const required = Boolean(q.required);

  let type: BatchQuestionType = 'UNSUPPORTED';
  let options: string[] = [];
  let canAutoSubmit = true;
  let unsupportedReason: string | undefined;
  let includeTime: boolean | undefined;
  let includeYear: boolean | undefined;
  let scaleLow: number | undefined;
  let scaleHigh: number | undefined;

  if (q.choiceQuestion) {
    const ct = String(q.choiceQuestion.type || '').toUpperCase();
    options = (q.choiceQuestion.options || [])
      .map((o: any) => String(o.value ?? '').trim())
      .filter((v: string) => v.length > 0);
    if (ct === 'RADIO') type = 'MULTIPLE_CHOICE';
    else if (ct === 'CHECKBOX') type = 'CHECKBOX';
    else if (ct === 'DROP_DOWN') type = 'DROP_DOWN';
    else {
      type = 'UNSUPPORTED';
      canAutoSubmit = false;
      unsupportedReason = `Loại lựa chọn "${ct}" không được hỗ trợ.`;
    }
  } else if (q.textQuestion) {
    type = q.textQuestion.paragraph ? 'PARAGRAPH_TEXT' : 'TEXT';
  } else if (q.scaleQuestion) {
    type = 'SCALE';
    scaleLow = Number(q.scaleQuestion.low ?? 1);
    scaleHigh = Number(q.scaleQuestion.high ?? 5);
  } else if (q.dateQuestion) {
    includeTime = Boolean(q.dateQuestion.includeTime);
    includeYear = q.dateQuestion.includeYear !== false;
    type = includeTime ? 'DATETIME' : 'DATE';
  } else if (q.timeQuestion) {
    type = q.timeQuestion.duration ? 'UNSUPPORTED' : 'TIME';
    if (q.timeQuestion.duration) {
      canAutoSubmit = false;
      unsupportedReason = 'Trường thời lượng (Duration) chưa hỗ trợ tạo giá trị tự động.';
    }
  } else if (q.fileUploadQuestion) {
    type = 'FILE_UPLOAD';
    canAutoSubmit = false;
    unsupportedReason = 'Google Apps Script FormApp không hỗ trợ tải tệp lên tự động (FILE_UPLOAD).';
  } else {
    type = 'UNSUPPORTED';
    canAutoSubmit = false;
    unsupportedReason = 'Loại câu hỏi không được Google Forms API/FormApp hỗ trợ tự động gửi.';
  }

  const pointValue = Number(q.grading?.pointValue ?? 0);
  const isGraded = Boolean(isQuizForm && pointValue > 0);
  const correctAnswers = (q.grading?.correctAnswers?.answers || [])
    .map((a: any) => String(a?.value ?? '').trim())
    .filter((v: string) => v.length > 0);
  const hasCorrectAnswersConfig = correctAnswers.length > 0;
  const isManualGraded =
    isGraded &&
    (type === 'TEXT' ||
      type === 'PARAGRAPH_TEXT' ||
      type === 'SCALE' ||
      type === 'DATE' ||
      type === 'TIME' ||
      type === 'DATETIME' ||
      !hasCorrectAnswersConfig);

  return {
    formId,
    itemId: String(item.itemId || ''),
    questionId,
    title,
    normalizedTitle: normalizeQuestionTitleKey(title),
    type,
    required,
    isGraded,
    maxPoints: isGraded ? pointValue : 0,
    options,
    correctAnswers,
    hasCorrectAnswersConfig,
    isManualGraded,
    canAutoSubmit,
    unsupportedReason,
    includeTime,
    includeYear,
    scaleLow,
    scaleHigh,
  };
}

/**
 * Fetches full structure & grading config of a Google Form via Forms REST API v1.
 */
export async function scanFormForBatch(
  token: string,
  formId: string,
  fallbackTitle?: string
): Promise<BatchFormMetadata> {
  try {
    const res = await fetch(`https://forms.googleapis.com/v1/forms/${encodeURIComponent(formId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      const msg =
        res.status === 401
          ? `${BATCH_TOKEN_EXPIRED_CODE}: Phiên đăng nhập Google đã hết hạn. Vui lòng đăng nhập lại để quét biểu mẫu.`
          : res.status === 403
            ? 'Không có quyền đọc cấu trúc biểu mẫu này.'
            : res.status === 404
              ? 'Không tìm thấy biểu mẫu trên Google Drive.'
              : errBody?.error?.message || `Lỗi HTTP ${res.status}`;
      return {
        formId,
        title: fallbackTitle || formId,
        isAcceptingResponses: false,
        isQuiz: false,
        totalQuestions: 0,
        gradedQuestionsCount: 0,
        ungradedQuestionsCount: 0,
        maxScore: 0,
        autoGradableMaxScore: 0,
        manualGradedCount: 0,
        unsupportedItemsCount: 0,
        hasAccess: false,
        accessError: msg,
        canProceed: false,
        blockReason: msg,
        questions: [],
        scannedAt: new Date().toISOString(),
      };
    }

    const data = await res.json();
    const isQuiz = Boolean(data.settings?.quizSettings?.isQuiz);
    const title = String(data.info?.title || fallbackTitle || formId).trim();
    const description = data.info?.description ? String(data.info.description) : undefined;
    const isAcceptingResponses =
      data.publishSettings?.publishState?.isAcceptingResponses !== false;

    const questions: BatchQuestionItem[] = [];
    for (const item of data.items || []) {
      const parsed = parseGoogleFormItem(formId, isQuiz, item);
      if (parsed) questions.push(parsed);
    }

    const gradedQuestions = questions.filter((q) => q.isGraded);
    const autoGradableMaxScore = gradedQuestions
      .filter((q) => !q.isManualGraded && q.canAutoSubmit)
      .reduce((s, q) => s + q.maxPoints, 0);
    const maxScore = gradedQuestions.reduce((s, q) => s + q.maxPoints, 0);
    const manualGradedCount = gradedQuestions.filter((q) => q.isManualGraded).length;
    const unsupportedItemsCount = questions.filter((q) => !q.canAutoSubmit).length;
    const requiredUnsupported = questions.some((q) => !q.canAutoSubmit && q.required);

    let blockReason: string | undefined;
    if (!isAcceptingResponses) {
      blockReason = 'Biểu mẫu đang ngừng nhận phản hồi.';
    } else if (requiredUnsupported) {
      blockReason = 'Biểu mẫu có câu hỏi bắt buộc không được FormApp hỗ trợ tự động gửi.';
    } else if (questions.length === 0) {
      blockReason = 'Biểu mẫu chưa có câu hỏi nào.';
    }

    return {
      formId,
      title,
      description,
      isAcceptingResponses,
      isQuiz,
      totalQuestions: questions.length,
      gradedQuestionsCount: gradedQuestions.length,
      ungradedQuestionsCount: questions.length - gradedQuestions.length,
      maxScore: Math.round(maxScore * 100) / 100,
      autoGradableMaxScore: Math.round(autoGradableMaxScore * 100) / 100,
      manualGradedCount,
      unsupportedItemsCount,
      hasAccess: true,
      canProceed: !blockReason,
      blockReason,
      questions,
      scannedAt: new Date().toISOString(),
    };
  } catch (err: any) {
    return {
      formId,
      title: fallbackTitle || formId,
      isAcceptingResponses: false,
      isQuiz: false,
      totalQuestions: 0,
      gradedQuestionsCount: 0,
      ungradedQuestionsCount: 0,
      maxScore: 0,
      autoGradableMaxScore: 0,
      manualGradedCount: 0,
      unsupportedItemsCount: 0,
      hasAccess: false,
      accessError: err?.message || 'Lỗi mạng khi quét biểu mẫu.',
      canProceed: false,
      blockReason: err?.message || 'Lỗi mạng khi quét biểu mẫu.',
      questions: [],
      scannedAt: new Date().toISOString(),
    };
  }
}

/**
 * Ensures all 7 isolated BATCH_* tabs exist inside a Google Spreadsheet with proper headers.
 */
export async function ensureBatchSheetTabs(token: string, spreadsheetId: string): Promise<void> {
  const metaRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties.title`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!metaRes.ok) {
    if (metaRes.status === 401) throw createBatchTokenExpiredError();
    throw new Error(`Không thể đọc cấu trúc Google Sheet chiến dịch (HTTP ${metaRes.status}).`);
  }
  const meta = await metaRes.json();
  const existingTitles = new Set<string>(
    (meta.sheets || []).map((s: any) => String(s.properties?.title || ''))
  );

  const requiredTabs = Object.values(BATCH_SHEET_TABS);
  const requests = requiredTabs
    .filter((tab) => !existingTitles.has(tab))
    .map((title) => ({ addSheet: { properties: { title } } }));

  if (requests.length > 0) {
    const batchRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ requests }),
      }
    );
    if (!batchRes.ok) {
      if (batchRes.status === 401) throw createBatchTokenExpiredError();
      throw new Error(`Không thể tạo đầy đủ 7 trang tính BATCH_* trong Google Sheet (HTTP ${batchRes.status}).`);
    }
  }

  // Write headers on row 1 of each tab
  const data = requiredTabs.map((tab) => ({
    range: `'${tab}'!A1`,
    values: [BATCH_SHEET_HEADERS[tab]],
  }));

  const headerRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ valueInputOption: 'RAW', data }),
    }
  );
  if (!headerRes.ok) {
    if (headerRes.status === 401) throw createBatchTokenExpiredError();
    throw new Error(`Không thể ghi tiêu đề 7 trang tính BATCH_* (HTTP ${headerRes.status}).`);
  }
}

/**
 * Creates a brand-new dedicated Google Spreadsheet containing all 7 BATCH_* tabs.
 * Never touches any original Form Responses sheet.
 */
export async function createBatchCampaignSpreadsheet(
  token: string,
  title: string,
  folderId: string
): Promise<{ spreadsheetId: string; url: string }> {
  const spreadsheetId = await createSpreadsheetREST(token, title, folderId);
  if (!spreadsheetId) {
    throw new Error('Không nhận được Spreadsheet ID sau khi tạo Google Sheet.');
  }
  await ensureBatchSheetTabs(token, spreadsheetId);
  return {
    spreadsheetId,
    url: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
  };
}

/**
 * Persists full campaign configuration + generated schedule into the 7 BATCH_* tabs.
 * Never writes OAuth tokens into Google Sheets.
 */
export async function saveBatchCampaignToSheets(
  token: string,
  spreadsheetId: string,
  campaign: BatchCampaignConfig,
  formMetas: BatchFormMetadata[],
  schedule: BatchScheduleItem[],
  options?: { skipEnsureTabs?: boolean }
): Promise<void> {
  if (!options?.skipEnsureTabs) {
    await ensureBatchSheetTabs(token, spreadsheetId);
  }

  // Keep ConfigJSON compact to stay strictly under Google Sheets' 50,000-char cell limit.
  // Detailed sharedFields & question mappings are stored in dedicated BATCH_FIELDS rows.
  const safeConfig = {
    ...campaign,
    sharedFields: [],
    nearMatchSuggestions: [],
    updatedAt: new Date().toISOString(),
  };

  let configJsonStr = JSON.stringify(safeConfig);
  if (configJsonStr.length > 48000) {
    configJsonStr = JSON.stringify({
      ...safeConfig,
      fieldValues: {},
    });
  }

  const campaignRow = [
    safeConfig.campaignId,
    safeConfig.campaignName,
    safeConfig.status,
    safeConfig.mode,
    safeConfig.createdAt,
    safeConfig.updatedAt,
    safeConfig.startTimeLocal,
    safeConfig.estimatedEndLocal || '',
    safeConfig.selectedFormIds.length,
    schedule.length,
    safeConfig.completedCount,
    safeConfig.failedCount,
    spreadsheetId,
    configJsonStr,
  ];

  const metaMap = new Map(formMetas.map((m) => [m.formId, m]));
  const formRows = safeConfig.formPlans
    .filter((p) => safeConfig.selectedFormIds.includes(p.formId))
    .sort((a, b) => a.order - b.order)
    .map((p) => {
      const m = metaMap.get(p.formId);
      return [
        safeConfig.campaignId,
        p.order,
        p.formId,
        m?.title || p.formId,
        m?.isAcceptingResponses ? 'TRUE' : 'FALSE',
        m?.isQuiz ? 'TRUE' : 'FALSE',
        m?.totalQuestions ?? 0,
        m?.gradedQuestionsCount ?? 0,
        m?.maxScore ?? 0,
        p.targetCount,
        p.minGapDays,
        p.scoreTargetEnabled ? 'TRUE' : 'FALSE',
        p.minScore,
        p.maxScore,
        0,
        0,
      ];
    });

  const fieldRows = campaign.sharedFields.map((f) => [
    safeConfig.campaignId,
    f.fieldKey,
    f.displayTitle,
    f.representativeType,
    f.formsCount,
    JSON.stringify(f.formIds),
    JSON.stringify(
      f.members.map((m) => ({
        formId: m.formId,
        questionId: m.questionId,
        itemId: m.itemId,
        originalTitle: m.originalTitle,
        type: m.type,
      }))
    ),
    f.isConfirmed ? 'TRUE' : 'FALSE',
  ]);

  // Also persist Nhóm B (Quiz) question metadata so Apps Script can resolve hex itemId/questionId -> FormApp decimal item.getId() or title!
  const quizFieldRows = formMetas.flatMap((meta) =>
    meta.questions
      .filter((q) => q.isGraded && q.canAutoSubmit)
      .map((q) => [
        safeConfig.campaignId,
        `QUIZ::${meta.formId}::${q.questionId}`,
        q.title,
        q.type,
        1,
        JSON.stringify([meta.formId]),
        JSON.stringify([
          {
            formId: meta.formId,
            questionId: q.questionId,
            itemId: q.itemId,
            originalTitle: q.title,
            type: q.type,
          },
        ]),
        'QUIZ_B',
      ])
  );
  const allFieldRows = [...fieldRows, ...quizFieldRows];

  const fieldValueRows = Object.values(safeConfig.fieldValues).map((v) => [
    safeConfig.campaignId,
    v.fieldKey,
    v.inputMode,
    v.rawText,
    JSON.stringify(v.parsedValues),
    v.dateStart || '',
    v.dateEnd || '',
    v.timeStart || '',
    v.timeEnd || '',
  ]);

  const scheduleRows = schedule.map((s) => [
    s.submissionKey,
    s.campaignId,
    s.globalIndex,
    s.formId,
    s.formTitle,
    s.formSubmissionIndex,
    s.plannedIso,
    s.plannedDateLocal,
    s.plannedTimeLocal,
    s.status,
    s.retryCount,
    s.projectedScore === null ? '' : s.projectedScore,
    JSON.stringify(s.fieldValuesMap),
    JSON.stringify(s.quizAnswersMap),
    s.responseId || '',
    s.actualScore === null ? '' : s.actualScore,
    s.scoreStatus,
    s.errorMessage || '',
    s.submittedAt || '',
  ]);

  // Clear old data rows for clean rewrite of this single-campaign spreadsheet
  const clearRanges = [
    `'${BATCH_SHEET_TABS.CAMPAIGNS}'!A2:Z`,
    `'${BATCH_SHEET_TABS.FORMS}'!A2:Z`,
    `'${BATCH_SHEET_TABS.FIELDS}'!A2:Z`,
    `'${BATCH_SHEET_TABS.FIELD_VALUES}'!A2:Z`,
    `'${BATCH_SHEET_TABS.SCHEDULES}'!A2:Z`,
  ];
  const clearRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchClear`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ranges: clearRanges }),
    }
  );
  if (!clearRes.ok && clearRes.status === 401) {
    throw createBatchTokenExpiredError();
  }

  const data = [
    { range: `'${BATCH_SHEET_TABS.CAMPAIGNS}'!A2`, values: [campaignRow] },
    ...(formRows.length ? [{ range: `'${BATCH_SHEET_TABS.FORMS}'!A2`, values: formRows }] : []),
    ...(allFieldRows.length ? [{ range: `'${BATCH_SHEET_TABS.FIELDS}'!A2`, values: allFieldRows }] : []),
    ...(fieldValueRows.length
      ? [{ range: `'${BATCH_SHEET_TABS.FIELD_VALUES}'!A2`, values: fieldValueRows }]
      : []),
    ...(scheduleRows.length
      ? [{ range: `'${BATCH_SHEET_TABS.SCHEDULES}'!A2`, values: scheduleRows }]
      : []),
  ];

  const writeRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ valueInputOption: 'RAW', data }),
    }
  );

  if (!writeRes.ok) {
    if (writeRes.status === 401) {
      throw createBatchTokenExpiredError();
    }
    const err = await writeRes.json().catch(() => ({}));
    throw new Error(err?.error?.message || `Không thể lưu cấu hình chiến dịch vào Google Sheet (HTTP ${writeRes.status}).`);
  }
}

function rowsToObjects(rows: any[][] | undefined): Record<string, string>[] {
  if (!rows || rows.length < 2) return [];
  const headers = rows[0].map((h) => String(h || '').trim());
  return rows.slice(1).map((r) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      obj[h] = r[i] !== undefined && r[i] !== null ? String(r[i]) : '';
    });
    return obj;
  });
}

function parseJsonSafe<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/**
 * Reads live campaign dashboard snapshot directly from Google Sheets API v4.
 */
export async function loadBatchDashboardSnapshot(
  token: string,
  spreadsheetId: string
): Promise<BatchDashboardSnapshot> {
  const ranges = [
    `'${BATCH_SHEET_TABS.CAMPAIGNS}'!A1:N100`,
    `'${BATCH_SHEET_TABS.FORMS}'!A1:P200`,
    `'${BATCH_SHEET_TABS.SCHEDULES}'!A1:S5000`,
    `'${BATCH_SHEET_TABS.RESPONSES}'!A1:M5000`,
    `'${BATCH_SHEET_TABS.LOGS}'!A1:G2000`,
  ];

  const query = ranges.map((r) => `ranges=${encodeURIComponent(r)}`).join('&');
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchGet?${query}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );

  if (!res.ok) {
    if (res.status === 401) {
      throw createBatchTokenExpiredError(
        'Chiến dịch vẫn tiếp tục chạy ngầm trên Google Apps Script.'
      );
    }
    const errBody = await res.json().catch(() => ({}));
    const apiMsg = errBody?.error?.message ? `: ${errBody.error.message}` : '';
    throw new Error(`Không thể đọc dữ liệu tiến độ từ Google Sheet chiến dịch (HTTP ${res.status})${apiMsg}.`);
  }

  const body = await res.json();
  const valueRanges = body.valueRanges || [];
  const campaignRows = rowsToObjects(valueRanges[0]?.values);
  const formRows = rowsToObjects(valueRanges[1]?.values);
  const scheduleRows = rowsToObjects(valueRanges[2]?.values);
  const responseRows = rowsToObjects(valueRanges[3]?.values);
  const logRows = rowsToObjects(valueRanges[4]?.values);

  let campaign: BatchCampaignConfig | null = null;
  if (campaignRows.length > 0) {
    const latest = campaignRows[campaignRows.length - 1];
    campaign = parseJsonSafe<BatchCampaignConfig | null>(latest.ConfigJSON, null);
    if (campaign) {
      campaign.status = (latest.Status as BatchCampaignConfig['status']) || campaign.status;
      campaign.completedCount = Number(latest.CompletedCount || campaign.completedCount || 0);
      campaign.failedCount = Number(latest.FailedCount || campaign.failedCount || 0);
      campaign.spreadsheetId = spreadsheetId;
    }
  }

  const schedules: BatchScheduleItem[] = scheduleRows
    .filter((r) => r.SubmissionKey)
    .map((r) => ({
      submissionKey: r.SubmissionKey,
      campaignId: r.CampaignID,
      globalIndex: Number(r.GlobalIndex || 0),
      formId: r.FormID,
      formTitle: r.FormTitle,
      formSubmissionIndex: Number(r.FormSubmissionIndex || 0),
      plannedIso: r.PlannedIso,
      plannedDateLocal: r.PlannedDateLocal,
      plannedTimeLocal: r.PlannedTimeLocal,
      status: (r.Status as BatchScheduleItem['status']) || 'pending',
      retryCount: Number(r.RetryCount || 0),
      projectedScore: r.ProjectedScore === '' ? null : Number(r.ProjectedScore),
      fieldValuesMap: parseJsonSafe<Record<string, string>>(r.FieldValuesJSON, {}),
      fieldDisplayMap: parseJsonSafe<Record<string, string>>(r.FieldValuesJSON, {}),
      quizAnswersMap: parseJsonSafe<Record<string, string[]>>(r.QuizAnswersJSON, {}),
      responseId: r.ResponseID || undefined,
      actualScore: r.ActualScore === '' ? null : Number(r.ActualScore),
      scoreStatus: (r.ScoreStatus as BatchScheduleItem['scoreStatus']) || 'unknown',
      errorMessage: r.ErrorMessage || undefined,
      submittedAt: r.SubmittedAt || undefined,
    }));

  const responses: BatchResponseLog[] = responseRows
    .filter((r) => r.SubmissionKey)
    .map((r) => ({
      submissionKey: r.SubmissionKey,
      campaignId: r.CampaignID,
      submittedAt: r.SubmittedAt,
      formId: r.FormID,
      formTitle: r.FormTitle,
      formSubmissionIndex: Number(r.FormSubmissionIndex || 0),
      responseId: r.ResponseID,
      valuesSummary: r.ValuesSummary,
      projectedScore: r.ProjectedScore === '' ? null : Number(r.ProjectedScore),
      actualScore: r.ActualScore === '' ? null : Number(r.ActualScore),
      scoreStatus: (r.ScoreStatus as BatchResponseLog['scoreStatus']) || 'unknown',
      status: (r.Status as BatchResponseLog['status']) || 'completed',
      errorMessage: r.ErrorMessage || undefined,
    }));

  const logs: BatchLogEntry[] = logRows
    .filter((r) => r.LogID || r.Message)
    .map((r) => ({
      logId: r.LogID,
      campaignId: r.CampaignID,
      timestamp: r.Timestamp,
      level: (r.Level as BatchLogEntry['level']) || 'info',
      formId: r.FormID || undefined,
      submissionKey: r.SubmissionKey || undefined,
      message: r.Message,
    }))
    .reverse();

  const formsSummary = formRows.map((fr) => {
    const formSched = schedules.filter((s) => s.formId === fr.FormID);
    const completed = formSched.filter((s) => s.status === 'completed').length;
    const failed = formSched.filter((s) => s.status === 'failed').length;
    const target = Number(fr.TargetCount || formSched.length);
    return {
      formId: fr.FormID,
      formTitle: fr.FormTitle,
      targetCount: target,
      completedCount: completed,
      failedCount: failed,
      pendingCount: Math.max(0, target - completed - failed),
      isQuiz: fr.IsQuiz === 'TRUE',
      maxScore: Number(fr.MaxScore || 0),
      minScore: Number(fr.MinScore || 0),
      maxScoreTarget: Number(fr.MaxScoreTarget || 0),
    };
  });

  if (campaign) {
    campaign.completedCount = schedules.filter((s) => s.status === 'completed').length;
    campaign.failedCount = schedules.filter((s) => s.status === 'failed').length;
    campaign.totalPlanned = schedules.length || campaign.totalPlanned;
  }

  return {
    campaign,
    formsSummary,
    schedules,
    responses,
    logs,
    serverTime: new Date().toISOString(),
  };
}

/**
 * Calls the secured backend proxy `/api/batch/action` with Bearer token verification.
 */
export async function callBatchAppsScript(
  token: string,
  appsScriptUrl: string,
  action:
    | 'batch_init_sheets'
    | 'batch_start'
    | 'batch_pause'
    | 'batch_resume'
    | 'batch_stop'
    | 'batch_retry_failed'
    | 'batch_run_tick'
    | 'batch_ensure_trigger',
  payload: Record<string, any>
): Promise<any> {
  const res = await fetch('/api/batch/action', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      url: appsScriptUrl.trim(),
      action,
      payload,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.status === 'error') {
    if (res.status === 401) {
      throw createBatchTokenExpiredError();
    }
    if (res.status === 405) {
      throw new Error(
        data?.error ||
          'Máy chủ chưa hỗ trợ POST /api/batch/action (HTTP 405). Hãy triển khai lại (Redeploy) bản mới nhất lên Vercel.'
      );
    }
    throw new Error(data?.error || `Lỗi thực thi tác vụ ${action}.`);
  }
  return data;
}

/**
 * Exports multi-sheet Excel report (`xlsx`) for a batch campaign.
 */
export function exportBatchReportExcel(snapshot: BatchDashboardSnapshot): void {
  const wb = XLSX.utils.book_new();
  const c = snapshot.campaign;

  const overviewRows = [
    ['Tên chiến dịch', c?.campaignName || ''],
    ['Mã chiến dịch', c?.campaignId || ''],
    ['Trạng thái', c?.status || ''],
    ['Chế độ', c?.mode === 'run_now' ? 'Chạy ngay' : 'Chạy theo lịch (Apps Script)'],
    ['Bắt đầu (UTC+7)', c?.startTimeLocal || ''],
    ['Kết thúc dự kiến', c?.estimatedEndLocal || ''],
    ['Tổng số Form', snapshot.formsSummary.length],
    ['Tổng lượt dự kiến', c?.totalPlanned ?? snapshot.schedules.length],
    ['Hoàn thành', snapshot.schedules.filter((s) => s.status === 'completed').length],
    ['Thất bại', snapshot.schedules.filter((s) => s.status === 'failed').length],
    ['Chờ xử lý', snapshot.schedules.filter((s) => s.status === 'pending').length],
    ['Xuất báo cáo lúc', new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(overviewRows), 'TongQuan');

  const formRows = snapshot.formsSummary.map((f, idx) => ({
    STT: idx + 1,
    'Form ID': f.formId,
    'Tên biểu mẫu': f.formTitle,
    'Loại Quiz': f.isQuiz ? 'Có' : 'Không',
    'Điểm tối đa': f.maxScore,
    'Mục tiêu gửi': f.targetCount,
    'Hoàn thành': f.completedCount,
    'Thất bại': f.failedCount,
    'Chờ xử lý': f.pendingCount,
    'Khoảng điểm mục tiêu': f.isQuiz ? `${f.minScore} - ${f.maxScoreTarget}` : '-',
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(formRows), 'TienDoForm');

  const detailRows = snapshot.schedules.map((s) => ({
    'Submission Key': s.submissionKey,
    'Biểu mẫu': s.formTitle,
    'Lượt #': s.formSubmissionIndex,
    'Lịch dự kiến': `${s.plannedDateLocal} ${s.plannedTimeLocal}`,
    'Trạng thái': s.status,
    'Điểm dự kiến': s.projectedScore ?? '',
    'Điểm thực tế': s.actualScore ?? '',
    'Loại chấm': s.scoreStatus,
    'Response ID': s.responseId || '',
    'Gửi lúc': s.submittedAt || '',
    'Lỗi': s.errorMessage || '',
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(detailRows), 'ChiTietLuotGui');

  const logRows = snapshot.logs.map((l) => ({
    'Thời gian': l.timestamp,
    'Mức độ': l.level,
    'Form ID': l.formId || '',
    'Submission Key': l.submissionKey || '',
    'Nội dung': l.message,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(logRows), 'NhatKy');

  const safeName = (c?.campaignId || 'batch_report').replace(/[^a-zA-Z0-9_-]/g, '_');
  XLSX.writeFile(wb, `MEDFORM_Batch_${safeName}.xlsx`);
}

/**
 * Reusable Step 3 input presets persisted in localStorage (strictly NO tokens).
 */
export function loadBatchPresets(): BatchCampaignPreset[] {
  try {
    const raw = localStorage.getItem(PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveBatchPresets(presets: BatchCampaignPreset[]): void {
  try {
    localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(presets.slice(0, 30)));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Lightweight local cache of campaign pointers (ID, name, spreadsheetId, status).
 * Strictly NEVER stores OAuth tokens or secrets.
 */
export interface BatchCampaignPointer {
  campaignId: string;
  campaignName: string;
  spreadsheetId: string;
  status: string;
  updatedAt: string;
  totalPlanned: number;
  completedCount: number;
}

export function loadBatchCampaignPointers(): BatchCampaignPointer[] {
  try {
    const raw = localStorage.getItem(CAMPAIGNS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function upsertBatchCampaignPointer(ptr: BatchCampaignPointer): BatchCampaignPointer[] {
  const existing = loadBatchCampaignPointers().filter((p) => p.campaignId !== ptr.campaignId);
  const next = [ptr, ...existing].slice(0, 25);
  try {
    localStorage.setItem(CAMPAIGNS_CACHE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}
