/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  CollectedFormDataset,
  CriteriaAnalyticsSummary,
  DataQualityWarning,
  DateRangeBounds,
  DateRangePreset,
  DepartmentAnalyticsSummary,
  FormAnalyticsSummary,
  HospitalAnalyticsFilter,
  HospitalAnalyticsResult,
  HospitalDataset,
  NormalizedFreeTextEntry,
  NormalizedHospitalResponse,
  ParetoIssueItem,
  PeriodComparisonMetric,
  PersonAnalyticsSummary,
  ScoreDistributionBucket,
  TrendGranularity,
  TrendPoint,
} from './hospitalAnalyticsTypes';

const ICT_OFFSET_MS = 7 * 60 * 60 * 1000; // Asia/Ho_Chi_Minh = UTC+7 (no DST)

export function stripAccents(str: string): string {
  return (str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();
}

/**
 * Redact common PII before any text excerpt is sent to server-side Gemini AI.
 */
export function redactMedicalPii(text: string): string {
  if (!text) return '';
  return text
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[EMAIL ĐÃ ẨN]')
    .replace(/(?:\+84|0)(?:[\s.-]*\d){8,10}\b/g, '[SĐT ĐÃ ẨN]')
    .replace(/\b\d{9}\b|\b\d{12}\b/g, '[MÃ ĐỊNH DANH ĐÃ ẨN]')
    .trim();
}

/**
 * Return calendar parts { year, month (1-12), day (1-31) } in Asia/Ho_Chi_Minh timezone.
 */
export function getIctDateParts(epochMs: number): { year: number; month: number; day: number } {
  const shifted = new Date(epochMs + ICT_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

export function formatIctYmd(epochMs: number): string {
  const { year, month, day } = getIctDateParts(epochMs);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function formatVnDate(ymd: string): string {
  const m = (ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return ymd || '';
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function ictStartOfDayMs(year: number, month1: number, day: number): number {
  return Date.UTC(year, month1 - 1, day, 0, 0, 0, 0) - ICT_OFFSET_MS;
}

export function ictEndOfDayMs(year: number, month1: number, day: number): number {
  return Date.UTC(year, month1 - 1, day, 23, 59, 59, 999) - ICT_OFFSET_MS;
}

function parseYmdToParts(ymd: string): { year: number; month: number; day: number } | null {
  const m = (ymd || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

function lastDayOfMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

export function resolveDateRange(
  preset: DateRangePreset,
  customStart?: string,
  customEnd?: string,
  nowMs: number = Date.now()
): DateRangeBounds {
  const now = getIctDateParts(nowMs);
  const makeBounds = (
    sy: number,
    sm: number,
    sd: number,
    ey: number,
    em: number,
    ed: number,
    label: string
  ): DateRangeBounds => {
    const startDateStr = `${sy}-${String(sm).padStart(2, '0')}-${String(sd).padStart(2, '0')}`;
    const endDateStr = `${ey}-${String(em).padStart(2, '0')}-${String(ed).padStart(2, '0')}`;
    return {
      preset,
      label,
      startDateStr,
      endDateStr,
      startMs: ictStartOfDayMs(sy, sm, sd),
      endMs: ictEndOfDayMs(ey, em, ed),
    };
  };

  if (preset === 'today') {
    return makeBounds(now.year, now.month, now.day, now.year, now.month, now.day, `Hôm nay (${formatVnDate(formatIctYmd(nowMs))})`);
  }

  if (preset === 'last_7_days') {
    const start = getIctDateParts(nowMs - 6 * 86400000);
    return makeBounds(start.year, start.month, start.day, now.year, now.month, now.day, '7 ngày gần nhất');
  }

  if (preset === 'last_30_days') {
    const start = getIctDateParts(nowMs - 29 * 86400000);
    return makeBounds(start.year, start.month, start.day, now.year, now.month, now.day, '30 ngày gần nhất');
  }

  if (preset === 'this_month') {
    const endD = lastDayOfMonth(now.year, now.month);
    return makeBounds(now.year, now.month, 1, now.year, now.month, endD, `Tháng ${now.month}/${now.year}`);
  }

  if (preset === 'last_month') {
    const py = now.month === 1 ? now.year - 1 : now.year;
    const pm = now.month === 1 ? 12 : now.month - 1;
    const endD = lastDayOfMonth(py, pm);
    return makeBounds(py, pm, 1, py, pm, endD, `Tháng ${pm}/${py}`);
  }

  if (preset === 'this_quarter') {
    const q = Math.floor((now.month - 1) / 3);
    const sm = q * 3 + 1;
    const em = sm + 2;
    return makeBounds(now.year, sm, 1, now.year, em, lastDayOfMonth(now.year, em), `Quý ${q + 1}/${now.year}`);
  }

  if (preset === 'last_quarter') {
    const q = Math.floor((now.month - 1) / 3);
    const pq = q === 0 ? 3 : q - 1;
    const py = q === 0 ? now.year - 1 : now.year;
    const sm = pq * 3 + 1;
    const em = sm + 2;
    return makeBounds(py, sm, 1, py, em, lastDayOfMonth(py, em), `Quý ${pq + 1}/${py}`);
  }

  if (preset === 'last_6_months') {
    const startMonthDate = new Date(Date.UTC(now.year, now.month - 6, 1));
    const sy = startMonthDate.getUTCFullYear();
    const sm = startMonthDate.getUTCMonth() + 1;
    return makeBounds(sy, sm, 1, now.year, now.month, lastDayOfMonth(now.year, now.month), '6 tháng gần nhất');
  }

  if (preset === 'this_year') {
    return makeBounds(now.year, 1, 1, now.year, 12, 31, `Năm ${now.year}`);
  }

  if (preset === 'last_year') {
    const py = now.year - 1;
    return makeBounds(py, 1, 1, py, 12, 31, `Năm ${py}`);
  }

  const sp = parseYmdToParts(customStart || '') || { year: now.year, month: now.month, day: 1 };
  const ep = parseYmdToParts(customEnd || '') || now;
  const startMs = ictStartOfDayMs(sp.year, sp.month, sp.day);
  const endMs = ictEndOfDayMs(ep.year, ep.month, ep.day);
  if (startMs <= endMs) {
    return makeBounds(
      sp.year,
      sp.month,
      sp.day,
      ep.year,
      ep.month,
      ep.day,
      `${formatVnDate(`${sp.year}-${String(sp.month).padStart(2, '0')}-${String(sp.day).padStart(2, '0')}`)} – ${formatVnDate(`${ep.year}-${String(ep.month).padStart(2, '0')}-${String(ep.day).padStart(2, '0')}`)}`
    );
  }
  return makeBounds(
    ep.year,
    ep.month,
    ep.day,
    sp.year,
    sp.month,
    sp.day,
    `${formatVnDate(`${ep.year}-${String(ep.month).padStart(2, '0')}-${String(ep.day).padStart(2, '0')}`)} – ${formatVnDate(`${sp.year}-${String(sp.month).padStart(2, '0')}-${String(sp.day).padStart(2, '0')}`)}`
  );
}

export function resolvePreviousRange(filter: HospitalAnalyticsFilter): DateRangeBounds {
  const { dateRange, comparisonMode, customPrevStart, customPrevEnd } = filter;

  if (comparisonMode === 'custom_prev' && customPrevStart && customPrevEnd) {
    return resolveDateRange('custom', customPrevStart, customPrevEnd);
  }

  const sp = parseYmdToParts(dateRange.startDateStr) || getIctDateParts(dateRange.startMs);

  if (comparisonMode === 'prev_month') {
    const py = sp.month === 1 ? sp.year - 1 : sp.year;
    const pm = sp.month === 1 ? 12 : sp.month - 1;
    const sd = `${py}-${String(pm).padStart(2, '0')}-01`;
    const ed = `${py}-${String(pm).padStart(2, '0')}-${String(lastDayOfMonth(py, pm)).padStart(2, '0')}`;
    return {
      ...resolveDateRange('custom', sd, ed),
      label: `Tháng ${pm}/${py}`,
    };
  }

  if (comparisonMode === 'prev_quarter') {
    const q = Math.floor((sp.month - 1) / 3);
    const pq = q === 0 ? 3 : q - 1;
    const py = q === 0 ? sp.year - 1 : sp.year;
    const sm = pq * 3 + 1;
    const em = sm + 2;
    const sd = `${py}-${String(sm).padStart(2, '0')}-01`;
    const ed = `${py}-${String(em).padStart(2, '0')}-${String(lastDayOfMonth(py, em)).padStart(2, '0')}`;
    return {
      ...resolveDateRange('custom', sd, ed),
      label: `Quý ${pq + 1}/${py}`,
    };
  }

  if (comparisonMode === 'prev_year') {
    const py = sp.year - 1;
    return {
      ...resolveDateRange('custom', `${py}-01-01`, `${py}-12-31`),
      label: `Năm ${py}`,
    };
  }

  // auto_previous: exact preceding span of equal duration
  const durationMs = Math.max(86400000, dateRange.endMs - dateRange.startMs + 1);
  const prevEndMs = dateRange.startMs - 1;
  const prevStartMs = prevEndMs - durationMs + 1;
  const pStartStr = formatIctYmd(prevStartMs);
  const pEndStr = formatIctYmd(prevEndMs);
  return {
    preset: 'custom',
    label: `Kỳ trước (${formatVnDate(pStartStr)} – ${formatVnDate(pEndStr)})`,
    startDateStr: pStartStr,
    endDateStr: pEndStr,
    startMs: prevStartMs,
    endMs: prevEndMs,
  };
}

/**
 * Parse Vietnamese / Google Forms / Google Sheets timestamp strings into UTC epoch ms,
 * interpreting timezone-less strings strictly in Asia/Ho_Chi_Minh (UTC+7).
 */
export function parseVietnameseTimestamp(raw: string): number | null {
  const s = (raw || '').trim();
  if (!s) return null;

  // ISO-8601 with explicit offset or Z
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s) && (s.endsWith('Z') || /[+-]\d{2}:?\d{2}$/.test(s))) {
    const parsed = Date.parse(s);
    return Number.isFinite(parsed) ? parsed : null;
  }

  // Vietnamese DD/MM/YYYY [HH:mm[:ss]]
  let m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:[,\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(AM|PM|SA|CH))?)?/i);
  if (m) {
    let day = Number(m[1]);
    let month = Number(m[2]);
    const year = Number(m[3]);
    let hour = Number(m[4] || 0);
    const min = Number(m[5] || 0);
    const sec = Number(m[6] || 0);
    const ampm = (m[7] || '').toUpperCase();

    // Handle Google Sheets US MM/DD/YYYY when second number > 12
    if (month > 12 && day <= 12) {
      const tmp = day;
      day = month;
      month = tmp;
    }
    if (ampm === 'PM' || ampm === 'CH') {
      if (hour < 12) hour += 12;
    } else if ((ampm === 'AM' || ampm === 'SA') && hour === 12) {
      hour = 0;
    }
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    return Date.UTC(year, month - 1, day, hour, min, sec, 0) - ICT_OFFSET_MS;
  }

  // YYYY-MM-DD [HH:mm[:ss]]
  m = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    const hour = Number(m[4] || 0);
    const min = Number(m[5] || 0);
    const sec = Number(m[6] || 0);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    return Date.UTC(year, month - 1, day, hour, min, sec, 0) - ICT_OFFSET_MS;
  }

  const fallback = Date.parse(s);
  return Number.isFinite(fallback) ? fallback : null;
}

/**
 * Parse a score cell like "85 / 100", "9.5/10", "8/10", or "85".
 */
function parseScoreCell(raw: string): { score: number; maxScore: number | null } | null {
  const s = (raw || '').trim().replace(',', '.');
  if (!s) return null;
  let m = s.match(/^(-?\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  if (m) {
    const score = Number(m[1]);
    const maxScore = Number(m[2]);
    if (Number.isFinite(score) && Number.isFinite(maxScore) && maxScore > 0) {
      return { score, maxScore };
    }
  }
  m = s.match(/^(-?\d+(?:\.\d+)?)(?:\s*(?:diem|đ|điểm|%))?$/i);
  if (m) {
    const score = Number(m[1]);
    if (Number.isFinite(score)) {
      return { score, maxScore: s.includes('%') ? 100 : null };
    }
  }
  return null;
}

function classifyExplicitPassFail(val: string): 'pass' | 'fail' | 'unknown' {
  const n = stripAccents(val);
  if (!n) return 'unknown';
  if (
    n === 'khong dat' ||
    n === 'chua dat' ||
    n === 'khong tuan thu' ||
    n === 'khong lam' ||
    n === 'fail' ||
    n === 'no' ||
    n === 'khong'
  ) {
    return 'fail';
  }
  if (
    n === 'dat' ||
    n === 'dat yeu cau' ||
    n === 'tuan thu' ||
    n === 'pass' ||
    n === 'yes' ||
    n === 'co'
  ) {
    return 'pass';
  }
  return 'unknown';
}

function detectSatisfactionScale100(header: string, value: string): number | null {
  const nh = stripAccents(header);
  if (!nh.includes('hai long') && !nh.includes('muc do hai long')) return null;
  const parsed = parseScoreCell(value);
  if (parsed && parsed.score >= 1 && parsed.score <= 5 && parsed.maxScore === null) {
    return Math.round(((parsed.score - 1) / 4) * 100);
  }
  if (parsed && parsed.maxScore && parsed.maxScore > 0) {
    return Math.max(0, Math.min(100, Math.round((parsed.score / parsed.maxScore) * 100)));
  }
  const nv = stripAccents(value);
  if (nv.includes('rat hai long')) return 100;
  if (nv.includes('hai long') && !nv.includes('khong') && !nv.includes('chua')) return 75;
  if (nv.includes('binh thuong') || nv.includes('trung binh')) return 50;
  if (nv.includes('rat khong hai long')) return 0;
  if (nv.includes('khong hai long') || nv.includes('chua hai long')) return 25;
  return null;
}

function isFreeTextHeader(header: string): boolean {
  const n = stripAccents(header);
  return (
    n.includes('y kien') ||
    n.includes('nhan xet') ||
    n.includes('kien nghi') ||
    n.includes('de xuat') ||
    n.includes('phan anh') ||
    n.includes('kho khan') ||
    n.includes('gop y') ||
    n.includes('ghi chu') ||
    n.includes('ly do') ||
    n.includes('mo ta them') ||
    n.includes('tu luan')
  );
}

function classifyFreeTextHint(header: string, text: string): NormalizedFreeTextEntry['categoryHint'] {
  const nh = stripAccents(header);
  const nt = stripAccents(text);
  if (nh.includes('de xuat') || nh.includes('kien nghi') || nt.includes('de nghi') || nt.includes('nen ')) {
    return 'suggestion';
  }
  if (
    nh.includes('kho khan') ||
    nh.includes('han che') ||
    nh.includes('phan anh') ||
    nt.includes('chua tot') ||
    nt.includes('thieu') ||
    nt.includes('lau') ||
    nt.includes('khong dat')
  ) {
    return 'issue';
  }
  if (nt.includes('tot') || nt.includes('hai long') || nt.includes('nhiet tinh') || nt.includes('chu dao')) {
    return 'positive';
  }
  return 'general';
}

interface DetectedColumns {
  timestampIdx: number;
  evaluatedDateIdx: number;
  emailIdx: number;
  scoreIdx: number;
  departmentIdx: number;
  evaluatorIdx: number;
  employeeIdx: number;
  ignoredMetaIndices: Set<number>;
}

function detectColumns(headers: string[]): DetectedColumns {
  let timestampIdx = -1;
  let evaluatedDateIdx = -1;
  let emailIdx = -1;
  let scoreIdx = -1;
  let departmentIdx = -1;
  let evaluatorIdx = -1;
  let employeeIdx = -1;

  headers.forEach((h, i) => {
    const n = stripAccents(h);
    if (!n) return;

    if (timestampIdx === -1 && (n === 'timestamp' || n.includes('dau thoi gian') || n === 'thoi gian')) {
      timestampIdx = i;
      return;
    }
    if (
      evaluatedDateIdx === -1 &&
      (n.includes('thoi gian danh gia') ||
        n.includes('ngay danh gia') ||
        n.includes('ngay kiem tra') ||
        n.includes('ngay giam sat') ||
        n.includes('thoi diem danh gia'))
    ) {
      evaluatedDateIdx = i;
      return;
    }
    if (emailIdx === -1 && (n.includes('email') || n.includes('thu dien tu'))) {
      emailIdx = i;
      return;
    }
    if (scoreIdx === -1 && (n === 'score' || n === 'diem' || n === 'diem so' || n.includes('tong diem'))) {
      scoreIdx = i;
      return;
    }
    if (
      departmentIdx === -1 &&
      (n.startsWith('khoa') ||
        n.includes('khoa/phong') ||
        n.includes('khoa / phong') ||
        n.includes('phong ban') ||
        n.includes('bo phan') ||
        n.includes('don vi') ||
        n.includes('chuyen khoa') ||
        (n.includes('phong') && !n.includes('du phong') && !n.includes('phong chong')))
    ) {
      departmentIdx = i;
      return;
    }
    if (
      evaluatorIdx === -1 &&
      (n.includes('nguoi danh gia') ||
        n.includes('nguoi giam sat') ||
        n.includes('nguoi kiem tra') ||
        n.includes('nguoi cham') ||
        n.includes('can bo giam sat'))
    ) {
      evaluatorIdx = i;
      return;
    }
    if (
      employeeIdx === -1 &&
      (n.includes('nhan vien duoc danh gia') ||
        n.includes('nguoi duoc danh gia') ||
        n.includes('nguoi duoc giam sat') ||
        n.includes('ten nhan vien') ||
        n.includes('dieu duong vien') ||
        n.includes('bac si'))
    ) {
      employeeIdx = i;
    }
  });

  // Fallback: column 0 is timestamp if it looks like dates
  if (timestampIdx === -1 && headers.length > 0 && stripAccents(headers[0]).includes('date')) {
    timestampIdx = 0;
  }

  const ignoredMetaIndices = new Set<number>(
    [timestampIdx, evaluatedDateIdx, emailIdx, scoreIdx, departmentIdx, evaluatorIdx, employeeIdx].filter(
      (i) => i >= 0
    )
  );

  return {
    timestampIdx,
    evaluatedDateIdx,
    emailIdx,
    scoreIdx,
    departmentIdx,
    evaluatorIdx,
    employeeIdx,
    ignoredMetaIndices,
  };
}

function normalizeFormRows(
  form: CollectedFormDataset,
  filter: HospitalAnalyticsFilter
): {
  responses: NormalizedHospitalResponse[];
  cols: DetectedColumns;
} {
  const cols = detectColumns(form.headers);
  const questionIndices = form.headers
    .map((_, idx) => idx)
    .filter((idx) => idx !== cols.timestampIdx && idx !== cols.emailIdx && idx !== cols.scoreIdx);

  // Detect max numeric score observed in score column ONLY if consistent
  let inferredMaxScore: number | null = null;
  if (cols.scoreIdx >= 0) {
    let explicitMax: number | null = null;
    let rawMax = 0;
    for (const r of form.rows) {
      const parsed = parseScoreCell(r[cols.scoreIdx] || '');
      if (!parsed) continue;
      if (parsed.maxScore) explicitMax = Math.max(explicitMax || 0, parsed.maxScore);
      rawMax = Math.max(rawMax, parsed.score);
    }
    if (explicitMax) inferredMaxScore = explicitMax;
    else if (rawMax > 0 && rawMax <= 10) inferredMaxScore = 10;
    else if (rawMax > 10 && rawMax <= 100) inferredMaxScore = 100;
  }

  const responses: NormalizedHospitalResponse[] = form.rows.map((row, rIdx) => {
    const submittedRaw = cols.timestampIdx >= 0 ? String(row[cols.timestampIdx] || '').trim() : '';
    const evaluatedRaw = cols.evaluatedDateIdx >= 0 ? String(row[cols.evaluatedDateIdx] || '').trim() : '';
    const submittedMs = parseVietnameseTimestamp(submittedRaw);
    const evaluatedMs = parseVietnameseTimestamp(evaluatedRaw);

    let effectiveDateMs: number | null = null;
    let effectiveDateSource: NormalizedHospitalResponse['effectiveDateSource'] = 'none';
    if (filter.dateBasis === 'evaluated_or_submitted') {
      if (evaluatedMs !== null) {
        effectiveDateMs = evaluatedMs;
        effectiveDateSource = 'evaluated';
      } else if (submittedMs !== null) {
        effectiveDateMs = submittedMs;
        effectiveDateSource = 'submitted';
      }
    } else if (submittedMs !== null) {
      effectiveDateMs = submittedMs;
      effectiveDateSource = 'submitted';
    } else if (evaluatedMs !== null) {
      effectiveDateMs = evaluatedMs;
      effectiveDateSource = 'evaluated';
    }

    const rawDept = cols.departmentIdx >= 0 ? String(row[cols.departmentIdx] || '').trim() : '';
    const department = rawDept || 'Chưa xác định';
    const departmentIdentified = Boolean(rawDept);

    const evaluator = cols.evaluatorIdx >= 0 ? String(row[cols.evaluatorIdx] || '').trim() : '';
    const employee = cols.employeeIdx >= 0 ? String(row[cols.employeeIdx] || '').trim() : '';
    const respondentEmail = cols.emailIdx >= 0 ? String(row[cols.emailIdx] || '').trim() : '';

    let score: number | null = null;
    let maxScore: number | null = inferredMaxScore;
    let normalizedScore100: number | null = null;
    if (cols.scoreIdx >= 0) {
      const pScore = parseScoreCell(row[cols.scoreIdx] || '');
      if (pScore) {
        score = pScore.score;
        maxScore = pScore.maxScore || inferredMaxScore;
        if (maxScore && maxScore > 0) {
          normalizedScore100 = Math.max(0, Math.min(100, Number(((score / maxScore) * 100).toFixed(2))));
        }
      }
    }

    const answersByHeader: Record<string, string> = {};
    const freeTextEntries: NormalizedFreeTextEntry[] = [];
    let answeredCount = 0;
    let explicitPassCount = 0;
    let explicitFailCount = 0;
    const satVals: number[] = [];

    for (const qIdx of questionIndices) {
      const header = form.headers[qIdx] || `Cột ${qIdx + 1}`;
      const val = String(row[qIdx] || '').trim();
      answersByHeader[header] = val;
      if (val.length > 0) answeredCount += 1;

      if (!cols.ignoredMetaIndices.has(qIdx) && val.length > 0) {
        const sat = detectSatisfactionScale100(header, val);
        if (sat !== null) satVals.push(sat);

        const pf = classifyExplicitPassFail(val);
        if (pf === 'pass') explicitPassCount += 1;
        else if (pf === 'fail') explicitFailCount += 1;

        if (isFreeTextHeader(header) || (val.length >= 25 && !parseScoreCell(val) && pf === 'unknown')) {
          freeTextEntries.push({
            questionTitle: header,
            rawText: val,
            redactedText: redactMedicalPii(val),
            categoryHint: classifyFreeTextHint(header, val),
          });
        }
      }
    }

    let explicitPassStatus: NormalizedHospitalResponse['explicitPassStatus'] = 'unknown';
    if (explicitFailCount > 0 && explicitPassCount === 0) explicitPassStatus = 'fail';
    else if (explicitPassCount > 0 && explicitFailCount === 0) explicitPassStatus = 'pass';

    const satisfactionValue =
      satVals.length > 0
        ? Math.round(satVals.reduce((s, v) => s + v, 0) / satVals.length)
        : null;

    const totalQuestionCount = questionIndices.length;
    const completionRate =
      totalQuestionCount > 0 ? Math.round((answeredCount / totalQuestionCount) * 100) : 0;

    return {
      uid: `${form.formId}__${form.responseIds[rIdx] || rIdx}`,
      formId: form.formId,
      formTitle: form.title,
      responseId: form.responseIds[rIdx] || `${form.formId}_${rIdx}`,
      submittedAtRaw: submittedRaw,
      submittedAtMs: submittedMs,
      evaluatedAtRaw: evaluatedRaw,
      evaluatedAtMs: evaluatedMs,
      effectiveDateMs,
      effectiveDateSource,
      department,
      departmentIdentified,
      evaluator,
      employee,
      respondentEmail,
      score,
      maxScore,
      normalizedScore100,
      explicitPassStatus,
      satisfactionValue,
      answeredCount,
      totalQuestionCount,
      completionRate,
      answersByHeader,
      freeTextEntries,
      dateParseInvalid: effectiveDateMs === null,
    };
  });

  return { responses, cols };
}

function getBucketKeyAndLabel(epochMs: number, granularity: TrendGranularity): { key: string; label: string } {
  const { year, month, day } = getIctDateParts(epochMs);
  if (granularity === 'day') {
    const key = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return { key, label: `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}` };
  }
  if (granularity === 'week') {
    const d = new Date(Date.UTC(year, month - 1, day));
    const dayNum = (d.getUTCDay() + 6) % 7;
    d.setUTCDate(d.getUTCDate() - dayNum);
    const wy = d.getUTCFullYear();
    const wm = d.getUTCMonth() + 1;
    const wd = d.getUTCDate();
    return {
      key: `${wy}-${String(wm).padStart(2, '0')}-${String(wd).padStart(2, '0')}`,
      label: `Tuần ${String(wd).padStart(2, '0')}/${String(wm).padStart(2, '0')}`,
    };
  }
  if (granularity === 'quarter') {
    const q = Math.floor((month - 1) / 3) + 1;
    return { key: `${year}-Q${q}`, label: `Q${q}/${year}` };
  }
  if (granularity === 'year') {
    return { key: `${year}`, label: `${year}` };
  }
  return {
    key: `${year}-${String(month).padStart(2, '0')}`,
    label: `T${month}/${year}`,
  };
}

function computeAvg(nums: number[]): number | null {
  if (nums.length === 0) return null;
  return Number((nums.reduce((s, n) => s + n, 0) / nums.length).toFixed(2));
}

function makeComparisonMetric(
  key: string,
  label: string,
  unit: string,
  prevVal: number | null,
  currVal: number | null
): PeriodComparisonMetric {
  if (prevVal === null || currVal === null) {
    return {
      key,
      label,
      unit,
      previousValue: prevVal,
      currentValue: currVal,
      absoluteDelta: null,
      percentChange: null,
      statusNote: 'Chưa đủ dữ liệu ở một trong hai kỳ để so sánh.',
      trend: 'na',
    };
  }
  const delta = Number((currVal - prevVal).toFixed(2));
  if (prevVal === 0) {
    return {
      key,
      label,
      unit,
      previousValue: prevVal,
      currentValue: currVal,
      absoluteDelta: delta,
      percentChange: null,
      statusNote: currVal === 0 ? 'Cả hai kỳ đều bằng 0.' : 'Kỳ trước bằng 0 nên không tính tỷ lệ % thay đổi.',
      trend: currVal > 0 ? 'up' : 'stable',
    };
  }
  const pct = Number((((currVal - prevVal) / prevVal) * 100).toFixed(1));
  return {
    key,
    label,
    unit,
    previousValue: prevVal,
    currentValue: currVal,
    absoluteDelta: delta,
    percentChange: pct,
    statusNote:
      Math.abs(pct) < 1
        ? 'Ổn định so với kỳ trước.'
        : pct > 0
        ? `Tăng ${pct}% so với kỳ trước.`
        : `Giảm ${Math.abs(pct)}% so với kỳ trước.`,
    trend: Math.abs(pct) < 1 ? 'stable' : pct > 0 ? 'up' : 'down',
  };
}

function responsePassResult(
  r: NormalizedHospitalResponse,
  passThresholdPercent: number | null
): 'pass' | 'fail' | 'unknown' {
  if (r.explicitPassStatus !== 'unknown') return r.explicitPassStatus;
  if (passThresholdPercent !== null && r.normalizedScore100 !== null) {
    return r.normalizedScore100 >= passThresholdPercent ? 'pass' : 'fail';
  }
  return 'unknown';
}

/**
 * Step 1 collection helper: normalize ALL forms in dataset strictly for the given date range and dateBasis.
 * Returns exact valid responses plus invalid-date, out-of-range, and duplicate counters.
 */
export interface Step1CollectedResponsesSummary {
  totalFormsScanned: number;
  totalRawResponses: number;
  validResponses: NormalizedHospitalResponse[];
  excludedOutOfRangeCount: number;
  excludedInvalidDateCount: number;
  duplicateRemovedCount: number;
  unknownDepartmentCount: number;
  formsWithDataCount: number;
  errorFormsCount: number;
  perFormStats: Array<{
    formId: string;
    title: string;
    source: CollectedFormDataset['source'];
    syncStatus: CollectedFormDataset['syncStatus'];
    rawCount: number;
    validCount: number;
    outOfRangeCount: number;
    invalidDateCount: number;
    duplicateRemovedCount: number;
    errorMessage?: string;
  }>;
}

export function collectNormalizedResponsesForRange(
  dataset: HospitalDataset,
  dateRange: DateRangeBounds,
  dateBasis: HospitalAnalyticsFilter['dateBasis']
): Step1CollectedResponsesSummary {
  const validResponses: NormalizedHospitalResponse[] = [];
  let totalRawResponses = 0;
  let excludedOutOfRangeCount = 0;
  let excludedInvalidDateCount = 0;
  let duplicateRemovedCount = 0;
  let unknownDepartmentCount = 0;
  let formsWithDataCount = 0;
  let errorFormsCount = 0;
  const perFormStats: Step1CollectedResponsesSummary['perFormStats'] = [];

  const tmpFilter: HospitalAnalyticsFilter = {
    selectedFormIds: [],
    dateRange,
    dateBasis,
    aggregationMode: 'all',
    departmentFilter: 'all',
    granularity: 'day',
    passThresholdPercent: null,
    comparisonMode: 'auto_previous',
  };

  for (const form of dataset.forms) {
    totalRawResponses += form.rows.length;
    duplicateRemovedCount += form.duplicateRemovedCount;
    if (form.syncStatus === 'error') errorFormsCount += 1;

    const { responses } = normalizeFormRows(form, tmpFilter);
    let formValid = 0;
    let formOut = 0;
    let formInvalid = 0;

    for (const r of responses) {
      if (r.dateParseInvalid || r.effectiveDateMs === null) {
        formInvalid += 1;
        excludedInvalidDateCount += 1;
        continue;
      }
      if (r.effectiveDateMs >= dateRange.startMs && r.effectiveDateMs <= dateRange.endMs) {
        validResponses.push(r);
        formValid += 1;
        if (!r.departmentIdentified) unknownDepartmentCount += 1;
      } else {
        formOut += 1;
        excludedOutOfRangeCount += 1;
      }
    }

    if (formValid > 0) formsWithDataCount += 1;
    perFormStats.push({
      formId: form.formId,
      title: form.title,
      source: form.source,
      syncStatus: form.syncStatus,
      rawCount: form.rows.length,
      validCount: formValid,
      outOfRangeCount: formOut,
      invalidDateCount: formInvalid,
      duplicateRemovedCount: form.duplicateRemovedCount,
      errorMessage: form.errorMessage,
    });
  }

  validResponses.sort((a, b) => (b.effectiveDateMs || 0) - (a.effectiveDateMs || 0));

  return {
    totalFormsScanned: dataset.forms.length,
    totalRawResponses,
    validResponses,
    excludedOutOfRangeCount,
    excludedInvalidDateCount,
    duplicateRemovedCount,
    unknownDepartmentCount,
    formsWithDataCount,
    errorFormsCount,
    perFormStats,
  };
}

/**
 * Layer-1 Deterministic Hospital Quality Analytics Engine.
 * All counts, ratios, scores, trends, Pareto rankings and comparisons are strictly calculated from real responses.
 */
export function computeHospitalAnalytics(
  dataset: HospitalDataset,
  filter: HospitalAnalyticsFilter
): HospitalAnalyticsResult {
  const selectedSet = new Set(filter.selectedFormIds);
  const selectedForms = dataset.forms.filter((f) =>
    selectedSet.size > 0 ? selectedSet.has(f.formId) : true
  );
  const hasExplicitUidWhitelist = Array.isArray(filter.selectedResponseUids);
  const allowedUidSet = hasExplicitUidWhitelist
    ? new Set(filter.selectedResponseUids!)
    : null;
  const previousRange = resolvePreviousRange(filter);

  const dataQualityWarnings: DataQualityWarning[] = [];
  const ineligibleFields: string[] = [];

  const allValidCurrent: NormalizedHospitalResponse[] = [];
  const allValidPrev: NormalizedHospitalResponse[] = [];
  const formSummaries: FormAnalyticsSummary[] = [];

  let totalRawResponses = 0;
  let excludedOutOfRangeCount = 0;
  let excludedInvalidDateCount = 0;
  let duplicateRemovedCount = 0;
  let evaluatedDateUsedCount = 0;
  let submittedDateUsedCount = 0;

  const deptSearchNorm = filter.departmentFilter === 'all' ? null : filter.departmentFilter;
  const termNorm = stripAccents(filter.searchTerm || '');

  // Track criteria per form separately so incompatible scales are never blindly merged
  const criteriaList: CriteriaAnalyticsSummary[] = [];
  const issueCounts = new Map<string, number>();

  for (const form of selectedForms) {
    duplicateRemovedCount += form.duplicateRemovedCount;
    totalRawResponses += form.rows.length;

    if (form.syncStatus === 'error') {
      dataQualityWarnings.push({
        severity: 'error',
        message: `Biểu mẫu "${form.title}" gặp lỗi đồng bộ: ${form.errorMessage || 'Không rõ nguyên nhân'}.`,
      });
    }

    const { responses, cols } = normalizeFormRows(form, filter);
    const validInRange: NormalizedHospitalResponse[] = [];
    const validInPrev: NormalizedHospitalResponse[] = [];
    let formOut = 0;
    let formInvalidDate = 0;

    for (const r of responses) {
      if (deptSearchNorm && r.department !== deptSearchNorm) continue;
      if (termNorm) {
        const answerBlob = Object.values(r.answersByHeader).join(' ');
        const hay = stripAccents(
          `${r.formTitle} ${r.department} ${r.evaluator} ${r.employee} ${r.respondentEmail} ${answerBlob}`
        );
        if (!hay.includes(termNorm)) continue;
      }

      if (r.dateParseInvalid || r.effectiveDateMs === null) {
        formInvalidDate += 1;
        excludedInvalidDateCount += 1;
        continue;
      }

      const inCurrent = r.effectiveDateMs >= filter.dateRange.startMs && r.effectiveDateMs <= filter.dateRange.endMs;
      const inPrev = r.effectiveDateMs >= previousRange.startMs && r.effectiveDateMs <= previousRange.endMs;

      if (inCurrent) {
        if (allowedUidSet && !allowedUidSet.has(r.uid)) {
          formOut += 1;
          excludedOutOfRangeCount += 1;
        } else {
          validInRange.push(r);
          allValidCurrent.push(r);
          if (r.effectiveDateSource === 'evaluated') evaluatedDateUsedCount += 1;
          else submittedDateUsedCount += 1;
        }
      } else {
        formOut += 1;
        excludedOutOfRangeCount += 1;
      }

      if (inPrev) {
        validInPrev.push(r);
        allValidPrev.push(r);
      }
    }

    const score100List = validInRange
      .map((r) => r.normalizedScore100)
      .filter((v): v is number => v !== null);
    const rawScoreList = validInRange
      .map((r) => r.score)
      .filter((v): v is number => v !== null);
    const maxScaleSet = new Set(
      validInRange.map((r) => r.maxScore).filter((v): v is number => v !== null)
    );
    const passResults = validInRange.map((r) => responsePassResult(r, filter.passThresholdPercent));
    const passCount = passResults.filter((x) => x === 'pass').length;
    const failCount = passResults.filter((x) => x === 'fail').length;
    const satVals = validInRange
      .map((r) => r.satisfactionValue)
      .filter((v): v is number => v !== null);

    formSummaries.push({
      formId: form.formId,
      formTitle: form.title,
      folderPath: form.folderPath,
      source: form.source,
      syncStatus: form.syncStatus,
      totalResponses: form.rows.length,
      validInRange: validInRange.length,
      excludedOutOfRange: formOut,
      invalidDateCount: formInvalidDate,
      avgCompletionRate: computeAvg(validInRange.map((r) => r.completionRate)) ?? 0,
      hasScoreData: rawScoreList.length > 0,
      avgScore: computeAvg(rawScoreList),
      maxScore: rawScoreList.length > 0 ? Math.max(...rawScoreList) : null,
      minScore: rawScoreList.length > 0 ? Math.min(...rawScoreList) : null,
      scaleLabel:
        maxScaleSet.size === 1
          ? `Thang ${Array.from(maxScaleSet)[0]}`
          : maxScaleSet.size > 1
          ? 'Nhiều thang điểm (đã quy đổi /100)'
          : score100List.length > 0
          ? 'Quy đổi /100'
          : null,
      passCount,
      failCount,
      passRate:
        passCount + failCount > 0 ? Number(((passCount / (passCount + failCount)) * 100).toFixed(1)) : null,
      satisfactionRate: computeAvg(satVals),
      unknownDeptCount: validInRange.filter((r) => !r.departmentIdentified).length,
      questionCount: form.questions.length || Math.max(0, form.headers.length - 1),
      errorMessage: form.errorMessage,
    });

    // Analyze each non-meta column as criteria within this form
    if (validInRange.length > 0) {
      form.headers.forEach((header, hIdx) => {
        if (cols.ignoredMetaIndices.has(hIdx)) return;
        const cleanHeader = (header || '').trim();
        if (!cleanHeader) return;

        const nonBlank = validInRange
          .map((r) => (r.answersByHeader[cleanHeader] || '').trim())
          .filter((v) => v.length > 0);
        const blankAnswers = validInRange.length - nonBlank.length;

        if (nonBlank.length === 0) {
          ineligibleFields.push(`${form.title} → "${cleanHeader}" (trống hoàn toàn)`);
          return;
        }

        // Skip free-text open comments from numeric scoring
        if (isFreeTextHeader(cleanHeader)) {
          ineligibleFields.push(`${form.title} → "${cleanHeader}" (văn bản tự do — phân tích riêng bằng AI)`);
          return;
        }

        const numericParsed = nonBlank
          .map((v) => parseScoreCell(v))
          .filter((x): x is { score: number; maxScore: number | null } => x !== null);
        const satParsed = nonBlank
          .map((v) => detectSatisfactionScale100(cleanHeader, v))
          .filter((x): x is number => x !== null);
        const pfParsed = nonBlank.map((v) => classifyExplicitPassFail(v));
        const pCount = pfParsed.filter((x) => x === 'pass').length;
        const fCount = pfParsed.filter((x) => x === 'fail').length;

        // Frequency counts
        const freq = new Map<string, number>();
        nonBlank.forEach((v) => {
          freq.set(v, (freq.get(v) || 0) + 1);
        });
        const topOptions = Array.from(freq.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 6)
          .map(([label, count]) => ({
            label,
            count,
            percent: Number(((count / nonBlank.length) * 100).toFixed(1)),
          }));

        if (fCount > 0) {
          const shortTitle = cleanHeader.length > 52 ? `${cleanHeader.slice(0, 50)}…` : cleanHeader;
          issueCounts.set(shortTitle, (issueCounts.get(shortTitle) || 0) + fCount);
        }

        let kind: CriteriaAnalyticsSummary['kind'] = 'choice';
        let avgValue: number | null = null;
        let maxDetectedScale: number | null = null;
        let normalizedAvg100: number | null = null;

        if (satParsed.length >= Math.max(1, Math.floor(nonBlank.length * 0.5))) {
          kind = 'satisfaction';
          normalizedAvg100 = computeAvg(satParsed);
        } else if (pCount + fCount >= Math.max(1, Math.floor(nonBlank.length * 0.5))) {
          kind = 'pass_fail';
          normalizedAvg100 = Number(((pCount / (pCount + fCount)) * 100).toFixed(1));
        } else if (numericParsed.length >= Math.max(1, Math.floor(nonBlank.length * 0.7))) {
          kind = 'numeric_scale';
          const vals = numericParsed.map((x) => x.score);
          avgValue = computeAvg(vals);
          const obsMax = Math.max(...vals);
          const explicitMax = numericParsed.reduce((m, x) => Math.max(m, x.maxScore || 0), 0);
          maxDetectedScale = explicitMax > 0 ? explicitMax : obsMax <= 5 ? 5 : obsMax <= 10 ? 10 : obsMax <= 100 ? 100 : null;
          if (maxDetectedScale && avgValue !== null) {
            normalizedAvg100 = Math.max(0, Math.min(100, Number(((avgValue / maxDetectedScale) * 100).toFixed(1))));
          }
        }

        criteriaList.push({
          id: `${form.formId}_col_${hIdx}`,
          formId: form.formId,
          formTitle: form.title,
          criteriaTitle: cleanHeader,
          groupName: form.title,
          kind,
          validAnswers: nonBlank.length,
          blankAnswers,
          responseRate: Number(((nonBlank.length / validInRange.length) * 100).toFixed(1)),
          avgValue,
          maxDetectedScale,
          normalizedAvg100,
          passCount: pCount,
          failCount: fCount,
          passRate: pCount + fCount > 0 ? Number(((pCount / (pCount + fCount)) * 100).toFixed(1)) : null,
          topOptions,
          uncomparableNote:
            kind === 'choice'
              ? 'Câu hỏi lựa chọn định tính — không quy đổi điểm.'
              : kind === 'numeric_scale' && !maxDetectedScale
              ? 'Không xác định được thang điểm tối đa nên không chuẩn hóa /100.'
              : undefined,
        });
      });
    }
  }

  // Group by exact department name (never merge similar names!)
  const deptMap = new Map<string, NormalizedHospitalResponse[]>();
  const deptPrevMap = new Map<string, NormalizedHospitalResponse[]>();
  allValidCurrent.forEach((r) => {
    const list = deptMap.get(r.department) || [];
    list.push(r);
    deptMap.set(r.department, list);
  });
  allValidPrev.forEach((r) => {
    const list = deptPrevMap.get(r.department) || [];
    list.push(r);
    deptPrevMap.set(r.department, list);
  });

  const departments: DepartmentAnalyticsSummary[] = Array.from(deptMap.entries())
    .map(([deptName, rows]) => {
      const score100s = rows.map((r) => r.normalizedScore100).filter((v): v is number => v !== null);
      const prevRows = deptPrevMap.get(deptName) || [];
      const prevScores = prevRows.map((r) => r.normalizedScore100).filter((v): v is number => v !== null);
      const avg100 = computeAvg(score100s);
      const prevAvg100 = computeAvg(prevScores);
      const passRes = rows.map((r) => responsePassResult(r, filter.passThresholdPercent));
      const pCount = passRes.filter((x) => x === 'pass').length;
      const fCount = passRes.filter((x) => x === 'fail').length;
      const satVals = rows.map((r) => r.satisfactionValue).filter((v): v is number => v !== null);

      // Identify criteria with explicit fail answers in this department
      const deptIssueMap = new Map<string, number>();
      rows.forEach((r) => {
        Object.entries(r.answersByHeader).forEach(([k, v]) => {
          if (classifyExplicitPassFail(v) === 'fail') {
            deptIssueMap.set(k, (deptIssueMap.get(k) || 0) + 1);
          }
        });
      });
      const weakCriteria = Array.from(deptIssueMap.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([k, cnt]) => `${k} (${cnt} lượt không đạt)`);

      return {
        department: deptName,
        identified: deptName !== 'Chưa xác định',
        responseCount: rows.length,
        sharePercent:
          allValidCurrent.length > 0 ? Number(((rows.length / allValidCurrent.length) * 100).toFixed(1)) : 0,
        formsCovered: new Set(rows.map((r) => r.formId)).size,
        hasScoreData: score100s.length > 0,
        avgScore100: avg100,
        minScore100: score100s.length > 0 ? Math.min(...score100s) : null,
        maxScore100: score100s.length > 0 ? Math.max(...score100s) : null,
        passCount: pCount,
        failCount: fCount,
        passRate: pCount + fCount > 0 ? Number(((pCount / (pCount + fCount)) * 100).toFixed(1)) : null,
        satisfactionRate: computeAvg(satVals),
        weakCriteria,
        prevAvgScore100: prevAvg100,
        deltaScore100:
          avg100 !== null && prevAvg100 !== null ? Number((avg100 - prevAvg100).toFixed(2)) : null,
      };
    })
    .sort((a, b) => b.responseCount - a.responseCount);

  // Person breakdowns (employee / evaluator)
  const buildPeople = (role: 'employee' | 'evaluator'): PersonAnalyticsSummary[] => {
    const map = new Map<string, NormalizedHospitalResponse[]>();
    allValidCurrent.forEach((r) => {
      const name = (role === 'employee' ? r.employee : r.evaluator).trim();
      if (!name) return;
      const list = map.get(name) || [];
      list.push(r);
      map.set(name, list);
    });
    return Array.from(map.entries())
      .map(([name, rows]) => {
        const scores = rows.map((r) => r.normalizedScore100).filter((v): v is number => v !== null);
        const pf = rows.map((r) => responsePassResult(r, filter.passThresholdPercent));
        const p = pf.filter((x) => x === 'pass').length;
        const f = pf.filter((x) => x === 'fail').length;
        return {
          name,
          role,
          responseCount: rows.length,
          avgScore100: computeAvg(scores),
          passRate: p + f > 0 ? Number(((p / (p + f)) * 100).toFixed(1)) : null,
          departments: Array.from(new Set(rows.map((r) => r.department))),
        };
      })
      .sort((a, b) => b.responseCount - a.responseCount);
  };

  const employees = buildPeople('employee');
  const evaluators = buildPeople('evaluator');

  // Trend series
  const trendBuckets = new Map<string, { label: string; rows: NormalizedHospitalResponse[] }>();
  allValidCurrent.forEach((r) => {
    if (r.effectiveDateMs === null) return;
    const { key, label } = getBucketKeyAndLabel(r.effectiveDateMs, filter.granularity);
    const existing = trendBuckets.get(key) || { label, rows: [] };
    existing.rows.push(r);
    trendBuckets.set(key, existing);
  });

  const trendSeries: TrendPoint[] = Array.from(trendBuckets.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([bucketKey, { label, rows }]) => {
      const scores = rows.map((r) => r.normalizedScore100).filter((v): v is number => v !== null);
      const pf = rows.map((r) => responsePassResult(r, filter.passThresholdPercent));
      const p = pf.filter((x) => x === 'pass').length;
      const f = pf.filter((x) => x === 'fail').length;
      const sats = rows.map((r) => r.satisfactionValue).filter((v): v is number => v !== null);
      return {
        bucketKey,
        label,
        responseCount: rows.length,
        avgScore100: computeAvg(scores),
        passRate: p + f > 0 ? Number(((p / (p + f)) * 100).toFixed(1)) : null,
        satisfactionRate: computeAvg(sats),
      };
    });

  // Determine trend direction honestly
  let trendDirection: HospitalAnalyticsResult['trendDirection'] = 'insufficient_data';
  let trendSummaryNote = 'Chưa đủ mốc thời gian (cần tối thiểu 2 kỳ/mốc dữ liệu) để kết luận xu hướng.';
  if (trendSeries.length >= 2) {
    const scorePoints = trendSeries.filter((p) => p.avgScore100 !== null);
    if (scorePoints.length >= 2) {
      const first = scorePoints[0].avgScore100!;
      const last = scorePoints[scorePoints.length - 1].avgScore100!;
      const diff = Number((last - first).toFixed(1));
      if (diff >= 2) {
        trendDirection = 'increasing';
        trendSummaryNote = `Điểm trung bình có xu hướng tăng (+${diff} điểm/100) từ ${scorePoints[0].label} đến ${scorePoints[scorePoints.length - 1].label}.`;
      } else if (diff <= -2) {
        trendDirection = 'decreasing';
        trendSummaryNote = `Điểm trung bình có xu hướng giảm (${diff} điểm/100) từ ${scorePoints[0].label} đến ${scorePoints[scorePoints.length - 1].label}.`;
      } else {
        trendDirection = 'stable';
        trendSummaryNote = `Điểm trung bình tương đối ổn định (chênh lệch ${diff >= 0 ? '+' : ''}${diff} điểm/100).`;
      }
    } else {
      const first = trendSeries[0].responseCount;
      const last = trendSeries[trendSeries.length - 1].responseCount;
      if (last > first * 1.1) {
        trendDirection = 'increasing';
        trendSummaryNote = `Số lượng phản hồi tăng từ ${first} (${trendSeries[0].label}) lên ${last} (${trendSeries[trendSeries.length - 1].label}).`;
      } else if (last < first * 0.9) {
        trendDirection = 'decreasing';
        trendSummaryNote = `Số lượng phản hồi giảm từ ${first} (${trendSeries[0].label}) xuống ${last} (${trendSeries[trendSeries.length - 1].label}).`;
      } else {
        trendDirection = 'stable';
        trendSummaryNote = 'Số lượng phản hồi duy trì ổn định giữa các mốc thời gian.';
      }
    }
  }

  // Score distribution (0-100 normalized buckets)
  const allScores100 = allValidCurrent
    .map((r) => r.normalizedScore100)
    .filter((v): v is number => v !== null);
  const bucketDefs = [
    { range: '0–49', min: 0, max: 49.999 },
    { range: '50–69', min: 50, max: 69.999 },
    { range: '70–79', min: 70, max: 79.999 },
    { range: '80–89', min: 80, max: 89.999 },
    { range: '90–100', min: 90, max: 100.001 },
  ];
  const scoreDistribution: ScoreDistributionBucket[] = bucketDefs.map((b) => {
    const count = allScores100.filter((v) => v >= b.min && v <= b.max).length;
    return {
      range: b.range,
      count,
      percent: allScores100.length > 0 ? Number(((count / allScores100.length) * 100).toFixed(1)) : 0,
    };
  });

  // Pareto issues (from explicit fail criteria across forms)
  const sortedIssues = Array.from(issueCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);
  const totalIssues = sortedIssues.reduce((s, [, c]) => s + c, 0);
  let running = 0;
  const paretoIssues: ParetoIssueItem[] = sortedIssues.map(([label, count]) => {
    running += count;
    return {
      label,
      count,
      percent: totalIssues > 0 ? Number(((count / totalIssues) * 100).toFixed(1)) : 0,
      cumulativePercent: totalIssues > 0 ? Number(((running / totalIssues) * 100).toFixed(1)) : 0,
    };
  });

  // Aggregate current & previous summary KPIs
  const currPassRes = allValidCurrent.map((r) => responsePassResult(r, filter.passThresholdPercent));
  const passCount = currPassRes.filter((x) => x === 'pass').length;
  const failCount = currPassRes.filter((x) => x === 'fail').length;
  const passRate =
    passCount + failCount > 0 ? Number(((passCount / (passCount + failCount)) * 100).toFixed(1)) : null;

  const currSat = allValidCurrent.map((r) => r.satisfactionValue).filter((v): v is number => v !== null);
  const prevSat = allValidPrev.map((r) => r.satisfactionValue).filter((v): v is number => v !== null);
  const prevScores100 = allValidPrev
    .map((r) => r.normalizedScore100)
    .filter((v): v is number => v !== null);
  const prevPassRes = allValidPrev.map((r) => responsePassResult(r, filter.passThresholdPercent));
  const prevPass = prevPassRes.filter((x) => x === 'pass').length;
  const prevFail = prevPassRes.filter((x) => x === 'fail').length;
  const prevPassRate =
    prevPass + prevFail > 0 ? Number(((prevPass / (prevPass + prevFail)) * 100).toFixed(1)) : null;

  const avgScore100 = computeAvg(allScores100);
  const prevAvgScore100 = computeAvg(prevScores100);
  const satisfactionRate = computeAvg(currSat);
  const prevSatRate = computeAvg(prevSat);

  const periodComparisons: PeriodComparisonMetric[] = [
    makeComparisonMetric('responses', 'Tổng lượt phản hồi', 'lượt', allValidPrev.length, allValidCurrent.length),
    makeComparisonMetric('avgScore', 'Điểm trung bình (/100)', 'điểm', prevAvgScore100, avgScore100),
    makeComparisonMetric('passRate', 'Tỷ lệ đạt tiêu chí', '%', prevPassRate, passRate),
    makeComparisonMetric('satisfaction', 'Tỷ lệ hài lòng', '%', prevSatRate, satisfactionRate),
  ];

  // Collect PII-redacted text excerpts (capped cleanly for Gemini)
  const allFreeText: HospitalAnalyticsResult['redactedTextSamples'] = [];
  allValidCurrent.forEach((r) => {
    r.freeTextEntries.forEach((entry) => {
      if (entry.redactedText.length >= 4) {
        allFreeText.push({
          formTitle: r.formTitle,
          department: r.department,
          questionTitle: entry.questionTitle,
          text: entry.redactedText.slice(0, 360),
          categoryHint: entry.categoryHint,
        });
      }
    });
  });

  // Prioritize issues and suggestions while sampling positives evenly
  const sampledIssues = allFreeText.filter((x) => x.categoryHint === 'issue').slice(0, 30);
  const sampledSuggestions = allFreeText.filter((x) => x.categoryHint === 'suggestion').slice(0, 25);
  const sampledPositives = allFreeText.filter((x) => x.categoryHint === 'positive').slice(0, 20);
  const sampledGeneral = allFreeText.filter((x) => x.categoryHint === 'general').slice(0, 15);
  const redactedTextSamples = [
    ...sampledIssues,
    ...sampledSuggestions,
    ...sampledPositives,
    ...sampledGeneral,
  ].slice(0, 80);

  // Data quality warnings
  const unknownDepartmentCount = allValidCurrent.filter((r) => !r.departmentIdentified).length;
  if (duplicateRemovedCount > 0) {
    dataQualityWarnings.push({
      severity: 'info',
      message: `Đã tự động loại bỏ ${duplicateRemovedCount} bản ghi trùng lặp khi đồng bộ.`,
    });
  }
  if (excludedInvalidDateCount > 0) {
    dataQualityWarnings.push({
      severity: 'warning',
      message: `Có ${excludedInvalidDateCount} phản hồi không đọc được ngày/giờ hợp lệ nên đã loại khỏi phân tích theo thời gian.`,
    });
  }
  if (unknownDepartmentCount > 0) {
    dataQualityWarnings.push({
      severity: 'warning',
      message: `Có ${unknownDepartmentCount} phản hồi chưa xác định được khoa/phòng — được xếp vào nhóm "Chưa xác định".`,
    });
  }
  if (allValidCurrent.length > 0 && allScores100.length === 0) {
    dataQualityWarnings.push({
      severity: 'info',
      message: 'Các biểu mẫu đã chọn không có cột điểm số chuẩn; hệ thống chỉ thống kê tần suất, tỷ lệ hoàn thành và tiêu chí tường minh.',
    });
  }
  if (allValidCurrent.length === 0) {
    dataQualityWarnings.push({
      severity: 'warning',
      message: 'Không có phản hồi hợp lệ nào trong khoảng thời gian và bộ lọc đã chọn.',
    });
  }

  return {
    generatedAt: new Date().toISOString(),
    filter,
    previousRange,
    totalFormsSelected: selectedForms.length,
    formsWithDataCount: formSummaries.filter((f) => f.validInRange > 0).length,
    totalRawResponses,
    validResponseCount: allValidCurrent.length,
    excludedOutOfRangeCount,
    excludedInvalidDateCount,
    duplicateRemovedCount,
    evaluatedDateUsedCount,
    submittedDateUsedCount,
    unknownDepartmentCount,
    avgCompletionRate: computeAvg(allValidCurrent.map((r) => r.completionRate)) ?? 0,
    hasUnifiedScoreData: allScores100.length > 0,
    avgScore100,
    maxScore100: allScores100.length > 0 ? Math.max(...allScores100) : null,
    minScore100: allScores100.length > 0 ? Math.min(...allScores100) : null,
    passCount,
    failCount,
    passRate,
    satisfactionSampleCount: currSat.length,
    satisfactionRate,
    trendDirection,
    trendSummaryNote,
    forms: formSummaries.sort((a, b) => b.validInRange - a.validInRange),
    departments,
    criteria: criteriaList,
    employees,
    evaluators,
    trendSeries,
    scoreDistribution,
    paretoIssues,
    periodComparisons,
    dataQualityWarnings,
    ineligibleFields: ineligibleFields.slice(0, 30),
    redactedTextSamples,
    validResponses: allValidCurrent,
    totalFreeTextCount: allFreeText.length,
  };
}
