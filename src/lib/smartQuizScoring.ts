/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type SmartScoreStrategy = 'last' | 'first' | 'spread';

export interface SmartScoreResult {
  valid: boolean;
  points: number[];
  actualTotal: number;
  targetTotal: number;
  questionCount: number;
  basePoints: number;
  remainderCount: number;
  isExactEqual: boolean;
  summaryText: string;
  error?: string;
  suggestedTotals: number[];
}

function buildSuggestedTotals(questionCount: number, rawTarget: number): number[] {
  const suggestions = new Set<number>();
  if (questionCount <= 100) {
    suggestions.add(100);
  } else {
    suggestions.add(Math.ceil(questionCount / 100) * 100);
  }
  if (Number.isFinite(rawTarget) && rawTarget > 0 && !Number.isInteger(rawTarget)) {
    const rounded = Math.round(rawTarget);
    if (rounded >= questionCount) suggestions.add(rounded);
  }
  return Array.from(suggestions).sort((a, b) => a - b);
}

/**
 * Distribute an integer total score across `questionCount` gradable questions using
 * only positive natural numbers (>= 1), as required by Google Forms Quiz `pointValue`.
 */
export function computeSmartPointDistribution(
  questionCount: number,
  rawTargetTotal: number,
  strategy: SmartScoreStrategy = 'last'
): SmartScoreResult {
  if (questionCount <= 0) {
    return {
      valid: false,
      points: [],
      actualTotal: 0,
      targetTotal: rawTargetTotal,
      questionCount: 0,
      basePoints: 0,
      remainderCount: 0,
      isExactEqual: false,
      summaryText: 'Không có câu hỏi tính điểm nào.',
      error: 'Không có câu hỏi tính điểm nào để chia điểm.',
      suggestedTotals: [],
    };
  }

  const suggestedTotals = buildSuggestedTotals(questionCount, rawTargetTotal);

  if (!Number.isFinite(rawTargetTotal) || rawTargetTotal <= 0) {
    return {
      valid: false,
      points: [],
      actualTotal: 0,
      targetTotal: rawTargetTotal,
      questionCount,
      basePoints: 0,
      remainderCount: 0,
      isExactEqual: false,
      summaryText: '',
      error: `Tổng điểm phải là số tự nhiên lớn hơn 0 (tối thiểu ${questionCount} điểm). Gợi ý sử dụng ngưỡng ${suggestedTotals[0]} điểm.`,
      suggestedTotals,
    };
  }

  if (!Number.isInteger(rawTargetTotal)) {
    return {
      valid: false,
      points: [],
      actualTotal: 0,
      targetTotal: rawTargetTotal,
      questionCount,
      basePoints: 0,
      remainderCount: 0,
      isExactEqual: false,
      summaryText: '',
      error: `Google Forms chỉ chấp nhận điểm là số tự nhiên (không hỗ trợ số thập phân ${rawTargetTotal}). Vui lòng chọn số nguyên hoặc dùng ngưỡng tổng điểm ${suggestedTotals[0]}.`,
      suggestedTotals,
    };
  }

  if (rawTargetTotal < questionCount) {
    const recommended = questionCount <= 100 ? 100 : suggestedTotals[0];
    return {
      valid: false,
      points: [],
      actualTotal: 0,
      targetTotal: rawTargetTotal,
      questionCount,
      basePoints: 0,
      remainderCount: 0,
      isExactEqual: false,
      summaryText: '',
      error: `Không thể phân phối tổng ${rawTargetTotal} điểm cho ${questionCount} câu hỏi vì Google Forms chỉ nhận điểm là số tự nhiên (mỗi câu tối thiểu 1 điểm). Đề nghị sử dụng ngưỡng tổng điểm là ${recommended}.`,
      suggestedTotals,
    };
  }

  const basePoints = Math.floor(rawTargetTotal / questionCount);
  const remainderCount = rawTargetTotal % questionCount;
  const points = new Array<number>(questionCount).fill(basePoints);

  if (remainderCount > 0) {
    if (strategy === 'first') {
      for (let i = 0; i < remainderCount; i++) {
        points[i] = basePoints + 1;
      }
    } else if (strategy === 'spread') {
      for (let i = 0; i < remainderCount; i++) {
        const idx = Math.floor(((i + 0.5) * questionCount) / remainderCount);
        points[Math.min(questionCount - 1, Math.max(0, idx))] = basePoints + 1;
      }
    } else {
      // 'last' (default): extra +1 points go to the final questions
      for (let i = questionCount - remainderCount; i < questionCount; i++) {
        points[i] = basePoints + 1;
      }
    }
  }

  const actualTotal = points.reduce((sum, v) => sum + v, 0);
  const summaryText =
    remainderCount === 0
      ? `${questionCount} câu × ${basePoints} điểm = ${actualTotal} điểm`
      : `${remainderCount} câu × ${basePoints + 1} điểm + ${questionCount - remainderCount} câu × ${basePoints} điểm = ${actualTotal} điểm`;

  return {
    valid: true,
    points,
    actualTotal,
    targetTotal: rawTargetTotal,
    questionCount,
    basePoints,
    remainderCount,
    isExactEqual: remainderCount === 0,
    summaryText,
    suggestedTotals,
  };
}
