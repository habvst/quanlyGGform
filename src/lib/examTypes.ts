/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type ExamStatus = 'draft' | 'scheduled' | 'active' | 'paused' | 'ended';

export type ParticipantStatus =
  | 'not_started'
  | 'in_progress'
  | 'submitted'
  | 'expired_unsubmitted'
  | 'disconnected'
  | 'cancelled';

export type ResultGradeStatus = 'auto_graded' | 'manual_review' | 'incomplete';

export interface ExamNotificationSettings {
  onSubmission: boolean;
  onStart: boolean;
  onEnd: boolean;
  onAutoClose: boolean;
  sendTop3: boolean;
  sendAiReport: boolean;
}

export interface ExamFormAudit {
  formId: string;
  title: string;
  description: string;
  responderUri: string;
  isAcceptingResponses: boolean;
  linkedSheetId: string | null;
  canAccessForm: boolean;
  canAccessSheet: boolean;
  isQuiz: boolean;
  maxScore: number;
  hasManualGradableQuestions: boolean;
  emailCollectionType: string;
  collectsEmail: boolean;
  questionsCount: number;
  existingResponsesCount: number;
  existingResponseIds: string[];
  detectedFields: {
    hasFullName: boolean;
    hasEmail: boolean;
    hasEmployeeCode: boolean;
    fullNameTitle?: string;
    emailTitle?: string;
    employeeCodeTitle?: string;
  };
  missingFieldsWarning: string[];
  warnings: string[];
  questions: Array<{
    id: string;
    title: string;
    type: string;
    points?: number;
    hasAnswerKey?: boolean;
  }>;
  auditedAt: string;
}

export interface ExamConfig {
  examId: string;
  formId: string;
  formTitle: string;
  formResponderUri: string;
  spreadsheetId: string;
  folderId?: string;
  examName: string;
  description: string;
  organizer: string;
  adminEmails: string[];
  reportEmails: string[];
  examDate: string; // YYYY-MM-DD (UTC+7)
  startTimeLocal: string; // YYYY-MM-DDTHH:mm (UTC+7)
  endTimeLocal: string; // YYYY-MM-DDTHH:mm (UTC+7)
  startTimeIso: string; // UTC ISO
  endTimeIso: string; // UTC ISO
  durationMinutes: number;
  allowLateSubmission: boolean;
  lateGraceMinutes: number;
  enforceTimeLimit: boolean;
  singleAttempt: boolean;
  requireFullName: boolean;
  requireEmail: boolean;
  requireEmployeeCode: boolean;
  autoRecordStart: boolean;
  autoRecordSubmit: boolean;
  flagOvertime: boolean;
  allowExtension: boolean;
  passScorePercent: number;
  isQuizForm: boolean;
  maxScore: number;
  collectsEmail: boolean;
  missingFieldsWarning: string[];
  hasOldResponsesBaseline: boolean;
  oldResponsesCount: number;
  baselineResponseIds: string[];
  baselineCutoffIso: string;
  notifications: ExamNotificationSettings;
  status: ExamStatus;
  isFormAccepting?: boolean;
  actualOpenedAt?: string;
  actualClosedAt?: string;
  lastSyncedAt?: string;
  lastReportId?: string;
  lastReportUrl?: string;
  lastReportPdfFileId?: string;
  lastReportEmailStatus?: 'pending' | 'sent' | 'failed';
  createdAt: string;
  updatedAt: string;
  createdByEmail?: string;
}

export interface ExamParticipant {
  participantId: string;
  examId: string;
  fullName: string;
  email: string;
  employeeCode: string;
  sessionId: string;
  startTime: string; // ISO
  lastHeartbeat: string; // ISO
  submitTime: string; // ISO or empty
  status: ParticipantStatus;
  personalDeadlineIso?: string;
}

export interface ExamResultRow {
  examId: string;
  participantId: string;
  responseId: string;
  fullName: string;
  email: string;
  employeeCode: string;
  startTime: string;
  submitTime: string;
  durationSeconds: number;
  durationLabel: string;
  score: number | null;
  maxScore: number;
  scorePercent: number | null;
  passed: boolean | null;
  isLate: boolean;
  isOvertime: boolean;
  resultStatus: ResultGradeStatus;
  rank: number | null;
  status: ParticipantStatus;
  isBaselineOld?: boolean;
}

export interface ExamRankingRow {
  examId: string;
  rank: number;
  fullName: string;
  email: string;
  employeeCode: string;
  score: number;
  maxScore: number;
  scorePercent: number;
  submitTime: string;
  durationSeconds: number;
  durationLabel: string;
  isLate: boolean;
  responseId: string;
}

export interface ExamLogEntry {
  timestamp: string;
  examId: string;
  action: string;
  description: string;
  status: 'success' | 'warning' | 'error' | 'info';
  errorMessage?: string;
}

export interface ExamReportRecord {
  examId: string;
  reportId: string;
  reportUrl: string;
  pdfFileId: string;
  generatedAt: string;
  emailStatus: 'pending' | 'sent' | 'failed';
  reportStatus: 'ready' | 'failed' | 'generating';
}

export interface ExamScoreBucket {
  label: string;
  minPercent: number;
  maxPercent: number;
  count: number;
  percentage: number;
}

export interface ExamStatistics {
  totalRegisteredOrStarted: number;
  activeTakingCount: number;
  submittedCount: number;
  unsubmittedCount: number;
  expiredUnsubmittedCount: number;
  disconnectedCount: number;
  lateCount: number;
  overtimeCount: number;
  gradedCount: number;
  manualReviewCount: number;
  incompleteCount: number;
  completionRatePercent: number;
  averageScore: number | null;
  highestScore: number | null;
  lowestScore: number | null;
  averageScorePercent: number | null;
  passCount: number;
  failCount: number;
  passRatePercent: number | null;
  scoreBuckets: ExamScoreBucket[];
  tierCounts: {
    high: number; // >= 80%
    medium: number; // 50% - <80%
    low: number; // < 50%
  };
}

export interface ExamAiAnalysis {
  overviewSummary: string;
  completionAssessment: string;
  scoreDistributionAnalysis: string;
  tierAnalysis: {
    highGroup: string;
    mediumGroup: string;
    lowGroup: string;
  };
  passFailAnalysis: string;
  keyObservations: string[];
  qualityAssessment: string;
  recommendations: string[];
  conclusion: string;
  dataIntegrityNote: string;
  generatedAt?: string;
  modelUsed?: string;
}

export interface ExamDashboardSnapshot {
  exam: ExamConfig;
  serverTimeMs: number;
  syncedAtIso: string;
  participants: ExamParticipant[];
  results: ExamResultRow[];
  ranking: ExamRankingRow[];
  top3: ExamRankingRow[];
  stats: ExamStatistics;
  logs: ExamLogEntry[];
  sourceMode: 'sheets_and_forms' | 'forms_only' | 'sheets_only';
  warnings: string[];
}

export const EXAM_SHEET_TABS = {
  CONFIG: 'EXAM_CONFIG',
  PARTICIPANTS: 'EXAM_PARTICIPANTS',
  RESULTS: 'EXAM_RESULTS',
  RANKING: 'EXAM_RANKING',
  LOGS: 'EXAM_LOGS',
  REPORTS: 'EXAM_REPORTS',
} as const;

export const EXAM_SHEET_HEADERS: Record<keyof typeof EXAM_SHEET_TABS, string[]> = {
  CONFIG: [
    'ExamID',
    'FormID',
    'SpreadsheetID',
    'ExamName',
    'StartTime',
    'EndTime',
    'Duration',
    'Status',
    'AdminEmails',
    'ReportEmails',
    'CreatedAt',
    'UpdatedAt',
    'ConfigJSON',
  ],
  PARTICIPANTS: [
    'ParticipantID',
    'ExamID',
    'FullName',
    'Email',
    'EmployeeCode',
    'SessionID',
    'StartTime',
    'LastHeartbeat',
    'SubmitTime',
    'Status',
  ],
  RESULTS: [
    'ExamID',
    'ParticipantID',
    'ResponseID',
    'FullName',
    'Email',
    'EmployeeCode',
    'StartTime',
    'SubmitTime',
    'Duration',
    'Score',
    'MaxScore',
    'ResultStatus',
    'Rank',
    'IsLate',
    'IsOvertime',
  ],
  RANKING: [
    'ExamID',
    'Rank',
    'FullName',
    'Email',
    'EmployeeCode',
    'Score',
    'MaxScore',
    'SubmitTime',
    'Duration',
  ],
  LOGS: [
    'Timestamp',
    'ExamID',
    'Action',
    'Description',
    'Status',
    'ErrorMessage',
  ],
  REPORTS: [
    'ExamID',
    'ReportID',
    'ReportURL',
    'PDFFileID',
    'GeneratedAt',
    'EmailStatus',
    'ReportStatus',
  ],
};
