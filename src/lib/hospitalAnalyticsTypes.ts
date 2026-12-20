/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type DateRangePreset =
  | 'today'
  | 'last_7_days'
  | 'last_30_days'
  | 'this_month'
  | 'last_month'
  | 'this_quarter'
  | 'last_quarter'
  | 'last_6_months'
  | 'this_year'
  | 'last_year'
  | 'custom';

export type DateBasis = 'submitted' | 'evaluated_or_submitted';

export type AggregationMode =
  | 'all'
  | 'by_form'
  | 'by_department'
  | 'by_criteria'
  | 'by_employee'
  | 'by_evaluator'
  | 'compare_departments'
  | 'compare_periods';

export type TrendGranularity = 'day' | 'week' | 'month' | 'quarter' | 'year';

export type PriorityLevel = 'Khẩn cấp' | 'Cao' | 'Trung bình' | 'Thấp';

export type HospitalChartId =
  | 'formCountBar'
  | 'deptPie'
  | 'trendLine'
  | 'criteriaAvgBar'
  | 'deptCompareHorizBar'
  | 'criteriaRadar'
  | 'periodCompareGroupedBar'
  | 'improvementLine'
  | 'scoreDistBar'
  | 'issuePareto';

export interface DateRangeBounds {
  preset: DateRangePreset;
  label: string;
  startDateStr: string; // YYYY-MM-DD in Asia/Ho_Chi_Minh
  endDateStr: string;   // YYYY-MM-DD in Asia/Ho_Chi_Minh
  startMs: number;      // UTC epoch ms of 00:00:00.000 ICT
  endMs: number;        // UTC epoch ms of 23:59:59.999 ICT
}

export interface CollectedFormQuestion {
  id: string;
  title: string;
  type: string;
}

export interface CollectedFormDataset {
  formId: string;
  title: string;
  description: string;
  folderPath: string;
  isAcceptingResponses: boolean;
  linkedSheetId?: string | null;
  source: 'sheets_api' | 'forms_api' | 'none';
  syncStatus: 'ok' | 'empty' | 'error';
  errorMessage?: string;
  headers: string[];
  rows: string[][];
  responseIds: string[];
  questions: CollectedFormQuestion[];
  syncedAt: string;
  /** Raw count before filtering */
  rawResponseCount: number;
  /** Duplicate rows removed during deduplication */
  duplicateRemovedCount: number;
}

export interface HospitalDataset {
  folderId: string;
  folderName: string;
  includeSubfolders: boolean;
  forms: CollectedFormDataset[];
  totalFormsScanned: number;
  totalRawResponses: number;
  syncedAt: string;
}

export interface NormalizedFreeTextEntry {
  questionTitle: string;
  rawText: string;
  redactedText: string;
  categoryHint: 'positive' | 'issue' | 'suggestion' | 'general';
}

export interface NormalizedHospitalResponse {
  uid: string;
  formId: string;
  formTitle: string;
  responseId: string;
  submittedAtRaw: string;
  submittedAtMs: number | null;
  evaluatedAtRaw: string;
  evaluatedAtMs: number | null;
  effectiveDateMs: number | null;
  effectiveDateSource: 'submitted' | 'evaluated' | 'none';
  department: string; // Exact original trimmed value, or 'Chưa xác định'
  departmentIdentified: boolean;
  evaluator: string;
  employee: string;
  respondentEmail: string;
  score: number | null;
  maxScore: number | null;
  normalizedScore100: number | null;
  explicitPassStatus: 'pass' | 'fail' | 'unknown';
  satisfactionValue: number | null; // Normalized 0-100 only when explicitly satisfaction scale
  answeredCount: number;
  totalQuestionCount: number;
  completionRate: number; // 0-100
  answersByHeader: Record<string, string>;
  freeTextEntries: NormalizedFreeTextEntry[];
  dateParseInvalid: boolean;
}

export interface FormAnalyticsSummary {
  formId: string;
  formTitle: string;
  folderPath: string;
  source: CollectedFormDataset['source'];
  syncStatus: CollectedFormDataset['syncStatus'];
  totalResponses: number;
  validInRange: number;
  excludedOutOfRange: number;
  invalidDateCount: number;
  avgCompletionRate: number;
  hasScoreData: boolean;
  avgScore: number | null;
  maxScore: number | null;
  minScore: number | null;
  scaleLabel: string | null;
  passCount: number;
  failCount: number;
  passRate: number | null;
  satisfactionRate: number | null;
  unknownDeptCount: number;
  questionCount: number;
  errorMessage?: string;
}

export interface DepartmentAnalyticsSummary {
  department: string;
  identified: boolean;
  responseCount: number;
  sharePercent: number;
  formsCovered: number;
  hasScoreData: boolean;
  avgScore100: number | null;
  minScore100: number | null;
  maxScore100: number | null;
  passCount: number;
  failCount: number;
  passRate: number | null;
  satisfactionRate: number | null;
  weakCriteria: string[];
  prevAvgScore100: number | null;
  deltaScore100: number | null;
}

export interface CriteriaAnalyticsSummary {
  id: string;
  formId: string;
  formTitle: string;
  criteriaTitle: string;
  groupName: string;
  kind: 'numeric_scale' | 'choice' | 'pass_fail' | 'satisfaction';
  validAnswers: number;
  blankAnswers: number;
  responseRate: number;
  avgValue: number | null;
  maxDetectedScale: number | null;
  normalizedAvg100: number | null;
  passCount: number;
  failCount: number;
  passRate: number | null;
  topOptions: Array<{ label: string; count: number; percent: number }>;
  uncomparableNote?: string;
}

export interface PersonAnalyticsSummary {
  name: string;
  role: 'employee' | 'evaluator';
  responseCount: number;
  avgScore100: number | null;
  passRate: number | null;
  departments: string[];
}

export interface TrendPoint {
  bucketKey: string;
  label: string;
  responseCount: number;
  avgScore100: number | null;
  passRate: number | null;
  satisfactionRate: number | null;
}

export interface ScoreDistributionBucket {
  range: string;
  count: number;
  percent: number;
}

export interface ParetoIssueItem {
  label: string;
  count: number;
  percent: number;
  cumulativePercent: number;
}

export interface PeriodComparisonMetric {
  key: string;
  label: string;
  unit: string;
  previousValue: number | null;
  currentValue: number | null;
  absoluteDelta: number | null;
  percentChange: number | null;
  statusNote: string;
  trend: 'up' | 'down' | 'stable' | 'na';
}

export interface DataQualityWarning {
  severity: 'error' | 'warning' | 'info';
  message: string;
}

export interface HospitalAnalyticsFilter {
  selectedFormIds: string[];
  dateRange: DateRangeBounds;
  dateBasis: DateBasis;
  aggregationMode: AggregationMode;
  departmentFilter: string; // 'all' or exact department name
  granularity: TrendGranularity;
  passThresholdPercent: number | null; // null = do not infer pass/fail from score unless explicit
  comparisonMode: 'auto_previous' | 'prev_month' | 'prev_quarter' | 'prev_year' | 'custom_prev';
  customPrevStart?: string;
  customPrevEnd?: string;
  searchTerm?: string;
  /** Optional explicit whitelist of response UIDs chosen in Step 2 */
  selectedResponseUids?: string[];
}

export interface HospitalAnalyticsResult {
  generatedAt: string;
  filter: HospitalAnalyticsFilter;
  previousRange: DateRangeBounds;
  totalFormsSelected: number;
  formsWithDataCount: number;
  totalRawResponses: number;
  validResponseCount: number;
  excludedOutOfRangeCount: number;
  excludedInvalidDateCount: number;
  duplicateRemovedCount: number;
  evaluatedDateUsedCount: number;
  submittedDateUsedCount: number;
  unknownDepartmentCount: number;
  avgCompletionRate: number;
  hasUnifiedScoreData: boolean;
  avgScore100: number | null;
  maxScore100: number | null;
  minScore100: number | null;
  passCount: number;
  failCount: number;
  passRate: number | null;
  satisfactionSampleCount: number;
  satisfactionRate: number | null;
  trendDirection: 'increasing' | 'decreasing' | 'stable' | 'insufficient_data';
  trendSummaryNote: string;
  forms: FormAnalyticsSummary[];
  departments: DepartmentAnalyticsSummary[];
  criteria: CriteriaAnalyticsSummary[];
  employees: PersonAnalyticsSummary[];
  evaluators: PersonAnalyticsSummary[];
  trendSeries: TrendPoint[];
  scoreDistribution: ScoreDistributionBucket[];
  paretoIssues: ParetoIssueItem[];
  periodComparisons: PeriodComparisonMetric[];
  dataQualityWarnings: DataQualityWarning[];
  ineligibleFields: string[];
  redactedTextSamples: Array<{
    formTitle: string;
    department: string;
    questionTitle: string;
    text: string;
    categoryHint: NormalizedFreeTextEntry['categoryHint'];
  }>;
  validResponses: NormalizedHospitalResponse[];
  totalFreeTextCount: number;
}

export interface HospitalReportConfig {
  hospitalName: string;
  parentOrganization: string;
  includeNationalHeader: boolean;
  reportTitle: string;
  reportCode: string;
  departmentName: string;
  preparedBy: string;
  signerTitle: string;
  signerName: string;
  locationName: string;
  allowEmployeeBreakdown: boolean;
}

export interface AiCriteriaAssessment {
  criteriaName: string;
  scoreSummary: string;
  performanceComment: string;
  strengths: string[];
  limitations: string[];
  recommendations: string[];
}

export interface AiAnomalyItem {
  title: string;
  evidence: string;
  severity: 'Cao' | 'Trung bình' | 'Thấp';
  verificationNote: string;
}

export interface AiImprovementPlanItem {
  issue: string;
  evidence: string;
  possibleCause: string;
  proposedSolution: string;
  suggestedUnit: string;
  priority: PriorityLevel;
  trackingMetric: string;
  suggestedTimeline: string;
}

export interface AiHospitalAnalysisResult {
  generatedAt: string;
  modelUsed: string;
  executiveSummary: {
    overview: string;
    highlights: string[];
    limitations: string[];
    notableIssues: string[];
    leadershipAttention: string[];
  };
  overallAssessment: {
    summary: string;
    strongPoints: string[];
    weakPoints: string[];
    topDepartments: string[];
    improvementNeededDepartments: string[];
    lowCriteria: string[];
    recurringIssues: string[];
    periodComparisonComment: string;
  };
  criteriaAssessments: AiCriteriaAssessment[];
  anomalies: AiAnomalyItem[];
  qualitativeSynthesis: {
    themes: Array<{ theme: string; frequencyNote: string; summary: string }>;
    positiveFeedback: string[];
    negativeFeedback: string[];
    mentionedCauses: string[];
    suggestions: string[];
    priorityIssues: string[];
    dataLimitationNote: string;
  };
  improvementPlans: AiImprovementPlanItem[];
  conclusion: string;
  manualNotes?: string;
}

export interface SavedHospitalReport {
  id: string;
  version: number;
  savedAt: string;
  reportConfig: HospitalReportConfig;
  periodLabel: string;
  folderName: string;
  includedCharts: HospitalChartId[];
  analyticsSnapshot: Omit<HospitalAnalyticsResult, 'validResponses' | 'redactedTextSamples'>;
  aiAnalysis: AiHospitalAnalysisResult;
  /** Audit trail: exact response UIDs/IDs included in this report */
  inputResponseIds?: string[];
  appliedFiltersSummary?: string;
  selectedReportTypes?: string[];
  selectedContentSections?: string[];
}

export const ALL_CHART_META: Array<{ id: HospitalChartId; title: string; group: 'overview' | 'quality' }> = [
  { id: 'formCountBar', title: 'Số lượng phản hồi theo biểu mẫu', group: 'overview' },
  { id: 'deptPie', title: 'Tỷ trọng phản hồi theo khoa/phòng', group: 'overview' },
  { id: 'trendLine', title: 'Xu hướng số lượng phản hồi theo thời gian', group: 'overview' },
  { id: 'criteriaAvgBar', title: 'Điểm trung bình theo nhóm tiêu chí', group: 'overview' },
  { id: 'deptCompareHorizBar', title: 'So sánh kết quả giữa các khoa/phòng', group: 'overview' },
  { id: 'criteriaRadar', title: 'Biểu đồ radar so sánh nhóm tiêu chí', group: 'quality' },
  { id: 'periodCompareGroupedBar', title: 'So sánh kết quả giữa các kỳ', group: 'quality' },
  { id: 'improvementLine', title: 'Theo dõi mức độ cải thiện điểm theo thời gian', group: 'quality' },
  { id: 'scoreDistBar', title: 'Phân bố điểm đánh giá', group: 'quality' },
  { id: 'issuePareto', title: 'Biểu đồ Pareto nhóm vấn đề xuất hiện nhiều nhất', group: 'quality' },
];
