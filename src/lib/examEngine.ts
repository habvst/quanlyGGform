/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ExamConfig,
  ExamParticipant,
  ExamRankingRow,
  ExamResultRow,
  ExamScoreBucket,
  ExamStatistics,
  ExamStatus,
  ParticipantStatus,
  ResultGradeStatus,
} from './examTypes';

const HEARTBEAT_DISCONNECT_MS = 2 * 60 * 1000; // 2 minutes without heartbeat -> disconnected

/**
 * Convert a Vietnam local datetime string (YYYY-MM-DDTHH:mm) into UTC ISO string.
 */
export function vietnamLocalToUtcIso(localStr: string): string {
  if (!localStr) return '';
  const trimmed = localStr.trim();
  if (/(Z|[+-]\d{2}:\d{2})$/i.test(trimmed)) {
    const d = new Date(trimmed);
    return Number.isNaN(d.getTime()) ? '' : d.toISOString();
  }
  const normalized = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)
    ? `${trimmed}:00+07:00`
    : `${trimmed}+07:00`;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString();
}

/**
 * Format an ISO timestamp or ms into Vietnam display format (dd/MM/yyyy HH:mm:ss).
 */
export function formatVietnamDateTime(input?: string | number | null, includeSeconds = false): string {
  if (input === undefined || input === null || input === '') return '—';
  const d = typeof input === 'number' ? new Date(input) : new Date(input);
  if (Number.isNaN(d.getTime())) return String(input);
  return d.toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    ...(includeSeconds ? { second: '2-digit' } : {}),
    hour12: false,
  });
}

/**
 * Format duration in seconds to HH:MM:SS or mm:ss.
 */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

/**
 * Format countdown ms strictly as HH:MM:SS.
 */
export function formatCountdownHMS(ms: number): string {
  const clamped = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
}

/**
 * Generate a safe unique Exam ID like EX-20261225-A3F9.
 */
export function generateExamId(examDate?: string): string {
  const datePart = (examDate || new Date().toISOString().slice(0, 10)).replace(/[^0-9]/g, '').slice(0, 8);
  const randPart = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `EX-${datePart}-${randPart}`;
}

/**
 * Build a safe file name slug without Vietnamese diacritics.
 */
export function slugifyVietnameseFilename(text: string): string {
  return (text || 'ky_thi')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toUpperCase()
    .slice(0, 60) || 'KY_THI';
}

/**
 * Compute authoritative email list parsed from comma/semicolon-separated string.
 */
export function parseEmailList(raw: string): string[] {
  return Array.from(
    new Set(
      (raw || '')
        .split(/[,;\n]+/)
        .map((s) => s.trim().toLowerCase())
        .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s))
    )
  );
}

/**
 * Normalize Vietnamese strings for fuzzy column/name matching.
 */
export function normalizeTextKey(input: string): string {
  return (input || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Compute real effective lifecycle status of an exam based on explicit state & server clock.
 */
export function computeExamLifecycleStatus(exam: ExamConfig, serverNowMs: number): ExamStatus {
  if (exam.status === 'ended') return 'ended';
  if (exam.status === 'paused') return 'paused';
  if (exam.status === 'draft') return 'draft';

  const startMs = exam.startTimeIso ? Date.parse(exam.startTimeIso) : NaN;
  const endMs = exam.endTimeIso ? Date.parse(exam.endTimeIso) : NaN;
  const graceMs = exam.allowLateSubmission ? Math.max(0, exam.lateGraceMinutes || 0) * 60 * 1000 : 0;

  if (Number.isFinite(endMs) && serverNowMs > endMs + graceMs) {
    return 'ended';
  }
  if (exam.status === 'active') return 'active';
  if (Number.isFinite(startMs) && serverNowMs >= startMs) {
    return 'active';
  }
  return 'scheduled';
}

/**
 * Compute personal deadline for a participant respecting both individual duration and global exam end.
 */
export function computePersonalDeadlineMs(exam: ExamConfig, participantStartMs: number): number {
  const globalEndMs = exam.endTimeIso ? Date.parse(exam.endTimeIso) : NaN;
  const graceMs = exam.allowLateSubmission ? Math.max(0, exam.lateGraceMinutes || 0) * 60 * 1000 : 0;
  const effectiveGlobalEnd = Number.isFinite(globalEndMs) ? globalEndMs + graceMs : Infinity;

  if (!exam.enforceTimeLimit || !exam.durationMinutes || exam.durationMinutes <= 0) {
    return effectiveGlobalEnd;
  }

  const individualEnd = participantStartMs + exam.durationMinutes * 60 * 1000;
  if (exam.allowExtension) {
    return Math.max(individualEnd, effectiveGlobalEnd);
  }
  return Math.min(individualEnd, effectiveGlobalEnd);
}

export interface RawFormApiResponse {
  responseId: string;
  createTime: string;
  lastSubmittedTime: string;
  respondentEmail: string;
  totalScore?: number;
  answers: Record<string, string>;
  hasUngradedAnswer?: boolean;
}

/**
 * Extract participant identification fields from a response using question titles.
 */
export function extractIdentityFromAnswers(
  answersByTitle: Record<string, string>,
  fallbackEmail: string
): { fullName: string; email: string; employeeCode: string } {
  let fullName = '';
  let email = fallbackEmail && fallbackEmail !== 'Ẩn danh' ? fallbackEmail.trim() : '';
  let employeeCode = '';

  const entries = Object.entries(answersByTitle);
  for (const [rawKey, rawVal] of entries) {
    const val = String(rawVal || '').trim();
    if (!val) continue;
    const key = normalizeTextKey(rawKey);
    if (!fullName && (key.includes('hovaten') || key.includes('hoten') || key === 'ten' || key.includes('fullname') || key.includes('name'))) {
      fullName = val;
    } else if (!email && (key.includes('email') || key.includes('mail') || key.includes('thu'))) {
      email = val;
    } else if (
      !employeeCode &&
      (key.includes('manhanvien') ||
        key.includes('manv') ||
        key.includes('mathisinh') ||
        key.includes('masv') ||
        key.includes('maso') ||
        key.includes('employeecode') ||
        key.includes('candidateid'))
    ) {
      employeeCode = val;
    }
  }

  return {
    fullName: fullName || (email ? email.split('@')[0] : 'Thí sinh chưa rõ tên'),
    email: email || 'Chưa cung cấp',
    employeeCode,
  };
}

/**
 * Reconcile real Google Forms responses and EXAM_PARTICIPANTS rows into results, ranking, and stats.
 */
export function reconcileExamSnapshotData(params: {
  exam: ExamConfig;
  participants: ExamParticipant[];
  responses: RawFormApiResponse[];
  questionTitleMap: Record<string, string>;
  serverNowMs: number;
  hasManualGradableQuestions?: boolean;
}): {
  participants: ExamParticipant[];
  results: ExamResultRow[];
  ranking: ExamRankingRow[];
  top3: ExamRankingRow[];
  stats: ExamStatistics;
} {
  const { exam, responses, questionTitleMap, serverNowMs, hasManualGradableQuestions } = params;
  const baselineIdSet = new Set(exam.baselineResponseIds || []);
  const baselineCutoffMs = exam.baselineCutoffIso ? Date.parse(exam.baselineCutoffIso) : NaN;
  const examEndMs = exam.endTimeIso ? Date.parse(exam.endTimeIso) : NaN;
  const maxScore = exam.maxScore > 0 ? exam.maxScore : 0;

  // Deduplicate participants by participantId or email/employeeCode keeping earliest start & latest heartbeat
  const partMap = new Map<string, ExamParticipant>();
  for (const p of params.participants) {
    const dedupeKey = (p.email && p.email !== 'Chưa cung cấp'
      ? `email:${p.email.toLowerCase()}`
      : p.employeeCode
        ? `code:${p.employeeCode.toLowerCase()}`
        : `id:${p.participantId}`);
    const existing = partMap.get(dedupeKey);
    if (!existing) {
      partMap.set(dedupeKey, { ...p });
    } else {
      const exStart = Date.parse(existing.startTime || '') || Infinity;
      const curStart = Date.parse(p.startTime || '') || Infinity;
      const exHb = Date.parse(existing.lastHeartbeat || '') || 0;
      const curHb = Date.parse(p.lastHeartbeat || '') || 0;
      partMap.set(dedupeKey, {
        ...existing,
        startTime: curStart < exStart ? p.startTime : existing.startTime,
        lastHeartbeat: curHb > exHb ? p.lastHeartbeat : existing.lastHeartbeat,
        submitTime: p.submitTime || existing.submitTime,
        status: p.status === 'cancelled' ? 'cancelled' : p.status === 'submitted' ? 'submitted' : existing.status,
      });
    }
  }

  // Filter out pre-exam baseline responses & deduplicate by responseId
  const seenResponseIds = new Set<string>();
  const validResponses: RawFormApiResponse[] = [];
  for (const r of responses) {
    if (!r.responseId || seenResponseIds.has(r.responseId)) continue;
    seenResponseIds.add(r.responseId);
    if (baselineIdSet.has(r.responseId)) continue;
    const submitMs = Date.parse(r.lastSubmittedTime || r.createTime || '');
    if (Number.isFinite(baselineCutoffMs) && Number.isFinite(submitMs) && submitMs < baselineCutoffMs) {
      continue;
    }
    validResponses.push(r);
  }

  const results: ExamResultRow[] = [];
  const matchedParticipantKeys = new Set<string>();

  for (const r of validResponses) {
    const answersByTitle: Record<string, string> = {};
    Object.entries(r.answers || {}).forEach(([qId, val]) => {
      const title = questionTitleMap[qId] || qId;
      answersByTitle[title] = val;
    });

    const identity = extractIdentityFromAnswers(answersByTitle, r.respondentEmail || '');
    const emailKey = identity.email && identity.email !== 'Chưa cung cấp' ? `email:${identity.email.toLowerCase()}` : '';
    const codeKey = identity.employeeCode ? `code:${identity.employeeCode.toLowerCase()}` : '';

    let matchedKey = '';
    if (emailKey && partMap.has(emailKey)) matchedKey = emailKey;
    else if (codeKey && partMap.has(codeKey)) matchedKey = codeKey;

    const participant = matchedKey ? partMap.get(matchedKey) : undefined;
    if (matchedKey) matchedParticipantKeys.add(matchedKey);

    const submitIso = r.lastSubmittedTime || r.createTime || '';
    const submitMs = Date.parse(submitIso);
    const startIso = participant?.startTime || exam.startTimeIso || submitIso;
    const startMs = Date.parse(startIso);
    const durationSeconds =
      Number.isFinite(submitMs) && Number.isFinite(startMs) && submitMs >= startMs
        ? Math.floor((submitMs - startMs) / 1000)
        : 0;

    const isLate = Number.isFinite(examEndMs) && Number.isFinite(submitMs) && submitMs > examEndMs;
    const personalDeadlineMs = Number.isFinite(startMs) ? computePersonalDeadlineMs(exam, startMs) : Infinity;
    const isOvertime = Number.isFinite(submitMs) && Number.isFinite(personalDeadlineMs) && submitMs > personalDeadlineMs;

    let score: number | null = typeof r.totalScore === 'number' && Number.isFinite(r.totalScore) ? r.totalScore : null;
    let resultStatus: ResultGradeStatus = 'incomplete';
    if (exam.isQuizForm && score !== null) {
      resultStatus = hasManualGradableQuestions || r.hasUngradedAnswer ? 'manual_review' : 'auto_graded';
    } else if (exam.isQuizForm && maxScore > 0) {
      resultStatus = hasManualGradableQuestions ? 'manual_review' : 'incomplete';
    } else {
      resultStatus = 'incomplete';
      score = null;
    }

    const scorePercent =
      score !== null && maxScore > 0 ? Math.round((score / maxScore) * 1000) / 10 : null;
    const passed =
      scorePercent !== null ? scorePercent >= (exam.passScorePercent || 0) : null;

    if (participant) {
      participant.status = 'submitted';
      participant.submitTime = submitIso;
    }

    results.push({
      examId: exam.examId,
      participantId: participant?.participantId || `AUTO-${r.responseId.slice(-8)}`,
      responseId: r.responseId,
      fullName: participant?.fullName || identity.fullName,
      email: participant?.email || identity.email,
      employeeCode: participant?.employeeCode || identity.employeeCode,
      startTime: startIso,
      submitTime: submitIso,
      durationSeconds,
      durationLabel: participant?.startTime ? formatDuration(durationSeconds) : 'Không rõ (vào trực tiếp)',
      score,
      maxScore,
      scorePercent,
      passed,
      isLate,
      isOvertime,
      resultStatus,
      rank: null,
      status: 'submitted',
    });
  }

  // Update status for unsubmitted participants strictly using heartbeat & deadline
  const reconciledParticipants: ExamParticipant[] = [];
  for (const [key, p] of partMap.entries()) {
    if (matchedParticipantKeys.has(key) || p.status === 'submitted' || p.status === 'cancelled') {
      reconciledParticipants.push(p);
      continue;
    }
    const startMs = Date.parse(p.startTime || '');
    const hbMs = Date.parse(p.lastHeartbeat || p.startTime || '');
    const deadlineMs = Number.isFinite(startMs) ? computePersonalDeadlineMs(exam, startMs) : NaN;
    let nextStatus: ParticipantStatus = p.status || 'in_progress';

    if (Number.isFinite(deadlineMs) && serverNowMs > deadlineMs) {
      nextStatus = 'expired_unsubmitted';
    } else if (Number.isFinite(hbMs) && serverNowMs - hbMs > HEARTBEAT_DISCONNECT_MS) {
      nextStatus = 'disconnected';
    } else if (Number.isFinite(startMs)) {
      nextStatus = 'in_progress';
    } else {
      nextStatus = 'not_started';
    }

    reconciledParticipants.push({
      ...p,
      status: nextStatus,
      personalDeadlineIso: Number.isFinite(deadlineMs) ? new Date(deadlineMs).toISOString() : undefined,
    });
  }

  // Official ranking: ONLY graded responses with auto_graded or confirmed manual score
  // Sort by score DESC, then submitTime ASC (earlier submission wins tie)
  const rankable = results
    .filter((r) => r.score !== null && r.resultStatus === 'auto_graded')
    .sort((a, b) => {
      const scoreDiff = (b.score ?? 0) - (a.score ?? 0);
      if (scoreDiff !== 0) return scoreDiff;
      const tA = Date.parse(a.submitTime || '') || Infinity;
      const tB = Date.parse(b.submitTime || '') || Infinity;
      return tA - tB;
    });

  const ranking: ExamRankingRow[] = rankable.map((r, idx) => {
    const rank = idx + 1;
    r.rank = rank;
    return {
      examId: exam.examId,
      rank,
      fullName: r.fullName,
      email: r.email,
      employeeCode: r.employeeCode,
      score: r.score ?? 0,
      maxScore: r.maxScore,
      scorePercent: r.scorePercent ?? 0,
      submitTime: r.submitTime,
      durationSeconds: r.durationSeconds,
      durationLabel: r.durationLabel,
      isLate: r.isLate,
      responseId: r.responseId,
    };
  });

  // Also include unsubmitted rows in combined results for filtering if needed
  const unsubmittedAsResults: ExamResultRow[] = reconciledParticipants
    .filter((p) => p.status !== 'submitted')
    .map((p) => ({
      examId: exam.examId,
      participantId: p.participantId,
      responseId: '',
      fullName: p.fullName,
      email: p.email,
      employeeCode: p.employeeCode,
      startTime: p.startTime,
      submitTime: '',
      durationSeconds: 0,
      durationLabel: '—',
      score: null,
      maxScore,
      scorePercent: null,
      passed: null,
      isLate: false,
      isOvertime: p.status === 'expired_unsubmitted',
      resultStatus: 'incomplete',
      rank: null,
      status: p.status,
    }));

  // Compute statistics strictly from reconciled actual data
  const submittedResults = results;
  const gradedResults = submittedResults.filter((r) => r.score !== null);
  const scoreValues = gradedResults.map((r) => r.score as number);
  const avgScore =
    scoreValues.length > 0
      ? Math.round((scoreValues.reduce((s, v) => s + v, 0) / scoreValues.length) * 100) / 100
      : null;
  const highestScore = scoreValues.length > 0 ? Math.max(...scoreValues) : null;
  const lowestScore = scoreValues.length > 0 ? Math.min(...scoreValues) : null;
  const avgScorePercent =
    avgScore !== null && maxScore > 0 ? Math.round((avgScore / maxScore) * 1000) / 10 : null;

  const passCount = gradedResults.filter((r) => r.passed === true).length;
  const failCount = gradedResults.filter((r) => r.passed === false).length;
  const passRatePercent =
    gradedResults.length > 0 ? Math.round((passCount / gradedResults.length) * 1000) / 10 : null;

  const bucketsDef = [
    { label: '0–20%', minPercent: 0, maxPercent: 20 },
    { label: '21–40%', minPercent: 20.0001, maxPercent: 40 },
    { label: '41–60%', minPercent: 40.0001, maxPercent: 60 },
    { label: '61–80%', minPercent: 60.0001, maxPercent: 80 },
    { label: '81–100%', minPercent: 80.0001, maxPercent: 100 },
  ];
  const scoreBuckets: ExamScoreBucket[] = bucketsDef.map((b) => {
    const count = gradedResults.filter((r) => {
      const pct = r.scorePercent ?? 0;
      return pct >= b.minPercent && pct <= b.maxPercent;
    }).length;
    return {
      ...b,
      count,
      percentage: gradedResults.length > 0 ? Math.round((count / gradedResults.length) * 1000) / 10 : 0,
    };
  });

  const tierCounts = {
    high: gradedResults.filter((r) => (r.scorePercent ?? 0) >= 80).length,
    medium: gradedResults.filter((r) => (r.scorePercent ?? 0) >= 50 && (r.scorePercent ?? 0) < 80).length,
    low: gradedResults.filter((r) => (r.scorePercent ?? 0) < 50).length,
  };

  const activeTakingCount = reconciledParticipants.filter((p) => p.status === 'in_progress').length;
  const expiredUnsubmittedCount = reconciledParticipants.filter((p) => p.status === 'expired_unsubmitted').length;
  const disconnectedCount = reconciledParticipants.filter((p) => p.status === 'disconnected').length;
  const unsubmittedCount = activeTakingCount + disconnectedCount + expiredUnsubmittedCount;
  const totalRegisteredOrStarted = Math.max(
    reconciledParticipants.length,
    submittedResults.length + unsubmittedCount
  );
  const completionRatePercent =
    totalRegisteredOrStarted > 0
      ? Math.round((submittedResults.length / totalRegisteredOrStarted) * 1000) / 10
      : submittedResults.length > 0
        ? 100
        : 0;

  return {
    participants: reconciledParticipants,
    results: [...submittedResults, ...unsubmittedAsResults],
    ranking,
    top3: ranking.slice(0, 3),
    stats: {
      totalRegisteredOrStarted,
      activeTakingCount,
      submittedCount: submittedResults.length,
      unsubmittedCount,
      expiredUnsubmittedCount,
      disconnectedCount,
      lateCount: submittedResults.filter((r) => r.isLate).length,
      overtimeCount: submittedResults.filter((r) => r.isOvertime).length,
      gradedCount: gradedResults.length,
      manualReviewCount: submittedResults.filter((r) => r.resultStatus === 'manual_review').length,
      incompleteCount: submittedResults.filter((r) => r.resultStatus === 'incomplete').length,
      completionRatePercent,
      averageScore: avgScore,
      highestScore,
      lowestScore,
      averageScorePercent: avgScorePercent,
      passCount,
      failCount,
      passRatePercent,
      scoreBuckets,
      tierCounts,
    },
  };
}
