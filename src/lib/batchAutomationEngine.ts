/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  BatchCampaignConfig,
  BatchDryRunFormSummary,
  BatchDryRunIssue,
  BatchDryRunResult,
  BatchEvalTimeEntry,
  BatchEvalTimeResult,
  BatchFieldValueRule,
  BatchFormMetadata,
  BatchNearMatchSuggestion,
  BatchQuestionItem,
  BatchQuestionType,
  BatchQuizQuestionDecision,
  BatchQuizSolution,
  BatchScheduleDaySummary,
  BatchScheduleFormDiagnostic,
  BatchScheduleItem,
  BatchScheduleResult,
  BatchSharedField,
  BatchValueInputMode,
} from './batchAutomationTypes';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Deterministic Unicode-safe normalization for Vietnamese question titles.
 * Uses NFC, trims, lowercases, collapses whitespace, and strips trailing
 * punctuation (: ? .) without altering meaning or stripping diacritics.
 */
export function normalizeQuestionTitleKey(raw: string): string {
  return String(raw || '')
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[:?.!;,]+$/g, '')
    .trim();
}

function tokenizeForSimilarity(text: string): string[] {
  const norm = normalizeQuestionTitleKey(text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s]/g, ' ');
  return norm.split(/\s+/).filter((t) => t.length >= 2);
}

function computeTokenSimilarity(a: string, b: string): { score: number; shared: string[] } {
  const setA = new Set(tokenizeForSimilarity(a));
  const setB = new Set(tokenizeForSimilarity(b));
  if (setA.size === 0 || setB.size === 0) return { score: 0, shared: [] };
  const shared: string[] = [];
  for (const t of setA) {
    if (setB.has(t)) shared.push(t);
  }
  const dice = (2 * shared.length) / (setA.size + setB.size);
  return { score: dice, shared };
}

function pickRepresentativeType(types: BatchQuestionType[]): BatchQuestionType {
  if (types.length === 0) return 'TEXT';
  if (types.includes('DATETIME')) return 'DATETIME';
  if (types.includes('DATE')) return 'DATE';
  if (types.includes('TIME')) return 'TIME';
  const counts = new Map<BatchQuestionType, number>();
  for (const t of types) counts.set(t, (counts.get(t) || 0) + 1);
  return Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0][0];
}

/**
 * Separates Nhóm A (ungraded) and Nhóm B (graded) strictly from Google Forms
 * grading config. Auto-groups ONLY exact normalized Nhóm A titles and surfaces
 * uncertain near-matches for explicit user confirmation.
 */
export function groupUngradedQuestions(forms: BatchFormMetadata[]): {
  sharedFields: BatchSharedField[];
  nearMatchSuggestions: BatchNearMatchSuggestion[];
} {
  const groupMap = new Map<string, BatchSharedField>();

  for (const form of forms) {
    for (const q of form.questions) {
      // NEVER group graded questions (Nhóm B)
      if (q.isGraded) continue;
      if (!q.canAutoSubmit) continue;

      const key = q.normalizedTitle || normalizeQuestionTitleKey(q.title) || `q_${q.questionId}`;
      const existing = groupMap.get(key);
      const member = {
        formId: form.formId,
        formTitle: form.title,
        questionId: q.questionId,
        itemId: q.itemId,
        originalTitle: q.title,
        type: q.type,
        required: q.required,
        options: q.options || [],
      };

      if (!existing) {
        groupMap.set(key, {
          fieldKey: key,
          displayTitle: q.title.trim(),
          normalizedTitle: key,
          representativeType: q.type,
          hasTypeMismatch: false,
          formsCount: 1,
          formIds: [form.formId],
          requiredAny: q.required,
          optionsUnion: Array.from(new Set(q.options || [])),
          members: [member],
          isConfirmed: true,
        });
      } else {
        existing.members.push(member);
        if (!existing.formIds.includes(form.formId)) {
          existing.formIds.push(form.formId);
          existing.formsCount = existing.formIds.length;
        }
        existing.requiredAny = existing.requiredAny || q.required;
        const types = existing.members.map((m) => m.type);
        existing.hasTypeMismatch = new Set(types).size > 1;
        existing.representativeType = pickRepresentativeType(types);
        existing.optionsUnion = Array.from(
          new Set([...existing.optionsUnion, ...(q.options || [])])
        );
      }
    }
  }

  const sharedFields = Array.from(groupMap.values()).sort((a, b) => {
    if (b.formsCount !== a.formsCount) return b.formsCount - a.formsCount;
    return a.displayTitle.localeCompare(b.displayTitle, 'vi');
  });

  // Detect near-matches for user confirmation (never auto-merge!)
  const nearMatchSuggestions: BatchNearMatchSuggestion[] = [];
  for (let i = 0; i < sharedFields.length; i++) {
    for (let j = i + 1; j < sharedFields.length; j++) {
      const a = sharedFields[i];
      const b = sharedFields[j];
      if (a.representativeType !== b.representativeType) continue;
      // Only suggest near-matches across distinct forms to avoid merging distinct fields in the same form
      const overlapForms = a.formIds.some((id) => b.formIds.includes(id));
      if (overlapForms) continue;
      const { score, shared } = computeTokenSimilarity(a.displayTitle, b.displayTitle);
      if (score >= 0.62 && score < 1 && shared.length >= 2) {
        nearMatchSuggestions.push({
          id: `${a.fieldKey}__${b.fieldKey}`,
          sourceKey: b.fieldKey,
          sourceTitle: b.displayTitle,
          targetKey: a.fieldKey,
          targetTitle: a.displayTitle,
          similarity: Math.round(score * 100) / 100,
          sharedTokens: shared,
          status: 'pending',
        });
      }
    }
  }

  nearMatchSuggestions.sort((a, b) => b.similarity - a.similarity);

  return { sharedFields, nearMatchSuggestions: nearMatchSuggestions.slice(0, 20) };
}

/**
 * Merges two Nhóm A shared fields after explicit user confirmation.
 */
export function mergeSharedFieldGroups(
  fields: BatchSharedField[],
  sourceKey: string,
  targetKey: string
): BatchSharedField[] {
  const source = fields.find((f) => f.fieldKey === sourceKey);
  const target = fields.find((f) => f.fieldKey === targetKey);
  if (!source || !target || sourceKey === targetKey) return fields;

  const mergedMembers = [...target.members, ...source.members];
  const formIds = Array.from(new Set(mergedMembers.map((m) => m.formId)));
  const types = mergedMembers.map((m) => m.type);
  const merged: BatchSharedField = {
    ...target,
    members: mergedMembers,
    formIds,
    formsCount: formIds.length,
    requiredAny: mergedMembers.some((m) => m.required),
    representativeType: pickRepresentativeType(types),
    hasTypeMismatch: new Set(types).size > 1,
    optionsUnion: Array.from(new Set([...target.optionsUnion, ...source.optionsUnion])),
    isConfirmed: true,
    isManuallyMerged: true,
  };

  return fields
    .filter((f) => f.fieldKey !== sourceKey && f.fieldKey !== targetKey)
    .concat(merged)
    .sort((a, b) => b.formsCount - a.formsCount || a.displayTitle.localeCompare(b.displayTitle, 'vi'));
}

/**
 * RFC-4180 aware parser for quoted CSV list (single line or multi-line).
 */
export function parseQuotedCsvValues(rawText: string): string[] {
  const text = String(rawText || '').trim();
  if (!text) return [];
  const results: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if ((ch === ',' || ch === '\n' || ch === '\r') && !inQuotes) {
      const cleaned = current.trim();
      if (cleaned) results.push(cleaned);
      current = '';
      if (ch === '\r' && text[i + 1] === '\n') i++;
    } else {
      current += ch;
    }
  }
  const last = current.trim();
  if (last) results.push(last);
  return results;
}

/**
 * Parses Step 3 field values according to input mode.
 */
export function parseValueList(mode: BatchValueInputMode, rawText: string): string[] {
  const raw = String(rawText || '');
  if (!raw.trim()) return [];
  switch (mode) {
    case 'single':
      return [raw.trim()];
    case 'comma':
      return raw
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean);
    case 'lines':
      return raw
        .split(/\r?\n/)
        .map((v) => v.trim())
        .filter(Boolean);
    case 'csv':
      return parseQuotedCsvValues(raw);
    case 'date_range':
    case 'time_range':
    case 'datetime_range':
      return [];
    default:
      return [raw.trim()];
  }
}

export function getDefaultInputModeForType(type: BatchQuestionType): BatchValueInputMode {
  if (type === 'DATE') return 'date_range';
  if (type === 'TIME') return 'time_range';
  if (type === 'DATETIME') return 'datetime_range';
  return 'single';
}

export function pickRoundRobinValue(values: string[], globalIndex: number): string {
  if (!values || values.length === 0) return '';
  const idx = ((globalIndex % values.length) + values.length) % values.length;
  return values[idx];
}

// Deterministic seeded PRNG (Mulberry32) so DRY RUN and schedule regeneration stay predictable
export function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashStringToSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

function parseHmToMinutes(hm: string, fallback: number): number {
  const m = String(hm || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return fallback;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return fallback;
  return h * 60 + min;
}

function minutesToHm(totalMin: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMin)));
  return `${pad2(Math.floor(clamped / 60))}:${pad2(clamped % 60)}`;
}

/**
 * Generates a random valid date/time value strictly inside the user's configured
 * range while preserving exact Google Forms field type (DATE / TIME / DATETIME).
 */
export function generateRandomDateTimeValue(
  rule: BatchFieldValueRule,
  targetType: BatchQuestionType,
  rng: () => number
): { value: string; error?: string } {
  if (targetType === 'TIME' || rule.inputMode === 'time_range') {
    const startMin = parseHmToMinutes(rule.timeStart || '08:00', 8 * 60);
    const endMin = parseHmToMinutes(rule.timeEnd || '17:00', 17 * 60);
    if (endMin < startMin) {
      return { value: '', error: 'Giờ kết thúc phải lớn hơn hoặc bằng giờ bắt đầu.' };
    }
    const picked = startMin + Math.floor(rng() * (endMin - startMin + 1));
    return { value: minutesToHm(picked) };
  }

  const startStr = (rule.dateStart || '').trim();
  const endStr = (rule.dateEnd || '').trim();
  if (!startStr || !endStr) {
    return { value: '', error: 'Vui lòng chọn đầy đủ Từ ngày và Đến ngày.' };
  }
  const dStart = new Date(`${startStr}T00:00:00+07:00`);
  const dEnd = new Date(`${endStr}T00:00:00+07:00`);
  if (isNaN(dStart.getTime()) || isNaN(dEnd.getTime())) {
    return { value: '', error: 'Định dạng ngày không hợp lệ.' };
  }
  if (dEnd.getTime() < dStart.getTime()) {
    return { value: '', error: 'Ngày kết thúc phải lớn hơn hoặc bằng ngày bắt đầu.' };
  }

  const totalDays = Math.round((dEnd.getTime() - dStart.getTime()) / DAY_MS);
  const pickedDayOffset = Math.floor(rng() * (totalDays + 1));
  const pickedUtcMs = dStart.getTime() + pickedDayOffset * DAY_MS + VN_OFFSET_MS;
  const dt = new Date(pickedUtcMs);
  const datePart = `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;

  if (targetType === 'DATE') {
    return { value: datePart };
  }

  const startMin = parseHmToMinutes(rule.timeStart || '08:00', 8 * 60);
  const endMin = parseHmToMinutes(rule.timeEnd || '17:00', 17 * 60);
  if (endMin < startMin) {
    return { value: '', error: 'Giờ kết thúc phải lớn hơn hoặc bằng giờ bắt đầu.' };
  }
  const pickedMin = startMin + Math.floor(rng() * (endMin - startMin + 1));
  return { value: `${datePart} ${minutesToHm(pickedMin)}` };
}

function parseVnLocalDateTimeToDate(localStr: string): Date {
  const trimmed = String(localStr || '').trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
    const d = new Date(`${trimmed}:00+07:00`);
    if (!isNaN(d.getTime())) return d;
  }
  const fallback = new Date(trimmed);
  if (!isNaN(fallback.getTime())) return fallback;
  return new Date();
}

function toVnLocalParts(date: Date): { dateLocal: string; timeLocal: string; iso: string } {
  const shifted = new Date(date.getTime() + VN_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = pad2(shifted.getUTCMonth() + 1);
  const d = pad2(shifted.getUTCDate());
  const hh = pad2(shifted.getUTCHours());
  const mm = pad2(shifted.getUTCMinutes());
  return {
    dateLocal: `${y}-${m}-${d}`,
    timeLocal: `${hh}:${mm}`,
    iso: date.toISOString(),
  };
}

function makeVnDate(dateLocal: string, minutesFromMidnight: number): Date {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(minutesFromMidnight)));
  const hh = pad2(Math.floor(clamped / 60));
  const mm = pad2(clamped % 60);
  return new Date(`${dateLocal}T${hh}:${mm}:00+07:00`);
}

function addDaysToDateLocal(dateLocal: string, days: number): string {
  const d = new Date(`${dateLocal}T00:00:00+07:00`);
  const next = new Date(d.getTime() + days * DAY_MS + VN_OFFSET_MS);
  return `${next.getUTCFullYear()}-${pad2(next.getUTCMonth() + 1)}-${pad2(next.getUTCDate())}`;
}

export function getWeekdayVn(dateLocal: string): number {
  const d = new Date(`${dateLocal}T00:00:00+07:00`);
  if (isNaN(d.getTime())) return -1;
  const shifted = new Date(d.getTime() + VN_OFFSET_MS);
  return shifted.getUTCDay(); // 0 = Sunday .. 6 = Saturday
}

function dateLocalToEpochDay(dateLocal: string): number {
  const d = new Date(`${dateLocal}T00:00:00+07:00`);
  return Math.round(d.getTime() / DAY_MS);
}

function parseSingleDateToken(tok: string): string | null {
  const s = tok.trim();
  let y = 0;
  let m = 0;
  let d = 0;
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const vn = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (iso) {
    y = Number(iso[1]);
    m = Number(iso[2]);
    d = Number(iso[3]);
  } else if (vn) {
    d = Number(vn[1]);
    m = Number(vn[2]);
    y = Number(vn[3]);
  } else {
    return null;
  }

  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null;
  const check = new Date(Date.UTC(y, m - 1, d));
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== d
  ) {
    return null;
  }
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

/**
 * Expands an inclusive [startDateLocal, endDateLocal] range into sorted YYYY-MM-DD dates.
 * Caps a single range expansion at 366 days to guard against accidental huge typos.
 */
export function expandExcludedDateRange(
  startDateLocal: string,
  endDateLocal: string
): { dates: string[]; error?: string } {
  const start = parseSingleDateToken(startDateLocal);
  if (!start) return { dates: [], error: 'Ngày bắt đầu không hợp lệ.' };
  if (!endDateLocal || !endDateLocal.trim()) return { dates: [start] };

  const end = parseSingleDateToken(endDateLocal);
  if (!end) return { dates: [], error: 'Ngày kết thúc không hợp lệ.' };
  const sDay = dateLocalToEpochDay(start);
  const eDay = dateLocalToEpochDay(end);
  if (eDay < sDay) {
    return { dates: [], error: 'Ngày kết thúc chuỗi loại trừ phải ≥ ngày bắt đầu.' };
  }
  const span = eDay - sDay + 1;
  if (span > 366) {
    return { dates: [], error: 'Mỗi chuỗi ngày loại trừ tối đa 366 ngày.' };
  }

  const out: string[] = [];
  for (let i = 0; i < span; i++) {
    out.push(addDaysToDateLocal(start, i));
  }
  return { dates: out };
}

/**
 * Parses a pasted list of excluded dates and/or consecutive date ranges.
 * Supports YYYY-MM-DD and DD/MM/YYYY, plus range separators: '-', '–', '—', '->', '..', 'đến', 'to'.
 * Examples:
 *   "01/01/2027, 01/02/2027 - 07/02/2027, 2027-04-30..2027-05-01"
 */
export function parseExcludedDateList(raw: string): { valid: string[]; invalid: string[] } {
  const segments = String(raw || '')
    .split(/[,;\n\r]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const validSet = new Set<string>();
  const invalid: string[] = [];

  const RANGE_RE =
    /^(\d{1,2}\/\d{1,2}\/\d{4}|\d{4}-\d{1,2}-\d{1,2})\s*(?:->|→|\.\.|đến|den|to|[–—]|\s-\s|-)\s*(\d{1,2}\/\d{1,2}\/\d{4}|\d{4}-\d{1,2}-\d{1,2})$/i;

  for (const seg of segments) {
    const rangeMatch = seg.match(RANGE_RE);
    if (rangeMatch) {
      const { dates, error } = expandExcludedDateRange(rangeMatch[1], rangeMatch[2]);
      if (error || dates.length === 0) {
        invalid.push(seg);
      } else {
        for (const d of dates) validSet.add(d);
      }
      continue;
    }

    // Also allow space-separated single dates inside a segment
    const subTokens = seg.split(/\s+/).filter(Boolean);
    for (const tok of subTokens) {
      const parsed = parseSingleDateToken(tok);
      if (parsed) {
        validSet.add(parsed);
      } else {
        invalid.push(tok);
      }
    }
  }

  return {
    valid: Array.from(validSet).sort(),
    invalid,
  };
}

/**
 * Computes the exact maximum number of submissions possible for a single form
 * over a sorted list of valid epoch days with mandatory gap >= effectiveMinGap.
 * Greedy earliest-fit is provably optimal for discrete interval packing.
 */
export function computeMaxPossibleForDates(
  validEpochDays: number[],
  minGapDays: number
): number {
  const effGap = Math.max(1, Math.floor(minGapDays));
  let count = 0;
  let lastDay = -Infinity;
  for (let i = 0; i < validEpochDays.length; i++) {
    if (validEpochDays[i] - lastDay >= effGap) {
      count++;
      lastDay = validEpochDays[i];
    }
  }
  return count;
}

/**
 * Computes maximum feasible submissions over sorted valid dates while honoring BOTH:
 *   1. consecutive gap >= max(1, minGapDays)
 *   2. at most `maxPerMonth` entries inside each calendar month YYYY-MM (if maxPerMonth > 0)
 */
export function computeMaxPossibleForDatesWithMonthlyCap(
  validEpochDays: number[],
  validMonthKeys: string[],
  minGapDays: number,
  maxPerMonth: number
): number {
  const cap = Math.floor(Number(maxPerMonth || 0));
  if (cap <= 0) return computeMaxPossibleForDates(validEpochDays, minGapDays);

  const effGap = Math.max(1, Math.floor(minGapDays));
  const monthCounts = new Map<string, number>();
  let count = 0;
  let lastDay = -Infinity;

  for (let i = 0; i < validEpochDays.length; i++) {
    const ym = validMonthKeys[i];
    const used = monthCounts.get(ym) || 0;
    if (used >= cap) continue;
    if (validEpochDays[i] - lastDay >= effGap) {
      count++;
      lastDay = validEpochDays[i];
      monthCounts.set(ym, used + 1);
    }
  }
  return count;
}

/**
 * Selects `count` dates honoring BOTH minGapDays and per-month cap `maxPerMonth`,
 * distributing entries evenly across calendar months and evenly within each month.
 */
function pickBalancedDatesWithMonthlyCap(
  availableIndices: number[],
  allEpochDays: number[],
  allMonthKeys: string[],
  count: number,
  minGapDays: number,
  maxPerMonth: number,
  rng: () => number
): number[] | null {
  const cap = Math.floor(Number(maxPerMonth || 0));
  if (cap <= 0) {
    return pickBalancedDatesForForm(availableIndices, allEpochDays, count, minGapDays, rng);
  }
  if (count === 0) return [];
  if (availableIndices.length < count) return null;

  const effGap = Math.max(1, Math.floor(minGapDays));
  const availDays = availableIndices.map((idx) => allEpochDays[idx]);
  const availMonths = availableIndices.map((idx) => allMonthKeys[idx]);

  if (computeMaxPossibleForDatesWithMonthlyCap(availDays, availMonths, effGap, cap) < count) {
    return null;
  }

  // Group available positions by YYYY-MM in chronological order
  const monthGroups: Array<{ ym: string; positions: number[]; maxCap: number }> = [];
  for (let pos = 0; pos < availableIndices.length; pos++) {
    const ym = availMonths[pos];
    let last = monthGroups[monthGroups.length - 1];
    if (!last || last.ym !== ym) {
      last = { ym, positions: [], maxCap: 0 };
      monthGroups.push(last);
    }
    last.positions.push(pos);
  }
  for (const g of monthGroups) {
    const gDays = g.positions.map((p) => availDays[p]);
    g.maxCap = Math.min(cap, computeMaxPossibleForDates(gDays, effGap));
  }

  // Allocate balanced target quota q[m] across months (round-robin with even spacing)
  const M = monthGroups.length;
  const quotas = new Array<number>(M).fill(0);
  let remaining = count;
  let round = 0;
  while (remaining > 0 && round < cap) {
    const eligibleMonths: number[] = [];
    for (let m = 0; m < M; m++) {
      if (quotas[m] < monthGroups[m].maxCap) eligibleMonths.push(m);
    }
    if (eligibleMonths.length === 0) break;

    if (remaining >= eligibleMonths.length) {
      for (const m of eligibleMonths) {
        quotas[m]++;
        remaining--;
      }
    } else {
      // Spread partial final round evenly across eligible months
      for (let k = 0; k < remaining; k++) {
        const pickIdx = Math.min(
          eligibleMonths.length - 1,
          Math.floor(((k + 0.5) * eligibleMonths.length) / remaining)
        );
        const m = eligibleMonths[pickIdx];
        if (quotas[m] < monthGroups[m].maxCap) {
          quotas[m]++;
        } else {
          const fallback = eligibleMonths.find((x) => quotas[x] < monthGroups[x].maxCap);
          if (fallback !== undefined) quotas[fallback]++;
        }
      }
      remaining = 0;
    }
    round++;
  }

  // Helper: verify suffix feasibility starting at position `startPos` with `lastChosenDay`
  const canFitSuffix = (startPos: number, lastChosenDay: number, needCount: number): boolean => {
    if (needCount <= 0) return true;
    const mc = new Map<string, number>();
    let got = 0;
    let prev = lastChosenDay;
    for (let p = startPos; p < availDays.length; p++) {
      const ym = availMonths[p];
      const used = mc.get(ym) || 0;
      if (used >= cap) continue;
      if (availDays[p] - prev >= effGap) {
        got++;
        prev = availDays[p];
        mc.set(ym, used + 1);
        if (got >= needCount) return true;
      }
    }
    return false;
  };

  // Pick dates month-by-month with balanced spacing inside each month and strict cross-month feasibility
  const chosenPositions: number[] = [];
  let prevDay = -Infinity;
  let needLeft = count;

  for (let m = 0; m < M; m++) {
    const q = quotas[m];
    if (q <= 0) continue;
    const g = monthGroups[m];
    const nextMonthStartPos = g.positions[g.positions.length - 1] + 1;
    const eligibleGlobalIdx: number[] = [];
    for (const pos of g.positions) {
      if (availDays[pos] - prevDay >= effGap) {
        eligibleGlobalIdx.push(availableIndices[pos]);
      }
    }

    // Try balanced DP selection inside this month first
    let pickedMonth = pickBalancedDatesForForm(eligibleGlobalIdx, allEpochDays, q, effGap, rng);
    if (pickedMonth && pickedMonth.length === q) {
      const lastEpoch = allEpochDays[pickedMonth[pickedMonth.length - 1]];
      if (!canFitSuffix(nextMonthStartPos, lastEpoch, needLeft - q)) {
        pickedMonth = null;
      }
    }

    // Fallback to earliest-fit inside this month to maximize room for later months
    if (!pickedMonth) {
      const earliest: number[] = [];
      let localPrev = prevDay;
      for (const pos of g.positions) {
        if (availDays[pos] - localPrev >= effGap) {
          earliest.push(availableIndices[pos]);
          localPrev = availDays[pos];
          if (earliest.length === q) break;
        }
      }
      if (earliest.length === q) {
        const lastEpoch = allEpochDays[earliest[earliest.length - 1]];
        if (canFitSuffix(nextMonthStartPos, lastEpoch, needLeft - q)) {
          pickedMonth = earliest;
        }
      }
    }

    if (!pickedMonth) {
      // Fallback: global greedy earliest-fit across all months honoring cap + gap
      const greedy: number[] = [];
      const mc = new Map<string, number>();
      let gPrev = -Infinity;
      for (let p = 0; p < availableIndices.length; p++) {
        const ym = availMonths[p];
        const used = mc.get(ym) || 0;
        if (used >= cap) continue;
        if (availDays[p] - gPrev >= effGap) {
          greedy.push(availableIndices[p]);
          gPrev = availDays[p];
          mc.set(ym, used + 1);
          if (greedy.length === count) return greedy;
        }
      }
      return null;
    }

    for (const gIdx of pickedMonth) {
      chosenPositions.push(gIdx);
    }
    prevDay = allEpochDays[pickedMonth[pickedMonth.length - 1]];
    needLeft -= q;
  }

  return chosenPositions.length === count ? chosenPositions : null;
}

function computeFormMonthStats(
  dateStrings: string[]
): { counts: Record<string, number>; min: number | null; max: number | null } {
  if (dateStrings.length === 0) return { counts: {}, min: null, max: null };
  const counts: Record<string, number> = {};
  for (const d of dateStrings) {
    const ym = d.slice(0, 7);
    counts[ym] = (counts[ym] || 0) + 1;
  }
  const vals = Object.values(counts);
  return {
    counts,
    min: Math.min(...vals),
    max: Math.max(...vals),
  };
}

/**
 * Given a sorted list of currently available epoch days (with remaining capacity > 0),
 * selects exactly `count` dates so that:
 *   1. Every consecutive gap is >= max(1, minGapDays)
 *   2. Dates are distributed as evenly and widely as possible across the entire range.
 */
function pickBalancedDatesForForm(
  availableIndices: number[],
  allEpochDays: number[],
  count: number,
  minGapDays: number,
  rng: () => number
): number[] | null {
  const m = availableIndices.length;
  if (count === 0) return [];
  if (m < count) return null;

  const effGap = Math.max(1, Math.floor(minGapDays));
  const availDays = availableIndices.map((idx) => allEpochDays[idx]);

  const maxFit = computeMaxPossibleForDates(availDays, effGap);
  if (maxFit < count) return null;

  if (count === 1) {
    const targetDay = (availDays[0] + availDays[m - 1]) / 2;
    let bestPos = 0;
    let bestCost = Infinity;
    for (let i = 0; i < m; i++) {
      const jitter = (rng() - 0.5) * Math.max(2, (availDays[m - 1] - availDays[0]) * 0.08);
      const cost = Math.abs(availDays[i] - targetDay) + jitter;
      if (cost < bestCost) {
        bestCost = cost;
        bestPos = i;
      }
    }
    return [availableIndices[bestPos]];
  }

  const suffixMax = new Int32Array(m + 1);
  const nextEligible = new Int32Array(m);
  let r = 0;
  for (let i = 0; i < m; i++) {
    while (r < m && availDays[r] - availDays[i] < effGap) r++;
    nextEligible[i] = r;
  }
  for (let i = m - 1; i >= 0; i--) {
    const take = 1 + suffixMax[nextEligible[i]];
    const skip = suffixMax[i + 1];
    suffixMax[i] = take > skip ? take : skip;
  }

  const totalSpan = availDays[m - 1] - availDays[0];
  const idealGap = totalSpan / (count - 1);
  const slackPerStep = Math.max(0, idealGap - effGap);
  const edgeShift = slackPerStep > 2 ? rng() * Math.min(2, slackPerStep * 0.25) : 0;
  const targets: number[] = [];
  for (let k = 0; k < count; k++) {
    const t =
      availDays[0] +
      edgeShift +
      (k * (totalSpan - 2 * edgeShift)) / Math.max(1, count - 1);
    targets.push(t);
  }

  const dpOpsEstimate = count * m * Math.min(m, 60);
  if (dpOpsEstimate <= 1_800_000 && m <= 420 && count <= 120) {
    const INF = 1e30;
    const dp: Float64Array[] = Array.from({ length: count }, () => {
      const a = new Float64Array(m);
      a.fill(INF);
      return a;
    });
    const parent: Int32Array[] = Array.from({ length: count }, () => {
      const a = new Int32Array(m);
      a.fill(-1);
      return a;
    });

    for (let i = 0; i < m; i++) {
      if (suffixMax[i] < count) break;
      const diff = availDays[i] - targets[0];
      dp[0][i] = diff * diff + (rng() - 0.5) * 0.25;
    }

    for (let k = 1; k < count; k++) {
      const remaining = count - k;
      const targetK = targets[k];
      const desiredGapFloor = Math.max(effGap, idealGap * 0.78);
      for (let i = 0; i < m; i++) {
        if (suffixMax[i] < remaining) break;
        const dayI = availDays[i];
        const diffTarget = dayI - targetK;
        const baseCost = diffTarget * diffTarget + (rng() - 0.5) * 0.25;
        let bestPrevCost = INF;
        let bestPrev = -1;

        for (let p = 0; p < i; p++) {
          if (dp[k - 1][p] >= INF) continue;
          const gap = dayI - availDays[p];
          if (gap < effGap) continue;
          const gapPenalty =
            gap < desiredGapFloor ? (desiredGapFloor - gap) * (desiredGapFloor - gap) * 1.6 : 0;
          const cand = dp[k - 1][p] + gapPenalty;
          if (cand < bestPrevCost) {
            bestPrevCost = cand;
            bestPrev = p;
          }
        }

        if (bestPrev !== -1) {
          dp[k][i] = bestPrevCost + baseCost;
          parent[k][i] = bestPrev;
        }
      }
    }

    let bestEnd = -1;
    let bestEndCost = INF;
    for (let i = 0; i < m; i++) {
      if (dp[count - 1][i] < bestEndCost) {
        bestEndCost = dp[count - 1][i];
        bestEnd = i;
      }
    }

    if (bestEnd !== -1) {
      const chosenPos: number[] = new Array(count);
      let cur = bestEnd;
      for (let k = count - 1; k >= 0; k--) {
        chosenPos[k] = cur;
        cur = parent[k][cur];
      }
      return chosenPos.map((pos) => availableIndices[pos]);
    }
  }

  // Greedy nearest-target with strict suffix feasibility check for very large date ranges
  const chosen: number[] = [];
  let minAllowedDay = -Infinity;
  let searchFrom = 0;
  for (let k = 0; k < count; k++) {
    const remainingAfter = count - 1 - k;
    let bestPos = -1;
    let bestScore = Infinity;
    for (let i = searchFrom; i < m; i++) {
      if (availDays[i] < minAllowedDay) continue;
      if (suffixMax[nextEligible[i]] < remainingAfter) break;
      const dist = Math.abs(availDays[i] - targets[k]) + (rng() - 0.5) * 0.2;
      if (dist < bestScore) {
        bestScore = dist;
        bestPos = i;
      }
    }
    if (bestPos === -1) return null;
    chosen.push(availableIndices[bestPos]);
    minAllowedDay = availDays[bestPos] + effGap;
    searchFrom = nextEligible[bestPos];
  }
  return chosen;
}

/**
 * Local shift repair: tries to free a slot on a saturated valid day by moving an
 * already-assigned form to another valid day with spare capacity while keeping
 * its own minGapDays constraint satisfied.
 */
function tryRepairCapacityForForm(
  formId: string,
  minGapDays: number,
  maxPerMonth: number,
  targetCount: number,
  assignedByForm: Map<string, number[]>,
  formMinGapMap: Map<string, number>,
  formMaxPerMonthMap: Map<string, number>,
  dayUsage: Int32Array,
  allEpochDays: number[],
  allMonthKeys: string[],
  maxFormsPerDay: number,
  rng: () => number
): number[] | null {
  const m = allEpochDays.length;
  const effGap = Math.max(1, Math.floor(minGapDays));
  const otherFormIds = Array.from(assignedByForm.keys()).filter((id) => id !== formId);

  for (let attempt = 0; attempt < 40; attempt++) {
    const availIndices: number[] = [];
    for (let i = 0; i < m; i++) {
      if (dayUsage[i] < maxFormsPerDay) availIndices.push(i);
    }
    const direct = pickBalancedDatesWithMonthlyCap(
      availIndices,
      allEpochDays,
      allMonthKeys,
      targetCount,
      effGap,
      maxPerMonth,
      rng
    );
    if (direct) return direct;

    let moved = false;
    const shuffledOthers = [...otherFormIds].sort(() => rng() - 0.5);
    for (const oId of shuffledOthers) {
      const oDates = assignedByForm.get(oId);
      if (!oDates || oDates.length === 0) continue;
      const oGap = Math.max(1, formMinGapMap.get(oId) ?? 1);
      const oMonthCap = formMaxPerMonthMap.get(oId) ?? 0;
      const oMonthCounts = new Map<string, number>();
      if (oMonthCap > 0) {
        for (const di of oDates) {
          const ym = allMonthKeys[di];
          oMonthCounts.set(ym, (oMonthCounts.get(ym) || 0) + 1);
        }
      }

      for (let pos = 0; pos < oDates.length; pos++) {
        const curIdx = oDates[pos];
        if (dayUsage[curIdx] < maxFormsPerDay) continue;

        const prevDay = pos > 0 ? allEpochDays[oDates[pos - 1]] : -Infinity;
        const nextDay = pos < oDates.length - 1 ? allEpochDays[oDates[pos + 1]] : Infinity;
        const prevLimit = prevDay + oGap;
        const nextLimit = nextDay - oGap;
        const curYm = allMonthKeys[curIdx];

        for (let candIdx = 0; candIdx < m; candIdx++) {
          if (candIdx === curIdx || dayUsage[candIdx] >= maxFormsPerDay) continue;
          const candDay = allEpochDays[candIdx];
          if (candDay < prevLimit || candDay > nextLimit) continue;
          const candYm = allMonthKeys[candIdx];
          if (oMonthCap > 0 && candYm !== curYm && (oMonthCounts.get(candYm) || 0) >= oMonthCap) {
            continue;
          }

          dayUsage[curIdx]--;
          dayUsage[candIdx]++;
          oDates[pos] = candIdx;
          moved = true;
          break;
        }
        if (moved) break;
      }
      if (moved) break;
    }
    if (!moved) break;
  }

  return null;
}

function computeFormGapStats(epochDays: number[]): {
  min: number | null;
  max: number | null;
  avg: number | null;
} {
  if (epochDays.length < 2) return { min: null, max: null, avg: null };
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  for (let i = 1; i < epochDays.length; i++) {
    const gap = epochDays[i] - epochDays[i - 1];
    if (gap < min) min = gap;
    if (gap > max) max = gap;
    sum += gap;
  }
  return {
    min,
    max,
    avg: Math.round((sum / (epochDays.length - 1)) * 10) / 10,
  };
}

/**
 * Generates an optimal, balanced multi-form schedule honoring:
 *  - run_now mode: immediate sequential execution on today's date
 *  - scheduled mode:
 *      * Exact [scheduleStartDate, scheduleEndDate] range (UTC+7)
 *      * Excluded specific dates + excluded weekdays (zero tasks on excluded days)
 *      * Per-form targetCount & minGapDays (always >= 1 day apart so no form repeats same day)
 *      * Global maxFormsPerDay distinct forms cap per day
 *      * Evenly spread maximum-gap allocation across the entire valid date pool
 *      * Strict feasibility verification — never silently alters user settings
 */
export function generateInterleavedSchedule(
  campaign: BatchCampaignConfig,
  formMetaMap: Map<string, BatchFormMetadata>
): BatchScheduleResult {
  const warnings: string[] = [];
  const errors: string[] = [];
  const suggestions: string[] = [];

  const windowStartMin = parseHmToMinutes(campaign.windowStart || '08:00', 8 * 60);
  const windowEndMin = Math.max(
    windowStartMin + 10,
    parseHmToMinutes(campaign.windowEnd || '17:30', 17 * 60 + 30)
  );
  const cooldownMs = Math.max(5, Number(campaign.cooldownSeconds || 30)) * 1000;
  const maxFormsPerDay = Math.max(1, Math.floor(Number(campaign.maxFormsPerDay || 3)));

  const orderedPlans = [...campaign.formPlans]
    .filter((p) => campaign.selectedFormIds.includes(p.formId) && p.targetCount > 0)
    .sort((a, b) => a.order - b.order);

  const totalRequested = orderedPlans.reduce(
    (sum, p) => sum + Math.max(0, Math.floor(p.targetCount)),
    0
  );

  const fallbackStartDate =
    campaign.scheduleStartDate ||
    (campaign.startTimeLocal ? campaign.startTimeLocal.slice(0, 10) : getDefaultVnTodayDateLocal());
  const fallbackEndDate = campaign.scheduleEndDate || addDaysToDateLocal(fallbackStartDate, 30);

  if (totalRequested === 0) {
    return {
      items: [],
      feasible: false,
      totalPlanned: 0,
      totalRequested: 0,
      estimatedDays: 0,
      estimatedEndLocal: fallbackStartDate,
      totalDaysInRange: 0,
      validDaysCount: 0,
      excludedDaysCount: 0,
      maxFormsPerDay,
      validDates: [],
      excludedDatesInRange: [],
      formDiagnostics: [],
      dailySummaries: [],
      errors: ['Chưa có lượt gửi nào được cấu hình (tổng số lượt = 0).'],
      warnings: [],
      suggestions: ['Tăng số lần gửi cho ít nhất 1 biểu mẫu.'],
    };
  }

  // MODE A: run_now (immediate sequential execution, matches Apps Script)
  if (campaign.mode === 'run_now') {
    const startMs = Math.max(Date.now() + 5000, parseVnLocalDateTimeToDate(campaign.startTimeLocal).getTime());
    const trackers = orderedPlans.map((p, idx) => ({
      formId: p.formId,
      formTitle: formMetaMap.get(p.formId)?.title || p.formId,
      order: idx,
      targetCount: Math.max(0, Math.floor(p.targetCount)),
      minGapDays: Math.max(0, Math.floor(p.minGapDays)),
      sentCount: 0,
    }));

    const items: BatchScheduleResult['items'] = [];
    let cursorMs = startMs;
    const prevDateByForm = new Map<string, string>();
    const formDatesMap = new Map<string, number[]>();

    while (items.length < totalRequested) {
      let progressed = false;
      for (const t of trackers) {
        if (t.sentCount >= t.targetCount) continue;
        progressed = true;
        t.sentCount++;
        const plannedDate = new Date(cursorMs);
        const parts = toVnLocalParts(plannedDate);
        const prevDate = prevDateByForm.get(t.formId);
        const gapFromPrevDays = prevDate
          ? dateLocalToEpochDay(parts.dateLocal) - dateLocalToEpochDay(prevDate)
          : null;
        prevDateByForm.set(t.formId, parts.dateLocal);
        const fDays = formDatesMap.get(t.formId) || [];
        fDays.push(dateLocalToEpochDay(parts.dateLocal));
        formDatesMap.set(t.formId, fDays);

        items.push({
          submissionKey: `${campaign.campaignId}__${t.formId}__${t.sentCount}`,
          campaignId: campaign.campaignId,
          globalIndex: items.length,
          formId: t.formId,
          formTitle: t.formTitle,
          formSubmissionIndex: t.sentCount,
          plannedIso: parts.iso,
          plannedDateLocal: parts.dateLocal,
          plannedTimeLocal: parts.timeLocal,
          gapFromPrevDays,
          status: 'pending',
          retryCount: 0,
        });
        cursorMs += cooldownMs;
      }
      if (!progressed) break;
    }

    const firstDate = items[0]?.plannedDateLocal || getDefaultVnTodayDateLocal();
    const lastDate = items[items.length - 1]?.plannedDateLocal || firstDate;
    const estimatedDays = Math.max(
      1,
      dateLocalToEpochDay(lastDate) - dateLocalToEpochDay(firstDate) + 1
    );

    const formDiagnostics: BatchScheduleFormDiagnostic[] = trackers.map((t) => {
      const fDays = formDatesMap.get(t.formId) || [];
      const stats = computeFormGapStats(fDays);
      return {
        formId: t.formId,
        formTitle: t.formTitle,
        requestedCount: t.targetCount,
        minGapDays: 0,
        maxPossibleCount: t.targetCount,
        feasible: true,
        actualMinGapDays: stats.min,
        actualMaxGapDays: stats.max,
        actualAvgGapDays: stats.avg,
        scheduledDates: fDays.map((ed) => {
          const dt = new Date(ed * DAY_MS + VN_OFFSET_MS);
          return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
        }),
      };
    });

    const dailyMap = new Map<string, BatchScheduleDaySummary>();
    for (const item of items) {
      const existing = dailyMap.get(item.plannedDateLocal) || {
        dateLocal: item.plannedDateLocal,
        isExcluded: false,
        formIds: [],
        formTitles: [],
        count: 0,
      };
      if (!existing.formIds.includes(item.formId)) {
        existing.formIds.push(item.formId);
        existing.formTitles.push(item.formTitle);
      }
      existing.count++;
      dailyMap.set(item.plannedDateLocal, existing);
    }

    if (totalRequested > 200) {
      warnings.push(
        `Tổng số lượt gửi (${totalRequested}) khá lớn; Google Apps Script sẽ tự động chia nhỏ thành nhiều đợt theo Time Trigger để tuân thủ giới hạn 6 phút/lần chạy.`
      );
    }

    return {
      items,
      feasible: true,
      totalPlanned: items.length,
      totalRequested,
      estimatedDays,
      estimatedEndLocal: `${lastDate} ${items[items.length - 1]?.plannedTimeLocal || '00:00'}`,
      totalDaysInRange: estimatedDays,
      validDaysCount: estimatedDays,
      excludedDaysCount: 0,
      maxFormsPerDay: trackers.length,
      validDates: Array.from(dailyMap.keys()).sort(),
      excludedDatesInRange: [],
      formDiagnostics,
      dailySummaries: Array.from(dailyMap.values()).sort((a, b) =>
        a.dateLocal.localeCompare(b.dateLocal)
      ),
      errors: [],
      warnings,
      suggestions: [],
    };
  }

  // MODE B: scheduled (Optimal Globally-Balanced Constraint Solver)
  const startDateStr = fallbackStartDate;
  const endDateStr = fallbackEndDate;
  const startEpochDay = dateLocalToEpochDay(startDateStr);
  const endEpochDay = dateLocalToEpochDay(endDateStr);

  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(startDateStr) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(endDateStr) ||
    isNaN(startEpochDay) ||
    isNaN(endEpochDay)
  ) {
    return {
      items: [],
      feasible: false,
      totalPlanned: 0,
      totalRequested,
      estimatedDays: 0,
      estimatedEndLocal: startDateStr,
      totalDaysInRange: 0,
      validDaysCount: 0,
      excludedDaysCount: 0,
      maxFormsPerDay,
      validDates: [],
      excludedDatesInRange: [],
      formDiagnostics: [],
      dailySummaries: [],
      errors: ['Khoảng thời gian thực hiện không hợp lệ. Vui lòng chọn lại ngày bắt đầu và ngày kết thúc.'],
      warnings: [],
      suggestions: [],
    };
  }

  if (endEpochDay < startEpochDay) {
    return {
      items: [],
      feasible: false,
      totalPlanned: 0,
      totalRequested,
      estimatedDays: 0,
      estimatedEndLocal: startDateStr,
      totalDaysInRange: 0,
      validDaysCount: 0,
      excludedDaysCount: 0,
      maxFormsPerDay,
      validDates: [],
      excludedDatesInRange: [],
      formDiagnostics: [],
      dailySummaries: [],
      errors: ['Ngày kết thúc phải lớn hơn hoặc bằng ngày bắt đầu.'],
      warnings: [],
      suggestions: ['Điều chỉnh lại Ngày kết thúc ≥ Ngày bắt đầu.'],
    };
  }

  const totalDaysInRange = endEpochDay - startEpochDay + 1;
  if (totalDaysInRange > 1096) {
    return {
      items: [],
      feasible: false,
      totalPlanned: 0,
      totalRequested,
      estimatedDays: totalDaysInRange,
      estimatedEndLocal: endDateStr,
      totalDaysInRange,
      validDaysCount: 0,
      excludedDaysCount: 0,
      maxFormsPerDay,
      validDates: [],
      excludedDatesInRange: [],
      formDiagnostics: [],
      dailySummaries: [],
      errors: ['Khoảng thời gian tối đa được hỗ trợ cho một chiến dịch là 3 năm (1.096 ngày).'],
      warnings: [],
      suggestions: ['Thu hẹp khoảng thời gian thực hiện xuống dưới 3 năm.'],
    };
  }

  const excludedDateSet = new Set<string>(campaign.excludedDates || []);
  const excludedWeekdaySet = new Set<number>(campaign.excludedWeekdays || []);

  const validDates: string[] = [];
  const validEpochDays: number[] = [];
  const excludedDatesInRange: string[] = [];
  const daySummaryMap = new Map<string, BatchScheduleDaySummary>();

  for (let offset = 0; offset < totalDaysInRange; offset++) {
    const curDateLocal = addDaysToDateLocal(startDateStr, offset);
    const weekday = getWeekdayVn(curDateLocal);
    const isWeekdayExcluded = excludedWeekdaySet.has(weekday);
    const isDateExcluded = excludedDateSet.has(curDateLocal);
    if (isWeekdayExcluded || isDateExcluded) {
      excludedDatesInRange.push(curDateLocal);
      daySummaryMap.set(curDateLocal, {
        dateLocal: curDateLocal,
        isExcluded: true,
        exclusionReason: isDateExcluded ? 'date' : 'weekday',
        formIds: [],
        formTitles: [],
        count: 0,
      });
    } else {
      validDates.push(curDateLocal);
      validEpochDays.push(dateLocalToEpochDay(curDateLocal));
      daySummaryMap.set(curDateLocal, {
        dateLocal: curDateLocal,
        isExcluded: false,
        formIds: [],
        formTitles: [],
        count: 0,
      });
    }
  }

  const validDaysCount = validDates.length;
  const excludedDaysCount = excludedDatesInRange.length;

  const validMonthKeys = validDates.map((d) => d.slice(0, 7));
  const formDiagnostics: BatchScheduleFormDiagnostic[] = [];
  const formMetaPlans = orderedPlans.map((p) => {
    const formTitle = formMetaMap.get(p.formId)?.title || p.formId;
    const requestedCount = Math.max(0, Math.floor(p.targetCount));
    const minGapDays = Math.max(0, Math.floor(p.minGapDays));
    const maxPerMonth = Math.max(0, Math.floor(Number(p.maxPerMonth ?? 0)));
    const maxPossibleCount = computeMaxPossibleForDatesWithMonthlyCap(
      validEpochDays,
      validMonthKeys,
      minGapDays,
      maxPerMonth
    );
    return {
      formId: p.formId,
      formTitle,
      order: p.order,
      requestedCount,
      minGapDays,
      maxPerMonth,
      maxPossibleCount,
    };
  });

  if (validDaysCount === 0) {
    return {
      items: [],
      feasible: false,
      totalPlanned: 0,
      totalRequested,
      estimatedDays: 0,
      estimatedEndLocal: endDateStr,
      totalDaysInRange,
      validDaysCount: 0,
      excludedDaysCount,
      maxFormsPerDay,
      validDates: [],
      excludedDatesInRange,
      formDiagnostics: formMetaPlans.map((f) => ({
        formId: f.formId,
        formTitle: f.formTitle,
        requestedCount: f.requestedCount,
        minGapDays: f.minGapDays,
        maxPerMonth: f.maxPerMonth,
        maxPossibleCount: 0,
        feasible: false,
        reason: 'Toàn bộ ngày trong khoảng đã chọn đều bị loại trừ.',
        actualMinGapDays: null,
        actualMaxGapDays: null,
        actualAvgGapDays: null,
        scheduledDates: [],
      })),
      dailySummaries: Array.from(daySummaryMap.values()),
      errors: ['Không còn ngày hợp lệ nào để lập lịch vì toàn bộ ngày đã bị loại trừ.'],
      warnings: [],
      suggestions: ['Bỏ bớt ngày loại trừ / ngày nghỉ trong tuần hoặc mở rộng khoảng thời gian.'],
    };
  }

  const distinctMonthsCount = new Set(validMonthKeys).size;
  let hasSingleFormError = false;
  for (const fp of formMetaPlans) {
    if (fp.requestedCount > fp.maxPossibleCount) {
      hasSingleFormError = true;
      const monthNote =
        fp.maxPerMonth > 0
          ? `, giới hạn tối đa ${fp.maxPerMonth} lần/tháng (${distinctMonthsCount} tháng)`
          : '';
      const reason = `Với ${validDaysCount} ngày hợp lệ${monthNote} và khoảng cách tối thiểu ${Math.max(1, fp.minGapDays)} ngày/lần, biểu mẫu "${fp.formTitle}" chỉ thực hiện được tối đa ${fp.maxPossibleCount} lượt (đang yêu cầu ${fp.requestedCount} lượt).`;
      errors.push(reason);
      formDiagnostics.push({
        formId: fp.formId,
        formTitle: fp.formTitle,
        requestedCount: fp.requestedCount,
        minGapDays: fp.minGapDays,
        maxPerMonth: fp.maxPerMonth,
        maxPossibleCount: fp.maxPossibleCount,
        feasible: false,
        reason,
        actualMinGapDays: null,
        actualMaxGapDays: null,
        actualAvgGapDays: null,
        scheduledDates: [],
      });
    }
  }

  const totalDailyCapacity = validDaysCount * maxFormsPerDay;
  if (totalRequested > totalDailyCapacity) {
    errors.push(
      `Tổng số lượt cần gửi (${totalRequested}) vượt quá sức chứa tối đa của khoảng thời gian (${validDaysCount} ngày hợp lệ × ${maxFormsPerDay} Form/ngày = ${totalDailyCapacity} lượt).`
    );
    suggestions.push(
      `Tăng giới hạn "Số Form tối đa / ngày" (ít nhất ${Math.ceil(totalRequested / validDaysCount)}), giảm tổng số lượt, hoặc kéo dài khoảng thời gian.`
    );
  }

  if (hasSingleFormError) {
    suggestions.push(
      'Giảm số lần gửi, tăng giới hạn số lần/tháng, hoặc giảm khoảng cách ngày tối thiểu của các biểu mẫu báo lỗi.'
    );
    suggestions.push('Mở rộng Ngày kết thúc hoặc bỏ bớt các ngày loại trừ.');
  }

  if (errors.length > 0) {
    for (const fp of formMetaPlans) {
      if (!formDiagnostics.some((d) => d.formId === fp.formId)) {
        formDiagnostics.push({
          formId: fp.formId,
          formTitle: fp.formTitle,
          requestedCount: fp.requestedCount,
          minGapDays: fp.minGapDays,
          maxPerMonth: fp.maxPerMonth,
          maxPossibleCount: fp.maxPossibleCount,
          feasible: true,
          actualMinGapDays: null,
          actualMaxGapDays: null,
          actualAvgGapDays: null,
          scheduledDates: [],
        });
      }
    }
    return {
      items: [],
      feasible: false,
      totalPlanned: 0,
      totalRequested,
      estimatedDays: 0,
      estimatedEndLocal: endDateStr,
      totalDaysInRange,
      validDaysCount,
      excludedDaysCount,
      maxFormsPerDay,
      validDates,
      excludedDatesInRange,
      formDiagnostics,
      dailySummaries: Array.from(daySummaryMap.values()),
      errors,
      warnings,
      suggestions: Array.from(new Set(suggestions)),
    };
  }

  // Multi-attempt globally balanced allocation with repair & strict invariant verification
  const seed = Number(campaign.scheduleSeed || 1);
  const formMinGapMap = new Map<string, number>();
  const formMaxPerMonthMap = new Map<string, number>();
  for (const fp of formMetaPlans) {
    formMinGapMap.set(fp.formId, Math.max(1, fp.minGapDays));
    formMaxPerMonthMap.set(fp.formId, fp.maxPerMonth);
  }

  const buildOrdering = (attempt: number) => {
    const arr = [...formMetaPlans];
    if (attempt === 0) {
      return arr.sort((a, b) => {
        const slackA = a.maxPossibleCount - a.requestedCount;
        const slackB = b.maxPossibleCount - b.requestedCount;
        if (slackA !== slackB) return slackA - slackB;
        return b.requestedCount * Math.max(1, b.minGapDays) - a.requestedCount * Math.max(1, a.minGapDays);
      });
    }
    if (attempt === 1) {
      return arr.sort((a, b) => b.requestedCount - a.requestedCount || b.minGapDays - a.minGapDays);
    }
    if (attempt === 2) {
      return arr.sort((a, b) => b.minGapDays - a.minGapDays || b.requestedCount - a.requestedCount);
    }
    const localRng = createSeededRng(hashStringToSeed(`${campaign.campaignId}::order::${seed}::${attempt}`));
    return arr.sort(() => localRng() - 0.5);
  };

  let bestAllocation: Map<string, number[]> | null = null;
  let failingFormId: string | null = null;
  let failingFormTitle = '';
  let failingFormMaxWithCap = 0;

  for (let attempt = 0; attempt < 10; attempt++) {
    const rng = createSeededRng(hashStringToSeed(`${campaign.campaignId}::alloc::${seed}::${attempt}`));
    const ordering = buildOrdering(attempt);
    const dayUsage = new Int32Array(validDates.length);
    const assigned = new Map<string, number[]>();
    let ok = true;

    for (const fp of ordering) {
      const availIndices: number[] = [];
      for (let i = 0; i < validDates.length; i++) {
        if (dayUsage[i] < maxFormsPerDay) availIndices.push(i);
      }

      let picked = pickBalancedDatesWithMonthlyCap(
        availIndices,
        validEpochDays,
        validMonthKeys,
        fp.requestedCount,
        fp.minGapDays,
        fp.maxPerMonth,
        rng
      );

      if (!picked) {
        picked = tryRepairCapacityForForm(
          fp.formId,
          fp.minGapDays,
          fp.maxPerMonth,
          fp.requestedCount,
          assigned,
          formMinGapMap,
          formMaxPerMonthMap,
          dayUsage,
          validEpochDays,
          validMonthKeys,
          maxFormsPerDay,
          rng
        );
      }

      if (!picked) {
        ok = false;
        failingFormId = fp.formId;
        failingFormTitle = fp.formTitle;
        const availDays = availIndices.map((i) => validEpochDays[i]);
        const availMonths = availIndices.map((i) => validMonthKeys[i]);
        failingFormMaxWithCap = computeMaxPossibleForDatesWithMonthlyCap(
          availDays,
          availMonths,
          fp.minGapDays,
          fp.maxPerMonth
        );
        break;
      }

      assigned.set(fp.formId, picked);
      for (const idx of picked) {
        dayUsage[idx]++;
      }
    }

    if (ok) {
      let validAll = true;
      const checkDayForms = new Map<number, Set<string>>();
      for (const fp of formMetaPlans) {
        const idxs = assigned.get(fp.formId);
        if (!idxs || idxs.length !== fp.requestedCount) {
          validAll = false;
          break;
        }
        const sorted = [...idxs].sort((a, b) => a - b);
        const effGap = Math.max(1, fp.minGapDays);
        const mCounts = new Map<string, number>();
        for (let k = 0; k < sorted.length; k++) {
          const dayIdx = sorted[k];
          if (dayIdx < 0 || dayIdx >= validDates.length) {
            validAll = false;
            break;
          }
          if (k > 0 && validEpochDays[dayIdx] - validEpochDays[sorted[k - 1]] < effGap) {
            validAll = false;
            break;
          }
          if (fp.maxPerMonth > 0) {
            const ym = validMonthKeys[dayIdx];
            const nextC = (mCounts.get(ym) || 0) + 1;
            if (nextC > fp.maxPerMonth) {
              validAll = false;
              break;
            }
            mCounts.set(ym, nextC);
          }
          const s = checkDayForms.get(dayIdx) || new Set<string>();
          if (s.has(fp.formId)) {
            validAll = false;
            break;
          }
          s.add(fp.formId);
          if (s.size > maxFormsPerDay) {
            validAll = false;
            break;
          }
          checkDayForms.set(dayIdx, s);
        }
        if (!validAll) break;
        assigned.set(fp.formId, sorted);
      }
      if (validAll) {
        bestAllocation = assigned;
        break;
      }
    }
  }

  if (!bestAllocation) {
    const failedPlan = formMetaPlans.find((f) => f.formId === failingFormId) || formMetaPlans[0];
    errors.push(
      `Không thể phân bổ đồng thời tất cả các biểu mẫu với giới hạn tối đa ${maxFormsPerDay} Form/ngày. Biểu mẫu "${failingFormTitle || failedPlan.formTitle}" cần ${failedPlan.requestedCount} lượt nhưng các ngày còn trống chỉ đáp ứng được ${failingFormMaxWithCap} lượt.`
    );
    suggestions.push(`Tăng "Số Form tối đa / ngày" từ ${maxFormsPerDay} lên ${maxFormsPerDay + 1}.`);
    suggestions.push('Mở rộng Ngày kết thúc hoặc giảm bớt ngày loại trừ.');
    suggestions.push('Giảm số lượt gửi, tăng giới hạn số lần/tháng, hoặc giảm khoảng cách tối thiểu của một số biểu mẫu.');

    return {
      items: [],
      feasible: false,
      totalPlanned: 0,
      totalRequested,
      estimatedDays: 0,
      estimatedEndLocal: endDateStr,
      totalDaysInRange,
      validDaysCount,
      excludedDaysCount,
      maxFormsPerDay,
      validDates,
      excludedDatesInRange,
      formDiagnostics: formMetaPlans.map((fp) => ({
        formId: fp.formId,
        formTitle: fp.formTitle,
        requestedCount: fp.requestedCount,
        minGapDays: fp.minGapDays,
        maxPerMonth: fp.maxPerMonth,
        maxPossibleCount: fp.maxPossibleCount,
        feasible: fp.formId !== failingFormId,
        reason:
          fp.formId === failingFormId
            ? `Bị trùng/hết chỗ bởi giới hạn ${maxFormsPerDay} Form/ngày (chỉ còn đáp ứng được ${failingFormMaxWithCap}/${fp.requestedCount} lượt).`
            : undefined,
        actualMinGapDays: null,
        actualMaxGapDays: null,
        actualAvgGapDays: null,
        scheduledDates: [],
      })),
      dailySummaries: Array.from(daySummaryMap.values()),
      errors,
      warnings,
      suggestions: Array.from(new Set(suggestions)),
    };
  }

  const rawEntriesByDate = new Map<
    string,
    Array<{
      formId: string;
      formTitle: string;
      order: number;
      formSubmissionIndex: number;
      gapFromPrevDays: number | null;
    }>
  >();

  for (const fp of formMetaPlans) {
    const idxs = bestAllocation.get(fp.formId) || [];
    const epochDays = idxs.map((i) => validEpochDays[i]);
    const stats = computeFormGapStats(epochDays);
    const scheduledDates = idxs.map((i) => validDates[i]);
    const mStats = computeFormMonthStats(scheduledDates);

    formDiagnostics.push({
      formId: fp.formId,
      formTitle: fp.formTitle,
      requestedCount: fp.requestedCount,
      minGapDays: fp.minGapDays,
      maxPerMonth: fp.maxPerMonth,
      actualMinPerMonth: mStats.min,
      actualMaxPerMonth: mStats.max,
      monthCounts: mStats.counts,
      maxPossibleCount: fp.maxPossibleCount,
      feasible: true,
      actualMinGapDays: stats.min,
      actualMaxGapDays: stats.max,
      actualAvgGapDays: stats.avg,
      scheduledDates,
    });

    for (let k = 0; k < idxs.length; k++) {
      const dateLocal = validDates[idxs[k]];
      const gapFromPrevDays = k > 0 ? epochDays[k] - epochDays[k - 1] : null;
      const list = rawEntriesByDate.get(dateLocal) || [];
      list.push({
        formId: fp.formId,
        formTitle: fp.formTitle,
        order: fp.order,
        formSubmissionIndex: k + 1,
        gapFromPrevDays,
      });
      rawEntriesByDate.set(dateLocal, list);
    }
  }

  const items: BatchScheduleResult['items'] = [];
  const sortedDates = Array.from(rawEntriesByDate.keys()).sort();
  const windowMinutes = Math.max(10, windowEndMin - windowStartMin);
  const cooldownMin = Math.max(1, Math.ceil(cooldownMs / 60000));

  for (const dateLocal of sortedDates) {
    const entries = (rawEntriesByDate.get(dateLocal) || []).sort((a, b) => a.order - b.order);
    const n = entries.length;
    const stepMin = n <= 1 ? 0 : Math.max(cooldownMin, Math.floor(windowMinutes / n));
    const daySummary = daySummaryMap.get(dateLocal)!;

    for (let j = 0; j < n; j++) {
      const entry = entries[j];
      const offsetMin =
        n <= 1 ? Math.floor(windowMinutes * 0.2) : Math.min(windowMinutes, j * stepMin);
      const timeDate = makeVnDate(dateLocal, windowStartMin + offsetMin);
      const parts = toVnLocalParts(timeDate);

      daySummary.formIds.push(entry.formId);
      daySummary.formTitles.push(entry.formTitle);
      daySummary.count++;

      items.push({
        submissionKey: `${campaign.campaignId}__${entry.formId}__${entry.formSubmissionIndex}`,
        campaignId: campaign.campaignId,
        globalIndex: items.length,
        formId: entry.formId,
        formTitle: entry.formTitle,
        formSubmissionIndex: entry.formSubmissionIndex,
        plannedIso: parts.iso,
        plannedDateLocal: parts.dateLocal,
        plannedTimeLocal: parts.timeLocal,
        gapFromPrevDays: entry.gapFromPrevDays,
        status: 'pending',
        retryCount: 0,
      });
    }
  }

  const firstDateLocal = items[0]?.plannedDateLocal || startDateStr;
  const lastDateLocal = items[items.length - 1]?.plannedDateLocal || endDateStr;
  const estimatedDays = Math.max(
    1,
    dateLocalToEpochDay(lastDateLocal) - dateLocalToEpochDay(firstDateLocal) + 1
  );

  if (totalRequested > 200) {
    warnings.push(
      `Tổng số lượt gửi (${totalRequested}) khá lớn; Google Apps Script sẽ tự động chia nhỏ thành nhiều đợt theo Time Trigger để tuân thủ giới hạn 6 phút/lần chạy.`
    );
  }

  return {
    items,
    feasible: true,
    totalPlanned: items.length,
    totalRequested,
    estimatedDays,
    estimatedEndLocal: `${lastDateLocal} ${items[items.length - 1]?.plannedTimeLocal || '08:00'}`,
    totalDaysInRange,
    validDaysCount,
    excludedDaysCount,
    maxFormsPerDay,
    validDates,
    excludedDatesInRange,
    formDiagnostics,
    dailySummaries: Array.from(daySummaryMap.values()).sort((a, b) =>
      a.dateLocal.localeCompare(b.dateLocal)
    ),
    errors: [],
    warnings,
    suggestions: [],
  };
}

/**
 * Helper to scale points into integers (x100) so DP subset-sum avoids floating-point bugs.
 */
function toPointUnits(pts: number): number {
  return Math.round(Number(pts || 0) * 100);
}

function fromPointUnits(units: number): number {
  return Math.round(units) / 100;
}

/**
 * Computes all achievable auto-graded Quiz totals using exact subset-sum DP.
 */
export function computeQuizAchievableTotals(questions: BatchQuestionItem[]): {
  achievableUnits: number[];
  autoGradableQuestions: BatchQuestionItem[];
  manualQuestions: BatchQuestionItem[];
  autoGradableMaxScore: number;
  manualGradedPoints: number;
} {
  const graded = questions.filter((q) => q.isGraded && q.maxPoints > 0);
  const autoGradableQuestions: BatchQuestionItem[] = [];
  const manualQuestions: BatchQuestionItem[] = [];

  for (const q of graded) {
    const supportsAutoQuizSolve =
      (q.type === 'MULTIPLE_CHOICE' || q.type === 'DROP_DOWN' || q.type === 'CHECKBOX') &&
      q.hasCorrectAnswersConfig &&
      q.correctAnswers.length > 0 &&
      q.options.length > 0 &&
      !q.isManualGraded;

    if (supportsAutoQuizSolve) {
      autoGradableQuestions.push(q);
    } else {
      manualQuestions.push(q);
    }
  }

  let reachable = new Set<number>([0]);
  for (const q of autoGradableQuestions) {
    const ptsUnits = toPointUnits(q.maxPoints);
    const hasWrongOption =
      q.type === 'CHECKBOX'
        ? q.options.some((o) => !q.correctAnswers.includes(o)) || q.correctAnswers.length > 1
        : q.options.some((o) => !q.correctAnswers.includes(o));

    const next = new Set<number>();
    for (const sum of reachable) {
      // Correct choice always possible when correctAnswers exist in options
      next.add(sum + ptsUnits);
      // 0 points achievable if we can pick at least one wrong option (or partial/empty for checkbox)
      if (hasWrongOption || !q.required) {
        next.add(sum);
      }
      if (next.size > 50000) break;
    }
    reachable = next;
  }

  const achievableUnits = Array.from(reachable).sort((a, b) => a - b);
  const autoGradableMaxScore = fromPointUnits(
    autoGradableQuestions.reduce((s, q) => s + toPointUnits(q.maxPoints), 0)
  );
  const manualGradedPoints = fromPointUnits(
    manualQuestions.reduce((s, q) => s + toPointUnits(q.maxPoints), 0)
  );

  return {
    achievableUnits,
    autoGradableQuestions,
    manualQuestions,
    autoGradableMaxScore,
    manualGradedPoints,
  };
}

/**
 * Picks a deterministic wrong option set for Google Forms auto-graded questions.
 * For CHECKBOX (all-or-nothing in Google Forms), picks either a wrong option or a partial subset.
 */
function pickWrongOptions(q: BatchQuestionItem, rng: () => number): string[] {
  const wrongOptions = q.options.filter((o) => !q.correctAnswers.includes(o));
  if (q.type === 'CHECKBOX') {
    if (wrongOptions.length > 0 && (rng() < 0.65 || q.correctAnswers.length <= 1)) {
      const idx = Math.floor(rng() * wrongOptions.length);
      return [wrongOptions[idx]];
    }
    // Partial match (missing 1 correct option) is guaranteed 0 points under Google Forms all-or-nothing grading
    if (q.correctAnswers.length > 1) {
      return q.correctAnswers.slice(0, q.correctAnswers.length - 1);
    }
    return wrongOptions.length > 0 ? [wrongOptions[0]] : [];
  }
  if (wrongOptions.length > 0) {
    const idx = Math.floor(rng() * wrongOptions.length);
    return [wrongOptions[idx]];
  }
  return q.options.length > 0 ? [q.options[0]] : [];
}

/**
 * Selects exact Quiz answers hitting a target score range [minScore, maxScore].
 * Uses ONLY real Google Forms grading config & correct answers.
 */
export function solveQuizAnswersForScoreRange(
  form: BatchFormMetadata,
  minScore: number,
  maxScore: number,
  seedKey: string
): BatchQuizSolution {
  if (!form.isQuiz) {
    return {
      formId: form.formId,
      isQuiz: false,
      isReachable: true,
      targetMin: 0,
      targetMax: 0,
      achievableMin: 0,
      achievableMax: 0,
      autoGradableMaxScore: 0,
      manualGradedPoints: 0,
      projectedScore: null,
      hasManualGradedItems: false,
      decisions: [],
    };
  }

  const {
    achievableUnits,
    autoGradableQuestions,
    manualQuestions,
    autoGradableMaxScore,
    manualGradedPoints,
  } = computeQuizAchievableTotals(form.questions);

  const achievableMin = fromPointUnits(achievableUnits[0] ?? 0);
  const achievableMax = fromPointUnits(achievableUnits[achievableUnits.length - 1] ?? 0);
  const minNum = Number(minScore);
  const maxNum = Number(maxScore);
  if (isNaN(minNum) || isNaN(maxNum) || minNum > maxNum) {
    return {
      formId: form.formId,
      isQuiz: true,
      isReachable: false,
      targetMin: minScore,
      targetMax: maxScore,
      achievableMin,
      achievableMax,
      autoGradableMaxScore,
      manualGradedPoints,
      projectedScore: null,
      hasManualGradedItems: manualQuestions.length > 0,
      errorMessage: `Khoảng điểm không hợp lệ: Điểm tối thiểu (${minScore}) phải nhỏ hơn hoặc bằng Điểm tối đa (${maxScore}).`,
      suggestedMin: achievableMin,
      suggestedMax: achievableMax,
      decisions: [],
    };
  }

  const minUnits = toPointUnits(minNum);
  const maxUnits = toPointUnits(maxNum);

  const candidates = achievableUnits.filter((u) => u >= minUnits && u <= maxUnits);
  if (candidates.length === 0) {
    // Suggest closest achievable range
    const closest = achievableUnits.reduce((best, curr) => {
      const targetMid = (minUnits + maxUnits) / 2;
      return Math.abs(curr - targetMid) < Math.abs(best - targetMid) ? curr : best;
    }, achievableUnits[0] ?? 0);

    return {
      formId: form.formId,
      isQuiz: true,
      isReachable: false,
      targetMin: minScore,
      targetMax: maxScore,
      achievableMin,
      achievableMax,
      autoGradableMaxScore,
      manualGradedPoints,
      projectedScore: null,
      hasManualGradedItems: manualQuestions.length > 0,
      errorMessage: `Không thể tạo tổ hợp đáp án đạt khoảng ${minScore}–${maxScore} điểm. Các mức điểm khả thi thực tế từ cấu hình câu hỏi tự động chấm nằm trong [${achievableMin}, ${achievableMax}].`,
      suggestedMin: fromPointUnits(closest),
      suggestedMax: Math.min(autoGradableMaxScore, fromPointUnits(closest)),
      decisions: [],
    };
  }

  const rng = createSeededRng(hashStringToSeed(seedKey));
  const chosenTargetUnits = candidates[Math.floor(rng() * candidates.length)];

  // Randomized backtracking DP table to reconstruct a valid subset matching chosenTargetUnits
  const n = autoGradableQuestions.length;
  const suffixSets: Array<Set<number>> = new Array(n + 1);
  suffixSets[n] = new Set([0]);

  for (let i = n - 1; i >= 0; i--) {
    const q = autoGradableQuestions[i];
    const pts = toPointUnits(q.maxPoints);
    const canMiss =
      (q.type === 'CHECKBOX'
        ? q.options.some((o) => !q.correctAnswers.includes(o)) || q.correctAnswers.length > 1
        : q.options.some((o) => !q.correctAnswers.includes(o))) || !q.required;

    const s = new Set<number>();
    for (const tail of suffixSets[i + 1]) {
      s.add(tail + pts);
      if (canMiss) s.add(tail);
    }
    suffixSets[i] = s;
  }

  let remaining = chosenTargetUnits;
  const decisions: BatchQuizQuestionDecision[] = [];
  let projectedUnits = 0;

  for (let i = 0; i < n; i++) {
    const q = autoGradableQuestions[i];
    const pts = toPointUnits(q.maxPoints);
    const canTake = suffixSets[i + 1].has(remaining - pts);
    const canSkip =
      ((q.type === 'CHECKBOX'
        ? q.options.some((o) => !q.correctAnswers.includes(o)) || q.correctAnswers.length > 1
        : q.options.some((o) => !q.correctAnswers.includes(o))) ||
        !q.required) &&
      suffixSets[i + 1].has(remaining);

    let takeCorrect = false;
    if (canTake && canSkip) {
      takeCorrect = rng() < 0.5;
    } else if (canTake) {
      takeCorrect = true;
    }

    if (takeCorrect) {
      const selected =
        q.type === 'CHECKBOX'
          ? [...q.correctAnswers]
          : [q.correctAnswers[0]];
      remaining -= pts;
      projectedUnits += pts;
      decisions.push({
        questionId: q.questionId,
        itemId: q.itemId,
        title: q.title,
        type: q.type,
        maxPoints: q.maxPoints,
        selectedOptions: selected,
        expectedPoints: q.maxPoints,
        isCorrectPlanned: true,
        isManualGraded: false,
        reason:
          q.type === 'CHECKBOX'
            ? 'Chọn đúng toàn bộ đáp án (chấm all-or-nothing)'
            : 'Chọn đáp án đúng theo cấu hình Quiz',
      });
    } else {
      const wrong = pickWrongOptions(q, rng);
      decisions.push({
        questionId: q.questionId,
        itemId: q.itemId,
        title: q.title,
        type: q.type,
        maxPoints: q.maxPoints,
        selectedOptions: wrong,
        expectedPoints: 0,
        isCorrectPlanned: false,
        isManualGraded: false,
        reason:
          q.type === 'CHECKBOX'
            ? 'Chọn phương án lệch/thiếu để đạt 0 điểm (all-or-nothing)'
            : 'Chọn phương án sai để điều chỉnh tổng điểm',
      });
    }
  }

  // Flag manual graded items honestly (never fabricate scores)
  for (const mq of manualQuestions) {
    decisions.push({
      questionId: mq.questionId,
      itemId: mq.itemId,
      title: mq.title,
      type: mq.type,
      maxPoints: mq.maxPoints,
      selectedOptions: [],
      expectedPoints: 0,
      isCorrectPlanned: false,
      isManualGraded: true,
      reason: 'Câu tự luận / thiếu đáp án chuẩn trong cấu hình — cần chấm thủ công',
    });
  }

  return {
    formId: form.formId,
    isQuiz: true,
    isReachable: true,
    targetMin: minScore,
    targetMax: maxScore,
    achievableMin,
    achievableMax,
    autoGradableMaxScore,
    manualGradedPoints,
    projectedScore: fromPointUnits(projectedUnits),
    hasManualGradedItems: manualQuestions.length > 0,
    decisions,
  };
}

/**
 * Full pre-flight DRY RUN simulator. Never sends any submission.
 */
/**
 * Detects whether a shared field represents "Thời gian đánh giá"
 * (normalized, diacritic-insensitive match).
 */
export function isEvaluationTimeField(field: BatchSharedField): boolean {
  const stripDiacritics = (s: string) =>
    String(s || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[đĐ]/g, 'd')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();

  const normalized = stripDiacritics(field.displayTitle || field.normalizedTitle);
  if (!normalized) return false;
  if (normalized.includes('thoi gian danh gia')) return true;
  return field.members.some((m) => stripDiacritics(m.originalTitle).includes('thoi gian danh gia'));
}

function formatDateVnDisplay(dateLocal: string): string {
  const m = String(dateLocal || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : dateLocal;
}

/**
 * Generates an optimal, balanced allocation of "Thời gian đánh giá" VALUES
 * to fill inside Google Form questions — completely decoupled from when responses
 * are actually submitted (Submission Timestamp).
 *
 * Strictly enforces:
 *  - [startDate, endDate] range (UTC+7)
 *  - Excluded specific dates + excluded weekdays
 *  - Per-form targetCount (auto-pulled from campaign.formPlans)
 *  - Per-form evalMinGapDays (independent per Form; always >= 1 day apart)
 *  - Global maxFormsPerDay distinct forms sharing same evaluation date
 *  - Random valid HH:mm inside [timeStart, timeEnd] for DATETIME / TIME questions
 *  - Preserves exact Google Forms question type (DATE -> YYYY-MM-DD, TIME -> HH:mm, DATETIME -> YYYY-MM-DD HH:mm)
 *  - Deterministic by seed so retries never regenerate allocated values
 */
export function generateEvaluationTimeAllocation(
  campaign: BatchCampaignConfig,
  evalField: BatchSharedField,
  formMetaMap: Map<string, BatchFormMetadata>
): BatchEvalTimeResult {
  const cfg = campaign.evalTimeAllocation;
  const fallbackStart =
    cfg?.startDate ||
    campaign.fieldValues[evalField.fieldKey]?.dateStart ||
    getDefaultVnTodayDateLocal();
  const fallbackEnd =
    cfg?.endDate ||
    campaign.fieldValues[evalField.fieldKey]?.dateEnd ||
    fallbackStart;
  const timeStart = cfg?.timeStart || campaign.fieldValues[evalField.fieldKey]?.timeStart || '07:00';
  const timeEnd = cfg?.timeEnd || campaign.fieldValues[evalField.fieldKey]?.timeEnd || '17:00';
  const maxFormsPerDay = Math.max(1, Math.floor(Number(cfg?.maxFormsPerDay || 3)));
  const excludedDates = cfg?.excludedDates || [];
  const excludedWeekdays = cfg?.excludedWeekdays || [];
  const seed = Number(cfg?.seed || 1);

  const memberByFormId = new Map<string, { questionId: string; type: BatchQuestionType }>();
  for (const m of evalField.members) {
    if (campaign.selectedFormIds.includes(m.formId) && !memberByFormId.has(m.formId)) {
      memberByFormId.set(m.formId, { questionId: m.questionId, type: m.type });
    }
  }

  const startMin = parseHmToMinutes(timeStart, 7 * 60);
  const endMin = parseHmToMinutes(timeEnd, 17 * 60);
  const isTimeOnlyField = evalField.representativeType === 'TIME';
  const hasTimeComponent =
    evalField.representativeType === 'TIME' || evalField.representativeType === 'DATETIME';

  // Handle TIME-only field separately without forcing date spacing errors
  if (isTimeOnlyField) {
    const activePlans = campaign.formPlans
      .filter((p) => campaign.selectedFormIds.includes(p.formId) && memberByFormId.has(p.formId) && p.targetCount > 0)
      .sort((a, b) => a.order - b.order);
    const totalReq = activePlans.reduce((s, p) => s + p.targetCount, 0);
    if (endMin < startMin) {
      return {
        feasible: false,
        totalRequested: totalReq,
        totalAllocated: 0,
        totalDaysInRange: 0,
        validDaysCount: 0,
        excludedDaysCount: 0,
        maxFormsPerDay,
        validDates: [],
        excludedDatesInRange: [],
        entries: [],
        lookupByFormAndIndex: {},
        formDiagnostics: [],
        dailySummaries: [],
        errors: ['Giờ kết thúc phải lớn hơn hoặc bằng giờ bắt đầu.'],
        warnings: [],
        suggestions: ['Điều chỉnh lại khung giờ đánh giá hợp lệ.'],
      };
    }

    const entries: BatchEvalTimeEntry[] = [];
    const lookup: Record<string, BatchEvalTimeEntry> = {};
    for (const p of activePlans) {
      const mInfo = memberByFormId.get(p.formId)!;
      const meta = formMetaMap.get(p.formId);
      const count = Math.max(0, Math.floor(p.targetCount));
      const span = Math.max(0, endMin - startMin);
      for (let k = 0; k < count; k++) {
        const rng = createSeededRng(
          hashStringToSeed(`${campaign.campaignId}__eval_time__${p.formId}__${k + 1}__${seed}`)
        );
        const target =
          count === 1 ? startMin + Math.floor(rng() * (span + 1)) : startMin + Math.round((k * span) / (count - 1));
        const hm = minutesToHm(target);
        const entry: BatchEvalTimeEntry = {
          formId: p.formId,
          formTitle: meta?.title || p.formId,
          questionId: mInfo.questionId,
          formSubmissionIndex: k + 1,
          dateLocal: '',
          timeLocal: hm,
          formattedValue: hm,
          questionType: mInfo.type,
          gapFromPrevDays: null,
        };
        entries.push(entry);
        lookup[`${p.formId}::${k + 1}`] = entry;
      }
    }

    return {
      feasible: true,
      totalRequested: totalReq,
      totalAllocated: entries.length,
      totalDaysInRange: 0,
      validDaysCount: 0,
      excludedDaysCount: 0,
      maxFormsPerDay,
      validDates: [],
      excludedDatesInRange: [],
      entries,
      lookupByFormAndIndex: lookup,
      formDiagnostics: activePlans.map((p) => ({
        formId: p.formId,
        formTitle: formMetaMap.get(p.formId)?.title || p.formId,
        requestedCount: p.targetCount,
        minGapDays: 0,
        maxPossibleCount: p.targetCount,
        feasible: true,
        actualMinGapDays: null,
        actualMaxGapDays: null,
        actualAvgGapDays: null,
        scheduledDates: [],
      })),
      dailySummaries: [],
      errors: [],
      warnings: [],
      suggestions: [],
    };
  }

  // Only allocate for forms that actually contain this "Thời gian đánh giá" field
  const relevantFormIds = campaign.selectedFormIds.filter((fid) => memberByFormId.has(fid));
  const virtualCampaign: BatchCampaignConfig = {
    ...campaign,
    mode: 'scheduled',
    scheduleStartDate: fallbackStart,
    scheduleEndDate: fallbackEnd,
    windowStart: timeStart,
    windowEnd: timeEnd,
    maxFormsPerDay,
    excludedDates,
    excludedWeekdays,
    scheduleSeed: seed,
    selectedFormIds: relevantFormIds,
    formPlans: campaign.formPlans
      .filter((p) => relevantFormIds.includes(p.formId))
      .map((p) => ({
        ...p,
        minGapDays: Math.max(0, Math.floor(Number(p.evalMinGapDays ?? 0))),
        maxPerMonth: Math.max(0, Math.floor(Number(p.evalMaxPerMonth ?? 0))),
      })),
  };

  const schedRes = generateInterleavedSchedule(virtualCampaign, formMetaMap);
  const warnings = [...schedRes.warnings];
  const errors = [...schedRes.errors];
  const suggestions = [...schedRes.suggestions];

  if (hasTimeComponent && endMin < startMin) {
    errors.push('Khung giờ đánh giá không hợp lệ (giờ kết thúc nhỏ hơn giờ bắt đầu).');
    suggestions.push('Điều chỉnh Giờ kết thúc ≥ Giờ bắt đầu.');
  }

  if (!schedRes.feasible || errors.length > 0) {
    return {
      feasible: false,
      totalRequested: schedRes.totalRequested,
      totalAllocated: 0,
      totalDaysInRange: schedRes.totalDaysInRange,
      validDaysCount: schedRes.validDaysCount,
      excludedDaysCount: schedRes.excludedDaysCount,
      maxFormsPerDay,
      validDates: schedRes.validDates,
      excludedDatesInRange: schedRes.excludedDatesInRange,
      entries: [],
      lookupByFormAndIndex: {},
      formDiagnostics: schedRes.formDiagnostics,
      dailySummaries: schedRes.dailySummaries,
      errors,
      warnings,
      suggestions: Array.from(new Set(suggestions)),
    };
  }

  const entries: BatchEvalTimeEntry[] = [];
  const lookup: Record<string, BatchEvalTimeEntry> = {};

  for (const item of schedRes.items) {
    const memberInfo = memberByFormId.get(item.formId)!;
    const rng = createSeededRng(
      hashStringToSeed(`${campaign.campaignId}__eval__${item.formId}__${item.formSubmissionIndex}__${seed}`)
    );
    const pickedMin =
      endMin > startMin ? startMin + Math.floor(rng() * (endMin - startMin + 1)) : startMin;
    const timeLocal = minutesToHm(pickedMin);

    let formattedValue = item.plannedDateLocal;
    if (memberInfo.type === 'DATETIME') {
      formattedValue = `${item.plannedDateLocal} ${timeLocal}`;
    } else if (memberInfo.type === 'TIME') {
      formattedValue = timeLocal;
    } else if (memberInfo.type === 'DATE') {
      formattedValue = item.plannedDateLocal;
    } else {
      // Short/paragraph text field titled "Thời gian đánh giá"
      formattedValue =
        hasTimeComponent
          ? `${formatDateVnDisplay(item.plannedDateLocal)} ${timeLocal}`
          : formatDateVnDisplay(item.plannedDateLocal);
    }

    const entry: BatchEvalTimeEntry = {
      formId: item.formId,
      formTitle: item.formTitle,
      questionId: memberInfo.questionId,
      formSubmissionIndex: item.formSubmissionIndex,
      dateLocal: item.plannedDateLocal,
      timeLocal,
      formattedValue,
      questionType: memberInfo.type,
      gapFromPrevDays: item.gapFromPrevDays ?? null,
    };
    entries.push(entry);
    lookup[`${item.formId}::${item.formSubmissionIndex}`] = entry;
  }

  return {
    feasible: true,
    totalRequested: schedRes.totalRequested,
    totalAllocated: entries.length,
    totalDaysInRange: schedRes.totalDaysInRange,
    validDaysCount: schedRes.validDaysCount,
    excludedDaysCount: schedRes.excludedDaysCount,
    maxFormsPerDay,
    validDates: schedRes.validDates,
    excludedDatesInRange: schedRes.excludedDatesInRange,
    entries,
    lookupByFormAndIndex: lookup,
    formDiagnostics: schedRes.formDiagnostics,
    dailySummaries: schedRes.dailySummaries,
    errors: [],
    warnings,
    suggestions: [],
  };
}

export function buildDryRunSimulation(
  campaign: BatchCampaignConfig,
  formMetas: BatchFormMetadata[]
): BatchDryRunResult {
  const errors: BatchDryRunIssue[] = [];
  const warnings: BatchDryRunIssue[] = [];
  const formMetaMap = new Map(formMetas.map((f) => [f.formId, f]));

  const selectedMetas = campaign.selectedFormIds
    .map((id) => formMetaMap.get(id))
    .filter((f): f is BatchFormMetadata => Boolean(f));

  if (selectedMetas.length === 0) {
    errors.push({
      severity: 'error',
      scope: 'global',
      message: 'Chưa chọn biểu mẫu nào để chạy chiến dịch.',
    });
  }

  for (const meta of selectedMetas) {
    if (!meta.hasAccess || !meta.canProceed) {
      errors.push({
        severity: 'error',
        scope: 'form',
        formId: meta.formId,
        message: `Biểu mẫu "${meta.title}" không đủ quyền hoặc không thể gửi: ${meta.blockReason || meta.accessError || 'Kiểm tra lại quyền truy cập.'}`,
      });
    }
    if (!meta.isAcceptingResponses) {
      errors.push({
        severity: 'error',
        scope: 'form',
        formId: meta.formId,
        message: `Biểu mẫu "${meta.title}" hiện đang ngừng nhận phản hồi.`,
      });
    }
    if (meta.unsupportedItemsCount > 0) {
      const hasRequiredUnsupported = meta.questions.some(
        (q) => !q.canAutoSubmit && q.required
      );
      (hasRequiredUnsupported ? errors : warnings).push({
        severity: hasRequiredUnsupported ? 'error' : 'warning',
        scope: 'form',
        formId: meta.formId,
        message: hasRequiredUnsupported
          ? `Biểu mẫu "${meta.title}" có câu hỏi bắt buộc không được Google Forms FormApp hỗ trợ tự động gửi (ví dụ: Tải tệp lên).`
          : `Biểu mẫu "${meta.title}" có ${meta.unsupportedItemsCount} mục không bắt buộc không được FormApp hỗ trợ tự động điền (sẽ được bỏ qua).`,
      });
    }
  }

  // Validate Step 3 field values for every active shared field
  const sharedByQuestionKey = new Map<string, { fieldKey: string; displayTitle: string; representativeType: BatchQuestionType }>();
  for (const field of campaign.sharedFields) {
    const activeMembers = field.members.filter((m) => campaign.selectedFormIds.includes(m.formId));
    if (activeMembers.length === 0) continue;

    for (const m of activeMembers) {
      sharedByQuestionKey.set(`${m.formId}::${m.questionId}`, {
        fieldKey: field.fieldKey,
        displayTitle: field.displayTitle,
        representativeType: field.representativeType,
      });
    }

    const rule = campaign.fieldValues[field.fieldKey];
    const isDateLike =
      field.representativeType === 'DATE' ||
      field.representativeType === 'TIME' ||
      field.representativeType === 'DATETIME';

    // Detect dedicated "Thời gian đánh giá" allocation mode
    const isEvalField = isEvaluationTimeField(field);
    if (isEvalField && campaign.evalTimeAllocation?.enabled !== false) {
      // Validated below with exact multi-form evaluation time allocator
      continue;
    }

    if (isDateLike) {
      const checkRng = createSeededRng(42);
      const test = rule
        ? generateRandomDateTimeValue(rule, field.representativeType, checkRng)
        : { value: '', error: 'Chưa cấu hình khoảng ngày/giờ.' };
      if (test.error) {
        (field.requiredAny ? errors : warnings).push({
          severity: field.requiredAny ? 'error' : 'warning',
          scope: 'field',
          fieldKey: field.fieldKey,
          message: `Trường "${field.displayTitle}": ${test.error}`,
        });
      }
    } else {
      const vals = rule ? parseValueList(rule.inputMode, rule.rawText) : [];
      if (vals.length === 0) {
        if (field.requiredAny) {
          errors.push({
            severity: 'error',
            scope: 'field',
            fieldKey: field.fieldKey,
            message: `Trường bắt buộc "${field.displayTitle}" chưa có dữ liệu nhập.`,
          });
        } else {
          warnings.push({
            severity: 'warning',
            scope: 'field',
            fieldKey: field.fieldKey,
            message: `Trường không bắt buộc "${field.displayTitle}" đang để trống (sẽ bỏ qua khi gửi).`,
          });
        }
      } else if (
        (field.representativeType === 'MULTIPLE_CHOICE' ||
          field.representativeType === 'DROP_DOWN' ||
          field.representativeType === 'CHECKBOX') &&
        field.optionsUnion.length > 0
      ) {
        const optionSet = new Set(field.optionsUnion.map((o) => o.trim()));
        const invalidVals = vals.filter((v) => !optionSet.has(v.trim()));
        if (invalidVals.length > 0) {
          errors.push({
            severity: 'error',
            scope: 'field',
            fieldKey: field.fieldKey,
            message: `Trường lựa chọn "${field.displayTitle}" có giá trị không khớp đáp án thực tế của biểu mẫu: ${invalidVals.slice(0, 3).join(', ')}.`,
          });
        }
      } else if (field.representativeType === 'SCALE') {
        const invalidScale = vals.filter((v) => isNaN(Number(v)));
        if (invalidScale.length > 0) {
          errors.push({
            severity: 'error',
            scope: 'field',
            fieldKey: field.fieldKey,
            message: `Trường thang điểm "${field.displayTitle}" chỉ chấp nhận giá trị số.`,
          });
        }
      }
    }
  }

  // Generate optimal schedule
  const sched = generateInterleavedSchedule(campaign, formMetaMap);
  for (const w of sched.warnings) {
    warnings.push({ severity: 'warning', scope: 'schedule', message: w });
  }
  for (const errMsg of sched.errors) {
    errors.push({ severity: 'error', scope: 'schedule', message: errMsg });
  }
  if (!sched.feasible && sched.errors.length === 0) {
    errors.push({
      severity: 'error',
      scope: 'schedule',
      message: 'Không thể lập lịch đáp ứng toàn bộ ràng buộc đã cấu hình.',
    });
  }
  if (sched.feasible && sched.totalPlanned === 0) {
    errors.push({
      severity: 'error',
      scope: 'schedule',
      message: 'Tổng số lượt gửi dự kiến bằng 0. Vui lòng tăng số lần gửi ở Bước 4.',
    });
  }

  // Build form summaries & validate score ranges
  const formSummaries: BatchDryRunFormSummary[] = [];
  const planMap = new Map(campaign.formPlans.map((p) => [p.formId, p]));

  for (const meta of selectedMetas) {
    const plan = planMap.get(meta.formId);
    const { achievableUnits, autoGradableMaxScore, manualGradedPoints, manualQuestions } =
      computeQuizAchievableTotals(meta.questions);
    const achievableMin = fromPointUnits(achievableUnits[0] ?? 0);
    const achievableMax = fromPointUnits(achievableUnits[achievableUnits.length - 1] ?? 0);

    let scoreReachable = true;
    let scoreError: string | undefined;
    let suggestedRange: { min: number; max: number } | undefined;

    if (meta.isQuiz && plan?.scoreTargetEnabled) {
      const testSol = solveQuizAnswersForScoreRange(
        meta,
        plan.minScore,
        plan.maxScore,
        `${campaign.campaignId}__check__${meta.formId}`
      );
      scoreReachable = testSol.isReachable;
      scoreError = testSol.errorMessage;
      if (!testSol.isReachable) {
        if (testSol.suggestedMin !== undefined && testSol.suggestedMax !== undefined) {
          suggestedRange = { min: testSol.suggestedMin, max: testSol.suggestedMax };
        }
        errors.push({
          severity: 'error',
          scope: 'score',
          formId: meta.formId,
          message: `Biểu mẫu "${meta.title}": ${testSol.errorMessage}`,
        });
      }
      if (manualQuestions.length > 0) {
        warnings.push({
          severity: 'warning',
          scope: 'score',
          formId: meta.formId,
          message: `Biểu mẫu "${meta.title}" có ${manualQuestions.length} câu chấm thủ công (${manualGradedPoints} điểm) — không thể tính trước điểm của các câu này.`,
        });
      }
    }

    formSummaries.push({
      formId: meta.formId,
      formTitle: meta.title,
      targetCount: plan?.targetCount || 0,
      minGapDays: plan?.minGapDays || 0,
      isQuiz: meta.isQuiz,
      maxScore: meta.maxScore,
      autoGradableMaxScore,
      manualGradedCount: meta.manualGradedCount,
      unsupportedCount: meta.unsupportedItemsCount,
      scoreTargetEnabled: Boolean(plan?.scoreTargetEnabled),
      targetMin: plan?.minScore ?? 0,
      targetMax: plan?.maxScore ?? autoGradableMaxScore,
      achievableMin,
      achievableMax,
      scoreReachable,
      scoreError,
      suggestedRange,
    });
  }

  // Detect "Thời gian đánh giá" field
  const evalField = campaign.sharedFields.find(
    (f) =>
      f.members.some((m) => campaign.selectedFormIds.includes(m.formId)) &&
      isEvaluationTimeField(f) &&
      campaign.evalTimeAllocation?.enabled !== false
  );
  // In 'scheduled' mode (Apps Script), evaluation time follows the actual submission schedule timestamp.
  // In 'run_now' mode, evaluation time uses the independent Step 3 allocator.
  const useSubmissionTimeForEval = Boolean(evalField && campaign.mode === 'scheduled');
  const evalTimeResult =
    evalField && !useSubmissionTimeForEval
      ? generateEvaluationTimeAllocation(campaign, evalField, formMetaMap)
      : null;

  if (evalField && evalTimeResult && !evalTimeResult.feasible) {
    for (const errMsg of evalTimeResult.errors) {
      errors.push({
        severity: 'error',
        scope: 'field',
        fieldKey: evalField.fieldKey,
        message: `[Phân bổ Thời gian đánh giá] ${errMsg}`,
      });
    }
  }

  // Simulate each scheduled submission with exact round-robin values + eval time + Quiz solver
  const simulatedSchedule: BatchScheduleItem[] = [];
  const formProjectedScores = new Map<string, number[]>();

  for (const item of sched.items) {
    const meta = formMetaMap.get(item.formId);
    const plan = planMap.get(item.formId);
    const fieldValuesMap: Record<string, string> = {};
    const fieldDisplayMap: Record<string, string> = {};
    const quizAnswersMap: Record<string, string[]> = {};

    const rng = createSeededRng(hashStringToSeed(item.submissionKey));

    if (meta) {
      for (const q of meta.questions) {
        if (q.isGraded || !q.canAutoSubmit) continue;
        const sharedInfo = sharedByQuestionKey.get(`${meta.formId}::${q.questionId}`);
        if (!sharedInfo) continue;

        let val = '';
        if (evalField && sharedInfo.fieldKey === evalField.fieldKey) {
          if (useSubmissionTimeForEval) {
            if (q.type === 'DATETIME') {
              val = `${item.plannedDateLocal} ${item.plannedTimeLocal}`;
            } else if (q.type === 'TIME') {
              val = item.plannedTimeLocal;
            } else if (q.type === 'DATE') {
              val = item.plannedDateLocal;
            } else {
              val = formatDateVnDisplay(item.plannedDateLocal);
            }
          } else if (evalTimeResult?.feasible) {
            const allocated =
              evalTimeResult.lookupByFormAndIndex[`${meta.formId}::${item.formSubmissionIndex}`];
            if (allocated) {
              val = allocated.formattedValue;
            }
          }
        } else {
          const rule = campaign.fieldValues[sharedInfo.fieldKey];
          if (!rule) continue;

          if (q.type === 'DATE' || q.type === 'TIME' || q.type === 'DATETIME') {
            val = generateRandomDateTimeValue(rule, q.type, rng).value;
          } else {
            const list = parseValueList(rule.inputMode, rule.rawText);
            val = pickRoundRobinValue(list, item.globalIndex);
          }
        }

        if (val) {
          fieldValuesMap[q.questionId] = val;
          fieldDisplayMap[sharedInfo.displayTitle] = val;
        }
      }
    }

    let projectedScore: number | null = null;
    let scoreStatus: BatchScheduleItem['scoreStatus'] = meta?.isQuiz ? 'auto_graded' : 'not_quiz';

    if (meta?.isQuiz && plan?.scoreTargetEnabled) {
      const sol = solveQuizAnswersForScoreRange(
        meta,
        plan.minScore,
        plan.maxScore,
        item.submissionKey
      );
      if (sol.isReachable) {
        projectedScore = sol.projectedScore;
        scoreStatus = sol.hasManualGradedItems ? 'manual_review' : 'auto_graded';
        for (const d of sol.decisions) {
          if (d.selectedOptions.length > 0) {
            quizAnswersMap[d.questionId] = d.selectedOptions;
          }
        }
        if (projectedScore !== null) {
          const arr = formProjectedScores.get(meta.formId) || [];
          arr.push(projectedScore);
          formProjectedScores.set(meta.formId, arr);
        }
      }
    } else if (meta?.isQuiz && !plan?.scoreTargetEnabled) {
      // Fill default first choice or correct choice when score targeting is disabled?
      // Never guess answers silently — keep quizAnswersMap empty and mark unknown so user explicitly decides.
      scoreStatus = 'unknown';
    }

    simulatedSchedule.push({
      ...item,
      fieldValuesMap,
      fieldDisplayMap,
      quizAnswersMap,
      projectedScore,
      actualScore: null,
      scoreStatus,
    });
  }

  for (const s of formSummaries) {
    const scores = formProjectedScores.get(s.formId);
    if (scores && scores.length > 0) {
      s.projectedMin = Math.min(...scores);
      s.projectedMax = Math.max(...scores);
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    canExecute: errors.length === 0 && simulatedSchedule.length > 0,
    errors,
    warnings,
    formSummaries,
    schedule: simulatedSchedule,
    totalPlanned: simulatedSchedule.length,
    estimatedDays: sched.estimatedDays,
    estimatedEndLocal: sched.estimatedEndLocal,
  };
}

/**
 * Generates a unique campaign identifier.
 */
export function generateCampaignId(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = pad2(now.getUTCMonth() + 1);
  const d = pad2(now.getUTCDate());
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `BATCH_${y}${m}${d}_${rand}`;
}

/**
 * Returns default start time rounded to next 5 minutes in Asia/Ho_Chi_Minh (YYYY-MM-DDTHH:mm).
 */
export function getDefaultVnStartTimeLocal(): string {
  const now = new Date(Date.now() + 5 * 60 * 1000 + VN_OFFSET_MS);
  const y = now.getUTCFullYear();
  const m = pad2(now.getUTCMonth() + 1);
  const d = pad2(now.getUTCDate());
  const hh = pad2(now.getUTCHours());
  const mm = pad2(now.getUTCMinutes());
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

export function getDefaultVnTodayDateLocal(): string {
  const now = new Date(Date.now() + VN_OFFSET_MS);
  return `${now.getUTCFullYear()}-${pad2(now.getUTCMonth() + 1)}-${pad2(now.getUTCDate())}`;
}
