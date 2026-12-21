/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  EXAM_SHEET_HEADERS,
  EXAM_SHEET_TABS,
  ExamAiAnalysis,
  ExamConfig,
  ExamDashboardSnapshot,
  ExamFormAudit,
  ExamLogEntry,
  ExamParticipant,
  ExamStatus,
} from './examTypes';
import {
  RawFormApiResponse,
  normalizeTextKey,
  reconcileExamSnapshotData,
} from './examEngine';
import {
  createSpreadsheetREST,
  toggleFormAcceptingStatus,
} from './googleApi';

const FORMS_API_URL = 'https://forms.googleapis.com/v1';
const SHEETS_API_URL = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart';

const getHeaders = (token: string) => ({
  Authorization: `Bearer ${token}`,
  'Content-Type': 'application/json',
});

/**
 * Fetch authoritative server timestamp so countdowns never rely on local PC clocks.
 */
export async function fetchServerTime(): Promise<{ serverTimeMs: number; iso: string; vietnamTime: string }> {
  const res = await fetch('/api/server-time', { cache: 'no-store' });
  if (!res.ok) {
    throw new Error('Không thể đồng bộ thời gian máy chủ.');
  }
  return res.json();
}

/**
 * Full real-time audit of a Google Form and its linked Google Sheet before creating an exam.
 */
export async function auditFormForExam(token: string, formId: string): Promise<ExamFormAudit> {
  const warnings: string[] = [];
  const formRes = await fetch(`${FORMS_API_URL}/forms/${formId}`, {
    headers: getHeaders(token),
  });
  if (!formRes.ok) {
    if (formRes.status === 401) throw new Error('TOKEN_EXPIRED: Phiên đăng nhập Google đã hết hạn.');
    throw new Error(`Không thể truy cập Google Form (HTTP ${formRes.status}).`);
  }
  const data = await formRes.json();

  const isQuiz = Boolean(data.settings?.quizSettings?.isQuiz);
  const emailCollectionType = String(data.settings?.emailCollectionType || 'DO_NOT_COLLECT');
  const collectsEmail = emailCollectionType !== 'DO_NOT_COLLECT';
  const isAcceptingResponses = Boolean(data.publishSettings?.publishState?.isAcceptingResponses ?? true);
  const linkedSheetId: string | null = data.linkedSheetId || null;

  let maxScore = 0;
  let hasManualGradableQuestions = false;
  let hasFullName = false;
  let hasEmailField = collectsEmail;
  let hasEmployeeCode = false;
  let fullNameTitle: string | undefined;
  let emailTitle: string | undefined;
  let employeeCodeTitle: string | undefined;

  const questions: ExamFormAudit['questions'] = [];
  const items: any[] = Array.isArray(data.items) ? data.items : [];

  for (const item of items) {
    if (item.questionItem?.question) {
      const q = item.questionItem.question;
      const title = String(item.title || 'Không có tiêu đề');
      const norm = normalizeTextKey(title);

      if (!hasFullName && (norm.includes('hovaten') || norm.includes('hoten') || norm === 'ten' || norm.includes('fullname'))) {
        hasFullName = true;
        fullNameTitle = title;
      }
      if (!emailTitle && (norm.includes('email') || norm.includes('mail'))) {
        hasEmailField = true;
        emailTitle = title;
      }
      if (
        !hasEmployeeCode &&
        (norm.includes('manhanvien') ||
          norm.includes('manv') ||
          norm.includes('mathisinh') ||
          norm.includes('masv') ||
          norm.includes('maso') ||
          norm.includes('employeecode'))
      ) {
        hasEmployeeCode = true;
        employeeCodeTitle = title;
      }

      const points = Number(q.grading?.pointValue || 0);
      if (Number.isFinite(points) && points > 0) {
        maxScore += points;
        if (q.textQuestion) {
          hasManualGradableQuestions = true;
        }
      }

      let qType = 'TEXT';
      if (q.choiceQuestion) qType = q.choiceQuestion.type || 'RADIO';
      else if (q.scaleQuestion) qType = 'SCALE';
      else if (q.dateQuestion) qType = 'DATE';
      else if (q.timeQuestion) qType = 'TIME';
      else if (q.fileUploadQuestion) qType = 'FILE';
      else if (q.textQuestion?.paragraph) qType = 'PARAGRAPH';

      questions.push({
        id: q.questionId,
        title,
        type: qType,
        points: points > 0 ? points : undefined,
        hasAnswerKey: Array.isArray(q.grading?.correctAnswers?.answers) && q.grading.correctAnswers.answers.length > 0,
      });
    } else if (item.questionGroupItem?.questions) {
      for (const q of item.questionGroupItem.questions) {
        const points = Number(q.grading?.pointValue || 0);
        if (Number.isFinite(points) && points > 0) maxScore += points;
        questions.push({
          id: q.questionId,
          title: item.title ? `${item.title} [${q.rowQuestion?.title || ''}]` : q.rowQuestion?.title || '',
          type: q.choiceQuestion?.type || 'GRID',
          points: points > 0 ? points : undefined,
        });
      }
    }
  }

  // Check linked Sheet access
  let canAccessSheet = false;
  if (linkedSheetId) {
    try {
      const sheetRes = await fetch(
        `${SHEETS_API_URL}/${linkedSheetId}?fields=properties.title`,
        { headers: getHeaders(token) }
      );
      canAccessSheet = sheetRes.ok;
      if (!sheetRes.ok) {
        warnings.push(`Không thể truy cập Google Sheet liên kết (HTTP ${sheetRes.status}). Hãy kiểm tra quyền chia sẻ.`);
      }
    } catch {
      warnings.push('Không thể kết nối Google Sheet liên kết.');
    }
  } else {
    warnings.push('Biểu mẫu chưa liên kết Google Sheets. Bạn nên tạo Sheet quản lý kỳ thi trước khi bắt đầu.');
  }

  // Fetch existing responses (paginated) for baseline separation
  const existingResponseIds: string[] = [];
  try {
    let pageToken = '';
    for (let page = 0; page < 10; page++) {
      const qs = new URLSearchParams({ pageSize: '500' });
      if (pageToken) qs.set('pageToken', pageToken);
      const rRes = await fetch(`${FORMS_API_URL}/forms/${formId}/responses?${qs.toString()}`, {
        headers: getHeaders(token),
      });
      if (!rRes.ok) break;
      const rData = await rRes.json();
      const batch: any[] = Array.isArray(rData.responses) ? rData.responses : [];
      for (const item of batch) {
        if (item.responseId) existingResponseIds.push(String(item.responseId));
      }
      if (!rData.nextPageToken) break;
      pageToken = rData.nextPageToken;
    }
  } catch {
    // Non-fatal
  }

  if (!isQuiz) {
    warnings.push('Biểu mẫu chưa bật chế độ Bài kiểm tra (Quiz). Điểm số sẽ không thể tự động chấm.');
  } else if (maxScore <= 0) {
    warnings.push('Biểu mẫu đã bật Quiz nhưng chưa có câu hỏi nào được gán điểm số (pointValue > 0).');
  }
  if (hasManualGradableQuestions) {
    warnings.push('Biểu mẫu có câu hỏi tự luận có điểm — cần quản trị viên chấm thủ công trước khi chốt bảng xếp hạng chính thức.');
  }
  if (!collectsEmail && !emailTitle) {
    warnings.push('Biểu mẫu chưa bật thu thập Email và chưa có câu hỏi nhập Email.');
  }
  if (existingResponseIds.length > 0) {
    warnings.push(
      `Biểu mẫu đã có ${existingResponseIds.length} phản hồi cũ. Hệ thống sẽ lưu mốc tách biệt để không trộn dữ liệu cũ vào kỳ thi mới.`
    );
  }

  const missingFieldsWarning: string[] = [];
  if (!hasFullName) missingFieldsWarning.push('Chưa có trường "Họ và tên"');
  if (!hasEmailField) missingFieldsWarning.push('Chưa có thu thập Email / trường "Email"');
  if (!hasEmployeeCode) missingFieldsWarning.push('Chưa có trường "Mã nhân viên / Mã thí sinh"');

  return {
    formId: data.formId || formId,
    title: data.info?.title || 'Biểu mẫu không có tiêu đề',
    description: data.info?.description || '',
    responderUri: data.responderUri || '',
    isAcceptingResponses,
    linkedSheetId,
    canAccessForm: true,
    canAccessSheet,
    isQuiz,
    maxScore,
    hasManualGradableQuestions,
    emailCollectionType,
    collectsEmail,
    questionsCount: questions.length,
    existingResponsesCount: existingResponseIds.length,
    existingResponseIds,
    detectedFields: {
      hasFullName,
      hasEmail: hasEmailField,
      hasEmployeeCode,
      fullNameTitle,
      emailTitle,
      employeeCodeTitle,
    },
    missingFieldsWarning,
    warnings,
    questions,
    auditedAt: new Date().toISOString(),
  };
}

/**
 * Create a dedicated Google Spreadsheet for exam management inside the active Drive folder.
 */
export async function createExamSpreadsheetInFolder(
  token: string,
  title: string,
  folderId?: string
): Promise<string> {
  const spreadsheetId = await createSpreadsheetREST(
    token,
    `${title} (Quản lý Thi trực tuyến)`,
    folderId || 'root'
  );
  await ensureExamSheetsStructure(token, spreadsheetId);
  return spreadsheetId;
}

/**
 * Ensure all 6 dedicated exam tabs exist in the Google Spreadsheet without touching original form response sheets.
 */
export async function ensureExamSheetsStructure(token: string, spreadsheetId: string): Promise<void> {
  const metaRes = await fetch(
    `${SHEETS_API_URL}/${spreadsheetId}?fields=sheets(properties(title,sheetId,gridProperties(rowCount)))`,
    { headers: getHeaders(token) }
  );
  if (!metaRes.ok) {
    throw new Error(`Không thể đọc cấu trúc Google Sheets (HTTP ${metaRes.status}).`);
  }
  const meta = await metaRes.json();
  const existingTitles = new Set<string>(
    (meta.sheets || []).map((s: any) => String(s?.properties?.title || ''))
  );

  const tabKeys = Object.keys(EXAM_SHEET_TABS) as Array<keyof typeof EXAM_SHEET_TABS>;
  const addRequests = tabKeys
    .filter((k) => !existingTitles.has(EXAM_SHEET_TABS[k]))
    .map((k) => ({
      addSheet: {
        properties: {
          title: EXAM_SHEET_TABS[k],
          gridProperties: { frozenRowCount: 1 },
        },
      },
    }));

  if (addRequests.length > 0) {
    const batchRes = await fetch(`${SHEETS_API_URL}/${spreadsheetId}:batchUpdate`, {
      method: 'POST',
      headers: getHeaders(token),
      body: JSON.stringify({ requests: addRequests }),
    });
    if (!batchRes.ok) {
      throw new Error(`Không thể tạo các sheet quản lý kỳ thi (HTTP ${batchRes.status}).`);
    }
  }

  // Write headers only if row 1 is empty
  for (const k of tabKeys) {
    const tabName = EXAM_SHEET_TABS[k];
    const checkRes = await fetch(
      `${SHEETS_API_URL}/${spreadsheetId}/values/${encodeURIComponent(`'${tabName}'!A1:Z1`)}`,
      { headers: getHeaders(token) }
    );
    const checkData = checkRes.ok ? await checkRes.json() : {};
    const existingRow = Array.isArray(checkData.values) && checkData.values[0] ? checkData.values[0] : [];
    if (existingRow.length === 0) {
      await fetch(
        `${SHEETS_API_URL}/${spreadsheetId}/values/${encodeURIComponent(`'${tabName}'!A1`)}?valueInputOption=RAW`,
        {
          method: 'PUT',
          headers: getHeaders(token),
          body: JSON.stringify({ values: [EXAM_SHEET_HEADERS[k]] }),
        }
      );
    }
  }
}

async function readTabObjects(
  token: string,
  spreadsheetId: string,
  tabName: string
): Promise<Array<Record<string, string> & { _rowIndex: number }>> {
  const res = await fetch(
    `${SHEETS_API_URL}/${spreadsheetId}/values/${encodeURIComponent(`'${tabName}'!A1:Z5000`)}?valueRenderOption=FORMATTED_VALUE`,
    { headers: getHeaders(token) }
  );
  if (!res.ok) return [];
  const data = await res.json();
  const values: string[][] = Array.isArray(data.values) ? data.values : [];
  if (values.length <= 1) return [];
  const headers = values[0].map((h) => String(h || '').trim());
  const rows: Array<Record<string, string> & { _rowIndex: number }> = [];
  for (let i = 1; i < values.length; i++) {
    const r = values[i];
    if (!Array.isArray(r) || !r.some((c) => String(c || '').trim() !== '')) continue;
    const obj: any = { _rowIndex: i + 1 };
    headers.forEach((h, idx) => {
      obj[h] = String(r[idx] ?? '');
    });
    rows.push(obj);
  }
  return rows;
}

/**
 * Save or update an ExamConfig inside EXAM_CONFIG sheet directly via Google Sheets API.
 */
export async function saveExamConfigToSheet(token: string, exam: ExamConfig): Promise<void> {
  await ensureExamSheetsStructure(token, exam.spreadsheetId);
  const rows = await readTabObjects(token, exam.spreadsheetId, EXAM_SHEET_TABS.CONFIG);
  const existing = rows.find((r) => r.ExamID === exam.examId);
  const nowIso = new Date().toISOString();
  const updatedExam: ExamConfig = {
    ...exam,
    createdAt: exam.createdAt || nowIso,
    updatedAt: nowIso,
  };

  const rowValues = [
    updatedExam.examId,
    updatedExam.formId,
    updatedExam.spreadsheetId,
    updatedExam.examName,
    updatedExam.startTimeIso || updatedExam.startTimeLocal,
    updatedExam.endTimeIso || updatedExam.endTimeLocal,
    String(updatedExam.durationMinutes || 0),
    updatedExam.status,
    updatedExam.adminEmails.join(', '),
    updatedExam.reportEmails.join(', '),
    updatedExam.createdAt,
    updatedExam.updatedAt,
    JSON.stringify(updatedExam),
  ];

  if (existing) {
    await fetch(
      `${SHEETS_API_URL}/${exam.spreadsheetId}/values/${encodeURIComponent(
        `'${EXAM_SHEET_TABS.CONFIG}'!A${existing._rowIndex}:M${existing._rowIndex}`
      )}?valueInputOption=RAW`,
      {
        method: 'PUT',
        headers: getHeaders(token),
        body: JSON.stringify({ values: [rowValues] }),
      }
    );
  } else {
    await fetch(
      `${SHEETS_API_URL}/${exam.spreadsheetId}/values/${encodeURIComponent(
        `'${EXAM_SHEET_TABS.CONFIG}'!A1`
      )}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        headers: getHeaders(token),
        body: JSON.stringify({ values: [rowValues] }),
      }
    );
  }
}

/**
 * Load all ExamConfig rows across a list of known Google Spreadsheet IDs.
 */
export async function loadExamsFromSpreadsheets(
  token: string,
  spreadsheetIds: string[]
): Promise<ExamConfig[]> {
  const uniqueIds = Array.from(new Set(spreadsheetIds.filter(Boolean)));
  const examMap = new Map<string, ExamConfig>();

  await Promise.all(
    uniqueIds.map(async (ssId) => {
      try {
        const rows = await readTabObjects(token, ssId, EXAM_SHEET_TABS.CONFIG);
        for (const r of rows) {
          if (!r.ExamID) continue;
          let parsed: Partial<ExamConfig> = {};
          try {
            parsed = r.ConfigJSON ? JSON.parse(r.ConfigJSON) : {};
          } catch {
            // Fallback to flat columns
          }
          const cfg: ExamConfig = {
            ...(parsed as ExamConfig),
            examId: r.ExamID,
            formId: parsed.formId || r.FormID || '',
            spreadsheetId: parsed.spreadsheetId || r.SpreadsheetID || ssId,
            examName: parsed.examName || r.ExamName || 'Kỳ thi chưa đặt tên',
            status: (parsed.status || r.Status || 'scheduled') as ExamStatus,
            updatedAt: r.UpdatedAt || parsed.updatedAt || '',
            createdAt: r.CreatedAt || parsed.createdAt || '',
          };
          const prev = examMap.get(cfg.examId);
          if (!prev || (cfg.updatedAt && cfg.updatedAt > (prev.updatedAt || ''))) {
            examMap.set(cfg.examId, cfg);
          }
        }
      } catch {
        // Sheet may not have EXAM_CONFIG yet
      }
    })
  );

  return Array.from(examMap.values()).sort((a, b) =>
    (b.createdAt || '').localeCompare(a.createdAt || '')
  );
}

/**
 * Append a structured activity entry into EXAM_LOGS sheet.
 */
export async function appendExamLogToSheet(
  token: string,
  spreadsheetId: string,
  entry: ExamLogEntry
): Promise<void> {
  try {
    await fetch(
      `${SHEETS_API_URL}/${spreadsheetId}/values/${encodeURIComponent(
        `'${EXAM_SHEET_TABS.LOGS}'!A1`
      )}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        headers: getHeaders(token),
        body: JSON.stringify({
          values: [
            [
              entry.timestamp || new Date().toISOString(),
              entry.examId,
              entry.action,
              entry.description,
              entry.status,
              entry.errorMessage || '',
            ],
          ],
        }),
      }
    );
  } catch {
    // Do not interrupt user workflow on non-critical log write failure
  }
}

/**
 * Fetch detailed Google Form responses including exact Quiz totalScore & per-item grade status.
 */
export async function fetchExamFormResponsesWithScores(
  token: string,
  formId: string
): Promise<{ responses: RawFormApiResponse[]; questionTitleMap: Record<string, string>; isAccepting: boolean | null; hasManualGradable: boolean }> {
  // Fetch form structure to map questionId -> title
  const formRes = await fetch(`${FORMS_API_URL}/forms/${formId}`, {
    headers: getHeaders(token),
  });
  const questionTitleMap: Record<string, string> = {};
  let isAccepting: boolean | null = null;
  let hasManualGradable = false;
  if (formRes.ok) {
    const fData = await formRes.json();
    isAccepting = fData.publishSettings?.publishState?.isAcceptingResponses ?? null;
    for (const item of fData.items || []) {
      if (item.questionItem?.question) {
        const q = item.questionItem.question;
        questionTitleMap[q.questionId] = item.title || q.questionId;
        if (q.textQuestion && Number(q.grading?.pointValue || 0) > 0) {
          hasManualGradable = true;
        }
      } else if (item.questionGroupItem?.questions) {
        for (const q of item.questionGroupItem.questions) {
          questionTitleMap[q.questionId] = item.title
            ? `${item.title} [${q.rowQuestion?.title || ''}]`
            : q.rowQuestion?.title || q.questionId;
        }
      }
    }
  }

  const responses: RawFormApiResponse[] = [];
  let pageToken = '';
  for (let page = 0; page < 20; page++) {
    const qs = new URLSearchParams({ pageSize: '500' });
    if (pageToken) qs.set('pageToken', pageToken);
    const res = await fetch(`${FORMS_API_URL}/forms/${formId}/responses?${qs.toString()}`, {
      headers: getHeaders(token),
    });
    if (!res.ok) break;
    const data = await res.json();
    const list: any[] = Array.isArray(data.responses) ? data.responses : [];
    for (const r of list) {
      const answers: Record<string, string> = {};
      let hasUngradedAnswer = false;
      if (r.answers) {
        Object.entries(r.answers).forEach(([qId, ansObj]: [string, any]) => {
          const vals = ansObj?.textAnswers?.answers?.map((a: any) => a.value).filter(Boolean) || [];
          answers[qId] = vals.join(', ');
          if (ansObj?.grade && ansObj.grade.score === undefined) {
            hasUngradedAnswer = true;
          }
        });
      }
      responses.push({
        responseId: String(r.responseId || ''),
        createTime: String(r.createTime || ''),
        lastSubmittedTime: String(r.lastSubmittedTime || r.createTime || ''),
        respondentEmail: String(r.respondentEmail || ''),
        totalScore: typeof r.totalScore === 'number' ? r.totalScore : undefined,
        answers,
        hasUngradedAnswer,
      });
    }
    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }

  return { responses, questionTitleMap, isAccepting, hasManualGradable };
}

/**
 * Full live snapshot sync combining real Google Forms API + real Google Sheets tabs + authoritative server time.
 */
export async function syncExamLiveSnapshot(
  token: string,
  exam: ExamConfig
): Promise<ExamDashboardSnapshot> {
  const warnings: string[] = [];
  const serverTime = await fetchServerTime().catch(() => ({
    serverTimeMs: Date.now(),
    iso: new Date().toISOString(),
    vietnamTime: '',
  }));

  const [formData, participantRows, logRows] = await Promise.all([
    fetchExamFormResponsesWithScores(token, exam.formId),
    readTabObjects(token, exam.spreadsheetId, EXAM_SHEET_TABS.PARTICIPANTS),
    readTabObjects(token, exam.spreadsheetId, EXAM_SHEET_TABS.LOGS),
  ]);

  const participants: ExamParticipant[] = participantRows
    .filter((r) => r.ExamID === exam.examId)
    .map((r) => ({
      participantId: r.ParticipantID || '',
      examId: r.ExamID,
      fullName: r.FullName || '',
      email: r.Email || '',
      employeeCode: r.EmployeeCode || '',
      sessionId: r.SessionID || '',
      startTime: r.StartTime || '',
      lastHeartbeat: r.LastHeartbeat || '',
      submitTime: r.SubmitTime || '',
      status: (r.Status || 'in_progress') as ExamParticipant['status'],
    }));

  const logs: ExamLogEntry[] = logRows
    .filter((r) => r.ExamID === exam.examId)
    .map((r) => ({
      timestamp: r.Timestamp || '',
      examId: r.ExamID,
      action: r.Action || '',
      description: r.Description || '',
      status: (r.Status || 'info') as ExamLogEntry['status'],
      errorMessage: r.ErrorMessage || undefined,
    }))
    .reverse()
    .slice(0, 100);

  if (participants.length === 0 && formData.responses.length > 0) {
    warnings.push(
      'Chưa ghi nhận thí sinh qua trang trung gian — số liệu đang đếm trực tiếp từ các bài đã nộp trên Google Forms.'
    );
  }

  const updatedExam: ExamConfig = {
    ...exam,
    isFormAccepting: formData.isAccepting !== null ? formData.isAccepting : exam.isFormAccepting,
    lastSyncedAt: serverTime.iso,
  };

  const reconciled = reconcileExamSnapshotData({
    exam: updatedExam,
    participants,
    responses: formData.responses,
    questionTitleMap: formData.questionTitleMap,
    serverNowMs: serverTime.serverTimeMs,
    hasManualGradableQuestions: formData.hasManualGradable,
  });

  return {
    exam: updatedExam,
    serverTimeMs: serverTime.serverTimeMs,
    syncedAtIso: serverTime.iso,
    participants: reconciled.participants,
    results: reconciled.results,
    ranking: reconciled.ranking,
    top3: reconciled.top3,
    stats: reconciled.stats,
    logs,
    sourceMode: participants.length > 0 ? 'sheets_and_forms' : 'forms_only',
    warnings,
  };
}

/**
 * Call Apps Script exam action securely via backend /api/exam/action endpoint.
 */
export async function callExamAppsScriptAction(params: {
  token?: string | null;
  appsScriptUrl: string;
  action: string;
  payload?: Record<string, any>;
}): Promise<any> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (params.token) {
    headers.Authorization = `Bearer ${params.token}`;
  }
  const res = await fetch('/api/exam/action', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      url: params.appsScriptUrl.trim(),
      action: params.action,
      payload: params.payload || {},
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.status === 'error') {
    throw new Error(data?.error || `Lỗi thực thi Apps Script (${params.action}, HTTP ${res.status}).`);
  }
  return data;
}

/**
 * Change Google Form accepting status directly via REST (with Apps Script confirmation when available).
 */
export async function setExamFormAcceptingVerified(params: {
  token: string;
  formId: string;
  isAccepting: boolean;
  appsScriptUrl?: string;
}): Promise<{ verified: boolean; method: 'apps_script' | 'forms_api' }> {
  if (params.appsScriptUrl) {
    const res = await fetch('/api/apps-script-proxy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: params.appsScriptUrl.trim(),
        payload: {
          action: 'toggle_accepting',
          formId: params.formId,
          isAccepting: params.isAccepting,
          ensureTrigger: true,
        },
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.status === 'success') {
      return { verified: true, method: 'apps_script' };
    }
  }
  const ok = await toggleFormAcceptingStatus(params.token, params.formId, params.isAccepting);
  if (!ok) {
    throw new Error('Google Forms API không xác nhận thay đổi trạng thái nhận phản hồi.');
  }
  return { verified: true, method: 'forms_api' };
}

/**
 * Generate structured AI exam analysis via backend Gemini endpoint.
 */
export async function generateExamAiReport(
  snapshot: ExamDashboardSnapshot
): Promise<ExamAiAnalysis> {
  const payload = {
    exam: {
      examId: snapshot.exam.examId,
      examName: snapshot.exam.examName,
      startTimeLocal: snapshot.exam.startTimeLocal,
      endTimeLocal: snapshot.exam.endTimeLocal,
      durationMinutes: snapshot.exam.durationMinutes,
      maxScore: snapshot.exam.maxScore,
      passScorePercent: snapshot.exam.passScorePercent,
      isQuizForm: snapshot.exam.isQuizForm,
    },
    stats: snapshot.stats,
    topRanking: snapshot.ranking.slice(0, 20).map((r) => ({
      rank: r.rank,
      score: r.score,
      maxScore: r.maxScore,
      scorePercent: r.scorePercent,
      durationLabel: r.durationLabel,
      isLate: r.isLate,
    })),
  };

  const res = await fetch('/api/gemini/exam-analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || 'Không thể tạo phân tích AI cho kỳ thi.');
  }
  return data as ExamAiAnalysis;
}

/**
 * Upload an exam PDF report directly into the user's Google Drive folder.
 */
export async function uploadExamPdfToDrive(
  token: string,
  fileName: string,
  pdfBlob: Blob,
  folderId?: string
): Promise<{ id: string; webViewLink: string }> {
  const metadata: Record<string, any> = {
    name: fileName,
    mimeType: 'application/pdf',
  };
  if (folderId) {
    metadata.parents = [folderId];
  }

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', pdfBlob, fileName);

  const res = await fetch(`${DRIVE_UPLOAD_URL}&fields=id,webViewLink`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: form,
  });
  if (!res.ok) {
    throw new Error(`Không thể lưu báo cáo PDF lên Google Drive (HTTP ${res.status}).`);
  }
  const data = await res.json();
  return {
    id: data.id,
    webViewLink: data.webViewLink || `https://drive.google.com/file/d/${data.id}/view`,
  };
}
