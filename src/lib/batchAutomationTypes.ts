/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export const BATCH_SHEET_TABS = {
  CAMPAIGNS: 'BATCH_CAMPAIGNS',
  FORMS: 'BATCH_FORMS',
  FIELDS: 'BATCH_FIELDS',
  FIELD_VALUES: 'BATCH_FIELD_VALUES',
  SCHEDULES: 'BATCH_SCHEDULES',
  RESPONSES: 'BATCH_RESPONSES',
  LOGS: 'BATCH_LOGS',
} as const;

export const BATCH_SHEET_HEADERS: Record<string, string[]> = {
  [BATCH_SHEET_TABS.CAMPAIGNS]: [
    'CampaignID',
    'CampaignName',
    'Status',
    'Mode',
    'CreatedAt',
    'UpdatedAt',
    'StartTimeLocal',
    'EstimatedEndLocal',
    'TotalForms',
    'TotalPlanned',
    'CompletedCount',
    'FailedCount',
    'SpreadsheetID',
    'ConfigJSON',
  ],
  [BATCH_SHEET_TABS.FORMS]: [
    'CampaignID',
    'FormOrder',
    'FormID',
    'FormTitle',
    'IsAccepting',
    'IsQuiz',
    'TotalQuestions',
    'GradedQuestions',
    'MaxScore',
    'TargetCount',
    'MinGapDays',
    'ScoreTargetEnabled',
    'MinScore',
    'MaxScoreTarget',
    'CompletedCount',
    'FailedCount',
  ],
  [BATCH_SHEET_TABS.FIELDS]: [
    'CampaignID',
    'FieldKey',
    'DisplayTitle',
    'FieldType',
    'FormsCount',
    'FormIDsJSON',
    'MemberQuestionsJSON',
    'IsConfirmed',
  ],
  [BATCH_SHEET_TABS.FIELD_VALUES]: [
    'CampaignID',
    'FieldKey',
    'InputMode',
    'RawText',
    'ParsedValuesJSON',
    'DateStart',
    'DateEnd',
    'TimeStart',
    'TimeEnd',
  ],
  [BATCH_SHEET_TABS.SCHEDULES]: [
    'SubmissionKey',
    'CampaignID',
    'GlobalIndex',
    'FormID',
    'FormTitle',
    'FormSubmissionIndex',
    'PlannedIso',
    'PlannedDateLocal',
    'PlannedTimeLocal',
    'Status',
    'RetryCount',
    'ProjectedScore',
    'FieldValuesJSON',
    'QuizAnswersJSON',
    'ResponseID',
    'ActualScore',
    'ScoreStatus',
    'ErrorMessage',
    'SubmittedAt',
  ],
  [BATCH_SHEET_TABS.RESPONSES]: [
    'SubmissionKey',
    'CampaignID',
    'SubmittedAt',
    'FormID',
    'FormTitle',
    'FormSubmissionIndex',
    'ResponseID',
    'ValuesSummary',
    'ProjectedScore',
    'ActualScore',
    'ScoreStatus',
    'Status',
    'ErrorMessage',
  ],
  [BATCH_SHEET_TABS.LOGS]: [
    'LogID',
    'CampaignID',
    'Timestamp',
    'Level',
    'FormID',
    'SubmissionKey',
    'Message',
  ],
};

export type BatchQuestionType =
  | 'TEXT'
  | 'PARAGRAPH_TEXT'
  | 'MULTIPLE_CHOICE'
  | 'CHECKBOX'
  | 'DROP_DOWN'
  | 'SCALE'
  | 'DATE'
  | 'TIME'
  | 'DATETIME'
  | 'FILE_UPLOAD'
  | 'GRID'
  | 'CHECKBOX_GRID'
  | 'UNSUPPORTED';

export interface BatchQuestionItem {
  formId: string;
  itemId: string;
  questionId: string;
  title: string;
  normalizedTitle: string;
  type: BatchQuestionType;
  required: boolean;
  isGraded: boolean;
  maxPoints: number;
  options: string[];
  correctAnswers: string[];
  hasCorrectAnswersConfig: boolean;
  isManualGraded: boolean;
  canAutoSubmit: boolean;
  unsupportedReason?: string;
  includeTime?: boolean;
  includeYear?: boolean;
  scaleLow?: number;
  scaleHigh?: number;
}

export interface BatchFormMetadata {
  formId: string;
  title: string;
  description?: string;
  isAcceptingResponses: boolean;
  isQuiz: boolean;
  totalQuestions: number;
  gradedQuestionsCount: number;
  ungradedQuestionsCount: number;
  maxScore: number;
  autoGradableMaxScore: number;
  manualGradedCount: number;
  unsupportedItemsCount: number;
  hasAccess: boolean;
  accessError?: string;
  canProceed: boolean;
  blockReason?: string;
  questions: BatchQuestionItem[];
  scannedAt: string;
}

export interface BatchSharedFieldMember {
  formId: string;
  formTitle: string;
  questionId: string;
  itemId: string;
  originalTitle: string;
  type: BatchQuestionType;
  required: boolean;
  options: string[];
}

export interface BatchSharedField {
  fieldKey: string;
  displayTitle: string;
  normalizedTitle: string;
  representativeType: BatchQuestionType;
  hasTypeMismatch: boolean;
  formsCount: number;
  formIds: string[];
  requiredAny: boolean;
  optionsUnion: string[];
  members: BatchSharedFieldMember[];
  isConfirmed: boolean;
  isManuallyMerged?: boolean;
}

export interface BatchNearMatchSuggestion {
  id: string;
  sourceKey: string;
  sourceTitle: string;
  targetKey: string;
  targetTitle: string;
  similarity: number;
  sharedTokens: string[];
  status: 'pending' | 'accepted' | 'dismissed';
}

export type BatchValueInputMode =
  | 'single'
  | 'comma'
  | 'lines'
  | 'csv'
  | 'date_range'
  | 'time_range'
  | 'datetime_range';

export interface BatchFieldValueRule {
  fieldKey: string;
  inputMode: BatchValueInputMode;
  rawText: string;
  parsedValues: string[];
  dateStart?: string; // YYYY-MM-DD
  dateEnd?: string; // YYYY-MM-DD
  timeStart?: string; // HH:mm
  timeEnd?: string; // HH:mm
}

export interface BatchFormExecutionPlan {
  formId: string;
  order: number;
  targetCount: number;
  minGapDays: number; // Submission schedule gap (Step 4)
  maxPerMonth?: number; // Max/target submissions per month for this form (Step 4, 0 = unlimited)
  evalMinGapDays?: number; // Evaluation date/time answer gap (Step 3)
  evalMaxPerMonth?: number; // Max/target evaluations per month for this form (Step 3, 0 = unlimited)
  scoreTargetEnabled: boolean;
  minScore: number;
  maxScore: number;
}

export type BatchCampaignMode = 'run_now' | 'scheduled';

export type BatchCampaignStatus =
  | 'draft'
  | 'ready'
  | 'running'
  | 'paused'
  | 'stopped'
  | 'completed'
  | 'failed';

export type BatchSubmissionStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | 'skipped';

export type BatchScoreStatus =
  | 'auto_graded'
  | 'manual_review'
  | 'not_quiz'
  | 'out_of_range'
  | 'unknown';

export interface BatchQuizQuestionDecision {
  questionId: string;
  itemId: string;
  title: string;
  type: BatchQuestionType;
  maxPoints: number;
  selectedOptions: string[];
  expectedPoints: number;
  isCorrectPlanned: boolean;
  isManualGraded: boolean;
  reason: string;
}

export interface BatchQuizSolution {
  formId: string;
  isQuiz: boolean;
  isReachable: boolean;
  targetMin: number;
  targetMax: number;
  achievableMin: number;
  achievableMax: number;
  autoGradableMaxScore: number;
  manualGradedPoints: number;
  projectedScore: number | null;
  hasManualGradedItems: boolean;
  errorMessage?: string;
  suggestedMin?: number;
  suggestedMax?: number;
  decisions: BatchQuizQuestionDecision[];
}

export interface BatchScheduleItem {
  submissionKey: string;
  campaignId: string;
  globalIndex: number; // 0-based across entire campaign
  formId: string;
  formTitle: string;
  formSubmissionIndex: number; // 1-based within form
  plannedIso: string;
  plannedDateLocal: string; // YYYY-MM-DD (UTC+7)
  plannedTimeLocal: string; // HH:mm (UTC+7)
  gapFromPrevDays?: number | null; // Days since previous submission of the same form
  status: BatchSubmissionStatus;
  retryCount: number;
  fieldValuesMap: Record<string, string>; // questionId -> string value (CHECKBOX uses JSON array string or joined)
  fieldDisplayMap: Record<string, string>; // fieldKey/title -> readable value
  quizAnswersMap: Record<string, string[]>; // questionId -> selected option texts
  projectedScore: number | null;
  actualScore: number | null;
  scoreStatus: BatchScoreStatus;
  responseId?: string;
  errorMessage?: string;
  submittedAt?: string;
}

export interface BatchResponseLog {
  submissionKey: string;
  campaignId: string;
  submittedAt: string;
  formId: string;
  formTitle: string;
  formSubmissionIndex: number;
  responseId: string;
  valuesSummary: string;
  projectedScore: number | null;
  actualScore: number | null;
  scoreStatus: BatchScoreStatus;
  status: BatchSubmissionStatus;
  errorMessage?: string;
}

export interface BatchLogEntry {
  logId: string;
  campaignId: string;
  timestamp: string;
  level: 'info' | 'warning' | 'error' | 'success';
  formId?: string;
  submissionKey?: string;
  message: string;
}

export interface BatchCampaignConfig {
  campaignId: string;
  campaignName: string;
  status: BatchCampaignStatus;
  mode: BatchCampaignMode;
  spreadsheetId?: string;
  createdAt: string;
  updatedAt: string;
  startTimeLocal: string; // YYYY-MM-DDTHH:mm (UTC+7)
  scheduleStartDate?: string; // YYYY-MM-DD (UTC+7)
  scheduleEndDate?: string; // YYYY-MM-DD (UTC+7)
  maxFormsPerDay?: number; // Max distinct forms per day (scheduled mode)
  excludedDates?: string[]; // Specific excluded dates YYYY-MM-DD
  excludedWeekdays?: number[]; // Excluded weekdays (0 = Sunday .. 6 = Saturday)
  scheduleSeed?: number; // Seed for "Phân bổ lại lịch"
  scheduleLocked?: boolean; // True after user explicitly confirms current schedule
  windowStart: string; // HH:mm
  windowEnd: string; // HH:mm
  cooldownSeconds: number;
  maxDurationDays: number;
  selectedFormIds: string[];
  formPlans: BatchFormExecutionPlan[];
  sharedFields: BatchSharedField[];
  nearMatchSuggestions: BatchNearMatchSuggestion[];
  fieldValues: Record<string, BatchFieldValueRule>;
  evalTimeAllocation?: BatchEvalTimeConfig;
  authorizedConfirmed: boolean;
  dryRunVerifiedAt?: string;
  estimatedEndLocal?: string;
  totalPlanned: number;
  completedCount: number;
  failedCount: number;
}

export interface BatchEvalTimeConfig {
  enabled: boolean;
  fieldKey: string;
  startDate: string; // YYYY-MM-DD (UTC+7)
  endDate: string; // YYYY-MM-DD (UTC+7)
  timeStart: string; // HH:mm
  timeEnd: string; // HH:mm
  minTimeGapMinutes?: number; // Optional minimum gap when TIME-only
  maxFormsPerDay: number; // Max distinct forms sharing same evaluation date
  excludedDates: string[]; // YYYY-MM-DD[]
  excludedWeekdays: number[]; // 0 = CN .. 6 = T7
  seed: number;
  locked: boolean;
}

export interface BatchEvalTimeEntry {
  formId: string;
  formTitle: string;
  questionId: string;
  formSubmissionIndex: number; // 1-based
  dateLocal: string; // YYYY-MM-DD
  timeLocal: string; // HH:mm
  formattedValue: string; // Exact value matching question type (DATE / TIME / DATETIME)
  questionType: BatchQuestionType;
  gapFromPrevDays: number | null;
}

export interface BatchEvalTimeResult {
  feasible: boolean;
  totalRequested: number;
  totalAllocated: number;
  totalDaysInRange: number;
  validDaysCount: number;
  excludedDaysCount: number;
  maxFormsPerDay: number;
  validDates: string[];
  excludedDatesInRange: string[];
  entries: BatchEvalTimeEntry[];
  lookupByFormAndIndex: Record<string, BatchEvalTimeEntry>; // key: `${formId}::${formSubmissionIndex}`
  formDiagnostics: BatchScheduleFormDiagnostic[];
  dailySummaries: BatchScheduleDaySummary[];
  errors: string[];
  warnings: string[];
  suggestions: string[];
}

export interface BatchScheduleFormDiagnostic {
  formId: string;
  formTitle: string;
  requestedCount: number;
  minGapDays: number;
  maxPerMonth?: number;
  actualMinPerMonth?: number | null;
  actualMaxPerMonth?: number | null;
  monthCounts?: Record<string, number>;
  maxPossibleCount: number;
  feasible: boolean;
  reason?: string;
  actualMinGapDays: number | null;
  actualMaxGapDays: number | null;
  actualAvgGapDays: number | null;
  scheduledDates: string[];
}

export interface BatchScheduleDaySummary {
  dateLocal: string;
  isExcluded: boolean;
  exclusionReason?: 'weekday' | 'date';
  formIds: string[];
  formTitles: string[];
  count: number;
}

export interface BatchScheduleResult {
  items: Omit<
    BatchScheduleItem,
    'fieldValuesMap' | 'fieldDisplayMap' | 'quizAnswersMap' | 'projectedScore' | 'actualScore' | 'scoreStatus'
  >[];
  feasible: boolean;
  totalPlanned: number;
  totalRequested: number;
  estimatedDays: number;
  estimatedEndLocal: string;
  totalDaysInRange: number;
  validDaysCount: number;
  excludedDaysCount: number;
  maxFormsPerDay: number;
  validDates: string[];
  excludedDatesInRange: string[];
  formDiagnostics: BatchScheduleFormDiagnostic[];
  dailySummaries: BatchScheduleDaySummary[];
  errors: string[];
  warnings: string[];
  suggestions: string[];
}

export interface BatchDryRunIssue {
  severity: 'error' | 'warning';
  scope: 'global' | 'form' | 'field' | 'score' | 'schedule';
  formId?: string;
  fieldKey?: string;
  message: string;
}

export interface BatchDryRunFormSummary {
  formId: string;
  formTitle: string;
  targetCount: number;
  minGapDays: number;
  isQuiz: boolean;
  maxScore: number;
  autoGradableMaxScore: number;
  manualGradedCount: number;
  unsupportedCount: number;
  scoreTargetEnabled: boolean;
  targetMin: number;
  targetMax: number;
  achievableMin: number;
  achievableMax: number;
  scoreReachable: boolean;
  projectedMin?: number;
  projectedMax?: number;
  scoreError?: string;
  suggestedRange?: { min: number; max: number };
}

export interface BatchDryRunResult {
  generatedAt: string;
  canExecute: boolean;
  errors: BatchDryRunIssue[];
  warnings: BatchDryRunIssue[];
  formSummaries: BatchDryRunFormSummary[];
  schedule: BatchScheduleItem[];
  totalPlanned: number;
  estimatedDays: number;
  estimatedEndLocal: string;
}

export interface BatchCampaignPreset {
  id: string;
  name: string;
  description?: string;
  updatedAt: string;
  fieldValues: Record<string, BatchFieldValueRule>;
}

export interface BatchDashboardSnapshot {
  campaign: BatchCampaignConfig | null;
  formsSummary: Array<{
    formId: string;
    formTitle: string;
    targetCount: number;
    completedCount: number;
    failedCount: number;
    pendingCount: number;
    isQuiz: boolean;
    maxScore: number;
    minScore: number;
    maxScoreTarget: number;
  }>;
  schedules: BatchScheduleItem[];
  responses: BatchResponseLog[];
  logs: BatchLogEntry[];
  serverTime: string;
}
