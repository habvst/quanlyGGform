/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  BatchCampaignConfig,
  BatchDryRunFormSummary,
  BatchDryRunIssue,
  BatchDryRunResult,
  BatchFieldValueRule,
  BatchFormMetadata,
  BatchNearMatchSuggestion,
  BatchQuestionItem,
  BatchQuestionType,
  BatchQuizQuestionDecision,
  BatchQuizSolution,
  BatchScheduleItem,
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

/**
 * Generates an interleaved multi-form schedule honoring per-form targetCount,
 * minGapDays between consecutive submissions of the same form, send window, and cooldown.
 */
export function generateInterleavedSchedule(
  campaign: BatchCampaignConfig,
  formMetaMap: Map<string, BatchFormMetadata>
): {
  items: Omit<BatchScheduleItem, 'fieldValuesMap' | 'fieldDisplayMap' | 'quizAnswersMap' | 'projectedScore' | 'actualScore' | 'scoreStatus'>[];
  totalPlanned: number;
  estimatedDays: number;
  estimatedEndLocal: string;
  warnings: string[];
} {
  const warnings: string[] = [];
  const startDate = parseVnLocalDateTimeToDate(campaign.startTimeLocal);
  const startParts = toVnLocalParts(startDate);
  const windowStartMin = parseHmToMinutes(campaign.windowStart || '08:00', 8 * 60);
  const windowEndMin = Math.max(
    windowStartMin + 10,
    parseHmToMinutes(campaign.windowEnd || '17:30', 17 * 60 + 30)
  );
  const cooldownMs = Math.max(5, Number(campaign.cooldownSeconds || 30)) * 1000;

  interface Tracker {
    formId: string;
    formTitle: string;
    order: number;
    targetCount: number;
    minGapDays: number;
    sentCount: number;
    nextEligibleDateLocal: string;
  }

  const orderedPlans = [...campaign.formPlans]
    .filter((p) => campaign.selectedFormIds.includes(p.formId) && p.targetCount > 0)
    .sort((a, b) => a.order - b.order);

  const isRunNow = campaign.mode === 'run_now';
  const trackers: Tracker[] = orderedPlans.map((p, idx) => ({
    formId: p.formId,
    formTitle: formMetaMap.get(p.formId)?.title || p.formId,
    order: idx,
    targetCount: Math.max(0, Math.floor(p.targetCount)),
    minGapDays: isRunNow ? 0 : Math.max(0, Math.floor(p.minGapDays)),
    sentCount: 0,
    nextEligibleDateLocal: startParts.dateLocal,
  }));

  const totalPlanned = trackers.reduce((sum, t) => sum + t.targetCount, 0);
  if (totalPlanned === 0) {
    return {
      items: [],
      totalPlanned: 0,
      estimatedDays: 0,
      estimatedEndLocal: startParts.dateLocal,
      warnings: ['Chưa có lượt gửi nào được cấu hình (tổng số lượt = 0).'],
    };
  }

  const items: Omit<BatchScheduleItem, 'fieldValuesMap' | 'fieldDisplayMap' | 'quizAnswersMap' | 'projectedScore' | 'actualScore' | 'scoreStatus'>[] = [];
  let cursorDateLocal = startParts.dateLocal;
  let lastAssignedMs = startDate.getTime() - cooldownMs;
  const maxSafetyDays = Math.max(365, totalPlanned * 30);
  let daysScanned = 0;

  while (items.length < totalPlanned && daysScanned < maxSafetyDays) {
    // Choose forms eligible on cursorDateLocal, ordered cleanly to interleave
    const eligible = trackers
      .filter((t) => t.sentCount < t.targetCount && t.nextEligibleDateLocal <= cursorDateLocal)
      .sort((a, b) => a.sentCount - b.sentCount || a.order - b.order);

    if (eligible.length > 0) {
      let dayCursorMs = Math.max(
        lastAssignedMs + cooldownMs,
        makeVnDate(cursorDateLocal, windowStartMin).getTime()
      );
      const dayEndMs = makeVnDate(cursorDateLocal, windowEndMin).getTime();

      for (const t of eligible) {
        if (campaign.mode === 'run_now' && daysScanned === 0 && items.length === 0) {
          dayCursorMs = Math.max(Date.now() + 5000, dayCursorMs);
        }

        // If minGapDays === 0 and multiple submissions remain for the same form,
        // still interleave one per round first; overflow loops below handle same-day repeats.
        let plannedDate = new Date(dayCursorMs);
        if (plannedDate.getTime() > dayEndMs && campaign.mode !== 'run_now') {
          // Move remaining actions to next day inside window
          break;
        }
        if (campaign.mode === 'run_now') {
          plannedDate = new Date(Math.max(dayCursorMs, lastAssignedMs + cooldownMs));
        }

        const globalIndex = items.length;
        t.sentCount += 1;
        const formSubIdx = t.sentCount;
        t.nextEligibleDateLocal = addDaysToDateLocal(
          cursorDateLocal,
          Math.max(0, t.minGapDays)
        );
        const parts = toVnLocalParts(plannedDate);
        items.push({
          submissionKey: `${campaign.campaignId}__${t.formId}__${formSubIdx}`,
          campaignId: campaign.campaignId,
          globalIndex,
          formId: t.formId,
          formTitle: t.formTitle,
          formSubmissionIndex: formSubIdx,
          plannedIso: parts.iso,
          plannedDateLocal: parts.dateLocal,
          plannedTimeLocal: parts.timeLocal,
          status: 'pending',
          retryCount: 0,
        });

        lastAssignedMs = plannedDate.getTime();
        dayCursorMs = plannedDate.getTime() + Math.max(cooldownMs, campaign.mode === 'run_now' ? cooldownMs : 60 * 1000);
      }

      // If any form has minGapDays === 0 and still has remaining submissions, loop again on same day
      const stillEligibleSameDay = trackers.some(
        (t) =>
          t.sentCount < t.targetCount &&
          t.minGapDays === 0 &&
          t.nextEligibleDateLocal <= cursorDateLocal &&
          (campaign.mode === 'run_now' || lastAssignedMs + cooldownMs <= dayEndMs)
      );
      if (stillEligibleSameDay) {
        continue;
      }
    }

    // Advance cursorDateLocal to next earliest eligible date
    const pendingTrackers = trackers.filter((t) => t.sentCount < t.targetCount);
    if (pendingTrackers.length === 0) break;
    const nextDay = addDaysToDateLocal(cursorDateLocal, 1);
    const earliestEligible = pendingTrackers
      .map((t) => t.nextEligibleDateLocal)
      .sort()[0];
    cursorDateLocal = earliestEligible > nextDay ? earliestEligible : nextDay;
    daysScanned++;
  }

  const firstDateLocal = items[0]?.plannedDateLocal || startParts.dateLocal;
  const lastDateLocal = items[items.length - 1]?.plannedDateLocal || startParts.dateLocal;
  const estimatedDays =
    Math.max(
      1,
      Math.round(
        (new Date(`${lastDateLocal}T00:00:00+07:00`).getTime() -
          new Date(`${firstDateLocal}T00:00:00+07:00`).getTime()) /
          DAY_MS
      ) + 1
    );

  if (campaign.maxDurationDays > 0 && estimatedDays > campaign.maxDurationDays) {
    warnings.push(
      `Thời gian hoàn thành dự kiến (${estimatedDays} ngày) vượt quá ngưỡng cảnh báo hiện tại (${campaign.maxDurationDays} ngày). Nếu bạn chủ động muốn chạy dài ngày, hãy tăng mục "Cảnh báo nếu vượt (ngày)" (ví dụ: 365); ngược lại hãy giảm khoảng cách ngày tối thiểu hoặc số lượt gửi.`
    );
  }

  const totalActionsWarningLimit = 200;
  if (totalPlanned > totalActionsWarningLimit) {
    warnings.push(
      `Tổng số lượt gửi (${totalPlanned}) khá lớn; Google Apps Script sẽ tự động chia nhỏ thành nhiều đợt theo Time Trigger để tuân thủ giới hạn 6 phút/lần chạy.`
    );
  }

  return {
    items,
    totalPlanned: items.length,
    estimatedDays,
    estimatedEndLocal: items[items.length - 1]
      ? `${items[items.length - 1].plannedDateLocal} ${items[items.length - 1].plannedTimeLocal}`
      : startParts.dateLocal,
    warnings,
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

  // Generate schedule
  const sched = generateInterleavedSchedule(campaign, formMetaMap);
  for (const w of sched.warnings) {
    warnings.push({ severity: 'warning', scope: 'schedule', message: w });
  }
  if (sched.totalPlanned === 0) {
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

  // Simulate each scheduled submission with exact round-robin values + random date/time + Quiz solver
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
        const rule = campaign.fieldValues[sharedInfo.fieldKey];
        if (!rule) continue;

        let val = '';
        if (q.type === 'DATE' || q.type === 'TIME' || q.type === 'DATETIME') {
          val = generateRandomDateTimeValue(rule, q.type, rng).value;
        } else {
          const list = parseValueList(rule.inputMode, rule.rawText);
          val = pickRoundRobinValue(list, item.globalIndex);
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
