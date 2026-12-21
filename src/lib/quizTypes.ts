/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type QuizQuestionType =
  | 'MULTIPLE_CHOICE'
  | 'CHECKBOX'
  | 'DROP_DOWN'
  | 'TEXT'
  | 'PARAGRAPH';

export type AnswerVerificationStatus = 'verified' | 'needs_review' | 'missing';

export type QuestionWarningCode =
  | 'MISSING_TITLE'
  | 'MISSING_OPTIONS'
  | 'DUPLICATE_OPTIONS'
  | 'DUPLICATE_QUESTION'
  | 'NUMBERING_GAP'
  | 'ANSWER_OPTION_MISMATCH'
  | 'MULTI_ANSWER_ON_SINGLE_CHOICE'
  | 'MISSING_ANSWER'
  | 'CONFLICTING_ANSWER'
  | 'OCR_UNCERTAIN'
  | 'GROUP_COUNT_MISMATCH'
  | 'LOW_CONFIDENCE'
  | 'HAS_IMAGE_OR_TABLE';

export interface QuestionWarning {
  code: QuestionWarningCode;
  severity: 'error' | 'warning' | 'info';
  message: string;
}

export interface QuizOption {
  id: string;
  label: string; // 'A', 'B', 'C', 'D', ...
  text: string;
  markedCorrectInSource?: boolean;
  confidence?: number; // 0-100
}

export interface ParsedQuizQuestion {
  id: string;
  groupId: string;
  orderInGroup: number;
  globalOrder: number;
  sourceQuestionNumber: number | null;
  title: string;
  type: QuizQuestionType;
  options: QuizOption[];
  correctAnswerIndices: number[];
  /** Primary answer text (kept for backwards compatibility with legacy Apps Script) */
  correctAnswer: string;
  /** Full list of correct answer texts (used for CHECKBOX multi-answer quizzes) */
  correctAnswers: string[];
  explanation?: string;
  points: number;
  required: boolean;
  answerStatus: AnswerVerificationStatus;
  answerSource?: 'answer_key' | 'inline_marker' | 'manual' | 'none';
  answerKeyLabel?: string; // e.g., "1-A", "B"
  /** Strictly separated from verified answers from the source document */
  aiSuggestedAnswerLabels?: string[];
  aiSuggestedExplanation?: string;
  /** Individual confidence scores (0-100) */
  confidence: number;
  optionConfidence: number;
  answerConfidence: number;
  sourcePage?: number;
  rawExtractedText: string;
  warnings: QuestionWarning[];
  excluded: boolean;
  notGraded: boolean;
  markedForReview: boolean;
  hasUncertainText?: boolean;
  containsMediaNote?: boolean;
}

export interface QuizGroup {
  id: string;
  order: number;
  title: string;
  description?: string;
  expectedAnswerCount?: number;
  sourcePage?: number;
}

export interface ParsedAnswerKeyEntry {
  groupIndex: number; // 0-based group index, or -1 if unspecified
  groupTitle?: string;
  questionNumber: number;
  answerLabels: string[]; // e.g. ['A'] or ['A', 'C']
  rawText: string;
  sourcePage?: number;
  ambiguous?: boolean;
}

export interface DocumentWarningSummary {
  code: QuestionWarningCode;
  severity: 'error' | 'warning' | 'info';
  message: string;
  groupId?: string;
}

export interface ParsedQuizDocument {
  id: string;
  title: string;
  description: string;
  sourceFileName?: string;
  sourceFormat: 'docx' | 'doc' | 'pdf' | 'image' | 'text';
  extractionEngine: 'gemini_ai' | 'structured_docx_local' | 'hybrid_ai_verified';
  totalPages?: number;
  groups: QuizGroup[];
  questions: ParsedQuizQuestion[];
  answerKeyEntries: ParsedAnswerKeyEntry[];
  documentWarnings: DocumentWarningSummary[];
  rawSourceText?: string;
  processedAt: string;
}

export interface QuizFormCreationConfig {
  formTitle: string;
  formDescription: string;
  isQuizMode: boolean;
  quizScoreMode: 'manual' | 'fixed' | 'equal' | 'smart';
  fixedPointsValue: number;
  totalQuizPoints: number;
  smartScoreStrategy?: 'last' | 'first' | 'spread';
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  requireAllQuestions: boolean;
  collectEmail: boolean;
  timeLimitNote: string;
  outputMode: 'single_with_sections' | 'separate_per_group';
  useAppsScript: boolean;
  sheetConnectionMode: 'create_new' | 'link_existing' | 'none';
  selectedSheetId: string;
}

export interface CreatedFormVerification {
  verified: boolean;
  actualQuestionCount?: number;
  actualIsQuiz?: boolean;
  warning?: string;
}

export interface CreatedFormSummary {
  formId: string;
  title: string;
  groupTitle?: string;
  questionCount: number;
  totalPoints: number;
  sheetId?: string;
  formEditUrl: string;
  formResponseUrl: string;
  sheetUrl?: string;
  method: 'apps_script' | 'google_forms_rest';
  verification?: CreatedFormVerification;
  notes?: string[];
}

export interface PipelineStepState {
  step: number;
  label: string;
  status: 'pending' | 'active' | 'done' | 'error';
  detail?: string;
}

export const DEFAULT_PIPELINE_STEPS: PipelineStepState[] = [
  { step: 1, label: 'Tiếp nhận và nhận diện định dạng tài liệu', status: 'pending' },
  { step: 2, label: 'OCR / Đọc cấu trúc văn bản, bảng biểu & định dạng gốc', status: 'pending' },
  { step: 3, label: 'Phân tích ngữ nghĩa, tiêu đề và các nhóm câu hỏi', status: 'pending' },
  { step: 4, label: 'Tách câu hỏi và các phương án trả lời', status: 'pending' },
  { step: 5, label: 'Tìm kiếm và đối chiếu bảng đáp án theo số thứ tự', status: 'pending' },
  { step: 6, label: 'Kiểm tra tính toàn vẹn dữ liệu & độ khớp số lượng', status: 'pending' },
  { step: 7, label: 'Đánh giá độ tin cậy từng câu và cảnh báo sai sót', status: 'pending' },
  { step: 8, label: 'Sẵn sàng hiển thị bước kiểm duyệt trước khi tạo Form', status: 'pending' },
];
